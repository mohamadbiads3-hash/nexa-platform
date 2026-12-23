// Automated API tests for the NEXA local server
// run: npm test   (node --test tests/)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');

const PORT = 8123;
const base = 'http://127.0.0.1:' + PORT;
const os = require('os'), fsx = require('fs');
const WEB_UDD = path.join(os.tmpdir(), 'nexa-web-test-' + process.pid);
const DB_FILE = path.join(os.tmpdir(), 'nexa-db-test-' + process.pid + '.db');
let child, token = '';

before(async () => {
  child = spawn(process.execPath, ['start-server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), NO_OPEN: '1', NEXA_WEB_HEADLESS: '1', NEXA_WEB_UDD: WEB_UDD, NEXA_DB_FILE: DB_FILE, NEXA_PASSWORD: '', DATABASE_URL: '', NEXA_BRIDGE_KEY: '' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base + '/api/token');
      if (r.ok) { token = (await r.json()).token; break; }
    } catch (e) {}
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(token, 'server did not start');
});
after(async () => {
  try { await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'web', action: 'reset' }) }); } catch (e) {}
  if (child) child.kill();
  try { fsx.rmSync(WEB_UDD, { recursive: true, force: true }); } catch (e) {}
  try { fsx.rmSync(DB_FILE, { force: true }); } catch (e) {}
});

const H = () => ({ 'x-aios-token': token, 'Content-Type': 'application/json' });

test('الصفحة الرئيسية تُخدم بنجاح', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /NEXA/);
});

test('CSS و JS يُخدمان', async () => {
  assert.equal((await fetch(base + '/style.css')).status, 200);
  assert.equal((await fetch(base + '/app.js')).status, 200);
});

test('معاينة التطبيقات عبر /preview تُخدم بأمان', async () => {
  const fs = require('fs'), os = require('os');
  const dir = '_nexa_preview_test_' + process.pid;
  const tmp = path.join(os.homedir(), 'NEXA-Projects', dir);
  try {
    await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'write', path: dir + '/index.html', content: '<h1>معاينة NEXA</h1>' }) });
    const r = await fetch(base + '/preview/' + dir + '/index.html');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.ok((await r.text()).includes('معاينة NEXA'));
    const r2 = await fetch(base + '/preview/' + dir + '/');
    assert.equal(r2.status, 200, 'directory should fall back to index.html');
    const trav = await fetch(base + '/preview/..%2F..%2FWindows/win.ini');
    assert.ok(trav.status === 403 || trav.status === 404, 'traversal must be blocked, got ' + trav.status);
    const miss = await fetch(base + '/preview/' + dir + '/nope.html');
    assert.equal(miss.status, 404);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
});

test('API يرفض الطلبات بلا توكن', async () => {
  const r = await fetch(base + '/api/sysinfo');
  assert.equal(r.status, 401);
});

test('الأصل الخارجي مرفوض (حماية الجسر)', async () => {
  const r = await fetch(base + '/api/sysinfo', { headers: { ...H(), Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});

test('قاعدة البيانات: الحالة والدفع والسحب والتصفير (مع حجب الأسرار)', async () => {
  const st = await (await fetch(base + '/api/db/status', { headers: H() })).json();
  assert.equal(st.ok, true);
  assert.equal(st.backend, 'sqlite');
  assert.equal(st.cloud, false);
  const push = await (await fetch(base + '/api/db/push', { method: 'POST', headers: H(), body: JSON.stringify({ data: { nexa2_chats: '[{"id":1}]', nexa2_theme: 'dark', evil_key: 'x', nexa2_apikey: 'secret' } }) })).json();
  assert.equal(push.ok, true);
  assert.equal(push.saved, 2);
  assert.equal(push.skipped, 2);
  const pull = await (await fetch(base + '/api/db/pull', { headers: H() })).json();
  assert.equal(pull.data.nexa2_theme, 'dark');
  assert.ok(!('nexa2_apikey' in pull.data), 'secrets must never be stored');
  assert.ok(!('evil_key' in pull.data), 'only nexa2_ keys are stored');
  const reset = await (await fetch(base + '/api/db/reset', { method: 'POST', headers: H(), body: '{}' })).json();
  assert.equal(reset.ok, true);
  const pull2 = await (await fetch(base + '/api/db/pull', { headers: H() })).json();
  assert.equal(Object.keys(pull2.data).length, 0);
  const noAuth = await fetch(base + '/api/db/pull');
  assert.equal(noAuth.status, 401);
  const statFile = await fetch(base + '/.nexa/nexa.db');
  assert.equal(statFile.status, 403, 'db file must not be served');
});

test('معلومات الجهاز حقيقية', async () => {
  const r = await fetch(base + '/api/sysinfo', { headers: H() });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.ok(j.cpus >= 1);
  assert.ok(j.ramGB > 1);
  assert.ok(j.platform);
});

test('تنفيذ أمر آمن يعمل', async () => {
  const r = await fetch(base + '/api/exec', { method: 'POST', headers: H(), body: JSON.stringify({ cmd: 'echo nexa-test' }) });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.match(j.out, /nexa-test/);
});

test('الأمر الخطير مرفوض دون تأكيد', async () => {
  const r = await fetch(base + '/api/exec', { method: 'POST', headers: H(), body: JSON.stringify({ cmd: 'del /q something' }) });
  assert.equal(r.status, 428);
  const j = await r.json();
  assert.equal(j.needsConfirm, true);
});

test('سجل الأوامر يحفظ ما نُفّذ', async () => {
  const r = await fetch(base + '/api/commandlog', { headers: H() });
  const j = await r.json();
  assert.match(j.log, /nexa-test/);
});

test('بحث ويكيبيديا حقيقي', async () => {
  const r = await fetch(base + '/api/search?q=' + encodeURIComponent('الرياض'), { headers: H() });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(j.results));
});

test('أخبار حقيقية من Google News', async () => {
  const r = await fetch(base + '/api/news?q=' + encodeURIComponent('تقنية'), { headers: H() });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(j.results));
});

test('قراءة رابط عام تعمل والخاص ممنوع', async () => {
  const ok = await fetch(base + '/api/read?url=' + encodeURIComponent('https://example.com'), { headers: H() });
  assert.equal(ok.status, 200);
  const blocked = await fetch(base + '/api/read?url=' + encodeURIComponent('http://127.0.0.1:8123/api/token'), { headers: H() });
  assert.equal(blocked.status, 403);
});

test('النوافذ المفتوحة تُقرأ', async () => {
  const r = await fetch(base + '/api/windows', { headers: H() });
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(j.windows));
});

