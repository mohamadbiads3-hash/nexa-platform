// NEXA web agent bridge — a dedicated, fully controllable Chromium browser for Mission mode (via playwright-core).
// The agent can read the DOM, click by text/selector/coordinates, fill forms, hold keys for games, run JS and take clean page screenshots.
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');
const ROOT = __dirname, SHOTS = path.join(ROOT, '.shots'), WORK = path.join(os.homedir(), 'NEXA-Projects');
let ctx = null, launching = null, activeId = null, seq = 0;
const pageLogs = new WeakMap();
function logEntry(p) {
  let e = pageLogs.get(p);
  if (!e) { e = { items: [] }; pageLogs.set(p, e); }
  return e;
}
function attachPage(p) {
  if (!p || p.__nxHooked) return;
  p.__nxHooked = true;
  const push = it => {
    const e = logEntry(p);
    e.items.push({ ts: Date.now(), ...it });
    if (e.items.length > 250) e.items.splice(0, e.items.length - 250);
  };
  try { p.on('console', m => { const t = m.type(); if (t === 'error' || t === 'warning' || t === 'assert') push({ kind: 'console.' + t, text: String(m.text() || '').slice(0, 900) }); }); } catch (e) {}
  try { p.on('pageerror', err => push({ kind: 'pageerror', text: String(err && (err.message || err)).slice(0, 900) })); } catch (e) {}
  try { p.on('response', r => { try { const st = r.status(); if (st >= 400) push({ kind: 'http.' + st, text: String(r.url() || '').slice(0, 300) }); } catch (e) {} }); } catch (e) {}
  try { p.on('dialog', async d => { try { const pol = p.__nxDialogPolicy || 'dismiss'; push({ kind: 'dialog.' + d.type(), text: String(d.message() || '').slice(0, 300) + (d.type() === 'prompt' ? ' (الافتراضي: ' + d.defaultValue() + ')' : '') + ' [' + pol + ']' }); if (pol === 'accept') await d.accept(); else await d.dismiss(); } catch (e) {} }); } catch (e) {}
  try {
    p.on('download', async d => {
      try {
        const dir = path.join(WORK, 'downloads'); fs.mkdirSync(dir, { recursive: true });
        const name = String(d.suggestedFilename() || ('download-' + Date.now())).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);
        const target = path.join(dir, name);
        await d.saveAs(target);
        push({ kind: 'download', text: target + ' (' + (fs.existsSync(target) ? fs.statSync(target).size : 0) + ' بايت)' });
      } catch (e) { push({ kind: 'download', text: 'فشل حفظ التنزيل: ' + e.message }); }
    });
  } catch (e) {}
  try { p.on('requestfailed', r => { try { const u = r.url(); if (/^(data|blob):/.test(u)) return; push({ kind: 'requestfailed', text: u.slice(0, 300) + ' — ' + String((r.failure() && r.failure().errorText) || '') }); } catch (e) {} }); } catch (e) {}
}

