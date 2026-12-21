// NEXA 30 — advanced cloud backend (pure Node built-ins + the shared KV DB).
// Everything here is real and DB-backed: handoff queue, notifications, scheduled cloud
// automations, signed share links, rewards/referrals, security (sessions + TOTP + vault),
// workspaces, second-brain notes, billing, developer platform (API keys, /api/v1/chat,
// webhooks, incoming hooks, custom HTTP tools) and Telegram/WhatsApp bot webhooks.
const crypto = require('crypto');

let C = null;          // shared context from start-server.js
let timer = null;
let tickBusy = false;

const NOW = () => Date.now();
const todayKey = d => { const x = d ? new Date(d) : new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const rid = (n) => crypto.randomBytes(n || 12).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, n || 12) || crypto.randomBytes(n || 12).toString('hex').slice(0, n || 12);
const low = s => String(s || '').trim().toLowerCase();
const httpErr = (status, msg, extra) => Object.assign(new Error(msg), { httpStatus: status, extra: extra || null });
const DEFAULT_NV_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

async function kvGet(DB, k, d) { try { const r = await DB.get(k); return r == null ? d : JSON.parse(r); } catch (e) { return d; } }
async function kvPut(DB, k, v) { try { await DB.put(k, JSON.stringify(v)); } catch (e) {} }

/* ---------- helpers ---------- */
async function pushNotif(c, email, n) {
  try {
    const key = 'ntf:' + low(email);
    const l = await kvGet(c.DB, key, []);
    const item = { id: rid(8), ts: NOW(), read: false, title: String(n.title || 'NEXA').slice(0, 140), body: String(n.body || '').slice(0, 700), kind: n.kind || 'info', link: n.link || '' };
    l.unshift(item);
    await kvPut(c.DB, key, l.slice(0, 80));
    return item;
  } catch (e) { return null; }
}

async function serverLLM(c, messages, opts) {
  opts = opts || {};
  let key = ''; try { key = c.loadNvKey(); } catch (e) {}
  if (!key) throw httpErr(503, 'مفتاح NVIDIA غير مهيأ على الخادم — أضفه مرة واحدة من إعدادات المنصة (يُحفظ مشفّراً) ثم أعد المحاولة.');
  let r;
  try {
    r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: opts.model || DEFAULT_NV_MODEL, messages, max_tokens: Math.max(64, Math.min(8192, +opts.maxTokens || 1400)), temperature: opts.temperature == null ? 0.6 : opts.temperature, ...(opts.stream ? { stream: true } : {}) }),
      signal: AbortSignal.timeout(opts.timeout || 90000)
    });
  } catch (e) { throw httpErr(502, 'تعذّر الوصول للنموذج السحابي: ' + String(e.message || e).slice(0, 120)); }
  if (opts.stream) return r;
  const text = await r.text();
  if (!r.ok) {
    let msg = 'HTTP ' + r.status; try { const j = JSON.parse(text); msg = j.error?.message || j.detail || j.error || msg; } catch (e) {}
    throw httpErr(502, 'النموذج السحابي رفض الطلب: ' + String(msg).slice(0, 200));
  }
  try { const j = JSON.parse(text); return j.choices?.[0]?.message?.content || j.choices?.[0]?.message?.reasoning_content || ''; } catch (e) { throw httpErr(502, 'استجابة غير صالحة من النموذج'); }
}

async function consumeFor(c, email, n) {
  if (!c.ACCESS_PASSWORD) return { ok: true, unlimited: true, plan: 'owner' };
  email = low(email); if (!email) return { ok: false, status: 401, error: 'unauthorized' };
  const u = await c.userRecord(email), lim = c.limitOf(u), pl = c.planOf(u);
  if (lim !== Infinity && u.used + n > lim) return { ok: false, status: 429, error: 'نفدت أرصدتك اليومية (' + lim + ' رصيد) — تتجدد منتصف الليل أو ترقَّ للبريميوم', plan: pl, credits: 0, limit: lim, upgrade: true };
  u.used += n; await c.saveUser(u);
  return { ok: true, plan: pl, credits: lim === Infinity ? null : Math.max(0, lim - u.used), limit: lim === Infinity ? null : lim };
}

/* ---------- handoff queue ---------- */
const qKey = e => 'q:' + low(e);
async function queueAdd(c, email, item) {
  const k = qKey(email), l = await kvGet(c.DB, k, []);
  const it = { id: rid(8), ts: NOW(), status: 'pending', kind: item.kind || 'chat', title: String(item.title || '').slice(0, 120), text: String(item.text || '').slice(0, 12000), target: item.target || 'pc', result: '', ...item };
  it.id = rid(8); it.ts = NOW(); it.status = 'pending'; it.result = ''; if (it.text) it.text = String(it.text).slice(0, 12000);
  l.unshift(it);
  await kvPut(c.DB, k, l.slice(0, 100));
  return it;
}