test('ميزات المحادثة الجديدة موجودة في الواجهة', async () => {
  const html = await (await fetch(base + '/')).text();
  for (const id of ['chatFind', 'chatFindBtn', 'helpNav', 'agentPill', 'tplBtn', 'tplMenu', 'quoteBar', 'draftHint', 'ctxMeter', 'cdStage', 'cdConsole', 'cdSizes', 'cdTab', 'cdDl', 'cdReload']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing #' + id);
  }
});

test('كود المحادثة ووكيل الموقع ومعاينة الأكواد يُخدَم سليماً', async () => {
  const js = await (await fetch(base + '/app.js')).text();
  for (const fn of ['NEXA_PLATFORM_GUIDE', 'function platformCtx', 'function extractFollowups', 'function extractActions', 'function runSiteActions', 'function runSiteAction', 'function composeSnippets', 'function injectIntoHtml', 'function withBridge', 'function cdLog', 'function runChatFind', 'function setQuote', 'function branchFrom', 'function armDelete', 'function updateDraftHint', 'function updateCtxMeter', 'function statsEl', 'function notifyDone', 'function stripLiveTags']) {
    assert.ok(js.includes(fn), 'missing ' + fn);
  }
  assert.ok(js.includes('[[NEXA:'), 'prompt protocols missing');
  // syntax check of the served chat script
  const vm = require('node:vm');
  new vm.Script(js, { filename: 'app.js' });
});

test('مربع المحادثة الجديد والاختبار التفاعلي والعنوان الذكي', async () => {
  const html = await (await fetch(base + '/')).text();
  for (const id of ['optsBtn', 'optsPop', 'quickPrompts', 'composer']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing #' + id);
  }
  // tone/language/context controls now live inside the options popover (single instance each)
  for (const id of ['replyTone', 'replyLang', 'ctxMeter', 'charCount', 'thinkPill', 'deepPill', 'agentPill']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1, 'expected exactly one #' + id);
  }
  const js = await (await fetch(base + '/app.js')).text();
  for (const fn of ['function extractQuizzes', 'function quizzesEl', 'function smartTitle', 'optsBtn', 'optsPop', 'cq-opt', 'QUIZ\\s*:']) {
    assert.ok(js.includes(fn), 'missing ' + fn);
  }
  assert.ok(!js.includes('class="quiz-opt"') && !js.includes("className='quiz-opt'"), 'chat quiz must use unique cq-* classes (collision with learn quiz)');
  const css = await (await fetch(base + '/style.css')).text();
  assert.ok(css.includes('.cq-wrap') && css.includes('.cq-opt.ok') && css.includes('.opts-pop'), 'redesign CSS missing');
});

test('قسم التحكم بالكمبيوتر القديم أُزيل ووضع «مهمة» ووكيله موجودان', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.ok(!html.includes('id="pcNav"'), 'old PC nav button still present');
  assert.ok(!html.includes('id="pcView"'), 'old PC view still present');
  assert.ok(!html.includes('data-mnav="pc"'), 'old mobile PC nav still present');
  assert.ok(!/التحكم بالكمبيوتر<\/button>/.test(html), 'old PC section label still in nav');
  // mission pill sits right after the analyze pill inside modePills
  const pills = html.slice(html.indexOf('id="modePills"'), html.indexOf('id="optsBtn"'));
  const iA = pills.indexOf('data-mode="analyze"'), iM = pills.indexOf('data-mode="mission"');
  assert.ok(iA >= 0 && iM > iA, 'mission pill must come after analyze pill');
  const iAEnd = pills.indexOf('</button>', iA);
  assert.ok(iAEnd > 0 && iAEnd < iM && !pills.slice(iAEnd, iM).includes('data-mode='), 'mission pill must be adjacent to analyze');
  assert.ok(pills.slice(iM).includes('مهمة'), 'mission pill label missing');
  const js = await (await fetch(base + '/app.js')).text();
  for (const fn of ['async function runMission', 'function missionCardEl', 'function renderMissionCard', 'function execMissionTool', 'function finishMission', 'function missionSysPrompt', 'function missionModelCall', 'function extractDoActions', 'function extractFileBlocks', 'MISSION_TOOL_ALIAS', 'MISSION_UI_ACT_NAMES', "'/api/pc'", 'waitwindow', "'screen'", "'cursor'", 'keydown', 'moveRel', '[[FILE:']) {
    assert.ok(js.includes(fn), 'missing ' + fn);
  }
  for (const fn of ['function bumpStat', 'function exportAllData', 'function importAllData', 'function wipeAllData', 'window.__cloudSync=CloudSync', 'function cloudMergeChats', 'function missionConfirmChoice', 'function lockMissionTool', 'function compressConvo', 'async function runSubMission', 'function absorbMemories', 'const SKILLS=', 'function setSkill', 'function openImgEditor', 'function openFileEditor', 'function toggleVoiceMode', 'function markDeleted', 'function tombstones']) {
    assert.ok(js.includes(fn), 'missing v3 feature ' + fn);
  }
  assert.ok(js.includes('MISSION_MAX_ROUNDS=28') && js.includes('MISSION_MAX_ACTS=8'), 'mission v2 limits missing');
  assert.ok(!js.includes("showView('pc')") && !js.includes('pcNav:'), 'old PC view references remain in app.js');
  assert.ok(js.includes('function extractTaggedJson') && js.includes('function parseJsonLoose'), 'robust tag parsing missing');
  // stronger site agent: more real actions
  for (const act of ["d==='search'", "d==='image'", "d==='studio'", "d==='video'", "d==='ratio'", "d==='scroll'", "d==='settings'", "d==='palette'", "d==='speak'"]) {
    assert.ok(js.includes(act), 'site action missing: ' + act);
  }
  const css = await (await fetch(base + '/style.css')).text();
  assert.ok(css.includes('.mission-card') && css.includes('.pill.mission-pill'), 'mission CSS missing');
  const bridge = require('fs').readFileSync(path.join(__dirname, '..', 'pc-bridge.ps1'), 'utf8');
  for (const op of ["'moveRel'", "'keydown'", "'keyup'", "'scroll'", "'drag'", "'waitwindow'", "'screen'", "'active'", 'grid']) {
    assert.ok(bridge.includes(op), 'pc bridge missing ' + op);
  }
});

