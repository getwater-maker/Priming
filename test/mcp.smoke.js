'use strict';
// node test/mcp.smoke.js — 🤖 Claude 연결(MCP) 1단계 실제 앱 E2E(v1.0.77)
//   ① 앱을 켜면 통로·토큰 파일이 생긴다 → 중계(mcp/priming-mcp.js)로 도구 6개를 부른다
//      status = running·버전·판 · queue = 연 대본이 보인다 · today = 오늘 대본 처리기 그대로 · logs·script_check·inbox = 파일
//   ② MCP 로 물어도 화면이 옮겨지지 않는다(보는 대본 그대로) · 큐를 바꾸지 않는다
//   ③ 앱을 닫으면 토큰 파일이 지워지고 status = 「꺼져 있음」(앱을 켜지 않는다)
// 안전: PM_UI_SMOKE(큐·저장 공간 = 임시) · PM_MCP_PIPE·PM_MCP_TOKEN_FILE(통로 = 임시 · 로이 앱과 다른 이름) · PM_INBOX_HOME(임시)
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { _electron: electron } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-e2e-'));
const PIPE = `\\\\.\\pipe\\pm-mcp-e2e-${process.pid}`;
const TOKEN = path.join(TMP, 'mcp-token');
const ENV = { ...process.env, PM_UI_SMOKE: '1', PM_MCP_PIPE: PIPE, PM_MCP_TOKEN_FILE: TOKEN, PM_INBOX_HOME: path.join(TMP, 'home') };
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, 'utf8'); return p; };
const NAME = `[엠${String(process.pid).slice(-3)}_1209] MCP 시험`;
const MD = w(path.join(TMP, NAME + '.md'), ['# MCP 시험', '', '## 마당', '', '### 절', '> 🖼️ 이미지: a quiet room, soft light', '', '첫 문장이다. 둘째 문장이다.', ''].join('\n'));
const PROJ = path.join(os.homedir(), '.priming-maker', 'projects', NAME + '.smproj.json');
const CH = '__테스트채널_삭제해도됨_mcp' + process.pid, OUT = path.join(TMP, 'out');

function relay() {
  const cp = spawn(process.execPath, [path.join(ROOT, 'mcp', 'priming-mcp.js')], { env: ENV, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', seq = 0; const waiters = new Map();
  cp.stdout.setEncoding('utf8');
  cp.stdout.on('data', (d) => { buf += d; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const j = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1); const f = waiters.get(j.id); if (f) { waiters.delete(j.id); f(j); } } });
  const rpc = (method, params) => new Promise((res, rej) => { const id = ++seq; waiters.set(id, res); cp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); setTimeout(() => { if (waiters.has(id)) rej(new Error('답 없음 ' + method)); }, 40000); });
  const call = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result;
  return { rpc, call, end: () => new Promise((r) => { cp.on('close', r); cp.stdin.end(); }) };
}