function chromePath() {
  const cands = [
    process.env.NEXA_BROWSER,
    path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ].filter(Boolean);
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch (e) {} }
  return null;
}
function pages() { try { return ctx ? ctx.pages().filter(p => !p.isClosed()) : []; } catch (e) { return []; } }
function mark() { for (const p of pages()) { if (!p.__nxId) p.__nxId = ++seq; } }
function activePage() {
  const ps = pages(); if (!ps.length) return null;
  const cur = ps.find(p => p.__nxId === activeId);
  if (cur) return cur;
  let best = ps[ps.length - 1];
  for (const p of ps) {
    try { if (p.url() && p.url() !== 'about:blank') { best = p; break; } } catch (e) {}
  }
  activeId = best.__nxId; return best;
}
async function closeAll() {
  try {
    if (ctx) {
      const c = ctx;
      await Promise.race([c.close().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
    }
  } catch (e) {}
  ctx = null; activeId = null;
}
async function ensureCtx() {
  if (ctx) {
    let alive = true;
    try { const b = ctx.browser(); if (b && !b.isConnected()) alive = false; } catch (e) { alive = false; }
    if (!alive) { await closeAll(); }
    else return ctx;
  }
  if (launching) return launching;
  launching = (async () => {
    let chromium;
    try { chromium = require('playwright-core').chromium; } catch (e) { throw new Error('مكتبة playwright-core غير مثبتة — شغّل npm install في مجلد المنصة'); }
    const exe = chromePath(); if (!exe) throw new Error('لم أجد Google Chrome أو Microsoft Edge على الجهاز');
    const udd = process.env.NEXA_WEB_UDD ? path.resolve(process.env.NEXA_WEB_UDD) : path.join(os.homedir(), 'NEXA-Browser'); fs.mkdirSync(udd, { recursive: true });
    const args = ['--no-first-run', '--no-default-browser-check', '--disable-popup-blocking', '--autoplay-policy=no-user-gesture-required', '--disable-features=Translate,BlockInsecurePrivateNetworkRequests,LocalNetworkAccessChecks', '--start-maximized'];
    const exts = String(process.env.NEXA_WEB_EXTENSIONS || '').split(';').map(x => x.trim()).filter(Boolean);
    if (exts.length) args.push('--load-extension=' + exts.join(','), '--disable-extensions-except=' + exts.join(','));
    try {
      ctx = await chromium.launchPersistentContext(udd, { executablePath: exe, headless: !!process.env.NEXA_WEB_HEADLESS, viewport: { width: 1280, height: 800 }, acceptDownloads: true, args, ignoreDefaultArgs: ['--enable-automation'] });
    } catch (e) {
      try { ctx = await chromium.launchPersistentContext(udd, { executablePath: exe, headless: !!process.env.NEXA_WEB_HEADLESS, viewport: { width: 1280, height: 800 }, acceptDownloads: true, args }); }
      catch (e2) { throw new Error('تعذّر تشغيل متصفح الوكيل: ' + e2.message); }
    }
    ctx.on('close', () => { ctx = null; activeId = null; });
    try { ctx.on('page', np => { attachPage(np); }); } catch (e) {}
    for (const ep of pages()) attachPage(ep);
    mark();
    if (!pages().length) { await ctx.newPage(); mark(); }
    return ctx;
  })().finally(() => { launching = null; });
  return launching;
}
function normUrl(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u) || /^file:\/\//i.test(u) || /^about:/i.test(u)) return u;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(u)) return 'http://' + u;
  if (/^[a-z]:[\\/]/i.test(u) || /^~[\\/]/.test(u) || /^\.{0,2}[\\/]/.test(u) || /[\\/]/.test(u) && /\.[a-z0-9]{1,8}([?#].*)?$/i.test(u)) {
    let p = u.replace(/[?#].*$/, '');
    if (p.startsWith('~')) p = path.join(os.homedir(), p.slice(1));
    else if (!path.isAbsolute(p)) p = path.join(WORK, p);
    return pathToFileURL(path.normalize(p)).href;
  }
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(u)) return 'https://' + u;
  return u;
}
async function pageInfo(p) {
  let url = '', title = '';
  try { url = p.url(); } catch (e) {}
  try { title = await p.title(); } catch (e) {}
  return { id: p.__nxId, url, title, active: p.__nxId === activeId };
}
async function snapShot(p, fullPage) {
  const file = 'web-' + Date.now() + '-' + Math.floor(Math.random() * 900 + 100) + '.png', fp = path.join(SHOTS, file);
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: fp, fullPage: !!fullPage });
  let w = 0, h = 0;
  try { const vp = p.viewportSize(); if (vp) { w = vp.width; h = vp.height; } } catch (e) {}
  if (!w) { try { const d = await p.evaluate(() => ({ w: innerWidth, h: innerHeight })); w = d.w; h = d.h; } catch (e) {} }
  return { url: '/.shots/' + file, width: w, height: h };
}

/* ---------- in-page helpers (serialized into the page) ---------- */
function domListInPage(limit) {
  const vis = el => {
    try {
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
      const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
    } catch (e) { return false; }
  };
  const txt = el => {
    let t = '';
    if (el.tagName === 'INPUT') t = (el.type === 'submit' || el.type === 'button') ? el.value : (el.getAttribute('aria-label') || el.getAttribute('title') || '');
    else if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') t = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    else t = el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '';
    return String(t || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  };
  const add = (el, arr, seen) => {
    if (seen.has(el) || !vis(el)) return; seen.add(el);
    const r = el.getBoundingClientRect(), tag = el.tagName.toLowerCase();
    arr.push({
      tag, type: el.getAttribute('type') || '', text: txt(el), id: el.id || '',
      cls: (typeof el.className === 'string' ? el.className : '').trim().slice(0, 48),
      ph: el.getAttribute('placeholder') || '', name: el.getAttribute('name') || '',
      x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height),
      checked: (tag === 'input' && (el.type === 'checkbox' || el.type === 'radio')) ? !!el.checked : undefined,
      value: (tag === 'input' || tag === 'textarea' || tag === 'select') ? String(el.value || '').slice(0, 50) : undefined,
      href: (el.getAttribute('href') || '').slice(0, 100) || undefined
    });
  };
  const seen = new Set(), out = [];
  const sel = 'button,a[href],input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="radio"],[role="option"],[role="menuitem"],[onclick]';
  for (const el of document.querySelectorAll(sel)) { if (out.length >= limit) break; add(el, out, seen); }
  if (out.length < limit) {
    const all = document.querySelectorAll('body *');
    const max = Math.min(all.length, 3000);
    for (let i = 0; i < max && out.length < limit; i++) {
      const el = all[i]; if (seen.has(el) || el.closest('script,style,noscript,svg')) continue;
      let cur = false; try { cur = getComputedStyle(el).cursor === 'pointer'; } catch (e) {}
      if (cur && (txt(el) || el.id || (typeof el.className === 'string' && el.className))) add(el, out, seen);
    }
  }
  return out;
}
function findByTextInPage(arg) {
  const text = (arg && typeof arg === 'object') ? arg.text : arg;
  const q = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (!q) return null;
  const vis = el => { try { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; } catch (e) { return false; } };
  const label = el => {
    let t = '';
    if (el.tagName === 'INPUT') t = (el.type === 'submit' || el.type === 'button') ? el.value : '';
    else t = el.innerText || '';
    if (!t) t = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '';
    if (!t && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) t = el.getAttribute('placeholder') || '';
    return String(t || '').replace(/\s+/g, ' ').trim();
  };
  const all = document.querySelectorAll('button,a[href],input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="radio"],[role="option"],[role="menuitem"],[onclick],label,summary,li,td,th,span,div,p,h1,h2,h3,h4,canvas,img');
  let best = null, bestScore = -1e9;
  for (const el of all) {
    if (!vis(el)) continue;
    const t = label(el).toLowerCase(); if (!t) continue;
    let score = -1e9;
    if (t === q) score = 1000; else if (t.startsWith(q)) score = 700 - Math.min(200, t.length); else if (t.includes(q)) score = 500 - Math.min(200, t.length);
    if (score < 0) continue;
    const isInteractive = /^(button|a|input|select|textarea|summary|label)$/.test(el.tagName.toLowerCase()) || el.getAttribute('role') || el.hasAttribute('onclick');
    if (isInteractive) score += 150;
    try { if (getComputedStyle(el).cursor === 'pointer') score += 60; } catch (e) {}
    const r = el.getBoundingClientRect(); score -= Math.min(120, Math.round((r.width * r.height) / 9000));
    if (el.children.length > 3 && el.tagName !== 'CANVAS') score -= 80;
    if (score > bestScore) { bestScore = score; best = el; }
  }
  if (!best) return null;
  for (const old of document.querySelectorAll('[data-nexa-hit]')) old.removeAttribute('data-nexa-hit');
  best.setAttribute('data-nexa-hit', '1');
  const r = best.getBoundingClientRect();
  return { text: label(best).slice(0, 80), tag: best.tagName.toLowerCase(), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}
function findFieldInPage(q) {
  q = String(q || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (!q) return null;
  const vis = el => { try { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none'; } catch (e) { return false; } };
  const fields = [...document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,select,[contenteditable="true"]')].filter(vis);
  let best = null, bestScore = 0;
  for (const el of fields) {
    const parts = [el.getAttribute('placeholder') || '', el.getAttribute('aria-label') || '', el.getAttribute('name') || '', el.id || ''];
    try { if (el.labels) for (const l of el.labels) parts.push(l.innerText || ''); } catch (e) {}
    if (el.previousElementSibling) parts.push(el.previousElementSibling.innerText || '');
    const hay = parts.join(' ').replace(/\s+/g, ' ').toLowerCase();
    let s = 0;
    if (hay.includes(q)) s = 100 - Math.min(40, hay.length - q.length); else { const toks = q.split(' ').filter(w => w.length > 2); for (const w of toks) if (hay.includes(w)) s += 20; }
    if (s > bestScore) { bestScore = s; best = el; }
  }
  if (!best) return null;
  for (const old of document.querySelectorAll('[data-nexa-field]')) old.removeAttribute('data-nexa-field');
  best.setAttribute('data-nexa-field', '1');
  return { tag: best.tagName.toLowerCase(), ph: best.getAttribute('placeholder') || '', name: best.getAttribute('name') || '', id: best.id || '' };
}
function auditInPage() {
  const issues = [];
  const sel = el => {
    try {
      const parts = []; let n = el;
      for (let i = 0; i < 3 && n && n.nodeType === 1; i++) {
        let s = n.tagName.toLowerCase();
        if (n.id) { s += '#' + n.id; parts.unshift(s); break; }
        const cl = (typeof n.className === 'string' ? n.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (cl.length) s += '.' + cl.join('.');
        const parent = n.parentElement;
        if (parent) { const idx = [...parent.children].indexOf(n) + 1; s += ':nth-child(' + idx + ')'; }
        parts.unshift(s); n = parent;
      }
      return parts.join(' > ');
    } catch (e) { return '?'; }
  };
  const add = (sev, kind, msg, el) => { if (issues.length < 80) issues.push({ sev, kind, msg: String(msg).slice(0, 240), where: el ? sel(el) : '' }); };
  const vis = el => { try { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; } catch (e) { return false; } };

  const de = document.documentElement;
  const bodyText = document.body ? (document.body.innerText || '') : '';
  const pua = (bodyText.match(/[\uE000-\uF8FF]/g) || []).length;
  const heb = (bodyText.match(/[\u0591-\u05C7]/g) || []).length;
  const titleTxt = String(document.title || '');
  const titleBad = /[\uE000-\uF8FF\u0591-\u05C7]/.test(titleTxt);
  if (pua >= 3 || heb >= 6 || titleBad) add('error', 'mojibake', 'النص يبدو مشوّهاً (ترميز خاطئ/mojibake): ' + pua + ' حرف منطقة خاصة و' + heb + ' حرف عبري غريب' + (titleBad ? ' والعنوان أيضاً' : '') + '. أعد كتابة الملف كاملاً بترميز UTF-8 سليم (لا تعدّل الملف المشوّه بـ PowerShell).');
  if (de.scrollWidth > innerWidth + 2) add('warn', 'overflow-x', 'الصفحة تتجاوز أفقياً: scrollWidth=' + de.scrollWidth + ' أكبر من العرض ' + innerWidth + ' — يظهر شريط تمرير أفقي غير مرغوب');
  if (!document.title || !document.title.trim()) add('warn', 'title', 'الصفحة بلا عنوان <title>');
  if (!document.querySelector('meta[name="viewport"]')) add('warn', 'viewport', 'لا يوجد <meta name="viewport"> — التصميم قد ينكسر على الجوال');
  if (!de.getAttribute('lang')) add('info', 'lang', 'الوسم <html> بلا سمة lang');
  if (!document.querySelector('h1')) add('info', 'headings', 'لا يوجد عنصر <h1> — تسلسل العناوين غير مكتمل');

  document.querySelectorAll('img').forEach(im => { const src2 = im.getAttribute('src') || ''; if (src2 && im.complete && im.naturalWidth === 0) add('error', 'image', 'صورة مكسورة: ' + src2.slice(0, 140), im); });

  const nameOf = el => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim();
  document.querySelectorAll('button,[role="button"],a[href],input[type="submit"],input[type="button"]').forEach(el => {
    if (!vis(el)) return;
    const nm = nameOf(el);
    if (!nm && !el.querySelector('svg,img')) add('warn', 'a11y-name', 'زر/رابط مرئي بلا نص أو aria-label', el);
  });
  document.querySelectorAll('a[href]').forEach(a => { const h = a.getAttribute('href') || ''; if (h === '#' && !a.getAttribute('onclick') && !a.id) add('info', 'dead-link', 'رابط href="#" وقد لا يفعل شيئاً: «' + nameOf(a) + '»', a); });
  document.querySelectorAll('input,textarea,select').forEach(el => {
    if (!vis(el) || ['hidden', 'submit', 'button', 'checkbox', 'radio', 'range', 'color'].includes((el.getAttribute('type') || '').toLowerCase())) return;
    const hasLabel = (el.labels && el.labels.length) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title');
    if (!hasLabel) add('warn', 'a11y-label', 'حقل إدخال بلا label أو placeholder: ' + (el.id ? '#' + el.id : el.tagName.toLowerCase()), el);
  });
  const ids = {}; document.querySelectorAll('[id]').forEach(el => { ids[el.id] = (ids[el.id] || 0) + 1; });
  Object.keys(ids).filter(k => ids[k] > 1).slice(0, 10).forEach(k => add('warn', 'dup-id', 'معرّف مكرر: #' + k + ' (' + ids[k] + ' مرات)'));
  let over = 0;
  document.querySelectorAll('body *').forEach(el => {
    if (over >= 8 || !vis(el)) return;
    try {
      const r = el.getBoundingClientRect();
      if (r.width < 4) return;
      const cx = r.left + r.width / 2;
      if (cx < 0 || cx > innerWidth) return; // عناصر خارج الشاشة عمداً (قوائم منزلقة) ليست خللاً
      if (r.right > innerWidth + 6 || r.left < -6) { over++; add('warn', 'element-overflow', 'عنصر يخرج عن عرض الشاشة (' + Math.round(r.left) + '→' + Math.round(r.right) + ' من ' + innerWidth + '): «' + nameOf(el).slice(0, 50) + '»', el); }
    } catch (e) {}
  });
  let tiny = 0;
  document.querySelectorAll('p,span,div,li,label,button,a,td,th,small').forEach(el => {
    if (tiny >= 6 || !vis(el) || !(el.innerText || '').trim() || el.children.length) return;
    try { const fs2 = parseFloat(getComputedStyle(el).fontSize); if (fs2 && fs2 < 10) { tiny++; add('info', 'tiny-text', 'خط صغير جداً (' + fs2 + 'px): «' + nameOf(el).slice(0, 40) + '»', el); } } catch (e) {}
  });
  if (!document.querySelector('canvas,svg,video,img')) add('info', 'richness', 'لا توجد صور/أيقونات/SVG — التصميم قد يبدو فقيراً بصرياً');
  const counts = { errors: issues.filter(i => i.sev === 'error').length, warnings: issues.filter(i => i.sev === 'warn').length, info: issues.filter(i => i.sev === 'info').length };
  return { counts, issues };
}
async function appSpecificInPage() {
  const issues = [];
  const add = (sev, kind, msg) => { if (issues.length < 60) issues.push({ sev, kind, msg: String(msg).slice(0, 240), where: '' }); };
  const origin = location.origin;
  const ext = new Set();
  document.querySelectorAll('script[src],link[href],img[src],iframe[src],source[src],video[src],audio[src]').forEach(el => {
    const u = el.src || el.href || '';
    if (/^https?:/i.test(u) && !u.startsWith(origin)) ext.add(u.split('?')[0].slice(0, 160));
  });
  [...ext].slice(0, 12).forEach(u => add('warn', 'external-dep', 'اعتماد خارجي يحتاج إنترنت: ' + u));
  if (/^https?:$/.test(location.protocol)) {
    const urls = new Set();
    document.querySelectorAll('[src],[href]').forEach(el => { const u = el.src || el.href || ''; if (u.startsWith(origin)) urls.add(u.split('#')[0]); });
    for (const u of [...urls].slice(0, 40)) {
      try { const r = await fetch(u, { method: 'HEAD' }); if (!r.ok) add('error', 'asset-404', 'ملف مشار إليه غير موجود (' + r.status + '): ' + u.replace(origin, '')); }
      catch (e) { add('error', 'asset-404', 'تعذّر تحميل: ' + u.replace(origin, '')); }
    }
  }
  if (!document.querySelector('meta[name="description"]')) add('info', 'meta', 'لا يوجد <meta name="description">');
  if (!document.documentElement.getAttribute('dir')) add('info', 'dir', 'لا يوجد dir="rtl" مع أن التطبيق عربي');
  const nBtn = document.querySelectorAll('button,[role="button"],a[href]').length;
  const nInp = document.querySelectorAll('input,textarea,select,[contenteditable="true"]').length;
  if (nBtn < 3) add('warn', 'richness', 'عناصر تفاعلية قليلة جداً (' + nBtn + ') — التطبيق بسيط أكثر من اللازم');
  // فحص أمني
  const inline = [...document.querySelectorAll('script:not([src])')].map(s => s.textContent || '').join('\n');
  if (/\beval\s*\(/.test(inline)) add('warn', 'security-eval', 'يوجد استخدام eval() في الكود — تجنبه إن أمكن');
  if (/innerHTML\s*=\s*[^'"`]*(?:location|search|hash|input\.value|prompt\()/.test(inline)) add('error', 'security-xss', 'احتمال XSS: تعيين innerHTML بمدخلات مستخدم');
  if (/document\.write\s*\(/.test(inline)) add('info', 'security-write', 'استخدام document.write قد يكسر الصفحة');
  document.querySelectorAll('a[target="_blank"]').forEach(a => { if (!/noopener|noreferrer/.test(a.rel || '')) add('warn', 'security-tabnabbing', 'رابط target=_blank بدون rel="noopener": ' + String(a.href || '').slice(0, 80)); });
  document.querySelectorAll('a[href^="http:"]').forEach(a => add('info', 'security-http', 'رابط غير مشفّر http: ' + String(a.href).slice(0, 80)));
  document.querySelectorAll('input[type="password"]').forEach(i => { if (/^http:$/.test(location.protocol)) add('error', 'security-password', 'حقل كلمة مرور على اتصال غير مشفّر'); });
  let rules = 0, custom = 0, media = 0, keyframes = 0, transitions = 0, gradients = 0, shadows = 0, grid = 0, flex = 0, dark = false;
  const fonts = new Set();
  for (const sh of document.styleSheets) {
    let rs = null; try { rs = sh.cssRules; } catch (e) { continue; }
    if (!rs) continue;
    const walk = list => {
      for (const r of list) {
        rules++;
        const txt = r.cssText || '';
        if (/prefers-color-scheme/.test(txt)) dark = true;
        if (r.type === 4) { media++; try { walk(r.cssRules); } catch (e) {} continue; }
        if (r.type === 7) { keyframes++; continue; }
        custom += (txt.match(/--[\w-]+\s*:/g) || []).length;
        if (/transition\s*:/.test(txt)) transitions++;
        if (/(linear|radial|conic)-gradient/.test(txt)) gradients++;
        if (/box-shadow\s*:/.test(txt)) shadows++;
        if (/display\s*:\s*grid/.test(txt)) grid++;
        if (/display\s*:\s*flex/.test(txt)) flex++;
        const fm = txt.match(/font-family\s*:\s*([^;}]+)/); if (fm) fonts.add(fm[1].trim().slice(0, 40));
      }
    };
    walk(rs);
  }
  if (document.querySelector('[data-theme], .dark, .dark-mode, body.dark')) dark = true;
  let score = 0;
  score += Math.min(18, rules / 12);
  score += Math.min(14, custom);
  score += media > 0 ? 12 : 0;
  score += Math.min(10, keyframes * 3);
  score += Math.min(10, transitions / 2.5);
  score += gradients > 0 ? 8 : 0;
  score += shadows > 2 ? 8 : 0;
  score += (grid > 0 && flex > 0) ? 9 : (grid > 0 || flex > 0) ? 5 : 0;
  score += dark ? 8 : 0;
  score += fonts.size > 0 ? 3 : 0;
  score = Math.round(Math.max(0, Math.min(100, score)));
  if (!media) add('warn', 'responsive', 'لا توجد media queries — التصميم غير متجاوب');
  if (custom < 3) add('warn', 'design-tokens', 'متغيرات تصميم قليلة (' + custom + ') — استخدم :root مع متغيرات');
  if (!dark) add('info', 'dark-mode', 'لا يوجد وضع داكن');
  if (!gradients && shadows < 2) add('warn', 'visual', 'التصميم فقير بصرياً: بلا تدرجات أو ظلال');
  const metrics = { rules, customProps: custom, mediaQueries: media, keyframes, transitions, gradients, shadows, grid, flex, darkMode: dark, fonts: [...fonts].slice(0, 5), buttons: nBtn, inputs: nInp, externalDeps: ext.size, domNodes: document.querySelectorAll('*').length };
  let loadMs = 0, resources = 0;
  try { const nav = performance.getEntriesByType('navigation')[0]; loadMs = Math.round(nav ? nav.duration : performance.now()); resources = performance.getEntriesByType('resource').length; } catch (e) {}
  metrics.loadMs = loadMs; metrics.resources = resources;
  if (loadMs > 3000) add('warn', 'performance', 'زمن التحميل ' + loadMs + 'ms — أبطأ من المتوقع، قلّل الأصول أو افحص الشبكة');
  return { issues, design: { score, metrics } };
}
async function readText(p, selector, max) {
  const out = await p.evaluate(({ sel, max }) => {
    let el = null;
    try { if (sel) el = document.querySelector(sel); } catch (e) { return { err: 'محدد غير صالح: ' + e.message }; }
    const node = el || document.body; if (!node) return { text: '' };
    let t = node.innerText || node.textContent || '';
    t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const total = t.length; if (max && t.length > max) t = t.slice(0, max);
    return { text: t, total };
  }, { sel: selector || '', max: max || 5000 });
  if (out.err) throw new Error(out.err);
  return (out.text || '') + (out.total > (out.text || '').length ? '\n… (اقتُطع من ' + out.total + ' حرف)' : '');
}

async function webOp(b) {
  b = b || {};
  const action = String(b.action || '').toLowerCase();
  fs.mkdirSync(SHOTS, { recursive: true });
  try {
    if (action === 'reset' || action === 'quit' || action === 'closeall') { await closeAll(); return { ok: true, out: 'أُغلق متصفح الوكيل' }; }
    await ensureCtx(); mark();
    let p = activePage();
    const needPage = () => { if (!p) throw new Error('لا توجد صفحة مفتوحة — استخدم open أولاً'); return p; };
    const frameOf = (pg, f) => {
      if (!f) return pg;
      const fs2 = pg.frames();
      const hit = fs2.find(x => { try { return x === pg.mainFrame() ? (f === 'main' || f === 'top') : (x.name() === f || x.url().includes(f)); } catch (e) { return false; } });
      if (!hit) throw new Error('لم أجد إطاراً يطابق «' + f + '» — الإطارات: ' + fs2.map(x => { try { return x.name() || x.url().slice(0, 60); } catch (e) { return '?'; } }).join(' | '));
      return hit;
    };

    if (action === 'test') {
      const steps = Array.isArray(b.steps) ? b.steps.slice(0, 30) : [];
      if (!steps.length) return { ok: false, out: 'حدد steps: مصفوفة خطوات (كل خطوة action وحقولها) ويمكن إضافة expect للنص المتوقع في الإخراج أو expectNot لما يجب ألا يظهر' };
      const report = [];
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i] || {};
        if (String(s.action || '').toLowerCase() === 'test') continue;
        let r;
        try { r = await webOp({ ...s, _inner: true }); } catch (e) { r = { ok: false, out: String((e && e.message) || e) }; }
        const out = String((r && r.out) || '');
        let pass = !!(r && r.ok), why = '';
        if (s.expect != null) { const okE = out.includes(String(s.expect)); if (!okE) pass = false; why = (okE ? 'وجدت' : 'لم أجد') + ' «' + String(s.expect).slice(0, 60) + '»'; }
        if (s.expectNot != null && out.includes(String(s.expectNot))) { pass = false; why = 'ظهر ما لا يجب: «' + String(s.expectNot).slice(0, 60) + '»'; }
        report.push({ i: i + 1, action: s.action, ok: pass, why, out: out.slice(0, 400) });
      }
      const failed = report.filter(x => !x.ok).length;
      const lines = report.map(x => (x.ok ? '✔' : '✖') + ' [' + x.i + '] ' + x.action + (x.why ? ' — ' + x.why : '') + (x.ok ? '' : ' :: ' + x.out.replace(/\s+/g, ' ').slice(0, 200)));
      return { ok: failed === 0, out: 'اختبار السيناريو: ' + (report.length - failed) + ' ناجح · ' + failed + ' فاشل\n' + lines.join('\n'), report };
    }

    if (action === 'tabs') {
      const list = []; for (const x of pages()) list.push(await pageInfo(x));
      return { ok: true, out: 'الصفحات المفتوحة في متصفح الوكيل:\n' + list.map(t => '• [' + t.id + ']' + (t.active ? ' (النشطة)' : '') + ' «' + (t.title || '').slice(0, 60) + '» — ' + t.url).join('\n') };
    }
    if (action === 'use' || action === 'tab') {
      const id = Math.round(+b.id || +b.tab || 0);
      const found = pages().find(x => x.__nxId === id);
      if (!found) return { ok: false, out: 'لا توجد صفحة بالرقم ' + id };
      activeId = found.__nxId; await found.bringToFront().catch(() => {});
      const inf = await pageInfo(found); return { ok: true, out: 'الصفحة النشطة الآن: [' + inf.id + '] «' + inf.title + '» — ' + inf.url };
    }
    if (action === 'newtab') {
      const np = await ctx.newPage(); mark(); activeId = np.__nxId; p = np;
      if (b.url) { await np.goto(normUrl(b.url), { waitUntil: 'domcontentloaded', timeout: 30000 }); await np.waitForTimeout(500); }
      const inf = await pageInfo(np); return { ok: true, out: 'فُتح تبويب جديد [' + inf.id + ']: «' + inf.title + '» — ' + inf.url };
    }
    if (action === 'open' || action === 'goto' || action === 'navigate') {
      const url = normUrl(b.url || b.target);
      if (!url) return { ok: false, out: 'خطأ: url مطلوب' };
      if (b.newTab || !p) { p = await ctx.newPage(); mark(); activeId = p.__nxId; }
      await p.bringToFront().catch(() => {});
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.min(45000, Math.max(3000, +b.timeout || 30000)) });
      await p.waitForTimeout(Math.min(5000, Math.max(200, +b.wait || 700)));
      const inf = await pageInfo(p); const txt = await readText(p, '', 1200).catch(() => '');
      return { ok: true, out: 'فُتحت الصفحة [' + inf.id + ']: «' + inf.title + '» — ' + inf.url + (txt ? '\n--- نص الصفحة (مختصر) ---\n' + txt : ''), info: inf };
    }
    if (action === 'read' || action === 'text') {
      needPage(); const tgt = frameOf(p, b.frame); const txt = await readText(tgt, b.selector, Math.min(12000, +b.max || 5000)); const inf = await pageInfo(p);
      return { ok: true, out: '«' + inf.title + '»' + (b.frame ? ' [إطار ' + b.frame + ']' : '') + ' — ' + inf.url + '\n' + (txt || '(لا يوجد نص)') };
    }
    if (action === 'downloads') {
      const dir = path.join(WORK, 'downloads');
      let list = [];
      try { list = fs.readdirSync(dir).map(f => { const s2 = fs.statSync(path.join(dir, f)); return { name: f, size: s2.size, time: s2.mtimeMs }; }).sort((a, b) => b.time - a.time).slice(0, 50); } catch (e) {}
      return { ok: true, out: list.length ? ('التنزيلات المحفوظة في ' + dir + ':\n' + list.map(x => '• ' + x.name + ' (' + x.size + ' بايت)').join('\n')) : 'لا تنزيلات بعد — عند تنزيل الصفحة ملفاً يُحفظ تلقائياً في ' + dir, downloads: list, dir };
    }
    if (action === 'tables') {
      needPage();
      const tables = await p.evaluate(() => [...document.querySelectorAll('table')].map(t => [...t.rows].map(r => [...r.cells].map(c => (c.innerText || '').trim().replace(/\s+/g, ' ')))));
      if (!tables.length) return { ok: true, out: 'لا توجد جداول في الصفحة', tables: [] };
      const csv = tables.map((t, i) => '--- جدول ' + (i + 1) + ' (' + t.length + ' صف) ---\n' + t.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n')).join('\n\n');
      return { ok: true, out: csv.slice(0, 9000), tables };
    }
    if (action === 'dialog') {
      needPage();
      p.__nxDialogPolicy = (b.accept === true || b.policy === 'accept') ? 'accept' : 'dismiss';
      return { ok: true, out: 'سياسة التنبيهات (alert/confirm/prompt): ' + p.__nxDialogPolicy + (p.__nxDialogPolicy === 'accept' ? ' — ستُقبل التنبيهات القادمة' : ' — ستُرفض التنبيهات القادمة وتُسجَّل في errors') };
    }
    if (action === 'dom' || action === 'elements') {
      needPage(); const limit = Math.min(120, Math.max(5, +b.limit || 70));
      const items = await p.evaluate(domListInPage, limit);
      if (!items.length) return { ok: true, out: 'لا توجد عناصر تفاعلية مرئية — يمكنك استخدام eval لفحص الصفحة أو screenshot للنظر إليها.', items: [] };
      const lines = items.map((it, i) => {
        let s = '[' + i + '] ' + it.tag + (it.type ? '[' + it.type + ']' : '');
        if (it.text) s += ' "' + it.text + '"';
        if (it.ph) s += ' placeholder="' + it.ph.slice(0, 40) + '"';
        if (it.id) s += ' #' + it.id;
        if (it.cls) s += ' .' + it.cls.split(/\s+/).slice(0, 2).join('.');
        if (it.checked !== undefined) s += it.checked ? ' [محدد]' : ' [غير محدد]';
        if (it.value !== undefined && it.value !== '') s += ' value="' + it.value.slice(0, 30) + '"';
        s += ' @ (' + it.x + ',' + it.y + ') ' + it.w + '×' + it.h;
        return s;
      });
      return { ok: true, out: lines.join('\n'), items };
    }
    if (action === 'click') {
      needPage(); const tgt = frameOf(p, b.frame); const wait = Math.min(8000, Math.max(0, +b.wait || 450));
      if (b.selector) {
        const loc = tgt.locator(String(b.selector)).nth(Math.max(0, Math.round(+b.index || 0)));
        await loc.click({ timeout: Math.min(10000, +b.timeout || 6000), button: ['left', 'right', 'middle'].includes(b.button) ? b.button : 'left', clickCount: Math.min(3, Math.max(1, Math.round(+b.count || 1))) });
      } else if (b.text) {
        const hit = await tgt.evaluate(findByTextInPage, { text: String(b.text) });
        if (!hit) return { ok: false, out: 'لم أجد عنصراً مرئياً نصه «' + b.text + '»' + (b.frame ? ' داخل الإطار ' + b.frame : '') + '. استخدم dom لرؤية العناصر أو click بالإحداثيات x,y.' };
        await tgt.locator('[data-nexa-hit="1"]').first().click({ timeout: 6000, button: ['left', 'right', 'middle'].includes(b.button) ? b.button : 'left', clickCount: Math.min(3, Math.max(1, Math.round(+b.count || 1))) });
        await p.waitForTimeout(wait);
        const inf = await pageInfo(p);
        return { ok: true, out: 'نقرت على ' + hit.tag + ' «' + hit.text + '» عند (' + hit.x + ',' + hit.y + ') — الصفحة الآن: «' + inf.title + '» ' + inf.url };
      } else if (b.x != null && b.y != null) {
        const btn = ['left', 'right', 'middle'].includes(b.button) ? b.button : 'left', cnt = Math.min(3, Math.max(1, Math.round(+b.count || 1)));
        for (let i = 0; i < cnt; i++) { await p.mouse.click(Math.round(+b.x), Math.round(+b.y), { button: btn }); if (i < cnt - 1) await p.waitForTimeout(70); }
      } else return { ok: false, out: 'حدد selector أو text أو x و y للنقر' };
      await p.waitForTimeout(wait);
      const inf = await pageInfo(p);
      return { ok: true, out: 'تم النقر — الصفحة الآن: «' + inf.title + '» ' + inf.url };
    }
    if (action === 'fill' || action === 'type') {
      needPage(); const tgt = frameOf(p, b.frame); const val = String(b.value != null ? b.value : (b.text != null ? b.text : ''));
      let loc;
      if (b.selector) loc = tgt.locator(String(b.selector)).nth(Math.max(0, Math.round(+b.index || 0)));
      else if (b.field || b.placeholder || b.label || b.text) {
        const hit = await tgt.evaluate(findFieldInPage, String(b.field || b.placeholder || b.label || b.text));
        if (!hit) return { ok: false, out: 'لم أجد حقل إدخال يطابق «' + (b.field || b.placeholder || b.label || b.text) + '». استخدم dom لرؤية الحقول أو fill مع selector.' };
        loc = tgt.locator('[data-nexa-field="1"]').first();
      } else return { ok: false, out: 'حدد selector أو field/placeholder/label للحقل' };
      await loc.click({ timeout: 5000 }).catch(() => {});
      if (b.clear === false) await loc.pressSequentially(val, { delay: 5 }); else await loc.fill(val, { timeout: 5000 });
      if (b.submit || b.enter) await p.keyboard.press('Enter');
      await p.waitForTimeout(Math.min(6000, Math.max(120, +b.wait || 400)));
      const inf = await pageInfo(p);
      return { ok: true, out: 'كُتب «' + val.slice(0, 80) + '» في الحقل' + (b.submit || b.enter ? ' وضُغط Enter' : '') + ' — الصفحة الآن: «' + inf.title + '» ' + inf.url };
    }
    if (action === 'select') {
      needPage(); let loc;
      if (b.selector) loc = p.locator(String(b.selector)).first();
      else { const hit = await p.evaluate(findFieldInPage, String(b.field || b.label || '')); if (!hit) return { ok: false, out: 'لم أجد قائمة منسدلة' }; loc = p.locator('[data-nexa-field="1"]').first(); }
      await loc.selectOption(b.value != null ? String(b.value) : { label: String(b.label || b.text || '') });
      await p.waitForTimeout(300);
      return { ok: true, out: 'اختيرت القيمة «' + (b.value != null ? b.value : (b.label || b.text || '')) + '»' };
    }
    if (action === 'press' || action === 'key' || action === 'keys') {
      needPage();
      let key = String(b.key || b.keys || '').trim(); if (!key && Array.isArray(b.keys)) key = String(b.keys[0] || '');
      if (!key) return { ok: false, out: 'حدد key (مثل Enter أو Space أو KeyA أو ArrowLeft أو Control+S)' };
      if (b.selector) await p.locator(String(b.selector)).first().focus().catch(() => {});
      const hold = Math.min(15000, Math.max(0, Math.round(+b.hold || 0)));
      if (hold > 0) { await p.keyboard.down(key); await p.waitForTimeout(hold); await p.keyboard.up(key); }
      else await p.keyboard.press(key);
      await p.waitForTimeout(Math.min(6000, Math.max(60, +b.wait || 250)));
      return { ok: true, out: 'ضُغط المفتاح ' + key + (hold ? ' مع استمرار ' + hold + ' مللي ثانية' : '') };
    }
    if (action === 'keydown' || action === 'keyup') {
      needPage(); const key = String(b.key || '').trim(); if (!key) return { ok: false, out: 'حدد key' };
      if (action === 'keydown') await p.keyboard.down(key); else await p.keyboard.up(key);
      await p.waitForTimeout(30);
      return { ok: true, out: (action === 'keydown' ? 'ضُغط باستمرار: ' : 'رُفع: ') + key };
    }
    if (action === 'scroll') {
      needPage(); const dy = Math.round(+b.dy || 400), dx = Math.round(+b.dx || 0);
      if (b.x != null && b.y != null) await p.mouse.move(Math.round(+b.x), Math.round(+b.y));
      await p.mouse.wheel(dx, dy);
      await p.waitForTimeout(Math.min(3000, Math.max(80, +b.wait || 300)));
      let pos = {}; try { pos = await p.evaluate(() => ({ y: Math.round(scrollY), h: document.documentElement.scrollHeight, ih: innerHeight })); } catch (e) {}
      return { ok: true, out: 'مرّرت العجلة dy=' + dy + (pos.h ? ' — الموضع y=' + pos.y + ' من ' + pos.h : '') };
    }
    if (action === 'drag') {
      needPage(); const x = Math.round(+b.x || 0), y = Math.round(+b.y || 0), tx = Math.round(+b.toX || 0), ty = Math.round(+b.toY || 0);
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(tx, ty, { steps: 14 }); await p.mouse.up();
      await p.waitForTimeout(Math.min(5000, Math.max(100, +b.wait || 350)));
      return { ok: true, out: 'سحبت من (' + x + ',' + y + ') إلى (' + tx + ',' + ty + ')' };
    }
    if (action === 'wait') {
      const tgt = frameOf(p, needPage());
      if (b.selector) { await tgt.waitForSelector(String(b.selector), { state: 'visible', timeout: Math.min(30000, +b.timeout || 10000) }); return { ok: true, out: 'ظهر العنصر ' + b.selector }; }
      if (b.text) { await tgt.waitForFunction(t => document.body && document.body.innerText.includes(t), String(b.text), { timeout: Math.min(30000, +b.timeout || 10000) }); return { ok: true, out: 'ظهر النص «' + b.text + '» في الصفحة' }; }
      const ms = Math.min(20000, Math.max(50, Math.round(+b.ms || 1000)));
      await new Promise(r => setTimeout(r, ms)); return { ok: true, out: 'انتظرت ' + ms + ' مللي ثانية' };
    }
    if (action === 'appaudit' || action === 'app_audit') {
      needPage();
      const sizes = [[390, 844, 'جوال'], [768, 1024, 'تابلت'], [1280, 800, 'سطح مكتب']];
      const allIssues = [], perSize = {};
      let extra = null;
      const oldVS = p.viewportSize();
      for (let i = 0; i < sizes.length; i++) {
        const [w, h, label] = sizes[i];
        try { await p.setViewportSize({ width: w, height: h }); } catch (e) {}
        await p.waitForTimeout(150);
        let base = { counts: {}, issues: [] };
        try { base = await p.evaluate(auditInPage, {}); } catch (e) {}
        (base.issues || []).forEach(x => allIssues.push({ ...x, viewport: label }));
        if (i === 0) { try { extra = await p.evaluate(appSpecificInPage, {}); } catch (e) { extra = null; } if (extra) (extra.issues || []).forEach(x => allIssues.push({ ...x, viewport: label })); }
        perSize[label] = { errors: (base.counts || {}).errors || 0, warnings: (base.counts || {}).warnings || 0 };
      }
      try { await p.setViewportSize(oldVS || { width: 1280, height: 800 }); } catch (e) {}
      const logs = pageLogs.get(p);
      const items = logs ? logs.items.slice() : [];
      const errs = items.filter(x => /pageerror|console\.error/.test(x.kind)).slice(-15);
      const net = items.filter(x => /requestfailed|http\./.test(x.kind)).slice(-15);
      errs.forEach(x => allIssues.push({ sev: 'error', kind: 'console', msg: x.text.slice(0, 200) }));
      net.forEach(x => allIssues.push({ sev: 'warn', kind: 'network', msg: x.text.slice(0, 200) }));
      if (b.clear && logs) logs.items = [];
      const errN = allIssues.filter(x => x.sev === 'error').length, warnN = allIssues.filter(x => x.sev === 'warn').length;
      const design = extra ? extra.design : { score: 0, metrics: {} };
      const functional = Math.max(0, 100 - errN * 14 - warnN * 3);
      const score = Math.round(functional * 0.6 + design.score * 0.4);
      const grade = score >= 85 ? 'ممتاز ✅' : score >= 70 ? 'جيد 👍' : score >= 50 ? 'يحتاج تحسين ⚠️' : 'ضعيف ✖️';
      const m = design.metrics || {};
      const out = [
        'درجة جودة التطبيق: ' + score + '/100 (' + grade + ') · وظيفي ' + functional + ' · تصميم ' + design.score,
        'الاستجابة: ' + Object.entries(perSize).map(([k, v]) => k + ' ' + v.errors + '✖/' + v.warnings + '⚠').join(' · '),
        'مقاييس التصميم: قواعد CSS ' + (m.rules || 0) + ' · متغيرات ' + (m.customProps || 0) + ' · media ' + (m.mediaQueries || 0) + ' · حركات ' + (m.keyframes || 0) + ' · انتقالات ' + (m.transitions || 0) + ' · تدرجات ' + (m.gradients || 0) + ' · ظلال ' + (m.shadows || 0) + ' · أزرار ' + (m.buttons || 0) + ' · حقول ' + (m.inputs || 0) + ' · عناصر DOM ' + (m.domNodes || 0) + (m.darkMode ? ' · وضع داكن' : ''),
        allIssues.length ? allIssues.slice(0, 40).map(i => '• [' + i.sev + ':' + i.kind + ']' + (i.viewport ? ' (' + i.viewport + ')' : '') + ' ' + i.msg + (i.where ? '  ← ' + i.where : '')).join('\n') : 'لا مشاكل ظاهرة ✅',
        score >= 85 ? 'الجودة ممتازة — يمكنك التسليم.' : 'أصلح المشاكل أعلاه (خاصة ✖) ثم أعد appaudit حتى تتجاوز الدرجة 85.'
      ].join('\n').slice(0, 12000);
      return { ok: score >= 70, score, functional, designScore: design.score, grade, counts: { errors: errN, warnings: warnN }, perSize, metrics: m, issues: allIssues.slice(0, 60), out };
    }
    if (action === 'errors' || action === 'console') {
      needPage();
      const e = pageLogs.get(p);
      const items = e ? e.items.slice() : [];
      if (b.clear && e) e.items = [];
      if (!items.length) return { ok: true, out: 'لا توجد أخطاء أو تحذيرات في الكونسول لهذه الصفحة ✅', items: [] };
      const lines = items.slice(-60).map(x => '• [' + x.kind + '] ' + x.text);
      return { ok: true, out: 'سجل الكونسول (' + items.length + '):\n' + lines.join('\n'), items: items.slice(-60) };
    }
    if (action === 'audit') {
      needPage();
      const r = await p.evaluate(auditInPage, {});
      const e = pageLogs.get(p); const errs = e ? e.items.filter(x => /pageerror|console\.error/.test(x.kind)).slice(-20) : [];
      if (b.clear && e) e.items = [];
      const c = r.counts || {}; const list = r.issues || [];
      const head = 'تدقيق الصفحة: ' + (c.errors || 0) + ' خطأ · ' + (c.warnings || 0) + ' تحذير · ' + (c.info || 0) + ' ملاحظة' + (errs.length ? ' · ' + errs.length + ' خطأ كونسول' : '');
      const body = list.map(i => '• [' + i.sev + ':' + i.kind + '] ' + i.msg + (i.where ? '  ← ' + i.where : '')).join('\n');
      const cons = errs.length ? '\nأخطاء الكونسول:\n' + errs.map(x => '✖ ' + x.text).join('\n') : '';
      return { ok: true, out: (head + (body ? '\n' + body : '\nلا مشاكل بنيوية ظاهرة ✅') + cons).slice(0, 9000), counts: c, issues: list.slice(0, 60) };
    }
    if (action === 'eval' || action === 'js') {
      needPage(); const tgt = frameOf(p, b.frame); const code = String(b.js != null ? b.js : (b.code != null ? b.code : b.script || ''));
      if (!code.trim()) return { ok: false, out: 'حدد js (تعبير JavaScript)' };
      let val, err = null;
      try { val = await tgt.evaluate(code); }
      catch (e1) {
        try { val = await tgt.evaluate('(async () => { ' + code + ' })()'); }
        catch (e2) { err = (e1 && e1.message) || String(e1); }
      }
      if (err) return { ok: false, out: 'خطأ في eval: ' + String(err).slice(0, 500) };
      let txt; try { txt = typeof val === 'string' ? val : JSON.stringify(val); } catch (e) { txt = String(val); }
      if (txt == null) txt = 'undefined';
      return { ok: true, out: ('نتيجة eval: ' + String(txt).slice(0, 6000)) };
    }
    if (action === 'screenshot' || action === 'shot') {
      needPage(); const shot = await snapShot(p, !!b.fullPage); const inf = await pageInfo(p);
      return { ok: true, out: 'لقطة صفحة الويب: «' + inf.title + '» (' + shot.width + '×' + shot.height + ') — الصورة مرفقة للرؤية وإحداثياتها تطابق صفحة الويب (وليس الشاشة الكاملة).', shot: shot.url, width: shot.width, height: shot.height, url: inf.url, title: inf.title };
    }
    if (action === 'reload' || action === 'back' || action === 'forward') {
      needPage();
      if (action === 'reload') await p.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      else if (action === 'back') await p.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      else await p.goForward({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(500); const inf = await pageInfo(p);
      return { ok: true, out: '«' + inf.title + '» — ' + inf.url };
    }
    if (action === 'close') {
      const id = Math.round(+b.id || 0); const t = pages().find(x => x.__nxId === id) || p;
      if (t) { if (activeId === t.__nxId) activeId = null; await t.close().catch(() => {}); }
      const rest = pages().map(x => '[' + x.__nxId + '] ' + x.url()).join('\n');
      return { ok: true, out: 'أُغلق التبويب. المتبقي:\n' + (rest || '(لا شيء)') };
    }
    if (action === 'setviewport' || action === 'device') {
      needPage();
      const presets = { mobile: [390, 844], phone: [390, 844], tablet: [768, 1024], ipad: [820, 1180], laptop: [1366, 768], desktop: [1920, 1080], hd: [1280, 720] };
      let w, h;
      if (action === 'device') { const pr = presets[String(b.name || '').toLowerCase()] || presets.mobile; [w, h] = pr; }
      else { w = Math.max(320, Math.min(3000, Math.round(+b.width || 1280))); h = Math.max(320, Math.min(2400, Math.round(+b.height || 800))); }
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      return { ok: true, out: 'أبعاد صفحة الويب الآن ' + w + '×' + h + ' (جرّب بعدها audit و screenshot لفحص التجاوب)' };
    }
    return { ok: false, out: 'web action غير مدعوم: ' + action + ' — المتاح: open, newtab, tabs, use, read, dom, click, fill, select, press, keydown, keyup, scroll, drag, wait, eval, errors, audit, appaudit, test, device, tables, dialog, downloads, screenshot, reload, back, forward, close, setviewport, reset' };
  } catch (e) {
    return { ok: false, out: 'فشل إجراء المتصفح: ' + String((e && e.message) || e).slice(0, 600) };
  }
}

module.exports = { webOp, closeAll };