test('جسر /api/pc لوكيل المهمة يعمل ومحمي', async () => {
  const fs = require('fs'), os = require('os');
  const noAuth = await fetch(base + '/api/pc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'env' }) });
  assert.equal(noAuth.status, 401);
  const badOrigin = await fetch(base + '/api/pc', { method: 'POST', headers: { ...H(), Origin: 'https://evil.example' }, body: JSON.stringify({ op: 'env' }) });
  assert.equal(badOrigin.status, 403);
  const env = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'env' }) })).json();
  assert.equal(env.ok, true);
  assert.ok(env.workspace && env.desktop && env.home);
  const idleKill = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'kill' }) })).json();
  assert.equal(idleKill.ok, true);
  const dir = '_nexa_pc_test_' + process.pid;
  const tmp = path.join(os.homedir(), 'NEXA-Projects', dir);
  let shotFile = null, zipFile = null;
  try {
    const w = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'write', path: dir + '/a.txt', content: 'مرحبا NEXA ✅' }) })).json();
    assert.equal(w.ok, true);
    assert.ok(w.path.startsWith(tmp));
    const r = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'read', path: dir + '/a.txt' }) })).json();
    assert.equal(r.text, 'مرحبا NEXA ✅');
    const l = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'list', path: dir }) })).json();
    assert.ok(l.entries.some(e => e.name === 'a.txt'));
    const run = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'run', cmd: 'Write-Output (6*7)' }) })).json();
    assert.equal(run.ok, true);
    assert.match(run.out, /42/);
    const danger = await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'run', cmd: 'del /q something' }) });
    assert.equal(danger.status, 428);
    assert.equal((await danger.json()).needsConfirm, true);
    const badUi = await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'ui', action: 'formatdisk' }) });
    assert.equal(badUi.status, 400);
    const badOp = await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'nope' }) });
    assert.equal(badOp.status, 400);
    // v2 bridge: screen info, active window, waitwindow, safe UI batch, screenshot
    const screen = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'screen' }) })).json();
    assert.equal(screen.ok, true);
    assert.ok(screen.screen.w > 0 && screen.screen.h > 0 && screen.cursor && screen.foreground);
    const active = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'active' }) })).json();
    assert.equal(active.ok, true);
    assert.equal(typeof active.cursor.x, 'number');
    const ww = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'waitwindow', title: 'zzz_nexa_no_such_window_zzz', timeout: 400 }) })).json();
    assert.equal(ww.ok, true); assert.equal(ww.found, false);
    const ui = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'ui', steps: [{ action: 'moveRel', dx: 0, dy: 0 }, { action: 'sleep', ms: 30 }] }) })).json();
    assert.equal(ui.ok, true); assert.equal(ui.count, 2);
    const badStep = await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'ui', steps: [{ action: 'move', x: 'abc' }, { action: 'unknown' }] }) });
    assert.equal(badStep.status, 400);
    const shot = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'screenshot', grid: 100 }) })).json();
    assert.equal(shot.ok, true);
    assert.match(shot.url, /^\/\.shots\/shot-[\d-]+\.png$/);
    shotFile = path.join(__dirname, '..', '.shots', path.basename(shot.url));
    assert.ok(fs.existsSync(shotFile) && fs.statSync(shotFile).size > 5000, 'screenshot file missing');
    assert.ok(shot.width > 0 && shot.height > 0 && shot.cursor);
    // OCR محلي على اللقطة (محرك Windows)
    const ocr = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'ocr', path: shotFile }) })).json();
    assert.equal(typeof ocr.ok, 'boolean', 'ocr did not return ok');
    if (ocr.ok) { assert.equal(typeof ocr.text, 'string'); assert.ok(ocr.lang, 'ocr language missing'); }
    // UIA: فحص شجرة إمكانية الوصول
    const uia = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'uia', action: 'tree', depth: 1, max: 5 }) })).json();
    assert.equal(uia.ok, true, JSON.stringify(uia).slice(0, 300));
    assert.ok(uia.root && uia.root.type, 'uia root missing');
    // تعديل دقيق + نسخ احتياطية + تراجع
    await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'write', path: dir + '/code.js', content: 'const a = 1;\nconsole.log(a);\n' }) });
    const ed = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'edit', path: dir + '/code.js', find: 'const a = 1;', replace: 'const a = 2;' }) })).json();
    assert.equal(ed.ok, true, JSON.stringify(ed).slice(0, 200));
    assert.equal(ed.replaced, 1);
    assert.ok(ed.backup, 'edit should create a backup');
    const rc = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'read', path: dir + '/code.js' }) })).json();
    assert.ok(rc.text.includes('const a = 2;'));
    const bks = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'backups', path: dir + '/code.js' }) })).json();
    assert.ok(bks.backups.length >= 1, 'backup list empty');
    const rs = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'restore', path: dir + '/code.js' }) })).json();
    assert.equal(rs.ok, true);
    const rc2 = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'read', path: dir + '/code.js' }) })).json();
    assert.ok(rc2.text.includes('const a = 1;'), 'restore did not bring the old content back');
    const edMiss = await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'edit', path: dir + '/code.js', find: 'zzz_not_there', replace: 'x' }) });
    assert.equal(edMiss.status, 400);
    // ZIP وdiff
    const zip = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'zip', path: dir }) })).json();
    assert.equal(zip.ok, true, JSON.stringify(zip).slice(0, 200));
    assert.ok(fs.existsSync(zip.path) && zip.bytes > 50, 'zip not created');
    zipFile = zip.path;
    const df = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'diff', a: 'line1\nline2\nline3', b: 'line1\nline2 changed\nline3\nline4' }) })).json();
    assert.equal(df.ok, true);
    assert.equal(df.added, 2);
    assert.equal(df.removed, 1);
    assert.ok(df.diff.includes('line2 changed') && df.diff.includes('line4'));
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    try { if (zipFile) fs.rmSync(zipFile, { force: true }); } catch (e) {}
    try { if (shotFile) fs.rmSync(shotFile, { force: true }); } catch (e) {}
  }
});

