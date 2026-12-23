/* NEXA Desktop preload: exposes a tiny, safe desktop API to the platform UI
   and shows the "platform update available" banner with an update button. */
const { contextBridge, ipcRenderer } = require('electron');

const api = {
  isDesktop: true,
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  checkForUpdates: () => ipcRenderer.send('nexa:check-update')
};
try { contextBridge.exposeInMainWorld('nexaDesktop', api); } catch (e) {}

function el(tag, styles, text) {
  const n = document.createElement(tag);
  if (styles) Object.assign(n.style, styles);
  if (text != null) n.textContent = text;
  return n;
}

function banner() {
  let b = document.getElementById('nexaUpdateBar');
  if (b) return b;
  b = el('div', {
    position: 'fixed', top: '10px', left: '50%', transform: 'translateX(-50%)',
    zIndex: '2147483647', display: 'flex', alignItems: 'center', gap: '10px',
    direction: 'rtl', fontFamily: 'inherit', fontSize: '13px', lineHeight: '1.5',
    background: '#111', color: '#fff', borderRadius: '14px', padding: '9px 12px',
    boxShadow: '0 12px 36px rgba(0,0,0,.35)', maxWidth: 'calc(100% - 24px)'
  });
  b.id = 'nexaUpdateBar';
  const txt = el('span', { flex: '1', minWidth: '0' }, '');
  txt.id = 'nexaUpdateTxt';
  const go = el('button', {
    border: '0', borderRadius: '10px', padding: '6px 14px', cursor: 'pointer',
    background: '#fff', color: '#111', fontWeight: '700', fontFamily: 'inherit', fontSize: '13px'
  }, 'تحديث');
  go.id = 'nexaUpdateGo';
  const later = el('button', {
    border: '0', background: 'transparent', color: '#bbb', cursor: 'pointer',
    fontFamily: 'inherit', fontSize: '13px', padding: '6px 4px'
  }, 'لاحقاً');
  later.id = 'nexaUpdateLater';
  b.appendChild(txt); b.appendChild(go); b.appendChild(later);
  document.body.appendChild(b);
  return b;
}

function setText(t) {
  const n = document.getElementById('nexaUpdateTxt');
  if (n) n.textContent = t;
}
function setGo(label, disabled) {
  const n = document.getElementById('nexaUpdateGo');
  if (!n) return;
  n.textContent = label;
  n.disabled = !!disabled;
  n.style.opacity = disabled ? '.6' : '1';
}

ipcRenderer.on('nexa:update', (e, info) => {
  const show = () => {
    banner();
    setText('يتوفر تحديث للمنصة (النسخة الحالية ' + info.local + ' ← ' + info.remote + ')');
    setGo('تحديث', false);
    const later = document.getElementById('nexaUpdateLater');
    if (later) later.onclick = () => { ipcRenderer.send('nexa:dismiss-update'); const b = document.getElementById('nexaUpdateBar'); if (b) b.remove(); };
    const go = document.getElementById('nexaUpdateGo');
    if (go) go.onclick = () => { setGo('جارٍ التحديث…', true); ipcRenderer.send('nexa:apply-update'); };
  };
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, { once: true });
});

ipcRenderer.on('nexa:update-status', (e, st) => {
  if (!st) return;
  banner();
  if (st.state === 'latest') {
    setText(st.message || 'أنت على أحدث إصدار');
    setGo('تم', true);
    const go = document.getElementById('nexaUpdateGo');
    if (go) go.onclick = null;
    setTimeout(() => { const b = document.getElementById('nexaUpdateBar'); if (b) b.remove(); }, 2600);
    return;
  }
  setText(st.message || '');
  if (st.state === 'error') setGo('إعادة المحاولة', false);
  else if (st.state === 'done') setGo('تم', true);
  else setGo('جارٍ التحديث…', true);
  if (st.state === 'error') {
    const go = document.getElementById('nexaUpdateGo');
    if (go) go.onclick = () => { setGo('جارٍ التحديث…', true); ipcRenderer.send('nexa:apply-update'); };
  }
});
