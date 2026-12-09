'use strict';
// node test/mcp.smoke.js — 🤖 Claude 연결(MCP) 실제 앱 E2E(1단계 v1.0.77 · 2단계 만들기와 허락 v1.0.78)
//   ① 앱을 켜면 통로·토큰 파일이 생긴다 → 중계(mcp/priming-mcp.js)로 도구 6개를 부른다
//      status = running·버전·판 · queue = 연 대본이 보인다 · today = 오늘 대본 처리기 그대로 · logs·script_check·inbox = 파일
//   ② MCP 로 물어도 화면이 옮겨지지 않는다(보는 대본 그대로) · 큐를 바꾸지 않는다
//   ④ 2단계 — 무료 = 허락 창 없이 바로 큐 → 만들어짐(무음) · 유료 = 허락 창 → 「허락」 → 만들어짐 · 하루 몫에 잡힘
//      「거절」 · 무응답(시험은 짧게) · 상한 초과 · 상한 0 · 밤 · 업로드 조건 미달 · 이미 만든 대본 = 거절
//      ⛔ 통로로 상한을 바꿀 수 없다 · ⚙ 설정 → 🖧 서버 → 🤖 Claude 연결 칸에서 바꾸면 바로 반영 · reload · stop
//   ③ 앱을 닫으면 토큰 파일이 지워지고 status = 「꺼져 있음」(앱을 켜지 않는다)
// 안전: PM_UI_SMOKE(큐·저장 공간 = 임시) · PM_MCP_PIPE·PM_MCP_TOKEN_FILE(통로 = 임시 · 로이 앱과 다른 이름) · PM_INBOX_HOME(임시) · PM_MCP_HOME(상한·요청 기록 = 임시)
//       PM_INBOX_DRY(무음·음성만 — 유료 호출 없음) · 시험 채널 업로드채널 '' (⛔ 진짜 유튜브 업로드 없음)
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { _electron: electron } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-e2e-'));
const PIPE = `\\\\.\\pipe\\pm-mcp-e2e-${process.pid}`;
const TOKEN = path.join(TMP, 'mcp-token');
const HOME = path.join(TMP, 'home'), THUMBS = path.join(TMP, 'thumbs'), CHDIR = path.join(TMP, 'ch'), MCPHOME = path.join(TMP, 'mcp');
const ENV = { ...process.env, PM_UI_SMOKE: '1', PM_MCP_PIPE: PIPE, PM_MCP_TOKEN_FILE: TOKEN, PM_INBOX_HOME: HOME, PM_INBOX_THUMBS: THUMBS, PM_INBOX_DRY: '1', PM_MCP_HOME: MCPHOME };
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t, 'utf8'); return p; };
const NAME = `[엠${String(process.pid).slice(-3)}_1209] MCP 시험`;
const MD = w(path.join(TMP, NAME + '.md'), ['# MCP 시험', '', '## 마당', '', '### 절', '> 🖼️ 이미지: a quiet room, soft light', '', '첫 문장이다. 둘째 문장이다.', ''].join('\n'));
const PROJ = path.join(os.homedir(), '.priming-maker', 'projects', NAME + '.smproj.json');
const CH = '__테스트채널_삭제해도됨_mcp' + process.pid, OUT = path.join(TMP, 'out');
const NL = String.fromCharCode(10), FENCE = '```';
const PACK = ['# p', '', '## 제목', '좋은 제목', '', '## 썸네일 문구 A', '| 줄 | 색 |', '|---|---|', '| 첫 줄 | 흰색 |', '', '## 설명글', FENCE, '설명', FENCE, '', '## 태그', FENCE, '가, 나', FENCE, '', '## 고정댓글', FENCE, '댓글', FENCE, ''].join(NL);
const tag = String(process.pid).slice(-3), EPS = [];
// 편 하나 = 채널 대본 폴더의 대본 + 패키징 + 썸네일 A(받은 편지함과 같은 조건)
function episode(code) {
  const name = `[엠${tag}_${code}] MCP 만들기 ${code}`; EPS.push(name);
  const sp = w(path.join(CHDIR, '대본', '2026_12', name + '.md'), ['# MCP 만들기 ' + code, '', '## 마당', '', '### 절', '> 🖼️ 이미지: a quiet room number ' + code + ', soft light', '', `MCP ${code}번 첫 문장이다. 둘째 문장이다.`, ''].join(NL));
  w(path.join(CHDIR, '패키징', '2026_12', name + '.md'), PACK);
  w(path.join(THUMBS, `[엠${tag}_${code}] 썸네일_A.png`), 'png');
  return sp;
}
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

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
    w(path.join(HOME, 'auto-make.json'), JSON.stringify({ paused: false, allowChannels: [CH] }));   // 받은 편지함 = 시험 채널만
    app = await electron.launch({ args: [ROOT], env: ENV });
    const win = await app.firstWindow();
    await win.setViewportSize({ width: 1366, height: 768 }).catch(() => {});
    await win.waitForSelector('h1', { timeout: 30000 });
    let t0 = Date.now(); while (!fs.existsSync(TOKEN) && Date.now() - t0 < 15000) await sleep(300);
    ok(fs.existsSync(TOKEN) && fs.readFileSync(TOKEN, 'utf8').trim().length === 64, '앱이 켜지면 토큰 파일이 생긴다(시험 경로)');
    // 임시 채널(출력 = 임시 폴더) — ⛔ 기본 채널로 열면 로이의 진짜 출력 폴더에 시험 폴더가 생긴다
    const add = await win.evaluate(async ({ name, out, dir }) => { try { try { await window.api.addPreset({ name }); } catch (_) {} await window.api.savePreset({ name, patch: { outputFolder: out, outLong: out, scriptFolder: dir, ytAuto: false, ytChannelId: '', imgEngine: 'local:qwen-2-1', videoEngine: 'none' } }); return 'ok'; } catch (e) { return e.message; } }, { name: CH, out: OUT, dir: CHDIR });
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
    ok(tools.length === 12, '도구 12개: ' + tools.join(','));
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

    console.log('④ 2단계 — 만들기와 허락');
    // 시각 = 오늘 낮 12시(밤 판정이 시험 시각에 흔들리지 않게) · 허락 창 = 바꿔 끼워 답을 고른다
    await app.evaluate(({ dialog }, day) => {
      global.__mcpNowTest = day + 'T12:00:00+09:00';
      global.__boxes = []; global.__ans = 'yes';
      dialog.showMessageBox = async (a, b) => {
        const o = b || a || {};
        global.__boxes.push(String(o.title || o.message || ''));
        if (global.__ans === 'wait') return new Promise((res) => { if (o.signal) o.signal.addEventListener('abort', () => res({ response: o.cancelId == null ? 1 : o.cancelId })); });
        return { response: global.__ans === 'yes' ? 0 : 1 };
      };
    }, kstDay());
    const boxes = () => app.evaluate(() => global.__boxes.filter((t) => /Claude 요청/.test(t)));
    const setAns = (v) => app.evaluate((_, x) => { global.__ans = x; }, v);
    const reqState = async (id, want, ms = 90000) => { const t1 = Date.now(); let r = null; while (Date.now() - t1 < ms) { r = (await R.call('longform_request', { requestId: id })).structuredContent || {}; if (want.includes(r.state)) return r; await sleep(700); } return r; };
    const setEng = (img) => win.evaluate(async ({ name, img }) => window.api.savePreset({ name, patch: { imgEngine: img } }), { name: CH, img });

    let K = (await R.call('longform_cost')).structuredContent || {};
    ok(K.budget && K.budget.capUsd === 10 && K.budget.spentUsd === 0 && K.budget.night === false, `cost — 하루 상한 $${K.budget && K.budget.capUsd}(기본 10) · 오늘 $${K.budget && K.budget.spentUsd}`);

    // (가) 무료(로컬 그림 · OmniVoice) = 허락 창 없이 바로
    const eFree = episode('1210');
    K = (await R.call('longform_cost', { script: eFree })).structuredContent || {};
    ok(K.estimate && K.estimate.usd === 0 && /바로/.test(K.wouldDo || ''), 'cost(무료 대본) — $0 · ' + K.wouldDo + (K.check ? ' ' + JSON.stringify(K.check) : ''));
    let M = (await R.call('longform_make', { script: eFree })).structuredContent || {};
    ok(M.requestId && M.state === 'queued' && M.usd === 0, `make(무료) — 바로 받은 편지함 · ${M.summary} ${M.detail || ''}`);
    let RQ = await reqState(M.requestId, ['done', 'failed', 'rejected']);
    ok(RQ && RQ.state === 'done', `무료 요청이 만들어졌다(무음): ${RQ && RQ.summary} ${RQ && RQ.detail || ''}`);
    ok((await boxes()).length === 0, '무료 요청엔 허락 창이 뜨지 않았다');
    const QQ = (await R.call('longform_queue')).structuredContent || {};
    ok((QQ.items || []).some((x) => x.script === eFree && x.source === 'Claude'), 'queue — 넣은 쪽 「Claude」');

    // (나) 유료 = 허락 창 → 「허락」 → 만들어짐 · 오늘 몫에 잡힘
    await setEng('kie:qwen-2-1');
    const ePaid = episode('1211');
    M = (await R.call('longform_make', { script: ePaid })).structuredContent || {};
    ok(M.state === 'approval' && M.usd > 0, `make(유료) — 허락 창 기다림 · 약 $${M.usd} ${M.detail || ''}`);
    RQ = await reqState(M.requestId, ['done', 'failed', 'rejected']);
    ok(RQ && RQ.state === 'done' && RQ.charged === true, `「허락」 → 만들어짐 · 오늘 몫에 잡힘: ${RQ && RQ.summary}`);
    const bx = await boxes();
    ok(bx.length === 1, '허락 창 1번: ' + bx.join(' | '));
    const paidUsd = M.usd;
    K = (await R.call('longform_cost')).structuredContent || {};
    ok(Math.abs(K.budget.spentUsd - paidUsd) < 1e-6 && Math.abs(K.budget.remainingUsd - (10 - paidUsd)) < 1e-6, `cost — 오늘 $${K.budget.spentUsd} · 남은 $${K.budget.remainingUsd}`);

    // (다) 「거절」
    await setAns('no');
    M = (await R.call('longform_make', { script: episode('1212') })).structuredContent || {};
    RQ = await reqState(M.requestId, ['rejected'], 15000);
    ok(RQ && RQ.state === 'rejected' && RQ.reason === 'denied' && RQ.charged === false, '「거절」 → 거절(denied) · 돈 안 잡힘');

    // (라) 무응답 → 시간이 지나면 거절(시험은 1.5초 · 실제 30분)
    await setAns('wait'); await app.evaluate(() => { global.__mcpApprovalMsTest = 1500; });
    M = (await R.call('longform_make', { script: episode('1213') })).structuredContent || {};
    ok(M.state === 'approval', '무응답 시험 — 허락 창 기다림');
    RQ = await reqState(M.requestId, ['rejected'], 15000);
    ok(RQ && RQ.reason === 'timeout', '답이 없으면 거절(timeout): ' + (RQ && RQ.detail));
    await app.evaluate(() => { global.__mcpApprovalMsTest = 0; }); await setAns('yes');

    // (마) 상한 — 화면 IPC 로 낮추면 바로 반영 · 0 = 유료 전부 거절
    await win.evaluate(() => window.api.mcpSettingsSet({ dailyCapUsd: 0.01 }));
    const nB = (await boxes()).length;
    M = (await R.call('longform_make', { script: episode('1214') })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'cap', '상한($0.01) 초과 → 곧바로 거절(창 없음): ' + M.detail);
    await win.evaluate(() => window.api.mcpSettingsSet({ dailyCapUsd: 0 }));
    M = (await R.call('longform_make', { script: episode('1215') })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'cap' && /0 달러/.test(M.detail || ''), '상한 0 → 유료 거절');
    ok((await boxes()).length === nB, '상한에 걸린 요청엔 허락 창이 뜨지 않았다');
    await win.evaluate(() => window.api.mcpSettingsSet({ dailyCapUsd: 10 }));

    // (바) 밤(KST 23:30) = 유료 거절
    await app.evaluate((_, day) => { global.__mcpNowTest = day + 'T23:30:00+09:00'; }, kstDay());
    M = (await R.call('longform_make', { script: episode('1216') })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'night', '밤 → 유료 거절(night)');
    await app.evaluate((_, day) => { global.__mcpNowTest = day + 'T12:00:00+09:00'; }, kstDay());

    // (사) 조건 미달 — 업로드채널 없는 채널의 업로드 · 이미 만든 대본 · 패키징 없는 대본 · 경로 아님
    M = (await R.call('longform_upload', { script: ePaid })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'check', '업로드 — 업로드채널 없음 → 거절: ' + M.detail);
    M = (await R.call('longform_make', { script: eFree })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'check', '이미 만든(큐에 남은) 대본 → 거절: ' + M.detail);
    M = (await R.call('longform_make', { script: MD })).structuredContent || {};
    ok(M.state === 'rejected' && M.reason === 'check', '채널 밖·패키징 없는 대본 → 거절: ' + M.detail);
    const bad1 = await R.call('longform_make', { script: 'x.md' });
    ok(bad1.isError === true, '절대 경로가 아니면 도구 오류');
    const bad2 = await R.call('longform_request', { requestId: '../settings' });
    ok(bad2.isError === true, '없는 요청 번호 = 도구 오류');

    // (아) ⛔ 통로로 상한을 바꿀 수 없다
    process.env.PM_MCP_PIPE = PIPE; process.env.PM_MCP_TOKEN_FILE = TOKEN;
    const BR = require('../core/mcp-bridge');
    for (const m of ['saveSettings', 'mcp-settings-set', 'settings', 'setCap']) {
      const r = await BR.call(m, { dailyCapUsd: 999 });
      ok(r && r.ok === false, `통로 요청 「${m}」 = 거절(${r && r.error})`);
    }
    ok((await win.evaluate(() => window.api.mcpSettingsGet())).settings.dailyCapUsd === 10, '상한은 그대로 $10');

    // (자) ⚙ 설정 → 🖧 서버 → 🤖 Claude 연결 칸
    await win.click('button[title^="통합 설정"]');
    await win.click('.st-tabs button[data-tab=server]');
    const cap = win.locator('[data-testid=mcp-cap]'); await cap.waitFor({ timeout: 5000 });
    let t2 = Date.now(); while (Date.now() - t2 < 5000 && (await cap.inputValue()) === '') await sleep(200);
    ok(await cap.inputValue() === '10', '설정 칸 = 10');
    ok(/남은/.test(await win.locator('[data-testid=mcp-cap-spent]').innerText()), '오늘 잡힌·남은 금액 표시: ' + await win.locator('[data-testid=mcp-cap-spent]').innerText());
    await cap.fill('7.5'); await cap.press('Enter');
    t2 = Date.now(); let cv = null; while (Date.now() - t2 < 5000) { cv = (await win.evaluate(() => window.api.mcpSettingsGet())).settings.dailyCapUsd; if (cv === 7.5) break; await sleep(200); }
    ok(cv === 7.5 && JSON.parse(fs.readFileSync(path.join(MCPHOME, 'settings.json'), 'utf8')).dailyCapUsd === 7.5, '칸에서 바꾸면 바로 저장 · 반영');
    K = (await R.call('longform_cost')).structuredContent || {};
    ok(K.budget.capUsd === 7.5, 'Claude 쪽 cost 도 곧바로 $7.5 로 읽는다');
    await cap.fill('-3'); await cap.press('Enter'); await sleep(500);
    ok((await win.evaluate(() => window.api.mcpSettingsGet())).settings.dailyCapUsd === 7.5, '음수는 저장되지 않는다');
    await win.keyboard.press('Escape').catch(() => {});

    // (차) reload · stop
    fs.appendFileSync(MD, '셋째 문장이다.' + NL);
    const RL = (await R.call('longform_reload', { script: MD })).structuredContent || {};
    ok(RL.reloaded === true && RL.sentences === 3, `reload — 고친 대본을 다시 읽음(문장 ${RL.sentences}) ${RL.summary}`);
    const RL2 = (await R.call('longform_reload', { script: MD })).structuredContent || {};
    ok(RL2.reloaded === false && RL2.changed === false, 'reload — 바뀐 곳이 없으면 그대로: ' + RL2.summary);
    const ST = (await R.call('longform_stop', { how: 'afterItem' })).structuredContent || {};
    ok(ST.ok === true && ST.how === 'afterItem', 'stop(이번 편까지만) 예약');
    const nReq = fs.readdirSync(path.join(MCPHOME, 'requests')).length;
    ok(nReq >= 8, `요청 기록 ${nReq}개(임시 폴더 · 로이 기록 불변)`);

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
    for (const nm of EPS) { try { fs.rmSync(path.join(os.homedir(), '.priming-maker', 'projects', nm + '.smproj.json'), { force: true }); } catch (_) {} }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
  }
  console.log(`\n${n - bad}/${n} 통과`);
  process.exit(bad ? 1 : 0);
})();