test('متصفح الوكيل /api/pc web يعمل: فتح صفحة، DOM، نقر، كتابة، eval، لقطة', async () => {
  const fs = require('fs'), os = require('os');
  const dir = '_nexa_web_test_' + process.pid;
  const tmp = path.join(os.homedir(), 'NEXA-Projects', dir);
  let shotFile = null, webShot = null;
  const call = async body => (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'web', ...body }) })).json();
  try {
    const page = '<!DOCTYPE html><html lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>اختبار NEXA</title></head><body style="font-family:sans-serif;padding:30px"><h1>اختبار NEXA</h1>'
      + '<input id="name" placeholder="اسمك" style="font-size:18px;padding:6px">'
      + '<button onclick="document.getElementById(\'out\').textContent = \'مرحبا \' + document.getElementById(\'name\').value">اضغط هنا</button>'
      + '<div id="out" style="margin-top:12px;font-size:22px">لا شيء</div>'
      + '<iframe id="fr" src="frame.html" style="width:400px;height:120px"></iframe>'
      + '<table id="tb"><tr><th>اسم</th><th>عمر</th></tr><tr><td>محمد</td><td>30</td></tr></table>'
      + '<button onclick="alert(\'تنبيه تجريبي\')">تنبيه</button>'
      + '<a href="data:text/plain;base64,' + Buffer.from('محتوى التنزيل').toString('base64') + '" download="hello-' + process.pid + '.txt">تنزيل</a>'
      + '</body></html>';
    const w = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'write', path: dir + '/t.html', content: page }) })).json();
    assert.equal(w.ok, true);
    const w2 = await (await fetch(base + '/api/pc', { method: 'POST', headers: H(), body: JSON.stringify({ op: 'write', path: dir + '/frame.html', content: '<html lang="ar"><body><button id="ib" onclick="document.getElementById(\'io\').textContent=\'إطار يعمل\'">زر الإطار</button><div id="io">فارغ</div></body></html>' }) })).json();
    assert.equal(w2.ok, true);
    const open = await call({ action: 'open', url: dir + '/t.html' });
    assert.equal(open.ok, true, open.out);
    const dom = await call({ action: 'dom' });
    assert.equal(dom.ok, true);
    assert.ok(dom.items.some(i => i.tag === 'button' && i.text.includes('اضغط')), 'button not listed in dom');
    assert.ok(dom.items.some(i => i.tag === 'input'), 'input not listed in dom');
    const fill = await call({ action: 'fill', field: 'اسمك', value: 'محمد' });
    assert.equal(fill.ok, true, fill.out);
    const click = await call({ action: 'click', text: 'اضغط هنا' });
    assert.equal(click.ok, true, click.out);
    const read = await call({ action: 'read', selector: '#out' });
    assert.equal(read.ok, true);
    assert.ok(read.out.includes('مرحبا محمد'), 'expected result text, got: ' + read.out.slice(0, 200));
    const ev = await call({ action: 'eval', js: "document.querySelector('#out').textContent" });
    assert.equal(ev.ok, true);
    assert.ok(ev.out.includes('مرحبا محمد'));
    await call({ action: 'eval', js: "console.error('nexa_test_error')" });
    const errs = await call({ action: 'errors' });
    assert.equal(errs.ok, true);
    assert.ok(errs.out.includes('nexa_test_error'), 'console error not captured: ' + errs.out.slice(0, 200));
    const audit = await call({ action: 'audit' });
    assert.equal(audit.ok, true);
    assert.ok(Array.isArray(audit.issues), 'audit issues missing');
    assert.ok(audit.counts && typeof audit.counts.warnings === 'number');
    await call({ action: 'eval', js: "document.body.insertAdjacentHTML('beforeend','<div id=\"garble\">״± ״§„ ״© ״± ״§„ ״© ״± ״§„</div>')" });
    const audit2 = await call({ action: 'audit' });
    assert.ok(audit2.issues.some(i => i.kind === 'mojibake'), 'mojibake not detected by audit');
    await call({ action: 'eval', js: "document.getElementById('garble').remove()" });
    const press = await call({ action: 'press', key: 'Escape' });
    assert.equal(press.ok, true);
    const shot = await call({ action: 'screenshot' });
    assert.equal(shot.ok, true, shot.out);
    assert.match(shot.shot, /^\/\.shots\/web-[\d-]+\.png$/);
    webShot = path.join(__dirname, '..', '.shots', path.basename(shot.shot));
    assert.ok(fs.existsSync(webShot) && fs.statSync(webShot).size > 1000, 'web screenshot missing');
    const tabs = await call({ action: 'tabs' });
    assert.equal(tabs.ok, true); assert.ok(tabs.out.includes('t.html'));
    // appaudit: درجة جودة + مقاييس تصميم (الصفحة بسيطة عمداً فلا تتوقع درجة عالية)
    const appa = await call({ action: 'appaudit' });
    assert.equal(typeof appa.score, 'number');
    assert.ok(appa.score >= 0 && appa.score <= 100);
    assert.ok(appa.out.includes('درجة جودة التطبيق'));
    assert.ok(appa.metrics && typeof appa.metrics.rules === 'number');
    assert.ok(appa.perSize && appa.perSize['جوال']);
    assert.ok(Array.isArray(appa.issues));
    assert.ok(appa.issues.some(i => i.kind === 'console'), 'console error must appear in appaudit');
    // سيناريو اختبار كامل (test) + إطارات (frame) + محاكاة جهاز (device)
    const tst = await call({ action: 'test', steps: [
      { action: 'click', text: 'اضغط هنا' },
      { action: 'read', selector: '#out', expect: 'مرحبا محمد' },
      { action: 'fill', field: 'اسمك', value: 'نورة' },
      { action: 'click', text: 'اضغط هنا' },
      { action: 'read', selector: '#out', expect: 'مرحبا نورة' },
      { action: 'click', frame: 'frame.html', text: 'زر الإطار' },
      { action: 'read', frame: 'frame.html', selector: '#io', expect: 'إطار يعمل' }
    ] });
    assert.equal(tst.ok, true, tst.out);
    assert.equal(tst.report.length, 7);
    const bad = await call({ action: 'test', steps: [{ action: 'read', selector: '#out', expect: 'نص مستحيل' }] });
    assert.equal(bad.ok, false);
    assert.ok(bad.out.includes('فاشل'));
    const dev = await call({ action: 'device', name: 'mobile' });
    assert.equal(dev.ok, true); assert.ok(dev.out.includes('390'));
    await call({ action: 'setviewport', width: 1280, height: 800 });
    // الجداول إلى CSV
    const tbl = await call({ action: 'tables' });
    assert.equal(tbl.ok, true);
    assert.ok(tbl.out.includes('محمد') && tbl.out.includes('"30"'), 'table csv missing: ' + tbl.out.slice(0, 200));
    // التنبيهات (alert) تُسجَّل وتُدار
    await call({ action: 'click', text: 'تنبيه' });
    const errs2 = await call({ action: 'errors' });
    assert.ok(errs2.out.includes('dialog.alert'), 'dialog not recorded: ' + errs2.out.slice(0, 250));
    const pol = await call({ action: 'dialog', accept: true });
    assert.equal(pol.ok, true);
    assert.ok(pol.out.includes('accept'));
    // التنزيلات تُحفظ في مجلد التنزيلات
    await call({ action: 'click', text: 'تنزيل' });
    await new Promise(r => setTimeout(r, 900));
    const dl = await call({ action: 'downloads' });
    assert.equal(dl.ok, true);
    assert.ok((dl.downloads || []).some(d => d.name === 'hello-' + process.pid + '.txt'), 'download not saved: ' + dl.out.slice(0, 200));
  } finally {
    try { await call({ action: 'reset' }); } catch (e) {}
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    try { if (webShot) fs.rmSync(webShot, { force: true }); } catch (e) {}
    try { fs.rmSync(path.join(os.homedir(), 'NEXA-Projects', 'downloads', 'hello-' + process.pid + '.txt'), { force: true }); } catch (e) {}
  }
});