/* ---------- scheduled cloud jobs ---------- */
function nextRunFor(job, from) {
  const now = from || NOW();
  if (job.at && /^\d{1,2}:\d{2}$/.test(job.at)) {
    const [h, m] = job.at.split(':').map(Number);
    const d = new Date(now); d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  const every = Math.max(5, Math.min(7 * 24 * 60, +job.everyMin || 60));
  return now + every * 60000;
}

async function fireWebhooks(c, email, event, data) {
  try {
    const u = await c.userRecord(email);
    const list = (u.webhooks || []).filter(w => w && /^https?:\/\//i.test(w.url) && (!w.events || !w.events.length || w.events.includes('*') || w.events.includes(event)));
    for (const w of list.slice(0, 8)) {
      try {
        const body = JSON.stringify({ event, ts: NOW(), data: data || {} });
        const sig = crypto.createHmac('sha256', w.secret || '').update(body).digest('hex');
        await fetch(w.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-nexa-event': event, 'x-nexa-signature': 'sha256=' + sig }, body, signal: AbortSignal.timeout(8000) });
      } catch (e) {}
    }
  } catch (e) {}
}

async function runJob(c, job, manual) {
  const email = low(job.email);
  if (!email) throw httpErr(400, 'job has no owner');
  if (job.kind === 'queue') {
    const it = await queueAdd(c, email, { kind: job.queueKind || 'mission', title: job.name || 'مهمة مجدولة', text: job.prompt || job.name || '' });
    await pushNotif(c, email, { title: '⏰ مهمة مجدولة', body: 'أُضيفت «' + (job.name || 'مهمة') + '» إلى قائمة الانتقال إلى الحاسوب.', kind: 'job' });
    job.lastStatus = 'queued'; job.lastResult = 'أُضيفت إلى قائمة الانتظار';
    return { ok: true, queued: true, item: it };
  }
  const m = await consumeFor(c, email, 1);
  if (!m.ok) throw httpErr(m.status || 429, m.error || 'نفدت الأرصدة');
  const sys = 'أنت NEXA Automation — وكيل يعمل تلقائياً نيابة عن المستخدم في الموعد المجدول. نفّذ المطلوب وأعد نتيجة عملية مركزة بالعربية (أو بلغة الطلب) في أقل من 400 كلمة. إن كان الطلب يتطلب أدوات جهاز المستخدم غير المتاحة سحابياً فاذكر ذلك بصراحة وقدّم أفضل نتيجة ممكنة.';
  const out = await serverLLM(c, [{ role: 'system', content: sys }, { role: 'user', content: String(job.prompt || job.name || '') }], { maxTokens: 1100, timeout: 70000 });
  job.lastStatus = 'ok'; job.lastResult = String(out || '').slice(0, 4000); job.lastError = '';
  await pushNotif(c, email, { title: '⏰ نتيجة المهمة المجدولة: ' + (job.name || ''), body: String(out || '').slice(0, 500), kind: 'job' });
  fireWebhooks(c, email, 'job.run', { job: job.name, status: 'ok', result: String(out || '').slice(0, 1500), manual: !!manual });
  return { ok: true, result: job.lastResult };
}

async function tick() {
  if (!C || tickBusy) return; tickBusy = true;
  try {
    const all = await C.DB.all('jobs:');
    const now = NOW();
    for (const [k, raw] of Object.entries(all)) {
      let list; try { list = JSON.parse(raw); } catch (e) { continue; }
      if (!Array.isArray(list)) continue;
      let dirty = false;
      for (const job of list) {
        if (!job || !job.enabled || !job.nextRun || job.nextRun > now) continue;
        dirty = true;
        try { await runJob(C, job, false); } catch (e) { job.lastStatus = 'error'; job.lastError = String(e.message || e).slice(0, 300); job.lastResult = ''; }
        job.lastRun = now; job.nextRun = nextRunFor(job, now);
      }
      if (dirty) await C.DB.put(k, JSON.stringify(list));
    }
  } catch (e) {}
  finally { tickBusy = false; }
}

/* ---------- signed share links ---------- */
function shareSign(id) { return crypto.createHmac('sha256', C.TOKEN).update('share:' + id).digest('base64url').slice(0, 16); }
function shareParse(signed) {
  const parts = String(signed || '').split('.');
  if (parts.length !== 2) return null;
  const [id, sig] = parts;
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(id)) return null;
  const exp = shareSign(id);
  if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return null;
  return id;
}
async function shareLoad(signed) {
  const id = shareParse(signed); if (!id) return null;
  const rec = await kvGet(C.DB, 'share:' + id, null);
  if (!rec) return null;
  if (rec.exp && rec.exp < NOW()) return { expired: true };
  return rec;
}

function sharePageHtml(signed, base) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NEXA — مشاركة موقّعة</title>'
    + '<style>*{box-sizing:border-box}body{margin:0;font-family:"IBM Plex Sans Arabic",Segoe UI,Tahoma,sans-serif;background:#f6f6f4;color:#1c1c1c}'
    + 'header{display:flex;align-items:center;gap:10px;padding:14px 20px;background:#fff;border-bottom:1px solid #e7e7e3;font-weight:800}'
    + '.brand{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:#111;color:#fff;font-size:13px}'
    + 'main{max-width:920px;margin:0 auto;padding:22px 16px 60px}.card{background:#fff;border:1px solid #e7e7e3;border-radius:16px;padding:22px;box-shadow:0 8px 30px rgba(0,0,0,.05)}'
    + 'h1{font-size:21px;margin:0 0 6px}.meta{color:#6f6f6f;font-size:12.5px;margin-bottom:16px}pre{white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:15px;line-height:1.9;margin:0}'
    + 'iframe{width:100%;height:70vh;border:1px solid #e7e7e3;border-radius:12px;background:#fff}'
    + '.pw{display:flex;gap:8px;margin-top:10px}.pw input{flex:1;padding:11px 12px;border:1px solid #ddd;border-radius:10px;font:inherit}button{padding:11px 18px;border:0;border-radius:10px;background:#111;color:#fff;font:inherit;font-weight:700;cursor:pointer}'
    + '.err{color:#b91c1c;font-size:13.5px;margin-top:10px;min-height:18px}.note{color:#6f6f6f;font-size:12.5px;margin-top:18px;text-align:center}footer{text-align:center;color:#9b9b97;font-size:12px;padding:20px}a{color:#0f766e}</style></head><body>'
    + '<header><span class="brand">N</span> NEXA <span style="font-weight:400;color:#6f6f6f;font-size:12.5px">رابط موقّع ومشفّر التوقيع</span></header>'
    + '<main><div class="card" id="card"><h1 id="ttl">جارٍ فتح المشاركة…</h1><div class="meta" id="meta"></div><div id="body"></div><div id="pwbox" hidden><p style="font-size:13.5px;color:#6f6f6f;margin:8px 0 0">هذه المشاركة محمية بكلمة مرور. أدخلها للمتابعة:</p><div class="pw"><input id="pwi" type="password" placeholder="كلمة المرور" autocomplete="off"><button id="pwb">فتح</button></div></div><div class="err" id="err"></div></div>'
    + '<div class="note">NEXA — محتوى أنشأه المستخدم ومشارك عبر رابط موقّع. لا تُدخل بيانات حساسة في صفحات غير موثوقة.</div></main>'
    + '<script>(function(){var S=' + JSON.stringify(String(signed)) + ',BASE=' + JSON.stringify(String(base || '')) + ';'
    + 'var ttl=document.getElementById("ttl"),meta=document.getElementById("meta"),body=document.getElementById("body"),pwbox=document.getElementById("pwbox"),err=document.getElementById("err"),card=document.getElementById("card");'
    + 'function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}'
    + 'function show(j){ttl.textContent=j.title||"مشاركة NEXA";var k=j.kind||"text";meta.textContent=(k==="chat"?"محادثة":k==="html"||k==="artifact"?"تطبيق/Artifact":k==="note"?"ملاحظة":k==="agent"?"وكيل":k==="report"?"تقرير":"نص")+" · "+new Date(j.created||Date.now()).toLocaleString("ar-u-nu-latn")+" · المشاهدات: "+((j.views||0)+1);body.innerHTML="";'
    + 'if(k==="html"||k==="artifact"){var f=el("iframe");f.setAttribute("sandbox","allow-scripts allow-modals allow-forms allow-popups");f.srcdoc=String(j.content||"");body.appendChild(f)}else{var p=el("pre");p.dir="auto";p.textContent=String(j.content||"");body.appendChild(p)}}'
    + 'async function load(pw){err.textContent="";try{var r=await fetch(BASE+"/api/share/"+encodeURIComponent(S)+(pw?("?pw="+encodeURIComponent(pw)):""),{cache:"no-store"});var j={};try{j=await r.json()}catch(e){}if(r.ok&&j.ok){pwbox.hidden=true;show(j);return}if(j.needPassword){pwbox.hidden=false;if(pw)err.textContent="كلمة المرور غير صحيحة";else ttl.textContent=j.title||"مشاركة محمية";return}ttl.textContent=j.expired?"انتهت صلاحية الرابط":"المشاركة غير متاحة";ttl.dir="rtl";err.textContent=j.error||""}catch(e){err.textContent="تعذّر الاتصال بالخادم"}}'
    + 'document.getElementById("pwb").onclick=function(){load(document.getElementById("pwi").value)};document.getElementById("pwi").addEventListener("keydown",function(e){if(e.key==="Enter")load(this.value)});load("");})();</script></body></html>';
}

/* ---------- API keys ---------- */
async function apiKeyRecord(c, req) {
  const raw = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!/^nx_[a-f0-9]{20,}$/i.test(raw)) return null;
  const rec = await kvGet(c.DB, 'apikey:' + sha(raw), null);
  if (!rec || rec.revoked) return null;
  return rec;
}
async function bumpKey(c, rec) {
  try {
    const key = 'apikeys:' + low(rec.email), list = await kvGet(c.DB, key, []);
    const m = list.find(x => x && x.id === rec.id);
    if (m) { m.calls = (+m.calls || 0) + 1; m.lastUsed = NOW(); await kvPut(c.DB, key, list); }
  } catch (e) {}
}

/* ---------- bots ---------- */
async function getRawBody(req, max) {
  return new Promise(resolve => {
    let b = ''; let done = false;
    const fin = () => { if (done) return; done = true; resolve(b); };
    req.on('data', c => { b += c; if (b.length > (max || 200000)) { try { req.destroy(); } catch (e) {} fin(); } });
    req.on('end', fin); req.on('error', fin);
  });
}
async function sendTelegram(chatId, text) {
  const tok = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!tok) return { ok: false, skipped: true };
  try {
    const r = await fetch('https://api.telegram.org/bot' + tok + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, 3900) }), signal: AbortSignal.timeout(10000) });
    return { ok: r.ok };
  } catch (e) { return { ok: false, err: e.message }; }
}
async function sendWhatsApp(to, text) {
  const tok = String(process.env.WHATSAPP_TOKEN || '').trim(), pid = String(process.env.WHATSAPP_PHONE_ID || '').trim();
  if (!tok || !pid) return { ok: false, skipped: true };
  try {
    const r = await fetch('https://graph.facebook.com/v20.0/' + encodeURIComponent(pid) + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ messaging_product: 'whatsapp', to: String(to), type: 'text', text: { body: String(text).slice(0, 3900) } }), signal: AbortSignal.timeout(10000) });
    return { ok: r.ok };
  } catch (e) { return { ok: false, err: e.message }; }
}
async function botReply(c, platform, chatId, email, text, sendFn) {
  let reply = '';
  if (/^\/start(?:\s+([A-Za-z0-9]{4,12}))?/i.test(text)) {
    const m = text.match(/^\/start(?:\s+([A-Za-z0-9]{4,12}))?/i);
    if (m[1]) {
      const code = m[1].toUpperCase();
      const rec = await kvGet(c.DB, 'botlink:' + code, null);
      if (rec && rec.exp > NOW()) {
        await kvPut(c.DB, platform + ':' + chatId, { email: rec.email, at: NOW() });
        await c.DB.del('botlink:' + code);
        reply = '✅ تم ربط هذه المحادثة بحساب NEXA (' + rec.email.replace(/(.{2}).+(@.*)/, '$1***$2') + '). أرسل أي سؤال وسيجيبك NEXA مباشرة (كل رد يستهلك رصيداً واحداً من حسابك).';
        await pushNotif(c, rec.email, { title: '🤖 تم ربط بوت ' + platform, body: 'رُبطت محادثة البوت بحسابك بنجاح.', kind: 'bot' });
      } else reply = '⚠️ كود الربط غير صالح أو منتهي الصلاحية — أنشئ كوداً جديداً من NEXA ← «البوتات».';
    } else reply = 'مرحباً بك في NEXA 🤖\nللربط بحسابك: افتح NEXA ← «البوتات» ← أنشئ كود ربط ثم أرسل هنا:\n/start الكود';
    await sendFn(chatId, reply);
    return { ok: true, reply };
  }
  let linkEmail = email;
  if (!linkEmail) { const rec = await kvGet(c.DB, platform + ':' + chatId, null); linkEmail = rec && rec.email; }
  if (!linkEmail) { reply = 'هذه المحادثة غير مرتبطة بحساب. أرسل /start <كود الربط> من إعدادات NEXA ← البوتات.'; await sendFn(chatId, reply); return { ok: true, reply }; }
  if (/^\/(?:help|مساعدة)/i.test(text)) { reply = 'أرسل أي سؤال وسيجيبك NEXA. الأوامر: /start <كود> للربط.'; await sendFn(chatId, reply); return { ok: true, reply }; }
  const m = await consumeFor(c, linkEmail, 1);
  if (!m.ok) { reply = '⚠️ ' + (m.error || 'نفدت الأرصدة'); await sendFn(chatId, reply); return { ok: false, reply }; }
  try {
    const out = await serverLLM(c, [{ role: 'system', content: 'أنت NEXA — مساعد ذكاء اصطناعي عربي ذكي ودقيق. أجب بإيجاز ووضوح بلغة رسالة المستخدم، دون مقدمات طويلة.' }, { role: 'user', content: String(text).slice(0, 4000) }], { maxTokens: 900, timeout: 60000 });
    reply = String(out || '').trim() || 'لم أستطع توليد رد الآن.';
  } catch (e) { reply = '⚠️ ' + String(e.message || e).slice(0, 300); }
  const sent = await sendFn(chatId, reply);
  if (!sent || !sent.ok) await pushNotif(c, linkEmail, { title: '🤖 رد بوت ' + platform + ' (لم يُرسل — التوكن غير مهيأ)', body: reply.slice(0, 500), kind: 'bot' });
  return { ok: true, reply };
}

