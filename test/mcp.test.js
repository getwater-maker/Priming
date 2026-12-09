'use strict';
// node test/mcp.test.js — 🤖 Claude 연결(MCP) 1단계(v1.0.77): 통로(core/mcp-bridge) + stdio 중계(mcp/priming-mcp.js)
//   ① 통로: 토큰이 맞아야 답한다 · 모르는 요청 · 로그인 전 거부 · 앱이 꺼지면(통로·토큰 없음) {off:true} · 닫으면 토큰 파일을 지운다
//   ② 중계(JSON-RPC stdio · 실제 node 프로세스): initialize · tools/list(도구 12개 · 이름 앞머리 longform_ · 읽기 6 + 실행 6 표시) · 모르는 메서드
//   ③ 파일 도구: logs(오늘·날짜·tail·grep·errorsOnly · log-scrub 으로 키·이메일·사용자 폴더·유튜브 제목을 가림) · script_check(빈 프롬프트·🟥 미확인) · inbox
//   ④ 앱 도구: status·queue·today 가 통로로 간다 · 앱이 꺼지면 「꺼져 있음」만(오류 아님) · 파일 도구는 그대로 답한다
//   ⑤ 판 나누기: FEATURES.mcp 는 로이판만 · 판매판이면 main 이 통로를 열지 않는다(소스 검사)
// 안전: 통로·토큰·로그·받은 편지함 모두 임시(PM_MCP_PIPE · PM_MCP_TOKEN_FILE · PM_MCP_LOG_DIR · PM_UI_SMOKE+PM_INBOX_HOME) — 로이 앱과 겹치지 않는다.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-test-'));
const PIPE = process.platform === 'win32' ? `\\\\.\\pipe\\pm-mcp-test-${process.pid}` : path.join(TMP, 'pipe.sock');
const TOKEN = path.join(TMP, 'mcp-token');
const LOGS = path.join(TMP, 'logs');
const HOME = path.join(TMP, 'home');
process.env.PM_MCP_PIPE = PIPE; process.env.PM_MCP_TOKEN_FILE = TOKEN;
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, 'utf8'); return p; };
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const BR = require(path.join(ROOT, 'core', 'mcp-bridge'));

// ── 중계 프로세스 ──
function relay() {
  const env = { ...process.env, PM_MCP_PIPE: PIPE, PM_MCP_TOKEN_FILE: TOKEN, PM_MCP_LOG_DIR: LOGS, PM_UI_SMOKE: '1', PM_INBOX_HOME: HOME };
  const cp = spawn(process.execPath, [path.join(ROOT, 'mcp', 'priming-mcp.js')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', seq = 0, junk = [];
  const waiters = new Map();
  cp.stdout.setEncoding('utf8');
  cp.stdout.on('data', (d) => {
    buf += d; let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      let j; try { j = JSON.parse(line); } catch (_) { junk.push(line); continue; }
      const f = waiters.get(j.id); if (f) { waiters.delete(j.id); f(j); } else junk.push(line);
    }
  });
  let err = ''; cp.stderr.on('data', (d) => { err += d; });
  const rpc = (method, params) => new Promise((res, rej) => {
    const id = ++seq; waiters.set(id, res);
    cp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    setTimeout(() => { if (waiters.has(id)) { waiters.delete(id); rej(new Error('답 없음: ' + method + ' ' + err)); } }, 30000);
  });
  const note = (method, params) => cp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  const call = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); return r.result; };
  return { cp, rpc, note, call, junk, end: () => new Promise((r) => { cp.on('close', r); cp.stdin.end(); }) };
}