/* ==================== NEXA 30: الأصول والواجهة ==================== */
const post = (p, body) => fetch(base + p, { method: 'POST', headers: H(), body: JSON.stringify(body || {}) }).then(r => r.json().then(j => ({ s: r.status, j, h: r.headers })));
const get = p => fetch(base + p, { headers: H() }).then(r => r.json().then(j => ({ s: r.status, j, h: r.headers })));

test('أصول NEXA 30 تُخدَم سليمة والواجهة تحتوي الميزات الثلاثين', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.ok(html.includes('href="nexa30.css"'), 'nexa30.css link missing');
  assert.ok(html.includes('src="nexa30.js"'), 'nexa30.js script missing');
  assert.ok(html.indexOf('nexa30.js') > html.indexOf('src="app.js"'), 'nexa30.js must load after app.js');
  const css = await fetch(base + '/nexa30.css'); assert.equal(css.status, 200);
  const cssT = await css.text(); for (const c of ['.n30-modal', '.n30-hub-grid', '.n30-fcard', '.n30-chip2', '.n30-art-wrap', '.n30-console', '@media']) assert.ok(cssT.includes(c), 'css missing ' + c);
  const jsR = await fetch(base + '/nexa30.js'); assert.equal(jsR.status, 200);
  assert.match(jsR.headers.get('content-type'), /javascript/);
  const js = await jsR.text();
  new (require('node:vm').Script)(js, { filename: 'nexa30.js' });
  for (const fn of ['openResearch', 'openRouterInfo', 'openCouncil', 'openRag', 'openMemory', 'openWeb', 'openArtifacts', 'openSandbox', 'openVision', 'openPublishHub', 'openSlides', 'openPwa', 'openGhost', 'openMacros', 'openBackups', 'openQueue', 'openMissionCenter', 'openTutor', 'openJobs', 'openBots', 'openVoice', 'openNotes', 'openMeetings', 'openWorkspaces', 'openShareCenter', 'openRewards', 'openBilling', 'openSecurity', 'openAgents', 'openDev', 'openHub', 'installN30UI', 'installRouter', 'installRiskGate', 'vaultEncrypt', 'vaultDecrypt', 'runAgent', 'zipStore']) assert.ok(js.includes('function ' + fn), 'nexa30.js missing ' + fn);
  // 30 features exactly
  assert.equal((js.match(/\{ id: \d+, icon:/g) || []).length, 30, 'FEATURES must define exactly 30 entries');
  // palette wiring in app.js
  const app = await (await fetch(base + '/app.js')).text();
  assert.ok(app.includes('window.__nexa30Palette'), 'palette not wired into app.js');
  // service worker updated
  const sw = await (await fetch(base + '/sw.js')).text();
  assert.ok(/nexa-v\d+/.test(sw) && sw.includes('/nexa30.js') && sw.includes('/nexa30.css'), 'sw.js not updated');
});

/* ==================== NEXA 30: الخلفية ==================== */
test('NEXA 30: قائمة الانتقال والمهام المجدولة والتنبيهات', async () => {
  const q1 = await post('/api/queue', { text: 'أرسل لي التقرير', kind: 'chat', title: 'تقرير' });
  assert.equal(q1.s, 200); assert.equal(q1.j.ok, true); const qid = q1.j.item.id; assert.ok(qid);
  const q2 = await get('/api/queue'); assert.ok(q2.j.items.some(x => x.id === qid && x.status === 'pending'));
  const up = await post('/api/queue/update', { id: qid, status: 'done', result: 'تم التنفيذ' }); assert.equal(up.j.item.status, 'done');
  assert.equal((await post('/api/queue', { text: '' })).s, 400, 'empty queue text must be rejected');
  // scheduled cloud job of kind=queue (no LLM call needed)
  const jb = await post('/api/jobs', { name: 'مهمة اختبار', prompt: 'راجع الملفات', kind: 'queue', queueKind: 'mission', everyMin: 60 });
  assert.equal(jb.s, 200); assert.equal(jb.j.ok, true); const jid = jb.j.job.id; assert.equal(jb.j.job.kind, 'queue'); assert.ok(jb.j.job.nextRun > Date.now());
  const jl = await get('/api/jobs'); assert.ok(jl.j.jobs.some(j => j.id === jid)); assert.equal(typeof jl.j.serverKey, 'boolean');
  const run = await post('/api/jobs', { action: 'run', id: jid }); assert.equal(run.s, 200); assert.equal(run.j.ok, true);
  const q3 = await get('/api/queue'); assert.ok(q3.j.items.some(x => x.kind === 'mission' && x.text === 'راجع الملفات'), 'queue job must add a handoff item');
  const del = await post('/api/jobs', { action: 'delete', id: jid }); assert.ok(!del.j.jobs.some(j => j.id === jid));
  // notifications created by the queue job, then read all & clear
  const nt = await get('/api/notifications'); assert.ok(nt.j.items.length >= 1 && nt.j.unread >= 1);
  const rd = await post('/api/notifications/read', { all: true }); assert.equal(rd.j.ok, true);
  const nt2 = await get('/api/notifications'); assert.equal(nt2.j.unread, 0);
  assert.equal((await post('/api/notifications/clear', {})).j.ok, true);
  assert.equal((await get('/api/notifications')).j.items.length, 0);
  // clear done items from queue
  assert.equal((await post('/api/queue/clear', { doneOnly: true })).j.items.every(x => x.status !== 'done'), true);
  assert.equal((await post('/api/queue/clear', {})).j.items.length, 0);
});