(async () => {
  let app = null;
  try {
    console.log('① 앱을 켠다');
    app = await electron.launch({ args: [ROOT], env: ENV });
    const win = await app.firstWindow();
    await win.setViewportSize({ width: 1366, height: 768 }).catch(() => {});
    await win.waitForSelector('h1', { timeout: 30000 });
    let t0 = Date.now(); while (!fs.existsSync(TOKEN) && Date.now() - t0 < 15000) await sleep(300);
    ok(fs.existsSync(TOKEN) && fs.readFileSync(TOKEN, 'utf8').trim().length === 64, '앱이 켜지면 토큰 파일이 생긴다(시험 경로)');
    // 임시 채널(출력 = 임시 폴더) — ⛔ 기본 채널로 열면 로이의 진짜 출력 폴더에 시험 폴더가 생긴다
    const add = await win.evaluate(async ({ name, out }) => { try { try { await window.api.addPreset({ name }); } catch (_) {} await window.api.savePreset({ name, patch: { outputFolder: out, outLong: out, ytAuto: false, ytChannelId: '' } }); return 'ok'; } catch (e) { return e.message; } }, { name: CH, out: OUT });
    ok(add === 'ok', '임시 채널: ' + add);
    // 대본 하나를 연다(열기 대화상자 바꿔 끼우기)
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, MD);
    await win.evaluate((name) => window.api.openScript({ presetName: name }), CH);
    t0 = Date.now(); let q0 = null;
    while (Date.now() - t0 < 20000) { q0 = await win.evaluate(async () => (await window.api.listQueue()).queue.longform); if (q0 && q0.items && q0.items.length) break; await sleep(300); }
    ok(q0 && q0.items && q0.items.length === 1, '대본 1편이 큐에 들어갔다');
    ok(fs.existsSync(path.join(OUT, NAME)), '출력 폴더는 임시 폴더 안(로이의 진짜 출력 폴더를 건드리지 않는다)');
    const viewBefore = q0 && q0.activeId;

    const R = relay();
    await R.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
    const tools = (await R.rpc('tools/list', {})).result.tools.map((t) => t.name);
    ok(tools.length === 6, '도구 6개: ' + tools.join(','));
    const pkgVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    const S = await R.call('longform_status');
    const s = S.structuredContent || {};
    ok(!S.isError && s.running === true && s.version === pkgVer && s.edition === 'studio' && s.queue && s.queue.total === 1, `status — 켜짐 · v${s.version} · 판 ${s.edition} · 큐 ${s.queue && s.queue.total}편`);
    ok(typeof s.summary === 'string' && /켜짐/.test(s.summary) && Array.isArray(s.making), 'status 요약·진행 목록 꼴');
    const Q = (await R.call('longform_queue')).structuredContent || {};
    const it = (Q.items || [])[0] || {};
    ok(Q.total === 1 && it.title && it.script === MD && it.source === '로이' && it.progress && /^\d+\/\d+$/.test(it.progress.sentences), `queue — ${it.title} · 음성 ${it.progress && it.progress.sentences} · 넣은 쪽 ${it.source}`);
    ok(!('url' in it) && !JSON.stringify(Q).includes('youtu'), 'queue 에 유튜브 주소 없음');
    const T = await R.call('longform_today');
    ok(!T.isError && T.structuredContent && /^\d{4}-\d{2}-\d{2}$/.test(T.structuredContent.today) && Array.isArray(T.structuredContent.items), `today — 오늘 ${T.structuredContent && T.structuredContent.today} · ${T.structuredContent && T.structuredContent.items.length}편`);
    const C = (await R.call('longform_script_check', { path: MD })).structuredContent || {};
    ok(C.ok === true && C.sentences === 2, 'script_check — 문장 2 · ✅');
    const L = await R.call('longform_logs', { tail: 5 });
    ok(!L.isError && L.structuredContent && Array.isArray(L.structuredContent.lines), 'logs — 오늘 로그 끝 5줄');
    const I = await R.call('longform_inbox');
    ok(!I.isError && I.structuredContent && typeof I.structuredContent.paused === 'boolean', 'inbox — 상태 읽힘');

    console.log('② 화면·큐를 건드리지 않는다');
    const q1 = await win.evaluate(async () => (await window.api.listQueue()).queue.longform);
    ok(q1.activeId === viewBefore && q1.items.length === 1, '보는 대본·큐 그대로');
    await win.evaluate(async (name) => { try { await window.api.removePreset({ name }); } catch (_) {} }, CH);

    console.log('③ 앱을 닫는다');
    await app.close(); app = null;
    t0 = Date.now(); while (fs.existsSync(TOKEN) && Date.now() - t0 < 10000) await sleep(300);
    ok(!fs.existsSync(TOKEN), '닫으면 토큰 파일이 지워진다');
    const S2 = (await R.call('longform_status')).structuredContent || {};
    ok(S2.running === false && /꺼져 있습니다/.test(S2.summary), 'status = 꺼져 있음');
    const Q2 = (await R.call('longform_queue')).structuredContent || {};
    ok(Q2.running === false, 'queue = 꺼져 있음(앱을 켜지 않는다)');
    await R.end();
  } catch (e) {
    console.error(e); bad++;
  } finally {
    if (app) await app.close().catch(() => {});
    try { fs.rmSync(PROJ, { force: true }); } catch (_) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(`\n${n - bad}/${n} 통과`);
  process.exit(bad ? 1 : 0);
})();
