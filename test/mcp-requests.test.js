'use strict';
// node test/mcp-requests.test.js — 🤖 Claude 요청 판정·하루 상한·밤·비용 어림(core/mcp-requests · v1.0.78)
// 안전: PM_MCP_HOME = 임시 폴더(로이의 ~/.priming-maker/mcp 를 건드리지 않는다)
const path = require('path');
const fs = require('fs');
const os = require('os');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mcpreq-'));
process.env.PM_MCP_HOME = TMP;
const MR = require('../core/mcp-requests');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } else console.log('  ✓ ' + m); };
const at = (s) => Date.parse(s + '+09:00');   // KST 시각 → ms

console.log('① 설정');
ok(MR.loadSettings().dailyCapUsd === 10, '기본 하루 상한 = 10달러(로이 2026-12-09)');
ok(MR.saveSettings({ dailyCapUsd: '3.5' }).dailyCapUsd === 3.5 && MR.loadSettings().dailyCapUsd === 3.5, '저장하면 바로 읽힌다(기억하지 않음)');
let threw = false; try { MR.saveSettings({ dailyCapUsd: -1 }); } catch (_) { threw = true; }
ok(threw && MR.loadSettings().dailyCapUsd === 3.5, '음수는 거절하고 값은 그대로');
threw = false; try { MR.saveSettings({ dailyCapUsd: 'abc' }); } catch (_) { threw = true; }
ok(threw, '숫자가 아니면 거절');
ok(MR.saveSettings({ dailyCapUsd: 99999 }).dailyCapUsd === MR.MAX_CAP_USD, `너무 큰 값은 ${MR.MAX_CAP_USD} 으로 자른다`);
fs.writeFileSync(MR.settingsFile(), '{망가짐');
ok(MR.loadSettings().dailyCapUsd === 10, '파일이 JSON 이 아니면 기본값(파일 없음과 같음)');
fs.writeFileSync(MR.settingsFile(), JSON.stringify({ dailyCapUsd: 'x' }));
ok(MR.loadSettings().dailyCapUsd === 0, '값이 망가졌으면 0(유료 전부 거절 · fail-closed)');
MR.saveSettings({ dailyCapUsd: 10 });

console.log('② 시각(KST)');
ok(MR.kstDay(at('2026-12-09T23:59:59')) === '2026-12-09' && MR.kstDay(at('2026-12-10T00:00:00')) === '2026-12-10', '하루 경계 = KST 자정');
ok(MR.isNight(at('2026-12-09T23:00:00')) && MR.isNight(at('2026-12-10T06:59:59')) && !MR.isNight(at('2026-12-10T07:00:00')) && !MR.isNight(at('2026-12-09T22:59:59')), '밤 = 23:00~07:00');
const id = MR.newId(at('2026-12-09T15:04:05'));
ok(/^r261209-150405-[0-9a-f]{4}$/.test(id) && MR.isId(id) && !MR.isId('../x') && !MR.isId('r1'), '요청 번호 꼴(KST) · 경로 넘기 막음: ' + id);
ok(MR.loadReq('../../settings') === null, '번호 꼴이 아니면 읽지 않는다');

console.log('③ 하루 쓴 돈');
const day = '2026-12-09';
MR.saveReq({ id: MR.newId(at('2026-12-09T10:00:00')), usd: 2.5, charged: true, chargedDay: day });
MR.saveReq({ id: MR.newId(at('2026-12-09T11:00:00')), usd: 4, charged: false });                       // 거절된 요청 — 안 셈
MR.saveReq({ id: MR.newId(at('2026-12-08T11:00:00')), usd: 9, charged: true, chargedDay: '2026-12-08' }); // 어제 — 안 셈
ok(MR.spentOn(day) === 2.5, '그날 잡힌(charged) 것만 더한다: $' + MR.spentOn(day));
const b = MR.budget(at('2026-12-09T12:00:00'));
ok(b.capUsd === 10 && b.spentUsd === 2.5 && b.remainingUsd === 7.5 && b.night === false, '남은 $7.5');
ok(MR.budget(at('2026-12-10T12:00:00')).spentUsd === 0, '다음 날(KST)은 0 부터');

