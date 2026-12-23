// NEXA platform browser backend: safe web proxy + reader.
// External pages are fetched server-side and served through NEXA so they open inside the platform's browser
// (no X-Frame-Options / CSP blocking) with links rewritten to keep browsing inside the platform.
// External documents run in an opaque origin (CSP sandbox) and talk to the platform through an injected bridge.
const dns = require('dns').promises;
const net = require('net');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function isPrivateIp(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s) return true;
  if (net.isIPv4(s)) {
    const p = s.split('.').map(Number);
    if (p.some(n => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 192 && p[1] === 168)
      || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
  }
  if (net.isIPv6(s)) {
    if (s === '::1' || s === '::') return true;
    if (/^f[cd]/.test(s) || /^fe[89ab]/.test(s)) return true;
    const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPrivateIp(m[1]);
    return false;
  }
  return true;
}
async function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (e) { return { error: 'رابط غير صالح' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'يُسمح فقط بروابط http و https' };
  if (u.username || u.password) return { error: 'الروابط التي تحتوي بيانات دخول غير مدعومة' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) return { error: 'العناوين المحلية غير مسموحة' };
  if (net.isIP(host)) { if (isPrivateIp(host)) return { error: 'العناوين المحلية غير مسموحة' }; return { url: u }; }
  try {
    const addrs = await dns.lookup(host, { all: true, verbatim: true });
    if (!addrs.length || addrs.some(a => isPrivateIp(a.address))) return { error: 'العنوان يشير إلى شبكة محلية' };
  } catch (e) { return { error: 'تعذّر العثور على الموقع (' + host + ')' }; }
  return { url: u };
}
async function fetchSafe(startUrl, opts) {
  let cur = startUrl;
  for (let hop = 0; hop < 5; hop++) {
    const ck = await checkUrl(cur.href || cur);
    if (ck.error) throw new Error(ck.error);
    const url = ck.url;
    const signal = AbortSignal.timeout((opts && opts.timeoutMs) || 18000);
    const r = await fetch(url.href, { redirect: 'manual', signal, headers: Object.assign({
      'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'ar,en;q=0.8', 'Upgrade-Insecure-Requests': '1'
    }, (opts && opts.headers) || {}) });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location');
      if (!loc) return { res: r, finalUrl: url };
      cur = new URL(loc, url.href);
      continue;
    }
    return { res: r, finalUrl: url };
  }
  throw new Error('إعادة توجيه كثيرة');
}
function decodeBody(buf, contentType) {
  let cs = (String(contentType || '').match(/charset=["']?([\w-]+)/i) || [])[1] || '';
  if (!cs) {
    const head = Buffer.from(buf.slice(0, 3000)).toString('latin1');
    cs = (head.match(/<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i) || [])[1] || '';
    if (!cs) cs = (head.match(/<meta[^>]+content\s*=\s*["'][^"']*charset=([\w-]+)/i) || [])[1] || '';
  }
  try { return new TextDecoder(cs || 'utf-8').decode(buf); } catch (e) { try { return new TextDecoder('utf-8').decode(buf); } catch (e2) { return Buffer.from(buf).toString('utf8'); } }
}
function decodeEntities(s) {
  return String(s || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;|&#x27;/gi, "'").replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(+n); } catch (e) { return ' '; } })
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ' '; } });
}
function htmlToText(html) {
  return decodeEntities(String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|template|iframe|select|textarea)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|main|h[1-6]|li|tr|blockquote|pre|ul|ol|table|figure|figcaption|dd|dt)>/gi, '\n')
    .replace(/<(p|div|li|tr|h[1-6]|blockquote|pre|section|article|main)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\r/g, '').replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function extractReadable(html, baseUrl) {
  const title = decodeEntities(((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || [])[1] || '').trim()).replace(/\s+/g, ' ').slice(0, 180);
  const clean = String(html || '').replace(/<(script|style|noscript|svg|canvas|template|iframe|nav|footer|aside|form|button|select|textarea|dialog)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  let main = '';
  const arts = [...clean.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map(m => m[1]);
  const mains = [...clean.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main>/gi)].map(m => m[1]);
  const cands = [...arts, ...mains, (clean.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || clean, clean];
  let best = '', bestLen = 0;
  for (const c of cands) { const t = htmlToText(c); if (t.length > bestLen) { best = t; bestLen = t.length; } }
  const lines = best.split('\n').map(s => s.trim()).filter(s => s.length > 1 && !/^(شارك|مشاركة|تويتر|فيسبوك|واتساب|اقرأ أيضا|اقرأ أيضاً|إعلان|Menu|Search)$/i.test(s));
  return { title: title || baseUrl.hostname, text: lines.join('\n').slice(0, 40000) };
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* Sandboxed pages run in an opaque origin where localStorage/document.cookie throw SecurityError.
   This shim (runs before the page's own scripts) provides in-memory equivalents so ordinary sites keep working. */
function shim() {
  return '<script>(function(){try{'
    + 'function mk(){var d={};return new Proxy(d,{get:function(t,k){if(k==="getItem")return function(x){return Object.prototype.hasOwnProperty.call(t,x)?t[x]:null};if(k==="setItem")return function(x,v){t[x]=String(v)};if(k==="removeItem")return function(x){delete t[x]};if(k==="clear")return function(){for(var q in t)delete t[q]};if(k==="key")return function(i){var ks=Object.keys(t);return ks[i]==null?null:ks[i]};if(k==="length")return Object.keys(t).length;return t[k]},set:function(t,k,v){t[k]=String(v);return true},has:function(t,k){return Object.prototype.hasOwnProperty.call(t,k)}})}'
    + 'try{var L=mk();Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return L}})}catch(e){}'
    + 'try{var S=mk();Object.defineProperty(window,"sessionStorage",{configurable:true,get:function(){return S}})}catch(e){}'
    + 'try{var ck="";Object.defineProperty(Document.prototype,"cookie",{configurable:true,get:function(){return ck},set:function(v){ck=String(v)}})}catch(e){}'
    + 'try{["pushState","replaceState"].forEach(function(m){var o=history[m];if(o)history[m]=function(){try{return o.apply(history,arguments)}catch(e){}}})}catch(e){}'
    + 'try{Object.defineProperty(Navigator.prototype,"serviceWorker",{configurable:true,get:function(){return undefined}})}catch(e){}'
    + '}catch(e){}})();<\/script>';
}

/* Bridge that lets the NEXA browser read/click/type inside proxied pages (opaque origin, no access to NEXA). */
function bridge(originalUrl) {
  const U = JSON.stringify(String(originalUrl || ''));
  return '<script>(function(){var ORIG=' + U + ';var TOK="";try{TOK=new URLSearchParams(location.search).get("_nxnav")||""}catch(e){}'
    + 'function send(m){try{m.__nx=1;parent.postMessage(m,"*")}catch(e){}}'
    + 'var NAV="text=";function proxied(abs){try{return abs.indexOf("/api/webpage?url=")>=0||abs.indexOf("/api/readpage?url=")>=0}catch(e){return false}}'
    + 'function go(raw){try{if(!raw)return;var abs=new URL(raw,ORIG).href;if(!/^https?:/i.test(abs))return;if(proxied(abs)){try{var inn=new URL(abs).searchParams.get("url");if(inn)abs=inn}catch(e){}}try{var uu=new URL(abs);var hh=uu.hostname.toLowerCase();if(/(^|\\.)duckduckgo\\.com$/.test(hh)&&uu.pathname.indexOf("/l/")===0&&uu.searchParams.get("uddg")){abs=uu.searchParams.get("uddg")}else if(/^google\\.[a-z.]+$/.test(hh)&&uu.pathname==="/url"&&uu.searchParams.get("q")){abs=uu.searchParams.get("q")}if(!/^https?:/i.test(abs))return}catch(e){}send({ev:"nav",url:abs})}catch(e){}}'
    + 'document.addEventListener("click",function(e){try{var t=e.target;if(!t||!t.closest)return;var a=t.closest("a[href]");if(!a)return;var h=a.getAttribute("href")||"";if(!h||h.charAt(0)==="#"||/^(javascript|mailto|tel|data|blob):/i.test(h))return;var abs=new URL(h,ORIG).href;if(!/^https?:/i.test(abs))return;e.preventDefault();go(abs)}catch(err){}},true);'
    + 'document.addEventListener("submit",function(e){try{var f=e.target;if(!f||String(f.tagName).toUpperCase()!=="FORM")return;var act=f.getAttribute("action")||ORIG;var abs=new URL(act,ORIG).href;if(!/^https?:/i.test(abs))return;e.preventDefault();var u=new URL(abs);if(!/^post$/i.test(f.getAttribute("method")||"get")){try{var fd=new FormData(f);fd.forEach(function(v,k){if(typeof v==="string")u.searchParams.append(k,v)})}catch(x){}}go(u.href)}catch(err){}},true);'
    + 'try{window.open=function(u){try{if(u)go(u)}catch(e){}return null}}catch(e){}'
    + 'function text(){try{var b=document.body;if(!b)return "";var c=b.cloneNode(true);var junk=c.querySelectorAll("script,style,noscript,template,svg,iframe");for(var i=0;i<junk.length;i++){if(junk[i].parentNode)junk[i].parentNode.removeChild(junk[i])}var t=String(c.innerText||c.textContent||"").replace(/[ \\t]+\\n/g,"\\n").replace(/\\n{3,}/g,"\\n\\n").trim();return t.slice(0,24000)}catch(e){return ""}}'
    + 'function vis(el){try{var r=el.getBoundingClientRect();return r.width>0&&r.height>0}catch(e){return true}}'
    + 'function find(sel){try{if(!sel)return null;if(sel.indexOf("text=")===0){var q=sel.slice(5).trim().toLowerCase();var all=[].slice.call(document.querySelectorAll("a,button,[role=button],input[type=submit],input[type=button],summary,label,[onclick],li,td,th,h1,h2,h3,span,div"));var best=null,bl=0;for(var i=0;i<all.length;i++){var el=all[i];var t=(el.innerText||el.value||"").trim().toLowerCase();if(!t||t.length>240||t.indexOf(q)<0)continue;if(!vis(el))continue;var sc=t.length;if(sc>bl){bl=sc;best=el}}return best}return document.querySelector(sel)}catch(e){return null}}'
    + 'window.addEventListener("message",function(e){if(e.source!==window.parent)return;var d=e.data||{};if(d.__nx!=="cmd")return;var id=d.id;try{'
    + 'if(d.cmd==="ping"){send({id:id,ok:true,title:document.title,url:ORIG,text:text()})}'
    + 'else if(d.cmd==="read"){send({id:id,ok:true,title:document.title,url:ORIG,text:text()})}'
    + 'else if(d.cmd==="click"){var el=find(d.sel);if(!el){send({id:id,ok:false,error:"not found"});return}try{el.scrollIntoView({block:"center"})}catch(e){}el.click();send({id:id,ok:true,title:document.title,url:ORIG,text:text()})}'
    + 'else if(d.cmd==="type"){var el2=find(d.sel);if(!el2){send({id:id,ok:false,error:"not found"});return}try{el2.focus()}catch(e){}try{el2.value=String(d.text||"")}catch(e){};try{el2.dispatchEvent(new Event("input",{bubbles:true}));el2.dispatchEvent(new Event("change",{bubbles:true}))}catch(e){}send({id:id,ok:true})}'
    + 'else if(d.cmd==="scroll"){try{window.scrollBy(0,Number(d.y)||500)}catch(e){}send({id:id,ok:true})}'
    + 'else{send({id:id,ok:false,error:"unknown"})}'
    + '}catch(err){send({id:id,ok:false,error:String(err&&err.message||err)})}});'
    + 'function ready(){send({ev:"ready",title:document.title,url:ORIG,len:text().length,tok:TOK})}if(document.readyState==="complete")setTimeout(ready,60);else window.addEventListener("load",function(){setTimeout(ready,60)});'
    + '})();<\/script>';
}

function readerHtml(originalUrl, title, text, note) {
  const paras = String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean).slice(0, 400).map(p => {
    if (p.length < 90 && !/[.!؟?،:]$/.test(p)) return '<h3>' + esc(p) + '</h3>';
    return '<p>' + esc(p) + '</p>';
  }).join('\n');
  let host = ''; try { host = new URL(originalUrl).hostname.replace(/^www\./, ''); } catch (e) {}
  return '<!DOCTYPE html><html lang="ar" dir="auto"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title || host) + '</title><style>'
    + ':root{color-scheme:light dark}body{margin:0;background:#f6f4ef;color:#1d2320;font-family:"Segoe UI",Tahoma,"Noto Naskh Arabic",system-ui,sans-serif;line-height:1.95}'
    + 'article{max-width:760px;margin:0 auto;padding:28px 20px 70px}header{border-bottom:1px solid #e2ded4;margin-bottom:18px;padding-bottom:14px}'
    + '.src{font-size:12px;color:#77807a;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.src b{color:#147a60}'
    + 'h1{font-size:26px;line-height:1.5;margin:8px 0 0}h3{font-size:18px;margin:26px 0 8px;color:#124f40}p{font-size:16.5px;margin:0 0 14px;color:#2a322e}'
    + '.note{background:#e9f5f0;border:1px solid #cbe5da;color:#12503f;border-radius:12px;padding:10px 14px;font-size:13px;margin-bottom:16px}'
    + '@media(prefers-color-scheme:dark){body{background:#0d1412;color:#e7efe9}header{border-color:#1e2b25}.src{color:#8aa096}p{color:#c9d4cd}h3{color:#7fd1b5}h1{color:#f2f7f4}.note{background:#10231c;border-color:#1d4437;color:#9adbc3}}'
    + '</style></head><body><article><header><div class="src"><b>' + esc(host) + '</b><span>وضع القارئ — متصفح NEXA</span></div><h1>' + esc(title || host) + '</h1></header>'
    + (note ? '<div class="note">' + esc(note) + '</div>' : '') + paras + '</article>' + bridge(originalUrl) + '</body></html>';
}

async function jinaRead(url) {
  try {
    const r = await fetch('https://r.jina.ai/' + url, { signal: AbortSignal.timeout(16000), headers: { 'Accept': 'text/plain', 'User-Agent': UA } });
    if (!r.ok) return null;
    const t = await r.text();
    if (!t || t.length < 120 || /^\s*\{/.test(t) && /"error"/.test(t.slice(0, 200))) return null;
    let title = ''; let body = t;
    const tm = t.match(/^Title:\s*(.+)$/m); if (tm) title = tm[1].trim();
    const mm = t.match(/Markdown Content:\s*([\s\S]+)$/i); if (mm) body = mm[1];
    body = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*`>_]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return { title: title || '', text: body.slice(0, 40000) };
  } catch (e) { return null; }
}

async function proxyPage(req, res, u, ctx) {
  const raw = u.searchParams.get('url') || '';
  const mode = u.searchParams.get('mode') || '';
  const htmlHead = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const readerHead = Object.assign({}, htmlHead, { 'Content-Security-Policy': "sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'" });
  let original;
  try { original = new URL(raw); } catch (e) { res.writeHead(200, htmlHead); return res.end(readerHtml('', 'رابط غير صالح', 'الرابط المطلوب غير صالح.\nعد إلى الصفحة السابقة وجرّب رابطاً صحيحاً يبدأ بـ https://')); }
  const ck = await checkUrl(original.href);
  if (ck.error) { res.writeHead(200, htmlHead); return res.end(readerHtml(original.href, 'تعذّر فتح الموقع', ck.error + '\n' + 'تحقق من الرابط أو جرّب موقعاً آخر.')); }
  const failPage = (msg) => readerHtml(original.href, 'تعذّر فتح الموقع', msg + '\n' + 'قد يكون الموقع يحجب الوصول الآلي أو يحتاج وقتاً أطول. جرّب «وضع القارئ» أو أعد المحاولة لاحقاً.');
  try {
    if (mode === 'reader') {
      let title = '', text = '', note = '';
      try {
        const { res: r, finalUrl } = await fetchSafe(original, { timeoutMs: 16000 });
        const ct = String(r.headers.get('content-type') || '');
        if (r.ok && /html|xml|text\/plain/i.test(ct)) {
          const buf = Buffer.from(await r.arrayBuffer());
          const html = /text\/plain/i.test(ct) ? '' : decodeBody(buf, ct);
          if (/text\/plain/i.test(ct)) { text = buf.toString('utf8'); title = finalUrl.hostname; }
          else { const rd = extractReadable(html, finalUrl); title = rd.title; text = rd.text; }
        }
      } catch (e) {}
      if (!text || text.length < 260) {
        const jr = await jinaRead(original.href);
        if (jr && jr.text) { text = jr.text; if (jr.title) title = jr.title; note = 'تم جلب النص عبر خدمة قراءة سحابية لأن الموقع لا يسمح بالقراءة المباشرة.'; }
      }
      if (!text) { res.writeHead(200, htmlHead); return res.end(failPage('لم أستطع قراءة محتوى هذا الموقع حالياً.')); }
      res.writeHead(200, readerHead);
      return res.end(readerHtml(original.href, title || original.hostname, text, note));
    }
    const { res: up, finalUrl } = await fetchSafe(original, { timeoutMs: 18000 });
    const ct = String(up.headers.get('content-type') || 'application/octet-stream');
    const ctype = ct.split(';')[0].trim().toLowerCase();
    if (/^(image|video|audio)\//.test(ctype) || ctype === 'application/pdf') {
      const buf = Buffer.from(await up.arrayBuffer());
      res.writeHead(up.ok ? 200 : up.status, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=300' });
      return res.end(buf);
    }
    if (!/html|xml/.test(ctype) && ctype !== 'text/plain') {
      res.writeHead(200, readerHead);
      return res.end(failPage('هذا النوع من الملفات (' + ctype + ') لا يمكن عرضه داخل المتصفح.'));
    }
    const buf = Buffer.from(await up.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) { res.writeHead(200, htmlHead); return res.end(failPage('الصفحة كبيرة جداً للعرض داخل المتصفح.')); }
    if (ctype === 'text/plain') {
      const txt = decodeBody(buf, ct);
      res.writeHead(200, readerHead);
      return res.end(readerHtml(original.href, original.hostname, txt));
    }
    let html = decodeBody(buf, ct);
    const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titleTxt = titleM ? decodeEntities(titleM[1]).trim() : '';
    const challenge = /just a moment|attention required|checking your browser|cf-chl|enable javascript and cookies/i.test(titleTxt + ' ' + html.slice(0, 600));
    if (!up.ok || challenge) {
      const jr = await jinaRead(original.href);
      if (jr && jr.text && jr.text.length > 200) {
        res.writeHead(200, readerHead);
        return res.end(readerHtml(original.href, jr.title || titleTxt || original.hostname, jr.text, 'الموقع رفض العرض المباشر، فعرضتُه في وضع القارئ تلقائياً.'));
      }
      res.writeHead(200, htmlHead);
      return res.end(failPage('الموقع ردّ بخطأ (' + up.status + ')' + (challenge ? ' أو يحاول التحقق من المتصفح' : '') + '.'));
    }
    // ---- rewrite the page so browsing stays inside NEXA ----
    let origBase = finalUrl.origin + '/';
    const baseM = html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/i);
    if (baseM) { try { origBase = new URL(baseM[1], finalUrl.href).href; } catch (e) {} }
    html = html.replace(/<base\b[^>]*>/gi, '');
    html = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '');
    html = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');
    /* Static rendering: external scripts run in an opaque sandbox origin (no cookies/storage/CORS) and
       frequently crash modern sites; dropping them keeps the server-rendered page intact and browsable. */
    html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
    html = html.replace(/<script\b[^>]*\/?>/gi, '');
    html = html.replace(/<[a-z][a-z0-9-]*\b[^>]*>/gi, tag => tag
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+(?:crossorigin|integrity)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, ''));
    /* absolute NEXA origin: the page has <base href="external">, so root-relative links would resolve to the external site */
    const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
    const nxOrigin = fwdProto + '://' + (req.headers.host || 'localhost');
    const proxyFor = (href) => nxOrigin + '/api/webpage?url=' + encodeURIComponent(href);
    html = html.replace(/<a\b[^>]*>/gi, (tag) => {
      let href = '';
      const hm = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if (!hm) return tag;
      href = decodeEntities(hm[1] != null ? hm[1] : hm[2] != null ? hm[2] : hm[3] || '').trim();
      if (!href || href.startsWith('#') || /^(javascript|mailto|tel|data|blob):/i.test(href)) return tag;
      let abs; try { abs = new URL(href, origBase).href; } catch (e) { return tag; }
      if (!/^https?:/i.test(abs)) return tag;
      let nt = tag.replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, 'href="' + esc(proxyFor(abs)) + '" data-nx-orig="' + esc(abs) + '"');
      nt = nt.replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '');
      if (!/\srel\s*=/i.test(nt)) nt = nt.replace(/^<a\b/i, '<a rel="noopener"');
      return nt;
    });
    const headInject = shim() + '<base href="' + esc(origBase) + '">';
    if (/<head\b[^>]*>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (m) => m + headInject);
    else if (/<html\b[^>]*>/i.test(html)) html = html.replace(/<html\b[^>]*>/i, (m) => m + '<head>' + headInject + '</head>');
    else html = '<!DOCTYPE html><html><head><meta charset="utf-8">' + headInject + '</head><body>' + html + '</body></html>';
    if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, bridge(finalUrl.href) + '</body>');
    else html += bridge(finalUrl.href);
    res.writeHead(200, readerHead);
    return res.end(html);
  } catch (e) {
    const msg = String((e && e.message) || e);
    try {
      if (mode !== 'reader' && !/invalid|غير صالح|محلية|مسموحة/.test(msg)) {
        const jr = await jinaRead(original.href);
        if (jr && jr.text && jr.text.length > 200) {
          res.writeHead(200, readerHead);
          return res.end(readerHtml(original.href, jr.title || original.hostname, jr.text, 'تعذّر العرض المباشر (' + msg.slice(0, 60) + ')، فعرضتُ الصفحة في وضع القارئ.'));
        }
      }
      res.writeHead(200, htmlHead);
      return res.end(failPage('تعذّر الاتصال بالموقع: ' + msg.slice(0, 120)));
    } catch (e2) { try { res.writeHead(500); res.end('proxy error'); } catch (e3) {} }
  }
}

async function readPage(req, res, u, ctx) {
  const raw = u.searchParams.get('url') || '';
  const ck = await checkUrl(raw);
  if (ck.error) return ctx.json(res, 400, { error: ck.error });
  try {
    const { res: r, finalUrl } = await fetchSafe(ck.url, { timeoutMs: 15000 });
    const ct = String(r.headers.get('content-type') || '');
    if (r.ok && /html|xml/i.test(ct)) {
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 3 * 1024 * 1024) {
        const rd = extractReadable(decodeBody(buf, ct), finalUrl);
        if (rd.text && rd.text.length > 200) return ctx.json(res, 200, { url: originalHref(ck.url), title: rd.title, text: rd.text.slice(0, 20000), source: 'direct' });
      }
    }
  } catch (e) {}
  const jr = await jinaRead(ck.url.href);
  if (jr && jr.text) return ctx.json(res, 200, { url: ck.url.href, title: jr.title || ck.url.hostname, text: jr.text.slice(0, 20000), source: 'reader' });
  return ctx.json(res, 502, { error: 'تعذّر قراءة محتوى الصفحة حالياً', url: ck.url.href });
}
function originalHref(u) { return u.href; }

module.exports = { proxyPage, readPage, extractReadable, checkUrl };