/* ---------- HTTP tool runner (SSRF-guarded) ---------- */
function privateUrl(u) {
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol)) return 'البروتوكول يجب أن يكون http أو https فقط';
    const h = x.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (/^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[0-2]\d)\.|::1$|fc|fd|fe80:|metadata\.google\.internal|metadata\.goog)/i.test(h) || h.endsWith('.local') || h.endsWith('.internal') || h === '::' || /^\[?::ffff:/i.test(h)) return 'عنوان محلي/خاص غير مسموح (حماية SSRF)';
    return '';
  } catch (e) { return 'رابط غير صالح'; }
}
async function runHttpTool(c, t) {
  const url = String(t.url || '').trim();
  const bad = privateUrl(url); if (bad) throw httpErr(400, bad);
  const method = String(t.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw httpErr(400, 'method غير مدعوم');
  const headers = {}; const h = t.headers && typeof t.headers === 'object' ? t.headers : {};
  for (const k of Object.keys(h).slice(0, 20)) if (/^[A-Za-z0-9_-]+$/.test(k)) headers[k] = String(h[k]).slice(0, 600);
  let body; if (!['GET', 'HEAD'].includes(method)) body = typeof t.body === 'string' ? t.body : JSON.stringify(t.body == null ? {} : t.body);
  if (body && !headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json';
  let r;
  try { r = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(15000), redirect: 'manual' }); }
  catch (e) { throw httpErr(502, 'فشل الطلب: ' + String(e.message || e).slice(0, 160)); }
  if (r.status >= 300 && r.status < 400) throw httpErr(400, 'إعادة التوجيه غير مسموحة لأدوات HTTP');
  const text = (await r.text()).slice(0, 60000);
  return { ok: r.ok, status: r.status, text, contentType: r.headers.get('content-type') || '' };
}