test('NEXA 30: المشاركة الموقّعة (كلمة مرور، عداد مشاهدات، صفحة /s/)', async () => {
  assert.equal((await post('/api/share', { content: '   ' })).s, 400);
  const sh = await post('/api/share', { title: 'ملف سري', kind: 'text', content: 'النص السري للمشاركة', pw: 'pass-123', days: 7 });
  assert.equal(sh.s, 200); assert.equal(sh.j.ok, true); assert.ok(sh.j.url.startsWith('/s/')); assert.equal(sh.j.protected, true);
  const signed = sh.j.id;
  assert.ok((await get('/api/shares')).j.shares.some(x => x.id === signed && x.protected));
  // public page viewer
  const pg = await fetch(base + '/s/' + encodeURIComponent(signed)); assert.equal(pg.status, 200); assert.match(await pg.text(), /NEXA/);
  // password protection
  const noPw = await fetch(base + '/api/share/' + encodeURIComponent(signed)); assert.equal(noPw.status, 401); assert.equal((await noPw.json()).needPassword, true);
  const badPw = await fetch(base + '/api/share/' + encodeURIComponent(signed) + '?pw=nope'); assert.equal(badPw.status, 403);
  const okPw = await fetch(base + '/api/share/' + encodeURIComponent(signed) + '?pw=pass-123'); assert.equal(okPw.status, 200);
  const okJson = await okPw.json(); assert.equal(okJson.content, 'النص السري للمشاركة'); assert.equal(okJson.views, 1);
  const unlock = await fetch(base + '/api/share/' + encodeURIComponent(signed) + '/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw: 'pass-123' }) });
  assert.equal(unlock.status, 200); assert.equal((await unlock.json()).views, 2);
  // html share (artifact render in sandboxed iframe)
  const hsh = await post('/api/share', { title: 'تطبيق', kind: 'html', content: '<h1>مرحبا</h1>' });
  assert.equal(hsh.s, 200); const hj = await (await fetch(base + '/api/share/' + encodeURIComponent(hsh.j.id))).json(); assert.equal(hj.kind, 'html'); assert.ok(hj.content.includes('مرحبا'));
  // delete
  assert.equal((await post('/api/share/delete', { id: signed })).j.ok, true);
  assert.equal((await fetch(base + '/api/share/' + encodeURIComponent(signed))).status, 404);
  await post('/api/share/delete', { id: hsh.j.id });
});

test('NEXA 30: المكافآت والفواتير والفوترة (503 صريح بدون بوابة دفع)', async () => {
  const rw = await get('/api/rewards'); assert.equal(rw.s, 200); assert.equal(rw.j.ok, true); assert.match(rw.j.code, /^[A-F0-9]{8}$/); assert.ok(Array.isArray(rw.j.badges) && rw.j.badges.length >= 5);
  const d1 = await post('/api/rewards/daily', {}); assert.equal(d1.s, 200); assert.equal(d1.j.ok, true);
  if (d1.j.already) { assert.ok(d1.j.bonus >= 5); } else { assert.equal(d1.j.added, 5); assert.equal(d1.j.streak, 1); assert.equal(d1.j.bonus, 5); }
  const d2 = await post('/api/rewards/daily', {}); assert.equal(d2.j.already, true);
  assert.equal((await post('/api/rewards/claim', { code: rw.j.code })).s, 400, 'own referral code must be rejected');
  assert.equal((await post('/api/rewards/claim', { code: 'NOPE1234' })).s, 404);
  const rw2 = await get('/api/rewards'); assert.equal(rw2.j.checkedToday, true); assert.ok(rw2.j.bonus >= 5); assert.ok(rw2.j.bonuses.length >= 1);
  const bl = await get('/api/billing'); assert.equal(bl.s, 200); assert.equal(bl.j.ok, true); assert.equal(bl.j.plan, 'owner'); assert.ok(Array.isArray(bl.j.invoices) && bl.j.invoices.length >= 1); assert.equal(bl.j.checkoutReady, false);
  const co = await post('/api/billing/checkout', {}); assert.equal(co.s, 503); assert.ok(['NO_PAYMENT_PROVIDER', 'PAYMENT_NOT_WIRED'].includes(co.j.code), 'checkout must honestly report missing provider, got ' + co.j.code);
});

test('NEXA 30: مركز الأمان — 2FA TOTP حقيقي + أكواد استرجاع + إنهاء الجلسات + الخزنة', async () => {
  const crypto = require('node:crypto');
  const b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const totp = secret => {
    let bits = 0, val = 0; const out = [];
    for (const ch of secret) { val = (val << 5) | b32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
    const buf = Buffer.alloc(8); buf.writeUInt32BE(0, 0); buf.writeUInt32BE(Math.floor(Date.now() / 1000 / 30), 4);
    const h = crypto.createHmac('sha1', Buffer.from(out)).update(buf).digest(); const o = h[h.length - 1] & 15;
    return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0');
  };
  const ov = await get('/api/security/overview'); assert.equal(ov.s, 200); assert.equal(ov.j.email, 'owner@local'); assert.equal(ov.j.totp.enabled, false); assert.equal(ov.j.sessions[0].current, true);
  // 2FA setup + wrong code rejected
  const su = await post('/api/security/2fa/setup', {}); assert.equal(su.s, 200); assert.match(su.j.secret, /^[A-Z2-7]{20,32}$/); assert.ok(su.j.otpauth.includes('otpauth://totp/') && su.j.otpauth.includes(su.j.secret));
  assert.equal((await post('/api/security/2fa/enable', { code: '000000' })).s, 400, 'wrong TOTP code must be rejected');
  const en = await post('/api/security/2fa/enable', { code: totp(su.j.secret) }); assert.equal(en.s, 200); assert.equal(en.j.ok, true); assert.equal(en.j.recoveryCodes.length, 8);
  assert.equal((await post('/api/security/2fa/setup', {})).s, 400, 'setup while enabled must be rejected');
  const ov2 = await get('/api/security/overview'); assert.equal(ov2.j.totp.enabled, true); assert.equal(ov2.j.totp.recoveryLeft, 8);
  // revoke-all returns fresh cookie
  const ra = await post('/api/security/revoke-all', {}); assert.equal(ra.s, 200); assert.equal(ra.j.ok, true); assert.match(ra.h.get('set-cookie') || '', /nexa_user=/);
  // disable with a recovery code (single-use list consumed)
  assert.equal((await post('/api/security/2fa/disable', { code: 'BADCODE' })).s, 403);
  const dis = await post('/api/security/2fa/disable', { code: en.j.recoveryCodes[0] }); assert.equal(dis.s, 200); assert.equal(dis.j.ok, true);
  const ov3 = await get('/api/security/overview'); assert.equal(ov3.j.totp.enabled, false);
  // vault (client-side AES-GCM blob stored server-side; server only stores ciphertext fields)
  const v0 = await get('/api/vault'); assert.equal(v0.s, 200); assert.equal(v0.j.vault, null);
  assert.equal((await post('/api/vault', { blob: {} })).s, 400);
  const blob = { ct: 'cipher-text-base64', iv: 'iv-base64', salt: 'salt-base64', iter: 150000, v: 1 };
  const vp = await post('/api/vault', { blob }); assert.equal(vp.s, 200); assert.equal(vp.j.ok, true);
  const v1 = await get('/api/vault'); assert.equal(v1.j.vault.ct, blob.ct); assert.equal(v1.j.vault.salt, blob.salt); assert.equal(v1.j.vault.iter, 150000);
  const ov4 = await get('/api/security/overview'); assert.equal(ov4.j.vault.hasData, true);
  assert.equal((await post('/api/vault', { action: 'delete' })).j.ok, true, 'vault delete action must work');
  assert.equal((await get('/api/vault')).j.vault, null);
  // notes cloud sync
  assert.equal((await post('/api/notes', { notes: 'bad' })).s, 400);
  const ns = await post('/api/notes', { notes: [{ id: 'n1', title: 'فكرة', body: 'محتوى الملاحظة', tags: ['عمل'] }] }); assert.equal(ns.s, 200); assert.equal(ns.j.count, 1);
  const ng = await get('/api/notes'); assert.equal(ng.j.notes[0].title, 'فكرة'); assert.deepEqual(ng.j.notes[0].tags, ['عمل']);
});

test('NEXA 30: مساحات العمل المشتركة (دور، رصيد مشترك، مشاركة، حذف)', async () => {
  const cr = await post('/api/workspaces', { action: 'create', name: 'فريق الاختبار' }); assert.equal(cr.s, 200); const id = cr.j.workspace.id; assert.equal(cr.j.workspace.myRole, 'owner'); assert.match(cr.j.workspace.invite, /^[A-F0-9]{8}$/);
  const ls = await get('/api/workspaces'); assert.ok(ls.j.workspaces.some(w => w.id === id));
  assert.equal((await post('/api/workspaces', { action: 'join', code: 'ZZZZZZZZ' })).s, 404);
  // ensure bonus exists
  await post('/api/rewards/daily', {});
  const rw = await get('/api/rewards'); const bonus0 = rw.j.bonus; assert.ok(bonus0 >= 5, 'daily bonus expected');
  const con = await post('/api/workspaces', { action: 'contribute', id, amount: 3 }); assert.equal(con.s, 200); assert.equal(con.j.workspace.pool, 3);
  assert.equal((await get('/api/rewards')).j.bonus, bonus0 - 3);
  assert.equal((await post('/api/workspaces', { action: 'contribute', id, amount: 9999 })).s, 400, 'contribute more than bonus must fail');
  const cl = await post('/api/workspaces', { action: 'claim', id, amount: 2 }); assert.equal(cl.s, 200); assert.equal(cl.j.workspace.pool, 1); assert.equal(cl.j.claimedToday, 2);
  assert.equal((await get('/api/rewards')).j.bonus, bonus0 - 1);
  const sh = await post('/api/workspaces', { action: 'share', id, title: 'مستند مشترك', content: 'نص مشترك للفريق' }); assert.equal(sh.s, 200); assert.ok(sh.j.workspace.shared.some(x => x.title === 'مستند مشترك'));
  const rn = await post('/api/workspaces', { action: 'rename', id, name: 'فريق NEXA' }); assert.equal(rn.j.workspace.name, 'فريق NEXA');
  const li = await post('/api/workspaces', { action: 'limits', id, limit: 500 }); assert.equal(li.j.workspace.memberDailyCredits, 500);
  // audit log kept
  assert.ok((li.j.workspace.audit || []).length >= 5);
  const dl = await post('/api/workspaces', { action: 'delete', id }); assert.equal(dl.j.deleted, true);
  assert.ok(!(await get('/api/workspaces')).j.workspaces.some(w => w.id === id));
});

test('NEXA 30: منصة المطوّرين — مفاتيح API و /api/v1 وHooks وWebhooks وأدوات HTTP', async () => {
  // keys
  const k = await post('/api/dev/keys', { name: 'سكربت اختبار' }); assert.equal(k.s, 200); assert.match(k.j.key, /^nx_[a-f0-9]{48}$/); const kid = k.j.meta.id;
  const kl = await get('/api/dev/keys'); assert.ok(kl.j.keys.some(x => x.id === kid && x.prefix.endsWith('…') && !x.revoked));
  assert.ok(!JSON.stringify(kl.j).includes(k.j.key), 'raw key must never be listed again');
  // /api/v1 auth + shape
  const noKey = await fetch(base + '/api/v1/models'); assert.equal(noKey.status, 401);
  const badKey = await fetch(base + '/api/v1/models', { headers: { Authorization: 'Bearer nx_' + '0'.repeat(48) } }); assert.equal(badKey.status, 401);
  const v1m = await fetch(base + '/api/v1/models', { headers: { Authorization: 'Bearer ' + k.j.key } }); assert.equal(v1m.status, 200);
  const v1j = await v1m.json(); assert.equal(v1j.object, 'list'); assert.ok(v1j.data.some(m => m.id === 'auto'));
  const badChat = await fetch(base + '/api/v1/chat', { method: 'POST', headers: { Authorization: 'Bearer ' + k.j.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'auto', messages: [] }) });
  assert.equal(badChat.status, 400); const bj = await badChat.json(); assert.equal(bj.error.type, 'invalid_request_error');
  const noAuthChat = await fetch(base + '/api/v1/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"messages":[{"role":"user","content":"hi"}]}' }); assert.equal(noAuthChat.status, 401);
  const us = await get('/api/dev/usage'); assert.equal(us.s, 200); assert.equal(us.j.baseUrl, '/api/v1/chat'); assert.equal(typeof us.j.serverModelReady, 'boolean'); assert.ok(us.j.apiKeys.some(x => x.id === kid));
  // revoke kills the key
  assert.equal((await post('/api/dev/keys', { action: 'revoke', id: kid })).j.ok, true);
  assert.equal((await fetch(base + '/api/v1/models', { headers: { Authorization: 'Bearer ' + k.j.key } })).status, 401, 'revoked key must stop working');
  // webhooks: SSRF blocked, add/list/delete, secret shown once
  assert.equal((await post('/api/dev/webhooks', { action: 'add', url: 'http://127.0.0.1:9/x' })).s, 400, 'private webhook url must be blocked');
  assert.equal((await post('/api/dev/webhooks', { action: 'add', url: 'http://localhost/x' })).s, 400);
  const wh = await post('/api/dev/webhooks', { action: 'add', url: 'https://example.com/nexa-hook-test', events: ['job.run'] }); assert.equal(wh.s, 200); assert.match(wh.j.webhook.secret, /^[a-f0-9]{32}$/); const wid = wh.j.webhook.id;
  const whl = await get('/api/dev/webhooks'); const wl = whl.j.webhooks.find(w => w.id === wid); assert.ok(wl && wl.secretHint.endsWith('…') && !wl.secret, 'webhook secret must be hidden after creation');
  const fired = await post('/api/dev/webhooks', { action: 'fire', event: 'other.event', data: { a: 1 } }); assert.equal(fired.s, 200); assert.ok(fired.j.fired >= 1);
  assert.equal((await post('/api/dev/webhooks', { action: 'delete', id: wid })).j.ok, true);
  assert.ok(!(await get('/api/dev/webhooks')).j.webhooks.some(w => w.id === wid));
  // incoming hooks: notify + queue kinds work end-to-end without any token
  const hk = await post('/api/dev/hooks', { name: 'Hook اختبار', kind: 'notify', prompt: 'تنبيه خارجي' }); assert.equal(hk.s, 200); const hurl = hk.j.hook.url; assert.ok(hurl.startsWith('/api/hooks/')); const hid = hk.j.hook.id;
  const pub = await fetch(base + hurl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'حدث من خدمة خارجية' }) }); assert.equal(pub.status, 200); assert.equal((await pub.json()).ok, true);
  const nt = await get('/api/notifications'); assert.ok(nt.j.items.some(x => x.title === 'تنبيه خارجي' && x.body === 'حدث من خدمة خارجية'), 'incoming hook must create notification');
  const hq = await post('/api/dev/hooks', { name: 'Hook قائمة', kind: 'queue', prompt: 'عنوان القائمة' });
  const pub2 = await fetch(base + hq.j.hook.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'نص خام للقائمة' }); assert.equal(pub2.status, 200);
  assert.ok((await get('/api/queue')).j.items.some(x => x.title === 'عنوان القائمة' && x.text === 'نص خام للقائمة'));
  assert.ok((await get('/api/dev/hooks')).j.hooks.some(x => x.id === hid && x.kind === 'notify'));
  assert.equal((await post('/api/dev/hooks', { action: 'delete', id: hid })).j.ok, true);
  assert.equal((await fetch(base + hurl, { method: 'POST', body: 'x' })).status, 404, 'deleted hook must stop working');
  await post('/api/dev/hooks', { action: 'delete', id: hq.j.hook.id });
  // HTTP tools: SSRF guard, save, run against a public URL, delete
  assert.equal((await post('/api/dev/http-tools', { action: 'save', tools: [{ name: 'bad', method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' }] })).s, 400);
  assert.equal((await post('/api/dev/http-tools', { action: 'save', tools: [{ name: 'bad2', method: 'GET', url: 'http://192.168.1.1/' }] })).s, 400);
  const sv = await post('/api/dev/http-tools', { action: 'save', tools: [{ name: 'مثال', method: 'GET', url: 'https://example.com/' }] }); assert.equal(sv.s, 200); assert.equal(sv.j.tools.length, 1); const tid = sv.j.tools[0].id;
  assert.ok((await get('/api/dev/http-tools')).j.tools.some(x => x.id === tid));
  const run = await post('/api/dev/http-tools', { action: 'run', toolId: tid }); assert.equal(run.s, 200); assert.equal(run.j.ok, true); assert.equal(run.j.status, 200); assert.ok(String(run.j.text).length > 15);
  const sv2 = await post('/api/dev/http-tools', { action: 'save', tools: [] }); assert.equal(sv2.j.tools.length, 0);
});

test('NEXA 30: البوتات — ربط الحساب بكود والتحقق من الواجهة (بدون توكنات يعمل بصدق)', async () => {
  const st = await get('/api/bots/status'); assert.equal(st.s, 200); assert.equal(typeof st.j.telegram.configured, 'boolean'); assert.equal(typeof st.j.whatsapp.configured, 'boolean');
  assert.equal(st.j.telegram.webhookPath, '/api/bot/telegram'); assert.equal(st.j.whatsapp.webhookPath, '/api/bot/whatsapp');
  const lk = await post('/api/bot/link', {}); assert.equal(lk.s, 200); assert.match(lk.j.code, /^[A-F0-9]{6}$/);
  // Telegram webhook is public: secret header only enforced when TELEGRAM_WEBHOOK_SECRET is configured
  const tg = await fetch(base + '/api/bot/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { chat: { id: 778899 }, text: '/start ' + lk.j.code } }) });
  assert.ok(tg.status === 200 || tg.status === 401, 'telegram webhook status: ' + tg.status);
  if (tg.status === 200) {
    const st2 = await get('/api/bots/status'); assert.ok(st2.j.linked.telegram.some(x => String(x.chatId) === '778899'), 'bot link must be stored');
  }
  // WhatsApp verification rejected without the configured verify token
  const wa = await fetch(base + '/api/bot/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123'); assert.equal(wa.status, 403);
});

test('NEXA 30: صفحة مشاركة عامة لا تتطلب دخولاً عند تفعيل كلمة المرور', async () => {
  // sanity check on the viewer script: it must call the public /api/share endpoint with the signed token and handle needPassword
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'nexa30-server.js'), 'utf8');
  assert.ok(src.includes('needPassword') && src.includes('/api/share/') && src.includes('sandbox'));
  const start = require('fs').readFileSync(path.join(__dirname, '..', 'start-server.js'), 'utf8');
  assert.ok(start.includes('function publicApi') && start.includes("'/s/'") && start.includes('NX30.sharePage'), 'public share must bypass the login gate');
  assert.ok(start.includes('verifyTotp') && start.includes('totpAt') && start.includes('needTotp'), '2FA login wiring missing');
});
