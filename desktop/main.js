/* NEXA Desktop - Electron main process
   Runs the exact same NEXA web platform (same UI, same features) inside a desktop window,
   starting the local server automatically when needed, and offers an in-app platform update. */
const { app, BrowserWindow, Tray, Menu, shell, session, nativeImage, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PREF_PORT = Number(process.env.NEXA_DESKTOP_PORT || 8000);
let PORT = PREF_PORT;
let URL = 'http://127.0.0.1:' + PORT + '/';

const REMOTE_SW = 'https://nexa-platform-gti9.onrender.com/sw.js';
const REPO_ZIP = 'https://codeload.github.com/mohamadbiads3-hash/nexa-platform/zip/refs/heads/master';
const PLATFORM_FILES = ['index.html', 'style.css', 'sw.js', 'manifest.json', 'app.js', 'nexa30.js', 'nexa30.css', 'start-server.js', 'nexa-webproxy.js', 'package.json'];

const DEBUG = process.env.NEXA_DESKTOP_DEBUG === '1';
const dbg = (m) => { if (!DEBUG) return; try { fs.appendFileSync(path.join(os.tmpdir(), 'nexa-desktop-debug.log'), new Date().toISOString() + ' ' + m + '\n'); } catch (e) {} };
dbg('main loaded, electron ' + process.versions.electron);

let win = null, tray = null, srv = null, quitting = false, starting = null;
let updateBusy = false, updateInfo = null, updateDismissed = '';

app.setName('NEXA');
try { app.setAppUserModelId('com.nexa.platform'); } catch (e) {}

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) || {}; } catch (e) { return {}; }
}
function saveState() {
  try {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }), 'utf8');
  } catch (e) {}
}

function serverAlive(port) {
  const p = port || PORT;
  return new Promise(resolve => {
    const req = http.get('http://127.0.0.1:' + p + '/manifest.json', { timeout: 1500 }, r => {
      r.resume(); resolve(r.statusCode ? true : false);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { try { req.destroy(); } catch (e) {} resolve(false); });
  });
}

function portBusy(p) {
  return new Promise(resolve => {
    const s = net.connect({ port: p, host: '127.0.0.1' });
    s.setTimeout(700);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

async function choosePort() {
  for (let p = PREF_PORT; p < PREF_PORT + 12; p++) {
    if (await serverAlive(p)) return { port: p, existing: true };
    if (!(await portBusy(p))) return { port: p, existing: false };
  }
  return { port: PREF_PORT, existing: false };
}

function startServer() {
  if (starting) return starting;
  starting = (async () => {
    const pick = await choosePort();
    PORT = pick.port;
    URL = 'http://127.0.0.1:' + PORT + '/';
    if (pick.existing) { dbg('reusing server on ' + PORT); return true; }
    try {
      /* run start-server.js with this Electron binary in plain Node mode */
      srv = spawn(process.execPath, ['start-server.js'], {
        cwd: ROOT,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(PORT), NO_OPEN: '1' },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
      srv.stderr.on('data', d => process.stderr.write('[server] ' + d));
      srv.on('exit', () => { srv = null; });
      const t0 = Date.now();
      while (Date.now() - t0 < 30000) {
        if (await serverAlive()) return true;
        await new Promise(r => setTimeout(r, 400));
      }
      return false;
    } catch (e) {
      console.error('server start failed', e);
      return false;
    }
  })();
  return starting;
}

function stopServer() {
  try { if (srv) { srv.kill(); srv = null; } } catch (e) {}
}

/* ---------------- platform updates ---------------- */
function localVersion() {
  try {
    const m = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/nexa-v(\d+)/);
    return m ? Number(m[1]) : 0;
  } catch (e) { return 0; }
}
async function remoteVersion() {
  try {
    const r = await fetch(REMOTE_SW, { cache: 'no-store' });
    if (!r.ok) return 0;
    const t = await r.text();
    const m = t.match(/nexa-v(\d+)/);
    return m ? Number(m[1]) : 0;
  } catch (e) { return 0; }
}
function sendUpdate(info) {
  updateInfo = info;
  try { if (win && !win.isDestroyed()) win.webContents.send('nexa:update', info); } catch (e) {}
}
function sendStatus(state, message) {
  try { if (win && !win.isDestroyed()) win.webContents.send('nexa:update-status', { state, message }); } catch (e) {}
}
async function checkForUpdates(force) {
  if (updateBusy) return;
  const local = localVersion();
  const remote = await remoteVersion();
  dbg('update check local=' + local + ' remote=' + remote);
  if (remote > local) {
    if (!force && updateDismissed === String(remote)) return;
    sendUpdate({ local, remote });
  } else if (force) {
    sendStatus('latest', 'أنت على أحدث إصدار (' + local + ')');
  }
}
async function applyUpdate() {
  if (updateBusy) return;
  updateBusy = true;
  try {
    sendStatus('downloading', 'جارٍ تنزيل التحديث…');
    const dir = path.join(os.tmpdir(), 'nexa-update-' + Date.now());
    fs.mkdirSync(dir, { recursive: true });
    const zipFile = path.join(dir, 'update.zip');
    const r = await fetch(REPO_ZIP, { redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    fs.writeFileSync(zipFile, Buffer.from(await r.arrayBuffer()));
    sendStatus('extracting', 'جارٍ تثبيت التحديث…');
    const outDir = path.join(dir, 'out');
    await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
        'Expand-Archive -LiteralPath "' + zipFile + '" -DestinationPath "' + outDir + '" -Force'], { windowsHide: true });
      ps.on('exit', code => code === 0 ? resolve() : reject(new Error('unzip ' + code)));
      ps.on('error', reject);
    });
    const inner = fs.readdirSync(outDir).map(n => path.join(outDir, n)).find(p => fs.statSync(p).isDirectory());
    if (!inner) throw new Error('empty archive');
    let copied = 0;
    for (const f of PLATFORM_FILES) {
      const src = path.join(inner, f);
      if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(ROOT, f)); copied++; }
    }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    if (!copied) throw new Error('no platform files in archive');
    sendStatus('done', 'تم التحديث (' + localVersion() + ') — إعادة التشغيل…');
    setTimeout(() => {
      quitting = true;
      stopServer();
      try { app.relaunch(); } catch (e) {}
      app.exit(0);
    }, 1600);
  } catch (e) {
    dbg('update failed ' + (e && e.message));
    sendStatus('error', 'تعذّر التحديث: ' + String((e && e.message) || e).slice(0, 120));
  } finally {
    updateBusy = false;
  }
}
ipcMain.on('nexa:apply-update', () => { applyUpdate(); });
ipcMain.on('nexa:dismiss-update', () => { if (updateInfo) updateDismissed = String(updateInfo.remote); });
ipcMain.on('nexa:check-update', () => { checkForUpdates(true); });

function createTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('NEXA');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'فتح NEXA', click: () => showWindow() },
      { label: 'إعادة تحميل', click: () => { if (win) win.webContents.reload(); } },
      { label: 'فتح في المتصفح', click: () => shell.openExternal(URL) },
      { label: 'التحقق من التحديثات', click: () => checkForUpdates(true) },
      { type: 'separator' },
      { label: 'خروج', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('double-click', () => showWindow());
  } catch (e) {}
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    width: st.width || 1300,
    height: st.height || 880,
    x: typeof st.x === 'number' ? st.x : undefined,
    y: typeof st.y === 'number' ? st.y : undefined,
    minWidth: 390,
    minHeight: 560,
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    title: 'NEXA',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadURL(URL);
  win.on('close', e => {
    saveState();
    if (!quitting && tray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('did-finish-load', () => { setTimeout(() => checkForUpdates(false), 3500); });
  /* links opened by the page go to the system browser; the in-platform browser iframe stays inside */
  win.webContents.setWindowOpenHandler(({ url }) => {
    try { if (/^https?:/i.test(url)) shell.openExternal(url); } catch (e) {}
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    try {
      if (!url.startsWith(URL) && !url.startsWith('http://127.0.0.1:' + PORT) && !url.startsWith('http://localhost:' + PORT)) {
        e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url);
      }
    } catch (err) {}
  });
  /* keep the useful desktop shortcuts without a visible menu */
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    if (input.key === 'F5' || (ctrl && input.key.toLowerCase() === 'r')) { e.preventDefault(); win.webContents.reload(); }
    if (input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    if (input.key === 'F12') { e.preventDefault(); win.webContents.toggleDevTools(); }
    if (ctrl && input.key === '=') { e.preventDefault(); win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5); }
    if (ctrl && input.key === '-') { e.preventDefault(); win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5); }
    if (ctrl && input.key === '0') { e.preventDefault(); win.webContents.setZoomLevel(0); }
    if (ctrl && input.key.toLowerCase() === 'q') { e.preventDefault(); quitting = true; app.quit(); }
  });
}

const gotLock = app.requestSingleInstanceLock ? app.requestSingleInstanceLock() : true;
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(async () => {
    dbg('app ready');
    /* permissions the platform actually uses: microphone (voice), clipboard, notifications, downloads */
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
        const allowed = ['media', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'fullscreen', 'downloads', 'pointerLock'];
        cb(allowed.includes(permission));
      });
    } catch (e) {}
    const ok = await startServer();
    dbg('server started=' + ok + ' port=' + PORT);
    if (!ok) console.error('NEXA server did not start on port ' + PORT);
    createWindow();
    dbg('window created');
    createTray();
    dbg('tray created');
    setInterval(() => checkForUpdates(false), 30 * 60 * 1000);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else showWindow(); });
  });
  app.on('before-quit', () => { quitting = true; saveState(); stopServer(); });
  app.on('window-all-closed', () => { /* keep running in the tray */ });
}