console.log('④ 판정');
const noon = at('2026-12-09T12:00:00'), night = at('2026-12-09T23:30:00');
const free = { usd: 0, unknown: [], paid: false };
const paid = (usd) => ({ usd, unknown: [], paid: true });
ok(MR.judge({ est: free, now: noon }).action === 'run', '무료 + 업로드 없음 = 바로');
ok(MR.judge({ est: free, now: night }).action === 'run', '무료는 밤에도 바로');
let j = MR.judge({ est: free, uploads: true, now: noon });
ok(j.action === 'ask' && /유튜브/.test(j.why.join()), '무료라도 유튜브에 올리면 허락 창');
j = MR.judge({ est: paid(1), now: noon });
ok(j.action === 'ask' && /\$1/.test(j.why.join()), '유료 = 허락 창');
j = MR.judge({ est: paid(1), now: night });
ok(j.action === 'reject' && j.reason === 'night', '유료 + 밤 = 거절(night)');
j = MR.judge({ est: paid(7.6), now: noon });
ok(j.action === 'reject' && j.reason === 'cap', '상한 초과(2.5 + 7.6 > 10) = 거절(cap)');
ok(MR.judge({ est: paid(7.5), now: noon }).action === 'ask', '딱 상한까지(2.5 + 7.5 = 10)는 허락 창');
j = MR.judge({ est: { usd: 0, unknown: ['그림 3장 — x 요금 정보 없음'], paid: true }, now: noon });
ok(j.action === 'reject' && j.reason === 'unknownCost', '요금을 셀 수 없으면 거절(fail-closed)');
MR.saveSettings({ dailyCapUsd: 0 });
j = MR.judge({ est: paid(0.01), now: noon });
ok(j.action === 'reject' && j.reason === 'cap' && /0 달러/.test(j.detail), '상한 0 = 유료 모두 거절');
ok(MR.judge({ est: free, now: noon }).action === 'run', '상한 0 이어도 무료는 바로');
MR.saveSettings({ dailyCapUsd: 10 });
ok(MR.judge({ kind: 'upload', now: night }).action === 'ask', '업로드는 언제나 허락 창(밤에도 · 돈이 안 든다)');

console.log('⑤ 비용 어림(단가 = media-cost · kie-models · tts-engines 표)');
const KM = require('../core/kie-models');
const q = KM.byVal('kie:qwen-2-1', 'image');
let e = MR.estimate({ preset: {}, engines: { image: 'kie:qwen-2-1', video: 'none' }, counts: { img: 10, vid: 3, ttsChars: 0 } });
ok(Math.abs(e.usd - q.usd * 10) < 1e-6 && e.paid && e.lines.length === 1, `kie 그림 10장 = $${e.usd}(장당 $${q.usd} · 영상 「없음」은 0)`);
const mm = KM.byVal('kie:minimax-h3', 'video');
e = MR.estimate({ preset: {}, engines: { image: 'local:qwen-2-1', video: 'kie:minimax-h3' }, counts: { img: 10, vid: 2, ttsChars: 0 } });
const vu = KM.videoUsd(mm, KM.pickDuration(mm, 0));
ok(Math.abs(e.usd - vu * 2) < 1e-6 && e.lines.find((l) => l.what === '그림').usd === 0, `로컬 Qwen 그림 = 0 · kie 영상 2편 = $${e.usd}`);
e = MR.estimate({ preset: {}, engines: { image: 'local:qwen-2-1', video: 'none' }, counts: { img: 10, vid: 0, ttsChars: 5000 } });
ok(e.usd === 0 && e.paid === false, 'OmniVoice 음성 + 로컬 그림 = 무료');
e = MR.estimate({ preset: { voiceEngine: { id: 'gemini', model: 'gemini-3.8-flash-tts' } }, engines: { image: 'local:qwen-2-1' }, counts: { img: 0, ttsChars: 7000 } });
ok(e.paid && e.usd > 0 && e.lines[0].what === '음성', `유료 음성(Gemini kie) 7천 자 = $${e.usd}`);
e = MR.estimate({ preset: {}, engines: { image: 'kie:없는모델' }, counts: { img: 5 } });
ok(e.paid && e.unknown.length === 1 && MR.judge({ est: e, now: noon }).reason === 'unknownCost', '모르는 그림 모델 = 값 모름 → 거절');
e = MR.estimate({ preset: {}, engines: { image: 'kie:qwen-2-1' }, counts: { img: 0, vid: 0, ttsChars: 0 } });
ok(e.usd === 0 && !e.paid, '남은 일이 없으면 0');

console.log('⑥ 소스');
const src = fs.readFileSync(path.join(__dirname, '..', 'core', 'mcp-requests.js'), 'utf8');
ok(!/IMAGE_USD\s*=|usdSec\s*:|CR\s*=\s*0\.005/.test(src), '단가를 이 파일에 따로 두지 않는다(media-cost·kie-models·tts-engines 표 한 곳)');

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${n - bad}/${n} 통과`);
process.exit(bad ? 1 : 0);
