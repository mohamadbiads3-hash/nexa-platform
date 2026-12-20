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
  assert.ok(js.includes('FOLLOW:') && js.includes('[[NEXA:'), 'prompt protocols missing');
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