/* ---------- public share route (/s/<signed>) ---------- */
function sharePage(res, req, u) {
  const signed = decodeURIComponent(String(u.pathname).replace(/^\/s\//, ''));
  if (!C) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('server starting'); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(sharePageHtml(signed, ''));
}

/* ================== ROUTER ================== */
async function route(c, req, res, u, p) {
  // read the raw body once (works for JSON APIs and for third-party webhooks that may send anything)
  const rawBody = (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') ? await getRawBody(req, 2500000) : '';
  let body = {}; try { body = rawBody ? JSON.parse(rawBody) : {}; } catch (e) { body = {}; }
  const email = c.currentUser(req);
  const json = c.json;
  const own = () => { if (email) return email; if (!c.ACCESS_PASSWORD) return 'owner@local'; return ''; };
  const needUser = () => { const e = own(); if (!e) { json(res, 401, { error: 'سجّل الدخول أولاً' }); return ''; } return e; };
  const T = (x) => String(x == null ? '' : x).trim();

  /* ===== PUBLIC: signed share viewing ===== */
  let m = p.match(/^\/api\/share\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  if (m && (req.method === 'GET' || req.method === 'HEAD')) {
    const rec = await shareLoad(m[1]);
    if (!rec) return json(res, 404, { error: 'المشاركة غير موجودة أو الرابط غير صالح' }), true;
    if (rec.expired) return json(res, 410, { error: 'انتهت صلاحية هذا الرابط', expired: true }), true;
    if (rec.pwHash) {
      const pw = String(u.searchParams.get('pw') || req.headers['x-share-pw'] || '');
      if (!pw) return json(res, 401, { needPassword: true, title: rec.title || 'مشاركة محمية', error: 'كلمة المرور مطلوبة' }), true;
      if (sha(rec.pwSalt + ':' + pw) !== rec.pwHash) return json(res, 403, { needPassword: true, error: 'كلمة المرور غير صحيحة' }), true;
    }
    rec.views = (+rec.views || 0) + 1; rec.lastView = NOW();
    await kvPut(c.DB, 'share:' + rec.id, rec);
    return json(res, 200, { ok: true, title: rec.title, kind: rec.kind, content: rec.content, created: rec.created, views: rec.views, exp: rec.exp || 0 }), true;
  }
  m = p.match(/^\/api\/share\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\/unlock$/);
  if (m && req.method === 'POST') {
    const rec = await shareLoad(m[1]);
    if (!rec) return json(res, 404, { error: 'المشاركة غير موجودة' }), true;
    if (rec.expired) return json(res, 410, { error: 'انتهت صلاحية هذا الرابط', expired: true }), true;
    if (rec.pwHash && sha(rec.pwSalt + ':' + T(body.pw)) !== rec.pwHash) return json(res, 403, { error: 'كلمة المرور غير صحيحة' }), true;
    rec.views = (+rec.views || 0) + 1; await kvPut(c.DB, 'share:' + rec.id, rec);
    return json(res, 200, { ok: true, title: rec.title, kind: rec.kind, content: rec.content, created: rec.created, views: rec.views, exp: rec.exp || 0 }), true;
  }

  /* ===== PUBLIC: incoming webhooks /api/hooks/<token> ===== */
  if (p.startsWith('/api/hooks/') && req.method === 'POST' && p.length > '/api/hooks/'.length) {
    const token = p.slice('/api/hooks/'.length);
    const hk = await kvGet(c.DB, 'hook:' + token, null);
    if (!hk) return json(res, 404, { error: 'hook not found' }), true;
    const raw = rawBody.slice(0, 100000);
    let text = raw.trim(); try { const j = JSON.parse(raw); if (j && typeof j === 'object') text = String(j.text || j.message || j.prompt || j.title || raw); } catch (e) {}
    text = text.slice(0, 6000);
    if (hk.kind === 'notify') {
      await pushNotif(c, hk.email, { title: hk.prompt || 'Webhook وارد', body: text, kind: 'hook' });
    } else if (hk.kind === 'queue') {
      await queueAdd(c, hk.email, { kind: 'chat', title: hk.prompt || 'Webhook وارد', text: text || hk.prompt || '' });
      await pushNotif(c, hk.email, { title: '📥 Webhook وارد', body: 'أُضيف إلى قائمة الانتقال: ' + (text || '').slice(0, 200), kind: 'hook' });
    } else {
      let reply = '';
      try {
        const mtr = await consumeFor(c, hk.email, 1);
        if (!mtr.ok) reply = '⚠️ ' + (mtr.error || 'نفدت الأرصدة');
        else reply = await serverLLM(c, [{ role: 'system', content: hk.prompt || 'أنت NEXA — أجب بدقة واختصار.' }, { role: 'user', content: text || 'مرحباً' }], { maxTokens: 900 });
      } catch (e) { reply = '⚠️ ' + String(e.message || e).slice(0, 250); }
      await pushNotif(c, hk.email, { title: '🪝 رد Webhook: ' + (hk.name || ''), body: String(reply || '').slice(0, 600), kind: 'hook' });
      return json(res, 200, { ok: true, reply }), true;
    }
    return json(res, 200, { ok: true }), true;
  }

  /* ===== PUBLIC: bots ===== */
  if (p === '/api/bot/telegram' && req.method === 'POST') {
    const sec = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (sec && String(req.headers['x-telegram-bot-api-secret-token'] || '') !== sec) return json(res, 401, { error: 'bad secret' }), true;
    let upd = {}; try { upd = JSON.parse(rawBody); } catch (e) {}
    const msg = upd.message || upd.edited_message || upd.callback_query || {};
    const chatId = msg.chat && msg.chat.id; const text = String((msg.text || msg.data || '') + '').trim();
    if (chatId != null && text) {
      try { await botReply(c, 'tg', chatId, '', text, sendTelegram); } catch (e) {}
    }
    return json(res, 200, { ok: true }), true;
  }
  if (p === '/api/bot/whatsapp' && req.method === 'GET') {
    const vt = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
    const mode = u.searchParams.get('hub.mode'), tok = u.searchParams.get('hub.verify_token'), ch = u.searchParams.get('hub.challenge') || '';
    if (mode === 'subscribe' && vt && tok === vt) { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(ch); return true; }
    return json(res, 403, { error: 'verification failed' }), true;
  }
  if (p === '/api/bot/whatsapp' && req.method === 'POST') {
    const raw = rawBody.slice(0, 300000);
    const appSec = String(process.env.WHATSAPP_APP_SECRET || '').trim();
    if (appSec) {
      const sig = String(req.headers['x-hub-signature-256'] || '');
      const expS = 'sha256=' + crypto.createHmac('sha256', appSec).update(raw).digest('hex');
      if (sig.length !== expS.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expS))) return json(res, 401, { error: 'bad signature' }), true;
    }
    let j = {}; try { j = JSON.parse(raw); } catch (e) {}
    try {
      const msgs = (j.entry || []).flatMap(en => (en.changes || []).flatMap(ch => ((ch.value || {}).messages) || []));
      for (const mm of msgs.slice(0, 5)) {
        const from = mm.from, text = String(mm.text?.body || '').trim();
        if (from && text) await botReply(c, 'wa', from, '', text, sendWhatsApp);
      }
    } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('EVENT_RECEIVED'); return true;
  }

  /* ===== PUBLIC (API-key auth): /api/v1/* ===== */
  if (p === '/api/v1/models' && req.method === 'GET') {
    const rec = await apiKeyRecord(c, req); if (!rec) return json(res, 401, { error: 'invalid or missing API key (Authorization: Bearer nx_…)' }), true;
    return json(res, 200, { object: 'list', data: [{ id: DEFAULT_NV_MODEL, object: 'model', owned_by: 'nexa' }, { id: 'auto', object: 'model', owned_by: 'nexa' }] }), true;
  }
  if (p === '/api/v1/chat' && req.method === 'POST') {
    const rec = await apiKeyRecord(c, req); if (!rec) return json(res, 401, { error: { message: 'invalid API key', type: 'invalid_request_error' } }), true;
    const msgs = Array.isArray(body.messages) ? body.messages.filter(x => x && ['system', 'user', 'assistant'].includes(x.role)).slice(-30).map(x => ({ role: x.role, content: typeof x.content === 'string' ? x.content.slice(0, 12000) : JSON.stringify(x.content || '').slice(0, 12000) })) : [];
    if (!msgs.some(x => x.role === 'user')) return json(res, 400, { error: { message: 'messages[] with a user message is required', type: 'invalid_request_error' } }), true;
    const mtr = await consumeFor(c, rec.email, 1);
    if (!mtr.ok) return json(res, 429, { error: { message: mtr.error || 'quota exceeded', type: 'insufficient_quota' } }), true;
    await bumpKey(c, rec);
    let key = ''; try { key = c.loadNvKey(); } catch (e) {}
    if (!key) return json(res, 503, { error: { message: 'server model is not configured', type: 'server_error' } }), true;
    const wantStream = !!body.stream;
    const model = body.model && body.model !== 'auto' ? String(body.model).slice(0, 120) : DEFAULT_NV_MODEL;
    let up;
    try {
      up = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ model, messages: msgs, max_tokens: Math.min(4096, +body.max_tokens || 1400), temperature: body.temperature == null ? 0.6 : +body.temperature, ...(wantStream ? { stream: true } : {}) }), signal: AbortSignal.timeout(95000) });
    } catch (e) { return json(res, 502, { error: { message: 'upstream unavailable: ' + String(e.message || e).slice(0, 100), type: 'server_error' } }), true; }
    if (wantStream && up.ok && up.body) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const reader = up.body.getReader();
      while (true) { const { done, value } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
      return res.end(), true;
    }
    const text = await up.text();
    res.writeHead(up.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(text);
    return true;
  }

  /* ================== AUTHENTICATED ROUTES ================== */
  // everything below needs a logged-in user when a password is configured
  if (c.ACCESS_PASSWORD && !email && p.startsWith('/api/')) {
    // allow the public shares creation? no — share creation needs auth
    return json(res, 401, { error: 'unauthorized' }), true;
  }
  const who = own();

  /* ----- notifications ----- */
  if (p === '/api/notifications' && req.method === 'GET') {
    const list = await kvGet(c.DB, 'ntf:' + who, []);
    return json(res, 200, { ok: true, items: list, unread: list.filter(x => !x.read).length }), true;
  }
  if (p === '/api/notifications/read' && req.method === 'POST') {
    const list = await kvGet(c.DB, 'ntf:' + who, []);
    for (const x of list) if (body.all || x.id === body.id) x.read = true;
    await kvPut(c.DB, 'ntf:' + who, list);
    return json(res, 200, { ok: true }), true;
  }
  if (p === '/api/notifications/clear' && req.method === 'POST') {
    await kvPut(c.DB, 'ntf:' + who, []);
    return json(res, 200, { ok: true }), true;
  }

  /* ----- handoff queue (phone <-> PC) ----- */
  if (p === '/api/queue' && req.method === 'GET') {
    const list = await kvGet(c.DB, qKey(who), []);
    return json(res, 200, { ok: true, items: list }), true;
  }
  if (p === '/api/queue' && req.method === 'POST') {
    const text = T(body.text); if (!text) return json(res, 400, { error: 'النص مطلوب' }), true;
    const it = await queueAdd(c, who, { kind: ['chat', 'mission', 'note'].includes(body.kind) ? body.kind : 'chat', title: T(body.title).slice(0, 120), text, target: body.target || 'pc', from: who });
    return json(res, 200, { ok: true, item: it }), true;
  }
  if (p === '/api/queue/update' && req.method === 'POST') {
    const list = await kvGet(c.DB, qKey(who), []);
    const it = list.find(x => x && x.id === body.id);
    if (!it) return json(res, 404, { error: 'العنصر غير موجود' }), true;
    if (['pending', 'running', 'done', 'failed'].includes(body.status)) it.status = body.status;
    if (body.result != null) it.result = String(body.result).slice(0, 12000);
    it.updated = NOW();
    await kvPut(c.DB, qKey(who), list);
    return json(res, 200, { ok: true, item: it }), true;
  }
  if (p === '/api/queue/clear' && req.method === 'POST') {
    let list = await kvGet(c.DB, qKey(who), []);
    list = body.doneOnly ? list.filter(x => x && x.status !== 'done' && x.status !== 'failed') : [];
    await kvPut(c.DB, qKey(who), list);
    return json(res, 200, { ok: true, items: list }), true;
  }

  /* ----- scheduled cloud automations ----- */
  if (p === '/api/jobs' && req.method === 'GET') {
    const list = await kvGet(c.DB, 'jobs:' + who, []);
    return json(res, 200, { ok: true, jobs: list, serverKey: (() => { try { return !!c.loadNvKey(); } catch (e) { return false; } })() }), true;
  }
  if (p === '/api/jobs' && req.method === 'POST') {
    const key = 'jobs:' + who, list = await kvGet(c.DB, key, []);
    const act = String(body.action || 'save');
    if (act === 'delete') {
      const next = list.filter(j => j.id !== body.id); await kvPut(c.DB, key, next);
      return json(res, 200, { ok: true, jobs: next }), true;
    }
    if (act === 'run') {
      const job = list.find(j => j.id === body.id); if (!job) return json(res, 404, { error: 'المهمة غير موجودة' }), true;
      try { const r = await runJob(c, job, true); job.lastRun = NOW(); if (!job.at) job.nextRun = nextRunFor(job, NOW()); await kvPut(c.DB, key, list); return json(res, 200, { ok: true, result: r.result || r.item?.text || '', job }), true; }
      catch (e) { job.lastStatus = 'error'; job.lastError = String(e.message || e).slice(0, 300); job.lastRun = NOW(); await kvPut(c.DB, key, list); return json(res, e.httpStatus || 502, { error: job.lastError, job }), true; }
    }
    // save / update
    const name = T(body.name || body.prompt).slice(0, 80) || 'مهمة مجدولة';
    const prompt = T(body.prompt).slice(0, 6000);
    if (!prompt) return json(res, 400, { error: 'محتوى المهمة مطلوب' }), true;
    const kind = body.kind === 'queue' ? 'queue' : 'chat';
    const at = /^\d{1,2}:\d{2}$/.test(body.at || '') ? body.at : '';
    const everyMin = Math.max(5, Math.min(7 * 24 * 60, +body.everyMin || 0));
    const job = { id: body.id || rid(6), email: who, name, prompt, kind, queueKind: body.queueKind === 'chat' ? 'chat' : 'mission', at, everyMin: at ? 0 : (everyMin || 60), enabled: body.enabled !== false, created: NOW(), lastRun: 0, lastStatus: '', lastResult: '', lastError: '' };
    job.nextRun = nextRunFor(job, NOW());
    const i = list.findIndex(j => j.id === job.id);
    if (i >= 0) { job.created = list[i].created || NOW(); job.lastRun = list[i].lastRun || 0; job.lastStatus = list[i].lastStatus || ''; job.lastResult = list[i].lastResult || ''; list[i] = job; }
    else { if (list.length >= 30) return json(res, 400, { error: 'الحد 30 مهمة مجدولة' }), true; list.unshift(job); }
    await kvPut(c.DB, key, list);
    return json(res, 200, { ok: true, job, jobs: list }), true;
  }

  /* ----- signed shares (owner) ----- */
  if (p === '/api/share' && req.method === 'POST') {
    const content = String(body.content == null ? '' : body.content); if (!content.trim()) return json(res, 400, { error: 'المحتوى مطلوب' }), true;
    if (content.length > 300000) return json(res, 400, { error: 'المحتوى كبير جداً (الحد 300k حرف)' }), true;
    const id = rid(10);
    const rec = { id, title: T(body.title).slice(0, 160) || 'مشاركة NEXA', kind: ['chat', 'html', 'artifact', 'note', 'agent', 'report', 'text'].includes(body.kind) ? body.kind : 'text', content, created: NOW(), views: 0, by: who, exp: Math.max(0, +body.days || 0) ? NOW() + Math.max(1, Math.min(365, +body.days)) * 86400000 : 0 };
    const pw = String(body.pw || ''); if (pw) { rec.pwSalt = crypto.randomBytes(8).toString('hex'); rec.pwHash = sha(rec.pwSalt + ':' + pw); }
    await kvPut(c.DB, 'share:' + id, rec);
    const signed = id + '.' + shareSign(id);
    return json(res, 200, { ok: true, id: signed, url: '/s/' + signed, title: rec.title, kind: rec.kind, exp: rec.exp, protected: !!rec.pwHash }), true;
  }
  if (p === '/api/shares' && req.method === 'GET') {
    const all = await c.DB.all('share:');
    const out = [];
    for (const [, raw] of Object.entries(all)) { try { const r = JSON.parse(raw); if (r.by === who) out.push({ id: r.id + '.' + shareSign(r.id), url: '/s/' + r.id + '.' + shareSign(r.id), title: r.title, kind: r.kind, created: r.created, views: r.views || 0, exp: r.exp || 0, protected: !!r.pwHash }); } catch (e) {} }
    out.sort((a, b) => b.created - a.created);
    return json(res, 200, { ok: true, shares: out.slice(0, 100) }), true;
  }
  if (p === '/api/share/delete' && req.method === 'POST') {
    const id = shareParse(body.id); if (!id) return json(res, 400, { error: 'رابط غير صالح' }), true;
    const rec = await kvGet(c.DB, 'share:' + id, null);
    if (!rec) return json(res, 404, { error: 'غير موجود' }), true;
    if (rec.by !== who) return json(res, 403, { error: 'ليست مشاركتك' }), true;
    await c.DB.del('share:' + id);
    return json(res, 200, { ok: true }), true;
  }

  /* ----- rewards / referrals / streak ----- */
  if (p === '/api/rewards' && req.method === 'GET') {
    const u = await c.userRecord(who);
    const code = crypto.createHmac('sha256', c.TOKEN).update('ref:' + who).digest('hex').slice(0, 8).toUpperCase();
    await kvPut(c.DB, 'refcode:' + code, { email: who });
    let invited = 0;
    try { const users = await c.DB.all('user:'); for (const [, raw] of Object.entries(users)) { try { const x = JSON.parse(raw); if (x && x.referredBy === who) invited++; } catch (e) {} } } catch (e) {}
    const badges = [
      { id: 'welcome', name: 'عضو NEXA', icon: '🎉', on: true },
      { id: 'daily3', name: 'مواظب (3 أيام)', icon: '🔥', on: (+u.streak || 0) >= 3 },
      { id: 'streak7', name: 'أسبوع كامل', icon: '🏆', on: (+u.streak || 0) >= 7 },
      { id: 'referrer', name: 'داعٍ', icon: '🤝', on: invited > 0 },
      { id: 'vip', name: 'بريميوم', icon: '💎', on: c.planOf(u) !== 'free' }
    ];
    return json(res, 200, { ok: true, code, link: '/?ref=' + code, bonus: Math.max(0, +u.bonus || 0), streak: Math.max(0, +u.streak || 0), streakDay: u.streakDay || '', checkedToday: u.streakDay === todayKey(), invited, referredBy: u.referredBy || null, bonuses: u.bonusLog || [], badges }), true;
  }
  if (p === '/api/rewards/daily' && req.method === 'POST') {
    const u = await c.userRecord(who);
    const today = todayKey();
    if (u.streakDay === today) return json(res, 200, { ok: true, already: true, bonus: Math.max(0, +u.bonus || 0), streak: +u.streak || 0 }), true;
    const y = todayKey(NOW() - 86400000);
    u.streak = u.streakDay === y ? (+u.streak || 0) + 1 : 1;
    const add = 5 + (u.streak % 7 === 0 ? 25 : 0);
    u.bonus = Math.max(0, +u.bonus || 0) + add;
    u.streakDay = today;
    u.bonusLog = [{ ts: NOW(), amount: add, reason: 'مكافأة الحضور اليومي (يوم ' + u.streak + ')' }, ...(u.bonusLog || [])].slice(0, 30);
    await c.saveUser(u);
    await pushNotif(c, who, { title: '🎁 مكافأة يومية', body: 'حصلت على +' + add + ' رصيد إضافي (سلسلة ' + u.streak + ' يوم).', kind: 'reward' });
    return json(res, 200, { ok: true, added: add, bonus: u.bonus, streak: u.streak }), true;
  }
  if (p === '/api/rewards/claim' && req.method === 'POST') {
    const code = T(body.code).toUpperCase();
    if (!code) return json(res, 400, { error: 'أدخل كود الإحالة' }), true;
    const rec = await kvGet(c.DB, 'refcode:' + code, null);
    if (!rec || !rec.email) return json(res, 404, { error: 'كود الإحالة غير صالح' }), true;
    if (rec.email === who) return json(res, 400, { error: 'لا يمكنك استخدام كودك الخاص' }), true;
    const u = await c.userRecord(who);
    if (u.referredBy) return json(res, 400, { error: 'استخدمت كود إحالة من قبل' }), true;
    u.referredBy = rec.email; u.bonus = (+u.bonus || 0) + 25;
    u.bonusLog = [{ ts: NOW(), amount: 25, reason: 'انضمام بكود إحالة' }, ...(u.bonusLog || [])].slice(0, 30);
    await c.saveUser(u);
    const inviter = await c.userRecord(rec.email); inviter.bonus = (+inviter.bonus || 0) + 25;
    inviter.bonusLog = [{ ts: NOW(), amount: 25, reason: 'دعوة صديق (' + who + ')' }, ...(inviter.bonusLog || [])].slice(0, 30);
    await c.saveUser(inviter);
    await pushNotif(c, rec.email, { title: '🤝 صديق انضم بكودك', body: 'حصلت على +25 رصيد إضافي.', kind: 'reward' });
    return json(res, 200, { ok: true, bonus: u.bonus, referrer: rec.email }), true;
  }

  /* ----- billing ----- */
  if (p === '/api/billing' && req.method === 'GET') {
    const u = await c.userRecord(who), pl = c.planOf(u), lim = c.limitOf(u);
    const invoices = (u.invoices || []).slice().sort((a, b) => (b.date || 0) - (a.date || 0));
    if (!invoices.length) invoices.push({ id: 'base', title: 'حساب مجاني — ' + (pl === 'owner' ? 'مالك' : 'خطة عادية'), amount: 0, method: 'free', date: u.created || NOW() });
    return json(res, 200, { ok: true, plan: pl, premiumUntil: u.premiumUntil || 0, bonus: Math.max(0, +u.bonus || 0), credits: lim === Infinity ? null : Math.max(0, lim - u.used), limit: lim === Infinity ? null : lim, invoices, currency: 'USD', checkoutReady: false, providers: { stripe: !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_PREMIUM), paddle: !!(process.env.PADDLE_API_KEY && process.env.PADDLE_PRICE_PREMIUM) } }), true;
  }
  if (p === '/api/billing/checkout' && req.method === 'POST') {
    const has = !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_PREMIUM) || !!(process.env.PADDLE_API_KEY && process.env.PADDLE_PRICE_PREMIUM);
    if (!has) return json(res, 503, { error: 'الدفع الإلكتروني غير مفعّل بعد: يتطلب مفاتيح تاجر Stripe/Paddle (STRIPE_SECRET_KEY و STRIPE_PRICE_PREMIUM أو PADDLE_API_KEY و PADDLE_PRICE_PREMIUM) غير الموجودة على الخادم. استخدم كود الاشتراك من المالك حالياً.', code: 'NO_PAYMENT_PROVIDER' }), true;
    return json(res, 503, { error: 'بوابة الدفع مهيأة جزئياً لكن إنشاء جلسة الدفع يتطلب تفعيل webhook التاجر.', code: 'PAYMENT_NOT_WIRED' }), true;
  }

  /* ----- security: sessions, login history, 2FA, vault ----- */
  if (p === '/api/security/overview' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, email: who, logins: (u.logins || []).slice(0, 20), sessions: [{ id: 'current', current: true, created: c.cookieTs(req) || 0, lastSeen: NOW(), ip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || String((req.socket && req.socket.remoteAddress) || ''), ua: String(req.headers['user-agent'] || '').slice(0, 200) }], totp: { enabled: !!(u.totp && u.totp.enabled), pending: !!u.totpPending, enabledAt: u.totp?.at || 0, recoveryLeft: (u.totp?.recovery || []).length }, vault: { hasData: !!u.vault, updated: u.vault?.updated || 0 }, alerts: (u.logins || []).slice(0, 3) }), true;
  }
  if (p === '/api/security/revoke-all' && req.method === 'POST') {
    c.revokeSessions(who, NOW());
    res.setHeader('Set-Cookie', [c.userCookieHeader(who)]);
    await pushNotif(c, who, { title: '🔐 تم إنهاء جميع الجلسات الأخرى', body: 'أُنهيت كل الجلسات القديمة وبقيت الجلسة الحالية فقط.', kind: 'security' });
    return json(res, 200, { ok: true }), true;
  }
  if (p === '/api/security/2fa/setup' && req.method === 'POST') {
    const u = await c.userRecord(who);
    if (u.totp && u.totp.enabled) return json(res, 400, { error: 'المصادقة الثنائية مفعّلة بالفعل — عطّلها أولاً' }), true;
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let secret = ''; const rb = crypto.randomBytes(20);
    for (let i = 0; i < 20; i++) secret += A[rb[i] & 31];
    u.totpPending = secret; await c.saveUser(u);
    const label = encodeURIComponent('NEXA:' + who);
    return json(res, 200, { ok: true, secret, otpauth: 'otpauth://totp/' + label + '?secret=' + secret + '&issuer=NEXA&algorithm=SHA1&digits=6&period=30', manual: secret.match(/.{1,4}/g).join(' ') }), true;
  }
  if (p === '/api/security/2fa/enable' && req.method === 'POST') {
    const u = await c.userRecord(who);
    if (!u.totpPending) return json(res, 400, { error: 'ابدأ الإعداد أولاً' }), true;
    if (!c.verifyTotp(u.totpPending, T(body.code))) return json(res, 400, { error: 'الرمز غير صحيح — تأكد من وقت الجهاز وجرّب الرمز الحالي' }), true;
    const codes = []; for (let i = 0; i < 8; i++) codes.push(crypto.randomBytes(4).toString('hex').toUpperCase());
    u.totp = { enabled: true, secret: u.totpPending, recovery: codes.map(x => sha('rec:' + x)), at: NOW() }; delete u.totpPending;
    await c.saveUser(u);
    await pushNotif(c, who, { title: '🔐 فُعّلت المصادقة الثنائية', body: 'سيُطلب رمز تطبيق المصادقة عند كل تسجيل دخول بكلمة المرور.', kind: 'security' });
    return json(res, 200, { ok: true, recoveryCodes: codes }), true;
  }
  if (p === '/api/security/2fa/disable' && req.method === 'POST') {
    const u = await c.userRecord(who);
    if (!u.totp || !u.totp.enabled) return json(res, 400, { error: 'المصادقة الثنائية غير مفعّلة' }), true;
    const code = T(body.code).toUpperCase();
    const okTotp = c.verifyTotp(u.totp.secret, code);
    const idx = (u.totp.recovery || []).indexOf(sha('rec:' + code));
    if (!okTotp && idx < 0) return json(res, 403, { error: 'رمز التحقق غير صحيح' }), true;
    u.totp = { enabled: false }; delete u.totpPending; await c.saveUser(u);
    await pushNotif(c, who, { title: '🔓 عُطّلت المصادقة الثنائية', body: 'أُوقفت المصادقة الثنائية لحسابك.', kind: 'security' });
    return json(res, 200, { ok: true }), true;
  }
  if (p === '/api/vault' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, vault: u.vault || null }), true;
  }
  if (p === '/api/vault' && req.method === 'POST') {
    if (body.action === 'delete') {
      const ud = await c.userRecord(who);
      delete ud.vault; await c.saveUser(ud);
      return json(res, 200, { ok: true, deleted: true }), true;
    }
    const blob = body.blob;
    if (!blob || typeof blob !== 'object' || !blob.ct || !blob.iv || !blob.salt) return json(res, 400, { error: 'بيانات الخزنة المشفّرة مطلوبة' }), true;
    if (JSON.stringify(blob).length > 200000) return json(res, 400, { error: 'الخزنة كبيرة جداً' }), true;
    const u = await c.userRecord(who);
    u.vault = { ct: String(blob.ct).slice(0, 190000), iv: String(blob.iv).slice(0, 64), salt: String(blob.salt).slice(0, 64), iter: +blob.iter || 150000, updated: NOW(), v: 1 };
    await c.saveUser(u);
    return json(res, 200, { ok: true, updated: u.vault.updated }), true;
  }

  /* ----- second brain notes (cloud sync) ----- */
  if (p === '/api/notes' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, notes: u.notes || [], updated: u.notesAt || 0 }), true;
  }
  if (p === '/api/notes' && req.method === 'POST') {
    if (!Array.isArray(body.notes)) return json(res, 400, { error: 'notes[] مطلوب' }), true;
    const notes = body.notes.slice(0, 500).map(n => ({ id: String(n.id || rid(8)).slice(0, 40), title: String(n.title || '').slice(0, 200), body: String(n.body || '').slice(0, 12000), tags: Array.isArray(n.tags) ? n.tags.slice(0, 12).map(t => String(t).slice(0, 40)) : [], url: String(n.url || '').slice(0, 600), ts: +n.ts || NOW(), upd: +n.upd || NOW() }));
    if (JSON.stringify(notes).length > 900000) return json(res, 400, { error: 'الملاحظات أكبر من الحد (900k)' }), true;
    const u = await c.userRecord(who); u.notes = notes; u.notesAt = NOW(); await c.saveUser(u);
    return json(res, 200, { ok: true, count: notes.length, updated: u.notesAt }), true;
  }

  /* ----- workspaces (teams / family) ----- */
  if (p === '/api/workspaces' && req.method === 'GET') {
    const u = await c.userRecord(who); const ids = Array.isArray(u.ws) ? u.ws : []; const out = [];
    for (const id of ids.slice(0, 30)) { const ws = await kvGet(c.DB, 'ws:' + id, null); if (ws) { const me = (ws.members || []).find(x => x.email === who); out.push({ ...ws, myRole: me ? me.role : 'member' }); } }
    return json(res, 200, { ok: true, workspaces: out, email: who }), true;
  }
  if (p === '/api/workspaces' && req.method === 'POST') {
    const act = String(body.action || '');
    const key = 'ws:' + String(body.id || '');
    const audit = (ws, a, d) => { ws.audit = [{ ts: NOW(), by: who, act: a, detail: String(d || '').slice(0, 240) }, ...(ws.audit || [])].slice(0, 120); };
    const loadU = async (e) => c.userRecord(e);
    if (act === 'create') {
      const name = T(body.name).slice(0, 80); if (!name) return json(res, 400, { error: 'اسم مساحة العمل مطلوب' }), true;
      const u = await loadU(who); if ((u.ws || []).length >= 20) return json(res, 400, { error: 'الحد 20 مساحة عمل' }), true;
      const id = rid(8); const ws = { id, name, owner: who, invite: crypto.randomBytes(4).toString('hex').toUpperCase(), members: [{ email: who, role: 'owner', joined: NOW() }], pool: 0, limits: {}, shared: [], audit: [], created: NOW() };
      audit(ws, 'create', name); await kvPut(c.DB, 'ws:' + id, ws);
      u.ws = [...(u.ws || []), id]; await c.saveUser(u);
      return json(res, 200, { ok: true, workspace: { ...ws, myRole: 'owner' } }), true;
    }
    if (act === 'join') {
      const code = T(body.code).toUpperCase(); if (!code) return json(res, 400, { error: 'أدخل كود الدعوة' }), true;
      const all = await c.DB.all('ws:'); let ws = null;
      for (const [, raw] of Object.entries(all)) { try { const w = JSON.parse(raw); if (w.invite === code) { ws = w; break; } } catch (e) {} }
      if (!ws) return json(res, 404, { error: 'كود الدعوة غير صالح' }), true;
      if (!ws.members.some(x => x.email === who)) { ws.members.push({ email: who, role: 'member', joined: NOW() }); audit(ws, 'join', who); await kvPut(c.DB, 'ws:' + ws.id, ws); const u = await loadU(who); if (!(u.ws || []).includes(ws.id)) { u.ws = [...(u.ws || []), ws.id]; await c.saveUser(u); } }
      return json(res, 200, { ok: true, workspace: ws }), true;
    }
    const ws = await kvGet(c.DB, key, null); if (!ws) return json(res, 404, { error: 'مساحة العمل غير موجودة' }), true;
    const me = ws.members.find(x => x.email === who); if (!me) return json(res, 403, { error: 'لست عضواً في مساحة العمل' }), true;
    const admin = me.role === 'owner' || me.role === 'admin';
    if (act === 'rename') { if (!admin) return json(res, 403, { error: 'للمشرف فقط' }), true; ws.name = T(body.name).slice(0, 80) || ws.name; audit(ws, 'rename', ws.name); }
    else if (act === 'role') { if (me.role !== 'owner') return json(res, 403, { error: 'للمالك فقط' }), true; const m2 = ws.members.find(x => x.email === low(body.member)); if (!m2 || m2.role === 'owner') return json(res, 400, { error: 'عضو غير صالح' }), true; m2.role = ['admin', 'member'].includes(body.role) ? body.role : 'member'; audit(ws, 'role', m2.email + ' → ' + m2.role); }
    else if (act === 'remove') { if (!admin) return json(res, 403, { error: 'للمشرف فقط' }), true; const em = low(body.member); const m2 = ws.members.find(x => x.email === em); if (!m2 || m2.role === 'owner') return json(res, 400, { error: 'لا يمكن إزالة المالك' }), true; ws.members = ws.members.filter(x => x.email !== em); const u = await loadU(em); u.ws = (u.ws || []).filter(x => x !== ws.id); await c.saveUser(u); audit(ws, 'remove', em); }
    else if (act === 'leave') { if (me.role === 'owner') return json(res, 400, { error: 'المالك لا يمكنه المغادرة — احذف مساحة العمل أو انقل الملكية' }), true; ws.members = ws.members.filter(x => x.email !== who); const u = await loadU(who); u.ws = (u.ws || []).filter(x => x !== ws.id); await c.saveUser(u); audit(ws, 'leave', who); }
    else if (act === 'contribute') { const n = Math.max(1, Math.min(10000, Math.floor(+body.amount || 0))); const u = await loadU(who); if ((+u.bonus || 0) < n) return json(res, 400, { error: 'رصيدك الإضافي (المكافآت) غير كافٍ — المتاح: ' + (+u.bonus || 0) }), true; u.bonus = (+u.bonus || 0) - n; u.bonusLog = [{ ts: NOW(), amount: -n, reason: 'مساهمة في مساحة العمل: ' + ws.name }, ...(u.bonusLog || [])].slice(0, 30); await c.saveUser(u); ws.pool = (+ws.pool || 0) + n; audit(ws, 'contribute', who + ' +' + n); }
    else if (act === 'claim') { const n = Math.max(1, Math.min(+ws.pool || 0, 100, Math.floor(+body.amount || 0))); if (!n) return json(res, 400, { error: 'الرصيد المشترك غير كافٍ' }), true; const already = +((ws.claims || {})[who + ':' + todayKey()] || 0); if (already + n > 100) return json(res, 400, { error: 'الحد اليومي للسحب من الرصيد المشترك 100 (سحبت ' + already + ' اليوم)' }), true; const u = await loadU(who); u.bonus = (+u.bonus || 0) + n; u.bonusLog = [{ ts: NOW(), amount: n, reason: 'سحب من رصيد مساحة العمل: ' + ws.name }, ...(u.bonusLog || [])].slice(0, 30); await c.saveUser(u); ws.pool = (+ws.pool || 0) - n; ws.claims = ws.claims || {}; ws.claims[who + ':' + todayKey()] = (+ws.claims[who + ':' + todayKey()] || 0) + n; audit(ws, 'claim', who + ' -' + n); }
    else if (act === 'share') { const title = T(body.title).slice(0, 100) || 'مشاركة'; const content = String(body.content || '').slice(0, 20000); if (!content) return json(res, 400, { error: 'المحتوى مطلوب' }), true; ws.shared = [{ id: rid(6), title, content, by: who, ts: NOW() }, ...(ws.shared || [])].slice(0, 50); audit(ws, 'share', title); }
    else if (act === 'unshare') { ws.shared = (ws.shared || []).filter(x => x.id !== body.sid || x.by !== who && !admin); audit(ws, 'unshare', body.sid); }
    else if (act === 'limits') { if (!admin) return json(res, 403, { error: 'للمشرف فقط' }), true; ws.memberDailyCredits = Math.max(0, Math.min(100000, Math.floor(+body.limit || 0))); audit(ws, 'limits', 'حد العضو اليومي: ' + (ws.memberDailyCredits || 'غير محدود')); }
    else if (act === 'delete') { if (me.role !== 'owner') return json(res, 403, { error: 'للمالك فقط' }), true; for (const m2 of ws.members) { const u = await loadU(m2.email); u.ws = (u.ws || []).filter(x => x !== ws.id); await c.saveUser(u); } await c.DB.del(key); return json(res, 200, { ok: true, deleted: true }), true; }
    else return json(res, 400, { error: 'إجراء غير معروف' }), true;
    await kvPut(c.DB, key, ws);
    if (act === 'claim') { try { const u = await loadU(who); } catch (e) {} }
    return json(res, 200, { ok: true, workspace: { ...ws, myRole: me.role }, claimedToday: (ws.claims || {})[who + ':' + todayKey()] || 0 }), true;
  }

  /* ----- developer platform ----- */
  if (p === '/api/dev/keys' && req.method === 'GET') {
    const list = await kvGet(c.DB, 'apikeys:' + who, []);
    return json(res, 200, { ok: true, keys: list.map(k => ({ id: k.id, name: k.name, prefix: k.prefix, created: k.created, lastUsed: k.lastUsed || 0, calls: k.calls || 0, revoked: !!k.revoked })) }), true;
  }
  if (p === '/api/dev/keys' && req.method === 'POST') {
    const key = 'apikeys:' + who, list = await kvGet(c.DB, key, []);
    if (body.action === 'revoke') {
      const k = list.find(x => x.id === body.id); if (!k) return json(res, 404, { error: 'المفتاح غير موجود' }), true;
      k.revoked = true; if (k.hash) await c.DB.del('apikey:' + k.hash);
      await kvPut(c.DB, key, list); return json(res, 200, { ok: true }), true;
    }
    if (list.filter(k => !k.revoked).length >= 20) return json(res, 400, { error: 'الحد 20 مفتاحاً نشطاً' }), true;
    const raw = 'nx_' + crypto.randomBytes(24).toString('hex'), hash = sha(raw), id = rid(6);
    const rec = { id, email: who, name: T(body.name).slice(0, 60) || 'API key', created: NOW() };
    await kvPut(c.DB, 'apikey:' + hash, rec);
    list.unshift({ id, name: rec.name, prefix: raw.slice(0, 11) + '…', hash, created: rec.created, lastUsed: 0, calls: 0, revoked: false });
    await kvPut(c.DB, key, list);
    return json(res, 200, { ok: true, key: raw, meta: { id, name: rec.name, prefix: raw.slice(0, 11) + '…', created: rec.created } }), true;
  }
  if (p === '/api/dev/usage' && req.method === 'GET') {
    const u = await c.userRecord(who), list = await kvGet(c.DB, 'apikeys:' + who, []), jobs = await kvGet(c.DB, 'jobs:' + who, []);
    let serverKey = false; try { serverKey = !!c.loadNvKey(); } catch (e) {}
    return json(res, 200, { ok: true, plan: c.planOf(u), usedToday: u.used || 0, limit: (() => { const l = c.limitOf(u); return l === Infinity ? null : l; })(), apiKeys: list.map(k => ({ id: k.id, name: k.name, prefix: k.prefix, calls: k.calls || 0, lastUsed: k.lastUsed || 0, revoked: !!k.revoked })), totalCalls: list.reduce((a, k) => a + (+k.calls || 0), 0), jobs: jobs.length, webhooks: (u.webhooks || []).length, hooks: (u.hooks || []).length, httpTools: (u.httpTools || []).length, serverModelReady: serverKey, baseUrl: '/api/v1/chat' }), true;
  }
  if (p === '/api/dev/webhooks' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, webhooks: (u.webhooks || []).map(w => ({ id: w.id, url: w.url, events: w.events, created: w.created, secretHint: (w.secret || '').slice(0, 6) + '…' })) }), true;
  }
  if (p === '/api/dev/webhooks' && req.method === 'POST') {
    const u = await c.userRecord(who); u.webhooks = Array.isArray(u.webhooks) ? u.webhooks : [];
    if (body.action === 'add') {
      const url = T(body.url); if (!/^https?:\/\//i.test(url) || privateUrl(url)) return json(res, 400, { error: 'رابط Webhook يجب أن يكون https عاماً' }), true;
      if (u.webhooks.length >= 20) return json(res, 400, { error: 'الحد 20 Webhook' }), true;
      const w = { id: rid(6), url: url.slice(0, 500), events: Array.isArray(body.events) && body.events.length ? body.events.slice(0, 10).map(x => String(x).slice(0, 40)) : ['*'], secret: crypto.randomBytes(16).toString('hex'), created: NOW() };
      u.webhooks.push(w); await c.saveUser(u);
      return json(res, 200, { ok: true, webhook: { id: w.id, url: w.url, events: w.events, created: w.created, secret: w.secret }, secretNote: 'يُعرض السر مرة واحدة — يُستخدم لتوقيع x-nexa-signature' }), true;
    }
    if (body.action === 'delete') { u.webhooks = u.webhooks.filter(w => w.id !== body.id); await c.saveUser(u); return json(res, 200, { ok: true }), true; }
    if (body.action === 'test') {
      const w = u.webhooks.find(x => x.id === body.id); if (!w) return json(res, 404, { error: 'غير موجود' }), true;
      const payload = JSON.stringify({ event: 'test', ts: NOW(), data: { message: 'NEXA webhook test' } });
      try {
        const r = await fetch(w.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-nexa-event': 'test', 'x-nexa-signature': 'sha256=' + crypto.createHmac('sha256', w.secret).update(payload).digest('hex') }, body: payload, signal: AbortSignal.timeout(8000) });
        return json(res, 200, { ok: r.ok, status: r.status }), true;
      } catch (e) { return json(res, 200, { ok: false, error: String(e.message || e).slice(0, 160) }), true; }
    }
    if (body.action === 'fire') {
      await fireWebhooks(c, who, String(body.event || 'custom'), body.data || {});
      return json(res, 200, { ok: true, fired: u.webhooks.length }), true;
    }
    return json(res, 400, { error: 'إجراء غير معروف' }), true;
  }
  if (p === '/api/dev/hooks' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, hooks: (u.hooks || []).map(h => ({ id: h.id, url: '/api/hooks/' + h.token, kind: h.kind, prompt: h.prompt, name: h.name, created: h.created, calls: h.calls || 0 })) }), true;
  }
  if (p === '/api/dev/hooks' && req.method === 'POST') {
    const u = await c.userRecord(who); u.hooks = Array.isArray(u.hooks) ? u.hooks : [];
    if (body.action === 'delete') {
      const h = u.hooks.find(x => x.id === body.id); if (h) await c.DB.del('hook:' + h.token);
      u.hooks = u.hooks.filter(x => x.id !== body.id); await c.saveUser(u);
      return json(res, 200, { ok: true }), true;
    }
    if (u.hooks.length >= 20) return json(res, 400, { error: 'الحد 20 Hook' }), true;
    const kind = ['notify', 'queue', 'chat'].includes(body.kind) ? body.kind : 'notify';
    const token = crypto.randomBytes(14).toString('base64url'), id = rid(6), name = T(body.name).slice(0, 60) || ('Hook ' + kind);
    const prompt = T(body.prompt).slice(0, 1000);
    const rec = { token, email: who, kind, prompt, name, id, created: NOW() };
    await kvPut(c.DB, 'hook:' + token, rec);
    u.hooks.push({ id, token, kind, prompt, name, created: rec.created, calls: 0 }); await c.saveUser(u);
    return json(res, 200, { ok: true, hook: { id, url: '/api/hooks/' + token, kind, prompt, name, created: rec.created } }), true;
  }
  if (p === '/api/dev/http-tools' && req.method === 'GET') {
    const u = await c.userRecord(who);
    return json(res, 200, { ok: true, tools: u.httpTools || [] }), true;
  }
  if (p === '/api/dev/http-tools' && req.method === 'POST') {
    const u = await c.userRecord(who);
    if (body.action === 'save') {
      const arr = Array.isArray(body.tools) ? body.tools.slice(0, 20) : [];
      const clean = [];
      for (const t of arr) {
        const url = T(t.url); if (!/^https?:\/\//i.test(url)) continue;
        const bad = privateUrl(url); if (bad) return json(res, 400, { error: 'أداة «' + T(t.name) + '»: ' + bad }), true;
        clean.push({ id: String(t.id || rid(6)).slice(0, 30), name: T(t.name).slice(0, 60) || 'HTTP Tool', method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(String(t.method || '').toUpperCase()) ? String(t.method).toUpperCase() : 'GET', url: url.slice(0, 600), headers: t.headers && typeof t.headers === 'object' ? t.headers : {}, body: typeof t.body === 'string' ? t.body.slice(0, 4000) : '' });
      }
      u.httpTools = clean; await c.saveUser(u);
      return json(res, 200, { ok: true, tools: clean }), true;
    }
    if (body.action === 'run') {
      const t = body.toolId ? (u.httpTools || []).find(x => x.id === body.toolId) : body;
      if (!t) return json(res, 404, { error: 'الأداة غير موجودة' }), true;
      try { const r = await runHttpTool(c, t); return json(res, 200, r), true; }
      catch (e) { return json(res, e.httpStatus || 502, { ok: false, error: String(e.message || e) }), true; }
    }
    return json(res, 400, { error: 'إجراء غير معروف' }), true;
  }

  /* ----- bot linking (auth) ----- */
  if (p === '/api/bots/status' && req.method === 'GET') {
    const tg = [], wa = [];
    try { const a = await c.DB.all('tg:'); for (const [k, raw] of Object.entries(a)) { try { const r = JSON.parse(raw); if (r.email === who) tg.push({ chatId: k.slice(3), at: r.at }); } catch (e) {} } } catch (e) {}
    try { const a = await c.DB.all('wa:'); for (const [k, raw] of Object.entries(a)) { try { const r = JSON.parse(raw); if (r.email === who) wa.push({ from: k.slice(3), at: r.at }); } catch (e) {} } } catch (e) {}
    return json(res, 200, { ok: true, telegram: { configured: !!String(process.env.TELEGRAM_BOT_TOKEN || '').trim(), secretSet: !!String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim(), webhookPath: '/api/bot/telegram', envNeeded: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET'] }, whatsapp: { configured: !!(String(process.env.WHATSAPP_TOKEN || '').trim() && String(process.env.WHATSAPP_PHONE_ID || '').trim()), verifySet: !!String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim(), webhookPath: '/api/bot/whatsapp', envNeeded: ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'] }, linked: { telegram: tg, whatsapp: wa } }), true;
  }
  if (p === '/api/bot/link' && req.method === 'POST') {
    const code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
    await kvPut(c.DB, 'botlink:' + code, { email: who, exp: NOW() + 10 * 60000 });
    return json(res, 200, { ok: true, code, exp: NOW() + 10 * 60000, instructions: '/start ' + code }), true;
  }

  return false;
}

async function routeWrap(ctx, req, res, u) {
  /* start-server.js calls NX30.route({ req, res, u, p, json, DB, ...ctx }) with ONE context object;
     direct callers may pass (ctx, req, res, u). Support both. */
  let c = ctx, url = u, p;
  if (ctx && ctx.req && !req) { c = ctx; req = ctx.req; res = ctx.res; url = ctx.u; p = ctx.p || (ctx.u && ctx.u.pathname); }
  else { p = url && url.pathname; }
  try { return await route(c, req, res, url, p); }
  catch (e) { const st = e.httpStatus || 500; try { c.json(res, st, Object.assign({ error: String(e.message || e).slice(0, 300) }, e.extra || {})); } catch (x) {} return true; }
}

function init(ctx) {
  C = ctx;
  if (timer) clearInterval(timer);
  timer = setInterval(() => { tick().catch(() => {}); }, 45000);
  try { timer.unref(); } catch (e) {}
  setTimeout(() => { tick().catch(() => {}); }, 8000);
  return true;
}

module.exports = { init, route: routeWrap, sharePage, tick, serverLLM, _ctx: () => C };
