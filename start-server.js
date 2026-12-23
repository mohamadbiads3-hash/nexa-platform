// NEXA local server — http://localhost:8000 (+ local AI OS API)
// Everything runs on YOUR machine: no cloud keys needed for these endpoints.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
/* load local settings from .env (never committed) */
try {
  const envFile = path.join(__dirname, '.env');
  if (fs.existsSync(envFile)) {
    fs.readFileSync(envFile, 'utf8').split(/\r?\n/).forEach(l => {
      const m = l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  }
} catch (e) {}
const DB = require('./db.js');
let NX30 = null; try { NX30 = require('./nexa30-server.js'); } catch (e) { console.error('[nx30] load failed:', e.message); }
let WEBPROXY = null; try { WEBPROXY = require('./nexa-webproxy.js'); } catch (e) { console.error('[webproxy] load failed:', e.message); }
const ACCESS_PASSWORD = String(process.env.NEXA_PASSWORD || '').trim();
const BRIDGE_KEY = String(process.env.NEXA_BRIDGE_KEY || '').trim();
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const GOOGLE_CLIENT_SECRET = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
const ALLOWED_EMAILS = String(process.env.ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const oauthStates = new Map();
function reqBaseUrl(req){ const proto = req.headers['x-forwarded-proto'] || 'http'; return proto + '://' + (req.headers.host || (HOST + ':' + PORT)); }
function bridgeOk(req){
  if(!BRIDGE_KEY)return false;
  const k=String(req.headers['x-bridge-key']||'');
  return k.length===BRIDGE_KEY.length && crypto.timingSafeEqual(Buffer.from(k),Buffer.from(BRIDGE_KEY));
}
const COOKIE_SECRET = crypto.createHash('sha256').update('nexa-auth:' + ACCESS_PASSWORD).digest('hex');
const AUTH_COOKIE = 'nexa_auth';
const USER_COOKIE = 'nexa_user';
const OWNER_EMAILS = String(process.env.OWNER_EMAILS || 'mohamadbiadsy1@gmail.com,owner@local').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const FREE_DAILY = Math.max(1, +(process.env.FREE_DAILY_CREDITS || 100));
const PREMIUM_DAILY = Math.max(1, +(process.env.PREMIUM_DAILY_CREDITS || 100000));
/* user cookie = base64url(email) . HMAC(email:issuedAt) . issuedAt(ms)
   - expires after 7 days
   - "revoke all sessions" stores a timestamp in revokedAt: older cookies are rejected */
function cookieSig(email, ts){ return crypto.createHmac('sha256', COOKIE_SECRET).update('u:' + String(email).toLowerCase() + ':' + ts).digest('hex').slice(0, 32); }
function userCookieValue(email, ts){ ts = ts || Date.now(); return Buffer.from(String(email), 'utf8').toString('base64url') + '.' + cookieSig(email, ts) + '.' + ts; }
function cookieTs(req){ const p = String(cookiesOf(req)[USER_COOKIE] || '').split('.'); const ts = +p[2]; return Number.isFinite(ts) && ts > 0 ? ts : 0; }
function currentUser(req){
  const v = cookiesOf(req)[USER_COOKIE]; if (!v) return null;
  const [b, h, tsRaw] = v.split('.'); if (!b || !h || !tsRaw) return null;
  const ts = +tsRaw; if (!Number.isFinite(ts) || ts <= 0) return null;
  if (Date.now() - ts > 7 * 24 * 3600 * 1000 || ts - Date.now() > 5 * 60 * 1000) return null;
  let email = ''; try { email = Buffer.from(b, 'base64url').toString('utf8'); } catch (e) { return null; }
  const exp = cookieSig(email, ts);
  if (h.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(exp))) return null;
  const rev = revokedAt.get(email.toLowerCase());
  if (rev && ts < rev) return null;
  return email.toLowerCase();
}
const revokedAt = new Map();
async function revokeSessions(email, ts){
  email = String(email || '').toLowerCase(); if (!email) return;
  revokedAt.set(email, ts || Date.now());
  try { await DB.put('server:revoked', JSON.stringify(Object.fromEntries(revokedAt))); } catch (e) {}
}
const userCookieHeader = email => USER_COOKIE + '=' + userCookieValue(email) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800';

/* TOTP (RFC 6238) — used by 2FA on password login and in the security center */
function b32decode(s){ const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; s=String(s||'').toUpperCase().replace(/[^A-Z2-7]/g,''); let bits=0,val=0; const out=[]; for(const ch of s){ const i=A.indexOf(ch); if(i<0)continue; val=(val<<5)|i; bits+=5; if(bits>=8){ out.push((val>>>(bits-8))&255); bits-=8; } } return Buffer.from(out); }
function totpAt(secret, t){ const key=b32decode(secret); const ctr=Math.floor((t||Date.now())/1000/30); const buf=Buffer.alloc(8); buf.writeUInt32BE(Math.floor(ctr/0x100000000),0); buf.writeUInt32BE(ctr>>>0,4); const h=crypto.createHmac('sha1',key).update(buf).digest(); const o=h[h.length-1]&15; const n=(((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1000000; return String(n).padStart(6,'0'); }
function verifyTotp(secret, code){ code=String(code||'').replace(/\s+/g,''); if(!secret||!/^\d{6}$/.test(code))return false; const now=Date.now(); for(const d of [-1,0,1]){ const c=totpAt(secret, now+d*30000); if(c===code)return true; } return false; }
async function recordLogin(email, req, method){
  try{
    const u = await userRecord(email);
    u.logins = Array.isArray(u.logins) ? u.logins : [];
    u.logins.unshift({ ts: Date.now(), m: method || 'password', ip: String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',').map(s=>s.trim()).filter(Boolean).slice(-1)[0] || '', ua: String(req.headers['user-agent'] || '').slice(0, 160) });
    u.logins = u.logins.slice(0, 20);
    await saveUser(u);
  }catch(e){}
}
/* endpoints that do their own auth (API keys / webhook tokens / signature) or are public viewers */
function publicApi(p, method){
  if (/^\/api\/share\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(p) && (method === 'GET' || method === 'HEAD')) return true;
  if (/^\/api\/share\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/unlock$/.test(p) && method === 'POST') return true;
  if (p.startsWith('/api/v1/')) return true;
  if (p.startsWith('/api/hooks/') && method === 'POST') return true;
  if (p.startsWith('/api/bot/')) return true;
  return false;
}
function todayKey(){ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function identityOf(req){
  const u = currentUser(req); if (u) return u;
  if (!ACCESS_PASSWORD) return 'owner@local';
  return isAuthorized(req) ? 'owner@local' : 'guest';
}
async function userRecord(email){
  email = String(email || '').toLowerCase();
  let u = null;
  try { const raw = await DB.get('user:' + email); u = raw ? JSON.parse(raw) : null; } catch (e) {}
  if (!u) u = { email, plan: 'free', premiumUntil: 0, day: todayKey(), used: 0, created: Date.now() };
  if (u.day !== todayKey()) { u.day = todayKey(); u.used = 0; }
  if (u.premiumUntil && u.premiumUntil < Date.now()) { u.plan = 'free'; u.premiumUntil = 0; }
  return u;
}
async function saveUser(u){ u.email = String(u.email).toLowerCase(); await DB.put('user:' + u.email, JSON.stringify(u)); }
function planOf(u){ if (OWNER_EMAILS.includes(u.email)) return 'owner'; if (u.plan === 'premium') return 'premium'; return 'free'; }
function limitOf(u){ const pl = planOf(u); return pl === 'owner' ? Infinity : (pl === 'premium' ? PREMIUM_DAILY : FREE_DAILY) + Math.max(0, Math.floor(+u.bonus || 0)); }
async function consumeCredit(req, n){
  if (!ACCESS_PASSWORD) return { ok: true, unlimited: true, plan: 'owner' };
  const email = currentUser(req);
  if (!email && ACCESS_PASSWORD && !isAuthorized(req)) return { ok: false, status: 401, error: 'سجّل الدخول أولاً لاستخدام الذكاء الاصطناعي' };
  const who = email || identityOf(req);
  const u = await userRecord(who), lim = limitOf(u), pl = planOf(u);
  if (lim !== Infinity && u.used + n > lim) return { ok: false, status: 429, error: 'نفدت أرصدتك اليومية (' + lim + ' رصيد) — تتجدد منتصف الليل أو ترقَّ للبريميوم', plan: pl, credits: 0, limit: lim };
  u.used += n; await saveUser(u);
  return { ok: true, plan: pl, credits: lim === Infinity ? null : Math.max(0, lim - u.used), limit: lim === Infinity ? null : lim };
}
const authValue = () => crypto.createHmac('sha256', COOKIE_SECRET).update('nexa-ok').digest('hex');
function cookiesOf(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(x => { const i = x.indexOf('='); if (i > 0) out[x.slice(0, i).trim()] = x.slice(i + 1).trim(); });
  return out;
}
function isAuthorized(req) {
  if (!ACCESS_PASSWORD) return true;
  const v = cookiesOf(req)[AUTH_COOKIE];
  if (!v) return false;
  const exp = authValue();
  return v.length === exp.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(exp));
}
/* per-IP rate limit for password login: generous for a real user, strict against guessing */
const loginFails = new Map();
function loginIp(req){
  // use the right-most hop: it is appended by the edge proxy (Render) and cannot be spoofed by the client
  const xf = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  if (xf.length) return xf[xf.length - 1];
  return String((req.socket && req.socket.remoteAddress) || 'unknown');
}
function loginRateOk(req) {
  const now = Date.now(), ip = loginIp(req);
  let arr = (loginFails.get(ip) || []).filter(t => now - t < 60000);
  if (arr.length >= 25) { loginFails.set(ip, arr); return false; }
  arr.push(now); loginFails.set(ip, arr);
  if (loginFails.size > 5000) loginFails.clear();
  return true;
}
function loginPage(res, code, failed, msg) {
  const html = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b1220"><title>NEXA — تسجيل الدخول</title>'
    + '<style>*,*::before,*::after{box-sizing:border-box}html{height:100%}body{font-family:Segoe UI,Tahoma,system-ui,sans-serif;background:radial-gradient(1200px 600px at 80% -10%,#1e3a5f 0,#0f172a 45%,#0b1220 100%);color:#e2e8f0;display:grid;place-items:center;min-height:100vh;min-height:100dvh;margin:0;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom))}'
    + '.box{background:#0b1220;border:1px solid #253248;border-radius:20px;padding:clamp(22px,6vw,34px) clamp(18px,5.5vw,30px);width:min(100%,380px);max-width:100%;box-shadow:0 20px 60px #0008}'
    + 'h1{font-size:clamp(20px,5.5vw,23px);margin:0 0 6px}p{color:#94a3b8;font-size:13.5px;line-height:1.7;margin:0 0 18px}'
    + 'input{width:100%;padding:13px 14px;border-radius:12px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:16px;margin-bottom:10px;outline:none}input:focus{border-color:#22c55e;box-shadow:0 0 0 3px #22c55e33}'
    + 'button{width:100%;min-height:48px;padding:12px;border:0;border-radius:12px;background:linear-gradient(135deg,#22c55e,#0d9488);color:#fff;font-size:15.5px;font-weight:700;cursor:pointer;touch-action:manipulation}button:disabled{opacity:.65;cursor:progress}'
    + '.err{color:#f87171;font-size:13.5px;margin:0 0 10px;min-height:18px;line-height:1.6}.hint{color:#64748b;font-size:12px;margin-top:14px;line-height:1.7}'
    + '.gbtn{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;min-height:46px;padding:11px;border-radius:12px;background:#fff;color:#111;font-weight:700;text-decoration:none;font-size:14px}.gbtn:active{transform:scale(.99)}</style></head><body><form class="box" id="lf" novalidate>'
    + '<h1>🔐 NEXA</h1><p>مرحباً بك في NEXA — سجّل دخولك بحساب Google للمتابعة. يمكنك أيضاً الدخول بكلمة المرور إذا كانت لديك.</p>'
    + '<div class="err" id="lerr">' + (failed ? 'كلمة المرور غير صحيحة، حاول مرة أخرى.' : (msg ? String(msg).replace(/[<>&"]/g, '') : '')) + '</div>'

    + '<a class="gbtn" href="/__auth/google" style="margin-top:0;margin-bottom:12px;background:linear-gradient(135deg,#22c55e,#0d9488);color:#fff">المتابعة بحساب Google</a><div style="text-align:center;color:#64748b;font-size:12px;margin:4px 0 12px">— أو بكلمة المرور —</div><input id="pw" type="password" placeholder="كلمة المرور (اختياري)" autocomplete="current-password" enterkeyhint="go" dir="ltr">'
    + '<input id="totp" inputmode="numeric" autocomplete="one-time-code" placeholder="رمز المصادقة الثنائية (6 أرقام)" maxlength="8" dir="ltr" hidden>'
    + '<button id="go" type="submit">دخول بكلمة المرور</button><div class="hint">منصة عامة — يمكن لأي شخص التسجيل/الدخول بحساب Google. الجلسة تبقى 7 أيام.</div></form>'
    + '<script>(function(){var f=document.getElementById("lf"),b=document.getElementById("go"),i=document.getElementById("pw"),e=document.getElementById("lerr"),t=document.getElementById("totp");function show(m){e.textContent=m}f.addEventListener("submit",async function(ev){ev.preventDefault();if(b.disabled)return;var pw=i.value;if(!pw){show("أدخل كلمة المرور أولاً");i.focus();return}b.disabled=true;b.textContent="جارٍ الدخول…";show("");var body={password:pw,next:location.pathname+location.search};if(t&&!t.hidden&&t.value.trim())body.totp=t.value.trim();try{var r=await fetch("/__login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(r.ok){location.reload();return}var j={};try{j=await r.json()}catch(x){}if(j&&j.needTotp&&t){t.hidden=false;t.focus();show(j.error||"أدخل رمز المصادقة الثنائية");b.disabled=false;b.textContent="تحقق";return}show((j&&j.error)||"كلمة المرور غير صحيحة")}catch(x){show("تعذّر الاتصال بالخادم — تحقق من الشبكة ثم أعد المحاولة")}b.disabled=false;b.textContent="دخول"});})();</script></body></html>';
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}
const { exec, spawn, spawnSync } = require('child_process');
const PORT = process.env.PORT || 8000, ROOT = __dirname, HOST = process.env.HOST || '127.0.0.1';
const TOKEN = crypto.randomBytes(18).toString('hex');
const SHOTS = path.join(ROOT, '.shots'); fs.mkdirSync(SHOTS, { recursive: true });
const jobs = new Map();
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.md':'text/plain; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.webm':'video/webm', '.webp':'image/webp',
  '.apk':'application/vnd.android.package-archive', '.zip':'application/zip' };
const json = (res, code, obj) => { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise(r => { let b=''; req.on('data',c=>b+=c); req.on('end',()=>{ try{ r(b?JSON.parse(b):{}); }catch(e){ r({}); } }); });
let activeChild = null;
function sh(cmd, timeout=30000){
  return new Promise(r => {
    const child = exec(cmd, { timeout, maxBuffer: 8*1024*1024, encoding: 'buffer', windowsHide: true },
      (e, so, se) => { if (activeChild === child) activeChild = null; r({ code: e ? ((e.code && Number.isInteger(e.code)) ? e.code : 1) : 0, out: (so||'').toString('utf8').trim(), err: (se||'').toString('utf8').trim() }); });
    activeChild = child;
  });
}
function cleanPsErr(err){
  if (!err) return '';
  if (!err.includes('#< CLIXML')) return err;
  const texts = [...err.matchAll(/<S S="[^"]*">([\s\S]*?)<\/S>/g)].map(m => m[1]).join('');
  return texts.replace(/Preparing modules for first use\.?/g,'').trim();
}
function ps(script, timeout){
  const wrapped = "$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; $PSDefaultParameterValues=@{'Get-Content:Encoding'='utf8';'Set-Content:Encoding'='utf8';'Add-Content:Encoding'='utf8';'Out-File:Encoding'='utf8'}; " + script;
  const enc = Buffer.from(wrapped,'utf16le').toString('base64');
  return sh('powershell -NoProfile -NonInteractive -EncodedCommand '+enc, timeout).then(r => ({ ...r, err: cleanPsErr(r.err) }));
}
const authed = req => req.headers['x-aios-token'] === TOKEN;
const isPrivateHost = h => /^(localhost|127\.|10\.|192\.168\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(h) || h === '::1' || h.endsWith('.local') || h.endsWith('.internal');

const execTimes = [];
const DANGEROUS = /\b(rm|del|rd|rmdir|format|diskpart|shutdown|restart-computer|stop-computer|taskkill|Remove-Item|reg\s+delete|Clear-Content)\b/i;
function logCommand(cmd, code, extra){
  try { fs.appendFileSync(path.join(ROOT, 'commands.log'), new Date().toISOString() + '\t' + code + '\t' + cmd.replace(/\s+/g,' ').slice(0,300) + (extra ? '\t' + extra : '') + '\n'); } catch(e) {}
}
const NEXA_WORK = path.join(os.homedir(), 'NEXA-Projects');
const pcPathAllowed = abs => {
  try {
    const h = os.homedir(), w = NEXA_WORK, t = os.tmpdir(), x = String(abs);
    return x === w || x.startsWith(w + path.sep) || x === h || x.startsWith(h + path.sep) || x.startsWith(t);
  } catch (e) { return false; }
};
const pcGuard = (res, abs, body) => {
  if (pcPathAllowed(abs) || (body && body.confirm === true)) return false;
  json(res, 428, { ok: false, needsConfirm: true, error: 'المسار خارج النطاق المسموح (' + abs + ') — أرسل confirm:true للموافقة الصريحة' });
  return true;
};
const PC_BRIDGE = path.join(ROOT, 'pc-bridge.ps1');
const BACKUPS = path.join(os.homedir(), 'NEXA-Backups');
const NVKEY_FILE = path.join(ROOT, '.nexa', 'nvkey.enc');
function nvKeySecret(){ return crypto.scryptSync(ACCESS_PASSWORD || 'nexa-local-dev', 'nexa-nvkey-v1', 32); }
function saveNvKey(k){
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', nvKeySecret(), iv);
  const enc = Buffer.concat([c.update(String(k), 'utf8'), c.final()]);
  fs.mkdirSync(path.dirname(NVKEY_FILE), { recursive: true });
  const blob = Buffer.concat([iv, c.getAuthTag(), enc]);
  fs.writeFileSync(NVKEY_FILE, blob);
  try { DB.put('server:nvkey_enc', blob.toString('base64')).catch(() => {}); } catch (e) {}
}
function loadNvKey(){
  try {
    const b = fs.readFileSync(NVKEY_FILE);
    if (b.length < 30) return '';
    const d = crypto.createDecipheriv('aes-256-gcm', nvKeySecret(), b.slice(0, 12));
    d.setAuthTag(b.slice(12, 28));
    return Buffer.concat([d.update(b.slice(28)), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}
function lineDiff(a, b){
  const A = String(a == null ? '' : a).split(/\r?\n/), B = String(b == null ? '' : b).split(/\r?\n/);
  const n = A.length, m = B.length;
  if (n * m > 4e6) return { added: m, removed: n, diff: 'الملفان كبيران جداً لعرض فرق دقيق', truncated: true };
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, added = 0, removed = 0; const out = [];
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push('  ' + A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push('- ' + A[i]); removed++; i++; }
    else { out.push('+ ' + B[j]); added++; j++; }
  }
  while (i < n) { out.push('- ' + A[i++]); removed++; }
  while (j < m) { out.push('+ ' + B[j++]); added++; }
  const diff = '--- القديم\n+++ الجديد\n' + out.join('\n');
  return { added, removed, diff: diff.slice(0, 30000), truncated: diff.length > 30000 };
}
function backupFile(abs){
  try {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    const rel = abs.replace(/^([A-Za-z]):/, '$1').split(/[\\/]+/).filter(Boolean).join(path.sep);
    const dir = path.join(BACKUPS, rel);
    fs.mkdirSync(dir, { recursive: true });
    const name = new Date().toISOString().replace(/[:.]/g, '-') + '.bak';
    fs.copyFileSync(abs, path.join(dir, name));
    return path.join(dir, name);
  } catch (e) { return null; }
}
function pcPath(p){
  p = String(p || '').trim();
  if (!p) return NEXA_WORK;
  if (p === '~') return os.homedir();
  if (/^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2));
  if (!path.isAbsolute(p)) p = path.join(NEXA_WORK, p);
  return path.normalize(p);
}
function desktopDir(){
  const cands = [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'OneDrive', 'Desktop'), path.join(os.homedir(), 'سطح المكتب')];
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch(e){} }
  return os.homedir();
}
const pcTimes = [];
function pcRateOk(){
  const now = Date.now();
  while (pcTimes.length && now - pcTimes[0] > 60000) pcTimes.shift();
  if (pcTimes.length >= 1500) return false;
  pcTimes.push(now); return true;
}
function toSendKeys(seq){
  seq = String(seq || '').trim(); if (!seq) return '';
  const parts = seq.split('+').map(x => x.trim()).filter(Boolean);
  let mods = '', key = parts.pop() || '';
  for (const p of parts) {
    const u = p.toUpperCase();
    if (u === 'CTRL' || u === 'CONTROL') mods += '^';
    else if (u === 'ALT') mods += '%';
    else if (u === 'SHIFT') mods += '+';
  }
  const map = { ENTER:'{ENTER}', RETURN:'{ENTER}', TAB:'{TAB}', ESC:'{ESC}', ESCAPE:'{ESC}', SPACE:' ', BACKSPACE:'{BACKSPACE}',
    DEL:'{DELETE}', DELETE:'{DELETE}', UP:'{UP}', DOWN:'{DOWN}', LEFT:'{LEFT}', RIGHT:'{RIGHT}', HOME:'{HOME}', END:'{END}',
    PAGEUP:'{PGUP}', PAGEDOWN:'{PGDN}', WIN:'^{ESC}', WINDOWS:'^{ESC}', PRINTSCREEN:'{PRTSC}', INSERT:'{INSERT}', MENU:'{APPS}' };
  return mods + (map[key.toUpperCase()] || key);
}
function runBridge(payload, timeout){
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  return ps("& '" + PC_BRIDGE.replace(/'/g, "''") + "' -Payload '" + b64 + "'", timeout || 30000);
}
async function captureScreenPng(body){
  const opts = body || {};
  const file = 'shot-' + Date.now() + '-' + Math.floor(Math.random() * 900 + 100) + '.png', full = path.join(SHOTS, file);
  const payload = { mode: 'capture', out: full, grid: 0 };
  if (opts.grid) payload.grid = Math.max(50, Math.min(400, opts.grid === true ? 100 : Math.round(+opts.grid || 100)));
  if (opts.x != null && opts.y != null && +opts.w > 0 && +opts.h > 0) { payload.x = Math.round(+opts.x); payload.y = Math.round(+opts.y); payload.w = Math.round(+opts.w); payload.h = Math.round(+opts.h); }
  const r = await runBridge(payload, 30000);
  if (r.code !== 0 || !fs.existsSync(full)) throw new Error((r.err || r.out || '').slice(0, 400) || 'capture failed');
  const info = String(r.out || '').replace(/^OK:/, '').split(',').map(Number);
  return { url: '/.shots/' + file, path: full, cursor: { x: info[0] || 0, y: info[1] || 0 }, width: info[2] || 0, height: info[3] || 0, originX: info[4] || 0, originY: info[5] || 0 };
}
function normUiStep(s){
  const allowed = ['move','moveRel','click','double','right','down','up','scroll','drag','type','key','keydown','keyup','sleep'];
  const num = (v, d) => { const x = +v; return Number.isFinite(x) ? Math.round(x) : (d === undefined ? 0 : d); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  if (!s || typeof s !== 'object') throw new Error('خطوة واجهة غير صالحة');
  let action = String(s.action || '').toLowerCase();
  if (action === 'moverel' || action === 'move_rel' || action === 'move_mouse_rel' || action === 'move_mouse' || action === 'movedelta') action = 'moveRel';
  if (action === 'press' || action === 'hotkey') action = 'key';
  if (action === 'wheel') action = 'scroll';
  if (action === 'rightclick') action = 'right';
  if (action === 'dblclick') action = 'double';
  if (!allowed.includes(action)) throw new Error('ui action غير مدعوم: ' + action);
  const o = { action };
  const hasXY = s.x != null && s.x !== '' && s.y != null && s.y !== '';
  const btn = String(s.button || '').toLowerCase();
  if (action === 'move') { o.x = clamp(num(s.x), 0, 20000); o.y = clamp(num(s.y), 0, 20000); if (+s.duration > 0) o.duration = clamp(num(s.duration), 0, 4000); }
  else if (action === 'moveRel') { o.dx = clamp(num(s.dx), -3000, 3000); o.dy = clamp(num(s.dy), -3000, 3000); }
  else if (action === 'click' || action === 'double' || action === 'right') {
    if (hasXY) { o.x = clamp(num(s.x), 0, 20000); o.y = clamp(num(s.y), 0, 20000); }
    if (['left','right','middle'].includes(btn)) o.button = btn;
    if (action === 'click' && +s.count > 1) o.count = clamp(num(s.count, 1), 1, 5);
    if (+s.hold > 0) o.hold = clamp(num(s.hold), 1, 5000);
    if (+s.duration > 0) o.duration = clamp(num(s.duration), 0, 4000);
  }
  else if (action === 'down' || action === 'up') { o.button = ['left','right','middle'].includes(btn) ? btn : 'left'; }
  else if (action === 'scroll') { if (hasXY) { o.x = clamp(num(s.x), 0, 20000); o.y = clamp(num(s.y), 0, 20000); } o.dy = clamp(num(s.dy), -3000, 3000); }
  else if (action === 'drag') { o.x = clamp(num(s.x), 0, 20000); o.y = clamp(num(s.y), 0, 20000); o.toX = clamp(num(s.toX != null ? s.toX : s.to_x), 0, 20000); o.toY = clamp(num(s.toY != null ? s.toY : s.to_y), 0, 20000); if (+s.duration > 0) o.duration = clamp(num(s.duration), 20, 5000); if (['left','right','middle'].includes(btn)) o.button = btn; }
  else if (action === 'type') { o.text = String(s.text == null ? '' : s.text).slice(0, 20000); o.method = s.method === 'keys' ? 'keys' : 'paste'; if (+s.interval > 0) o.interval = clamp(num(s.interval), 1, 500); }
  else if (action === 'key') { o.keys = toSendKeys(s.keys || s.key || '').slice(0, 400); }
  else if (action === 'keydown' || action === 'keyup') { o.key = String(s.key || s.name || '').slice(0, 24); }
  else if (action === 'sleep') { o.ms = clamp(num(s.ms, 100), 10, 15000); }
  if (+s.after > 0) o.after = clamp(num(s.after), 1, 10000);
  return o;
}

/* NEXA_BG_JOBS_V2: NVIDIA chat runner that keeps generating in the cloud even if the client disconnects.
   The upstream fetch is fully detached from the HTTP response; the final text is persisted in the job store. */
const nvActiveJobs = new Map();
function nvModelKeyFor(model){
  try { const mk = JSON.parse(process.env.NVIDIA_MODEL_KEYS || '{}'); return (model && mk[model]) ? String(mk[model]) : ''; } catch(e){ return ''; }
}
function nvChatKeyFor(model){
  const dedicated = nvModelKeyFor(model);
  if (dedicated) return dedicated;
  const saved = loadNvKey(); if (saved) return saved;
  return String(process.env.NVIDIA_FLUX_KEY || process.env.NVIDIA_API_KEY || '').trim();
}
function nvStartChat(o){
  const st = { jobId:o.jobId||'', text:'', reasoning:'', done:false, ok:false, opened:false, streamOk:false, statusCode:0, raw:'', error:'', listeners:new Set(), started:Date.now() };
  if (st.jobId) nvActiveJobs.set(st.jobId, st);
  const emit = (name, a, b) => { for (const l of Array.from(st.listeners)) { try { if (typeof l[name] === 'function') l[name](a, b); } catch(e){} } };
  const finish = async (ok) => {
    if (st.done) return; st.done = true; st.ok = !!ok;
    const out = { status: st.ok ? 'done' : 'error', jobId: o.jobId||'', text: st.text.trim(), reasoning: st.reasoning.trim(), error: st.ok ? '' : (st.error || ('upstream ' + st.statusCode)), finished: Date.now(), model: o.model };
    if (o.jobId && o.saveJob) { try { await o.saveJob(out); } catch(e){} }
    emit('onDone', st);
    st.listeners.clear();
    if (st.jobId) { const t = setTimeout(() => { if (nvActiveJobs.get(st.jobId) === st) nvActiveJobs.delete(st.jobId); }, 90000); if (t.unref) t.unref(); }
  };
  (async () => {
    const ctl = new AbortController();
    let timedOut = false;
    const doAbort = () => { timedOut = true; try { ctl.abort(); } catch(e){} };
    const hardTimer = setTimeout(doAbort, Math.max(60000, o.timeoutMs || 330000));
    let firstTimer = setTimeout(doAbort, 45000);
    let idleTimer = null;
    const resetIdle = () => { if (idleTimer) clearTimeout(idleTimer); idleTimer = setTimeout(doAbort, 110000); };
    try {
      const payload = Object.assign({}, o.payload, o.wantStream ? { stream: true } : {});
      const up = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + o.key, Accept: o.wantStream ? 'text/event-stream' : 'application/json' },
        body: JSON.stringify(payload), signal: ctl.signal
      });
      if (firstTimer) { clearTimeout(firstTimer); firstTimer = null; }
      st.statusCode = up.status;
      const upCt = String(up.headers.get('content-type') || '');
      if (o.wantStream && up.ok && up.body && /text\/event-stream/i.test(upCt)) {
        st.opened = true; st.streamOk = true; emit('onOpen', 200, true);
        const reader = up.body.getReader(); const dec = new TextDecoder(); let carry = '';
        resetIdle();
        while (true) {
          const rd = await reader.read(); if (rd.done) break;
          resetIdle();
          const buf = Buffer.from(rd.value);
          emit('onRaw', buf);
          carry += dec.decode(rd.value, { stream:true });
          let nl;
          while ((nl = carry.indexOf('\n')) >= 0) {
            const line = carry.slice(0, nl).trim(); carry = carry.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const d = line.slice(5).trim(); if (!d || d === '[DONE]') continue;
            let j = null; try { j = JSON.parse(d); } catch(e) { continue; }
            const dl = j && j.choices && j.choices[0] && j.choices[0].delta || {};
            const rc = dl.reasoning_content || dl.reasoning || '';
            if (rc) st.reasoning += String(rc);
            if (dl.content) st.text += String(dl.content);
          }
        }
        st.error = st.text.trim() ? '' : 'empty_response';
        await finish(!!st.text.trim());
      } else {
        const t = await up.text();
        let j = null; try { j = JSON.parse(t); } catch(e) {}
        const msg = j && j.choices && j.choices[0] && j.choices[0].message || {};
        st.raw = t;
        st.text = String(msg.content || '').trim();
        st.reasoning = String(msg.reasoning_content || msg.reasoning || '').trim();
        st.error = up.ok ? (st.text ? '' : 'empty_response') : String((j && j.error && (j.error.message || j.error)) || t.slice(0, 300));
        st.opened = true; st.streamOk = false; emit('onOpen', st.statusCode, false);
        await finish(up.ok && !!st.text);
      }
    } catch (e) {
      st.error = (e && e.name === 'AbortError') || timedOut ? 'timeout' : String((e && e.message) || e).slice(0, 300);
      if (!st.opened) { st.opened = true; emit('onOpen', 0, false); }
      await finish(false);
    } finally { clearTimeout(hardTimer); if (firstTimer) clearTimeout(firstTimer); if (idleTimer) clearTimeout(idleTimer); }
  })();
  return st;
}
function nvAttach(res, req, st, wantStream){
  let sseStarted = false, closed = false;
  const sseHead = () => {
    if (sseStarted || closed) return;
    res.writeHead(200, { 'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-cache, no-transform', 'Connection':'keep-alive', 'X-Accel-Buffering':'no' });
    sseStarted = true;
    try { if (res.flushHeaders) res.flushHeaders(); } catch(e){}
  };
  const sendFinished = (s) => {
    if (closed) return;
    if (s.ok) {
      if (wantStream) {
        try {
          if (!sseStarted) { sseHead(); try { res.write('data: ' + JSON.stringify({ choices:[{ delta:{ content: s.text || '' } }] }) + '\n\n'); res.write('data: [DONE]\n\n'); } catch(e){} }
        } catch(e){}
        try { if (!res.writableEnded) res.end(); } catch(e){}
      } else {
        try { res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JSON.stringify({ choices:[{ message:{ role:'assistant', content: s.text || '', reasoning_content: s.reasoning || '' } }] })); } catch(e){}
      }
      return;
    }
    if (sseStarted) { try { if (!res.writableEnded) res.end(); } catch(e){} return; }
    const code = (s.statusCode && s.statusCode >= 400) ? s.statusCode : (s.error === 'timeout' ? 504 : 502);
    const msg = (s.statusCode === 504 || s.error === 'timeout') ? 'النموذج المختار لا يعمل مؤقتاً (504) — نرجو تبديل النموذج أو إعادة المحاولة' : (s.error || 'upstream error');
    let out = { error: msg };
    if (s.raw) { try { const j = JSON.parse(s.raw); if (j && typeof j === 'object') out = Object.assign({}, j, { error: msg }); } catch(e){} }
    try { res.writeHead(code, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JSON.stringify(out)); } catch(e){}
  };
  if (st.done) { sendFinished(st); return; }
  const l = {
    onOpen: (status, streamOk) => { if (closed) return; if (streamOk && wantStream) sseHead(); },
    onRaw: (buf) => { if (closed || !sseStarted) return; try { if (!res.writableEnded) res.write(buf); } catch(e){} },
    onDone: (s) => { if (closed) return; sendFinished(s); }
  };
  st.listeners.add(l);
  const drop = () => { closed = true; try { st.listeners.delete(l); } catch(e){} };
  res.on('close', drop); res.on('error', drop); req.on('aborted', drop);
  if (st.opened && st.streamOk) l.onOpen(200, true);
}

async function api(req, res, u){
  const p = u.pathname;
  const origin = req.headers.origin;
  if (origin) {
    let same = false;
    try { const ou = new URL(origin); same = ou.host === (req.headers.host || ''); } catch (e) {}
    const selfAuth = p.startsWith('/api/v1/') || p.startsWith('/api/hooks/') || p.startsWith('/api/bot/') || p.startsWith('/api/share/');
    if (!same && !selfAuth && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) && !(p === '/api/pc' && bridgeOk(req))) return json(res, 403, { error: 'origin not allowed' });
  }
  if (p === '/api/token') return json(res, 200, { token: TOKEN });
  // logout is a cookie-session action; allow same-origin session without x-aios-token
  const isLogout = p === '/api/logout' && req.method === 'POST';
  /* the in-platform browser iframe navigates with the session cookie only (no custom headers on navigation) */
  const isWebProxy = (p === '/api/webpage' || p === '/api/webpage/' || p === '/api/readpage') && req.method === 'GET' && isAuthorized(req);
  if (!authed(req) && !isWebProxy && !(isLogout && isAuthorized(req)) && !(p === '/api/pc' && bridgeOk(req)) && !publicApi(p, req.method)) return json(res, 401, { error: 'unauthorized' });
  // ---- CLOUD DATABASE (sync of chats/settings/library) ----
  if (p === '/api/db/status') { await dbReady; return json(res, 200, { ok: true, ...(await DB.status()) }); }
  if (p === '/api/db/pull') { await dbReady; const data = await DB.all(''); return json(res, 200, { ok: true, data }); }
  if (p === '/api/db/push' && req.method === 'POST') {
    await dbReady;
    const body = await readBody(req);
    const data = (body && body.data) || {};
    let saved = 0, skipped = 0;
    for (const [k, v] of Object.entries(data)) {
      if (!/^nexa2_/.test(k) || /apikey|token|secret|password/i.test(k)) { skipped++; continue; }
      await DB.put(k, String(v)); saved++;
    }
    return json(res, 200, { ok: true, saved, skipped });
  }
  if (p === '/api/db/reset' && req.method === 'POST') {
    await dbReady;
    const keys = await DB.all('');
    for (const k of Object.keys(keys)) await DB.del(k);
    return json(res, 200, { ok: true, deleted: Object.keys(keys).length });
  }
  if (p === '/api/db/delete' && req.method === 'POST') {
    await dbReady;
    const body = await readBody(req);
    const keys = Array.isArray(body.keys) ? body.keys : [];
    let deleted = 0;
    for (const k of keys) {
      if (!/^nexa2_/.test(String(k)) || /apikey|token|secret|password/i.test(String(k))) continue;
      await DB.del(String(k)); deleted++;
    }
    return json(res, 200, { ok: true, deleted });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    res.setHeader('Set-Cookie', [AUTH_COOKIE + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax', USER_COOKIE + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax']);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/account/delete' && req.method === 'POST') {
    const email = currentUser(req);
    if (!email) return json(res, 401, { error: 'سجّل الدخول أولاً' });
    if (OWNER_EMAILS.includes(email)) return json(res, 400, { error: 'لا يمكن حذف حساب المالك لهذه المنصة' });
    await DB.del('user:' + email);
    return json(res, 200, { ok: true, deleted: email });
  }
  // ---- IDENTITY & CREDITS ----
  if (p === '/api/me') {
    const email = identityOf(req);
    const u = await userRecord(email), pl = planOf(u), lim = limitOf(u);
    return json(res, 200, { ok: true, email, plan: pl, owner: pl === 'owner', premium: pl === 'premium' || pl === 'owner', credits: lim === Infinity ? null : Math.max(0, lim - u.used), limit: lim === Infinity ? null : lim, used: u.used, premiumUntil: u.premiumUntil || 0, dailyFree: FREE_DAILY, dailyPremium: PREMIUM_DAILY, bonus: Math.max(0, +u.bonus || 0), streak: Math.max(0, +u.streak || 0), totp: !!(u.totp && u.totp.enabled) });
  }
  if (p === '/api/redeem' && req.method === 'POST') {
    const email = currentUser(req); if (!email) return json(res, 401, { error: 'سجّل الدخول أولاً' });
    const body = await readBody(req);
    const code = String(body.code || '').trim().toUpperCase();
    if (!code) return json(res, 400, { error: 'أدخل كود الاشتراك' });
    const raw = await DB.get('code:' + code);
    if (!raw) return json(res, 404, { error: 'كود غير صالح' });
    let c = null; try { c = JSON.parse(raw); } catch (e) {}
    if (!c) return json(res, 404, { error: 'كود غير صالح' });
    if (c.usedBy) return json(res, 400, { error: 'هذا الكود مستخدم من قبل' });
    const u = await userRecord(email);
    const daysN = +c.days || 30;
    u.plan = 'premium';
    u.premiumUntil = Math.max(u.premiumUntil || 0, Date.now()) + daysN * 86400000;
    u.invoices = [{ id: 'inv_' + Date.now().toString(36), title: 'تفعيل كود بريميوم (' + daysN + ' يوم)', amount: 0, method: 'redeem-code', date: Date.now() }, ...(u.invoices || [])].slice(0, 40);
    await saveUser(u);
    c.usedBy = email; c.usedAt = Date.now();
    await DB.put('code:' + code, JSON.stringify(c));
    return json(res, 200, { ok: true, plan: 'premium', until: u.premiumUntil });
  }
  if (p === '/api/admin/codes' && req.method === 'POST') {
    const email = currentUser(req);
    if (!OWNER_EMAILS.includes(String(email || ''))) return json(res, 403, { error: 'للمالك فقط' });
    const body = await readBody(req);
    const days = Math.max(1, Math.min(3650, +body.days || 30)), count = Math.max(1, Math.min(20, +body.count || 1));
    const codes = [];
    for (let i = 0; i < count; i++) { const code = crypto.randomBytes(6).toString('hex').toUpperCase(); await DB.put('code:' + code, JSON.stringify({ days, created: Date.now(), by: email })); codes.push(code); }
    return json(res, 200, { ok: true, codes, days });
  }
  // ---- SYSTEM ----
  if (p === '/api/metrics') {
    const mem = process.memoryUsage();
    let db = null; try { db = await DB.status(); } catch (e) {}
    return json(res, 200, { ok: true, uptimeS: Math.round(process.uptime()), pid: process.pid, node: process.version, platform: process.platform + ' ' + process.arch, rssMB: +(mem.rss / 1048576).toFixed(1), heapMB: +(mem.heapUsed / 1048576).toFixed(1), db, jobs: jobs.size });
  }
  if (p === '/api/sysinfo') {
    const cpus = os.cpus();
    let gpu = '';
    try { const r = await ps('Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name', 15000); gpu = r.out.split('\n')[0] || ''; } catch(e){}
    return json(res, 200, { platform: os.platform(), arch: os.arch(), host: os.hostname(), cpus: cpus.length, cpu: cpus[0]?.model || '', ramGB: +(os.totalmem()/1e9).toFixed(1), freeGB: +(os.freemem()/1e9).toFixed(1), gpu, uptimeH: +(os.uptime()/3600).toFixed(1) });
  }

  if (p === '/api/nvkey') {
    if (req.method === 'POST') {
      const body = await readBody(req);
      const k = String(body.key || '').trim();
      if (k.length < 20) return json(res, 400, { ok: false, error: 'مفتاح غير صالح' });
      saveNvKey(k);
      logCommand('nvkey saved (encrypted)', 0);
      return json(res, 200, { ok: true, set: true });
    }
    if (req.method === 'DELETE') { try { fs.rmSync(NVKEY_FILE, { force: true }); } catch (e) {} return json(res, 200, { ok: true, set: false }); }
    return json(res, 200, { ok: true, set: !!loadNvKey() });
  }
  // ---- Background-safe chat completion (continues even if user leaves) ----
  if (p === '/api/chat/job' && req.method === 'POST') {
    const body = await readBody(req);
    const jobId = String((body && body.jobId) || '').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,100);
    if (!jobId) return json(res, 400, { error: 'jobId required' });
    const user = identityOf(req);
    const key = 'chatjob:' + user + ':' + jobId;
    try {
      const ex = await DB.get(key);
      if (ex) {
        const j = JSON.parse(ex);
        if (j && j.status === 'done') return json(res, 200, j);
        if (j && j.status === 'running' && nvActiveJobs.has(jobId)) return json(res, 202, { ok:true, status:'running', jobId });
      }
    } catch (e) {}
    const meter = await consumeCredit(req, 1);
    if (!meter.ok) return json(res, meter.status || 429, { error: meter.error, plan: meter.plan, credits: meter.credits, limit: meter.limit, upgrade: true });
    const messages = Array.isArray(body.messages) ? body.messages.slice(-24).map(m => ({ role: String((m&&m.role)||'user').slice(0,20), content: String((m&&m.content)||'').slice(0,24000) })) : [];
    const rawModel = String(body.model || '').trim();
    const model = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(rawModel) ? rawModel : (process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    const nvKey = String(req.headers['x-nv-key'] || '').trim() || nvChatKeyFor(model);
    if (!nvKey) return json(res, 400, { error: 'NVIDIA key required' });
    const maxTokens = Math.max(64, Math.min(16000, +(body.max_tokens || 1400)));
    const temperature = body.temperature == null ? 0.6 : +body.temperature;
    const payload = { model, messages, max_tokens: maxTokens, temperature, reasoning_effort: body.reasoning_effort || 'high', chat_template_kwargs: body.chat_template_kwargs || { enable_thinking: true } };
    const saveJob = async (o) => { try { await DB.put(key, JSON.stringify(o)); } catch (e) {} };
    await saveJob({ status:'running', jobId, started: Date.now(), model });
    nvStartChat({ jobId, key: nvKey, payload, model, wantStream: false, saveJob });
    return json(res, 202, { ok:true, status:'running', jobId, credits: meter.credits ?? null });
  }
  if (p === '/api/chat/job' && req.method === 'GET') {
    const jobId = String(u.searchParams.get('id') || '').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,100);
    if (!jobId) return json(res, 400, { error: 'id required' });
    const user = identityOf(req);
    const key = 'chatjob:' + user + ':' + jobId;
    try {
      const raw = await DB.get(key); if (!raw) return json(res, 404, { error: 'not found' });
      const j = JSON.parse(raw);
      if (j && j.status === 'running' && !nvActiveJobs.has(jobId) && (Date.now() - (+j.started || 0)) > 480000) {
        j.status = 'error'; j.error = 'timeout'; j.finished = Date.now();
        try { await DB.put(key, JSON.stringify(j)); } catch (e) {}
      }
      return json(res, 200, j);
    } catch (e) { return json(res, 500, { error: 'read failed' }); }
  }
  // ---- Omnisearch: aggregate 10+ engines ----
  if (p === '/api/omnisearch' && req.method === 'GET') {
    const q = String(u.searchParams.get('q') || '').trim().slice(0, 200);
    const whenM = q.match(/\swhen:(\d+d)\s*$/);
    const when = whenM ? whenM[1] : '';
    const qq = when ? q.replace(/\swhen:\d+d\s*$/, '').trim() : q;
    if (!q) return json(res, 400, { error: 'q required' });
    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
    const out = [];
    const seen = new Set();
    const strip = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const push = (engine, title, url, extract) => {
      title = strip(title); url = String(url || '').trim();
      if (!title || !url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
      seen.add(url);
      out.push({ engine, title: title.slice(0, 200), url, extract: strip(extract).slice(0, 600) });
    };
    const getText = async (url) => {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 10000);
        const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar,en;q=0.8' }, signal: ctl.signal });
        clearTimeout(to);
        if (!r.ok) return '';
        return await r.text();
      } catch (e) { return ''; }
    };
    const jobs = [];
    jobs.push((async () => {
      const t = await getText('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(qq));
      const snips = [...t.matchAll(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)].map(x => x[1]);
      let re = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
      let m, i = 0;
      while ((m = re.exec(t)) && i < 30) {
        let href = m[1];
        const ud = href.match(/uddg=([^&]+)/);
        if (ud) { try { href = decodeURIComponent(ud[1]); } catch (e) {} }
        push('DuckDuckGo', m[2], href, snips[i] || '');
        i++;
      }
      if (!i) {
        const t2 = await getText('https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(qq));
        re = /<a[^>]+class="result-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
        while ((m = re.exec(t2)) && i < 30) {
          let href = m[1];
          const ud = href.match(/uddg=([^&]+)/);
          if (ud) { try { href = decodeURIComponent(ud[1]); } catch (e) {} }
          push('DuckDuckGo', m[2], href, '');
          i++;
        }
      }
    })());
    jobs.push((async () => {
      const t = await getText('https://www.bing.com/search?q=' + encodeURIComponent(qq) + '&setlang=ar');
      t.split('class="b_algo"').slice(1, 3).forEach(seg => {
        const a = seg.match(/<h2[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (a) { const sn = seg.match(/<p[^>]*>([\s\S]*?)<\/p>/); push('Bing', a[2], a[1], sn ? sn[1] : ''); }
      });
    })());
    jobs.push((async () => {
      let t = await getText('https://news.google.com/rss/search?q=' + encodeURIComponent(qq + (when ? ' when:' + when : '')) + '&hl=ar&gl=SA&ceid=SA:ar');
      if (!/<item>/.test(t)) t = await getText('https://news.google.com/rss/search?q=' + encodeURIComponent(qq) + '&hl=ar');
      const re = /<item>([\s\S]*?)<\/item>/g;
      let m, i = 0;
      while ((m = re.exec(t)) && i < 2) {
        const it = m[1];
        const ti = (it.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
        const li = (it.match(/<link>([\s\S]*?)<\/link>/) || [])[1];
        const de = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
        push('Google News', ti, li, de || '');
        i++;
      }
    })());
    jobs.push((async () => {
      for (const wl of ['ar', 'en']) {
        const t = await getText('https://' + wl + '.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=' + encodeURIComponent(qq) + '&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&format=json');
        try { const j = JSON.parse(t); Object.values((j.query && j.query.pages) || {}).forEach(pg => push('Wikipedia', pg.title, 'https://' + wl + '.wikipedia.org/wiki/' + encodeURIComponent(pg.title), pg.extract || '')); } catch (e) {
          const t2 = await getText('https://' + wl + '.wikipedia.org/w/rest.php/v1/search/page?q=' + encodeURIComponent(qq) + '&limit=2');
          try { (JSON.parse(t2).pages || []).forEach(pg => push('Wikipedia', pg.title, 'https://' + wl + '.wikipedia.org/wiki/' + encodeURIComponent(pg.key || pg.title), pg.excerpt || '')); } catch (e2) {}
        }
      }
    })());
    jobs.push((async () => {
      const t = await getText('https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=' + encodeURIComponent(qq) + '&site=stackoverflow&pagesize=2');
      try { (JSON.parse(t).items || []).forEach(x => push('Stack Overflow', x.title, x.link, (x.tags || []).join(', '))); } catch (e) {}
    })());
    jobs.push((async () => {
      const t = await getText('https://export.arxiv.org/api/query?search_query=all:' + encodeURIComponent(qq) + '&max_results=2');
      const re = /<entry>([\s\S]*?)<\/entry>/g;
      let m, i = 0;
      while ((m = re.exec(t)) && i < 2) {
        const e = m[1];
        const ti = (e.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
        const li = (e.match(/<id>([\s\S]*?)<\/id>/) || [])[1];
        const su = (e.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1];
        push('arXiv', ti, li, su);
        i++;
      }
    })());
    jobs.push((async () => {
      const t = await getText('https://hn.algolia.com/api/v1/search?query=' + encodeURIComponent(qq) + '&hitsPerPage=2');
      try { (JSON.parse(t).hits || []).forEach(x => push('Hacker News', x.title, x.url || ('https://news.ycombinator.com/item?id=' + x.objectID), x.story_text || '')); } catch (e) {}
    })());
    jobs.push((async () => {
      const t = await getText('https://api.github.com/search/repositories?q=' + encodeURIComponent(qq) + '&per_page=2');
      try { (JSON.parse(t).items || []).forEach(x => push('GitHub', x.full_name, x.html_url, (x.description || '') + ' ★' + (x.stargazers_count || 0))); } catch (e) {}
    })());
    jobs.push((async () => {
      const t = await getText('https://openlibrary.org/search.json?q=' + encodeURIComponent(qq) + '&limit=2');
      try { (JSON.parse(t).docs || []).slice(0, 2).forEach(x => push('Open Library', (x.title || '') + (x.author_name ? ' - ' + x.author_name[0] : ''), 'https://openlibrary.org' + (x.key || ''), '')); } catch (e) {}
    })());
    jobs.push((async () => {
      const t = await getText('https://www.wikidata.org/w/api.php?action=wbsearchentities&search=' + encodeURIComponent(qq) + '&language=ar&limit=2&format=json');
      try { (JSON.parse(t).search || []).forEach(x => push('Wikidata', x.label || (x.match && x.match.text), x.concepturi || ('https://www.wikidata.org/wiki/' + x.id), x.description || '')); } catch (e) {}
    })());
    await Promise.allSettled(jobs);
    return json(res, 200, { q, count: out.length, results: out });
  }
  // ---- Real weather (wttr.in, no key needed) ----
  if (p === '/api/weather' && req.method === 'GET') {
    const city = String(u.searchParams.get('q') || '').trim().slice(0, 60);
    if (!city) return json(res, 400, { error: 'q required' });
    try {
      const up = await fetch('https://wttr.in/' + encodeURIComponent(city) + '?format=j1&lang=ar', { headers: { 'User-Agent': 'curl/8.0' } });
      if (!up.ok) return json(res, 502, { error: 'weather upstream ' + up.status });
      const j = await up.json();
      const cur = (j.current_condition || [])[0] || {};
      const ar = (cur.lang_ar || [])[0];
      const desc = (ar && ar.value) || (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) || '';
      const nearest = (j.nearest_area || [])[0];
      const area = nearest && nearest.areaName && nearest.areaName[0] && nearest.areaName[0].value;
      const country = nearest && nearest.country && nearest.country[0] && nearest.country[0].value;
      return json(res, 200, {
        city: (area ? area + (country ? '، ' + country : '') : city),
        temp: cur.temp_C, feels: cur.FeelsLikeC, desc,
        humidity: cur.humidity, wind: cur.windspeedKmph,
        days: (j.weather || []).slice(0, 3).map(d => ({ date: d.date, max: d.maxtempC, min: d.mintempC }))
      });
    } catch (e) { return json(res, 502, { error: 'weather failed' }); }
  }
  // ---- Cloud text-to-speech (free Edge neural voices, no key needed) ----
  if (p === '/api/tts' && req.method === 'GET') {
    const text = String(u.searchParams.get('text') || '').slice(0, 500);
    if (!text.trim()) return json(res, 400, { error: 'text required' });
    const lang = (String(u.searchParams.get('lang') || 'ar').replace(/[^a-zA-Z-]/g, '').slice(0, 6)) || 'ar';
    const two = lang.slice(0, 2).toLowerCase();
    const sendAudio = (buf, type) => { res.writeHead(200, { 'Content-Type': type || 'audio/mpeg', 'Content-Length': buf.length, 'Cache-Control': 'no-store' }); res.end(buf); };
    // 1) free Edge neural voices
    try {
      const vj = await (await fetch('https://freeapi.pro/api/voices')).json();
      const pool = (vj.voices || []).filter(v => String(v.edgeVoice || '').toLowerCase().startsWith(two));
      const rank = v => { const e = String(v.edgeVoice || ''); let sc = 0; if (/Neural/.test(e)) sc += 3; if (/^ar-SA/i.test(e)) sc += 3; if (/^ar-EG/i.test(e)) sc += 2; if (/Zariyah|Salma|Hamed|Amany/i.test(e)) sc += 2; return sc; };
      const best = pool.slice().sort((a, b) => rank(b) - rank(a))[0];
      const tr = await fetch('https://freeapi.pro/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voiceIndex: best ? best.index : 1 }) });
      const ct = tr.headers.get('content-type') || '';
      if (tr.ok && /audio/.test(ct)) return sendAudio(Buffer.from(await tr.arrayBuffer()), ct);
    } catch (e) {}
    // 2) public edge tts fallback
    try {
      const zr = await fetch('https://zyraxonai.lovable.app/api/public/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, locale: two }) });
      const ct = zr.headers.get('content-type') || '';
      if (zr.ok && /audio/.test(ct)) return sendAudio(Buffer.from(await zr.arrayBuffer()), ct);
    } catch (e) {}
    // 3) google translate tts fallback
    try {
      const up = await fetch('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + encodeURIComponent(lang) + '&q=' + encodeURIComponent(text), { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36', 'Referer': 'https://translate.google.com/' } });
      if (!up.ok) return json(res, 502, { error: 'tts upstream ' + up.status });
      const buf = Buffer.from(await up.arrayBuffer());
      if (!buf.length) return json(res, 502, { error: 'tts empty' });
      return sendAudio(buf, 'audio/mpeg');
    } catch (e) { return json(res, 502, { error: 'tts failed' }); }
  }
  if (p === '/api/nvidia' && req.method === 'POST') {
    const body = await readBody(req);
    /* Only forward real provider model ids (vendor/model); placeholders from a stale client UI fall back. */
    const rawModel = String((body && body.model) || '').trim();
    const model = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(rawModel) ? rawModel : (process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    const key = String(req.headers['x-nv-key'] || '').trim() || nvChatKeyFor(model);
    if (!key) return json(res, 400, { error: 'NVIDIA key required' });
    const wantStream = !!body.stream;
    const jobId = String((body && body.jobId) || '').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,100);
    const jobKey = jobId ? ('chatjob:' + identityOf(req) + ':' + jobId) : '';
    const saveJob = async (obj) => { if (!jobKey) return; try { await DB.put(jobKey, JSON.stringify(obj)); } catch(e){} };
    const sendStored = (j) => {
      try {
        if (wantStream) {
          res.writeHead(200, { 'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-cache, no-transform', 'X-Accel-Buffering':'no' });
          res.write('data: ' + JSON.stringify({ choices:[{ delta:{ content: String(j.text || '') } }] }) + '\n\n');
          res.write('data: [DONE]\n\n');
          res.end();
        } else {
          res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
          res.end(JSON.stringify({ choices:[{ message:{ role:'assistant', content: String(j.text || '') } }] }));
        }
      } catch(e){}
    };
    /* 1) a job with this id already exists: never double-charge or start a second upstream run */
    if (jobKey) {
      let ex = null; try { const raw = await DB.get(jobKey); if (raw) ex = JSON.parse(raw); } catch(e){}
      if (ex && ex.status === 'done' && ex.text) return sendStored(ex);
      if (ex && ex.status === 'running' && (Date.now() - (+ex.started || 0)) < 420000) {
        const act = nvActiveJobs.get(jobId);
        if (act) { if (ex.credits != null) { try { res.setHeader('x-nexa-credits', String(ex.credits)); } catch(e){} } return nvAttach(res, req, act, wantStream); }
      }
    }
    const meter = await consumeCredit(req, 1);
    if (!meter.ok) return json(res, meter.status, { error: meter.error, plan: meter.plan, credits: meter.credits, limit: meter.limit, upgrade: true });
    if (meter.credits != null) res.setHeader('x-nexa-credits', String(meter.credits));
    res.setHeader('x-nexa-plan', meter.plan || 'free');
    if (jobKey) await saveJob({ status:'running', jobId, started: Date.now(), credits: meter.credits == null ? null : meter.credits, model });
    const payload = Object.assign({}, body, { model, reasoning_effort: body.reasoning_effort || 'high', chat_template_kwargs: body.chat_template_kwargs || { enable_thinking: true } });
    delete payload.jobId; delete payload.stream;
    const st = nvStartChat({ jobId, key, payload, model, wantStream, saveJob });
    return nvAttach(res, req, st, wantStream);
  }

  if (p === '/api/imggen' && req.method === 'POST') {
    const meter = await consumeCredit(req, 5);
    if (!meter.ok) return json(res, meter.status, { error: meter.error, plan: meter.plan, credits: meter.credits, limit: meter.limit, upgrade: true });
    const body = await readBody(req);
    // ---- NVIDIA FLUX cloud image (uses the server-held key) ----
    try {
      const nvKey = process.env.NVIDIA_FLUX_KEY || loadNvKey();
      if (nvKey && String(body.prompt || '').trim() && Date.now() > (+global.__imgCloudSkipUntil || 0)) {
        const up2 = await fetch('https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux-3-image-klein', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + nvKey, Accept: 'application/json' },
          body: JSON.stringify({ prompt: String(body.prompt || '').slice(0, 1200), width: body.width || 512, height: body.height || 512, steps: Math.max(1, Math.min(50, +(body.steps || 4))), cfg_scale: 3.5 })
        });
        const t2 = await up2.text();
        if (up2.ok) {
          let j2 = null; try { j2 = JSON.parse(t2); } catch (e) {}
          let b64 = '', fr = '';
          if (j2) {
            if (typeof j2.image === 'string') b64 = j2.image;
            else if (j2.artifacts && j2.artifacts[0]) { b64 = j2.artifacts[0].base64 || j2.artifacts[0].image || ''; fr = String(j2.artifacts[0].finishReason || '').toUpperCase(); }
            else if (Array.isArray(j2.data) && j2.data[0]) b64 = j2.data[0].b64_json || '';
          }
          if (fr && fr !== 'SUCCESS' && fr !== 'STOP') {
            global.__imgCloudSkipUntil = Date.now() + 10 * 60 * 1000;
            return json(res, 422, { error: 'مولّد الصور السحابي يرفض الطلبات حالياً (' + fr + ') — سيُستخدم بديل تلقائي.', filtered: true });
          }
          if (b64) {
            if (!/^data:/.test(b64)) b64 = 'data:image/png;base64,' + b64;
            const rawLen = String(b64).replace(/^data:[^,]+,/, '').length;
            if (rawLen > 12000) return json(res, 200, { image: b64, source: 'NVIDIA FLUX 3 Klein' });
            return json(res, 502, { error: 'النموذج السحابي للصور أعاد صورة فارغة حالياً. جرّب لاحقاً أو استخدم المولّد المحلي على جهازك.' });
          }
        }
      }
    } catch (e) {}
    const call = () => fetch('http://127.0.0.1:8010/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let up = null;
    try { up = await call(); } catch (e) { up = null; }
    if (!up) {
      if (!global.__imgProc) {
        try {
          global.__imgProc = spawn('python', ['imggen.py'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true });
          global.__imgProc.unref();
        } catch (e) {}
      }
      return json(res, 503, { error: 'مولّد الصور يُشغَّل الآن على جهازك...', starting: true });
    }
    const text = await up.text();
    res.writeHead(up.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(text);
  }

  if (p === '/api/websearch') {
    const q = u.searchParams.get('q') || '';
    if (!q.trim()) return json(res, 400, { error: 'query required' });
    const results = [];
    const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'ar,en;q=0.8' };
    const clean = s => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const decode = href => {
      try {
        if (href.startsWith('//duckduckgo.com/l/')) { const t = new URL('https:' + href).searchParams.get('uddg'); if (t) return t; }
      } catch(e) {}
      return href.startsWith('//') ? 'https:' + href : href;
    };
    const searxInstances = ['https://searx.be', 'https://search.inetol.net', 'https://opnxng.com', 'https://priv.au', 'https://baresearch.org'];
    for (const base of searxInstances) {
      if (results.length >= 5) break;
      try {
        const r = await fetch(base + '/search?q=' + encodeURIComponent(q) + '&language=ar', { headers: UA, signal: AbortSignal.timeout(8000) });
        if (!r.ok) continue;
        const html = await r.text();
        const re = /<article[^>]*class="[^"]*result[^"]*"[\s\S]*?<a[^>]+href="([^"]+)"[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?(?:<p[^>]*class="[^"]*content[^"]*"[^>]*>([\s\S]*?)<\/p>)?/g;
        for (const m of [...html.matchAll(re)].slice(0, 6)) {
          const title = clean(m[2]);
          if (title && /^https?:/.test(m[1])) results.push({ source: 'SearXNG', title, extract: clean(m[3] || '').slice(0, 300), url: m[1] });
        }
      } catch(e) {}
    }
    try {
      const r = await fetch('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&format=rss&setlang=ar', { headers: UA, signal: AbortSignal.timeout(9000) });
      const xml = await r.text();
      const cleanRss = s => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
      for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 8)) {
        const g = tag => (m[1].match(new RegExp('<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>')) || [])[1] || '';
        const title = cleanRss(g('title')), link = cleanRss(g('link')), desc = cleanRss(g('description'));
        if (title && /^https?:/.test(link)) results.push({ source: 'Bing', title, extract: desc.slice(0, 300), url: link });
      }
    } catch(e) {}
    try {
      const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), { headers: UA, signal: AbortSignal.timeout(9000) });
      const html = await r.text();
      const re = /<a rel="nofollow" class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>)/g;
      for (const m of [...html.matchAll(re)].slice(0, 8)) {
        const url = decode(m[1]);
        const title = clean(m[2]);
        const snippet = clean(m[3] || '');
        if (title && /^https?:/.test(url)) results.push({ source: 'DuckDuckGo', title, extract: snippet.slice(0, 300), url });
      }
    } catch(e) {}
    if (results.length < 20) {
      try {
        const r = await fetch('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=ar', { headers: UA, signal: AbortSignal.timeout(9000) });
        const html = await r.text();
        const re = /<li class="b_algo"[\s\S]*?<h2><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h2>([\s\S]*?)<\/li>/g;
        const realUrl = href => {
          try {
            if (href.includes('bing.com/ck/a')) {
              const uu = new URL(href.replace(/&amp;/g, '&')).searchParams.get('u') || '';
              if (uu.startsWith('a1')) {
                let b64 = uu.slice(2).replace(/-/g, '+').replace(/_/g, '/');
                while (b64.length % 4) b64 += '=';
                return Buffer.from(b64, 'base64').toString('utf8');
              }
            }
          } catch(e) {}
          return href;
        };
        for (const m of [...html.matchAll(re)].slice(0, 8)) {
          const title = clean(m[2]);
          const snippet = clean(m[3]).slice(0, 300);
          const url = realUrl(m[1]);
          if (title && /^https?:/.test(url)) results.push({ source: 'Bing', title, extract: snippet, url });
        }
      } catch(e) {}
    }
    const qTok = q.toLowerCase().replace(/[^\w\u0600-\u06FF\s]/g, ' ').split(/\s+/).filter(w => w.length > 2);
    const ranked = results.map(r => {
      const hay = ((r.title || '') + ' ' + (r.extract || '') + ' ' + (r.url || '')).toLowerCase();
      const score = qTok.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
      return { r, score };
    }).filter(x => !qTok.length || x.score > 0).sort((a, b) => b.score - a.score).map(x => x.r);
    return json(res, 200, { query: q, results: ranked });
  }
  // ---- WEB SEARCH + URL READER ----
  if (p === '/api/search') {
    const q = u.searchParams.get('q') || '';
    if (!q.trim()) return json(res, 400, { error: 'query required' });
    const results = [];
    for (const wiki of ['ar','en']) {
      try {
        const url = 'https://'+wiki+'.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(q)+'&gsrlimit=4&prop=extracts&exintro=1&explaintext=1&format=json';
        const r = await fetch(url, { signal: AbortSignal.timeout(7000), headers: { 'User-Agent': 'NEXA-local/1.0' } });
        if (!r.ok) continue;
        const j = await r.json();
        for (const pg of Object.values(j.query?.pages || {})) if (pg.extract) results.push({ source: wiki === 'ar' ? 'ويكيبيديا العربية' : 'Wikipedia (EN)', title: pg.title, extract: pg.extract.replace(/\s+/g,' ').slice(0,300), url: 'https://'+wiki+'.wikipedia.org/wiki/'+encodeURIComponent(pg.title.replace(/ /g,'_')) });
      } catch(e){}
      if (results.filter(x => x.source.includes('العربية')).length >= 3) break;
    }
    return json(res, 200, { query: q, results });
  }
  if (p === '/api/news') {
    const q = u.searchParams.get('q') || 'تقنية';
    try {
      const r = await fetch('https://news.google.com/rss/search?q='+encodeURIComponent(q)+'&hl=ar&gl=SA&ceid=SA:ar', { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      const xml = await r.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 10).map(m => {
        const g = tag => (m[1].match(new RegExp('<'+tag+'>([\\s\\S]*?)<\\/'+tag+'>'))||[])[1]||'';
        const clean = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]+>/g,'').trim();
        return { title: clean(g('title')), link: g('link').trim(), date: g('pubDate').trim(), source: clean(g('source')) || 'Google News' };
      }).filter(i => i.title && i.link);
      return json(res, 200, { query: q, results: items });
    } catch(e) { return json(res, 200, { query: q, results: [], error: e.message }); }
  }
  /* NEXA platform browser: safe server-side web proxy (pages open inside the platform even if the site blocks iframes) */
  if ((p === '/api/webpage' || p === '/api/webpage/') && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!WEBPROXY) return json(res, 500, { error: 'web proxy unavailable' });
    if (u.searchParams.get('format') === 'json') return WEBPROXY.readPage(req, res, u, { json });
    return WEBPROXY.proxyPage(req, res, u, { json });
  }
  if (p === '/api/readpage' && req.method === 'GET') {
    if (!WEBPROXY) return json(res, 500, { error: 'web proxy unavailable' });
    return WEBPROXY.readPage(req, res, u, { json });
  }
  if (p === '/api/read') {
    const target = u.searchParams.get('url') || '';
    let parsed; try { parsed = new URL(target); } catch(e){ return json(res, 400, { error: 'invalid url' }); }
    if (!/^https?:$/.test(parsed.protocol) || isPrivateHost(parsed.hostname)) return json(res, 403, { error: 'only public http(s) urls are allowed' });
    try {
      const r = await fetch(parsed.href, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NEXA-local)' } });
      const raw = await r.text();
      const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]?.trim() || parsed.hostname;
      const text = raw.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ')
        .replace(/&(nbsp|amp|lt|gt|quot|#\d+);/gi,' ').replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim().slice(0, 20000);
      return json(res, 200, { url: parsed.href, title, text });
    } catch(e) { return json(res, 502, { error: 'fetch failed: '+e.message }); }
  }
  // ---- PC CONTROL ----
  if (p === '/api/windows') {
    const r = await ps('Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress', 20000);
    let list = []; try { list = JSON.parse(r.out || '[]'); } catch(e){} if (!Array.isArray(list)) list = [list];
    return json(res, 200, { windows: list.filter(w => w && w.MainWindowTitle) });
  }
  if (p === '/api/focus' && req.method === 'POST') {
    const { pid } = await readBody(req);
    if (!Number.isInteger(+pid)) return json(res, 400, { error: 'pid required' });
    const r = await ps('(New-Object -ComObject WScript.Shell).AppActivate('+ (+pid) +')', 15000);
    return json(res, 200, { ok: /True/i.test(r.out), raw: r.out || r.err });
  }
  if (p === '/api/processes') {
    const r = await ps('Get-Process | Sort-Object WorkingSet -Descending | Select-Object -First 12 Name, Id, @{n="MB";e={[math]::Round($_.WorkingSet/1MB)}} | ConvertTo-Json -Compress', 20000);
    let list = []; try { list = JSON.parse(r.out || '[]'); } catch(e){} if (!Array.isArray(list)) list = [list];
    return json(res, 200, { processes: list });
  }
  if (p === '/api/clipboard' && req.method === 'GET') {
    const r = await ps('Get-Clipboard -Raw', 15000);
    return json(res, 200, { text: r.out.slice(0, 100000) });
  }
  if (p === '/api/clipboard' && req.method === 'POST') {
    const { text } = await readBody(req);
    const b64 = Buffer.from(String(text||''),'utf8').toString('base64');
    const r = await ps('[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(\''+b64+'\')) | Set-Clipboard', 15000);
    return json(res, 200, { ok: r.code === 0, err: r.err });
  }
  if (p === '/api/open' && req.method === 'POST') {
    const { target } = await readBody(req);
    if (!target || typeof target !== 'string') return json(res, 400, { error: 'target required' });
    const b64 = Buffer.from(target,'utf8').toString('base64');
    const r = await ps('Start-Process ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(\''+b64+'\')))', 15000);
    return json(res, 200, { ok: r.code === 0, err: r.err.slice(0,400) });
  }
  if (p === '/api/exec' && req.method === 'POST') {
    const { cmd, confirm } = await readBody(req);
    if (!cmd || typeof cmd !== 'string') return json(res, 400, { error: 'cmd required' });
    // rate limit: max 30 commands per minute
    const now = Date.now();
    while (execTimes.length && now - execTimes[0] > 60000) execTimes.shift();
    if (execTimes.length >= 30) return json(res, 429, { error: 'عدد الأوامر كبير — انتظر دقيقة' });
    execTimes.push(now);
    // dangerous commands need an explicit second confirmation from the user
    if (DANGEROUS.test(cmd) && confirm !== true) {
      logCommand(cmd, 'blocked');
      return json(res, 428, { error: 'أمر خطير يتطلب تأكيداً صريحاً', needsConfirm: true });
    }
    const r = await ps(cmd, 60000);
    logCommand(cmd, r.code);
    return json(res, 200, { code: r.code, out: r.out.slice(0, 50000), err: r.err.slice(0, 20000) });
  }
  if (p === '/api/commandlog') {
    let log = '';
    try { log = fs.readFileSync(path.join(ROOT, 'commands.log'), 'utf8').split('\n').slice(-80).join('\n'); } catch(e) {}
    return json(res, 200, { log });
  }
  if (p === '/api/screenshot') {
    const file = 'shot-'+Date.now()+'.png', full = path.join(SHOTS, file).replace(/\\/g,'\\\\');
    const r = await ps('Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save(\''+full+'\',[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); "OK"', 30000);
    if (r.code !== 0 || !fs.existsSync(path.join(SHOTS,file))) return json(res, 500, { error: r.err.slice(0,500) || 'capture failed' });
    return json(res, 200, { url: '/.shots/'+file });
  }
  // ---- AGENT BRIDGE (mission mode) ----
  if (p === '/api/pc' && req.method === 'POST') {
    if (!pcRateOk()) return json(res, 429, { ok: false, error: 'عدد العمليات كبير — انتظر لحظة' });
    const body = await readBody(req);
    const op = String(body.op || '');
    try {
      if (op === 'env') {
        fs.mkdirSync(NEXA_WORK, { recursive: true });
        return json(res, 200, { ok: true, home: os.homedir(), desktop: desktopDir(), workspace: NEXA_WORK, platform: os.platform() + ' ' + os.arch(), host: os.hostname(), node: process.version, date: new Date().toISOString() });
      }
      if (op === 'kill') {
        try {
          if (activeChild && activeChild.pid) {
            const pid = activeChild.pid;
            const k = spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
            activeChild = null;
            logCommand('kill ' + pid, k.status === 0 ? 0 : 1);
            return json(res, 200, { ok: k.status === 0, killed: pid, out: String((k.stdout || '') + (k.stderr || '')).slice(0, 500) });
          }
          return json(res, 200, { ok: true, killed: 0, out: 'لا أمر جارٍ حالياً' });
        } catch (e) { return json(res, 500, { ok: false, error: String(e.message || e).slice(0, 300) }); }
      }
      if (op === 'run') {
        const cmd = String(body.cmd || '');
        if (!cmd.trim()) return json(res, 400, { ok: false, error: 'cmd مطلوب' });
        if (DANGEROUS.test(cmd) && body.confirm !== true) {
          logCommand(cmd, 'blocked');
          return json(res, 428, { ok: false, needsConfirm: true, error: 'أمر خطير يتطلب تأكيداً صريحاً: أعد المحاولة مع "confirm":true فقط إذا طلب المستخدم ذلك صراحةً' });
        }
        const r = await ps(cmd, Math.max(5000, Math.min(+body.timeout || 90000, 300000)));
        logCommand(cmd, r.code);
        return json(res, 200, { ok: r.code === 0, code: r.code, out: r.out.slice(0, 50000), err: r.err.slice(0, 20000) });
      }
      if (op === 'write') {
        const abs = pcPath(body.path);
        if (pcGuard(res, abs, body)) return;
        const buf = body.encoding === 'base64' ? Buffer.from(String(body.content || ''), 'base64') : Buffer.from(String(body.content == null ? '' : body.content), 'utf8');
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        const bk = body.append ? null : backupFile(abs);
        if (body.append) fs.appendFileSync(abs, buf); else fs.writeFileSync(abs, buf);
        logCommand((body.append ? 'append ' : 'write ') + abs, 0);
        return json(res, 200, { ok: true, path: abs, bytes: buf.length, total: fs.statSync(abs).size, backup: bk });
      }
      if (op === 'edit') {
        const abs = pcPath(body.path);
        if (pcGuard(res, abs, body)) return;
        if (!fs.existsSync(abs)) return json(res, 404, { ok: false, error: 'الملف غير موجود: ' + abs });
        const find = String(body.find == null ? '' : body.find);
        if (!find) return json(res, 400, { ok: false, error: 'find مطلوب (النص المراد استبداله)' });
        const text = fs.readFileSync(abs, 'utf8');
        const count = text.split(find).length - 1;
        if (!count) return json(res, 400, { ok: false, error: 'النص المراد استبداله غير موجود في الملف — اقرأه أولاً بـ read وتأكد من التطابق الحرفي' });
        if (count > 1 && body.all !== true) return json(res, 400, { ok: false, error: 'النص موجود ' + count + ' مرات — أضف سياقاً أطول أو all:true لاستبدالها كلها' });
        const repl = String(body.replace == null ? '' : body.replace);
        const next = body.all === true ? text.split(find).join(repl) : text.replace(find, repl);
        const bk = backupFile(abs);
        fs.writeFileSync(abs, next, 'utf8');
        logCommand('edit ' + abs + ' (' + (body.all === true ? count : 1) + ')', 0);
        return json(res, 200, { ok: true, path: abs, replaced: body.all === true ? count : 1, occurrences: count, bytes: Buffer.byteLength(next, 'utf8'), backup: bk });
      }
      if (op === 'zip') {
        const src = pcPath(body.path);
        if (pcGuard(res, src, body)) return;
        if (!fs.existsSync(src)) return json(res, 404, { ok: false, error: 'المسار غير موجود: ' + src });
        if (!fs.statSync(src).isDirectory()) return json(res, 400, { ok: false, error: 'تصدير ZIP يدعم المجلدات فقط' });
        const out = body.out ? pcPath(body.out) : src.replace(/[\\/]+$/, '') + '.zip';
        if (pcGuard(res, out, body)) return;
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const b64 = v => Buffer.from(String(v), 'utf8').toString('base64');
        const cmd = "Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(src) + "')), [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(out) + "')))";
        const r = await ps(cmd, 60000);
        if (r.code !== 0) return json(res, 500, { ok: false, error: (r.err || r.out || '').slice(0, 400) || 'فشل الضغط' });
        logCommand('zip ' + src, 0);
        return json(res, 200, { ok: true, path: out, src, bytes: fs.statSync(out).size });
      }
      if (op === 'diff') {
        let aText = null, bText = null;
        if (body.a != null && body.b != null) { aText = String(body.a); bText = String(body.b); }
        else if (body.path) {
          const abs = pcPath(body.path);
          if (!fs.existsSync(abs)) return json(res, 404, { ok: false, error: 'الملف غير موجود: ' + abs });
          aText = fs.readFileSync(abs, 'utf8');
          bText = body.content != null ? String(body.content) : '';
        } else return json(res, 400, { ok: false, error: 'مرّر path+content أو a+b' });
        return json(res, 200, { ok: true, before: aText.length, after: bText.length, ...lineDiff(aText, bText) });
      }
      if (op === 'backups') {
        const abs = pcPath(body.path);
        const rel = abs.replace(/^([A-Za-z]):/, '$1').split(/[\\/]+/).filter(Boolean).join(path.sep);
        const dir = path.join(BACKUPS, rel);
        if (!fs.existsSync(dir)) return json(res, 200, { ok: true, path: abs, backups: [] });
        const backups = fs.readdirSync(dir).filter(f => f.endsWith('.bak')).map(f => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, time: st.mtimeMs }; }).sort((a, b) => b.time - a.time).slice(0, 50);
        return json(res, 200, { ok: true, path: abs, dir, backups });
      }
      if (op === 'restore') {
        const abs = pcPath(body.path);
        if (pcGuard(res, abs, body)) return;
        const rel = abs.replace(/^([A-Za-z]):/, '$1').split(/[\\/]+/).filter(Boolean).join(path.sep);
        const dir = path.join(BACKUPS, rel);
        if (!fs.existsSync(dir)) return json(res, 404, { ok: false, error: 'لا توجد نسخ احتياطية لهذا المسار' });
        const files = fs.readdirSync(dir).filter(f => f.endsWith('.bak')).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
        if (!files.length) return json(res, 404, { ok: false, error: 'لا توجد نسخ احتياطية لهذا المسار' });
        const pick = body.backup ? files.find(x => x.f === String(body.backup)) : files[0];
        if (!pick) return json(res, 404, { ok: false, error: 'النسخة المطلوبة غير موجودة' });
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.copyFileSync(path.join(dir, pick.f), abs);
        logCommand('restore ' + abs + ' <- ' + pick.f, 0);
        return json(res, 200, { ok: true, path: abs, restored: pick.f, bytes: fs.statSync(abs).size });
      }
      if (op === 'read') {
        const abs = pcPath(body.path);
        if (!fs.existsSync(abs)) return json(res, 404, { ok: false, error: 'الملف غير موجود: ' + abs });
        const st = fs.statSync(abs);
        if (!st.isFile()) return json(res, 400, { ok: false, error: 'ليس ملفاً: ' + abs });
        const text = fs.readFileSync(abs, 'utf8');
        return json(res, 200, { ok: true, path: abs, bytes: st.size, text: text.slice(0, 40000), truncated: text.length > 40000 });
      }
      if (op === 'list') {
        const abs = pcPath(body.path);
        if (!fs.existsSync(abs)) return json(res, 404, { ok: false, error: 'المسار غير موجود: ' + abs });
        const st = fs.statSync(abs);
        if (!st.isDirectory()) return json(res, 400, { ok: false, error: 'ليس مجلداً: ' + abs });
        const entries = fs.readdirSync(abs, { withFileTypes: true }).slice(0, 500).map(d => {
          let size = 0, modified = 0;
          try { const s2 = fs.statSync(path.join(abs, d.name)); size = s2.size; modified = s2.mtimeMs; } catch(e){}
          return { name: d.name, dir: d.isDirectory(), size, modified };
        }).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
        return json(res, 200, { ok: true, path: abs, entries });
      }
      if (op === 'open') {
        const target = String(body.target || '').trim();
        if (!target) return json(res, 400, { ok: false, error: 'target مطلوب' });
        const b64 = v => Buffer.from(String(v), 'utf8').toString('base64');
        let cmd = "Start-Process -FilePath ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(target) + "')))";
        if (body.args) cmd += " -ArgumentList ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(String(body.args)) + "')))";
        if (body.cwd) cmd += " -WorkingDirectory ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(pcPath(body.cwd)) + "')))";
        const r = await ps(cmd, 20000);
        return json(res, 200, { ok: r.code === 0, target, err: r.err.slice(0, 400) });
      }
      if (op === 'screenshot') {
        const shot = await captureScreenPng({ grid: body.grid === undefined ? false : body.grid, x: body.x, y: body.y, w: body.w, h: body.h });
        return json(res, 200, { ok: true, ...shot });
      }
      if (op === 'screen') {
        const r = await runBridge({ mode: 'screen' }, 15000);
        let info = null; try { info = JSON.parse(r.out || ''); } catch (e) {}
        if (!info) return json(res, 500, { ok: false, error: (r.err || r.out || '').slice(0, 400) || 'screen failed' });
        return json(res, 200, { ok: true, ...info });
      }
      if (op === 'active') {
        const r = await runBridge({ mode: 'active' }, 15000);
        const out = String(r.out || '').trim().replace(/^OK:/, '');
        const parts = out.split('|'); const cur = String(parts.pop() || '').split(',');
        return json(res, 200, { ok: r.code === 0, pid: +parts[0] || 0, process: parts[1] || '', title: parts.slice(2).join('|'), cursor: { x: +cur[0] || 0, y: +cur[1] || 0 } });
      }
      if (op === 'windows') {
        const r = await ps('Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress', 20000);
        let list = []; try { list = JSON.parse(r.out || '[]'); } catch(e){} if (!Array.isArray(list)) list = [list];
        return json(res, 200, { ok: true, windows: list.filter(w => w && w.MainWindowTitle) });
      }
      if (op === 'focus') {
        const payload = { mode: 'focus', state: body.state === 'max' ? 3 : body.state === 'min' ? 6 : 0 };
        if (body.pid != null && body.pid !== '' && Number.isFinite(+body.pid)) payload.pid = +body.pid;
        else if (body.title) payload.title = String(body.title).slice(0, 120);
        else return json(res, 400, { ok: false, error: 'pid أو title مطلوب' });
        const r = await runBridge(payload, 15000);
        const out = String(r.out || '').trim();
        if (out.startsWith('OK:')) { const parts = out.slice(3).split('|'); return json(res, 200, { ok: true, pid: +parts[0], process: parts[1] || '', title: parts.slice(2).join('|') }); }
        return json(res, 200, { ok: false, raw: (r.err || out).slice(0, 400) });
      }
      if (op === 'waitwindow') {
        const title = String(body.title || '').slice(0, 200); if (!title) return json(res, 400, { ok: false, error: 'title مطلوب' });
        const timeout = Math.max(300, Math.min(+body.timeout || 15000, 60000));
        const r = await runBridge({ mode: 'waitwindow', title, timeout }, timeout + 8000);
        const out = String(r.out || '').trim();
        if (out.startsWith('OK:')) { const parts = out.slice(3).split('|'); return json(res, 200, { ok: true, found: true, pid: +parts[0], process: parts[1] || '', title: parts.slice(2).join('|') }); }
        return json(res, 200, { ok: true, found: false });
      }
      if (op === 'clipboard') {
        if (String(body.action || 'get') === 'set') {
          const b64 = Buffer.from(String(body.text || ''), 'utf8').toString('base64');
          const r = await ps("[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "')) | Set-Clipboard", 15000);
          return json(res, 200, { ok: r.code === 0, err: r.err });
        }
        const r = await ps('Get-Clipboard -Raw', 15000);
        return json(res, 200, { ok: true, text: (r.out || '').slice(0, 100000) });
      }
      if (op === 'ui') {
        let steps;
        try {
          if (Array.isArray(body.steps)) steps = body.steps.slice(0, 60).map(normUiStep);
          else steps = [normUiStep(body)];
        } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
        if (!steps.length) return json(res, 400, { ok: false, error: 'لا توجد حركات' });
        const waitSum = steps.reduce((a, s) => a + (s.ms || 0) + (s.after || 0) + (s.duration || 0), 0);
        const r = await runBridge({ mode: 'ui', steps }, Math.max(15000, Math.min(180000, 9000 + waitSum)));
        logCommand('ui ' + steps.map(s => s.action).join(','), r.code);
        const ok = r.code === 0 && String(r.out || '').startsWith('OK:');
        return json(res, 200, { ok, count: steps.length, actions: [...new Set(steps.map(s => s.action))], out: String(r.out || '').slice(0, 2000), err: String(r.err || '').slice(0, 2000) });
      }
      if (op === 'uia') {
        const payload = { mode: 'uia', action: body.action || 'tree', name: body.name, id: body.id, type: body.type, max: body.max, depth: body.depth, pid: body.pid, title: body.title, text: body.text, keys: body.keys, timeout: body.timeout };
        const r = await runBridge(payload, Math.max(15000, Math.min(+body.timeout || 30000, 70000)));
        let info = null; try { info = JSON.parse(r.out || ''); } catch (e) {}
        if (!info) {
          const raw = String(r.out || r.err || '').trim();
          if (raw.startsWith('ERR:')) return json(res, 200, { ok: false, error: raw.slice(4) });
          return json(res, 500, { ok: false, error: raw.slice(0, 500) || 'uia failed' });
        }
        return json(res, 200, info);
      }
      if (op === 'ocr') {
        let img = body.path ? pcPath(body.path) : null;
        let shot = null;
        if (!img) { shot = await captureScreenPng({ grid: false, x: body.x, y: body.y, w: body.w, h: body.h }); img = shot.path; }
        const r = await runBridge({ mode: 'ocr', path: img, lang: body.lang }, 45000);
        let info = null; try { info = JSON.parse(r.out || ''); } catch (e) {}
        if (!info) {
          const raw = String(r.out || r.err || '').trim();
          if (raw.startsWith('ERR:')) return json(res, 200, { ok: false, error: raw.slice(4), image: shot && shot.url });
          return json(res, 500, { ok: false, error: raw.slice(0, 500) || 'ocr failed' });
        }
        return json(res, 200, { ...info, image: shot ? shot.url : undefined });
      }
      if (op === 'web') {
        let web; try { web = require('./nexa-web.js'); } catch (e) { return json(res, 500, { ok: false, out: 'وحدة متصفح الوكيل غير متاحة: ' + e.message }); }
        const r = await web.webOp(body);
        if (['open', 'click', 'fill', 'press'].includes(String(body.action || ''))) logCommand('web ' + body.action + ' ' + String(body.url || body.text || body.selector || '').slice(0, 120), r && r.ok ? 0 : 1);
        return json(res, 200, r);
      }
      return json(res, 400, { ok: false, error: 'عملية غير معروفة: ' + op });
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message });
    }
  }
  // ---- LOCAL MODELS (Ollama) ----
  if (p === '/api/ollama/models') {
    try { const r = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(4000) }); const j = await r.json();
      return json(res, 200, { running: true, models: (j.models||[]).map(m => ({ name: m.name, sizeGB: +(m.size/1e9).toFixed(2), modified: m.modified_at })) });
    } catch(e) { return json(res, 200, { running: false, models: [] }); }
  }
  if (p === '/api/ollama/pull' && req.method === 'POST') {
    const { name } = await readBody(req);
    if (!name) return json(res, 400, { error: 'name required' });
    const id = crypto.randomBytes(6).toString('hex');
    const job = { log: 'بدء تنزيل '+name+' ...\n', done: false, ok: false, name };
    jobs.set(id, job);
    const child = spawn('ollama', ['pull', name], { shell: true, windowsHide: true });
    child.stdout.on('data', d => job.log += d.toString());
    child.stderr.on('data', d => job.log += d.toString());
    child.on('close', c => { job.done = true; job.ok = c === 0; job.log += c === 0 ? '\nاكتمل التنزيل ✓' : '\nفشل التنزيل (رمز '+c+')'; });
    return json(res, 200, { id });
  }
  if (p.startsWith('/api/ollama/pull/') && req.method === 'GET') {
    const job = jobs.get(p.split('/').pop());
    if (!job) return json(res, 404, { error: 'no such job' });
    return json(res, 200, { log: job.log.slice(-6000), done: job.done, ok: job.ok });
  }
  if (p === '/api/ollama/delete' && req.method === 'POST') {
    const { name } = await readBody(req);
    if (!name) return json(res, 400, { error: 'name required' });
    const r = await sh('ollama rm "'+name.replace(/"/g,'')+'"', 60000);
    return json(res, 200, { ok: r.code === 0, out: r.out || r.err });
  }
  if (p === '/api/publish' && req.method === 'POST') {
    const { token, site, zipBase64 } = await readBody(req);
    if (!token || !zipBase64) return json(res, 400, { error: 'توكن Netlify وحزمة التطبيق مطلوبان' });
    const name = String(site || 'nexa-app').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 50) || 'nexa-app';
    try {
      const list = await fetch('https://api.netlify.com/api/v1/sites?per_page=100', { headers: { Authorization: 'Bearer ' + token } });
      if (!list.ok) throw new Error('فشل التحقق من توكن Netlify (HTTP ' + list.status + ')');
      const sites = await list.json();
      const found = sites.find(s => s.name === name);
      let siteId = found ? found.id : '';
      if (!siteId) {
        const cr = await fetch('https://api.netlify.com/api/v1/sites', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
        const cj = await cr.json();
        if (!cr.ok) throw new Error(cj.message || 'تعذّر إنشاء الموقع');
        siteId = cj.id;
      }
      const dep = await fetch('https://api.netlify.com/api/v1/sites/' + siteId + '/deploys', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/zip' },
        body: Buffer.from(zipBase64, 'base64')
      });
      const dj = await dep.json();
      if (!dep.ok) throw new Error(dj.message || 'فشل النشر');
      logCommand('publish ' + name, 0);
      return json(res, 200, { url: dj.ssl_url || dj.url || ('https://' + name + '.netlify.app') });
    } catch (e) { return json(res, 502, { error: e.message }); }
  }
  if (NX30) {
    try {
      const handled = await NX30.route({ req, res, u, p, json, readBody, DB, currentUser, identityOf, consumeCredit, planOf, limitOf, userRecord, saveUser, OWNER_EMAILS, ACCESS_PASSWORD, TOKEN, loadNvKey, logCommand, revokeSessions, userCookieHeader, verifyTotp, cookieTs });
      if (handled) return;
    } catch (e) { return json(res, e.httpStatus || 500, { error: String(e.message || e).slice(0, 300) }); }
  }
  return json(res, 404, { error: 'unknown api' });
}