(async () => {
  // ── ① 통로 ──
  console.log('① 통로(core/mcp-bridge)');
  ok(BR.pipeName() === PIPE && BR.tokenFile() === TOKEN, '시험 통로·토큰 파일은 PM_MCP_PIPE·PM_MCP_TOKEN_FILE 로 따로');
  ok((await BR.call('status')).off === true, '토큰 파일이 없으면(앱이 꺼짐) {off:true}');
  let allow = true; const logs = [];
  const srv = await BR.startServer({
    methods: {
      status: async () => ({ running: true, version: 'T', summary: '시험 앱' }),
      queue: async (a) => ({ total: 1, items: [{ order: 1, title: '대본', limit: a.limit || null }], summary: '큐 1편' }),
      today: async (a) => ({ today: '2026-12-09', items: [], channel: a.channel || null, summary: '오늘 0편' }),
      boom: async () => { throw new Error('일부러 실패'); },
    },
    allow: () => allow, log: (t) => logs.push(t),
  });
  ok(!!srv && fs.readFileSync(TOKEN, 'utf8').trim() === srv.token && srv.token.length === 64, '열면 토큰(64자)을 파일에 쓴다');
  const r1 = await BR.call('status');
  ok(r1.ok && r1.result.version === 'T', '토큰이 맞으면 답한다');
  const r2 = await BR.call('nope');
  ok(!r2.ok && /모르는 요청/.test(r2.error), '모르는 요청은 거절');
  const r3 = await BR.call('boom');
  ok(!r3.ok && /일부러 실패/.test(r3.error) && logs.some((l) => /boom ⚠ 실패/.test(l)) && !logs.some((l) => /[✗❌🐞]/.test(l)), '처리 실패는 까닭을 돌려주고 로그는 ⚠(✗·❌·🐞 를 쓰지 않는다 — 오류 자동 전송이 잡지 않게)');
  allow = false;
  const r4 = await BR.call('status');
  ok(!r4.ok && /로그인이 필요/.test(r4.error), '로그인 전(allow 거짓)이면 답하지 않는다');
  allow = true;
  // 틀린 토큰
  const real = fs.readFileSync(TOKEN, 'utf8');
  fs.writeFileSync(TOKEN, 'f'.repeat(64));
  const r5 = await BR.call('status');
  ok(!r5.ok && /토큰/.test(r5.error) && logs.some((l) => /열쇠가 맞지 않는/.test(l)), '토큰이 틀리면 거절 + 로그');
  fs.writeFileSync(TOKEN, real);
  // 같은 통로 두 번 열기 → null(먼저 연 쪽이 그대로)
  const dup = await BR.startServer({ methods: {}, log: (t) => logs.push(t) });
  ok(dup === null && fs.readFileSync(TOKEN, 'utf8') === real, '같은 통로가 이미 열려 있으면 열지 않고 토큰도 덮지 않는다');

  // ── ② 중계 ──
  console.log('② 중계(mcp/priming-mcp.js · JSON-RPC stdio)');
  const R = relay();
  const init = await R.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  ok(init.result && init.result.protocolVersion === '2025-06-18' && init.result.serverInfo.name === 'priming-longform' && init.result.capabilities.tools, 'initialize — 연결 이름 priming-longform · tools 기능');
  const init2 = await R.rpc('initialize', { protocolVersion: '1999-01-01' });
  ok(init2.result && /^20\d\d-/.test(init2.result.protocolVersion), '모르는 프로토콜 판이면 아는 판으로 답한다');
  R.note('notifications/initialized', {});
  const list = await R.rpc('tools/list', {});
  const names = list.result.tools.map((t) => t.name).sort();
  ok(JSON.stringify(names) === JSON.stringify(['longform_cost', 'longform_inbox', 'longform_logs', 'longform_make', 'longform_queue', 'longform_reload', 'longform_request', 'longform_script_check', 'longform_status', 'longform_stop', 'longform_today', 'longform_upload']), '도구 12개 · 앞머리 longform_: ' + names.join(','));
  ok(list.result.tools.every((t) => t.annotations && t.inputSchema && t.inputSchema.type === 'object' && t.description), '모두 입력 꼴 · 설명 · 표시');
  const RO = new Set(['longform_status', 'longform_queue', 'longform_today', 'longform_cost', 'longform_request', 'longform_script_check', 'longform_logs', 'longform_inbox']);
  ok(list.result.tools.every((t) => t.annotations.readOnlyHint === RO.has(t.name)), '읽기 8개만 readOnlyHint · make·upload·stop·reload 는 아님');
  ok(list.result.tools.find((t) => t.name === 'longform_upload').annotations.openWorldHint === true && list.result.tools.find((t) => t.name === 'longform_stop').annotations.destructiveHint === true, '업로드 = 밖으로 · 멈춤 = 되돌릴 수 없음 표시');
  ok(!names.some((x) => /cap|limit|setting|budget_set|set_/i.test(x)), '⛔ 상한·설정을 바꾸는 도구가 없다');
  const nf = await R.rpc('foo/bar', {});
  ok(nf.error && nf.error.code === -32601, '모르는 메서드 = -32601');
  const ping = await R.rpc('ping', {});
  ok(ping.result && typeof ping.result === 'object', 'ping');

  // ── ③ 파일 도구 ──
  console.log('③ 파일 도구');
  const today = kstDay();
  w(path.join(LOGS, today + '.log'), [
    '[09:00:00] 앱 시작 v1.0.77',
    '[09:00:01] api_key=sk-ant-abcdefghijklmnop1234567890 연결',
    '[09:00:02] 메일 someone@example.com · 폴더 C:\\Users\\Roy\\Desktop',
    '[09:00:03] ✅ 유튜브 업로드 끝 「비밀 영상 제목」',
    '[09:00:04] ✗ 그림 단계 실패 — kie 402',
    '[09:00:05] 평범한 줄 사과',
    '[09:00:06] ⚠ 경고 줄 사과',
  ].join('\n') + '\n');
  w(path.join(LOGS, '2026-12-01.log'), '[01:00:00] 옛날 줄\n');
  let L = (await R.call('longform_logs', {})).structuredContent;
  const all = L.lines.join('\n');
  ok(L.date === today && L.total === 7 && L.lines.length === 7, '오늘 로그 전부(7줄)');
  ok(!/sk-ant-|someone@example|Users\\Roy|비밀 영상 제목/.test(all) && /<가림>|<키>/.test(all) && /<이메일>/.test(all) && /「<가림>」/.test(all), 'log-scrub — 키·이메일·사용자 폴더·유튜브 제목을 가린다');
  L = (await R.call('longform_logs', { errorsOnly: true })).structuredContent;
  ok(L.lines.length === 2 && L.lines.every((l) => /✗|⚠/.test(l)), 'errorsOnly — 오류·경고 줄만(2)');
  L = (await R.call('longform_logs', { grep: '사과', tail: 1 })).structuredContent;
  ok(L.matched === 2 && L.lines.length === 1 && /경고 줄 사과/.test(L.lines[0]), 'grep + tail(거른 뒤 끝 1줄)');
  L = (await R.call('longform_logs', { date: '2026-12-01' })).structuredContent;
  ok(L.lines.length === 1 && /옛날 줄/.test(L.lines[0]), '날짜 지정');
  L = (await R.call('longform_logs', { date: '2020-01-01' })).structuredContent;
  ok(L.lines.length === 0 && L.availableDates.includes(today), '없는 날 = 빈 목록 + 있는 날짜 안내');
  const badDate = await R.call('longform_logs', { date: '../../x' });
  ok(badDate.isError === true, '날짜 꼴이 아니면 거절(경로 넘기 차단)');

  // 대본 점검
  const md = w(path.join(TMP, 'scripts', '[시험_1209] 점검 대본.md'), [
    '# 점검 대본', '', '## 첫째 마당', '', '### 절 1', '> 🖼️ 이미지: a quiet room, soft light', '',
    '첫 문장이다. 둘째 문장이다.', '', '### 절 2', '',
    '> 📝 🟥 경험 · 가안', '그날 나는 시장에서 사과를 샀다. 아무도 몰랐다.', '',
  ].join('\n'));
  const C = (await R.call('longform_script_check', { path: md })).structuredContent;
  ok(C && C.sentences >= 4 && C.groups >= 2, `문장 ${C && C.sentences} · 그룹 ${C && C.groups}`);
  ok(C.problems.some((p) => p.kind === 'emptyPrompt') && C.royOpen === 1 && C.ok === false && /🟥 미확인 경험 1/.test(C.summary), '빈 프롬프트 그룹 · 🟥 미확인 경험 1 → ok 거짓(만들기가 막힌다)');
  const md2 = w(path.join(TMP, 'scripts', 'ok.md'), ['# 좋은 대본', '', '## 마당', '', '### 절', '> 🖼️ 이미지: a hill at dawn', '', '문장 하나다. 문장 둘이다.', ''].join('\n'));
  const C2 = (await R.call('longform_script_check', { path: md2 })).structuredContent;
  ok(C2.ok === true && C2.royOpen === 0 && !C2.problems.length && /^✅/.test(C2.summary), '문제 없는 대본 = ✅');
  ok((await R.call('longform_script_check', { path: 'relative.md' })).isError === true, '상대 경로 거절');
  ok((await R.call('longform_script_check', { path: path.join(TMP, 'none.md') })).isError === true, '없는 파일 거절');
  ok(fs.readFileSync(md, 'utf8').includes('🟥 경험 · 가안'), '대본 파일은 고치지 않는다');

  // 받은 편지함
  const IN = path.join(HOME, 'inbox');
  w(path.join(IN, 'a.json'), JSON.stringify({ ver: 1, kind: 'render', script: 'D:\\x\\[가_1209] 새 편.md' }));
  w(path.join(IN, '거절', 'b.json'), JSON.stringify({ ver: 1, kind: 'render', script: 'D:\\x\\[나_1209] 거절 편.md', reason: '패키징 미완', detail: '제목 없음' }));
  w(path.join(IN, '.c.json'), '{}');
  w(path.join(HOME, 'auto-make.json'), JSON.stringify({ paused: true, allowChannels: ['채널갑'] }));
  w(path.join(HOME, 'progress.json'), JSON.stringify({ ver: 1, at: '2026-12-09 09:00:00', state: 'idle' }));
  const I = (await R.call('longform_inbox', {})).structuredContent;
  ok(I.paused === true && JSON.stringify(I.allowChannels) === '["채널갑"]', '멈춤 상태·받는 채널');
  ok(I.new.count === 1 && I.new.items[0].script === '[가_1209] 새 편.md' && I.rejected.count === 1 && I.rejected.items[0].reason === '패키징 미완' && I.doing.count === 0, '새 쪽지 1 · 거절 1(사유) · 임시 이름(.c.json)은 빼고');
  ok(I.progress && I.progress.state === 'idle', 'progress.json');
  ok(fs.existsSync(path.join(IN, 'a.json')) && fs.existsSync(path.join(IN, '거절', 'b.json')), '쪽지를 옮기지 않는다');

  // ── ④ 앱 도구 ──
  console.log('④ 앱 도구(통로)');
  const S1 = await R.call('longform_status');
  ok(!S1.isError && S1.structuredContent.running === true && S1.structuredContent.version === 'T', 'status → 통로');
  const Q1 = (await R.call('longform_queue', { limit: 3 })).structuredContent;
  ok(Q1.items[0].limit === 3, 'queue 인자가 넘어간다');
  const T1 = (await R.call('longform_today', { channel: '채널갑' })).structuredContent;
  ok(T1.channel === '채널갑', 'today 인자가 넘어간다');
  allow = false;
  const S2 = await R.call('longform_status');
  ok(S2.isError === true && /로그인이 필요/.test(S2.content[0].text), '로그인 전이면 오류로 알린다');
  allow = true;
  srv.close();
  ok(!fs.existsSync(TOKEN), '통로를 닫으면 토큰 파일을 지운다');
  const S3 = await R.call('longform_status');
  ok(!S3.isError && S3.structuredContent.running === false && /꺼져 있습니다/.test(S3.structuredContent.summary) && S3.structuredContent.version, '앱이 꺼지면 status = running:false(오류 아님) + 디스크 버전');
  const Q3 = await R.call('longform_queue');
  ok(!Q3.isError && Q3.structuredContent.running === false && /앱을 켜지 않습니다/.test(Q3.structuredContent.summary), 'queue 도 「꺼져 있음」만(앱을 켜지 않는다)');
  ok(!(await R.call('longform_logs')).isError, '꺼져 있어도 파일 도구는 답한다');
  // 토큰은 남았는데 통로가 없는 경우(앱이 비정상 종료)
  w(TOKEN, 'a'.repeat(64));
  const S4 = await R.call('longform_status');
  ok(S4.structuredContent && S4.structuredContent.running === false, '토큰만 남고 통로가 없으면(비정상 종료) 꺼짐으로 본다');
  ok(R.junk.length === 0, 'stdout 에 JSON-RPC 아닌 줄 없음');
  await R.end();

  // ── ⑤ 판 나누기·소스 ──
  console.log('⑤ 판 나누기 · 소스');
  const ED = require(path.join(ROOT, 'core', 'edition'));
  ok(ED.FEATURES.mcp && JSON.stringify(ED.FEATURES.mcp.editions) === '["studio"]' && ED.FEATURES.mcp.files.includes('mcp/') && ED.FEATURES.mcp.files.includes('core/mcp-bridge.js'), 'FEATURES.mcp = 로이판만 · 파일 mcp/ · core/mcp-bridge.js');
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  ok(/async function _mcpStart\(\) \{\s*\n\s*if \(MCP\.srv \|\| HEADLESS \|\| !feat\('mcp'\)\) return;\s*\n\s*if \(process\.env\.PM_UI_SMOKE && !process\.env\.PM_MCP_PIPE\) return;/.test(main), '_mcpStart: 판매판·무인 실행·PM_MCP_PIPE 없는 E2E 에선 열지 않는다');
  ok(!/require\('\.\/core\/mcp-bridge'\)/.test(main.slice(0, main.indexOf('async function _mcpStart'))), 'mcp-bridge 는 _mcpStart 안에서만 읽는다(판매판에 파일이 없어도 main 이 켜진다)');
  const iFinal = main.indexOf('const IPC_FINAL = new Map()'), iWorld = main.indexOf('WORLD.wrapHandle(ipcMain,');
  ok(iFinal > 0 && iFinal < iWorld, '처리기 표 감싸기는 다른 감싸기(세계·판·회원 확인)보다 먼저(= 맨 안쪽)');
  const mcpBlock = main.slice(main.indexOf('const MCP = { srv: null }'), main.indexOf('async function _mcpStart'));
  const mt = main.slice(main.indexOf('const MCP_METHODS = {'), main.indexOf('async function _mcpStart'));
  const mkeys = [...mt.matchAll(/\b([a-z]+):\s*(?:async\s*)?\(/g)].map((m) => m[1]).sort();
  ok(JSON.stringify(mkeys) === JSON.stringify(['cost', 'make', 'queue', 'reload', 'request', 'status', 'stop', 'today', 'upload']), '⛔ 통로가 받는 요청 표 = 9개(상한·설정을 바꾸는 요청 없음): ' + mkeys.join(','));
  ok(!/saveSettings/.test(mcpBlock.replace(/ipcMain\.handle\('mcp-settings-set'[\s\S]*?\n\}\);/, '')), '상한 저장(saveSettings)은 화면 IPC mcp-settings-set 한 곳만');
  ok(/IB\.writeJsonAtomic\(file, \{ ver: 1, kind: rec\.kind/.test(mcpBlock) && !/_runBatch\(|_openScriptEntries\(|enqueueYtUpload\(/.test(mcpBlock), '실행 길 = 받은 편지함 쪽지 하나(⛔ MCP 전용 제작·업로드 길 없음)');
  ok(!/select-queue-item|set-mode|selectQueueItem|WORLD\.setView/.test(mcpBlock), 'MCP 다리는 화면을 옮기는 IPC 를 부르지 않는다');
  ok(!/\.url\b/.test(mcpBlock.replace(/영상 주소\(url\)/, '')), 'queue 는 업로드 영상 주소(url)를 싣지 않는다');
  const relaySrc = fs.readFileSync(path.join(ROOT, 'mcp', 'priming-mcp.js'), 'utf8');
  ok(!/require\('[^.\/][^']*'\)/.test(relaySrc.replace(/require\('(fs|os|path|net|crypto|child_process)'\)/g, '')), '중계는 npm 패키지를 쓰지 않는다(node 내장 + core 만)');

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${n - bad}/${n} 통과`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