const dbReady = DB.init(ROOT).then(async s => {
  console.log('NEXA database:', s.backend, s.cloud ? '(cloud)' : (s.file || ''));
  try {
    const rv = await DB.get('server:revoked');
    if (rv) { const o = JSON.parse(rv); for (const [k, v] of Object.entries(o || {})) revokedAt.set(String(k).toLowerCase(), +v || 0); }
  } catch (e) {}
  try {
    if (!fs.existsSync(NVKEY_FILE)) {
      const b64 = await DB.get('server:nvkey_enc');
      if (b64) { fs.mkdirSync(path.dirname(NVKEY_FILE), { recursive: true }); fs.writeFileSync(NVKEY_FILE, Buffer.from(b64, 'base64')); console.log('[nvkey] restored from cloud database'); }
    }
  } catch (e) {}
  return s;
}).catch(e => { console.error('[db]', e.message); return null; });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || '/', 'http://'+HOST+':'+PORT);
  /* ---- Google sign-in (needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env) ---- */
  if (u.pathname === '/__auth/google' && req.method === 'GET') {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      res.writeHead(501, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!DOCTYPE html><html lang="ar" dir="rtl"><body style="font-family:sans-serif;padding:40px;line-height:1.8"><h2>الدخول بجوجل غير مُفعّل بعد</h2><p>أضف <code>GOOGLE_CLIENT_ID</code> و<code>GOOGLE_CLIENT_SECRET</code> إلى إعدادات الخادم، وعنوان إعادة التوجيه المسموح في Google Cloud Console:</p><pre style="background:#eee;padding:10px;border-radius:8px">' + reqBaseUrl(req) + '/__auth/google/callback</pre><p><a href="/">عودة للمنصة</a></p></body></html>');
    }
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, Date.now());
    for (const [k, v] of oauthStates) if (Date.now() - v > 600000) oauthStates.delete(k);
    const redirect = encodeURIComponent(reqBaseUrl(req) + '/__auth/google/callback');
    res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(GOOGLE_CLIENT_ID) + '&redirect_uri=' + redirect + '&response_type=code&scope=' + encodeURIComponent('openid email profile') + '&state=' + state + '&prompt=select_account' });
    return res.end();
  }
  if (u.pathname === '/__auth/google/callback' && req.method === 'GET') {
    const code = u.searchParams.get('code'), state = u.searchParams.get('state');
    const fail = msg => { res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!DOCTYPE html><html lang="ar" dir="rtl"><body style="font-family:sans-serif;padding:40px"><h2>تعذّر الدخول بجوجل</h2><p>' + msg + '</p><p><a href="/">عودة للمنصة</a></p></body></html>'); };
    if (!code || !state || !oauthStates.has(state)) return fail('طلب غير صالح أو منتهي الصلاحية — أعد المحاولة.');
    oauthStates.delete(state);
    try {
      const rr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: reqBaseUrl(req) + '/__auth/google/callback', grant_type: 'authorization_code' }) });
      const j = await rr.json();
      if (!rr.ok) return fail('رفضت جوجل الطلب: ' + String(j.error_description || j.error || '').slice(0, 200));
      let email = '', verified = true;
      try { const payload = JSON.parse(Buffer.from(String(j.id_token || '').split('.')[1] || '', 'base64url').toString('utf8')); email = String(payload.email || '').toLowerCase(); verified = payload.email_verified !== false; } catch (e) {}
      if (!email || !verified) return fail('لم يتحقق بريد جوجل.');
      // المنصة عامة: أي حساب Google موثّق يمكنه تسجيل الدخول.
      // لتقييد الوصول (وضع خاص) اضبط ALLOWED_EMAILS_ENFORCE=1 مع ALLOWED_EMAILS في البيئة.
      if (String(process.env.ALLOWED_EMAILS_ENFORCE || '').trim() === '1' && ALLOWED_EMAILS.length && !ALLOWED_EMAILS.includes(email)) {
        return fail('هذا البريد غير مسموح بالدخول: ' + email);
      }
      await recordLogin(email, req, 'google');
      res.writeHead(302, { 'Set-Cookie': [AUTH_COOKIE + '=' + authValue() + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800', userCookieHeader(email)], Location: '/' });
      return res.end();
    } catch (e) { return fail('خطأ في الاتصال بجوجل: ' + String(e.message).slice(0, 150)); }
  }
  const isBridgeCall = u.pathname === '/api/pc';
  if (u.pathname.startsWith('/s/') && (req.method === 'GET' || req.method === 'HEAD')) {
    if (NX30) return NX30.sharePage(res, req, u);
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('share viewer unavailable');
  }
  const origin = req.headers.origin;
  if (isBridgeCall && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-aios-token, x-bridge-key');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  }
  if (ACCESS_PASSWORD) {
    const publicAsset = req.method === 'GET' && ['/manifest.json', '/icon.svg', '/sw.js', '/favicon.ico'].includes(u.pathname);
    if (req.method === 'POST' && u.pathname === '/__login') {
      if (!loginRateOk(req)) return json(res, 429, { error: 'محاولات كثيرة خلال وقت قصير — انتظر دقيقة ثم أعد المحاولة' });
      const body = await readBody(req);
      const pass = String((body && body.password) || '');
      const ok = pass.length === ACCESS_PASSWORD.length && crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(ACCESS_PASSWORD));
      if (!ok) return json(res, 401, { error: 'كلمة المرور غير صحيحة' });
      try {
        const lu = await userRecord('owner@local');
        if (lu.totp && lu.totp.enabled) {
          const code = String((body && body.totp) || '').replace(/\s+/g, '').toUpperCase();
          const recIdx = (lu.totp.recovery || []).indexOf(crypto.createHash('sha256').update('rec:' + code).digest('hex'));
          if (!code) return json(res, 401, { error: 'أدخل رمز المصادقة الثنائية (6 أرقام) من تطبيق المصادقة', needTotp: true });
          if (!verifyTotp(lu.totp.secret, code) && recIdx < 0) return json(res, 401, { error: 'رمز المصادقة الثنائية غير صحيح', needTotp: true });
          if (recIdx >= 0) { lu.totp.recovery = lu.totp.recovery.filter((_, i) => i !== recIdx); await saveUser(lu); }
        }
      } catch (e) {}
      loginFails.delete(loginIp(req));
      await recordLogin('owner@local', req, 'password');
      const next = String((body && body.next) || '/');
      res.writeHead(200, { 'Set-Cookie': [AUTH_COOKIE + '=' + authValue() + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800', userCookieHeader('owner@local')], 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, next: next.startsWith('/') ? next : '/' }));
    }
    if (!isAuthorized(req) && !publicAsset && !(isBridgeCall && bridgeOk(req)) && !publicApi(u.pathname, req.method)) {
      const wantsHtml = /text\/html/.test(String(req.headers.accept || '')) || (req.method === 'GET' && !u.pathname.startsWith('/api/'));
      if (wantsHtml) return loginPage(res, 200, false);
      return json(res, 401, { error: 'unauthorized' });
    }
  }
  if (u.pathname.startsWith('/api/')) { try { return await api(req, res, u); } catch(e) { return json(res, 500, { error: e.message }); } }
  let urlPath = decodeURIComponent(u.pathname);
  if (urlPath.startsWith('/.nexa')) { res.writeHead(403); return res.end('Forbidden'); }
  /* preview route: serve the user's NEXA-Projects folder over HTTP so built apps behave exactly like production (ES modules, fetch, storage per origin) */
  if (urlPath === '/preview' || urlPath.startsWith('/preview/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, {'Allow':'GET, HEAD'}); return res.end('Method not allowed'); }
    let rel = urlPath.slice('/preview'.length).replace(/^\/+/, '');
    try { rel = decodeURIComponent(rel); } catch (e) {}
    if (!rel || rel.endsWith('/')) rel += 'index.html';
    const abs = path.resolve(NEXA_WORK, rel);
    if (!(abs === NEXA_WORK || abs.startsWith(NEXA_WORK + path.sep))) { res.writeHead(403); return res.end('Forbidden'); }
    return fs.readFile(abs, (err, data) => {
      if (err) { res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); return res.end('Not found: ' + rel); }
      const ext = path.extname(abs).toLowerCase();
      const extra = { '.mjs':'text/javascript; charset=utf-8', '.jsx':'text/javascript; charset=utf-8', '.ts':'text/javascript; charset=utf-8', '.txt':'text/plain; charset=utf-8', '.md':'text/markdown; charset=utf-8', '.csv':'text/csv; charset=utf-8', '.xml':'application/xml; charset=utf-8', '.wasm':'application/wasm', '.woff':'font/woff', '.woff2':'font/woff2', '.ttf':'font/ttf', '.otf':'font/otf', '.mp3':'audio/mpeg', '.wav':'audio/wav', '.mp4':'video/mp4', '.webm':'video/webm', '.gif':'image/gif' };
      res.writeHead(200, { 'Content-Type': MIME[ext] || extra[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  }
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    /* code + HTML must always revalidate so a fresh deploy/update is picked up immediately */
    const cc = ['.html', '.js', '.css', '.json'].includes(ext) ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cc });
    res.end(data);
  });
});
if (NX30) { try { NX30.init({ DB, json, readBody, currentUser, identityOf, consumeCredit, planOf, limitOf, userRecord, saveUser, OWNER_EMAILS, ACCESS_PASSWORD, TOKEN, loadNvKey, logCommand, revokeSessions, userCookieHeader, verifyTotp, cookieTs }); } catch (e) { console.error('[nx30] init', e.message); } }
/* NEXA_SAFE_ERRORS_V2 */
process.on('uncaughtException', e => { console.error('[uncaught]', e && e.message || e); });
process.on('unhandledRejection', e => { console.error('[unhandled]', e && e.message || e); });
server.listen(PORT, HOST, () => {
  const url = 'http://localhost:' + PORT;
  console.log('NEXA running at ' + url + '  (Ctrl+C to stop)');
  if (!process.env.NO_OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    setTimeout(() => exec(cmd, () => {}), 600);
  }
});
/* close the agent browser cleanly when the server stops so it never leaves a locked profile */
let shuttingDown = false;
async function shutdown(code) {
  if (shuttingDown) return; shuttingDown = true;
  try { await require('./nexa-web.js').closeAll(); } catch (e) {}
  try { await DB.close(); } catch (e) {}
  process.exit(code == null ? 0 : code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));
