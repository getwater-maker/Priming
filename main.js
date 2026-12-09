/**
 * main.js — Electron 메인 프로세스. 창 생성 + IPC 오케스트레이션.
 * 권위 데이터(Project 인스턴스)는 여기 메모리(S)에 보유, 렌더러로는 DTO만 전달.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
// 🧪 E2E(PM_UI_SMOKE=1)는 만든 .vrew·MP4·폴더를 진짜로 열지 않는다 — 시험이 만든 임시 .vrew 가 설치된 Vrew 를 수십 개 띄워 오류 창이 쌓였다(2026-10-24).
//   시험이 shell.openPath 를 직접 바꿔 끼우면(makeall-dry 의 호출 기록 등) 그쪽이 이긴다.
if (process.env.PM_UI_SMOKE === '1') { shell.openPath = async () => ''; }
// 🤖 무인 실행(PM_HEADLESS=1 · v1.0.18 · 2.0 무인 제작 ①) — 창 · 소리 · 알림 없음: 파일을 열지 않고, 묻는 창은 띄우지 않고 기본값(cancelId)으로 답한다.
//   켜는 곳은 bootstrap.js(--order 등 명령줄) 한 곳 · 본체는 아래 runOrderHeadless.
const HEADLESS = process.env.PM_HEADLESS === '1';
const _realOpenExternal = shell.openExternal.bind(shell);   // 🔑 유튜브 앱 연결(--yt-connect)은 로이가 앞에 있을 때 브라우저를 연다
if (HEADLESS) {
  shell.openPath = async () => '';
  shell.openExternal = async () => {};
  shell.showItemInFolder = () => {};
  dialog.showMessageBox = async (a, b) => { const o = (b || a) || {}; return { response: o.cancelId != null ? o.cancelId : (o.defaultId || 0), checkboxChecked: false }; };
  dialog.showMessageBoxSync = (a, b) => { const o = (b || a) || {}; return o.cancelId != null ? o.cancelId : (o.defaultId || 0); };
  dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
  dialog.showSaveDialog = async () => ({ canceled: true });
  dialog.showErrorBox = () => {};
}
// 🌐 바깥 링크 = openLink 한 곳(v1.0.21 · core/link-opener · ⚙ 설정 → 👤 계정 「링크를 열 브라우저」) — ⛔ shell.openExternal 을 직접 부르지 않는다(test:linkopen).
//   무인 실행에서는 열지 않는다(allowHeadless 인 유튜브 연결만) · 「주소만 넘기기」 = 화면은 클립보드 복사, 무인은 hand 로 넘긴 함수.
//   🧪 E2E(PM_UI_SMOKE)는 로이의 설정 파일을 읽지 않는다(시스템 기본 = 시험이 바꿔 끼운 shell.openExternal) — PM_LINK_SETTING 으로만 바꾼다.
const LinkOpener = require('./core/link-opener');
let _linkDetected = null;
function linkBrowsers(force = false) { if (force || !_linkDetected) _linkDetected = LinkOpener.detect(); return _linkDetected; }
function linkSettingFile() { return process.env.PM_LINK_SETTING || (process.env.PM_UI_SMOKE === '1' ? path.join(os.tmpdir(), 'priming-smoke-link-browser.json') : LinkOpener.settingFile()); }
function linkSetting() { return LinkOpener.loadSetting({ file: linkSettingFile() }); }
async function openLink(url, { hand = null, allowHeadless = false } = {}) {
  if (HEADLESS && !allowHeadless) return { ok: false, error: 'headless' };
  return LinkOpener.open(url, {
    setting: linkSetting(), detected: linkBrowsers(), log,
    shellOpen: (u) => (HEADLESS ? _realOpenExternal(u) : shell.openExternal(u)), spawnFn: require('child_process').spawn,
    onHand: hand || ((u) => { require('electron').clipboard.writeText(u); log('🔗 링크를 열지 않고 주소를 클립보드에 복사했습니다(⚙ 설정 → 👤 계정 「링크를 열 브라우저」) — 원하는 브라우저 주소창에 붙여 넣으세요'); }),
  });
}
const P = require('./core/pipeline');
const { writeTextAtomicSync: writeScriptAtomic } = require('./core/atomic-write');   // 대본(.md) 덮어쓰기는 전부 이것(임시 파일 → rename)
const TtsEngines = require('./tts/tts-engines'); // 🔊 헤더 「음성 엔진」(v0.6.67) — 유료 API 엔진 선택
const { getModeProfile } = require('./core/mode-profiles');
const VSel = require('./core/video-select');   // 🎬 영상 대상 방식(홀수·짝수…) — 영상 대상 판정은 이 모듈 한 곳

// 현재 작업 모드 — open-script 가 설정한 S.mode, 또는 파싱 결과/프로젝트에서 추론.
function currentMode() {
  return (S.parsed && S.parsed.mode) || S.mode || 'longform';
}
// .vrew(및 SRT) 파일명 — 대본 파일명과 동일. (편이 여럿인 옛 스냅샷 호환용 _N 접미 유지)
// ctx = { parsed, scriptPath } — 활성 대본이 아닌 큐 항목(⬆ 큐 전체 업로드)도 같은 이름을 얻게. 없으면 활성 대본.
function vrewBaseName(pr, ctx = null) {
  const sp = ctx ? ctx.scriptPath : S.scriptPath;
  const parsed = ctx ? ctx.parsed : S.parsed;
  const src = sp ? path.basename(sp).replace(/\.md$/i, '')
    : (parsed && parsed.fileTitle) || getModeProfile(currentMode()).vrewPrefix;
  const base = _safeFolder(src);
  const n = (parsed && parsed.projects) ? parsed.projects.length : 1;
  return n > 1 ? `${base}_${pr.shortsNum}` : base;
}
// 로그 라벨 — 롱폼 단일 모드.
function prLabel(pr) { return '롱폼'; }
// 롱폼 분할옵션 — 프리셋의 split 객체(롱폼 전용) 우선, 없으면 평면 필드.
function presetThresholds(preset) {
  if (!preset) return {};
  const s = preset.split || {};
  const pick = (a, b) => (a != null ? a : b);
  return {
    introSentenceSize: pick(s.introSentenceSize, preset.introSentenceSize),
    mainSentenceSize: pick(s.mainSentenceSize, preset.mainSentenceSize),
    shortLen: pick(s.shortLen, preset.shortLen),
    longLen: pick(s.longLen, preset.longLen),
    splitMode: pick(s.splitMode, preset.splitMode) || 'h3',
  };
}
// AI 고지 결정 — 켤지는 사용자 선택(want · 작업바). **문구·나타나는 때·사라지는 때는 채널 설정**(2026-09-29 로이 · v0.5.87).
//   채널 aiNotice = { text, unit: 'time'|'clip', fromSec, toSec, fromClip, toClip } — 끝을 비우면(0) 영상 끝까지.
//   클립 = 화면의 자막 줄 번호(= .vrew 클립). 대본에서 문장 범위를 따로 정했으면(🏷 · pr.aiNoticeRange) 그것이 이긴다(visual-look).
// 🏷 AI 고지 문구·시각 규칙 = core/visual-look 한 곳(① 칸 미리보기도 같은 함수 · v0.6.88)
const { AI_NOTICE_TEXT, aiNoticeTiming } = require('./core/visual-look');
function resolveAiNotice(preset, want) {
  if (!preset) return preset;
  const a = preset.aiNotice || {};
  const text = String(a.text || '').trim() || AI_NOTICE_TEXT;
  return { ...preset, aiNotice: { ...a, text, enabled: !!want, ...aiNoticeTiming(a) } };
}

// 🎵 배경음악 — 채널 설정(bgmOn · bgmPath = 파일 또는 폴더 · bgmVolume %)으로 이 편의 곡을 고른다(2026-09-24).
//   폴더면 **대본 이름으로 정해지는 한 곡**(같은 대본은 다시 만들어도 같은 곡 · 편마다 곡이 돌아간다).
//   ⚠ 파일이 없으면 막지 않는다 — 로그로 알리고 BGM 없이 만든다(음악 때문에 영상이 안 나오면 본말전도).
//   🤖 채널 `bgmAi`(폴더일 때) = Claude 가 대본 분위기로 고른 곡(core/bgm-pick 이 기억) · 없으면 위 해시 규칙(v1.0.65)
//   📍 채널 `bgmScope` 'intro' = 도입부 클립에만 깐다(빌더가 도입부 clip 에만 링크 · MP4 는 그 구간만)
const BGM_EXT = require('./core/bgm-pick').BGM_EXT;
function pickBgmFile(p, key, ai = false) {
  try {
    if (!p || !fs.existsSync(p)) return null;
    if (fs.statSync(p).isFile()) return BGM_EXT.test(p) ? { file: p, how: 'file' } : null;
    const c = require('./core/bgm-pick').choose({ dir: p, scriptName: key, ai });
    return c ? { file: c.track.file, how: c.how, why: c.why } : null;
  } catch { return null; }
}
// 🎵🤖 이 편의 AI 선곡을 준비한다(빌드 전에 한 번 · 비동기) — 채널이 AI 를 켰고 폴더이며 기억된 곡이 없을 때만 Claude 에 묻는다.
//   실패·키 없음·무인 제작 = 조용히 해시 규칙(음악 때문에 영상을 막지 않는다). force = 기억을 무시하고 다시 고른다(리본 🤖 단추).
async function ensureBgmAiPick(preset, scriptPath, project, logger, { force = false } = {}) {
  try {
    if (!preset || !preset.bgmOn || !preset.bgmAi || !preset.bgmPath) return null;
    if (!fs.existsSync(preset.bgmPath) || !fs.statSync(preset.bgmPath).isDirectory()) return null;
    const BP = require('./core/bgm-pick');
    const scriptName = path.basename(scriptPath || '');
    const tracks = BP.listTracks(preset.bgmPath);
    if (!tracks.length) return null;
    if (!force) { const s = BP.storedChoice(preset.bgmPath, scriptName, tracks); if (s) return { name: s.track.name, why: s.why, how: 'stored' }; }
    if (tracks.length === 1) { BP.saveChoice(preset.bgmPath, scriptName, { name: tracks[0].name, why: '폴더에 곡이 하나뿐입니다' }); return { name: tracks[0].name, why: '', how: 'only' }; }
    const CA = require('./core/claude-api');
    if (!CA.available()) { if (logger) logger('🎵 배경음악 AI 선곡 — Claude 키가 없어(또는 무인 제작) 예전 방식(대본 이름)으로 고릅니다'); return null; }
    const brief = BP.scriptBrief({ name: scriptName, sentences: (project && project.sentences) || [], scope: BP.normScope(preset.bgmScope) });
    const r = await CA.ask({ use: 'bgm', text: BP.buildPickPrompt(brief, tracks), maxTokens: 400, timeoutMs: 90000, log: logger, label: '배경음악 선곡' });
    const pk = r && r.ok ? BP.parsePick(r.text, tracks, CA.parseJson) : null;
    if (!pk) { if (logger) logger(`⚠ 배경음악 AI 선곡 실패 — ${(r && r.error) || '후보에 없는 곡을 답했습니다'} · 예전 방식(대본 이름)으로 고릅니다`); return null; }
    BP.saveChoice(preset.bgmPath, scriptName, { name: pk.track.name, why: pk.why });
    if (logger) logger(`🎵🤖 배경음악 AI 선곡: ${pk.track.name}${pk.why ? ` — ${pk.why}` : ''}`);
    return { name: pk.track.name, why: pk.why, how: 'ai' };
  } catch (e) { if (logger) logger(`⚠ 배경음악 AI 선곡 오류 — ${e.message}`); return null; }
}
// 🏷 채널 로고(채널편집 📁 폴더) — 켠 채널만 · 파일이 없으면 알리고 끈다
function withLogo(preset, logger) {
  if (!preset) return preset;
  const lo = require('./core/overlay-layers').logoOptsOf(preset, (f) => { try { return fs.existsSync(f); } catch { return false; } });
  if (lo.missing && logger) logger(`⚠ 채널 로고 파일을 찾지 못했습니다 — ${lo.missing}. 로고 없이 만듭니다`);
  else if (lo.enabled && logger) logger(`🏷 채널 로고: ${path.basename(lo.path)} · 너비 ${Math.round(lo.size * 100)}% (자리는 대본마다 — 기본 오른쪽 위)`);
  return { ...preset, logo: lo };
}
function resolveBgm(preset, scriptPath, logger) { return withLogo(_resolveBgm(preset, scriptPath, logger), logger); }
function _resolveBgm(preset, scriptPath, logger) {
  if (!preset) return preset;
  if (!preset.bgmOn || !preset.bgmPath) return { ...preset, bgm: { enabled: false } };
  const pk = pickBgmFile(preset.bgmPath, path.basename(scriptPath || ''), !!preset.bgmAi);
  const vol = Math.max(0, Math.min(100, isFinite(+preset.bgmVolume) ? +preset.bgmVolume : 15)) / 100;
  if (!pk) { if (logger) logger(`⚠ 배경음악을 찾지 못했습니다 — ${preset.bgmPath} (음악 파일 mp3·wav·m4a·flac·ogg). 배경음악 없이 만듭니다`); return { ...preset, bgm: { enabled: false } }; }
  const intro = require('./core/bgm-pick').normScope(preset.bgmScope) === 'intro';
  if (logger) logger(`🎵 배경음악: ${path.basename(pk.file)}${pk.how === 'ai' ? ' (🤖 AI 선곡)' : ''} · 음량 ${Math.round(vol * 100)}% · ${intro ? '도입부만' : '전체'} · 반복`);
  //   📍 scope 는 도입부일 때만 싣는다(전체 = 예전과 같은 객체 → 빌드 지문이 그대로)
  return { ...preset, bgm: { enabled: true, audioPath: pk.file, volume: vol, loop: true, ...(intro ? { scope: 'intro' } : {}) } };
}

// 로컬 이미지/영상 미리보기용 커스텀 프로토콜 (app ready 전에 등록 필요).
//   ⚠️ bootstrap.js 가 라이트 업데이터를 await 한 뒤 main.js 를 require 하므로, 이 시점엔 app 이 이미
//   ready 일 수 있다. ready 이후엔 registerSchemesAsPrivileged 가 예외를 던져 main.js 로딩이 거기서
//   멈추고 창이 안 뜬다. → bootstrap.js 가 await 이전에 먼저 등록하고, 여기선 ready 가 아닐 때만 시도.
if (!app.isReady()) {
  try {
    protocol.registerSchemesAsPrivileged([
      { scheme: 'media', privileges: { secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } },
    ]);
  } catch (_) {}
}

let win = null;
const S = { ttsMgr: null, abort: false,   // parsed·scriptPath·outRoot·preset·mode 는 아래 「세계」 접근자(core/world-ctx.js)
  // 작업 소요시간(초) — 백엔드에서 단계별 측정해 DTO 로 전송(make-all 의 각 단계 시간도 실시간 표시).
  timings: { tts: 0, image: 0, video: 0, make: 0 },
  // 모드별 작업 큐 — 각 모드(롱폼/출판)가 대본 여러 개(items)를 순서대로 보관.
  //   item = { id, parsed, scriptPath, outRoot, settings, status }. activeId = 현재 편집/표시 중인 항목.
  //   S.parsed/scriptPath/outRoot 는 '활성 항목'의 미러 — 기존 코드 전부 그대로 동작.
  // 🎬 remotion — TSV 기반이라 대본 큐를 쓰지 않지만, 모드마다 큐를 찾는 코드가 있어 자리를 둔다.
  modes: { longform: { items: [], activeId: null }, remotion: { items: [], activeId: null }, book: { items: [], activeId: null } },
  // 🎬 리모션 — 강 여러 개를 담는 큐. S.tsv/S.imgTsv 는 그중 **활성 강**을 가리킨다.
  tsvList: [], tsvActiveId: null };

// 🌐 세계(롱폼/출판) 분리 — 작업이 도는 중에 출판 탭을 열어도 작업이 출판 원고를 읽지 않게(로이 2026-10-01). 설명은 core/world-ctx.js 머리말.
//   S.parsed·scriptPath·outRoot·preset·mode 는 「지금 실행 중인 흐름의 세계」 칸을 읽고 쓴다. IPC 호출은 아래 규칙으로 세계가 정해진다:
//   ① 첫 인자 객체의 __world(명시) > ② 출판 채널(book-*·open-book-*) = 출판 > ③ 화면을 따르는 채널(큐·모드·폴더) = 보고 있는 세계 > ④ 그 밖(제작·편집 전부) = 롱폼.
//   🔑 ④ 가 핵심이다 — 화면이 출판으로 바뀐 뒤에 오는 제작 호출(예: 이미지→비디오 두 번째 호출)도 롱폼 세계로 간다.
//   🎬 제작 칸(v0.9.23): 만들기·큐 제작은 그 대본만의 칸('make' · S.mode 는 longform)에서 돈다 — 화면은 다른 대본을 보고 고쳐도 된다(makeRun).
const WORLD = require('./core/world-ctx').createWorlds(S, { worlds: ['longform', 'book'], norm: (w) => (w === 'book' ? 'book' : 'longform'), modeOf: (w) => (w === 'make' ? 'longform' : w) });
const VIEW_FOLLOW_CHANNELS = new Set(['set-mode', 'reset-project', 'list-queue', 'save-queue', 'load-queue', 'last-queue-info', 'restore-last-queue', 'backup-restore',
  'select-queue-item', 'remove-queue-item', 'set-queue-settings', 'get-script-text', 'apply-script-text', 'open-folder', 'clear-saves']);
// 🤖 처리기 표(v1.0.77 · Claude 연결 MCP) — 맨 안쪽에서 「모든 겹(세계·판·회원 확인·작업 수명)을 거친 최종 처리기」를 적어 둔다.
//   MCP 다리(core/mcp-bridge)는 IPC 를 새로 짜지 않고 이 표의 처리기를 가짜 event 로 부른다(처리기는 event.sender 를 읽지 않는다).
//   ⚠ 이 감싸기는 다른 감싸기보다 **먼저** 있어야 한다(나중 것이 바깥 겹이 된다).
const IPC_FINAL = new Map();
{ const orig = ipcMain.handle.bind(ipcMain); ipcMain.handle = (ch, fn) => { IPC_FINAL.set(ch, fn); return orig(ch, fn); }; }
WORLD.wrapHandle(ipcMain, (ch, _args, view) => (/^(book-|open-book-)/.test(ch) ? 'book' : VIEW_FOLLOW_CHANNELS.has(ch) ? view : 'longform'),
  (id) => { const it = S.modes.longform.items.find((x) => x.id === id); return it && it.parsed ? makeStoreFor(it) : null; },   // 🎬 __item = 그 대본의 제작 칸(큐 단계 루프)
  {
    // 🎬 단건 「전체 TTS·이미지·비디오」 는 **누른 순간의 대본**에 묶는다(v0.9.24) — 작업 줄에서 기다리는 사이 다른 대본을 고르면 그 대본에 작업하던 구멍(test:makeview)
    pinFor: (ch, _a, view) => (PIN_ON_CLICK.has(ch) && view === 'longform' ? S.modes.longform.activeId : null),
    // 응답 DTO 는 그 대본을 보고 있을 때만 그대로 — 아니면 지금 보는 대본의 DTO(화면이 남의 대본으로 덮이지 않게)
    after: (_ch, r, st) => ((r && r.projects && !_makeViewed(st)) ? WORLD.run('longform', () => (S.parsed ? currentDTO() : null)) : r),
  });
const WORK_ACTIONS = require('./core/work-actions');
const PIN_ON_CLICK = new Set(Object.keys(WORK_ACTIONS.ACTIONS));
const workContext = new (require('async_hooks').AsyncLocalStorage)();
let workAbortEpoch = 0;
const workClocks = new WeakMap();

// ── 🔐 회원 확인(v0.9.26 · 로이 2026-10-15 「결제 회원만 사용」 · docs/회원제-설계.md) ──
//   설치본에서만 막는다(개발 실행·E2E 는 열림 — PM_LICENSE_FORCE=1 이면 E2E 도 막는다). 화면은 LicenseGate 가 막고,
//   main 은 로그인 전 IPC 를 LIC_OPEN 밖이면 거부한다(화면을 우회해도 제작이 돌지 않게). 로그인·토큰·확인은 core/license 한 곳.
const LIC = {
  enforce: process.env.PM_LICENSE_FORCE === '1' || (app.isPackaged && !process.env.PM_UI_SMOKE),
  state: null, ready: null, L: null,
};
const LIC_OPEN = new Set(['license-state', 'license-login', 'license-signup', 'license-redeem', 'license-plans', 'license-apply', 'license-application', 'license-google', 'license-google-cancel', 'license-products', 'license-open-url', 'license-logout', 'license-recheck', 'license-open-site', 'append-log', 'refocus-window', 'focus-window']);
function licApi() { if (!LIC.L) LIC.L = require('./core/license').forApp(); return LIC.L; }
function licOk() { return !LIC.enforce || !!(LIC.state && LIC.state.ok); }
// 👑 로이(관리자) 전용 동작인가 — 개발 실행·E2E 는 로이 PC 로 본다(v0.9.27 · GPU 온도 기록 같은 로이 요청 기능은 회원 PC 에서 돌지 않게)
function isOwner() { return !LIC.enforce || !!(LIC.state && LIC.state.ok && LIC.state.admin); }
// 🏠🛒 판 나누기(v1.0.26 · docs/판나누기-설계.md) — 기능 표는 core/edition 한 곳. 로이 전용 기능 판정은 feat('…') 로만(isOwner 는 관리자 계정 판정만 — 충전·관리자 페이지).
const ED = require('./core/edition');
function feat(id) { return ED.feat(id, isOwner); }
// 판매판이면 빠진 기능의 IPC 는 「이 판에는 없는 기능」만 돌려준다(그 모듈 파일이 아예 없다) · 로이판은 아무것도 감싸지 않는다(동작 불변)
if (ED.EDITION !== 'studio') {
  const orig = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (ch, fn) => { const id = ED.channelFeature(ch); return orig(ch, id && !ED.has(id) ? () => ED.missingReply(id) : fn); };
}
{
  const orig = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (ch, fn) => orig(ch, (e, ...a) => {
    if (!LIC_OPEN.has(ch) && !licOk()) throw new Error('로그인이 필요합니다 — 프라이밍 롱폼 회원으로 로그인하세요.');
    _mainLag.last = ch; _mainLag.at = Date.now();
    return fn(e, ...a);
  });
}
// 🐢 main 멈춤 감시(v1.0.61 · 로이 2026-11-18 「응답 없음」 — 재현이 안 돼 원인을 로그로 남긴다): 0.5초 타이머가 2.5초 넘게 늦으면
//   그동안 main 이 막혀 있었다는 뜻 → 직전에 들어온 IPC 이름과 함께 한 줄 남긴다(창 「응답 없음」은 main 이 5초 넘게 막힐 때 뜬다).
const _mainLag = { last: '', at: 0 };
{
  let _t = Date.now();
  setInterval(() => {
    const now = Date.now(), lag = now - _t - 500; _t = now;
    if (lag > 2500) { try { log(`🐢 프로그램이 ${(lag / 1000).toFixed(1)}초 멈춰 있었습니다 — 직전 요청: ${_mainLag.last || '없음'}(${_mainLag.at ? Math.round((now - _mainLag.at) / 1000) + '초 전' : '-'})`); } catch (_) {} }
  }, 500).unref();
}

// WORLD가 대본을 고정한 뒤 공통 진행 수명주기를 적용한다.
{
  const register = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => register(channel, (e, args, ...rest) =>
    WORK_ACTIONS.ACTIONS[channel] ? runTrackedAction(channel, args || {}, () => fn(e, args, ...rest)) : fn(e, args, ...rest));
}

// ── 🎬 제작 칸 — 「만드는 대본」과 「보는 대본」을 가른다(v0.9.23 · 로이 2026-10-15) ──
//   예전엔 큐 제작이 대본마다 activeId 를 바꿔 화면을 빼앗았고, 제작 중 다른 대본을 클릭하면 제작 쪽 도우미(화풍·인물 카드 등)가
//   보는 대본의 S.* 를 읽었다. 이제 제작은 그 큐 항목만의 칸에서 돈다: S.parsed·scriptPath·outRoot·preset = 그 항목 · activeItem() = 그 항목.
//   화면으로 DTO 를 보내는 것은 그 항목을 보고 있을 때만(_makeViewed) · 자동저장은 항목 기준(flushAutoSave).
function makeStoreFor(it) {
  const slot = { parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot, preset: S.preset };
  const pn = it.settings && it.settings.presetName;
  if (pn) { try { const p = P.getPreset(pn); if (p) slot.preset = p; } catch {} }
  return { w: 'make', slot, extra: { item: it, as: { t: null, since: 0 } } };
}
async function makeRun(it, fn) {
  if (!it || !it.parsed) return fn();
  const m = makeStoreFor(it);
  return WORLD.runPrivate(m.w, m.slot, m.extra, async () => {
    const st = WORLD.store();
    try { return await fn(); }
    finally { try { if (st.as.t) flushAutoSave(); } catch (_) {} }   // 밀린 자동저장을 이 항목으로 마저 쓴다
  });
}
// 이 제작 칸의 대본을 화면이 보고 있는가(롱폼 화면 + 그 항목이 활성)
function _makeViewed(st) { return !!(st && st.item && WORLD.getView() === 'longform' && S.modes.longform.activeId === st.item.id); }

let _qSeq = 0;
const newItemId = () => 'q' + (++_qSeq);
function activeItem() {
  { const st = WORLD.store(); if (st && st.item) return st.item; }   // 🎬 제작 칸 = 그 항목
  const q = S.modes[S.mode]; if (!q) return null;
  return q.items.find((x) => x.id === q.activeId) || null;
}
// 활성 항목 → S.parsed/scriptPath/outRoot 미러 동기화 (없으면 비움)
function syncActiveToS() {
  // 🔴 바꾸기 **전에** 밀린 자동저장을 옛 대본으로 쓴다 — 자동저장은 1.5초 뒤에 도는데, 그 사이 초기화·다른 대본 선택으로
  //   S.parsed 가 바뀌면 방금 고친 것이 저장되지 않고 사라졌다(2026-09-25 E2E 가 잡음). try = 앱 시작 중 호출(TDZ) 방어.
  try { if (_asW().t && S.parsed) flushAutoSave(); } catch (_) {}
  const it = activeItem();
  S.parsed = it ? it.parsed : null;
  S.scriptPath = it ? it.scriptPath : null;
  S.outRoot = it ? it.outRoot : null;
  // 🔑 **채널(목소리)도 함께 옮긴다** — 안 하면 S.preset 이 '마지막에 연/만든 대본'의 채널로 남는다.
  //   큐에서 다른 대본을 클릭해도 전역은 그대로라, 그 대본의 🎤 그룹 재변환이 **남의 채널 목소리**로 나갔다
  //   (로이 2026-09-15: "같은 채널의 영상인데 음성이 바뀌는 것들이 있다").
  //   ⚠ 항목에 채널이 없으면(옛 항목) 기존 S.preset 을 그대로 둔다 — 기본 채널로 떨어뜨리지 않는다.
  const _pn = it && it.settings && it.settings.presetName;
  if (_pn) { try { const p = P.getPreset(_pn); if (p) S.preset = p; } catch {} }
}
// 🔑 **채널의 정본은 호출자가 넘긴 이름**이다. 전역 S.preset 은 미러일 뿐 낡을 수 있다.
//   🔴 예전엔 합성·내보내기 경로가 `S.preset || P.getPreset(name)` 이라 **낡은 전역이 이름을 이겼다**.
//     이름을 정확히 보내도(렌더러는 늘 보낸다) 무시되어 엉뚱한 채널 목소리로 합성됐다.
//   이름이 있으면 그 채널이 이긴다. 못 찾으면 **조용히 기본 채널로 떨어지지 않고 로그로 알린다**.
function resolvePreset(presetName) {
  if (presetName) {
    const p = P.getPreset(presetName);
    if (p) return p;
    log(`⚠ 채널 「${presetName}」 을 찾지 못했습니다 — 채널 이름이 바뀌었는지 확인하세요(다른 채널 설정으로 진행합니다).`);
  }
  return S.preset || P.getPreset(null);
}
// 🎙 대본 목소리(v0.6.83) — 채널 목소리 위에 이 대본(pr.ttsVoice · 리본 🔊 음성 설정)이 고른 목소리를 얹은 **합성용 사본**.
//   🔑 롱폼 TTS 입구(전체·만들기·그룹·클립·도입부)는 전부 이걸 거친다(test:clipvoice 가 센다) · 채널 설정 파일은 바꾸지 않는다.
//   이 대본의 화자 목소리(pr.spkVoices · 클립 「🗣」)는 preset._spkVoices 로 실어 fillTtsList 가 문장마다 얹는다.
//   우선순위: 이 대본 화자 목소리 > 채널 화자 목소리 > 대본(내레이션) 목소리 > 채널 목소리.
function scriptVoicePreset(preset, pr) {
  if (!preset || !pr) return preset;
  let p = pr.ttsVoice ? TtsEngines.applyVoice(preset, pr.ttsVoice) : preset;
  if (pr.spkVoices && Object.keys(pr.spkVoices).length) p = { ...p, _spkVoices: pr.spkVoices };
  return p;
}
// 이 문장이 「내레이션(대본 기본) 목소리」로 읽히는가 — 화자 목소리(이 대본 → 채널)가 있는 화자는 아니다
function _readsBaseVoice(pr, s, chanSpk) { return !(s.speaker && ((pr.spkVoices && pr.spkVoices[s.speaker]) || (chanSpk && chanSpk[s.speaker]))); }
// 채널이 실제로 쓰는 목소리를 사람이 읽는 한 줄로 — 「어느 목소리로 만들었나」를 로그만 보고 알 수 있게.
function voiceLabel(preset) {
  if (!preset) return '⚠ 채널 없음';
  // 🔊 이 채널의 음성 엔진이 유료 API 면 그 엔진·목소리가 실제로 읽는다(채널 참조음성은 안 쓴다 · v0.6.69 채널별)
  { const id = TtsEngines.resolveEngine(preset);
    if (id !== 'omnivoice') return `채널 「${preset.name}」 · 🔊 ${TtsEngines.label(id, preset)}`; }
  const rv = String(preset.voiceCloneRefAudio || '');
  const vn = rv.startsWith('srv:') ? ('☁ ' + rv.slice(4)) : (rv ? path.basename(rv) : '⚠ 참조음성 없음');
  // ⚠ 시드가 비면 서버가 매번 다른 시드를 쓴다 → **같은 채널인데 편마다 톤이 달라진다**. 조용히 넘기지 않는다.
  const sd = (preset.seed != null && preset.seed !== '' && isFinite(Number(preset.seed)))
    ? preset.seed : '⚠ 없음(매번 톤이 달라집니다 — 채널편집에서 시드를 넣으세요)';
  return `채널 「${preset.name}」 · 목소리 ${vn} · 시드 ${sd}`;
}
// 현재 S.* 를 활성 항목에 반영(제자리 편집 저장). 항목이 없으면 새로 만들지 않음.
function storeActive() {
  const it = activeItem();
  if (it && S.parsed) { it.parsed = S.parsed; it.scriptPath = S.scriptPath; it.outRoot = S.outRoot; }
  scheduleAutoSave(); // pushDtoUpdate 를 안 거치는 변경도 자동저장
}
// 현재 모드 큐에 항목 추가 + 활성화 + S.* 미러 갱신.
//   같은 scriptPath 가 이미 큐에 있으면 새로 만들지 않고 그 항목을 갱신·활성화(중복·자동저장 충돌 방지).
function addItem(parsed, scriptPath, outRoot, settings) {
  const q = S.modes[S.mode];
  let it = scriptPath ? q.items.find((x) => x.scriptPath === scriptPath) : null;
  // ⚠ settings 는 **병합**한다 — 통째로 덮으면 이미 저장된 항목 설정(스타일·범위 등)이 날아간다.
  if (it) { it.parsed = parsed; it.outRoot = outRoot; if (settings) it.settings = { ...(it.settings || {}), ...settings }; }
  else { it = { id: newItemId(), parsed, scriptPath, outRoot, settings: settings || null, status: 'idle' }; q.items.push(it); }
  q.activeId = it.id;
  S.parsed = parsed; S.scriptPath = scriptPath; S.outRoot = outRoot;
  scheduleAutoSave(); writeWorkspace();
  return it;
}
// (Step1) 모드당 1개 유지 — 큐를 비우고 새 항목 1개로 교체. (Step2 에서 append 로 전환 예정)
function setSingleItem(parsed, scriptPath, outRoot) {
  const q = S.modes[S.mode];
  q.items = []; q.activeId = null;
  return addItem(parsed, scriptPath, outRoot);
}
// 모드 정규화 (롱폼/출판) — 옛 저장값('shorts'/'playlist')은 롱폼으로 흡수(제거된 모드, 2026-08-22).
function normMode(m) { return m === 'book' ? 'book' : 'longform'; }
// 현재 모드 기준 렌더러 DTO — 출판은 별도 형식, 그 외는 프로젝트 DTO.
function currentDTO() {
  if (!S.parsed) return null;
  if (S.mode === 'book' || S.parsed.kind === 'book') return bookDTO(S.parsed);
  return P.toDTO(S.parsed);
}

// 📐 출판 규격 한 곳 — 플랫폼·판형·용지·날개·책등(표지 스프레드). bookDTO · 종이책 PDF · ePub 이 모두 이걸 쓴다
//   (예전엔 세 곳이 같은 식을 따로 가졌다). 부크크는 용지가 쪽수로 정해지고(미색모조 100g · 400쪽부터 80g)
//   책등은 부크크 화면 공식 · 원고 `> 책등두께:` 를 적으면 그 값이 이긴다.
function bookSpec(meta, pages) {
  const SC = require('./core/book/spine-calc');
  const PP = require('./core/book/platform-presets');
  const { metaPlatformId } = require('./core/book/html-builder');
  meta = meta || {};
  const platformId = metaPlatformId(meta);
  const pf = PP.getPlatform(platformId);
  const trimId = meta.trim && PP.TRIM_SIZES[meta.trim] ? meta.trim : pf.defaultTrim;
  const paperId = PP.effectivePaper(platformId, meta.paper, pages);
  const flaps = !pf.noFlaps && !!(meta.flaps && !/^(없음|no|off|false|x)$/i.test(String(meta.flaps).trim()));   // KDP·D2D 는 날개 없음
  const spineOverrideMm = Number(String(meta.spineMm || '').replace(/[^0-9.]/g, '')) || 0;
  const spread = SC.coverSpread({ platformId, trimId, paperId, totalPages: pages || 0, flaps, spineOverrideMm });
  return { platformId, pf, trimId, paperId, flaps, spread };
}
// 출판(book) 파싱본 → 렌더러 DTO — 구조 요약(섹션 목록·부/장 트리·메타·표지·규격).
// 🖼 표지 이미지 치수 검증 — 지금 설정(날개·판형·쪽수)의 기대치로 **그때그때** 다시 잰다(첨부 때의 판정이 낡지 않게) +
//   날개를 반대로 했을 때의 치수에 맞으면 「날개 설정을 확인하세요」 힌트(flapHint).
function coverCheckFor(parsed, imgW, imgH, pages) {
  const SC = require('./core/book/spine-calc');
  const meta = parsed.meta || {};
  const cur = bookSpec(meta, pages);
  const alt = bookSpec({ ...meta, flaps: cur.flaps ? '없음' : '있음' }, pages).spread;
  return { ...SC.validateCoverImage({ imgW, imgH, spread: cur.spread, altSpread: alt }), imgW, imgH };
}
function bookDTO(parsed) {
  const BK = require('./core/parsers/book-parser');
  const SC = require('./core/book/spine-calc');
  const PP = require('./core/book/platform-presets');
  const { metaPlatformId } = require('./core/book/html-builder');
  const meta = parsed.meta || {};
  const pages = parsed._lastPages || 0;
  const { platformId, pf, trimId, paperId, flaps, spread } = bookSpec(meta, pages);
  const secDTO = (s) => ({ key: s.key, label: s.label, title: s.title, lineStart: s.lineStart, blocks: (s.blocks || []).length });
  return {
    kind: 'book',
    fileTitle: parsed.fileTitle || '책',
    queueCount: (S.modes && S.modes.book && S.modes.book.items) ? S.modes.book.items.filter((it) => it.parsed && it.parsed.kind === 'book').length : 0,   // 출판 큐에 올라 있는 권 수(2 이상이면 「큐 전체 만들기」)
    scriptPath: S.scriptPath || null,
    meta,
    front: (parsed.front || []).map(secDTO),
    back: (parsed.back || []).map(secDTO),
    parts: (parsed.parts || []).map((p) => ({
      title: p.title, num: p.num, lineStart: p.lineStart,
      chapters: (p.chapters || []).map((c) => ({ num: c.num, title: c.title, lineStart: c.lineStart, blocks: (c.blocks || []).length })),
    })),
    covers: (parsed.covers || []).map(secDTO),
    footnoteCount: Object.keys(parsed.footnotes || {}).length,
    footnoteIssues: (() => { try { const F = require('./core/book/footnote-check'); const fx = F.footnoteIssues(parsed); return { ...fx, warnings: F.warnings(fx) }; } catch (_) { return null; } })(),
    reserved: BK.reservedSections(),
    // 📜 판권 고지문(`[판권]` 섹션의 목록 줄 — 「* 번역·기획: …」) — 판권 탭 입력칸이 이 줄들을 그대로 읽고 쓴다(v0.7.15)
    colophonNotes: (() => { const sec = (parsed.back || []).find((s) => s.key === 'colophon'); return sec ? (sec.blocks || []).filter((b) => b && b.type === 'list').flatMap((b) => (b.items || []).map((it) => String(it.text || ''))) : []; })(),
    fontOptions: (() => { const av = require('./core/book/pdf-builder').externalFontAvailable(); return require('./core/book/html-builder').FONT_OPTIONS.map((o) => (o.ext && !av[o.ext]) ? { ...o, label: o.label + ' — 이 PC 에 없음' } : o); })(),
    colophonFieldDefs: require('./core/book/html-builder').COLOPHON_FIELDS,
    coverImagePath: parsed.coverImagePath || null,
    coverCheck: (parsed._coverCheck && parsed._coverCheck.imgW) ? coverCheckFor(parsed, parsed._coverCheck.imgW, parsed._coverCheck.imgH, pages) : (parsed._coverCheck || null),
    lastPages: pages,
    pagesSure: parsed === S.parsed ? bookPagesState().sure : false,   // 📌 false = 미리보기 숫자(잠정) — 화면이 「(미리보기)」를 붙인다
    platformId, trimId, paperId, flaps, spread,
    paperLocked: !!pf.spineFormula,          // 부크크 = 용지를 쪽수가 정한다(고를 수 없다)
    spineManual: meta.spineMm || '',
    layoutSaved: (activeItem() && activeItem().settings && activeItem().settings.book) || {},
    platforms: Object.entries(PP.PLATFORMS).map(([id, p]) => ({ id, label: p.label, trims: p.trims, note: p.note, minPages: p.minPages })),
    trims: Object.entries(PP.TRIM_SIZES).map(([id, t]) => ({ id, label: t.label })),
    papers: pf.papers || Object.keys(PP.PAPERS),
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860,
    title: process.env.PM_LAB ? 'Priming Lab' : '프라이밍 롱폼',   // 프로그램 이름 = 「프라이밍 롱폼」 하나(로이 2026-12-09 · v1.0.75 — 옛 「Priming-Studio」·「… Studio」 꼬리 없앰 · 판매판도 같은 이름)
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    backgroundColor: '#faf6f0',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  // 🧪 Lab — 페이지 <title>(「프라이밍 롱폼」)이 창 제목을 덮지 않게(작업표시줄에서 원본과 구분)
  if (process.env.PM_LAB) win.on('page-title-updated', (e) => e.preventDefault());
  // 화면 내 검색(Ctrl+F) — Electron 내장 find-in-page. 렌더된 텍스트를 찾아 강조·이동. 모든 모드 공통.
  win.webContents.on('found-in-page', (_e, r) => {
    try { win.webContents.send('find-result', { active: r.activeMatchOrdinal || 0, total: r.matches || 0 }); } catch {}
  });
  // 렌더러(React/Vite): dev 는 PM_DEV_URL(HMR 서버), prod 는 빌드된 정적 파일.
  const devUrl = process.env.PM_DEV_URL;
  const loadUi = () => { if (devUrl) win.loadURL(devUrl); else win.loadFile(path.join(__dirname, 'renderer', 'dist', 'index.html')); };
  loadUi();
  if (devUrl) win.webContents.openDevTools({ mode: 'detach' });
  _guardRenderer(win, loadUi);

  // 진단(PM_DIAG=1): 렌더러 콘솔/크래시를 stdout 으로 포워딩 후 자동 종료 — 스모크 검증용.
  if (process.env.PM_DIAG) {
    win.webContents.on('console-message', (_e, level, message) => {
      process.stdout.write(`[renderer:${level}] ${message}\n`);
    });
    win.webContents.on('render-process-gone', (_e, d) => process.stdout.write(`[render-gone] ${JSON.stringify(d)}\n`));
    win.webContents.on('did-finish-load', () => {
      win.webContents.executeJavaScript(
        'JSON.stringify({root: !!document.querySelector("#root"), cards: !!document.querySelector("#cards"), header: document.querySelector("h1")?.textContent, hasApi: !!window.api})'
      ).then((r) => {
        process.stdout.write(`[diag] ${r}\n`);
        try { fs.writeFileSync(path.join(os.homedir(), '.priming-maker', 'diag.txt'), r); } catch (_) {}
      }).catch((e) => process.stdout.write(`[diag-err] ${e.message}\n`));
      setTimeout(() => app.quit(), 2500);
    });
  }
}

// 🩹 화면(렌더러) 프로세스가 죽으면 기록하고 다시 띄운다(v1.0.47 · core/renderer-guard) — 본체의 제작은 그대로 계속된다.
//   다시 띄운 화면은 시작 때처럼 list-queue 로 큐·대본을 본체에서 되받는다.
//   화면 메모리를 5분마다 재 두었다가 죽을 때 함께 적는다(다음 사고의 원인 근거 — 메모리 부족인지).
function _guardRenderer(w, loadUi) {
  const RG = require('./core/renderer-guard');
  let times = [], lastMem = null, peakMem = 0, warnedAt = 0;
  const sample = () => {
    try {
      if (!w || w.isDestroyed()) return;
      const mb = RG.rendererMemMB(app.getAppMetrics(), w.webContents.getOSProcessId());
      if (mb == null) return;
      lastMem = mb; if (mb > peakMem) peakMem = mb;
      if (mb >= 3000 && Date.now() - warnedAt > 30 * 60 * 1000) { warnedAt = Date.now(); log(`⚠ 화면 메모리가 큽니다(${mb}MB) — 계속 늘면 화면이 멈출 수 있습니다`); }
    } catch (_) {}
  };
  const timer = setInterval(sample, 5 * 60 * 1000);
  w.on('closed', () => clearInterval(timer));
  w.webContents.on('render-process-gone', (_e, d) => {
    const reason = (d && d.reason) || '';
    const r = RG.decide(times, Date.now(), reason);
    times = r.times;
    if (reason === 'clean-exit') return;
    const mem = lastMem != null ? ` · 마지막 측정 화면 메모리 ${lastMem}MB(최대 ${peakMem}MB)` : '';
    log(`🩹 화면 프로세스가 멈췄습니다 — ${RG.reasonKo(reason)}(${reason} · 코드 ${d && d.exitCode})${mem} · 진행 중인 작업은 계속됩니다`);
    if (!r.reload) { log(`🩹 ${Math.round(RG.WINDOW_MS / 60000)}분 안에 화면이 ${RG.MAX_RELOADS}번 넘게 멈춰 다시 띄우기를 멈춥니다 — 앱을 다시 켜 주세요`); return; }
    lastMem = null; peakMem = 0;
    setTimeout(() => {
      try { if (!w.isDestroyed()) { loadUi(); log('🩹 화면을 다시 띄웠습니다'); } } catch (e) { log(`🩹 화면 다시 띄우기 실패: ${e && e.message}`); }
    }, 1000);
  });
  w.on('unresponsive', () => { sample(); log(`🩹 화면이 응답하지 않습니다${lastMem != null ? `(화면 메모리 ${lastMem}MB)` : ''} — 잠시 기다려 봅니다`); });
  w.on('responsive', () => log('🩹 화면 응답이 돌아왔습니다'));
}

function _mimeOf(p) {
  const e = path.extname(p).toLowerCase();
  return ({ '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mpga': 'audio/mpeg',
    '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4' })[e] || 'application/octet-stream';
}

app.whenReady().then(() => {
  // 🎞 길이 맞춘 영상 캐시(video-fit) — 14일 넘은 것 정리(배경에서, 막지 않는다)
  setTimeout(() => { try { require('./core/video-fit').pruneCache(14); } catch (_) {} }, 6000);
  // 🖥 메인 PC(음성 서버 + ComfyUI) — 아내 PC 가 음성 서버를 거쳐 ComfyUI 를 켤 예약 작업을 등록(v1.0.39 · core/comfy-remote)
  if (!process.env.PM_UI_SMOKE && !HEADLESS) setTimeout(() => {
    try { if (require('./core/ref-voice').isServerHost()) require('./core/comfy-remote').ensureWakeTask({ log }).then((r) => { if (r.ok) log('🖥 예약 작업 「Priming_ComfyUI」 등록 — 아내 PC 가 이 PC 의 ComfyUI 를 켤 수 있습니다'); }).catch(() => {}); } catch (_) {}
  }, 7000);
  // media://<encoded-abs-path> → 로컬 파일. Range 직접 처리(비디오 스트리밍 — net.fetch(file://)는 Range에서 ERR_UNEXPECTED).
  protocol.handle('media', (request) => {
    // 쿼리/프래그먼트 제거 — 미리보기 캐시버스터(?t=…)가 파일 경로를 오염시키지 않게.
    // 🔴 **자르기를 디코드보다 먼저** 해야 한다(2026-08-15). 예전엔 디코드 후 잘랐는데, 렌더러가
    //    `encodeURIComponent` 로 보낸 `%23` 이 `#` 으로 되돌아온 뒤 거기서 경로가 잘렸다 →
    //    출력 폴더 이름에 `#` 이 있는 채널(예: `G:\내 드라이브\## 유튜브채널\…`)은
    //    **모든 이미지·영상 썸네일이 깨졌다**(경로가 `G:\내 드라이브\` 로 잘려 폴더를 열려고 함).
    //    날것 URL 에서 자르면 경로 속 `#` 은 `%23` 이라 안 잘리고, 진짜 캐시버스터만 제거된다.
    let p = decodeURIComponent(request.url.slice('media://'.length).split(/[?#]/)[0]).replace(/^\/+/, '');
    try {
      const stat = fs.statSync(p);
      const mime = _mimeOf(p);
      const range = request.headers.get('Range');
      const { Readable } = require('stream');
      const m = range && /bytes=(\d+)-(\d*)/.exec(range);
      if (m) {
        // Range 요청 — 해당 구간만 스트림(동기 readSync 로 통째 읽으면 여러 영상 동시 로드 시 메인 프로세스가 멈춤).
        const start = parseInt(m[1], 10);
        const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
        const len = end - start + 1;
        return new Response(Readable.toWeb(fs.createReadStream(p, { start, end })), { status: 206, headers: {
          'Content-Type': mime, 'Content-Length': String(len),
          'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
        } });
      }
      // Range 없는 전체 요청 — 파일을 통째 메모리로 올리지 않고 스트림(일괄첨부로 큰 mp4 여러 개가 동시에 로드돼도 안 멈춤).
      return new Response(Readable.toWeb(fs.createReadStream(p)), { status: 200, headers: {
        'Content-Type': mime, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
      } });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  });
  if (HEADLESS) { _headlessMain(); return; }   // 🤖 무인 실행 — 창·세션 잠금·시작 동기화·단축키 없이 주문 하나만 처리하고 끝낸다
  // 시작은 항상 빈 화면(초기화 상태) — 지난 세션 큐 자동복원 안 함(사용자 요청). 대본은 직접 열기.
  //   (각 대본의 작업물은 .smproj 자동저장에 남아 있어, 대본을 다시 열면 그 대본만 이어집니다.)
  try { _crashInfo = require('./core/session-lock').begin(sessionLockFile(), { version: (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch { return ''; } })() }); } catch {}
  createWindow();
  // 🪟 두 번째 실행(bootstrap 의 단일 실행 잠금이 넘겨준 명령줄) — 켜지는 동안 온 것도 여기서 마저
  global.__pmOnSecond = (argv) => { try { _onSecondInstance(argv); } catch (_) {} };
  for (const a of (global.__pmSecond || []).splice(0)) global.__pmOnSecond(a);
  // 📥 받은 편지함 = 1.0 자동 넘김(v1.0.57) — 첫 화면이 뜬 뒤 누가 누르지 않아도 쪽지를 큐에 넣고, 큐가 놀면 바로 만든다
  try { _inboxStart(); } catch (e) { log('📥 받은 편지함을 시작하지 못했습니다: ' + e.message); }
  _mcpStart().catch((e) => logToFile('🤖 [MCP] 통로를 열지 못했습니다: ' + e.message));   // 🤖 Claude 연결(v1.0.77)
  if (_crashInfo.crashed) setTimeout(() => log(`🩹 지난번(${(_crashInfo.prev && _crashInfo.prev.version) ? 'v' + _crashInfo.prev.version : ''} 시작분)에 앱이 정상적으로 닫히지 않았습니다 — 「♻ 지난 큐 다시 열기」나 「🕘 백업」으로 이어갈 수 있습니다`), 1500);
  // 로그 파일에 세션 구분선 — 하루치 파일 안에서 "몇 시 실행의 로그인지" 가 보여야 한다.
  //   ⚠ log() 가 아니라 logToFile() 이다 — 화면 로그창까지 이 줄로 시작할 필요는 없다.
  // ⚠ `app.getVersion()` 은 **업데이트가 적용되기 전** 버전을 준다 — Electron 이 실행 시점의 package.json 을
  //   읽어 두는데, 라이트 업데이트는 그 뒤 bootstrap 에서 파일을 갈아끼우기 때문이다. 실제로 로그에
  //   v0.3.15 코드가 도는데 "v0.3.14 시작" 으로 찍혔다(2026-08-19). 그래서 **디스크의 package.json 을 다시 읽는다.**
  try {
    let v = app.getVersion();
    try { v = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || v; } catch {}
    logToFile(`──────── Priming v${v} 시작 ────────`);
    // 📍 설치본 실행 파일 위치를 알린다(v1.0.79) — 다른 회사 도구(채널사업부 `_시스템\자동넘김.py` 의 `--inbox` 켜기)가
    //   설치 폴더·exe 이름을 짐작하지 않고 이 파일을 읽게(v1.0.75 exe 「프라이밍 롱폼.exe」 · v1.0.79 폴더 Programs\Priming_Longform 로 바뀌며 끊겼다).
    //   설치본만(개발 실행·시험·무인 실행은 쓰지 않는다) · 데이터 폴더는 os.homedir() 기준(판매판 미리보기는 따로).
    if (app.isPackaged && !process.env.PM_UI_SMOKE && !process.env.PM_HEADLESS) {
      try { fs.writeFileSync(path.join(os.homedir(), '.priming-maker', 'app-exe.json'), JSON.stringify({ exe: process.execPath, dir: path.dirname(process.execPath), version: v, edition: ED.EDITION, at: new Date().toISOString() }, null, 2)); } catch {}
    }
    if (ED.EDITION !== 'studio') logToFile(`🛒 판매판${process.env.PM_DATA_HOME ? ' · 데이터 폴더 ' + process.env.PM_DATA_HOME + '(로이판과 따로)' : ''}`);
  } catch {}
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  // 참조음성 동기화 — **앱을 켜기만 해도** 이 PC 의 목소리가 공용 라이브러리로 올라가게 한다.
  //   예전엔 채널편집(⚙)을 열 때만 돌아서, 앱만 켠 PC(아내)에서는 아무 일도 일어나지 않았다.
  //   창을 막지 않도록 뒤로 미루고, 실패해도 조용히 넘어간다(오프라인·서버 꺼짐).
  setTimeout(() => {
    (async () => {
      // 🧪 Priming Lab — 공용 서버(참조음성·스타일·얼굴·태그)에 올리거나 받지 않는다(원본 데이터 보호).
      if (process.env.PM_LAB) { logToFile('🧪 Lab — 시작 서버 동기화 건너뜀'); return; }
      try {
        const names = await require('./tts/asr-client').listServerVoices();
        await syncRefAudioToServer(names);
      } catch {}
      // 🎨 이미지 스타일도 같은 서버에 모인다 — 앱을 켜기만 해도 다른 PC 가 만든 스타일이 내려온다.
      //   조용히(quiet) 한다 — 서버가 꺼진 PC 에서 켤 때마다 경고가 뜨면 소음이다(🎨 편집창을 열면 알려준다).
      try { await syncStylesFromServer(true); } catch {}
      try { await syncVoiceFaces(); } catch {}   // 🙂 목소리 얼굴도 같은 서버로 공유(v0.7.2)
      try { await syncVoiceTags(); } catch {}    // 🏷 목소리 태그도(v0.7.36)
      // 화풍 내보내기는 **동기화 뒤**에 — 서버에서 받은 스타일이 반영된 값이 나가야 한다.
      try { exportChannelStyles(); } catch {}
      // 🔁 채널의 옛 도구(ComfyUI 등) → AI 이미지·AI 영상(v0.9.92 · 바꾼 것은 preset-store 가 저장 · 여기서 로그)
      try { const PS = require('./tts/preset-store'); PS.loadAll(); _logEngineMigrations(PS.takeEngineMigrations()); } catch {}
      // 🌡 GPU 온도 — 오래된 CSV 정리 + 14일치 이상 쌓였으면 요약을 팝업으로 알림(30일마다 반복).
      //   로이가 잊어도 앱이 먼저 말한다(2026-08-22 요청: "몇 주 데이터가 쌓이면 나에게도 알려줘").
      try {
        if (!feat('gpuTemp')) throw 0;   // 👑 로이 전용(회원 PC 에선 기록·팝업 없음)
        const GT = require('./core/gpu-temp');
        GT.cleanupOld();
        await GT.maybeReport({
          log,
          showDialog: async (title, text) => {
            if (win && !win.isDestroyed()) await dialog.showMessageBox(win, { type: 'info', title, message: title, detail: text, buttons: ['확인'] });
          },
        });
      } catch {}
    })();
  }, 4000);
  // 자동 업데이트는 bootstrap.js 의 auto-updater 모듈이 담당 (PrimingFlow 방식)
  registerMonitorHotkeys();
});
app.on('window-all-closed', () => { if (HEADLESS) return; if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => { try { require('electron').globalShortcut.unregisterAll(); } catch (_) {} });
app.on('before-quit', () => {
  try { for (const w of WORLD.names) WORLD.run(w, () => { try { writeSnapshotSync(); } catch {} }); writeWorkspace(); } catch {} // 종료 직전 마지막 변경·큐 구성 보장(롱폼·출판 세계 모두)
  try { if (_monGuard) _monGuard.kill(); } catch {}      // 🌙 감시가 앱보다 오래 남지 않게
  try { if (MCP.srv) { MCP.srv.close(); MCP.srv = null; } } catch {}   // 🤖 Claude 연결 통로·토큰 파일 정리(꺼진 앱 = 「꺼져 있음」)
  if (!HEADLESS) { try { require('./core/session-lock').end(sessionLockFile()); } catch {} }   // 🩹 정상 종료 표시(잠금 지우기) · 무인 실행은 잠금을 잡지 않았다
  // 작업 중 강제 종료돼도 절전 차단이 남지 않게 확실히 해제(카운터 무시)
  try {
    if (_awake.id != null && powerSaveBlocker.isStarted(_awake.id)) powerSaveBlocker.stop(_awake.id);
    _awake.id = null; _awake.n = 0;
  } catch {}
});

// ── 로그 파일 기록 (7일 보관) ────────────────────────────────────────────────────
//  왜 필요한가: 지금까지 로그는 **화면 로그창에만** 있었다. 앱을 닫으면 사라지고, 문제가 났을 때
//    "그때 로그를 보내 달라"고 할 수가 없었다(2026-08-19, 노이즈 이미지 재생성이 왜 안 됐는지
//    확인하려는데 볼 기록이 없었다 — 결국 파일 mtime 으로 역추적해야 했다).
//  · 위치: ~/.shots-maker/logs/YYYY-MM-DD.log  (⚠ 날짜·시각은 전부 KST — 전역 지침)
//  · 보관: 7일. 앱 시작 때 한 번, 그리고 날짜가 바뀔 때 오래된 파일을 지운다.
//  · 실패해도 앱은 그대로 간다(로그 때문에 작업이 멈추면 본말전도).
const LOG_DIR = path.join(os.homedir(), '.shots-maker', 'logs');
const LOG_KEEP_DAYS = 7;
const LOG = { day: '', stream: null };
function _kstDayStr(d = new Date()) {
  // KST(UTC+9) 기준 YYYY-MM-DD. ⚠ toISOString() 은 UTC 라 밤 시간대에 하루가 밀린다.
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
function _kstClock(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(11, 19);
}
function _pruneOldLogs() {
  try {
    const cut = _kstDayStr(new Date(Date.now() - LOG_KEEP_DAYS * 86400 * 1000));
    for (const f of fs.readdirSync(LOG_DIR)) {
      const m = /^(\d{4}-\d{2}-\d{2})\.log$/.exec(f);
      if (m && m[1] < cut) { try { fs.rmSync(path.join(LOG_DIR, f), { force: true }); } catch {} }
    }
  } catch {}
}
function _logStream() {
  const day = _kstDayStr();
  if (LOG.stream && LOG.day === day) return LOG.stream;
  try { if (LOG.stream) LOG.stream.end(); } catch {}
  LOG.stream = null; LOG.day = day;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    _pruneOldLogs();                       // 날짜가 바뀌는 순간에도 정리된다(앱을 며칠씩 켜 두는 경우)
    LOG.stream = fs.createWriteStream(path.join(LOG_DIR, `${day}.log`), { flags: 'a' });
    LOG.stream.on('error', () => { LOG.stream = null; });   // 드라이브 문제 등 — 조용히 포기
  } catch {}
  return LOG.stream;
}
function logToFile(line) {
  try { const s = _logStream(); if (s) s.write(`[${_kstClock()}] ${line}\n`); } catch {}
}

let _errRep = null;   // 🐞 오류 자동 전송(core/error-report · 회원 로그인 뒤에만 켜진다 — licStartReporter)
const log = (line) => {
  const t = String(line);
  logToFile(t);
  if (_errRep) { try { _errRep.onLine(t); } catch (_) {} }
  if (win && !win.isDestroyed()) win.webContents.send('log', t);
};

// ── 🔒 입력 잠김(창이 클릭·키를 전부 거부) 방지 + 자동복구 ────────────────────────────
//  증상(로이 2026-08-14): 어떤 때는 **영문도 안 쳐지고 버튼·ESC 도 전혀 안 먹는다.** 화면은 멀쩡히 그려지고
//    CPU 는 0. (v0.3.9 때 "대본수정에서 클릭도 수정도 안 된다"던 그 건과 같은 계열.)
//  🔑 화면 안쪽(오버레이·포커스) 문제라면 **ESC 는 먹어야 한다**(window keydown 리스너가 받으므로).
//    ESC 조차 안 먹는다 = **OS 가 창 자체를 잠근 상태**. 그걸 만드는 건 사실상 하나뿐이다 —
//    **모달 대화상자가 열려 있는데 다른 창(Vrew·크롬) 뒤에 숨은 것.** Windows 는 모달이 뜨면
//    부모 창을 EnableWindow(false) 로 잠그고, 그동안 클릭·키를 전부 버린다.
//    이 앱의 통로: `dialog.show*(win, …)` 21곳 + 렌더러 alert/confirm 10곳. 작업이 끝나면 .vrew 를
//    `shell.openPath` 로 자동으로 여는데(=Vrew 가 앞으로 튀어나옴) 그 직후 경고 팝업이 뜨면 딱 이 상황이 된다.
//  대책 ① 대화상자를 열기 **직전에 창을 앞으로** 끌어와 뒤에 숨지 못하게 한다.
//       ② 열려 있는 대화상자 수를 세고, **하나도 없는데 창이 잠겨 있으면 풀어준다**(자동복구 + 로그).
//  ⚠ 이 로그가 실제로 찍히는지가 원인 확정의 증거다 — 찍히면 위 가설이 맞고, 안 찍히는데도 멈추면
//    창 잠김이 아니라 렌더러가 멈춘 것이므로 그때 다른 곳을 봐야 한다.
const DLG = { n: 0 };
function _bringFront(w) {
  try { if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } } catch {}
}
// 🩹 입력 잠김(v0.7.72 · 로이 「입력했다가 다시 입력하려면 안 된다 — 모든 입력칸에서, 그러다 다시 되기도」): Electron(Windows)은 네이티브 대화상자(alert·confirm·파일 고르기·메시지 상자)가
//   닫힌 뒤 창이 키보드 초점을 잃은 채 남아 입력칸이 글자를 못 받는 일이 있다(창을 한 번 눌러 바꿨다 오면 풀린다). 대화상자가 닫히면 창 초점을 한 번 다시 준다.
function _refocus(w) {
  try {
    const t = w || win;
    if (!t || t.isDestroyed() || t.isMinimized()) return;
    global.__refocusN = (global.__refocusN || 0) + 1;
    t.blur(); t.focus(); t.webContents.focus();
  } catch {}
}
for (const _k of ['showOpenDialog', 'showSaveDialog', 'showMessageBox']) {
  const _orig = dialog[_k].bind(dialog);
  dialog[_k] = (...a) => {
    const parent = (a[0] && typeof a[0].isDestroyed === 'function') ? a[0] : null;
    _bringFront(parent || win);
    DLG.n++;
    let p;
    try { p = _orig(...a); } catch (e) { DLG.n--; throw e; }
    return Promise.resolve(p).finally(() => { DLG.n--; setTimeout(() => _refocus(parent || win), 40); });
  };
}
ipcMain.handle('refocus-window', () => { _refocus(win); return true; });   // 렌더러 alert/confirm 이 닫힌 뒤 · 입력칸을 눌렀는데 창에 초점이 없을 때
// 렌더러의 alert/confirm 도 같은 통로 — 띄우기 직전에 창을 앞으로 (renderer 가 IPC 를 먼저 보낸다).
ipcMain.handle('focus-window', () => { _bringFront(win); return true; });
let _lockedSince = 0;
setInterval(() => {
  try {
    if (!win || win.isDestroyed()) return;
    // 대화상자가 실제로 열려 있으면(DLG.n>0) 잠긴 게 정상 — 사용자가 폴더를 오래 고르는 중일 수 있다.
    if (win.isEnabled() || DLG.n > 0) { _lockedSince = 0; return; }
    if (!_lockedSince) { _lockedSince = Date.now(); return; }
    if (Date.now() - _lockedSince < 10000) return;   // 10초 이상 지속될 때만 (순간적인 전환 오탐 방지)
    _lockedSince = 0;
    win.setEnabled(true);   // ⚠ 포커스는 뺏지 않는다 — 렌더러 alert/confirm 이 떠 있으면 그 위를 덮어버린다
    log('🩹 입력 잠김을 풀었습니다 — 창이 10초 넘게 잠긴 채였습니다(숨은 대화상자 추정). 이 줄이 보이면 알려주세요.');
  } catch {}
}, 2000);

// ── 절전 차단(작업 중에만) ───────────────────────────────────────────────────
//  왜: 모니터가 절전으로 꺼지면 ① 복귀 시 해상도·DPI 가 기본값으로 떨어져 창 배치가 흐트러지고
//      ② 브라우저 자동화(유튜브 Studio 등)의 좌표 클릭·타이머가 흔들린다. 긴 작업 중엔 막는 게 안전.
//  ⚠ 'prevent-display-sleep' = 화면 끄기 + 시스템 절전 모두 차단. 작업이 끝나면 반드시 해제(전기·수명).
//  참조 카운트: 여러 작업(TTS 큐 · 이미지 큐 · 비디오)이 겹쳐도 마지막 하나가 끝날 때만 해제한다.
const { powerSaveBlocker } = require('electron');
const _awake = { n: 0, id: null };
function awakeAcquire(label = '') {
  _awake.n++;
  if (_awake.id == null) {
    try { _awake.id = powerSaveBlocker.start('prevent-display-sleep'); log(`🔌 절전 차단 — 작업 중 화면이 꺼지지 않습니다${label ? ` (${label})` : ''}`); }
    catch (e) { _awake.id = null; }
  }
  // 🌡 작업이 도는 동안만 GPU 온도를 기록(60초 간격, 비동기 nvidia-smi) — 장시간 큐의 열 데이터 축적(2026-08-22).
  if (_awake.n === 1 && feat('gpuTemp')) { try { require('./core/gpu-temp').startSampling(log); } catch {} }   // 👑 로이 전용
}
function awakeRelease() {
  _awake.n = Math.max(0, _awake.n - 1);
  if (_awake.n === 0 && _awake.id != null) {
    try { if (powerSaveBlocker.isStarted(_awake.id)) powerSaveBlocker.stop(_awake.id); } catch {}
    _awake.id = null;
    log('🔌 절전 차단 해제 (화면 끄기 정상 복귀)');
  }
  if (_awake.n === 0 && ED.has('gpuTemp')) { try { require('./core/gpu-temp').stopSampling(); } catch {} }
}
// ── 🌙 모니터 끄기 (2026-09-26, v0.5.80) ──────────────────────────────────────
//   로이: 「작업을 진행할 때 PC 의 모니터를 끄는 기능」 — 자는 동안 큐를 돌릴 때.
//   위의 절전 차단은 **그대로 둔다**(Windows 가 알아서 끄는 것만 막는다). 이 버튼은 **지금 바로** 모니터만 끈다 —
//   PC·GPU·작업은 계속 돈다. 마우스·키보드를 건드리면 다시 켜진다(Windows 동작).
//   방법 = WM_SYSCOMMAND / SC_MONITORPOWER(2 = 끄기)를 PostMessage 로 방송(SendMessage 방송은 응답 없는 창에 걸려 멈출 수 있다).
//   🔴 비동기 자식 프로세스(메인 동기 실행 금지 규칙) · 0.8초 뒤에 보낸다 — 버튼을 누른 손의 마우스 떨림이 곧바로 다시 켜지 않게.
//   🛡 저절로 다시 켜짐 막기(2026-09-27, v0.5.83 · 요청서_모니터끄기_재점등): 끈 지 약 137초 뒤 **아무도 안 건드렸는데** 한 번 켜진다.
//     실측(Kernel-Power 566 + 1초 간격 기록): 켜진 이유 = `InputHid`(Reason 32) · 그 순간 **커서 좌표 그대로 · 모니터 3대 그대로**
//     → 어떤 HID 장치의 보고 한 번이 입력으로 잡힌 것(「DP 모니터가 빠져 커서가 옮겨진다」 가설은 기록과 맞지 않았다).
//     그래서 원인 장치와 무관하게: 끈 뒤 6분 동안 입력이 생기면 **이유가 InputHid 이고 커서가 그대로일 때만** 다시 끈다(최대 3번).
//     키보드(31)·커서 이동·이벤트를 못 읽음 = 사람이 깨운 것으로 보고 손대지 않는다(fail-open — 사람을 이기지 않는다).
//     ⚠ 다시 끄기 전까지 1초 안팎 번쩍임은 남는다(원인 장치를 찾으면 사라진다 — 작업노트 2026-09).
const MONITOR_GUARD_SEC = 8 * 3600;   // 자는 동안 내내(사람이 깨우면 그 즉시 끝난다)
const MONITOR_OFF_PS = [
  "$ProgressPreference = 'SilentlyContinue'",   // 진행 표시(CLIXML)가 stderr 에 섞여 실패 문구를 가리지 않게
  "Add-Type -Namespace PrimingMon -Name G -MemberDefinition @'",
  '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);',
  '[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
  'public struct POINT { public int X; public int Y; }',
  "'@",
  'function Off { [void][PrimingMon.G]::PostMessage([IntPtr]0xffff, 0x0112, [IntPtr]0xF170, [IntPtr]2) }',
  'function Cur { $p = New-Object PrimingMon.G+POINT; [void][PrimingMon.G]::GetCursorPos([ref]$p); "$($p.X),$($p.Y)" }',
  // 🔑 켜짐 감지 = 「입력 시각(GetLastInputInfo)」이 아니라 **전원 기록(Kernel-Power 566)** 의 새 켜짐 기록.
  //   실측(2026-10-01): 끈 지 137초에 HID 보고로 켜졌는데 입력 시각은 안 바뀌어 감시가 못 봤고, 180초(윈도우 절전 시간) 뒤 다시 꺼지며
  //   ~315초에야 입력이 잡혀 「사람」으로 오판했다. 기록의 RecordId 로 「내가 끈 뒤 새로 생긴 켜짐」만 본다.
  //   Reason 12 = 꺼짐(우리 것 포함) · 31 = 키보드 · 32 = HID(장치 신호). 기록이 늦게 와도 다음 1초 주기에서 잡는다.
  "function NewWake($after) { try { $ev = Get-WinEvent -FilterHashtable @{LogName='System'; Id=566; StartTime=$script:t0} -MaxEvents 8 -ErrorAction Stop } catch { return $null }; foreach ($e in ($ev | Sort-Object RecordId)) { if ($e.RecordId -le $after) { continue }; $x = [xml]$e.ToXml(); $r = ($x.Event.EventData.Data | Where-Object { $_.Name -eq 'Reason' }).'#text'; if ($r -ne '12') { return \"$($e.RecordId),$r\" } }; return $null }",
  "function MaxId { try { (Get-WinEvent -FilterHashtable @{LogName='System'; Id=566; StartTime=$script:t0} -MaxEvents 8 -ErrorAction Stop | Measure-Object RecordId -Maximum).Maximum } catch { 0 } }",
  '$script:t0 = (Get-Date).AddSeconds(-5)',
  'Start-Sleep -Milliseconds 800',
  'Off',
  "'OFF'",
  'Start-Sleep -Milliseconds 2500',
  '$c0 = Cur; $seen = [int64](MaxId); $n = 0; $t1 = Get-Date',
  `while (((Get-Date) - $t1).TotalSeconds -lt ${MONITOR_GUARD_SEC} -and $n -lt 400) {`,
  '  Start-Sleep -Milliseconds 700',
  '  $w = NewWake $seen',
  '  if (-not $w) { continue }',
  '  $id, $r = $w -split ","; $seen = [int64]$id; $c = Cur; $sec = [int]((Get-Date) - $t1).TotalSeconds',
  // 키보드(31) 이거나 커서가 움직였으면 사람 — 그대로 둔다. 그 밖(장치 신호 32 · 이유 불명 · 커서 그대로)은 사람이 아니라 보고 다시 끈다.
  "  if ($r -eq '31' -or $c -ne $c0) { \"WAKE $sec reason=$r moved=$([int]($c -ne $c0))\"; break }",
  '  Off; $n++; "REOFF $sec reason=$r"; Start-Sleep -Milliseconds 2500; $c0 = Cur; $seen = [int64](MaxId)',
  '}',
  "'END'",
].join('\n');
let _monGuard = null;   // 지금 도는 감시(🌙 를 다시 누르면 옛 감시를 끝내고 새로)
function monitorOff() { return new Promise((resolve) => {
  if (process.platform !== 'win32') { resolve({ ok: false, error: '윈도우에서만 됩니다.' }); return; }
  try { if (_monGuard) _monGuard.kill(); } catch (_) {}
  const enc = Buffer.from(MONITOR_OFF_PS, 'utf16le').toString('base64');
  const cp = require('child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true });
  _monGuard = cp;
  let done = false, buf = '', errTxt = '';
  const finish = (r) => { if (!done) { done = true; resolve(r); } };
  const killer = setTimeout(() => { try { cp.kill(); } catch (_) {} }, (MONITOR_GUARD_SEC + 120) * 1000);
  cp.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      if (line === 'OFF') {
        log(`🌙 모니터를 껐습니다 — 작업은 계속됩니다${_awake.n > 0 ? '' : ' (지금 도는 작업은 없습니다)'} · 마우스·키보드를 건드리면 켜집니다`);
        finish({ ok: true });
      } else if (/^REOFF /.test(line)) log(`🌙 모니터가 저절로 켜져(${line.slice(6).replace(' reason=', '초 뒤 · 이유 ')} · 커서 그대로) 다시 껐습니다`);
      else if (/^WAKE /.test(line)) { const m = /^WAKE (\d+) reason=(\S*) moved=(\d)/.exec(line); if (m) log(`🌙 모니터 켜짐 — ${m[1]}초 뒤 · ${m[2] === '31' ? '키보드' : m[3] === '1' ? '마우스 움직임' : '입력(' + (m[2] || '이유 못 읽음') + ')'} → 사람이 깨운 것으로 보고 그대로 둡니다`); }
    }
  });
  cp.stderr.on('data', (d) => { errTxt += d.toString('utf8'); });
  cp.on('error', (e) => { clearTimeout(killer); log(`✗ 모니터 끄기 실패 — ${e.message}`); finish({ ok: false, error: e.message }); });
  cp.on('close', (code) => {
    clearTimeout(killer);
    if (_monGuard === cp) _monGuard = null;
    if (!done) { const m = (errTxt.trim().split('\n')[0] || `종료 코드 ${code}`).slice(0, 200); log(`✗ 모니터 끄기 실패 — ${m}`); finish({ ok: false, error: m }); }
  });
}); }
ipcMain.handle('monitor-off', () => monitorOff());
// ⌨ 모니터 끄기 단축키(로이 2026-10-02 「마우스를 꺼둬야 하니 키보드 특수키로」) — **앱이 뒤에 있어도** 눌리는 전역 단축키.
//   ScrollLock(대부분 키보드에 있고 거의 안 쓴다). 키를 누른 손의 입력이 곧바로 모니터를 다시 켜지 않도록
//   monitorOff 가 0.8초 뒤에 끈다(위 설명). 등록 실패는 로그로만 알린다(다른 프로그램이 이미 쓰는 키).
const MONITOR_HOTKEYS = ['Scrolllock'];   // ⚠ 'Pause' 는 Electron 이 받지 않는 이름(실측: 변환 오류)
function registerMonitorHotkeys() {
  if (!ED.has('monitorOff')) return [];   // 🛒 판매판엔 없는 기능(v1.0.26)
  try {
    const { globalShortcut } = require('electron');
    const got = [];
    for (const k of MONITOR_HOTKEYS) {
      let okk = false;
      try { okk = globalShortcut.register(k, () => { log(`⌨ 단축키 ${k} → 모니터 끄기`); monitorOff().then((r) => { if (r && !r.ok) log('✗ 모니터 끄기 실패 — ' + (r.error || '')); }); }); } catch (_) {}
      if (okk) got.push(k);
    }
    log(got.length ? `⌨ 모니터 끄기 단축키: ${got.join(' · ')} (앱이 뒤에 있어도 동작)` : 'ℹ 모니터 끄기 단축키를 등록하지 못했습니다(다른 프로그램이 쓰는 키일 수 있음) — 🌙 버튼을 쓰세요');
    return got;
  } catch (_) { return []; }
}
/** 긴 작업을 절전 차단으로 감싼다. 실패·예외에도 finally 로 반드시 해제. */
async function withAwake(label, fn) {
  awakeAcquire(label);
  try { return await fn(); } finally { awakeRelease(); }
}

// 버전 표시 — app.getVersion() 은 electron 시작 시점의 package.json(=이번 실행 업데이트 적용 전) 을
//   캐시해 한 박자 늦는다. 라이트 업데이터는 main.js 로드 전에 package.json 을 교체하므로,
//   파일에서 직접 읽으면 방금 적용된 최신 버전이 보인다.
// 디스크의 package.json 버전(라이트 업데이트 직후 값) — .vrew 건너뛰기 지문이 쓴다(앱 코드가 바뀌면 한 번은 다시 만든다).
function appDiskVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).version || ''; } catch { return ''; }
}
// 🔄 업데이트 확인·적용 버튼(2026-10-06 로이 「끄지 않고 버튼으로 업그레이드」) — 시작 때 하는 것과 같은 라이트 업데이터를 쓴다.
//   확인 = 매니페스트만 읽는다(파일 불변) · 적용 = 작업 중이 아닐 때만 → 파일 교체 → 앱 다시 시작(큐는 workspace.last 로 「♻ 지난 큐」).
ipcMain.handle('app-update-check', async () => {
  try {
    const LU = require('./light-updater');
    const r = require('./core/update-check').evaluate(await LU.fetchManifest(), LU.localPackage());
    return { ...r, packaged: app.isPackaged };
  } catch (e) { return { state: 'none', message: '확인 실패: ' + e.message, packaged: app.isPackaged }; }
});
ipcMain.handle('app-update-apply', async () => {
  try {
    if (!app.isPackaged) return { ok: false, reason: 'dev', message: '개발 실행(npm start)에서는 자동 업데이트를 하지 않습니다 — 설치본에서 쓰세요' };
    if (process.env.PM_LAB) return { ok: false, reason: 'lab', message: 'Priming Lab 은 업데이트를 받지 않습니다' };
    if (_awake.n > 0) return { ok: false, reason: 'busy', message: '지금 작업(음성·이미지·영상·만들기)이 진행 중입니다 — 끝난 뒤에 업데이트하세요' };
    const LU = require('./light-updater');
    const chk = require('./core/update-check').evaluate(await LU.fetchManifest(), LU.localPackage());
    if (chk.state !== 'newer') return { ok: false, reason: chk.state, message: chk.message };
    log(`🔄 업데이트 시작 — v${chk.current} → v${chk.latest}`);
    const r = await LU.applyUpdates();
    if (!r || !(r.updated > 0)) return { ok: false, reason: (r && r.reason) || 'failed', message: r && r.failed ? `파일 ${r.failed}개를 받지 못했습니다 — 잠시 뒤 다시 눌러 주세요` : '적용할 파일이 없었습니다' };
    log(`✅ 업데이트 적용 ${r.updated}개 파일 (v${r.from} → v${r.to}) — 앱을 다시 시작합니다`);
    try { writeWorkspace(); } catch (_) {}   // 큐를 「♻ 지난 큐」로 남긴다
    setTimeout(() => { try { app.relaunch(); } catch (_) {} app.exit(0); }, 700);
    return { ok: true, from: r.from, to: r.to, updated: r.updated };
  } catch (e) { return { ok: false, reason: 'error', message: '업데이트 실패: ' + e.message }; }
});
// 🌐 헤더의 앱 이름을 누르면 열리는 사이트 — 이 주소 하나만 연다(렌더러가 주소를 정하지 못하게)
ipcMain.handle('open-tube-site', () => { openLink('https://www.primingwave.com/'); return true; });
// 🌐 「링크를 열 브라우저」(v1.0.21 · ⚙ 설정 → 👤 계정) — 목록은 열 때마다 다시 찾는다(설치·프로필이 바뀔 수 있다)
function _linkBrowserState() { const s = linkSetting(); return { setting: s, choices: LinkOpener.listChoices(linkBrowsers(true)) }; }
ipcMain.handle('link-browser-get', () => _linkBrowserState());
ipcMain.handle('link-browser-set', (_e, s = {}) => { const v = LinkOpener.saveSetting(s, { file: linkSettingFile() }); log('🌐 링크를 열 브라우저 = ' + LinkOpener.LABEL[v.browser] + (v.profile ? ' · ' + v.profile : '')); return _linkBrowserState(); });
ipcMain.handle('link-browser-test', async () => openLink('https://www.youtube.com/'));
ipcMain.handle('get-app-version', () => {
  try { return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).version || app.getVersion(); }
  catch { try { return app.getVersion(); } catch { return ''; } }
});

ipcMain.handle('list-presets', () => {
  try { return P.listPresets(); } catch (e) { return []; }
});
// 모드별 기본값(음성배속·화면비 등) — 렌더러가 mode-profiles 를 단일 출처로 참조.
ipcMain.handle('get-mode-profiles', () => {
  const { MODE_PROFILES } = require('./core/mode-profiles');
  return MODE_PROFILES;
});
// 🎨 채널 화풍을 파일로 내보낸다 — 아도나이로이 대시보드(localhost:8765)가 이걸 읽어
//   패키징의 「이미지 프롬프트」 앞에 화풍을 붙여 **썸네일 프롬프트**를 만든다.
//   화풍 문자열을 두 곳(앱 · 채널 지침 config.md)에 손으로 적어 두면 어긋난다 — 실제로 어긋나 있었다.
//   그래서 **앱이 실제로 쓰는 값**을 그대로 내보낸다. 내용이 그대로면 파일을 다시 쓰지 않는다.
function exportChannelStyles() {
  try {
    const r = require('./core/channel-styles').write();
    if (!r.ok) log(`⚠ 채널 화풍 목록을 내보내지 못했습니다 — ${r.error}`);
    else if (r.changed) log(`🎨 채널 화풍 목록 내보냄 — 채널 ${r.channels}개 · rev ${r.rev} → ${r.path}`);
    return r;
  } catch (e) { log(`⚠ 채널 화풍 내보내기 오류: ${(e && e.message) || e}`); return { ok: false }; }
}
ipcMain.handle('export-channel-styles', () => exportChannelStyles());
ipcMain.handle('list-styles', () => {
  try { return require('./core/style-store').loadAll().map((s) => ({ id: s.id, name: s.name, prompt: s.prompt || '', isBuiltIn: !!s.isBuiltIn })); }
  catch (e) { return []; }
});
// ☁ 공용 스타일 동기화 — 여러 PC 가 같은 목록을 본다(참조음성 라이브러리와 같은 정책).
//   실패해도 로컬 목록을 그대로 돌려준다 — 서버가 꺼져 있어도 스타일 편집·생성이 막히지 않게.
async function syncStylesFromServer(quiet = false) {
  const SS = require('./core/style-store');
  let note = '';
  try {
    const r = await SS.pullFromServer(log);
    if (!r.ok) {
      note = r.unsupported
        ? 'OmniVoice 서버가 구버전이라 스타일 공유를 못 씁니다 — 메인 PC 의 서버를 재시작하세요(이 PC 스타일은 그대로 씁니다).'
        : `공용 스타일을 받지 못했습니다 — ${r.error} (이 PC 스타일을 그대로 씁니다)`;
      if (!quiet) log(`⚠ ${note}`);
    } else if (r.warn) {
      note = `공용 목록에 올리지 못했습니다 — ${r.warn}`;
      if (!quiet) log(`⚠ ${note}`);
    }
  } catch (e) { note = String((e && e.message) || e); if (!quiet) log(`⚠ 스타일 동기화 오류: ${note}`); }
  let styles = [];
  try { styles = SS.loadAll().map((s) => ({ id: s.id, name: s.name, prompt: s.prompt || '', isBuiltIn: !!s.isBuiltIn })); } catch {}
  return { styles, note };
}
// 이 PC 의 변경을 공용 목록으로 올린다(추가·수정·삭제·순서변경 직후). 실패는 알리기만.
async function pushStylesToServer() {
  try {
    const r = await require('./core/style-store').pushToServer(log);
    if (!r.ok && !r.unsupported) log(`⚠ 이미지 스타일을 공용 목록에 올리지 못했습니다 — ${r.error} (이 PC 에는 저장됐습니다)`);
  } catch (e) { log(`⚠ 이미지 스타일 공유 오류: ${(e && e.message) || e}`); }
}
ipcMain.handle('sync-styles', async () => syncStylesFromServer(false));
// 이미지 스타일 편집(사용자 스타일만 추가/수정/삭제/순서 — 기본 스타일은 스토어가 보호)
ipcMain.handle('add-style', async (_e, style = {}) => {
  let r = null;
  try { r = require('./core/style-store').add(style || {}); } catch (e) { return null; }
  if (r) { await pushStylesToServer(); exportChannelStyles(); }
  return r;
});
ipcMain.handle('update-style', async (_e, args = {}) => {
  let r = null;
  try { r = require('./core/style-store').update(args.id, { name: args.name, prompt: args.prompt }); } catch (e) { return null; }
  if (r) { await pushStylesToServer(); exportChannelStyles(); }
  return r;
});
ipcMain.handle('remove-style', async (_e, id) => {
  let ok = false;
  try { ok = require('./core/style-store').remove(id); } catch (e) { return false; }
  if (ok) { await pushStylesToServer(); exportChannelStyles(); }
  return ok;
});
ipcMain.handle('move-style', async (_e, args = {}) => {
  let ok = false;
  try { ok = require('./core/style-store').moveStyle(args.id, args.direction); } catch (e) { return false; }
  if (ok) { await pushStylesToServer(); exportChannelStyles(); }
  return ok;
});

// 발음사전 — 자막은 대본 그대로 두고 TTS 만 교정. entry = { source, pron, enabled }.
//   source(대본 표기)를 pron(발음 표기)로 치환해 합성(text-pronouncer.applyOmniVoiceDict). 자막엔 미반영.
ipcMain.handle('dict-list', () => {
  try { return require('./tts/omnivoice-dict-store').loadAll(); } catch (e) { return []; }
});
ipcMain.handle('dict-save', (_e, entries = []) => {
  try {
    const clean = (Array.isArray(entries) ? entries : [])
      .map((x) => ({ source: String(x.source || '').trim(), pron: String(x.pron || '').trim(), enabled: x.enabled !== false }))
      .filter((x) => x.source && x.pron);
    require('./tts/omnivoice-dict-store').saveAll(clean);
    try { require('./tts/tts-manager').getInstance().invalidateDict(); } catch {} // 메모리 캐시 즉시 갱신
    return clean;
  } catch (e) { return null; }
});
// Nano Banana 2 Lite (Gemini 이미지 API) 설정 — 모델명·비율전송
ipcMain.handle('get-gemini-image-config', () => { try { return require('./core/gemini-image').loadConfig(); } catch { return {}; } });
ipcMain.handle('set-gemini-image-config', (_e, patch) => { try { return require('./core/gemini-image').saveConfig(patch || {}); } catch (e) { return { error: String((e && e.message) || e) }; } });
// ── ComfyUI(z-image) 이미지 설정 — 로컬/클라우드 공용. 워크플로 JSON(API 포맷) 지정. ──
ipcMain.handle('get-comfy-image-config', () => { try { return require('./core/comfy-image').loadConfig(); } catch { return {}; } });
ipcMain.handle('set-comfy-image-config', (_e, patch) => { try { return require('./core/comfy-image').saveConfig(patch || {}); } catch (e) { return { error: String((e && e.message) || e) }; } });
ipcMain.handle('pick-comfy-workflow', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'ComfyUI API 워크플로', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0] }; // 목록 등록·이름·활성 지정은 렌더러가 setComfyImageConfig 로 처리
});
// ── ComfyUI 연결 실측 ── ⚙ 설정의 로컬/클라우드 각 칸에 있는 「🔌 테스트」 전용.
//   🔑 엔진의 health() 를 쓰지 않는다 — 그건 클라우드일 때 **API 키 유무만** 본다(생성 도중 일시적
//     네트워크 오류로 작업이 통째로 죽지 않게 하려는 의도). 여기선 사람이 누른 것이니 실제로 찔러 본다.
//   🔑 **저장된 설정을 바꾸지 않는다** — 엔진 인스턴스만 그 쪽 값으로 만들어(주소 정규화·/api 접두·
//     X-API-Key 를 생성 경로와 **똑같은 코드**로 얻는다) /system_stats 만 호출한다.
//     (로컬·클라우드 둘 다 200 을 주는 것을 실측 확인 — 클라우드 258바이트·약 0.4초)
async function probeComfy(kind, cfg, side) {
  const cloud = side === 'cloud';
  const base = String((cloud ? cfg.cloudBaseUrl : cfg.localBaseUrl) || cfg.baseUrl || '').trim();
  if (!base) return { ok: false, side, baseUrl: '', error: '주소가 비어 있습니다' };
  if (cloud && !cfg.apiKey) return { ok: false, side, baseUrl: base, error: 'API 키가 비어 있습니다 (Standard+ 구독)' };
  const M = kind === 'video' ? require('./core/comfy-video') : require('./core/comfy-image');
  const eng = kind === 'video' ? new M.ComfyVideo({ ...cfg, cloud, baseUrl: base }, () => {})
                               : new M.ComfyImage({ ...cfg, cloud, baseUrl: base }, () => {});
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000); // 로컬이 꺼져 있으면 즉시 실패, 켜져 있으면 수십 ms
  try {
    const r = await fetch(eng._url('/system_stats'), { headers: eng._headers(), signal: ctl.signal });
    if (!r.ok) return { ok: false, side, baseUrl: eng.baseUrl, error: `HTTP ${r.status}${(r.status === 401 || r.status === 403) ? ' — API 키·구독 확인' : ''}` };
    let ver = '';
    try { const j = await r.json(); ver = (j && j.system && (j.system.comfyui_version || j.system.cloud_version)) || ''; } catch {}
    return { ok: true, side, baseUrl: eng.baseUrl, version: ver };
  } catch (e) {
    const nm = (() => { try { return require('./core/comfy-image').netMsg(e); } catch { return String((e && e.message) || e); } })();
    return { ok: false, side, baseUrl: eng.baseUrl, error: (e && e.name === 'AbortError') ? '8초 안에 응답이 없습니다' : nm };
  } finally { clearTimeout(timer); }
}
ipcMain.handle('test-comfy-image', async (_e, args = {}) => {
  try {
    const CI = require('./core/comfy-image');
    const cfg = CI.loadConfig();
    const side = args.side || (cfg.cloud ? 'cloud' : 'local');
    // 화면에서 방금 고친 값(저장 전)도 그대로 실측할 수 있게 — 버튼 클릭과 onBlur 저장의 경합 회피.
    if (args.baseUrl) cfg[side === 'cloud' ? 'cloudBaseUrl' : 'localBaseUrl'] = String(args.baseUrl);
    if (args.apiKey) cfg.apiKey = String(args.apiKey);   // 인자 없으면 지금 쓰는 쪽
    const r = await probeComfy('image', cfg, side);
    log(`${r.ok ? '✓' : '✗'} ComfyUI 이미지 ${side === 'cloud' ? '클라우드' : '로컬'} 연결 ${r.ok ? 'OK' : '실패'} (${r.baseUrl})${r.ok ? (r.version ? ' · ' + r.version : '') : ' — ' + r.error}`);
    return r;
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});
// ComfyUI 비디오(i2v) 설정 — LTX2.5/2.3 등 워크플로 (이미지 comfy 와 별개 config)
ipcMain.handle('get-comfy-video-config', () => { try { return require('./core/comfy-video').loadConfig(); } catch { return {}; } });
ipcMain.handle('set-comfy-video-config', (_e, patch) => { try { return require('./core/comfy-video').saveConfig(patch || {}); } catch (e) { return { error: String((e && e.message) || e) }; } });
// 영상 업스케일 방식 — auto/ai/fast/off. GPU 없는 PC 가 Real-ESRGAN 에 수십 분 갇히는 것을 피한다(2026-08-26).
// 폴백 브라우저(번들 Chromium) 설치 — 터미널에서 npx 로 돌리면 엉뚱한 버전이 깔린다(앱 playwright 와 revision 불일치).
ipcMain.handle('install-browser', async () => {
  try { return await require('./core/chrome-profile').installBundledChromium(log); }
  catch (e) { return { ok: false, message: String((e && e.message) || e) }; }
});
ipcMain.handle('get-upscale-config', () => { try { return require('./core/upscale-config').load(); } catch { return {}; } });
ipcMain.handle('set-upscale-config', (_e, patch) => { try { return require('./core/upscale-config').save(patch || {}); } catch (e) { return { error: String((e && e.message) || e) }; } });
ipcMain.handle('pick-comfy-video-workflow', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'ComfyUI API 워크플로', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0] };
});
ipcMain.handle('test-comfy-video', async (_e, args = {}) => {
  try {
    const CV = require('./core/comfy-video');
    const cfg = CV.loadConfig();
    const side = args.side || (cfg.cloud ? 'cloud' : 'local');
    // 화면에서 방금 고친 값(저장 전)도 그대로 실측할 수 있게 — 버튼 클릭과 onBlur 저장의 경합 회피.
    if (args.baseUrl) cfg[side === 'cloud' ? 'cloudBaseUrl' : 'localBaseUrl'] = String(args.baseUrl);
    if (args.apiKey) cfg.apiKey = String(args.apiKey);
    const r = await probeComfy('video', cfg, side);
    log(`${r.ok ? '✓' : '✗'} ComfyUI 비디오 ${side === 'cloud' ? '클라우드' : '로컬'} 연결 ${r.ok ? 'OK' : '실패'} (${r.baseUrl})${r.ok ? (r.version ? ' · ' + r.version : '') : ' — ' + r.error}`);
    return r;
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

// 🌙 나노바나나 2.1 배치는 이미지 도구 항목(imgEngine 'gemini-batch')이다 — 제출·대기·회수는 runGeminiBatchImages 한 곳(옛 배치 단추·IPC 는 2026-10-08 에 없앴다).

// 화면 내 검색(Ctrl+F) — 렌더된 텍스트 찾기/이동. text 빈값=검색 종료.
ipcMain.handle('find-in-page', (_e, args = {}) => {
  if (!win) return;
  const text = String(args.text || '');
  if (!text) { try { win.webContents.stopFindInPage('clearSelection'); } catch {} return; }
  try { win.webContents.findInPage(text, { forward: args.forward !== false, findNext: !!args.findNext, matchCase: false }); } catch {}
});
ipcMain.handle('find-stop', () => { try { if (win) win.webContents.stopFindInPage('clearSelection'); } catch {} });
// ── STT (음성·영상 → 텍스트) — OmniVoice Whisper. 원본과 같은 폴더에 같은 이름 .txt 생성. ──
//   동영상은 ffmpeg 로 오디오 추출 후 전사. 긴 파일은 asr-client 가 청크 분할. ■ 중단(S.abort)으로 멈춤.
// ⚠ **변환 여부를 정하는 목록이 아니다** — 로그 문구를 「동영상 추출」/「mp3 변환」으로
//   가르는 용도뿐이다. 무엇을 변환할지는 asr.needsAudioConvert 하나가 정한다.
//   (2026-09-03: 이 집합으로 변환을 판정하다 m4a·aac·ogg·wma 가 그대로 올라가 전부 HTTP 500)
const STT_VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.ts', '.mpg', '.mpeg', '.wmv']);
/**
 * 파일 하나를 전사해 같은 이름 `.txt` 로 저장한다.
 * 🔑 **「🎧 STT」 버튼과 「🔗 URL」 경로가 이 함수를 함께 쓴다** — 「변환 → 전사 → 저장」을 두 벌로 두면
 *    한쪽만 고쳐져 조용히 갈라진다(v0.3.92 가 변환 게이트를 `transcribeLong` 한 곳에 모은 것과 같은 이유).
 */
/**
 * 전사 .txt 본문 조립 — 🔑 **1줄 주소 · 2줄 제목 · 3줄 빈 줄 · 4줄부터 내용**(로이 확정 규약 2026-09-15).
 * ⚠ **자막 경로와 STT 경로가 이 함수 하나를 쓴다.** 두 벌로 두면 한쪽만 고쳐져 파일 형식이 조용히 갈린다
 *   (v0.3.92 가 m4a 변환 게이트를 한 문으로 모은 것과 같은 이유).
 * 머리말이 없으면(🎧 STT 버튼처럼 주소가 없는 경우) 예전처럼 내용만 쓴다.
 */
function txtWithHead(text, head) {
  const body = String(text || '').trim();
  if (!head || !head.url) return body + '\n';
  const title = String(head.title || '').replace(/[\r\n]+/g, ' ').trim();
  return `${String(head.url).trim()}\n${title}\n\n${body}\n`;
}

// 📥 받기·전사(대본다운·STT)는 **자기 중단 플래그**를 쓴다(v0.5.104) — 제작(S.abort)과 공유하면 받기를 시작할 때 제작의 중단 요청이 풀리고,
//   받기 패널의 ⏹ 가 돌고 있는 제작까지 멈췄다. 헤더 ■ 중단은 제작만 멈추고(제작이 없을 때만 받기도), 받기 패널 ⏹ 는 받기만 멈춘다.
let _dlAbort = false, _dlActive = 0;
let _lastDlRetry = { jobs: [], outDir: '' };   // 🔁 지난 URL 받기의 실패·남은 영상(「실패한 영상만 다시」 · v0.9.117)
async function transcribeToTxt(file, opts = {}) {
  const media = require('./core/media-utils');
  const asr = require('./tts/asr-client');
  const ext = path.extname(file).toLowerCase();
  const outTxt = opts.outTxt || path.join(path.dirname(file), path.basename(file, path.extname(file)) + '.txt');
  let audioPath = file;
  let tmpAudio = null;
  const stage = (o) => { if (opts.onStage) { try { opts.onStage(o); } catch {} } };   // 📊 진행 패널(stt-progress)이 단계를 안다
  let beat = null;
  try {
    // 서버(soundfile)가 직접 읽는 포맷이 아니면 무엇이든 mp3 로 바꿔서 올린다.
    if (asr.needsAudioConvert(file)) {
      stage({ stage: 'convert' });
      tmpAudio = path.join(os.tmpdir(), `pf-stt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`);
      log(STT_VIDEO_EXT.has(ext)
        ? '  ↳ 동영상에서 오디오 추출 중…'
        : `  ↳ mp3 로 변환 중… (서버가 ${ext || '이 형식'} 을 직접 읽지 못합니다)`);
      await media.extractAudioMp3(file, tmpAudio);
      audioPath = tmpAudio;
    }
    // 🎮 전사는 이 PC 의 GPU(Whisper, TTS 와 같은 서버)를 쓴다 — 제작(음성 변환)이 도는 중이면 그 단계가 끝난 뒤 차례로(레인 localGpu).
    //   겹치면 TTS 문장이 서버 대기 때문에 시간초과로 빠질 수 있다. 받기(다운로드)는 그대로 계속되고 전사만 줄을 선다.
    stage({ stage: 'queue' });
    const text = await _runOnLanes(['localGpu'], 'STT 전사', () => asr.transcribeLong(audioPath, {
      abortSignal: () => _dlAbort,
      onProgress: (p) => {
        if (p && p.total > 1) log(`  … 전사 ${p.done}/${p.total} 청크`);
        if (p) {
          stage({ stage: 'transcribe', chunk: p.done, chunks: p.total, durationSec: p.durationSec || 0 });
          // 💓 서버는 한 덩어리(최대 15분 분량)를 끝낼 때까지 응답이 없다 — 살아 있다는 표시로 30초마다 로그
          if (beat) clearInterval(beat);
          const t0 = Date.now();
          beat = setInterval(() => log(`  … 전사 진행 중 — 이 구간 ${Math.round((Date.now() - t0) / 1000)}초째 (${p.done + 1}/${p.total} 청크 · 서버가 처리 중이라 중간 % 는 없습니다)`), 30000);
          if (beat.unref) beat.unref();
        }
        if (opts.onChunk && p) { try { opts.onChunk(p); } catch {} }
      },
    }));
    if (beat) { clearInterval(beat); beat = null; }
    stage({ stage: 'save' });
    fs.writeFileSync(outTxt, txtWithHead(text, opts.head), 'utf8');
    log(`✓ 저장: ${path.basename(outTxt)} (${String(text || '').length}자)`);
    return { ok: true, txt: outTxt, chars: String(text || '').length };
  } finally {
    if (beat) clearInterval(beat);
    if (tmpAudio) { try { fs.rmSync(tmpAudio, { force: true }); } catch {} }
  }
}

/** Whisper 서버 상태를 미리 알린다(막지는 않는다 — 콜드스타트면 그냥 오래 걸릴 뿐이다). */
async function warnAsrIfDown() {
  try {
    const asr = require('./tts/asr-client');
    const st = await asr.checkAsrStatus();
    if (!st.reachable) log('⚠ OmniVoice(STT) 백엔드 연결 안 됨 — Whisper 서버가 켜져 있는지 확인하세요. 그래도 시도합니다.');
    else if (!st.loaded) log('ℹ Whisper 모델 미로드 — 첫 파일은 모델 로딩으로 5분+ 걸릴 수 있습니다.');
    return { reachable: !!st.reachable, loaded: !!st.loaded };
  } catch { return null; }
}

// 📥 다운로드 · STT 창 「📂 내 파일」(v0.9.17) — 파일을 한 번만 고르고 mp3 추출·STT 에 같은 목록을 넘긴다(args.files).
//   목록이 없으면 예전처럼 그 자리에서 고른다.
const MEDIA_EXTS = ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'wma', 'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'ts', 'mpg', 'mpeg', 'wmv'];
ipcMain.handle('pick-media-files', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '음성·영상 파일 선택 (여러 개 가능)',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '음성·영상', extensions: MEDIA_EXTS }, { name: '모든 파일', extensions: ['*'] }],
  });
  return (r.canceled || !r.filePaths) ? [] : r.filePaths;
});
ipcMain.handle('stt-transcribe', async (_e, args = {}) => {
  const r = Array.isArray(args.files) && args.files.length ? { canceled: false, filePaths: args.files } : await dialog.showOpenDialog(win, {
    title: 'STT 할 음성·영상 파일 선택 (여러 개 가능)',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '음성·영상', extensions: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'wma', 'mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'ts', 'mpg', 'mpeg', 'wmv'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };

  _dlAbort = false;
  const asrSt = await warnAsrIfDown();

  // 📊 진행 패널('stt-progress' · v0.7.64 · 로이 「전사 진행과정을 눈으로」) — 파일 n/N · 단계(mp3 변환 → GPU 대기 → 전사 청크 → 저장) · 경과 시간.
  //   서버는 한 덩어리(최대 15분 분량)가 끝나야 응답하므로 덩어리 안의 % 는 알 수 없다 — 청크 수·경과·평균으로 어림만 한다.
  const prog = { phase: 'running', startedAt: Date.now(), total: r.filePaths.length, done: 0, fail: 0, modelLoaded: asrSt ? asrSt.loaded : null,
    cur: null, fails: [], names: r.filePaths.map((f) => path.basename(f)) };
  let _pt = 0, _ptm = null;
  const sendProg = (now) => {
    const fire = () => { _ptm = null; _pt = Date.now(); try { if (win && !win.isDestroyed()) win.webContents.send('stt-progress', JSON.parse(JSON.stringify(prog))); } catch {} };
    if (now) { if (_ptm) { clearTimeout(_ptm); _ptm = null; } fire(); return; }
    if (!_ptm) _ptm = setTimeout(fire, Math.max(0, 250 - (Date.now() - _pt)));
  };
  sendProg(true);

  const results = [];
  for (let i = 0; i < r.filePaths.length; i++) {
    const file = r.filePaths[i];
    if (_dlAbort) { log('⏹ STT 중단됨'); break; }
    log(`🎧 STT 시작: ${path.basename(file)}`);
    prog.cur = { idx: i + 1, name: path.basename(file), stage: 'prepare', startedAt: Date.now(), stageAt: Date.now(), chunk: 0, chunks: 0, durationSec: 0, chunkAt: Date.now() };
    sendProg(true);
    try {
      const t = await transcribeToTxt(file, { onStage: (o) => {
        const c = prog.cur; if (!c) return;
        if (o.stage !== c.stage) c.stageAt = Date.now();
        if (o.stage === 'transcribe' && o.chunk !== c.chunk) c.chunkAt = Date.now();
        Object.assign(c, o); sendProg(o.stage !== 'transcribe');
      } });
      results.push({ file, txt: t.txt, ok: true }); prog.done++;
    } catch (e) {
      log(`✗ STT 실패 (${path.basename(file)}): ${e.message}`);
      results.push({ file, ok: false, error: e.message }); prog.fail++;
      prog.fails.push({ name: path.basename(file), error: String(e.message || '').slice(0, 160) });
    }
    sendProg(true);
  }
  const okN = results.filter((x) => x.ok).length;
  log(`🎧 STT 완료: 성공 ${okN}/${results.length}`);
  prog.cur = null; prog.phase = _dlAbort ? 'aborted' : 'done'; prog.okN = okN; prog.endedAt = Date.now(); sendProg(true);
  return { ok: true, results };
});

// ── 🔗 URL 다운로드 → STT ───────────────────────────────
ipcMain.handle('ytdlp-status', async () => {
  const MD = require('./core/media-download');
  try {
    const f = await MD.findYtDlp();
    return f ? { ok: true, found: true, version: f.version, ageDays: f.ageDays, stale: f.stale, kind: f.kind }
             : { ok: true, found: false };
  } catch (e) { return { ok: false, error: e.message }; }
});

// 📋 대본다운 「링크 붙여넣기」 — 클립보드 글을 main 에서 읽는다(렌더러 navigator.clipboard 는 포커스·권한에 따라 조용히 실패).
ipcMain.handle('clipboard-read-text', () => {
  try { return require('electron').clipboard.readText() || ''; } catch { return ''; }
});

ipcMain.handle('copy-subtitles', async (_e, args = {}) => {
  if (_dlActive > 0) return { ok: false, error: '진행 중인 다운로드가 끝난 뒤 복사하세요' };
  _dlActive++;
  try {
    return await withAwake('자막 복사', async () => {
      const result = await require('./core/media-download').fetchSubtitleText(String(args.url || ''), {
        subtitleLanguage: args.subtitleLanguage || 'original', subtitleTrack: args.subtitleTrack || 'any', onLog: log,
        referer: args.referer || '',
      });
      require('electron').clipboard.writeText(result.text);
      return { ok: true, title: result.title, chars: result.text.length };
    });
  } catch (e) {
    log(`✗ 자막 복사 실패: ${e.message}`);
    return { ok: false, error: e.message };
  } finally { _dlActive--; }
});

/**
 * 🔎 글 속 영상 찾기(v1.0.71 · 로이 2026-12-06 「카페 주소밖에 없다」) — 카페·블로그 글을 창으로 열고(로그인은 사람이 그 창에서),
 *    프레임 주소에서 영상 주소를 찾으면 창을 닫고 돌려준다. 고르기는 `core/embed-find` 한 곳.
 * 🔒 전용 저장 공간 `persist:dl-embed`(앱·다른 창과 쿠키를 섞지 않는다 · 로그인은 다음에도 남는다) · 권한 요청·다운로드 거절 ·
 *    페이지 안에서 스크립트를 돌리지 않는다(프레임 주소만 읽는다) · 비밀번호는 앱이 보지 않는다.
 */
let _embedWin = null;
ipcMain.handle('dl-find-embed', async (_e, args = {}) => {
  const EF = require('./core/embed-find');
  let page = '';
  try { page = EF.pageUrlOf(args.url); } catch (e) { return { ok: false, error: e.message }; }
  if (_embedWin && !_embedWin.isDestroyed()) { _embedWin.focus(); return { ok: false, error: '영상 찾기 창이 이미 열려 있습니다' }; }
  const { session } = require('electron');
  const ses = session.fromPartition('persist:dl-embed');
  if (!ses.__pmEmbedInit) {
    ses.__pmEmbedInit = true;
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    ses.on('will-download', (ev) => ev.preventDefault());
    // 앱 이름·Electron 꼬리표만 뗀다(일부 사이트가 「지원하지 않는 브라우저」로 막는다)
    try { ses.setUserAgent(ses.getUserAgent().replace(/\s(?:Electron|priming)\/\S+/gi, '')); } catch (_) {}
  }
  // 🧪 E2E 만 — 127.0.0.1 가짜 플레이어 무늬(진짜 카페·비메오에 접속하지 않게)
  const extra = process.env.PM_UI_SMOKE && global.__embedFindExtra instanceof RegExp ? global.__embedFindExtra : null;
  const TITLE = '🔎 영상 찾기 — 로그인이 필요하면 이 창에서 로그인하세요 · 영상을 찾으면 창이 저절로 닫힙니다';
  const w = new BrowserWindow({
    width: 1100, height: 820, parent: win || undefined, title: TITLE, autoHideMenuBar: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  _embedWin = w;
  w.on('page-title-updated', (ev) => ev.preventDefault());
  w.webContents.setWindowOpenHandler(({ url }) => (/^https?:/i.test(url)
    ? { action: 'allow', overrideBrowserWindowOptions: { parent: w, autoHideMenuBar: true } }   // 로그인 팝업 등 — 같은 저장 공간
    : { action: 'deny' }));
  log('🔎 글 속 영상 찾기 창을 열었습니다 — 로그인이 필요하면 그 창에서 하세요');
  return await new Promise((resolve) => {
    let done = false, found = [], foundScans = 0;
    const finish = (r) => {
      if (done) return;
      done = true; clearInterval(timer); clearTimeout(limit);
      _embedWin = null;
      try { if (!w.isDestroyed()) w.destroy(); } catch (_) {}
      resolve(r);
    };
    const scan = () => {
      if (done || w.isDestroyed()) return;
      let urls = [];
      try { urls = w.webContents.mainFrame.framesInSubtree.map((f) => f.url); } catch (_) {}
      const now = EF.pickEmbeds(urls, extra);
      if (!now.length) return;
      found = [...new Set([...found, ...now])];
      // 한 번 더 둘러본다 — 늦게 뜨는 두 번째 영상도 함께 담는다
      if (++foundScans < 2) return;
      log(`🔎 글 속 영상 ${found.length}개를 찾았습니다`);
      finish({ ok: true, urls: found, referer: page });
    };
    const timer = setInterval(scan, 1500);
    const limit = setTimeout(() => finish({ ok: false, error: '10분 안에 영상을 찾지 못했습니다 — 글에 영상이 있는지, 로그인했는지 확인하세요(영상을 한 번 재생하면 찾기 쉽습니다)' }), 10 * 60 * 1000);
    w.on('closed', () => finish(found.length ? { ok: true, urls: found, referer: page } : { ok: false, canceled: true }));
    w.loadURL(page).catch(() => {});   // 로그인 화면으로 넘어가는 등 실패처럼 보여도 창은 그대로 둔다
  });
});

ipcMain.handle('ytdlp-update', async (_e, args = {}) => {
  if (_dlActive > 0) return { ok: false, error: '다운로드가 끝난 뒤 업데이트하세요' };
  const MD = require('./core/media-download');
  try {
    const t = await MD.downloadYtDlp({ onLog: log, channel: args.channel === 'nightly' ? 'nightly' : 'stable' });
    return { ok: true, version: t.version };
  } catch (e) { log(`✗ yt-dlp 업데이트 실패: ${e.message}`); return { ok: false, error: e.message }; }
});

/**
 * 주소(유튜브·비메오·틱톡·인스타 …)에서 받아 바로 전사한다.
 * 🔑 **자막이 있으면 STT 를 건너뛴다**(로이 확정) — 유튜브 자동자막은 그대로 쓸 수 있어 GPU 를 0초 쓴다.
 *    자막이 없는 영상만 Whisper 로 돌린다. `forceStt` 면 자막이 있어도 전사한다.
 */
ipcMain.handle('stt-from-url', async (_e, args = {}) => {
  const MD = require('./core/media-download');
  const media = require('./core/media-utils');
  // 🔁 「실패한 영상만 다시」(v0.9.117 · 4K Video Downloader 의 Retry Download) — 지난 실행이 main 에 남긴 항목 그대로(폴더·[ID] 이름 유지)
  //   ⚠ 화면에서 폴더 경로를 받지 않는다 — main 이 기억한 것만 쓴다
  if (args.retryLast && _dlActive > 0) return { ok: false, error: '받기가 끝난 뒤 다시 받으세요' };
  const retryJobs = args.retryLast ? _lastDlRetry.jobs.slice() : [];
  if (args.retryLast && !retryJobs.length) return { ok: false, error: '다시 받을 실패 영상이 없습니다' };
  const urls = retryJobs.length ? retryJobs.map((j) => j.url) : (args.urls || []).map((u) => String(u || '').trim()).filter(Boolean);
  if (!urls.length) return { ok: false, error: '주소가 없습니다' };

  const mode = ['audio', 'video', 'both', 'subtitles'].includes(args.mode) ? args.mode : 'audio';
  const forceStt = !!args.forceStt;
  const doStt = mode !== 'subtitles' && args.stt !== false;
  const saveSubs = mode === 'subtitles' || !!args.saveSubs;
  const channelMode = !retryJobs.length && (!!args.channel || !!args.playlist);
  // 🌐 「영상이 있던 페이지」(카페 안 비메오 등 · v1.0.70) — 값 다듬기는 MD.normalizeReferer 한 곳 · 「실패한 영상만 다시」는 항목에 실린 값을 쓴다
  let referer = '';
  try { referer = channelMode ? '' : MD.normalizeReferer(args.referer); } catch (e) { return { ok: false, error: e.message }; }

  // 저장 폴더 — ⚙ 설정 → 📁 폴더 「URL 받기」(모든 채널 공통 · 2026-10-14), 없으면 **윈도우 「다운로드」 폴더**,
  //   그마저 못 찾을 때만 그 자리에서 고르게 한다. (옛 채널별 downloadFolder 는 읽지 않는다)
  let outDir = args.outDir || (retryJobs.length && _lastDlRetry.outDir) || appFolder('download');
  if (!outDir) {
    const pick = await dialog.showOpenDialog(win, {
      title: '받은 파일을 저장할 폴더 선택 (채널편집 → 📁 폴더 에 지정해 두면 다음부터 안 묻습니다)',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (pick.canceled || !pick.filePaths?.length) return { ok: false, canceled: true };
    outDir = pick.filePaths[0];
  }
  try { fs.mkdirSync(outDir, { recursive: true }); }
  catch (e) { return { ok: false, error: `저장 폴더를 만들 수 없습니다 — ${outDir} (${e.message})` }; }

  _dlAbort = false;
  const results = [];

  // 📊 진행 상황 패널(2026-09-23 로이 「진행과정을 전혀 알 수 없네」) — 로그만으로는 받기·전사가
  //   섞여 찍혀 지금 무엇이 몇 번째인지 알 수 없다. 상태를 한 객체로 모아 화면에 보낸다.
  //   ⚠ 1% 마다 보내면 IPC 가 넘치므로 250ms 로 묶는다(단계가 바뀌는 순간은 즉시).
  const prog = {
    phase: 'prepare', total: 0, startedAt: Date.now(), outDir,
    dl: { done: 0, idx: 0, title: '', pct: 0, stage: '' },
    stt: { done: 0, pending: 0, cur: null },
    sub: 0, skip: 0, fail: 0, fails: [], retry: [], doStt, savedSubs: 0, subtitleMissing: 0,
  };
  let _progT = 0, _progTimer = null;
  const sendProg = (now) => {
    const fire = () => {
      _progTimer = null; _progT = Date.now();
      try { win.webContents.send('urldl-progress', JSON.parse(JSON.stringify(prog))); } catch {}
    };
    if (now) { if (_progTimer) { clearTimeout(_progTimer); _progTimer = null; } fire(); return; }
    if (_progTimer) return;
    _progTimer = setTimeout(fire, Math.max(0, 250 - (Date.now() - _progT)));
  };
  const noteFail = (idx, title, error, job) => {
    prog.fail++; prog.fails.push({ idx, title: title || '', error: String(error || '').slice(0, 400) });
    if (prog.fails.length > 30) prog.fails.shift();
    // 🔁 다시 받을 항목은 잘라내지 않고 모두 기억한다(화면 목록은 30줄만 보여도)
    if (job && job.url) prog.retry.push({ url: job.url, id: job.id || '', title: title || job.title || '', outDir: job.outDir || '', idName: !!job.idName, referer: job.referer || '' });
  };
  sendProg(true);

  _dlActive++;
  try { return await withAwake('URL 다운로드·STT', async () => {
    let tool;
    try {
      tool = await MD.ensureYtDlp({ onLog: log });
      log(`🔗 yt-dlp ${tool.version} · 저장 ${outDir}`);
    } catch (e) {
      log(`✗ ${e.message}`);
      prog.phase = 'done'; prog.okN = 0; prog.endedAt = Date.now(); noteFail(0, '', e.message); sendProg(true);
      return { ok: false, error: e.message };
    }
    let ffDir = '';
    try { const fp = media.getFfmpegPath && media.getFfmpegPath(); if (fp) ffDir = path.dirname(fp); } catch {}

    // 채널 모드만 목록을 펼친다. 평소 URL은 계속 단일 영상으로 고정돼 재생목록 폭주가 없다.
    const jobs = [];
    prog.phase = channelMode ? 'listing' : 'prepare'; sendProg(true);
    if (channelMode) {
      for (const channelUrl of urls) {
        if (_dlAbort) break;
        try {
          log(`📺 채널 영상 목록 확인: ${channelUrl}`);
          const channel = await MD.listChannelVideos(channelUrl, { tool, playlist: !!args.playlist, abortSignal: () => _dlAbort, onLog: log });
          const channelDir = path.join(outDir, MD.safeFolderName(channel.title));
          log(`  ✓ 「${channel.title}」 일반 영상 ${channel.entries.length}개 · 저장 ${channelDir}`);
          for (const entry of channel.entries) jobs.push({ ...entry, channelTitle: channel.title, outDir: channelDir, idName: true });
        } catch (e) {
          log(`  ✗ 채널 목록 실패: ${e.message}`);
          results.push({ url: channelUrl, ok: false, error: e.message });
        }
      }
      // ⛔ 「N편 받기 / 취소」 확인 팝업은 없앴다(v0.9.118 · 로이 2026-10-24) — 편수는 로그로 알리고 바로 시작한다 · 멈추려면 📥 창·진행 패널의 ⏹ 중단
      if (jobs.length && !_dlAbort) {
        const names = [...new Set(jobs.map((j) => j.channelTitle))].join(' · ');
        log(`📺 「${names}」 일반 영상 ${jobs.length}편을 받${doStt ? '아 전사합니다' : '습니다(전사 안 함)'} — 이미 끝난 영상은 건너뜁니다`);
      }
    } else if (retryJobs.length) {
      for (const j of retryJobs) jobs.push({ ...j, outDir: j.outDir || outDir });
      log(`🔁 실패한 영상 ${jobs.length}편만 다시 받습니다`);
    } else {
      for (const url of urls) jobs.push({ url, id: '', title: '', outDir, referer });
    }
    if (!jobs.length) {
      if (!results.length) results.push({ url: urls[0], ok: false, error: '채널에 받을 일반 영상이 없습니다' });
      prog.phase = 'done'; prog.okN = 0; prog.endedAt = Date.now();
      noteFail(0, '', results[0].error); sendProg(true);
      return { ok: true, results, outDir };
    }
    if (doStt) await warnAsrIfDown();
    prog.total = jobs.length; prog.phase = 'running'; sendProg(true);

    // ⚡ 받기와 전사를 겹친다(2026-09-23 로이) — 예전엔 「받기 → 전사 → 다음 받기」 순차라
    //   전사하는 동안 네트워크가, 받는 동안 GPU 가 놀았다. 이제 받기는 쉬지 않고 이어 가고,
    //   STT 가 필요한 영상은 **전사 줄(한 번에 하나)** 에 세워 받는 동안 앞 영상을 전사한다.
    //   ⚠ 전사는 동시에 하나만 — ASR 서버(같은 GPU)에 여러 개를 한꺼번에 밀어 넣지 않는다.
    //   결과 순서는 영상 순서 그대로(slots[i]).
    const slots = new Array(jobs.length).fill(null);
    let sttChain = Promise.resolve();
    let sttPending = 0;
    const enqueueStt = (i, t) => {
      sttPending++;
      prog.stt.pending = sttPending; sendProg();
      sttChain = sttChain.then(async () => {
        try {
          if (_dlAbort) { slots[i] = { url: t.done.url, ok: false, error: '중단됨' }; return; }
          log(`  🎧 ${t.label} STT 시작: ${path.basename(t.mediaFile)}${sttPending > 1 ? ` (전사 대기 ${sttPending - 1}건)` : ''}`);
          prog.stt.cur = { idx: i + 1, title: t.done.title || '', chunk: 0, chunks: 0, startedAt: Date.now() };
          prog.stt.pending = sttPending - 1; sendProg(true);
          const mediaFile = t.mediaFile, outTxt = t.outTxt, head = t.head;
          await transcribeToTxt(mediaFile, { outTxt, head, onChunk: (p) => {
            if (prog.stt.cur) { prog.stt.cur.chunk = p.done; prog.stt.cur.chunks = p.total; sendProg(); }
          } });
          slots[i] = { ...t.done, txt: outTxt, from: 'stt' };
          prog.stt.done++;
        } catch (e) {
          log(`  ✗ ${t.label} 전사 실패: ${e.message}`);
          slots[i] = { url: t.done.url, ok: false, error: e.message };
          noteFail(i + 1, t.done.title, '전사 실패: ' + e.message, jobs[i]);
        } finally {
          sttPending--;
          prog.stt.cur = null; prog.stt.pending = sttPending; sendProg(true);
        }
      });
    };

    // 🐢 여러 편(채널·재생목록·주소 여러 줄)은 유튜브에 몰아치지 않는다(v0.9.116 · 2026-10-24 48편째에 429)
    //   ① 이미 전사한 영상은 유튜브에 묻지 않고 건너뛴다 ② 정보 확인 결과로 받는다(같은 영상 두 번 묻지 않음)
    //   ③ 요청·영상 사이 쉼 ④ 그래도 막히면 실패로 넘기지 않고 쉬었다 같은 영상부터 — 계속 막히면 멈춘다
    const paced = jobs.length > 1;
    const BLOCK_PAUSE_MIN = [3, 10, 20];
    let blockedRun = 0, touched = false;
    // 🧪 E2E 만 대기를 줄인다(PM_UI_SMOKE + global.__dlWaitScale = 1초당 ms · 0 = 바로)
    const waitScale = process.env.PM_UI_SMOKE && global.__dlWaitScale != null ? global.__dlWaitScale : null;
    const dlSleep = async (ms) => { if (waitScale != null) ms = ms * waitScale / 1000; const end = Date.now() + ms; while (Date.now() < end && !_dlAbort) await new Promise((res) => setTimeout(res, Math.min(500, end - Date.now()))); };
    for (let i = 0; i < jobs.length; i++) {
      if (_dlAbort) { log('⏹ 중단됨 — 새로 받지 않습니다'); break; }
      const job = jobs[i];
      const url = job.url;
      const itemOutDir = job.outDir || outDir;
      const tag = `[${i + 1}/${jobs.length}]`;
      // ↷ 받기 전 검사(pre-check) — 이미 끝난 영상은 유튜브에 묻지 않는다. 전사 = `[id].txt` · 받기만 = 그 형식의 `[id].<확장자>`
      const doneMark = job.idName && job.id && !saveSubs
        ? (doStt ? ['.txt'] : mode === 'audio' ? ['.' + (args.audioFormat === 'm4a' ? 'm4a' : 'mp3')] : mode === 'video' ? ['.mp4', '.mkv', '.webm'] : null)
        : null;
      if (doneMark) {
        let doneFile = null;
        try { doneFile = fs.readdirSync(itemOutDir).find((f) => doneMark.some((ext) => f.endsWith(`[${job.id}]${ext}`))); } catch (_) {}
        if (doneFile) {
          log(`  ↷ ${tag} 이미 완료됨: ${doneFile}`);
          prog.skip++; prog.dl.done++; sendProg();
          const full = path.join(itemOutDir, doneFile);
          slots[i] = doStt ? { url, ok: true, title: job.title || '', txt: full, from: 'existing', subtitles: [] }
            : { url, ok: true, title: job.title || '', audio: mode === 'audio' ? full : null, video: mode === 'video' ? full : null, from: 'existing', subtitles: [] };
          continue;
        }
      }
      if (paced && touched) await dlSleep(3000 + Math.random() * 4000);
      if (_dlAbort) { log('⏹ 중단됨 — 새로 받지 않습니다'); break; }
      touched = true;
      log(`🔗 ${tag} 받기: ${job.title || url}`);
      prog.dl = { done: prog.dl.done, idx: i + 1, title: job.title || url, pct: 0, stage: 'probe' }; sendProg(true);
      const infoJsonFile = path.join(os.tmpdir(), `priming-info-${process.pid}-${i}.json`);
      try {
        // 🔑 비메오는 `vimeo.com/<번호>` 가 로그인을 요구한다 → 플레이어 주소로 한 번 더 시도한다.
        //    받을 때도 **성공한 그 주소**를 써야 한다(probe 만 바꾸면 다운로드가 또 막힌다).
        const pr0 = await MD.probeSmart(url, { tool, abortSignal: () => _dlAbort, onLog: log, infoJsonFile, paced, _waitScale: waitScale, referer: job.referer || '' });
        const info = pr0.info;
        const dlUrl = pr0.url;
        const mmss = `${Math.floor(info.duration / 60)}분 ${Math.round(info.duration % 60)}초`;
        log(`  「${info.title}」 · ${mmss}${info.channel ? ` · ${info.channel}` : ''}`);
        prog.dl.title = info.title; prog.dl.stage = 'download'; sendProg(true);

        // .txt 머리말에는 **사용자가 붙여넣은 원래 주소**를 쓴다(나중에 다시 열어볼 주소는 그쪽이다).
        const head = { url, title: info.title };
        const wantSubs = saveSubs || (doStt && !forceStt);
        const r = await MD.download(dlUrl, {
          tool, mode, subs: wantSubs, outDir: itemOutDir, language: info.language,
          audioFormat: args.audioFormat, quality: args.quality, subtitleTrack: args.subtitleTrack,
          subtitleLanguage: saveSubs ? MD.selectSubtitleLanguage(info, args.subtitleLanguage, args.subtitleTrack) : 'original', requireSubs: mode === 'subtitles',
          filenameWithId: !!job.idName, mediaId: job.idName ? (job.id || info.id) : '',  // ⚠ 단일 URL 은 파일명에 [ID] 가 없다 — ID 로 찾으면 받은 파일을 못 찾는다
          ffmpegDir: ffDir, abortSignal: () => _dlAbort, onLog: log, infoJsonFile, paced, _waitScale: waitScale, referer: job.referer || '',
          onProgress: (p) => { prog.dl.pct = p.pct; prog.dl.stage = p.stage; sendProg(); },
        });
        blockedRun = 0;
        prog.dl.done++; prog.dl.pct = 100; prog.dl.stage = 'done'; sendProg(true);

        const mediaFile = r.audio || r.video;
        const base = mediaFile
          ? path.join(path.dirname(mediaFile), path.basename(mediaFile, path.extname(mediaFile)))
          : path.join(itemOutDir, info.title.replace(/[\\/:*?"<>|]/g, '_'));
        const outTxt = base + '.txt';

        let txtFrom = null;
        if (job.idName && r.reused && fs.existsSync(outTxt)) {
          log(`  ↷ 이미 완료됨: ${path.basename(outTxt)}`);
          txtFrom = 'existing';
          prog.skip++;
        }
        if (!txtFrom && doStt && r.sub && !forceStt) {
          // 자막이 있다 → 그대로 텍스트로. GPU 를 쓰지 않는다.
          const text = MD.subtitleFileToText(r.sub);
          if (text.length >= 20) {          // 너무 짧으면 자막이 사실상 비어 있는 것 → STT 로 넘긴다
            fs.writeFileSync(outTxt, txtWithHead(text, head), 'utf8');
            log(`  📝 자막에서 추출: ${path.basename(outTxt)} (${text.length}자 · STT 생략)`);
            txtFrom = 'subtitle';
            prog.sub++;
          } else {
            log('  ⓘ 자막이 비어 있어 STT 로 진행합니다.');
          }
        }
        let subtitleFiles = [];
        if (saveSubs) {
          subtitleFiles = MD.exportSubtitles([r.sub, ...(r.subExtras || [])], args.subtitleFormat || 'srt');
          prog.savedSubs += subtitleFiles.length;
          if (!subtitleFiles.length) { prog.subtitleMissing++; log(`  ⚠ 「${info.title}」 선택한 언어의 자막이 없습니다 — 미디어 파일은 저장했습니다`); }
          else log(`  📝 자막 저장: ${subtitleFiles.map((f) => path.basename(f)).join(', ')}`);
        }
        for (const f of [r.sub, ...(r.subExtras || [])]) {
          if (f && !subtitleFiles.includes(f)) { try { fs.rmSync(f, { force: true }); } catch (error) { log(`⚠ 임시 자막 정리 실패: ${error.message}`); } }
        }

        const done = { url, ok: true, title: info.title, audio: r.audio, video: r.video,
          txt: txtFrom ? outTxt : null, from: txtFrom, subtitles: subtitleFiles };
        if (!txtFrom && doStt) {
          if (!mediaFile) throw new Error('받은 음성·영상 파일이 없습니다');
          // 🔑 다운로드를 멈추지 않고 전사 줄에 세운다 — 다음 영상은 곧바로 받기 시작한다.
          enqueueStt(i, { mediaFile, outTxt, head, done, label: tag });
        } else {
          slots[i] = done;
        }
      } catch (e) {
        if (paced && !_dlAbort && MD.isBlocked(e)) {
          const rawLine = String(e.raw || '').split('\n').filter((l) => /ERROR/.test(l)).pop();
          if (rawLine) log(`  ⓘ 원문: ${rawLine.slice(0, 200)}`);
          if (blockedRun < BLOCK_PAUSE_MIN.length) {
            const min = BLOCK_PAUSE_MIN[blockedRun++];
            log(`  ⏳ 유튜브가 요청이 많다며 막았습니다 — 실패로 넘기지 않고 ${min}분 쉬었다 이 영상부터 다시 받습니다(${blockedRun}/${BLOCK_PAUSE_MIN.length})`);
            prog.dl.stage = 'wait'; prog.dl.waitUntil = Date.now() + min * 60000; sendProg(true);
            await dlSleep(min * 60000);
            prog.dl.waitUntil = 0;
            i--; continue;
          }
          log(`  ⏹ 유튜브가 계속 막고 있어 여기서 멈춥니다 — ${jobs.length - i}편 남음 · 몇 시간 뒤 같은 채널을 다시 돌리면 받은 영상은 건너뛰고 이어서 받습니다`);
          slots[i] = { url, ok: false, error: e.message };
          noteFail(i + 1, prog.dl.title, e.message, jobs[i]);
          // 멈춘 뒤 남은 영상도 「실패한 영상만 다시」에 함께 싣는다(실패 수에는 넣지 않음)
          for (const rest of jobs.slice(i + 1)) prog.retry.push({ url: rest.url, id: rest.id || '', title: rest.title || '', outDir: rest.outDir || '', idName: !!rest.idName, referer: rest.referer || '' });
          sendProg(true);
          break;
        }
        log(`  ✗ 실패: ${e.message}`);
        slots[i] = { url, ok: false, error: e.message };
        noteFail(i + 1, prog.dl.title, e.message, jobs[i]); sendProg(true);
      } finally {
        try { fs.rmSync(infoJsonFile, { force: true }); } catch (_) {}
      }
    }
    prog.dl.idx = 0; prog.dl.stage = ''; prog.phase = _dlAbort ? 'aborting' : (sttPending ? 'stt-only' : 'running');
    sendProg(true);
    if (sttPending) log(`⬇ 다운로드 끝 — 남은 전사 ${sttPending}건을 마저 진행합니다`);
    await sttChain;
    for (const x of slots) if (x) results.push(x);

    const okN = results.filter((x) => x.ok).length;
    const subN = results.filter((x) => x.from === 'subtitle').length;
    log(`🔗 완료: 성공 ${okN}/${results.length}${subN ? ` (자막 ${subN}건은 STT 생략)` : ''}`);
    _lastDlRetry = { jobs: prog.retry.slice(), outDir };
    prog.phase = _dlAbort ? 'aborted' : 'done'; prog.okN = okN; prog.endedAt = Date.now(); sendProg(true);
    if (okN) { try { shell.openPath(outDir); } catch {} }
    return { ok: true, results, outDir };
  }); } finally { _dlActive--; }
});

// 🎵 mp3 추출 — 영상(또는 다른 오디오)에서 mp3 를 뽑아 **원본과 같은 폴더에 같은 이름 .mp3** 로 저장.
//   STT 와 별개(Whisper 서버 불필요, ffmpeg 만 사용). 같은 이름 파일이 있으면 덮지 않고 " (2)" 를 붙임.
ipcMain.handle('extract-mp3', async (_e, args = {}) => {
  const r = Array.isArray(args.files) && args.files.length ? { canceled: false, filePaths: args.files } : await dialog.showOpenDialog(win, {
    title: 'mp3 로 추출할 영상·음성 파일 선택 (여러 개 가능)',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '영상·음성', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'ts', 'mpg', 'mpeg', 'wmv', 'wav', 'm4a', 'flac', 'ogg', 'aac', 'wma'] },
      { name: '모든 파일', extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
  const media = require('./core/media-utils');
  _dlAbort = false;
  const results = [];
  let lastDir = '';
  // 📊 진행 패널('mp3-progress' · v0.9.31 · 로이 「다운로드 창 작업 진행을 볼 수 있게」) — 파일 n/N · 지금 파일 · 성공/실패 · 경과
  const mp = { phase: 'running', total: r.filePaths.length, done: 0, ok: 0, fail: 0, skip: 0, idx: 0, file: '', startedAt: Date.now(), endedAt: 0 };
  const mpSend = () => { try { if (win && !win.isDestroyed()) win.webContents.send('mp3-progress', { ...mp }); } catch {} };
  mpSend();
  for (const file of r.filePaths) {
    if (_dlAbort) { log('⏹ mp3 추출 중단됨'); mp.phase = 'aborted'; break; }
    mp.idx = results.length + 1; mp.file = path.basename(file); mpSend();
    const dir = path.dirname(file);
    const base = path.basename(file, path.extname(file));
    const ext = path.extname(file).toLowerCase();
    if (ext === '.mp3') { log(`⏭ 이미 mp3 — 건너뜀: ${path.basename(file)}`); results.push({ file, ok: false, skipped: true }); mp.skip++; mp.done++; mpSend(); continue; }
    // 기존 파일 보호 — 같은 이름이 있으면 " (2)", " (3)" … 로 피함(덮어쓰기 안 함)
    let out = path.join(dir, base + '.mp3');
    for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${base} (${i}).mp3`);
    log(`🎵 mp3 추출: ${path.basename(file)} → ${path.basename(out)}`);
    try {
      await media.extractAudioMp3(file, out, { compatTags: true }); // ID3v2.3 — 스마트폰에서 한글 제목 ????? 방지
      const mb = (fs.statSync(out).size / 1048576).toFixed(1);
      log(`  ✓ 저장 완료 (${mb} MB)`);
      results.push({ file, mp3: out, ok: true });
      lastDir = dir; mp.ok++;
    } catch (e) {
      log(`  ✗ 실패: ${e.message}`);
      results.push({ file, ok: false, error: e.message }); mp.fail++;
    }
    mp.done++; mpSend();
  }
  if (mp.phase === 'running') mp.phase = 'done';
  mp.endedAt = Date.now(); mp.file = ''; mpSend();
  const okN = results.filter((x) => x.ok).length;
  log(`🎵 mp3 추출 완료: 성공 ${okN}/${results.length}`);
  if (okN && lastDir) { try { shell.openPath(lastDir); } catch {} } // 결과 폴더 열기
  return { ok: true, results };
});
// 참조음성 목록 — ① 서버 공용 라이브러리(☁, 이 PC 에 파일 없어도 됨) + ② 이 PC 의 ~/.flow-app/ref-audio
//   서버 목소리는 path 를 **`srv:<이름>`** 으로 준다. 이 접두만 보고 합성 때 업로드 대신 이름을 보낸다
//   (프리셋 필드를 늘리지 않으려는 의도적 선택 — 옛 프리셋의 일반 경로는 그대로 동작).
// 참조음성 목록 = **서버 공용 라이브러리(☁)만** 보여준다 (로이 2026-08-14).
//   예전엔 서버 목록 + 이 PC 로컬 파일을 둘 다 나열해 **같은 목소리가 두 줄씩** 보였다.
//   ⚠ 그냥 로컬을 숨기면 "아직 서버에 안 올라간 목소리"가 목록에서 사라진다 →
//     **먼저 올리고(동기화) 나서** 서버 목록만 반환한다. 이러면 아내 PC 에서 만든 목소리도
//     그 PC 에서 목록을 한 번 여는 것만으로 서버에 모여 메인 PC 에도 보인다.
const REF_DIR = () => require('./core/ref-voice').REF_DIR();   // 메인 PC = 서버 라이브러리 폴더 · 아내 PC = ~/.flow-app/ref-audio
function _localRefFiles() {
  try { return fs.readdirSync(REF_DIR()).filter((f) => /\.(wav|mp3|flac|m4a)$/i.test(f)); } catch { return []; }
}
// 목소리 1개를 공용 라이브러리에 올린다 — **OmniVoice(9881) 우선, 안 되면 보이스디자인(9893) 폴백**.
//   🔑 9893 은 필요할 때만 켜지는 온디맨드라 대부분 꺼져 있다(아내 PC 에서 ETIMEDOUT 발생).
//     OmniVoice 는 상시 실행이고 REF_LIB 의 주인이므로 이쪽이 정답. 9893 폴백은 구버전 OmniVoice 서버용.
async function uploadRefVoice({ name, text, instruct, wavBuffer }) {
  // core/ref-voice.saveToLibrary 한 곳(CLI 와 같다) — OmniVoice /save-ref-voice → 구버전이면 보이스디자인 /save-voice
  const r = await require('./core/ref-voice').saveToLibrary({ name, text, instruct, wavBuffer });
  if (r && r.ok && r.via === 'voicedesign') log('   (OmniVoice 서버가 구버전이라 보이스디자인 서버로 저장했습니다)');
  return r;
}
// 이 PC 에만 있는 참조음성을 서버 공용 라이브러리로 올린다. 반환: 올린 개수.
//   🔴 serverNames 가 null(=목록 조회 실패)이면 **아무것도 올리지 않는다**(2026-08-22).
//     예전엔 조회 실패를 빈 라이브러리로 오인해 로컬 전 목소리를 재업로드 → 서버에 바이트 동일
//     _2/_3 사본 24개가 쌓였다(실측: 2026-08-14 같은 초에 _2·_3 동시 생성 = 동기화 2개 동시 실행).
//   🔴 single-flight — 앱 시작 4초 타이머와 채널편집(list-ref-audio)이 겹쳐 동시에 돌지 않게.
let _refSyncBusy = false;
async function syncRefAudioToServer(serverNames) {
  if (serverNames == null) return 0;             // 목록을 못 믿으면 업로드 판단 자체를 보류
  if (_refSyncBusy) return 0;                    // 이미 진행 중 — 재진입 금지(중복 업로드 방지)
  _refSyncBusy = true;
  try {
    const dir = REF_DIR();
    const have = new Set((serverNames || []).map((v) => String((v && v.name) || v || '')));
    for (const d of (serverNames && serverNames.deleted) || []) have.add(String(d));   // 🗑 다른 PC(또는 여기)에서 지운 목소리는 다시 올리지 않는다(v0.7.2)
    const missing = _localRefFiles().filter((f) => /\.wav$/i.test(f) && !have.has(f.replace(/\.wav$/i, '')));
    if (!missing.length) return 0;
    let up = 0, noText = 0;
    for (const f of missing) {
      const name = f.replace(/\.wav$/i, '');
      let text = ''; try { text = fs.readFileSync(path.join(dir, name + '.txt'), 'utf8'); } catch {}
      // 🔴 참조텍스트(.txt) 없는 wav 는 올리지 않는다 — 빈 .txt 로 등록되면 그 목소리로 합성할 때
      //   참조음성 없이(Auto) 엉뚱한 목소리가 나간다(서버도 이제 400 으로 거부한다).
      if (!text.trim()) { noText++; continue; }
      let r;
      try { r = await uploadRefVoice({ name, text, wavBuffer: fs.readFileSync(path.join(dir, f)) }); }
      catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
      if (r && r.ok) { up++; continue; }
      // 서버가 안 되면 나머지도 안 된다 — 반복 실패 대신 멈추고, 무엇을 해야 하는지 알려준다.
      log(`⚠ 참조음성 "${name}" 공용 라이브러리 업로드 실패 — ${(r && r.error) || '알 수 없음'}`);
      log('   ↳ ⚙ 설정 → 🖧 TTS 서버 의 OmniVoice 주소가 메인 PC 를 가리키는지 확인하세요(합성이 되는 주소면 업로드도 됩니다).');
      break;
    }
    if (noText) log(`⚠ 참조텍스트(.txt)가 없는 목소리 ${noText}개는 올리지 않았습니다 — 같은 이름의 .txt 에 그 음성이 말하는 문장을 넣어 주세요.`);
    if (up) log(`☁ 이 PC 에만 있던 참조음성 ${up}개를 공용 라이브러리에 올렸습니다 — 이제 다른 PC 에서도 보입니다.`);
    return up;
  } finally { _refSyncBusy = false; }
}
ipcMain.handle('list-ref-audio', async () => {
  const ASR = require('./tts/asr-client');
  const dir = REF_DIR();
  let server = null;                             // null = 조회 실패(빈 라이브러리와 구분 — 2026-08-22)
  try { server = await ASR.listServerVoices(); } catch {}
  if (await syncRefAudioToServer(server)) { try { server = await ASR.listServerVoices(); } catch {} }

  if (server && server.length) {
    return server
      .filter((v) => v && v.name)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'))
      .map((v) => ({ name: `☁ ${v.name}`, path: `srv:${v.name}`, server: true }));
  }
  // 서버를 못 쓰는 상태(꺼짐·키 없음·구버전)에서는 로컬 파일로 폴백 — 앱이 멈추지 않게.
  {
    let where = '';
    try { where = (require('./tts/tts-config').getProvider('omnivoice') || {}).baseUrl || ''; } catch {}
    log(`⚠ 서버 목소리 목록을 받지 못했습니다 — 이 PC 의 참조음성 파일을 대신 표시합니다. (OmniVoice ${where || '주소 미설정'})`);
  }
  return _localRefFiles().map((f) => ({ name: f, path: path.join(dir, f) }));
});
// `srv:<이름>`(서버 공용 목소리) → 이 PC 에 실제 파일이 있으면 그 경로, 없으면 null.
//   메인 PC 는 라이브러리 폴더가 로컬에 있으므로 미리듣기·폴더열기가 그대로 된다.
//   아내 PC 처럼 파일이 없는 곳에서는 null → 미리듣기만 안 되고 합성은 정상(서버가 갖고 있으므로).
const SERVER_VOICE_DIR = require('./core/ref-voice').SERVER_REF_DIR;   // 로이판 전용(core/studio-env) · 판매판 = null
function resolveRefPath(p) {
  const s = String(p || '');
  if (!s) return null;
  if (!s.startsWith('srv:')) return s;
  const name = s.slice(4);
  // 메인 PC: 라이브러리 폴더가 로컬에 있음 → 그 파일. 아니면 이 PC 의 ref-audio 에 같은 이름이 있으면 그것.
  for (const f of [...(SERVER_VOICE_DIR ? [path.join(SERVER_VOICE_DIR, name + '.wav')] : []), path.join(REF_DIR(), name + '.wav')]) {
    try { if (fs.existsSync(f)) return f; } catch {}
  }
  return null;   // 파일이 없는 PC 는 미리듣기만 안 되고 합성은 정상(서버가 갖고 있음)
}
// 참조음성 폴더 열기 — 선택된 참조음성이 있으면 그 폴더, 없으면 기본 ref-audio 폴더.
//   (같은 이름의 .txt 파일이 참조텍스트로 자동 사용되므로, 사용자가 wav+txt 를 이 폴더에서 관리)
ipcMain.handle('open-ref-folder', (_e, p0) => {
  const p = resolveRefPath(p0);
  let dir = REF_DIR();
  try { if (p && fs.existsSync(p)) dir = path.dirname(p); } catch {}
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  try { shell.openPath(dir); } catch {}
  return true;
});

// ── Qwen3-TTS 보이스디자인 (온디맨드 서버 9893) ───────────────────────────────
//   모달 열 때 start(서버 기동+모델 로딩) → generate(설명→wav, ref-audio 폴더 저장) → 모달 닫을 때 stop.
//   start 되면 S.voiceDesignActive=true → 그동안 음성변환(OmniVoice)을 막아 VRAM 동시 사용(OOM) 차단.
const QD = ED.optional('qwenDesign', () => require('./core/qwen-design'));   // 판매판엔 파일이 없다(IPC 는 ED 가 막는다)
ipcMain.handle('qwen-design-status', async () => {
  try { return await QD.status(); } catch (e) { return { installed: false, error: String((e && e.message) || e) }; }
});
// 보이스디자인 서버 주소 — 빈값=이 PC 로컬 spawn / 값 있으면 그 주소의 원격 서버 사용(GPU 없는 PC 용).
ipcMain.handle('get-qwen-design-config', () => { try { return QD.loadConfig(); } catch { return {}; } });
ipcMain.handle('set-qwen-design-config', (_e, args = {}) => {
  try {
    const baseUrl = String(args.baseUrl || '').trim().replace(/\/+$/, '');
    const c = QD.saveConfig({ baseUrl });
    log(`보이스디자인 주소 저장: ${baseUrl || '(비움 = 이 PC 로컬)'}`);
    return QD.loadConfig();
  } catch (e) { return { error: String((e && e.message) || e) }; }
});
ipcMain.handle('qwen-design-start', async () => {
  // 원격 모드는 이 PC GPU 를 쓰지 않으므로 음악 생성 중이어도 허용.
  const r = await QD.start(log).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  if (r && r.ok) S.voiceDesignActive = true;
  return r;
});
ipcMain.handle('qwen-design-stop', async () => {
  S.voiceDesignActive = false;
  return await QD.stop(log).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
});
// 🎙 받아쓰기 일치율·자르기 규칙·라이브러리 등록 = core/ref-voice 한 곳(참조음성 만들기 CLI tools/ref-voice.js 와 같은 함수 · v0.6.99)
const { textMatchRatio } = require('./core/ref-voice');
ipcMain.handle('qwen-design-generate', async (_e, args = {}) => {
  const instruct = (args.instruct || '').trim();
  const text = (args.text || '').trim() || '안녕하세요. 이 목소리로 이야기를 들려드리겠습니다.';
  if (!instruct) return { ok: false, error: '목소리 설명이 비어 있습니다' };
  // 🌏 베트남어 = OmniVoice 「목소리 설명」 모드(보이스디자인 Qwen3 은 베트남어를 지원하지 않는다 — 2026-09-26 실측).
  //   그 밖(한국어·일본어)은 예전처럼 보이스디자인 서버.
  const lang = args.language || 'Korean';
  const useOmni = lang === 'vi';
  const r = useOmni
    ? await require('./tts/asr-client').designVoiceOmni({ text, instruct, language: 'vi', seed: args.seed != null ? args.seed : Math.floor(Math.random() * 1e6) })
    : await QD.generate({ instruct, text, language: lang }, log);
  if (!r.ok) return r;
  if (useOmni) log(`🎨 베트남어 목소리 생성(OmniVoice 목소리 설명: ${instruct})`);
  // 미리듣기용 임시 파일에만 저장(아직 참조음성 목록엔 넣지 않음) — 저장 버튼을 눌러야 정식 등록.
  try {
    const tmpDir = path.join(os.homedir(), '.shots-maker', 'voicedesign-temp');
    fs.mkdirSync(tmpDir, { recursive: true });
    // 🎨 후보 여러 개(v0.7.23 · 로이 「입력한 개수만큼 만들고 들어보고 고르게」) — 후보마다 따로 파일을 둔다.
    //   새 묶음(newBatch)을 시작할 때 지난 후보 파일을 치운다(임시 폴더라 지워도 된다 · 저장한 목소리는 ref-audio 에 있다).
    if (args.newBatch) {
      for (const f of fs.readdirSync(tmpDir)) if (/^cand-.*\.wav$/i.test(f)) { try { fs.unlinkSync(path.join(tmpDir, f)); } catch (_) {} }
      S.vdCands = {};
    }
    const tmpPath = path.join(tmpDir, `cand-${Date.now()}-${Math.floor(Math.random() * 1e6)}.wav`);
    fs.writeFileSync(tmpPath, r.buffer);
    S.vdCands = S.vdCands || {};
    S.vdCands[tmpPath] = { text, lang, instruct };   // 저장 때 고른 후보의 문장(=참조텍스트)·언어·설명
    S.vdLastTemp = tmpPath; S.vdLastText = text;   // 저장 시 이 wav + 이 문장(=참조텍스트) 사용(후보를 안 넘기면)
    S.vdLastLang = lang;
    S.vdLastInstruct = instruct;                   // 어떤 설명으로 만든 목소리인지 — 서버 라이브러리에 함께 남긴다
    // 길이 + 자동 구간 제안(앞 무음·끝 감쇠 제거) — 슬라이스 UI 의 초기값. 실패해도 생성 자체는 성공.
    let durationSec = 0, suggest = null, suggestText = null;
    try {
      const WS = require('./core/wav-slice');
      durationSec = WS.parseWav(r.buffer).durationSec;
      // 🌏 외국어는 끝을 문장 사이 쉼에서 자른다(낱말 한가운데를 베면 남은 글자가 새 문장 앞에 샌다)
      suggest = require('./core/ref-voice').cutRange(r.buffer, lang);
    } catch (e) { log('⚠ 파형 분석 실패(슬라이스 기본값 없음): ' + String((e && e.message) || e)); }
    // ✂ 쉼에서 끊은 구간이면 **그 구간에 맞는 참조텍스트**를 함께 돌려준다(2026-10-07 — 「…습니다」 꼬리 「니다」가 새 문장 앞에 붙는 사고 처방:
    //   소리가 문장 중간에서 끝나면 모델이 그 이어짐을 새 문장 앞에 한 번 더 낸다 → 쉼에서 끊고 글도 거기까지만)
    if (suggest && suggest.pauseAt != null && suggest.end < durationSec - 0.3) {
      try {
        const WS2 = require('./core/wav-slice'), BC = require('./core/tts-backcheck');
        const code = lang === 'Japanese' ? 'ja' : (lang === 'vi' ? 'vi' : 'ko');
        const c = await BC.checkAudio(WS2.sliceWav(r.buffer, suggest.start, suggest.end), text, code, tmpDir);
        if (c && !c.unknown && c.heard) suggestText = BC.refTextForCut(text, c.heard, code);
      } catch (e) { log('⚠ 끊은 구간 받아쓰기 실패(참조텍스트는 전체 문장 그대로): ' + String((e && e.message) || e)); }
    }
    // 🌏 외국어 목소리는 받아쓰기로 확인해 알려 준다 — 로이가 베트남어·일본어를 귀로 판정하기 어렵다(2026-09-26).
    //   참조음성이 잘못 읽혔으면 그걸로 만드는 모든 문장이 흔들린다. 실패해도 생성 자체는 성공(확인만 못 한 것).
    let asrText = null, asrMatch = null;
    if (lang !== 'Korean') {
      try {
        const a = await require('./tts/asr-client').transcribe(tmpPath);
        asrText = String((a && (a.text || a)) || '');
        asrMatch = textMatchRatio(text, asrText);
      } catch (e) { log('⚠ 받아쓰기 확인 실패: ' + String((e && e.message) || e)); }
    }
    return { ok: true, tempPath: tmpPath, text, durationSec, suggest, suggestText, asrText, asrMatch };
  } catch (e) { return { ok: false, error: '임시 저장 실패: ' + String((e && e.message) || e) }; }
});
// 저장: 방금 생성한 미리듣기 wav 를 사용자가 지정한 파일명으로 ref-audio 에 정식 등록(+.txt 참조텍스트).
ipcMain.handle('qwen-design-save', async (_e, args = {}) => {
  // 🎨 고른 후보(tempPath) — 이 실행에서 만든 후보 목록(S.vdCands)에 있는 것만 받는다(렌더러가 넘긴 임의 경로를 읽지 않게)
  const cand = args.tempPath && S.vdCands && S.vdCands[args.tempPath] ? { path: args.tempPath, ...S.vdCands[args.tempPath] } : null;
  const srcPath = cand ? cand.path : S.vdLastTemp;
  const srcText = cand ? cand.text : S.vdLastText;
  const srcLang = cand ? cand.lang : S.vdLastLang;
  const srcInstruct = cand ? cand.instruct : S.vdLastInstruct;
  if (!srcPath || !fs.existsSync(srcPath)) return { ok: false, error: '먼저 목소리를 생성하세요' };
  let name = String(args.filename || '').trim().replace(/[\\/:*?"<>|]/g, '').replace(/\.wav$/i, '').trim();
  if (!name) return { ok: false, error: '파일명을 입력하세요' };
  try {
    const RV = require('./core/ref-voice');
    // ── 슬라이스 ── 지정 구간만 잘라 저장(무손실). 보이스디자인 음성은 **끝이 서서히 작아지므로**
    //   그 구간이 참조음성에 들어가면 합성 문장 끝이 계속 끊기는 느낌이 된다(로이 2026-08-14).
    //   ⚠ 잘라내면 실제로 들리는 말이 달라지므로 **참조텍스트도 함께 바뀌어야** 한다 → args.text 를 쓴다.
    const src = fs.readFileSync(srcPath);
    let outBuf = src, cutLog = '';
    const s0 = Number(args.startSec), e0 = Number(args.endSec);
    if (isFinite(s0) && isFinite(e0) && e0 > s0) {
      try {
        const WS = require('./core/wav-slice');
        const full = WS.parseWav(src).durationSec;
        outBuf = WS.sliceWav(src, s0, e0);
        if (outBuf !== src) cutLog = ` · ✂ ${s0.toFixed(2)}~${e0.toFixed(2)}초 (원본 ${full.toFixed(2)}초)`;
      } catch (e) { return { ok: false, error: '구간 자르기 실패: ' + String((e && e.message) || e) }; }
    }
    let refText = (args.text != null ? String(args.text) : (srcText || '')).trim();
    // 🌏 외국어(일본어·베트남어)는 잘라낸 구간을 **받아쓰기한 글을 참조텍스트로** 쓴다(2026-09-26 실측).
    //   끝 감쇠를 자르면 마지막 낱말이 일부 잘리는데 참조텍스트가 원문 그대로면, 모델이 남은 글자를 새 문장 앞에
    //   읽어 버렸다(일본어 20문장 중 20문장 · 평균 17%). 사람이 그 차이를 귀로 못 잡으므로 앱이 맞춘다.
    const vdLang = srcLang === 'vi' ? 'vi' : (srcLang === 'Japanese' ? 'ja' : 'ko');   // 🇰🇷 한국어도 잘라낸 구간에 참조텍스트를 맞춘다(v0.7.35)
    if (vdLang && outBuf !== src) {
      try {
        const c = await require('./core/tts-backcheck').checkAudio(outBuf, refText, vdLang, path.dirname(srcPath));
        if (c && !c.unknown && c.heard) { const nt = require('./core/tts-backcheck').refTextForCut(refText, c.heard, vdLang); log(`   🔎 잘라낸 구간 받아쓰기 → 참조텍스트: ${nt}`); refText = nt; }
        else log('   ⚠ 잘라낸 구간을 받아쓰지 못했습니다 — 입력한 참조텍스트를 그대로 씁니다(끝 낱말이 잘렸다면 고쳐 주세요)');
      } catch (e) { log('   ⚠ 받아쓰기 실패: ' + String((e && e.message) || e)); }
    }
    const { base, wavPath } = RV.saveLocal(name, outBuf, refText);   // 같은 이름 있으면 _2, _3… · 같은 이름 .txt = 참조텍스트
    if (RV.isServerHost() && srcInstruct) { try { fs.writeFileSync(path.join(path.dirname(wavPath), base + '.instruct.txt'), String(srcInstruct).trim(), 'utf8'); } catch (_) {} }   // 서버 폴더에 바로 저장했으니 업로드는 「중복」으로 무시된다 — 설명(.instruct.txt)은 여기서
    log(`🎨 참조음성 저장: ${base}.wav (+ ${base}.txt)${cutLog}`);
    if (!refText) log('   ⚠ 참조텍스트가 비어 있습니다 — 음성 복제 품질이 떨어질 수 있습니다.');
    // 서버(메인 PC)의 공용 목소리 라이브러리에도 등록 — 나·아내가 만든 목소리를 한 곳에 모아 서로 쓸 수 있게.
    //   ⚠ 로컬 저장은 이미 끝났으므로 여기서 실패해도 **경고만** 하고 성공으로 반환한다(작업을 막지 않는다).
    try {
      // ⚠ 잘라낸 wav(wavPath)와 **그에 맞게 수정된 참조텍스트(refText)** 를 함께 올린다 — 둘이 어긋나면 복제 품질이 무너진다.
      const r = await uploadRefVoice({ name: base, text: refText, instruct: srcInstruct || '', wavBuffer: fs.readFileSync(wavPath) });
      if (r.ok) log(`   ☁ 공용 라이브러리에도 등록: ${r.name}.wav (${r.path})`);
      else if (r.error === 'unsupported') log('   ⚠ 서버가 공용 라이브러리를 지원하지 않습니다(구버전) — 이 PC 에만 저장됨');
      else log(`   ⚠ 공용 라이브러리 등록 실패 — 이 PC 에만 저장됨 (${r.error})`);
    } catch (e) { log('   ⚠ 공용 라이브러리 등록 오류: ' + String((e && e.message) || e)); }
    // 🏷 저장할 때 정한 태그(성별·연령대·언어·키워드) — 음성 설정(OmniVoice 탭)의 거르기·검색이 쓴다. 실패해도 저장은 성공.
    if (args.tags && typeof args.tags === 'object') {
      try { const VT = require('./tts/voice-tags'); VT.set(base, args.tags); log(`   🏷 태그: ${JSON.stringify(VT.load()[base] || '없음')}`); syncVoiceTags(); } catch (e) { log('   ⚠ 태그 저장 실패: ' + String((e && e.message) || e)); }
    }
    let savedSec = 0; try { savedSec = require('./core/wav-slice').parseWav(outBuf).durationSec; } catch {}
    return { ok: true, path: wavPath, name: base + '.wav', text: refText, durationSec: savedSec };
  } catch (e) { return { ok: false, error: '저장 실패: ' + String((e && e.message) || e) }; }
});

ipcMain.handle('open-script', async (_e, args = {}) => {
  const preset = P.getPreset(args.presetName || null);
  // 여러 개 한 번에 선택 가능 — 고른 순서(파일명 정렬)대로 작업큐에 쌓인다.
  const opt = { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Markdown', extensions: ['md'] }] };
  if (preset && preset.scriptFolder && fs.existsSync(preset.scriptFolder)) opt.defaultPath = preset.scriptFolder;
  const r = await dialog.showOpenDialog(win, opt);
  if (r.canceled || !r.filePaths || !r.filePaths.length) return null;
  // 다중 선택은 OS 가 주는 순서가 제각각 → 파일명 자연정렬로 큐 순서를 예측 가능하게.
  const paths = r.filePaths.slice().sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
  if (paths.length > 1) log(`📂 대본 ${paths.length}개 열기 — 작업큐에 순서대로 추가합니다`);
  const okN = await _openScriptEntries(paths.map((scriptPath) => ({ scriptPath, preset, settings: (preset && preset.name) ? { presetName: preset.name } : null })));
  if (!okN) return null;
  if (paths.length > 1) log(`📂 총 ${okN}/${paths.length}개 열림 — 「⚡ 만들기」로 큐 순서대로 제작합니다`);
  return { dto: P.toDTO(S.parsed), scriptPath: S.scriptPath, outRoot: S.outRoot, queue: queueDTO(), mode: S.mode };
});
// 📂 대본 파일들을 롱폼 큐에 연다 — 「📂 열기」와 「📅 오늘 대본」이 같은 길을 탄다. entries = [{scriptPath, preset, settings}] → 연 개수
async function _openScriptEntries(entries, opts = {}) {   // opts.keepView = 화면 세계를 롱폼으로 돌리지 않는다(📥 받은 편지함 — 로이가 출판을 보는 중일 수 있다)
  let okN = 0;
  for (const { scriptPath, preset, settings } of entries) {
    try {
      S.scriptPath = scriptPath;
      S.mode = 'longform';   // 영상 대본은 롱폼 단일 모드 (쇼츠 모드는 2026-08-22 제거)
      if (!opts.keepView) WORLD.setView('longform');   // 열기 응답(r.mode)으로 화면이 롱폼으로 바뀐다 — 호출을 따르는 세계도 같이
      S.preset = preset;
      S.outRoot = computeOutRoot(scriptPath, preset, S.mode);

      // 자동저장 복원 포함 파싱(구글독스식 이어받기)
      const { parsed, note: restoreNote } = buildParsedForScript(scriptPath, S.mode, preset);
      S.parsed = parsed;
      ensureDirs(S.outRoot); // media/tts/subtitles 먼저 생성
      // 큐에 추가(append) + 활성화. (이전 항목은 같은 객체 참조라 이미 최신 — storeActive 불필요)
      // 🔴 **여는 즉시 채널을 항목에 박는다** (2026-08-31 실사고): 예전엔 settings 없이 항목을 만들어,
      //   렌더러의 디바운스 자동저장이 닿는 **활성 항목(마지막에 연 것) 하나만** presetName 을 갖게 됐다.
      //   그 상태로 「만들기」를 누르면 나머지 대본은 presetName=null → getPreset(null) = **기본 채널**로
      //   합성돼 **엉뚱한 목소리**가 나갔다(고전서재 대본이 04_역사이야기 목소리·seed 5697 로 나감).
      addItem(S.parsed, S.scriptPath, S.outRoot, settings);
      wordAlignKick();   // 🔤 (켜져 있으면) 열자마자 정렬이 빈 문장을 맞춘다
      _genBackup(scriptPath, null, 'open', { minGapMs: 0 });   // 🕘 열 때 한 세대 — 이번에 고치기 전 상태(직전 세대와 같으면 건너뜀)
      log(`대본 열기(${S.mode}): ${S.parsed.fileTitle}`);
      if (restoreNote) log(restoreNote);
      log(`편수 ${S.parsed.projects.length} · 출력 ${S.outRoot}`);
      if (restoreNote && /작업본 이어받기/.test(restoreNote)) verifyRestoredAudio(S.parsed, S.outRoot).catch(() => {});   // 🔊 음성 파일이 실제로 있는지(비동기 — 열기를 막지 않는다)
      { const bn = path.basename(scriptPath).replace(/\.md$/i, '').trim(); if (/^(대본|script|untitled|new|새\s*대본|제목\s*없음)$/i.test(bn)) log(`⚠ 대본 파일 이름이 「${bn}.md」 입니다 — 출력 폴더와 작업본이 이름이 같은 다른 영상과 섞여 엉뚱한 음성·그림이 붙을 수 있습니다. 파일 이름에 영상 제목이나 번호를 넣으세요.`); }
      // 📥 통합대본(자산출처 메타)이면 자동으로 이어받기 — 로이가 수동 단계를 잊는 문제를 반복 겪었다.
      //   이미 대부분 연결돼 있으면(작업본 이어받기 등) 4천 건 재복사를 피해 건너뛴다. 그때는 버튼으로 재실행.
      if (scriptHasAssetSources(S.scriptPath)) {
        const miss = _missingAudioRatio(S.parsed);
        if (miss > 0.5) { S.abort = false; await withAwake('자산 이어받기', () => mergeAssetsInteractive({})); }
        else if (miss > 0) log(`📥 이 대본은 자산출처가 있습니다 — 음성이 없는 문장 ${(miss * 100).toFixed(1)}% 는 「📥 이어받기」로 다시 연결할 수 있습니다.`);
        else log('📥 이 대본은 자산출처가 있습니다 — 자산이 이미 연결돼 있어 이어받기를 건너뜁니다.');
      }
      okN++;
    } catch (e) {
      // 한 파일이 실패해도 나머지는 계속 연다(격리)
      log(`✗ 대본 열기 실패 (${path.basename(scriptPath)}): ${e.message}`);
    }
  }
  return okN;
}

// 📅 오늘 작업할 대본(v0.9.85 · 로이 2026-10-20) — 채널마다 게시일 ≥ 오늘(KST) 중 아직 안 만든 가장 이른 편. 고르기 규칙은 core/today-scripts 한 곳.
//   「만들었다」 = 출력 폴더의 .vrew · 저장 폴더의 같은 이름 MP4(화이트보드 포함) · 유튜브 업로드 기록에 같은 이름 MP4(올린 뒤 지운 파일).
function _uploadedNames() {
  const set = new Set();
  try { const all = JSON.parse(fs.readFileSync(require('./core/youtube-upload').uploadsFile(), 'utf8')) || {}; for (const [k, rec] of Object.entries(all)) { if (rec && rec.gone) continue; const nm = k.split('|')[1]; if (nm) set.add(nm.toLowerCase()); } } catch (_) {}   // 🗑 유튜브에서 지워진 영상(gone) 기록은 빼고(v1.0.67)
  return set;
}
function _scriptMade(scriptPath, preset, uploaded) {
  const base = _safeFolder(path.basename(scriptPath).replace(/\.md$/i, ''));
  const outRoot = computeOutRoot(scriptPath, preset, 'longform');
  const vrew = path.join(outRoot, base + '.vrew');
  if (fs.existsSync(vrew)) return true;
  if (fs.existsSync(uploadMp4Path(base, preset, vrew))) return true;
  const wb = wbFinalDir(preset);
  if (wb && fs.existsSync(path.join(wb, base + '_whiteboard.mp4'))) return true;
  return uploaded.has((base + '.mp4').toLowerCase());
}
// 큐 항목 설정 — 그 채널을 헤더에서 고르고 연 것과 같은 값(배속·스타일·영상 방식·완성 종류 · App.jsx presetName 효과와 같은 키)
function _channelItemSettings(preset) {
  if (!preset || !preset.name) return null;
  const { MODE_PROFILES } = require('./core/mode-profiles');
  const sp = preset.speedLong != null ? preset.speedLong : MODE_PROFILES.longform.defaultTtsSpeed;
  const s = { presetName: preset.name, ttsSpeed: String(sp), styleId: preset.styleLong || preset.styleId || 'chibi', aiNotice: true, vidSel: preset.vidSel || 'intro' };
  if (preset.outTarget != null) s.outTarget = require('./core/queue-channel').normOutTarget(preset.outTarget);
  return s;
}
ipcMain.handle('today-scripts-scan', () => {
  const TS = require('./core/today-scripts');
  const all = require('./tts/preset-store').loadAll();
  const chans = all.filter((p) => p && p.name && !p.name.startsWith('__') && (p.startMode || 'longform') === 'longform' && p.scriptFolder);
  const byName = new Map(chans.map((p) => [p.name, p]));
  const uploaded = _uploadedNames();
  const r = TS.findToday(chans.map((p) => ({ name: p.name, folder: p.scriptFolder })), (f, ch) => _scriptMade(f.path, byName.get(ch), uploaded), undefined, { thumbRoot: thumbRoot() });   // 📦 판정에 썸네일 그림까지(v1.0.56)
  const inQueue = new Set(((S.modes.longform && S.modes.longform.items) || []).map((it) => it.scriptPath));
  r.items = r.items.map((it) => ({ ...it, inQueue: inQueue.has(it.path) }));
  const unpacked = r.items.filter((x) => !(x.pack && x.pack.ok)).length;
  log(`📅 오늘(${r.today}) 작업할 대본 — 채널 ${chans.length}개 중 ${new Set(r.items.map((x) => x.channel)).size}개 채널에서 ${r.items.length}편${unpacked ? ` · 📦 패키징 미완 ${unpacked}편(큐에 못 넣음)` : ''}`);
  return r;
});
ipcMain.handle('open-scripts-list', async (_e, args = {}) => {
  const list = Array.isArray(args.items) ? args.items : [];
  const noPack = !!args.noPack;   // 📦 「패키징 없이도 넣기」(v1.0.69 · 로이 2026-11-24 — 음성·그림을 먼저 만들 때) · 기본 = 패키징 끝난 대본만
  const entries = [], unpacked = [];
  for (const x of list) {
    const preset = P.getPreset(x && x.presetName);
    if (!preset || !x.path || !fs.existsSync(x.path)) { log(`⚠ 대본을 열 수 없습니다 — ${x && x.path ? path.basename(x.path) : '(경로 없음)'}`); continue; }
    // 📦 패키징(+ 🖼 썸네일 그림 · v1.0.56)이 끝난 대본만 큐에 넣는다(v1.0.55 · 로이 2026-11-17) — 화면이 보내도 여기서 다시 본다(판정 = today-scripts.packagingStatus 한 곳)
    const pk = require('./core/today-scripts').packagingStatus(x.path, { thumbRoot: thumbRoot() });
    if (!pk.ok && !noPack) { log(`📦 패키징 미완이라 큐에 넣지 않습니다 — ${path.basename(x.path)} (빠진 것: ${pk.missing.join('·')})`); continue; }
    if (!pk.ok) unpacked.push(x.path);
    entries.push({ scriptPath: x.path, preset, settings: _channelItemSettings(preset) });
  }
  if (!entries.length) return null;
  log(`📅 오늘 대본 ${entries.length}편을 작업큐에 넣습니다 — 대본마다 자기 채널로 만듭니다`);
  const okN = await _openScriptEntries(entries);
  if (!okN) return null;
  if (unpacked.length) {   // 이 항목들은 ⚡ 만들기를 해도 업로드하지 않는다(_runBatch 가 그때 패키징을 다시 본다)
    for (const it of S.modes.longform.items) if (unpacked.includes(it.scriptPath)) it.noPack = true;
    writeWorkspace();
    log(`📦 패키징 미완 ${unpacked.length}편도 넣었습니다 — 🎤 TTS+이미지로 음성·그림을 먼저 만들 수 있습니다(⚡ 만들기를 해도 패키징이 끝나기 전에는 업로드하지 않습니다)`);
  }
  log(`📅 ${okN}/${entries.length}편 열림 — 「⚡ 만들기」로 큐 순서대로 제작합니다`);
  return { dto: P.toDTO(S.parsed), scriptPath: S.scriptPath, outRoot: S.outRoot, queue: queueDTO(), mode: S.mode };
});

// ── 📥 1.0 자동 넘김 — 받은 편지함 → 이 화면 앱의 작업큐 → 이어서 제작(v1.0.57 · docs/요청서_1.0자동넘김_렌더큐_2026-11-17.md 1단계 ①~⑥) ──
//   ⛔ 화면 없는 tools/order.js 가 아니다 — 로이가 쓰는 화면 앱의 큐에 넣고 같은 run-batch 로 만든다(진행은 화면이 정본 · progress.json 은 사본).
//   켜는 스위치 없음(로이 11-17 밤) — 큐가 놀면 받은 편만 바로 만든다 · 「⏸ 자동 제작 멈춤」 하나(이 PC 에 저장 — core/inbox.loadState).
//   ■ 중단 · ⏸ 이번 편까지만 · 연속 실패 2편 = 이번 실행 동안만 자동 시작 보류(hold) — 머리 단추 「▶ 자동 이어 가기」나 앱을 다시 켜면 풀린다.
//   앱이 꺼졌다 켜지면 inbox\진행중 의 쪽지를 다시 큐에 넣는다(「시작은 빈 화면」은 사람이 연 대본에만 — 받은 편만 되살린다).
//   로이가 직접 넣은 대본은 자동으로 돌리지 않는다(it.inbox 표시가 있는 항목만).
const AUTO = {
  on: false, timer: null, ticking: false, paused: false, hold: '', running: false,
  uiBusy: false, uiLoaded: false, idleTicks: 0, resumed: false,
  items: new Map(),   // 대본 경로(소문자) → { note: 진행중 쪽지, key, channel, acceptedAt, made }
  finished: [],       // 끝난 편(최근 50) — progress.json
  waiting: 0, failStreak: 0, lastReject: null, cur: null,
  allow: ['01_로이의고전이야기'],   // 🧪 받을 채널(시범 · auto-make.json allowChannels · 틱마다 다시 읽는다)
  batches: 0, extended: 0,   // 이번 실행에서 자동 제작을 시작한 번 · 만드는 중에 받아 이어 붙인 편(진단·시험)
  prog: { at: 0, s: '', sig: '' },
};
const _ibKey = (p) => path.resolve(String(p || '')).toLowerCase();
function _inboxOn() { return feat('inbox') && !HEADLESS && (!process.env.PM_UI_SMOKE || !!process.env.PM_INBOX_HOME); }
function _inboxState() {
  const pend = S.modes.longform.items.filter((it) => it.inbox && AUTO.items.has(_ibKey(it.scriptPath))).length;
  return { on: AUTO.on, paused: AUTO.paused, hold: AUTO.hold, running: AUTO.running, waiting: AUTO.waiting, pending: pend, lastReject: AUTO.lastReject, batches: AUTO.batches, extended: AUTO.extended, allow: AUTO.allow.slice() };
}
function _inboxEmit(type, extra = {}) { try { if (win && !win.isDestroyed()) win.webContents.send('inbox-event', { type, ...extra, state: _inboxState() }); } catch (_) {} }
function _inboxFinished(rec, result, reason = '') {
  AUTO.finished.push({ key: rec.key, channel: rec.channel || '', result, reason: String(reason || '').slice(0, 300), at: require('./core/inbox').kst() });
  if (AUTO.finished.length > 50) AUTO.finished.splice(0, AUTO.finished.length - 50);
}
// 받을 채널 = 롱폼 채널 중 「대본 폴더」가 있는 것(📅 오늘 대본과 같은 모음) · 🧪 시험만 임시 채널(__…)도
function _inboxChannels() {
  return require('./tts/preset-store').loadAll().filter((p) => p && p.name && (!p.name.startsWith('__') || process.env.PM_UI_SMOKE) && (p.startMode || 'longform') === 'longform' && p.scriptFolder);
}
function _inboxReject(file, reason, detail, text = null) {
  const IB = require('./core/inbox');
  try { IB.moveNote(file, IB.SUB.reject, { reason, detail: detail || '', rejectedAt: IB.kst(), priming: 'v' + appDiskVersion() }, text); } catch (e) { log(`📥 쪽지를 거절 폴더로 옮기지 못했습니다(${path.basename(file)}): ${e.message}`); }
  AUTO.lastReject = { name: path.basename(file), reason, detail: detail || '', at: IB.kst() };
  log(`📥 받지 않음 — ${path.basename(file)} : ${reason}${detail ? ' (' + detail + ')' : ''}`);
}
// 받은 편들을 큐에 넣는다 — 화면이 보던 대본·세계는 그대로 둔다(큐가 비어 있었으면 첫 편을 보여 준다)
async function _inboxOpen(list) {
  const q = S.modes.longform;
  const prev = q.activeId;
  await _openScriptEntries(list.map((b) => { const p = P.getPreset(b.channel) || b.preset; return { scriptPath: b.scriptPath, preset: p, settings: _channelItemSettings(p) }; }), { keepView: true });
  const IB = require('./core/inbox');
  let n = 0;
  for (const b of list) {
    const it = q.items.find((x) => _ibKey(x.scriptPath) === _ibKey(b.scriptPath));
    if (!it) { try { IB.finishNote(b.note, IB.SUB.reject, { reason: '대본 열기 실패', detail: '로그를 보세요', rejectedAt: IB.kst() }); } catch (_) {} AUTO.lastReject = { name: path.basename(b.note), reason: '대본 열기 실패', at: IB.kst() }; continue; }
    it.inbox = true;
    if (/^mcp-/.test(path.basename(String(b.note || '')))) it.inboxMcp = true;   // 🤖 Claude 요청으로 온 편(큐 「넣은 쪽」 표시)
    AUTO.items.set(_ibKey(b.scriptPath), { note: b.note, key: b.key, channel: b.channel, acceptedAt: IB.kst() });
    n++;
  }
  if (prev && q.items.some((x) => x.id === prev)) { q.activeId = prev; syncActiveToS(); }
  writeWorkspace();
  _inboxEmit('opened', { queue: queueDTO(), selectId: prev ? null : q.activeId, n });
  return n;
}
// 앱을 켤 때 한 번 — 진행중 쪽지(지난번에 큐에 넣었는데 끝나기 전에 꺼진 편)를 다시 큐에 넣는다
async function _inboxResumeDoing() {
  const IB = require('./core/inbox');
  const notes = IB.listNotes(path.join(IB.inboxDir(), IB.SUB.doing));
  if (!notes.length) return;
  const uploaded = _uploadedNames(), chans = _inboxChannels(), list = [], upList = [];
  for (const n of notes) {
    const r = IB.readNote(n.file);
    if (!r.ok) { try { IB.finishNote(n.file, IB.SUB.reject, { reason: r.reason, detail: r.detail, rejectedAt: IB.kst() }); } catch (_) {} continue; }
    const sp = r.note.script, key = IB.noteKey(r.note);
    if (S.modes.longform.items.some((x) => _ibKey(x.scriptPath) === _ibKey(sp))) continue;
    if (!fs.existsSync(sp)) { try { IB.finishNote(n.file, IB.SUB.reject, { reason: IB.REASON.noScript, detail: sp, rejectedAt: IB.kst() }); } catch (_) {} continue; }
    const ch = IB.pickChannel(sp, chans);
    if (!ch.ok) { try { IB.finishNote(n.file, IB.SUB.reject, { reason: ch.reason, detail: ch.detail, rejectedAt: IB.kst() }); } catch (_) {} continue; }
    if (!IB.channelAllowed(ch.preset.name, AUTO.allow)) { try { IB.finishNote(n.file, IB.SUB.reject, { reason: IB.REASON.notPilot, detail: `채널 「${ch.preset.name}」 — 받을 채널: ${AUTO.allow.join(' · ')}`, rejectedAt: IB.kst() }); } catch (_) {} continue; }
    if (r.note.kind !== 'upload' && uploaded.has((_safeFolder(path.basename(sp).replace(/\.md$/i, '')) + '.mp4').toLowerCase())) {   // 이미 올렸다 = 끝난 편(⬆ 업로드 쪽지는 업로드 관문이 판정 — 지워진 영상 기록일 수 있다)
      try { IB.finishNote(n.file, IB.SUB.done, { doneAt: IB.kst(), result: '성공', upload: 'done', note: '앱을 다시 켠 뒤 업로드 기록으로 확인' }); } catch (_) {}
      continue;
    }
    (r.note.kind === 'upload' ? upList : list).push({ note: n.file, scriptPath: sp, channel: ch.preset.name, preset: ch.preset, key });
  }
  if (upList.length) { log(`📥 지난번에 받아 두고 못 올린 편 ${upList.length}편을 다시 업로드 줄에 세웁니다 — ${upList.map((b) => b.key).join(' · ')}`); await _inboxUploadOnly(upList); }
  if (!list.length) return;
  log(`📥 지난번에 받아 두고 끝내지 못한 편 ${list.length}편을 다시 큐에 넣습니다 — ${list.map((b) => b.key).join(' · ')}`);
  await _inboxOpen(list);
}
// 새 쪽지 → 확인 → 진행중으로 옮기고 큐에 넣기(오래된 것부터)
// 쪽지 검사 재료(checkNote·checkUploadNote 의 d) — 받은 편지함과 🤖 Claude 요청(MCP)이 같이 쓴다(⛔ 두 벌 금지)
function _inboxCheckDeps(taken = new Set()) {
  const chans = _inboxChannels(), byName = new Map(chans.map((p) => [p.name, p]));
  const st = { uploaded: _uploadedNames() };
  const TS = require('./core/today-scripts'), tRoot = (process.env.PM_UI_SMOKE && process.env.PM_INBOX_THUMBS) || thumbRoot();   // 🧪 시험만 임시 썸네일 폴더
  const deps = {
    channels: chans, allow: AUTO.allow,
    inQueue: (sp) => taken.has(_ibKey(sp)) || S.modes.longform.items.some((x) => _ibKey(x.scriptPath) === _ibKey(sp)),
    isMade: (sp, p) => _scriptMade(sp, byName.get(p.name) || p, st.uploaded),
    packStatus: (sp) => TS.packagingStatus(sp, { thumbRoot: tRoot }),
  };
  const upDeps = { channels: chans, allow: AUTO.allow, busy: (sp) => taken.has(_ibKey(sp)) || _inboxBusy(sp), mp4Of: (sp, p) => _inboxMp4Of(sp, byName.get(p.name) || p) };
  return { chans, byName, st, deps, upDeps };
}
async function _inboxTake(notes) {
  const IB = require('./core/inbox');
  const taken = new Set(), list = [];
  const { byName, st: _dst, deps, upDeps } = _inboxCheckDeps(taken);
  let uploaded = _dst.uploaded;
  const upList = [];
  for (const n of notes) {
    const r = IB.readNote(n.file);
    if (!r.ok) { if (r.young) continue; _inboxReject(n.file, r.reason, r.detail, r.text); continue; }
    if (r.note.kind === 'upload') {   // ⬆ 이미 만든 MP4 만 올린다(다시 만들지 않는다 · v1.0.66)
      const c = IB.checkUploadNote(r.note, upDeps);
      if (!c.ok) { _inboxReject(n.file, c.reason, c.detail); continue; }
      let doing;
      try { doing = IB.moveNote(n.file, IB.SUB.doing, { priming: { acceptedAt: IB.kst(), channel: c.preset.name, version: 'v' + appDiskVersion() } }); }
      catch (e) { log(`📥 쪽지를 옮기지 못했습니다(${n.name}): ${e.message} — 다음에 다시 봅니다`); continue; }
      taken.add(_ibKey(r.note.script));
      upList.push({ note: doing, scriptPath: r.note.script, channel: c.preset.name, preset: c.preset, key: c.key });
      log(`📥 받음(⬆ 업로드만) — ${c.key} · 채널 「${c.preset.name}」 · ${path.basename(c.mp4)}`);
      continue;
    }
    const redo = r.note.redo === true;   // 🔁 고친 대본 다시 만들기(v1.0.67) — 「이미 만들었음」 대신 prepareRedo 가 판정
    const c = IB.checkNote(r.note, redo ? { ...deps, isMade: () => false, inQueue: (sp) => taken.has(_ibKey(sp)) || _inboxBusy(sp) } : deps);   // 🔁 큐에 쉬고 있는 옛 항목은 막지 않는다(아래에서 빼고 새로 연다)
    if (!c.ok) { _inboxReject(n.file, c.reason, c.detail); continue; }
    if (redo) {
      const rp = await _inboxRedoPrep(r.note.script, byName.get(c.preset.name) || c.preset);
      if (!rp.ok) { _inboxReject(n.file, rp.reason, rp.detail); continue; }
      uploaded = _dst.uploaded = _uploadedNames();   // 「지워짐」을 찍었으니 다시 읽는다(검사 재료도 같이)
      _inboxDropIdle(r.note.script);
      log(`🔁 다시 만들기 — ${c.key} · 옛 완성물 ${rp.moved.length}개를 _구판 으로 옮김${rp.moved.length ? ' (' + rp.moved.map((m) => path.basename(m.from)).join(' · ') + ')' : ''}${rp.gone.length ? ` · 유튜브에서 지워진 영상 기록 ${rp.gone.length}개에 「지워짐」` : ''}`);
    }
    let doing;
    try { doing = IB.moveNote(n.file, IB.SUB.doing, { priming: { acceptedAt: IB.kst(), channel: c.preset.name, version: 'v' + appDiskVersion() } }); }
    catch (e) { log(`📥 쪽지를 옮기지 못했습니다(${n.name}): ${e.message} — 다음에 다시 봅니다`); continue; }
    taken.add(_ibKey(r.note.script));
    list.push({ note: doing, scriptPath: r.note.script, channel: c.preset.name, preset: c.preset, key: c.key });
    log(`📥 받음 — ${c.key} · 채널 「${c.preset.name}」 · ${path.basename(r.note.script)}`);
  }
  if (list.length) await _inboxOpen(list);
  if (upList.length) await _inboxUploadOnly(upList);
}
// ⬆ kind "upload" 쪽지 — 올릴 MP4 경로(만들 때와 같은 이름 규칙 · 화이트보드 채널이면 화이트보드 MP4)
function _inboxMp4Of(sp, preset) {
  const base = _safeFolder(path.basename(sp).replace(/\.md$/i, ''));
  if (require('./core/queue-channel').normOutTarget(preset && preset.outTarget) === 'whiteboard') { const wb = wbFinalDir(preset); return path.join(wb || computeOutRoot(sp, preset, 'longform'), base + '_whiteboard.mp4'); }
  return uploadMp4Path(base, preset, path.join(computeOutRoot(sp, preset, 'longform'), base + '.vrew'));
}
// 🔁 render + redo — 옛 완성물(.vrew · 업로드용 MP4 · 화이트보드 MP4)과 이 이름의 업로드 기록을 core/inbox.prepareRedo 에 넘긴다(판정·옮기기는 거기 한 곳)
async function _inboxRedoPrep(sp, preset) {
  const YT = require('./core/youtube-upload');
  const base = _safeFolder(path.basename(sp).replace(/\.md$/i, ''));
  const vrew = path.join(computeOutRoot(sp, preset, 'longform'), base + '.vrew');
  const wb = wbFinalDir(preset);
  const files = [vrew, uploadMp4Path(base, preset, vrew), path.join(wb || path.dirname(vrew), base + '_whiteboard.mp4')];
  const records = [...YT.recordsByName(base + '.mp4'), ...YT.recordsByName(base + '_whiteboard.mp4')];
  return require('./core/inbox').prepareRedo({ scriptPath: sp, files, records, exists: (ch, v) => YT.videoExists(ch, v), markGone: (v) => YT.markGone(v) });
}
// 🔁 redo — 큐에 쉬고 있는 같은 대본의 옛 항목(만들거나 올리는 중이 아닌 것)을 뺀다 → _inboxOpen 이 고친 대본으로 새로 연다(옛 항목이 「완료」로 남아 _inboxPlan 이 건너뛰지 않게)
function _inboxDropIdle(sp) {
  const q = S.modes.longform;
  const it = q.items.find((x) => _ibKey(x.scriptPath) === _ibKey(sp));
  if (!it || _inboxBusy(sp)) return false;
  if (q.activeId === it.id && S.mode === 'longform') { try { flushAutoSave(); } catch (_) {} }
  q.items = q.items.filter((x) => x.id !== it.id);
  if (q.activeId === it.id) { q.activeId = q.items.length ? q.items[q.items.length - 1].id : null; syncActiveToS(); }
  writeWorkspace();
  log(`🔁 큐의 옛 항목을 빼고 고친 대본으로 새로 엽니다 — ${path.basename(sp)}`);
  return true;
}
// 지금 만들거나 올리는 중인 대본인가(받은 편 진행 중 · 큐에서 만드는 중 · 업로드 줄에 서 있음)
function _inboxBusy(sp) {
  if (AUTO.items.has(_ibKey(sp))) return true;
  const it = S.modes.longform.items.find((x) => _ibKey(x.scriptPath) === _ibKey(sp));
  return !!(it && (it.status === 'running' || (it.upload && (it.upload.state === 'queued' || it.upload.state === 'uploading'))));
}
// ⬆ 업로드만 — 대본을 큐에 열어(화면은 그대로 · 챕터·제목은 만들 때와 같은 길) 이미 만든 MP4 를 업로드 줄에 세운다.
//   ⛔ 다시 만들지 않는다(it.inboxUpload → _inboxPlan 이 뺀다) · 이미 올린 영상이면 runYtUpload 중복 관문이 마무리만 한다
//   · 업로드가 끝나면 setItemUpload → _inboxOnUpload → _inboxDone 이 쪽지를 처리됨으로(rec.made 를 미리 찍는다)
async function _inboxUploadOnly(list) {
  const IB = require('./core/inbox');
  const q = S.modes.longform;
  const prev = q.activeId;
  const need = list.filter((b) => !q.items.some((x) => _ibKey(x.scriptPath) === _ibKey(b.scriptPath)));
  if (need.length) await _openScriptEntries(need.map((b) => { const p = P.getPreset(b.channel) || b.preset; return { scriptPath: b.scriptPath, preset: p, settings: _channelItemSettings(p) }; }), { keepView: true });
  if (prev && q.items.some((x) => x.id === prev)) { q.activeId = prev; syncActiveToS(); }
  for (const b of list) {
    const it = q.items.find((x) => _ibKey(x.scriptPath) === _ibKey(b.scriptPath));
    const fail = (reason, detail) => {
      try { IB.finishNote(b.note, IB.SUB.reject, { reason, detail: String(detail || '').slice(0, 500), rejectedAt: IB.kst() }); } catch (_) {}
      AUTO.items.delete(_ibKey(b.scriptPath));
      AUTO.lastReject = { name: path.basename(b.note), reason, detail: String(detail || '').slice(0, 200), at: IB.kst() };
      log(`📥 ⬆ 업로드만 — ${b.key} 못 올림: ${reason}${detail ? ' (' + detail + ')' : ''}`);
    };
    if (!it || !it.parsed || !it.parsed.projects || !it.parsed.projects.length) { fail('대본 열기 실패', '로그를 보세요'); continue; }
    try {
      const base = resolvePreset(b.channel) || b.preset;
      if (!base || !base.ytChannelId) { fail(IB.REASON.noUploadCh, `채널 「${b.channel}」`); continue; }
      const preset = { ...base, ytAuto: true };
      const isWb = require('./core/queue-channel').normOutTarget(preset.outTarget) === 'whiteboard';
      const ctx = { parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot || computeOutRoot(it.scriptPath, preset, 'longform') };
      const pr = it.parsed.projects[0];
      const file = ytFileFor(pr, ctx, preset, isWb);
      if (!fs.existsSync(file)) { fail(IB.REASON.noMp4, file); continue; }
      it.inbox = true; it.inboxUpload = true; it.upload = null;
      AUTO.items.set(_ibKey(b.scriptPath), { note: b.note, key: b.key, channel: b.channel, acceptedAt: IB.kst(), made: IB.kst(), upOnly: true });
      log(`📥 ⬆ 업로드만 — ${b.key} · 「${path.basename(file)}」 → 채널 「${b.channel}」 업로드 줄에 세웁니다(다시 만들지 않음)`);
      enqueueYtUpload({ file, channelId: preset.ytChannelId, meta: ytMetaFor(pr, ctx, isWb ? null : preset), finish: ytFinishJob(ctx, preset), itemId: it.id });
    } catch (e) { fail(IB.REASON.upFail, e.message); }
  }
  writeWorkspace();
  _inboxEmit('opened', { queue: queueDTO(), selectId: null, n: list.length });
  _inboxProgress(true);
}
// 자동으로 만들 계획 = 받은 편 중 아직 안 끝난 것(실패·🟥 로 뺀 편 제외) · 큐 순서
function _inboxPlan() {
  return S.modes.longform.items
    .filter((it) => it.inbox && !it.inboxUpload && AUTO.items.has(_ibKey(it.scriptPath)) && !it.inboxOut && !(it.status === 'done' && it.run && it.run.completed))   // ⬆ 업로드만 받은 편은 만들지 않는다
    .map((it) => ({ mode: 'longform', id: it.id, settings: it.settings || null }));
}
// 🟥 미확인 경험 편은 묻지 않고 뺀다(큐에는 남긴다 — 로이가 확인한 뒤 ⚡ 로 직접) · 쪽지는 거절(사유)로
function _inboxGate(plan) {
  if (!plan.length) return plan;
  const blocked = _batchPreflight(plan, S.modes.longform.items, royOpenInfo);
  if (!blocked.length) return plan;
  const IB = require('./core/inbox');
  for (const b of blocked) {
    const it = S.modes.longform.items.find((x) => x.id === b.id);
    const rec = it && AUTO.items.get(_ibKey(it.scriptPath));
    if (!it || !rec) continue;
    it.inboxOut = b.reason;
    try { IB.finishNote(rec.note, IB.SUB.reject, { reason: IB.REASON.roy, detail: `${b.reason} — 큐에 남겨 둠(대본 보기에서 확인한 뒤 ⚡ 만들기로 직접)`, rejectedAt: IB.kst() }); } catch (_) {}
    AUTO.items.delete(_ibKey(it.scriptPath));
    _inboxFinished(rec, '건너뜀', b.reason);
    log(`📥 자동 제작에서 뺌 — ${rec.key} : ${b.reason} (큐에는 남겨 둡니다)`);
  }
  const bad = new Set(blocked.map((b) => b.id));
  return plan.filter((e) => !bad.has(e.id));
}
// 한 편이 끝났을 때(runMakeAllCore 성공 · 자동 run-batch 실패/중단)
function _inboxItemEnd(it, result, msg = '') {
  if (!AUTO.on || !it || !it.inbox) return;
  const k = _ibKey(it.scriptPath), rec = AUTO.items.get(k);
  if (!rec) return;
  const IB = require('./core/inbox');
  if (result === 'ok') {
    AUTO.failStreak = 0; rec.made = IB.kst();
    const up = it.upload && it.upload.state;
    if (up === 'queued' || up === 'uploading') { log(`📥 ${rec.key} 제작 끝 — 업로드가 끝나면 쪽지를 처리됨으로 옮깁니다`); _inboxProgress(true); return; }
    _inboxDone(it, rec);
  } else if (result === 'failed') {
    AUTO.failStreak++;
    it.inboxOut = '제작 실패';
    try { IB.finishNote(rec.note, IB.SUB.reject, { reason: IB.REASON.fail, detail: String(msg || '').slice(0, 500), rejectedAt: IB.kst() }); } catch (_) {}
    AUTO.items.delete(k);
    AUTO.lastReject = { name: path.basename(rec.note), reason: IB.REASON.fail, detail: String(msg || '').slice(0, 200), at: IB.kst() };
    _inboxFinished(rec, '실패', msg);
    _inboxProgress(true);
  }
  // aborted = 쪽지는 진행중에 그대로(다음에 이어 간다)
}
function _inboxDone(it, rec) {
  const IB = require('./core/inbox');
  const up = it.upload || null;
  // 업로드 줄을 안 섰을 때 까닭 — 채널이 꺼졌는가 / 켜졌는데 안 올렸는가(이미 올린 파일 · MP4 없음 · 업로드 채널 미지정 — 로그에 까닭)
  let _ytOn = false; try { const _p = resolvePreset((it.settings && it.settings.presetName) || rec.channel || null); _ytOn = !!(_p && _p.ytChannelId); } catch (_) {}
  const noUp = _ytOn ? '없음(업로드채널은 골라져 있음 — 이미 올렸거나 올릴 MP4 가 없음 · 로그 참고)' : '없음(채널에 업로드채널이 없음)';
  try { IB.finishNote(rec.note, IB.SUB.done, { doneAt: IB.kst(), result: '성공', channel: rec.channel, upload: up ? up.state : noUp, url: (up && up.url) || '', uploadError: (up && up.error) || '' }); } catch (e) { log(`📥 쪽지를 처리됨으로 옮기지 못했습니다: ${e.message}`); }
  AUTO.items.delete(_ibKey(it.scriptPath));
  _inboxFinished(rec, '성공', up && up.state === 'failed' ? '업로드 실패: ' + (up.error || '') : '');
  log(`📥 ${rec.key} 끝 — 쪽지를 처리됨으로 옮겼습니다${up ? ` (업로드 ${up.state})` : ''}`);
  _inboxProgress(true); _inboxEmit('state');
}
function _inboxOnUpload(it) {
  if (!AUTO.on || !it || !it.inbox || !it.upload) return;
  const rec = AUTO.items.get(_ibKey(it.scriptPath));
  if (!rec) return;
  if (rec.made && (it.upload.state === 'done' || it.upload.state === 'failed')) _inboxDone(it, rec);
  else _inboxProgress(true);
}
// 큐가 노는가 — 작업 줄이 비고 · 화면이 자기 큐 루프를 돌리지 않고 · ⚡ 를 누르고 줄 서는 중이 아니고 · 보이스디자인 중이 아님
function _inboxIdle() {
  if (AUTO.running || AUTO.uiBusy || _pendingMake || gpuBusyReason()) return false;
  return Object.values(_lanePending).every((n) => !n);
}
async function _inboxRunBatch() {
  const plan = _inboxGate(_inboxPlan());
  if (!plan.length) return;
  AUTO.running = true; AUTO.batches++;
  AUTO.failStreak = 0;
  log(`📥 자동 제작 시작 — 받은 편 ${plan.length}편 (대본마다 그 채널 설정값 · 머리의 ⏸ 이번 편까지만·■ 중단은 그대로 이긴다)`);
  _inboxEmit('batch', { running: true, n: plan.length });
  _inboxProgress(true);
  const dry = !!(process.env.PM_UI_SMOKE && process.env.PM_INBOX_DRY);   // 🧪 시험 = 무음·음성만
  let r = null, err = '';
  try {
    r = await WORLD.run('longform', () => _runBatch({   // 롱폼 세계에서(로이가 출판 화면을 보고 있어도 큐 제작은 롱폼 칸을 읽게)
      plan, common: { auto: true, ...(dry ? { dry: true, outMode: 'audio' } : {}) }, openEach: false,
      extend: (have) => { if (AUTO.paused || AUTO.hold) return []; const more = _inboxGate(_inboxPlan().filter((e) => !have.some((h) => h.id === e.id))); AUTO.extended += more.length; return more; },
    }));
  } catch (e) { err = e.message; log('📥 자동 제작 오류: ' + e.message); }
  finally {
    AUTO.running = false;
    if (r && r.aborted) AUTO.hold = '■ 중단';
    else if (r && r.stoppedEarly) AUTO.hold = '⏸ 이번 편까지만';
    else if (AUTO.failStreak >= 2) AUTO.hold = `연속 실패 ${AUTO.failStreak}편`;
    if (AUTO.hold) log(`📥 자동 제작 보류 — ${AUTO.hold}. 머리의 「▶ 자동 이어 가기」를 누르거나 앱을 다시 켜면 남은 편을 이어 갑니다`);
    else log(`📥 자동 제작 끝${r ? ` — 실패 ${r.failed || 0}` : ''}${err ? ' · ' + err : ''}`);
    _inboxEmit('batch', { running: false, aborted: !!(r && r.aborted), failed: (r && r.failed) || 0, stoppedEarly: !!(r && r.stoppedEarly), error: err, queue: queueDTO() });
    _inboxProgress(true);
  }
}
async function _inboxTick() {
  if (!AUTO.on || AUTO.ticking) return;
  AUTO.ticking = true;
  try {
    if (!AUTO.uiLoaded) return;                      // 첫 화면이 뜬 뒤에
    if (!licOk()) { _inboxProgress(); return; }      // 🔐 로그인 전 — 쪽지는 그대로(로그인하면 이어 간다)
    const IB = require('./core/inbox');
    try { const st = IB.loadState(); if (JSON.stringify(st.allowChannels) !== JSON.stringify(AUTO.allow)) { AUTO.allow = st.allowChannels; log(`📥 받을 채널: ${AUTO.allow.includes('*') ? '전 채널' : AUTO.allow.join(' · ')}`); _inboxEmit('state'); } } catch (_) {}
    await WORLD.run('longform', async () => {
      if (!AUTO.paused && !AUTO.resumed) { AUTO.resumed = true; await _inboxResumeDoing(); }
      const notes = IB.listNotes();
      AUTO.waiting = AUTO.paused ? notes.length : 0;
      if (!AUTO.paused && notes.length) await _inboxTake(notes);
    });
    if (!AUTO.paused && !AUTO.hold && !AUTO.running && _inboxPlan().length && _inboxIdle()) {
      if (++AUTO.idleTicks >= 2) { AUTO.idleTicks = 0; _inboxRunBatch(); }   // 두 번 연속(≈5초) 놀 때 — 화면 단계 버튼 사이 틈에 끼어들지 않게
    } else AUTO.idleTicks = 0;
    _inboxProgress();
  } catch (e) { log('📥 받은 편지함 처리 중 문제: ' + e.message); }
  finally { AUTO.ticking = false; }
}
// ⑤ progress.json — 단계·편이 바뀌면 바로, 그 밖엔 5초에 한 번까지(같으면 1분에 한 번 살아 있음 표시)
function _inboxOnMake(snap) {
  if (!AUTO.on || !snap) return;
  if (snap.phase !== 'running') { if (AUTO.cur && AUTO.cur.op === snap.operationId) AUTO.cur = null; _inboxProgress(true); return; }
  const it = snap.itemId ? findQueueItem(snap.itemId) : null;
  const rec = it ? AUTO.items.get(_ibKey(it.scriptPath)) : null;
  const IB = require('./core/inbox');
  const sg = IB.stageOf(snap);
  AUTO.cur = { op: snap.operationId, key: rec ? rec.key : (it ? require('./core/inbox').noteKey({ script: it.scriptPath || '' }) : ''), title: snap.title || '', auto: !!rec, stage: sg.stage, done: sg.done, total: sg.total, startedAt: snap.startedAt ? IB.kst(snap.startedAt) : '', queue: snap.queue || null };
  _inboxProgress();
}
function _inboxProgress(force = false) {
  if (!AUTO.on) return;
  try {
    const IB = require('./core/inbox');
    const items = S.modes.longform.items;
    const queued = items.filter((it) => it.inbox && AUTO.items.has(_ibKey(it.scriptPath))).map((it) => {
      const rec = AUTO.items.get(_ibKey(it.scriptPath));
      return { key: rec.key, channel: rec.channel, status: it.status || 'idle', made: !!rec.made, upload: (it.upload && it.upload.state) || '' };
    });
    const doc = {
      app: 'v' + appDiskVersion(),
      auto: { on: true, paused: AUTO.paused, hold: AUTO.hold, running: AUTO.running, login: licOk(), allowChannels: AUTO.allow.slice() },
      current: AUTO.cur ? { key: AUTO.cur.key, title: AUTO.cur.title, auto: AUTO.cur.auto, stage: AUTO.cur.stage, done: AUTO.cur.done, total: AUTO.cur.total, startedAt: AUTO.cur.startedAt, queuePos: AUTO.cur.queue } : null,
      queued, waiting: AUTO.waiting, finished: AUTO.finished.slice(-50), lastReject: AUTO.lastReject,
    };
    const s = JSON.stringify(doc), now = Date.now();
    const sig = JSON.stringify([doc.current && doc.current.key, doc.current && doc.current.stage, doc.auto, queued.length, AUTO.finished.length, AUTO.waiting]);
    const due = force || sig !== AUTO.prog.sig || (s !== AUTO.prog.s && now - AUTO.prog.at >= 5000) || now - AUTO.prog.at >= 60000;
    if (!due) return;
    AUTO.prog = { at: now, s, sig };
    IB.writeProgress(doc);
  } catch (_) {}
}
// ── 🤖 Claude 연결(MCP) 다리 — 1단계 읽기 전용(v1.0.77 · 기획 docs/기획_MCP연결_2026-12-09.md) ──
//   Claude 가 띄운 중계(mcp/priming-mcp.js)가 named pipe 로 묻는다 — 통로·토큰은 core/mcp-bridge 한 곳.
//   답하는 것: status(앱 상태·진행) · queue(작업 순서) · today(오늘 대본 = 처리기 표의 today-scripts-scan 그대로).
//   ⛔ 화면을 옮기는 IPC(select-queue-item·set-mode …)를 부르지 않는다 · ⛔ 바꾸는 요청은 2단계(허락 창)까지 두지 않는다
//   ⛔ E2E(PM_UI_SMOKE)는 PM_MCP_PIPE 를 준 때만 연다(로이 앱의 통로·토큰 파일을 건드리지 않게) · 무인 실행(HEADLESS)은 열지 않는다
const MCP = { srv: null };
const _kstTs = (t) => (t ? new Date(t + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19) : null);
function _mcpStatus() {
  let ver = ''; try { ver = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version; } catch (_) {}
  const sec = (ms) => (ms > 0 ? Math.round(ms / 1000) : null);
  const cnt = (c) => (c ? { done: c.done, total: c.total, etaSec: sec(c.eta) } : null);
  const making = [..._mkReports.values()].sort((a, b) => b.operationId - a.operationId).map((j) => ({
    title: j.title, kind: j.kind || null, action: j.actionLabel || null, queue: j.queue || null, startedAt: _kstTs(j.startedAt),
    stages: Object.fromEntries(Object.entries(j.stages || {}).map(([k, v]) => [k, (v && v.state) || null])),
    sentences: cnt(j.sent), images: cnt(j.image), videos: cnt(j.video),
  }));
  const items = S.modes.longform.items;
  const inbox = feat('inbox') ? _inboxState() : null;
  const busy = _awake.n > 0 || making.length > 0 || !!(inbox && inbox.running);
  const m0 = making[0];
  return {
    running: true, version: ver, edition: ED.EDITION, view: WORLD.getView(), busy, abortPending: !!S.abort,
    queue: { total: items.length, running: items.filter((it) => it.status === 'running').length },
    making, inbox, claude: (() => { try { return { pendingApprovals: MCP_PENDING.size, budget: MR().budget(_mcpNow()) }; } catch (_) { return null; } })(),
    summary: `v${ver} 켜짐 · ${m0 ? `만드는 중: ${m0.title}` : busy ? '작업 중' : '쉬는 중'} · 큐 ${items.length}편${inbox ? (inbox.paused ? ' · ⏸ 자동 제작 멈춤' : '') : ''}`,
  };
}
function _mcpQueue(a = {}) {
  const MP = require('./core/make-progress');
  const lim = Math.max(1, Math.min(200, Number.isFinite(+a.limit) ? Math.floor(+a.limit) : 50));
  const q = S.modes.longform;
  const items = q.items.slice(0, lim).map((it, i) => {
    let c = null;
    try { if (it.parsed && it.parsed.projects) { const r = _itemRange(it.settings || {}, it.parsed); c = MP.count(it.parsed.projects, { fromNum: r.fromNum, toNum: r.toNum, sel: r.sel || '' }); } } catch (_) {}
    const f = (x) => (x ? `${x.done}/${x.total}` : null);
    return {
      order: i + 1,
      title: (it.parsed && it.parsed.fileTitle) || (it.scriptPath ? path.basename(it.scriptPath).replace(/\.md$/i, '') : '대본'),
      script: it.scriptPath || null,
      channel: (it.settings && it.settings.presetName) || null,
      status: it.status || 'idle', shown: it.id === q.activeId, source: it.inbox ? (it.inboxMcp ? 'Claude' : '편지함') : '로이',
      progress: c ? { sentences: f(c.sent), images: f(c.image), videos: f(c.video) } : null,
      lastRun: it.run ? { startedAt: _kstTs(it.run.startedAt), endedAt: _kstTs(it.run.endedAt), completed: !!it.run.completed } : null,
      upload: (it.upload && it.upload.state) || null,   // ⛔ 영상 주소(url)는 싣지 않는다(유튜브 값)
    };
  });
  return { total: q.items.length, items, summary: `큐 ${q.items.length}편${q.items.length > items.length ? `(앞 ${items.length}편만)` : ''}` };
}
async function _mcpToday(a = {}) {
  if (!feat('todayScripts')) return { available: false, summary: '이 판에는 「오늘 대본」이 없습니다' };
  const fn = IPC_FINAL.get('today-scripts-scan');
  const r = await fn({ sender: null });
  if (!r || r.ok === false) throw new Error((r && r.error) || '오늘 대본을 읽지 못했습니다');
  const want = a.channel ? String(a.channel) : '';
  const items = (r.items || []).filter((x) => !want || x.channel === want).map((x) => ({
    channel: x.channel, file: x.name, date: x.date, script: x.path, inQueue: !!x.inQueue,
    packaged: !!(x.pack && x.pack.ok), missing: (x.pack && x.pack.missing) || [],
  }));
  const unpacked = items.filter((x) => !x.packaged).length;
  return { today: r.today, items, summary: `오늘(${r.today}) 작업할 대본 ${items.length}편${unpacked ? ` · 📦 패키징 미완 ${unpacked}편` : ''}${items.filter((x) => x.inQueue).length ? ` · 큐에 있음 ${items.filter((x) => x.inQueue).length}편` : ''}` };
}
// ── 🤖 2단계: 만들기와 허락(v1.0.78 · 로이 2026-12-09 「하루 유료 상한 10달러 · 언제든 조절」) ──
//   실행 길 = **받은 편지함 쪽지**(`<inbox>/mcp-<요청번호>.json`) 하나 — 채널 판정·패키징·시범 채널(allowChannels)·⏸ 멈춤·「큐가 놀 때 만든다」·
//     진행 기록이 편지함과 한 곳이다(⛔ MCP 전용 제작 길을 따로 만들지 않는다). 검사 재료도 `_inboxCheckDeps` 하나.
//   판정·기록·하루 상한·밤·비용 어림 = core/mcp-requests 한 곳 · 허락 창 = `_mcpAsk`(앱 창과 따로 뜨는 묻는 창 · 30분 무응답 = 거절).
//   ⛔ 하루 상한은 ⚙ 설정 화면(IPC mcp-settings-set)만 바꾼다 — MCP 통로에는 바꾸는 요청이 없다(Claude 가 스스로 올리는 길 0 · test:mcp).
const MCP_PENDING = new Map();   // 허락 창이 떠 있는 요청 번호 → AbortController
function MR() { return require('./core/mcp-requests'); }   // 로이판 전용 파일 — 부를 때 읽는다(판매판엔 없다)
const _mcpNow = () => { const t = process.env.PM_UI_SMOKE && global.__mcpNowTest ? Date.parse(global.__mcpNowTest) : NaN; return Number.isFinite(t) ? t : Date.now(); };   // 🧪 시험만 시각을 바꾼다(밤 판정 · E2E 가 app.evaluate 로)
const _mcpApprovalMs = () => { const v = process.env.PM_UI_SMOKE ? Number(global.__mcpApprovalMsTest) : NaN; return v > 0 ? v : MR().APPROVAL_MS; };
function _mcpScriptArg(a = {}) {
  const sp = String(a.script || '').trim();
  if (!sp || !path.isAbsolute(sp) || !/\.md$/i.test(sp)) throw new Error('script 는 대본 .md 의 절대 경로여야 합니다');
  if (!fs.existsSync(sp)) throw new Error('대본 파일이 없습니다: ' + sp);
  return path.resolve(sp);
}
// 지금 설정대로 만들 때 남은 그림·영상·음성 → 어림 금액(단가는 core/media-cost · tts-engines 표 그대로)
async function _mcpEstimate(sp, preset) {
  const IB = require('./core/inbox');
  const ao = { ...IB.autoItemOpts(preset) };
  const EMg = require('./core/engine-migrate');
  if (EMg.isLocalQwen(ao.imgEngine) && !feat('localQwen')) ao.imgEngine = EMg.IMG_DEFAULT;   // 실제 제작(runRotatingImages)과 같은 대체 — 무료로 잘못 세지 않게
  const { parsed } = buildParsedForScript(sp, 'longform', preset);
  const settings = _channelItemSettings(preset) || {};
  const wantVid = !!ao.videoEngine && ao.videoEngine !== 'none';
  const QM = require('./core/queue-media-count');
  const r = await QM.countQueueMedia([{ id: 'mcp', scriptPath: sp, parsed, settings }], { wantVid, markCovered: require('./core/visual-span').markCovered, matcher: VSel.matcher, normSel: VSel.normSel, basename: (s) => path.basename(s) });
  const c = (r.items && r.items[0]) || {};
  const ss = []; for (const pr of parsed.projects || []) for (const s of pr.sentences || []) ss.push(s);
  const have = await QM.existingSet(ss.map((s) => s.ttsAudioPath).filter(Boolean));
  const ttsChars = ss.filter((s) => !(s.ttsAudioPath && have.has(s.ttsAudioPath))).reduce((n, s) => n + String(s.ttsText || s.text || '').length, 0);
  const counts = { img: c.img || 0, vid: wantVid ? (c.vid || 0) : 0, ttsChars };
  return { ...MR().estimate({ preset, engines: { image: ao.imgEngine, video: ao.videoEngine }, counts }), counts, engines: { image: ao.imgEngine, video: ao.videoEngine } };
}
// 받은 편지함 검사(checkNote · checkUploadNote) + 어림 → { ok, preset, key, est, uploads } | { ok:false, reason, detail }
async function _mcpPlan(sp, kind, redo) {
  const IB = require('./core/inbox');
  const { byName, deps, upDeps } = _inboxCheckDeps();
  if (kind === 'upload') {
    const c = IB.checkUploadNote({ script: sp }, upDeps);
    if (!c.ok) return { ok: false, reason: c.reason, detail: c.detail };
    return { ok: true, preset: c.preset, key: c.key, mp4: c.mp4, est: { usd: 0, lines: [], unknown: [], paid: false }, uploads: true };
  }
  const c = IB.checkNote({ script: sp }, redo ? { ...deps, isMade: () => false, inQueue: (x) => _inboxBusy(x) } : deps);
  if (!c.ok) return { ok: false, reason: c.reason, detail: c.detail };
  const preset = byName.get(c.preset.name) || c.preset;
  const est = await _mcpEstimate(sp, preset);
  return { ok: true, preset, key: c.key, est, uploads: IB.autoItemOpts(preset).uploadAfter === 'on' };
}
function _mcpSave(rec, line) { MR().saveReq(rec); if (line) log(`🤖 Claude 요청 ${rec.id} — ${line}`); return rec; }
function _mcpReject(rec, reason, detail) { rec.state = 'rejected'; rec.reason = reason; rec.detail = String(detail || '').slice(0, 500); rec.endedAt = MR().kstStamp(); return _mcpSave(rec, `거절(${MR().REASON_KO[reason] || reason})${detail ? ' — ' + String(detail).slice(0, 200) : ''}`); }
// 허락(또는 무료) → 그날 몫으로 잡고 받은 편지함에 쪽지를 놓는다
function _mcpQueueNote(rec, now = _mcpNow()) {
  const IB = require('./core/inbox');
  if (rec.usd > 0) { rec.charged = true; rec.chargedDay = MR().kstDay(now); }
  const file = path.join(IB.inboxDir(), `mcp-${rec.id}.json`);
  IB.writeJsonAtomic(file, { ver: 1, kind: rec.kind, script: rec.script, ...(rec.redo ? { redo: true } : {}), from: 'Claude(MCP)', at: IB.kst(now), mcpRequest: rec.id });
  rec.state = 'queued'; rec.note = path.basename(file); rec.queuedAt = MR().kstStamp(now);
  _mcpSave(rec, `받은 편지함에 넣음(${rec.kind === 'upload' ? '⬆ 업로드' : '만들기'} · ${rec.key}${rec.usd > 0 ? ` · 약 $${rec.usd} 오늘 몫에 잡음` : ' · 무료'}) — 큐가 놀 때 이어 갑니다`);
  setTimeout(() => { _inboxTick().catch(() => {}); }, 300);
}
// 허락 창 — 앱 창과 따로 뜬다(30분 동안 앱 화면을 막지 않게) · 무응답 30분 = 거절
async function _mcpAsk(rec) {
  const ac = new AbortController();
  MCP_PENDING.set(rec.id, ac);
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ac.abort(); }, _mcpApprovalMs());
  const b = MR().budget(_mcpNow());
  const mins = Math.round(_mcpApprovalMs() / 60000);
  const est = rec.estimate || {};
  const detail = [
    `대본: ${path.basename(rec.script)}`, `채널: ${rec.channel || '-'}`,
    rec.kind === 'upload' ? '할 일: 이미 만든 MP4 를 유튜브에 올림(다시 만들지 않음)' : `할 일: ${rec.redo ? '고친 대본으로 다시 만들기' : '만들기'}${rec.uploads ? ' → 유튜브에 올림' : ''}`,
    ...((est.lines || []).map((l) => `  · ${l.what} ${l.n}${l.what === '음성' ? '자' : l.what === '그림' ? '장' : '편'} — 약 $${l.usd}`)),
    rec.usd > 0 ? `어림 합계: 약 $${rec.usd}  (오늘 잡힌 $${b.spentUsd} / 하루 상한 $${b.capUsd})` : '돈이 드는 단계 없음',
    '', `${mins >= 1 ? mins + '분' : Math.round(_mcpApprovalMs() / 1000) + '초'} 안에 답이 없으면 거절합니다 · 요청 번호 ${rec.id}`,
  ].join('\n');
  try { if (win && !win.isDestroyed()) win.flashFrame(true); } catch (_) {}
  let resp = 1;
  try {
    const r = await dialog.showMessageBox({ type: 'question', title: '🤖 Claude 요청 — 허락할까요?', message: `Claude 가 「${rec.key}」 ${rec.kind === 'upload' ? '업로드' : '만들기'}를 요청했습니다.`, detail, buttons: ['허락', '거절'], defaultId: 1, cancelId: 1, noLink: true, signal: ac.signal });
    resp = r && typeof r.response === 'number' ? r.response : 1;
  } catch (_) { resp = 1; }
  finally { clearTimeout(t); MCP_PENDING.delete(rec.id); try { if (win && !win.isDestroyed()) win.flashFrame(false); } catch (_) {} }
  const cur = MR().loadReq(rec.id) || rec;
  if (cur.state !== 'approval') return;
  if (resp !== 0) { _mcpReject(cur, timedOut ? 'timeout' : 'denied', timedOut ? `${mins >= 1 ? mins + '분' : Math.round(_mcpApprovalMs() / 1000) + '초'} 동안 답이 없었습니다` : '허락 창에서 「거절」'); return; }
  const now = _mcpNow(), bb = MR().budget(now);
  if (cur.usd > 0 && bb.spentUsd + cur.usd > bb.capUsd + 1e-9) { _mcpReject(cur, 'cap', `허락했지만 그 사이 하루 상한을 넘게 됐습니다 — 오늘 $${bb.spentUsd} + 이번 약 $${cur.usd} > 상한 $${bb.capUsd}`); return; }
  cur.approvedAt = MR().kstStamp(now);
  log(`🤖 Claude 요청 ${cur.id} — 로이가 허락했습니다`);
  _mcpQueueNote(cur, now);
}
async function _mcpSubmit(kind, a = {}) {
  if (!feat('inbox') || !AUTO.on) throw new Error('받은 편지함(자동 제작)이 켜져 있지 않아 요청을 받을 수 없습니다');
  const sp = _mcpScriptArg(a);
  const redo = kind === 'render' && a.redo === true;
  const now = _mcpNow();
  const rec = { id: MR().newId(now), kind, script: sp, redo, from: 'Claude(MCP)', createdAt: MR().kstStamp(now), state: 'checking', usd: 0 };
  const plan = await WORLD.run('longform', () => _mcpPlan(sp, kind, redo));
  if (!plan.ok) return _mcpView(_mcpReject(rec, 'check', `${plan.reason}${plan.detail ? ' — ' + plan.detail : ''}`));
  Object.assign(rec, { channel: plan.preset.name, key: plan.key, usd: plan.est.usd, uploads: !!plan.uploads, estimate: { lines: plan.est.lines, unknown: plan.est.unknown, counts: plan.est.counts || null } });
  const j = MR().judge({ kind, est: plan.est, uploads: plan.uploads, now });
  if (j.action === 'reject') return _mcpView(_mcpReject(rec, j.reason, j.detail));
  if (j.action === 'run') { _mcpQueueNote(rec, now); return _mcpView(rec); }
  rec.state = 'approval'; rec.why = j.why; rec.askedAt = MR().kstStamp(now);
  _mcpSave(rec, `허락 창을 띄웁니다(${j.why.join(' · ')})`);
  _mcpAsk(rec).catch((e) => log('🤖 Claude 요청 허락 창 ⚠ ' + e.message));
  return _mcpView(rec);
}
// 요청 하나의 지금 상태 — 쪽지가 받은 편지함의 어느 칸에 있는지로 읽는다(편지함이 정본)
function _mcpNoteWhere(rec) {
  if (!rec.note) return null;
  const IB = require('./core/inbox');
  const stem = rec.note.replace(/\.json$/i, '');
  const dirs = [['new', IB.inboxDir()], ['doing', path.join(IB.inboxDir(), IB.SUB.doing)], ['done', path.join(IB.inboxDir(), IB.SUB.done)], ['reject', path.join(IB.inboxDir(), IB.SUB.reject)]];
  for (const [where, d] of dirs) {
    let names = [];
    try { names = fs.readdirSync(d).filter((f) => f === rec.note || (f.startsWith(stem + '_') && /\.json$/i.test(f))); } catch (_) {}
    if (names.length) { let j = {}; try { j = JSON.parse(fs.readFileSync(path.join(d, names[0]), 'utf8').replace(/^﻿/, '')) || {}; } catch (_) {} return { where, note: j }; }
  }
  return { where: 'gone', note: {} };
}
const _MCP_STATE_KO = { checking: '검사 중', approval: '허락 창에서 기다리는 중', rejected: '거절됨', expired: '만료(앱이 다시 켜짐)', queued: '받은 편지함 대기', making: '만드는 중', done: '끝', failed: '실패·거절(편지함)' };
function _mcpView(rec0) {
  const rec = { ...rec0 };
  if (rec.state === 'approval' && !MCP_PENDING.has(rec.id)) { rec.state = 'expired'; rec.reason = 'expired'; try { MR().saveReq({ ...rec0, state: 'expired', reason: 'expired', endedAt: MR().kstStamp() }); } catch (_) {} }
  const out = { requestId: rec.id, kind: rec.kind, script: rec.script ? path.basename(rec.script) : null, channel: rec.channel || null, redo: !!rec.redo, state: rec.state, createdAt: rec.createdAt, usd: rec.usd || 0, charged: !!rec.charged, uploads: !!rec.uploads, estimate: rec.estimate || null };
  if (rec.reason) { out.reason = rec.reason; out.reasonKo = MR().REASON_KO[rec.reason] || rec.reason; }
  if (rec.detail) out.detail = rec.detail;
  if (rec.state === 'queued') {
    const w = _mcpNoteWhere(rec);
    if (w && w.where === 'new') { out.state = 'queued'; if (AUTO.paused) out.note = '⏸ 자동 제작 멈춤 — 풀면 받습니다'; }
    else if (w && w.where === 'doing') { out.state = 'making'; if (AUTO.hold) out.note = '자동 제작 보류: ' + AUTO.hold; }
    else if (w && w.where === 'done') { out.state = 'done'; out.result = w.note.result || '성공'; if (w.note.upload) out.upload = w.note.upload; if (w.note.uploadError) out.uploadError = w.note.uploadError; }
    else if (w && w.where === 'reject') { out.state = 'failed'; out.reason = w.note.reason || ''; out.detail = String(w.note.detail || '').slice(0, 300); }
    else out.state = 'queued';
  }
  out.stateKo = _MCP_STATE_KO[out.state] || out.state;
  out.summary = `${out.requestId} · ${out.script || ''} · ${out.stateKo}${out.reasonKo ? ` (${out.reasonKo})` : out.reason ? ` (${out.reason})` : ''}${out.usd ? ` · 약 $${out.usd}` : ''}`;
  return out;
}
async function _mcpCost(a = {}) {
  const b = MR().budget(_mcpNow());
  const out = { budget: b, pendingApprovals: MCP_PENDING.size };
  let line = `오늘(${b.day}) 잡힌 $${b.spentUsd} / 하루 상한 $${b.capUsd} · 남은 $${b.remainingUsd}${b.night ? ' · 🌙 지금은 밤이라 유료 요청 거절' : ''}`;
  if (a.script) {
    const sp = _mcpScriptArg(a);
    const plan = await WORLD.run('longform', () => _mcpPlan(sp, 'render', a.redo === true));
    if (!plan.ok) { out.check = { ok: false, reason: plan.reason, detail: plan.detail }; line += ` · 「${path.basename(sp)}」 만들기 조건 미달: ${plan.reason}`; }
    else {
      const j = MR().judge({ kind: 'render', est: plan.est, uploads: plan.uploads, now: _mcpNow(), budget: b });
      out.script = path.basename(sp); out.channel = plan.preset.name; out.estimate = { usd: plan.est.usd, lines: plan.est.lines, unknown: plan.est.unknown, counts: plan.est.counts, engines: plan.est.engines }; out.uploads = plan.uploads;
      out.wouldDo = j.action === 'run' ? '바로 큐에 넣음(무료)' : j.action === 'ask' ? '앱에서 허락 창: ' + j.why.join(' · ') : '거절: ' + j.detail;
      line += ` · 「${path.basename(sp)}」 약 $${plan.est.usd} → ${out.wouldDo}`;
    }
  }
  out.summary = line;
  return out;
}
async function _mcpStop(a = {}) {
  const how = a.how === 'afterItem' ? 'afterItem' : a.how === 'now' ? 'now' : null;
  if (!how) throw new Error('how 는 "now"(지금 바로) 또는 "afterItem"(이번 편까지만) 이어야 합니다');
  log(`🤖 Claude 요청 — ${how === 'now' ? '■ 중단' : '⏸ 이번 편까지만'}`);
  if (how === 'now') await WORLD.run('longform', () => IPC_FINAL.get('abort')({ sender: null }));
  else await WORLD.run('longform', () => IPC_FINAL.get('stop-after-item')({ sender: null }, true));
  return { ok: true, how, summary: how === 'now' ? '■ 중단을 보냈습니다(지금 단계를 마치는 대로 멈춤 · 받은 편 자동 제작도 보류)' : '⏸ 「이번 편까지만」을 예약했습니다' };
}
async function _mcpReload(a = {}) {
  const sp = _mcpScriptArg(a);
  return WORLD.run('longform', async () => {
    const q = S.modes.longform;
    const it = q.items.find((x) => _ibKey(x.scriptPath) === _ibKey(sp));
    if (!it) return { reloaded: false, summary: '큐에 없는 대본입니다 — 큐에 들어갈 때 새로 읽습니다' };
    const h = scriptHash(it.scriptPath);
    if (it.parsed && h && h === it.parsed._srcHash) return { reloaded: false, changed: false, summary: '바뀐 곳이 없습니다(파일 해시가 같음)' };
    if (it.status === 'running' || _jobsBusy()) return { reloaded: false, changed: true, deferred: true, summary: '작업 중이라 지금은 다시 읽지 않았습니다 — 보고 있는 대본이면 작업이 끝난 뒤 저절로 다시 읽습니다. 아니면 끝난 뒤 다시 부르세요' };
    if (q.activeId === it.id) { await IPC_FINAL.get('reload-script')({ sender: null }); }
    else {
      const preset = P.getPreset((it.settings && it.settings.presetName) || null);
      const { parsed, note } = buildParsedForScript(it.scriptPath, 'longform', preset, { force: true });
      applyIntroFromScript(parsed, it.scriptPath, 'longform');
      it.parsed = parsed;
      writeWorkspace();
      log(`🤖 Claude 요청 — 대본 다시 읽기: ${parsed.fileTitle}${note ? ' · ' + note : ''}`);
    }
    const pr = (it.parsed && it.parsed.projects) || [];
    return { reloaded: true, changed: true, sentences: pr.reduce((n, p) => n + (p.sentences || []).length, 0), groups: pr.reduce((n, p) => n + (p.groups || []).length, 0), summary: `다시 읽었습니다 — ${path.basename(sp)}` };
  });
}
// ⚙ 설정 → 🖧 서버 → 🤖 Claude 연결 칸(화면 전용 · ⛔ MCP 통로에는 없다)
ipcMain.handle('mcp-settings-get', () => ({ settings: MR().loadSettings(), budget: MR().budget(_mcpNow()), pending: MCP_PENDING.size, on: !!MCP.srv }));
ipcMain.handle('mcp-settings-set', (_e, patch = {}) => {
  const before = MR().loadSettings().dailyCapUsd;
  const s = MR().saveSettings({ dailyCapUsd: patch && patch.dailyCapUsd });
  if (s.dailyCapUsd !== before) log(`🤖 Claude 요청 하루 상한 $${before} → $${s.dailyCapUsd}${s.dailyCapUsd === 0 ? ' (유료 요청 모두 거절)' : ''}`);
  return { settings: s, budget: MR().budget(_mcpNow()) };
});
// 🔒 MCP 통로가 받는 요청 — 이 표가 전부다(⛔ 설정·상한을 바꾸는 요청을 넣지 않는다 · test:mcp 가 이름을 센다)
const MCP_METHODS = {
  status: async () => _mcpStatus(), queue: async (a) => _mcpQueue(a), today: (a) => _mcpToday(a),
  cost: (a) => _mcpCost(a), make: (a) => _mcpSubmit('render', a), upload: (a) => _mcpSubmit('upload', a),
  request: async (a) => { const rec = MR().loadReq(a && a.requestId); if (!rec) throw new Error('그런 요청 번호가 없습니다'); return _mcpView(rec); },
  stop: (a) => _mcpStop(a), reload: (a) => _mcpReload(a),
};
async function _mcpStart() {
  if (MCP.srv || HEADLESS || !feat('mcp')) return;
  if (process.env.PM_UI_SMOKE && !process.env.PM_MCP_PIPE) return;
  const BR = require('./core/mcp-bridge');
  MCP.srv = await BR.startServer({
    methods: MCP_METHODS,
    allow: () => licOk(),
    log: (t) => logToFile(t),
  });
  if (MCP.srv) logToFile('🤖 [MCP] Claude 연결 통로를 열었습니다(이 PC 안에서만 · 돈·업로드는 허락 창)');
}
function _inboxStart() {
  if (!_inboxOn() || AUTO.on) return;
  AUTO.on = true;
  try { const st = require('./core/inbox').loadState(); AUTO.paused = st.paused; AUTO.allow = st.allowChannels; } catch (_) {}
  const IB = require('./core/inbox');
  try { fs.mkdirSync(IB.inboxDir(), { recursive: true }); } catch (_) {}
  const wc = win && win.webContents;
  if (wc) {
    wc.on('did-start-loading', () => { AUTO.uiBusy = false; });   // 화면이 다시 뜨면 「화면 큐 루프 중」 표시는 남지 않는다
    wc.on('did-finish-load', () => { AUTO.uiLoaded = true; setTimeout(_inboxTick, 1500); });
    if (!wc.isLoading()) AUTO.uiLoaded = true;
  }
  AUTO.timer = setInterval(_inboxTick, 5000);
  log(`📥 받은 편지함 — ${IB.inboxDir()}${AUTO.paused ? ' · ⏸ 자동 제작 멈춤 상태(머리 단추로 풀기)' : ' · 쪽지가 오면 큐에 넣고 바로 만듭니다'} · 받을 채널: ${AUTO.allow.includes('*') ? '전 채널' : AUTO.allow.join(' · ')}${process.argv.includes('--inbox') ? ' · 밖에서 켬(--inbox)' : ''}`);
  _inboxProgress(true);
}
// 🪟 한 번만 켜진다(bootstrap 의 단일 실행 잠금) — 두 번째 실행: --inbox 면 받은 편지함만 바로 보고(창을 빼앗지 않는다) · 아니면 창을 앞으로
function _onSecondInstance(argv) {
  global.__pmSecondN = (global.__pmSecondN || 0) + 1;   // 🧪 시험이 센다
  const inbox = Array.isArray(argv) && argv.includes('--inbox');
  logToFile(`🪟 Priming 을 한 번 더 실행 — ${inbox ? '--inbox: 받은 편지함을 바로 봅니다' : '켜진 창을 앞으로 가져옵니다'}`);
  if (inbox) { if (AUTO.on) setTimeout(_inboxTick, 200); return; }
  try { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } } catch (_) {}
}
ipcMain.handle('inbox-state', () => _inboxState());
ipcMain.handle('inbox-pause', (_e, args = {}) => {
  const on = !!(args && args.paused);
  AUTO.paused = on;
  try { require('./core/inbox').saveState({ paused: on }); } catch (e) { log('📥 멈춤 상태 저장 실패: ' + e.message); }
  if (!on) { AUTO.hold = ''; AUTO.failStreak = 0; }
  log(on ? '📥 ⏸ 자동 제작 멈춤 — 받은 쪽지는 큐에 넣지 않고 쌓아 둡니다(지금 만드는 편은 그대로 · 멈추려면 ■ 중단/⏸ 이번 편까지만)' : '📥 ▶ 자동 제작 풀기 — 쌓인 쪽지를 오래된 것부터 이어 갑니다');
  _inboxEmit('state'); _inboxProgress(true);
  if (!on) setTimeout(_inboxTick, 300);
  return _inboxState();
});
ipcMain.handle('inbox-resume', () => {
  AUTO.hold = ''; AUTO.failStreak = 0;
  log('📥 ▶ 자동 이어 가기 — 남은 받은 편을 이어 만듭니다');
  _inboxEmit('state'); _inboxProgress(true);
  setTimeout(_inboxTick, 300);
  return _inboxState();
});
// 화면이 자기 큐 루프(단계 버튼 runStageQueue · ⚡ 만들기 준비)를 돌리는 동안 — 자동 제작이 그 틈에 끼어들지 않게
ipcMain.handle('ui-busy', (_e, on) => { AUTO.uiBusy = !!on; return true; });

// 출력 경로 = <채널 outputFolder>/<대본파일명(확장자 제외)>/
//   그 안에 media/(이미지+영상) · tts/(음성) · subtitles/(SRT) 하위폴더 + <대본명>.vrew.
//   Windows 금지문자만 제거(대괄호·공백은 유지).
function _safeFolder(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
}
function computeOutRoot(scriptPath, preset, mode) {
  const folder = _safeFolder(path.basename(scriptPath).replace(/\.md$/i, ''));
  // 롱폼 출력폴더(outLong) 우선, 없으면 공용 outputFolder, 그것도 없으면 ./output
  const outBase = (preset && (preset.outLong || preset.outputFolder)) || path.join(__dirname, 'output');
  return path.join(outBase, folder);
}
// 📁 완성 파일 이름 앞에 종이책/전자책 표기(로이 2026-10-02 「완성파일의 파일명 앞에 [종이책], [전자책] 표기를 반드시」) — 뒤쪽(_내지.pdf·_표지.pdf·.epub)으로 찾는 곳(점검·등록)은 옛 이름 파일도 그대로 찾는다.
const BOOK_PREFIX = { print: '[종이책] ', ebook: '[전자책] ' };
const WF = ED.optional('book', () => require('./core/book/work-folder'));
const OL = ED.optional('book', () => require('./core/book/out-layout'));   // 📁 완성/{종이책,전자책}/{01_완성본,02_표지,03_내지,04_epub} (로이 2026-10-14)
// 완성 파일 이름 바탕 — 원고가 `<작품>\원고\<이름>.md` 면 「<작품>_<이름>」, 아니면 책 제목(R25)
function bookFileBase() {
  const fb = WF.fileBaseFor(S.scriptPath);
  if (fb) return fb;
  const meta = (S.parsed && S.parsed.meta) || {};
  return _safeFolder(meta.title || (S.parsed && S.parsed.fileTitle) || '책');
}
// 출판 출력 루트 — <채널 outputFolder>/출판/<원고파일명>/ (내지·표지 PDF + _work 빌드폴더)
function bookOutRoot(scriptPath, preset, realScriptPath) {
  // 📁 원고가 `<작품>\원고\` 안이면 산출물은 `<작품>\완성\`(작품 폴더 구조 · core/book/work-folder.js) — 채널 outputFolder 를 쓰지 않는다
  const fin = realScriptPath ? require('./core/book/work-folder').finishedDirFor(realScriptPath) : null;
  if (fin) return fin;
  const folder = _safeFolder(path.basename(scriptPath).replace(/\.md$/i, ''));
  const outBase = (preset && (preset.outLong || preset.outputFolder)) || path.join(__dirname, 'output');
  return path.join(outBase, '출판', folder);
}
// 편별 폴더: media-N(이미지+영상) · tts-N(음성) · subtitles-N(SRT). 루트에 <대본명>.vrew.
//   ⚠ 함수명·폴더명(media-1 등)은 기존 작업물·스냅샷 호환 때문에 바꾸지 않는다(롱폼 N=1).
function shortsDirs(outRoot, n) {
  const d = { media: path.join(outRoot, `media-${n}`), tts: path.join(outRoot, `tts-${n}`), subtitles: path.join(outRoot, `subtitles-${n}`) };
  for (const k of Object.keys(d)) { try { fs.mkdirSync(d[k], { recursive: true }); } catch {} }
  return d;
}
function ensureDirs(outRoot) {
  try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
  if (S.parsed) for (const pr of S.parsed.projects) shortsDirs(outRoot, pr.shortsNum);
}

// 'TTS삭제' — 이미 만든 음성 파일(tts-N)·재활용 캐시를 지우고 화면 시간기록 초기화.
//   다음에 변환 버튼을 누르면 캐시 재활용 없이 전부 새로 합성된다.
ipcMain.handle('delete-tts', async () => {
  if (!S.parsed || !S.parsed.projects) { log('열린 대본이 없습니다.'); return currentDTO(); }
  let files = 0;
  for (const pr of S.parsed.projects) {
    if (S.outRoot) {
      try {
        const dir = shortsDirs(S.outRoot, pr.shortsNum).tts;
        if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) { try { fs.unlinkSync(path.join(dir, f)); files++; } catch {} }
      } catch {}
    }
    for (const s of pr.sentences) { s.ttsAudioPath = null; s.ttsDurationSec = null; }  // 화면 시간기록 제거
  }
  let cached = 0;
  try { cached = require('./core/tts-cache').clearAll(); } catch {}
  log(`🗑 TTS 삭제 완료 — 음성파일 ${files}개 + 재활용캐시 ${cached}개 삭제, 시간기록 초기화. (다음 변환은 전부 새로 합성)`);
  pushDtoUpdate();
  return currentDTO();
});

// ── '이미지 삭제' / '비디오 삭제' ── TTS 삭제(🗑)와 같은 자리·같은 방식의 일괄 삭제.
//   🔑 안전규칙 두 가지(둘 다 실제 사고를 막기 위한 것):
//     ① **출력 폴더(media-N) 안의 파일만 지운다.** 일괄첨부(bulk-attach)는 g.videoPath 에 사용자가 고른
//        **원본 경로**를 그대로 넣으므로, 참조만 보고 지우면 남의 폴더에 있는 원본 영상을 삭제해 버린다.
//        폴더 밖 파일은 **참조만 끊고 파일은 남긴다.**
//     ② **재활용 캐시(media-cache)까지 지운다.** 파일만 지우면 다음 「만들기」때 캐시가 그대로 되살린다
//        (2026-08-19 노이즈 이미지 부활 사고와 같은 계열). 이미지는 `imageCleared` 플래그도 세워
//        스냅샷(재시작)까지 넘어가게 한다.
// 🔒 이 파일을 **다른 그룹**이 쓰고 있는가 — 번호로 파일을 다시 잇거나(relink) 새로 쓸 때 이웃 것을 집지 않게(v0.5.86)
function _usedByOther(pr, g, f) {
  const k = path.resolve(f).toLowerCase();
  return ((pr && pr.groups) || []).some((o) => o !== g && ['imagePath', 'videoPath'].some((key) => o[key] && path.resolve(o[key]).toLowerCase() === k));
}
// 🎨 이번 대본의 본문 이미지 화풍(채널사업부 요청 2026-09-29 · 로이 지정 · v0.5.89) — **대본 `> 🎨 화풍:` > 헤더/채널 styleLong > 기본값**.
//   모든 이미지 입구(⚡ 만들기 · 이미지 · 영상 선행 이미지 · 🔄 한 장 · 배치 · 캐시 지우기 · 프롬프트 보기)가 여기를 거친다 —
//   캐시 키에도 이 값이 들어가므로 채널 화풍으로 만든 옛 그림이 캐시에서 되살아나지 않는다.
//   모르는 id 면 멈추지 않고 경고 + 받은 값(채널 화풍)으로. 이름과 정확히 같은 스타일이 하나뿐이면 그것으로.
//   🔄 2026-10-07 로이: **대본 우선 규칙 폐기** — 이제 헤더 스타일 목록의 「📜 대본스타일」(`SCRIPT_STYLE_ID`)을 고른 때만 대본의 🎨 줄을 쓴다.
//   다른 스타일을 고르면 대본에 🎨 줄이 있어도 그 스타일이 이긴다. 대본스타일인데 줄이 없으면 렌더러가 만들기 전에 스타일을 묻는다(그 답이 id 로 온다).
//   큐의 다른 대본처럼 못 물어본 경우의 마지막 안전망만 채널 화풍(`styleLong`)으로.
const _styleWarned = new Set();
const SCRIPT_STYLE_ID = '__script__';
function resolveScriptStyle(pr, requested) {
  if (requested !== SCRIPT_STYLE_ID) return { id: requested || null, from: 'channel' };
  let chFallback = (S.preset && (S.preset.styleLong || S.preset.styleId)) || null;
  if (chFallback === SCRIPT_STYLE_ID) chFallback = null;   // 채널 기본이 「대본스타일」이면 폴백할 고정 스타일이 없다(렌더러가 만들기 전에 묻는다)
  const ss = pr && pr.scriptStyle;
  if (!ss || !ss.id) return { id: chFallback, from: 'channel', missing: true };
  const SS = require('./core/style-store');
  let st = SS.getById(ss.id);
  if (!st && ss.name) { const same = SS.loadAll().filter((x) => x.name === ss.name); if (same.length === 1) st = same[0]; }
  if (!st) return { id: chFallback, from: 'channel', unknown: ss };
  return { id: st.id, from: 'script', name: st.name };
}
// 🔀 단계 버튼(작업 순서 전체 · __item)의 그림 스타일 — 헤더와 다른 채널 대본이면 그 채널 화풍(core/queue-channel 같은 규칙 · v0.9.41)
//   args.headerPresetName 이 없으면(대본 머리 버튼·옛 호출) 넘어온 styleId 그대로.
function _stageStyle(args) {
  const req = args.styleId != null ? args.styleId : null;
  if (!args.__item) return req;
  const ov = args.headerPresetName ? require('./core/queue-channel').channelOverrides(S.preset, args.headerPresetName) : {};
  return _queueItemStyle(req, args, ov, S.parsed && S.parsed.projects && S.parsed.projects[0]);
}
// 📜 작업 순서(여러 대본)의 대본 하나가 쓸 그림 스타일 — run-batch · 단계 버튼 한 곳(v0.9.64 · 로이 2026-10-17 「대본마다 자기 화풍」)
//   헤더가 「📜 대본스타일」이고 이 대본에 🎨 줄이 있으면 = 그 줄(다른 채널 대본이어도 · 시작 때 고른 대체 스타일도 덮지 않는다).
//   그 밖: 다른 채널 대본이면 그 채널 화풍 → 🎨 줄 없는 대본이면 시작 때 팝업에서 고른 대체(`styleFallback`) → 헤더 값.
//   (예전엔 지금 보는 대본에 🎨 줄이 없어 팝업에서 고른 스타일이 큐의 **모든** 대본을 덮었다.)
function _queueItemStyle(req, src, ov, pr) {
  if (req === SCRIPT_STYLE_ID && resolveScriptStyle(pr, SCRIPT_STYLE_ID).from === 'script') return SCRIPT_STYLE_ID;
  if (ov && 'styleId' in ov) return ov.styleId;
  if (req === SCRIPT_STYLE_ID && src && Object.prototype.hasOwnProperty.call(src, 'styleFallback')) return src.styleFallback;
  return req;
}
function effStyleId(requested, logf, pr) {
  const p = pr || (S.parsed && S.parsed.projects && S.parsed.projects[0]);
  const r = resolveScriptStyle(p, requested);
  const lg = logf || log;
  const key = (S.scriptPath || '') + '|' + (p && p.scriptStyle ? p.scriptStyle.raw : '') + '|' + (requested || '');
  if (!_styleWarned.has(key)) {
    if (r.unknown) { _styleWarned.add(key); lg(`⚠ 대본의 🎨 화풍 「${r.unknown.raw}」 — 이런 스타일 id 가 없습니다. 채널 화풍(${r.id || '없음'})으로 그립니다(이미지 ✎ 스타일 목록의 id 를 확인하세요)`); }
    else if (r.missing) { _styleWarned.add(key); lg(`⚠ 「📜 대본스타일」인데 이 대본에 🎨 화풍 줄이 없습니다 — 채널 화풍(${r.id || '없음'})으로 그립니다`); }
    else if (r.from === 'script') { _styleWarned.add(key); lg(`🎨 화풍 = 대본 「${r.name}」(${r.id})`); }
  }
  return r.id;
}
// 🪶 이 그룹이 **자기 그림**을 받는 순간(파일 교체 · 🔄 · AI 이미지/비디오) — 이 그룹을 **통째로 덮던** 앞 그룹의 범위를 soft 로 바꾼다.
//   soft 범위는 자기 그림이 있는 그룹 앞에서 멈추므로 새 그림이 보인다(로이 2026-09-30: 나눈 뒤 그룹에 교체한 그림이 안 보였다).
//   v0.5.87~89 의 ✂ 분할은 soft 표시 없이 범위를 늘렸다 → 이 길로 옛 작업본도 풀린다. 일부만 걸친 범위(손으로 늘린 겹침)는 그대로.
function _softenCoverOf(pr, g) {
  if (!pr || !g || !(g.sentenceIds || []).length) return 0;
  const VS = require('./core/visual-span');
  const c = VS.orderOf(pr);
  const gi = pr.groups.indexOf(g);
  const a = c.pos.get(g.sentenceIds[0]), b = c.pos.get(g.sentenceIds[g.sentenceIds.length - 1]);
  let n = 0;
  pr.groups.forEach((A, ai) => {
    if (ai === gi || !A.visSpan || A.visSpan.soft) return;
    const r = VS.effRange(pr, ai, c); if (!r) return;
    if (r.a <= a && r.b >= b && ai < gi) { A.visSpan = { ...A.visSpan, soft: true }; n++; log(`🪶 G${A.num} 그림이 G${g.num} 를 덮고 있었습니다 — G${g.num} 에 자기 그림이 생겨 G${A.num} 그림은 그 앞까지만 보입니다`); }
  });
  return n;
}
function _inDir(file, dir) {
  try {
    const f = path.resolve(file), d = path.resolve(dir);
    return f.toLowerCase().startsWith(d.toLowerCase() + path.sep);
  } catch { return false; }
}
// mediaDir 안에서 주어진 확장자 파일만 지운다(고아 파일·업스케일본 NN_1080.mp4 까지 정리).
//   ⚠ BGM(bgm_*.wav/mp3)은 확장자가 달라 걸리지 않는다.
function _wipeByExt(dir, re) {
  let n = 0;
  try {
    if (!fs.existsSync(dir)) return 0;
    for (const f of fs.readdirSync(dir)) {
      if (!re.test(f)) continue;
      try { fs.unlinkSync(path.join(dir, f)); n++; } catch {}
    }
  } catch {}
  return n;
}

// 이미지 일괄 삭제 — 파일 + 캐시 항목 + 화면 표시. (영상은 건드리지 않는다)
ipcMain.handle('delete-images', async (_e, args = {}) => {
  if (!S.parsed || !S.parsed.projects) { log('열린 대본이 없습니다.'); return currentDTO(); }
  const { styleId: _styleArg = null, imgEngine = null } = args;
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선(캐시 키도 같은 값)
  const MC = require('./core/media-cache');
  let files = 0, kept = 0, cached = 0;
  for (const pr of S.parsed.projects) {
    const mediaDir = S.outRoot ? shortsDirs(S.outRoot, pr.shortsNum).media : null;
    for (const g of pr.groups) {
      // 캐시 항목 삭제 — 이번 실행에서 쓴 키(_imgCacheKey) + 현재 스타일·엔진으로 계산한 키(재시작 후 대비)
      const keys = [];
      if (g._imgCacheKey) keys.push(g._imgCacheKey);
      if (g.imagePrompt && g.imagePrompt.trim()) keys.push(MC.imageKey(g.imagePrompt, styleId || '', pr.aspect || '9:16', imgEngine));
      for (const k of new Set(keys)) { try { if (MC.get(k)) { MC.del(k); cached++; } else MC.del(k); } catch {} }
      g._imgCacheKey = null;
      if (g.imagePath) {
        if (mediaDir && _inDir(g.imagePath, mediaDir)) { try { fs.unlinkSync(g.imagePath); files++; } catch {} }
        else kept++;  // 출력 폴더 밖(일괄첨부 원본 등) — 참조만 끊는다
      }
      g.imagePath = null; g.imageStatus = 'idle';
      g.imageCleared = true; // 다음 만들기에서 캐시로 되살아나지 않게 (스냅샷에도 저장됨)
    }
    if (mediaDir) files += _wipeByExt(mediaDir, /\.(png|jpe?g|webp|bmp|gif)$/i); // 참조가 끊긴 고아 파일까지
  }
  const vidLeft = S.parsed.projects.reduce((a, pr) => a + pr.groups.filter((g) => g.videoPath).length, 0);
  log(`🗑 이미지 삭제 완료 — 파일 ${files}개 + 재활용캐시 ${cached}개 삭제${kept ? ` (외부 첨부 ${kept}개는 참조만 해제, 원본 파일 유지)` : ''}. (다음 생성은 전부 새로 만듭니다)`
    + (vidLeft ? ` · ℹ 영상이 있는 그룹 ${vidLeft}개는 영상이 그대로라 그 첫 화면이 그림처럼 보입니다 — 영상은 비디오 메뉴의 🗑 로 지웁니다` : ''));
  pushDtoUpdate();
  return currentDTO();
});

// 비디오 일괄 삭제 — 파일 + 영상 캐시 항목 + 화면 표시. (이미지는 그대로 남는다 → 켄번스로 진행 가능)
ipcMain.handle('delete-videos', async () => {
  if (!S.parsed || !S.parsed.projects) { log('열린 대본이 없습니다.'); return currentDTO(); }
  let files = 0, kept = 0;
  for (const pr of S.parsed.projects) {
    const mediaDir = S.outRoot ? shortsDirs(S.outRoot, pr.shortsNum).media : null;
    for (const g of pr.groups) {
      // (영상 재활용 캐시는 옛 브라우저 영상 엔진만 썼다 — v1.0.49 에 엔진과 함께 지웠다)
      if (g.videoPath) {
        if (mediaDir && _inDir(g.videoPath, mediaDir)) { try { fs.unlinkSync(g.videoPath); files++; } catch {} }
        else kept++;  // 일괄첨부 원본 경로 — 지우면 사용자 원본이 사라진다
      }
      g.videoPath = null; g.videoStatus = 'idle'; g.videoSourceImage = null;
    }
    if (mediaDir) files += _wipeByExt(mediaDir, /\.(mp4|webm|mov|mkv|avi|m4v)$/i); // 업스케일본(NN_1080.mp4)·고아 파일까지
  }
  log(`🗑 비디오 삭제 완료 — 파일 ${files}개 삭제${kept ? ` (외부 첨부 ${kept}개는 참조만 해제, 원본 파일 유지)` : ''}. 이미지는 그대로 남습니다.`);
  pushDtoUpdate();
  return currentDTO();
});

ipcMain.handle('tts-build', (_e, args = {}) => enqueueTtsJob('전체 TTS 변환', async () => {
  { const _b = gpuBusyReason(); if (_b) { log(`⚠ ${_b} 중에는 음성변환을 할 수 없습니다. 끝난 뒤 다시 시도하세요.`); return { ok: false, error: 'gpu-busy' }; } }
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum = null, dry = false, presetName = null, speed = 1.15, force = false } = args;
  resetWorkAbort();
  const projects = S.parsed.projects.filter((p) => !shortsNum || p.shortsNum === shortsNum);
  const started = Date.now();
  if (!dry && !(await royGate(S.parsed, { what: '전체 TTS' }))) return { ok: false, error: 'roy-open' };   // 🟥 미확인 경험
  if (!dry) {
    S.preset = P.getPreset(presetName);
    if (!S.preset) throw new Error('프리셋을 찾을 수 없습니다.');
    const _pv = scriptVoicePreset(S.preset, S.parsed.projects[0]);
    log(`🎙 전체 TTS — ${voiceLabel(_pv)} · 배속 ${speed}x (${_pv.engine}) 연결 중…`);
    const { mgr, ok } = await P.makeTtsManager(log, _pv);
    if (!ok) throw new Error(`TTS 엔진 '${TtsEngines.resolveEngine(_pv)}' 미가동 (서버 또는 API 키 확인)`);
    S.ttsMgr = mgr;
  }

  S.timings.tts = (Date.now() - started) / 1000;
  for (const pr of S.parsed.projects) {
    if (shortsNum && pr.shortsNum !== shortsNum) continue;
    const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
    if (S.abort) { log('⏹ 중단됨'); break; }
    if (dry) { await P.fillSilentYield(pr, ttsDir, () => S.abort); log(`✓ ${prLabel(pr)} 무음 오디오`); }
    else { if (force) log(`🔁 ${prLabel(pr)} 전체 다시 변환 (기존 음성·캐시 무시)`); await P.fillTts(pr, scriptVoicePreset(S.preset, pr), S.ttsMgr, ttsDir, log, () => S.abort, speed, pushDtoUpdate, force); if (!S.abort) log(`✓ ${prLabel(pr)} 음성 변환 종료`); }
    pushDtoUpdate();
  }
  S.timings.tts = (Date.now() - started) / 1000;
  pushDtoUpdate();
  if (S.abort) throw new Error('TTS 중단됨 — 완료된 음성은 보존했습니다');
  if (projects.some((pr) => missingTtsNums(pr).length)) throw new Error('TTS 미완료 — 음성이 없는 문장이 있습니다');
  return P.toDTO(S.parsed);
}));

// 🎞 프리미어 XML 내보내기는 v0.9.39 에 뺐다(로이 2026-10-16 「버튼과 기능 제거」 · 옛 core/premiere-xml.js 삭제).

// ── 🎬 리모션 모드 — TSV 를 열어 그 파일명 그대로 mp3 를 만든다 ──
//   영상은 리모션이 만들고 이 앱은 **음성만** 담당한다(자막·이미지·비디오·.vrew 없음).
//   목소리·배속·시드는 **채널(프리셋)** 이 정한다 — 한 번 정하면 바꾸지 말 것(캐시 키라 전량 재합성).
const TSV = ED.optional('remotion', () => require('./core/tsv-tts'));
const TSVIMG = ED.optional('remotion', () => require('./core/tsv-images'));
// ── 🎬 리모션 작업 큐 — **강 여러 개를 한 번에** ─────────────────────────
//   로이(2026-08-27): "tsv 불러와 작업하는것이 1개만 할수 있네, 여러개도 할수 있도록" +
//   "대본TSV파일을 불러오면 그와 관련된 이미지 파일도 같이 불러와서 순차적으로 한번에".
//   🔑 **음성 TSV 하나 = 강 하나**이고, 같은 번호의 그림목록을 **자동으로 붙인다**.
//     `003_돈이_만들어지는_구조.tsv` ↔ `003_그림목록.tsv` — 앞 숫자가 유일한 열쇠다.
//   ⚠ `S.tsv`·`S.imgTsv` 는 **활성 강**을 가리킨다 — 기존 코드(미리듣기·만들기·폴더열기)가
//     그대로 동작하도록 남겨 둔 창구다. 큐를 건드릴 땐 반드시 `_remotionActivate` 로 맞춘다.
function _lecNum(p) {
  const m = path.basename(String(p || '')).match(/^(\d+)/);
  return m ? m[1] : '';
}
// 음성 TSV 에 짝이 되는 그림목록을 찾는다. 없으면 null(그 강은 음성만 만든다).
function _pairImageTsv(ttsPath, imgFolder) {
  const num = _lecNum(ttsPath);
  if (!num || !imgFolder) return null;
  let files = [];
  try { files = fs.readdirSync(imgFolder).filter((f) => /\.(tsv|txt)$/i.test(f)); } catch { return null; }
  const hit = files.find((f) => _lecNum(f) === num);
  return hit ? path.join(imgFolder, hit) : null;
}
// 활성 강 전환 — S.tsv/S.imgTsv 를 그 강으로 맞춘다(기존 경로가 이 둘만 본다).
function _remotionActivate(id) {
  const it = (S.tsvList || []).find((x) => x.id === id);
  if (!it) return null;
  S.tsvActiveId = id;
  S.tsv = it.ttsPath ? { path: it.ttsPath, rows: it.ttsRows } : null;
  S.imgTsv = it.imgPath ? { path: it.imgPath, rows: it.imgRows } : null;
  return it;
}
// 화면에 보낼 큐 모양(행 배열은 활성 강만 실어 보낸다 — 820행 × N 을 매번 나르지 않는다).
function _remotionDto() {
  const act = (S.tsvList || []).find((x) => x.id === S.tsvActiveId) || null;
  return {
    items: (S.tsvList || []).map((x) => ({
      id: x.id, num: x.num, ttsName: x.ttsName, imgName: x.imgName,
      ttsCount: x.ttsRows.length, imgCount: x.imgRows.length,
      ttsErrors: x.ttsErrors.length, imgErrors: x.imgErrors.length,
    })),
    activeId: S.tsvActiveId,
    active: act ? {
      id: act.id, name: act.ttsName || act.imgName, path: act.ttsPath, rows: act.ttsRows, errors: act.ttsErrors,
      hasTts: !!act.ttsPath,
      img: act.imgPath ? { name: act.imgName, path: act.imgPath, rows: act.imgRows, errors: act.imgErrors } : null,
    } : null,
  };
}

// 🎧 리모션 — 채널에서 목소리·배속·발음사전을 읽는다.
//   🔑 **전체 만들기와 미리듣기가 반드시 같은 값을 쓰게** 한 곳에 모은다. 여기가 갈리면
//     미리듣기로 들은 소리와 실제 결과가 달라져 미리듣기의 존재 이유가 사라진다.
function _remotionVoiceCfg(presetName, args = {}) {
  const preset = presetName ? P.getPreset(presetName) : S.preset;
  if (!preset) throw new Error('채널을 먼저 고르세요.');
  // 목소리 — 채널의 참조음성. `srv:<이름>` 이면 서버 공용 목소리다.
  const ref = preset.voiceCloneRefAudio || '';
  const voice = /^srv:/.test(ref) ? ref.slice(4) : '';
  if (!voice) throw new Error('채널 편집 → 🎙 음성 에서 서버 목소리(☁)를 고르세요.');
  // ⚠ 배속의 정본은 모드별 필드 `speedLong` 이다(`speed` 는 옛 단일 필드 = 사실상 방치값 — v0.3.25 참조).
  const speed = Number(preset.speedLong != null && preset.speedLong !== '' ? preset.speedLong : preset.speed) || 1;
  // 🔑 발음사전은 **채널에 저장된 것이 기본**이다. 매번 손으로 고르면 언젠가 한 번 빠지고,
  //   사전 없이 합성된 것은 캐시 키가 달라 나중에 물릴 때 **그 TSV 전체가 재합성**된다.
  const dictPath = args.dictPath || preset.dictPath || '';
  let dict = [];
  if (dictPath) {
    if (!fs.existsSync(dictPath)) throw new Error('발음사전 파일이 없습니다 — ' + dictPath);
    dict = TSV.parseDictMd(fs.readFileSync(dictPath, 'utf8'));
  }
  const seed = preset.seed != null && preset.seed !== '' ? preset.seed : undefined;
  return { preset, voice, speed, dict, dictPath, seed };
}

ipcMain.handle('remotion-open-tsv', async (_e, args = {}) => {
  const preset = args.presetName ? P.getPreset(args.presetName) : S.preset;
  const defPath = (preset && preset.scriptFolder) || undefined;
  const r = await dialog.showOpenDialog(win, {
    title: '대본 TSV 열기 — 여러 개 고를 수 있습니다 (한 줄에 「파일명<탭>문장」)',
    defaultPath: defPath,
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'TSV', extensions: ['tsv', 'txt'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  // 파일 선택 순서는 OS 마다 제각각이다 → **파일명 자연정렬**로 큐 순서를 예측 가능하게(대본 열기와 같은 정책).
  const files = [...r.filePaths].sort((a, b) =>
    path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
  const imgFolder = (preset && preset.imgTsvFolder) || '';
  S.tsvList = [];
  let paired = 0;
  for (const file of files) {
    let parsed;
    try { parsed = TSV.parseTsv(fs.readFileSync(file, 'utf8')); }
    catch (e) { log(`⚠ TSV 를 읽지 못했습니다 — ${path.basename(file)} (${e.message})`); continue; }
    const it = {
      id: 'lec_' + S.tsvList.length + '_' + _lecNum(file),
      num: _lecNum(file),
      ttsPath: file, ttsName: path.basename(file), ttsRows: parsed.rows, ttsErrors: parsed.errors,
      imgPath: null, imgName: '', imgRows: [], imgErrors: [],
    };
    // 🔑 짝 그림목록 자동 연결 — 채널의 「그림목록 폴더」에서 같은 번호를 찾는다.
    const ip = _pairImageTsv(file, imgFolder);
    if (ip) {
      try {
        const ipar = TSVIMG.parseImageTsv(fs.readFileSync(ip, 'utf8'));
        it.imgPath = ip; it.imgName = path.basename(ip); it.imgRows = ipar.rows; it.imgErrors = ipar.errors;
        paired++;
      } catch (e) { log(`⚠ 그림목록을 읽지 못했습니다 — ${path.basename(ip)} (${e.message})`); }
    }
    S.tsvList.push(it);
    log(`📄 ${it.ttsName} · 🎤 ${it.ttsRows.length}행`
      + (it.imgPath ? ` · 🖼 ${it.imgName} ${it.imgRows.length}장` : ' · 🖼 (짝 없음)')
      + (it.ttsErrors.length || it.imgErrors.length ? ` · ⚠ 오류 ${it.ttsErrors.length + it.imgErrors.length}건` : ''));
    for (const e of it.ttsErrors.slice(0, 5)) log(`   음성 ${e.line}행: ${e.message}`);
    for (const e of it.imgErrors.slice(0, 5)) log(`   그림 ${e.line}행: ${e.message}`);
  }
  if (!S.tsvList.length) throw new Error('읽을 수 있는 TSV 가 없습니다.');
  _remotionActivate(S.tsvList[0].id);
  const tot = S.tsvList.reduce((a, x) => a + x.ttsRows.length, 0);
  const timg = S.tsvList.reduce((a, x) => a + x.imgRows.length, 0);
  log(`📂 ${S.tsvList.length}강 열림 — 🎤 ${tot}행 · 🖼 ${timg}장 (그림 짝 ${paired}/${S.tsvList.length})`);
  if (!imgFolder) log('   ⚠ 채널에 「그림목록 폴더」가 없어 그림을 자동으로 붙이지 못했습니다 (채널 편집 → 📁 폴더)');
  return _remotionDto();
});

// 활성 강 전환 — 표에 무엇을 보일지, 개별 버튼이 무엇을 대상으로 할지 정한다.
ipcMain.handle('remotion-select-tsv', (_e, args = {}) => {
  if (!_remotionActivate(args.id)) throw new Error('그 강을 찾지 못했습니다 — TSV 를 다시 여세요.');
  return _remotionDto();
});

async function _runRemotionTtsCore(args = {}) {
  if (!S.tsv || !S.tsv.rows.length) throw new Error('이 강에는 음성 TSV 가 없습니다 — 「📄 대본 TSV 열기」로 여세요.');
  const { preset, voice, speed, dict, dictPath, seed } = _remotionVoiceCfg(args.presetName, args);
  const outRoot = preset.outLong || preset.outputFolder;
  if (!outRoot) throw new Error('채널 편집 → 📁 폴더 에서 「MP3 출력」 폴더를 정하세요.');
  const base = path.basename(S.tsv.path).replace(/\.(tsv|txt)$/i, '');
  const outDir = path.join(outRoot, _safeFolder(base));

  S.abort = false;
  log(`🎤 리모션 TTS — ${S.tsv.rows.length}행 · 배속 ${speed} · 목소리 ${voice}`);
  log(`   출력 ${outDir}`);
  if (dict.length) log(`   발음사전 ${dict.length}항목 — ${path.basename(dictPath)}`);
  else if (dictPath) log(`   ⚠ 발음사전을 읽었지만 항목이 0개입니다 — 표 형식을 확인하세요 (${dictPath})`);
  else {
    log('   ⚠ 발음사전 없이 합성합니다 — 나중에 사전을 물리면 이 TSV 전체가 다시 합성됩니다.');
    log('     (채널 편집 → 📁 폴더 → 「발음사전」 에서 지정하세요)');
  }
  try {
    const r = await withAwake('리모션 TTS', async () => TSV.runTsvBatch({
      rows: S.tsv.rows, outDir, ttsMgr: (await P.makeTtsManager(log, preset.engine || 'omnivoice')).mgr,
      voice, speed, seed,
      trim: args.trim !== false, dict, force: !!args.force,
      onLine: (m) => log(m),
      onProgress: (i, n, st) => { try { win.webContents.send('remotion-progress', Object.assign({ i, n }, st || {})); } catch {} },
      abortSignal: () => S.abort,
    }));
    log(`✅ 리모션 TTS — 만듦 ${r.made} · 건너뜀 ${r.skipped} · 실패 ${r.failed.length} / 전체 ${r.total}`
      + ` · ${_dur(r.totalDurationSec)}`
      + (r.totalTrimmedSec ? ` (무음 ${r.totalTrimmedSec.toFixed(1)}초 제거)` : ''));
    // RTF = 생성시간 ÷ 음성길이(낮을수록 빠름) — 롱폼 카드의 그 지표와 같은 정의.
    //   단계별 평균을 함께 찍는다: 느릴 때 어디가 병목인지 로그만 보고 알 수 있다.
    if (r.rtf != null) {
      const s = r.stageSec;
      const etc = Math.max(0, r.perSentenceSec - s.tts - s.trim - s.mp3);
      log(`   ⏱ RTF ${r.rtf.toFixed(2)} · 문장당 ${r.perSentenceSec.toFixed(2)}초`
        + ` (합성 ${s.tts.toFixed(2)} · 트림 ${s.trim.toFixed(2)} · mp3 ${s.mp3.toFixed(2)} · 기타 ${etc.toFixed(2)})`);
    }
    if (r.failed.length) log(`   ⚠ 실패 목록: ${r.failedPath}`);
    // ⛔ 끝났다고 탐색기를 자동으로 열지 않는다 — 여러 번 돌리면 창이 쌓인다(v0.2.99 에서 롱폼이
    //   이미 폐지한 것). 화면 위의 「📁 출력 폴더」 버튼으로 필요할 때 연다.
    return { ok: true, outDir, ...r };
  } catch (e) {
    log(`❌ 리모션 TTS 실패 — ${e.message}`);
    throw e;
  }
}
ipcMain.handle('remotion-run-tts', (_e, args = {}) => enqueueTtsJob('리모션 TTS', () => _runRemotionTtsCore(args)));

// ── 🖼 그림목록 TSV → 로컬 ComfyUI 일괄 생성 ────────────────────────
//   강의 영상(D:\비즈니스PT)처럼 장면마다 그림이 필요한 작업용. 음성 TSV 와 짝을 이룬다.
//   🔑 **프롬프트를 손대지 않는다** — 스타일까지 포함된 완성 프롬프트를 그대로 넘긴다.
//     여기서 뭔가 덧붙이면 그림체가 두 곳에서 관리되어 76강을 가는 동안 반드시 어긋난다
//     (로이 결정 2026-08-27: 스타일은 대본 만드는 쪽이 관리한다).
//   🔑 **시드를 고정한다** — 같은 그림을 다시 뽑아야 할 때가 있다(대본 쪽 요청).
const REMOTION_IMAGE_SEED = 20260826;
const REMOTION_IMAGE_DIMS = { w: 1024, h: 1024 };
ipcMain.handle('remotion-open-image-tsv', async (_e, args = {}) => {
  const preset = args.presetName ? P.getPreset(args.presetName) : S.preset;
  // 🔑 기본 폴더는 채널의 「그림목록 폴더」다 — 음성 TSV 와 다른 곳에 산다.
  //   예전엔 scriptFolder(음성 TSV 폴더)를 열어 「설정했는데 다른 폴더가 나온다」고 불렸다.
  const defPath = (preset && (preset.imgTsvFolder || preset.scriptFolder)) || undefined;
  const r = await dialog.showOpenDialog(win, {
    title: '그림 TSV 열기 — 경로·장면·한글·positive·negative (여러 개 가능)',
    defaultPath: defPath,
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'TSV', extensions: ['tsv', 'txt'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  // 파일 선택 순서는 OS 마다 제각각 → 이름 자연정렬(대본 TSV 열기와 같은 정책).
  const files = [...r.filePaths].sort((a, b) =>
    path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
  if (!Array.isArray(S.tsvList)) S.tsvList = [];
  let firstId = null;
  for (const file of files) {
    let parsed;
    try { parsed = TSVIMG.parseImageTsv(fs.readFileSync(file, 'utf8')); }
    catch (e) { log(`⚠ 그림목록을 읽지 못했습니다 — ${path.basename(file)} (${e.message})`); continue; }
    const num = _lecNum(file);
    // 🔑 어디에 붙일지는 **앞 숫자**가 정한다 — 자동 연결과 같은 열쇠를 쓴다.
    //   ① 같은 번호의 강이 열려 있으면 거기에 붙인다(003_그림목록 ↔ 003_…).
    //   ② **번호가 없는 파일**은 활성 강에 붙인다 — 짝을 못 찾았을 때의 수동 보정.
    //   ③ 번호가 있는데 맞는 강이 없으면 **그림만 있는 강**을 새로 만든다 = 음성 없이 그림만 만드는 자리.
    //   ⛔ ②를 「번호가 안 맞아도 한 개면 활성에」로 넓히면, 777 그림목록을 열었을 때 엉뚱한 003 강에
    //     조용히 붙어 다른 강의 그림을 만들게 된다.
    let it = num ? S.tsvList.find((x) => x.num === num) : null;
    if (!it && !num) it = S.tsvList.find((x) => x.id === S.tsvActiveId) || null;
    let made = false;
    if (!it) {
      it = {
        id: 'lec_' + S.tsvList.length + '_' + (num || 'img'),
        num,
        ttsPath: null, ttsName: '', ttsRows: [], ttsErrors: [],
        imgPath: null, imgName: '', imgRows: [], imgErrors: [],
      };
      S.tsvList.push(it);
      made = true;
    }
    it.imgPath = file; it.imgName = path.basename(file);
    it.imgRows = parsed.rows; it.imgErrors = parsed.errors;
    if (!firstId) firstId = it.id;
    log(`🖼 그림 TSV — ${it.imgName} · ${parsed.rows.length}장`
      + (parsed.headerSkipped ? ' (헤더 1줄 건너뜀)' : '')
      + (made ? ' (그림만 만드는 강)' : ` → ${it.ttsName || '(음성 없음)'} 에 연결`)
      + (parsed.errors.length ? ` · ⚠ 오류 ${parsed.errors.length}건` : ''));
    for (const e of parsed.errors.slice(0, 10)) log(`   ${e.line}행: ${e.message}`);
  }
  if (!firstId) throw new Error('읽을 수 있는 그림 TSV 가 없습니다.');
  _remotionActivate(firstId);
  return _remotionDto();
});

// 🧰 리모션 제작 도구(v0.7.86 · 로이 2026-10-10) — 리모션 화면의 「그림 도구」·「영상 도구」 값을 **그 실행에만** 쓴다.
//   🔑 롱폼 헤더·ComfyUI 설정 파일은 바꾸지 않는다(예전엔 헤더에서 고른 활성 워크플로를 그대로 따라가 강의 그림체가
//   롱폼 선택에 끌려갔다). 값 = 'gemini' | `comfy::<local|cloud>::<워크플로>` | '' (= 예전처럼 설정의 활성 워크플로).
function _comfyCfgFor(mod, sel) {
  const cfg = mod.loadConfig();
  const m = /^comfy::(?:(local|cloud)::)?([\s\S]*)$/.exec(String(sel || ''));
  if (m) {
    if (m[2]) cfg.workflowPath = m[2];
    if (m[1]) { cfg.cloud = m[1] === 'cloud'; cfg.baseUrl = cfg.cloud ? (cfg.cloudBaseUrl || 'https://cloud.comfy.org') : (cfg.localBaseUrl || 'http://127.0.0.1:8188'); }
  }
  return cfg;
}
function _remotionImgTool(sel) {
  if (sel === 'gemini') {
    const GI = require('./core/gemini-image');
    return { kind: 'gemini', local: false, label: `🍌 나노바나나(${GI.loadConfig().model})`,
      // runImageBatch 가 부르는 모양(textToImage)에 맞춘 어댑터 — 이름(확장자)은 TSV 1번 칸 그대로 지킨다
      eng: { async textToImage({ prompt, outputPath }) {
        const want = path.extname(outputPath).toLowerCase();
        const r = await GI.generateImageToFile({ prompt, aspect: '1:1', outPathNoExt: outputPath.replace(/\.[^.\\/]+$/, '') });
        if (!r.ok) return { success: false, error: r.error };
        if (path.extname(r.path).toLowerCase() !== want) {   // jpg 로 왔는데 TSV 는 .png → 바꿔 저장(리모션이 그 이름으로 찾는다)
          const ff = require('./core/media-utils').getFfmpegPath();
          await new Promise((res, rej) => require('child_process').execFile(ff, ['-y', '-loglevel', 'error', '-i', r.path, outputPath], (e) => (e ? rej(e) : res())));
          try { fs.rmSync(r.path, { force: true }); } catch {}
        }
        return { success: true, imagePath: outputPath, negApplied: false };
      } } };
  }
  const CI = require('./core/comfy-image');
  const cfg = _comfyCfgFor(CI, sel);
  const wfName = path.basename(cfg.workflowPath || '').replace(/\.json$/i, '') || '(워크플로 미지정)';
  return { kind: 'comfy', local: !cfg.cloud, cfg, label: `${cfg.cloud ? '☁ 클라우드' : '🖥 로컬'}(${wfName})`, eng: new CI.ComfyImage(cfg, log) };
}
function _remotionVidTool(sel) {
  if (!sel || sel === 'none') return null;
  const CV = require('./core/comfy-video');
  const cfg = _comfyCfgFor(CV, sel);
  if (!cfg.workflowPath || !fs.existsSync(cfg.workflowPath)) return null;
  const wfName = path.basename(cfg.workflowPath).replace(/\.json$/i, '');
  return { kind: 'comfy', local: !cfg.cloud, cfg, label: `${cfg.cloud ? '☁ 클라우드' : '🖥 로컬'}(${wfName})`, eng: new CV.ComfyVideo(cfg, log) };
}
const _remotionLanes = (tool, base) => (tool && tool.local ? [...base, 'localGpu'] : base);

// ⚠ 로컬 ComfyUI 는 TTS·롱폼 이미지와 **같은 3060** 을 쓴다 → 고른 도구가 로컬이면 localGpu 레인을 잡아
//   동시에 돌지 않게 한다(_remotionLanes — 헤더 설정이 아니라 **고른 도구**로 판정).
async function _runRemotionImagesCore(args = {}) {
  if (!S.imgTsv || !S.imgTsv.rows.length) throw new Error('먼저 그림목록 TSV 를 여세요.');
  const preset = args.presetName ? P.getPreset(args.presetName) : S.preset;
  if (!preset) throw new Error('채널을 먼저 고르세요.');
  const outRoot = preset.outImages;
  if (!outRoot) throw new Error('채널 편집 → 📁 폴더 에서 「이미지 출력」 폴더를 정하세요.');

  const tool = _remotionImgTool(args.imgTool);
  const cfg = tool.cfg || { cloud: true };
  const eng = tool.eng;

  // 🖥 로컬이면 꺼져 있어도 켜서 기다린다(롱폼 이미지와 같은 방어선).
  if (tool.kind === 'comfy' && !cfg.cloud) {
    const lc = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
    if (!lc.ok) throw new Error(lc.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    // 🔎 느려질 조건을 미리 알린다(중복 서버·RAM 부족) — 막지 않고 경고만 한다.
    try {
      const d = await require('./core/comfy-perf').diagnoseLocal({ baseUrl: eng.baseUrl });
      for (const w of d.warnings) log('  ' + w);
    } catch {}
  }

  const rows = Array.isArray(args.only) && args.only.length
    ? S.imgTsv.rows.filter((r) => args.only.includes(r.rel))
    : S.imgTsv.rows;
  S.abort = false;
  log(`🖼 리모션 그림 — ${rows.length}장 · ${REMOTION_IMAGE_DIMS.w}x${REMOTION_IMAGE_DIMS.h}`
    + ` · 시드 ${REMOTION_IMAGE_SEED} · ${tool.label}`);
  log(`   출력 ${outRoot}`);
  try {
    const r = await withAwake('리모션 그림 생성', async () => TSVIMG.runImageBatch({
      rows, outRoot, engine: eng,
      seed: REMOTION_IMAGE_SEED, dims: REMOTION_IMAGE_DIMS, force: !!args.force,
      onLine: (m) => log('   ' + m),
      onProgress: (i, nn, st) => { try { win.webContents.send('remotion-progress', Object.assign({ i, n: nn, images: true }, st || {})); } catch {} },
      abortSignal: () => S.abort,
    }));
    log(`✅ 리모션 그림 — 만듦 ${r.made} · 건너뜀 ${r.skipped} · 실패 ${r.failed.length} / 전체 ${r.total}`
      + (r.perImageSec ? ` · 장당 ${r.perImageSec.toFixed(1)}초` : '') + ` · 전체 ${_dur(r.elapsedSec)}`);
    if (r.failed.length) r.failed.slice(0, 10).forEach((f) => log(`   ✗ ${f.rel} — ${f.reason}`));
    // ⛔ 끝났다고 탐색기를 자동으로 열지 않는다 — 「📁 그림 폴더」 버튼으로 연다(음성과 같은 정책).
    return { ok: true, outRoot, ...r };
  } catch (e) {
    log(`❌ 리모션 그림 실패 — ${e.message}`);
    throw e;
  }
}
ipcMain.handle('remotion-run-images', (_e, args = {}) =>
  _runOnLanes(_remotionLanes(_remotionImgTool(args.imgTool), ['image']), '리모션 그림 생성', () => _runRemotionImagesCore(args)));

// 🎬 리모션 영상 — 그림 TSV 6번 칸(영상 지시문)이 있는 장면만, 그 그림으로 i2v → 같은 이름 .mp4(로이 2026-10-10).
const REMOTION_VIDEO_SEC = 5;
async function _runRemotionVideosCore(args = {}) {
  if (!S.imgTsv || !S.imgTsv.rows.length) throw new Error('먼저 그림목록 TSV 를 여세요.');
  const preset = args.presetName ? P.getPreset(args.presetName) : S.preset;
  if (!preset || !preset.outImages) throw new Error('채널 편집 → 📁 폴더 에서 「이미지 출력」 폴더를 정하세요.');
  const tool = _remotionVidTool(args.vidTool);
  if (!tool) throw new Error('영상 도구를 고르세요(리모션 화면 「영상 도구」 · ComfyUI 비디오 워크플로가 등록돼 있어야 합니다).');
  const rows = (Array.isArray(args.only) && args.only.length ? S.imgTsv.rows.filter((r) => args.only.includes(r.rel)) : S.imgTsv.rows).filter((r) => r.video);
  if (!rows.length) { log('🎬 리모션 영상 — 영상 지시문(그림 TSV 6번 칸)이 있는 장면이 없습니다'); return { ok: true, total: 0, made: 0 }; }
  if (tool.local) {
    const lc = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: tool.eng.baseUrl, log });
    if (!lc.ok) throw new Error(lc.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    await awaitForeignTtsIdle('리모션 영상 생성', log);
    await tool.eng.freeMemory();
  }
  S.abort = false;
  log(`🎬 리모션 영상 — ${rows.length}개 · ${REMOTION_VIDEO_SEC}초 · ${tool.label}`);
  try {
    const r = await withAwake('리모션 영상 생성', async () => TSVIMG.runVideoBatch({
      rows, outRoot: preset.outImages, engine: tool.eng, durationSec: REMOTION_VIDEO_SEC, force: !!args.force,
      onLine: (m) => log('   ' + m),
      onProgress: (i, nn) => { try { win.webContents.send('remotion-progress', { i, n: nn, videos: true }); } catch {} },
      abortSignal: () => S.abort,
    }));
    log(`✅ 리모션 영상 — 만듦 ${r.made} · 건너뜀 ${r.skipped}` + (r.noImage ? ` · 그림 없음 ${r.noImage}` : '') + ` · 실패 ${r.failed.length} / 전체 ${r.total}`
      + (r.perVideoSec ? ` · 개당 ${r.perVideoSec.toFixed(1)}초` : '') + ` · 전체 ${_dur(r.elapsedSec)}`);
    if (r.failed.length) r.failed.slice(0, 10).forEach((f) => log(`   ✗ ${f.rel} — ${f.reason}`));
    return { ok: true, ...r };
  } finally { if (tool.local) { try { await tool.eng.freeMemory(); } catch {} } }
}
ipcMain.handle('remotion-run-videos', (_e, args = {}) =>
  _runOnLanes(_remotionLanes(_remotionVidTool(args.vidTool), ['image']), '리모션 영상 생성', () => _runRemotionVideosCore(args)));

// ▶ **전체 만들기** — 열어 둔 모든 강을 순서대로. 「전 강 음성 → 전 강 그림」 2패스다.
//   🔑 강마다 음성·그림을 번갈면 **GPU 에서 모델이 그만큼 스왑**된다(OmniVoice ↔ ComfyUI).
//     롱폼 큐가 「전 항목 이미지 → 전 항목 비디오」로 가는 것과 같은 이유다(v0.1.68).
//   ⚠ 여기서 레인을 잡지 않는다 — 각 단계가 스스로 enqueueTtsJob/enqueueImageJob 을 탄다.
//     여기서 잡으면 자기 자신을 기다려 **교착**된다(enqueueImageJob 과 같은 규칙).
ipcMain.handle('remotion-run-all', async (_e, args = {}) => {
  if (!S.tsvList || !S.tsvList.length) throw new Error('먼저 TSV 를 여세요 (대본 또는 그림).');
  const keep = S.tsvActiveId;
  S.abort = false;
  const withTts = S.tsvList.filter((x) => x.ttsRows.length);
  const withImg = S.tsvList.filter((x) => x.imgRows.length);
  // 🎬 영상은 「영상 도구」를 골랐고 6번 칸(영상 지시문)이 있는 강만 — 그림이 끝난 뒤 세 번째 패스
  const vidTool = _remotionVidTool(args.vidTool);
  const withVid = vidTool ? S.tsvList.filter((x) => x.imgRows.some((r) => r.video)) : [];
  log(`▶ 전체 만들기 — ${S.tsvList.length}강 · 🎤 ${withTts.length}개 · 🖼 ${withImg.length}개` + (vidTool ? ` · 🎬 ${withVid.length}개` : ''));
  const imgLanes = _remotionLanes(_remotionImgTool(args.imgTool), ['image']);
  const done = { tts: 0, img: 0, vid: 0, fail: [] };
  try {
    for (const it of withTts) {
      if (S.abort) { log('⏹ 중단 — 남은 음성은 건너뜁니다'); break; }
      _remotionActivate(it.id);
      try { win.webContents.send('remotion-active', _remotionDto()); } catch {}
      log(`🎤 [${done.tts + 1}/${withTts.length}] ${it.ttsName}`);
      try { await enqueueTtsJob('리모션 TTS', () => _runRemotionTtsCore(args)); done.tts++; }
      catch (e) { done.fail.push(it.ttsName + ' (음성) — ' + e.message); }
    }
    for (const it of withImg) {
      if (S.abort) { log('⏹ 중단 — 남은 그림은 건너뜁니다'); break; }
      _remotionActivate(it.id);
      try { win.webContents.send('remotion-active', _remotionDto()); } catch {}
      log(`🖼 [${done.img + 1}/${withImg.length}] ${it.imgName}`);
      try { await _runOnLanes(imgLanes, '리모션 그림 생성', () => _runRemotionImagesCore(args)); done.img++; }
      catch (e) { done.fail.push(it.imgName + ' (그림) — ' + e.message); }
    }
    for (const it of withVid) {
      if (S.abort) { log('⏹ 중단 — 남은 영상은 건너뜁니다'); break; }
      _remotionActivate(it.id);
      try { win.webContents.send('remotion-active', _remotionDto()); } catch {}
      log(`🎬 [${done.vid + 1}/${withVid.length}] ${it.imgName}`);
      try { await _runOnLanes(_remotionLanes(vidTool, ['image']), '리모션 영상 생성', () => _runRemotionVideosCore(args)); done.vid++; }
      catch (e) { done.fail.push(it.imgName + ' (영상) — ' + e.message); }
    }
  } finally {
    if (keep) _remotionActivate(keep);
  }
  log(`✅ 전체 만들기 끝 — 🎤 ${done.tts}/${withTts.length} · 🖼 ${done.img}/${withImg.length}` + (vidTool ? ` · 🎬 ${done.vid}/${withVid.length}` : '')
    + (done.fail.length ? ` · ✗ 실패 ${done.fail.length}` : ''));
  for (const f of done.fail) log(`   ✗ ${f}`);
  return { ok: true, ...done, dto: _remotionDto() };
});

// 📁 출력 폴더 열기 — 만들기가 끝날 때 자동으로 열지 않으므로(창이 쌓인다) 버튼으로 연다.
//   TSV 를 열었으면 그 TSV 폴더로, 아직 안 만들어졌으면 MP3 출력 뿌리로 연다.
ipcMain.handle('remotion-open-out', async (_e, args = {}) => {
  const preset = args.presetName ? P.getPreset(args.presetName) : S.preset;
  if (!preset) throw new Error('채널을 먼저 고르세요.');
  // 🖼 그림 쪽은 뿌리가 다르다(채널의 「이미지 출력」). 하위 폴더는 TSV 1번 칸이 정하므로 뿌리를 연다.
  if (args.kind === 'images') {
    const root = preset.outImages;
    if (!root) throw new Error('채널 편집 → 📁 폴더 에서 「이미지 출력」 폴더를 정하세요.');
    if (!fs.existsSync(root)) throw new Error('폴더가 없습니다 — ' + root);
    shell.openPath(root);
    return root;
  }
  const outRoot = preset.outLong || preset.outputFolder;
  if (!outRoot) throw new Error('채널 편집 → 📁 폴더 에서 「MP3 출력」 폴더를 정하세요.');
  let dir = outRoot;
  if (S.tsv && S.tsv.path) {
    const base = path.basename(S.tsv.path).replace(/\.(tsv|txt)$/i, '');
    const d = path.join(outRoot, _safeFolder(base));
    if (fs.existsSync(d)) dir = d;   // 아직 안 만들었으면 뿌리를 연다(없는 폴더를 열면 오류만 난다)
  }
  if (!fs.existsSync(dir)) throw new Error('폴더가 없습니다 — ' + dir);
  shell.openPath(dir);
  return dir;
});

// 🎓 강의 HTML 굽기(2.0 덧붙임4 ㊿ · v1.0.34) — 리모션 모드를 넓힌다: 화면표(TSV) + 이 강의 mp3 → HyperFrames(CSS 애니메이션) → 강의 MP4.
//   관리자·개발 PC 전용(feat('lecture')) · 화면표를 열 때만 돈다(그 밖의 리모션·롱폼·2.0 주문 출력은 그대로) · 모듈은 함수 안에서만 읽는다(판매판엔 파일이 없다).
let _lecture = null;   // { path, name, slides, errors }
let _lectureAbort = false;
function _lectureAudioDir(presetName) {
  const preset = presetName ? P.getPreset(presetName) : S.preset;
  if (!preset) throw new Error('채널을 먼저 고르세요.');
  const outRoot = preset.outLong || preset.outputFolder;
  if (!outRoot) throw new Error('채널 편집 → 📁 폴더 에서 「MP3 출력」 폴더를 정하세요.');
  if (!S.tsv || !S.tsv.path) throw new Error('먼저 📄 대본 TSV 를 열고 🎤 mp3 를 만드세요 — 강의 화면은 그 mp3 길이로 맞춥니다.');
  return path.join(outRoot, _safeFolder(path.basename(S.tsv.path).replace(/\.(tsv|txt)$/i, '')));
}
ipcMain.handle('lecture-status', async () => {
  if (!feat('lecture')) return { ok: false, installed: false };
  const st = await require('./core/lecture-render').status();
  return { ok: true, ...st, screen: _lecture && { name: _lecture.name, slides: _lecture.slides.length, errors: _lecture.errors } };
});
ipcMain.handle('lecture-setup', async () => {
  if (!feat('lecture')) return { ok: false, installed: false };
  log('⬇ HyperFrames 설치 — 저장소 밖 폴더(개발 PC 전용 · package.json 은 그대로)');
  const st = await require('./core/lecture-render').setup({ onLine: log });
  log(`✅ HyperFrames ${st.version} 설치됨 — ${st.dir}`);
  return { ok: true, ...st };
});
ipcMain.handle('lecture-open-screen', async () => {
  if (!feat('lecture')) return { ok: false, installed: false };
  const r = await dialog.showOpenDialog(win, {
    title: '강의 화면표 열기 — 한 줄에 「파일명<탭>틀<탭>내용」 (틀: 제목·글머리·도식·코드·인용)',
    defaultPath: S.tsv && S.tsv.path ? path.dirname(S.tsv.path) : undefined,
    properties: ['openFile'], filters: [{ name: 'TSV', extensions: ['tsv', 'txt'] }],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const LH = require('./core/lecture-html');
  const file = r.filePaths[0];
  const { slides, errors } = LH.parseScreenTsv(fs.readFileSync(file, 'utf8'));
  _lecture = { path: file, name: path.basename(file), slides, errors };
  log(`🎓 화면표 ${_lecture.name} — 화면 ${slides.length}장` + (errors.length ? ` · ⚠ 오류 ${errors.length}건` : ''));
  for (const e of errors.slice(0, 8)) log(`   ${e.line}행: ${e.message}`);
  return { ok: true, name: _lecture.name, slides: slides.length, errors };
});
ipcMain.handle('lecture-render', async (_e, args = {}) => {
  if (!feat('lecture')) return { ok: false, installed: false };
  if (!_lecture) throw new Error('먼저 🎓 화면표를 여세요.');
  if (_lecture.errors.length) throw new Error('화면표 오류가 있으면 굽지 않습니다 — ' + _lecture.errors.length + '건');
  const audioDir = _lectureAudioDir(args.presetName);
  const outFile = path.join(audioDir, _safeFolder(_lecture.name.replace(/\.(tsv|txt)$/i, '')) + '_강의.mp4');
  _lectureAbort = false;
  log(`🎓 강의 MP4 굽기 — 화면표 ${_lecture.name} · 소리 ${audioDir}`);
  try {
    const r = await withAwake('강의 MP4', () => require('./core/lecture-render').render({
      screenPath: _lecture.path, audioDir, outFile, onLine: log,
      onProgress: (p) => { try { win.webContents.send('lecture-progress', p); } catch {} },
      abortSignal: () => _lectureAbort,
    }));
    return { ok: true, ...r };
  } catch (e) { log(`❌ 강의 MP4 실패 — ${e.message}`); throw e; }
});
ipcMain.handle('lecture-abort', () => { _lectureAbort = true; return { ok: true }; });

// 🎧 **몇 문장만 먼저 만들어 들어본다** — 355문장을 15분 돌리기 전에 목소리·배속·발음사전을 확인하는 자리.
//   🔑 **임시 폴더에 만든다**(MP3 출력 폴더를 건드리지 않는다) — 부분 결과가 그 폴더의 `_manifest.json`
//     에 섞이면 나중 전체 만들기가 그걸 「건너뜀」으로 잡아 무엇이 최신인지 알 수 없게 된다.
//   🔑 그래도 **헛수고가 아니다** — 전용 캐시(`~/.shots-maker/tsv-tts-cache`)는 같은 것을 쓰므로
//     여기서 만든 문장은 전체 만들기에서 **0초에 재활용**된다(캐시 키 = 텍스트+목소리+배속+사전+시드+확장자).
//     ⇒ 미리듣기로 들은 그 소리가 결과물에 **그대로** 들어간다. 다시 합성되지 않으므로 달라질 수가 없다.
//   ⚠ 같은 GPU 를 쓰므로 전체 만들기와 **같은 TTS 큐**(enqueueTtsJob)를 탄다 — 동시에 돌지 않는다.
const REMOTION_PREVIEW_MAX = 12;
ipcMain.handle('remotion-preview-tts', (_e, args = {}) => enqueueTtsJob('리모션 미리듣기', async () => {
  if (!S.tsv || !S.tsv.rows.length) throw new Error('이 강에는 음성 TSV 가 없습니다 — 「📄 대본 TSV 열기」로 여세요.');
  const names = Array.isArray(args.names) ? args.names.filter(Boolean) : [];
  if (!names.length) throw new Error('들어볼 문장을 고르세요.');
  if (names.length > REMOTION_PREVIEW_MAX) {
    throw new Error(`미리듣기는 한 번에 ${REMOTION_PREVIEW_MAX}개까지입니다 (고른 것 ${names.length}개)`
      + ' — 전체는 「🎤 mp3 만들기」로 만드세요.');
  }
  // TSV 순서를 지킨다(고른 순서가 아니라) — 이어 듣기가 대본 흐름대로 들리게.
  const want = new Set(names);
  const rows = S.tsv.rows.filter((r) => want.has(r.name));
  if (!rows.length) throw new Error('고른 문장을 TSV 에서 찾지 못했습니다 — TSV 를 다시 여세요.');

  const { voice, speed, dict, dictPath, seed } = _remotionVoiceCfg(args.presetName, args);
  const base = path.basename(S.tsv.path).replace(/\.(tsv|txt)$/i, '');
  const outDir = path.join(os.tmpdir(), 'priming-tsv-preview', _safeFolder(base));

  S.abort = false;
  log(`🎧 리모션 미리듣기 — ${rows.length}개 · 배속 ${speed} · 목소리 ${voice}`
    + (dict.length ? ` · 사전 ${dict.length}항목` : ' · 사전 없음'));
  try {
    const r = await withAwake('리모션 미리듣기', async () => TSV.runTsvBatch({
      rows, outDir, ttsMgr: (await P.makeTtsManager(log, (args.presetName ? P.getPreset(args.presetName) : S.preset).engine || 'omnivoice')).mgr,
      voice, speed, seed,
      trim: args.trim !== false, dict,
      // ⚠ force 를 켜지 않는다 — 이미 만든 문장은 캐시에서 즉시 나온다(그게 「빠르게」의 핵심).
      onLine: (m) => log('   ' + m),
      onProgress: (i, nn, st) => { try { win.webContents.send('remotion-progress', Object.assign({ i, n: nn, preview: true }, st || {})); } catch {} },
      abortSignal: () => S.abort,
    }));
    // 개별 길이는 매니페스트에 있다(runTsvBatch 가 방금 쓴 것).
    let man = {};
    try { man = JSON.parse(fs.readFileSync(r.manifestPath, 'utf8')); } catch {}
    const files = rows.map((row) => ({
      name: row.name,
      path: path.join(outDir, row.name),
      dur: (man[row.name] && man[row.name].dur) || null,
    })).filter((f) => fs.existsSync(f.path));
    log(`🎧 미리듣기 준비 — ${files.length}개` + (r.failed.length ? ` · 실패 ${r.failed.length}` : '')
      + (r.made ? ` (새로 만든 것 ${r.made} · ${_dur(r.madeGenSec || 0)})` : ' (전부 캐시 재활용)'));
    if (dictPath) log(`   발음사전 ${path.basename(dictPath)}`);
    return { ok: true, outDir, files, failed: r.failed, made: r.made, skipped: r.skipped };
  } catch (e) {
    log(`❌ 리모션 미리듣기 실패 — ${e.message}`);
    throw e;
  }
}));

// ── 🎬 리모션 내보내기 ──────────────────────────────────
//   롱폼으로 만든 문장별 음성을 리모션이 쓸 수 있는 꼴(mp3 + 타임라인 JSON)로 낸다.
//   🔑 **원본 tts-N 폴더와 .vrew 는 건드리지 않는다** — 사본만 가공한다(로이 결정 2026-08-26).
//     무음 트림·mp3 변환이 여기서만 일어나므로 기존 작업물의 타이밍이 어긋나지 않는다.
ipcMain.handle('export-remotion', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const RX = require('./core/remotion-export');
  const { captionMaxChars = 7, gapSec = 0, trim = true } = args;
  const base = _safeFolder(S.scriptPath ? path.basename(S.scriptPath).replace(/\.md$/i, '') : '대본');
  const outDir = path.join(S.outRoot, 'remotion', base);
  log(`🎬 리모션 내보내기 — ${outDir}`);
  try {
    const r = await withAwake('리모션 내보내기', async () => RX.exportRemotion(S.parsed, outDir, {
      captionMaxChars, gapSec, trim, title: base,
      onLine: (m) => log(m),
      abortSignal: () => S.abort,
    }));
    log(`✅ 리모션 내보내기 완료 — 문장 ${r.sentenceCount} · 장면 ${r.sceneCount} · ${_dur(r.durationSec)}`
      + (r.trimmedSec ? ` (무음 ${r.trimmedSec.toFixed(1)}초 제거)` : ''));
    try { shell.openPath(outDir); } catch {}
    return { ok: true, ...r };
  } catch (e) {
    log(`❌ 리모션 내보내기 실패 — ${e.message}`);
    throw e;
  }
});

// ── 📥 Vrew 음성 가져오기 ────────────────────────────────
//   로이 워크플로(2026-09-03): ① 「🖼 화면만」으로 .vrew 를 내보낸다(음성 자리는 무음)
//   ② Vrew 에서 AI 목소리를 입혀 **저장** ③ 여기서 그 음성만 되가져온다 ④ 이후는 기존 파이프라인 그대로.
//   🔑 .vrew 를 **읽기만** 한다 — 고쳐 쓰지 않는다(core/vrew-audio.js 머리 주석 참조).
// 🔗 작업물 다시 연결 — 그림·영상·음성 **파일은 폴더에 그대로 있는데 연결만 끊긴** 대본을 되살린다(2026-09-25 [고전_0907]·[고전_0908] 사고 복구).
//   · 그림·영상: 연결이 없는 그룹만 media-N/NN.(png|jpg|webp) · NN_1080.mp4 → NN.mp4 (앱이 그룹 번호로 파일 이름을 짓는다 — renumberMediaFiles)
//   · 음성: 연결이 없는 문장만 — 출력 폴더의 .vrew(그 대본으로 만든 것)를 **임시 폴더로** 읽어 글자로 맞춘 뒤 그 문장 것만 옮긴다.
//     🔑 번호로 잇지 않는다 — 문장을 합치거나 나눈 뒤면 번호가 밀려 남의 음성이 붙는다. 이미 연결된 음성은 절대 건드리지 않는다.
ipcMain.handle('relink-work', async () => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const VA = require('./core/vrew-audio');
  const media = require('./core/media-utils');
  undoPush('작업물 다시 연결');
  const out = { images: 0, videos: 0, voices: 0, voiceMissing: 0, vrew: null, notes: [] };
  for (const pr of S.parsed.projects) {
    const dirs = shortsDirs(S.outRoot, pr.shortsNum);
    for (const g of pr.groups) {
      const nn = String(g.num).padStart(2, '0');
      if (!(g.imagePath && fs.existsSync(g.imagePath))) {
        const f = ['png', 'jpg', 'jpeg', 'webp'].map((e) => path.join(dirs.media, nn + '.' + e)).find((x) => fs.existsSync(x) && !_usedByOther(pr, g, x));
        if (f) { g.imagePath = f; g.imageStatus = 'done'; g.imageStale = false; g.imagePromptStale = false; g.imageCleared = false; out.images++; }
      }
      if (!(g.videoPath && fs.existsSync(g.videoPath))) {
        const v = [nn + '_1080.mp4', nn + '.mp4'].map((n) => path.join(dirs.media, n)).find((x) => fs.existsSync(x) && !_usedByOther(pr, g, x));
        if (v) { g.videoPath = v; g.videoStatus = 'done'; g.videoCleared = false; out.videos++; }
      }
    }
    const need = pr.sentences.filter((x) => !(x.ttsAudioPath && fs.existsSync(x.ttsAudioPath)));
    if (!need.length) continue;
    const base = path.basename(S.scriptPath || '', '.md');
    const cands = [path.join(S.outRoot || '', base + '.vrew')].concat(
      (() => { try { return fs.readdirSync(S.outRoot).filter((n) => /\.vrew$/i.test(n)).map((n) => path.join(S.outRoot, n)); } catch { return []; } })());
    const vrew = cands.find((x) => x && fs.existsSync(x));
    if (!vrew) { out.voiceMissing += need.length; out.notes.push('음성: 출력 폴더에 .vrew 가 없어 가져오지 못했습니다'); continue; }
    out.vrew = path.basename(vrew);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-relink-'));
    try {
      const clone = { sentences: pr.sentences.map((x) => ({ num: x.num, text: x.text, id: x.id })) };
      // 구글드라이브(G:)의 큰 .vrew(70MB)는 처음 읽을 때 받아 오느라 바로 읽으면 ETIMEDOUT 이 난다(실측 20초) → 먼저 임시 폴더로 복사
      const local = path.join(tmp, 'src.vrew');
      log(`🔗 ${path.basename(vrew)} 를 읽는 중… (구글 드라이브면 처음엔 수십 초)`);
      try { await fs.promises.copyFile(vrew, local); } catch (e1) { await new Promise((r) => setTimeout(r, 3000)); await fs.promises.copyFile(vrew, local); }
      const rep = await VA.importVrewAudio(clone, local, path.join(tmp, 'tts'), { log: () => {}, probeDur: (f) => media.getMediaDuration(f) });
      const byId = new Map(clone.sentences.map((x) => [x.id, x]));
      fs.mkdirSync(dirs.tts, { recursive: true });
      for (const x of need) {
        const c = byId.get(x.id);
        if (!c || !c.ttsAudioPath || !(c.ttsDurationSec > 0)) { out.voiceMissing++; continue; }
        const dst = path.join(dirs.tts, x.num + '.mp3');
        try { fs.copyFileSync(c.ttsAudioPath, dst); } catch (e) { out.voiceMissing++; continue; }
        x.ttsAudioPath = dst; x.ttsDurationSec = c.ttsDurationSec; x.ttsStatus = 'done';
        const w = path.join(dirs.tts, x.num + '.wav'); if (fs.existsSync(w)) { try { fs.rmSync(w, { force: true }); } catch (_) {} }
        out.voices++;
      }
      if (rep && rep.warn) for (const w of rep.warn) out.notes.push(w);
    } catch (e) { out.voiceMissing += need.length; out.notes.push('음성: ' + e.message.split('\n')[0]); }
    finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
  }
  storeActive(); pushDtoUpdate();
  log(`🔗 작업물 다시 연결 — 그림 ${out.images} · 영상 ${out.videos} · 음성 ${out.voices}${out.vrew ? ' (' + out.vrew + ' 에서 글자로 맞춤)' : ''}`
    + (out.voiceMissing ? ` · 음성 못 찾은 문장 ${out.voiceMissing}개(🎤 로 만드세요)` : '') + (out.notes.length ? ' · ' + out.notes.join(' · ') : ''));
  return { ok: true, ...out, dto: P.toDTO(S.parsed) };
});

ipcMain.handle('import-vrew-audio', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum = null } = args;
  const r = await dialog.showOpenDialog(win, {
    title: 'Vrew 에서 음성을 만들어 저장한 .vrew 파일 선택',
    defaultPath: S.outRoot || undefined,
    properties: ['openFile'],
    filters: [{ name: 'Vrew 프로젝트', extensions: ['vrew'] }, { name: '모든 파일', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
  const file = r.filePaths[0];

  const VA = require('./core/vrew-audio');
  const media = require('./core/media-utils');
  // 대상 편 — .vrew 는 편별로 하나씩이므로 지정된 편(없으면 첫 편)에만 물려준다.
  const projects = (shortsNum != null)
    ? S.parsed.projects.filter((p) => p.shortsNum === shortsNum)
    : S.parsed.projects.slice(0, 1);
  if (!projects.length) throw new Error('대상 편을 찾을 수 없습니다.');

  const results = [];
  for (const pr of projects) {
    const dirs = shortsDirs(S.outRoot, pr.shortsNum);
    log(`📥 ${prLabel(pr)} — Vrew 음성 가져오기: ${path.basename(file)}`);
    try {
      const rep = await VA.importVrewAudio(pr, file, dirs.tts, {
        log,
        // 길이는 **실측**한다 — 빌더가 파일 크기로 추정하면 4배까지 틀려 타임라인이 통째로 왜곡된다.
        probeDur: (f) => media.getMediaDuration(f),
      });
      for (const w of rep.warn) log(`  ⚠ ${w}`);
      log(`  ✓ 문장 ${rep.injected}/${rep.total}개에 음성 연결 (일치율 ${(rep.rate * 100).toFixed(1)}%)`);
      if (rep.noAudio.length) log(`  ⚠ 음성을 못 가져온 문장 ${rep.noAudio.length}개: ${rep.noAudio.slice(0, 10).join(', ')}${rep.noAudio.length > 10 ? ' …' : ''}`);
      results.push({ shortsNum: pr.shortsNum, ...rep });
    } catch (e) {
      log(`  ✗ 실패: ${e.message}`);
      try {
        dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Vrew 음성 가져오기 실패',
          message: '음성을 가져오지 못했습니다 — 대본은 그대로입니다.',
          detail: e.message,
          buttons: ['확인'],
        });
      } catch {}
      results.push({ shortsNum: pr.shortsNum, error: e.message });
    }
  }
  pushDtoUpdate();
  const okN = results.filter((x) => !x.error).length;
  log(`📥 Vrew 음성 가져오기 완료 — ${okN}/${results.length}편`);
  return { ok: okN > 0, results, dto: P.toDTO(S.parsed) };
});

// ── ✏ 화이트보드 MP4 (4단계 배선 · 2026-09-05) ─────────────────────────────────────
//   흐름·정책은 core/whiteboard-pipeline.js 에 있다. 여기는 Electron 쪽 접착만: 레인 · 로그 · IPC.
//   🔑 **관문(확인 팝업)은 없앴다**(로이 2026-09-16: "화이트보드 렌더 팝업이 굳이 필요가 없을듯해").
//     누르면 그대로 만든다 — 계획을 미리 보고 싶으면 「📋 장면 계획」 버튼이 따로 있고, 진행은 로그에 남는다.
//     ⚠ 관문 B 를 없애면 **확인 그림(preview-NN.png)도 만들지 않는다**(파이프라인이 gateB 가 있을 때만 만든다) —
//       그만큼 렌더가 빨리 시작된다. 영역을 눈으로 보려면 whiteboard-N 폴더의 주석을 편집기로 연다.
// 🎬 'mp4' = .vrew 를 만든 뒤 **Vrew 없이** 그 .vrew 를 읽어 유튜브 업로드용 MP4 로 굽는다(core/vrew-render.js).
//   .vrew 는 그대로 남는다(백업·수정용). 로이 2026-09-23: "바로 유튜브업로드할수 있는 영상으로 만드는 메뉴".
const OUT_TARGETS = new Set(['vrew', 'whiteboard', 'mp4']);
function normOutTarget(v) { return OUT_TARGETS.has(String(v)) ? String(v) : 'vrew'; }

/**
 * 🎬 .vrew → 유튜브 업로드용 MP4. 저장 폴더 = 채널의 「유튜브 업로드」(비우면 윈도우 다운로드 폴더).
 * 어떤 경우에도 던지지 않는다 — 실패해도 .vrew 는 이미 있으므로 Vrew 로 마무리할 수 있다.
 */
function uploadMp4Path(baseName, preset, vrewPath) {
  const dir = String((preset && preset.outUpload) || '').trim() || defaultDownloadDir() || (vrewPath ? path.dirname(vrewPath) : S.outRoot);
  return path.join(dir, `${baseName}.mp4`);
}
// 📂 저장 폴더에 같은 이름의 MP4 가 이미 있으면 묻는다(로이 2026-10-01) — 기본 = 건너뛰기, 60초 안에 안 고르면 건너뛴다(자는 동안 큐가 멈추지 않게).
//   「이번 큐의 나머지도 같게」를 켜면 그 큐 동안 다시 묻지 않는다(_mp4DupAll · run-batch 시작·끝에서 푼다).
//   🔑 판정 = 파일 **이름**(저장 폴더 + 대본 이름.mp4). 지문이 같아 이미 건너뛴 대본은 여기까지 오지 않는다.
let _mp4DupAll = null;   // null | 'skip' | 'redo'
const MP4_DUP_WAIT_MS = 60000;
async function askMp4Exists(title, mp4Path) {
  if (_mp4DupAll) return _mp4DupAll;
  let mtime = '';
  try { mtime = new Date(fs.statSync(mp4Path).mtimeMs + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 16) + ' (KST)'; } catch (_) {}
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), MP4_DUP_WAIT_MS);
  try {
    const c = await dialog.showMessageBox(win, {
      type: 'question', title: '이미 만든 MP4', buttons: ['건너뛰기', '다시 만들기'], defaultId: 0, cancelId: 0, noLink: true,
      message: `「${title}」 — 같은 이름의 MP4 가 이미 있습니다. 다시 만들까요?`,
      detail: `${mp4Path}
${mtime ? `만든 시각: ${mtime}
` : ''}
건너뛰면 다음 대본으로 넘어갑니다. ${MP4_DUP_WAIT_MS / 1000}초 안에 고르지 않으면 건너뜁니다.`,
      checkboxLabel: '이번 큐의 나머지 대본도 같게 처리', checkboxChecked: false, signal: ac.signal,
    });
    const ans = c.response === 1 ? 'redo' : 'skip';
    if (c.checkboxChecked) _mp4DupAll = ans;
    return ans;
  } catch (_) { return 'skip'; }   // 열기 실패·시간 초과 = 건너뛰기(fail-safe: 다시 굽지 않는다)
  finally { clearTimeout(timer); }
}
// 🌫 오버레이 모션 구간표(삼국지 R1) — 채널 fx + 그룹 look.fx → 영상 전체 시각 구간별 값. 채널이 전부 꺼져 있으면 null(= 예전과 같다). 대본(pr)이 없으면 채널 값을 영상 전체에.
// 📜 화면 카드(R4 · v0.7.98) — 대본 마커 + 문장 시각 → [{kind,t0,t1,orig,trans}] · 경고는 로그에(조용히 줄이지 않는다) · 마커가 없으면 null(= 예전 MP4 와 같다)
function cardsOptsFor(pr, preset) {
  try {
    if (!pr || !Array.isArray(pr.screenCards) || !pr.screenCards.length) return null;
    const r = require('./core/screen-cards').plan(pr, pr.screenCards, { pauseSec: preset && preset.interludePauseSec });   // ⏸ 막간 쉼 — .vrew 빌드(P.pausePlanOf)와 같은 계획
    for (const w of r.warnings) log('⚠ ' + w);
    if (r.cards.length) log(`📜 화면 카드 ${r.cards.length}장(병기 ${r.cards.filter((c) => c.kind === 'pair').length} · 막간 ${r.cards.filter((c) => c.kind === 'interlude').length}${r.cards.some((c) => c.kind === 'quote') ? ' · 대사 ' + r.cards.filter((c) => c.kind === 'quote').length : ''}) · 마커 ${pr.screenCards.length}줄${r.warnings.length ? ' · 건너뜀 ' + r.warnings.length : ''}${r.pauses.list.length ? ` · ⏸ 막간 쉼 ${r.pauses.list.length}곳 · ${Math.round(r.pauses.total * 10) / 10}초` : ''}`);
    return r.cards.length ? r.cards : null;
  } catch (e) { log('⚠ 화면 카드 계획을 만들지 못했습니다(카드 없이 굽습니다): ' + ((e && e.message) || e)); return null; }
}
// 📇 정보 카드(v0.8.2 · 정보튜브) — 채널 옵션 「정보 카드」가 켜져 있을 때만. 대본(.md)을 다시 읽어 표시 위치(다음 낭독 문단)와 구간 표지를 계획한다.
//   작업본 문장과 안 맞으면 ⚠ 로그 후 그 판만(전부면 전부) 건너뛴다 — 조용히 줄이지 않는다 · 꺼져 있으면 null(= 예전 MP4 와 같다)
// ⏸ 정보 카드가 시각을 재는 프로젝트 — 막간 쉼만큼 뒤 시각을 민다(.vrew 와 같은 시각). 출력(infoOptsFor)·① 미리보기(infoPreviewFor) 한 곳.
function infoProjOf(pr, preset) { return require('./core/screen-cards').withPauses(pr, P.pausePlanOf(pr, preset).map); }
function infoOptsFor(pr, preset, scriptPath) {
  try {
    if (!pr || !preset || !preset.infoCards) return null;
    if (!scriptPath || !fs.existsSync(scriptPath)) { log('⚠ 정보 카드 — 대본(.md)을 읽을 수 없어 건너뜁니다: ' + (scriptPath || '(경로 없음)')); return null; }
    const IC = require('./core/info-cards');
    const parsed = IC.fromRaw(fs.readFileSync(scriptPath, 'utf8'));
    const r = IC.plan(infoProjOf(pr, preset), parsed, { sections: true });   // ⏸ 막간 쉼만큼 뒤 시각이 밀린다(.vrew 와 같은 시각)
    for (const w of r.warnings) log('⚠ ' + w);
    if (parsed.orphan) log(`⚠ 정보 카드 — 뒤따르는 낭독 문장이 없는 표시 줄 ${parsed.orphan}개(대본 끝) → 건너뜁니다`);
    if (r.panels.length) { const c = {}; for (const q of r.panels) c[q.type] = (c[q.type] || 0) + 1; log(`📇 정보 카드 ${r.panels.length}판(낱말 ${c.words || 0} · 구간 표지 ${c.cover || 0} · 표 ${c.table || 0} · 확인표 ${c.check || 0}) · 표시 줄 ${parsed.marks.length}개`); }
    return r.panels.length ? r.panels : null;
  } catch (e) { log('⚠ 정보 카드 계획을 만들지 못했습니다(카드 없이 굽습니다): ' + ((e && e.message) || e)); return null; }
}
// 📇 ① 미리보기용 정보 카드 — 렌더와 **같은 계획·같은 배치**(core/info-cards.plan · info-theme · info-ass)를 그대로 쓰고, 그린 프리미티브(사각형·글자·체크)만 화면으로 보낸다.
//   🔑 배치 계산을 화면에서 다시 하지 않는다(두 벌이 되면 MP4 와 어긋난다). 음성이 없으면 문장당 2.5초로 어림(estimate). 같은 입력이면 결과를 기억한다.
const _infoPvCache = new Map();
async function infoPreviewFor(pr, presetName, scriptPath) {
  const preset = resolvePreset(presetName);
  if (!pr || !preset || !preset.infoCards) return { ok: true, off: true, panels: [] };
  if (!scriptPath || !fs.existsSync(scriptPath)) return { ok: true, panels: [], error: '대본(.md)을 읽을 수 없습니다' };
  let mt = 0; try { mt = fs.statSync(scriptPath).mtimeMs; } catch (_) {}
  const _pzT = P.pausePlanOf(pr, preset).total;   // ⏸ 쉼이 바뀌면(채널 막간 쉼·카드 줄) 다시 계획
  const sig = JSON.stringify([scriptPath, mt, presetName, _pzT, (pr.sentences || []).length, Math.round((pr.sentences || []).reduce((a, x) => a + (+x.ttsDurationSec || 0), 0) * 10), (pr.groups || []).map((g) => g.imagePath || '').join('|')]);
  if (_infoPvCache.has(sig)) return _infoPvCache.get(sig);
  const IC = require('./core/info-cards'), IA = require('./core/info-ass'), IT = require('./core/info-theme');
  const parsed = IC.fromRaw(fs.readFileSync(scriptPath, 'utf8'));
  const r = IC.plan(infoProjOf(pr, preset), parsed, { sections: true, estimate: true });   // ⏸ 출력과 같은 시각(막간 쉼 포함)
  const spans = (r.spans || []).map((sp) => ({ ...sp, file: ((pr.groups || [])[sp.gi] || {}).imagePath || null }));
  const segAt = (t) => { const sp = spans.find((x) => t >= x.t0 && t < x.t1); return sp && sp.file && fs.existsSync(sp.file) ? { file: sp.file, rel: 0 } : null; };
  const capY = (preset.capLong && preset.capLong.yAlign) || (preset.captionStyle && preset.captionStyle.yAlign) || 'bottom';
  try { await IT.assign(r.panels, { seed: path.basename(scriptPath).replace(/\.[^.]+$/, ''), segAt, total: r.total || 0, capBottom: capY === 'bottom', ffmpeg: require('./core/media-utils').getFfmpegPath(), log: () => {} }); } catch (_) {}
  const panels = r.panels.map((q) => { const prims = IA.layoutOf(q, () => {}); const bg = (q.type === 'words' || q.type === 'check') ? prims.find((x) => x.k === 'rect') : null;
    return { type: q.type, mi: q.mi == null ? null : q.mi, s0: q.s0, s1: q.s1, hide: !!q.hideCaptions, pos: q.theme && q.theme.pos, box: bg ? { x: bg.x, y: bg.y, w: bg.w, h: bg.h } : null, prims }; });
  const out = { ok: true, panels, warnings: r.warnings };
  _infoPvCache.set(sig, out); if (_infoPvCache.size > 8) _infoPvCache.delete(_infoPvCache.keys().next().value);
  return out;
}
// 📇 정보 카드 표시 줄 고치기(① 미리보기 · v0.8.8) — 대본(.md) 의 **표시 줄 그 줄만** 바꾼다(core/info-edit · 검증 재파싱 뒤에만 쓴다 · 낭독·🖼️·🎬 줄 불변).
//   op: 'read'(현재 글) · 'pos'(자리 꼬리표 @왼쪽위) · 'text'(글 고치기). 숫자가 바뀌면 numChanged → 화면이 「팩트시트 대조 필요」 경고.
ipcMain.handle('info-edit', async (_e, args = {}) => {
  try {
    const sp = S.scriptPath;
    if (!sp || !fs.existsSync(sp)) return { ok: false, error: '대본(.md)을 읽을 수 없습니다' };
    const IE = require('./core/info-edit');
    const raw = fs.readFileSync(sp, 'utf8'); const mi = +args.mi;
    if (!(mi >= 0)) return { ok: false, error: '표시 번호가 없습니다' };
    if (args.op === 'read') return IE.readMark(raw, mi);
    if (_jobsBusy()) return { ok: false, error: '작업 중에는 표시 줄을 고칠 수 없습니다 — 끝나면 다시 해 주세요' };
    const r = args.op === 'pos' ? IE.setPos(raw, mi, args.pos || null) : args.op === 'text' ? IE.setText(raw, mi, args.payload || {}) : { ok: false, error: '모르는 명령입니다' };
    if (!r.ok) { log(`⚠ 정보 카드 고치기 실패 — ${r.error}`); return r; }
    if (r.same) return { ok: true, same: true, numChanged: false };
    await P.retryFs(() => writeScriptAtomic(sp, r.raw), '대본 표시 줄 쓰기', log);
    _infoPvCache.clear();
    log(`📇 정보 카드 ${args.op === 'pos' ? `자리 → ${args.pos ? require('./core/info-cards').posName(args.pos) : '자동'}` : '글 고침'} — 대본(.md)의 표시 줄 ${mi + 1}번째만 바꿨습니다 (${path.basename(sp)})`);
    if (r.numChanged) log('⚠ 정보 카드 숫자가 바뀌었습니다 — 팩트시트 대조 필요: 「' + String(r.before || '').split('\n').join(' / ') + '」 → 「' + String(r.after || '').split('\n').join(' / ') + '」');
    return { ok: true, numChanged: !!r.numChanged, before: r.before, after: r.after };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});
// 📇 ① 미리보기 글꼴 = 판 크기를 잰 글꼴(core/info-ass FONT_FILE) — 다른 글꼴로 그리면 글자가 판 밖으로 나간다(v0.8.13 · 로이 화면)
ipcMain.handle('info-font', async () => {
  try { return { ok: true, data: (await fs.promises.readFile(require('./core/info-ass').FONT_FILE)).toString('base64') }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('info-preview', async (_e, args = {}) => {
  try {
    const pr = S.parsed && S.parsed.projects && S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
    return await infoPreviewFor(pr, String(args.presetName || ''), S.scriptPath);
  } catch (e) { return { ok: false, error: (e && e.message) || String(e), panels: [] }; }
});
// 📜 화면 카드 ① 미리보기(v1.0.7 · 로이 2026-10-29 「MP4 와 동일하게」) — 카드가 어느 문장 범위에서 어떤 모양·자리로 뜨는지(screen-cards.previewCards · 좌표는 layoutOf 한 곳 = MP4 와 같다)
//   소리가 없어도(TTS 전에도) 보인다 · 마커가 없으면 빈 목록 · 시험 `screen-cards.test` [6]
ipcMain.handle('screen-card-preview', (_e, args = {}) => {
  try {
    const pr = S.parsed && S.parsed.projects && S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
    if (!pr || !Array.isArray(pr.screenCards) || !pr.screenCards.length) return { ok: true, cards: [] };
    const r = require('./core/screen-cards').previewCards(pr, pr.screenCards);
    return { ok: true, cards: r.cards, warnings: r.warnings };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e), cards: [] }; }
});
// 📜 카드 글꼴 — MP4 와 같은 글꼴(한자 · 한글 명조 · 일본어 명조)을 ① 미리보기가 쓰게 base64 로(처음 그 글꼴이 필요할 때 하나씩 · 4~6MB)
ipcMain.handle('card-font', async (_e, key) => {
  try {
    const A = path.join(__dirname, 'assets', 'fonts');
    const file = { han: path.join(A, 'book', 'HanjaSerif-Light.ttf'), ko: path.join(A, 'book', 'NotoSerifKR-Light.ttf'), ja: fs.existsSync(path.join(A, 'NotoSerifJP-Medium.otf')) ? path.join(A, 'NotoSerifJP-Medium.otf') : path.join(A, 'NotoSansJP-Bold.otf'), sans: path.join(A, 'Pretendard-Bold.ttf') }[String(key)];   // sans = 💬 대사 카드
    if (!file) return { ok: false, error: '모르는 글꼴' };
    return { ok: true, data: (await fs.promises.readFile(file)).toString('base64') };
  } catch (e) { return { ok: false, error: e.message }; }
});
async function renderUploadMp4(vrewPath, baseName, preset, pr = null, ctx = null) {   // ctx = { parsed, scriptPath } — 업로드 제목이 화면에서 고른 대본을 따라가지 않게
  const VR = require('./core/vrew-render');
  const outPath = uploadMp4Path(baseName, preset, vrewPath);
  // 화면이 꺼지면 인코딩이 흔들릴 수 있어 작업 동안 절전을 막는다(TTS·이미지와 같은 규칙).
  // 📊 진행 패널(mp4-progress) — 조각마다 오므로 250ms 로 묶고, 단계가 바뀌면 즉시 보낸다.
  let _pt = 0, _pTimer = null, _pLast = null, _pPhase = '';
  const send = () => { _pTimer = null; _pt = Date.now(); try { win.webContents.send('mp4-progress', _pLast); } catch {} };
  const onProgress = (p) => {
    _pLast = { ...p, title: baseName };
    if (p.phase !== _pPhase) { _pPhase = p.phase; if (_pTimer) clearTimeout(_pTimer); send(); return; }
    if (!_pTimer) _pTimer = setTimeout(send, Math.max(0, 250 - (Date.now() - _pt)));
  };
  const OR = _orderRender;   // 📺 2.0 주문만 — 출력 크기·비트레이트·그림 확대(없으면 예전 그대로: 1920×1080 · 950k · 확대 없음)
  const orderOpts = OR ? { ...(OR.output ? { output: { width: OR.output.width, height: OR.output.height }, fps: OR.output.fps, bitrate: OR.output.bitrate } : {}), ...(OR.upscale ? { upscale: { dir: OR.upscaleDir, beforeEach: () => _yieldGpuToRemote(log) } } : {}), ...(OR.shots ? { shots: OR.shots, dissolveSec: OR.shots.transSec } : {}) } : {};   // 🎞 ⑱ 샷 · 겹침 전환(주문 shots 만)
  let cardsO = cardsOptsFor(pr, preset); const infoO = infoOptsFor(pr, preset, ctx && ctx.scriptPath);
  if (OR && OR.quoteCard && Array.isArray(cardsO)) cardsO = cardsO.map((c) => (c.kind === 'quote' ? { ...c, qs: OR.quoteCard } : c));   // 💬 덧붙임5 53 — 2.0 주문의 대사 카드 모양(없으면 지금 고정 값)
  if (OR) OR.cards = { screen: (cardsO || []).length, info: (infoO || []).length, quote: (cardsO || []).filter((c) => c.kind === 'quote').length };   // 📺 ㉔ 카드 수(이번 렌더에 구운 판)
  const r = await withAwake('유튜브 MP4', () => VR.renderVrewToMp4({ vrewPath, outPath, log, onProgress, isAborted: () => !!S.abort, dissolveSec: 0, ...orderOpts, fx: null /* 🎞 채널 디졸브·오버레이 모션은 v0.9.18 에 뺐다(로이 2026-10-14) — 채널 값을 읽지 않는다 */, cards: cardsO, info: infoO, infoSeed: (ctx && ctx.scriptPath ? path.basename(ctx.scriptPath).replace(/\.[^.]+$/, '') : baseName) }));   // 🌫 채널 디졸브(0 = 컷) · 🌫 오버레이 모션(구간표) · 📜 화면 카드
  if (_pTimer) { clearTimeout(_pTimer); _pTimer = null; }
  if (OR) OR.result = r;
  if (OR && OR.shots && r.ok && Array.isArray(r.shots)) { try { fs.writeFileSync(outPath + '.shots.json', JSON.stringify({ shots: r.shots, still: r.still || [] })); } catch (_) {} }   // 🎞 52 — 다시 굽지 않는 run(업로드만 등)도 같은 샷 계획을 결과서 · 검수 판에 쓰게
  if (!r.ok) {   // 실패·중단도 패널이 알 수 있게(닫기 버튼으로 바뀐다)
    _pLast = { ...(_pLast || {}), title: baseName, phase: r.cancelled ? 'aborted' : 'error', error: r.error || '', endedAt: Date.now() };
    send();
  }
  if (r.ok) {
    const t = r.timings || {};
    log(`🎬 유튜브 MP4 완료 — ${outPath}`);
    log(`   ${(r.durationSec / 60).toFixed(1)}분 영상 · 렌더 ${_dur(r.renderSec)} (${r.speed.toFixed(1)}배속 · ${r.encoder === 'nvenc' ? 'NVENC' : 'CPU'}) · 읽기 ${t.read}s · 화면 ${t.video}s · 음성 ${t.audio}s`);
  } else if (r.cancelled) log('⏹ MP4 렌더 중단됨 — .vrew 는 남아 있습니다');
  else log(`✗ 유튜브 MP4 실패 — ${r.error} (.vrew 는 남아 있으니 Vrew 에서 내보내기 할 수 있습니다)`);
  // ⬆ 채널에 「자동 업로드」가 켜져 있으면 비공개로 올린다 — **기다리지 않는다**(큐의 다음 대본이 멈추지 않게).
  if (r.ok && pr) { try { maybeAutoUpload(pr, r.output || outPath, preset, ctx, true); } catch (e) { log(`⚠ 유튜브 업로드 준비 실패: ${e.message}`); } }
  return r;
}

// ── ⬆ 유튜브 비공개 업로드 (2026-09-24, v0.5.31) ─────────────────────────────
//   로이: 비공개로 영상·제목·설명·AI 표시까지 → 나머지(공개·예약·썸네일·재생목록)는 Studio 에서 직접.
//   업로드 전용 구글 프로젝트 「Priming Upload」(분석용 프로젝트와 분리). 엔진 = core/youtube-upload.js.
//   🔑 제목·설명·태그의 정본은 아도나이로이 **패키징 파일**(core/yt-packaging.js). 설명 끝에 ⏱ 챕터를 붙인다.
//   🔑 한 번에 하나씩(직렬) · 렌더와 병렬(네트워크만 쓴다) · 같은 파일은 두 번 올리지 않는다(youtube-uploads.json).
let ytChain = Promise.resolve();
let ytPending = 0;
S.ytAbort = false;
function ytSend(p) { try { win.webContents.send('yt-progress', p); } catch (_) {} }
/** 한 편 → 업로드 메타(제목·설명·태그). 음성 길이로 챕터를 계산하므로 DTO 를 그 자리에서 만든다. */
function ytMetaFor(pr, ctx = null, pausePreset = null) {   // pausePreset = 유튜브 MP4(.vrew 로 구운 것)일 때만 그 채널 — ⏸ 막간 쉼만큼 챕터 시각을 민다(화이트보드는 쉼이 없다)
  const parsed = ctx ? ctx.parsed : S.parsed;
  const scriptPath = ctx ? ctx.scriptPath : S.scriptPath;
  const dto = P.toDTO(parsed);
  const dp = ((dto && dto.projects) || []).find((x) => x.shortsNum === pr.shortsNum) || null;
  if (dp && pausePreset) addPausesToDtoProject(dp, pr, P.pausePlanOf(pr, pausePreset).map);
  const meta = require('./core/yt-packaging').buildUploadMeta({ scriptPath, dtoProject: dp, fallbackTitle: vrewBaseName(pr, ctx) });
  // 🌏 영상 언어 = 문장 다수결(일본어·베트남어). 한국어·판별 불가는 ko — 예전 그대로.
  meta.language = ytLangOf(pr);
  return meta;
}
// ⏸ 막간 쉼 — DTO 편(cuts[].sentences[].dur · groupDurationSec)에 쉼을 더한다(챕터 = .vrew 와 같은 시각). 그룹·문장 순서는 toDTO 와 같다.
function addPausesToDtoProject(dp, pr, map) {
  if (!map || !map.size || !dp || !Array.isArray(dp.cuts)) return;
  pr.groups.forEach((g, gi) => {
    const c = dp.cuts[gi]; if (!c || !Array.isArray(c.sentences)) return;
    pr.getSentencesOfGroup(g).forEach((s, si) => {
      const add = map.get(s.id), st = c.sentences[si];
      if (add > 0 && st && Number(st.dur) > 0) { st.dur += add; c.groupDurationSec = (Number(c.groupDurationSec) || 0) + add; }
    });
  });
}
function ytLangOf(pr) {
  const Lang = require('./core/lang');
  const cnt = { ko: 0, ja: 0, vi: 0 };
  for (const s of (pr && pr.sentences) || []) { const l = Lang.detectLang(s.text); if (l === 'ko') cnt.ko++; else if (l === 'ja' || l === 'cjk') cnt.ja++; else if (l === 'vi') cnt.vi++; }
  return cnt.ja > cnt.ko && cnt.ja >= cnt.vi ? 'ja' : cnt.vi > cnt.ko ? 'vi' : 'ko';
}
/**
 * 업로드 한 건을 줄에 세운다. 메타는 **지금** 계산해 붙인다 — 큐가 다음 대본으로 넘어가 S.parsed 가 바뀌어도
 * 이 업로드는 자기 제목·설명을 들고 간다(전역 슬롯에 기대면 대본이 섞인다 — v0.2.76 계열).
 */
function enqueueYtUpload(job) {
  ytPending++;
  if (ytPending > 1) log(`⏳ 유튜브 업로드 대기 — 앞에 ${ytPending - 1}건 (${job.meta ? job.meta.title : job.title})`);   // 🧷 마무리만(finishOnly)은 meta 가 없다
  // ⬆ 작업 순서 줄의 업로드 상태(v0.9.42) — job.itemId 가 있으면 queued → uploading → done/failed (마무리만은 바꾸지 않는다)
  const _up = (st, extra = {}) => { if (job.itemId && !job.finishOnly) setItemUpload(job.itemId, { state: st, ...extra }); };
  _up('queued');
  const run = ytChain.then(() => { _up('uploading'); return job.finishOnly ? runYtFinish(job) : runYtUpload(job); })
    .then((r) => { if (r && r.ok) _up('done', { url: r.url || (r.duplicate && r.duplicate.url) || '' }); else if (r && !r.cancelled) _up('failed', { error: String((r && r.error) || '').slice(0, 200) }); else _up('failed', { error: '중단됨' }); return r; })
    .catch((e) => { _up('failed', { error: e.message }); return { ok: false, error: e.message }; }).finally(() => { ytPending--; });
  ytChain = run;
  return run;
}
// ── 📄 대본 읽기 → A4 PDF (한 장에 N 쪽) (2026-09-24, v0.5.33) ─────────────────────
//   내용은 core/script-reader.js(화면과 같은 블록) → 숨은 창에서 A4 로 printToPDF → N 쪽 모아 찍기는 pdf-lib
//   (vivliostyle 이 이미 싣고 있다 — 의존성 추가 없음). 결과는 채널의 「대본 PDF」 폴더(기본 = 윈도우 다운로드)에 저장하고 열어 준다(거기서 인쇄).
async function nUpPdf(buf, per) {
  const R = require('./core/script-reader');
  const { PDFDocument, rgb } = require('pdf-lib');
  const src = await PDFDocument.load(buf);
  const doc = await PDFDocument.create();
  const L = R.nUpLayout(per);
  const [W, H] = L.landscape ? [841.89, 595.28] : [595.28, 841.89];   // A4 (pt)
  const M = 20, G = 12;
  const cw = (W - 2 * M - G * (L.cols - 1)) / L.cols, chh = (H - 2 * M - G * (L.rows - 1)) / L.rows;
  const pages = await doc.embedPages(src.getPages());
  let page = null;
  pages.forEach((ep, k) => {
    const slot = k % (L.cols * L.rows);
    if (slot === 0) page = doc.addPage([W, H]);
    const c = slot % L.cols, r = Math.floor(slot / L.cols);
    const sc = Math.min(cw / ep.width, chh / ep.height);
    const w = ep.width * sc, h = ep.height * sc;
    const x = M + c * (cw + G) + (cw - w) / 2;
    const y = H - M - r * (chh + G) - chh + (chh - h) / 2;
    page.drawPage(ep, { x, y, width: w, height: h });
    page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.78, 0.78, 0.78), borderWidth: 0.5 });
  });
  return { buf: Buffer.from(await doc.save()), pages: pages.length, sheets: doc.getPageCount() };
}
// 저장 폴더 = ⚙ 설정 → 📁 폴더 「대본 PDF」(모든 채널 공통 · 2026-10-14 — 옛 채널별 outReader 는 읽지 않는다)
//   비우면 윈도우 다운로드 폴더 · 그것도 없으면 출력 폴더.
function readerPdfDir() {
  return appFolder('reader') || S.outRoot;
}
// 화면과 같은 블록 → A4 HTML (PDF·바로 인쇄 공용 · 🎬 도입부만 = introOnly)
function readerPrintHtml(args = {}) {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const R = require('./core/script-reader');
  const dto = P.toDTO(S.parsed);
  const blocks = [].concat(...(dto.projects || []).map((p) => R.readerBlocks(p, { headings: args.headings !== false, notes: args.notes !== false, introOnly: !!args.introOnly })));
  if (args.introOnly && !blocks.some((b) => b.t === 'p')) throw new Error('이 대본에는 도입부가 없습니다 — 「도입」이 들어간 ## 제목 아래가 도입부입니다.');
  return R.readerHtml(blocks, { fontPt: args.fontPt, groupNums: !!args.groupNums });
}
async function withReaderWindow(html, fn, winOpts = {}) {
  const tmp = path.join(os.tmpdir(), `priming-reader-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const bw = new BrowserWindow({ show: false, ...winOpts, webPreferences: { javascript: false, sandbox: true } });
  try { await bw.loadFile(tmp); return await fn(bw); }
  finally { try { bw.destroy(); } catch (_) {} try { fs.rmSync(tmp, { force: true }); } catch (_) {} }
}
// 🖨 바로 인쇄(v0.8.9 · 로이 「꼭 PDF 를 거쳐야 하나」) — 같은 A4 HTML 을 윈도우 인쇄 창으로. 한 장에 N 쪽 = 인쇄 옵션 pagesPerSheet.
ipcMain.handle('script-reader-print', async (_e, args = {}) => {
  const R = require('./core/script-reader');
  const per = R.PER_SHEET.includes(Number(args.perSheet)) ? Number(args.perSheet) : 1;
  const html = readerPrintHtml(args);
  const L = R.nUpLayout(per);
  const res = await withReaderWindow(html, (bw) => new Promise((resolve) => {
    const opts = { silent: false, printBackground: true, pageSize: 'A4', landscape: per > 1 && L.landscape };
    if (per > 1) opts.pagesPerSheet = per;
    if (global.__readerPrintTest) return resolve(global.__readerPrintTest(opts, bw));   // E2E — 진짜 프린터·인쇄 창 없이
    bw.webContents.print(opts, (ok, why) => resolve({ ok, why: why || '' }));
  }), { parent: win || undefined });
  if (res.ok) log(`🖨 대본 인쇄 보냄${args.introOnly ? ' (도입부만)' : ''}${per > 1 ? ` — 한 장에 ${per}쪽` : ''}`);
  else if (!/cancel/i.test(res.why)) log(`⚠ 대본 인쇄 실패 — ${res.why || '알 수 없는 오류'}`);
  return { ok: !!res.ok, cancelled: !res.ok && /cancel/i.test(res.why), error: res.ok ? '' : res.why, perSheet: per };
});
// 📘 대본 작성 기준(v0.8.9 · 로이 「누구나 이 파일을 보고 쓰면 프라이밍 기능을 100% 쓰게」) — 정본은 앱 폴더의 docs/대본-작성-가이드.md
//   (라이트 업데이트로 같이 배포된다 · 어느 PC 든 같은 경로 규칙). action: 'read'(기본 — 내용·경로) · 'open'(편집기) · 'reveal'(탐색기) · 'copy'(경로 복사)
const SCRIPT_GUIDE_PATH = path.join(__dirname, 'docs', '대본-작성-가이드.md');
ipcMain.handle('script-guide', async (_e, args = {}) => {
  const p = SCRIPT_GUIDE_PATH;
  const act = (args && args.action) || 'read';
  if (!fs.existsSync(p)) return { ok: false, path: p, error: '작성 기준 파일이 없습니다 — 앱을 다시 켜서 업데이트를 받으세요.' };
  if (act === 'open') { const e = await shell.openPath(p); return { ok: !e, path: p, error: e || '' }; }
  if (act === 'reveal') { shell.showItemInFolder(p); return { ok: true, path: p }; }
  if (act === 'copy') { require('electron').clipboard.writeText(p); return { ok: true, path: p }; }
  return { ok: true, path: p, text: fs.readFileSync(p, 'utf8') };
});
ipcMain.handle('script-reader-pdf', async (_e, args = {}) => {
  const R = require('./core/script-reader');
  const per = R.PER_SHEET.includes(Number(args.perSheet)) ? Number(args.perSheet) : 1;
  const html = readerPrintHtml(args);
  const tmp = path.join(os.tmpdir(), `priming-reader-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const bw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  let pdf;
  try {
    await bw.loadFile(tmp);
    pdf = await bw.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="font-size:8px;color:#999;width:100%;text-align:center;font-family:Malgun Gothic,sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally { try { bw.destroy(); } catch (_) {} try { fs.rmSync(tmp, { force: true }); } catch (_) {} }
  let out = { buf: pdf, pages: 0, sheets: 0 };
  if (per > 1) out = await nUpPdf(pdf, per);
  else { try { const { PDFDocument } = require('pdf-lib'); const n = (await PDFDocument.load(pdf)).getPageCount(); out.pages = out.sheets = n; } catch (_) {} }
  const base = vrewBaseName(S.parsed.projects[0]);
  const dir = readerPdfDir();
  const dest = path.join(dir, `${base}_대본${args.introOnly ? '_도입부' : ''}${per > 1 ? `_한장에${per}쪽` : ''}.pdf`);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(dest, out.buf); }
  catch (e) { throw new Error(`PDF 를 저장하지 못했습니다(${e.code || e.message}) — 같은 PDF 가 열려 있으면 닫고 다시 누르세요.`); }
  log(`📄 대본 PDF — A4 ${out.pages}쪽${per > 1 ? ` → 한 장에 ${per}쪽 · ${out.sheets}장` : ''} · ${dest}`);
  if (args.open !== false) { try { shell.openPath(dest); } catch (_) {} }
  return { path: dest, pages: out.pages, sheets: out.sheets, perSheet: per };
});

const CHAPTER_TOL_SEC = 1.0;   // ⏱ 챕터 합계와 MP4 실제 길이 허용 차이
async function runYtUpload({ file, channelId, meta, force = false, finish = null, noSchedule = false }) {   // noSchedule = 🤖 2.0 주문(예약·마무리는 2.0 이 API 로 · v1.0.18)
  const YT = require('./core/youtube-upload');
  S.ytAbort = false;
  const st = YT.status();
  const ch = st.channels.find((c) => c.id === channelId);
  const title = meta.title;
  const base = { title, channel: ch ? ch.title : channelId, file };
  if (!ch) {
    const err = '이 채널이 이 PC 에서 연결되지 않았습니다 — ⚙ 설정 → 📺 채널 연결에서 「＋ 새 채널 추가」를 누르세요.';
    log(`✗ 유튜브 업로드 — ${err}`); ytSend({ ...base, phase: 'error', error: err, startedAt: Date.now(), endedAt: Date.now() });
    return { ok: false, error: err };
  }
  // ⏱ 챕터 안전장치 — 챕터는 음성 길이 누적(= 영상 타임라인)으로 계산하지만, 완성 MP4 를 **실제로 재서** 대조한다.
  //   1초 넘게 다르면 챕터가 엉뚱한 곳을 가리키므로 빼고 올린다(로이 2026-09-24).
  if (meta.chapters > 0 && meta.chapterTotalSec > 0) {
    let real = 0;
    try { real = Number(await require('./core/media-utils').getMediaDuration(file)) || 0; } catch (_) {}
    if (real > 0 && Math.abs(real - meta.chapterTotalSec) > CHAPTER_TOL_SEC) {
      log(`⚠ 챕터 합계 ${meta.chapterTotalSec.toFixed(1)}초 ≠ MP4 실제 ${real.toFixed(1)}초 — 어긋나서 설명에서 챕터를 뺍니다`);
      meta = { ...meta, description: meta.descriptionNoChapters, chapters: 0 };
    } else if (real > 0) log(`   ⏱ 챕터 확인 — 합계 ${meta.chapterTotalSec.toFixed(1)}초 · MP4 ${real.toFixed(1)}초 (차이 ${Math.abs(real - meta.chapterTotalSec).toFixed(2)}초)`);
  }
  // 🛡 중복 방지 — 같은 파일·같은 제목(이 PC 기록)·**유튜브 채널의 같은 제목**이면 올리지 않는다(다른 PC·스튜디오 직접 업로드·MP4 를 다시 구운 경우 포함).
  //   사용자가 「한 번 더 올리기」를 고른 경우(force)만 통과한다. 유튜브 확인이 안 되면 막지 않고 알린다.
  if (!force) {
    const dup = await YT.checkDuplicate({ channelId, file, title });
    if (dup.warn) log(`⚠ ${dup.warn}`);
    if (dup.gone && dup.gone.length) log(`🗑 이 PC 기록의 영상이 유튜브에서 지워졌습니다 — ${dup.gone.map((v) => 'https://youtu.be/' + v).join(' · ')} → 기록에 「지워짐」을 찍고(기록은 남김) 다시 올릴 수 있게 합니다`);
    if (dup.dup) {
      log(`⏭ 유튜브 업로드 건너뜀 — 「${title}」: ${dup.reason} → ${dup.url}`);
      if (finish && dup.videoId) await runYtFinish({ channelId, videoId: dup.videoId, title, finish });   // 🧷 이미 올린 영상도 마무리(빠진 것만)
      return { ok: true, skipped: true, duplicate: dup, url: dup.url };
    }
  }
  // ⏰ 예약(v0.9.68 · core/yt-schedule) — 채널 설정 ytSchedule 이 켜져 있으면 다음 빈 날(하루 한 편)의 같은 시각(KST)에 공개 예약
  const YS = require('./core/yt-schedule');
  const sched = noSchedule ? null : YS.planFor(channelId, finish && finish.preset && finish.preset.ytSchedule);
  // 👁 공개 상태(v1.0.58) — 채널 ytPrivacy 한 곳(YS.privacyFor · 기본 일부 공개 · 예약이면 비공개) · 🤖 2.0 주문(noSchedule)은 예전대로 비공개
  const privacy = noSchedule ? 'private' : YS.privacyFor(finish && finish.preset, sched);
  const privLabel = YS.PRIVACY_LABEL[privacy];
  log(`⬆ 유튜브 업로드 시작 — 「${ch.title}」 · ${sched ? `비공개 → ${sched.kst} (KST) 공개 예약` : privLabel} · 제목 「${title}」`);
  log(`   설명 ${meta.source === 'packaging' ? '패키징 파일' : '(패키징 없음)'} · 챕터 ${meta.chapters}개 · 태그 ${meta.tags.length}개 · AI 합성 표시 = 예`);
  for (const n of (meta.notes || [])) log(`   ⓘ ${n}`);
  let _pt = 0, _pTimer = null, _pLast = null, _pPhase = '';
  const send = () => { _pTimer = null; _pt = Date.now(); ytSend(_pLast); };
  let _logPct = 0;
  const onProgress = (p) => {
    _pLast = { ...base, ...p, queue: Math.max(0, ytPending - 1) };
    const pct = p.total ? Math.floor((p.sent / p.total) * 100) : 0;
    if (pct >= _logPct + 25 && pct < 100) { _logPct = pct - (pct % 25); log(`   ⬆ ${_logPct}% (${(p.sent / 1048576).toFixed(0)}/${(p.total / 1048576).toFixed(0)}MB)`); }
    if (p.phase !== _pPhase) { _pPhase = p.phase; if (_pTimer) clearTimeout(_pTimer); send(); return; }
    if (!_pTimer) _pTimer = setTimeout(send, Math.max(0, 250 - (Date.now() - _pt)));
  };
  const r = await YT.uploadVideo({
    channelId, file, title, description: meta.description, tags: meta.tags, synthetic: true, language: meta.language || 'ko',
    log, onProgress, isAborted: () => !!S.ytAbort, publishAt: sched ? sched.publishAt : undefined, privacy,
  });
  if (_pTimer) { clearTimeout(_pTimer); _pTimer = null; }
  if (r.ok) {
    log(`✅ 유튜브 업로드 완료 — ${sched ? `예약 ${sched.kst} (KST)` : privLabel} · ${r.url} (${_dur(r.sec)})`);
    if (sched) YS.recordAssigned(channelId, sched.ms);   // 성공한 뒤에만 — 다음 편은 그 다음 날
    if (finish) r.finish = await runYtFinish({ channelId, videoId: r.videoId, title, finish: { ...finish, privacy, ...(sched ? { schedule: { publishAt: sched.publishAt, kst: sched.kst } } : {}) } });
    log(`   고정댓글·A/B·종료화면${sched ? '' : '·예약'}은 Studio 에서: ${r.studioUrl}`);
  } else if (r.cancelled) {
    ytSend({ ...(_pLast || base), phase: 'aborted', endedAt: Date.now() });
  } else {
    log(`✗ 유튜브 업로드 실패 — ${r.error}`);
    ytSend({ ...(_pLast || base), phase: 'error', error: r.error, endedAt: Date.now() });
  }
  return r;
}
// 🧷 업로드 마무리(v0.9.33 · core/yt-finish) — 썸네일 A · 재생목록을 API 로 넣고 다시 읽어 확인표를 로그에 남긴다.
//   finish = { scriptPath, preset } — 업로드를 줄 세운 순간의 대본·채널(제작 중 화면이 다른 대본으로 바뀌어도 섞이지 않게 · runCtx 와 같은 이유).
//   업로드 줄(ytChain)에서 돈다 · 어떤 경우에도 던지지 않는다(업로드 성공을 뒤집지 않는다).
function ytFinishJob(ctx, preset) { return { scriptPath: ctx && ctx.scriptPath, preset: preset || null }; }
const THUMB_RETRY_MAX = 4, THUMB_RETRY_MIN = 30;   // 🖼 썸네일 A 다시 찾기(⑥) — 30분 간격 4번(앱을 끄면 남은 다시 찾기는 없어진다)
async function runYtFinish({ channelId, videoId, title, finish }) {
  const YT = require('./core/youtube-upload');
  const YF = require('./core/yt-finish');
  const PK = require('./core/yt-packaging');
  const TF = require('./core/thumb-find');
  try {
    const pf = PK.findPackagingFile(finish.scriptPath);
    let pack = {};
    if (pf) { try { pack = PK.parsePackaging(await fs.promises.readFile(pf, 'utf8')); } catch (_) {} }
    const root = thumbRoot();
    const key = TF.thumbKey(finish.scriptPath);
    const thumbs = root && key ? await TF.findThumbs(root, key, 6) : [];
    const plan = YF.planFinish({ pack, packagingPath: pf, preset: finish.preset, thumbs, schedule: finish.schedule, privacy: finish.privacy });
    const token = async (force) => { const t = await YT.accessToken(channelId, { force }); if (!t.ok) throw new Error(t.error); return t.token; };
    const res = await YF.finishVideo({ channelId, videoId, plan, token, log });
    for (const l of YF.reportLines(title, res)) log(l);
    // 🖼 썸네일 A 가 아직 없으면(지워졌거나 이름이 바뀜) 마무리만 30분 뒤 다시(4번까지 · 안전장치 · 1.0 자동 넘김 ⑥) — 패키징이 있는 대본만(썸네일이 있어야 할 편)
    const tries = Number(finish.thumbRetry) || 0;
    if (!plan.thumbA && pf && key && root && tries < THUMB_RETRY_MAX) {
      log(`⚠ 「${title}」 썸네일 A 를 아직 못 찾았습니다 — ${THUMB_RETRY_MIN}분 뒤 다시 찾아 넣습니다 (${tries + 1}/${THUMB_RETRY_MAX})`);
      setTimeout(() => { try { enqueueYtUpload({ finishOnly: true, channelId, videoId, title, finish: { ...finish, thumbRetry: tries + 1 } }); } catch (_) {} }, THUMB_RETRY_MIN * 60 * 1000);
    } else if (!plan.thumbA && tries >= THUMB_RETRY_MAX) log(`⚠ 「${title}」 썸네일 A 를 ${THUMB_RETRY_MAX}번 다시 찾았지만 없습니다 — Studio 에서 직접 넣으세요: https://studio.youtube.com/video/${videoId}/edit`);
    return res;
  } catch (e) {
    log(`⚠ 업로드 마무리 못 함 — 「${title}」: ${e.message} (Studio 에서 직접 하세요: https://studio.youtube.com/video/${videoId}/edit)`);
    return { items: [], done: 0, failed: 1, manual: 0, error: e.message };
  }
}
/** 렌더가 끝난 뒤 — 채널에 자동 업로드가 켜져 있을 때만. 이미 올린 파일이면 건너뛴다. */
function maybeAutoUpload(pr, file, preset, ctx = null, isVrewMp4 = false) {   // isVrewMp4 = .vrew 로 구운 유튜브 MP4(⏸ 막간 쉼이 들어 있다 — 챕터를 민다)
  if (!preset || !preset.ytAuto) return;
  if (!preset.ytChannelId) { log('⚠ 자동 업로드가 켜져 있지만 올릴 채널이 정해지지 않았습니다 — ⚙ 채널편집 → 📁 폴더 → 업로드채널'); return; }
  const YT = require('./core/youtube-upload');
  const done = YT.findUploaded(preset.ytChannelId, file);
  if (done) {
    log(`⏭ 유튜브 업로드 건너뜀 — 이 파일은 ${done.at} 에 이미 올렸습니다 (https://youtu.be/${done.videoId})`);
    enqueueYtUpload({ finishOnly: true, channelId: preset.ytChannelId, videoId: done.videoId, title: done.title || vrewBaseName(pr, ctx), finish: ytFinishJob(ctx || { scriptPath: S.scriptPath }, preset) });
    return;
  }
  const _ws = WORLD.store && WORLD.store();
  enqueueYtUpload({ file, channelId: preset.ytChannelId, meta: ytMetaFor(pr, ctx, isVrewMp4 ? preset : null), finish: ytFinishJob(ctx || { scriptPath: S.scriptPath }, preset), itemId: (_ws && _ws.item && _ws.item.id) || (activeItem() && activeItem().id) || null });
}
// 🏷 ⚙ 유튜브 채널 카드 — 채널 프로필 그림(받아 둔 파일 · 없으면 그 자리에서 받는다 · 채널당 한 번 · 최대 6초 기다림)을 붙인다(v0.9.34).
ipcMain.handle('yt-status', async () => {
  const st = require('./core/youtube-upload').status();
  const miss = st.channels.filter((c) => !c.broken && !fs.existsSync(path.join(CH_AVATAR_DIR(), c.id + '.jpg')));
  if (miss.length) await Promise.race([Promise.all(miss.map((c) => _ytAvatarFile(c.id, false).catch(() => null))), new Promise((r) => setTimeout(r, 6000))]);
  for (const c of st.channels) {
    const f = path.join(CH_AVATAR_DIR(), c.id + '.jpg');
    try { if (fs.existsSync(f)) c.avatar = { path: f, v: String(fs.statSync(f).mtimeMs | 0) }; } catch (_) {}
  }
  // 👥 구독자 수(v0.9.37 · 로이 「구독자 수가 높은 곳부터 · 구독자 수도 표시」) — channels.list statistics(1단위) · 30분 기억 · 최대 6초.
  //   목록 순서 = 구독자 많은 순(모르는 채널은 뒤에 원래 순서) — 채널편집 「업로드채널」 목록도 이 순서.
  const stale = st.channels.filter((c) => !c.broken && !((_ytSubs.get(c.id) || {}).at > Date.now() - 30 * 60e3));
  if (stale.length) await Promise.race([Promise.all(stale.map((c) => _ytSubsFetch(c.id).catch(() => null))), new Promise((r) => setTimeout(r, 6000))]);
  for (const c of st.channels) { const s = _ytSubs.get(c.id); if (s) { c.subs = s.subs; c.subsHidden = s.hidden; } }
  const order = new Map(st.channels.map((c, i) => [c.id, i]));
  st.channels.sort((a, b) => ((b.subs != null ? b.subs : -1) - (a.subs != null ? a.subs : -1)) || (order.get(a.id) - order.get(b.id)));
  return st;
});
const _ytSubs = new Map();   // 채널ID → { subs, hidden, at }
async function _ytSubsFetch(channelId) {
  const t = await require('./core/youtube-upload').accessToken(channelId);
  if (!t.ok) { _ytSubsWarn(channelId, t.error); return; }
  const r = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=statistics&id=${encodeURIComponent(channelId)}`, { headers: { Authorization: `Bearer ${t.token}` } });
  const j = await r.json().catch(() => ({}));
  const s = j && j.items && j.items[0] && j.items[0].statistics;
  if (s) _ytSubs.set(channelId, { subs: Number(s.subscriberCount) || 0, hidden: !!s.hiddenSubscriberCount, at: Date.now() });
  else _ytSubsWarn(channelId, `(${r.status}) ${(j && j.error && j.error.message) || ''}`);
}
const _ytSubsWarned = new Set();   // 같은 채널 실패는 앱을 켠 동안 한 번만 로그
function _ytSubsWarn(id, why) { if (_ytSubsWarned.has(id)) return; _ytSubsWarned.add(id); log(`👥 구독자 수 못 받음 — ${id}: ${why}`);
}
// ↩ 자기 프로젝트 파일을 버리고 앱 기본(Priming Upload)으로(v0.5.91)
ipcMain.handle('yt-use-default-client', () => {
  const out = require('./core/youtube-upload').useDefaultClient();
  if (out.ok) log(`↩ 유튜브 연결 — 앱 기본(Priming Upload)으로 돌아갔습니다${out.cleared ? ` (다른 프로젝트라 기존 채널 연결 ${out.cleared}개를 지웠습니다 — 다시 연결하세요)` : ''}`);
  return out;
});
// 📥 (고급) 내 구글 프로젝트 파일 가져오기 — 기본 연결이 앱에 들어 있어 보통은 필요 없다. 자기 한도를 쓰고 싶을 때만.
ipcMain.handle('yt-import-client', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '내 구글 프로젝트 연결 파일 고르기 (client_secret_….json) — 고급', properties: ['openFile'],
    defaultPath: defaultDownloadDir() || undefined, filters: [{ name: '유튜브 연결 파일', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
  const out = require('./core/youtube-upload').importClient(r.filePaths[0]);
  if (out.ok) log(`📥 유튜브 연결 파일 가져옴 — 프로젝트 ${out.projectId || '?'}${out.cleared ? ` (다른 프로젝트라 기존 채널 연결 ${out.cleared}개를 지웠습니다 — 다시 연결하세요)` : ''}`);
  else log(`✗ 유튜브 연결 파일 — ${out.error}`);
  return out;
});
// 🔗 채널 연결 — 인자 없음 = ＋ 새 채널 추가 · { id } = 그 카드의 🔄 다시 연결(다른 채널을 고르면 저장하지 않음 · 카드 메모의 메일 = 로그인 힌트 · v0.9.36)
ipcMain.handle('yt-connect', async (_e, args = {}) => {
  const YT = require('./core/youtube-upload');
  const cur = args && args.id ? YT.status().channels.find((c) => c.id === args.id) : null;
  const r = await YT.connectChannel({ openUrl: (u) => openLink(u), log, ...(cur ? { expectId: cur.id, expectTitle: cur.title, loginHint: cur.memo } : {}) });
  if (r.ok && r.channel) { try { await _ytAvatarFile(r.channel.id, true); } catch (_) {} }   // 🏷 다시 연결하면 채널 그림도 새로
  if (!r.ok) log(`${r.mismatch ? '⚠' : '✗'} 유튜브 채널 연결 — ${r.error}`);
  try { if (win.isMinimized()) win.restore(); win.focus(); } catch (_) {}
  return r;
});
ipcMain.handle('yt-disconnect', async (_e, id) => {
  const r = await require('./core/youtube-upload').disconnect(id);
  if (r.ok) log('🔌 유튜브 채널 연결 해제');
  return r;
});
ipcMain.handle('yt-reorder', (_e, ids) => require('./core/youtube-upload').reorderChannels(ids));   // ↕ 채널 순서(끌어서)
ipcMain.handle('yt-set-memo', (_e, { id, memo } = {}) => require('./core/youtube-upload').setMemo(id, memo));   // 📝 채널 카드 로그인 계정 메모(v0.9.35)
ipcMain.handle('yt-abort', () => { S.ytAbort = true; return true; });
// Studio·영상 주소 열기 — 유튜브 주소만 연다(임의 주소를 외부 브라우저로 넘기지 않는다).
ipcMain.handle('yt-open-url', (_e, u) => {
  const s = String(u || '');
  if (!/^https:\/\/(studio\.youtube\.com|youtu\.be|www\.youtube\.com)\//.test(s)) return false;
  openLink(s); return true;
});
// ⬆ 지금 대본의 MP4 를 올린다(자동 업로드를 끈 채널 · 실패 뒤 다시). MP4 는 이미 구워져 있어야 한다.
/** 한 편의 업로드 파일 경로 — ⬆ 업로드(이 대본 · 큐 전체)가 같은 규칙을 쓴다. */
function ytFileFor(pr, ctx, preset, isWb) {
  const baseName = vrewBaseName(pr, ctx);
  return isWb
    ? path.join(wbFinalDir(preset) || ctx.outRoot, `${baseName}_whiteboard.mp4`)
    : uploadMp4Path(baseName, preset, path.join(ctx.outRoot, `${baseName}.vrew`));
}
ipcMain.handle('yt-upload-current', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const YT = require('./core/youtube-upload');
  const isWb = args.kind === 'whiteboard';   // ✏ 화이트보드 MP4 도 같은 버튼으로(v0.5.81)
  const kindName = isWb ? '화이트보드 MP4' : 'MP4';
  // ⬆ 큐에 대본이 여럿이면 「큐 전체 / 이 대본만」을 묻는다(로이 2026-09-27: 하이디 12편을 칩마다 눌러 올려야 했다).
  const q = S.modes[S.mode];
  const qItems = (q && q.items) || [];
  let all = false;
  if (qItems.length > 1) {
    const c = await dialog.showMessageBox(win, {
      type: 'question', title: '유튜브 업로드', buttons: [`큐 전체 ${qItems.length}편`, '이 대본만', '취소'], defaultId: 0, cancelId: 2, noLink: true,
      message: `큐에 대본이 ${qItems.length}개 있습니다. 어디까지 올릴까요?`,
      detail: '큐 전체 = 각 대본의 채널(업로드채널·업로드 폴더)로 차례로 업로드합니다(공개 상태 = 각 채널 설정 · 기본 일부 공개).\n이미 올린 파일과 MP4 가 없는 대본은 건너뛰고 로그에 남깁니다.',
    });
    if (c.response === 2) return { queued: 0, cancelled: true };
    all = c.response === 0;
  }

  if (!all) {
    const preset = resolvePreset(args.presetName);
    const chId = preset && preset.ytChannelId;
    if (!chId) throw new Error('이 채널에 올릴 유튜브 채널이 정해지지 않았습니다 — ⚙ 채널편집 → 📁 폴더 → 업로드채널에서 고르세요.');
    const ctx = { parsed: S.parsed, scriptPath: S.scriptPath, outRoot: S.outRoot };
    let n = 0;
    for (const pr of S.parsed.projects) {
      const file = ytFileFor(pr, ctx, preset, isWb);
      if (!fs.existsSync(file)) throw new Error(`${kindName} 가 없습니다 — ④ 완성을 「${isWb ? '✏ 화이트보드 MP4' : '🎬 유튜브 MP4'}」로 두고 ⚡ 만들기를 먼저 하세요.\n(찾은 위치: ${file})`);
      const meta1 = ytMetaFor(pr, ctx, isWb ? null : preset);
      // 🛡 같은 파일·같은 제목·유튜브 채널의 같은 제목 — 하나라도 있으면 묻는다(「한 번 더」를 고르면 force 로 통과)
      const dup = await YT.checkDuplicate({ channelId: chId, file, title: meta1.title });
      if (dup.warn) log(`⚠ ${dup.warn}`);
      let force = false;
      if (dup.dup) {
        const c = await dialog.showMessageBox(win, {
          type: 'question', title: '이미 올린 영상', buttons: ['🧷 마무리만 (썸네일·재생목록)', '한 번 더 올리기', '취소'], defaultId: 0, cancelId: 2, noLink: true,
          message: `「${meta1.title}」 — ${dup.reason}.`, detail: `${dup.url}

마무리만 = 다시 올리지 않고 그 영상에 썸네일 A 와 재생목록만 넣습니다(이미 들어간 것은 건너뜀).
한 번 더 올리면 채널에 비공개 영상이 하나 더 생깁니다(같은 제목이 둘).`,
        });
        if (c.response === 2) continue;
        if (c.response === 0) {
          if (dup.videoId) { enqueueYtUpload({ finishOnly: true, channelId: chId, videoId: dup.videoId, title: meta1.title, finish: ytFinishJob(ctx, preset) }); n++; }
          continue;
        }
        force = true;
      }
      enqueueYtUpload({ file, channelId: chId, meta: meta1, force, finish: ytFinishJob(ctx, preset), itemId: (activeItem() && activeItem().id) || null });
      n++;
    }
    return { queued: n };
  }

  const { jobs, skipped, finishes } = planQueueUploads(qItems, {
    headerPresetName: args.presetName, resolvePreset, kindName,
    fileFor: (pr, ctx, preset) => ytFileFor(pr, ctx, preset, isWb),
    exists: (f) => fs.existsSync(f), findUploaded: (ch, f) => YT.findUploaded(ch, f),
  });
  for (const j of jobs) enqueueYtUpload({ file: j.file, channelId: j.channelId, meta: ytMetaFor(j.pr, j.ctx, isWb ? null : j.preset), finish: ytFinishJob(j.ctx, j.preset), itemId: j.itemId || null });
  // 🧷 이미 올린 편은 다시 올리지 않고 마무리(썸네일 A · 재생목록)만 — 빠진 것만 채운다
  for (const f of finishes) enqueueYtUpload({ finishOnly: true, channelId: f.channelId, videoId: f.videoId, title: f.title, finish: ytFinishJob(f.ctx, f.preset) });
  log(`⬆ 큐 전체 업로드 — ${jobs.length}편 줄 세움${skipped.length ? ` · 건너뜀 ${skipped.length}편` : ''}`);
  for (const s of skipped) log(`   ⏭ ${s}`);
  return { queued: jobs.length, skipped: skipped.length };
});
/**
 * ⬆ 큐 전체 업로드 계획 — 무엇을 어느 채널로 올리고 무엇을 왜 건너뛰나(부작용 없음 · test:youtube 가 원문을 실행한다).
 *   채널은 **항목 우선**(없으면 헤더 채널 — CLAUDE.md 큐 설정 우선순위) · 대본을 바꾸지 않고 항목의 parsed 로 계산.
 *   이미 올린 파일은 묻지 않고 건너뛴다(한 편씩 「한 번 더」를 물으면 일괄의 뜻이 없다 — 다시 올리려면 그 대본만).
 */
function planQueueUploads(items, o) {
  const jobs = [], skipped = [], finishes = [];
  for (const it of items || []) {
    const name = it.scriptPath ? String(it.scriptPath).split(/[\\/]/).pop().replace(/\.md$/i, '') : '대본';
    const pn = (it.settings && it.settings.presetName) || o.headerPresetName;
    const preset = o.resolvePreset(pn);
    const chId = preset && preset.ytChannelId;
    if (!it.parsed || !it.parsed.projects) { skipped.push(`${name} — 대본을 읽지 못함`); continue; }
    if (!chId) { skipped.push(`${name} — 채널 「${pn || '?'}」에 업로드채널이 없음`); continue; }
    const ctx = { parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot };
    for (const pr of it.parsed.projects) {
      const file = o.fileFor(pr, ctx, preset);
      if (!o.exists(file)) { skipped.push(`${name} — ${o.kindName} 없음 (${file})`); continue; }
      if (jobs.some((j) => j.channelId === chId && j.file === file)) continue;   // 같은 대본이 큐에 두 번
      const done = o.findUploaded(chId, file);
      if (done) { skipped.push(`${name} — ${done.at} 에 이미 올림 (https://youtu.be/${done.videoId}) → 마무리만`); finishes.push({ ctx, channelId: chId, preset, videoId: done.videoId, title: done.title || name }); continue; }
      jobs.push({ pr, ctx, file, channelId: chId, preset, itemId: it.id });
    }
  }
  return { jobs, skipped, finishes };
}

/** 한 편을 화이트보드 MP4 로. 게이트(음성·이미지 누락)는 호출부가 본다. 어떤 경우에도 던지지 않는다. */
/** ✏ 화이트보드 완성물 폴더 — 채널 「화이트보드」 → 윈도우 다운로드 → ''(작업 폴더에 그대로). 렌더·⬆ 업로드가 같은 값을 쓴다. */
function wbFinalDir(preset) { return String((preset && preset.outWhiteboard) || '').trim() || defaultDownloadDir() || ''; }
async function runWhiteboardFor(pr, outRoot, { preset = null, force = false, captionMaxChars = 7, ctx = null } = {}) {
  const WP = require('./core/whiteboard-pipeline');
  const WCfg = require('./core/whiteboard-config');
  const cfg = WCfg.load();
  const conc = WCfg.effectiveConcurrency(cfg);
  // 📁 완성물이 떨어질 곳 — 채널의 「화이트보드 출력」, 비어 있으면 **윈도우 다운로드 폴더**(로이 2026-09-16).
  //   그것도 못 구하면 작업 폴더에 그대로 둔다(작업이 막히면 안 된다).
  const finalDir = wbFinalDir(preset);
  // 🎵 배경음악 — 채널 설정(.vrew·유튜브 MP4 와 같은 resolveBgm). 화이트보드는 음성 트랙에 섞는다.
  //   runMakeAllCore 가 이미 골라 뒀으면(preset.bgm) 그대로 쓴다 — 다시 고르면 로그가 두 번 찍힌다.
  const _bg = (preset && preset.bgm) || resolveBgm(preset || {}, ctx ? ctx.scriptPath : S.scriptPath, log).bgm;
  const bgm = (_bg && _bg.enabled) ? { file: _bg.audioPath, volume: _bg.volume, loop: _bg.loop } : null;
  try {
    return await _runOnLanes(['whiteboard'], `${prLabel(pr)} 화이트보드 렌더`, () => WP.runWhiteboard(pr, outRoot, {
      log, isAborted: () => S.abort, baseName: vrewBaseName(pr, ctx),
      capLongEdge: cfg.capLongEdge, concurrency: conc, force, finalDir,
      // 💬 자막 — .srt 는 언제나 내고, 굽기는 ⚙ 스위치를, 모양(글자·위치·폰트)은 **채널 설정**을 따른다.
      captionMaxChars, burnSubtitle: cfg.subtitle !== false,
      subtitleStyle: (preset && preset.wbSub) || null,
      bgm,
      onProgress: () => pushDtoUpdate(),
    }));
  } catch (e) { return { ok: false, error: e.message }; }
}
ipcMain.handle('get-whiteboard-config', () => require('./core/whiteboard-config').load());
ipcMain.handle('set-whiteboard-config', (_e, patch) => require('./core/whiteboard-config').save(patch || {}));
// 📋 장면 계획만 — 파이썬을 부르지 않는다(즉시). 관문 A 와 같은 문구를 보여 준다.
ipcMain.handle('whiteboard-plan', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const WP = require('./core/whiteboard-pipeline');
  const WCfg = require('./core/whiteboard-config');
  const cfg = WCfg.load();
  const out = [];
  for (const pr of S.parsed.projects) {
    if (args.shortsNum && pr.shortsNum !== args.shortsNum) continue;
    const plan = WP.planWhiteboard(pr, { capLongEdge: cfg.capLongEdge, concurrency: WCfg.effectiveConcurrency(cfg) });
    for (const l of plan.lines) log(l);
    out.push({ shortsNum: pr.shortsNum, lines: plan.lines, ok: plan.ok });
    try {
      await dialog.showMessageBox(win, {
        type: 'info', title: '📋 화이트보드 장면 계획', message: `장면 ${plan.scenes.length}개 · 총 ${WP.fmtDur(plan.totalSec)} · 렌더 약 ${WP.fmtDur(plan.estimateSec)} 예상`,
        detail: plan.lines.join('\n'), buttons: ['확인'], noLink: true,
      });
    } catch (_) {}
  }
  return out;
});
// ✏ 렌더 — **전 과정**이다: 음성(TTS) → 이미지 → 화이트보드 렌더.
//   🔴 예전엔 4단계(렌더)만 해서, 음성·이미지가 없으면 「이미지 미생성」 팝업만 띄우고 아무것도 만들지
//     않았다(로이 2026-09-16: "렌더를 누르면 TTS·이미지 작업이 진행되고 렌더가 진행되어야지").
//   🔑 1~3단계를 여기 복제하지 않는다 — `runMakeAllCore` 가 그 순서·게이트·이상 이미지 재생성·
//     절전 차단·로그를 이미 갖고 있다. 두 벌로 두면 반드시 갈라진다(이 저장소의 단골 사고).
//     여기서는 **출력만 화이트보드로 고정**한다.
//   ⚠ TTS 를 돌리므로 `enqueueTtsJob`(직렬 큐)을 반드시 거친다 — 안 그러면 다른 TTS 작업과 겹쳐
//     공용 TTS 매니저가 깨진다(v0.2.57 사고).
ipcMain.handle('whiteboard-build', (_e, args = {}) => { const _it = activeItem(); return enqueueTtsJob('화이트보드 렌더', async () => {   // 🎬 누른 순간의 대본(줄을 서는 사이 다른 대본을 골라도)
  if (!S.parsed && !_it) throw new Error('대본을 먼저 여세요.');
  await makeRun(_it, () => runMakeAllCore({ ...args, outTarget: 'whiteboard', outMode: 'full', openVrew: args.openVrew !== false }));   // 🎬 제작 칸
  return S.parsed ? P.toDTO(S.parsed) : null;
}); });

ipcMain.handle('export-vrew', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  // 🔴 시작 시점 고정 — 재생성·MP4 굽기 사이에 큐에서 다른 대본을 골라도 이름·폴더·업로드 제목이 따라가지 않게(2026-10-05 1007/1009 사고)
  const parsed = S.parsed, outRoot = S.outRoot, scriptPath = S.scriptPath; const runCtx = { parsed, scriptPath, outRoot };
  // 🔴 앞서 누른 ⏹ 중단이 남아 있으면 아래 sweep 뒤의 **순차 재생성이 즉시 멈춰** 막다른 길이 된다 —
  //   이미지는 지워졌는데 다시 만들어지지 않고 게이트가 .vrew 를 막아 눌러도 눌러도 같은 팝업만 뜬다
  //   (로이 2026-09-07 실제로 겪음: `⏹ 중단됨` → `순환 엔진 모두 소진` → `.vrew 건너뜀` 4연속).
  //   다른 핸들러 20여 곳은 전부 시작할 때 이걸 한다 — 여기만 빠져 있었다.
  resetWorkAbort();
  const { shortsNum = null, presetName = null, captionStyle = null, captionMaxChars = 7, aiNotice = false, styleId: _styleArg = null, engine = null } = args;
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선
  const outMode = normOutMode(args.outMode);
  if (outMode !== 'full') log(`💾 .vrew 내보내기 — ${outModeLabel(outMode)}`);
  // 🎬 mp4:true = .vrew 를 다시 만든 뒤 그걸로 유튜브 MP4 까지 굽는다(음성·이미지는 이미 있는 것을 쓴다).
  const mp4Go = !!args.mp4 && outMode === 'full';
  if (args.mp4 && !mp4Go) log('⚠ 유튜브 MP4 는 출력 방식이 「전체」일 때만 만듭니다 — .vrew 만 만듭니다');
  try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
  let preset = resolvePreset(presetName);   // 🔑 이름이 이긴다(낡은 전역이 자막·AI고지를 뒤바꾸지 않게)
  if (preset && captionStyle) {
    preset = { ...preset, captionStyle: { ...(preset.captionStyle || {}), ...captionStyle } };
  }
  preset = resolveAiNotice(preset, aiNotice); // 사용자 선택(작업바 체크박스)
  if (preset) preset = { ...preset, ytAuto: args.uploadAfter === 'on' };   // 업로드 여부는 헤더 체크박스만(채널 값 무시)
  await ensureBgmAiPick(preset, scriptPath, ((parsed && parsed.projects) || [])[0], log);   // 🎵🤖 AI 선곡(⚡ 만들기 4단계와 같게)
  preset = resolveBgm(preset, scriptPath, log);   // 🎵 채널 배경음악
  await capMarksEnsure(parsed);   // ✂🤖 자막 끊어 읽기(⚡ 만들기 4단계와 같게)
  const outs = [];
  const incomplete = [];
  const noTts = [];   // 음성 누락으로 건너뛴 편
  for (const pr of parsed.projects) {
    if (shortsNum && pr.shortsNum !== shortsNum) continue;
    // 검정·노이즈면 비우고 **그 자리에서 순차 재생성**한다.
    //   🔴 예전엔 비우기만 하고 "🔄 로 다시 만든 뒤 저장하세요" 라고 안내했는데, 그러면 **막다른 길**이 된다 —
    //     파일은 사라졌는데 아무것도 안 만들어지고 게이트에 막혀 .vrew 도 안 나온다(로이 2026-08-19 실제로 겪음:
    //     [고전_0821] G10·G19·G33 이 지워지기만 하고 끝났다). ⚡만들기 4단계와 동작을 맞춘다.
    const dirsB = shortsDirs(outRoot, pr.shortsNum);   // ⚠ sweep 은 이 폴더 안의 파일만 지운다(첨부 원본 보호)
    const bad = await sweepBadVisuals(pr, log, dirsB.media);
    if (bad.length) {
      log(`⬛ ${prLabel(pr)} — 이상 시각물(검정·노이즈) ${bad.length}개(G${bad.join(', G')}) 감지 → 순차 재생성`);
      pushDtoUpdate();
      try { await runRotatingImages(pr, dirsB.media, log, styleId, engine || 'rotate', bad, 0, true); }
      catch (e) { log(`⚠ 재생성 오류: ${e.message}`); }
      const still = await sweepBadVisuals(pr, log, dirsB.media);
      if (still.length) log(`⛔ ${prLabel(pr)} — 재생성 후에도 이상: G${still.join(', G')} (프롬프트를 바꿔 🔄 재생성하세요)`);
      pushDtoUpdate();
    }
    const miss = gateVisual(outMode) ? missingVisualGroups(pr) : [];
    if (miss.length) {
      incomplete.push({ label: prLabel(pr), nums: miss });
      log(`⛔ ${prLabel(pr)} — 이미지 미생성 그룹 ${miss.length}개 (G${miss.join(', G')}) → .vrew 건너뜀`);
      continue;
    }
    const mtts = gateTts(outMode) ? missingTtsNums(pr) : [];
    if (mtts.length) {
      noTts.push({ label: prLabel(pr), n: mtts.length, total: (pr.sentences || []).length, head: mtts.slice(0, 8).join(', '), headN: 8 });
      log(`⛔ ${prLabel(pr)} — 음성 없는 문장 ${mtts.length}/${(pr.sentences || []).length}개 (컷 ${mtts.slice(0, 8).join(', ')}${mtts.length > 8 ? ' …' : ''}) → .vrew 건너뜀`);
      continue;
    }
    const dirs = shortsDirs(outRoot, pr.shortsNum);
    const baseName = vrewBaseName(pr, runCtx);
    const vrewPath = path.join(outRoot, `${baseName}.vrew`);
    try {
      if (gateTts(outMode)) await P.quietPass(pr.sentences, preset, dirs.tts, log, () => S.abort);   // ✂ 쉼 줄이기(4단계와 같은 자리)
      const build = () => P.buildProjectVrew(pr, vrewPath, preset, log, captionMaxChars); // 배속은 음성에 이미 반영
      const res = await buildForMode(outMode, pr, build);
      P.writeSrt(pr, path.join(dirs.subtitles, `${baseName}.srt`), captionMaxChars, preset);   // ⏸ .vrew 와 같은 preset — 막간 쉼만큼 뒤 자막이 밀린다
      outs.push({ shortsNum: pr.shortsNum, vrewPath, clipCount: res.clipCount, imageCount: res.imageCount });
      log(`✓ ${baseName}.vrew (clip ${res.clipCount}, image ${res.imageCount})`);
      if (mp4Go) {
        const mr = await renderUploadMp4(vrewPath, baseName, preset, pr, runCtx);
        if (mr.ok) { outs[outs.length - 1].mp4Path = mr.output; try { shell.openPath(mr.output); } catch (_) {} }
        else if (!mr.cancelled) shell.openPath(vrewPath); // 실패하면 Vrew 로 마무리할 수 있게
      } else shell.openPath(vrewPath); // 생성 즉시 Vrew로 열어 바로 렌더 가능
    } catch (e) {
      log(`✗ ${prLabel(pr)} 실패: ${e.message}`);
    }
  }
  warnIncompleteVisuals(incomplete);
  warnMissingTts(noTts);
  return { outRoot, outs };
});

// ── 이미지 순환(rotation) ── 순서대로 엔진을 돌며 '남은(미생성) 그룹'만 생성. 한 엔진이 한도면 다음 엔진으로 이어감.
//   startEngine = 사용자가 고른 엔진(맨 앞 우선). ComfyUI 는 순환 제외(별도 단독).
// Nano Banana 2 Lite (Gemini 이미지 API) — 브라우저 없이 API 로 이미지 생성. imgEngine==='gemini' 일 때.
async function runGeminiImages(project, imagesDir, logger, styleId, onlyNums, force = false) {
  require('./core/visual-span').markCovered(project, hasVisual);
  const GI = require('./core/gemini-image');
  if (!GI.hasKey()) { logger('⚠ Gemini API 키 없음 — ⚙ 채널편집의 「Gemini 키」를 설정하세요.'); return; }
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const targets = project.groups.filter((g) => g.imagePrompt && g.imagePrompt.trim() && !imgDone(g, force) && (!onlyNums || onlyNums.includes(g.num)));
  if (!targets.length) { logger(noTargetMsg(onlyNums)); return; }
  try { fs.mkdirSync(imagesDir, { recursive: true }); } catch {}
  const model = GI.loadConfig().model;
  logger(`🍌 Nano Banana 2 Lite (Gemini API · ${model}) — ${targets.length}장 즉시 생성`);
  const cr = await _charRefsFor(imagesDir, logger);
  for (const g of targets) {
    if (S.abort) { logger('⏹ 중단됨'); break; }
    let refParts = null, extra = '';
    if (cr) ({ refParts, extra } = await cr.forGroup(project, g, stylePrompt));
    const prompt = P.buildImagePrompt(stylePrompt, g.imagePrompt) + extra;
    const base = P.claimPath(path.join(imagesDir, String(g.num).padStart(2, '0') + '.png'), g.imagePath, P.IMG_EXTS).replace(/\.png$/, '');   // 🔒
    let r, tries = 0;
    for (;;) {   // 429: 분당 한도는 기다렸다가 같은 그룹을 다시(최대 3번) · 그 밖(하루·무료·충전)은 재시도하지 않는다
      r = await GI.generateImageToFile({ prompt, aspect: project.aspect || '16:9', outPathNoExt: base, refParts });
      const q = r && r.quota;
      if (r.ok || !q || S.abort) break;
      if ((q.kind === 'minute' || q.kind === 'unknown') && ++tries <= (q.kind === 'minute' ? 3 : 2)) {
        const w = Math.min(Math.max(q.retryAfterSec || 20, 5), 90);
        logger(`  ⏳ G${g.num} 요청 한도(${q.kind === 'minute' ? '분당' : '429'}) — ${w}초 기다렸다가 다시 시도합니다(${tries}회)`);
        await _sleepMs(w * 1000); continue;
      }
      break;
    }
    if (r.ok) { g.imagePath = r.path; logger(`  ✓ G${g.num} → ${path.basename(r.path)}`); pushDtoUpdate(); }
    else if (r.quota) {   // 한도 — 남은 그룹마다 같은 오류를 받지 않도록 여기서 멈춘다
      logger(`  ✗ G${g.num} 실패: ${r.error.slice(0, 120)}`);
      GI.explain429(r.quota, Date.now()).forEach((l) => logger(l));
      const left = targets.filter((x) => !x.imagePath || !fs.existsSync(x.imagePath)).length;
      logger(`⏹ 남은 ${left}장은 만들지 않고 멈춥니다 — 이미 만든 그림은 그대로이니 한도가 풀린 뒤 「이미지」를 다시 누르면 이어서 만듭니다.`);
      break;
    }
    else { logger(`  ✗ G${g.num} 실패: ${r.error}`); }
  }
}

// 🌙 나노바나나 2.1 배치 — 이미지 도구 항목 「나노바나나 2.1 배치」(imgEngine==='gemini-batch' · 로이 2026-10-08).
//   한 이미지 단계 안에서 ① 이 대본의 미회수 배치가 있으면 먼저 회수(앱을 닫았다 켠 경우) ② 남은 그룹을 배치로 제출
//   ③ 끝날 때까지 기다림(15초 간격 · 최대 30분 · TTS 와는 병렬) ④ 회수해 media-N 에 저장하고 그룹에 연결.
//   🔑 앱을 닫아도 job 은 ~/.shots-maker/gemini-batches.json 에 남는다 → 다음 「이미지 / ⚡ 만들기」 첫머리가 이어서 회수한다.
//   ⛔ 배치는 인물 참조(👤)를 싣지 못한다(요청마다 시트를 넣으면 인라인 20MB 초과) — 인물 일관성은 「즉시」 항목.
//   ⛔ 이미 다른 배치에 실린 그룹은 또 싣지 않는다(이중 과금 방지).
const GEMINI_BATCH_POLL_MS = 15000;
const GEMINI_BATCH_CHUNK = 40;   // 한 배치에 싣는 장수 — 완료된 응답은 장당 약 3.6MB(79장=285MB·구글이 두 벌 보관). 너무 크면 받다 시간 초과·V8 문자열 한도(약 512MB)에 걸린다(아내 PC 2026-10-10)
const GEMINI_BATCH_MAX_WAIT_MS = 30 * 60 * 1000;
const _sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// 회수한 결과 이미지를 그룹에 저장·연결한다. 저장한 장수를 돌려준다.
function _geminiBatchApply(job, results, logger) {
  const byKey = {}; (job.items || []).forEach((it) => { byKey[it.key] = it; });
  let saved = 0;
  for (const r of results) {
    const it = byKey[r.key]; if (!it) continue;
    if (!r.ok) { logger(`  ✗ ${r.key}: ${r.error}`); continue; }
    try {
      const dir = shortsDirs(job.outRoot, it.shortsNum).media;
      fs.mkdirSync(dir, { recursive: true });
      const pr = S.parsed && S.parsed.projects.find((p) => p.shortsNum === it.shortsNum);
      const g = pr && pr.groups.find((x) => x.num === it.groupNum);
      const out = P.claimPath(path.join(dir, `${String(it.groupNum).padStart(2, '0')}.${r.ext}`), g && g.imagePath, P.IMG_EXTS);   // 🔒 이웃 그룹 파일 위에 쓰지 않는다
      fs.writeFileSync(out, r.buffer); saved++;
      if (g) { g.imagePath = out; g.imageStatus = 'done'; }
    } catch (e) { logger(`  저장 실패 ${r.key}: ${e.message}`); }
  }
  return saved;
}
// 이 대본의 미회수 배치를 끝날 때까지 기다렸다가 회수한다. 끝까지 못 기다리면(시간 초과·중단) job 은 남겨 둔다.
async function _geminiBatchCollect(scriptPath, logger) {
  const BS = require('./core/gemini-batch-store'); const GI = require('./core/gemini-image');
  if (!scriptPath) return;
  for (const job of BS.pendingAllForScript(scriptPath)) {
    const t0 = Date.now(); let fails = 0, lastNote = 0;
    for (;;) {
      if (S.abort) { logger('⏹ 중단됨 — 배치는 구글에서 계속 처리됩니다(다음에 「이미지 / ⚡ 만들기」를 누르면 이어서 회수)'); return; }
      let _told = false;
      const c = await GI.checkBatch({ batchName: job.batchName, onResultStart: () => { if (!_told) { _told = true; logger(`📥 배치가 끝났습니다(${job.count || '?'}장) — 그림을 받는 중입니다. 장수에 따라 약 ${Math.max(1, Math.round((job.count || 40) * 3.6 / 60))}~${Math.max(3, Math.round((job.count || 40) * 3.6 / 15))}분 걸릴 수 있습니다 · 앱을 끄지 마세요`); } } });
      if (!c.ok) {
        if (++fails >= 4) { logger('⚠ 배치 확인·받기 실패(' + c.error + ') — 그림은 구글에 있을 수 있습니다. 「이미지」를 다시 누르면 이어서 가져옵니다'); break; }
      } else {
        fails = 0; BS.update(job.batchName, { state: c.state });
        if (c.done) {
          if (!/SUCCEEDED/i.test(c.state)) { logger(`⚠ 배치 종료 상태: ${c.state} (실패/취소/만료) — 이 그룹들은 다시 만들 수 있습니다`); BS.update(job.batchName, { collected: true }); break; }
          const saved = _geminiBatchApply(job, c.results, logger);
          BS.update(job.batchName, { state: c.state, collected: true, collectedAt: Date.now(), saved });
          logger(`📥 배치 회수 완료 — ${saved}/${job.count}장 저장·연결 (${job.model || ''})`);
          break;
        }
      }
      const waited = Date.now() - t0;
      if (waited >= GEMINI_BATCH_MAX_WAIT_MS) { logger(`⏳ 배치가 ${Math.round(waited / 60000)}분이 지나도 안 끝났습니다 — 기다림을 멈춥니다. 나중에 「이미지 / ⚡ 만들기」를 다시 누르면 이어서 회수합니다(앱을 닫아도 유지)`); return; }
      if (waited - lastNote >= 60000) { lastNote = waited; logger(`  ⏳ 배치 처리 중 (${Math.round(waited / 60000)}분 경과 · ${(c && c.state) || ''})`); }
      await _sleepMs(GEMINI_BATCH_POLL_MS);
    }
  }
}
async function runGeminiBatchImages(project, imagesDir, logger, styleId, onlyNums, force = false) {
  require('./core/visual-span').markCovered(project, hasVisual);
  const GI = require('./core/gemini-image'); const BS = require('./core/gemini-batch-store');
  if (!GI.hasKey()) { logger('⚠ Gemini API 키 없음 — ⚙ 설정의 API 키를 넣으세요.'); return; }
  const need = () => project.groups.filter((g) => g.imagePrompt && g.imagePrompt.trim() && !imgDone(g, force) && (!onlyNums || onlyNums.includes(g.num)));
  if (!need().length) { logger(noTargetMsg(onlyNums)); return; }
  const sp = S.scriptPath;
  await _geminiBatchCollect(sp, logger);   // ① 앱을 닫았다 켠 경우: 이전에 제출한 배치 먼저 회수
  if (S.abort) return;
  const inFlight = new Set();   // 시간 초과로 남은 배치에 실린 그룹은 또 싣지 않는다
  if (sp) BS.pendingAllForScript(sp).forEach((j) => (j.items || []).forEach((it) => inFlight.add(it.key)));
  const keyOf = (g) => `s${project.shortsNum}g${g.num}`;
  const targets = need().filter((g) => !inFlight.has(keyOf(g)));
  if (!targets.length) { pushDtoUpdate(); logger(inFlight.size ? '⏳ 남은 그림은 이미 제출한 배치에 들어 있습니다 — 나중에 다시 누르면 회수합니다' : noTargetMsg(onlyNums)); return; }
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const model = GI.loadConfig().model;
  try {   // 👤 배치는 인물 참조를 싣지 않는다 — 카드가 있으면 알려 둔다
    if (GI.loadConfig().charRefs !== false && sp && require('./core/char-refs').parseCards(fs.readFileSync(sp, 'utf8')).length) {
      logger('  👤 배치는 인물 참조를 쓰지 않습니다 — 인물 일관성이 필요하면 「나노바나나 2.1 즉시」로 그리세요.');
    }
  } catch {}
  logger(`🌙 나노바나나 배치 (${model}) — ${targets.length}장 제출 (즉시 생성가의 50%)`);
  // 🔴 한 번에 다 싣지 않고 GEMINI_BATCH_CHUNK 장씩 나눠 제출한다(큰 배치는 완료 응답이 수백 MB — 받다가 시간 초과).
  const chunks = [];
  for (let i = 0; i < targets.length; i += GEMINI_BATCH_CHUNK) chunks.push(targets.slice(i, i + GEMINI_BATCH_CHUNK));
  let submitted = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const part = chunks[ci];
    const r = await GI.submitBatch({
      requests: part.map((g) => ({ key: keyOf(g), prompt: P.buildImagePrompt(stylePrompt, g.imagePrompt), aspect: project.aspect || '16:9' })),
      model, displayName: ((S.parsed && S.parsed.fileTitle) || 'priming') + (chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''),
    });
    if (!r.ok) { logger('✗ 배치 제출 실패: ' + r.error.slice(0, 160)); if (r.quota) GI.explain429(r.quota, Date.now()).forEach((l) => logger(l)); break; }
    BS.add({
      batchName: r.batchName, model: r.model, scriptPath: sp, outRoot: path.dirname(imagesDir),
      title: (S.parsed && S.parsed.fileTitle) || '', items: part.map((g) => ({ key: keyOf(g), shortsNum: project.shortsNum, groupNum: g.num })),
      styleId, count: r.count, state: 'JOB_STATE_PENDING', submittedAt: Date.now(), collected: false,
    });
    submitted += r.count;
    logger(`🌙 배치 제출 완료${chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''} — ${r.count}장 (${r.batchName}) · 끝날 때까지 이 단계에서 기다립니다(보통 3~5분 · 앱을 닫아도 유지)`);
  }
  if (submitted) await _geminiBatchCollect(sp, logger);   // ②③ 기다렸다가 회수(배치마다 차례로)
  // 🔴 못 받은 배치가 남았으면 「완료」처럼 보이지 않게 분명히 알린다(아내 PC: 「이미지 완료」인데 그림이 없었다)
  try {
    const left = sp ? BS.pendingAllForScript(sp) : [];
    if (left.length) logger(`⚠ 그림 ${left.reduce((a, j) => a + (j.count || 0), 0)}장을 아직 못 받았습니다(배치 ${left.length}개) — 구글에서는 만들어 두었을 수 있습니다. 「이미지」를 다시 누르면 이어서 가져옵니다(⛔ 🔄 재생성은 누르지 마세요 — 새로 제출해 요금이 또 나갑니다)`);
  } catch {}
  pushDtoUpdate();
}

// 👤 인물 일관성(나노바나나 전용 · core/char-refs) — 대본 인물 카드가 있으면 인물 시트를 <출력>/characters/ 에 만들고
//   장면마다 보이는 인물의 시트를 참조로 붙인다. 설정 charRefs=false 면 끈다. 시트는 인물마다 한 번만(있으면 재사용 ·
//   사람이 같은 이름 그림으로 바꿔 넣으면 그 그림). 시트 실패한 인물은 이번 작업에서 다시 만들지 않고 참조 없이 간다.
// 대본 인물 카드(없거나 못 읽으면 null) — 나노바나나·Qwen 두 경로가 함께 쓴다
async function _loadCards() {
  if (!S.scriptPath) return null;
  try { const cards = require('./core/char-refs').parseCards(await fs.promises.readFile(S.scriptPath, 'utf8')); return cards.length ? cards : null; }
  catch { return null; }
}
// 그룹 낭독 글(배역 판정용 — 낭독에 카드 이름이 나와야 그 인물로 본다)
function _narrationOf(project, g) {
  const byId = new Map((project.sentences || []).map((s) => [s.id, s]));
  return (g.sentenceIds || []).map((id) => (byId.get(id) || {}).text || '').join(' ');
}
async function _charRefsFor(imagesDir, logger) {
  const GI = require('./core/gemini-image'); const CR = require('./core/char-refs');
  if (GI.loadConfig().charRefs === false || !S.scriptPath) return null;
  const cards = await _loadCards();
  if (!cards) return null;
  const outRoot = path.dirname(imagesDir);
  logger(`👤 인물 카드 ${cards.length}명 — ${cards.map((c) => c.name).join(', ')} (참조 시트: ${path.join(outRoot, 'characters')})`);
  const failed = new Set();
  async function ensure(c, stylePrompt) {
    if (CR.findSheet(outRoot, c)) return true;
    if (failed.has(c.name) || S.abort) return false;
    logger(`  👤 인물 시트 만드는 중: ${c.name}`);
    const r = await GI.generateImageToFile({ prompt: CR.sheetPrompt(stylePrompt, c), aspect: '1:1', outPathNoExt: CR.sheetBase(outRoot, c) });
    if (r.ok) return true;
    failed.add(c.name); logger(`  ⚠ ${c.name} 인물 시트 실패 — 이 인물은 참조 없이 그립니다: ${r.error}`);
    return false;
  }
  return {
    async forGroup(project, g, stylePrompt) {
      const cast = CR.castFor(_narrationOf(project, g), g.imagePrompt, cards);
      const ready = [];
      for (const c of cast) { if (await ensure(c, stylePrompt)) ready.push(c); }
      if (!ready.length) return { refParts: null, extra: '' };
      logger(`  👤 G${g.num} 인물 참조: ${ready.map((c) => c.name).join(', ')}`);
      return { refParts: CR.refParts(ready, (c) => CR.findSheet(outRoot, c)), extra: CR.directive(ready) };
    },
  };
}

// 👤 인물 일관성(Qwen-Image 2.1 · ComfyUI 로컬 · core/char-refs Qwen 규칙) — 설계 docs/인물일관성-Qwen-설계.md.
//   얼굴 시트(<출력>/characters/<이름>.face.png)를 같은 서버로 한 번 만들고, **게이트(refGate)를 통과한 장면에만**
//   참조로 붙인다. 샷 크기 낱말이 없는 옛 대본은 한 장도 안 붙는다(지금과 같다). 설정 comfy charRefs=false 면 끈다.
//   시트·업로드가 실패하면 그 인물은 참조 없이 그린다(fail-open).
async function _qwenRefsFor(imagesDir, eng, cfg, logger) {
  const CR = require('./core/char-refs'); const CI = require('./core/comfy-image');
  if (cfg.cloud || cfg.charRefs === false || !S.scriptPath) return null;
  let wf = null;
  try { wf = JSON.parse(await fs.promises.readFile(cfg.workflowPath, 'utf8')); } catch { return null; }
  if (!CI.supportsRefs(wf)) return null;
  const cards = await _loadCards();
  if (!cards) return null;
  const outRoot = path.dirname(imagesDir);
  logger(`👤 인물 카드 ${cards.length}명 — ${cards.map((c) => c.name).join(', ')} (Qwen 참조 · 얼굴 시트: ${CR.sheetDir(outRoot)} · 샷 크기가 close-up·medium 인 장면에만)`);
  const failed = new Set();
  const skipped = {};
  let used = 0;
  async function ensure(c, stylePrompt) {
    const have = CR.findFaceSheet(outRoot, c);
    if (have) return have;
    if (failed.has(c.name) || S.abort) return null;
    logger(`  👤 얼굴 시트 만드는 중: ${c.name}`);
    try { await fs.promises.mkdir(CR.sheetDir(outRoot), { recursive: true }); } catch {}
    const r = await eng.textToImage({ prompt: CR.faceSheetPrompt(stylePrompt, c), aspect: '1:1', dims: { w: 1024, h: 1024 },
      outputPath: CR.faceSheetBase(outRoot, c) + '.png', abortSignal: () => S.abort });
    if (r.success && !(await looksBadImage(r.imagePath))) { CR.markFaceSheet(outRoot, c); return r.imagePath; }   // 어느 카드 묘사로 만들었는지 기록(묘사가 바뀌면 다시 만든다)
    if (r.success) { try { fs.rmSync(r.imagePath, { force: true }); } catch {} }
    failed.add(c.name);
    logger(`  ⚠ ${c.name} 얼굴 시트 실패 — 이 인물은 참조 없이 그립니다${r.error ? ': ' + r.error : ' (이상 이미지)'}`);
    return null;
  }
  return {
    async forGroup(project, g, stylePrompt) {
      const cast = CR.qwenCast(_narrationOf(project, g), g.imagePrompt, cards);   // 그림에 실제로 있는 인물만
      if (!cast.length) return null;
      const gate = CR.refGate(g.imagePrompt, cast);
      if (!gate.ok) { skipped[gate.reason] = (skipped[gate.reason] || 0) + 1; return null; }
      const ready = [], refs = [];
      for (const c of cast) { const p = await ensure(c, stylePrompt); if (p) { ready.push(c); refs.push(p); } }
      if (!ready.length) return null;
      used++;
      logger(`  👤 G${g.num} 인물 참조: ${ready.map((c) => c.name).join(', ')} (${gate.reason})`);
      return { refs, extra: CR.qwenDirective(ready) };
    },
    summary() {
      const KO = { 'no-shot': '샷 크기 낱말 없음', wide: '원경', crowd: '군중', many: '3명 이상', child: '어린 인물', 'age-gap': '카드와 나이 차이' };
      const parts = Object.keys(skipped).map((k) => `${KO[k] || k} ${skipped[k]}`);
      logger(`  👤 인물 참조 ${used}장` + (parts.length ? ` · 참조 없이 그린 인물 장면: ${parts.join(' · ')}` : ''));
    },
  };
}

// 🎬 R2V 가 부를 인물 시트가 없으면 **영상 단계에서** 만든다(v0.9.19 · 로이 2026-10-14).
//   예전엔 그림 단계(나노바나나·Qwen 인물 참조)만 시트를 만들어서, 그림을 캐시에서 다시 쓰거나 Krea2·Flow 로 그린 편은
//   R2V 가 늘 「시트 0장」이었다(10-12 시험 로그 · 조조·동탁). 🎬 의 `<Subject N> [이름]` 가운데 카드가 있고 시트가 없는 인물만.
//   만드는 곳: 나노바나나(키 있고 charRefs 켜짐) → 없으면 ComfyUI 이미지 **클라우드**. ⛔ 로컬 GPU 는 쓰지 않는다(클라우드 영상은
//   localGpu 레인을 잡지 않아 TTS 와 겹칠 수 있다). 실패하면 그 인물은 시트 없이 간다(fail-open · 예전과 같다).
async function _ensureR2vSheets(targets, cards, outRoot, pr) {
  const R2V = require('./core/mm-r2v'), CR = require('./core/char-refs');
  if (!cards || !cards.length) return;
  const byName = new Map(cards.map((c) => [String(c.name).trim(), c]));
  const need = [];
  for (const g of targets) {
    for (const n of R2V.subjectNames(g.videoPrompt)) {
      const c = byName.get(n);
      if (c && !need.includes(c) && !CR.findSheet(outRoot, c) && !CR.findFaceSheet(outRoot, c)) need.push(c);
    }
  }
  if (!need.length) return;
  const styleId = effStyleId((S.preset && (S.preset.styleLong || S.preset.styleId)) || null, log, pr);
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const GI = require('./core/gemini-image');
  const useGemini = GI.hasKey() && GI.loadConfig().charRefs !== false;
  let ci = null;
  if (!useGemini) {
    const CI = require('./core/comfy-image'); const icfg = CI.loadConfig();
    if (icfg.cloud && icfg.workflowPath && icfg.charRefs !== false) ci = new CI.ComfyImage(icfg, log);
  }
  if (!useGemini && !ci) {
    log(`  ⚠ 🎬 R2V 인물 시트 없음: ${need.map((c) => c.name).join(', ')} — 만들 곳이 없습니다(나노바나나 Gemini 키 또는 ComfyUI 이미지 클라우드 필요) · 장면 그림만으로 갑니다`);
    return;
  }
  try { await fs.promises.mkdir(CR.sheetDir(outRoot), { recursive: true }); } catch {}
  for (const c of need) {
    if (S.abort) return;
    log(`  👤 🎬 R2V 인물 시트 만드는 중: ${c.name} (${useGemini ? '나노바나나' : 'ComfyUI 클라우드'})`);
    let file = null, err = '';
    if (useGemini) {
      const r = await GI.generateImageToFile({ prompt: CR.sheetPrompt(stylePrompt, c), aspect: '1:1', outPathNoExt: CR.sheetBase(outRoot, c) });
      if (r.ok) file = r.path; else err = r.error || '';
    } else {
      const r = await ci.textToImage({ prompt: CR.sheetPrompt(stylePrompt, c), aspect: '1:1', dims: { w: 1024, h: 1024 },
        outputPath: CR.sheetBase(outRoot, c) + '.png', abortSignal: () => S.abort });
      if (r.success) file = r.imagePath; else err = r.error || '';
    }
    if (file && (await looksBadImage(file))) { try { fs.rmSync(file, { force: true }); } catch {} file = null; err = '이상 이미지(검정·노이즈)'; }
    if (file) log(`  ✓ ${c.name} 인물 시트 → ${path.basename(file)}`);
    else log(`  ⚠ ${c.name} 인물 시트 실패 — 이 인물은 시트 없이 갑니다${err ? ': ' + String(err).slice(0, 120) : ''}`);
  }
}

// ── 생성된 시각물이 '내용 없음'인지 판정 ──────────────────────────────────────────────
// 클라우드가 completed 로 보고하면서도 쓸 수 없는 결과를 내보내는 일이 있다(동시 생성 시 발생).
// 실측된 모습이 **두 가지**다:
//   ① 검정   — 거의 새까만 그림 (2026-08-14 [승리_0816] 09.png = 11KB · 평균 RGB 9)
//   ② 노이즈 — 디노이즈가 한 번도 안 된 latent 가 그대로 VAE 디코드된 컬러 모래알
//              (2026-08-19 [고전_0821]·[고전_0823], 동시 4 로 돌린 203장 중 7장 = 3.4%)
// 🔑 ②는 옛 검사(작은 파일 + 평균 RGB<30)로는 **원리적으로 못 잡는다** — 난수는 압축이 안 돼
//    파일이 오히려 정상보다 크고(2.0MB vs 1.0~1.3MB) 평균 밝기도 한가운데(115)다.
//    그래서 "빈 화면"이 아니라 **"그림의 구조가 있는가"**를 본다. 지표 2개:
//      · 거칠기 = 이웃 픽셀 밝기차 평균 → 노이즈는 크다  (실측 노이즈 13.4~13.6 / 정상 최대 4.8)
//      · 구조   = 8x8 로 줄였을 때 표준편차 → 노이즈는 줄이면 평평해진다 (5.4~7.5 / 정상 최소 14.0)
//    ⚠ **둘 다** 걸릴 때만 노이즈로 본다. 하나만 쓰면 어두운 그림(구조 14.0)이나 결이 거친
//      그림(거칠기 4.8)을 멀쩡한데 지운다 — 실측 203장으로 적중 7·오탐 0 확인(2026-08-19).
const BAD_DARK_MEAN = 10;   // 8x8 평균 밝기 이 값 미만 = 사실상 검정(옛 'RGB 합 30' 과 같은 기준)
const BAD_NOISE_ROUGH = 9;  // 이웃 픽셀차 이 값 이상 …그리고
const BAD_NOISE_FLAT = 12;  // 8x8 표준편차 이 값 이하  → 노이즈
// ③ 색 깨짐 — 조건(conditioning)이 깨졌는데 노이즈까지는 안 간 경우. 얼굴이 타일처럼 반복되고
//    색이 형광으로 튄다(2026-08-19 [고전_0826] 27.png). 노이즈가 아니라 **구조는 있어서** ②로는 못 잡는다.
//    실측 238장 대조 — 형광 픽셀 비율 6.07% vs 정상 최대 1.11% · 색 거칠기 7.97 vs 정상 최대 4.19.
//    ⚠ **둘 다** 걸릴 때만 폐기한다. 형광만 보면 창밖 파랑 + 램프 주황처럼 대비가 센 정상 그림(1.11%)이,
//      색 거칠기만 보면 붓질이 거친 그림(4.19)이 걸린다.
const BAD_GLITCH_EXT = 2.5;    // 채널차 200 넘는 화소 비율(%) 이상 …그리고
const BAD_GLITCH_CHROMA = 5;   // 이웃 화소 색차 평균 이상 → 색 깨짐

// 🔴 **반드시 비동기로 돈다.** v0.3.14~17 에서 execFileSync 를 쓰다가 **앱이 통째로 얼어붙었다**
//   (실측 2026-08-19: 이미지 1장 263ms · 영상 1개 1412ms → 42장+영상5개 한 번 훑는 데 18초,
//    생성·캐시프리필·.vrew 직전까지 세 번이면 54초. 그동안 클릭·화면이 전부 멎는다).
//   메인 프로세스에서 동기 자식프로세스를 돌리면 IPC 도 렌더링도 같이 멈춘다 — 이 앱의 금기다.
function _ffRun(args, maxBuffer) {
  return new Promise((resolve) => {
    try {
      const ff = require('./core/media-utils').getFfmpegPath();
      if (!ff) return resolve(null);
      require('child_process').execFile(ff, args,
        { maxBuffer, timeout: 20000, encoding: 'buffer' },
        (err, stdout) => resolve(stdout && stdout.length ? stdout : null));   // stderr 는 버퍼로 삼킨다(콘솔 오염 방지)
    } catch { resolve(null); }
  });
}

// 파일(이미지 또는 영상의 한 프레임)의 밝기·거칠기·구조를 잰다. 판정 불가면 null.
//   seek=null 이면 이미지, 숫자면 영상의 그 초 지점 프레임.
// 🔑 **ffmpeg 호출은 한 번**이다 — 비용의 대부분이 디코드라 호출을 반으로 줄이면 시간도 반이 된다.
//   한 장의 세로로 붙인 그림을 받아 위/아래에서 서로 다른 지표를 읽는다:
//     위 256x256 = 원본 화소 그대로   → 거칠기(이웃 픽셀차). 축소하면 노이즈가 사라지므로 원본이어야 한다.
//     아래 256x256 = 8x8 을 최근접 확대 → 구조(32x32 블록마다 한 점만 읽으면 8x8 원값과 같다).
//   ⚠ crop 은 가운데가 기본이다(x=(iw-256)/2). 출력물은 항상 256 보다 크다(1344x768·1920x1088 등).
async function visualStats(file, seek = null) {
  const pre = seek == null ? [] : ['-ss', String(seek)];
  const vf = '[0:v]crop=256:256[a];[0:v]scale=8:8,scale=256:256:flags=neighbor[b];[a][b]vstack=inputs=2';
  const buf = await _ffRun([...pre, '-i', file, '-frames:v', '1', '-filter_complex', vf,
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], 1 << 21);
  if (!buf || buf.length < 256 * 512 * 3) return null;
  const L = (i) => 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
  // ── 위쪽 256x256 = 원본 화소 ──
  let d = 0, n = 0, chroma = 0, ext = 0, tot = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 3;
      const mx = Math.max(buf[i], buf[i + 1], buf[i + 2]);
      const mn = Math.min(buf[i], buf[i + 1], buf[i + 2]);
      if (mx - mn > 200) ext++;                       // 형광 원색 — 회화풍 그림엔 사실상 없다
      tot++;
      if (x === 255) continue;
      const j = i + 3;
      const y1 = L(i), y2 = L(j);
      d += Math.abs(y1 - y2); n++;                    // 밝기 거칠기(노이즈 판정용)
      chroma += Math.abs((buf[i + 2] - y1) - (buf[j + 2] - y2))
              + Math.abs((buf[i] - y1) - (buf[j] - y2)); // 색 거칠기(깨진 조건 판정용)
    }
  }
  // ── 아래쪽 = 8x8 을 최근접 확대한 것 ── 32x32 블록 중앙 한 점 = 8x8 원값
  const vals = [];
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) vals.push(L(((256 + by * 32 + 16) * 256 + bx * 32 + 16) * 3));
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  let v = 0; for (const x of vals) v += (x - mean) * (x - mean);
  return { rough: d / n, chroma: chroma / n, ext: 100 * ext / tot, mean, flat: Math.sqrt(v / vals.length) };
}
function statsLookBad(s, darkMean = BAD_DARK_MEAN) {
  if (!s) return false;
  if (s.mean < darkMean) return true;                                        // ① 검정
  if (s.rough >= BAD_NOISE_ROUGH && s.flat <= BAD_NOISE_FLAT) return true;    // ② 노이즈
  return s.ext >= BAD_GLITCH_EXT && s.chroma >= BAD_GLITCH_CHROMA;            // ③ 색 깨짐
}

// 검사를 병렬로 돌리되 **동시에 너무 많이 띄우지 않는다.** 한 대본이 40~60장이라
//   Promise.all 로 한꺼번에 던지면 ffmpeg 프로세스가 수십 개 뜨면서 CPU 가 튀고 오히려 느려진다.
async function _mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, worker));
  return out;
}

// 같은 파일을 여러 단계에서 반복 검사한다(생성 직후 · 캐시 프리필 · .vrew 직전 sweep).
//   내용이 안 바뀌었으면 다시 잴 필요가 없다 — 경로+수정시각+크기로 기억한다.
const _visMemo = new Map();
function _visKey(file) { try { const st = fs.statSync(file); return `${file}|${st.mtimeMs}|${st.size}`; } catch { return null; } }
function _visRemember(key, val) {
  if (!key) return val;
  if (_visMemo.size > 500) _visMemo.clear();   // 무한 증가 방지(작업 하나가 수백 장이라 이 정도면 충분)
  _visMemo.set(key, val);
  return val;
}

// 생성된 이미지가 못 쓸 물건(검정 또는 노이즈)인지.
async function looksBadImage(file) {
  const key = _visKey(file);
  if (key && _visMemo.has(key)) return _visMemo.get(key);
  const s = await visualStats(file);
  // 🔴 판정 실패를 무조건 "정상"으로 넘기면 안 된다(fail-open 구멍) — G: 같은 네트워크 드라이브에서
  //   ffmpeg 이 실패하면 검정 이미지가 그대로 통과한다(2026-08-14 실제 사고).
  //   1344x768 짜리 정상 이미지는 40KB 미만이 될 수 없으므로, **작은 파일은 검정으로 본다**(fail-closed).
  if (!s) { try { return _visRemember(key, fs.statSync(file).size < 40 * 1024); } catch { return false; } }
  return _visRemember(key, statsLookBad(s));
}

// 생성된 '영상'이 못 쓸 물건인지 — i2v 도 동시 생성 시 이미지와 같은 현상이 있을 수 있어 방어한다.
//   ⚠ 영상은 파일 크기로 판정 불가(검정도 압축 후 수백KB) → **1·2·3초 지점 프레임을 실제로 샘플링**한다.
//   ⚠ 검정 임계는 이미지(10)보다 낮은 6 — 밤/어두운 장면을 검정으로 오판해 수 분짜리 재생성을 낭비하지 않기 위해.
//      셋 다 나쁠 때만 폐기한다(페이드인으로 첫 프레임만 검은 경우를 배제).
//      노이즈 임계는 이미지와 동일 — 실측 영상 25개의 거칠기는 최대 1.8·구조 최소 22.6 이라 마진이 크다.
//   🔑 세 지점을 **동시에** 잰다(순차로 하면 영상 1개에 1.4초가 걸렸다).
async function looksBadVideo(file) {
  try {
    if (!require('./core/media-utils').getFfmpegPath() || !fs.existsSync(file)) return false;
    const key = _visKey(file);
    if (key && _visMemo.has(key)) return _visMemo.get(key);
    const shots = await Promise.all([1, 2, 3].map((t) => visualStats(file, t)));
    const ok = shots.filter(Boolean);
    if (!ok.length) return _visRemember(key, false);   // 전부 샘플링 실패 → 정상 취급(오탐 방지)
    return _visRemember(key, ok.every((s) => statsLookBad(s, 6)));
  } catch { return false; }
}

// ── ComfyUI 엔진 값 파싱 (이미지·비디오 공통) ──
//   헤더 드롭다운이 **모델(워크플로)까지** 고르므로 값이 `comfy::<워크플로 경로>` 로 온다(2026-08-14).
//   `comfy` 단독(구값)이면 설정의 활성 워크플로를 쓴다 — 하위호환.
//   ⚠ 로컬/클라우드(서버 주소)는 값이 아니라 **설정파일**에 있다(드롭다운이 고를 때 함께 저장) — 단일 진실.
const isComfyVal = (v) => v === 'comfy' || String(v || '').indexOf('comfy::') === 0;
const comfyWfOf = (v) => (String(v || '').indexOf('comfy::') === 0 ? String(v).slice(7) : '');

// ComfyUI(z-image 등) — 로컬 또는 comfy.org 클라우드. imgEngine==='comfy[::경로]' 일 때. 워크플로 JSON(API 포맷) 필요.
// 👑 🖥 로컬 Qwen-Image 2.1(관리자 전용 · v0.9.109) — 설정 파일의 클라우드/로컬 값과 무관하게 이 PC 의 ComfyUI 로 보낸다(설정 파일은 바꾸지 않는다)
function _forceLocalComfy(cfg) {
  cfg.cloud = false;
  cfg.baseUrl = cfg.localBaseUrl || 'http://127.0.0.1:8188';
  return cfg;
}
// 번들 Qwen 워크플로 — 설정에 등록된 경로가 있으면 그것, 없으면 앱 폴더의 comfy/image_qwen21_turbo.json
function _localQwenWfPath(cfg) {
  const wf = ((cfg && cfg.workflows) || []).find((w) => /image_qwen21_turbo\.json$/i.test(String(w.path || ''))) || null;
  return wf ? wf.path : path.join(__dirname, 'comfy', 'image_qwen21_turbo.json');
}
// 🛑 로컬 Qwen 그림이 끝나면 ComfyUI 서버를 끈다(v0.9.111 · 로이 2026-10-23 — /free 뒤에도 RAM 약 11GB 를 쥐어 다음 대본 TTS 가 시간초과)
//   그림 단계 전체(onlyNums 없음) = 끝나자마자 · 그룹 몇 개만 다시 그리기 = 3분 쉬면 끈다(연달아 고칠 때마다 1분씩 다시 켜지 않게)
//   중단·실패여도 끈다(finally) · 다른 로컬 Qwen 작업이 돌고 있으면 끄지 않는다.
let _localQwenActive = 0, _localQwenStopTimer = null;
const LOCAL_QWEN_IDLE_STOP_MS = 3 * 60 * 1000;
async function _stopLocalQwenComfy(logger) {
  if (_localQwenActive) return;
  if (!HEADLESS && orderRunnerActive()) { (logger || log)('  ⓘ ComfyUI 서버는 끄지 않습니다 — 무인 제작(2.0 주문)이 쓰는 중입니다'); return; }
  try {
    const cfg = _forceLocalComfy(require('./core/comfy-image').loadConfig());
    const CL = require('./core/comfy-launch'), CR = require('./core/comfy-remote');
    // 🖥 두 PC 가 한 ComfyUI 를 쓴다(v1.0.39) — 끄기 전에 메인 PC 음성 서버에 다른 PC 사용을 묻는다 · 쓰는 중이면 3분 뒤 다시
    let r;
    if (CL.isLocalUrl(cfg.baseUrl)) {
      const others = await CR.othersRecent();
      if (Object.keys(others).length) { (logger || log)('  🖥 ComfyUI 서버는 끄지 않습니다 — 다른 PC 가 쓰는 중입니다(3분 뒤 다시 봅니다)'); r = { skipped: 'other-client' }; }
      else r = await CL.stopLocalComfy({ baseUrl: cfg.baseUrl, log: logger || log });
    } else r = await CR.stopRemote({ log: logger || log });   // 원격 = 메인 PC 서버가 판단
    if (r && (r.skipped === 'other-client' || r.reason === 'other-client') && !_localQwenStopTimer) {
      _localQwenStopTimer = setTimeout(() => { _localQwenStopTimer = null; _stopLocalQwenComfy(log); }, LOCAL_QWEN_IDLE_STOP_MS);
    }
  } catch (e) { (logger || log)('  ⚠ ComfyUI 서버 끄기 오류 — ' + e.message); }
}
let _localQwenTouchStop = null;
async function _withLocalQwenStop(onlyNums, logger, fn) {
  if (_localQwenStopTimer) { clearTimeout(_localQwenStopTimer); _localQwenStopTimer = null; }
  if (!_localQwenActive) { try { _localQwenTouchStop = require('./core/comfy-remote').startTouch(); } catch (_) {} }   // 🖥 「쓰는 중」을 메인 PC 음성 서버에 1분마다
  _localQwenActive++;
  try { return await fn(); } finally {
    _localQwenActive--;
    if (!_localQwenActive && _localQwenTouchStop) { try { _localQwenTouchStop(); } catch (_) {} _localQwenTouchStop = null; }
    if (!_localQwenActive) {
      if (onlyNums && onlyNums.length) _localQwenStopTimer = setTimeout(() => { _localQwenStopTimer = null; _stopLocalQwenComfy(log); }, LOCAL_QWEN_IDLE_STOP_MS);
      else await _stopLocalQwenComfy(logger);
    }
  }
}
async function runComfyImages(project, imagesDir, logger, styleId, onlyNums, workflowPath, baseRetryLevel = 0, force = false, forceLocal = false) {
  require('./core/visual-span').markCovered(project, hasVisual);
  const CI = require('./core/comfy-image');
  const cfg = CI.loadConfig();
  if (forceLocal) _forceLocalComfy(cfg);
  if (workflowPath) cfg.workflowPath = workflowPath;   // 드롭다운이 모델(워크플로)까지 지정한 경우 — 비디오와 동일
  if (!cfg.workflowPath) { logger('⚠ ComfyUI 워크플로 미지정 — ⚙ ComfyUI 에서 워크플로(API 포맷 JSON)를 지정하세요.'); return; }
  const eng = new CI.ComfyImage(cfg, logger);
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const targets = project.groups.filter((g) => g.imagePrompt && g.imagePrompt.trim() && !imgDone(g, force) && (!onlyNums || onlyNums.includes(g.num)));
  if (!targets.length) { logger(noTargetMsg(onlyNums)); return; }
  try { fs.mkdirSync(imagesDir, { recursive: true }); } catch {}
  // 활성 워크플로 이름(하드코딩 'z-image' 아님) — 실제 선택된 모델(Z-image/Krea2 등)을 로그에 표기.
  const _wf = (cfg.workflows || []).find((w) => w.path === cfg.workflowPath);
  const _wfName = _wf ? _wf.name : path.basename(cfg.workflowPath).replace(/\.json$/i, '');
  logger(`🧩 ComfyUI ${cfg.cloud ? '클라우드' : '로컬'}(${_wfName}) — ${targets.length}장 생성 (${eng.baseUrl})`);
  // 🖥 로컬이면 **꺼져 있어도 켜서 기다린다** — "ComfyUI 켜는 걸 깜빡했다" 로 생성이 통째로 실패하지 않게.
  //   부팅 자동실행(시작프로그램 바로가기)이 1차, 이게 2차 방어선이다.
  if (!cfg.cloud) {
    const r = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log: logger });
    if (!r.ok) throw new Error(r.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    // 🔎 느려질 조건을 **미리** 알린다 — 2026-08-24 사고(ComfyUI 두 벌 → 장당 28초가 498초)는
    //   앱 로그만 봐서는 원인이 안 보여 한참 헤맸다. 막지 않고 경고만 한다.
    try {
      const d = await require('./core/comfy-perf').diagnoseLocal({ baseUrl: eng.baseUrl });
      for (const w of d.warnings) logger('  ' + w);
    } catch (_) {}
  }
  if (!cfg.cloud) await awaitForeignTtsIdle('로컬 이미지 생성', logger, { untilDone: forceLocal });   // 이 GPU 에서 TTS 중이면 대기(2단계 · 👑 로컬 Qwen 은 끝까지 — v0.9.111)
  if (!cfg.cloud) { logger('  🧹 로컬 VRAM 정리(이전 모델 언로드) — OOM 방지'); await eng.freeMemory(); } // 12GB: 비디오 Wan 등 비우고 이미지 모델 로드
  // ── 동시 생성(클라우드만) ── 한 장씩 순차면 업로드·폴링·다운로드 동안 GPU 가 놀아 장당 12~18초(서버 실측 5~6초).
  //   여러 장을 큐에 함께 넣어 GPU 를 쉬지 않게 한다. 로컬은 VRAM 때문에 항상 1장씩.
  //   textToImage 는 호출마다 그래프·seed·prompt_id·출력경로가 독립이라 동시 호출 안전.
  // ⚠ 상한 2 — 3 이상은 검정·노이즈 이미지를 유발한다(comfy-image.loadConfig 에서도 같은 값으로 깎지만,
  //   여기서도 막아 둔다. 설정이 어디서 오든 안전한 값으로 돌게 하기 위함)
  const wantConc = Math.max(1, Math.min(2, parseInt(cfg.concurrency, 10) || 1));
  let conc = cfg.cloud ? Math.min(wantConc, targets.length) : 1;
  if (conc > 1) logger(`  ⚡ 동시 ${conc}장 생성 (순차 대비 대기시간 절감 · 총 크레딧은 동일)`);
  let degraded = false; // 클라우드가 동시 실행을 거부(429/동시제한)하면 순차로 자동 강등
  const imgTimes = [];  // 장당 생성 시간(초) — 끝에 평균·합계를 로그로 남긴다
  const _stageT0 = Date.now();
  const blanks = [];    // 검정·노이즈 이미지가 나온 그룹 — 동시 패스가 끝난 뒤 '순차'로 재생성(동시 실행이 원인이므로)
  const qr = await _qwenRefsFor(imagesDir, eng, cfg, logger);   // 👤 Qwen 인물 참조(해당 없으면 null — 지금과 같다)
  const genOne = async (g, retryLevel = baseRetryLevel) => {
    let prompt = P.buildImagePrompt(stylePrompt, g.imagePrompt);
    // 🔑 재시도 때는 **프롬프트 자체를 바꾼다.** 씨앗만 새로 뽑아 같은 글자를 보내면 소용없다 —
    //   comfy.org Krea2 CLIP 의 노이즈 버그는 **프롬프트 텍스트에 결정적**이라 몇 번을 해도 똑같이 노이즈가 나온다
    //   (로이 2026-08-19: "노이즈 이미지를 계속 만들고 있는데"). 버리는 건 맨 끝 부정 절 — cfg=1 + 네거티브
    //   zero-out 이라 어차피 거의 작동하지 않는 부분이라 그림 손실이 사실상 없다.
    if (retryLevel > 0) {
      prompt = P.nudgePromptForRetry(prompt, retryLevel);
      logger(`  ↻ G${g.num} 프롬프트를 바꿔 재시도(${retryLevel}단계) — 같은 글자를 보내면 같은 노이즈가 나옵니다`);
    }
    const base = P.claimPath(path.join(imagesDir, String(g.num).padStart(2, '0') + '.png'), g.imagePath, P.IMG_EXTS);   // 🔒 이웃 그룹 파일 위에 쓰지 않는다
    g.imageStatus = 'generating'; pushDtoUpdate(); // 지금 만드는 그룹 카드에 스피너(동시 생성 시 그만큼 켜짐)
    const qx = qr ? await qr.forGroup(project, g, stylePrompt) : null;
    if (qx) prompt += qx.extra;
    const _t0 = Date.now();
    let r;
    try { r = await eng.textToImage({ prompt, aspect: project.aspect || '16:9', outputPath: base, abortSignal: () => S.abort, refs: qx ? qx.refs : null }); }
    catch (error) { r = { success: false, error: error.message }; }
    const _el = (Date.now() - _t0) / 1000;
    if (r.success) {
      // ⚠ 이상 이미지 검증 — 서버가 completed 로 보고해도 검정이거나 노이즈일 수 있다(동시 생성 시 발생).
      if (await looksBadImage(r.imagePath)) {
        try { fs.rmSync(r.imagePath, { force: true }); } catch {}
        try { if (g._imgCacheKey) { require('./core/media-cache').del(g._imgCacheKey); g._imgCacheKey = null; } } catch {}
        g.imagePath = null; g.imageStatus = 'fail'; g.imageCleared = true; g.imageError = '검정·노이즈 이미지'; // 캐시로 되살아나지 않게
        blanks.push(g); // 아래에서 순차로 재생성
        logger(`  ⬛ G${g.num} 이상 이미지(검정·노이즈) 감지 (${_dur(_el)}) — 폐기 후 재생성 대기`);
      } else { g.imagePath = r.imagePath; g.imageStatus = 'done'; g.imageError = null; g.imageCleared = false; g.imageStale = false; imgTimes.push(_el); logger(`  ✓ G${g.num} → ${path.basename(r.imagePath)} (${_dur(_el)})`); }
    } else {
      g.imageStatus = 'fail'; g.imageError = r.error; logger(`  ✗ G${g.num} 실패 (${_dur(_el)}): ${r.error}`); // 성공/실패 모두 스피너 해제(고착 방지)
      if (/429|too many|concurren|rate.?limit|동시/i.test(String(r.error || ''))) degraded = true;
    }
    pushDtoUpdate();
  };
  const queue = targets.slice();
  const worker = async () => {
    while (queue.length) {
      if (S.abort) { return; }
      if (degraded) return; // 동시 제한 감지 → 이 워커 종료(남은 건 아래에서 순차 처리)
      if (!cfg.cloud) { await _yieldGpuToRemote(logger); if (S.abort) return; }   // 🚦 원격(아내 PC) 음성이 먼저(v1.0.15)
      const g = queue.shift();
      if (!g) return;
      await genOne(g);
    }
  };
  await Promise.all(Array.from({ length: conc }, () => worker()));
  if (S.abort) { logger('⏹ 중단됨'); return; }
  if (degraded && queue.length) {
    logger(`  ⚠ 클라우드가 동시 실행을 거부 — 남은 ${queue.length}장은 순차로 진행합니다(⚙ 설정에서 동시 장수를 1로 두면 항상 순차).`);
    while (queue.length) {
      if (S.abort) { logger('⏹ 중단됨'); return; }
      await genOne(queue.shift());
    }
  }
  // ── 이상 이미지(검정·노이즈) 복구 패스 ── 순차로(동시성 0) + **프롬프트를 바꿔 가며** 다시 만든다. 그룹당 최대 2회.
  //   ⚠ 검정은 동시 생성이 원인이라 '순차' 가 약이지만, **노이즈는 프롬프트에 결정적**이라 순차만으로는 안 낫는다.
  if (blanks.length && !S.abort) {
    const retry = blanks.splice(0, blanks.length);
    logger(`  🔁 이상 이미지 ${retry.length}장 재생성 — 순차 + 프롬프트를 바꿔 가며 시도`);
    for (const g of retry) {
      for (let att = 1; att <= 2; att++) {
        if (S.abort) { logger('⏹ 중단됨'); return; }
        await genOne(g, att);            // ⚠ att 를 넘겨 **프롬프트를 바꿔** 재시도(같은 글자면 같은 노이즈)
        if (g.imagePath) break;          // 정상 생성됨
        if (att === 2) logger(`  ⚠ G${g.num} 일반 재시도 실패 — Claude 프롬프트 복구로 전환합니다`);
      }
    }
    blanks.length = 0; // 재시도 중 다시 쌓인 항목 정리(무한 반복 방지)
    pushDtoUpdate();
  }
  if (!S.abort) {
    await require('./core/image-recovery').recoverImages({
      project, groups: targets.filter((g) => g.imageStatus === 'fail' && !imgDone(g, force)),
      generate: (g) => genOne(g, 0), log: logger, aborted: () => S.abort,
    });
    pushDtoUpdate();
  }
  // ⏱ 장당 몇 초였나 — 로이가 로그에서 바로 확인할 수 있게(동시 생성이면 벽시계 < 합계).
  if (imgTimes.length) {
    const sum = imgTimes.reduce((a, b) => a + b, 0);
    const wall = (Date.now() - _stageT0) / 1000;
    const fast = Math.min(...imgTimes), slow = Math.max(...imgTimes);
    logger(`  ⏱ 이미지 ${imgTimes.length}장 — 장당 평균 ${_dur(sum / imgTimes.length)} (최소 ${_dur(fast)} · 최대 ${_dur(slow)}) · 전체 ${_dur(wall)}` + (conc > 1 ? ` · 동시 ${conc}장` : ''));
  }
  if (qr) qr.summary();
  // 🧹 **끝난 뒤에도 반납한다** — 로컬 ComfyUI 는 생성이 끝나도 모델을 붙들고 있다.
  //   실측(2026-08-22, RTX 3060 12GB): 큐가 비어 있는데 **6.6GB** 점유 → /free 후 GPU 10,110MB → 3,480MB.
  //   그 상태로 두면 같은 GPU 를 쓰는 OmniVoice TTS 가 좁아진다(켜 두는 것 자체는 무해하게 만드는 장치).
  if (!cfg.cloud) { logger('  🧹 로컬 VRAM 반납(모델 언로드) — TTS 가 쓸 자리를 비웁니다'); await eng.freeMemory(); }
}

// 초 → 사람이 읽는 시간. 60초 미만은 소수 1자리, 그 이상은 분·초.
//   ⏱ 이미지·영상이 장당 몇 초 걸리는지 로그로 남기기 위한 것(2026-08-26 로이 요청).
function _dur(sec) {
  const s = Math.max(0, Number(sec) || 0);
  if (s < 60) return s.toFixed(1) + '초';
  const m = Math.floor(s / 60);
  return m + '분 ' + Math.round(s - m * 60) + '초';
}

// 🧩 kie.ai (v0.9.66 · 로이 2026-10-17 「장기적으로 kie 하나로 운영」) — 이미지·비디오 엔진 값 `kie:<모델>` · 요청·대기·받기는 core/kie-api 한 곳
//   원격 API 라 로컬 GPU 레인을 잡지 않는다 · 동시 3개(kie 한도 10초에 20건 안쪽) · 크레딧 부족이면 남은 것을 만들지 않고 멈춘다.
// 목록·로그에는 서비스 이름(kie)을 보이지 않는다(로이 2026-10-17 — 판매용) · 키 칸은 회원에게도 열려 있다(v0.9.76 — 회원이 본인 kie 키를 넣는다)
function _kieNoKeyMsg() { return '⚠ AI 생성 서비스 키가 없습니다 — ⚙ 설정 → 🔑 API 키 → 🧩 kie.ai 에 본인 키를 붙여넣거나, 로컬(🖥) 도구로 바꿔 쓰세요'; }   // v0.9.76 — 회원도 본인 키(kie 지원팀 허용 2026-10-18)
async function _kiePool(items, conc, fn) {
  let i = 0;
  const run = async () => { while (i < items.length && !S.abort) { const it = items[i++]; await fn(it); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(conc, items.length)) }, run));
}
async function runKieImages(project, imagesDir, logger, styleId, onlyNums, engine, force = false) {
  require('./core/visual-span').markCovered(project, hasVisual);
  const KA = require('./core/kie-api'), KM = require('./core/kie-models');
  const m = KM.byVal(engine, 'image');
  if (!m) { logger(`⚠ 알 수 없는 AI 이미지 모델: ${engine} — 헤더 「② 이미지」에서 다시 고르세요`); return; }
  if (!KA.hasKey()) { logger(_kieNoKeyMsg()); return; }
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const targets = project.groups.filter((g) => g.imagePrompt && g.imagePrompt.trim() && !imgDone(g, force) && (!onlyNums || onlyNums.includes(g.num)));
  if (!targets.length) { logger(noTargetMsg(onlyNums)); return; }
  try { fs.mkdirSync(imagesDir, { recursive: true }); } catch {}
  logger(`☁ AI 이미지(${m.label}) — ${targets.length}장 생성`);
  let stop = null; const t0 = Date.now(); let made = 0;
  await _kiePool(targets, 3, async (g) => {
    if (stop) return;
    const prompt = P.buildImagePrompt(stylePrompt, g.imagePrompt);
    const base = P.claimPath(path.join(imagesDir, String(g.num).padStart(2, '0') + '.png'), g.imagePath, P.IMG_EXTS).replace(/\.png$/, '');   // 🔒
    g.imageStatus = 'generating'; pushDtoUpdate();
    const r = await KA.generateImageToFile({ model: m, prompt, aspect: project.aspect || '16:9', outPathNoExt: base, abortSignal: () => S.abort || !!stop });
    if (r.ok) { g.imagePath = r.path; g.imageStatus = 'done'; g.imageEngine = 'kie'; made++; logger(`  ✓ G${g.num} → ${path.basename(r.path)}`); }
    else {
      g.imageStatus = 'fail'; logger(`  ✗ G${g.num} 실패: ${r.error}`);
      if (r.fatal && !stop) { stop = r.error; logger(`⏹ ${r.fatal} — 남은 그림은 만들지 않고 멈춥니다(이미 만든 그림은 그대로 · 고친 뒤 「이미지」를 다시 누르면 이어서 만듭니다)`); }
    }
    pushDtoUpdate();
  });
  for (const g of targets) if (g.imageStatus === 'generating') g.imageStatus = g.imagePath ? 'done' : 'fail';
  logger(`⏱ AI 이미지 ${made}/${targets.length}장 · ${Math.round((Date.now() - t0) / 1000)}초`);
}
async function runKieVideos(pr, mediaDir, onlyNums, engine) {
  const KA = require('./core/kie-api'), KM = require('./core/kie-models');
  const m = KM.byVal(engine, 'video');
  if (!m) { log(`⚠ 알 수 없는 AI 영상 모델: ${engine} — 헤더 「③ 비디오」에서 다시 고르세요`); return; }
  if (!KA.hasKey()) { log(_kieNoKeyMsg()); return; }
  const targets = pr.groups.filter((g) => (g.imagePath && fs.existsSync(g.imagePath)) && (!onlyNums || onlyNums.includes(g.num)) && !(g.videoPath && fs.existsSync(g.videoPath)));
  if (!targets.length) { log('🎬 AI 영상 — 영상화할(이미지 있는) 그룹이 없습니다'); return; }
  fs.mkdirSync(mediaDir, { recursive: true });
  log(`🎬 ${prLabel(pr)} 비디오 생성 (☁ AI 영상 · ${m.label} · ${targets.length}개 그룹)…`);
  let stop = null; const t0 = Date.now(); let made = 0;
  await _kiePool(targets, 3, async (g) => {
    if (stop) return;
    const totalSec = pr.getSentencesOfGroup(g).reduce((a, s) => a + (s.ttsDurationSec || 0), 0);
    const durationSec = KM.pickDuration(m, totalSec > 0 ? totalSec : 6);   // 모델이 받는 길이 중 음성보다 길거나 같은 가장 짧은 것(모자라면 video-fit 이 맞춘다)
    const prompt = (g.videoPrompt && g.videoPrompt.trim()) || (g.motionNote && g.motionNote.trim()) || 'natural slow motion, subtle camera movement, cinematic';
    const out = P.claimPath(path.join(mediaDir, `${String(g.num).padStart(2, '0')}.mp4`), g.videoPath);   // 🔒
    g.videoStatus = 'generating'; pushDtoUpdate();
    // 🔊 이 그룹이 「영상 소리」(look.vsound)를 골랐으면 소리를 켜고 만든다 — 안 골랐으면 예전처럼 끈다(요금·내레이션과 겹침 방지). 모델이 소리를 못 켜거나 알 수 없으면 알린다.
    const _wantSound = !!require('./core/visual-look').effVsound(g, S.preset && S.preset.videoSound);   // 그룹 값 > 채널 기본값(채널 편집 ▸ 제작 도구 🔊)
    const _sk = KM.soundOf(m);
    if (_wantSound) log(`  🔊 G${g.num} 영상 소리 — ${_sk === 'flag' ? '소리를 켜고 만듭니다(요금이 더 들 수 있음)' : _sk === 'always' ? '이 모델은 늘 소리가 나옵니다' : '⚠ 이 모델은 소리 켜기를 확인하지 못했습니다(소리가 없으면 내레이션을 그대로 씁니다)'}`);
    log(`  · G${g.num} → ${m.label} (${durationSec}초${_wantSound ? ' · 소리' : ''})…`);
    const r = await KA.generateVideoToFile({ model: m, imagePath: g.imagePath, prompt, aspect: pr.aspect || '16:9', durationSec, outputPath: out, abortSignal: () => S.abort || !!stop, logger: log, sound: _wantSound });
    if (r.ok) { g.videoPath = r.path; g.videoStatus = 'done'; _dropVtrim(g); made++; log(`  ✓ G${g.num} 완료`); }
    else {
      g.videoStatus = 'fail'; log(`  ✗ G${g.num} 실패: ${r.error}`);
      if (r.fatal && !stop) { stop = r.error; log(`⏹ ${r.fatal} — 남은 영상은 만들지 않고 멈춥니다(이미지로 진행)`); }
    }
    pushDtoUpdate();
  });
  for (const g of targets) if (g.videoStatus === 'generating') g.videoStatus = g.videoPath ? 'done' : 'fail';
  log(`⏱ AI 영상 ${made}/${targets.length}개 · ${Math.round((Date.now() - t0) / 1000)}초`);
}

// ComfyUI i2v (LTX2.5/2.3 등) — 이미지 있는 그룹만. workflowPath 지정 시 그 워크플로 사용.
async function runComfyVideos(pr, mediaDir, onlyNums, workflowPath) {
  const CV = require('./core/comfy-video');
  const cfg = CV.loadConfig();
  if (workflowPath) cfg.workflowPath = workflowPath;
  if (!cfg.workflowPath || !fs.existsSync(cfg.workflowPath)) { log('⚠ ComfyUI 비디오 워크플로가 없습니다 — ⚙ ComfyUI 비디오에서 등록하세요.'); return; }
  const targets = pr.groups.filter((g) => (g.imagePath && fs.existsSync(g.imagePath)) && (!onlyNums || onlyNums.includes(g.num)) && !(g.videoPath && fs.existsSync(g.videoPath)));
  if (!targets.length) { log('🎬 ComfyUI i2v — 영상화할(이미지 있는) 그룹이 없습니다'); return; }
  const eng = new CV.ComfyVideo(cfg, log);
  const wfName = (cfg.workflows.find((w) => w.path === cfg.workflowPath) || {}).name || path.basename(cfg.workflowPath);
  log(`🎬 ${prLabel(pr)} 비디오 생성 (ComfyUI ${cfg.cloud ? '클라우드' : '로컬'}·${wfName} · ${targets.length}개 그룹)…`);
  // 🖥 로컬 i2v 도 같은 방어선 — 꺼져 있으면 켜고 기다린다.
  //   ⚠ 영상은 실패해도 이미지+켄번스로 .vrew 가 나가므로 **던지지 않고** 이 편만 건너뛴다(이미지와 다른 점).
  if (!cfg.cloud) {
    const r = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
    if (!r.ok) { log(`⚠ ${r.message || '로컬 ComfyUI 에 연결할 수 없습니다'} — 이 편 영상은 건너뜁니다(이미지로 진행)`); return; }
    try {
      const d = await require('./core/comfy-perf').diagnoseLocal({ baseUrl: eng.baseUrl });
      for (const w of d.warnings) log('  ' + w);
    } catch (_) {}
  }
  if (!cfg.cloud) await awaitForeignTtsIdle('로컬 비디오 생성', log);   // 이 GPU 에서 TTS 중이면 대기(2단계)
  if (!cfg.cloud) { log('  🧹 로컬 VRAM 정리(이전 모델 언로드) — OOM 방지'); await eng.freeMemory(); } // 12GB: 이미지 모델 비우고 Wan 로드
  // ── 동시 i2v(클라우드만) ── i2v 는 건당 수 분이라, 여러 개를 함께 올려야 벽시계 시간이 줄어든다.
  //   imageToVideo 는 호출마다 업로드명·그래프·prompt_id·출력경로가 독립이라 동시 호출 안전(이미지와 동일 구조).
  const wantConc = Math.max(1, Math.min(4, parseInt(cfg.concurrency, 10) || 1));
  const conc = cfg.cloud ? Math.min(wantConc, targets.length) : 1;
  if (conc > 1) log(`  ⚡ 동시 ${conc}개 생성 (순차 대비 벽시계 단축 · 총 크레딧은 동일)`);
  let degraded = false; // 클라우드가 동시 실행을 거부(429/동시제한)하면 순차로 자동 강등
  const vidTimes = [];  // 개당 생성 시간(초)
  const _stageT0 = Date.now();
  const blanks = [];    // 검정·노이즈 영상이 나온 그룹 — 동시 패스 후 '순차'로 재생성(이미지와 동일 방어)
  // 🎬 R2V(v0.8.12) — 인물 카드·시트 자리(그림 단계가 만든 <출력>/characters/)는 편마다 한 번만 읽는다
  const R2V = require('./core/mm-r2v'), CR = require('./core/char-refs');
  const mmRef = eng.isMiniMaxRef();
  const r2vRoot = path.dirname(mediaDir);
  const r2vCards = (mmRef && targets.some((g) => R2V.isR2V(g.videoPrompt))) ? ((await _loadCards()) || []) : [];
  if (r2vCards.length) await _ensureR2vSheets(targets.filter((g) => R2V.isR2V(g.videoPrompt)), r2vCards, r2vRoot, pr);   // 👤 없는 시트를 먼저(v0.9.19)
  const genOne = async (g) => {
    const sents = pr.getSentencesOfGroup(g);
    const totalSec = sents.reduce((a, s) => a + (s.ttsDurationSec || 0), 0);
    const durationSec = totalSec > 0 ? Math.ceil(totalSec) : 5;
    // 부정 절(`NO text, no letters…`)이 프롬프트 **앞**에 있으면 오히려 그 대상이 강조된다(CLIP 은 부정 미이해,
    //   앞쪽 토큰 가중치 큼) → 이미지와 동일하게 끝으로 모으고 중복 제거. 실제 대본에 앞쪽 부정문 사례가 있었음.
    const raw = (g.videoPrompt && g.videoPrompt.trim()) || (g.motionNote && g.motionNote.trim()) || 'natural slow motion, subtle camera movement, cinematic';
    // 🆕 공식 R2V 꼴(🎬 가 `subject_definitions:` 로 시작 · v0.8.12) — 부정 절 정리를 하지 않는다(쉼표 절을 끝으로 옮기면 여섯 절 구조가 깨진다).
    //   MiniMax H3 레퍼런스 워크플로면 `<Subject N> [카드이름]` → 인물 시트를 <Picture 2>… 로 붙이고 절을 공식 꼴로 편다(core/mm-r2v).
    let prompt, refImages = [];
    if (R2V.isR2V(raw)) {
      if (mmRef) {
        const b = R2V.buildR2V(raw, { cards: r2vCards, findSheet: (c) => CR.findSheet(r2vRoot, c) || CR.findFaceSheet(r2vRoot, c) });
        prompt = b.prompt; refImages = b.refImages;
        log(`  🎬 G${g.num} R2V — 장면 그림 + 인물 시트 ${b.attached.length}장${b.attached.length ? ` (${b.attached.map((a) => `${a.name}=<Picture ${a.picture}>`).join(' · ')})` : ''}${b.missing.length ? ` · ⚠ 시트 없음: ${b.missing.join(', ')} (장면 그림만으로 · [keyframe completion])` : ''}${b.sectionsMissing.length ? ` · ⚠ 빠진 절: ${b.sectionsMissing.join(', ')}` : ''}`);
      } else {
        prompt = R2V.stripNames(raw);
        log(`  ⚠ G${g.num} 🎬 가 MiniMax H3 R2V 꼴인데 지금 워크플로(${wfName})는 MiniMax 가 아닙니다 — 글을 그대로 넣습니다(라벨이 뜻을 잃음)`);
      }
    } else prompt = P.normalizePromptNegations(raw);
    const out = P.claimPath(path.join(mediaDir, `${String(g.num).padStart(2, '0')}.mp4`), g.videoPath);   // 🔒
    g.videoStatus = 'generating'; pushDtoUpdate();
    log(`  · G${g.num} → ComfyUI i2v (${Math.min(durationSec, cfg.videoMaxSec > 0 ? cfg.videoMaxSec : durationSec)}초, ${pr.aspect})…`);
    const _t0 = Date.now();
    const r = await eng.imageToVideo({ imagePath: g.imagePath, prompt, aspect: pr.aspect, durationSec, outputPath: out, abortSignal: () => S.abort, refImages });
    const _el = (Date.now() - _t0) / 1000;
    if (r.success) {
      // ⚠ 이상 영상 검증 — 이미지에서 확인된 동시 생성 부작용이 i2v 에도 있을 수 있어 프레임을 실제로 확인.
      if (await looksBadVideo(r.videoPath)) {
        try { fs.rmSync(r.videoPath, { force: true }); } catch {}
        g.videoPath = null; g.videoStatus = 'fail';
        blanks.push(g);
        log(`  ⬛ G${g.num} 이상 영상(검정·노이즈) 감지 (${_dur(_el)}) — 폐기 후 재생성 대기`);
      } else { g.videoPath = r.videoPath; g.videoStatus = 'done'; _dropVtrim(g); vidTimes.push(_el); log(`  ✓ G${g.num} 완료 (${_dur(_el)})`); }
    } else {
      g.videoStatus = 'fail'; log(`  ✗ G${g.num} 실패 (${_dur(_el)}): ${r.error}`);
      if (/429|too many|concurren|rate.?limit|동시/i.test(String(r.error || ''))) degraded = true;
    }
    pushDtoUpdate();
  };
  const queue = targets.slice();
  const worker = async () => {
    while (queue.length) {
      if (S.abort || degraded) return;
      const g = queue.shift();
      if (!g) return;
      await genOne(g);
    }
  };
  await Promise.all(Array.from({ length: conc }, () => worker()));
  if (S.abort) { log('⏹ 중단됨'); return; }
  if (degraded && queue.length) {
    log(`  ⚠ 클라우드가 동시 실행을 거부 — 남은 ${queue.length}개는 순차로 진행합니다(⚙ 설정에서 동시 개수를 1로 두면 항상 순차).`);
    while (queue.length) {
      if (S.abort) { log('⏹ 중단됨'); return; }
      await genOne(queue.shift());
    }
  }
  // ── 이상 영상(검정·노이즈) 복구 패스 ── 순차로(동시성 0) 다시 만든다. ⚠ i2v 는 건당 수 분·크레딧이 크므로 **재시도 1회만**.
  if (blanks.length && !S.abort) {
    const retry = blanks.splice(0, blanks.length);
    log(`  🔁 이상 영상 ${retry.length}개 순차 재생성 (1회만 시도 — i2v 는 건당 비용이 큼)`);
    for (const g of retry) {
      if (S.abort) { log('⏹ 중단됨'); return; }
      await genOne(g);
      if (!g.videoPath) log(`  ✗ G${g.num} 재생성 실패 — 이 그룹 영상 없음(이미지로 대체되어 .vrew 는 진행됩니다)`);
    }
    blanks.length = 0; // 재시도 중 다시 쌓인 항목 정리(무한 반복 방지)
    pushDtoUpdate();
  }
  // 🧹 i2v 모델은 크다(LTX 22B 급) — 끝나면 반납해서 TTS·다음 단계가 쓸 자리를 만든다.
  // ⏱ 개당 몇 초였나 — i2v 는 건당 수 분이라 이 줄이 특히 유용하다.
  if (vidTimes.length) {
    const sum = vidTimes.reduce((a, b) => a + b, 0);
    const wall = (Date.now() - _stageT0) / 1000;
    const fast = Math.min(...vidTimes), slow = Math.max(...vidTimes);
    log(`  ⏱ 영상 ${vidTimes.length}개 — 개당 평균 ${_dur(sum / vidTimes.length)} (최소 ${_dur(fast)} · 최대 ${_dur(slow)}) · 전체 ${_dur(wall)}`);
  }
  if (!cfg.cloud) { log('  🧹 로컬 VRAM 반납(모델 언로드) — TTS 가 쓸 자리를 비웁니다'); await eng.freeMemory(); }
}

// 비디오 생성 디스패치 — 'kie:<모델>'=AI 영상, 'comfy[::path]'=ComfyUI i2v(옛 값은 engine-migrate 가 먼저 바꾼다).
//   ⚠ 절전 차단으로 감싼다 — i2v 는 수 분~수십 분 걸린다.
//     (TTS/이미지 큐를 안 타는 video-build·video-group 경로도 이걸로 함께 커버된다. 참조 카운트라 중첩 안전)
async function genGroupVideos(...args) { return withAwake('비디오 생성', () => _genGroupVideosCore(...args)); }
// 🖥 **로컬** ComfyUI i2v 는 OmniVoice TTS·로컬 이미지와 **같은 3060** 을 쓴다 → 수동 「🎬 비디오」 버튼은
//   'localGpu' 레인을 잡아 TTS 와 겹치지 않게 한다(2026-08-20 오후 로컬 비디오 복구와 함께 추가.
//   이걸 빼면 「🎤 TTS」 누른 뒤 「🎬 비디오」를 누르면 그대로 동시에 돌아 VRAM 이 터진다 = 이미지에서
//   겪은 "수동 버튼은 여전히 겹쳤다" 와 같은 계열 사고).
//   ⚠ **make-all/run-batch 는 이 래퍼를 쓰지 않는다** — 그 경로는 이미 TTS 레인을 쥔 채 genGroupVideos 를
//     직접 부르므로 여기서 또 레인을 잡으면 자기 자신을 기다려 **교착**된다(enqueueImageJob 과 같은 규칙).
function genGroupVideosManual(pr, mediaDir, onlyNums, videoEngine, label) {
  if (!_vidUsesLocalGpu(videoEngine)) return genGroupVideos(pr, mediaDir, onlyNums, videoEngine);
  return _runOnLanes(['localGpu'], label, () => genGroupVideos(pr, mediaDir, onlyNums, videoEngine));
}
// 🎬 R2V 꼴 대본(🎬 가 `subject_definitions:` 로 시작)인데 엔진이 MiniMax H3 레퍼런스가 아니면 — 시작 전에 한 번 알린다(v0.8.14 · 로이)
//   막지 않는다(영상은 나온다 — 🎬 글만 들어가고 인물 시트는 안 붙는다). 화면 쪽은 ③ 비디오 드롭다운 노란 테두리가 같은 판정.
function _warnR2vEngine(pr, onlyNums, videoEngine) {
  try {
    const R2V = require('./core/mm-r2v');
    const gs = (pr.groups || []).filter((g) => (!onlyNums || onlyNums.includes(g.num)) && R2V.isR2V(g.videoPrompt));
    if (!gs.length) return;
    let mm = false;
    if (isComfyVal(videoEngine)) { const CV = require('./core/comfy-video'); const cfg = CV.loadConfig(); mm = new CV.ComfyVideo({ ...cfg, workflowPath: comfyWfOf(videoEngine) || cfg.workflowPath }).isMiniMaxRef(); }
    if (!mm) log(`⚠ 🎬 R2V 꼴 장면 ${gs.length}개(${gs.slice(0, 8).map((g) => 'G' + g.num).join('·')}${gs.length > 8 ? '…' : ''}) — 지금 비디오 도구는 인물 시트를 받지 않아 🎬 글만 넣습니다`);
  } catch (_) {}
}
// 🔁 옛 도구 값(ComfyUI 등 · 로이 2026-10-21 · v0.9.92) — 제작 입구까지 오면 AI 이미지·AI 영상(또는 「없음」)으로 바꾸고 알린다(판정·이름은 core/engine-migrate 한 곳)
function _logEngineMigrations(list) {
  for (const c of (list || [])) log(`🔁 채널 「${c.name}」 ${c.kind} 도구: ${c.from} → ${require('./core/engine-migrate').toLabel(c.to)} (${require('./core/engine-migrate').RETIRED_NOTE})`);
}
function _migImg(v, logger) {
  const EM = require('./core/engine-migrate'); const m = EM.migrateImage(v);
  if (m.from && m.from !== '빈 값') (logger || log)(`🔁 이미지 도구 ${m.from} → ${EM.toLabel(m.v)} (${EM.RETIRED_NOTE} — 헤더 「② 이미지」에서 바꿀 수 있습니다)`);
  return m.v;
}
function _migVid(v, logger) {
  const EM = require('./core/engine-migrate'); const m = EM.migrateVideo(v);
  if (m.from) (logger || log)(`🔁 비디오 도구 ${m.from} → ${EM.toLabel(m.v)} (${EM.RETIRED_NOTE} — 헤더 「③ 비디오」에서 바꿀 수 있습니다)`);
  return m.v;
}
async function _genGroupVideosCore(pr, mediaDir, onlyNums, videoEngine) {
  videoEngine = _migVid(videoEngine);
  _warnR2vEngine(pr, onlyNums, videoEngine);
  if (require('./core/kie-models').isKieVal(videoEngine)) { await runKieVideos(pr, mediaDir, onlyNums, videoEngine); return {}; }
  if (isComfyVal(videoEngine)) { await runComfyVideos(pr, mediaDir, onlyNums, comfyWfOf(videoEngine)); return {}; }
  if (!videoEngine || videoEngine === 'none') { log('⏭ 비디오 도구 「없음」 — 영상을 만들지 않습니다(이미지로 진행)'); return {}; }
  // 🗑 Flow(Veo)는 v0.9.67 에 지웠다(로이 2026-10-17) — 옛 저장값이면 알리고 건너뛴다(조용히 다른 엔진으로 만들지 않는다)
  if (videoEngine === 'flow') { log('⏭ Flow 비디오는 삭제됐습니다 — 헤더 「③ 비디오」에서 다른 도구를 고르세요(이번엔 이미지로 진행)'); return {}; }
  log(`⏭ 알 수 없는 비디오 도구 「${videoEngine}」 — 헤더 「③ 비디오」에서 다시 고르세요(이번엔 이미지로 진행)`);
  return {};
}

async function runRotatingImages(project, imagesDir, logger, styleId, startEngine, onlyNums, retryLevel = 0, force = false) {
  startEngine = _migImg(startEngine, logger);
  { const nC = require('./core/visual-span').markCovered(project, hasVisual); if (nC && !onlyNums) (logger || log)(`🖼 앞 그룹 그림이 아래층으로 이어지는 그룹 ${nC}개는 따로 그림을 만들지 않습니다`); }
  // 유료(나노바나나 API) 선택 시 순환을 건너뛰고 Gemini API 로 직접 생성.
  // 🌙 배치 항목 — 그룹 하나만 다시 만들 때(onlyNums)는 몇 분을 기다리게 하지 않고 즉시 생성으로 대신한다.
  if (startEngine === 'gemini-batch') {
    if (onlyNums && onlyNums.length) { logger('🌙 그룹을 골라 다시 만들 때는 배치 대신 즉시 생성합니다'); return runGeminiImages(project, imagesDir, logger, styleId, onlyNums, force); }
    return runGeminiBatchImages(project, imagesDir, logger, styleId, onlyNums, force);
  }
  if (startEngine === 'flow') { logger('⏭ Flow 이미지는 삭제됐습니다(v0.9.67) — 헤더 「② 이미지」에서 다른 도구를 고르세요'); return; }
  if (startEngine === 'gemini') return runGeminiImages(project, imagesDir, logger, styleId, onlyNums, force);
  // 👑 🖥 로컬 Qwen-Image 2.1 — 관리자만(회원이면 AI 이미지로 · 값이 회원 PC 에 들어와도 로컬 GPU 를 찾지 않게)
  if (require('./core/engine-migrate').isLocalQwen(startEngine)) {
    if (feat('localQwen')) {
      const CI = require('./core/comfy-image');
      if (!fs.existsSync(_localQwenWfPath(CI.loadConfig()))) { logger('⚠ 🖥 로컬 Qwen-Image 2.1 워크플로를 찾지 못했습니다'); return; }
      return _withLocalQwenStop(onlyNums, logger, () => runComfyImages(project, imagesDir, logger, styleId, onlyNums, _localQwenWfPath(CI.loadConfig()), retryLevel, force, true));
    }
    startEngine = require('./core/engine-migrate').IMG_DEFAULT;
    logger('🔁 🖥 로컬 Qwen-Image 2.1 은 관리자 전용입니다 → AI 이미지로 만듭니다');
  }
  if (require('./core/kie-models').isKieVal(startEngine)) return runKieImages(project, imagesDir, logger, styleId, onlyNums, startEngine, force);
  if (isComfyVal(startEngine)) return runComfyImages(project, imagesDir, logger, styleId, onlyNums, comfyWfOf(startEngine), retryLevel, force);
  (logger || log)(`⚠ 알 수 없는 이미지 도구 「${startEngine}」 — 헤더 「② 이미지」에서 다시 고르세요`);
}


// 모드별 큐(적재된 대본 목록) 메타데이터 — 렌더러 큐 UI 용. 매 DTO 갱신에 첨부.
// ⏱⬆ 작업 순서 줄 정보(v0.9.42) — 제작 시작·끝 · 업로드 상태. 다시 켜면 끝나지 않은 것은 정리한다(돌던 제작·업로드는 이어지지 않는다).
function restoreRunInfo(wi) {
  const run = wi && wi.run && wi.run.startedAt ? { startedAt: wi.run.startedAt, endedAt: wi.run.endedAt || null, completed: wi.run.completed === true, elapsedMs: Number(wi.run.elapsedMs) || 0 } : null;
  if (run && !run.endedAt) run.endedAt = run.startedAt; // 앱이 꺼져 있던 시간을 작업시간에 넣지 않는다.
  const up = wi && wi.upload && (wi.upload.state === 'done' || wi.upload.state === 'failed') ? wi.upload : null;
  return { run, upload: up };
}
function findQueueItem(id) { for (const m of ['longform', 'book']) { const it = (S.modes[m].items || []).find((x) => x.id === id); if (it) return it; } return null; }
// 📋 작업 순서 줄만 화면에 — DTO 는 보는 대본만 밀지만(pushDtoUpdate) 줄 상태는 어느 대본이든 보여야 한다
function pushQueueUpdate() { try { if (win && !win.isDestroyed()) win.webContents.send('queue-update', queueDTO()); } catch (_) {} }
function markItemRun(it, phase) {
  if (!it) return;
  if (phase === 'start') {
    if (it.run && !it.run.endedAt) return; // 큐 단계와 내부 TTS의 중복 시작 기록 방지
    const old = it.run;
    const elapsedMs = old ? (Number(old.elapsedMs) || 0) + Math.max(0, (old.endedAt || old.startedAt) - old.startedAt) : 0;
    it.run = { startedAt: Date.now(), endedAt: null, elapsedMs };
  } else if (it.run && !it.run.endedAt) it.run.endedAt = Date.now();
  writeWorkspace(); pushQueueUpdate();
}
function setItemUpload(itemId, up) {
  const it = itemId ? findQueueItem(itemId) : null;
  if (!it) return;
  it.upload = up; writeWorkspace(); pushQueueUpdate();
  _inboxOnUpload(it);   // 📥 받은 편 — 업로드가 끝나면(성공·실패) 쪽지를 처리됨으로
}
ipcMain.handle('queue-mark', (_e, { id, phase } = {}) => { markItemRun(findQueueItem(id), phase === 'end' ? 'end' : 'start'); return { queue: queueDTO() }; });   // 단계 버튼(runStageQueue)이 대본마다 시작·끝을 알린다
function queueDTO() {
  const mk = (mode) => {
    const q = S.modes[mode];
    return {
      activeId: q.activeId,
      items: q.items.map((it) => ({
        id: it.id,
        title: (it.parsed && it.parsed.fileTitle) || (it.scriptPath ? path.basename(it.scriptPath) : '대본'),
        file: it.scriptPath ? path.basename(it.scriptPath) : '',
        projects: (it.parsed && (it.parsed.projects ? it.parsed.projects.length
          : it.parsed.parts ? it.parsed.parts.reduce((n, p) => n + p.chapters.length, 0) : 0)) || 0,
        status: it.status || 'idle',
        run: it.run || null,         // ⏱ 마지막 제작 시작·끝(작업 순서 줄 「│ 제작시간」 · v0.9.42)
        upload: it.upload || null,   // ⬆ 업로드 상태 {state: queued|uploading|done|failed, url}
        settings: it.settings || null, // 대본별 생성 설정(채널·스타일·배속·엔진·영상범위)
        ttsVoice: (it.parsed && it.parsed.projects && it.parsed.projects[0] && it.parsed.projects[0].ttsVoice) || null,   // 🎙 대본 목소리(v0.6.83)
        active: it.id === q.activeId,
      })),
    };
  };
  return { mode: WORLD.getView(), longform: mk('longform'), book: mk('book') };
}
function pushDtoUpdate() {
  // 🌐 화면이 보고 있지 않은 세계(예: 출판 탭을 보는 중에 도는 롱폼 제작)의 DTO 는 화면으로 밀어 보내지 않는다 — 출판 화면이 롱폼 DTO 로 덮이던 것을 막는다(저장은 그대로).
  //   🎬 제작 칸은 그 대본을 보고 있을 때만 — 보는 칸의 DTO 로 보낸다(다른 대본을 보는 화면을 덮지 않게 · v0.9.23).
  const _mst = WORLD.store();
  const _vw = _mst ? _makeViewed(_mst) : WORLD.isViewed();
  try { if (win && !win.isDestroyed() && S.parsed && _vw) { const d = _mst ? WORLD.run('longform', currentDTO) : currentDTO(); if (d) { d.timings = { ...S.timings }; d.queue = queueDTO(); win.webContents.send('dto-update', d); } } } catch {}
  scheduleAutoSave(); // 데이터가 바뀔 때마다(디바운스) 자동저장
}
// 중단·종료 시 '생성 중' 스피너 고착 해제 — 어느 엔진 경로든(comfy 순차·AI 이미지 동시) 실제로 만들다 만 그룹의
//   imageStatus/videoStatus 가 'generating'|'upscaling' 에 남으면 카드에 스피너가 영원히 돈다. 모든 큐의 전 그룹을 훑어
//   자산 있으면 'done', 없으면 'idle' 로 정리한다. (in-flight 배치가 곧 끝나면 그때 done/fail 로 다시 갱신 — 무해)
function clearGeneratingStatus() {
  try {
    for (const key of ['longform']) {
      const q = S.modes && S.modes[key];
      if (!q || !Array.isArray(q.items)) continue;
      for (const it of q.items) {
        const proj = it && it.parsed;
        const prs = proj && Array.isArray(proj.projects) ? proj.projects : null;
        if (!prs) continue;
        for (const pr of prs) for (const g of (pr.groups || [])) {
          if (g.imageStatus === 'generating') g.imageStatus = g.imagePath ? 'done' : 'idle';
          if (g.videoStatus === 'generating' || g.videoStatus === 'upscaling') g.videoStatus = g.videoPath ? 'done' : 'idle';
        }
      }
    }
    // 활성 파싱본(S.parsed)도 정리 — items 에 안 실린 단건 열기 상태 대비.
    if (S.parsed && Array.isArray(S.parsed.projects)) {
      for (const pr of S.parsed.projects) for (const g of (pr.groups || [])) {
        if (g.imageStatus === 'generating') g.imageStatus = g.imagePath ? 'done' : 'idle';
        if (g.videoStatus === 'generating' || g.videoStatus === 'upscaling') g.videoStatus = g.videoPath ? 'done' : 'idle';
      }
    }
  } catch {}
}

// ── 이미지 캐시(재활용) ── 키 = imagePrompt + style + aspect + engine. (H3=프롬프트 고정 → 잘 맞음)
// 생성 전 프리필 — 캐시에 있으면 media-N 으로 복사하고 g.imagePath 설정(엔진이 건너뜀).
async function prefillImageCache(project, mediaDir, styleId, engine) {
  const MC = require('./core/media-cache');
  // 캐시에서 꺼낼 후보를 먼저 모은다(파일 복사까지) → 검사만 병렬로. 순차로 검사하면 42장에 10초 넘게 걸린다.
  const picks = [];
  for (const g of project.groups) {
    if (!g.imagePrompt || !g.imagePrompt.trim()) continue;
    if (g.imageStale) continue;       // 대본이 바뀐 그룹은 옛 프롬프트 캐시를 절대 되살리지 않는다
    if (hasVisual(g)) continue;   // 이미지/영상 이미 있으면 캐시 프리필도 건너뜀
    if (g.imageCleared) continue; // ✕ 로 지웠거나 이상으로 폐기된 그룹 — 캐시로 되살리지 않고 새로 생성
    const key = MC.imageKey(g.imagePrompt, styleId || '', project.aspect || '16:9', engine);
    const hit = MC.get(key);
    if (!hit) continue;
    try {
      fs.mkdirSync(mediaDir, { recursive: true });
      const out = P.claimPath(path.join(mediaDir, `${String(g.num).padStart(2, '0')}.${hit.ext}`), g.imagePath, P.IMG_EXTS);   // 🔒
      fs.copyFileSync(hit.file, out);
      picks.push({ g, key, out });
    } catch {}
  }
  if (!picks.length) return 0;
  // 🔴 **캐시에서 꺼낸 것도 반드시 검사한다.** 안 하면 한 번 캐시에 들어간 검정·노이즈가 영원히 되살아난다.
  //   실제로 그랬다(로이 2026-08-19): 노이즈를 지웠는데 다음 실행에서 `♻ 이미지 3개 재활용(캐시)` 로
  //   그대로 복구됐다. `imageCleared` 플래그는 **스냅샷에 저장되지 않아 앱을 껐다 켜면 사라진다** →
  //   플래그에 기대면 안 되고, **캐시 항목 자체를 지워야** 한다. 여기가 캐시가 나가는 유일한 문이다.
  const bad = await _mapLimit(picks, 4, (p) => looksBadImage(p.out));
  let n = 0;
  picks.forEach(({ g, key, out }, i) => {
    if (bad[i]) {
      try { fs.rmSync(out, { force: true }); } catch {}
      try { MC.del(key); } catch {}
      g.imageCleared = true;   // 이번 실행에서는 다시 캐시를 보지 않는다
      log(`  ⬛ G${g.num} 캐시에 있던 이미지가 이상(검정·노이즈) — 캐시에서 삭제, 새로 생성합니다`);
      return;
    }
    g.imagePath = out; g.imageStatus = 'done'; n++;
  });
  if (n) { log(`♻ 이미지 ${n}개 재활용(캐시)`); pushDtoUpdate(); }
  return n;
}
// 생성 후 — 새로 만든 이미지를 캐시에 저장(다음 동일 작업 시 재활용).
function cacheGeneratedImages(project, styleId, engine) {
  const MC = require('./core/media-cache');
  for (const g of project.groups) {
    if (!g.imagePrompt || !g.imagePath || !fs.existsSync(g.imagePath)) continue;
    const key = MC.imageKey(g.imagePrompt, styleId || '', project.aspect || '16:9', engine);
    MC.put(key, g.imagePath, path.extname(g.imagePath).slice(1));
    g._imgCacheKey = key; g.imageCleared = false; g.imageStale = false; g.imagePromptStale = false; // 새 이미지 캐시 저장 → 삭제플래그 해제
  }
}
// 그룹에 이미지 '또는' 비디오가 이미 있으면 비주얼 완성 — 이미지 생성 건너뛰기 판정.
//   (일괄첨부로 영상만 넣은 그룹에 이미지를 또 만들던 문제 방지)
function hasVisual(g) {
  return !!((g.imagePath && fs.existsSync(g.imagePath)) || (g.videoPath && fs.existsSync(g.videoPath)));
}
// 🔑 이미지 생성 대상 판정 — `force` 는 **명시적 재생성**(🔄 단건 · 검정·노이즈 복구 · 영상 전 선행 생성).
//   🔴 평소 필터 `hasVisual` 은 **영상까지** 보는데, 재생성 경로는 `imagePath` 만 비우므로 그 그룹에 영상이
//     있으면 「이미 자산 있음」으로 판정돼 **대상 0개 → 아무것도 안 만들고 성공 반환**한다. 그러면 호출부는
//     이미지가 없으니 「실패」라고 찍는다 = 조용히 막다른 길(로이 2026-08-26 실측: [다산_0827] G1 은
//     media-1/01.mp4 가 있어 🔄 가 **1초 만에** 실패했고, 같은 시각 영상 없는 [다산_0829] G1 은 30초 걸려
//     정상 생성됐다. 로그가 「엔진 한도·오류·결제 확인」이라 원인을 한도로 오도하기까지 했다).
//   ⇒ force 면 **이미지 유무만** 본다. 평소 경로(만들기 2단계)는 그대로 = 영상 있는 그룹은 안 만든다.
//   ⚠ 옛 브라우저 엔진은 원래부터 이미지 유무만 봤다 — 나머지 엔진을 그쪽에 맞췄다.
function imgDone(g, force) {
  if (!force && g._covered) return true;   // 🖼 앞 그룹 그림이 아래층으로 이어져 보이는 그룹 — 새로 만들지 않는다(🔄 는 force 라 만든다)
  if (g.imageStale) return false;
  return force ? !!(g.imagePath && fs.existsSync(g.imagePath)) : hasVisual(g);
}
// 대상이 0개면 **조용히 넘어가지 않는다** — 위 사고가 로그만 보고는 안 보였던 이유가 이것이다.
function noTargetMsg(onlyNums) {
  const where = onlyNums && onlyNums.length ? ` (그룹 ${onlyNums.join(',')})` : '';
  return `⏭ 이미지 생성 대상 없음${where} — 이미 이미지·영상이 있습니다`;
}
// 이미지 생성이 필요한(프롬프트 있고 아직 이미지·영상 둘 다 없는) 그룹 수.
function imagesNeeded(project) {
  return project.groups.filter((g) => g.imagePrompt && g.imagePrompt.trim() && (g.imageStale || !hasVisual(g))).length;
}

// 생성된 영상을 1080p 로 업스케일 (Real-ESRGAN 애니 모델, 없으면 ffmpeg 폴백). videoPath 교체.
//   ⚠ 로컬 GPU 로 프레임 단위 처리라 오래 걸린다 → 절전 차단으로 감싼다.
//   🔑 upscale 레인에 태워 **동시 실행을 원천 차단**한다. 직렬화만으로 중복도 사라진다 —
//     앞 호출이 끝나면 경로가 NN_1080.mp4 로 교체돼 있어 다음 호출의 대상 필터에서 빠지기 때문.
async function maybeUpscale(...args) { return _runOnLanes(['upscale'], '영상 업스케일', () => _maybeUpscaleCore(...args)); }
async function _maybeUpscaleCore(project, logger, enabled) {
  if (!enabled) return;
  // ⚙ 업스케일 방식 — auto(기본) / ai / fast / off. GPU 없는 PC 가 수십 분씩 갇히지 않게 한다.
  const UP = require('./core/upscale-config').load();
  if (UP.mode === 'off') { logger('⬆ 업스케일 꺼짐(설정) — 원본 해상도 그대로 사용합니다'); return; }
  const Upscaler = require('./core/upscaler');
  const [W, H] = (project.aspect === '1:1') ? [1080, 1080] : (project.aspect === '16:9') ? [1920, 1080] : [1080, 1920];
  const cand = project.groups.filter((g) => g.videoPath && fs.existsSync(g.videoPath) && !/_1080\.mp4$/i.test(g.videoPath));
  // 이미 목표 해상도 이상이면 업스케일할 이유가 없다 — comfy 가 처음부터 1080p 로 뽑기 시작했으므로
  //   (comfy-video._videoDims) 새 영상은 여기서 전부 걸러진다. 옛 저해상도(1280x704) 영상이나 다른
  //   엔진 결과(저해상도)는 그대로 업스케일된다. 해상도로 판단하므로 설정을 되돌려도 자동으로 맞는다.
  const MU = require('./core/media-utils');
  const targets = [];
  let already = 0;
  let unknown = 0;
  for (const g of cand) {
    // 해상도 측정 — 일시 실패(구글드라이브 지연 등)에 대비해 1회 재시도.
    let info = null;
    for (let a = 0; a < 2; a++) {
      try { info = await MU.getMediaInfo(g.videoPath); } catch { info = null; }
      if (info && info.width) break;
      if (a === 0) await new Promise((r) => setTimeout(r, 1200));
    }
    // 🔴 못 재면 **건너뛴다(fail-closed)**. 예전엔 여기서 업스케일 대상에 넣었는데(width null → 비교 false),
    //    그 결과 LTX 가 1080p 로 뽑은 영상까지 로컬 GPU 로 수십 분씩 업스케일했다(아내 PC 실사고 2026-08-21).
    //    "못 재는 것"을 근거로 긴 GPU 작업을 하는 건 잘못된 기본값이다 — 재려면 ffmpeg 를 고쳐야 한다.
    if (!info || !info.width || !info.height) {
      unknown++;
      logger(`⚠ G${g.num} 해상도를 재지 못해 업스케일을 건너뜁니다 (ffmpeg·파일 접근 확인) — ${g.videoPath}`);
      continue;
    }
    if (info.width >= W && info.height >= H) {
      already++;
      continue;
    }
    logger(`⬆ G${g.num} ${info.width}x${info.height} → ${W}x${H} 업스케일 대상`);   // 왜 도는지 로그로 남긴다
    targets.push(g);
  }
  if (already) logger(`⬆ 업스케일 생략 — 이미 ${W}x${H} 이상인 영상 ${already}개 (로컬 GPU 사용 안 함)`);
  if (unknown) logger(`⚠ 해상도 미측정 ${unknown}개 — 업스케일하지 않았습니다`);
  if (!targets.length) return;
  let done = 0;
  // ⚠ 경로 교체(NN.mp4→NN_1080.mp4)를 루프 안에서 pushDtoUpdate 하면, 그 그룹 <video> src 가 바뀌어 썸네일이
  //   리로드(빈 화면→다시 뜸)된다. 순차 업스케일이라 "하나 끝날 때마다 하나씩 깜빡" 이 반복됨. → 경로 교체는
  //   모아뒀다가 끝에 한 번만 반영. 루프 중엔 videoStatus(오버레이)만 바꿔 어느 그룹 처리 중인지만 표시(src 무변경).
  const swaps = [];
  // auto 는 AI 로 시작해, 한 영상이 상한을 넘으면 남은 영상을 빠른 방식(ffmpeg)으로 낮춘다.
  //   🔑 GPU 없는 PC 가 **스스로 빠져나온다** — 하드웨어를 탐지하는 대신 실제 걸린 시간으로 판단한다.
  let method = UP.mode === 'auto' ? 'ai' : UP.mode;
  for (const g of targets) {
    if (S.abort) { logger('⏹ 업스케일 중단'); break; }
    let out = g.videoPath.replace(/\.mp4$/i, '_1080.mp4');
    if (_usedByOther(project, g, out)) out = g.videoPath.replace(/\.mp4$/i, '_' + Date.now().toString(36) + '_1080.mp4');   // 🔒 이웃 그룹 업스케일본 위에 쓰지 않는다
    g.videoStatus = 'upscaling'; pushDtoUpdate(); // ← 오버레이만(src 그대로라 썸네일 리로드 없음)
    try {
      logger(`⬆ [${done + 1}/${targets.length}] G${g.num} 영상 업스케일 → ${W}x${H}… (${method === 'fast' ? '빠름·ffmpeg' : 'AI·Real-ESRGAN'})`);
      const _t0 = Date.now();
      const r = await Upscaler.upscaleVideo(g.videoPath, out, { width: W, height: H, method, logger, abortSignal: () => S.abort });
      const _el = (Date.now() - _t0) / 1000;
      if (r && r.ok) swaps.push([g, out]); // 경로 교체는 미룸(끝에 일괄)
      if (r && r.ok) logger(`⬆ G${g.num} 업스케일 완료 (${_dur(_el)})`);
      // 🐌 너무 느리면 남은 영상은 빠른 방식으로 — GPU 없는 PC 가 몇십 분씩 갇히는 것을 막는다.
      if (UP.mode === 'auto' && method === 'ai' && _el > UP.slowLimitSec && !S.abort) {
        method = 'fast';
        logger(`  🐌 이 PC 에서 AI 업스케일이 너무 느립니다 (${_dur(_el)} > 상한 ${_dur(UP.slowLimitSec)}) — 남은 영상은 빠른 방식(ffmpeg)으로 진행합니다.`);
        logger('     GPU 가 없거나 약한 PC 입니다. 방식을 고정하려면 ⚙ 설정 → 🎬 ComfyUI 비디오 → 영상 업스케일.');
      }
    } catch (e) { logger(`업스케일 실패 G${g.num}: ${e.message}`); }
    g.videoStatus = 'done'; done++; pushDtoUpdate(); // ← 오버레이 해제(src 여전히 원본이라 리로드 없음)
  }
  // 모든 업스케일이 끝난 뒤 경로를 한 번에 교체 → 썸네일 리로드가 있어도 마지막에 1회(순차 깜빡임 제거).
  for (const [g, out] of swaps) g.videoPath = out;
  if (swaps.length) pushDtoUpdate();
  logger(`⬆ 업스케일 완료 (${done}/${targets.length})`);
}

// 긴 대본 대응 — 그룹들을 "요청서 추정 크기" 기준 청크로 분할 (Set<"sn-num"> 배열).
//   롱폼 한 편이 수만 자라 한 번에 보내면 LLM 컨텍스트를 초과(Ollama 기본 ~4K) → 응답이 깨짐.
//   대본 길이 + 그룹당 오버헤드(라벨·이미지/영상 줄)를 합산해, 고정 규칙헤더 포함 maxReqChars 이하로 묶음.
//   → 문장모드(작은 그룹 다수, 오버헤드가 큼)·H3모드(큰 그룹 소수) 둘 다 안전.
const PROMPT_HEADER_CHARS = 1600;   // 고정 규칙 헤더 대략
const PROMPT_PER_GROUP_OVERHEAD = 110; // 그룹당 라벨/플레이스홀더 줄
function chunkGroupKeys(projects, maxReqChars = 4500, includeFn = null) {
  const chunks = [];
  let cur = new Set();
  let curChars = PROMPT_HEADER_CHARS;
  for (const pr of projects) {
    for (const g of pr.groups) {
      if (includeFn && !includeFn(g)) continue;   // 예: 프롬프트 없는 그룹만
      const full = pr.getSentencesOfGroup(g).map((s) => s.text || '').join(' ');
      const cost = full.length + PROMPT_PER_GROUP_OVERHEAD;
      const key = `${pr.shortsNum}-${g.num}`;
      if (cur.size > 0 && curChars + cost > maxReqChars) { chunks.push(cur); cur = new Set(); curChars = PROMPT_HEADER_CHARS; }
      cur.add(key);
      curChars += cost;
    }
  }
  if (cur.size > 0) chunks.push(cur);
  return chunks;
}

// 청크별로 LLM 호출 → 매핑 누적. callAnswer(reqText) → Promise<string>(LLM 답변).
async function generatePromptsChunked(projects, opts, callAnswer, logger) {
  const PromptIO = require('./core/prompt-io');
  const chunks = chunkGroupKeys(projects, (opts && opts.maxReqChars) || 12000, opts && opts.includeFn);   // Claude 는 긴 요청을 받는다(옛 4500 = Ollama 4K 문맥) — 크게 묶어야 인물·시대가 고르다
  if (!chunks.length) { logger('대상 그룹 없음 (이미 프롬프트 보유)'); return { groups: 0, img: 0, vid: 0, sanitized: [] }; }
  let groups = 0, img = 0, vid = 0; const sanitized = [];
  for (let i = 0; i < chunks.length; i++) {
    if (S.abort) { logger('⏹ 중단됨'); break; }
    const reqText = PromptIO.buildPromptRequestText(projects, { ...(opts || {}), onlyKeys: chunks[i] });
    if (chunks.length > 1) logger(`🧩 프롬프트 생성 ${i + 1}/${chunks.length} (${chunks[i].size}그룹)…`);
    const answer = await callAnswer(reqText);
    const r = PromptIO.applyPromptsToProjects(projects, answer, { only: opts && opts.only });
    groups += r.groups; img += r.img; vid += r.vid;
    if (r.sanitized) sanitized.push(...r.sanitized);
    pushDtoUpdate();
  }
  return { groups, img, vid, sanitized };
}

// 프롬프트 없는 그룹(prose/롱폼 대본 등) → 이미지 생성 전에 LLM 으로 내용 맞는 영어 프롬프트 자동 생성.
// Claude API → (키 없음·실패) 나레이션 폴백. 이미 프롬프트 있으면 아무것도 안 함(v0.7.94 — 옛 Ollama·Gemini 순서는 뺐다).
// ★ 이미 이미지/영상이 붙은 그룹(일괄첨부·삼국지처럼 사전 렌더된 이미지)은 제외 — 어차피 이미지 생성을
//   건너뛰므로(hasVisual) 프롬프트가 쓸모없다. 예전엔 imagePrompt 텍스트 유무만 봐서, 이미지 다 붙어도
//   대본에 `> 🖼️ 이미지:` 줄이 없으면 Ollama 가 전 그룹 프롬프트를 헛생성해 실행이 크게 지연됐다.
async function autoFillPrompts(projects, logger) {
  // 이미지와 프롬프트 stale 은 별개다. .md 에 새 `> 이미지:` 프롬프트까지 적었다면 그것은 덮어쓰지 않는다.
  const needsPrompt = (g) => (!!g.imagePromptStale || !g.imagePrompt || !g.imagePrompt.trim()) && (!!g.imageStale || !hasVisual(g));
  const narrationFallback = () => {
    let n = 0;
    for (const pr of projects) for (const g of pr.groups) {
      if (!needsPrompt(g) || (g.imagePrompt && g.imagePrompt.trim())) continue;
      const text = pr.getSentencesOfGroup(g).map((s) => String(s.text || '').trim()).filter(Boolean).join(' ');
      if (text) { g.imagePrompt = text; g.imagePromptStale = false; n++; }
    }
    if (n) logger(`📝 프롬프트 ${n}개 — LLM 대신 현재 대본 내용으로 생성합니다`);
  };
  const need = projects.some((pr) => pr.groups.some(needsPrompt));
  if (!need) return;
  const PromptIO = require('./core/prompt-io');
  // 🤖 v0.7.94 — Claude API 하나(Ollama·Gemini 글 생성은 뺐다 · 로이) · 키가 없으면 나레이션으로
  if (!require('./core/claude-api').available()) { logger('⚠ 프롬프트 없는 그룹 — Claude API 키가 없어(⚙ 설정 → 🔑 API 키) 나레이션으로 진행합니다.'); narrationFallback(); return; }
  try {
    logger('🤖 프롬프트 없는 그룹 — Claude API 로 내용 맞는 프롬프트 자동 생성 중…');
    const r = await generatePromptsChunked(projects, { includeFn: needsPrompt }, (req) => PromptIO.callLlmTextApi('claude', '', req, { log: logger, label: '프롬프트' }), logger);
    for (const pr of projects) for (const g of pr.groups) if (g.imagePrompt && g.imagePrompt.trim()) g.imagePromptStale = false;
    narrationFallback(); // LLM 응답에서 빠진 그룹도 옛 프롬프트를 쓰지 않는다
    logger(`📥 프롬프트 자동 생성 완료(Claude) — ${r.groups}개 그룹 (🖼${r.img}·🎬${r.vid})`);
  } catch (e) { logger('프롬프트 자동 생성 실패: ' + e.message + ' (나레이션으로 진행)'); narrationFallback(); }
}

ipcMain.handle('image-build', (_e, args = {}) => {
  const { shortsNum = null, engine = '' } = args;
  const styleId = effStyleId(_stageStyle(args));   // 🎨 대본 화풍 우선 · 🔀 다른 채널 대본이면 그 채널 화풍
  // 단건 재생성(regen-group)과 같은 직렬 큐 — 브라우저 충돌(진행 중 작업 강제 종료) 방지
  return enqueueImageJob(shortsNum ? `${shortsNum}편 이미지 생성` : '이미지 전체 생성', async () => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  resetWorkAbort();
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  // 프롬프트 없는 그룹 → API로 자동 생성 (내용 맞는 이미지)
  await autoFillPrompts(S.parsed.projects.filter((p) => !shortsNum || p.shortsNum === shortsNum), log);
  const _imgT0 = Date.now();
  S.timings.image = 0;
  const imageFailures = [];
  for (const pr of S.parsed.projects) {
    if (shortsNum && pr.shortsNum !== shortsNum) continue;
    if (S.abort) { log('⏹ 중단됨'); break; }
    log(`🖼 ${prLabel(pr)} 이미지 생성 (${engine}${styleId ? ', 스타일=' + styleId : ''})…`);
    try {
      const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
      await prefillImageCache(pr, mediaDir, styleId, engine); // ♻ 캐시에 있는 그룹은 먼저 채움(엔진이 건너뜀)
      if (imagesNeeded(pr) === 0) {
        log(`♻ ${prLabel(pr)} 전부 캐시 재활용 — 생성 생략`);
      } else {
        await runRotatingImages(pr, mediaDir, log, styleId, engine);
      }
      cacheGeneratedImages(pr, styleId, engine); // 새로 만든 이미지 캐시에 저장
      let _bLeft = 0; try { if (engine === 'gemini-batch' && S.scriptPath) _bLeft = require('./core/gemini-batch-store').pendingAllForScript(S.scriptPath).length; } catch {}
      const missing = missingVisualGroups(pr);
      if (missing.length && !_bLeft && !S.abort) throw new Error(`이미지 복구 필요: G${missing.join(', G')}`);
      log(_bLeft ? `⏳ ${prLabel(pr)} 이미지 단계 끝 — 못 받은 배치 ${_bLeft}개가 남았습니다(「이미지」를 다시 누르면 가져옵니다)` : `✓ ${prLabel(pr)} 이미지 완료`);
    } catch (e) {
      imageFailures.push(`${prLabel(pr)} ${e.message}`);
      log(`✗ ${prLabel(pr)} 이미지 실패: ${e.message}`);
    }
    pushDtoUpdate(); // 생성된 이미지(g.imagePath)를 UI 썸네일에 즉시 반영
  }
  S.timings.image = (Date.now() - _imgT0) / 1000;
  pushDtoUpdate();
  if (imageFailures.length) throw new Error(imageFailures.join(' / '));
  return P.toDTO(S.parsed);
  }, engine);   // engine 전달 = 로컬 ComfyUI 면 TTS 와 같은 'localGpu' 레인을 잡는다(OOM·감속 방지)
});

// 비주얼(이미지) 미생성 그룹 번호 — 이미지도 영상도 없는 그룹.
//   영상이 있으면 이미지가 있었던 것 → 둘 중 하나라도 있으면 OK.
//   imagePrompt 가 있는(=비주얼이 있어야 하는) 그룹만 검사.
// 🔴 **TTS 누락 게이트**(2026-08-20 사고) — 음성이 없는 문장이 있으면 .vrew 를 만들지 않는다.
//   실제로 일어난 일: 로컬 이미지가 GPU 를 점유해 컷41 TTS 가 60초 타임아웃 3회 → 그 대본 TTS 단계가
//   죽었는데, 4단계는 그대로 진행해 **음성 40개 / 누락 898개**인 반쪽 .vrew 가 나갔다(clip 59).
//   이미지엔 게이트가 있었는데(v0.3.10) 음성엔 없었다 — vrew-builder 는 경고만 찍는다.
// ── 🔴 .vrew 출력 방식 ──────────────────────────────────────
//   로이 요청(2026-09-03): ① TTS 를 Vrew 에서 만들고 싶다 → **화면만**(음성 없이) 내보내고,
//   Vrew 에서 음성을 입힌 뒤 「📥 Vrew 음성」으로 되가져온다  ② 이미지를 안 쓰는 편은 **음성만** 내보낸다.
//   🔑 **판정을 여기 한 곳에 모은다** — 두 경로(💾 export-vrew · ⚡만들기 4단계)가 각자 판단하면
//     반드시 어긋난다(v0.3.76 드롭다운 2곳 · v0.3.50 정규화 3곳과 같은 계열).
const OUT_MODES = new Set(['full', 'audio', 'visual']);
function normOutMode(v) { return OUT_MODES.has(String(v)) ? String(v) : 'full'; }
function outModeLabel(m) {
  return m === 'audio' ? '🎤 음성만 (이미지·비디오 없이)'
    : m === 'visual' ? '🖼 화면만 (TTS 없이 — Vrew 에서 음성 입히기)'
    : '전체';
}
/** 이미지 누락 게이트를 볼까? — 「음성만」은 이미지가 없는 게 정상이므로 보지 않는다. */
function gateVisual(m) { return normOutMode(m) !== 'audio'; }
/** 음성 누락 게이트를 볼까? — 「화면만」은 음성이 없는 게 정상이므로 보지 않는다. */
function gateTts(m) { return normOutMode(m) !== 'visual'; }

/**
 * 🖼 화면만 — 음성 자리를 **무음으로 채운 채** 빌드하고, 끝나면 원래대로 되돌린다.
 *   왜 무음을 넣나: 빌더는 음성이 없는 문장을 통째로 건너뛴다(clip 이 안 생긴다). 무음을 넣으면
 *   **구조가 완전히 정상인 .vrew** 가 되어 Vrew 가 확실히 열고, 거기서 AI 목소리로 덮으면 된다.
 *   ⚠ **tts-N 을 오염시키지 않는다** — 임시 폴더에 만들고 끝나면 지운다. 그러지 않으면 나중에
 *     「전체」로 만들 때 fillTts 가 그 무음을 「이미 있음」으로 건너뛰어 **무음 영상이 조용히 나간다**.
 */
async function withSilentTts(pr, fn) {
  const backup = (pr.sentences || []).map((s2) => ({ s: s2, p: s2.ttsAudioPath, d: s2.ttsDurationSec }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-silent-'));
  try {
    P.fillSilent(pr, dir);
    return await fn();
  } finally {
    for (const b of backup) { b.s.ttsAudioPath = b.p; b.s.ttsDurationSec = b.d; }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  }
}

/**
 * 🎤 음성만 — 이미지·비디오를 **.vrew 에 넣지 않고** 빌드하고, 끝나면 원래대로 되돌린다.
 *   🔴 왜 필요한가(2026-09-03 로이 신고): 「음성만」은 이미지 **생성 단계**를 건너뛸 뿐이어서,
 *     이미 만들어 둔 이미지(작업본 이어받기·지난 실행 산출물)가 g.imagePath 에 남아 있으면
 *     빌더가 그것을 그대로 실어 **이미지가 든 .vrew** 가 나왔다. 「만들지 않는다」와
 *     「넣지 않는다」는 다르고, 사용자가 기대하는 것은 후자다.
 *   ⚠ 모델만 잠깐 비운다 — **파일은 지우지 않는다**(나중에 「전체」로 만들면 그대로 쓰인다).
 */
async function withoutVisuals(pr, fn) {
  const backup = (pr.groups || []).map((g) => ({ g, i: g.imagePath, v: g.videoPath }));
  try {
    for (const b of backup) { b.g.imagePath = null; b.g.videoPath = null; }
    return await fn();
  } finally {
    for (const b of backup) { b.g.imagePath = b.i; b.g.videoPath = b.v; }
  }
}

/** 출력 방식에 맞게 빌드를 감싼다 — **판정을 한 곳에 모은다**(빌드 호출부는 두 곳이다). */
async function buildForMode(outMode, pr, build) {
  const m = normOutMode(outMode);
  if (m === 'visual') return withSilentTts(pr, build);   // 음성 자리를 무음으로
  if (m === 'audio') return withoutVisuals(pr, build);   // 화면을 넣지 않음
  return build();
}

// 🔑 음성이 **없거나 비어 있는** 문장 번호. 파일 존재만 보면 안 된다 —
//   2026-09-06 [서재_0920] 11부 컷857 은 44바이트(헤더만) wav 가 '있는' 상태로 게이트를 통과해
//   .vrew 에 실렸고, Vrew 렌더링이 1339번 클립에서 `C166/E01`(오디오 디코딩 실패)로 멈췄다.
//   ⚠ 24kHz 16bit mono 0.025초 = 1200B. 어떤 포맷이든 이보다 작으면 소리가 들어 있을 수 없다.
const MIN_TTS_FILE_BYTES = 1200;
function ttsFileOk(p) {
  try { return !!p && fs.statSync(p).size >= MIN_TTS_FILE_BYTES; } catch { return false; }
}
// 🔊 이어받은 작업본의 음성 파일 확인(2026-09-30 로이: 아내 PC — 「이미 변환 완료인데 소리가 안 들린다」).
//   작업본을 그대로 이어받는 경로(projectsFromSnapshot)는 저장된 경로를 믿고 파일이 있는지 보지 않는다 → 화면은 「변환됨」인데 파일이 없어 소리가 안 났다
//   (다른 PC·다른 드라이브 글자·지운 폴더). 여기서 비동기로 확인해 ① 출력 폴더의 같은 이름 파일이 있으면 다시 잇고 ② 없으면 「변환 안 됨」으로 되돌려
//   ⚡/🎤 가 다시 만들게 하고 ③ 로그로 알린다. 출력 폴더 자체에 못 닿으면(구글드라이브가 아직 안 열림) 아무것도 지우지 않는다(fail-open).
async function verifyRestoredAudio(parsed, outRootGuess) {
  const items = [];
  for (const pr of (parsed && parsed.projects) || []) for (const s of pr.sentences || []) if (s.ttsAudioPath) items.push({ pr, s });
  if (!items.length) return null;
  const okFile = async (p) => { try { return (await fs.promises.stat(p)).size >= MIN_TTS_FILE_BYTES; } catch { return false; } };
  const dirOk = async (p) => { try { await fs.promises.access(path.dirname(p)); return true; } catch { return false; } };
  let missing = 0, relinked = 0, unreachable = 0, first = null, i = 0;
  const one = async ({ pr, s }) => {
    if (await okFile(s.ttsAudioPath)) return;
    const base = path.basename(s.ttsAudioPath);
    for (const r of [outRootGuess, S.outRoot].filter(Boolean)) {
      const cand = path.join(r, `tts-${pr.shortsNum}`, base);
      if (await okFile(cand)) { s.ttsAudioPath = cand; relinked++; return; }
    }
    if (!(await dirOk(s.ttsAudioPath))) { unreachable++; if (!first) first = s.ttsAudioPath; return; }   // 폴더째 안 보임 → 드라이브 문제일 수 있다 — 지우지 않는다
    if (!first) first = s.ttsAudioPath;
    s.ttsAudioPath = null; s.ttsDurationSec = null; missing++;
  };
  await Promise.all(Array.from({ length: 12 }, async () => { while (i < items.length) await one(items[i++]); }));
  if (!missing && !relinked && !unreachable) return { checked: items.length };
  if (relinked) log(`🔗 이어받은 작업본의 음성 ${relinked}개는 경로가 달라 출력 폴더(tts)의 같은 이름 파일로 다시 이었습니다`);
  if (missing) log(`⚠ 이어받은 작업본의 음성 ${missing}개(전체 ${items.length}개 중)는 파일이 없어 「변환 안 됨」으로 되돌렸습니다 — 🎤/⚡ 로 다시 만드세요 (예: ${first})`);
  if (unreachable) log(`⚠ 음성 ${unreachable}개는 폴더에 접근할 수 없어 확인하지 못했습니다 — 구글드라이브가 아직 안 열렸거나 폴더를 옮겼을 수 있습니다 (예: ${first}). 드라이브가 열린 뒤 대본을 다시 여세요`);
  if (S.parsed === parsed) { storeActive(); pushDtoUpdate(); }
  return { checked: items.length, missing, relinked, unreachable };
}
// 💤 OmniVoice 모델 내려놓기·깨우기(v0.9.59 · 로이 2026-10-17) — 음성 단계가 끝나면 서버(api.py /release)가 RAM 약 12GB·VRAM 을 비워
//   이어지는 로컬 이미지(Qwen 2.1 · RAM 에서 가중치를 스트리밍)가 RAM 부족으로 장당 15초 → 1~5분이 되지 않게 한다.
//   🔑 다른 PC 가 최근 3분 안에 합성했거나 합성 중이면 서버가 거절한다(아내 PC 보호 · 판정은 서버 한 곳).
//   다시 올리기는 provider.init()(= makeTtsManager) 의 wake 가 한다 · 옛 서버(404)·연결 실패는 아무것도 안 한다(fail-open).
async function omniRelease(ttsMgr) {
  try {
    const pv = ttsMgr && ttsMgr.getProvider && ttsMgr.getProvider('omnivoice');
    if (!pv || typeof pv.release !== 'function') return;
    const r = await pv.release();
    if (r && r.released) log('💤 음성 서버가 모델을 내려놓았습니다 — 이미지 단계에 메모리를 비워 줍니다(다음 음성 작업 때 다시 올림)');
    else if (r && r.reason === 'other-client') log('💤 음성 서버 모델은 그대로 둡니다 — 다른 PC 가 최근에 음성을 만들었습니다');
    else if (r && r.reason === 'busy') log('💤 음성 서버 모델은 그대로 둡니다 — 지금 다른 음성을 만드는 중입니다');
  } catch (_) {}
}
async function omniWake(ttsMgr) {
  try { const pv = ttsMgr && ttsMgr.getProvider && ttsMgr.getProvider('omnivoice'); if (pv && typeof pv.wake === 'function') await pv.wake(); } catch (_) {}
}
function missingTtsNums(project) {
  return (project.sentences || []).filter((s) => !ttsFileOk(s.ttsAudioPath)).map((s) => s.num);
}
function warnMissingTts(list) {
  if (!list || !list.length) return;
  const detail = list.map((x) => `• ${x.label}: ${x.n}개 누락 (컷 ${x.head}${x.n > x.headN ? ' …' : ''} / 전체 ${x.total}개)`).join('\n');
  log(`⛔ 음성 누락으로 .vrew 미생성: ${list.length}건`);
  if (AUTO.running) { log('  📥 자동 제작 중이라 알림 창은 띄우지 않습니다(이 편은 실패로 남습니다)'); return; }
  try {
    dialog.showMessageBox(win, {
      type: 'warning',
      title: '음성(TTS) 누락 — .vrew 를 만들지 않았습니다',
      message: '음성이 없거나 비어 있는 문장이 있어 해당 편의 .vrew 를 만들지 않았습니다.\n(그대로 만들면 앞부분만 소리가 나는 반쪽 영상이 되거나, Vrew 렌더링이 그 클립에서 멈춥니다)',
      detail: `${detail}\n\n「🎤 TTS」를 다시 눌러 빠진 문장만 채운 뒤 다시 시도하세요.\n(이미 만든 음성은 건너뛰므로 빠진 것만 새로 합성합니다.)`,
      buttons: ['확인'],
    });
  } catch {}
}
function missingVisualGroups(project) {
  require('./core/visual-span').markCovered(project, hasVisual);   // 🖼 아래층 그림이 보이는 그룹은 따로 그림이 없어도 된다
  return (project.groups || []).filter((g) => {
    if (g._covered) return false;
    // 비주얼 대상 그룹만 — 🖼 범위를 줄여 떨어져 나온 그룹(imageStale)은 프롬프트가 없어도 그림이 있어야 한다
    if (!(g.imagePrompt && String(g.imagePrompt).trim()) && !g.imageStale) return false;
    const hasImg = g.imagePath && fs.existsSync(g.imagePath);
    const hasVid = g.videoPath && fs.existsSync(g.videoPath);
    return !hasImg && !hasVid;
  }).map((g) => g.num);
}
// ── 최종 이상 검사(검정·노이즈) ── .vrew 를 만들기 **직전에** 실제 파일을 다시 훑어, 못 쓸 물건이면 비운다.
//   생성 시점 검사(runComfyImages)만으로는 새는 경우가 있었다(판정 실패·다른 엔진·나중에 덮어쓰기 등).
//   여기서 비우면 그 그룹은 missingVisualGroups 에 걸려 **.vrew 가 막히고 어느 그룹인지 팝업으로 알려진다.**
//   반환: 비워진 그룹 번호 배열.
// 🔑 사람이 직접 첨부한(📎 일괄첨부·썸네일 클릭 첨부) 자산인지.
//   ⛔ **기계가 판정해 사람이 고른 그림을 지우지 않는다** — 순서가 거꾸로다(로이 2026-09-07).
//   판정 임계는 AI 회화풍 생성물을 기준으로 실측해 정한 값이라, 도표·글자가 든 그래픽
//   (배경이 고르고 경계가 또렷 → 거칠기↑·구조↓)은 「노이즈」로 오판된다.
//   식별은 **경로+수정시각+크기**(`_visKey`)로 한다 — 같은 경로에 새로 생성되면 키가 달라져
//   자동으로 보호가 풀린다(생성 코드를 한 줄도 안 고치고 재판정이 살아 있게 하는 방법).
function _userAttached(g, kind) {
  const rec = kind === 'image' ? g._userImage : g._userVideo;
  const cur = kind === 'image' ? g.imagePath : g.videoPath;
  return !!(rec && cur && rec === _visKey(cur));
}
// 📐 그림 비율이 프로젝트 비율(16:9 등)과 다르면 `'1024x1024'` 식 문자열, 맞거나 못 재면 ''.
//   🔴 정사각형 그림이 .vrew 에 레터박스(좌우 검정)로 실려 나간 사고(아내 PC, 2026-10-01) — 이전 실행에서 잘못 만든
//   그림이 「이미지 유지」로 이월되면 생성 때 검사로는 못 잡는다. 판정 폭은 vrew-builder 의 mismatch(0.06)와 같다.
function _imageRatioWrong(p, aspect) {
  try {
    const z = require('./vrew/vrew-builder').readImageSize(p);
    if (!z || !(z.w > 0) || !(z.h > 0)) return '';
    const want = aspect === '9:16' ? 0.5625 : (aspect === '1:1' ? 1 : 16 / 9);
    return Math.abs(z.w / z.h - want) > 0.06 ? `${z.w}x${z.h}` : '';
  } catch { return ''; }
}
async function sweepBadVisuals(project, logger = log, mediaDir = null) {
  const groups = (project.groups || []);
  // 🔑 **병렬로 훑는다.** 순차로 하면 42장+영상5개에 18초가 걸려 화면이 그만큼 멈춘 것처럼 보였다.
  //   ⚠ `await` 를 빠뜨리면 Promise 는 **항상 truthy** 라 전부 '이상' 으로 판정돼 멀쩡한 자산을 몰살한다.
  const verdicts = await _mapLimit(groups, 4, async (g) => ({
    g,
    mineVideo: _userAttached(g, 'video'),
    mineImage: _userAttached(g, 'image'),
    // 사람이 첨부한 것은 **재지도 않는다**(ffmpeg 호출도 아낀다).
    badVideo: !!(g.videoPath && !_userAttached(g, 'video') && fs.existsSync(g.videoPath) && await looksBadVideo(g.videoPath)),
    badImage: !!(g.imagePath && !_userAttached(g, 'image') && fs.existsSync(g.imagePath) && await looksBadImage(g.imagePath)),
    wrongRatio: !!(g.imagePath && !_userAttached(g, 'image') && fs.existsSync(g.imagePath) && _imageRatioWrong(g.imagePath, project.aspect)),
  }));
  const cleared = [];
  const mine = [];
  for (const { g, badVideo, badImage, wrongRatio, mineVideo, mineImage } of verdicts) {
    if (mineVideo || mineImage) mine.push(g.num);
    if (badVideo) {
      // 🔴 첨부 자산은 **원본 경로를 그대로** 가리킨다(복사하지 않는다 — attach-asset·bulk-attach).
      //   그래서 무조건 rmSync 하면 **사용자 원본 파일이 사라진다**(로이 2026-09-07 실제로 겪음).
      //   「🗑 삭제」 경로에는 이미 이 가드가 있었는데(_inDir) 여기만 빠져 있었다.
      const del = !!(mediaDir && _inDir(g.videoPath, mediaDir));
      logger(`  ⬛ G${g.num} 이상 영상(검정·노이즈) — ${del ? '비움' : '참조만 해제(파일은 남깁니다)'} (${path.basename(g.videoPath)})`);
      if (del) { try { fs.rmSync(g.videoPath, { force: true }); } catch {} }
      g.videoPath = null; g.videoStatus = 'fail'; cleared.push(g.num);
    }
    if (badImage || wrongRatio) {
      const del = !!(mediaDir && _inDir(g.imagePath, mediaDir));
      logger(`  ⬛ G${g.num} ${wrongRatio && !badImage ? `그림 비율이 ${project.aspect || '16:9'} 가 아님(${_imageRatioWrong(g.imagePath, project.aspect)})` : '이상 이미지(검정·노이즈)'} — ${del ? '비움' : '참조만 해제(파일은 남깁니다)'} (${path.basename(g.imagePath)})`);
      try { if (g._imgCacheKey) { require('./core/media-cache').del(g._imgCacheKey); g._imgCacheKey = null; } } catch {}
      g.imageCleared = true;   // 캐시로 되살아나지 않게 (⚠ 플래그는 재시작 시 사라지므로 prefill 쪽 검사가 본 방어선)
      if (del) { try { fs.rmSync(g.imagePath, { force: true }); } catch {} }
      g.imagePath = null; g.imageStatus = 'fail'; cleared.push(g.num);
    }
  }
  if (mine.length) logger(`  ⓘ 직접 첨부한 자산 ${mine.length}개(G${mine.join(', G')})는 검정·노이즈 판정에서 제외했습니다`);
  return [...new Set(cleared)];
}
// 미생성 그룹이 있는 편들을 팝업으로 알림. incomplete = [{ label, nums }]
function warnIncompleteVisuals(incomplete) {
  if (!incomplete || !incomplete.length) return;
  const detail = incomplete.map((x) => `• ${x.label}: G${x.nums.join(', G')}`).join('\n');
  log(`⛔ 이미지 미생성으로 .vrew 미생성: ${incomplete.length}건`);
  if (AUTO.running) { log('  📥 자동 제작 중이라 알림 창은 띄우지 않습니다(이 편은 실패로 남습니다)'); return; }
  try {
    dialog.showMessageBox(win, {
      type: 'warning',
      title: '이미지 미생성 — .vrew 를 만들지 않았습니다',
      message: '일부 그룹의 이미지가 생성되지 않아 해당 편의 .vrew 를 만들지 않았습니다.',
      detail: `${detail}\n\n해당 그룹의 이미지를 생성한 뒤 다시 시도하세요.`,
      buttons: ['확인'],
    });
  } catch {}
}

// 영상화할 그룹 번호 — 범위(fromNum~toNum) 안의 그룹. 범위 미지정이면 전체 그룹.
//   (랜덤/개수 방식은 폐지 — 사용자가 N~N 범위로 지정)
// 큐 제작용 영상 범위 결정 — **대본마다 자기 범위**(v0.5.73, 로이: 대본마다 도입부가 다르다).
//   ① 그 대본에 저장된 범위(큐에서 그 대본을 눌러 고쳐 둔 값) ② 없으면 그 대본의 도입부 그룹 끝까지
//   ③ 도입부도 없으면 G1 만. ⚠ 헤더 범위를 모든 대본에 덮지 않는다 — 도입부가 짧은 대본이 본론까지 영상을 만들었다.
//   ⚠ "미지정 = 전체" 는 절대 만들지 않는다(v0.2.76 47개 영상 사고). 반환: { fromNum, toNum, src }.
function _itemRange(s = {}, parsed = null) {
  // 🎬 영상 대상 = **방식**(vidSel) 하나로 정한다(v0.6.63 · 로이: 기본 = 도입부 전체, 채널에 등록한 값이 우선).
  //   방식이 비어 있으면(옛 항목) 도입부 전체. ⚠ 예전에 저장된 N~M(vidFrom/vidTo)은 더 이상 읽지 않는다 —
  //   편집 UI 가 없어 조용히 낡은 범위가 이기는 것을 막는다. 「미지정 = 전체」는 만들지 않는다(v0.2.76 47개 영상 사고).
  const sel = VSel.normSel(s.vidSel) || 'intro';
  const pr0 = parsed && parsed.projects && parsed.projects[0];
  const nums = pr0 ? (VSel.pick(pr0.groups, sel) || []) : [];
  const lbl = VSel.labelOf(sel);
  return { fromNum: nums.length ? nums[0] : 1, toNum: nums.length ? nums[nums.length - 1] : 1, sel, src: `${lbl}${pr0 ? ` · ${nums.length}개` : ''}` };
}
// ⏸ 「이번 편까지만」(로이 2026-10-01) — 큐 순차 제작(run-batch)이 **다음 대본을 시작하기 전에** 본다.
//   ■ 중단(S.abort)은 만들던 대본도 바로 멈추지만, 이건 지금 만드는 대본은 끝까지 마치고 다음부터 시작하지 않는다.
//   ⚠ S.abort 와 **별개 플래그**다 — 합치면 「끝까지 만든다」가 「바로 멈춘다」로 바뀐다. run-batch 의 시작·끝에서 푼다.
let _stopAfterItem = false;
// plan[from..] 중 아직 만들 대본 수(이미 완료·큐에 없는 항목 제외) — 「남은 N편」 표시용.
function _batchRemaining(plan, from, items) {
  let n = 0;
  for (let k = from; k < plan.length; k++) {
    const it = (items || []).find((x) => x && plan[k] && x.id === plan[k].id);
    if (it && it.status !== 'done') n++;
  }
  return n;
}
// 🛫 큐 사전 점검 — 만들기를 누른 순간 모든 대본을 먼저 훑어, 시작하면 곧 막힐 대본(🟥 미확인 경험)을 미리 찾는다(v0.9.75 · 앞 대본을 몇 시간 만든 뒤 뒷 대본에서 멈추는 낭비 방지)
//   royInfo(parsed) → {open, lostOpen}. 건너뛸 대본(이미 완료·대본 없음)은 점검하지 않는다. 순수 함수 — 테스트가 원문을 뽑아 실행한다.
function _batchPreflight(plan, items, royInfo) {
  const out = [];
  for (let i = 0; i < plan.length; i++) {
    const it = (items || []).find((x) => x && plan[i] && x.id === plan[i].id);
    if (!it || !it.parsed) continue;
    if (it.status === 'done' && it.run && it.run.completed) continue;
    const r = royInfo(it.parsed) || {};
    if (r.open > 0) out.push({ idx: i + 1, id: it.id, label: (it.parsed.fileTitle) || it.scriptPath || it.id, reason: `🟥 미확인 경험 ${r.open}곳` });
  }
  return out;
}
// 🔗 영상 참조가 비었는데 출력 폴더(media-N)에 그 그룹 번호의 영상이 남아 있으면 다시 잇는다(v0.5.49 · 아내 PC 실사고).
//   「만들기」가 이미 만든 영상을 또 만들지 않게 — 비디오 단계 **직전에** 부른다(AI 영상 크레딧 보호).
//   ⚠ ✕ 로 지운 영상(videoCleared)은 파일이 남아 있어도 되살리지 않는다. 그림이 없는 그룹도 건드리지 않는다.
function autoRelinkVideos(pr, mediaDir) {
  let n = 0;
  for (const g of pr.groups) {
    if (g.videoCleared) continue;
    if (g.videoPath && fs.existsSync(g.videoPath)) continue;
    if (!(g.imagePath && fs.existsSync(g.imagePath))) continue;
    const nn = String(g.num).padStart(2, '0');
    const v = [nn + '_1080.mp4', nn + '.mp4'].map((x) => path.join(mediaDir, x)).find((x) => { try { return fs.statSync(x).size > 0 && !_usedByOther(pr, g, x); } catch { return false; } });
    if (v) { g.videoPath = v; g.videoStatus = 'done'; n++; }
  }
  return n;
}
function hasVideoFile(g) { return !!(g.videoPath && fs.existsSync(g.videoPath)); }
function rangeNums(project, fromNum, toNum, sel = null) {
  const _vs = VSel.pick(project.groups, sel);   // 🎬 방식(홀수·짝수…) — 1번 그룹 항상 포함
  if (_vs) return _vs;
  if (fromNum == null || toNum == null) return project.groups.map((g) => g.num);
  const a = Math.min(Number(fromNum), Number(toNum)), b = Math.max(Number(fromNum), Number(toNum));
  return project.groups.filter((g) => g.num >= a && g.num <= b).map((g) => g.num);
}

ipcMain.handle('video-build', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum = null, flowVideoModel = 'Veo 3.1 - Lite', flowCount = 'x1', upscale = false, imgEngine = 'rotate' } = args;
  let engine = _migVid(args.engine == null ? 'none' : args.engine);   // 🔁 지운 옛 영상 도구 값은 여기서 「없음」·AI 영상으로(core/engine-migrate)
  const styleId = effStyleId(_stageStyle(args));   // 🎨 대본 화풍 우선 · 🔀 다른 채널 대본이면 그 채널 화풍
  // 🎬 큐 단계 버튼도 같은 규칙 — 다른 채널 대본의 채널 비디오가 「없음」이면 만들지 않는다(v1.0.14 · core/queue-channel)
  if (args.__item && args.headerPresetName && engine !== 'none'
    && require('./core/queue-channel').channelOverrides(S.preset, args.headerPresetName).videoEngine === 'none') {
    log(`🎬 채널 「${(S.preset && S.preset.name) || ''}」 비디오 = 없음 — 이 대본은 영상을 만들지 않습니다(헤더 도구 무시)`);
    engine = 'none';
  }
  let { fromNum = null, toNum = null } = args;
  let vidSel = VSel.normSel(args.vidSel);
  // 큐 전체(상단 🎬) = perItem — 그 대본에 저장된 범위(없으면 도입부)를 쓴다. 헤더 값 하나로 모든 대본을 덮지 않는다(v0.5.73).
  if (args.perItem) {
    const _it = activeItem();
    const _rg = _itemRange((_it && _it.settings) || {}, S.parsed);
    fromNum = _rg.fromNum; toNum = _rg.toNum; vidSel = _rg.sel || '';
    if (engine !== 'none') log(`🎬 ${(S.parsed && S.parsed.fileTitle) || ''} — 영상 범위 G${fromNum}~G${toNum} (${_rg.src})`);
  }
  if (engine === 'none') { log('비디오 엔진 "없음" — 이미지만 사용, 비디오 생성 안 함'); return P.toDTO(S.parsed); }
  resetWorkAbort();
  const _vidT0 = Date.now();
  S.timings.video = 0;
  for (const pr of S.parsed.projects) {
    if (shortsNum && pr.shortsNum !== shortsNum) continue;
    if (S.abort) { log('⏹ 중단됨'); break; }
    const videoDir = shortsDirs(S.outRoot, pr.shortsNum).media; // 영상도 media-N 폴더
    const onlyNums = rangeNums(pr, fromNum, toNum, vidSel); // N~N 범위 또는 방식 그룹 (랜덤 폐지)
    const rangeLbl = vidSel ? ` · ${VSel.labelOf(vidSel)} ${onlyNums.length}개` : ` · G${onlyNums[0]}~${onlyNums[onlyNums.length - 1]}`;
    // 영상은 이미지가 있어야 함 — 범위 그룹 중 이미지 없는 게 있으면 먼저 생성(비어있는 것만 채움).
    const needImg = pr.groups.filter((g) => onlyNums.includes(g.num) && g.imagePrompt && g.imagePrompt.trim() && !hasVisual(g));
    if (needImg.length && !S.abort) {
      log(`🖼 영상 전 — 이미지 없는 ${needImg.length}개 그룹 먼저 생성 (그룹 ${needImg.map((g) => g.num).join(',')})`);
      try {
        await prefillImageCache(pr, videoDir, styleId, imgEngine);
        await runRotatingImages(pr, videoDir, log, styleId, imgEngine, onlyNums);
        cacheGeneratedImages(pr, styleId, imgEngine);
      } catch (e) { log(`이미지 선행 생성 오류: ${e.message}`); }
      pushDtoUpdate();
    }
    try {
      {
        log(`🎬 ${prLabel(pr)} 비디오 대상${rangeLbl}`);
        await genGroupVideosManual(pr, videoDir, onlyNums, engine, `${prLabel(pr)} 영상 생성`);
      }
      if (!S.abort) await maybeUpscale(pr, log, true); // 모든 영상 1080p 업스케일 (중단 시 생략)
      log(`✓ ${prLabel(pr)} 영상 완료`);
    } catch (e) {
      log(`✗ ${prLabel(pr)} 영상 실패: ${e.message}`);
    }
    pushDtoUpdate(); // 생성된 영상(g.videoPath)을 UI 썸네일에 즉시 반영
  }
  S.timings.video = (Date.now() - _vidT0) / 1000;
  pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// 그룹에 이미지/비디오 직접 첨부 (썸네일 클릭 → 파일 선택)
// 📋 ① 칸 그림 붙여넣기(Lab · Vrew 「붙여넣기」) — 클립보드의 **그림**을 그 그룹의 그림으로 첨부한다(사람이 넣은 것 표시 — 이상 판정 제외).
//   args = { shortsNum, groupNum } · 그림 파일은 media-N 에 `paste_<지문>.png` 새 파일(번호 이름이 아니라 이웃 그림을 덮지 않는다) · Ctrl+Z 한 번
ipcMain.handle('stage-paste-image', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '대본을 먼저 여세요.' };
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  if (!g) return { ok: false, error: '그룹을 찾을 수 없습니다.' };
  let img;
  try { img = require('electron').clipboard.readImage(); } catch { img = null; }
  if (!img || img.isEmpty()) return { ok: false, error: '클립보드에 그림이 없습니다 — 그림을 복사한 뒤 붙여넣으세요' };
  const png = img.toPNG();
  const hash = require('crypto').createHash('sha1').update(png).digest('hex').slice(0, 10);
  const dir = shortsDirs(S.outRoot, pr.shortsNum).media;
  const fp = path.join(dir, `paste_${hash}.png`);
  try { if (!fs.existsSync(fp)) fs.writeFileSync(fp, png); } catch (e) { return { ok: false, error: '그림을 저장하지 못했습니다: ' + e.message }; }
  undoPush('그림 붙여넣기');
  _softenCoverOf(pr, g);
  g.imagePath = fp; g.imageStatus = 'done'; g.imageCleared = false; g._userImage = _visKey(fp);
  log(`📋 붙여넣기(이미지) ${pr.title} G${g.num}: ${path.basename(fp)} (${img.getSize().width}×${img.getSize().height})`);
  storeActive(); pushDtoUpdate();
  return { ok: true, dto: P.toDTO(S.parsed) };
});
ipcMain.handle('attach-asset', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum } = args;
  let defaultPath; // vrew 미디어(자산) 출력 폴더가 바로 뜨도록 — 대본 폴더 대신.
  try { const d = shortsDirs(S.outRoot, shortsNum); if (d && d.media) { fs.mkdirSync(d.media, { recursive: true }); defaultPath = d.media; } } catch {}
  const r = await dialog.showOpenDialog(win, {
    defaultPath,
    properties: ['openFile'],
    filters: [{ name: '이미지/비디오', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'mov', 'webm', 'm4v'] }],
  });
  if (r.canceled || !r.filePaths[0]) return P.toDTO(S.parsed);
  const fp = r.filePaths[0];
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) return P.toDTO(S.parsed);
  undoPush('그림 첨부');
  _softenCoverOf(pr, g);   // 🪶 덮고 있던 앞 그림이 새 그림을 가리지 않게
  const ext = path.extname(fp).toLowerCase();
  // 🔑 「사람이 직접 넣은 것」으로 표시 — sweepBadVisuals 가 검정·노이즈 판정에서 제외한다(_userAttached).
  //   ⚠ 이 경로는 파일을 미디어 폴더로 **복사하지 않고 원본을 가리킨다** — 지우면 사용자 원본이 사라진다.
  if (['.mp4', '.mov', '.webm', '.m4v'].includes(ext)) {
    g.videoPath = fp; g.videoStatus = 'done'; g.videoCleared = false; g._userVideo = _visKey(fp); _dropVtrim(g);
    log(`첨부(영상) ${pr.title} G${groupNum}: ${path.basename(fp)}`);
  } else {
    g.imagePath = fp; g.imageStatus = 'done'; g._userImage = _visKey(fp);
    log(`첨부(이미지) ${pr.title} G${groupNum}: ${path.basename(fp)}`);
  }
  return P.toDTO(S.parsed);
});

// 🔎 무료 스톡(Pexels · Pixabay · v0.7.67) — 키는 secret-store 'pexels'·'pixabay'(⚙ 설정 → API 키) · 검색·받기는 core/free-stock
const STOCK_IDS = ['pexels', 'pixabay'];
const STOCK_KEY_URL = { pexels: 'https://www.pexels.com/api/new/', pixabay: 'https://pixabay.com/api/docs/' };
function _stockKeys() { if (process.env.PM_UI_SMOKE && global.__stockKeysTest) return global.__stockKeysTest;   // 🧪 E2E 는 진짜 키 저장소를 안 건드린다
  const SS = require('./tts/secret-store'); const o = {}; for (const id of STOCK_IDS) o[id] = ((SS.get(id) || {}).key || '').trim(); return o; }
ipcMain.handle('stock-keys-get', () => {
  const k = _stockKeys(); const o = {};
  for (const id of STOCK_IDS) o[id] = { has: !!k[id], tail: k[id] ? k[id].slice(-4) : '' };   // 원문은 돌려주지 않는다
  return o;
});
ipcMain.handle('stock-key-save', (_e, { id, key, clear } = {}) => {
  if (!STOCK_IDS.includes(id)) return { ok: false };
  const SS = require('./tts/secret-store'); const old = SS.get(id) || {};
  if (clear) { delete old.key; SS.set(id, old); log(`🔑 ${id} 키 지움`); return { ok: true }; }
  const v = String(key || '').trim(); if (!v) return { ok: false };
  SS.set(id, { ...old, key: v }); log(`🔑 ${id} 키 저장(…${v.slice(-4)})`); return { ok: true };
});
ipcMain.handle('stock-open-key', (_e, id) => { if (STOCK_KEY_URL[id]) openLink(STOCK_KEY_URL[id]); return true; });
// 🧩 kie.ai API 키(v0.9.66) — secret-store 'kie' · 원문은 돌려주지 않는다(끝 4자리만) · 이미지·비디오 생성은 core/kie-api 한 곳
ipcMain.handle('kie-key-get', () => {
  const k = require('./core/kie-api').kieKey();
  return { has: !!k, tail: k ? k.slice(-4) : '' };
});
ipcMain.handle('kie-key-save', (_e, { key, clear } = {}) => {
  if (process.env.PM_UI_SMOKE) return { ok: false };   // 🧪 E2E 는 진짜 키 저장소를 안 건드린다
  const SS = require('./tts/secret-store'); const old = SS.get('kie') || {};
  if (clear) { delete old.key; SS.set('kie', old); log('🔑 kie 키 지움'); return { ok: true }; }
  const v = String(key || '').trim(); if (!v) return { ok: false };
  SS.set('kie', { ...old, key: v }); log(`🔑 kie 키 저장(…${v.slice(-4)})`); return { ok: true };
});
ipcMain.handle('kie-open-key', () => { openLink('https://kie.ai/api-key'); return true; });
// 🤖 Claude API 키·모델(v0.7.93 · 모델 v0.7.94) — secret-store 'claude' {key, model} · 원문은 돌려주지 않는다(끝 4자리만) · 부르는 곳은 core/claude-api 한 곳
ipcMain.handle('claude-key-get', () => {
  const CA = require('./core/claude-api'); const c = CA.cfg();
  return { has: !!c.key, tail: c.key ? c.key.slice(-4) : '', model: c.model, models: Object.entries(CA.MODELS).map(([id, m]) => ({ id, label: m.label })), uses: Object.entries(CA.USES).map(([id, label]) => ({ id, label, model: c.uses[id] || '' })), spent: CA.spent() };
});
ipcMain.handle('claude-key-save', (_e, { key, clear, model, use } = {}) => {
  if (process.env.PM_UI_SMOKE) return { ok: false };   // 🧪 E2E 는 진짜 키 저장소를 안 건드린다
  const SS = require('./tts/secret-store'); const old = SS.get('claude') || {};
  // 🎯 쓰는 곳마다 모델(v0.9.67) — use 가 있으면 그 쓰임만 · model '' = 기본 모델을 따른다
  if (use != null) { const CA = require('./core/claude-api'); if (!CA.USES[use] || (model && !CA.MODELS[model])) return { ok: false }; const uses = { ...(old.uses || {}) }; if (model) uses[use] = model; else delete uses[use]; SS.set('claude', { ...old, uses }); log(`🤖 Claude 모델(${CA.USES[use]}) → ${model || '기본'}`); return { ok: true }; }
  if (model != null) { if (!require('./core/claude-api').MODELS[model]) return { ok: false }; SS.set('claude', { ...old, model }); log(`🤖 Claude 모델 → ${model}`); return { ok: true }; }
  if (clear) { delete old.key; SS.set('claude', old); log('🔑 claude 키 지움'); return { ok: true }; }
  const v = String(key || '').trim(); if (!v) return { ok: false };
  SS.set('claude', { ...old, key: v }); log(`🔑 claude 키 저장(…${v.slice(-4)})`); return { ok: true };
});
// 💬 프로그램에 묻기(v0.9.77) — 오늘 로그 끝 + 큐 요약을 Sonnet 에 붙여 답을 받는다. 읽기 전용(아무것도 바꾸지 않음) · 글 가공은 core/app-helper 한 곳
ipcMain.handle('app-ask', async (_e, { question, history } = {}) => {
  const CA = require('./core/claude-api'), AH = require('./core/app-helper');
  const q = String(question || '').trim();
  if (!q) return { ok: false, error: '질문을 적어 주세요' };
  let logText = ''; try { logText = await fs.promises.readFile(path.join(LOG_DIR, `${_kstDayStr()}.log`), 'utf8'); } catch (_) {}
  const P = AH.buildPrompt({ question: q, logText, queue: queueDTO(), version: _diskVersion(), history, now: `${_kstDayStr()} ${_kstClock()}` });
  const c = CA.cfg();
  const r = await CA.ask({ use: 'helper', model: c.uses.helper || AH.HELPER_MODEL, system: P.system, text: P.text, maxTokens: 1500, timeoutMs: 90000, log, label: '프로그램에 묻기' });
  return r.ok ? { ok: true, text: r.text.trim(), costUsd: r.costUsd } : { ok: false, error: r.error, noKey: !!r.noKey };
});
ipcMain.handle('claude-open-key', () => { openLink('https://platform.claude.com/settings/keys'); return true; });

// ── 🔍 그림 검수(Claude 가 그림을 직접 본다 · v0.7.94) ─────────────────────────────────
//   기계 판정(검정·노이즈·색깨짐 — sweepBadVisuals)이 못 보는 것: 글자·워터마크 · 손가락·얼굴 뭉개짐 · 노출 · 시대·옷차림 불일치 · 장면 무관.
//   🔒 보고만 한다 — 다시 그릴지는 로이가 고른다(claude-vision-mark = imageStale 표시 → 다음 이미지 생성에서 새로) · 사람이 첨부한 그림은 표시하지 않는다.
const VISION_SYSTEM = '너는 유튜브 영상에 들어갈 AI 생성 그림의 검수자다. 그림을 보고 **확실한 문제만** 찾는다: '
  + '① 그림 안의 글자·워터마크·뜻 없는 문자 ② 신체 이상(손가락·팔다리 개수, 뭉개진 얼굴, 합쳐진 몸) ③ 노출·선정성(가슴·몸통 노출 포함) '
  + '④ 시대·장소·옷차림이 대본·프롬프트와 분명히 다름 ⑤ 그림이 대본 장면과 전혀 무관. 화풍·구도 취향은 문제가 아니다. '
  + 'JSON 하나로만 답한다: {"ok":true} 또는 {"ok":false,"issues":["짧은 한국어 설명", …]}';
async function _visionJpeg(src) {   // 1280px JPEG 로 줄여 보낸다(토큰·5MB 한도) — 비동기(메인 프로세스 동기 자식 프로세스 금지)
  const out = path.join(os.tmpdir(), `priming-vision-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`);
  const FF = require('./core/media-utils').getFfmpegPath();
  await new Promise((res, rej) => require('child_process').execFile(FF, ['-y', '-v', 'error', '-i', src, '-vf', "scale='min(1280,iw)':-2", '-frames:v', '1', '-q:v', '4', out], { windowsHide: true, timeout: 60000 }, (e) => (e ? rej(e) : res())));
  return out;
}
ipcMain.handle('claude-vision-check', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const CA = require('./core/claude-api');
  if (!CA.available()) throw new Error('Claude API 키가 없습니다 — ⚙ 설정 → 🔑 API 키에 넣으세요.');
  const pick = Array.isArray(args.groups) && args.groups.length ? new Set(args.groups.map(Number)) : null;
  const items = [];
  for (const pr of S.parsed.projects) for (const g of pr.groups) {
    if (pick && !pick.has(g.num)) continue;
    if (!g.imagePath || !fs.existsSync(g.imagePath)) continue;
    items.push({ pr, g });
  }
  if (!items.length) { log('🔍 그림 검수 — 검사할 그림이 없습니다'); return { dto: P.toDTO(S.parsed), checked: 0, failed: 0, flagged: [] }; }
  resetWorkAbort();
  log(`🔍 그림 검수(Claude) — ${items.length}장${pick ? '(고른 그룹)' : ''} · 한 장 ≈ $0.01 안팎(추정)`);
  const flagged = []; let checked = 0, failed = 0, next = 0;
  const worker = async () => {
    while (next < items.length && !S.abort) {
      const { pr, g } = items[next++];
      let jpg = null;
      try {
        jpg = await _visionJpeg(g.imagePath);
        const scene = pr.getSentencesOfGroup(g).map((x) => String(x.text || '').trim()).filter(Boolean).join(' ').slice(0, 1500);
        const r = await CA.ask({ use: 'vision', system: VISION_SYSTEM, maxTokens: 4000, timeoutMs: 180000,
          content: [CA.imageBlock(jpg), { type: 'text', text: `대본(이 그림이 보여 줄 장면): ${scene}\n이미지 프롬프트: ${String(g.imagePrompt || '').slice(0, 1500)}` }] });
        if (!r.ok) { failed++; log(`   ⚠ G${g.num} 검수 실패 — ${r.error}`); if (/키가|충전금/.test(r.error)) S.abort = true; continue; }
        const j = CA.parseJson(r.text) || {};
        checked++;
        if (j.ok === false && Array.isArray(j.issues) && j.issues.length) {
          const att = _userAttached(g, 'image');
          flagged.push({ num: g.num, issues: j.issues.map(String).slice(0, 5), attached: att });
          log(`   ❗ G${g.num}${att ? '(첨부 그림)' : ''} — ${j.issues.join(' · ')}`);
        }
      } catch (e) { failed++; log(`   ⚠ G${g.num} 검수 실패 — ${e.message}`); }
      finally { if (jpg) fs.promises.unlink(jpg).catch(() => {}); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker));
  flagged.sort((a, b) => a.num - b.num);
  log(`🔍 그림 검수 끝 — ${checked}장 확인 · 문제 ${flagged.length}장${failed ? ` · 실패 ${failed}장` : ''}${S.abort ? ' (중단됨)' : ''} (이번 실행 Claude 누적 ≈ $${CA.spent().toFixed(3)})`);
  return { dto: P.toDTO(S.parsed), checked, failed, flagged };
});
// ── 🤖 한 그룹의 프롬프트 재생성(v0.7.95 · 프롬프트 수정 창의 「🤖 프롬프트 재생성」) ─────────────────────
//   클립을 나눠 프롬프트가 비었거나, 같은 장면을 다른 구도·다른 영상으로 다시 만들고 싶을 때. **그룹을 바꾸지 않고 글만 돌려준다**
//   (창의 칸에 채워지고, 로이가 「이미지 생성/비디오 생성/저장만」을 눌러야 저장 — 되돌리기 필요 없음).
//   근거 = 그 그룹 대본 + 앞 2·뒤 1 그룹(인물·시대 일관성) + 지금 칸의 글(저장 전 고친 것 포함) + 로이의 요청(선택).
ipcMain.handle('claude-regen-prompt', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const CA = require('./core/claude-api');
  if (!CA.available()) return { ok: false, error: 'Claude API 키가 없습니다 — ⚙ 설정 → 🔑 API 키에 넣으세요.' };
  const kind = args.kind === 'video' ? 'video' : 'image';
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  if (!g) return { ok: false, error: '그룹을 찾지 못했습니다' };
  const hint = String(args.hint || '').trim().slice(0, 300);
  const curImage = String(args.image != null ? args.image : (g.imagePrompt || '')).trim();
  const curVideo = String(args.video != null ? args.video : (g.videoPrompt || '')).trim();
  const flat = (x) => String(x || '').replace(/\s+/g, ' ').trim();
  const sentOf = (gg) => flat(pr.getSentencesOfGroup(gg).map((x) => x.text).join(' ')).slice(0, 400);
  const at = pr.groups.indexOf(g);
  const near = [];
  for (const gg of [pr.groups[at - 2], pr.groups[at - 1], pr.groups[at + 1]]) {
    if (!gg) continue;
    near.push(`- G${gg.num} ${gg.num < g.num ? '(앞)' : '(뒤)'} 대본: ${sentOf(gg)}${gg.imagePrompt ? `\n  그 그림 프롬프트: ${flat(gg.imagePrompt).slice(0, 500)}` : ''}`);
  }
  const extra = ['## 이번 요청 안내(이 줄들은 `## [편-그룹]` 머리가 아니다)'];
  if (near.length) extra.push('인물·시대·화면 톤을 맞추기 위한 **주변 장면**(그대로 베끼지 말고 일관성만 참고):', ...near);
  if (hint) extra.push(`**로이의 요청**: ${hint}`);
  else if (kind === 'image' && curImage) extra.push('**지금 프롬프트와 다른 구도·시점·장면 연출**로 새로 쓰세요(같은 인물·시대·옷차림은 유지).');
  else if (kind === 'video' && curVideo) extra.push('**지금 영상 프롬프트와 다른 카메라워크·움직임**으로 새로 쓰세요.');
  const PromptIO = require('./core/prompt-io');
  const keys = new Set([`${pr.shortsNum}-${g.num}`]);
  // 근거 글은 창의 칸(저장 전 고친 것 포함) — 실제 그룹은 건드리지 않는다
  const view = { shortsNum: pr.shortsNum, aspect: pr.aspect, groups: [{ ...g, imagePrompt: curImage, videoPrompt: curVideo }], getSentencesOfGroup: () => pr.getSentencesOfGroup(g) };
  const req = PromptIO.buildPromptRequestText([view], { styleName: String(args.styleName || ''), only: kind, onlyKeys: keys, extra });
  const r = await CA.ask({ use: 'prompt', text: req, maxTokens: 4000, timeoutMs: 180000, log, label: `G${g.num} ${kind === 'video' ? '영상' : '이미지'} 프롬프트 재생성` });
  if (!r.ok) return { ok: false, error: r.error };
  const tmp = { num: g.num };   // 파서가 쓸 빈 그룹 — 진짜 그룹은 그대로(안전 치환까지 파서가 한다)
  PromptIO.applyPromptsToProjects([{ shortsNum: pr.shortsNum, groups: [tmp] }], r.text, { only: kind });
  const text = kind === 'video' ? tmp.videoPrompt : tmp.imagePrompt;
  if (!text) return { ok: false, error: 'Claude 답에서 프롬프트를 찾지 못했습니다' };
  return { ok: true, text, kind };
});
// 검수에서 고른 그룹 → 다음 이미지 생성 때 새로 그린다(imageStale · 그림 파일은 지우지 않는다 · 첨부 그림은 건너뜀)
ipcMain.handle('claude-vision-mark', (_e, args = {}) => {
  if (!S.parsed) return null;
  const want = new Set((args.groups || []).map(Number)); let n = 0;
  undoPush('🔍 검수 — 다시 그리기 표시');
  for (const pr of S.parsed.projects) for (const g of pr.groups) {
    if (!want.has(g.num) || _userAttached(g, 'image')) continue;
    g.imageStale = true; n++;
  }
  log(`🔍 ${n}개 그룹을 「다시 그리기」로 표시 — 🖼 이미지 생성(또는 ⚡ 만들기) 때 새로 그립니다 (Ctrl+Z 되돌리기)`);
  scheduleAutoSave(); pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// ── 🎨 보이스디자인 설명 만들기(v0.7.94) — 한국어로 적은 바람 → Qwen3 보이스디자인이 잘 따르는 영어 설명 한 줄 ──
ipcMain.handle('claude-voice-instruct', async (_e, args = {}) => {
  const wish = String(args.wish || '').trim();
  if (!wish) return { ok: false, error: '원하는 목소리를 한국어로 적어 주세요' };
  const lang = args.lang === 'Japanese' ? '일본어' : '한국어';
  const r = await require('./core/claude-api').ask({ use: 'voice', label: '보이스디자인 설명', log, maxTokens: 4000, timeoutMs: 120000,
    system: '너는 Qwen3-TTS VoiceDesign 의 목소리 설명(instruct)을 쓰는 사람이다. 사용자의 한국어 바람을 **영어 설명 한 줄**로 바꾼다. '
      + '성별, 나이대, 음높이, 음색(따뜻함·허스키 등), 말 속도, 감정·분위기, 말투·용도(내레이션·이야기 등)를 쉼표로 이어 40단어 이내로 쓴다. '
      + '사람 이름·실존 인물 흉내는 넣지 않는다. 설명 한 줄만 답한다(따옴표·머리말 없이).',
    text: `이 목소리는 ${lang}로 읽는다.\n바람: ${wish}${args.current ? `\n지금 설명(참고): ${String(args.current).slice(0, 400)}` : ''}` });
  if (!r.ok) return { ok: false, error: r.error };
  const instruct = (r.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || '').replace(/^["'`]+|["'`]+$/g, '').trim();
  return instruct ? { ok: true, instruct } : { ok: false, error: 'Claude 답이 비었습니다' };
});

// ── 📖 출판 — 키워드·한줄 소개·책 소개 초안 / 교정 제안 보고서(v0.7.94 · 원고는 고치지 않는다) ──
function _bookTexts() { return bookFilePaths().map((p) => ({ path: p, text: fs.readFileSync(p, 'utf8') })); }
ipcMain.handle('book-claude-blurb', async () => {
  if (!S.parsed || S.parsed.kind !== 'book') throw new Error('출판 원고를 먼저 여세요.');
  const CA = require('./core/claude-api');
  const all = _bookTexts().map((f) => f.text).join('\n\n');
  const heads = all.split(/\r?\n/).filter((l) => /^#{1,3}\s/.test(l)).slice(0, 200).join('\n');
  const r = await CA.ask({ use: 'book', label: '책 소개', log, maxTokens: 8000, timeoutMs: 300000,
    system: '너는 한국 출판사의 편집자다. 원고를 읽고 부크크 등록에 쓸 글을 쓴다. 과장·원고에 없는 사실 금지. JSON 하나로만 답한다: '
      + '{"keywords":["검색 키워드 5~8개"],"tagline":"한줄 소개(40자 안팎)","intro":"책 소개(600~900자, 문단 2~4개)"}',
    text: `[목차·제목줄]\n${heads}\n\n[원고 앞부분]\n${all.slice(0, 40000)}` });
  if (!r.ok) return { ok: false, error: r.error };
  const j = CA.parseJson(r.text);
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ok: false, error: 'Claude 답을 읽지 못했습니다' };
  return { ok: true, keywords: (Array.isArray(j.keywords) ? j.keywords : []).map(String).join(', '), tagline: String(j.tagline || ''), intro: String(j.intro || '') };
});
const PROOF_CHUNK = 6000;
ipcMain.handle('book-claude-proofread', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') throw new Error('출판 원고를 먼저 여세요.');
  const CA = require('./core/claude-api'); const SC = require('./core/spell-check');
  // 문단 경계(빈 줄)로 PROOF_CHUNK 자 안팎씩 — 줄 번호를 기억해 보고서에 「몇째 줄」을 적는다
  const chunks = [];
  for (const f of _bookTexts()) {
    const lines = f.text.replace(/\r\n/g, '\n').split('\n'); let buf = [], start = 0, len = 0;
    const flush = () => { if (buf.join('').trim()) chunks.push({ file: f.path, start, lines: buf }); buf = []; len = 0; };
    lines.forEach((l, i) => { if (!buf.length) start = i; buf.push(l); len += l.length + 1; if (len >= PROOF_CHUNK && !l.trim()) flush(); });
    flush();
  }
  const chars = chunks.reduce((k, c) => k + c.lines.join('\n').length, 0);
  const m = CA.MODELS[CA.cfg().model] || CA.MODELS[CA.DEFAULT_MODEL];
  const est = (chars * 1.2 * m.in + chars * 0.5 * m.out) / 1e6;   // 거친 추정(생각 토큰 포함) — 확인창용
  if (args.dry) return { ok: true, chars, chunks: chunks.length, estUsd: est, model: CA.cfg().model };
  if (!CA.available()) return { ok: false, error: 'Claude API 키가 없습니다 — ⚙ 설정 → 🔑 API 키에 넣으세요.' };
  S.abort = false;
  log(`📖 교정 제안(Claude) — ${chunks.length}묶음 · ${chars.toLocaleString()}자 · 추정 ≈ $${est.toFixed(2)}`);
  const found = []; let next = 0, failed = 0, done = 0;
  const worker = async () => {
    while (next < chunks.length && !S.abort) {
      const c = chunks[next++]; const body = c.lines.join('\n');
      const r = await CA.ask({ use: 'book', system: SC.SYSTEM, text: body, maxTokens: 8000, timeoutMs: 300000 });
      done++;
      if (!r.ok) { failed++; log(`   ⚠ 교정 ${done}/${chunks.length} 실패 — ${r.error}`); if (/키가|충전금/.test(r.error)) S.abort = true; continue; }
      for (const it of SC.parseItems(r.text, body) || []) {
        const li = c.lines.findIndex((l) => l.includes(it['틀림']));
        found.push({ file: c.file, line: c.start + (li < 0 ? 0 : li) + 1, ctx: li < 0 ? '' : c.lines[li].trim().slice(0, 120), ...it });
      }
      if (done % 5 === 0) log(`   … 교정 ${done}/${chunks.length} · 제안 ${found.length}건`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, chunks.length) }, worker));
  found.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));
  const name = path.basename(S.scriptPath || 'book.md').replace(/\.md$/i, '');
  const out = path.join(S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset, S.scriptPath), `${name}_교정제안.md`);
  const kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const L = [`# 교정 제안 — ${name}`, '', `> Claude(${CA.cfg().model}) · ${kst} KST · 제안만입니다 — 원고는 고치지 않았습니다.`,
    `> ${chunks.length}묶음 중 ${done - failed}묶음 확인${failed ? ` · 실패 ${failed}` : ''}${S.abort ? ' · 중단됨' : ''} · 제안 ${found.length}건`, ''];
  let cur = null;
  for (const f of found) {
    if (f.file !== cur) { cur = f.file; L.push('', `## ${path.basename(f.file)}`, ''); }
    L.push(`- ${f.line}줄: **${f['틀림']}** → **${f['바름']}**${f.ctx ? ` — 「${f.ctx}」` : ''}`);
  }
  if (!found.length) L.push('확실한 맞춤법 오류를 찾지 못했습니다.');
  await P.retryFs(() => fs.mkdirSync(path.dirname(out), { recursive: true }), '교정 보고서 폴더', log);
  await P.retryFs(() => fs.writeFileSync(out, L.join('\n') + '\n', 'utf8'), '교정 보고서 쓰기', log);
  log(`📖 교정 제안 ${found.length}건 → ${out}`);
  return { ok: true, count: found.length, path: out, failed };
});
ipcMain.handle('stock-open-url', (_e, u) => {   // 작가·원본 페이지 — 두 사이트 주소만 연다
  try { const x = new URL(String(u || '')); if (x.protocol === 'https:' && /(^|\.)(pexels\.com|pixabay\.com)$/.test(x.hostname)) { openLink(x.href); return true; } } catch {}
  return false;
});
ipcMain.handle('stock-search', async (_e, args = {}) => {
  const FS = require('./core/free-stock');
  const r = await FS.search(args, _stockKeys());
  log(`🔎 스톡 검색 「${String(args.q || '').slice(0, 40)}」 ${args.kind === 'video' ? '영상' : '사진'} p${args.page || 1} — ${r.items.length}개${r.errors.length ? ' · ⚠ ' + r.errors.join(' / ') : ''}`);
  return r;
});
// 그룹 기본 질의(이미지 프롬프트 첫 마디) — 화면이 대화상자를 열 때
ipcMain.handle('stock-default-query', (_e, { shortsNum, groupNum } = {}) => {
  const pr = S.parsed && S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  return g ? { q: require('./core/free-stock').defaultQuery(g.imagePrompt, g.phase), prompt: g.imagePrompt || '' } : { q: '', prompt: '' };
});
// 고른 스톡을 받아 그룹 그림/영상으로 — 파일은 <출력>/_stock/ (media-N 밖 · 번호 이름 아님 → 그룹 파일과 섞이지 않는다)
//   사진은 프로젝트 비율로 가운데 잘라 1920 폭 JPG 로(레터박스 방지) · 「사람이 고른 자산」 표시 · 출처는 <출력>/스톡_출처.txt
async function _downloadTo(url, dest) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 180000);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error('받기 실패 ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1024) throw new Error('받은 파일이 비어 있습니다');
    const tmp = dest + '.part';
    await fs.promises.writeFile(tmp, buf); await fs.promises.rename(tmp, dest);
  } finally { clearTimeout(t); }
}
// 🔎 고른 스톡을 받아(사진은 화면 비율로 가운데 자르기) 파일 경로를 돌려준다 — stock-attach(그룹에 넣기)·stock-fetch(✂ 클립 추가 창)가 같이 쓴다
async function _stockFetch(pr, it) {
  const FS = require('./core/free-stock');
  const dir = path.join(S.outRoot, '_stock');
  await P.retryFs(() => fs.mkdirSync(dir, { recursive: true }), '스톡 폴더');
  const raw = path.join(dir, FS.fileNameFor(it));
  if (!fs.existsSync(raw) || fs.statSync(raw).size < 1024) { log(`🔎 스톡 받는 중… ${it.src} ${it.kind} ${it.id}`); await _downloadTo(it.dl, raw); }
  let fp = raw;
  if (it.kind === 'photo') {   // 비율 맞춤(가운데 자르기) — ffmpeg 필터에 경로를 넣지 않는다(-i/출력 인자만)
    const a = pr.aspect === '9:16' ? [1080, 1920] : pr.aspect === '1:1' ? [1080, 1080] : [1920, 1080];
    const out = raw.replace(/\.(jpg|png)$/i, `_${a[0]}x${a[1]}.jpg`);
    if (!fs.existsSync(out)) {
      const r = await new Promise((resolve) => {
        const ff = require('./core/media-utils').getFfmpegPath() || 'ffmpeg';
        const ch = require('child_process').spawn(ff, ['-y', '-i', raw, '-vf', `scale=${a[0]}:${a[1]}:force_original_aspect_ratio=increase,crop=${a[0]}:${a[1]}`, '-q:v', '2', out], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
        let err = ''; ch.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
        ch.on('error', (e) => resolve(e.message)); ch.on('close', (code) => resolve(code === 0 ? null : err.split('\n').slice(-3).join(' ')));
      });
      if (r) log(`⚠ 스톡 사진 비율 맞춤 실패 — 원본을 씁니다: ${r}`);
    }
    if (fs.existsSync(out)) fp = out;
  }
  return fp;
}
ipcMain.handle('stock-attach', async (_e, { shortsNum, groupNum, item } = {}) => {
  if (!S.parsed || !S.outRoot) throw new Error('대본을 먼저 여세요.');
  const it = item || {};
  if (!/^https:\/\//.test(String(it.dl || '')) || !STOCK_IDS.includes(it.src)) throw new Error('받을 주소가 이상합니다');
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) throw new Error('그룹을 찾지 못했습니다');
  const fp = await _stockFetch(pr, it);
  const FS = require('./core/free-stock');
  undoPush('스톡 첨부');
  _softenCoverOf(pr, g);
  if (it.kind === 'video') { g.videoPath = fp; g.videoStatus = 'done'; g.videoCleared = false; g._userVideo = _visKey(fp); _dropVtrim(g); }
  else { g.imagePath = fp; g.imageStatus = 'done'; g.imageCleared = false; g._userImage = _visKey(fp); }
  try {   // 출처 기록(같은 줄은 한 번만)
    const cf = path.join(S.outRoot, '스톡_출처.txt'); const line = FS.creditLine(it, `G${groupNum}`);
    const cur = fs.existsSync(cf) ? fs.readFileSync(cf, 'utf8') : '';
    if (!cur.includes(line)) fs.appendFileSync(cf, (cur ? '' : '무료 스톡 출처 — 상업적 이용 가능 · 출처 표기 권장(설명란에 옮겨 적기)\n') + line + '\n', 'utf8');
  } catch (e) { log('⚠ 스톡 출처 기록 실패: ' + e.message); }
  log(`🔎 스톡 첨부 ${pr.title} G${groupNum}: ${it.src === 'pexels' ? 'Pexels' : 'Pixabay'} ${it.kind === 'video' ? '영상' : '사진'} · ${it.author || ''} → ${path.basename(fp)}`);
  try { syncSnapshotNow(); } catch {}
  return P.toDTO(S.parsed);
});

// 🔎 스톡 받기만(v1.0.63 · ＋ 클립 추가 ▸ 이미지·비디오 클립 창의 「무료 이미지·비디오」) — 받은 파일 경로를 돌려준다(넣기는 add-media-clip 이 file 로)
ipcMain.handle('stock-fetch', async (_e, { shortsNum, item } = {}) => {
  if (!S.parsed || !S.outRoot) throw new Error('대본을 먼저 여세요.');
  const it = item || {};
  if (!/^https:\/\//.test(String(it.dl || '')) || !STOCK_IDS.includes(it.src)) throw new Error('받을 주소가 이상합니다');
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum) || S.parsed.projects[0];
  const fp = await _stockFetch(pr, it);
  try {
    const cf = path.join(S.outRoot, '스톡_출처.txt'); const line = require('./core/free-stock').creditLine(it, '클립 추가');
    const cur = fs.existsSync(cf) ? fs.readFileSync(cf, 'utf8') : '';
    if (!cur.includes(line)) fs.appendFileSync(cf, (cur ? '' : '무료 스톡 출처 — 상업적 이용 가능 · 출처 표기 권장(설명란에 옮겨 적기)\n') + line + '\n', 'utf8');
  } catch (e) { log('⚠ 스톡 출처 기록 실패: ' + e.message); }
  return { ok: true, path: fp, kind: it.kind === 'video' ? 'video' : 'image' };
});
// 그룹 첨부 자산 삭제 (이미지/비디오 비우기)
ipcMain.handle('clear-asset', (_e, args = {}) => {
  if (!S.parsed) return null;
  const { shortsNum, groupNum } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (g) {
    undoPush(g.videoPath ? '영상 삭제' : '그림 삭제');
    // 단계별 삭제: 영상이 있으면 영상만 지워 이미지가 다시 보이게, 영상이 없으면 이미지를 지워 빈칸으로.
    if (g.videoPath) {
      g.videoPath = null; g.videoStatus = 'idle'; g.videoSourceImage = null;
      g.videoCleared = true; // 파일은 폴더에 남는다 — 만들기의 자동 다시 연결이 되살리지 않게
      log(`영상 삭제: ${pr.title} G${groupNum} (이미지 유지)`);
    } else {
      g.imagePath = null; g.imageStatus = 'idle';
      g.imageCleared = true; // 만들기 때 캐시로 되살아나지 않게 — 새로 생성하도록 표시
      try { if (g._imgCacheKey) { require('./core/media-cache').del(g._imgCacheKey); g._imgCacheKey = null; } } catch {} // 캐시 파일도 실제 삭제
      log(`이미지 삭제: ${pr.title} G${groupNum}`);
    }
  }
  return P.toDTO(S.parsed);
});

// 채널(프리셋) 편집
// 윈도우에 설정된 「다운로드」 폴더 — 채널의 다운로드 폴더 기본값 (로이 2026-09-16).
//   🔑 홈+'Downloads' 로 조립하지 않는다. 사용자가 다운로드 폴더를 다른 드라이브로 옮겼을 수 있고,
//     app.getPath('downloads') 는 그 OS 설정(셸 폴더)을 그대로 돌려준다.
function defaultDownloadDir() {
  try { const d = app.getPath('downloads'); return d && fs.existsSync(d) ? d : ''; } catch (_) { return ''; }
}
// 📁 모든 채널 공통 폴더(로이 2026-10-14 — 채널편집 「대본 PDF」·「URL 받기」를 ⚙ 설정 → 📁 폴더로 옮김).
//   채널 값(outReader·downloadFolder)은 더 이상 읽지 않는다(파일에는 남아 있다). 비우면 윈도우 「다운로드」 폴더.
const APP_FOLDERS_FILE = () => path.join(os.homedir(), '.priming-maker', 'app-folders.json');
function loadAppFolders() {
  try { const j = JSON.parse(fs.readFileSync(APP_FOLDERS_FILE(), 'utf8')); return { reader: String(j.reader || ''), download: String(j.download || ''), thumbs: String(j.thumbs || ''), media: String(j.media || ''), sfx: String(j.sfx || '') }; }
  catch (_) { return { reader: '', download: '', thumbs: '', media: '', sfx: '' }; }
}
function appFolder(kind) { return String(loadAppFolders()[kind] || '').trim() || defaultDownloadDir(); }
// 🖼 썸네일 폴더(v0.9.24 · 로이 2026-10-15) — 패키징이 만든 썸네일 3안(`<폴더>\<채널>\[약칭_MMDD] 썸네일_A.png`)을 로그 상자 🖼 탭에 보인다.
// 사용자 PC별로 지정한 폴더만 사용합니다.
function thumbRoot(defOnly = false) {
  return defOnly ? '' : String(loadAppFolders().thumbs || '').trim();
}
// 🗂 내 미디어 보관함 · 🔊 효과음 패널(Lab · 남은 기능 ③④) — ⚙ 설정 → 📁 폴더 의 「내 미디어」「효과음」 폴더를 훑어 키워드로 찾는다(읽기만 · core/media-lib).
//   args = { lib:'media'|'sfx', query?, offset?, limit?, refresh? } → { ok, root, total, shown, items:[{path,name,rel,kind,size}], truncated } | { ok:false, error, unset? }
//   찾은 파일을 넣는 것은 화면이 기존 overlay-op add 로(이 IPC 는 넣지 않는다) · 훑은 결과는 15초 기억(글자를 칠 때마다 폴더를 다시 읽지 않게)
const _libCache = new Map();
ipcMain.handle('lib-search', (_e, args = {}) => {
  const ML = require('./core/media-lib');
  const lib = args.lib === 'sfx' ? 'sfx' : 'media';
  const root = String(loadAppFolders()[lib] || '').trim();
  if (!root) return { ok: false, unset: true, error: lib === 'sfx' ? '효과음 폴더가 정해져 있지 않습니다 — ⚙ 설정 → 📁 폴더 → 「효과음」' : '내 미디어 폴더가 정해져 있지 않습니다 — ⚙ 설정 → 📁 폴더 → 「내 미디어」' };
  const key = lib + '|' + root; const now = Date.now(); let hit = _libCache.get(key);
  if (!hit || args.refresh || now - hit.t > 15000) { hit = { t: now, res: ML.scan(root, lib) }; _libCache.set(key, hit); }
  if (hit.res.error) return { ok: false, error: hit.res.error, root };
  const all = ML.filter(hit.res.items, args.query);
  const items = ML.page(all, Number(args.offset) || 0, Math.min(500, Number(args.limit) || 120));
  return { ok: true, root, total: all.length, all: hit.res.items.length, shown: items.length, items, truncated: !!hit.res.truncated };
});
ipcMain.handle('get-app-folders', () => ({ ...loadAppFolders(), def: defaultDownloadDir(), thumbsDef: thumbRoot(true) }));
ipcMain.handle('save-app-folders', (_e, patch = {}) => {
  const cur = loadAppFolders();
  for (const k of ['reader', 'download', 'thumbs', 'media', 'sfx']) if (typeof patch[k] === 'string') cur[k] = patch[k].trim();
  fs.mkdirSync(path.dirname(APP_FOLDERS_FILE()), { recursive: true });
  fs.writeFileSync(APP_FOLDERS_FILE(), JSON.stringify(cur, null, 2), 'utf8');
  log(`📁 공통 폴더 저장 — 대본 PDF: ${cur.reader || '(다운로드)'} · URL 받기: ${cur.download || '(다운로드)'} · 썸네일: ${cur.thumbs || thumbRoot(true) || '(없음)'}`);
  return { ...cur, def: defaultDownloadDir(), thumbsDef: thumbRoot(true) };
});
// 🖼 로그 상자 🖼 탭 — 지금 보는 대본의 썸네일(최대 4장 · 읽기만)
ipcMain.handle('list-thumbs', async () => {
  const TF = require('./core/thumb-find');
  const sp = S.scriptPath;
  const key = TF.thumbKey(sp);
  const root = thumbRoot();
  if (!root || !fs.existsSync(root)) return { ok: false, key, msg: '썸네일 폴더가 없습니다 — ⚙ 설정 → 📁 폴더에서 고르세요' };
  let files = key ? await TF.findThumbs(root, key, 3) : [];
  if (!files.length) files = await TF.findThumbs(root, '', 3, true);
  return { ok: true, key, root, files, msg: files.length ? '' : '선택한 폴더에 이미지가 없습니다 (PNG · JPG · WebP)' };
});
// 👤 캐릭터셋 보기(2.0 덧붙임4 ㊺ · v1.0.25) — 로그 상자 👤 탭 + ① 칸 아래 얼굴 띠. **읽기만**(core/char-sheets) · 관리자만
ipcMain.handle('list-char-sheets', async () => {
  if (!feat('charSheets')) return { ok: false, cards: [], byGroup: {}, msg: '' };
  const sp = S.scriptPath;
  if (!sp || !S.parsed) return { ok: false, cards: [], byGroup: {}, msg: '대본을 열면 인물 시트가 보입니다' };
  let md = '';
  try { md = await fs.promises.readFile(sp, 'utf8'); } catch (_) {}
  try { return require('./core/char-sheets').listCharSheets({ outRoot: S.outRoot, mdText: md, projects: S.parsed.projects }); }
  catch (e) { return { ok: false, cards: [], byGroup: {}, msg: '인물 시트 읽기 실패: ' + e.message }; }
});
// 🖼 썸네일 편집기(v0.9.102 · 로이 2026-10-23 · 설계 docs/썸네일-편집기-설계.md) — 읽기: 바탕·패키징 문구·사이드카 / 쓰기: 완성본 폴더(기존 파일은 _캔바원본\\ 으로 보존)뿐
let _thumbEditOk = new Set();   // 이번에 편집기가 열어 준 그림 경로(렌더러가 임의 파일을 읽지 못하게)
ipcMain.handle('thumb-edit-open', async () => {
  const TE = require('./core/thumb-edit'), PK = require('./core/yt-packaging');
  const sp = S.scriptPath, key = TE.keyOf(sp), root = thumbRoot();
  if (!sp || !key) return { ok: false, msg: '대본 이름 앞에 [약칭_MMDD] 가 있어야 썸네일을 찾을 수 있습니다' };
  if (!root || !fs.existsSync(root)) return { ok: false, msg: '썸네일 폴더가 없습니다 — ⚙ 설정 → 📁 폴더에서 고르세요' };
  const fin = TE.findFinalAssets(root, key);
  if (!fin.dir) return { ok: false, msg: `「${key}」 썸네일 완성본을 찾지 못했습니다(저장할 폴더를 알 수 없어 편집기를 열지 않습니다)` };
  let pack = {};
  const pf = PK.findPackagingFile(sp);
  if (pf) { try { pack = TE.parseThumbText(await fs.promises.readFile(pf, 'utf8')); } catch (_) {} }
  const codex = TE.findCodexBases(path.dirname(root), key);
  const side = fin.sidecar ? TE.readSidecar(fin.sidecar) : null;
  _thumbEditOk = new Set();
  const ans = {};
  for (const a of TE.AN) {
    const final = fin.finals[a] || null;
    const bg = fin.bgs[a] || codex[a] || null, bgKind = fin.bgs[a] ? 'canva' : codex[a] ? 'codex' : null;
    if (final) _thumbEditOk.add(final);
    if (bg) _thumbEditOk.add(bg);
    const e = side && side.안 && side.안[a];
    ans[a] = { final, finalName: final ? path.basename(final) : `${key} 썸네일_${a}.png`, bg, bgKind, packLines: pack[a] || [], lines: e ? TE.linesFromSidecar(e) : (pack[a] || []), size: e ? TE.sizeFromSidecar(e.크기, side.캔버스) : 0, cell: e ? TE.normCell(e.자리) : '', edited: !!(e && e.로이수정), fromSidecar: !!e, font: e && e.편집기글꼴 ? String(e.편집기글꼴) : '', bold: e && e.편집기굵기 != null ? Number(e.편집기굵기) : null };
  }
  log(`🖼 썸네일 편집기 열기 — ${key} · 완성본 폴더 ${path.basename(fin.dir)}${pf ? '' : ' · ⚠ 패키징 파일 없음(문구를 직접 적으세요)'}`);
  return { ok: true, key, dir: fin.dir, packaging: !!pf, an: ans };
});
// 편집기가 쓸 그림 한 장(data URL — media:// 는 캔버스를 오염시켜 내보낼 수 없다) · 열어 준 경로만
ipcMain.handle('thumb-edit-image', async (_e, p) => {
  if (!_thumbEditOk.has(p)) return null;
  try { const buf = await fs.promises.readFile(p); const ext = path.extname(p).slice(1).toLowerCase(); return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,` + buf.toString('base64'); } catch (_) { return null; }
});
ipcMain.handle('thumb-edit-save', async (_e, a = {}) => {
  const TE = require('./core/thumb-edit'), { writeTextAtomicSync } = require('./core/atomic-write');
  const root = thumbRoot(), key = TE.keyOf(S.scriptPath);
  if (!root || !key || !TE.AN.includes(a.an)) throw new Error('썸네일 위치를 알 수 없습니다');
  const fin = TE.findFinalAssets(root, key);
  if (!fin.dir) throw new Error('완성본 폴더를 찾지 못했습니다');
  const fileName = fin.finals[a.an] ? path.basename(fin.finals[a.an]) : `${key} 썸네일_${a.an}.png`;
  const buf = Buffer.from(a.png);
  const r = TE.saveFinal(fin.dir, fileName, buf);
  const scFile = TE.sidecarPath(fin.dir, key);
  const cur = TE.readSidecar(scFile) || { 편: key.replace(/^\[|\]$/g, ''), 캔버스: TE.W, 안: {} };
  cur.안 = cur.안 || {};
  // 사이드카가 1920 기준(다산)이었다면 이미 1280 기준으로 바뀐 값을 쓰므로 캔버스도 1280 으로 맞춘다 — 다른 안의 크기도 같은 기준으로 환산해 둔다
  const oldCanvas = Number(cur.캔버스) > 0 ? Number(cur.캔버스) : TE.W;
  if (oldCanvas !== TE.W) for (const k of Object.keys(cur.안)) if (k !== a.an && cur.안[k] && cur.안[k].크기) cur.안[k].크기 = TE.sizeFromSidecar(cur.안[k].크기, oldCanvas);
  cur.캔버스 = TE.W;
  const prevEntry = cur.안[a.an] ? JSON.parse(JSON.stringify(cur.안[a.an])) : null;
  cur.안[a.an] = TE.sidecarEntry({ lines: a.lines, size: a.size, cell: a.cell, font: a.font || '', bold: a.bold, edited: !!a.edited }, cur.안[a.an]);
  // 보존한 이전 파일에 「그 버전 때의 문구 기록」을 딸려 둔다 — 이전 버전으로 되돌릴 때 사이드카도 함께 되돌리려고
  if (r.preserved && prevEntry) { try { fs.writeFileSync(TE.snapshotFile(r.preserved), JSON.stringify({ 캔버스: oldCanvas, 항목: prevEntry }, null, 2), 'utf8'); } catch (_) {} }
  try { writeTextAtomicSync(scFile, JSON.stringify(cur, null, 2)); } catch (e) { log(`⚠ 썸네일 사이드카를 못 썼습니다: ${e.message}`); }
  log(`🖼 썸네일 ${a.an} 저장 — ${fileName} (${(buf.length / 1024).toFixed(0)}KB)${r.preserved ? ' · 이전 파일은 _캔바원본 에 보존' : ''}${a.edited ? ' · 문구 수정(사이드카에 로이수정 표시)' : ''}`);
  return { ok: true, saved: r.saved, preserved: r.preserved, bytes: buf.length };
});
// 🖼 이전 버전(`_캔바원본\\` 보존본) 목록 · 되돌리기 — 되돌릴 때도 지금 완성본은 먼저 보존한다(잃지 않는다)
ipcMain.handle('thumb-edit-versions', async (_e, a = {}) => {
  const TE = require('./core/thumb-edit'), root = thumbRoot(), key = TE.keyOf(S.scriptPath);
  if (!root || !key || !TE.AN.includes(a.an)) return { ok: false, versions: [] };
  const fin = TE.findFinalAssets(root, key);
  if (!fin.dir) return { ok: false, versions: [] };
  const fileName = fin.finals[a.an] ? path.basename(fin.finals[a.an]) : `${key} 썸네일_${a.an}.png`;
  const versions = TE.listVersions(fin.dir, fileName);
  for (const v of versions) _thumbEditOk.add(path.join(fin.dir, TE.VERSION_DIR, v.name));
  return { ok: true, versions: versions.map((v) => ({ ...v, path: path.join(fin.dir, TE.VERSION_DIR, v.name) })) };
});
ipcMain.handle('thumb-edit-restore', async (_e, a = {}) => {
  const TE = require('./core/thumb-edit'), { writeTextAtomicSync } = require('./core/atomic-write');
  const root = thumbRoot(), key = TE.keyOf(S.scriptPath);
  if (!root || !key || !TE.AN.includes(a.an)) throw new Error('썸네일 위치를 알 수 없습니다');
  const fin = TE.findFinalAssets(root, key);
  if (!fin.dir) throw new Error('완성본 폴더를 찾지 못했습니다');
  const fileName = fin.finals[a.an] ? path.basename(fin.finals[a.an]) : `${key} 썸네일_${a.an}.png`;
  const r = TE.restoreVersion(fin.dir, fileName, String(a.name || ''));
  // 사이드카도 그 버전 때로 — 문구 기록이 있으면 그것으로, 없으면 이 안의 항목을 지운다(PNG 와 다른 글이 남지 않게)
  const scFile = TE.sidecarPath(fin.dir, key), cur = TE.readSidecar(scFile);
  if (cur && cur.안 && cur.안[a.an] !== undefined) {
    let snap = null; try { snap = JSON.parse(fs.readFileSync(TE.snapshotFile(r.from), 'utf8')); } catch (_) {}
    if (snap && snap.항목) { const e = snap.항목; if (e.크기 && Number(snap.캔버스) > 0 && Number(snap.캔버스) !== TE.W) e.크기 = TE.sizeFromSidecar(e.크기, snap.캔버스); cur.안[a.an] = e; }
    else delete cur.안[a.an];
    cur.캔버스 = TE.W;
    try { writeTextAtomicSync(scFile, JSON.stringify(cur, null, 2)); } catch (e) { log(`⚠ 썸네일 사이드카를 못 되돌렸습니다: ${e.message}`); }
  }
  log(`🖼 썸네일 ${a.an} 이전 버전으로 되돌림 — ${a.name}${r.preserved ? ' · 되돌리기 전 파일은 _캔바원본 에 보존' : ''}`);
  return { ok: true, restored: r.restored };
});
ipcMain.handle('get-preset-detail', (_e, name) => {
  const all = require('./tts/preset-store').loadAll();
  const p = all.find((x) => x.name === name) || null;
  // 다운로드 폴더를 한 번도 안 정한 채널이면 **윈도우 다운로드 폴더를 기본값으로 보여준다**
  // (채널편집에서 그대로 저장되거나, 사용자가 다른 폴더로 바꾸면 그 값이 저장된다).
  // ✏ 화이트보드 출력도 같은 규칙 — 비어 있으면 다운로드 폴더가 기본값이다(로이 2026-09-16).
  return p ? { ...p, outWhiteboard: p.outWhiteboard || defaultDownloadDir(), outUpload: p.outUpload || defaultDownloadDir() } : null;
});
ipcMain.handle('save-preset', (_e, args = {}) => {
  const store = require('./tts/preset-store');
  const p = store.loadAll().find((x) => x.name === args.name);
  if (!p) throw new Error('프리셋을 찾을 수 없습니다.');
  store.update(p.id, args.patch || {});
  log(`채널 "${args.name}" 설정 저장`);
  exportChannelStyles();
  return store.loadAll().map((x) => ({ name: x.name, engine: x.engine, isDefault: !!x.isDefault, group: x.group || '' }));
});
// 채널 추가 — 현재(또는 지정) 채널 설정을 복사해 새 이름으로 생성.
ipcMain.handle('add-preset', (_e, args = {}) => {
  const store = require('./tts/preset-store');
  const name = String((args && args.name) || '').trim();
  if (!name) throw new Error('채널 이름을 입력하세요.');
  const all = store.loadAll();
  if (all.some((p) => p.name === name)) throw new Error('같은 이름의 채널이 이미 있습니다.');
  const src = all.find((p) => p.name === ((args && args.fromName) || '')) || store.getDefault() || all[0] || {};
  const copy = { ...src };
  delete copy.id; delete copy.isDefault;       // 새 id 부여 + 기본채널 플래그 제거
  copy.name = name;
  store.add(copy);
  log(`채널 "${name}" 추가 (복사 원본: ${src.name || '기본값'})`);
  exportChannelStyles();
  return P.listPresets();
});
// 채널 목록 순서 변경 — 드롭다운에 보이는 순서를 사용자가 정한다. names = 원하는 순서의 채널 이름 배열.
//   preset-store.reorder(idsInOrder) 재사용(목록에 없는 채널은 뒤에 그대로 남음 → 손실 없음).
ipcMain.handle('reorder-presets', (_e, args = {}) => {
  const store = require('./tts/preset-store');
  const names = Array.isArray(args.names) ? args.names : [];
  const all = store.loadAll();
  const ids = names.map((n) => (all.find((p) => p.name === n) || {}).id).filter(Boolean);
  if (!ids.length) return P.listPresets();
  store.reorder(ids);
  log(`채널 순서 변경 (${ids.length}개)`);
  exportChannelStyles();
  return P.listPresets();
});
// 채널 이름 변경 — id 는 유지하고 name 만 교체. 큐 항목이 참조하던 옛 이름도 새 이름으로 옮김.
ipcMain.handle('rename-preset', (_e, args = {}) => {
  const store = require('./tts/preset-store');
  const oldName = String((args && args.oldName) || '').trim();
  const newName = String((args && args.newName) || '').trim();
  if (!newName) throw new Error('새 채널 이름을 입력하세요.');
  const all = store.loadAll();
  const p = all.find((x) => x.name === oldName);
  if (!p) throw new Error('채널을 찾을 수 없습니다.');
  if (newName !== oldName && all.some((x) => x.name === newName)) throw new Error('같은 이름의 채널이 이미 있습니다.');
  store.update(p.id, { name: newName });
  // 현재 세션 큐 항목·활성 프리셋의 채널 이름 참조 갱신(옛 이름 → 새 이름)
  try {
    for (const m of Object.keys(S.modes || {})) {
      for (const it of (S.modes[m].items || [])) {
        if (it.settings && it.settings.presetName === oldName) it.settings.presetName = newName;
      }
    }
    if (S.preset && S.preset.name === oldName) S.preset.name = newName;
  } catch {}
  log(`채널 이름 변경: "${oldName}" → "${newName}"`);
  exportChannelStyles();
  return P.listPresets();
});
// 채널 삭제 — 마지막 1개는 보호.
ipcMain.handle('remove-preset', (_e, args = {}) => {
  const store = require('./tts/preset-store');
  const name = String((args && args.name) || '').trim();
  const all = store.loadAll();
  if (all.length <= 1) throw new Error('마지막 채널은 삭제할 수 없습니다.');
  const p = all.find((x) => x.name === name);
  if (!p) throw new Error('채널을 찾을 수 없습니다.');
  store.remove(p.id);
  log(`채널 "${name}" 삭제`);
  exportChannelStyles();
  return P.listPresets();
});
// 🍌 나노바나나(이미지) 전용 Gemini 키 — secret-store 'gemini-image'(v0.9.32 · Gemini TTS 키 'gemini' 와 분리 · ⚙ 설정 → 🔑 API 키 「🍌 유료 나노바나나」 칸)
ipcMain.handle('get-gemini-key', () => {
  try { const SS = require('./tts/secret-store'); const s = SS.get(SS.IMAGE_ID); return (s && s.key) || ''; } catch { return ''; }
});
ipcMain.handle('set-gemini-key', (_e, key) => {
  try { const SS = require('./tts/secret-store'); SS.set(SS.IMAGE_ID, { key: String(key || '').trim() }); log('🍌 나노바나나(이미지) Gemini 키 저장됨'); return true; }
  catch (e) { log('Gemini 키 저장 실패: ' + e.message); return false; }
});
// 🔊 음성 엔진(헤더 팝업 · v0.6.67~69) — **채널마다** OmniVoice / Gemini / MAI-Voice / 타입캐스트 / ElevenLabs 목소리 + API 키 + 얼굴 + 샘플 + 요금.
//   채널 목소리 = preset.voiceEngine(+ OmniVoice 면 voiceCloneRefAudio) · 전역 = MAI 지역·환율(tts/tts-engines) · 키 = secret-store(화면엔 끝 4자리만).
// 🗂 API 로 불러온 목소리 목록은 디스크에 둔다(~/.priming-maker/tts-voices/<엔진>.json) — 팝업을 열 때마다 API 를 부르지 않게.
const TTS_VOICE_DIR = () => path.join(os.homedir(), '.priming-maker', 'tts-voices');
function _readVoiceCache(id) { try { return JSON.parse(fs.readFileSync(path.join(TTS_VOICE_DIR(), id + '.json'), 'utf8')); } catch { return null; } }
function _writeVoiceCache(id, voices) { try { fs.mkdirSync(TTS_VOICE_DIR(), { recursive: true }); fs.writeFileSync(path.join(TTS_VOICE_DIR(), id + '.json'), JSON.stringify({ at: Date.now(), voices })); } catch {} }
// 🙂 목소리 얼굴(~/.priming-maker/voice-faces/<엔진>/<이름>.png) · 🔈 샘플(~/.priming-maker/tts-samples/<엔진>/…wav — 한 번 만든 샘플은 다시 돈 안 듦)
// 🧪 E2E 는 PM_FACE_DIR(임시 폴더)로 — 진짜 얼굴·스타일 샘플 폴더와 서버 공유를 건드리지 않는다(v0.9.30)
const VOICE_FACE_DIR = () => process.env.PM_FACE_DIR || path.join(os.homedir(), '.priming-maker', 'voice-faces');
const TTS_SAMPLE_DIR = () => path.join(os.homedir(), '.priming-maker', 'tts-samples');
const _voiceFileKey = (voice) => String(voice || '').replace(/[^A-Za-z0-9가-힣_.-]/g, '_').slice(0, 60) + '_' + require('crypto').createHash('sha1').update(String(voice || '')).digest('hex').slice(0, 8);
// 얼굴 목록 = <엔진>/index.json { 목소리 id: 파일 이름 } — 화면은 목소리 id 로 찾는다(파일 이름은 main 이 만든다)
const _faceIndexPath = (engine) => path.join(VOICE_FACE_DIR(), String(engine), 'index.json');
function _faceIndex(engine) { try { return JSON.parse(fs.readFileSync(_faceIndexPath(engine), 'utf8')); } catch { return {}; } }
function _setFace(engine, voice, file) {
  const ix = _faceIndex(engine); if (file) ix[voice] = file; else delete ix[voice];
  fs.mkdirSync(path.dirname(_faceIndexPath(engine)), { recursive: true }); fs.writeFileSync(_faceIndexPath(engine), JSON.stringify(ix));
}
function _faceFiles(engine) {
  const out = {}; const dir = path.join(VOICE_FACE_DIR(), engine);
  for (const [voice, f] of Object.entries(_faceIndex(engine))) { const p = path.join(dir, f); try { if (fs.existsSync(p)) out[voice] = { path: p, v: String(fs.statSync(p).mtimeMs | 0) }; } catch {} }
  return out;
}
// 🙂 얼굴 공유(v0.7.2 · 로이 「음성은 같이 공유하기로」) — 서버(OmniVoice) /voice-faces 가 원장, 이 PC 폴더는 사본.
//   새것 판정 = 시각 t(밀리초 · 이 PC 는 파일 mtime — 받아 온 파일은 mtime 을 서버 t 로 맞춘다) · 지운 얼굴은 서버에 deleted 표시.
const FACE_T_SLACK = 2000;
function _faceLocalT(engine, voice) {
  const f = _faceIndex(engine)[voice]; if (!f) return 0;
  try { return fs.statSync(path.join(VOICE_FACE_DIR(), String(engine), f)).mtimeMs; } catch { return 0; }
}
/** 이 PC 의 얼굴 하나를 서버로(있으면 올리기 · 없으면 지움 표시) — 실패해도 로컬은 그대로(다음 동기화가 다시 맞춘다) */
async function _pushFace(engine, voice) {
  if (process.env.PM_FACE_DIR) return { ok: false, test: true };   // 🧪 시험 폴더는 서버로 올리지 않는다
  try {
    const ASR = require('./tts/asr-client');
    const f = _faceIndex(engine)[voice]; const p = f ? path.join(VOICE_FACE_DIR(), String(engine), f) : null;
    if (p && fs.existsSync(p)) return await ASR.putServerFace({ engine: String(engine), voice, file: f, t: Math.round(fs.statSync(p).mtimeMs), buf: fs.readFileSync(p) });
    return await ASR.putServerFace({ engine: String(engine), voice, t: Date.now(), del: true });
  } catch (e) { return { ok: false, error: e.message }; }
}
let _faceSyncBusy = null;
/** 서버 ↔ 이 PC 얼굴 맞추기 — 서버 목록을 못 받으면 아무것도 안 한다(빈 목록으로 오해해 지우지 않게) */
function syncVoiceFaces() {
  if (_faceSyncBusy) return _faceSyncBusy;
  _faceSyncBusy = (async () => {
    const ASR = require('./tts/asr-client');
    const srv = await ASR.getServerFaces();
    if (!srv) return { ok: false };
    let down = 0, up = 0, gone = 0;
    const engines = new Set(Object.keys(srv));
    try { for (const d of fs.readdirSync(VOICE_FACE_DIR())) if (/^[a-z0-9_-]{1,32}$/.test(d)) engines.add(d); } catch {}
    for (const engine of engines) {
      const SV = srv[engine] || {}; const L = _faceIndex(engine); const dir = path.join(VOICE_FACE_DIR(), engine);
      for (const voice of new Set([...Object.keys(SV), ...Object.keys(L)])) {
        const s = SV[voice] || null; const lt = _faceLocalT(engine, voice);
        if (s && s.file && !s.deleted) {
          if (lt && Math.abs(lt - s.t) <= FACE_T_SLACK) continue;
          if (lt > s.t + FACE_T_SLACK) { const r = await _pushFace(engine, voice); if (r && r.ok) up++; continue; }
          const buf = await ASR.getServerFace(engine, s.file); if (!buf) continue;
          fs.mkdirSync(dir, { recursive: true });
          const key = _voiceFileKey(voice); const fname = path.basename(s.file);
          try { for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.') && f !== fname) { try { fs.unlinkSync(path.join(dir, f)); } catch {} } } catch {}
          const out = path.join(dir, fname); fs.writeFileSync(out, buf);
          try { fs.utimesSync(out, new Date(s.t), new Date(s.t)); } catch {}
          _setFace(engine, voice, fname); down++;
        } else if (s && s.deleted) {
          if (!lt) continue;
          if (lt > s.deleted + FACE_T_SLACK) { const r = await _pushFace(engine, voice); if (r && r.ok) up++; continue; }
          const key = _voiceFileKey(voice);
          try { for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} } } catch {}
          _setFace(engine, voice, null); gone++;
        } else if (lt) { const r = await _pushFace(engine, voice); if (r && r.ok) up++; }
      }
    }
    if (down || up || gone) log(`🙂 목소리 얼굴 공유 — 받음 ${down} · 올림 ${up} · 지움 ${gone}`);
    return { ok: true, down, up, gone };
  })().catch((e) => { log('⚠ 얼굴 공유 실패: ' + e.message); return { ok: false }; }).finally(() => { _faceSyncBusy = null; });
  return _faceSyncBusy;
}
function _sampleIndexPath(engine) { return path.join(TTS_SAMPLE_DIR(), engine, 'index.json'); }
function _sampleIndex(engine) { try { return JSON.parse(fs.readFileSync(_sampleIndexPath(engine), 'utf8')); } catch { return {}; } }
const _sampleKey = (model, voice, style) => [model || '', voice || '', style || ''].join('|');
// 샘플 문장 — 목소리 언어에 맞춘다(한국어 목소리에 영어 문장을 읽히면 성격을 못 듣는다)
const SAMPLE_TEXT = {
  ko: '안녕하세요. 오늘은 오래된 책장 속에 숨어 있던 이야기 한 편을 들려드리겠습니다.',
  en: 'Hello. Today I would like to tell you a story that was hidden in an old bookshelf.',
  ja: 'こんにちは。今日は古い本棚に隠れていた物語をひとつお聞かせします。',
  vi: 'Xin chào. Hôm nay tôi xin kể cho các bạn nghe một câu chuyện ẩn trong giá sách cũ.',
  zh: '大家好。今天我想给大家讲一个藏在旧书架里的故事。',
  es: 'Hola. Hoy quiero contarles una historia que estaba escondida en una vieja estantería.',
  fr: "Bonjour. Aujourd'hui, je vais vous raconter une histoire cachée dans une vieille bibliothèque.",
  de: 'Hallo. Heute erzähle ich Ihnen eine Geschichte, die in einem alten Bücherregal versteckt war.',
};
function _sampleLang(engine, voice) {
  const m = /^([a-z]{2})-[A-Z]{2}-/.exec(String(voice || ''));
  return m ? m[1] : 'ko';
}
/** 🔈 OmniVoice 참조음성의 언어(v0.7.1 · 로이 「아내 PC 에선 일본 목소리 미리듣기가 한국어로」)
 *   이 PC 에 wav 가 있으면 미리듣기가 참조음성 원본을 틀어 일본어로 들렸고, wav 가 없는 아내 PC 는
 *   한국어 샘플 문장 + 채널 언어(ko)로 합성해 한국어로 들렸다. → 참조텍스트(이 PC .txt → 서버 라이브러리)의 글자로 판별,
 *   못 읽으면 이름 앞머리(JA_·VI_·KO_), 그래도 없으면 채널 언어. 'cjk'(한자만) = ja. */
async function _omniVoiceLang(voice, pr) {
  const L = require('./core/lang');
  const pick = (t) => { const l = L.detectLang(t); return l === 'cjk' ? 'ja' : (l === 'ko' || l === 'ja' || l === 'vi') ? l : null; };
  const rv = String(voice || '');
  let txt = '';
  const local = resolveRefPath(rv);
  if (local) { try { txt = fs.readFileSync(local.replace(/\.[^.\\/]+$/, '.txt'), 'utf8'); } catch {} }
  if (!txt && !local && rv.startsWith('srv:')) {
    try { const list = await require('./tts/asr-client').listServerVoices(); const v = (list || []).find((x) => x && x.name === rv.slice(4)); txt = (v && v.text) || ''; } catch {}
  }
  const byText = pick(txt); if (byText) return byText;
  const nm = /^(?:srv:)?(?:.*[\\/])?(JA|VI|KO)[_-]/i.exec(rv); if (nm) return nm[1].toLowerCase();
  return (pr && pr.language) || 'ko';
}
function _channelsForUi() {
  const TE = require('./tts/tts-engines');
  return require('./tts/preset-store').loadAll()
    .filter((p) => p && p.name && !/^__/.test(p.name))      // __ 로 시작 = 테스트가 만든 임시 채널
    .map((p) => {
      // 🏷 채널 로고(채널편집의 로고와 같은 값) — 채널 목록은 사람 얼굴이 아니라 로고를 보인다(로이 2026-10-05)
      //   우선순위: 채널편집 로고(logoPath) → 연결된 유튜브 채널 프로필 그림(받아 둔 파일) → 없음(이름 첫 글자)
      let logo = null;
      try {
        // 유튜브 연결이 없는 채널은 이름으로 된 그림(_ch_<이름>.png — 플레이리스트·출판·강의 등)을 쓴다
        const av = p.ytChannelId ? path.join(CH_AVATAR_DIR(), p.ytChannelId + '.jpg') : path.join(CH_AVATAR_DIR(), '_ch_' + _voiceFileKey(p.name) + '.png');
        const lp = (p.logoPath && fs.existsSync(p.logoPath)) ? p.logoPath : (av && fs.existsSync(av) ? av : '');
        if (lp) logo = { path: lp, v: String(fs.statSync(lp).mtimeMs | 0) };
      } catch {}
      return { name: p.name, group: p.group || '', voiceEngine: TE.channelVoice(p), ref: String(p.voiceCloneRefAudio || ''), seed: p.seed, logo, spk: Object.keys(P.speakerVoiceMap(p)) };   // spk = 채널에 목소리를 연결한 화자(💰 예상 비용이 문장마다 실제 목소리를 가린다)
    });
}
// 🏷 유튜브 채널 프로필 그림 — 채널 설정의 ytChannelId(업로드에 쓰는 정확한 연결 · ⛔ 이름으로 짐작하지 않는다)로
//   이 PC 에 연결된 유튜브 토큰을 써서 channels.list(snippet · 1 단위) → 썸네일을 ~/.priming-maker/channel-avatars/<채널ID>.jpg 로.
//   ⚠ logoPath(영상에 얹는 로고)는 건드리지 않는다 — 목록에 보이기만 한다.
const CH_AVATAR_DIR = () => path.join(os.homedir(), '.priming-maker', 'channel-avatars');
async function _ytAvatarFile(channelId, force) {
  const f = path.join(CH_AVATAR_DIR(), channelId + '.jpg');
  if (!force && fs.existsSync(f)) return { ok: true, path: f, cached: true };
  const YT = require('./core/youtube-upload');
  const t = await YT.accessToken(channelId);
  if (!t.ok) return { ok: false, error: t.error };
  const r = await fetch(`https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${encodeURIComponent(channelId)}`, { headers: { Authorization: `Bearer ${t.token}` } });
  const j = await r.json().catch(() => ({}));
  const th = j && j.items && j.items[0] && j.items[0].snippet && j.items[0].snippet.thumbnails;
  const url = th && ((th.high || th.medium || th.default || {}).url);
  if (!url) return { ok: false, error: `채널 그림을 찾지 못했습니다(${r.status})` };
  const img = await fetch(url);
  if (!img.ok) return { ok: false, error: `그림 받기 실패(${img.status})` };
  fs.mkdirSync(CH_AVATAR_DIR(), { recursive: true });
  fs.writeFileSync(f, Buffer.from(await img.arrayBuffer()));
  return { ok: true, path: f };
}
ipcMain.handle('tts-channel-avatars', async (_e, { force } = {}) => {
  const out = {}; const errs = [];
  for (const p of require('./tts/preset-store').loadAll()) {
    if (!p || !p.ytChannelId || /^__/.test(p.name)) continue;
    try {
      const r = await _ytAvatarFile(p.ytChannelId, !!force);
      if (r.ok) out[p.name] = { path: r.path, v: String(fs.statSync(r.path).mtimeMs | 0), yt: true, own: !!(p.logoPath && fs.existsSync(p.logoPath)) };
      else errs.push(`${p.name}: ${r.error}`);
    } catch (e) { errs.push(`${p.name}: ${e.message}`); }
  }
  if (errs.length) log(`🏷 유튜브 채널 그림 — 못 받은 채널: ${errs.join(' / ')}`);
  return { ok: true, avatars: out, errors: errs };
});
// 🏷 채널 로고 고르기 — 채널편집 🏷 로고와 **같은 칸**(logoPath)에 저장한다. 영상에 얹기(logoOn)는 건드리지 않는다.
ipcMain.handle('tts-channel-logo', async (_e, { name } = {}) => {
  try {
    const Store = require('./tts/preset-store');
    const p = Store.loadAll().find((x) => x.name === name); if (!p) return { ok: false, error: '채널을 찾지 못했습니다' };
    const r = await dialog.showOpenDialog(win, { title: `「${name}」 채널 로고 고르기`, properties: ['openFile'], filters: [{ name: '그림', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    Store.update(p.id, { logoPath: r.filePaths[0] });
    log(`🏷 「${name}」 채널 로고 — ${r.filePaths[0]}`);
    return { ok: true, path: r.filePaths[0], v: String(Date.now()) };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('tts-engines-get', async () => {
  try { await Promise.race([syncVoiceFaces(), new Promise((r) => setTimeout(r, 20000))]); } catch {}   // 🙂 다른 PC 가 만든 얼굴도 보이게
  const TE = require('./tts/tts-engines');
  const VC = require('./tts/voice-catalogs');
  const cfg = TE.load();
  // 목소리 카드 = 내장 목록(Gemini 30 · MAI 97) + 불러온 목록(Gemini 확장 · 타입캐스트 · ElevenLabs)
  const voicesOf = (id) => {
    const c = _readVoiceCache(id);
    if (id === 'gemini') return { voices: VC.GEMINI, at: 0 };   // 🧩 v1.0.4 — kie 경유 · 70개 내장(옛 확장 라이브러리 캐시는 쓰지 않는다)
    if (id === 'mai') return { voices: VC.MAI, at: 0 };
    return { voices: (c && c.voices) || [], at: c ? c.at : 0 };
  };
  const engines = TE.ENGINES.map((e) => ({
    ...e, ...(e.id === 'omnivoice' ? {} : voicesOf(e.id)),
    prices: e.id === 'omnivoice' ? { _: TE.priceLine('omnivoice') } : Object.fromEntries((e.models || []).map((m) => [m.id, TE.priceLine(e.id, m.id)])),
    unit: Object.fromEntries((e.models || []).map((m) => [m.id, TE.unitFor(m.id)])),   // 🎉 기간 할인 반영(TE.unitFor 한 곳)
    promos: TE.promosOf(e.id),
    faces: Object.fromEntries(Object.entries(_faceFiles(e.id)).map(([k, v]) => [k, v])),
    samples: _sampleIndex(e.id),
  }));
  return { engines, keys: TE.keyInfo(require('./tts/secret-store')), channels: _channelsForUi(), region: TE.region(cfg), krw: TE.krw(cfg), cardFee: TE.cardFee(cfg), fx: _fxCached(), koCps: TE.KO_CHARS_PER_SEC };
});
// 💱 환율(1달러 → 원) — 무료 공개 API(open.er-api.com · 하루 1번 갱신 · 키 없음)의 **시장 환율**을 받아 6시간 기억한다.
//   ⚠ 카드사·결제망(마스터카드·비자) 환율 페이지는 자동 조회를 봇 차단으로 막는다(2026-10-05 실측 Access Denied·Cloudflare) —
//     ⛔ 우회하지 않는다. 대신 카드 청구 예상 = 시장 환율 × (1 + 해외결제 수수료%) — 수수료는 팝업에서 카드에 맞게 고친다.
const FX_PATH = () => path.join(os.homedir(), '.priming-maker', 'fx.json');
function _fxCached() { try { return JSON.parse(fs.readFileSync(FX_PATH(), 'utf8')); } catch { return null; } }
ipcMain.handle('fx-usd-krw', async (_e, { force } = {}) => {
  const c = _fxCached();
  if (!force && c && c.rate > 0 && Date.now() - c.fetchedAt < 6 * 3600e3) return { ok: true, ...c, cached: true };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
    let j; try { const r = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctrl.signal }); j = await r.json(); } finally { clearTimeout(t); }
    const rate = Number(j && j.rates && j.rates.KRW);
    if (!(j && j.result === 'success' && rate > 100 && rate < 10000)) throw new Error('환율 응답이 이상합니다');
    const kst = (u) => new Date(u * 1000 + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 16) + ' KST';
    const v = { rate: Math.round(rate * 100) / 100, asOf: kst(j.time_last_update_unix), fetchedAt: Date.now(), source: 'open.er-api.com(시장 환율)' };
    fs.mkdirSync(path.dirname(FX_PATH()), { recursive: true }); fs.writeFileSync(FX_PATH(), JSON.stringify(v));
    return { ok: true, ...v };
  } catch (e) { return c ? { ok: true, ...c, stale: true, error: e.message } : { ok: false, error: '환율을 받지 못했습니다: ' + e.message }; }
});
// 저장 — 채널마다 목소리(여러 채널 한 번에) + 전역(지역·환율) + 키
ipcMain.handle('tts-engines-save', async (_e, args = {}) => {
  try {
    const TE = require('./tts/tts-engines');
    const SecretStore = require('./tts/secret-store');
    const Store = require('./tts/preset-store');
    TE.save({ mai: { region: args.region }, krw: args.krw, cardFee: args.cardFee });
    const all = Store.loadAll();
    const done = [];
    for (const ch of args.channels || []) {
      const p = all.find((x) => x.name === ch.name); if (!p) continue;
      const ve = ch.voiceEngine && TE.ENGINE_IDS.includes(ch.voiceEngine.id) ? { ...ch.voiceEngine } : { id: 'omnivoice' };
      const patch = { voiceEngine: ve };
      // OmniVoice 카드 = 이 채널의 참조음성(채널편집 🎙 과 같은 칸) — 서버 목소리(srv:)일 때만 바꾼다(빈 값으로 지우지 않는다)
      if (ve.id === 'omnivoice' && /^srv:./.test(String(ch.ref || ''))) patch.voiceCloneRefAudio = String(ch.ref);
      Store.update(p.id, patch);
      done.push(`${p.name} → ${TE.label(ve.id, { voiceEngine: ve })}${patch.voiceCloneRefAudio ? ' ☁ ' + patch.voiceCloneRefAudio.slice(4) : ''}`);
    }
    // 키: 새 값이 들어온 칸만 바꾼다(빈 칸 = 그대로) · clear 표시면 지운다.
    //   🔑 gemini 는 이미지(나노바나나)·프롬프트와 같은 칸 — 다른 필드가 있으면 지키며 key 만 바꾼다.
    const changed = [];
    for (const [id, k] of Object.entries(args.keys || {})) {
      const e = TE.byId(id); if (!e || !e.keyId || !k) continue;
      if (k.clear) { const old = SecretStore.get(e.keyId) || {}; delete old.key; SecretStore.set(e.keyId, old); changed.push(id); continue; }
      const v = String(k.key || '').trim();
      if (v) { SecretStore.set(e.keyId, { ...(SecretStore.get(e.keyId) || {}), key: v }); changed.push(id); }
    }
    const mgr = require('./tts/tts-manager').getInstance({ logger: log });
    for (const id of changed) { try { await mgr.refreshProvider(id); } catch {} }
    if (done.length) log(`🔊 채널 목소리 저장 — ${done.join(' / ')}`);
    if (changed.length) log(`🔑 음성 엔진 키 바뀜: ${changed.join(', ')}`);
    try { if (S.preset && S.preset.name) { const np = P.getPreset(S.preset.name); if (np) S.preset = np; } } catch {}
    return { ok: true };
  } catch (e) { log('🔊 음성 엔진 저장 실패: ' + e.message); return { ok: false, error: e.message }; }
});
// 🏷 목소리 태그 ↔ 서버 — 이 PC 항목을 보내고 서버 전체를 받아 이름마다 더 새것을 반영한다(v0.7.36 · `voice-tags` 시각 · 서버 `/save-voice-tags`).
//   서버가 아직 모르면(구버전 · 재시작 전) 조용히 로컬만 — 한 번만 알린다. single-flight.
let _tagSyncBusy = false, _tagSyncWarned = false;
async function syncVoiceTags() {
  if (_tagSyncBusy) return 0;
  _tagSyncBusy = true;
  try {
    const VT = require('./tts/voice-tags');
    const r = await require('./tts/asr-client').syncServerTags(VT.exportItems());
    if (!r.ok) {
      if (r.error === 'unsupported' && !_tagSyncWarned) { _tagSyncWarned = true; log('ⓘ 🏷 목소리 태그 공유 — 서버가 아직 모릅니다(메인 PC 의 OmniVoice 서버를 다시 켜면 공유됩니다). 그동안은 이 PC 에만 저장됩니다.'); }
      return 0;
    }
    const n = VT.mergeRemote(r.tags);
    if (n) log(`🏷 목소리 태그 ${n}개를 서버와 맞췄습니다`);
    return n;
  } catch (e) { return 0; } finally { _tagSyncBusy = false; }
}
// OmniVoice 서버 공용 목소리(카드) — 실패하면 null(빈 목록과 구분) · 채널마다 어느 목소리를 쓰는지 표시용
ipcMain.handle('tts-omni-voices', async () => {
  try { await Promise.race([syncVoiceTags(), new Promise((r) => setTimeout(r, 8000))]); } catch {}   // 🏷 다른 PC 가 단 태그가 보이게
  let list = null;
  try { list = await require('./tts/asr-client').listServerVoices(); } catch {}
  const used = {};
  try { for (const p of require('./tts/preset-store').loadAll()) { const v = String(p.voiceCloneRefAudio || ''); if (v.startsWith('srv:') && !/^__/.test(p.name)) (used[v.slice(4)] = used[v.slice(4)] || []).push(p.name); } } catch {}
  if (!list) return { ok: false, error: 'OmniVoice 서버 목록을 받지 못했습니다(서버 주소·꺼짐 확인)', used };
  const VT = require('./tts/voice-tags'); const tagsAll = VT.load();   // 🏷 사람이 한 분류(언어·성별·연령대)가 이름 추정보다 앞선다
  return { ok: true, used, voices: list.filter((v) => v && v.name).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')).map((v) => ({ id: 'srv:' + v.name, name: v.name, desc: v.text ? String(v.text).slice(0, 60) : '', lang: _voiceTextLang(v.text, v.name), channels: used[v.name] || [] })).map((c) => VT.apply(c, tagsAll)).sort((a, b) => (b.channels.length ? 1 : 0) - (a.channels.length ? 1 : 0)) };   // 채널이 쓰는 목소리를 앞에
});
// 🏷 OmniVoice 참조음성 분류 저장(2026-10-06) — 한 목소리 / 여러 목소리(보이는 것 한꺼번에). 빈 값('')은 그 칸만 지운다(한 목소리) · 건드리지 않는다(여러 목소리).
ipcMain.handle('tts-omni-tag-set', (_e, { name, tags } = {}) => {
  try { const VT = require('./tts/voice-tags'); VT.set(name, tags); log(`🏷 분류 저장 — ${name}: ${JSON.stringify(VT.load()[name] || '지움')}`); syncVoiceTags(); return { ok: true, tags: VT.load()[name] || null }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('tts-omni-tag-many', (_e, { names, tags } = {}) => {
  try { const VT = require('./tts/voice-tags'); const n = (names || []).length; VT.setMany(names, tags); log(`🏷 분류 한꺼번에 저장 — ${n}개 · ${JSON.stringify(VT.normalize(tags) || {})}`); syncVoiceTags(); return { ok: true, count: n, all: VT.load() }; }
  catch (e) { return { ok: false, error: e.message }; }
});
// 🌏 목소리 언어(카드 거르기 · v0.7.2) — 참조텍스트 글자 → 이름 앞머리(JA_·VI_·KO_) → ko
function _voiceTextLang(text, name) {
  const l = require('./core/lang').detectLang(text);
  if (l === 'cjk') return 'ja';
  if (l === 'ko' || l === 'ja' || l === 'vi') return l;
  const m = /^(JA|VI|KO)[_-]/i.exec(String(name || '')); return m ? m[1].toLowerCase() : (String(text || '').trim() ? 'en' : 'ko');
}
// 🗑 공용 라이브러리 목소리 지우기(v0.7.2 · 로이 「맘에 안 드는 것은 삭제」) — 서버 휴지통으로(되살릴 수 있다) · 이 PC 사본도 _trash 로.
//   채널(또는 채널 화자)이 쓰는 목소리는 지우지 않는다 — 채널이 이름으로 가리킨다(지우면 그 채널 합성이 400).
function _channelsUsingVoice(name) {
  const id = 'srv:' + name; const out = [];
  try {
    for (const p of require('./tts/preset-store').loadAll()) {
      if (!p || !p.name || /^__/.test(p.name)) continue;
      if (String(p.voiceCloneRefAudio || '') === id || (p.speakers || []).some((s) => s && String(s.voice || '') === id)) out.push(p.name);
    }
  } catch {}
  return out;
}
ipcMain.handle('tts-omni-delete', async (_e, { name } = {}) => {
  try {
    const nm = String(name || '').replace(/^srv:/, '');
    if (!nm) return { ok: false, error: '이름이 없습니다' };
    const users = _channelsUsingVoice(nm);
    if (users.length) return { ok: false, error: `채널이 쓰고 있어 지우지 않았습니다: ${users.join(', ')} — 그 채널의 목소리를 먼저 바꾸세요`, users };
    const r = await require('./tts/asr-client').deleteServerVoice(nm);
    if (!r.ok) return { ok: false, error: r.error === 'unsupported' ? '서버가 아직 지우기를 모릅니다 — 메인 PC 의 OmniVoice 서버를 다시 켜 주세요' : r.error };
    // 이 PC 사본(~/.flow-app/ref-audio)은 지우지 않고 _trash 로 — 앱 시작 동기화가 되살리지 않게(서버 지움 표시도 막는다)
    try {
      const tdir = path.join(REF_DIR(), '_trash'); const tag = _kstDayStr().replace(/-/g, '') + '-' + _kstClock().replace(/:/g, '');
      for (const ext of ['.wav', '.txt']) { const src = path.join(REF_DIR(), nm + ext); if (fs.existsSync(src)) { fs.mkdirSync(tdir, { recursive: true }); fs.renameSync(src, path.join(tdir, tag + '_' + nm + ext)); } }
    } catch (e) { log('⚠ 이 PC 사본 옮기기 실패: ' + e.message); }
    _srvAudioMemo.delete(nm);
    try { _setFace('omnivoice', 'srv:' + nm, null); _pushFace('omnivoice', 'srv:' + nm); } catch {}
    log(`🗑 목소리 「${nm}」 — 공용 라이브러리에서 서버 휴지통으로 옮겼습니다(되살리려면 ${(r.trash || [])[0] ? path.dirname(r.trash[0]) : '_trash'} 의 파일을 제자리로)`);
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 키 발급 페이지 — 엔진 표(tts-engines)에 적힌 공식 주소만 연다(임의 주소를 외부 브라우저로 넘기지 않는다)
ipcMain.handle('tts-engine-open-key', (_e, id) => {
  const e = require('./tts/tts-engines').byId(id);
  if (!e || !/^https:\/\//.test(String(e.keyUrl || ''))) return false;
  openLink(e.keyUrl); return true;
});
// 🔑 API 키 검증 — 읽기 전용·무료 호출만(core/api-key-check). 방금 붙여넣은 키가 있으면 그것, 없으면 저장된 키. 키 원문은 로그에 싣지 않는다.
ipcMain.handle('api-key-verify', async (_e, { id, key, model, region } = {}) => {
  try {
    const k = String(key || '').trim() || ((require('./tts/secret-store').get(id) || {}).key || '');
    const r = await require('./core/api-key-check').verify(id, k, { model, region });
    log(`🔑 API 키 검증 — ${id}: ${r.level === 'ok' ? '✅' : r.level === 'warn' ? '⚠' : '❌'} ${r.message}`);
    return r;
  } catch (e) { return { ok: false, level: 'bad', message: '검증 실패: ' + e.message }; }
});
// 목소리 목록(Gemini 확장 · 타입캐스트 · ElevenLabs) — 저장된 키 또는 방금 넣은 키로 API 에서 가져온다
ipcMain.handle('tts-engine-voices', async (_e, { id, key, model } = {}) => {
  try {
    const k = String(key || '').trim() || ((require('./tts/secret-store').get(id) || {}).key || '');
    if (!k) return { ok: false, error: 'API 키를 먼저 넣으세요' };
    let voices = null;
    if (id === 'typecast') voices = await require('./tts/providers/typecast-provider').listVoices(k, model || 'ssfm-v30');
    else if (id === 'elevenlabs') voices = await require('./tts/providers/elevenlabs-provider').listVoices(k);
    else return { ok: false, error: '이 엔진은 목소리 목록을 불러오지 않습니다' };
    _writeVoiceCache(id, voices);
    log(`🔊 ${id} 목소리 ${voices.length}개 불러옴`);
    return { ok: true, voices };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 🇰🇷 목소리 카드 글 번역(영어 → 한국어) — 저장(~/.priming-maker/tts-voices/translations.json · 같은 문장은 다시 안 함)
//   번역기: Claude API(v0.7.94 — 옛 Ollama·Gemini 는 뺐다 · 문장 몇 개라 요금 미미). 한 번에 40개씩 JSON 배열로.
const TR_PATH = () => path.join(TTS_VOICE_DIR(), 'translations.json');
let _trCache = null;
function _trLoad() { if (_trCache) return _trCache; try { _trCache = JSON.parse(fs.readFileSync(TR_PATH(), 'utf8')); } catch { _trCache = {}; } return _trCache; }
function _trSave() { try { fs.mkdirSync(TTS_VOICE_DIR(), { recursive: true }); fs.writeFileSync(TR_PATH(), JSON.stringify(_trCache || {})); } catch {} }
// 영어 글자가 한글보다 많으면 번역 대상(「내 복제 · calm…」처럼 한글이 조금 섞여도 — 옛 저장 목록 호환)
const _needsTr = (t) => { const s = String(t || ''); return /[A-Za-z]{3,}/.test(s) && (s.match(/[A-Za-z]/g) || []).length > (s.match(/[가-힣]/g) || []).length; };
let _trBusy = Promise.resolve();
async function _translateBatch(items) {
  const PIO = require('./core/prompt-io');
  const prompt = '다음은 TTS 목소리 카드의 영어 설명들이다. 각 항목을 자연스럽고 짧은 한국어로 번역하라.\n'
    + '- 사람 이름·브랜드 이름은 그대로 둔다 · 「·」 구분은 유지 · middle_aged=중년, young=청년, old=노년, narrative_story=내레이션·이야기, informative_educational=정보·교육, conversational=대화, social_media=SNS, characters_animation=캐릭터·애니메이션, entertainment_tv=예능·TV, advertisement=광고 처럼 밑줄 낱말도 우리말로.\n'
    + '- 설명 없이 **JSON 문자열 배열 하나만** 답하라(입력과 같은 개수·같은 순서).\n\n입력:\n' + JSON.stringify(items);
  // 🤖 v0.7.94 — Claude API 하나(옛 Ollama → Gemini 순서는 뺐다)
  const text = await PIO.callLlmTextApi('claude', '', prompt, { log, label: '목소리 설명 번역', use: 'voice' });
  const via = 'Claude';
  const m = /\[[\s\S]*\]/.exec(String(text || ''));
  const arr = m ? JSON.parse(m[0]) : null;
  if (!Array.isArray(arr) || arr.length !== items.length) throw new Error(`번역 결과 개수가 맞지 않습니다(${via})`);
  return { arr: arr.map((x) => String(x || '').trim()), via };
}
ipcMain.handle('tts-translate', async (_e, { texts } = {}) => {
  const want = [...new Set((texts || []).map((t) => String(t || '').trim()).filter(Boolean))];
  const C = _trLoad();
  const need = want.filter((t) => _needsTr(t) && !(t in C)).slice(0, 120);
  let err = '';
  if (need.length) {
    const job = _trBusy.then(async () => {
      for (let i = 0; i < need.length; i += 40) {
        const part = need.slice(i, i + 40).filter((t) => !(t in C));
        if (!part.length) continue;
        const { arr, via } = await _translateBatch(part);
        part.forEach((t, k) => { if (arr[k]) C[t] = arr[k]; });
        _trSave();
        log(`🇰🇷 목소리 설명 ${part.length}개 번역(${via})`);
      }
    });
    _trBusy = job.catch(() => {});
    try { await job; } catch (e) { err = e.message; log('🇰🇷 번역 실패: ' + e.message); }
  }
  const map = {}; for (const t of want) if (C[t]) map[t] = C[t];
  return { ok: !err, map, error: err };
});
// 📚 ElevenLabs 보이스 라이브러리(한국어 원어민 등) — 찾기 · 내 목록에 추가(추가하면 내 목록 캐시도 새로)
ipcMain.handle('el-shared-voices', async (_e, { language, gender } = {}) => {
  try {
    const k = ((require('./tts/secret-store').get('elevenlabs') || {}).key || '');
    if (!k) return { ok: false, error: 'API 키를 먼저 넣고 저장하세요' };
    const voices = await require('./tts/providers/elevenlabs-provider').listShared(k, { language: language || 'ko', gender: gender || '' });
    log(`📚 ElevenLabs 보이스 라이브러리(${language || 'ko'}) — ${voices.length}개`);
    return { ok: true, voices };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 목소리 id 가 바뀔 때(라이브러리 → 내 목록) 얼굴·샘플을 새 id 로 복사 — 새 id 에 이미 있으면 그대로 둔다(덮어쓰지 않는다)
function _carryVoiceAssets(engine, fromId, toId) {
  const out = { face: null, samples: 0 };
  if (!fromId || !toId || fromId === toId) return out;
  try {
    const ix = _faceIndex(engine); const dir = path.join(VOICE_FACE_DIR(), String(engine));
    if (ix[fromId] && !ix[toId] && fs.existsSync(path.join(dir, ix[fromId]))) {
      const dst = _voiceFileKey(toId) + path.extname(ix[fromId]).toLowerCase();
      fs.copyFileSync(path.join(dir, ix[fromId]), path.join(dir, dst));
      _setFace(engine, toId, dst);
      _pushFace(engine, toId);
      out.face = { path: path.join(dir, dst), v: String(Date.now()) };
    }
  } catch (e) { log('⚠ 얼굴 옮기기 실패: ' + e.message); }
  try {
    const idx = _sampleIndex(engine); let n = 0;
    for (const [k, v] of Object.entries(idx)) {
      const [m, vid, st] = k.split('|');
      if (vid !== fromId) continue;
      const nk = _sampleKey(m, toId, st);
      if (!idx[nk] && v && v.file && fs.existsSync(path.join(TTS_SAMPLE_DIR(), engine, v.file))) { idx[nk] = { ...v }; n++; }   // 같은 소리 파일을 가리킨다(복사 불필요)
    }
    if (n) { fs.writeFileSync(_sampleIndexPath(engine), JSON.stringify(idx)); out.samples = n; }
  } catch (e) { log('⚠ 샘플 옮기기 실패: ' + e.message); }
  return out;
}
ipcMain.handle('el-add-shared', async (_e, { ownerId, voiceId, name } = {}) => {
  try {
    const EL = require('./tts/providers/elevenlabs-provider');
    const k = ((require('./tts/secret-store').get('elevenlabs') || {}).key || '');
    if (!k) return { ok: false, error: 'API 키를 먼저 넣고 저장하세요' };
    const newId = await EL.addShared(k, ownerId, voiceId, name);
    const mine = await EL.listVoices(k); _writeVoiceCache('elevenlabs', mine);
    log(`📚 ElevenLabs 라이브러리 목소리 「${name}」 → 내 목록에 추가 (${newId})`);
    // 🙂 라이브러리 카드에 넣은 얼굴·만든 샘플을 새 목소리 id 로 따라오게(v0.6.86 · 로이) — 추가하면 id 가 바뀐다
    const carried = _carryVoiceAssets('elevenlabs', voiceId, newId);
    return { ok: true, voiceId: newId, voices: mine, face: carried.face };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 🔈 샘플 듣기 — ① 저장된 샘플이 있으면 그것(무료) ② 없으면 그 목소리로 한 문장 만들어 **저장**(다음부터 무료)
//   args: { id, voice, model, style, emotion, channel(OmniVoice 시드용), force(다시 만들기) }
ipcMain.handle('tts-engine-test', async (_e, args = {}) => {
  const { id, voice, force } = args;
  try {
    const TE = require('./tts/tts-engines');
    const e = TE.byId(id); if (!e) return { ok: false, error: '모르는 엔진' };
    const model = e.paid ? (args.model || e.models[0].id) : '';
    const style = args.style || args.emotion || '';
    const sk = _sampleKey(model, voice, style);
    const idx = _sampleIndex(id);
    const pr0 = e.paid ? null : ((args.channel && P.getPreset(args.channel)) || S.preset || P.getPreset(null) || {});
    const lang = e.paid ? _sampleLang(id, voice) : await _omniVoiceLang(voice || pr0.voiceCloneRefAudio, pr0);
    // 🔈 OmniVoice 샘플은 언어가 맞을 때만 다시 쓴다(옛 판이 일본 목소리로 만든 한국어 샘플 — lang 기록 없음 = ko — 이 되살아나지 않게)
    const langOk = (ent) => e.paid || (ent.lang || 'ko') === lang;
    if (!force && idx[sk] && langOk(idx[sk]) && fs.existsSync(path.join(TTS_SAMPLE_DIR(), id, idx[sk].file))) {
      return { ok: true, path: path.join(TTS_SAMPLE_DIR(), id, idx[sk].file), sec: idx[sk].sec, cached: true };
    }
    const mgr = require('./tts/tts-manager').getInstance({ logger: log });
    await mgr.start();
    if (!(await mgr.refreshProvider(id))) return { ok: false, error: id === 'omnivoice' ? 'OmniVoice 서버에 연결하지 못했습니다' : 'API 키가 없습니다 — 키를 넣고 다시 누르세요' };
    const text = SAMPLE_TEXT[lang] || SAMPLE_TEXT.en;
    let opts;
    if (e.paid) {
      const fake = { voiceEngine: { id, model, voice, style: args.style, emotion: args.emotion, stability: args.stability, similarity: args.similarity } };
      opts = { provider: id, ...TE.synthExtra(id, fake), language: lang };
    } else {
      const pr = pr0;
      const rv = String(voice || pr.voiceCloneRefAudio || '');
      opts = { provider: 'omnivoice', refName: rv.startsWith('srv:') ? rv.slice(4) : undefined, refAudioPath: rv && !rv.startsWith('srv:') ? rv : undefined, refText: rv && !rv.startsWith('srv:') ? (pr.voiceCloneRefText || undefined) : undefined, language: lang, seed: pr.seed };
    }
    const t0 = Date.now();
    const r = await mgr.synthesize(text, opts);
    const dir = path.join(TTS_SAMPLE_DIR(), id); fs.mkdirSync(dir, { recursive: true });
    const file = `${_voiceFileKey(voice)}_${require('crypto').createHash('sha1').update(sk).digest('hex').slice(0, 8)}.wav`;
    fs.writeFileSync(path.join(dir, file), r.mp3Buffer);
    const idx2 = _sampleIndex(id); idx2[sk] = { file, sec: r.durationSec, chars: text.length, at: Date.now(), lang };
    fs.writeFileSync(_sampleIndexPath(id), JSON.stringify(idx2));
    const usd = TE.estimateUsd(id, model, text.length, r.durationSec);
    log(`🔈 샘플 — ${e.label} · ${model || ''} · ${voice || '채널 목소리'} · ${lang} · ${r.durationSec.toFixed(1)}초${usd ? ` · 약 $${usd.toFixed(4)}` : ''} · ${((Date.now() - t0) / 1000).toFixed(1)}초 걸림(저장 — 다음부터 무료)`);
    return { ok: true, path: path.join(dir, file), sec: r.durationSec, cached: false, usd };
  } catch (err) { log('🔈 샘플 실패: ' + err.message); return { ok: false, error: err.message }; }
});
// 🙂 목소리 얼굴 — 그림 파일 고르기(복사해 둔다) / AI 로 그리기(Gemini 이미지 · 1장 요금) / 지우기
ipcMain.handle('tts-face-pick', async (_e, { engine, voice } = {}) => {
  try {
    const r = await dialog.showOpenDialog(win, { title: '목소리 얼굴 그림 고르기', properties: ['openFile'], filters: [{ name: '그림', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    const src = r.filePaths[0];
    if (fs.statSync(src).size > 15 * 1024 * 1024) return { ok: false, error: '그림이 너무 큽니다(15MB 이하)' };
    const dir = path.join(VOICE_FACE_DIR(), String(engine)); fs.mkdirSync(dir, { recursive: true });
    const key = _voiceFileKey(voice);
    for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
    const out = path.join(dir, key + path.extname(src).toLowerCase());
    fs.copyFileSync(src, out);
    _setFace(engine, voice, path.basename(out));
    _pushFace(engine, voice);   // 🙂 다른 PC 와 공유(기다리지 않는다)
    return { ok: true, key, path: out, v: String(Date.now()) };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 🎚 참조음성 성별 추정 — 목소리 높이(F0 중앙값)로. 남 < 155Hz < 애매 < 180Hz < 여(성인 낭독 기준).
//   ffmpeg 로 앞 10초를 16kHz 모노로 풀어 40ms 창 자기상관(70~400Hz). 🔴 메인 프로세스라 **비동기 spawn**(execFileSync 금지).
//   못 재면 ''(그림은 성별 없이 그린다 — 지어내지 않는다).
function _estimateGender(file) {
  return new Promise((resolve) => {
    try {
      const ff = require('./core/media-utils').getFfmpegPath();
      if (!ff || !file || !fs.existsSync(file)) return resolve({ gender: '', f0: 0 });
      const cp = require('child_process').spawn(ff, ['-v', 'error', '-t', '10', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { windowsHide: true });
      const chunks = []; cp.stdout.on('data', (d) => chunks.push(d)); cp.on('error', () => resolve({ gender: '', f0: 0 }));
      cp.on('close', () => {
        const buf = Buffer.concat(chunks); const n = Math.floor(buf.length / 2);
        const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(i * 2) / 32768;
        const W = 640, H = 320, LMIN = 40, LMAX = 228; const f0s = [];
        let rmsAll = 0; for (let i = 0; i < n; i++) rmsAll += x[i] * x[i]; rmsAll = Math.sqrt(rmsAll / Math.max(1, n));
        for (let s = 0; s + W + LMAX < n; s += H) {
          let e = 0; for (let i = 0; i < W; i++) e += x[s + i] * x[s + i];
          if (Math.sqrt(e / W) < rmsAll * 0.6) continue;               // 조용한 구간(쉼) 건너뜀
          let best = 0, bl = 0;
          for (let L = LMIN; L <= LMAX; L++) {
            let a = 0, b = 0; for (let i = 0; i < W; i++) { a += x[s + i] * x[s + i + L]; b += x[s + i + L] * x[s + i + L]; }
            const r = a / Math.sqrt(e * b + 1e-12); if (r > best) { best = r; bl = L; }
          }
          if (best > 0.6 && bl) f0s.push(16000 / bl);
        }
        if (f0s.length < 10) return resolve({ gender: '', f0: 0 });
        f0s.sort((a, b) => a - b); const f0 = f0s[Math.floor(f0s.length / 2)];
        resolve({ gender: f0 < 155 ? 'male' : f0 > 180 ? 'female' : '', f0: Math.round(f0) });
      });
    } catch { resolve({ gender: '', f0: 0 }); }
  });
}
// 채널 이름 → 캐릭터 모습(얼굴 그림 프롬프트용) — 채널마다 개성이 보이게. 키워드 최대 2개를 잇는다.
const _CHANNEL_PERSONA = [
  [/다산|조선|정약용/, 'a Joseon-dynasty Korean scholar wearing traditional hanbok and a black gat hat'],
  [/성경|말씀|교회/, 'a gentle, kind Bible storyteller with a calm, faithful expression'],
  [/역사/, 'a knowledgeable history documentary narrator with a thoughtful look'],
  [/서재|도서/, 'a cozy reader in a warm home library surrounded by bookshelves'],
  [/고전/, 'a warm storyteller of classic literature holding an old book'],
  [/승리|동기|성공/, 'a calm, quietly confident life mentor'],
  [/강의|강좌|교육/, 'a friendly lecturer and teacher'],
  [/플레이|음악|playlist/i, 'a relaxed music DJ wearing headphones'],
  [/출판|작가|책/, 'a thoughtful book author at a writing desk'],
];
function _personaOf(chName) {
  const hits = _CHANNEL_PERSONA.filter(([re]) => re.test(String(chName || ''))).map(([, d]) => d).slice(0, 2);
  return hits.length ? hits.join(', also ') : 'a friendly YouTube narrator';
}
// 채널 얼굴(engine 'channel', voice = 채널 이름) 그림 재료 — 그 채널 목소리의 성별(이름·설명 → 없으면 목소리 높이) + 채널 성격
async function _channelFaceInfo(chName) {
  const TE = require('./tts/tts-engines');
  const p = require('./tts/preset-store').loadAll().find((x) => x.name === chName);
  if (!p) return null;
  const cv = TE.channelVoice(p);
  let gender = '', desc = '', how = '';
  if (cv.id === 'mai') { const v = require('./tts/voice-catalogs').MAI.find((m) => m.id === cv.voice); if (v) { gender = v.gender; desc = v.desc; } }
  else if (cv.id === 'gemini') { const v = require('./tts/voice-catalogs').GEMINI.find((m) => m.id === cv.voice); if (v) { gender = v.gender; desc = v.desc; } }
  else if (cv.id === 'omnivoice') {
    const ref = String(p.voiceCloneRefAudio || '');
    const nm = ref.replace(/^srv:/, '').replace(/^.*[\\/]/, '');
    if (/남성|남자|male/i.test(nm)) gender = 'male'; else if (/여성|여자|female/i.test(nm)) gender = 'female';
    if (/저음/.test(nm)) desc = 'deep low voice';
    if (!gender) { const g = await _estimateGender(resolveRefPath(ref)); gender = g.gender; if (g.f0) how = `목소리 높이 ${g.f0}Hz`; }
  }
  // 타입캐스트·ElevenLabs 는 불러온 목록에 성별이 있다
  if (!gender && (cv.id === 'typecast' || cv.id === 'elevenlabs')) { const c = _readVoiceCache(cv.id); const v = c && (c.voices || []).find((x) => x.id === cv.voice); if (v) { gender = v.gender || ''; desc = v.desc || ''; } }
  return { gender, desc, persona: _personaOf(chName), how };
}
ipcMain.handle('tts-face-ai', async (_e, { engine, voice, name, gender, desc, lang, hint } = {}) => {
  // 🖥 **로컬 ComfyUI** 로 그린다(로이 2026-10-05 — 무료 · 내 GPU). 클라우드 설정이어도 로컬 주소로 강제한다.
  //   이미지 단계와 같은 규칙: 꺼져 있으면 켜서 기다림 · 이 GPU 에서 TTS 중이면 대기 · 'image'+'localGpu' 레인 · 끝나면 VRAM 반납.
  try {
    const CI = require('./core/comfy-image');
    const cfg = CI.loadConfig();
    cfg.cloud = false;
    cfg.baseUrl = cfg.localBaseUrl || 'http://127.0.0.1:8188';
    if (!cfg.workflowPath) return { ok: false, error: 'ComfyUI 이미지 워크플로가 없습니다 — ⚙ 설정 → 🖼 ComfyUI 이미지' };
    // 📺 채널 얼굴(engine 'channel', voice = 채널 이름) — 그 채널 목소리의 성별 + 채널 성격(이름 키워드)으로 그린다
    let persona = '';
    if (engine === 'channel') {
      const info = await _channelFaceInfo(voice);
      if (!info) return { ok: false, error: '채널을 찾지 못했습니다: ' + voice };
      gender = gender || info.gender; desc = [info.desc, desc].filter(Boolean).join(', '); persona = info.persona;
      log(`🎨 「${voice}」 채널 얼굴 — ${info.gender === 'male' ? '남성' : info.gender === 'female' ? '여성' : '성별 모름'}${info.how ? `(${info.how})` : ''} · ${persona}`);
    } else if (engine === 'omnivoice') {
      // 🎙 OmniVoice 목소리 — 성별 = 이름(남성/여성) → 없으면 목소리 높이 · 모습 = 이름 키워드(성경·역사·고전…)
      //   카드 설명(desc)은 참조텍스트(그 목소리가 읽은 문장)라 그림 재료로 쓰지 않는다.
      const nm = String(voice || '').replace(/^srv:/, '');
      if (!gender) { if (/남성|남자|male/i.test(nm)) gender = 'male'; else if (/여성|여자|female/i.test(nm)) gender = 'female'; }
      let how = '';
      if (!gender) { const gg = await _estimateGender(resolveRefPath(voice)); gender = gg.gender; if (gg.f0) how = `목소리 높이 ${gg.f0}Hz`; }
      persona = _personaOf(nm);
      desc = /저음/.test(nm) ? 'deep low voice' : '';
      log(`🎨 「${nm}」 목소리 얼굴 — ${gender === 'male' ? '남성' : gender === 'female' ? '여성' : '성별 모름'}${how ? `(${how})` : ''} · ${persona}`);
    }
    const nat = (engine === 'channel' || engine === 'omnivoice' || /한국어|^ko\b|korean/i.test(String(lang || ''))) ? 'Korean ' : '';   // 외국어 목소리는 국적을 정하지 않는다
    // 그림 프롬프트는 영어 — 카드 설명의 한글(「단단한 (Firm)」의 「단단한」·「다국어」·「내 복제」)은 빼고 영어만 남긴다
    const enOnly = (t) => String(t || '').replace(/[가-힣]+/g, ' ').replace(/[()·]/g, ' ').replace(/\s+/g, ' ').trim();
    if (engine !== 'channel' && engine !== 'omnivoice') { desc = [enOnly(desc), enOnly(lang)].filter(Boolean).join(', '); lang = ''; hint = ''; }
    const g = nat + (gender === 'male' ? 'man' : gender === 'female' ? 'woman' : 'person');
    // Krea2 Turbo 는 네거티브가 무효(cfg=1) → 「글자 없음」도 긍정 서술로. 끝은 마침표(CLIP 토큰 경계).
    const prompt = `Friendly illustrated character portrait avatar of a ${g}${persona ? ', ' + persona : ''}, head and shoulders, centered, facing the viewer, soft warm lighting, clean plain pastel background, high quality digital illustration, clean image with only the character.`
      + (desc ? ` Voice character: ${desc}.` : '');
    const dir = path.join(VOICE_FACE_DIR(), String(engine)); fs.mkdirSync(dir, { recursive: true });
    const key = _voiceFileKey(voice);
    const tmp = path.join(dir, key + '.__new.png');
    const r = await _runOnLanes(['image', 'localGpu'], '목소리 얼굴 그리기', async () => {
      const eng = new CI.ComfyImage(cfg, log);
      const up = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
      if (!up.ok) return { success: false, error: up.message || '로컬 ComfyUI 에 연결할 수 없습니다' };
      await awaitForeignTtsIdle('목소리 얼굴 그리기', log);
      try { return await eng.textToImage({ prompt, aspect: '1:1', outputPath: tmp }); }
      finally { try { await eng.freeMemory(); } catch {} }
    });
    if (!r || !r.success) return { ok: false, error: (r && r.error) || '그리기 실패' };
    for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.') && !f.startsWith(key + '.__new')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
    const out = path.join(dir, key + path.extname(r.imagePath));
    fs.renameSync(r.imagePath, out);
    _setFace(engine, voice, path.basename(out));
    _pushFace(engine, voice);   // 🙂 다른 PC 와 공유
    const wf = (cfg.workflows || []).find((w) => w.path === cfg.workflowPath);
    log(`🎨 목소리 얼굴 — ${engine} · ${name || voice} (🖥 로컬 ComfyUI · ${wf ? wf.name : path.basename(cfg.workflowPath)})`);
    return { ok: true, key, path: out, v: String(Date.now()) };
  } catch (e) { return { ok: false, error: e.message }; }
});
// ── 🎨 스타일 미리보기 그림(v0.9.30 · 로이 2026-10-15 「선택된 스타일이 어떤 이미지인지 미리 보게」 · 「qwen-image 로만」) ──
//   저장·공유는 목소리 얼굴과 같은 곳 — 종류 이름 'style' · 열쇠 = 스타일 id(voice-faces/style/ · 서버 /voice-faces 로 두 PC 공유).
//   직접 지정·지우기는 tts-face-pick/clear 를 engine 'style' 로 쓴다. 그리기는 **🖥 로컬 ComfyUI + Qwen-Image 2.1 터보만**(무료 · 모든 스타일 같은 장면).
const STYLE_SAMPLE_ENGINE = 'style';
const STYLE_SAMPLE_SCENE = 'A young woman and an elderly man talking at a wooden table by a window in a quiet old house, a cat sleeping on the floor, cups of tea, warm afternoon light';
ipcMain.handle('style-samples', () => {
  const out = {};
  for (const [id, v] of Object.entries(_faceFiles(STYLE_SAMPLE_ENGINE))) out[id] = { path: v.path, v: v.v };
  return out;
});
let _styleSampleBusy = false;
ipcMain.handle('style-sample-make', async (_e, { ids = null, force = false } = {}) => {
  if (_styleSampleBusy) return { ok: false, error: '이미 그리는 중입니다' };
  const SS = require('./core/style-store'), CI = require('./core/comfy-image');
  const all = SS.loadAll();
  const want = (Array.isArray(ids) && ids.length ? all.filter((s) => ids.includes(s.id)) : all)
    .filter((s) => force || !_faceFiles(STYLE_SAMPLE_ENGINE)[s.id]);
  if (!want.length) return { ok: true, made: 0, failed: 0, note: '그릴 스타일이 없습니다(이미 샘플이 있음)' };
  const cfg = CI.loadConfig();
  _forceLocalComfy(cfg);
  cfg.workflowPath = _localQwenWfPath(cfg);
  if (!fs.existsSync(cfg.workflowPath)) return { ok: false, error: 'Qwen-Image 2.1 워크플로를 찾지 못했습니다' };
  _styleSampleBusy = true; S.abort = false;
  let made = 0, failed = 0; const errs = [];
  try {
    log(`🎨 스타일 샘플 그리기 — ${want.length}개 (🖥 로컬 ComfyUI · Qwen-Image 2.1 터보 · 같은 장면)`);
    const dir = path.join(VOICE_FACE_DIR(), STYLE_SAMPLE_ENGINE); fs.mkdirSync(dir, { recursive: true });
    await _runOnLanes(['image', 'localGpu'], '스타일 샘플 그리기', async () => {
      const eng = new CI.ComfyImage(cfg, log);
      const up = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
      if (!up.ok) { errs.push(up.message || '로컬 ComfyUI 에 연결할 수 없습니다'); failed = want.length; return; }
      await awaitForeignTtsIdle('스타일 샘플 그리기', log);
      try {
        for (const s of want) {
          if (S.abort) { log('⏹ 스타일 샘플 중단'); break; }
          const key = _voiceFileKey(s.id); const tmp = path.join(dir, key + '.__new.png');
          const prompt = P.buildImagePrompt(SS.getPrompt ? SS.getPrompt(s.id) : s.prompt, STYLE_SAMPLE_SCENE);   // 실제 이미지와 같은 조립(스타일 + 장면 + 옷차림 · 마침표)
          let r;
          try { r = await eng.textToImage({ prompt, aspect: '16:9', outputPath: tmp }); } catch (e) { r = { success: false, error: e.message }; }
          if (!r || !r.success) { failed++; errs.push(`${s.name}: ${(r && r.error) || '실패'}`); log(`⚠ 스타일 샘플 — ${s.name}: ${(r && r.error) || '실패'}`); continue; }
          for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.') && !f.startsWith(key + '.__new')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
          const out = path.join(dir, key + path.extname(r.imagePath));
          fs.renameSync(r.imagePath, out);
          _setFace(STYLE_SAMPLE_ENGINE, s.id, path.basename(out));
          _pushFace(STYLE_SAMPLE_ENGINE, s.id);   // 다른 PC 와 공유(기다리지 않는다)
          made++;
          log(`🎨 스타일 샘플 ${made}/${want.length} — ${s.name}`);
          try { if (win && !win.isDestroyed()) win.webContents.send('style-sample-done', { id: s.id }); } catch {}
        }
      } finally { try { await eng.freeMemory(); } catch {} }
    });
  } finally { _styleSampleBusy = false; }
  log(`🎨 스타일 샘플 끝 — 그림 ${made}개${failed ? ` · 못 그림 ${failed}개` : ''}`);
  return { ok: made > 0 || !failed, made, failed, errors: errs.slice(0, 5) };
});
ipcMain.handle('tts-face-clear', (_e, { engine, voice } = {}) => {
  try {
    const dir = path.join(VOICE_FACE_DIR(), String(engine)); const key = _voiceFileKey(voice);
    try { for (const f of fs.readdirSync(dir)) if (f.startsWith(key + '.')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} } } catch {}
    _setFace(engine, voice, null);
    _pushFace(engine, voice);   // 🙂 다른 PC 에서도 지운다(서버에 지움 표시)
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});
// TTS 서버 주소(OmniVoice) — PC마다 다름(LAN/Tailscale). 다른 PC에서 메인 GPU 서버를 가리키게 설정.
ipcMain.handle('get-tts-servers', () => { try { return require('./tts/tts-config').loadAll(); } catch { return {}; } });
ipcMain.handle('set-tts-server', (_e, args = {}) => {
  try {
    const id = args.id;
    let baseUrl = String(args.baseUrl || '').trim().replace(/\/+$/, '');
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) baseUrl = 'http://' + baseUrl; // 스킴 없이 입력해도 동작
    baseUrl = baseUrl.replace(/(:\d+)(?::\d+)+$/, '$1');                          // 포트 중복 오타 보정
    if (id !== 'omnivoice') throw new Error('알 수 없는 TTS provider');
    require('./tts/tts-config').setProvider(id, { baseUrl });
    log(`TTS 서버 주소 저장: ${id} → ${baseUrl || '(비움)'}`);
    return require('./tts/tts-config').loadAll();
  } catch (e) { return { error: String((e && e.message) || e) }; }
});
ipcMain.handle('test-tts-server', async (_e, args = {}) => {
  try { const { quietGet } = require('./tts/quiet-http'); const base = String(args.baseUrl || '').trim().replace(/\/$/, ''); const r = await quietGet(base + '/health', { timeoutMs: 5000 }); return { ok: r.status === 200, status: r.status, error: r.error }; }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle('pick-file', async (_e, args = {}) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: args.filters || [{ name: 'All', extensions: ['*'] }] });
  return (r.canceled || !r.filePaths[0]) ? null : r.filePaths[0];
});
ipcMain.handle('pick-dir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return (r.canceled || !r.filePaths[0]) ? null : r.filePaths[0];
});

// 일괄 첨부 — 이미지/영상 파일들을 직접 다중선택. 파일명 앞 숫자 = 그룹번호 매핑. 같은 번호면 영상 우선.
ipcMain.handle('bulk-attach', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum } = args;
  let defaultPath; // vrew 미디어(자산) 출력 폴더가 바로 뜨도록 — 대본 폴더 대신.
  try { const d = shortsDirs(S.outRoot, shortsNum); if (d && d.media) { fs.mkdirSync(d.media, { recursive: true }); defaultPath = d.media; } } catch {}
  const r = await dialog.showOpenDialog(win, {
    defaultPath,
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '이미지/영상', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'mov', 'webm', 'm4v'] }],
  });
  if (r.canceled || !r.filePaths.length) return P.toDTO(S.parsed);
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr) return P.toDTO(S.parsed);
  undoPush('일괄 첨부');
  const picked = r.filePaths; // 절대경로들
  const baseOf = (f) => path.basename(f);
  const isVid = (f) => /\.(mp4|mov|webm|m4v)$/i.test(f);
  const isImg = (f) => /\.(png|jpe?g|webp|gif)$/i.test(f);
  let cnt = 0;
  for (const g of pr.groups) {
    const matches = picked.filter((f) => {
      const mm = baseOf(f).match(/^0*(\d+)/);
      return mm && parseInt(mm[1], 10) === g.num && (isVid(f) || isImg(f));
    });
    if (!matches.length) continue;
    const vid = matches.find(isVid);
    const img = matches.find(isImg);
    // 🔑 「사람이 직접 넣은 것」 표시 — sweepBadVisuals 가 판정에서 제외한다(위 attach-asset 과 같은 이유).
    if (vid) { g.videoPath = vid; g.videoStatus = 'done'; g._userVideo = _visKey(vid); cnt++; }
    else if (img) { g.imagePath = img; g.imageStatus = 'done'; g._userImage = _visKey(img); cnt++; }
  }
  log(`일괄첨부 ${pr.title}: 선택 ${picked.length}개 → ${cnt}개 그룹 매핑 (영상우선)`);
  return P.toDTO(S.parsed);
});

// ── 자동저장(구글독스식) ──────────────────────────────────────────────
//   변경이 멈추면 1.5초 뒤(또는 변경이 계속돼도 최대 8초마다) 스냅샷을 디스크에 기록.
//   임시파일→rename 으로 원자적 교체 → 쓰다 만 파일로 깨지지 않음.
//   재열기 시 자동복원(open-script)되므로 사용자가 저장 버튼을 누르지 않아도 작업이 보존됨.
function snapshotFile(scriptPath) {
  const sp = scriptPath || S.scriptPath;
  const projDir = path.join(os.homedir(), '.priming-maker', 'projects');
  const base = P.sanitize(path.basename(sp || 'project').replace(/\.md$/i, ''));
  return { projDir, file: path.join(projDir, base + '.smproj.json') };
}
// 🔑 대본(.md) 내용 해시 — 「이 작업본이 어느 버전의 대본에서 나왔는가」를 가리는 유일한 기준.
//   ⛔ mtime 을 쓰지 않는 이유: 구글드라이브 동기화가 내용은 그대로 둔 채 mtime 만 바꾸면
//      멀쩡한 작업본(그룹 분할·제목 편집)을 버리게 된다. 해시는 내용이 진짜 바뀔 때만 반응한다.
function scriptHash(scriptPath) {
  try { return require('crypto').createHash('sha1').update(fs.readFileSync(scriptPath)).digest('hex').slice(0, 16); }
  catch { return ''; }
}
// 스냅샷 해시 규약 버전. 🔴 v0.4.6 은 **작업본을 이어받은 경우에도** 「현재 대본 해시」를 심어
//   「바뀐 대본의 해시 + 옛 파싱 결과」를 기록했다(= 영구 고착). 그때 만들어진 srcHash 는 믿을 수 없으므로
//   **hashVer 가 이 값 이상일 때만** 해시를 신뢰한다. v3 는 문장뿐 아니라 대본에 직접 적힌 이미지
//   프롬프트도 대조한다(0.5.15가 새 해시+옛 프롬프트를 저장한 오염 작업본 복구, 2026-09-19).
//   v4(v0.8.10): 문장 분할 규칙이 바뀌었다(소수점 3.5 를 가르지 않는다). 해시가 같아도 옛 작업본은 「3.」/「5배…」로 갈린
//   문장을 들고 있어, 그대로 이어받으면 화면 편집의 검증 재파싱(script-edit)이 문장 수가 달라 모든 편집을 거부한다
//   → 한 번은 문장 시퀀스로 다시 가린다(대부분 같다고 나와 그대로 이어받고, 소수점이 든 대본만 새로 파싱 + overlay).
//   v5(v0.9.7): 일본어 인용 뒤 이어지는 글(「…。」と言った)을 한 문장으로 — 같은 이유로 옛 일본어 작업본을 한 번 다시 가린다.
const SNAP_HASH_VER = 5;
// 스냅샷의 문장들이 지금 대본과 같은가 — 해시를 믿을 수 없을 때 쓰는 **정확한** 판정.
//   🔑 ✂분할·병합·도입부 재배치는 **그룹 경계만** 바꾸고 문장 자체는 그대로다 → 문장 시퀀스는
//      대본과 1:1 로 대응한다. 그래서 이 비교는 사용자의 편집을 잃지 않고 수정 여부만 가려낸다.
function snapshotMatchesScript(parsed, snap) {
  try {
    const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const a = [];
    // 🇯🇵 루비 읽기(ttsText)도 함께 본다 — 화면 글자만 같고 읽기가 바뀐 대본을 「같다」고 보면 옛 읽기 음성이 남는다(v0.9.62)
    for (const pr of parsed.projects) for (const g of pr.groups) for (const s of pr.getSentencesOfGroup(g)) a.push(norm(s.text) + '\u0001' + norm(s.ttsText));
    const b = [];
    for (const ps of (snap.projects || [])) for (const gs of (ps.groups || [])) for (const ss of (gs.sentences || [])) b.push(norm(ss.text) + '\u0001' + norm(ss.tt));
    if (!a.length || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    // 대본에 명시된 프롬프트가 작업본과 다르면 작업본 전체를 그대로 신뢰할 수 없다.
    // 비어 있는 대본 프롬프트는 자동작성/수동편집 결과를 보존해야 하므로 비교하지 않는다.
    const byShorts = new Map((snap.projects || []).map((ps) => [ps.shortsNum, ps]));
    for (const pr of parsed.projects) {
      const ps = byShorts.get(pr.shortsNum); if (!ps) continue;
      const gmap = new Map((ps.groups || []).map((gs) => [gs.num, gs]));
      for (const g of pr.groups) {
        const freshPrompt = norm(g.imagePrompt);
        if (!freshPrompt) continue;
        const gs = gmap.get(g.num);
        if (!gs || norm(gs.imagePrompt) !== freshPrompt) return false;
      }
    }
    return true;
  } catch { return false; }
}
// 대본(.md) 1개 → parsed 빌드(+자동저장 스냅샷 복원). open-script·큐복원 공용.
//   대본 미수정 → 작업본 그대로, 수정됨 → 새로 파싱 후 자산 overlay.
//   opts.force = 스냅샷을 무시하고 무조건 새로 파싱(「🔄 대본 다시 읽기」 버튼).
function buildParsedForScript(scriptPath, mode, preset, opts = {}) {
  let note = '', snap = null;
  try { const { file } = snapshotFile(scriptPath); if (fs.existsSync(file)) snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  // 옛 쇼츠 스냅샷(snap.mode==='shorts')은 이어받지 않는다 — 롱폼 파서로 새로 파싱(자산 overlay 도 안 함).
  const sameMode = snap && snap.mode === 'longform' && mode === 'longform';
  const mdHash = scriptHash(scriptPath);
  // 🔴 실사고 둘을 한 번에 막는다.
  //   ① 원래 판정은 `snap.savedAt >= mdMtime` 이었다. savedAt 은 **앱이 마지막으로 자동저장한 시각**일
  //      뿐이라, 대본을 고친 뒤 앱에서 아무거나 건드리면(자동저장 8곳·1.5초 디바운스) savedAt 이 mtime 을
  //      넘어서고 **그 대본은 몇 번을 다시 열어도 영원히 옛 작업본**이 나왔다.
  //      (실측: 하이디 1부 — .md 18:14:02 수정 → 스냅샷 18:18:47 저장. 최근 10개 중 9개가 그 상태)
  //   ② v0.4.6 이 넣은 해시 판정은 **작업본 경로에서도 현재 대본 해시를 심어** 더 나쁘게 고착시켰다.
  //   ⇒ **해시는 hashVer 가 찍힌 것만 믿고**, 그 밖에는 **문장 시퀀스**로 정확히 판정한다.
  //      문장 비교는 파싱을 한 번 하지만 **그 결과를 그대로 재사용**하므로 낭비가 없고, 판정 뒤에는
  //      hashVer 가 찍혀 다음부터는 해시(파일 읽기 1회)로 끝난다.
  let preParsed = null, fresh = false;
  if (sameMode) {
    if (snap.srcHash && Number(snap.hashVer) >= SNAP_HASH_VER) {
      fresh = !!mdHash && snap.srcHash === mdHash;
    } else {
      // 믿을 수 없는 스냅샷(옛 것 · v0.4.6 오염) — 실제 문장으로 가린다.
      try { preParsed = P.parseScript(scriptPath, mode, presetThresholds(preset)); } catch { preParsed = null; }
      fresh = !!preParsed && snapshotMatchesScript(preParsed, snap);
    }
  }
  let parsed;
  if (!opts.force && sameMode && fresh) {
    const projects = projectsFromSnapshot(snap);
    const fmt = 'longform';
    for (const pr of projects) { pr.mode = mode; if (!pr.format) pr.format = fmt; }
    parsed = { fileTitle: snap.fileTitle, meta: snap.meta, projects, format: fmt, mode };
    note = `♻ 작업본 이어받기 (${new Date(snap.savedAt).toLocaleString()})`;
  } else {
    parsed = preParsed || P.parseScript(scriptPath, mode, presetThresholds(preset)); // 판정에 쓴 파싱 재사용
    // 🖼 `> 🖼️ 이미지: 이어서` 적용 결과를 알린다(합친 수 · 합치지 못한 그룹과 이유)
    for (const pr of parsed.projects || []) {
      const ci = pr.continueInfo;
      if (!ci) continue;
      if (ci.merged) log(`🖼 「이미지: 이어서」 ${ci.merged}곳 — 앞 그룹 그림을 이어 씁니다(그룹 ${pr.groups.length}개)`);
      for (const k of ci.skipped || []) log(`⚠ G${k.num} 「이미지: 이어서」를 적용하지 못했습니다 — ${k.reason === 'no-prev' ? '첫 그룹이라 이을 그림이 없습니다' : k.reason === 'cross-intro' ? '도입부와 본론 사이는 잇지 않습니다' : k.reason} (이 그룹은 새 이미지 대상)`);
    }
    if (sameMode) {
      const { restored, invalidated, resplit } = overlaySnapshot(parsed, snap);
      const why = opts.force ? '대본 다시 읽기' : '대본 수정 감지';
      note = `♻ ${why} — 새로 파싱했습니다`
        + (restored ? ` · 내용이 같은 기존 자산 ${restored}개 복원` : '')
        + (invalidated ? ` · 내용이 바뀐 그룹 ${invalidated}개는 새 이미지 대상` : '')
        + (resplit ? ` · 문장 나눔만 바뀐 그룹 ${resplit}개(소수점 등)는 그림 유지 · 합쳐진 문장만 음성 새로` : '');
    }
  }
  // 🔑 **파싱(또는 「같다」고 확인)한 그 순간의 해시를 심는다.** 저장할 때 다시 계산하면(buildSnapshot)
  //   그 사이 대본이 바뀐 경우 「바뀐 대본의 해시 + 옛 파싱 결과」가 기록돼 사고가 재발한다.
  //   ⚠ 여기서 mdHash 를 쓰는 것이 안전한 이유는 **위 판정이 정확하기 때문**이다(작업본을 쓰는 경우는
  //      해시가 같거나 문장이 같다고 확인된 때뿐). 판정을 느슨하게 되돌리면 이 줄이 고착을 만든다.
  try { Object.defineProperty(parsed, '_srcHash', { value: mdHash, enumerable: false, writable: true }); } catch { parsed._srcHash = mdHash; }
  applyIntroFromScript(parsed, scriptPath, mode); // 도입부(isIntro)는 .md 가 출처 — 항상 재계산(복원 대본 색 누락 방지)
  // 통합대본이면 자산출처 개수를 실어 둔다 → toDTO 가 그대로 내보내 헤더 「📥 이어받기」 버튼이 뜬다.
  try { parsed.mergeSources = require('./core/merge-assets').parseAssetSources(fs.readFileSync(scriptPath, 'utf8')).length; } catch { parsed.mergeSources = 0; }
  return { parsed, note };
}
// .md 의 '도입부' 영역(splitHybrid)에서 도입 문장 텍스트를 뽑아, 그룹의 문장과 매칭해 isIntro 재설정.
//   ★ 도입부는 대본 '앞쪽 연속 블록' — 도입 영역을 벗어나면 거기서 끝낸다(한 번 벗어나면 다시 도입 아님).
//     그룹의 '모든' 문장이 도입 문장일 때만 도입으로 판정 → 결말에서 도입 문구를 반복해도 오인식 안 함.
//   롱폼 전용. 스냅샷 구조(분할/병합)와 무관하게 정확.
function applyIntroFromScript(parsed, scriptPath, mode) {
  try {
    if (mode !== 'longform' || !parsed || !parsed.projects) return;
    const txt = fs.readFileSync(scriptPath, 'utf8');
    const { splitHybrid } = require('./core/sentence-splitter');
    const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const introSet = new Set(splitHybrid(txt).items.filter((it) => it.isIntro).map((it) => norm(it.text)));
    if (!introSet.size) return; // 도입부 헤더 없음 → 변경 안 함
    for (const pr of parsed.projects) {
      let inIntro = true; // 도입부는 앞쪽 연속 — 벗어나면 false 로 고정
      for (const g of pr.groups) {
        const sents = pr.getSentencesOfGroup(g);
        const isIntro = inIntro && sents.length > 0 && sents.every((s) => introSet.has(norm(s.text)));
        g.isIntro = isIntro;
        if (!isIntro) inIntro = false;
      }
    }
  } catch (e) { /* 실패 시 기존 값 유지 */ }
}
// ctx = { parsed, scriptPath, outRoot } — 없으면 활성 대본(S.*). 🎙 대본 목소리를 큐 전체에 걸 때 활성이 아닌 대본의 작업본도 쓴다(v0.6.83).
function buildSnapshot(ctx) {
  const X = ctx || { parsed: S.parsed, scriptPath: S.scriptPath, outRoot: S.outRoot };
  return {
    scriptPath: X.scriptPath, fileTitle: X.parsed.fileTitle, meta: X.parsed.meta, outRoot: X.outRoot, mode: currentMode(),
    savedAt: Date.now(),
    // 🔑 **파싱 당시** 대본 해시(buildParsedForScript 가 심은 값). 여기서 다시 계산하지 않는다.
    srcHash: (X.parsed && X.parsed._srcHash) || '',
    hashVer: SNAP_HASH_VER, // 이 버전이 찍힌 해시만 신뢰한다(v0.4.6 오염분 자동 재판정)
    projects: X.parsed.projects.map((pr) => ({
      shortsNum: pr.shortsNum, title: pr.title, aspect: pr.aspect, voice: pr.voice,
      aiNoticeRange: pr.aiNoticeRange || null,   // 🏷 AI 고지 문장 범위
      ttsVoice: pr.ttsVoice || null,             // 🎙 이 대본 목소리(리본 🔊 음성 설정 · 채널 목소리 위에 얹는다)
      spkVoices: (pr.spkVoices && Object.keys(pr.spkVoices).length) ? pr.spkVoices : null,   // 🎙 이 대본 화자 목소리(클립 「🗣」)
      scriptStyle: pr.scriptStyle || null,       // 🎨 대본 화풍(정해진 화풍 — 한 장만 다시 뽑아도 같은 화풍)
      overlays: require('./core/overlay-layers').toSnap(pr),   // ➕ 삽입(문장 순번)
      logoSide: pr.logoSide || null,   // 🏷 이 대본 로고 자리
      logoPos: pr.logoPos || null,     // 🏷 끌어 옮긴 로고 자리 {x,y}
      logoOver: pr.logoOver || null,   // 🏷 이 대본 로고 넣기/빼기(큐 일괄)
      capAll: pr.capAll || null,       // 🌐 「모든 자막」 서식(새 문장에도 저절로)
      dualSub: pr.dualSub || null,     // 🌐 이중 자막(번역 SRT 를 MP4 둘째 줄로)
      format: pr.format || X.parsed.format || null, // 대본 형식 보존
      groups: pr.groups.map((g) => ({
        num: g.num, phase: g.phase, h2Title: g.h2Title || null, mode: g.mode, isI2V: g.isI2V, isIntro: g.isIntro,
        imagePrompt: g.imagePrompt, videoPrompt: g.videoPrompt, motionNote: g.motionNote,
        imagePath: g.imagePath, videoPath: g.videoPath,
        imageStale: !!g.imageStale,
        look: g.look || null,   // 🖼 채우기·반전·움직임
        visSpan: require('./core/visual-span').spanToOrd(pr, g),   // 🖼 아래층으로 이어 깐 범위(문장 순번)
        imagePromptStale: !!g.imagePromptStale,
        videoCleared: !!g.videoCleared, // ✕ 로 지운 영상 — 만들기가 폴더의 파일로 되살리지 않게(v0.5.49)
        imageCleared: !!g.imageCleared, // ✕ 삭제·이상 폐기 표시 — 없으면 재시작 후 캐시가 되살린다(2026-08-19)
        // 📎 직접 첨부 표시(경로+수정시각+크기) — 없으면 재시작 후 sweep 이 사용자 그림을 판정해 버린다(2026-09-07)
        userImage: g._userImage || null, userVideo: g._userVideo || null,
        sentences: pr.getSentencesOfGroup(g).map((s) => ({ text: s.text, ttsAudioPath: s.ttsAudioPath, ttsDurationSec: s.ttsDurationSec, isIntro: s.isIntro, chapterMark: s.chapterMark || null, speaker: s.speaker || null, capSpans: (s.capSpans && s.capSpans.length) ? s.capSpans : null, capBreaks: (s.capBreaks && s.capBreaks.length) ? s.capBreaks : null, bc: s.backcheck || null, tt: s.ttsText || null, q: s.quiet || null, cs: (s.clipSpeed && s.clipSpeed !== 1) ? s.clipSpeed : null, qo: s.quietOver || null, mk: s.marker ? 1 : null, vl: (s.vol != null && s.vol !== 1) ? s.vol : null, ow: s.voiceOwn ? 1 : null, dn: s.denoise > 0 ? s.denoise : null, pa: s.padAfter > 0 ? s.padAfter : null, ks: s.keepSil ? 1 : null, pin: (s.pauseIn && s.pauseIn.length) ? s.pauseIn : null, wt: s.wt || null })),
      })),
    })),
  };
}
function writeSnapshotSync(ctx) {
  const X = ctx || { parsed: S.parsed, scriptPath: S.scriptPath, outRoot: S.outRoot };
  if (!X.parsed) return null;
  if (X.parsed.kind === 'book') return null; // 출판은 워크스페이스+원본(.md)이 진실 — .smproj 스냅샷 불필요
  try {
    const { projDir, file } = snapshotFile(X.scriptPath);
    fs.mkdirSync(projDir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(buildSnapshot(ctx ? X : undefined), null, 2), 'utf8');
    fs.renameSync(tmp, file);
    _genBackup(X.scriptPath, file, 'auto');   // 🕘 10분마다 한 세대(내용이 같으면 건너뜀)
    return file;
  } catch (e) { log('자동저장 실패: ' + (e && e.message)); return null; }
}
// 자동저장 타이머는 세계마다 따로 — 한 벌이면 롱폼 제작이 1초마다 예약하는 동안 출판 쪽 예약이 계속 밀리거나 엉뚱한 세계 것을 저장한다.
const _asWorlds = { longform: { t: null, since: 0 }, book: { t: null, since: 0 } };
function _asW() { const st = WORLD.store(); if (st && st.as) return st.as; return _asWorlds[WORLD.key()]; }   // 🎬 제작 칸은 자기 타이머
// 💾 대본(.md)을 고친 **바로 그 순간** 작업본도 함께 쓴다(2026-09-30 로이 「자막 수정하면 이미지·비디오가 사라진다」).
//   .md 는 즉시 바뀌는데 작업본 저장은 1.5~8초 늦다 — 그 사이에 대본이 다시 읽히면(큐에서 다른 대본을 골랐다 돌아옴 · 앱을 바로 끔 · 다시 열기)
//   작업본의 옛 문장과 .md 의 새 문장이 달라 「내용이 바뀐 그룹」으로 보고 **그림·영상을 되살리지 않았다**. 앱 안 수정은 늘 즉시 맞춘다.
function syncSnapshotNow() { try { flushAutoSave(); } catch (_) {} }
// ⚡ 응답으로 DTO 를 돌려주는 편집 명령용 — 화면에 DTO 를 **밀어 보내지 않는다**(화면은 응답으로 한 번만 받는다 · v0.5.95 · 같은 DTO 두 번 = 903줄 두 번 다시 그리기 ≈ 0.5초).
//   자동저장만 예약한다(syncSnapshotNow 를 부르는 곳은 그것으로 즉시 쓴다).
function dtoByReply() { scheduleAutoSave(); }
// 🔤 단어 시각 정렬 자동 맞춤(Lab · core/word-align) — 채널 wordAlign 이 켜져 있고 음성은 있는데 정렬이 없거나 어긋난 문장(글·음성을 고친 뒤 · 처음 켠 뒤)을 잠시 뒤 맞춘다.
//   ⚠ DTO 를 밀어도 scheduleAutoSave 를 다시 부르지 않는다(서로 끝없이 부르지 않게) — 저장은 flushAutoSave 로.
let _waTimer = null;
function wordAlignKick() {
  if (S.mode !== 'longform' || !S.parsed || S.parsed.kind === 'book') return;
  if (_waTimer) clearTimeout(_waTimer);
  _waTimer = setTimeout(() => { _waTimer = null; wordAlignTick().catch((e) => logToFile('⚠ 단어 시각 맞춤 오류: ' + e.message)); }, 1200);
}
async function wordAlignTick() {
  const parsed = S.parsed;
  if (!parsed || parsed.kind === 'book' || S.mode !== 'longform') return;
  const it = activeItem();
  const preset = resolvePreset((it && it.settings && it.settings.presetName) || null);
  if (!(preset && preset.wordAlign)) return;
  const PASS = require('./core/word-align-pass');
  const need = (parsed.projects || []).flatMap((pr) => pr.sentences || []).filter((s) => PASS.needs(s));
  if (!need.length) return;
  const r = await PASS.ensureSentences(need, preset, { ffmpegPath: require('./core/media-utils').getFfmpegPath() });
  if (r.aligned && S.parsed === parsed) { pushDtoUpdate(); flushAutoSave(); }
}
function scheduleAutoSave() {
  if (!S.parsed) return;
  capMarksKick();   // ✂🤖 데이터가 바뀌면(대본 열기·문장 고치기) 끊어 읽기도 — 디바운스 · 기억에 있으면 붙이기만
  wordAlignKick();   // 🔤 채널 wordAlign 이 켜져 있으면 음성이 바뀐 문장의 어절 경계를 다시 맞춘다(디바운스)
  const now = Date.now();
  const A = _asW(), wk = WORLD.key();
  if (!A.since) A.since = now;
  if (A.t) clearTimeout(A.t);
  const wait = (now - A.since > 8000) ? 0 : 1500; // 최대 8초 안에는 무조건 기록(연속변경 기아 방지)
  A.t = setTimeout(WORLD.store() ? WORLD.bindNow(flushAutoSave) : () => WORLD.run(wk, flushAutoSave), wait);   // 예약한 세계(제작 칸 포함)에서 저장(타이머가 세계를 잃지 않게 명시)
}
function flushAutoSave() {
  const A = _asW();
  if (A.t) { clearTimeout(A.t); A.t = null; }
  A.since = 0;
  // 🎬 제작 칸: 그 대본을 화면이 보고 있으면 보는 칸이 정본(사람이 고친 것이 이긴다) — 보는 칸으로 저장. 아니면 그 항목으로 저장.
  const mst = WORLD.store();
  if (mst && mst.item) { if (_makeViewed(mst)) return WORLD.run('longform', flushAutoSave); }
  const f = mst && mst.item
    ? writeSnapshotSync({ parsed: mst.item.parsed, scriptPath: mst.item.scriptPath, outRoot: mst.item.outRoot })
    : writeSnapshotSync();
  writeWorkspace(); // 큐 구성(목록/설정/상태)도 함께 저장
  if (f && win && !win.isDestroyed()) { try { win.webContents.send('autosaved', { file: f, at: Date.now() }); } catch {} }
}

// ── 작업 큐(워크스페이스) 영속 ── 어떤 대본들이 적재됐는지(목록/설정/상태/활성)를 저장.
//   대본 작업 내용 자체는 각 .smproj.json 에 있고, 여기엔 scriptPath·settings·status 만 기록.
// 🛡 E2E(PM_UI_SMOKE=1)는 로이의 큐 파일을 덮지 않는다 — 임시 폴더로 보낸다(2026-10-03 · 테스트가 가짜 큐 항목을 남긴 사고).
//   테스트가 큐 파일을 직접 읽을 일이 있으면 SMOKE_WS_DIR 을 쓴다(test/ 는 같은 경로 계산).
const SMOKE_WS_DIR = path.join(os.tmpdir(), 'priming-smoke-workspace');
function workspaceDir() { return process.env.PM_UI_SMOKE ? SMOKE_WS_DIR : path.join(os.homedir(), '.priming-maker'); }
function workspaceFile() { return path.join(workspaceDir(), 'workspace.json'); }
// 🕘 세대별 백업(core/gen-backup) — 작업본·대본 .md 를 세대로 보관 · 위치 = 큐 파일 옆 history/(E2E 는 TEMP 로 간다)
function historyRoot() { return path.join(workspaceDir(), 'history'); }
function _genBackup(scriptPath, snapFile, reason, opts) {
  if (!scriptPath) return null;
  try {
    const base = path.basename(snapFile || snapshotFile(scriptPath).file).replace(/\.smproj\.json$/i, '');
    const r = require('./core/gen-backup').maybeBackup({ root: historyRoot(), base, snapFile: snapFile || snapshotFile(scriptPath).file, scriptPath, reason, opts });
    if (r.why === 'error') logToFile('🕘 백업 실패: ' + r.error);
    return r;
  } catch (e) { logToFile('🕘 백업 실패: ' + e.message); return null; }
}
// 🩹 비정상 종료 감지(core/session-lock) — 시작 때 잠금을 쓰고 정상 종료 때 지운다
function sessionLockFile() { return path.join(workspaceDir(), 'session.lock'); }
let _crashInfo = { crashed: false, prev: null };
// 큐 전체 직렬화 (workspace 자동저장 + '큐 저장' 공용). 대본경로·설정·상태만 저장(작업물은 .smproj).
function serializeQueue() {
  const ser = (mode) => {
    const q = S.modes[mode];
    return { activeId: q.activeId, items: q.items.map((it) => ({ id: it.id, scriptPath: it.scriptPath, settings: it.settings || null, status: it.status || 'idle', run: it.run || null, upload: it.upload || null, ...(it.noPack ? { noPack: true } : {}) })) };
  };
  return { version: 1, mode: S.mode, longform: ser('longform'), book: ser('book') };
}
// ♻ 마지막으로 **비어 있지 않던** 큐 — 앱은 빈 화면으로 시작하므로(로이 2026-06-22) workspace.json 은 곧 빈 큐로 덮인다.
//   그래서 대본이 하나라도 있을 때마다 이 파일에도 써 두고, 「♻ 지난 큐」 버튼이 여기서 되살린다(로이 2026-09-27:
//   재시작했더니 열어 둔 하이디 13편 큐가 사라졌다). 빈 큐로는 절대 덮지 않는다.
function lastWorkspaceFile() { return path.join(workspaceDir(), 'workspace.last.json'); }
function queueItemCount(ws) { return ['longform', 'book'].reduce((n, m) => n + (((ws && ws[m] && ws[m].items) || []).length), 0); }
function writeWorkspace() {
  if (HEADLESS) return;   // 🤖 무인 실행의 큐(주문 하나)로 로이 앱의 작업 큐 파일을 덮지 않는다
  try {
    const ws = serializeQueue();
    const f = workspaceFile(); const tmp = f + '.tmp';
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const body = JSON.stringify(ws, null, 2);
    fs.writeFileSync(tmp, body, 'utf8'); fs.renameSync(tmp, f);
    if (queueItemCount(ws) > 0) { const lf = lastWorkspaceFile(); fs.writeFileSync(lf + '.tmp', body, 'utf8'); fs.renameSync(lf + '.tmp', lf); }
  } catch { /* ignore */ }
}
function readLastWorkspace() {
  try { const ws = JSON.parse(fs.readFileSync(lastWorkspaceFile(), 'utf8')); return queueItemCount(ws) > 0 ? ws : null; } catch { return null; }
}
// 앱 시작 시 큐 복원 — 저장된 대본들을 다시 파싱(+작업본 복원)해 큐 재구성.
function applyWorkspace(ws, opts = {}) {
  try {
    if (!ws) return 0;
    if (opts.clear) { for (const m of ['longform', 'book']) { const q = S.modes[m]; if (q) { q.items = []; q.activeId = null; } } }
    let restored = 0;
    // ⚠ 옛 workspace.json 의 shorts/playlist 큐 항목은 더 이상 복원하지 않는다(모드 제거, 2026-08-22).
    for (const mode of ['longform']) {
      const wq = ws[mode]; if (!wq || !Array.isArray(wq.items)) continue;
      const q = S.modes[mode]; let activeNewId = null;
      for (const wi of wq.items) {
        if (!wi.scriptPath || !fs.existsSync(wi.scriptPath)) continue; // 사라진 대본 skip
        try {
          const preset = (wi.settings && wi.settings.presetName) ? P.getPreset(wi.settings.presetName) : null;
          const { parsed } = buildParsedForScript(wi.scriptPath, mode, preset);
          for (const pr of parsed.projects) pr.mode = mode;
          const outRoot = computeOutRoot(wi.scriptPath, preset, mode);
          const it = { id: newItemId(), parsed, scriptPath: wi.scriptPath, outRoot, settings: wi.settings || null,
            status: (wi.status === 'running' || (wi.status === 'done' && !wi.run?.completed) ? 'interrupted' : (wi.status || 'idle')), ...restoreRunInfo(wi) };
          if (wi.noPack) it.noPack = true;   // 📦 패키징 없이 넣은 대본(v1.0.69) — 되살려도 업로드 막기가 따라온다 // 중단된 실행·완료 확인 기록 없는 옛 완료건은 재확인
          q.items.push(it); restored++;
          if (wi.id === wq.activeId) activeNewId = it.id;
        } catch (e) { log(`큐 항목 복원 실패(${path.basename(wi.scriptPath)}): ${e.message}`); }
      }
      q.activeId = activeNewId || (q.items.length ? q.items[q.items.length - 1].id : null);
    }
    // 출판(book) — 원고(.md)를 book-parser 로 재파싱해 복원. 다중 파일이면 settings.book.files 재합침.
    if (ws.book && Array.isArray(ws.book.items)) {
      const BK = require('./core/parsers/book-parser');
      const q = S.modes.book; let activeNewId = null;
      for (const wi of ws.book.items) {
        const savedFiles = (wi.settings && wi.settings.book && Array.isArray(wi.settings.book.files)) ? wi.settings.book.files : null;
        const paths = (savedFiles || [wi.scriptPath]).filter((p) => p && fs.existsSync(p));
        if (!paths.length) continue;
        try {
          const files = paths.map((p) => ({ path: p, text: fs.readFileSync(p, 'utf8') }));
          const parsed = BK.parseBookFiles(files, path.basename(paths[0]).replace(/\.md$/i, ''));
          if (wi.settings && wi.settings.book && wi.settings.book.coverImage) parsed.coverImagePath = wi.settings.book.coverImage;
          const folderKey = parsed.meta.title || path.basename(paths[0]).replace(/\.md$/i, '');
          attachWorkCover(parsed, paths[0], wi.settings && wi.settings.book && wi.settings.book.coverImage);
          const it = { id: newItemId(), parsed, scriptPath: paths[0], outRoot: bookOutRoot(folderKey + '.md', S.preset, paths[0]),
            settings: wi.settings || null, status: (wi.status === 'running' ? 'idle' : (wi.status || 'idle')), ...restoreRunInfo(wi) };
          q.items.push(it); restored++;
          if (wi.id === ws.book.activeId) activeNewId = it.id;
        } catch (e) { log(`출판 복원 실패(${path.basename(paths[0])}): ${e.message}`); }
      }
      q.activeId = activeNewId || (q.items.length ? q.items[q.items.length - 1].id : null);
    }
    S.mode = normMode(ws.mode);   // 흐름 밖(시작 코드) 대입 = 화면 세계만 바꾼다
    for (const w of WORLD.names) WORLD.run(w, syncActiveToS);   // 두 세계 모두 활성 항목 → 미러
    if (restored) log(`♻ 작업 큐 복원: ${restored}개 대본 (${S.mode})`);
    return restored;
  } catch (e) { log('큐 복원 실패: ' + (e && e.message)); return 0; }
}
// 대본(.md) 을 훑어 「H3 섹션명 → 상위 H2 제목」 맵을 만든다.
//   옛 스냅샷에는 h2Title 이 없다(2026-08-20 이전) → 유튜브 타임스탬프가 H3 단위로 잘게 쪼개진다.
//   순서가 아니라 **섹션 이름**으로 잇기 때문에 그 뒤 그룹을 쪼개거나 합쳤어도 맞는다.
function h2MapFromScript(scriptPath) {
  const map = new Map();
  try {
    if (!scriptPath || !fs.existsSync(scriptPath)) return map;
    let h2 = null;
    for (const line of fs.readFileSync(scriptPath, 'utf8').split(/\r?\n/)) {
      const m = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (!m) continue;
      const lv = m[1].length, t = m[2].trim();
      if (lv <= 2) { h2 = t; map.set(t, t); }        // H1/H2 자신도(그 섹션이 곧 그룹인 경우)
      else if (h2 && !map.has(t)) map.set(t, h2);    // H3+ → 상위 H2 (같은 이름이면 처음 것)
    }
  } catch (_) {}
  return map;
}

// 스냅샷 JSON → Project[] 복원 (load-project / open-script 자동복원 공용)
function projectsFromSnapshot(snap) {
  const { Sentence, Group, Project, makeSentenceIder, finalizeGroupIds } = require('./core/project-model');
  const h2map = h2MapFromScript(snap.scriptPath); // 옛 스냅샷의 h2Title 보충용
  // 📝 대본 읽기 메모(`> 📝 …` · 낭독 제외)는 작업본에 없다 — 이어받기(재파싱 없음)에서도 보이게 .md 에서 다시 읽는다(v0.5.66)
  let readerNotes = [], scriptStyle = null, screenCards = null, infoMarks = null, readerParas = null, sceneRaw = null;
  try { if (snap.scriptPath && fs.existsSync(snap.scriptPath)) { const _LP = require('./core/parsers/longform-parser'); const _raw = fs.readFileSync(snap.scriptPath, 'utf8'); readerNotes = _LP.readerNotesOf(_raw); try { readerParas = _LP.readerParasOf(_raw); } catch (_) {} scriptStyle = _LP.scriptStyleOf(_raw); sceneRaw = _raw; { const _mk = require('./core/screen-cards').markersOf(_raw); if (_mk.length) screenCards = _mk; } { const _IC = require('./core/info-cards'); const _sg = _IC.signatureOf(_IC.fromRaw(_raw)); if (_sg.length) infoMarks = _sg; } } } catch (_) {}
  return (snap.projects || []).map((ps) => {
    const sid = makeSentenceIder(); const sentences = []; const groups = [];
    (ps.groups || []).forEach((gs) => {
      const g = new Group({ num: gs.num, sentenceIds: [] });
      // isIntro: 신규 스냅샷은 저장값, 구 스냅샷은 phase 로 폴백(도입부 H2 → phase 에 '도입' 포함)
      const introFlag = gs.isIntro != null ? !!gs.isIntro : /도입/.test(gs.phase || '');
      Object.assign(g, { imagePrompt: gs.imagePrompt, videoPrompt: gs.videoPrompt, phase: gs.phase, title: gs.phase, h2Title: gs.h2Title || h2map.get(gs.phase) || null, mode: gs.mode, isI2V: gs.isI2V, isIntro: introFlag, motionNote: gs.motionNote, imagePath: gs.imagePath, videoPath: gs.videoPath, imageStale: !!gs.imageStale, imagePromptStale: !!gs.imagePromptStale });
      if (gs.look) g.look = gs.look;
      (gs.sentences || []).forEach((ss) => {
        const s = new Sentence({ id: sid(ss.text), num: sentences.length + 1, text: ss.text });
        if (ss.tt) s.ttsText = ss.tt;   // 🇯🇵 루비 읽기(TTS 용) — 작업본만으로 복원해도 한자를 읽기대로 읽게
        s.groupId = g.id; s.ttsAudioPath = ss.ttsAudioPath || null; s.ttsDurationSec = ss.ttsDurationSec || null; s.isIntro = !!ss.isIntro;
        if (ss.chapterMark) s.chapterMark = ss.chapterMark;   // 합친 그룹 안의 챕터 경계(core/group-merge)
        if (ss.speaker) s.speaker = ss.speaker;               // [이름] 대사 — 화자 목소리
        if (Array.isArray(ss.capSpans) && ss.capSpans.length) s.capSpans = ss.capSpans;   // 🎨 줄별·글자별 자막 서식
        if (Array.isArray(ss.capBreaks) && ss.capBreaks.length) s.capBreaks = ss.capBreaks;   // ✂ 사람이 정한 자막 줄 나눔
        if (ss.bc && ss.bc.audio && ss.bc.audio === ss.ttsAudioPath) s.backcheck = ss.bc;   // 🔎 역대조 결과(그 음성 파일에 대한 것일 때만)
        if (ss.q && ss.q.out && ss.q.out === s.ttsAudioPath) s.quiet = ss.q;   // ✂ 쉼 줄인 사본이면 원본을 기억(끄면 원본으로)
        if (ss.cs) s.clipSpeed = ss.cs;   // ⏩ 클립 배속
        if (ss.qo) s.quietOver = ss.qo;   // ✂ 이 클립만의 무음 구간 줄이기
        if (ss.mk) s.marker = true;   // ⚑ 마커
        if (ss.vl != null) s.vol = ss.vl;   // 🔉 볼륨
        if (ss.dn > 0) s.denoise = ss.dn;   // 🔇 노이즈 줄이기
        if (ss.ow) s.voiceOwn = true;   // 🎙 덮어쓴 음성
        if (ss.pa > 0) s.padAfter = ss.pa;   // 🕳 빈 클립
        if (ss.ks) { s.keepSil = true; if (ss.pin) s.pauseIn = ss.pin; }   // 🕳 정지·빈 워드
        if (ss.wt) s.wt = ss.wt;   // 🔤 단어 시각 정렬(열쇠 = 음성 경로·길이·글 — 맞지 않으면 쓰이지 않는다)
        g.sentenceIds.push(s.id); sentences.push(s);
      });
      groups.push(g);
    });
    finalizeGroupIds(groups, sentences);
    const proj = new Project({ sentences, groups });
    Object.assign(proj, { format: ps.format || snap.format || null, aspect: ps.aspect || '16:9', title: ps.title, shortsNum: ps.shortsNum, voice: ps.voice });
    if (ps.aiNoticeRange) proj.aiNoticeRange = ps.aiNoticeRange;
    if (ps.ttsVoice) proj.ttsVoice = ps.ttsVoice;   // 🎙 대본 목소리
    if (ps.spkVoices) proj.spkVoices = ps.spkVoices;   // 🎙 이 대본 화자 목소리
    require('./core/overlay-layers').fromSnap(proj, ps.overlays);   // ➕ 삽입
    if (ps.logoSide === 'left') proj.logoSide = 'left';
    { const lp = require('./core/overlay-layers').normLogoPos(ps.logoPos); if (lp) proj.logoPos = lp; }   // 🏷 끌어 옮긴 자리
    { const lo = require('./core/overlay-layers').normLogoOver(ps.logoOver); if (lo) proj.logoOver = lo; }   // 🏷 로고 넣기/빼기
    { const ca = require('./core/caption-format').mergeAll(ps.capAll, {}); if (ca) proj.capAll = ca; }   // 🌐 모든 자막 서식
    if (ps.dualSub && ps.dualSub.srt) proj.dualSub = { ...ps.dualSub };   // 🌐 이중 자막
    if (readerNotes.length) proj.readerNotes = readerNotes;
    if (readerParas) proj.readerParas = readerParas;   // 📄 대본 읽기 문단(빈 줄 기준 · v0.8.9)
    if (screenCards) proj.screenCards = screenCards;   // 📜 화면 카드 마커(R4) — .md 가 정본
    if (sceneRaw) { const _sd = require('./core/scene-directives').apply(proj, sceneRaw); if (_sd) proj.sceneDirectives = _sd; }   // 🎞 장면 지시 줄(2.0 ㊷) — .md 가 정본(이어받기에서도 다시 얹는다)
    if (infoMarks) proj.infoMarks = infoMarks;   // 📇 정보 카드 표시 줄 서명(v0.8.2) — .md 가 정본
    // 🎨 대본 화풍 — .md 가 정본(작업본에 적힌 값은 .md 를 못 읽을 때만)
    proj.scriptStyle = scriptStyle || (ps && ps.scriptStyle) || null;
    (ps.groups || []).forEach((gs, gi) => { if (gs.visSpan && proj.groups[gi]) require('./core/visual-span').spanFromOrd(proj, proj.groups[gi], gs.visSpan); });
    return proj;
  });
}
// 새로 파싱한 대본 위에 스냅샷의 "작업물"만 덮어쓰기.
//   🔑 그룹번호뿐 아니라 **그룹의 모든 문장 내용이 같을 때만** 프롬프트·자산을 복원한다.
//   번호만 맞추면 앞쪽 문장 삽입/수정 뒤 전혀 다른 장면의 옛 이미지가 붙는다.
function overlaySnapshot(parsed, snap) {
  const { sameGroupContent, sameGroupText, normalizeText } = require('./core/group-freshness');
  let restored = 0, invalidated = 0, resplit = 0;
  const byShorts = new Map();
  (snap.projects || []).forEach((ps) => byShorts.set(ps.shortsNum, ps));
  for (const pr of parsed.projects) {
    const ps = byShorts.get(pr.shortsNum); if (!ps) continue;
    for (const k of ['title', 'aspect', 'voice']) {
      if (ps[k] != null) pr[k] = ps[k];
    }
    if (ps.logoSide === 'left') pr.logoSide = 'left';   // 🏷 로고 자리
    { const lp = require('./core/overlay-layers').normLogoPos(ps.logoPos); if (lp) pr.logoPos = lp; }   // 🏷 끌어 옮긴 자리
    { const lo = require('./core/overlay-layers').normLogoOver(ps.logoOver); if (lo) pr.logoOver = lo; }   // 🏷 로고 넣기/빼기
    { const ca = require('./core/caption-format').mergeAll(ps.capAll, {}); if (ca) pr.capAll = ca; }   // 🌐 모든 자막 서식(문장이 바뀌어도 대본 서식은 그대로)
    if (ps.dualSub && ps.dualSub.srt) pr.dualSub = { ...ps.dualSub };   // 🌐 이중 자막(대본 단위 — 글이 바뀌어도 그대로)
    if (ps.ttsVoice) pr.ttsVoice = ps.ttsVoice;         // 🎙 대본 목소리(대본이 바뀌어도 이 대본의 선택은 그대로)
    if (ps.spkVoices) pr.spkVoices = ps.spkVoices;       // 🎙 이 대본 화자 목소리(화자 이름 기준 — 문장이 바뀌어도 그대로)
    // ➕ 삽입 — 문장 수가 같을 때만 순번 그대로 되살린다(대본이 크게 바뀌면 엉뚱한 구간에 올라간다)
    if (Array.isArray(ps.overlays) && ps.overlays.length) {
      const nOld = (ps.groups || []).reduce((a, g) => a + ((g.sentences || []).length), 0);
      if (nOld === pr.sentences.length) require('./core/overlay-layers').fromSnap(pr, ps.overlays);
      else log(`⚠ 대본 문장 수가 바뀌어(${nOld} → ${pr.sentences.length}) ➕ 삽입 ${ps.overlays.length}개를 다시 걸어야 합니다`);
    }
    const gmap = new Map(); (ps.groups || []).forEach((gs) => gmap.set(gs.num, gs));
    for (const g of pr.groups) {
      const gs = gmap.get(g.num); if (!gs) continue;
      const sents = pr.getSentencesOfGroup(g);
      // 🔢 글은 그대로이고 문장 경계만 달라졌으면(v0.8.10 소수점 — 옛 「3.」/「5배…」 → 「3.5배…」) 그림·프롬프트는 이어받는다.
      const reSplit = !sameGroupContent(sents, gs.sentences || []) && sameGroupText(sents, gs.sentences || []);
      if (reSplit) resplit++;
      if (!reSplit && !sameGroupContent(sents, gs.sentences || [])) {
        // 새 파싱본의 대본 내 프롬프트는 보존한다. 프롬프트가 없다면 autoFillPrompts 가 현재 문장으로 새로 만든다.
        g.imageStale = true;
        g.imagePromptStale = !g.imagePrompt || !g.imagePrompt.trim(); // .md 에 새 프롬프트가 있으면 그것이 최신
        g.imageCleared = true; // 이전 프롬프트 캐시가 이 그룹에 되살아나는 것도 차단
        invalidated++;
        continue;
      }
      const normPrompt = (t) => String(t || '').replace(/\s+/g, ' ').trim();
      const sourcePromptChanged = !!normPrompt(g.imagePrompt) && normPrompt(g.imagePrompt) !== normPrompt(gs.imagePrompt);
      if (sourcePromptChanged) {
        // 문장은 같아도 .md 의 명시 프롬프트가 바뀌었다면 옛 이미지/프롬프트를 복원하지 않는다.
        g.imageStale = true; g.imagePromptStale = false; g.imageCleared = true; invalidated++;
      } else {
        if (gs.imagePrompt != null) g.imagePrompt = gs.imagePrompt;
        if (gs.videoPrompt != null) g.videoPrompt = gs.videoPrompt;
        if (gs.motionNote != null) g.motionNote = gs.motionNote;
        if (gs.videoCleared) g.videoCleared = true;
        if (gs.imageCleared) g.imageCleared = true;  // ✕ 삭제·이상 폐기 표시 복원 — 없으면 캐시가 되살린다
        // 📎 직접 첨부 표시 복원 — 없으면 재시작 후 sweep 이 사용자 그림을 판정해 지운다
        if (gs.userImage) g._userImage = gs.userImage;
        if (gs.userVideo) g._userVideo = gs.userVideo;
        if (gs.imagePath && fs.existsSync(gs.imagePath)) { g.imagePath = gs.imagePath; g.imageStatus = 'done'; restored++; }
        if (gs.videoPath && fs.existsSync(gs.videoPath)) { g.videoPath = gs.videoPath; g.videoStatus = 'done'; }
      }
      // 문장 짝 — 보통은 순번 그대로. 경계만 달라진 그룹은 같은 글끼리 앞으로만 짝짓는다(합쳐진 문장은 짝이 없어 음성을 새로 만든다).
      let pairs = (gs.sentences || []).map((ss, i) => [ss, sents[i]]);
      if (reSplit) {
        pairs = []; let k = 0;
        for (const s of sents) {
          const at = (gs.sentences || []).findIndex((ss, i) => i >= k && normalizeText(ss.text) === normalizeText(s.text));
          if (at >= 0) { pairs.push([gs.sentences[at], s]); k = at + 1; }
        }
      }
      pairs.forEach(([ss, s]) => {
        if (!s) return;
        if (ss.text && s.text && ss.text.trim() !== s.text.trim()) return; // 대본 문장이 바뀜 → TTS 복원 skip
        // 🇯🇵 루비 읽기만 바뀜(大夫《たいふ》→《だゆう》 — 화면 글자는 같다) → 옛 음성은 옛 읽기다. 이어받지 않는다(v0.9.62)
        if ((ss.tt || null) !== (s.ttsText || null)) return;
        if (Array.isArray(ss.capSpans) && ss.capSpans.length && ss.text === s.text) s.capSpans = ss.capSpans;   // 🎨 자막 서식(글자 위치 기준이라 글이 같을 때만)
        if (Array.isArray(ss.capBreaks) && ss.capBreaks.length && ss.text === s.text) s.capBreaks = ss.capBreaks;   // ✂ 줄 나눔(같은 이유)
        if (ss.bc && ss.bc.audio && ss.bc.audio === ss.ttsAudioPath && ss.text === s.text) s.backcheck = ss.bc;   // 🔎 역대조 결과(같은 문장·같은 음성일 때만)
        if ((ss.speaker || null) !== (s.speaker || null)) return; // 🎭 화자가 바뀜(대본에 [이름] 을 붙이거나 뗌) → 옛 목소리 음성을 쓰지 않는다
        if (ss.ttsAudioPath && fs.existsSync(ss.ttsAudioPath)) { s.ttsAudioPath = ss.ttsAudioPath; s.ttsDurationSec = ss.ttsDurationSec || null; if (ss.q && ss.q.out === ss.ttsAudioPath) s.quiet = ss.q; }
        if (ss.cs && ss.text === s.text) s.clipSpeed = ss.cs;   // ⏩ 클립 배속(같은 문장일 때만)
        if (ss.qo && ss.text === s.text) s.quietOver = ss.qo;   // ✂ 이 클립만의 무음 구간 줄이기(같은 문장일 때만)
        if (ss.mk && ss.text === s.text) s.marker = true;   // ⚑ 마커(같은 문장일 때만)
        if (ss.vl != null && ss.text === s.text) s.vol = ss.vl;   // 🔉 볼륨(같은 문장일 때만)
        if (ss.dn > 0 && ss.text === s.text) s.denoise = ss.dn;   // 🔇 노이즈 줄이기(같은 문장일 때만)
        if (ss.ow && ss.text === s.text) s.voiceOwn = true;   // 🎙 덮어쓴 음성(같은 문장일 때만)
        if (ss.pa > 0 && ss.text === s.text) s.padAfter = ss.pa;   // 🕳 빈 클립(같은 문장일 때만)
        if (ss.ks && ss.text === s.text) { s.keepSil = true; if (ss.pin) s.pauseIn = ss.pin; }   // 🕳 정지·빈 워드(같은 문장일 때만)
        if (ss.wt && ss.text === s.text) s.wt = ss.wt;   // 🔤 단어 시각 정렬(같은 문장일 때만 — 열쇠가 다시 걸러 준다)
      });
    }
  }
  return { restored, invalidated, resplit };
}

// ── 📥 자산 이어받기 (통합본) ─────────────────────────────────────────
//   통합대본('> 📥 자산출처:' 메타를 가진 .md)이 각 부의 **이미 만들어진** TTS·이미지·비디오를 물려받는다.
//   자세한 배경·함정은 core/merge-assets.js 머리말과 docs/통합본-자산이어받기-계획.md 참조.
//   🔑 여기서 하는 일은 **복사 + 경로/길이 주입**뿐이다. 그 다음(🎤/🖼/🎬/⏱/💾)은 기존 코드가 무수정으로 한다.
const MERGE_MIN_RATE = 0.95;  // 문장 매칭률 게이트 — 이 밑이면 멈추고 물어본다(계획서 §5-1)

/** 통합대본에 자산출처 메타가 있는가 (파싱본 → 대본 파일을 읽어 확인) */
function scriptHasAssetSources(scriptPath) {
  try { return require('./core/merge-assets').fileHasAssetSources(scriptPath); } catch { return false; }
}
/** 아직 음성이 없는 문장 수 / 전체 — 자동 실행 여부 판단용 */
function _missingAudioRatio(parsed) {
  let total = 0, missing = 0;
  for (const pr of (parsed && parsed.projects) || []) {
    for (const s of pr.sentences) {
      total++;
      if (!ttsFileOk(s.ttsAudioPath)) missing++;   // 🔑 '있지만 비어 있는' 파일도 없는 것으로 본다(컷857 계열)
    }
  }
  return total ? missing / total : 0;
}

/**
 * 자산 이어받기 실행.
 * @param {object} o.parsed  대상(통합대본) 파싱본 — 제자리에서 경로·길이가 주입된다
 * @param {string} o.scriptPath  통합대본 .md
 * @param {string} o.outRoot  통합대본 출력 루트
 * @param {boolean} o.confirmed  게이트를 이미 통과(사용자 승인)했는가
 * @param {boolean} o.dryRun  복사하지 않고 매칭만(검증용)
 */
async function runMergeAssets(o = {}) {
  const MA = require('./core/merge-assets');
  const parsed = o.parsed, scriptPath = o.scriptPath, outRoot = o.outRoot;
  if (!parsed || !scriptPath) return { ok: false, error: '대본이 열려 있지 않습니다.' };
  let text = '';
  try { text = fs.readFileSync(scriptPath, 'utf8'); } catch (e) { return { ok: false, error: `대본을 읽을 수 없습니다: ${e.message}` }; }
  const sources = MA.parseAssetSources(text);
  if (!sources.length) return { ok: false, error: '이 대본에는 「> 📥 자산출처:」 줄이 없습니다.' };

  const preset = S.preset || P.getPreset(null);
  const th = presetThresholds(preset);
  log(`📥 자산 이어받기 — 자산출처 ${sources.length}개 조사…`);

  // 통합대본 basename 이 소스와 겹치면 스냅샷(.smproj)이 서로 덮인다(계획서 §6-7).
  const myBase = path.basename(scriptPath).replace(/\.md$/i, '');
  for (const src of sources) {
    if (path.basename(String(src.scriptPath || '')).replace(/\.md$/i, '') === myBase) {
      log(`   ⚠ 통합대본 파일명이 소스와 같습니다(${myBase}) — 작업본 스냅샷이 서로 덮어씁니다. 파일명을 바꾸세요.`);
    }
  }

  const parseSource = (p) => {
    const r = P.parseScript(p, 'longform', th);
    const q = r.projects[0];
    return { sentences: q.sentences, groups: q.groups };
  };
  const index = MA.buildSourceIndex(sources, parseSource, { log });

  // 롱폼은 프로젝트 1개지만, 여러 편이어도 순서대로 이어서 매칭한다(색인 커서가 전역이라 그대로 성립).
  const results = [];
  let sTotal = 0, sMatched = 0;
  for (const pr of parsed.projects) {
    const sm = MA.matchSentences(pr.sentences, index);
    const gm = MA.matchGroups(pr.groups, index);
    const rep = MA.buildReport(pr, sm, gm, index);
    results.push({ pr, sm, gm, rep });
    sTotal += rep.sentences.total; sMatched += rep.sentences.matched;
  }
  const rate = sTotal ? sMatched / sTotal : 1;
  const report = results[0] ? results[0].rep : null;
  log(`📥 매칭 결과 — ${MA.formatReport(results[0].rep).split('\n').join(' · ')}`);

  // ── 게이트(계획서 §5-1) ── 이게 없으면 오탈자 하나가 조용히 수 시간짜리 재합성으로 이어진다.
  if (rate < MERGE_MIN_RATE && !o.confirmed) {
    return { ok: false, needsConfirm: true, rate, report, sources: index.srcStats };
  }
  if (o.dryRun) return { ok: true, dryRun: true, rate, report, sources: index.srcStats };

  const MU = require('./core/media-utils');
  const probeDur = async (f) => { try { return await MU.getMediaDuration(f); } catch { return null; } };
  const retry = (fn, what) => P.retryFs(fn, what, log, () => S.abort);

  const totals = { audio: 0, images: 0, videos: 0, probed: 0, copyFailed: [], noDuration: [], aborted: false };
  for (const r of results) {
    const dirs = shortsDirs(outRoot, r.pr.shortsNum);
    const c = await MA.copyIntoWorkdirs(r.pr, r.sm, r.gm, dirs, {
      log, retryFs: retry, probeDur, abortSignal: () => S.abort,
      onProgress: (n, all) => log(`   … 음성 ${n}/${all} 복사`),
    });
    totals.audio += c.audio; totals.images += c.images; totals.videos += c.videos; totals.probed += c.probed;
    totals.copyFailed.push(...c.copyFailed); totals.noDuration.push(...c.noDuration);
    if (c.aborted) totals.aborted = true;
  }
  log(`📥 자산 이어받기 완료 — 음성 ${totals.audio} · 이미지 ${totals.images} · 비디오 ${totals.videos} 연결`
    + (totals.probed ? ` (길이 실측 ${totals.probed}개)` : ''));
  if (totals.copyFailed.length) log(`   ⚠ 복사 실패 ${totals.copyFailed.length}개 (컷 ${totals.copyFailed.slice(0, 12).join(', ')}) — 그 문장은 새로 합성됩니다.`);
  if (totals.noDuration.length) log(`   ⚠ 길이를 잴 수 없어 연결하지 않은 음성 ${totals.noDuration.length}개 — 새로 합성됩니다(길이 없이 넘기면 타임라인이 깨집니다).`);
  const stillMissingImg = results.reduce((a, r) => a + r.rep.missingGroups.length, 0);
  if (stillMissingImg) log(`   🖼 이미지 ${stillMissingImg}개는 새로 생성됩니다 — 「⚡ 만들기」 시 캐시/엔진이 채웁니다.`);
  if (totals.aborted) log('   ⏹ 중단됨 — 「📥 이어받기」를 다시 누르면 이어서 연결합니다.');

  return { ok: true, rate, report, sources: index.srcStats, copied: totals };
}

/** 자산 이어받기 결과 팝업(게이트 확인 포함). 승인되면 다시 실행한다. */
async function mergeAssetsInteractive(opts = {}) {
  const MA = require('./core/merge-assets');
  let r = await runMergeAssets({ parsed: S.parsed, scriptPath: S.scriptPath, outRoot: S.outRoot });
  if (r.needsConfirm) {
    const body = `문장 매칭률이 ${(r.rate * 100).toFixed(1)}% 로 낮습니다(기준 ${MERGE_MIN_RATE * 100}%).\n\n`
      + MA.formatReport(r.report)
      + '\n\n통합대본의 문장이 원본과 한 글자라도 다르면 매칭에서 빠지고 **새로 합성**됩니다.\n'
      + '그대로 진행하면 빠진 문장은 전부 새로 만들어집니다.';
    const res = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['취소', '그래도 진행'], defaultId: 0, cancelId: 0,
      title: '자산 이어받기 — 매칭률이 낮습니다', message: '이어받기를 계속할까요?', detail: body,
    });
    if (res.response !== 1) { log('📥 자산 이어받기 취소 — 통합대본의 문장을 원본과 맞춘 뒤 다시 시도하세요.'); return r; }
    r = await runMergeAssets({ parsed: S.parsed, scriptPath: S.scriptPath, outRoot: S.outRoot, confirmed: true });
  }
  if (r.ok && !opts.quiet) {
    try {
      await dialog.showMessageBox(win, {
        type: 'info', buttons: ['확인'], title: '📥 자산 이어받기 완료',
        message: `음성 ${r.copied.audio}개 · 이미지 ${r.copied.images}개 · 비디오 ${r.copied.videos}개를 이어받았습니다.`,
        detail: MA.formatReport(r.report),
      });
    } catch {}
  } else if (!r.ok && !r.needsConfirm) {
    log(`📥 자산 이어받기 실패: ${r.error}`);
  }
  if (r.ok) { storeActive(); pushDtoUpdate(); writeSnapshotSync(); }
  return r;
}

// 🔄 대본 다시 읽기 — 스냅샷을 무시하고 .md 를 새로 파싱한다(자산은 overlay 로 유지).
//   해시 판정(위)이 정상이면 누를 일이 없지만, 판정이 어떤 이유로든 어긋났을 때 빠져나올 길을 남긴다.
ipcMain.handle('reload-script', async () => {
  if (!S.parsed || !S.scriptPath) throw new Error('대본을 먼저 여세요.');
  if (!fs.existsSync(S.scriptPath)) throw new Error(`대본 파일을 찾을 수 없습니다 — ${S.scriptPath}`);
  const { parsed, note } = buildParsedForScript(S.scriptPath, currentMode(), S.preset, { force: true });
  S.parsed = parsed;
  applyIntroFromScript(S.parsed, S.scriptPath, currentMode());
  storeActive();
  log(note || '♻ 대본 다시 읽기 — 새로 파싱했습니다');
  log(`편수 ${S.parsed.projects.length} · ${S.parsed.fileTitle}`);
  scheduleAutoSave();   // 새 해시로 스냅샷을 갱신해 다음에 열 때도 이 상태가 이어진다
  pushDtoUpdate();
  return currentDTO();
});

// ── 🔁 밖에서 .md 가 바뀌면 자동으로 다시 읽는다 (로이 2026-09-25, v0.5.39) ─────────────
//   앱을 켜 둔 채 메모장·Claude 세션에서 대본을 고치면 앱은 몰랐다(「🔄 대본 다시 읽기」를 눌러야 했다 — 그 버튼은 뺐다).
//   🔑 fs.watch 가 아니라 **1.5초 간격 비동기 stat** — 구글드라이브(G:)에서는 fs.watch 이벤트가 오지 않거나 두 번 온다.
//   🔑 판정 = **파일 해시 ≠ 앱이 마지막으로 파싱·저장한 해시(_srcHash)**. 앱 안 수정(edit-sentences)은 쓰자마자 새 해시를 심으므로
//      절대 다시 읽기를 부르지 않는다. 해시는 mtime·크기가 바뀌었을 때만 계산한다(평소 비용 = stat 한 번).
//   🔑 쓰는 도중을 읽지 않게 **mtime 이 한 틱(1.5초) 그대로일 때** 읽는다. 큐의 다른 대본으로 바꾸면 그 대본도 즉시 한 번 대조한다.
//   ⚠ **작업 중(음성·이미지·영상·만들기 · 레인 대기 포함)에는 다시 읽지 않고 미룬다** — 도는 작업이 쥔 파싱본을 바꿔치기하면 대본이 섞인다.
//   다시 읽기 = 지금 상태를 스냅샷으로 먼저 쓰고 → 「대본 수정 감지」 경로(buildParsedForScript) — 문장이 같은 그룹의 음성·이미지는 그대로 복원된다.
const _extWatch = { path: '', mtime: 0, size: 0, changedAt: 0, deferLogged: false, running: false };
function _jobsBusy() {
  if (_awake.n > 0) return true;
  try { return Object.values(_lanePending).some((n) => n > 0); } catch { return false; }
}
async function checkExternalScriptChange() {
  const W = _extWatch;
  if (W.running) return;
  const p = S.scriptPath;
  if (!p || !S.parsed || S.parsed.kind === 'book' || currentMode() !== 'longform') return;
  // 🔴 이 대본·이 파싱본으로 시작한 대조다 — stat 을 기다리는 사이 큐에서 다른 대본을 고르면 **다른 대본의 해시와 비교해**
  //   멀쩡한 대본을 「밖에서 바뀜」으로 다시 읽고, 그 결과를 **지금 활성인 다른 대본 칸에 넣었다**(2026-09-25 [고전_0907]·[고전_0908]
  //   그림 36개가 「새 이미지 필요」가 된 사고 — 대본 4개를 3초 안에 번갈아 골랐다). 기다린 뒤 바뀌었으면 이번 틱은 버린다.
  const parsed0 = S.parsed;
  const same = () => S.scriptPath === p && S.parsed === parsed0;
  let st;
  try { st = await fs.promises.stat(p); } catch { return; }   // G: 가 잠깐 사라지면 다음 틱에 다시 본다
  if (!same()) return;
  const fresh = W.path !== p;
  if (fresh) { W.path = p; W.mtime = st.mtimeMs; W.size = st.size; W.changedAt = Date.now() - 2000; W.deferLogged = false; }
  else if (st.mtimeMs !== W.mtime || st.size !== W.size) { W.mtime = st.mtimeMs; W.size = st.size; W.changedAt = Date.now(); return; }
  else if (!W.changedAt) return;   // 바뀐 적 없음
  if (Date.now() - W.changedAt < 1400) return;   // 아직 쓰는 중일 수 있다
  const known = parsed0._srcHash;
  if (!known) { W.changedAt = 0; return; }     // 해시를 모르는 파싱본 — 헛다시읽기 대신 기준만 잡는다
  const h = scriptHash(p);
  if (!same()) return;
  if (!h || h === known) { W.changedAt = 0; W.deferLogged = false; return; }
  if (_jobsBusy()) {
    if (!W.deferLogged) { log('🔁 대본(.md)이 밖에서 바뀌었습니다 — 지금 작업이 끝나면 자동으로 다시 읽습니다.'); W.deferLogged = true; }
    return;   // changedAt 을 남겨 두어 다음 틱에 다시 본다
  }
  W.running = true;
  try {
    if (!same()) return;
    try { writeSnapshotSync(); } catch (_) {}   // 방금까지의 음성·이미지·편집을 먼저 저장 → 새 파싱에 그대로 얹힌다
    const { parsed, note } = buildParsedForScript(p, currentMode(), S.preset);
    if (!same()) return;   // 파싱하는 사이 바뀌었으면 넣지 않는다(다른 대본 칸을 덮는다)
    S.parsed = parsed;
    applyIntroFromScript(S.parsed, p, currentMode());
    storeActive();
    log(`🔁 밖에서 바뀐 대본(.md)을 자동으로 다시 읽었습니다 — ${path.basename(p)}` + (note ? ` · ${note.replace(/^♻\s*/, '')}` : ''));
    scheduleAutoSave();
    pushDtoUpdate();
    try { win && win.webContents.send('script-reloaded', { path: p }); } catch (_) {}
  } catch (e) {
    log(`⚠ 밖에서 바뀐 대본을 다시 읽지 못했습니다 — ${e.message}`);
  } finally {
    W.changedAt = 0; W.deferLogged = false; W.running = false;
  }
}
setInterval(() => { checkExternalScriptChange().catch(() => {}); }, 1500).unref?.();
// 📖 출판 원고(.md)가 밖에서 바뀌면 자동으로 다시 읽는다(로이 2026-10-02: 출판 세션이 제1권.md 를 13회로 늘리는 동안 앱은 옛 4회 판을 쥐고 「59쪽·책등 4.85mm」로 표시했다 —
//   롱폼 감시(checkExternalScriptChange)는 book 을 일부러 빼 뒀고 출판용은 없었다). 파일 크기·수정 시각이 1.4초 동안 안 변하면(쓰는 중이 아니면) 다시 읽고 미리보기를 갱신한다.
const _bookWatch = { key: '', sig: '', changedAt: 0, changedFirst: 0, running: false };
let _bookRebuiltAt = 0;   // 앱 자신이 원고를 고치고 다시 읽은 시각(rebuildBook) — 그 변화는 감시가 또 읽지 않는다
async function checkExternalBookChange() {
  if (_bookWatch.running) return;
  await WORLD.run('book', async () => {
    if (!S.parsed || S.parsed.kind !== 'book') { _bookWatch.key = ''; return; }
    const paths = bookFilePaths();
    if (!paths.length) return;
    let sig = '';
    try { for (const p of paths) { const st = await fs.promises.stat(p); sig += `${p}:${Math.round(st.mtimeMs)}:${st.size};`; } } catch { return; }   // G: 순간 소실은 다음 틱에
    const key = paths.join('|');
    if (_bookWatch.key !== key) { _bookWatch.key = key; _bookWatch.sig = sig; _bookWatch.changedAt = 0; return; }
    if (sig !== _bookWatch.sig) { _bookWatch.sig = sig; _bookWatch.changedAt = Date.now(); if (!_bookWatch.changedFirst) _bookWatch.changedFirst = Date.now(); return; }
    if (!_bookWatch.changedAt || Date.now() - _bookWatch.changedAt < 1400) return;
    const first = _bookWatch.changedFirst; _bookWatch.changedAt = 0; _bookWatch.changedFirst = 0;
    if (_bookRebuiltAt >= first - 300) return;   // 앱 안에서 고친 것(그 직후 rebuildBook 이 이미 다시 읽었다)
    if (_bookRegBusy) return;   // 등록 도우미가 도는 중엔 건드리지 않는다
    _bookWatch.running = true;
    try {
      const before = S.parsed;
      const manual = before.coverImagePath;
      rebuildBook();
      attachWorkCover(S.parsed, paths[0], manual);   // 메타 「표지파일」 이 바뀌었을 수 있다
      const chapters = S.parsed.parts.reduce((n, p) => n + p.chapters.length, 0);
      log(`🔁 원고(.md)가 밖에서 바뀌어 다시 읽었습니다 — ${path.basename(paths[0])} · 장 ${chapters}개 · 각주 ${Object.keys(S.parsed.footnotes || {}).length}개`);
      pushDtoUpdate();
    } catch (e) { log('⚠ 밖에서 바뀐 원고를 다시 읽지 못했습니다 — ' + e.message); }
    finally { _bookWatch.running = false; }
  });
}
setInterval(() => { checkExternalBookChange().catch(() => {}); }, 1500).unref?.();

// 수동 재실행 — 헤더 「📥 이어받기」 버튼.
ipcMain.handle('merge-prefill', async () => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  S.abort = false;
  await withAwake('자산 이어받기', () => mergeAssetsInteractive({}));
  return currentDTO();
});

// 프로젝트 저장/불러오기 (대본 1개 기준 스냅샷)
// 저장 전용 폴더 — 작업(.smproj.json)·큐(.pmqueue.json) 파일만 모임. 전체삭제 대상. (자동이어받기 projects/ 와 분리)
function savesDir() { const d = path.join(workspaceDir(), 'saves'); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; }
function _saveStamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; }
ipcMain.handle('save-project', async () => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  writeSnapshotSync(); // 자동이어받기(projects/) 최신화는 유지
  const snap = buildSnapshot();
  if (!snap) throw new Error('저장 실패 — 로그를 확인하세요.');
  const base = (_safeFolder(S.parsed.fileTitle || 'project') || 'project').slice(0, 50);
  const file = path.join(savesDir(), `작업_${base}_${_saveStamp()}.smproj.json`);
  try { fs.writeFileSync(file, JSON.stringify(snap, null, 2), 'utf8'); } catch (e) { throw new Error('저장 실패: ' + e.message); }
  log(`💾 작업 저장: ${path.basename(file)}`);
  return { file };
});
ipcMain.handle('load-project', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], defaultPath: savesDir(), filters: [{ name: '프라이밍 롱폼 작업', extensions: ['smproj.json', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const snap = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  if (snap.mode && snap.mode !== 'longform' && snap.mode !== 'book') {
    log(`⛔ 이 작업 파일은 제거된 모드(${snap.mode})의 것입니다 — 불러올 수 없습니다.`);
    return null;
  }
  const projects = projectsFromSnapshot(snap);
  S.scriptPath = snap.scriptPath; S.outRoot = snap.outRoot;
  S.mode = 'longform';
  WORLD.setView('longform');
  const fmt = 'longform';
  for (const pr of projects) { pr.mode = S.mode; if (!pr.format) pr.format = fmt; }
  S.parsed = { fileTitle: snap.fileTitle, meta: snap.meta, projects, format: fmt, mode: S.mode };
  addItem(S.parsed, S.scriptPath, S.outRoot); // 현재 모드 큐에 추가 + 활성화
  log(`📂 프로젝트 불러오기(${S.mode}): ${r.filePaths[0]}`);
  return { dto: P.toDTO(S.parsed), scriptPath: S.scriptPath, outRoot: S.outRoot, mode: S.mode, queue: queueDTO() };
});

// ⚡ 전체 만들기 — TTS + 이미지 동시 → I2V 영상 → .vrew → 출력폴더 열기
// 전체 제작 코어 — 현재 활성 대본(S.parsed/S.outRoot)에 대해 TTS→이미지→영상→.vrew.
//   make-all(단건)·run-batch(순차 큐)가 공용. opts.openVrew 로 .vrew 자동열기만 제어(탐색기는 열지 않음).
// 📊 롱폼 제작 진행 팝업(v0.6.44 · 로이 2026-10-02) — 문장·그림·영상 개수를 1초마다 'make-progress' 로 보낸다.
//   셈은 core/make-progress 한 곳(메모리 필드만 — fs 안 건드림). 단계 표시는 runMakeAllBody 안에서 _mk.begin/end.
//   🔑 끝(완료·중단·예외)은 runMakeAllCore 의 finally 한 곳에서 닫는다 — 예외로 빠져도 팝업이 「진행 중」에 갇히지 않게.
let _mk = null;
let _orderStageHook = null;   // 🤖 무인 실행 — 제작 단계가 바뀔 때(tts·image·video·out) 진행 신호에 적는다
// 📺 2.0 주문의 렌더 규격(⑯ 출력 · ⑰ 그림 확대) — runOrderHeadless 만 채운다(null = 회원·채널사업부 렌더 그대로). renderUploadMp4 가 읽고 결과(result)를 적는다.
let _orderRender = null;
let _mkQueuePos = null;   // run-batch 가 { idx, total } 을 적는다(단건 제작이면 null)
function resetWorkAbort() {
  const ctx = workContext.getStore();
  if (ctx && ctx.epoch !== workAbortEpoch) throw new Error('작업 중단됨');
  if (!ctx) S.abort = false;
}
function startWorkClock(it) {
  if (!it) return;
  const n = workClocks.get(it) || 0;
  if (!n) { it.status = 'running'; markItemRun(it, 'start'); }
  workClocks.set(it, n + 1);
}
function endWorkClock(it, phase) {
  if (!it) return;
  const n = Math.max(0, (workClocks.get(it) || 1) - 1);
  workClocks.set(it, n);
  if (phase !== 'done') it.status = phase === 'aborted' ? 'interrupted' : 'failed';
  if (!n) {
    if (it.status === 'running' || (it.status === 'done' && !it.run?.completed)) it.status = 'idle';
    markItemRun(it, 'end');
  } else pushQueueUpdate();
}
async function runTrackedAction(channel, args, fn) {
  if (!S.parsed || !S.parsed.projects) return fn();
  const [stage, label, queued] = WORK_ACTIONS.ACTIONS[channel];
  if (stage === 'video' && args.perItem) { const r = _itemRange(activeItem()?.settings || {}, S.parsed); args = {...args, fromNum:r.fromNum, toNum:r.toNum, vidSel:r.sel || ''}; }
  const projects = WORK_ACTIONS.scope(S.parsed.projects, args);
  const it = activeItem(), epoch = workAbortEpoch;
  const skip = Object.fromEntries(['tts', 'image', 'video', 'out'].filter(k => k !== stage).map(k => [k, '이번 작업 제외']));
  const prog = _mkStart(projects, {fromNum: args.fromNum, toNum: args.toNum, sel: args.vidSel || ''}, label + ' · ' + (S.parsed.fileTitle || ''), skip);
  prog.st.kind = stage; prog.st.actionLabel = label;
  if (args.groupNum != null) prog.st.focus = {sn:args.shortsNum, group:args.groupNum};
  let started = false, phase = 'error', error = '';
  const start = () => {
    if (epoch !== workAbortEpoch) throw new Error('작업 중단됨 — 대기 중인 작업도 취소했습니다');
    if (started) return;
    started = true; S.abort = false;
    prog.st.startedAt = Date.now(); prog.note(''); prog.begin(stage);
    startWorkClock(it);
  };
  if (queued) prog.note('앞선 작업이 끝나기를 기다리는 중');
  try {
    if (!queued) start();
    const result = await workContext.run({start, epoch}, fn);
    if (S.abort || epoch !== workAbortEpoch) throw new Error('작업 중단됨 — 완료된 자산은 보존했습니다');
    if (result && (result.ok === false || result.error)) throw new Error(result.error || '작업을 완료하지 못했습니다');
    if (stage === 'tts' && projects.some(p => p.sentences.some(x => (!p._progressSentenceIds || p._progressSentenceIds.has(x.id)) && (!x.ttsAudioPath || !fs.existsSync(x.ttsAudioPath))))) throw new Error('음성이 없는 문장이 남아 있습니다');
    if (stage === 'image' && projects.some(p => missingVisualGroups(p).length)) throw new Error('이미지가 없는 그룹이 남아 있습니다');
    if (stage === 'video' && args.engine !== 'none' && projects.some(p => rangeNums(p, args.fromNum, args.toNum, args.vidSel).some(n => !hasVideoFile(p.groups.find(g => g.num === n) || {})))) throw new Error('비디오가 없는 그룹이 남아 있습니다');
    if (channel === 'export-vrew' && (!result?.outs?.length || result.outs.length < projects.length)) throw new Error('최종 출력을 완료하지 못했습니다');
    if (channel === 'export-vrew' && args.outTarget === 'mp4' && normOutMode(args.outMode) === 'full' && result.outs.some(x => !x.mp4Path)) throw new Error('MP4 출력을 완료하지 못했습니다');
    phase = 'done';
    return result;
  } catch (e) {
    phase = S.abort || epoch !== workAbortEpoch ? 'aborted' : 'error'; error = e.message;
    throw e;
  } finally {
    prog.stop(phase, error);
    if (started) { if (it?.run) it.run.completed = false; endWorkClock(it, phase); }
    pushDtoUpdate();
  }
}
let _mkSerial = 0;
const _mkReports = new Map();
function _mkStart(projects, range, title, skip) {
  const MP = require('./core/make-progress');
  const _wst = WORLD.store && WORLD.store();
  const st = MP.create({ title, queue: _mkQueuePos, skip, itemId: (_wst && _wst.item && _wst.item.id) || (activeItem() && activeItem().id) || null });
  st.operationId = ++_mkSerial;
  const send = () => {
    try {
      const snap = MP.snapshot(st, projects, range);
      if (st.phase === 'running') _mkReports.set(st.operationId, snap); else _mkReports.delete(st.operationId);
      const jobs = [..._mkReports.values()].sort((a,b) => b.operationId - a.operationId);
      const live = jobs.filter(j => Object.values(j.stages).some(x => x.state === 'run'));
      const shown = live[0] || jobs[0] || snap;
      if (win && !win.isDestroyed()) win.webContents.send('make-progress', {...shown, jobs: jobs.map(j => ({operationId:j.operationId, title:j.title, phase:j.phase, sent:j.sent, image:j.image, video:j.video}))});
      _inboxOnMake(shown);   // 📥 progress.json(화면 밖 사본)
    } catch {}
  };
  const timer = setInterval(send, 1000);
  send();
  return {
    st,
    begin(k) { MP.begin(st, k, (MP.count(projects, range)[k === 'tts' ? 'sent' : k] || {}).done || 0); send(); if (_orderStageHook) { try { _orderStageHook(k); } catch (_) {} } },
    end(k) { MP.end(st, k); send(); },
    skip(k, note) { MP.skipStage(st, k, note); send(); },
    note(t) { st.outNote = t || ''; },
    stop(phase, err) { clearInterval(timer); st.phase = phase; st.error = err || ''; st.endedAt = Date.now(); for (const k of MP.STAGES) if (st.stages[k].state === 'run' && phase === 'done') MP.end(st, k); send(); },
  };
}
async function runMakeAllCore(opts = {}) {
  // 중단 플래그는 작업 시작 시에만 해제한다. 서버 연결을 기다리는 중의 중단 요청은 보존한다.
  if (!opts._fromQueue) S.abort = false;
  const it = activeItem();
  startWorkClock(it);
  let phase = 'error', error = '';
  try {
    const result = await runMakeAllBody(opts);
    if (S.abort) throw Object.assign(new Error('제작 중단됨 — 완료된 자산을 보존했습니다'), { code: 'MAKE_ABORTED' });
    if (!result || !result.completed) throw new Error('제작이 마무리되지 않았습니다');
    phase = 'done';
    if (it) { it.status = 'done'; it.run.completed = (workClocks.get(it) || 1) === 1; }
    _inboxItemEnd(it, 'ok');   // 📥 받은 편이면 쪽지를 처리됨으로(업로드가 줄 서 있으면 끝난 뒤) — 로이가 ⚡ 로 직접 만든 경우도
    return result;
  } catch (e) {
    const aborted = S.abort || e.code === 'MAKE_ABORTED';
    phase = aborted ? 'aborted' : 'error'; error = e.message;
    if (it) it.status = aborted ? 'interrupted' : 'failed';
    if (aborted) e.code = 'MAKE_ABORTED';
    throw e;
  } finally {
    if (_mk) { _mk.stop(phase, error); _mk = null; }
    endWorkClock(it, phase);
  }
}
async function runMakeAllBody(opts = {}) {
  let outputIncomplete = '';
  { const _b = gpuBusyReason(); if (_b) { log(`⚠ ${_b} 중에는 제작을 할 수 없습니다. 끝난 뒤 다시 시도하세요.`); return; } }
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const outRoot = S.outRoot; const parsed = S.parsed; // 실행 시작 시점 고정 — 진행 중 다른 큐를 선택해 S.outRoot/S.parsed 가 바뀌어도 이 작업은 제 대본·폴더로 저장(오염 방지)
  // 🔴 대본 경로도 고정한다 — 완성 파일 이름(vrewBaseName)·업로드 제목(ytMetaFor)·배경음악이 S.scriptPath(=지금 화면에서 고른 대본)를 읽어,
  //   1009 를 만드는 도중 1007 을 클릭하자 1009 내용이 「[역사_1007] ….vrew/.mp4」 로 구워지고 1007 제목으로 업로드됐다(2026-10-05 실사고).
  //   이 함수 안에서 이름·제목·대본 경로가 필요한 곳은 전부 runCtx 를 넘긴다(test:runctx 가 센다).
  const scriptPath = S.scriptPath; const runCtx = { parsed, scriptPath, outRoot };
  if (!opts.dry && !(await royGate(parsed, { queue: !!opts._fromQueue, what: '만들기' }))) return;   // 🟥 미확인 경험(큐 = 던져서 그 편 실패·다음 편 계속)
  const { shortsNum = null, engine: _engineArg = '', presetName = null, speed = null, captionStyle = null, captionMaxChars = 7, styleId: _styleArg = null, fromNum = null, toNum = null, vidSel: _vidSelArg = null, dry = false, videoEngine: _videoArg = 'none', flowVideoModel = 'Veo 3.1 - Lite', flowCount = 'x1', aiNotice = false, openVrew = true, uploadAfter = null } = opts;
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선(큐에서 헤더 화풍이 와도 이 대본의 🎨 줄이 이긴다)
  // 🔁 옛 도구 값 → AI 이미지·AI 영상·「없음」(v0.9.92 · core/engine-migrate) — 아래 레인·파이프라인 판정이 바뀐 값을 보게 맨 앞에서
  const engine = _migImg(_engineArg), videoEngine = _migVid(_videoArg);
  // ✏ 완성물 종류 — 'vrew'(기본) | 'whiteboard'(손그림 MP4). 4단계에서만 갈라진다(1~3단계는 같다).
  const outTarget = normOutTarget(opts.outTarget);
  // 🔴 출력 방식 — 「전체 / 🎤 음성만 / 🖼 화면만」. 게이트뿐 아니라 **단계 자체를 건너뛴다**:
  //   게이트만 풀면 쓰지도 않을 TTS(수십 분)·이미지를 다 만들고 버리게 된다.
  //   ✏ 화이트보드는 음성·그림이 둘 다 필요하므로 **늘 전체**다(⚡ 만들기로 버튼을 통일하며 옛 ✏ 렌더의 강제를 여기로 옮겼다).
  const outMode = outTarget === 'whiteboard' ? 'full' : normOutMode(opts.outMode);
  const skipTts = (outMode === 'visual');    // 화면만 → 음성은 Vrew 에서 만든다
  const skipVisual = (outMode === 'audio');  // 음성만 → 이미지·비디오를 만들지 않는다
  if (outMode !== 'full') log(`⚙ 출력 방식: ${outModeLabel(outMode)}`);
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  let preset = P.getPreset(presetName);
  // ⬆ 헤더 「완성 후 업로드」(v0.8.7) — 'on'/'off' 면 채널의 자동 업로드 설정보다 이긴다(null = 채널 설정대로) · 업로드 대상 채널은 늘 채널의 업로드채널
  // 🔴 업로드 여부는 헤더 체크박스 하나만 정한다(2026-10-14 로이) — 채널의 ytAuto 는 읽지 않는다(체크 안 했거나 값이 없으면 올리지 않음)
  if (preset) preset = { ...preset, ytAuto: uploadAfter === 'on' && !opts.noUpload };   // 📦 noUpload = 패키징 없이 넣은 대본(v1.0.69)
  // TTS 는 정속(1.0) — speed 값은 Vrew 배속(playbackRate)으로만 사용
  S.preset = preset;
  let ttsMgr = null;
  if (!dry && !skipTts && preset) {
    const _pv = scriptVoicePreset(preset, parsed && parsed.projects && parsed.projects[0]);
    const { mgr, ok } = await P.makeTtsManager(log, _pv);
    if (!ok) throw new Error(`TTS 엔진 '${TtsEngines.resolveEngine(_pv)}' 미가동 (서버 또는 API 키 확인)`);
    ttsMgr = mgr;
  }
  try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
  // 프롬프트 없는 그룹(prose 대본) → 이미지 전에 API로 자동 생성 (내용 맞는 이미지)
  if (!dry) { await autoFillPrompts(parsed.projects.filter((p) => !shortsNum || p.shortsNum === shortsNum), log); }
  const _makeT0 = Date.now();
  S.timings = { tts: 0, image: 0, video: 0, make: 0 }; // 이번 작업 단계별 시간 (누적)
  pushDtoUpdate();

  // 단계별 일괄 처리 — TTS → 이미지 → 영상 → .vrew (조건이 맞으면 단계 병렬).
  const projects = parsed.projects.filter((pr) => !shortsNum || pr.shortsNum === shortsNum);

  // ── 1·2단계: 음성(TTS) + 이미지 ──
  //   이미지가 로컬 GPU 를 안 쓰면(AI 이미지·나노바나나 API) TTS(로컬 GPU)와 '병렬' → 더 빠름.
  // 이미지가 로컬 GPU 를 쓰는지 — AI 이미지·나노바나나(API)·ComfyUI **클라우드** 는 안 쓴다.
  //   🔴 ComfyUI **로컬** 은 쓴다(2026-08-20): 그러면 이미지가 OmniVoice TTS 와 **같은 3060 을 다툰다** →
  //     TTS 가 느려지고(실측 계열: 로컬 업스케일 ∥ TTS = TTS 1.8배 느려짐) VRAM 이 빠듯해진다.
  //     예전엔 `noLocalGpuImg = true` 로 **하드코딩**돼 있어 로컬 이미지를 골라도 병렬로 돌았다.
  //   ⚠ 이 함수에서 **이미지 엔진 변수명은 `engine`** 이다(비디오는 `videoEngine`). `imgEngine` 으로 쓰면
  //     런타임 ReferenceError 가 나고 큐 7개가 전부 "imgEngine is not defined" 로 죽는다(2026-08-20 실사고).
  const _imgLocalGpu = _imgUsesLocalGpu(engine);   // 판정 한 곳(👑 로컬 Qwen 포함 · v0.9.109)
  const canParallel = !dry && !_imgLocalGpu;

  // ── 3단계 파이프라인 조건 ──
  //   그룹 이미지(+그룹 TTS)가 준비되는 즉시 그 그룹 영상을 시작(TTS∥이미지∥비디오 겹침). ('없음'은 파이프라인 대상 아님)
  // ComfyUI 클라우드 비디오도 파이프라인에 포함(로이 2026-08-12) — comfy 는 **클라우드**에서 돌아
  //   로컬 GPU(TTS)와 자원이 겹치지 않으므로 TTS 와 동시에 돌려도 서로 느려지지 않는다.
  //   실측 근거: 대본마다 TTS 가 끝난 뒤에야 비디오를 시작해 편당 약 1.2분(5편 5.2분) 동안 TTS 서버가 놀았다.
  //   ⚠ 업스케일은 로컬 GPU 라 TTS 와 겹치면 TTS 가 1.8배 느려지지만, 이제 comfy 가 1080p 로 직접 뽑아
  //     maybeUpscale 이 해상도를 보고 건너뛴다 → 이 파이프라인에서 로컬 GPU 를 쓰는 일이 없다.
  //   🔑 **비디오가 클라우드면 로컬 이미지와도 겹쳐도 안전하다** → 이미지가 로컬이라 canParallel 이 꺼져도
  //     비디오 파이프라인은 살린다(이미지 로컬 때문에 클라우드 비디오의 병렬 이득까지 버리는 건 과도하다).
  //     이때는 「TTS → 이미지」를 순차로 묶고 그 옆에서 비디오를 돌린다(아래 실행부).
  const comfyVideoPipeline = isComfyVal(videoEngine) && (() => {
    try { return !!require('./core/comfy-video').loadConfig().cloud; } catch { return false; }
  })();
  const _pipeBase = !dry;
  // 🔑 화이트보드는 **그룹 이미지만** 쓴다(영상 트랙이 없다) → 비디오를 만들면 시간·크레딧만 버린다.
  const _wbTarget = (outTarget === 'whiteboard');
  const videoPipeline = _pipeBase && !_wbTarget && comfyVideoPipeline;
  const needTtsForVideo = true; // 그룹 TTS 길이로 영상 길이를 정함
  let ttsStageDone = false, imageStageDone = false;
  const vidSel = VSel.normSel(_vidSelArg);
  _mk = _mkStart(projects, { fromNum, toNum, sel: vidSel }, parsed.fileTitle || '', {
    tts: skipTts ? 'Vrew 에서' : '',
    image: skipVisual ? '음성만 출력' : '',
    video: skipVisual ? '음성만 출력' : _wbTarget ? '화이트보드는 그림만' : videoEngine === 'none' ? '비디오 없음' : '',
  });

  const ttsStage = async () => {
    // 🔑 어느 채널·목소리로 만드는지 로그에 남긴다 — 2026-08-31 사고 때 앱 로그만으로는
    //   엉뚱한 목소리가 나간 것을 알 수 없어 OmniVoice 서버 로그의 seed 를 뒤져야 했다.
    if (preset) {
      const _pd = Number(preset.silenceSec) > 0 ? ` · 문장무음 ${Number(preset.silenceSec)}초` : '';
      log(`🎙 1단계 — 음성(TTS) 일괄 변환… (${voiceLabel(scriptVoicePreset(preset, parsed.projects[0]))}${parsed.projects[0] && parsed.projects[0].ttsVoice ? " · 🎙 대본 목소리" : ""} · 배속 ${(speed != null && Number(speed) > 0) ? speed : 1}${_pd})`);
    } else {
      log('🎙 1단계 — 음성(TTS) 일괄 변환… (⚠ 채널을 찾지 못했습니다)');
    }
    _mk && _mk.begin('tts');
    for (const pr of projects) {
      if (S.abort) { log('⏹ 중단됨'); break; }
      const dirs = shortsDirs(outRoot, pr.shortsNum);
      const t0 = Date.now();
      try {
        if (dry) await P.fillSilentYield(pr, dirs.tts);   // 무음은 문장 몇 개마다 이벤트 루프에 양보(IPC·화면이 굳지 않게)
        else await P.fillTts(pr, scriptVoicePreset(preset, pr), ttsMgr, dirs.tts, log, () => S.abort, speed, pushDtoUpdate);
        log(`✓ ${prLabel(pr)} 음성 완료`);
      } catch (e) { log(`${prLabel(pr)} 음성 오류: ${e.message}`); }
      S.timings.tts += (Date.now() - t0) / 1000;
      pushDtoUpdate();
    }
    ttsStageDone = true;
    _mk && _mk.end('tts');
    if (!dry && !S.abort) await omniRelease(ttsMgr);   // 💤 음성이 끝났으면 TTS 서버가 RAM·VRAM 을 비우게(이미지가 느려지지 않게)
  };
  const imageStage = async () => {
    // 스타일이 실제로 적용되는지 눈으로 확인 가능하게 로그에 표기(스타일 누락 → 실사 이미지 사고 방지).
    let _styleLbl = '⚠ 스타일 없음(실사로 나올 수 있음)';
    if (styleId) {
      try {
        const _ss = require('./core/style-store');
        const _nm = ((_ss.getById && _ss.getById(styleId)) || {}).name || styleId;
        _styleLbl = `스타일 ${_nm}${resolveScriptStyle(parsed && parsed.projects && parsed.projects[0], _styleArg).from === 'script' ? '(🎨 대본)' : ''}${(_ss.getPrompt(styleId) || '').trim() ? '' : ' ⚠(프롬프트 비어있음)'}`;
      } catch { _styleLbl = `스타일 ${styleId}`; }
    }
    log(`🖼 2단계 — 이미지 일괄 생성… (${_styleLbl})`);
    _mk && _mk.begin('image');
    for (const pr of projects) {
      if (S.abort) { log('⏹ 중단됨'); break; }
      const dirs = shortsDirs(outRoot, pr.shortsNum);
      await prefillImageCache(pr, dirs.media, styleId, engine); // ♻ 캐시 재활용 먼저
      const t0 = Date.now();
      try {
        if (imagesNeeded(pr) > 0) {
          await runRotatingImages(pr, dirs.media, log, styleId, engine);
        }
      } catch (e) { log(`${prLabel(pr)} 이미지 오류: ${e.message}`); }
      cacheGeneratedImages(pr, styleId, engine);
      S.timings.image += (Date.now() - t0) / 1000;
      pushDtoUpdate(); // 이미지 매핑(g.imagePath) UI 썸네일에 반영
    }
    imageStageDone = true;
    _mk && _mk.end('image');
  };

  // 그룹별 비디오 파이프라인 — 이미지(+필요 시 그 그룹 TTS)가 준비된 그룹부터 즉시 영상 생성.
  //   준비된 그룹을 편(pr)별로 모아 한 번에 넘긴다.
  const videoStage = async () => {
    _mk && _mk.begin('video');
    try { await _videoPipeLoop(); } finally { _mk && _mk.end('video'); }
  };
  const _videoPipeLoop = async () => {
    const done = new Set();
    const vmap = new Map();
    for (const pr of projects) vmap.set(pr, rangeNums(pr, fromNum, toNum, vidSel)); // I2V 범위(미지정=전체)
    {
      let relinked = 0, have = 0, total = 0;
      for (const pr of projects) {
        relinked += autoRelinkVideos(pr, shortsDirs(outRoot, pr.shortsNum).media);
        const vOnly = vmap.get(pr);
        for (const g of pr.groups) if (vOnly.includes(g.num)) { total++; if (hasVideoFile(g)) have++; }
      }
      if (relinked) { log(`🔗 출력 폴더에 남아 있던 영상 ${relinked}개를 다시 연결했습니다 — 새로 만들지 않습니다`); pushDtoUpdate(); }
      if (total && have === total) log(`🎬 3단계 — 영상 범위 ${total}개 모두 이미 있음 — 건너뜀`);
      else if (have) log(`🎬 영상 ${have}/${total}개는 이미 있음 — 없는 ${total - have}개만 만듭니다`);
    }
    const ttsReady = (pr, g) => {
      if (!needTtsForVideo) return true;
      const ss = pr.getSentencesOfGroup(g);
      return ss.length > 0 && ss.every((s) => s.ttsDurationSec != null);
    };
    while (!S.abort) {
      // 지금 준비된 그룹 전부 수집 (편 순서 유지)
      const ready = [];
      for (const pr of projects) {
        const vOnly = vmap.get(pr);
        for (const g of pr.groups) {
          if (done.has(g)) continue;
          if (!vOnly.includes(g.num)) { done.add(g); continue; }                          // 영상 범위 밖
          if (hasVideoFile(g)) { done.add(g); continue; }                                 // 이미 있음 — 다시 만들지 않는다
          if (!(g.imagePath && fs.existsSync(g.imagePath)) || !ttsReady(pr, g)) continue;  // 아직 준비 안 됨
          ready.push({ pr, g });
        }
      }
      if (!ready.length) {
        if (ttsStageDone && imageStageDone) break; // 단계 끝 + 더 준비될 그룹 없음 → 종료
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      // 편(pr)별로 묶어 처리
      const byPr = new Map();
      for (const x of ready) { if (!byPr.has(x.pr)) byPr.set(x.pr, []); byPr.get(x.pr).push(x.g); }
      for (const [pr, gs] of byPr) {
        if (S.abort) break;
        gs.forEach((g) => done.add(g));
        const nums = gs.map((g) => g.num);
        const dirs = shortsDirs(outRoot, pr.shortsNum);
        const t0 = Date.now();
        try {
          log(`🎬 G${nums.join(',G')} (${prLabel(pr)}) 이미지·음성 준비 — 즉시 비디오 생성(파이프라인·Comfy 클라우드)…`);
          // 엔진 분기는 genGroupVideos 가 담당
          await genGroupVideos(pr, dirs.media, nums, videoEngine);
          if (!S.abort) await maybeUpscale(pr, log, true);
        } catch (e) { log(`G${nums.join(',G')} 영상 실패: ${e.message}`); }
        S.timings.video += (Date.now() - t0) / 1000;
        pushDtoUpdate();
      }
    }
  };

  if (skipTts) {
    // 🖼 화면만 — 음성 단계를 통째로 건너뛴다. .vrew 를 만들 때 무음으로 채워 구조를 맞춘다.
    log('🎙 1단계 — 음성 건너뜀 (Vrew 에서 만듭니다 — 완성 후 「📥 Vrew 음성」으로 되가져오세요)');
    if (!dry && !S.abort) await imageStage();
  } else if (skipVisual) {
    // 🎤 음성만 — 이미지·비디오 단계를 통째로 건너뛴다.
    log('🖼 2단계 — 이미지 건너뜀 (음성만 출력)');
    await ttsStage();
  } else if (videoPipeline && !canParallel && _imgLocalGpu) {
    // 이미지 = 🖥 로컬 ComfyUI · 비디오 = ☁ 클라우드 (로이 2026-08-20 조합).
    //   TTS 와 이미지는 **같은 로컬 GPU** 라 순차로 묶고, 클라우드 비디오만 그 옆에서 병렬로 돌린다.
    log(`⚡ 파이프라인 — (TTS → 이미지: 둘 다 내 PC GPU 라 순차) ∥ 비디오(클라우드)`);
    log('  🖥 이미지가 로컬 ComfyUI 라 TTS 와 동시에 돌리지 않습니다 — 같은 GPU 를 다투면 TTS 가 크게 느려집니다.');
    await Promise.all([(async () => { await ttsStage(); if (!S.abort) await imageStage(); })(), videoStage()]);
  } else if (videoPipeline) {
    log(`⚡ 1·2·3단계 파이프라인 — TTS ∥ 이미지 ∥ 비디오(그룹 이미지 준비 즉시, Comfy 클라우드)`);
    await Promise.all([ttsStage(), imageStage(), videoStage()]);
  } else if (canParallel) {
    log(`⚡ 1·2단계 병렬 — TTS ∥ 이미지(로컬 GPU 비충돌)`);
    await Promise.all([ttsStage(), imageStage()]);
  } else {
    await ttsStage();
    if (!dry && !S.abort) await imageStage();
  }

  // ── 3단계: 비디오 일괄 생성 (videoEngine='none'이면 비디오 없이 이미지만 사용) ──
  if (skipVisual) {
    log('🎬 3단계 — 비디오 건너뜀 (음성만 출력)');
  } else if (_wbTarget) {
    log('🎬 3단계 — 화이트보드는 그룹 이미지만 씁니다 — 비디오 건너뜀 (시간·크레딧 절약)');
  } else if (videoEngine === 'none') {
    log('🎬 3단계 — 비디오 없음(이미지만) — 건너뜀');
  } else if (videoPipeline) {
    log('🎬 3단계 — 파이프라인에서 그룹별로 이미 생성 완료');
  } else if (!dry && !S.abort) {
    log(`🎬 3단계 — 비디오 일괄 생성… (영상 범위 ${vidSel ? VSel.labelOf(vidSel) : fromNum != null ? `G${fromNum}~G${toNum}` : '⚠ 미지정 = 전 그룹'})`);
    _mk && _mk.begin('video');
    for (const pr of projects) {
      if (S.abort) { log('⏹ 중단됨'); break; }
      const dirs = shortsDirs(outRoot, pr.shortsNum);
      const vOnly0 = rangeNums(pr, fromNum, toNum, vidSel); // I2V 범위(미지정=전체 — 큐 경로는 _itemRange 가 미지정을 막음)
      const _rl = autoRelinkVideos(pr, dirs.media);
      if (_rl) { log(`🔗 ${prLabel(pr)} 출력 폴더에 남아 있던 영상 ${_rl}개를 다시 연결했습니다`); pushDtoUpdate(); }
      const vOnly = vOnly0.filter((n) => { const g = pr.groups.find((x) => x.num === n); return !(g && hasVideoFile(g)); });
      if (!vOnly.length) { log(`🎬 ${prLabel(pr)} 영상 범위 ${vOnly0.length}개 모두 이미 있음 — 건너뜀`); continue; }
      const t0 = Date.now();
      try {
        await genGroupVideos(pr, dirs.media, vOnly, videoEngine);
        if (!S.abort) await maybeUpscale(pr, log, true); // 모든 영상 1080p 업스케일 (중단 시 생략)
      } catch (e) { log(`${prLabel(pr)} 영상 실패: ${e.message}`); }
      S.timings.video += (Date.now() - t0) / 1000;
      pushDtoUpdate(); // 생성된 영상(g.videoPath)도 UI 에 반영
    }
    _mk && _mk.end('video');
  }

  // ── 4단계: .vrew 일괄 생성. (중단 시엔 .vrew 생성·이후 작업 모두 생략 — 사용자가 멈췄으면 뒤 작업 안 함) ──
  if (!S.abort) {
    const wbHere = (outTarget === 'whiteboard');
    if (wbHere && outMode !== 'full') log('⚠ 화이트보드는 음성·화면이 모두 필요합니다 — 출력 방식이 「전체」가 아니라 .vrew 로 만듭니다');
    const wbGo = wbHere && outMode === 'full';
    // 🎬 유튜브 MP4 — 음성·화면이 다 있어야 올릴 수 있는 영상이 된다. 「음성만/화면만」이면 .vrew 만 만든다.
    const mp4Here = (outTarget === 'mp4');
    if (mp4Here && outMode !== 'full') log('⚠ 유튜브 MP4 는 음성·화면이 모두 필요합니다 — 출력 방식이 「전체」가 아니라 .vrew 만 만듭니다');
    const mp4Go = mp4Here && outMode === 'full';
    if (_mk) { _mk.note(wbGo ? '✏ 화이트보드 MP4' : mp4Go ? '.vrew → 🎬 유튜브 MP4' : '.vrew'); _mk.begin('out'); }
    log(wbGo ? '📦 4단계 — ✏ 화이트보드 MP4 렌더… (장면 렌더 → 음성 → 자막)'
      : mp4Go ? '📦 4단계 — .vrew 생성 → 🎬 유튜브 MP4 렌더…'
      : `📦 4단계 — .vrew 일괄 생성…${outMode !== 'full' ? ` (${outModeLabel(outMode)})` : ''}`);
    await capMarksEnsure(parsed);   // ✂🤖 자막 끊어 읽기 — 이 대본 것을 마저 받고 붙인다(못 받으면 규칙대로)
    // 🔎 마지막 방어선 — 실제 파일을 다시 훑어 검정·노이즈면 비우고 **그 그룹만 순차로 다시 만든다**.
    //   (생성 시점 검사를 빠져나온 이상 이미지가 .vrew 에 실려 영상으로 나가는 것을 막는다 — 로이 2026-08-14/19)
    for (const pr of projects) {
      const dirs0 = shortsDirs(outRoot, pr.shortsNum);   // ⚠ sweep 은 이 폴더 안의 파일만 지운다(첨부 원본 보호)
      const bad = await sweepBadVisuals(pr, log, dirs0.media);
      if (!bad.length) continue;
      log(`⬛ ${prLabel(pr)} — 이상 시각물(검정·노이즈) ${bad.length}개(G${bad.join(', G')}) 감지 → 순차 재생성`);
      pushDtoUpdate();
      try { await runRotatingImages(pr, dirs0.media, log, styleId, engine, bad, 0, true); } catch (e) { log(`⚠ 재생성 오류: ${e.message}`); }
      const still = await sweepBadVisuals(pr, log, dirs0.media);
      if (still.length) log(`⛔ ${prLabel(pr)} — 재생성 후에도 이상: G${still.join(', G')} (프롬프트를 바꿔 🔄 재생성하세요)`);
      pushDtoUpdate();
    }
    // 🎤 빠진 음성 한 번 보충(v0.9.58 · 로이 2026-10-17 「1~2개 누락으로 편 전체가 멈춘다」) — 제작 중에 고친 문장·한 번 실패한 문장은
    //   1단계가 끝난 뒤라 아무도 다시 만들지 않았다. 게이트 직전에 그 문장만 한 번 더 만들고, 그래도 빠졌을 때만 아래 게이트가 막는다(fail-closed 유지).
    if (gateTts(outMode)) {
      for (const pr of projects) {
        if (S.abort) break;
        const lack = (pr.sentences || []).filter((s) => !ttsFileOk(s.ttsAudioPath));
        if (!lack.length) continue;
        log(`🎤 ${prLabel(pr)} — 빠진 음성 ${lack.length}개(컷 ${lack.slice(0, 8).map((s) => s.num).join(', ')}${lack.length > 8 ? ' …' : ''}) 다시 만듭니다`);
        for (const s of lack) { s.ttsAudioPath = null; s.ttsDurationSec = 0; }   // 헤더만 남은 파일은 fillTts 가 「있음」으로 건너뛴다
        const dirs = shortsDirs(outRoot, pr.shortsNum);
        try {
          if (dry) await P.fillSilentYield({ sentences: lack }, dirs.tts, () => S.abort);
          else { await omniWake(ttsMgr); await P.fillTtsList(lack, scriptVoicePreset(preset, pr), ttsMgr, dirs.tts, log, () => S.abort, speed, '보충', pushDtoUpdate); await omniRelease(ttsMgr); }
        } catch (e) { log(`⚠ ${prLabel(pr)} 음성 보충 오류: ${e.message}`); }
        const left = missingTtsNums(pr).length;
        log(left ? `⛔ ${prLabel(pr)} — 보충 뒤에도 음성 없는 문장 ${left}개` : `✓ ${prLabel(pr)} — 빠진 음성 ${lack.length}개 보충 완료`);
        pushDtoUpdate();
      }
    }
    // ✂ 쉼 줄이기 — TTS 뒤에 채널 설정을 바꿨어도 출력은 지금 설정대로(지문·게이트보다 먼저 · core/quiet-trim)
    for (const pr of projects) { if (S.abort) break; if (gateTts(outMode)) await P.quietPass(pr.sentences, preset, shortsDirs(outRoot, pr.shortsNum).tts, log, () => S.abort); }
    const incomplete = [];
    const noTts = [];
    for (const pr of projects) {
      if (S.abort) break;
      if (!dry && !skipVisual && !wbGo && videoEngine !== 'none') {
        const missing = rangeNums(pr, fromNum, toNum, vidSel).filter((n) => !hasVideoFile(pr.groups.find((g) => g.num === n) || {}));
        if (missing.length) { outputIncomplete = `영상 미생성 그룹 ${missing.length}개 (G${missing.join(', G')})`; log(`⛔ ${prLabel(pr)} — ${outputIncomplete} → 최종 출력 보류`); continue; }
      }
      const miss = gateVisual(outMode) ? missingVisualGroups(pr) : [];
      if (miss.length) {
        incomplete.push({ label: prLabel(pr), nums: miss });
        log(`⛔ ${prLabel(pr)} — 이미지 미생성 그룹 ${miss.length}개 (G${miss.join(', G')}) → .vrew 건너뜀`);
        continue;
      }
      // 🔴 음성 누락 게이트 — 반쪽 .vrew 가 조용히 나가는 것을 막는다(2026-08-20 사고: 음성 40/938)
      const mtts4 = gateTts(outMode) ? missingTtsNums(pr) : [];
      if (mtts4.length) {
        noTts.push({ label: prLabel(pr), n: mtts4.length, total: (pr.sentences || []).length, head: mtts4.slice(0, 8).join(', '), headN: 8 });
        log(`⛔ ${prLabel(pr)} — 음성 없는 문장 ${mtts4.length}/${(pr.sentences || []).length}개 (컷 ${mtts4.slice(0, 8).join(', ')}${mtts4.length > 8 ? ' …' : ''}) → .vrew 건너뜀`);
        continue;
      }
      if (S.abort) break;
      await ensureBgmAiPick(preset, scriptPath, pr, log);   // 🎵🤖 AI 선곡(채널이 켠 때만 · 이미 고른 곡이 있으면 묻지 않는다)
      if (wbGo) {
        // 게이트(위 두 개)는 .vrew 와 같은 것을 이미 통과했다. 확인 팝업은 없다(누르면 바로 만든다).
        const wr = await runWhiteboardFor(pr, outRoot, { preset, captionMaxChars, ctx: runCtx });
        if (wr.ok) {
          if (openVrew) { try { shell.openPath(wr.output); } catch (_) {} }
          // ⬆ 화이트보드 MP4 도 채널의 「업로드채널」로 비공개 업로드(v0.5.81 로이) — 🔴 음성 얹기가 실패한 **무음 영상은 올리지 않는다**.
          if (wr.hasAudio) { try { maybeAutoUpload(pr, wr.output, preset, runCtx); } catch (e) { log(`⚠ 유튜브 업로드 준비 실패: ${e.message}`); } }
          else if (preset && preset.ytAuto) log(`⏭ 유튜브 업로드 건너뜀 — 화이트보드 MP4 에 음성이 없습니다(${wr.audioError || '음성 얹기 실패'})`);
        }
        else { outputIncomplete = wr.error || '화이트보드 제작 미완료'; if (wr.cancelled) S.abort = true; log(`✗ ${prLabel(pr)} 화이트보드 실패 — ${outputIncomplete}`); }
        continue;
      }
      let ep = preset;
      if (ep && captionStyle) ep = { ...ep, captionStyle: { ...(ep.captionStyle || {}), ...captionStyle } };
      ep = resolveAiNotice(ep, aiNotice); // 사용자 선택(작업바 체크박스)
      ep = resolveBgm(ep, scriptPath, log);   // 🎵 채널 배경음악
      const dirs = shortsDirs(outRoot, pr.shortsNum);
      const baseName = vrewBaseName(pr, runCtx);
      const vrewPath = path.join(outRoot, `${baseName}.vrew`);
      try {
        // ⏭ 이미 최신이면 건너뛴다(로이 2026-10-01) — 지문(입력 전부 + 출력 방식 + 앱 버전)이 같고 .vrew(·MP4)가 기록 그대로일 때만.
        //   계산·읽기 실패는 fail-closed(= 새로 만든다). 판정은 core/build-fingerprint 한 곳.
        const BF = require('./core/build-fingerprint');
        const fp = await BF.fingerprint({ v: appDiskVersion(), outMode, inputs: P.vrewInputsOf(pr, ep, captionMaxChars), ...(_orderRender ? { orderRender: _orderRenderKey(_orderRender) } : {}) });   // 📺 2.0 주문 규격이 바뀌면 다시 굽는다(회원 지문은 그대로)
        const mp4Path = mp4Go ? uploadMp4Path(baseName, preset, vrewPath) : null;
        // 🔖 기록이 없는 기존 완성물(이 기능이 생기기 전에 만든 것)은 .vrew 가 모든 입력 파일보다 새로우면 한 번 채택한다.
        //   📺 2.0 주문은 채택하지 않는다 — 기록 없는 MP4 가 어느 규격(크기·비트레이트·확대)으로 구워졌는지 알 수 없다(실물: 1440 주문이 옛 MP4 를 받아들였다)
        if (!_orderRender && await BF.adoptIfFresh({ outRoot, baseName, fp, vrewPath, mp4Path, inputs: P.vrewInputsOf(pr, ep, captionMaxChars), extraPaths: [scriptPath] })) log(`🔖 ${pr.title} — 기록 없는 기존 완성물을 지금 파일 그대로 최신으로 채택합니다`);
        const utd = await BF.checkUpToDate({ outRoot, baseName, fp, vrewPath, mp4Path });
        let vrewReady = false;
        // ⬆ 다시 굽지 않고 넘어가도, 채널에 아직 없으면 올린다(v0.6.97 · 로이 「만들기만 누르면 MP4 확인 → 안 올라갔으면 업로드」).
        //   멈췄다 다시 만들기 · 업로드만 중단했던 대본이 빠지던 빈틈. 중복은 runYtUpload 관문(같은 파일 · 이 PC 같은 제목 · 채널의 같은 제목)이 거른다.
        const uploadExisting = () => { if (mp4Go && preset && preset.ytAuto && fs.existsSync(mp4Path)) { try { maybeAutoUpload(pr, mp4Path, preset, runCtx, true); } catch (e) { log(`⚠ 유튜브 업로드 준비 실패: ${e.message}`); } } };
        if (utd.vrewOk && (!mp4Go || utd.mp4Ok)) {
          log(`⏭ ${pr.title} — 입력이 그대로이고 ${mp4Go ? '.vrew·MP4 가' : '.vrew 가'} 이미 있어 다시 만들지 않습니다 (강제로 다시 만들려면 .priming-build 폴더의 기록을 지우세요)`);
          uploadExisting();
          continue;
        }
        if (mp4Go && fs.existsSync(mp4Path)) {   // 📂 같은 이름의 MP4 가 저장 폴더에 있으면 묻는다 — 기본 건너뛰기
          // 📺 2.0 주문은 묻지 않고 다시 굽는다(지문이 다르면 = 규격·입력이 바뀌었다 · 무인 실행의 창 기본값은 「건너뛰기」라 옛 규격이 남는다)
          if (!_orderRender && await askMp4Exists(pr.title, mp4Path) === 'skip') { log(`⏭ ${pr.title} — 같은 이름의 MP4 가 이미 있어 건너뜁니다 (${mp4Path})`); uploadExisting(); continue; }
          log(`🔁 ${pr.title} — 같은 이름의 MP4 가 있지만 다시 만듭니다`);
        }
        if (utd.vrewOk && mp4Go) { vrewReady = true; log(`⏭ ${pr.title} — .vrew 는 최신이라 MP4 만 굽습니다`); }
        else if (utd.why && utd.why !== '이전 기록 없음') log(`🔁 ${pr.title} — .vrew 를 새로 만듭니다 (${utd.why})`);
        if (!vrewReady) {
          const build = () => P.buildProjectVrew(pr, vrewPath, ep, log, captionMaxChars); // 배속은 음성에 이미 반영
          const res = await buildForMode(outMode, pr, build);
          P.writeSrt(pr, path.join(dirs.subtitles, `${baseName}.srt`), captionMaxChars, ep);   // ⏸ .vrew 와 같은 preset(막간 쉼)
          log(`✓ ${pr.title}.vrew (clip ${res.clipCount})`);
          await BF.recordBuilt({ outRoot, baseName, fp, vrewPath });   // MP4 는 아래에서 구운 뒤 덧붙인다
        }
        if (mp4Go) {
          // .vrew 를 입력으로 굽는다 — Vrew 가 받는 것과 같은 입력이라 렌더 규칙이 두 벌이 되지 않는다.
          const mr = await renderUploadMp4(vrewPath, baseName, preset, pr, runCtx);
          if (mr.ok) { await BF.recordMp4({ outRoot, baseName, mp4Path }); if (openVrew) { try { shell.openPath(mr.output); } catch (_) {} } }
          else { outputIncomplete = mr.error || 'MP4 제작 미완료'; if (mr.cancelled) S.abort = true; else if (openVrew) shell.openPath(vrewPath); }
        } else if (openVrew) shell.openPath(vrewPath);
      } catch (e) { outputIncomplete = e.message || '최종 파일 생성 실패'; log(`${prLabel(pr)} vrew 실패: ${e.message}`); }
    }
    if (_mk) { _mk.end('out'); if (incomplete.length || noTts.length) _mk.note('⛔ 빠진 그림·음성이 있어 만들지 않음'); }
    warnIncompleteVisuals(incomplete);
    warnMissingTts(noTts);
    if (incomplete.length || noTts.length) outputIncomplete = '빠진 이미지·음성이 있어 제작을 완료하지 못했습니다';
  } else {
    log('⏹ 중단됨 — .vrew 생성 및 이후 작업 생략');
  }
  if (ttsMgr) { try { await ttsMgr.stop(); } catch {} }
  S.timings.make = (Date.now() - _makeT0) / 1000;
  pushDtoUpdate();
  try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
  // ⚠ 작업 완료 시 탐색기 자동 열기는 폐지(로이 2026-08-12) — .vrew 만 열리면 충분하다.
  //   큐로 여러 대본을 돌리면 폴더 창이 그 수만큼 쌓여 방해가 됐다. 폴더가 필요하면 헤더 '출력폴더' 버튼.
  if (outputIncomplete && !S.abort) throw new Error(outputIncomplete);
  log(S.abort
    ? `⏹ 중단됨 — 완료된 자산만 보존 (TTS ${S.timings.tts.toFixed(1)}s · 이미지 ${S.timings.image.toFixed(1)}s · 비디오 ${S.timings.video.toFixed(1)}s)`
    : `⚡ 전체 제작 완료 (TTS ${S.timings.tts.toFixed(1)}s · 이미지 ${S.timings.image.toFixed(1)}s · 비디오 ${S.timings.video.toFixed(1)}s · 전체 ${S.timings.make.toFixed(1)}s)`);
  return { completed: !S.abort && !outputIncomplete };
}


// 🎬 만들 대본 = ⚡ 를 **누른 순간**의 활성 대본(v0.9.24) — 작업 줄(enqueueTtsJob)에서 기다리는 사이 다른 대본을 고르면, 시작할 때 읽던 옛 방식은
//   고른 대본을 만들었다(test:makeview 가 잡음).
// ⏳ ⚡ 를 누른 대본을 화면에 알린다(v0.9.58) — 줄을 서는 동안 사람이 다른 대본을 고르면 화면 따라가기가 그 선택을 「사람이 고름」으로 친다
//   (안 그러면 제작이 시작되는 순간 화면이 만드는 대본으로 끌려가, 보던 대본에 하던 편집이 만드는 대본에 들어간다 · test:makeview).
let _pendingMake = null;
function _markMakePending(id) {
  _pendingMake = id || null;
  try { if (win && !win.isDestroyed()) win.webContents.send('make-pending', { itemId: _pendingMake }); } catch (_) {}
}
function _withMakePending(id, p) {
  _markMakePending(id);
  const clear = () => { if (_pendingMake === (id || null)) _markMakePending(null); };
  return p.then((r) => { clear(); return r; }, (e) => { clear(); throw e; });
}
ipcMain.handle('make-all', (_e, args = {}) => { const _it = activeItem(); return _withMakePending(_it && _it.id, enqueueTtsJob('전체 만들기', async () => {
  _mp4DupAll = null;   // 단건 제작은 항상 새로 묻는다
  _mkQueuePos = null;  // 📊 단건 — 진행 팝업에 큐 순번을 달지 않는다
  // 📂 openVrew = 헤더 「완성 후 열기」(기본 연다 · false 면 .vrew·MP4 를 열지 않는다 — 자는 동안 MP4 재생 방지)
  // 🎬 제작 칸에서 — 만드는 동안 다른 대본을 열어 고쳐도 이 제작은 이 대본만 본다(v0.9.23)
  await makeRun(_it, () => runMakeAllCore({ ...args, openVrew: args.openVrew !== false }));
  return S.parsed ? P.toDTO(S.parsed) : null;   // 응답 = 지금 화면이 보는 대본(제작 대본이 아닐 수 있다)
})); });

// ── 큐 순차 제작 ── 교차 순서(L1→S1→L2→S2…)는 렌더러가 plan 으로 전달. 한 항목씩 runMakeAllCore.
//   중단·실패한 항목이 마무리될 때까지 다음 새 대본을 시작하지 않는다.
//   openEach(기본 true): 대본 완료 때마다 그 .vrew 를 순차적으로 자동 열기(단건과 동일). false 면 열지 않고
//   탐색기(출력폴더)는 어느 경우에도 자동으로 열지 않는다 — 필요하면 헤더 '출력폴더' 버튼.
ipcMain.handle('run-batch', (_e, args = {}) => _runBatch({ plan: args.plan, common: args.common, openEach: args.openEach }));
// 📥 화면 ⚡ 만들기(IPC)와 받은 편지함 자동 제작(_inboxRunBatch)이 같은 길 — 자동은 common.auto(대본마다 그 채널 설정값 · 묻는 창 없음)
//   args.extend(plan) → 계획이 끝났을 때 이어 만들 새 항목(만드는 중에 받은 편) · 「이번 편까지만」·중단이면 부르지 않는다
function _runBatch(args = {}) { return _withMakePending(Array.isArray(args.plan) && args.plan[0] && args.plan[0].mode === 'longform' ? args.plan[0].id : null, enqueueTtsJob(args.common && args.common.auto ? '📥 자동 제작' : '큐 순차 제작', async () => {
  const plan = require('./core/queue-resume').resumePlan(Array.isArray(args.plan) ? args.plan : [], S.modes.longform.items);
  const common = args.common || {};
  const openEach = args.openEach !== false; // 기본값 = 순차 열기
  if (!plan.length) throw new Error('실행할 대본이 큐에 없습니다.');
  // 📥 자동 제작은 묻지 않는다(요청서 ③) — 막힌 대본(🟥 미확인)은 빼고 진행(_inboxGate 가 이미 걸렀다 · 여기는 한 겹 더)
  if (common.auto) {
    const blocked = _batchPreflight(plan, S.modes.longform.items, royOpenInfo);
    if (blocked.length) {
      const bad = new Set(blocked.map((b) => b.id));
      for (let k = plan.length - 1; k >= 0; k--) if (plan[k] && bad.has(plan[k].id)) plan.splice(k, 1);
      log(`📥 자동 제작 — 막힌 대본 ${blocked.length}편을 묻지 않고 뺍니다: ` + blocked.map((b) => `${b.label} (${b.reason})`).join(' / '));
      if (!plan.length) return { dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), aborted: false, failed: 0, stoppedEarly: false, remaining: 0 };
    }
  }
  // 🛫 사전 점검 — 하나라도 막히면 시작 전에 알린다(dry 는 royGate 도 건너뛰므로 점검도 안 한다)
  else if (!(process.env.PM_UI_SMOKE && common.dry)) {
    const blocked = _batchPreflight(plan, S.modes.longform.items, royOpenInfo);
    if (blocked.length) {
      log(`🛫 사전 점검 — 만들기 전에 막히는 대본 ${blocked.length}편: ` + blocked.map((b) => `[${b.idx}/${plan.length}] ${b.label} (${b.reason})`).join(' / '));
      const lines = blocked.map((b) => `• [${b.idx}번째] ${b.label} — ${b.reason}`).join('\n');
      let skip = false;
      try {
        const c = await dialog.showMessageBox(win, {
          type: 'warning', title: '🛫 만들기 전 점검', buttons: ['멈춤 (먼저 고치기)', '막힌 대본 빼고 진행'], defaultId: 0, cancelId: 0, noLink: true,
          message: `큐의 ${plan.length}편 중 ${blocked.length}편은 지금 만들 수 없습니다.`,
          detail: `${lines}\n\n📄 대본 보기에서 🟥 문단을 실제 일로 고치거나 「사실 확인」을 누르면 풀립니다.\n「막힌 대본 빼고 진행」을 누르면 위 대본은 건너뛰고 나머지를 만듭니다.`,
        });
        skip = c.response === 1;
      } catch (_) { skip = false; }
      if (!skip) {
        log('⏹ 사전 점검에서 멈춤 — 아무 대본도 시작하지 않았습니다(막힌 대본을 고친 뒤 ⚡ 만들기를 다시 누르세요)');
        return { dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), aborted: false, failed: 0, stoppedEarly: false, blocked: blocked.map((b) => ({ id: b.id, label: b.label, reason: b.reason })), remaining: _batchRemaining(plan, 0, S.modes.longform.items) };
      }
      const bad = new Set(blocked.map((b) => b.id));
      for (let k = plan.length - 1; k >= 0; k--) if (plan[k] && bad.has(plan[k].id)) plan.splice(k, 1);
      log(`⚠ 막힌 대본 ${blocked.length}편을 빼고 나머지 ${plan.length}편을 만듭니다`);
      if (!plan.length) return { dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), aborted: false, failed: 0, stoppedEarly: false, remaining: 0 };
    }
  }
  S.abort = false;
  _mp4DupAll = null;                        // 지난 큐의 「이번 큐 나머지도 같게」 선택이 남지 않게
  _stopAfterItem = false;                    // 지난 큐의 「이번 편까지만」 예약이 남아 새 큐가 첫 편 뒤에 멈추지 않게
  log(`⚡⚡ 큐 순차 제작 시작 — 총 ${plan.length}개`);
  { const _mix = require('./core/queue-channel').channelMix(plan.map((e) => S.modes.longform.items.find((x) => x.id === e.id)).filter(Boolean), common.presetName);
    if (_mix.mixed) log(`🔀 채널 섞임 — ${_mix.counts.map(([n, k]) => `${n} ${k}편`).join(' · ')} (목소리·스타일·자막·완성 종류는 대본마다 자기 채널 · 이미지·비디오 도구는 헤더)`); }
  let okN = 0, failN = 0, skipN = 0, stoppedLeft = 0;
  for (let i = 0; ; i++) {
    if (i >= plan.length) {   // 📥 계획을 다 돌았으면 — 그동안 받은 편이 있으면 이어서(자동 제작만 extend 를 준다)
      const more = (typeof args.extend === 'function' && !S.abort && !_stopAfterItem) ? (args.extend(plan) || []) : [];
      if (!more.length) break;
      plan.push(...more);
      log(`📥 만드는 동안 받은 편 ${more.length}편을 이어서 만듭니다 (모두 ${plan.length}편)`);
    }
    if (S.abort) { log('⏹ 큐 중단됨 — 남은 대본 보존'); break; }
    if (_stopAfterItem) {                    // ⏸ 방금 끝낸 대본까지만 — 다음 대본은 시작하지 않는다
      stoppedLeft = _batchRemaining(plan, i, S.modes.longform.items);
      if (stoppedLeft > 0) log(`⏸ 「이번 편까지만」 — 여기서 멈춥니다. 남은 ${stoppedLeft}편은 그대로 보존(⚡ 만들기를 다시 누르면 이어서)`);
      break;
    }
    const entry = plan[i] || {};
    storeActive(); // 직전 항목 편집분 저장
    S.mode = 'longform';
    const q = S.modes[S.mode];
    const it = q.items.find((x) => x.id === entry.id);
    if (!it) { log(`(건너뜀) 큐 항목 없음 [${i + 1}/${plan.length}]`); continue; }
    // 이미 완료(done)된 항목은 건너뜀 — 다시 만들지 않고 .vrew 도 다시 열지 않음(필요하면 vrew 버튼으로 열기).
    //   활성 전환(무거운 대본 재렌더)·vrew 재열기를 안 하므로 만들기 눌렀을 때 멈춤도 크게 줄어듦.
    if (it.status === 'done' && it.run?.completed) { skipN++; log(`⏭ [${i + 1}/${plan.length}] 이미 완료 — 건너뜀: ${path.basename(it.scriptPath || '') || it.id}`); continue; }
    // 🎬 화면(activeId)은 바꾸지 않는다 — 이 대본은 제작 칸(makeRun)에서 만들고, 사람은 다른 대본을 보고 고칠 수 있다(v0.9.23 · 로이 2026-10-15)
    if (!it.parsed) { log(`(건너뜀) 대본 비어있음 [${i + 1}/${plan.length}]`); continue; }
    pushDtoUpdate();
    const label = (it.parsed.fileTitle) || (it.scriptPath || '');
    log(`▶ [${i + 1}/${plan.length}] 롱폼 · ${label}`);
    _mkQueuePos = { idx: i + 1, total: plan.length };
    // 항목 설정은 **서버쪽 it.settings(진짜 최신)** 우선 — 렌더러 plan(entry.settings)은 디바운스 저장이
    //   DTO 로 안 돌아와 stale 일 수 있음(예: 이미지 도구를 comfy 로 바꿔도 plan 엔 옛 rotate 가 실려 순환 실행됨).
    const s = { ...(entry.settings || {}), ...(it.settings || {}) };
    try {
      // 이미지·비디오 생성 도구는 **헤더(공통=큐 단위) 우선** — "어느 서비스/GPU로 만드냐"는 큐 전체 공통 선택이라,
      //   헤더에서 고른 도구(예 ComfyUI Krea2)를 큐 전 항목에 적용한다. 헤더값이 없을 때만 항목 저장값 폴백.
      //   (예전엔 항목별 stale 값이 우선이라, 이어받기한 대본이 옛 도구로 되돌아가던 문제 — 로이 결정 2026-07-22.)
      //   🗑 지운 옛 영상 도구는 core/engine-migrate 가 「없음(이미지만)」으로 읽는다 · Flow 도 v0.9.67 에 지웠다 → 「없음」
      // 📥 자동 제작 = 도구·스타일·자막·완성 종류 모두 **그 대본 채널 설정값**(헤더가 없다 — 로이가 헤더에서 그 채널을 고른 것과 같은 값 · core/inbox.autoItemOpts 한 곳)
      const _auto = common.auto ? require('./core/inbox').autoItemOpts(resolvePreset(s.presetName || null)) : null;
      const rawVe = _auto ? _auto.videoEngine : (common.videoEngine != null) ? common.videoEngine : (s.videoEngine != null ? s.videoEngine : 'none');
      const _ve0 = rawVe === 'flow' ? 'none' : require('./core/engine-migrate').migrateVideo(rawVe).v;
      const ie = _auto ? _auto.imgEngine : (common.imgEngine != null) ? common.imgEngine : (s.imgEngine || '');
      // 🔴 채널(목소리)은 **항목값 우선 → 헤더 폴백**. 둘 다 없으면 getPreset(null)=기본 채널이 되어
      //   **엉뚱한 목소리로 조용히 합성**된다(2026-08-31 실사고). 배속·AI고지도 같은 구멍이라 함께 폴백한다.
      const _pn = s.presetName || common.presetName || null;
      if (!s.presetName && common.presetName) log(`  ⓘ 이 대본에 채널이 저장돼 있지 않아 헤더 채널 「${common.presetName}」 을 씁니다`);
      if (!_pn) log('  ⚠ 채널이 지정되지 않았습니다 — 기본 채널의 목소리로 만들어집니다');
      // 🔀 다른 채널 대본 = 그림 스타일·자막·완성 종류도 그 채널(v0.9.41 · core/queue-channel 한 곳) — 헤더와 같은 채널이면 {}
      const _ov = _auto ? _auto.ov : require('./core/queue-channel').channelOverrides(_pn ? resolvePreset(_pn) : null, common.presetName);
      if (_auto) log(`  📥 채널 「${_pn}」 설정값 — 이미지 ${ie} · 비디오 ${_ov.videoEngine === 'none' ? 'none' : _ve0} · 스타일 ${_ov.styleId || '(채널 없음)'} · 자막 ${_ov.captionMaxChars}자 · 완성 ${_ov.outTarget || s.outTarget || 'vrew'} · 업로드 ${_auto.uploadAfter === 'on' ? '켬(채널 업로드채널)' : '끔(채널에 업로드채널 없음)'}`);
      else if (Object.keys(_ov).length) log(`  🔀 채널 「${_pn}」 대본 — 스타일 ${_ov.styleId || '(채널 없음)'} · 자막 ${_ov.captionMaxChars}자 · 완성 ${_ov.outTarget || '(헤더)'} (그 채널 설정)`);
      // 🎬 채널 비디오 「없음」 = 헤더 도구보다 이긴다(끄는 쪽만 · v1.0.14)
      const ve = _ov.videoEngine === 'none' ? 'none' : _ve0;
      if (ve === 'none' && _ve0 !== 'none') log(`  🎬 채널 「${_pn}」 비디오 = 없음 — 이 대본은 영상을 만들지 않습니다(헤더 도구 무시)`);
      // 📦 패키징 없이 넣은 대본(v1.0.69) — 지금 다시 보고, 아직 미완이면 업로드만 하지 않는다(제목·설명·썸네일이 없는 영상이 올라가지 않게)
      let _noUp = false;
      if (it.noPack) { const _pk = require('./core/today-scripts').packagingStatus(it.scriptPath, { thumbRoot: thumbRoot() }); if (_pk.ok) it.noPack = false; else { _noUp = true; log(`  📦 패키징 미완으로 넣은 대본 — 업로드는 하지 않습니다(빠진 것: ${_pk.missing.join('·')})`); } }
      const _rg = _itemRange(s, it.parsed);
      if (ve !== 'none') log(`  🎬 영상 범위 G${_rg.fromNum}~G${_rg.toNum} (${_rg.src})`);
      await makeRun(it, () => runMakeAllCore({   // 🎬 제작 칸 — 화면은 사람이 고른 대본에 그대로 둔다
        engine: ie, presetName: _pn,
        speed: (s.ttsSpeed != null ? s.ttsSpeed : (common.ttsSpeed != null ? common.ttsSpeed : null)),
        // 이미지 스타일도 **헤더(공통) 우선** — 항목 저장값만 보면, 대본을 열고 바로 만들기를 누를 때(저장 전)
        //   styleId 가 null 이 되어 **스타일 프롬프트가 아예 안 붙어 실사 이미지가 나오는** 사고가 있었음.
        //   📜 헤더가 「대본스타일」이면 대본마다 자기 🎨 줄(_queueItemStyle 한 곳 · v0.9.64)
        styleId: _queueItemStyle(common.styleId != null ? common.styleId : (s.styleId || null), common, _ov, it.parsed && it.parsed.projects && it.parsed.projects[0]),
        // ⚠ 영상 범위 = **대본마다 자기 범위**(_itemRange) — 헤더 범위를 모든 대본에 덮지 않는다(v0.5.73).
        fromNum: _rg.fromNum, toNum: _rg.toNum, vidSel: _rg.sel || '',
        videoEngine: ve, flowVideoModel: common.flowVideoModel || s.flowVideoModel || 'Veo 3.1 - Lite', flowCount: common.flowCount || s.flowCount || 'x1',
        captionStyle: ('captionStyle' in _ov ? _ov.captionStyle : (common.captionStyle || null)), captionMaxChars: (_ov.captionMaxChars || common.captionMaxChars || 7),
        aiNotice: (s.aiNotice != null ? !!s.aiNotice : !!common.aiNotice), // AI 고지 — 항목값 없으면 헤더값
        // ⚠ 출력 방식은 **헤더(공통) 우선** — 이미지·비디오 도구와 같은 성격(큐 전체 공통, v0.3.61 정책).
        outMode: (common.outMode != null ? common.outMode : (s.outMode || 'full')),
        // ✏ 완성물 종류도 **헤더(공통) 우선** — 큐 전체 공통 선택(v0.3.61 정책).
        outTarget: (_ov.outTarget || (common.outTarget != null ? common.outTarget : (s.outTarget || 'vrew'))),
        dry: !!(process.env.PM_UI_SMOKE && common.dry), openVrew: openEach, // openEach=순차 .vrew 열기(단건과 동일). 폴더는 열지 않음 · dry(무음)는 E2E 전용(test:makeview)
        // ⬆ 화면 큐 = 헤더 「완성 후 업로드」 하나만(2026-10-14) · 📥 자동 제작 = 그 채널에 업로드채널(ytChannelId)이 있으면 올림(core/inbox.autoItemOpts 한 곳 · v1.0.66)
        uploadAfter: _auto ? _auto.uploadAfter : ((common.uploadAfter === 'on' || common.uploadAfter === 'off') ? common.uploadAfter : null),
        _fromQueue: true,   // 🟥 미확인 경험이면 묻지 않고 그 편을 건너뛴다
        noUpload: _noUp,
      }));
      okN++;
    } catch (e) {
      const aborted = S.abort || e.code === 'MAKE_ABORTED';
      it.status = aborted ? 'interrupted' : 'failed';
      if (!aborted) failN++;
      if (common.auto) _inboxItemEnd(it, aborted ? 'aborted' : 'failed', e.message);   // 📥 받은 편의 실패 → 쪽지를 거절로(사유와 함께)
      markItemRun(it, 'end'); pushDtoUpdate();
      log(`${aborted ? '⏹ 중단' : '✗ 실패'}: ${label} — ${e.message} (미완료 작업 우선 — 다음 대본은 시작하지 않음)`);
      break;
    }
    pushDtoUpdate();
  }
  _stopAfterItem = false;
  _mp4DupAll = null;
  _mkQueuePos = null;
  log(`⚡⚡ 큐 제작 종료 — 성공 ${okN} · 실패 ${failN}${skipN ? ` · 완료건너뜀 ${skipN}` : ''}${stoppedLeft ? ` · ⏸ 남김 ${stoppedLeft}` : ''}`);
  // ⚠ 큐가 끝나도 탐색기를 열지 않는다(로이 2026-08-12) — .vrew 는 항목마다 열리므로 충분.
  return { dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), aborted: !!S.abort, failed: failN, stoppedEarly: stoppedLeft > 0, remaining: _batchRemaining(plan, 0, S.modes.longform.items) };
})); }

// ── 🤖 2.0 무인 제작 — 주문서 한 장 → 결과서 한 장(v1.0.18 · docs/요청서_2.0무인제작_2026-11-04.md ①~⑮) ──────────────
//   입구 = tools/order.js → bootstrap(--order 등 · PM_HEADLESS) → _headlessMain. 판정·꼴은 core/order-contract 한 곳.
//   제작은 화면의 ⚡ 만들기와 같은 길(_openScriptEntries → makeRun → runMakeAllCore) · 업로드는 같은 관문(enqueueYtUpload → runYtUpload).
//   ⛔ 채널 설정 파일을 바꾸지 않는다 — 주문 값은 이 프로세스 안에서만 덮는다(P.setPresetOverride).
//   ⛔ 바깥 유료 호출 0 — PM_NO_PAID(Claude·kie·Gemini 입구가 막는다) + 엔진은 로컬만(주문서 검사가 거절) + 끊어 읽기 끔(PM_CAPMARKS_OFF).
//   🚦 GPU 차례는 화면 제작과 같다 — 음성 = 서버 GpuGate(원격 먼저) · 그림 = 장마다 _yieldGpuToRemote.
const ORDER_EXIT = { '성공': 0, '실패': 1, '거절': 2, '중단됨': 3 };
function _headlessArg(name) {
  const a = process.argv;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === `--${name}`) return a[i + 1] && !String(a[i + 1]).startsWith('--') ? a[i + 1] : true;
    if (String(a[i]).startsWith(`--${name}=`)) return String(a[i]).slice(name.length + 3);
  }
  return null;
}
function _headlessOut(obj) { try { process.stdout.write(JSON.stringify(obj) + '\n'); } catch (_) {} }
async function _headlessMain() {
  let code = 1;
  process.on('uncaughtException', (e) => { logToFile(`🤖 무인 실행 — 처리 못 한 오류: ${(e && e.stack) || e}`); });
  process.on('unhandledRejection', (e) => { logToFile(`🤖 무인 실행 — 처리 못 한 거절: ${(e && e.stack) || e}`); });
  try {
    logToFile(`──────── Priming v${appDiskVersion()} 무인 실행 시작 (${process.argv.slice(2).filter((x) => String(x).startsWith('--')).join(' ')}) ────────`);
    const order = _headlessArg('order'), check = _headlessArg('order-check'), conn = _headlessArg('yt-connect'), reg = _headlessArg('register');
    if (typeof order === 'string') code = await runOrderHeadless(order);
    else if (typeof reg === 'string') code = await _headlessRegister(reg);
    else if (typeof check === 'string') code = await runOrderHeadless(check, { checkOnly: true });
    else if (_headlessArg('list-names')) { _headlessOut(await _orderKnownNames()); code = 0; }
    else if (typeof conn === 'string') code = await _headlessYtConnect(conn, _headlessArg('client'), { urlOut: !!_headlessArg('url-out'), expect: _headlessArg('expect') });
    else { logToFile('🤖 무인 실행 — 할 일이 없습니다(--order <주문서> · --order-check <주문서> · --register <등록 파일> · --list-names · --yt-connect <앱 이름> [--client <파일>] [--url-out] [--expect <채널 ID>])'); code = 64; }
  } catch (e) { logToFile(`🤖 무인 실행 오류: ${(e && e.stack) || e}`); code = 1; }
  try { for (const w of WORLD.names) WORLD.run(w, () => { try { writeSnapshotSync(); } catch {} }); } catch {}
  app.exit(code);
}
/** ⑭ 이름으로 부르기 — Priming 채널(이름·목소리·그림 도구·그림체) · 음성 서버 목소리 · 그림체 id. 비밀 값은 싣지 않는다. */
async function _orderKnownNames() {
  const channels = require('./tts/preset-store').loadAll().filter((p) => p && p.name && !String(p.name).startsWith('__')).map((p) => {
    const rv = String(p.voiceCloneRefAudio || '');
    return { name: p.name, voice: rv.startsWith('srv:') ? rv.slice(4) : (rv ? '(파일) ' + path.basename(rv) : ''), voiceEngine: TtsEngines.resolveEngine(p), imgEngine: p.imgEngine || '', videoEngine: p.videoEngine || '', style: p.styleLong || p.styleId || '', speed: p.speedLong != null ? p.speedLong : null, ytChannelId: p.ytChannelId ? '(있음)' : '' };
  });
  let voices = null;
  try { const v = await require('./tts/asr-client').listServerVoices(); if (Array.isArray(v)) voices = v.map((x) => (typeof x === 'string' ? x : (x && x.name) || '')).filter(Boolean); } catch (_) {}
  const styles = require('./core/style-store').loadAll().map((x) => ({ id: x.id, name: x.name || '' }));
  return { at: require('./core/order-contract').kst(), channels, voices, styles };
}
/** ⑭ 새 채널 등록 — 등록 파일 한 장 → 2.0 용 새 채널(새 이름) + 등록 결과서 한 장(core/channel-register 한 곳 · 저장은 화면과 같은 길) */
async function _headlessRegister(file) {
  const CR = require('./core/channel-register');
  const OC = require('./core/order-contract');
  const ASR = require('./tts/asr-client');
  const RV = require('./core/ref-voice');
  const cfg = OC.loadConfig();
  const name = CR.regName(file);
  const L = (m) => log(`🤖 [등록 ${name}] ${m}`);
  L(`등록 파일 받음 — ${file}`);
  let res;
  try {
    res = await CR.register(file, {
      presets: require('./tts/preset-store'),
      styles: require('./core/style-store'),
      listVoices: () => ASR.listServerVoices(),
      voiceAudio: (n) => ASR.getServerVoiceAudio(n),
      localVoice: (n) => { try { return fs.readFileSync(path.join(RV.REF_DIR(), n + '.wav')); } catch (_) { return null; } },
      checkAudio: (buf, text, lang) => require('./core/tts-backcheck').checkAudio(buf, text, lang, os.tmpdir()),
      // 보이스디자인 「저장」과 같은 길 — 이 PC 참조음성 폴더(서버 PC 는 서버 라이브러리 폴더) + 서버 공용 라이브러리(같은 바이트면 서버가 중복으로 본다)
      saveVoice: async ({ name: n, text, wavBuffer }) => {
        if (!fs.existsSync(path.join(RV.REF_DIR(), n + '.wav'))) RV.saveLocal(n, wavBuffer, text);
        return uploadRefVoice({ name: n, text, instruct: '', wavBuffer });
      },
      wavSec: (buf) => require('./core/wav-slice').parseWav(buf).durationSec,
      pushStyles: () => pushStylesToServer(),
      afterPreset: () => exportChannelStyles(),
      log: L,
      at: OC.kst(),
      version: appDiskVersion(),
    });
  } catch (e) {
    res = Object.assign(CR.blankResult(null, { name, at: OC.kst(), version: appDiskVersion() }), { status: CR.STATUS.fail, reason: OC.reasonLine(e) });
  }
  let out = null;
  try { out = OC.writeResultOnce(cfg.regResultsDir, name, res); L(`등록 결과서 — ${res.status}${res.reason ? ' · ' + res.reason : ''} → ${out}`); }
  catch (e) { L(`⚠ 등록 결과서를 쓰지 못했습니다 — ${e.message}`); }
  _headlessOut({ ...res, resultFile: out });
  return CR.EXIT[res.status] != null ? CR.EXIT[res.status] : 1;
}
/** ④ 2.0 의 OAuth 앱으로 채널 연결 — 로이가 앞에 있을 때만(브라우저가 열린다). 앱 정보·토큰은 그 앱 이름의 프로필 파일에 암호화(safeStorage). */
// 🔗 --url-out = 브라우저를 열지 않고 동의 주소를 stdout JSON 한 줄 {authUrl} 로 넘긴다(2.0 이 ego-lite 채널 프로필로 연다 · 주소에 비밀값 없음 · 로그에 싣지 않는다)
// --expect <채널 ID> = 다른 채널을 고르면 저장하지 않는다(mismatch · 끝 코드 1 · revoke 안 함) · 기다림 15분
async function _headlessYtConnect(appName, clientFile, { urlOut = false, expect = null } = {}) {
  const OC = require('./core/order-contract');
  const YT = require('./core/youtube-upload');
  const cfg = OC.loadConfig();
  const profile = YT.setAuthProfile(cfg.uploadApps[appName] || appName);
  if (!profile) { _headlessOut({ ok: false, error: '앱 이름이 비었습니다' }); return 2; }
  if (typeof clientFile === 'string') {
    const r = YT.importClient(clientFile);
    if (!r.ok) { _headlessOut({ ok: false, error: r.error }); return 1; }
    log(`🤖 유튜브 앱 「${appName}」 — 클라이언트 파일을 암호화해 넣었습니다(프로필 ${profile})`);
  }
  const expectId = typeof expect === 'string' && expect.trim() ? expect.trim() : '';
  // 🌐 --url-out 이 없으면 「링크를 열 브라우저」 설정을 따른다(설정이 「주소만 넘기기」여도 같은 JSON 한 줄)
  const handUrl = (u) => { _headlessOut({ authUrl: u }); log('🔗 동의 주소를 2.0 에 넘겼습니다(브라우저는 열지 않음) — 허용을 기다립니다(15분)'); };
  const openUrl = urlOut ? handUrl : (u) => openLink(u, { allowHeadless: true, hand: handUrl });
  const r = await YT.connectChannel({ openUrl, log, expectId: expectId || undefined, timeoutMs: 15 * 60 * 1000 });
  _headlessOut(r.ok ? { ok: true, profile, channelId: r.channelId || (r.channel && r.channel.id) || '', title: r.title || (r.channel && r.channel.title) || '' }
    : { ok: false, error: r.error, ...(r.mismatch ? { mismatch: true, picked: r.picked, expect: expectId } : {}) });
  return r.ok ? 0 : 1;
}
function _orderLockFile() { return path.join(os.homedir(), '.priming-maker', 'order-running.json'); }
function _pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
/** 무인 실행이 지금 도는가(로이 앱이 ComfyUI 를 끄기 전에 본다) */
function orderRunnerActive() {
  try { const j = JSON.parse(fs.readFileSync(_orderLockFile(), 'utf8')); return !!(j && j.pid && j.pid !== process.pid && _pidAlive(j.pid)); } catch (_) { return false; }
}
// 🖼 ⑧ 썸네일 배경 — 글자 없는 원본 PNG 1280×720 한 장(로컬 Qwen · 그 편 영상 바로 뒤). 이미 있으면 그대로(이어 하기).
async function _orderThumbBg(prompt, styleId, outPath) {
  if (fs.existsSync(outPath)) { log(`🖼 썸네일 배경 — 이미 있어 그대로 씁니다 (${path.basename(outPath)})`); return outPath; }
  const CI = require('./core/comfy-image');
  const cfg = _forceLocalComfy(CI.loadConfig());
  cfg.workflowPath = _localQwenWfPath(cfg);
  const eng = new CI.ComfyImage(cfg, log);
  const stylePrompt = styleId ? (require('./core/style-store').getPrompt(styleId) || '') : '';
  const full = P.buildImagePrompt(stylePrompt, `${prompt}. Background artwork only, clean surfaces, leave open space for a title.`);
  return _withLocalQwenStop(null, log, async () => {
    const r0 = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
    if (!r0.ok) throw new Error(r0.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    await awaitForeignTtsIdle('썸네일 배경', log, { untilDone: true });
    await _yieldGpuToRemote(log);
    if (S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    log(`🖼 썸네일 배경 — 1280×720 한 장 그립니다(로컬 Qwen · 글자 없음)`);
    const tmp = outPath.replace(/\.png$/i, '') + '.tmp.png';
    const r = await eng.textToImage({ prompt: full, dims: { w: 1280, h: 720 }, outputPath: tmp, abortSignal: () => S.abort });
    if (S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    if (!r.success) throw new Error('썸네일 배경 그림 실패 — ' + (r.error || ''));
    const got = r.imagePath || tmp;
    const z = require('./vrew/vrew-builder').readImageSize(got);
    if (z && z.w === 1280 && z.h === 720 && /\.png$/i.test(got)) fs.renameSync(got, outPath);
    else {   // 크기·꼴이 다르면 1280×720 PNG 로 맞춘다(원본 비율 16:9 그대로)
      await new Promise((res, rej) => require('child_process').execFile(require('./core/media-utils').getFfmpegPath(), ['-y', '-hide_banner', '-loglevel', 'error', '-i', got, '-vf', 'scale=1280:720:flags=lanczos', '-frames:v', '1', outPath], { windowsHide: true }, (e) => (e ? rej(e) : res())));
      try { fs.rmSync(got, { force: true }); } catch (_) {}
    }
    if (await looksBadImage(outPath)) { try { fs.rmSync(outPath, { force: true }); } catch (_) {} throw new Error('썸네일 배경이 검정·노이즈로 나왔습니다'); }
    log(`✓ 썸네일 배경 → ${path.basename(outPath)}`);
    return outPath;
  });
}
// ── 🎨 코덱스 그림 엔진(2.0 덧붙임3 ㉞~㊶ · v1.0.33) — 무인 주문 전용 · 그림 단계 전에 미리 그려 그룹에 얹는다(그 뒤 제작 길은 그대로) ──
//   ⛔ API 키 · 크레딧 0(core/codex-image.preflight) · 코덱스 폴더는 복사만 · 막히면 편 통째로 로컬 Qwen(섞지 않음) · 동시 4줄(상한 6) · 재시도 한 번
const CODEX_DIR = '_코덱스';
class CodexFail extends Error { constructor(m) { super(m); this.codexFail = true; } }
function _codexInScope(cx, g) { return cx.scope === 'all' || !!g.isIntro; }
/** 이 장면의 캐릭터 셋 참조 그림(표정 9칸 · 전신) — `> 👤 인물:` 의 이름 중 셋이 있는 것만 */
function _codexRefs(cx, g) {
  const out = [];
  for (const n of (g.cast || [])) { const c = cx.charset && cx.charset[n]; if (c) out.push(c.expr, c.body); else if (cx.warnings && !cx.warnings.includes('cast:' + n)) { cx.warnings.push('cast:' + n); cx.notes.push(`👤 「${n}」 은 주문 인물 목록에 없어 참조 없이 그립니다`); } }
  return out.filter((f) => f && fs.existsSync(f));
}
/** 코덱스 한 장(실패하면 한 번 더 · 그래도 안 되면 CodexFail) → 원본 경로(<편>/_코덱스/원본/…) · 기록은 cx.images */
async function _codexDraw(cx, { kind, g = null, name = null, label, prompt, refs = null, transparent = false }) {
  const CX = require('./core/codex-image');
  if (cx.failed) throw new CodexFail(cx.failed);
  let last = '';
  for (let t = 1; t <= 2; t++) {
    if (S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    const raw = path.join(cx.dir, '원본', `${label}${t > 1 ? '_재시도' : ''}.png`);
    const r = await CX.generate({ exe: cx.exe, prompt, refs, transparent, outPath: raw, workDir: cx.workDir, timeoutMs: cx.timeoutMs, abortSignal: () => S.abort || !!cx.failed, ...(cx.prefixArgs ? { prefixArgs: cx.prefixArgs } : {}) });
    if (r.aborted && S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    if (r.usage) cx.usageEnd = r.usage;
    const rec = { kind, g, name, label, ok: !!r.ok, try: t, sec: r.sec, toolSec: (r.toolSec && r.toolSec.length) ? r.toolSec.reduce((a, b) => a + b, 0) : null, usedAfter: r.usage ? r.usage.usedPercent : null, refs: (refs || []).map((f) => path.basename(f)), transparent: !!transparent, thread: r.threadId || null, error: r.ok ? null : r.error };
    cx.images.push(rec);
    if (r.ok) {
      if (r.usage && r.usage.hasCredits) { cx.failed = '코덱스 계정에 크레딧이 생겼습니다(한도를 넘으면 돈이 나갈 수 있음) — 코덱스를 멈춥니다'; throw new CodexFail(cx.failed); }
      if (r.usage && r.usage.usedPercent != null && r.usage.usedPercent >= cx.cap && !cx.capCrossed) { cx.capCrossed = true; cx.notes.push(`주간 사용량 ${r.usage.usedPercent}% 가 상한 ${cx.cap}% 를 넘었습니다 — 이 편은 코덱스로 마치고 다음 편부터 Qwen`); }
      try { const led = cx.ledger; led.files[raw] = { kind, g, name, at: require('./core/order-contract').kst() }; fs.writeFileSync(path.join(cx.dir, '기록.json'), JSON.stringify(led, null, 1)); } catch (_) {}
      return raw;
    }
    last = r.error || '그림 없음';
    log(`🎨 ⚠ 코덱스 ${label} ${t}번째 실패 — ${last}`);
  }
  cx.failed = `코덱스 ${label} 두 번 실패 — ${last}`;
  throw new CodexFail(cx.failed);
}
/** 실행 전 — 실행 파일 · 확인 셋 · 주간 상한 · 섞임(이미 Qwen 그림이 있는 편) → cx(active 면 코덱스) */
async function _orderCodexPrep(it, order, L) {
  const CX = require('./core/codex-image');
  const c = order.codex || {};
  const cx = { active: false, why: '', scope: c.scope || 'all', conc: CX.concOf(c.concurrency), cap: CX.capOf(c.capPercent), timeoutMs: c.timeoutSec ? c.timeoutSec * 1000 : undefined,
    cli: null, preflight: null, usageStart: null, usageEnd: null, images: [], notes: [], warnings: [], charset: {}, reverted: null, capCrossed: false, failed: null,
    dir: path.join(it.outRoot, CODEX_DIR), workDir: path.join(os.tmpdir(), 'priming-codex-work'), ledger: { files: {} }, phaseSec: {} };
  try { cx.ledger = JSON.parse(fs.readFileSync(path.join(cx.dir, '기록.json'), 'utf8')); if (!cx.ledger.files) cx.ledger.files = {}; } catch (_) {}
  const found = await CX.findCodex();
  cx.cli = { exe: found.exe, version: found.version, tried: found.tried.map((t) => ({ dir: t.dir, version: t.version || null, why: t.why || null })) };
  if (!found.exe) { cx.why = '코덱스 실행 파일을 찾지 못했습니다(bin\\*\\codex.exe 중 --version 이 답하는 것이 없음)'; return cx; }
  cx.exe = found.exe; if (found.prefixArgs) cx.prefixArgs = found.prefixArgs;
  cx.usageStart = CX.latestUsage();
  cx.preflight = await CX.preflight({ usageNow: cx.usageStart });
  if (!cx.preflight.ok) { cx.why = '실행 전 확인 어긋남 — ' + cx.preflight.why; return cx; }
  if (cx.usageStart && cx.usageStart.planType && cx.usageStart.planType !== 'team') cx.notes.push(`⚠ plan_type 이 「${cx.usageStart.planType}」 입니다(지금 값 team 과 다름 — 한도 셈이 달라질 수 있음)`);
  if (cx.usageStart && cx.usageStart.usedPercent != null && cx.usageStart.usedPercent >= cx.cap) { cx.why = `주간 사용량 ${cx.usageStart.usedPercent}% ≥ 상한 ${cx.cap}% — 이 편은 통째로 로컬 Qwen`; return cx; }
  // 섞임 막기 — 범위 안 장면에 코덱스가 그리지 않은 그림이 이미 있으면(지난 실행이 Qwen 으로 그림) 이 편은 Qwen 으로 마저 그린다
  const pr = it.parsed.projects[0];
  const foreign = pr.groups.filter((g) => _codexInScope(cx, g) && !g.layered && g.imagePath && fs.existsSync(g.imagePath) && !Object.values(cx.ledger.files).some((x) => x.fit === g.imagePath));
  if (foreign.length) { cx.why = `이 편에 이미 코덱스가 아닌 그림이 ${foreign.length}장 있습니다(G${foreign.slice(0, 6).map((g) => g.num).join(', G')}) — 섞지 않고 로컬 Qwen 으로 마저 그립니다`; return cx; }
  fs.mkdirSync(cx.workDir, { recursive: true });
  cx.active = true;
  L(`🎨 코덱스 — ${found.version} · 확인 셋 통과 · 주간 사용 ${cx.usageStart ? cx.usageStart.usedPercent + '%' : '?(기록 없음)'} / 상한 ${cx.cap}% · 동시 ${cx.conc}줄 · 범위 ${cx.scope === 'all' ? '편 전체' : '도입부'}`);
  return cx;
}
/** 같은 실패 규칙으로 일을 n 줄 동시에 — 하나가 CodexFail 이면 남은 일은 시작하지 않고 돌던 일을 기다린 뒤 던진다 */
async function _codexPool(cx, jobs) {
  let i = 0, err = null;
  const worker = async () => { while (!err && i < jobs.length) { const j = jobs[i++]; try { await j(); } catch (e) { if (!err) err = e; } } };
  await Promise.all(Array.from({ length: Math.min(cx.conc, jobs.length) }, worker));
  if (err) throw err;
}
/** ㊳ 캐릭터 셋 — 인물마다 표정 9칸 + 전신(코덱스) · <무인 출력>\_캐릭터셋\<채널 ID>\ 에 두고 다시 쓴다 · 편의 characters\ 로 복사(㊺ 화면) */
async function _orderCodexChars(cx, it, order, L, outDir) {
  if (!order.characters.length) return;
  const CX = require('./core/codex-image'), LP = require('./core/layer-plates');
  const stylePrompt = order.style ? (require('./core/style-store').getPrompt(order.style) || '') : '';
  const lib = path.join(outDir, '_캐릭터셋', _safeFolder(order.channelId));
  fs.mkdirSync(lib, { recursive: true });
  const st = LP.styleFor(stylePrompt, 'fig');
  const KINDS = {
    expr: (p) => `${st ? st + ', ' : ''}Character expression sheet of ${p}: a 3 by 3 grid of nine head-and-shoulders portraits of the same person with nine different expressions (calm, smiling, laughing, sad, crying, angry, surprised, worried, determined), the same face, hairstyle and clothing in every cell, plain light gray background.`,
    body: (p) => `${st ? st + ', ' : ''}Full-body character reference of ${p}, standing in a neutral front view, the whole body visible from head to feet, plain light gray background.`,
  };
  const jobs = [];
  for (const c of order.characters) {
    const base = path.join(lib, _safeFolder(c.name));
    const meta = (() => { try { return JSON.parse(fs.readFileSync(base + '.json', 'utf8')); } catch (_) { return null; } })();
    const have = fs.existsSync(base + '.expr.png') && fs.existsSync(base + '.body.png');
    cx.charset[c.name] = { expr: base + '.expr.png', body: base + '.body.png', reused: have && !c.redraw };
    if (have && !c.redraw) { if (meta && meta.prompt !== c.prompt) cx.notes.push(`👤 「${c.name}」 생김새 지시문이 지난 셋과 다릅니다 — 다시 그리지 않고 지난 셋을 씁니다(다시 그리려면 redraw: true)`); continue; }
    for (const kind of ['expr', 'body']) jobs.push(async () => {
      const raw = await _codexDraw(cx, { kind: 'char', name: c.name, label: `셋_${_safeFolder(c.name)}.${kind}`, prompt: CX.withTail(KINDS[kind](c.prompt)) });
      fs.copyFileSync(raw, base + `.${kind}.png`);
    });
    jobs.push(async () => { fs.writeFileSync(base + '.json', JSON.stringify({ name: c.name, prompt: c.prompt, engine: '코덱스', at: require('./core/order-contract').kst() }, null, 1)); });
  }
  const t0 = Date.now();
  L(`👤 캐릭터 셋 — ${order.characters.filter((c) => !cx.charset[c.name].reused).length}명 그림(표정 9칸 + 전신 · 코덱스) · ${order.characters.filter((c) => cx.charset[c.name].reused).length}명은 지난 셋`);
  if (jobs.length) await _codexPool(cx, jobs);
  cx.phaseSec.chars = Math.round((Date.now() - t0) / 100) / 10;
  // ㊺ 캐릭터셋 보기 화면이 읽는 자리(<편>\characters\<이름>.<종류>.png + .json engine)로 복사
  const dst = path.join(it.outRoot, 'characters'); fs.mkdirSync(dst, { recursive: true });
  for (const c of order.characters) for (const kind of ['expr', 'body']) {
    const src = cx.charset[c.name][kind]; if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(dst, `${c.name}.${kind}.png`));
    fs.writeFileSync(path.join(dst, `${c.name}.${kind}.json`), JSON.stringify({ engine: '코덱스' }));
  }
}
/** 장면 그림 — 범위 안 · 그림이 없는 · 판 따로가 아닌 그룹 → 코덱스(참조 = 장면 인물의 셋) → 원본은 _코덱스\원본 · 확대본(㊴ CPU)을 media-1 에 */
async function _orderCodexScenes(cx, it, order, L) {
  const CX = require('./core/codex-image');
  const pr = it.parsed.projects[0];
  const stylePrompt = order.style ? (require('./core/style-store').getPrompt(order.style) || '') : '';
  const media = shortsDirs(it.outRoot, pr.shortsNum).media; fs.mkdirSync(media, { recursive: true });
  // ㊴ 확대 크기 — 렌더 출력(기본 1920×1080) · 그림 확대(⑰)를 켠 주문이면 켄번스 여유(1.22배)까지 CPU 로(GPU 업스케일 0)
  const OW = order.output ? order.output.width : 1920, OH = order.output ? order.output.height : 1080;
  const k = order.upscale ? 1.22 : 1;
  cx.fit = { w: Math.ceil(OW * k / 2) * 2, h: Math.ceil(OH * k / 2) * 2, how: `CPU Lanczos — 덮어 맞춘 뒤 가운데 자르기(원본은 _코덱스\\원본)${order.upscale ? ' · 그림 확대 주문이라 켄번스 여유 1.22배까지 CPU 로(GPU 업스케일 0)' : ''}` };
  const targets = pr.groups.filter((g) => _codexInScope(cx, g) && !g.layerOk && g.imagePrompt && g.imagePrompt.trim() && !(g.imagePath && fs.existsSync(g.imagePath)));
  if (!targets.length) { L('🎨 코덱스 장면 그림 — 그릴 장면이 없습니다(이미 있음)'); return; }
  L(`🎨 코덱스 장면 그림 ${targets.length}장 — 동시 ${cx.conc}줄${targets.some((g) => (g.cast || []).length) ? ' · 인물 참조 있음' : ''}`);
  const t0 = Date.now();
  await _codexPool(cx, targets.map((g) => async () => {
    const nn = 'G' + String(g.num).padStart(2, '0');
    const raw = await _codexDraw(cx, { kind: 'scene', g: g.num, label: nn, prompt: CX.withTail(P.buildImagePrompt(stylePrompt, g.imagePrompt)), refs: _codexRefs(cx, g) });
    const dst = P.claimPath(path.join(media, String(g.num).padStart(2, '0') + '.png'), g.imagePath, P.IMG_EXTS);   // 🔒 이웃 그룹 파일 위에 쓰지 않는다
    await CX.fitTo(raw, dst, cx.fit.w, cx.fit.h);
    if (await looksBadImage(dst)) { try { fs.rmSync(dst, { force: true }); } catch (_) {} cx.failed = `코덱스 ${nn} 이 검정·노이즈 그림`; throw new CodexFail(cx.failed); }
    g.imagePath = dst; g.imageStatus = 'done'; g.imageError = null; g.imageCleared = false; g.imageStale = false; g.imageEngine = 'codex';
    cx.ledger.files[raw] = { ...(cx.ledger.files[raw] || {}), fit: dst };
    try { fs.writeFileSync(path.join(cx.dir, '기록.json'), JSON.stringify(cx.ledger, null, 1)); } catch (_) {}
    L(`  ✓ ${nn} 코덱스 → ${path.basename(dst)}${(g.cast || []).length ? ` · 참조 ${_codexRefs(cx, g).length}장` : ''}`);
  }));
  cx.phaseSec.scenes = Math.round((Date.now() - t0) / 100) / 10;
  cx.sceneCount = targets.length;
  try { syncSnapshotNow(); } catch (_) {}
}
/** 편 통째 되돌림 — 이번 편에서 코덱스가 그린 장면·판을 영상에서 빼고(파일은 _코덱스\원본 에 남는다) 로컬 Qwen 으로 */
function _orderCodexRevert(cx, it, L, why) {
  const pr = it.parsed.projects[0];
  const fits = new Set(Object.values(cx.ledger.files).map((x) => x.fit).filter(Boolean));
  const LP = require('./core/layer-plates');
  let n = 0;
  for (const g of pr.groups) {
    if (g.imagePath && (fits.has(g.imagePath) || g.imageEngine === 'codex')) {
      const bak = path.join(cx.dir, '되돌림'); fs.mkdirSync(bak, { recursive: true });
      try { fs.renameSync(g.imagePath, path.join(bak, path.basename(g.imagePath))); } catch (_) {}
      g.imagePath = null; g.imageStatus = 'idle'; g.imageEngine = null; n++;
    }
    if (g.layerOk) {   // 코덱스 판 — 판 기록을 지우지 않고 엔진이 달라 다음 그리기가 Qwen 으로 새로 그린다
      delete g.layerOk;
      pr.overlays = (pr.overlays || []).filter((o) => !(o.kb === 'layerFig' && String(o.file || '').includes(path.sep + LP.DIR + path.sep)));
      if (g.imagePath && String(g.imagePath).includes(path.sep + LP.DIR + path.sep)) { g.imagePath = null; g.imageStatus = 'idle'; }
    }
  }
  cx.reverted = { why, atImage: cx.images.filter((x) => x.ok).length + 1, scenesCleared: n };
  cx.active = false;
  L(`🎨 ↩ 코덱스 되돌림 — ${why} · ${cx.reverted.atImage}장째에서 · 이 편의 코덱스 그림 ${n}장을 빼고(파일은 남김) 로컬 Qwen 으로 다시 그립니다`);
  try { syncSnapshotNow(); } catch (_) {}
}
/** ㊲① 썸네일 배경 여러 안 — 코덱스면 코덱스(1280×720 으로 맞춤) · 아니면(또는 실패) 로컬 Qwen 한 장씩 */
async function _orderThumbs(cx, order, outBase, L) {
  const out = [];
  for (let i = 0; i < order.thumbPrompts.length; i++) {
    const dst = `${outBase}_썸네일배경_${i + 1}.png`;
    if (fs.existsSync(dst)) { out.push({ file: dst, engine: '지난 실행' }); continue; }
    if (cx && cx.active && !cx.failed) {
      try {
        const stylePrompt = order.style ? (require('./core/style-store').getPrompt(order.style) || '') : '';
        const raw = await _codexDraw(cx, { kind: 'thumb', label: `썸네일_${i + 1}`, prompt: require('./core/codex-image').withTail(P.buildImagePrompt(stylePrompt, `${order.thumbPrompts[i]}. Background artwork only, clean surfaces, leave open space for a title.`)) });
        await require('./core/codex-image').fitTo(raw, dst, 1280, 720);
        out.push({ file: dst, engine: '코덱스' }); continue;
      } catch (e) { if (e && e.code === 'MAKE_ABORTED') throw e; cx.failed = null; L(`🖼 ⚠ 썸네일 ${i + 1} 코덱스 실패 — 로컬 Qwen 으로 · ${(e && e.message) || e}`); }
    }
    await _orderThumbBg(order.thumbPrompts[i], order.style, dst);
    out.push({ file: dst, engine: '로컬 Qwen' });
  }
  return out;
}
/** ㊶ 결과서 칸 — 재서 적기만 */
function _codexLogOf(cx) {
  if (!cx) return null;
  const ok = cx.images.filter((x) => x.ok);
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const by = (k) => ok.filter((x) => x.kind === k).length;
  return {
    engine: cx.reverted ? '되돌림 — 로컬 Qwen' : (!cx.images.length && cx.why ? '로컬 Qwen(코덱스 쓰지 않음)' : (cx.scope === 'intro' ? '도입부만 코덱스 + 로컬 Qwen' : '코덱스')),
    notUsedWhy: cx.why || null, scope: cx.scope, concurrency: cx.conc, capPercent: cx.cap,
    cli: cx.cli, preflight: cx.preflight ? cx.preflight.checks : null, preflightOk: cx.preflight ? cx.preflight.ok : null,
    usedPercentStart: cx.usageStart ? cx.usageStart.usedPercent : null, usedPercentEnd: cx.usageEnd ? cx.usageEnd.usedPercent : (cx.usageStart ? cx.usageStart.usedPercent : null),
    resetsAt: (cx.usageEnd || cx.usageStart || {}).resetsAt || null, windowMinutes: (cx.usageEnd || cx.usageStart || {}).windowMinutes || null,
    planType: (cx.usageEnd || cx.usageStart || {}).planType || null, hasCredits: (cx.usageEnd || cx.usageStart) ? !!(cx.usageEnd || cx.usageStart).hasCredits : null,
    capCrossed: cx.capCrossed, reverted: cx.reverted,
    counts: { scenes: by('scene'), plates: by('bg') + by('fig'), characterSheets: by('char'), thumbs: by('thumb'), failedTries: cx.images.filter((x) => !x.ok).length },
    secMedian: med(ok.filter((x) => !x.refs.length).map((x) => x.sec)), secMedianWithRefs: med(ok.filter((x) => x.refs.length).map((x) => x.sec)),
    secEffectiveScenes: cx.phaseSec.scenes && cx.sceneCount ? Math.round(cx.phaseSec.scenes / cx.sceneCount * 10) / 10 : null,
    phaseSec: cx.phaseSec, fit: cx.fit || null, tail: require('./core/codex-image').TAIL,
    images: cx.images.map((x) => ({ kind: x.kind, g: x.g, name: x.name, ok: x.ok, try: x.try, sec: x.sec, toolSec: x.toolSec, usedAfter: x.usedAfter, refs: x.refs, transparent: x.transparent, error: x.error })),
    notes: cx.notes,
    rights: 'ChatGPT Business = OpenAI Services Agreement §4.1 「Customer … (b) owns all Output」(Effective 2026-01-01 · 2.0 11-05 열람) — 같은 지시문이면 남도 비슷한 그림을 받을 수 있음(배타권 없음)',
  };
}
/**
 * 🎞 ㊸ 판 따로(2.0 덧붙임4 ⓒ · v1.0.33) — `> 🎞 판: 따로` 장면마다 배경판(16:9) · 인물판(세로 · 단색 바탕)을 그리고
 *   인물판의 바탕색을 빼서(core/layer-plates — 분리 모델 없음) 그룹 그림 = 배경판 · 삽입 그림(kb 'layerFig') = 투명 인물판 + 발밑 그림자.
 *   어긋나면(지시문 없음 · 엔진 · 바탕 · 잘림 · 가장자리 · 빛) 그 장면만 한 장으로 되돌리고 까닭을 남긴다(아래 제작이 보통 그림 한 장을 그린다).
 *   ⛔ 지시 줄이 없으면 아무 일도 하지 않는다(test:nodirective) · 원본 그림은 지우지 않는다(다시 주문 = _판/_다시주문 으로 옮김)
 *   기록 <편>/_판/Gnn.json(지시문이 같으면 다음 실행에서 다시 그리지 않고 그 결과를 쓴다 — 되돌린 장면도 그대로)
 *   → { scenes:[{ g, ok, why, bgSec, figSec, tries, checks, files }] } | null(판 따로 장면 없음)
 */
async function _orderLayerPlates(it, order, redoNums, L, cx = null) {
  const LP = require('./core/layer-plates');
  const pr = it.parsed.projects[0];
  const gs = pr.groups.filter((g) => g.layered);
  if (!gs.length) return null;
  const OL = require('./core/overlay-layers');
  const out = [];
  const isAuto = (o) => o && o.kb === 'layerFig' && String(o.file || '').includes(path.sep + LP.DIR + path.sep);
  const revert = (g, why) => {
    delete g.layerOk;
    pr.overlays = (pr.overlays || []).filter((o) => !(isAuto(o) && path.basename(o.file).startsWith('G' + String(g.num).padStart(2, '0') + '_')));
    if (g.imagePath && String(g.imagePath).includes(path.sep + LP.DIR + path.sep)) { g.imagePath = null; g.imageStatus = 'idle'; g.imageCleared = false; }   // 배경판이 그룹 그림으로 남아 있으면 비운다 → 아래 제작이 한 장을 그린다
    out.push({ g: g.num, ok: false, why });
    L(`🎞 G${g.num} 판 따로 → 한 장으로 되돌림 — ${why}`);
  };
  const use = (g, F, rec) => {
    g.layerOk = true;
    g.imagePath = F.bg; g.imageStatus = 'done'; g.imageError = null; g.imageCleared = false; g.imageStale = false;
    const ids = OL.idsFromGroups(pr, g.num, g.num);
    const list = pr.overlays || (pr.overlays = []);
    let ov = list.find((o) => o.file === F.fig);
    if (!ov) { ov = { id: 'lay' + g.num + '_' + Date.now().toString(36), file: F.fig, name: path.basename(F.fig), kind: 'image' }; list.push(ov); }
    Object.assign(ov, { box: rec.box, kb: 'layerFig', dim: rec.dim }); OL.applyIds(ov, ids);
    out.push({ g: g.num, ok: true, why: '', bgSec: rec.bgSec, figSec: rec.figSec, tries: rec.tries, checks: rec.checks, files: { bg: F.bg, fig: F.fig, figRaw: F.figRaw } });
  };
  // 다시 주문(㊾) 장면 — 옛 판을 옮겨 두고 새로 그린다(지우지 않음)
  for (const n of (redoNums || [])) {
    const F = LP.pathsOf(it.outRoot, n);
    const mv = [F.bg, F.figRaw, F.fig, F.json].filter((f) => fs.existsSync(f));
    if (!mv.length) continue;
    const bak = path.join(F.dir, '_다시주문', require('./core/order-contract').kst().slice(0, 19).replace(/[-: ]/g, ''));
    fs.mkdirSync(bak, { recursive: true });
    for (const f of mv) fs.renameSync(f, path.join(bak, path.basename(f)));
  }
  const todo = [];
  for (const g of gs) {
    const p = g.layerPrompts || {};
    if (!p.bg || !p.fig) { revert(g, `배경·인물 지시문이 없습니다(${!p.bg ? '「> 🖼️ 배경:」' : ''}${!p.bg && !p.fig ? ' · ' : ''}${!p.fig ? '「> 🖼️ 인물:」' : ''})`); continue; }
    const useCx = !!(cx && cx.active && _codexInScope(cx, g));   // 🎨 코덱스 편이면 판도 코덱스(배경판 + 투명 배경 인물판 ㊳) · 되돌린 편은 로컬 Qwen
    const engName = useCx ? 'codex:imagegen' : 'local:qwen-2-1';
    const F = LP.pathsOf(it.outRoot, g.num);
    let rec = null; try { rec = JSON.parse(fs.readFileSync(F.json, 'utf8')); } catch (_) {}
    if (rec && rec.v === LP.RECIPE && rec.engine === engName && rec.prompts && rec.prompts.bg === p.bg && rec.prompts.fig === p.fig && (rec.prompts.figPos || null) === (p.figPos || null) && rec.style === order.style && JSON.stringify(rec.cast || []) === JSON.stringify(g.cast || [])) {
      if (rec.ok && fs.existsSync(F.bg) && fs.existsSync(F.fig)) { use(g, F, rec); L(`🎞 G${g.num} 판 따로 — 지난 판을 그대로 씁니다`); continue; }
      if (!rec.ok) { revert(g, rec.why + '(지난 실행 결과 · 지시문이 같아 다시 그리지 않음)'); continue; }
    }
    todo.push({ g, F, p, useCx });
  }
  if (!todo.length) return { scenes: out };
  const stylePrompt0 = order.style ? (require('./core/style-store').getPrompt(order.style) || '') : '';
  // 🎨 코덱스 판(㊳ transparent_background) — 색 빼기 없이 알파 그대로 · 같은 점검 · 실패하면 CodexFail 로 편 통째 되돌림(위에서 받는다)
  for (const { g, F, p } of todo.filter((x) => x.useCx)) {
    const CX = require('./core/codex-image');
    fs.mkdirSync(F.dir, { recursive: true });
    const nn = 'G' + String(g.num).padStart(2, '0');
    const rec = { v: LP.RECIPE, g: g.num, prompts: { bg: p.bg, fig: p.fig, figPos: p.figPos || null }, style: order.style, cast: g.cast || [], engine: 'codex:imagegen', at: require('./core/order-contract').kst(), ok: false, why: '', tries: 0, checks: {} };
    const save = () => { try { fs.writeFileSync(F.json, JSON.stringify(rec, null, 2)); } catch (_) {} };
    rec.fullPrompts = { bg: CX.withTail(LP.bgFull(stylePrompt0, p.bg, P.PERSON_RE, p.figPos)), fig: CX.withTail(P.buildImagePrompt(LP.styleFor(stylePrompt0, 'fig'), LP.figPromptT(p.fig))) };
    const refs = _codexRefs(cx, g);
    const t0 = Date.now();
    const rawBg = await _codexDraw(cx, { kind: 'bg', g: g.num, label: nn + '_배경', prompt: rec.fullPrompts.bg });
    await require('./core/codex-image').fitTo(rawBg, F.bg, 1920, 1080);
    rec.bgSec = Math.round((Date.now() - t0) / 100) / 10;
    const bgImg = await LP.decodeRgba(F.bg);
    let keyed = null; const t1 = Date.now();
    for (let t = 1; t <= 2 && !(keyed && keyed.ok); t++) {
      rec.tries = t;
      const rawF = await _codexDraw(cx, { kind: 'fig', g: g.num, label: nn + '_인물' + (t > 1 ? '_' + t : ''), prompt: rec.fullPrompts.fig, refs, transparent: true });
      fs.copyFileSync(rawF, F.figRaw);
      keyed = LP.alphaFigure(await LP.decodeRgba(F.figRaw));
      if (keyed.ok) { const lc = LP.lightCheck(keyed.img, bgImg); keyed.stats.light = { fig: lc.fig, bg: lc.bg }; if (!lc.ok) keyed = { ...keyed, ok: false, why: lc.why }; }
      if (!keyed.ok) L(`  ⚠ G${g.num} 인물판(코덱스) ${t}번째 — ${keyed.why}`);
    }
    rec.figSec = Math.round((Date.now() - t1) / 100) / 10; rec.checks = keyed.stats; rec.refs = refs.map((f) => path.basename(f));
    if (!keyed.ok) { rec.why = keyed.why; save(); revert(g, keyed.why); continue; }
    const plate = LP.composeFigure(keyed, keyed.bbox);
    await LP.encodePng(plate, F.fig);
    rec.box = LP.boxFor(plate, 1920, 1080, p.figPos); rec.dim = { w: plate.w, h: plate.h }; rec.ok = true;
    save(); use(g, F, rec);
    L(`  ✓ G${g.num} 판 따로(코덱스) — 배경판 ${rec.bgSec}초 · 인물판 ${rec.figSec}초(${rec.tries}번 · 참조 ${refs.length}장) · 불투명 ${Math.round(keyed.stats.opaqueFrac * 100)}%`);
  }
  const qTodo = todo.filter((x) => !x.useCx);
  if (!qTodo.length) { try { syncSnapshotNow(); } catch (_) {} return { scenes: out }; }
  const CI = require('./core/comfy-image');
  const cfg = _forceLocalComfy(CI.loadConfig());
  cfg.workflowPath = _localQwenWfPath(cfg);
  const eng = new CI.ComfyImage(cfg, log);
  const stylePrompt = order.style ? (require('./core/style-store').getPrompt(order.style) || '') : '';
  const draw = async (full, dims, file, chroma = false) => {
    await _yieldGpuToRemote(log);
    if (S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    const t0 = Date.now();
    const tmp = file.replace(/\.png$/i, '') + '.tmp.png';
    const r = await eng.textToImage({ prompt: full, dims, outputPath: tmp, abortSignal: () => S.abort });
    if (S.abort) throw Object.assign(new Error('제작 중단됨'), { code: 'MAKE_ABORTED' });
    if (!r.success) throw new Error(r.error || '그림 실패');
    // 인물판(초록 바탕)은 「형광 색깨짐」 검사에 늘 걸린다(실물 11-05 G1) — 색 빼기 점검(keyFigure)이 대신한다
    if (!chroma && await looksBadImage(r.imagePath || tmp)) { try { fs.rmSync(r.imagePath || tmp, { force: true }); } catch (_) {} throw new Error('검정·노이즈 그림'); }
    fs.renameSync(r.imagePath || tmp, file);
    return Math.round((Date.now() - t0) / 100) / 10;
  };
  await _withLocalQwenStop(qTodo.map((x) => x.g.num), log, async () => {
    const r0 = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
    if (!r0.ok) throw new Error(r0.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    await awaitForeignTtsIdle('판 따로 그리기', log, { untilDone: true });
    L(`🎞 판 따로 — ${qTodo.length}장면(배경판 + 인물판 · 로컬 Qwen · 인물판은 초록 바탕을 빼서 투명으로)`);
    for (const { g, F, p } of qTodo) {
      fs.mkdirSync(F.dir, { recursive: true });
      const rec = { v: LP.RECIPE, g: g.num, prompts: { bg: p.bg, fig: p.fig, figPos: p.figPos || null }, style: order.style, engine: 'local:qwen-2-1', at: require('./core/order-contract').kst(), ok: false, why: '', tries: 0, checks: {} };
      const save = () => { try { fs.writeFileSync(F.json, JSON.stringify(rec, null, 2)); } catch (_) {} };
      try {
        rec.fullPrompts = { bg: LP.bgFull(stylePrompt, p.bg, P.PERSON_RE, p.figPos), fig: P.buildImagePrompt(LP.styleFor(stylePrompt, 'fig'), LP.figPrompt(p.fig)) };   // 결과서에서 실제로 보낸 글을 볼 수 있게
        rec.bgSec = await draw(rec.fullPrompts.bg.replace(/\.?$/, '.'), { w: 1344, h: 768 }, F.bg);
        const bgImg = await LP.decodeRgba(F.bg);
        let keyed = null, figSec = 0;
        for (let t = 1; t <= 2 && !(keyed && keyed.ok); t++) {   // 인물판은 한 번 더 그려 볼 수 있다(로컬 = 비용 0) — 그래도 어긋나면 되돌림
          rec.tries = t;
          figSec += await draw(rec.fullPrompts.fig, { w: 768, h: 1344 }, F.figRaw, true);
          keyed = LP.keyFigure(await LP.decodeRgba(F.figRaw));
          if (keyed.ok) { const lc = LP.lightCheck(keyed.img, bgImg); keyed.stats.light = { fig: lc.fig, bg: lc.bg }; if (!lc.ok) keyed = { ...keyed, ok: false, why: lc.why }; }
          if (!keyed.ok) L(`  ⚠ G${g.num} 인물판 ${t}번째 — ${keyed.why}`);
        }
        rec.figSec = figSec; rec.checks = keyed.stats;
        if (!keyed.ok) { rec.why = keyed.why; save(); revert(g, keyed.why); continue; }
        const plate = LP.composeFigure(keyed, keyed.bbox);
        await LP.encodePng(plate, F.fig);
        rec.box = LP.boxFor(plate, 1920, 1080, p.figPos); rec.dim = { w: plate.w, h: plate.h }; rec.ok = true;
        save(); use(g, F, rec);
        L(`  ✓ G${g.num} 판 따로 — 배경판 ${rec.bgSec}초 · 인물판 ${figSec}초(${rec.tries}번) · 불투명 ${Math.round(keyed.stats.opaqueFrac * 100)}% · 가장자리 ${Math.round((keyed.stats.edgeFrac || 0) * 100)}%`);
      } catch (e) {
        if (e && e.code === 'MAKE_ABORTED') throw e;
        rec.why = `판 그리기 실패 — ${(e && e.message) || e}`; save(); revert(g, rec.why);
      }
    }
  });
  try { syncSnapshotNow(); } catch (_) {}
  return { scenes: out };
}
/** 📺 주문 렌더 규격 → 빌드 지문 조각(⑯ 크기·프레임·비트레이트 · ⑰ 확대 모델) — 바뀌면 같은 대본이라도 MP4 를 다시 굽는다 */
function _orderRenderKey(OR) {
  const qc = OR.quoteCard;   // 💬 53 — 칸이 있을 때만 열쇠에 넣는다(없는 주문의 지문은 예전과 같다)
  return { output: OR.output ? [OR.output.width, OR.output.height, OR.output.fps, OR.output.kbps] : null, upscale: OR.upscale ? require('./core/vrew-render').UPSCALE_MODEL : null,
    ...(qc ? { quoteCard: [qc.bg, qc.text, qc.accent, qc.fontName, qc.weight, qc.fontFile || null] } : {}),
    ...(OR.shots ? { shots: [OR.shots.maxSec, OR.shots.transSec, OR.shots.zoomPerSec, OR.shots.panPerSec, 'v1'] } : {}) };   // 🎞 52 — 칸이 있을 때만
}
/** 🎞 52 — 지난 렌더가 MP4 옆에 남긴 샷 계획(<mp4>.shots.json) · 없으면 null */
function _orderShotsSavedAt(mp4) { try { const j = JSON.parse(fs.readFileSync(mp4 + '.shots.json', 'utf8')); return j && Array.isArray(j.shots) ? j : null; } catch (_) { return null; } }
function _orderShotsSaved(it, preset, _sec) { try { const pr = it.parsed.projects[0]; const base = vrewBaseName(pr, { parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot }); return _orderShotsSavedAt(uploadMp4Path(base, preset, path.join(it.outRoot, `${base}.vrew`))); } catch (_) { return null; } }
/** 🎞 ⑱ ㉕ 샷 칸(덧붙임5 52) — 렌더러가 돌려준 샷 계획을 장면(G번호)에 붙여 적는다. 칸이 없거나 이번에 굽지 않았으면 null */
function _orderShotLog(order, R, pr, it, preset, mp4Sec) {
  const empty = { shots: null, shotAvgSec: null, shotMaxSec: null, shotList: null, stillPlanned: null, stillMaxSec: null };
  if (!order.shots) return empty;
  if (!R || !Array.isArray(R.shots)) { const sv = _orderShotsSaved(it, preset, mp4Sec); if (sv) R = sv; else return { ...empty, shotsNote: '이번 실행에서 MP4 를 다시 굽지 않았고 지난 샷 계획 파일도 없습니다' }; }
  const SPl = require('./core/shot-plan');
  const RS = require('./core/review-sheet');
  const spans = RS.sceneSpans(pr, P.pausePlanOf(pr, preset).map, mp4Sec);
  const gOf = (t) => { const s = spans.find((x) => t >= x.t0 - 1e-3 && t < x.t1 - 1e-3); return s ? s.num : null; };
  const r1 = (x) => Math.round(x * 10) / 10;
  const list = R.shots.map((x) => ({ g: gOf((x.start + x.end) / 2), k: x.k + 1, n: x.n, at: RS.mmss(x.start), sec: r1(x.end - x.start), motion: SPl.KIND_NAME[x.kind] || x.kind, frame: x.frame ? SPl.FRAME_NAME[x.frame] : '그림 그대로', speedCut: x.cap < 1 ? Math.round((1 - x.cap) * 100) + '%' : null }));
  const secs = list.map((x) => x.sec);
  const still = (R.still || []).map((x) => ({ at: RS.mmss(x.start), sec: r1(x.sec), what: x.what, g: gOf((x.start + x.end) / 2) }));
  return {
    shots: list.length, shotAvgSec: secs.length ? r1(secs.reduce((a, b) => a + b, 0) / secs.length) : null, shotMaxSec: secs.length ? Math.max(...secs) : null,
    shotList: list, shotsOrdered: order.shots,
    stillPlanned: still, stillMaxSec: still.length ? Math.max(...still.map((x) => x.sec)) : 0,   // ㉕ 렌더 계획에서 센 8초 넘는 정지(움직임 없음 · 겹친 그림 · 검은 화면) — 카드 · 판은 검수 판의 정지구간.tsv(프레임 차이)
  };
}
/** ⑥ ⑨ 제작 기록 — 재서 적기만(판정 없음). 값을 모르면 null + why */
async function _orderMakeLog({ order, it, preset, mp4, T0, thumbSec, srt, layerRes }) {
  const OC = require('./core/order-contract');
  const KB = require('./core/ken-burns');
  const GS = require('./core/gpu-share');
  const pr = it.parsed.projects[0];
  const r1 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
  let mp4Sec = 0;
  try { mp4Sec = Number(await require('./core/media-utils').getMediaDuration(mp4)) || 0; } catch (_) {}
  const sp = Number(preset.speedLong) > 0 ? Number(preset.speedLong) : 1;   // 배속은 음성 파일에 이미 들어가 있다(atempo) — 길이는 그대로 쓴다
  const pmap = P.pausePlanOf(pr, preset).map;
  const raw = pr.groups.map((g) => {
    const ss = pr.getSentencesOfGroup(g);
    return { num: g.num, sec: ss.reduce((a, s) => a + (Number(s.ttsDurationSec) || 0) + (pmap.get(s.id) || 0), 0), motion: g.layerOk ? '판 따로(층)' : OC.motionName(KB.patternIndexOf(g)) };
  });
  // 장면 길이 = 문장 음성 + 쉼, 합계를 MP4 실제 길이에 맞춰 비례로 고친다(도입·끝 여백이 장면에 고루 들어가게)
  const rawTotal = raw.reduce((a, x) => a + x.sec, 0);
  const f = mp4Sec > 0 && rawTotal > 0 ? Math.min(2, Math.max(0.5, mp4Sec / rawTotal)) : 1;
  const scenes = raw.map((x) => ({ ...x, sec: x.sec * f }));
  const st = OC.sceneStats(scenes);
  const longest = scenes.reduce((a, x) => (x.sec > (a ? a.sec : -1) ? x : a), null);
  const speechSec = pr.sentences.reduce((a, s) => a + (Number(s.ttsDurationSec) || 0), 0);
  const t = S.timings || {};
  const ys = GS.yieldStats();
  const makeMin = (Date.now() - T0) / 60000;
  const durMin = mp4Sec / 60;
  let bgm = '없음';
  try { const eb = _resolveBgm(preset, it.scriptPath, () => {}); if (eb && eb.bgm && eb.bgm.audioPath) bgm = path.basename(eb.bgm.audioPath); } catch (_) {}
  const wf = _localQwenWfPath(require('./core/comfy-image').loadConfig());
  // 📺 ㉔ TV 화면 칸(덧붙임2) — 재서 적기만. 실측은 ffmpeg 머리 정보(ffprobe 와 같은 libavformat 값). R = 이번 실행에서 MP4 를 구웠을 때의 렌더 결과(건너뛰었으면 null)
  const R = (_orderRender && _orderRender.result && _orderRender.result.ok) ? _orderRender.result : null;
  const pv = await require('./core/media-utils').probeVideo(mp4).catch(() => null) || {};
  const up = R && R.upscale;
  const VRm = require('./core/vrew-render');
  const cardN = _orderRender && _orderRender.cards;
  const tv = {
    outWidth: pv.width || null, outHeight: pv.height || null, outFps: pv.fps || null,
    videoKbps: pv.videoKbps || null, totalKbps: pv.totalKbps || null, fileBytes: pv.bytes || null, fileMB: pv.bytes ? Math.round(pv.bytes / 1048576 * 10) / 10 : null,
    orderedOutput: order.output ? { width: order.output.width, height: order.output.height, fps: order.output.fps, bitrate: order.output.bitrate } : null,
    renderedNow: !!R,
    uploadSec: null,
    upscaleModel: order.upscale ? VRm.UPSCALE_MODEL : null,
    upscale: up ? { images: up.images, upscaled: up.upscaled, reused: up.reused, enough: up.enough, failed: up.failed, scales: up.scales, sec: up.sec, dir: up.dir } : null,
    images: pr.groups.filter((g) => g.imagePath && fs.existsSync(g.imagePath)).length,
    ..._orderShotLog(order, R, pr, it, preset, mp4Sec),   // 🎞 ⑱ ㉕ 샷 · 정지(주문 shots 만 — 없으면 shots null 그대로)
    imageMaxSec: st.sceneMaxSec,
    transitions: R ? (R.transitions > 0 ? `겹침 전환 ${R.transitions}곳` : '컷') : null,
    cards: cardN ? cardN.screen + cardN.info : null, cardsScreen: cardN ? cardN.screen : null, cardsInfo: cardN ? cardN.info : null,
    // 🎞 ㊼ 장면 지시 줄(덧붙임4 ㊷) — 지시 줄이 없으면 0/빈 목록 · 🎞 ㊸ 판 따로 = 배경판 + 투명 인물판 층(되돌린 장면은 한 장 + 평면 움직임)
    motionOrdered: pr.sceneDirectives ? pr.sceneDirectives.motionOrdered : 0,
    motionChanged: pr.sceneDirectives ? pr.sceneDirectives.motionChanged : [],
    layerScenes: pr.sceneDirectives ? pr.sceneDirectives.layerScenes : 0,
    layerReverted: pr.groups.filter((g) => g.layered && !g.layerOk).length,
    layerRevertReasons: pr.groups.filter((g) => g.layered && !g.layerOk).map((g) => { const x = layerRes && layerRes.scenes.find((y) => y.g === g.num); return { g: g.num, why: (x && x.why) || '판 따로 그리기를 하지 않았습니다' }; }),
    layerPlates: layerRes ? layerRes.scenes.filter((x) => x.ok).map((x) => ({ g: x.g, bgSec: x.bgSec, figSec: x.figSec, tries: x.tries, opaque: x.checks && x.checks.opaqueFrac, edge: x.checks && x.checks.edgeFrac, keyLeft: x.checks && x.checks.keyLeftFrac, light: x.checks && x.checks.light, files: x.files })) : null,   // 층으로 만든 장면 — 장당 초 · 색 빼기 점검 값 · 파일
    layerMethod: layerRes ? 'ⓒ 처음부터 두 장(로컬 Qwen · 인물판 초록 바탕 색 빼기 · 분리 모델 없음) · 층 움직임 = 배경 1.04→1.07 · 인물 1.00→1.07(발 고정) + 발밑 그림자' : null,
    directiveWarnings: pr.sceneDirectives ? pr.sceneDirectives.warnings : [],
    quoteCards: cardN ? (cardN.quote || 0) : null,   // ㊼ 💬 대사 카드 수(이번 렌더에 구운 것 · cardsScreen 에 들어 있다)
    maps: null, timelines: null, depthImages: null, fxLayers: null,   // ⑲ 지도·연표 · ㉑ 깊이 움직임 · ㉒ 효과 층 — 아직 없는 장치
    videoClips: pr.groups.filter((g) => g.videoPath && fs.existsSync(g.videoPath)).length, videoEngine: null,   // 2.0 주문은 영상 「없음」
    srt: srt || null,   // ⑳ 자막 파일(올리는 것은 2.0)
    externalFiles: null,   // 2.0 이 넣는 바깥 자료 칸은 아직 없다
  };
  return {
    ...tv,
    durationSec: r1(mp4Sec) || null,
    charsPerMin: OC.charsPerMin(pr.sentences.map((s) => s.text), speechSec),
    scenes: st.scenes, sceneAvgSec: st.sceneAvgSec, sceneMaxSec: st.sceneMaxSec, sceneMaxAt: longest ? `G${longest.num}` : null, motions: st.motions,
    gpuMin: r1(((Number(t.tts) || 0) + (Number(t.image) || 0) + (thumbSec || 0)) / 60),
    yieldMin: r1(ys.total / 60), yieldTtsMin: r1(ys.tts / 60), yieldImageMin: r1(ys.image / 60),
    makeMin: r1(makeMin),
    k: durMin > 0 ? Math.round((makeMin / durMin) * 100) / 100 : null,
    kNet: durMin > 0 ? Math.round(((makeMin - ys.total / 60) / durMin) * 100) / 100 : null,
    bgm,
    voice: order.voice, voiceEngine: 'OmniVoice', speed: sp,
    imageEngine: order.imageEngine, imageModels: OC.workflowModels(wf), style: order.style,
    captionBreaks: '규칙 줄 나누기(Claude 끊어 읽기 끔 — 유료 호출 0)',
    prompts: pr.groups.map((g) => ({ g: g.num, prompt: g.imagePrompt || '' })),
    thumbPrompt: order.thumbPrompt || '',
    note: '이번 실행분만 센다(중단 뒤 이어 한 실행은 그 실행의 시간) · gpuMin = 음성 + 그림 + 썸네일 단계 벽시계(양보 대기 포함) · kNet = 양보 대기를 뺀 k'
      + ' · 📺 outWidth~fileMB = MP4 실측(ffmpeg 머리 정보) · renderedNow=false 면 같은 입력·규격이라 다시 굽지 않음(upscale·transitions·cards 는 null) · uploadSec = 업로드 걸린 초(올렸을 때만)',
  };
}
async function runOrderHeadless(orderPath, { checkOnly = false } = {}) {
  const OC = require('./core/order-contract');
  const GS = require('./core/gpu-share');
  process.env.PM_NO_PAID = '1';
  process.env.PM_CAPMARKS_OFF = '1';
  const cfg = OC.loadConfig();
  const name = OC.orderName(orderPath);
  const resultsDir = cfg.resultsDir;
  const T0 = Date.now();
  const res = OC.blankResult(null, { name, version: appDiskVersion() });
  let stage = '주문 읽기', stopping = false, beatT = null, stopT = null, haveLock = false, it = null, abortP = null;
  const L = (m) => log(`🤖 [${name}] ${m}`);
  const finish = (status, reason = '', extra = {}) => {
    Object.assign(res, extra, { status, stage: status === OC.STATUS.ok ? '끝' : stage, reason: reason ? OC.reasonLine(reason) : '', endedAt: OC.kst() });
    if (checkOnly) { _headlessOut({ ...res, checkOnly: true }); return ORDER_EXIT[status]; }
    try { const p = OC.writeResultOnce(resultsDir, name, res); L(`결과서 — ${status}${res.reason ? ' · ' + res.reason : ''} → ${p}`); }
    catch (e) { L(`⚠ 결과서를 쓰지 못했습니다 — ${e.message}`); }
    return ORDER_EXIT[status] != null ? ORDER_EXIT[status] : 1;
  };
  const hasPieces = () => { try { const pr = it && it.parsed && it.parsed.projects[0]; return !!(pr && (pr.sentences.some((s) => ttsFileOk(s.ttsAudioPath)) || pr.groups.some((g) => g.imagePath && fs.existsSync(g.imagePath)))); } catch (_) { return false; } };
  const beat = () => { if (!checkOnly) { try { OC.writeBeat(resultsDir, name, { pid: process.pid, stage }); } catch (_) {} } };
  try {
    if (!checkOnly) {
      if (orderRunnerActive()) return finish(OC.STATUS.reject, '다른 주문이 도는 중입니다 — 한 번에 하나씩 만듭니다');
      try { fs.mkdirSync(path.dirname(_orderLockFile()), { recursive: true }); fs.writeFileSync(_orderLockFile(), JSON.stringify({ pid: process.pid, order: name, at: OC.kst() })); haveLock = true; } catch (_) {}
      try { for (const f of OC.stopPaths(resultsDir, name)) fs.rmSync(f, { force: true }); } catch (_) {}   // 남은 중단 요청은 지난 실행의 것
      OC.writeReceipt(resultsDir, name, { pid: process.pid, priming: res.priming });
      beat(); beatT = setInterval(beat, 60 * 1000);
      // ③ 중단 — 요청 파일을 1초마다 본다 → 제작·업로드 멈춤 + 로컬 ComfyUI 멈춤·끄기(돌던 MP4 조각도 vrew-render 가 끈다)
      stopT = setInterval(() => {
        if (stopping || !OC.stopRequested(resultsDir, name)) return;
        stopping = true; L('⏹ 중단 요청 — 하던 일을 멈추고 GPU 를 비웁니다');
        workAbortEpoch++; S.abort = true; S.ytAbort = true;
        if (_localQwenActive) abortP = _abortLocalQwenComfy().catch(() => {});   // 끝내기 전에 기다린다(안 기다리면 프로세스가 먼저 끝나 ComfyUI 가 남는다 — 11-04 시험)
      }, 1000);
    }
    _orderStageHook = (k) => { stage = { tts: '음성', image: '그림', video: '그림', out: '렌더' }[k] || stage; beat(); };
    L(`주문 받음 — ${orderPath}`);
    const r0 = OC.readOrder(orderPath);
    const order = r0.order;
    if (order) Object.assign(res, { order: order.name, orderId: order.orderId, channelId: order.channelId });
    if (!r0.ok) return finish(OC.STATUS.reject, r0.errors.join(' / '));
    // 🙅 덧붙임5 51 — beauty:false 면 이 실행 동안 그림체 문구에서 사람 마디를 뺀다(style-store.getPrompt 한 곳 · finally 에서 끈다)
    // 🙅 덧붙임5 51 — beauty:false · styleDrop 이면 이 실행 동안 그림체 글에서 그 마디를 뺀다(style-store.getPrompt 한 곳 · finally 에서 끈다)
    let styleTrim = null;
    if (order.beauty === false || order.styleDrop.length) {
      const SSb = require('./core/style-store');
      const st0 = (SSb.getById(order.style) || {}).prompt;
      if (st0 != null) {   // 없는 그림체는 아래 checkKnown 이 거절한다
        const so = { noPeople: order.beauty === false, drop: order.styleDrop };
        styleTrim = SSb.trimStyle(st0, so);
        if (styleTrim.missing.length) return finish(OC.STATUS.reject, `그림체 「${order.style}」 에 없는 마디를 빼라고 했습니다(styleDrop) — ${styleTrim.missing.join(' · ')}`);
        SSb.setOrderStyle(so);
        L(`🙅 그림체 마디 뺌 — ${styleTrim.dropped.length ? styleTrim.dropped.map((x) => '「' + x + '」').join(' · ') : '뺄 마디 없음'}`);
      }
    }
    const ops = OC.readOps(cfg.opsFile);
    if (!ops.run) return finish(OC.STATUS.reject, ops.why);
    const known = await _orderKnownNames();
    const kerr = OC.checkKnown(order, { channels: known.channels.map((c) => c.name), voices: known.voices, styles: known.styles.map((x) => x.id) });
    if (kerr.length) return finish(OC.STATUS.reject, kerr.join(' / '));
    res.sameVoice = OC.sameVoiceInBatch(cfg.ordersDir, order);
    if (res.sameVoice.length) L(`⚠ 같은 날 묶음에서 같은 목소리 「${order.voice}」 를 쓰는 다른 채널 — ${res.sameVoice.map((x) => x.channelId).join(', ')}`);
    // ④ 이미 올린 주문 — 만들지도 올리지도 않는다
    const done = order.upload.enabled ? OC.ledgerGet(order.orderId) : null;
    if (done && order.redo.length) return finish(OC.STATUS.reject, `이미 올린 주문입니다(${done.at} · 영상 ${done.videoId}) — 장면 다시 주문(redo)은 업로드 전에만 받습니다(같은 영상 덮어쓰기 없음)`);   // 🔁 ㊾
    if (done) {
      L(`⏭ 이미 올린 주문입니다 — ${done.at} · 영상 ${done.videoId}`);
      return finish(OC.STATUS.ok, '', { uploaded: '이미 올라감', videoId: done.videoId, files: { ...res.files, mp4: done.mp4 || null, thumbBg: done.thumbBg || null }, note: `${done.at} 에 이미 올렸습니다 — 다시 만들지도 올리지도 않았습니다` });
    }
    // 채널 값 덮기(이 프로세스 안에서만) — 주문서의 목소리·그림체·엔진 · 출력은 무인 제작 폴더 · 영상 없음 · 화면 업로드·예약 끔
    const base = require('./tts/preset-store').loadAll().find((p) => p.name === order.primingChannel);
    const scriptBase = _safeFolder(path.basename(order.script).replace(/\.md$/i, ''));
    const preset = {
      ...base, voice: 'clone', voiceCloneRefAudio: 'srv:' + order.voice, voiceEngine: { id: 'omnivoice' }, speakers: [],
      styleId: order.style, styleLong: order.style, imgEngine: order.imageEngine === OC.CODEX_ENGINE ? 'local:qwen-2-1' : order.imageEngine, videoEngine: 'none',   // 🎨 코덱스 편 = 코덱스가 미리 그리고, 남은 장면·되돌림은 로컬 Qwen
      outLong: cfg.outDir, outputFolder: cfg.outDir, outUpload: path.join(cfg.outDir, scriptBase), ytAuto: false, ytSchedule: { ...(base.ytSchedule || {}), on: false },
    };
    if (order.speed != null) preset.speedLong = order.speed;
    P.setPresetOverride(base.name, preset);
    S.abort = false;
    const okN = await _openScriptEntries([{ scriptPath: order.script, preset, settings: _channelItemSettings(preset) }]);
    it = okN ? S.modes.longform.items.find((x) => x.scriptPath === order.script) : null;
    if (!it || !it.parsed || !it.parsed.projects || !it.parsed.projects[0]) return finish(OC.STATUS.reject, '제작본을 읽을 수 없습니다(문장·장면을 찾지 못함)');
    const empty = OC.emptyPromptGroups(it.parsed);
    if (empty.length) return finish(OC.STATUS.reject, `그림 지시문이 빈 장면 ${empty.length}개 (G${empty.slice(0, 12).join(', G')}${empty.length > 12 ? ' …' : ''}) — 비면 유료 호출로 채우게 되므로 만들지 않습니다`);
    const roy = royOpenInfo(it.parsed);
    if (roy.open) return finish(OC.STATUS.reject, `🟥 미확인 경험 ${roy.open}곳 — 확인된 경험만 쓸 수 있습니다`);
    // 🔁 ㊾ 장면 다시 주문 — 그 장면 그림만 비우고(파일은 _다시주문<시각> 으로 옮겨 둔다 · 지우지 않음) 캐시로 되살아나지 않게 표시 → 아래 제작이 그 장면만 새로 그리고 .vrew·MP4 를 다시 굽는다
    const redoNums = [];
    if (order.redo.length) {
      const gs = it.parsed.projects[0].groups;
      const miss = order.redo.filter((n) => !gs.some((g) => g.num === n));
      if (miss.length) return finish(OC.STATUS.reject, `다시 주문할 장면이 제작본에 없습니다 — G${miss.join(', G')}(장면은 G1~G${gs.length})`);
      if (!checkOnly) {
        const bak = path.join(it.outRoot, '_다시주문', OC.kst().slice(0, 19).replace(/[-: ]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2'));   // 20261105-131357(KST)
        for (const n of order.redo) {
          const g = gs.find((x) => x.num === n);
          if (g.imagePath && fs.existsSync(g.imagePath)) {
            try { fs.mkdirSync(bak, { recursive: true }); fs.renameSync(g.imagePath, path.join(bak, `G${String(n).padStart(2, '0')}_${path.basename(g.imagePath)}`)); }
            catch (e) { return finish(OC.STATUS.fail, `G${n} 그림을 옮기지 못했습니다 — ${e.message}`, { resumable: true }); }
          }
          try { if (g._imgCacheKey) { require('./core/media-cache').del(g._imgCacheKey); g._imgCacheKey = null; } } catch (_) {}
          g.imagePath = null; g.imageStatus = 'idle'; g.imageCleared = true; g.imageError = null;
          redoNums.push(n);
        }
        try { syncSnapshotNow(); } catch (_) {}
        L(`🔁 장면 다시 주문 — G${redoNums.join(', G')} 그림을 비웠습니다(옛 그림은 ${bak}) · 나머지 장면·음성은 이어 합니다`);
      }
    }
    if (checkOnly) return finish(OC.STATUS.ok, '', { note: `확인만 — 만들지 않았습니다(장면 ${it.parsed.projects[0].groups.length}개 · 문장 ${it.parsed.projects[0].sentences.length}개)` });

    // 🎨 코덱스(덧붙임3 ㉞~㊶) · 👤 캐릭터 셋(㊳) · 🎞 판 따로(덧붙임4 ㊸) — 주문 칸·지시 줄이 있을 때만(없으면 아무 일 없음)
    let layerRes = null, cx = null;
    const hasLayer = () => it.parsed.projects[0].groups.some((g) => g.layered);
    const layerFail = (e) => { L(`⚠ 판 따로 그리기를 하지 못했습니다 — ${(e && e.message) || e} → 판 따로 장면은 모두 한 장으로`); return { scenes: it.parsed.projects[0].groups.filter((g) => g.layered).map((g) => { delete g.layerOk; return { g: g.num, ok: false, why: `판 그리기 실패 — ${(e && e.message) || e}` }; }) }; };
    if (order.imageEngine === OC.CODEX_ENGINE) {
      stage = '코덱스 확인'; beat();
      cx = await _orderCodexPrep(it, order, L);
      if (!cx.active) L(`🎨 코덱스를 쓰지 않습니다 — ${cx.why} → 이 편은 로컬 Qwen`);
    }
    try {
      if (cx && cx.active) { stage = '캐릭터 셋'; beat(); await _orderCodexChars(cx, it, order, L, cfg.outDir); }
      if (hasLayer()) { stage = '판 따로'; beat(); try { layerRes = await _orderLayerPlates(it, order, redoNums, L, cx); } catch (e) { if ((e && e.codexFail) || (e && e.code === 'MAKE_ABORTED')) throw e; layerRes = layerFail(e); } }
      if (cx && cx.active) { stage = '그림(코덱스)'; beat(); await _orderCodexScenes(cx, it, order, L); }
    } catch (e) {
      if (stopping || S.abort || (e && e.code === 'MAKE_ABORTED')) return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: hasPieces() });
      if (!(e && e.codexFail)) return finish(OC.STATUS.fail, e, { resumable: hasPieces() });
      // ㊱ 편 도중 코덱스 실패 → 이 편의 코덱스 몫 통째로 로컬 Qwen(섞지 않음)
      _orderCodexRevert(cx, it, L, e.message);
      if (hasLayer()) { stage = '판 따로'; beat(); try { layerRes = await _orderLayerPlates(it, order, [], L, null); } catch (e2) { if (stopping || S.abort || (e2 && e2.code === 'MAKE_ABORTED')) return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: hasPieces() }); layerRes = layerFail(e2); } }
    }
    // 📺 ⑯ ⑰ 렌더 규격 — 이 주문의 MP4 에만(renderUploadMp4 가 읽는다 · 확대 사본은 그 편 폴더의 _업스케일 — 원본 그림은 media-1 그대로)
    _orderRender = { output: order.output, upscale: order.upscale, upscaleDir: path.join(it.outRoot, '_업스케일'), result: null, ...(order.quoteCard ? { quoteCard: order.quoteCard } : {}), ...(order.shots ? { shots: order.shots } : {}) };
    if (order.quoteCard) { const q = order.quoteCard; L(`💬 대사 카드 모양 — 판 ${q.bg ? '#' + q.bg : '기본'} · 글자 ${q.text ? '#' + q.text : '기본'} · 강조 ${q.accent ? '#' + q.accent : '기본'} · 글꼴 ${q.fontName || 'Pretendard(기본)'}`); }
    if (order.output || order.upscale) L(`📺 렌더 규격 — ${order.output ? `${order.output.width}×${order.output.height} · ${order.output.fps}fps · ${order.output.bitrate}` : '기본(1920×1080 · 30fps · 950k)'} · 그림 확대 ${order.upscale ? '켬' : '끔'}`);
    // ① 제작 — 화면의 ⚡ 만들기와 같은 길(제작 칸 · 이어받기 · 게이트 그대로)
    GS.resetYield();
    stage = '음성'; beat();
    const ov = require('./core/queue-channel').channelOverrides(preset, '\u0000무인');   // 그 채널의 자막 모양·글자 수(헤더가 없다)
    const speed = order.speed != null ? order.speed : (preset.speedLong != null ? preset.speedLong : null);
    try {
      await makeRun(it, () => runMakeAllCore({
        engine: order.imageEngine === OC.CODEX_ENGINE ? 'local:qwen-2-1' : order.imageEngine, presetName: base.name, speed, styleId: order.style, videoEngine: 'none', vidSel: '',
        captionStyle: ov.captionStyle || null, captionMaxChars: ov.captionMaxChars || 7, aiNotice: true,
        outMode: 'full', outTarget: 'mp4', openVrew: false, uploadAfter: 'off', _fromQueue: true,
      }));
    } catch (e) {
      if (stopping || S.abort || e.code === 'MAKE_ABORTED') return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: hasPieces() });
      return finish(OC.STATUS.fail, e, { resumable: hasPieces() });
    }
    const pr = it.parsed.projects[0];
    const runCtx = { parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot };
    const baseName = vrewBaseName(pr, runCtx);
    const vrewPath = path.join(it.outRoot, `${baseName}.vrew`);
    const mp4 = uploadMp4Path(baseName, preset, vrewPath);
    stage = '렌더';
    if (!fs.existsSync(mp4)) return finish(OC.STATUS.fail, `MP4 가 만들어지지 않았습니다 — ${mp4}`, { resumable: hasPieces() });
    const srt = path.join(shortsDirs(it.outRoot, pr.shortsNum).subtitles, `${baseName}.srt`);   // ⑳ 자막 파일(덧붙임2) — 올리는 것은 2.0
    res.files = { mp4, vrew: fs.existsSync(vrewPath) ? vrewPath : null, thumbBg: null, thumbBgUp: null, srt: fs.existsSync(srt) ? srt : null, outDir: it.outRoot };
    // ⑧ 썸네일 배경
    let thumbSec = 0;
    if (order.thumbPrompt) {
      stage = '썸네일 배경'; beat();
      const t0 = Date.now();
      try { res.files.thumbBg = await _orderThumbBg(order.thumbPrompt, order.style, path.join(it.outRoot, `${baseName}_썸네일배경.png`)); }
      catch (e) {
        if (stopping || S.abort || e.code === 'MAKE_ABORTED') return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: true });
        return finish(OC.STATUS.fail, e, { resumable: true });
      }
      thumbSec = (Date.now() - t0) / 1000;
      // 🖼 ⑰ 같은 값 — 확대가 켜진 주문이면 썸네일 배경도 2배 사본(2560×1440)을 곁에 둔다(1280×720 원본은 그대로)
      if (order.upscale && res.files.thumbBg) {
        const upPath = res.files.thumbBg.replace(/\.png$/i, '') + '_x2.png';
        if (fs.existsSync(upPath)) { const d = await require('./core/upscaler').lookDiff(res.files.thumbBg, upPath); if (!(d != null && d < 12)) { try { fs.rmSync(upPath, { force: true }); } catch (_) {} } }   // 원본과 다른(검은) 옛 사본은 버리고 새로
        if (!fs.existsSync(upPath)) {
          await _yieldGpuToRemote(log);
          const ur = await require('./core/upscaler').upscaleImage(res.files.thumbBg, upPath, { scale: 2, model: require('./core/vrew-render').UPSCALE_MODEL, logger: log, abortSignal: () => S.abort });
          if (!ur.ok) L(`⚠ 썸네일 배경 확대 실패 — ${ur.error} (1280×720 원본은 있습니다)`);
        }
        res.files.thumbBgUp = fs.existsSync(upPath) ? upPath : null;
      }
    } else if (order.thumbPrompts.length) {   // 🖼 ㊲① 여러 안(코덱스면 코덱스 · 아니면 로컬 Qwen)
      stage = '썸네일 배경'; beat();
      const t0 = Date.now();
      try { const th = await _orderThumbs(cx, order, path.join(it.outRoot, baseName), L); res.files.thumbBgs = th.map((x) => x.file); res.thumbEngines = th.map((x) => x.engine); res.files.thumbBg = th[0] ? th[0].file : null; }
      catch (e) {
        if (stopping || S.abort || (e && e.code === 'MAKE_ABORTED')) return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: true });
        return finish(OC.STATUS.fail, e, { resumable: true });
      }
      thumbSec = (Date.now() - t0) / 1000;
    } else res.thumbNote = '썸네일 배경 지시문이 비어 만들지 않았습니다';
    res.log = await _orderMakeLog({ order, it, preset, mp4, T0, thumbSec, srt: res.files.srt, layerRes });
    res.log.redoScenes = order.redo.length ? redoNums : null;
    res.log.styleTrim = styleTrim ? { beauty: order.beauty, styleDrop: order.styleDrop, dropped: styleTrim.dropped, stylePrompt: require('./core/style-store').getPrompt(order.style) } : null;   // 🙅 51 — 칸이 없으면 null
    res.log.codex = _codexLogOf(cx);   // 🎨 ㊶ 코덱스 칸(코덱스 주문이 아니면 null)
    if (cx) res.log.imageEngineUsed = res.log.codex.engine;   // 🔁 ㊾ 이번에 다시 그린 장면(G번호) — 다시 주문이 아니면 null
    // 🔍 ㊽ 검수 판 — 주문이 켠 때만(review: true) · 구운 MP4 에서 장면마다 대표 프레임 → 4×4 판 + 정지 구간 표 · 판정 없음
    res.log.reviewSheets = null; res.log.stillSpans = null;
    if (order.review) {
      stage = '검수 판'; beat();
      try {
        const SCr = require('./core/screen-cards'), KB = require('./core/ken-burns');
        const pmap = P.pausePlanOf(pr, preset).map;
        const cards = Array.isArray(pr.screenCards) && pr.screenCards.length ? SCr.plan(pr, pr.screenCards, { pauseSec: preset.interludePauseSec }).cards : [];
        const summaryOf = (g) => [g && g.layerOk ? '판 따로(층)' : OC.motionName(KB.patternIndexOf(g)), g && g.layered && !g.layerOk ? '판 따로→한 장' : ''].filter(Boolean).join(' · ');
        const rv = await require('./core/review-sheet').makeReviewSheets({ mp4, outDir: path.join(resultsDir, name, '검수판'), project: pr, pauseMap: pmap, cards, summaryOf, mp4Sec: res.log.durationSec || 0, shots: (_orderRender && _orderRender.result && _orderRender.result.shots) || (order.shots ? (_orderShotsSavedAt(mp4) || {}).shots : null) || null });
        if (rv.ok) {
          res.files.review = rv.sheets; res.files.stillTsv = rv.stillTsv;
          res.log.reviewSheets = rv.sheets.length;
          res.log.stillSpans = rv.still.map((x) => ({ at: require('./core/review-sheet').mmss(x.t0), sec: x.sec }));
          L(`🔍 검수 판 ${rv.sheets.length}장(칸 ${rv.cells}개) · 정지 구간 ${rv.still.length}곳 — ${path.join(resultsDir, name, '검수판')}`);
        } else L(`⚠ 검수 판을 만들지 못했습니다 — ${rv.error}(영상은 그대로)`);
      } catch (e) { L(`⚠ 검수 판을 만들지 못했습니다 — ${(e && e.message) || e}(영상은 그대로)`); }
    }
    // ④ ⑤ 업로드 — 비공개 · 임시 제목 · AI 사용 예(runYtUpload 고정) · 예약·썸네일·재생목록·설명·고정댓글 없음 · 그 주문의 OAuth 앱
    if (!order.upload.enabled) return finish(OC.STATUS.ok, '', { note: '업로드하지 않는 주문입니다(upload.enabled = false)' });
    stage = '업로드'; beat();
    if (stopping || S.abort) return finish(OC.STATUS.abort, '중단 요청으로 업로드 전에 멈췄습니다', { resumable: true });
    const ops2 = OC.readOps(cfg.opsFile);
    if (!ops2.run) return finish(OC.STATUS.abort, `${ops2.why} — 업로드하지 않았습니다(다시 주문하면 만든 파일로 올립니다)`, { resumable: true });
    const YT = require('./core/youtube-upload');
    YT.setAuthProfile(cfg.uploadApps[order.upload.app] || order.upload.app);
    const ytCh = order.upload.channelId || base.ytChannelId || '';
    if (!ytCh) return finish(OC.STATUS.fail, '올릴 유튜브 채널이 정해지지 않았습니다(주문 upload.channelId 또는 Priming 채널의 업로드채널)', { resumable: true });
    const meta = { title: order.upload.title, description: '', descriptionNoChapters: '', tags: [], chapters: 0, chapterTotalSec: 0, notes: [], source: '2.0 주문', language: ytLangOf(pr) };
    const tUp = Date.now();
    const ur = await enqueueYtUpload({ file: mp4, channelId: ytCh, meta, finish: null, noSchedule: true, itemId: it.id });
    if (res.log) res.log.uploadSec = ur && ur.ok && ur.videoId && !ur.skipped ? Math.round((Date.now() - tUp) / 100) / 10 : null;   // 📺 ㉔ 업로드 걸린 시간(줄 대기 포함 · 무인은 한 건씩) — 올리지 않았으면 null
    const vidOf = (u) => { const m = /(?:youtu\.be\/|v=|\/video\/)([\w-]{11})/.exec(String(u || '')); return m ? m[1] : null; };
    if (ur && ur.ok && ur.skipped) {
      const vid = (ur.duplicate && ur.duplicate.videoId) || vidOf(ur.url);
      if (vid) OC.ledgerSet(order.orderId, { videoId: vid, channelId: ytCh, app: order.upload.app, mp4, thumbBg: res.files.thumbBg });
      return finish(OC.STATUS.ok, '', { uploaded: '이미 올라감', videoId: vid, note: `유튜브 관문이 같은 편을 찾았습니다 — ${(ur.duplicate && ur.duplicate.reason) || ''}` });
    }
    if (ur && ur.ok && ur.videoId) {
      OC.ledgerSet(order.orderId, { videoId: ur.videoId, channelId: ytCh, app: order.upload.app, mp4, thumbBg: res.files.thumbBg });
      return finish(OC.STATUS.ok, '', { uploaded: '함', videoId: ur.videoId, privacy: ur.privacy || 'private' });
    }
    if (ur && ur.cancelled) return finish(OC.STATUS.abort, '중단 요청으로 업로드를 멈췄습니다(올라간 영상 없음)', { resumable: true });
    return finish(OC.STATUS.fail, (ur && ur.error) || '업로드 실패', { resumable: true });
  } catch (e) {
    if (stopping || e.code === 'MAKE_ABORTED') return finish(OC.STATUS.abort, '중단 요청으로 멈췄습니다', { resumable: hasPieces() });
    return finish(OC.STATUS.fail, e, { resumable: hasPieces() });
  } finally {
    _orderStageHook = null;
    _orderRender = null;
    try { require('./core/style-store').setOrderStyle(null); } catch (_) {}
    if (beatT) clearInterval(beatT);
    if (stopT) clearInterval(stopT);
    if (!checkOnly) { try { fs.rmSync(OC.beatPath(resultsDir, name), { force: true }); } catch (_) {} try { for (const f of OC.stopPaths(resultsDir, name)) if (stopping) fs.rmSync(f, { force: true }); } catch (_) {} }
    if (haveLock) { try { fs.rmSync(_orderLockFile(), { force: true }); } catch (_) {} }
    if (abortP) { try { await abortP; } catch (_) {} }   // ③ 중단 = 로컬 ComfyUI 멈춤 신호·끄기가 끝난 뒤에 프로세스를 끝낸다
  }
}

// 미리보기 오디오 — 파일을 base64 data URL 로 반환 (media:// fetch 가 렌더러에서 막히는 경우 우회)
// 작업 중단 — generate 함수들의 abortSignal 이 S.abort 를 확인
// 📥 받기·전사 패널의 ⏹ — 제작(S.abort)은 건드리지 않는다.
ipcMain.handle('dl-abort', () => { _dlAbort = true; log('⏹ 받기·전사 중단 요청 — 현재 단계 마치는 대로 멈춥니다'); return true; });

// 🔑 유튜브 로그인(v1.0.23 · 로이 2026-11-04 · 관리자 전용) — 로그인 없이 받으면 유튜브가 「로봇 확인」으로 막는다(4K Video Downloader+ 는
//   구글 로그인 쿠키로 받는다). **진짜 크롬/엣지**(새 임시 프로필)에서 **전용 구글 계정**으로 한 번 로그인 → 쿠키를 `core/yt-cookies` 에 OS 암호화로 저장 →
//   yt-dlp 가 `--cookies` 로 쓴다(`MD.setCookieProvider`). v1.0.24: 앱 안(Electron) 로그인 창은 구글이 「안전하지 않은 브라우저」로 막아(실물 확인) 진짜 브라우저 + CDP 로 바꿨다(`core/yt-login`).
//   ⛔ UA 를 꾸며 구글의 차단을 피하려 하지 않는다 · ⛔ 비밀번호는 이 앱이 보지 않는다(구글 화면에 사람이 입력) · ⛔ 쿠키 값을 렌더러·로그로 보내지 않는다 · ⛔ 채널·애드센스와 관계있는 계정 금지.
const _ytCk = ED.optional('ytCookie', () => require('./core/yt-cookies'));   // 판매판엔 파일이 없다
const _ytEnc = () => {
  try { const { safeStorage } = require('electron'); if (safeStorage && safeStorage.isEncryptionAvailable()) return (t) => safeStorage.encryptString(String(t)).toString('base64'); } catch (_) {}
  return null;
};
const _ytDec = () => {
  try { const { safeStorage } = require('electron'); if (safeStorage && safeStorage.isEncryptionAvailable()) return (b) => safeStorage.decryptString(Buffer.from(String(b), 'base64')); } catch (_) {}
  return null;
};
require('./core/media-download').setCookieProvider(() => (feat('ytCookie') ? _ytCk.acquire(_ytEnc(), _ytDec()) : null));
ipcMain.handle('yt-login-status', () => {
  if (!feat('ytCookie')) return { allowed: false, connected: false };
  return { allowed: true, canEncrypt: !!_ytEnc(), ..._ytCk.status(_ytDec()) };
});
ipcMain.handle('yt-login-clear', () => { if (!feat('ytCookie')) return { ok: false }; _ytCk.clear(); log('🔑 유튜브 로그인 해제 — 저장된 쿠키를 지웠습니다'); return { ok: true }; });
let _ytLoginBusy = false;
ipcMain.handle('yt-login-open', async () => {
  if (!feat('ytCookie')) return { ok: false, error: '관리자 전용 기능입니다' };
  if (!_ytEnc()) return { ok: false, error: '이 PC 에서는 OS 암호화(safeStorage)를 쓸 수 없어 로그인 정보를 저장하지 않습니다' };
  if (_ytLoginBusy) return { ok: false, error: '로그인 창이 이미 열려 있습니다' };
  const YL = require('./core/yt-login');
  const br = YL.pickBrowser(LinkOpener.detect());
  if (!br) return { ok: false, error: '크롬 또는 엣지가 설치돼 있지 않습니다 — 구글은 앱 안 창 로그인을 막아 진짜 브라우저가 필요합니다' };
  _ytLoginBusy = true;
  log('🔑 유튜브 로그인 — ' + br.label + ' 새 창을 엽니다(평소 프로필은 쓰지 않습니다)');
  try {
    const r = await YL.login({ exe: br.exe, spawn: require('child_process').spawn, chromium: require('playwright').chromium, tmpRoot: os.tmpdir(),
      fsApi: fs, log });
    if (!r.ok) { log('🔑 유튜브 로그인 — ' + (r.canceled ? '창을 닫았습니다(저장 안 함)' : r.error)); return r; }
    const s = _ytCk.save(r.cookies, _ytEnc());
    if (!s.ok) { log('🔑 유튜브 로그인 저장 실패 — ' + s.error); return { ok: false, error: s.error }; }
    log('🔑 유튜브 로그인 저장 완료 — 쿠키 ' + s.count + '개(OS 암호화)');
    return { ok: true };
  } finally {
    _ytLoginBusy = false;
    try { win.webContents.send('yt-login-changed'); } catch (_) {}
  }
});
ipcMain.handle('abort', () => {
  workAbortEpoch++;
  S.abort = true;
  // 📥 ■ 중단은 자동 제작보다 이긴다 — 받은 편이 남아 있으면 몇 초 뒤 저절로 다시 시작하지 않게 이번 실행 동안 보류(머리 「▶ 자동 이어 가기」로 푼다)
  try { if (AUTO.on && !AUTO.hold && (AUTO.running || _inboxPlan().length)) { AUTO.hold = '■ 중단'; log('📥 ■ 중단 — 받은 편 자동 제작도 보류합니다(머리의 「▶ 자동 이어 가기」로 이어 갑니다)'); _inboxEmit('state'); _inboxProgress(true); } } catch (_) {}
  if (_awake.n - _dlActive <= 0) _dlAbort = true;   // 받기·전사만 돌고 있을 때는 헤더 ■ 이 그것도 멈춘다(제작이 같이 돌면 제작만)
  // Flow 엔진은 자체 _stopped 플래그로 멈춤 — abort 시 명시적으로 stop() 호출
  // 중단 즉시 '생성 중' 스피너 고착 해제 — 만들다 만 그룹 카드가 계속 스피너를 돌리지 않게.
  clearGeneratingStatus();
  pushDtoUpdate();
  log('⏹ 중단 요청 — 현재 단계 마치는 대로 멈춥니다');
  if (_localQwenActive) _abortLocalQwenComfy();   // 🛑 로컬 Qwen 이 그리는 중 — ComfyUI 에 넘긴 그림까지 멈추고 서버를 끈다(v0.9.112 · 기다리지 않는다)
});
// ⏹ 로컬 Qwen 중단 — 멈춤 신호 + 대기열 비우기 → 서버 끄기(force — 큐에 남은 건 우리 작업). 남의 PC 작업은 로컬 Qwen 이 그리는 동안 이 서버에 없다(localGpu 레인).
async function _abortLocalQwenComfy() {
  try {
    const CL = require('./core/comfy-launch');
    const baseUrl = _forceLocalComfy(require('./core/comfy-image').loadConfig()).baseUrl;
    const r = await CL.interruptLocalComfy({ baseUrl });
    if (r.interrupted) log('  ⏹ 로컬 ComfyUI — 멈춤 신호를 보내고 대기열을 비웠습니다');
    await CL.stopLocalComfy({ baseUrl, log, force: true });
  } catch (e) { log('  ⚠ 로컬 ComfyUI 중단 오류 — ' + e.message); }
}

// ⏸ 이번 편까지만 — 큐 순차 제작이 지금 만드는 대본을 끝까지 마친 뒤 멈추게 예약/취소(on=false). ■ 중단과 달리 만들던 건 그대로 끝낸다.
ipcMain.handle('stop-after-item', (_e, on) => {
  _stopAfterItem = on !== false;
  log(_stopAfterItem
    ? '⏸ 「이번 편까지만」 예약 — 지금 만드는 대본을 끝까지 마치고 멈춥니다'
    : '▶ 「이번 편까지만」 예약 취소 — 큐를 끝까지 이어갑니다');
  return _stopAfterItem;
});

// 초기화 — 현재 모드의 대본만 비움 (다른 모드 대본은 유지)
ipcMain.handle('reset-project', () => {
  S.abort = false;
  const q = S.modes[S.mode]; if (q) { q.items = []; q.activeId = null; } // 현재 모드 큐 비움
  syncActiveToS(); // S.parsed=null
  scheduleAutoSave(); writeWorkspace();
  log(`🆕 초기화(${S.mode}) — 현재 모드 큐 비움`);
  return { dto: null, queue: queueDTO() };
});

// 🔀 채널을 바꾸면 롱폼 큐를 비운다(v0.7.26 · 로이 「채널변경하면 대본롱폼큐가 초기화」) — 헤더 채널 select 만 부른다.
//   · 롱폼 큐만(출판 큐는 건드리지 않는다 · 세계 = 롱폼 기본) · 작업(제작·TTS 등 절전 차단 중)이 도는 동안은 **비우지 않는다**(돌던 대본이 사라지지 않게).
//   · 비우기 전에 밀린 자동저장을 쓰고, 지난 큐 파일(workspace.last.json)을 지금 큐로 갱신한다 → 「♻ 지난 큐 다시 열기」로 되살릴 수 있다. 작업본(.smproj)은 그대로.
ipcMain.handle('clear-longform-queue', () => {
  const q = S.modes.longform;
  const n = (q && q.items && q.items.length) || 0;
  if (!n) return { ok: true, count: 0 };
  if (_awake.n > 0) { log(`🔀 채널 변경 — 작업이 도는 중이라 큐(${n}개)는 그대로 둡니다`); return { ok: false, busy: true, count: n }; }
  syncActiveToS();      // 밀린 자동저장을 옛 대본으로 먼저 쓴다
  writeWorkspace();     // 지난 큐 파일(last)을 지금 큐로 — 비운 뒤 되살릴 수 있게
  q.items = []; q.activeId = null;
  S.abort = false;
  syncActiveToS();      // S.parsed = null
  scheduleAutoSave(); writeWorkspace();
  log(`🔀 채널 변경 — 롱폼 큐 ${n}개 대본을 비웠습니다(작업본은 그대로 · 「♻ 지난 큐 다시 열기」로 되살릴 수 있음)`);
  return { ok: true, count: n, dto: null, queue: queueDTO() };
});

// ── 작업 큐 ── 현재 모드의 적재 대본 목록 조회/선택/제거. (mount 복원용 dto/mode 포함)
ipcMain.handle('list-queue', () => ({ queue: queueDTO(), dto: S.parsed ? P.toDTO(S.parsed) : null, mode: S.mode }));

// ── 큐 전체 저장/불러오기 ── 다중 작업 세트를 파일(.pmqueue.json)로 저장 후 통째로 복구.
//   저장 = 대본목록·채널·설정·상태. 불러오기 = 그 목록을 다시 파싱(+.smproj 작업물 이어받기)해 큐 재구성.
ipcMain.handle('save-queue', async () => {
  const total = ['longform', 'book'].reduce((n, m) => n + ((S.modes[m] && S.modes[m].items.length) || 0), 0);
  if (!total) { log('저장할 큐가 비어있습니다.'); return { ok: false, reason: 'empty' }; }
  const file = path.join(savesDir(), `큐_${_saveStamp()}.pmqueue.json`);
  try {
    fs.writeFileSync(file, JSON.stringify(serializeQueue(), null, 2), 'utf8');
    log(`💾 큐 저장: ${path.basename(file)} (${total}개 대본)`);
    return { ok: true, path: file, count: total };
  } catch (e) { log('큐 저장 실패: ' + e.message); return { ok: false, reason: 'write', error: e.message }; }
});
// 저장 폴더(saves) 전체삭제 — 작업·큐 파일만. 자동이어받기(projects/)·워크스페이스는 건드리지 않음.
ipcMain.handle('clear-saves', () => {
  const dir = savesDir(); let n = 0;
  try { for (const f of fs.readdirSync(dir)) { if (/\.(smproj|pmqueue)\.json$/i.test(f) || /\.json$/i.test(f)) { try { fs.unlinkSync(path.join(dir, f)); n++; } catch {} } } } catch {}
  log(`🗑 저장 폴더 비움 — ${n}개 파일 삭제 (${dir})`);
  return { ok: true, count: n, dir };
});
ipcMain.handle('load-queue', async () => {
  const opt = { properties: ['openFile'], defaultPath: savesDir(), filters: [{ name: '프라이밍 롱폼 큐', extensions: ['pmqueue.json', 'json'] }] };
  const r = await dialog.showOpenDialog(win, opt);
  if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'cancel', queue: queueDTO(), dto: S.parsed ? P.toDTO(S.parsed) : null, mode: S.mode };
  let ws;
  try { ws = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); }
  catch (e) { log('큐 파일 읽기 실패: ' + e.message); return { ok: false, reason: 'parse', queue: queueDTO() }; }
  const n = applyWorkspace(ws, { clear: true }); // 현재 큐 비우고 파일 내용으로 교체
  writeWorkspace();
  log(`📂 큐 불러오기: ${path.basename(r.filePaths[0])} — ${n}개 대본 복구`);
  return { ok: true, count: n, dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), mode: S.mode };
});
// ♻ 지난 큐 — 빈 화면에서 한 번에 되살린다(파일 고르기 없이). 사라진 대본은 applyWorkspace 가 건너뛴다.
ipcMain.handle('last-queue-info', () => {
  const ws = readLastWorkspace();
  if (!ws) return { count: 0 };
  const items = (ws.longform && ws.longform.items) || [];
  return { count: queueItemCount(ws), first: items[0] ? path.basename(items[0].scriptPath || '').replace(/\.md$/i, '') : '' };
});
ipcMain.handle('restore-last-queue', async () => {
  const ws = readLastWorkspace();
  if (!ws) return { ok: false, reason: 'none', queue: queueDTO() };
  const n = applyWorkspace(ws, { clear: true });
  writeWorkspace();
  log(`♻ 지난 큐 다시 열기 — ${n}개 대본`);
  return { ok: n > 0, count: n, dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), mode: S.mode };
});
// 🕘 백업 목록 · 되살리기(Lab · core/gen-backup) — 비정상 종료였으면 crashed 도 함께 알린다(시작 화면 안내용)
ipcMain.handle('backup-list', () => {
  const list = require('./core/gen-backup').listAll(historyRoot());
  return { crashed: !!_crashInfo.crashed, list: list.map((x) => ({ ...x, name: path.basename(x.scriptPath || x.base).replace(/\.md$/i, ''), open: !!_queueItemOf(x.scriptPath), exists: !!(x.scriptPath && fs.existsSync(x.scriptPath)) })) };
});
ipcMain.handle('crash-dismiss', () => { _crashInfo = { crashed: false, prev: null }; return true; });
function _samePath(a, b) { return !!(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase(); }
function _queueItemOf(scriptPath) { const q = S.modes.longform; return (q && q.items || []).find((it) => _samePath(it.scriptPath, scriptPath)) || null; }
ipcMain.handle('backup-restore', async (_e, args = {}) => {
  if (_awake.n > 0) return { ok: false, error: '작업(만들기·음성·이미지·영상)이 진행 중입니다 — 끝난 뒤에 되살려 주세요.' };
  const GB = require('./core/gen-backup');
  const base = String(args.base || ''), id = String(args.id || '');
  const gen = GB.listGens(historyRoot(), base).find((g) => g.id === id);
  if (!gen) return { ok: false, error: '그 백업을 찾지 못했습니다.' };
  const scriptPath = gen.scriptPath;
  if (!scriptPath) return { ok: false, error: '이 백업에는 대본 위치가 적혀 있지 않습니다.' };
  const snapFile = path.join(snapshotFile(scriptPath).projDir, base + '.smproj.json');
  // 큐에 열려 있으면: 지금 고친 것까지 먼저 쓰고(되살리기 직전 세대로 남는다) 큐에서 내린 뒤 되살려 다시 연다
  const q = S.modes.longform;
  const it = _queueItemOf(scriptPath);
  let settings = null;
  if (it) {
    settings = it.settings || null;
    if (q.activeId === it.id && S.mode === 'longform') { try { flushAutoSave(); } catch {} }
    const A = _asWorlds.longform; if (A.t) { clearTimeout(A.t); A.t = null; } A.since = 0;   // 내린 대본의 밀린 저장이 되살린 작업본을 덮지 않게
    q.items = q.items.filter((x) => x.id !== it.id);
    if (q.activeId === it.id) q.activeId = q.items.length ? q.items[q.items.length - 1].id : null;
    syncActiveToS();
  }
  let r;
  try { r = GB.restore({ root: historyRoot(), base, id, snapFile, scriptPath }); }
  catch (e) { writeWorkspace(); return { ok: false, error: e.message, queue: queueDTO() }; }
  log(`🕘 백업 되살리기 — ${path.basename(scriptPath)} · ${id}${r.before ? ` (되살리기 전 상태는 ${r.before} 로 남김)` : ''}`);
  const preset = P.getPreset((settings && settings.presetName) || null);
  const n = await _openScriptEntries([{ scriptPath, preset, settings: settings || ((preset && preset.name) ? { presetName: preset.name } : null) }]);
  writeWorkspace();
  return { ok: n > 0, before: r.before, dto: S.parsed ? P.toDTO(S.parsed) : null, queue: queueDTO(), mode: S.mode };
});
ipcMain.handle('select-queue-item', (_e, args = {}) => {
  const id = args && args.id;
  const q = S.modes[S.mode];
  if (!q.items.find((x) => x.id === id)) return { dto: S.parsed ? currentDTO() : null, queue: queueDTO() };
  q.activeId = id; syncActiveToS(); writeWorkspace();
  log(`↔ 대본 선택: ${(S.parsed && S.parsed.fileTitle) || ''}`);
  return { dto: S.parsed ? currentDTO() : null, queue: queueDTO() };   // 출판 항목이면 출판 DTO(옛: 롱폼 DTO 로 만들어 깨졌다)
});
ipcMain.handle('remove-queue-item', (_e, args = {}) => {
  const id = args && args.id;
  const q = S.modes[S.mode];
  q.items = q.items.filter((x) => x.id !== id);
  if (q.activeId === id) q.activeId = q.items.length ? q.items[q.items.length - 1].id : null;
  syncActiveToS();
  scheduleAutoSave(); writeWorkspace();
  log(`🗑 대본 제거 (남은 ${q.items.length}개)`);
  return { dto: S.parsed ? currentDTO() : null, queue: queueDTO() };
});
// 활성 항목의 생성 설정 저장(대본별 개별). 렌더러 헤더 변경 시 디바운스로 전송.
// 🎬 「모든 대본에 적용」(v0.6.48 · 로이 2026-10-02) — 헤더의 영상 범위를 **롱폼 큐의 모든 대본**에 넣는다.
//   평소엔 범위가 대본마다 따로다(_itemRange · 헤더 범위가 전 대본을 덮어 47개 영상 비용 사고) — 그래서 **누를 때만** 한다.
//   이미 완료(done)된 대본도 넣는다(다시 만들 때 쓰이므로) · 다른 설정(채널 등)은 건드리지 않는다.
function applyRangeAll(items, fromNum, toNum, sel = '') {
  const vsel = VSel.normSel(sel);   // 🎬 방식이면 범위 대신 방식을 모두에게(v0.6.60)
  const f = parseInt(fromNum, 10), t = parseInt(toNum, 10);
  if (!vsel && (!(f >= 1) || !(t >= 1))) throw new Error('범위는 1 이상의 숫자여야 합니다.');
  const a = vsel ? (f >= 1 ? f : 1) : Math.min(f, t), b = vsel ? (t >= 1 ? t : 1) : Math.max(f, t);
  let n = 0;
  for (const it of items || []) { if (!it) continue; it.settings = { ...(it.settings || {}), vidFrom: a, vidTo: b, vidSel: vsel }; n++; }
  return { fromNum: a, toNum: b, sel: vsel, count: n };
}
ipcMain.handle('apply-range-all', (_e, args = {}) => {
  const q = S.modes.longform;
  const r = applyRangeAll(q && q.items, args.fromNum, args.toNum, args.vidSel);
  scheduleAutoSave(); writeWorkspace();
  log(`🎬 영상 ${r.sel ? '방식 「' + VSel.labelOf(r.sel) + '」' : '범위 G' + r.fromNum + '~G' + r.toNum} 를 롱폼 큐의 대본 ${r.count}개 모두에 넣었습니다`);
  return { ...r, queue: queueDTO() };
});
// 💰 작업큐(롱폼) 전체의 **남은** 이미지·영상 수 — 항목마다 메모리에 읽혀 있는 대본(it.parsed)으로 센다. 단가·원화 계산은 화면(core/media-cost).
//   이미지 = 프롬프트 있고 그림·영상이 아직 없는 그룹(앞 그림이 이어지는 그룹 제외) · 영상 = 그 대본의 방식(vidSel · 기본 도입부 전체) 안에서 영상 없는 그룹.
//   🐢 v1.0.68 — 셈은 `core/queue-media-count`(비동기 stat 한 번씩 · 대본마다 양보) · ⛔ 여기서 동기 fs 로 되돌리지 말 것
//     (큐 28편에서 5초마다 3초씩 main 이 멈춰 「응답 없음」으로 창이 닫혔다 — 2026-11-21) · 도는 셈이 있으면 그 결과를 같이 받는다.
const _qMediaRun = { p: null, key: '' };
ipcMain.handle('queue-media-cost', (_e, args = {}) => {
  const q = S.modes.longform; const wantVid = !!args.videoEngine && args.videoEngine !== 'none';
  const key = wantVid ? 'v' : 'i';
  if (_qMediaRun.p && _qMediaRun.key === key) return _qMediaRun.p;
  const p = require('./core/queue-media-count').countQueueMedia(((q && q.items) || []).slice(), {
    wantVid, markCovered: require('./core/visual-span').markCovered,
    matcher: VSel.matcher, normSel: VSel.normSel, basename: (s) => path.basename(s),
  }).finally(() => { if (_qMediaRun.p === p) _qMediaRun.p = null; });
  _qMediaRun.p = p; _qMediaRun.key = key;
  return p;
});
ipcMain.handle('set-queue-settings', (_e, args = {}) => {
  const it = activeItem();
  if (it) {
    let ns = (args && args.settings) || null;
    // keepChannel: 채널(presetName)은 '대본 열 때' 확정된 값 유지 — 디바운스 자동저장이 헤더의
    //   (다음 대본용으로 바뀐) 채널을 이 항목에 덮어써서 목소리가 뒤섞이던 버그 방지. 배속·스타일 등만 갱신.
    if (args && args.keepChannel && ns && it.settings && it.settings.presetName) {
      // 🔀 헤더가 **다른 채널**이면(채널 섞기 · v0.9.42) 그 채널의 배속·스타일 등을 이 대본에 쓰지 않는다 — 헤더를 바꿔 새 대본을 열려는 중이다.
      //   이 대본 칩을 누르면 헤더가 이 대본 채널로 돌아오고, 그때부터 다시 저장된다.
      if (ns.presetName && ns.presetName !== it.settings.presetName) return true;
      ns = { ...ns, presetName: it.settings.presetName };
    }
    it.settings = ns; scheduleAutoSave(); writeWorkspace();
  }
  return true;
});

// 그룹 1개만 TTS 변환 (그 그룹의 문장들)
ipcMain.handle('tts-group', (_e, args = {}) => enqueueTtsJob('그룹 TTS 변환', async () => {
  { const _b = gpuBusyReason(); if (_b) { log(`⚠ ${_b} 중에는 음성변환을 할 수 없습니다. 끝난 뒤 다시 시도하세요.`); return currentDTO(); } }
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum, presetName = null, speed = null, roll = false } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) return P.toDTO(S.parsed);
  const preset = scriptVoicePreset(resolvePreset(presetName), pr);   // 🔑 이름이 이긴다 — 낡은 전역이 남의 채널 목소리를 끌고 오지 않게 · 🎙 대본 목소리
  if (!preset) throw new Error('프리셋을 찾을 수 없습니다.');
  const { mgr, ok } = await P.makeTtsManager(log, preset);
  if (!ok) throw new Error(`TTS 엔진 '${TtsEngines.resolveEngine(preset)}' 미가동 (서버 또는 API 키 확인)`);
  const ttsDir = shortsDirs(S.outRoot, shortsNum).tts;
  const sents = pr.getSentencesOfGroup(g);
  resetWorkAbort();
  // 🔑 **기본은 채널 시드 고정**이다 — 시드가 다르면 화자는 같아도 톤·호흡이 달라져
  //   그 그룹만 다른 소리로 들린다(로이 2026-09-15: "같은 채널 영상인데 음성이 바뀐다").
  //   ⚠ 2026-09-15 까지는 **매 클릭 seed 를 랜덤화**했다(v0.1.73 쇼츠 시절의 '새로 뽑기'). 버튼 설명은
  //     「이 그룹만 TTS 변환」이라 그 동작이 화면 어디에도 안 보였다 — 조용히 달라지는 종류였다.
  //   다른 take 가 필요할 땐 **Shift+클릭**(roll) — 그때만 시드를 갈아끼우고 로그로 분명히 남긴다.
  const rollPreset = roll ? { ...preset, seed: Math.floor(Math.random() * 1e9) } : preset;
  log(roll
    ? `🎲 G${groupNum} TTS 새로 뽑기 (${sents.length}문장 · ${voiceLabel(preset)} → 시드 ${rollPreset.seed} 로 교체 · 이 그룹만 톤이 달라집니다)`
    : `🎤 G${groupNum} TTS 다시 변환 (${sents.length}문장 · ${voiceLabel(preset)} · 배속 ${(speed && Number(speed) > 0) ? Number(speed) : 1} · 지금 채널 설정으로)`);
  await P.fillTtsList(sents, rollPreset, mgr, ttsDir, log, () => S.abort, (speed && Number(speed) > 0) ? Number(speed) : 1.0, `G${groupNum}`, pushDtoUpdate, true);
  if (!roll) log(`ℹ G${groupNum} 는 채널 시드(${preset.seed}) 그대로 만들었습니다 — 문장을 조금만 고쳤다면 소리도 거의 같게 들리는 게 정상입니다. 다른 억양·톤이 필요하면 그룹 메뉴 → 🎲 이 그룹 새로 뽑기 (Shift+🎤)`);
  try { await mgr.stop(); } catch {}
  pushDtoUpdate();
  return P.toDTO(S.parsed);
}));

// 그룹 프롬프트 직접 수정 — 대본 이미지/비디오 프롬프트를 사용자가 모달에서 고쳐 저장.
//   저장 후 regen-group(이미지)·video-group(비디오)을 호출하면 이 프롬프트로 재생성됨.
// 📝 프롬프트 팝업의 '실제 전송 프롬프트' 미리보기 — 생성 코드와 **같은 함수**로 만들어 표시값이 실제와 어긋나지 않게 한다.
//   image = buildImagePrompt(스타일프롬프트, 대본프롬프트) (스타일 앞 + no text/no watermark + 얼굴 네거티브 자동)
//   video = 대본 비디오프롬프트 → 없으면 모션노트 → 없으면 기본 모션 (⚠ 영상엔 스타일을 붙이지 않는 현재 정책 그대로)
ipcMain.handle('final-prompt-preview', (_e, args = {}) => {
  const { styleId: _styleArg = null, imagePrompt = '', videoPrompt = '', motionNote = '' } = args;
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선(프롬프트 보기도 실제로 쓸 화풍으로)
  let stylePrompt = '';
  let styleName = '없음';
  if (styleId) {
    try {
      const SS = require('./core/style-store');
      stylePrompt = SS.getPrompt(styleId) || '';
      styleName = ((SS.getById && SS.getById(styleId)) || {}).name || styleId;
    } catch {}
  }
  const image = P.buildImagePrompt(stylePrompt, imagePrompt);
  const vRaw = String(videoPrompt || '').trim();
  const vMotion = String(motionNote || '').trim();
  // 실제 전송과 동일하게 부정 절 정리까지 반영(runComfyVideos 와 같은 함수)
  const video = P.normalizePromptNegations(vRaw || vMotion || 'natural slow motion, subtle camera movement, cinematic');
  const videoSrc = vRaw ? '대본 비디오 프롬프트' : (vMotion ? '모션 노트(비디오 프롬프트 없음)' : '기본 모션(둘 다 없음)');
  return { image, video, styleName, styleHasPrompt: !!stylePrompt.trim(), videoSrc };
});
ipcMain.handle('set-group-prompt', (_e, args = {}) => {
  if (!S.parsed) return null;
  const { shortsNum, groupNum, imagePrompt, videoPrompt } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) return P.toDTO(S.parsed);
  undoPush('프롬프트 수정');
  if (imagePrompt != null) { g.imagePrompt = String(imagePrompt).trim(); g.imagePromptStale = false; }
  if (videoPrompt != null) { g.videoPrompt = String(videoPrompt).trim(); g.isI2V = !!g.videoPrompt; }
  scheduleAutoSave();
  pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// 그룹 1개만 영상 변환 (이미지 → i2v)
ipcMain.handle('video-group', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum, flowVideoModel = 'Veo 3.1 - Lite', flowCount = 'x1', upscale = false, imgEngine = 'rotate', styleId: _styleArg = null } = args;
  const engine = _migVid(args.engine == null ? 'none' : args.engine);   // 🔁 지운 옛 영상 도구 값은 「없음」·AI 영상으로(core/engine-migrate)
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선
  if (engine === 'none') { log('비디오 엔진 "없음" — 이미지만 사용, 비디오 생성 안 함'); return P.toDTO(S.parsed); }
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) return P.toDTO(S.parsed);
  resetWorkAbort();
  _softenCoverOf(pr, g);   // 🪶 덮고 있던 앞 그림이 새 영상을 가리지 않게
  const videoDir = shortsDirs(S.outRoot, shortsNum).media;
  // 이미지가 없으면 먼저 생성(비어있는 것 채움) → 그 이미지로 영상.
  if (!g.imagePath || !fs.existsSync(g.imagePath)) {
    if (!g.imagePrompt || !g.imagePrompt.trim()) { log(`G${groupNum}: 이미지·프롬프트 없어 영상 생략`); return P.toDTO(S.parsed); }
    log(`🖼 G${groupNum} 이미지 없음 — 먼저 생성 후 영상`);
    try {
      await prefillImageCache(pr, videoDir, styleId, imgEngine);
      await runRotatingImages(pr, videoDir, log, styleId, imgEngine, [groupNum], 0, true);
      cacheGeneratedImages(pr, styleId, imgEngine);
    } catch (e) { log(`이미지 선행 생성 오류: ${e.message}`); }
    pushDtoUpdate();
    if (!g.imagePath || !fs.existsSync(g.imagePath)) { log(`G${groupNum}: 이미지 생성 실패 — 영상 생략`); return P.toDTO(S.parsed); }
  }
  log(`🎬 G${groupNum} 영상 생성 (${engine})…`);
  // 단일 그룹 재생성 = 강제 새로 만들기 → 기존 영상 비우기.
  try {
    g.videoPath = null; g.videoStatus = 'generating'; pushDtoUpdate();
  } catch {}
  try {
    await genGroupVideosManual(pr, videoDir, [groupNum], engine, `G${groupNum} 영상 생성`);
    await maybeUpscale(pr, log, true);
    if (g.videoPath) log(`✓ G${groupNum} 영상 완료`);
    else { g.videoStatus = 'fail'; log(`✗ G${groupNum} 영상 실패 — 생성되지 않았습니다 (${engine} 한도·오류 — 위 로그의 이유를 보세요)`); } // 실패 시 'generating' 고착 방지
  } catch (e) { g.videoStatus = 'fail'; log(`✗ G${groupNum} 영상 실패: ${e.message}`); }
  pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// ══════════ 작업 레인(직렬 큐) ══════════
//   레인 3개를 두고, 한 작업이 필요한 레인을 **함께** 잡는다(앞선 작업이 다 끝난 뒤 실행).
//     · tts      — 공용 TTS 매니저(getInstance 싱글톤) 보호. 두 작업이 겹치면 한쪽의 refreshProvider·
//                  mgr.stop() 이 다른 쪽 provider 를 없애 'TTS provider not available' 로 죽는다.
//     · image    — 이미지 생성 직렬화(같은 그룹을 두 작업이 동시에 그리지 않게).
//     · localGpu — 🔴 **내 PC GPU(3060) 보호**(2026-08-20 로이 지적). OmniVoice TTS 와 **로컬 ComfyUI 이미지**는
//                  같은 카드를 쓴다 → 동시에 돌면 VRAM 이 빠듯해지고(OOM 위험) TTS 가 크게 느려진다
//                  (실측 계열: 로컬 업스케일 ∥ TTS = TTS 1.8배 느려짐). 예전엔 TTS 큐와 이미지 큐가 **별개**라
//                  「🎤 TTS」 누른 뒤 「🖼 이미지」를 누르면 그대로 동시에 돌았다.
//                  ⚠ 이미지가 AI 이미지·나노바나나(API)·ComfyUI **클라우드** 면 로컬 GPU 를 안 쓰므로
//                    이 레인을 잡지 않는다(예전처럼 TTS 와 병렬 = 더 빠름).
//   앞 작업이 실패해도 다음 작업은 실행한다(allSettled).
//     · upscale  — 🔴 **영상 업스케일 직렬화**(2026-08-26 아내 PC 실사고). maybeUpscale 은 파이프라인의
//                  그룹 배치마다, 그리고 수동 「🎬 영상」(video-group)에서도 불린다. 그런데 경로 교체
//                  (NN.mp4→NN_1080.mp4)를 **끝에 한 번만** 하므로(썸네일 깜빡임 방지, v0.2.65), 앞 호출이
//                  끝나기 전에 다음 호출이 들어오면 **같은 영상을 또 대상으로 잡아 중복 업스케일**한다.
//                  실제 로그: `⬆ [1/3] G1` 이 도는 중에 `⬆ [1/4] G1` 이 또 시작됐다. GPU 없는 PC 에선 치명적.
//                  ⚠ **localGpu 를 잡지 않는다** — make-all 이 이미 그 레인을 쥔 채 내부에서 부르므로
//                    자기 자신을 기다려 교착된다(enqueueImageJob 과 같은 규칙).
const _LANES = { tts: Promise.resolve(), image: Promise.resolve(), localGpu: Promise.resolve(), upscale: Promise.resolve(), whiteboard: Promise.resolve() };
const _lanePending = { tts: 0, image: 0, localGpu: 0, upscale: 0, whiteboard: 0 };
function _runOnLanes(lanes, label, fn) {
  const prev = lanes.map((k) => _LANES[k]);
  for (const k of lanes) _lanePending[k]++;
  const busy = lanes.filter((k) => _lanePending[k] > 1);
  if (busy.length) {
    const ko = { tts: 'TTS', image: '이미지', localGpu: '내 PC GPU', upscale: '영상 업스케일', whiteboard: '화이트보드 렌더' };
    log(`⏳ ${label} — ${busy.map((k) => ko[k]).join('·')} 작업이 끝난 뒤 시작합니다 (앞에 ${Math.max(...busy.map((k) => _lanePending[k])) - 1}건)`);
  }
  const p = Promise.allSettled(prev).then(() => withAwake(label, () => { const ctx = workContext.getStore(); if (ctx) ctx.start(); return fn(); }));
  const done = () => { for (const k of lanes) _lanePending[k]--; };
  const tail = p.then(done, done);
  for (const k of lanes) _LANES[k] = tail;
  return p;
}
// 이미지 엔진이 **내 PC GPU** 를 쓰는지 — ComfyUI 이면서 클라우드가 아닐 때만 참.
function _imgUsesLocalGpu(engine) {
  if (require('./core/engine-migrate').isLocalQwen(engine)) return feat('localQwen');   // 👑 로컬 Qwen = 늘 이 PC GPU(회원은 AI 이미지로 돈다)
  if (!isComfyVal(engine)) return false;
  try { return !require('./core/comfy-image').loadConfig().cloud; } catch { return false; }
}
// 비디오 엔진이 **내 PC GPU** 를 쓰는지 — ComfyUI i2v 이면서 클라우드가 아닐 때만 참.
//   (AI 영상은 원격이라 로컬 GPU 와 무관 → false.)
function _vidUsesLocalGpu(engine) {
  if (!isComfyVal(engine)) return false;
  try { return !require('./core/comfy-video').loadConfig().cloud; } catch { return false; }
}
// 빈(또는 특정) 그룹 1개만 이미지 재생성 등 — 이미지 레인(+로컬 GPU 면 GPU 레인도) 사용.
function enqueueImageJob(label, fn, engine) {
  const lanes = _imgUsesLocalGpu(engine) ? ['image', 'localGpu'] : ['image'];
  return _runOnLanes(lanes, label, fn);
}
// 🚦 **2단계 — 이 GPU 에서 TTS 가 도는 중이면 로컬 이미지·비디오 생성을 기다린다** (2026-08-26).
//   1단계(awaitForeignComfyIdle)는 반대 방향만 막았다: TTS 를 **시작하기 전에** 이미지가 도는지 봤다.
//   진행 중인 TTS 를 나중에 온 이미지 요청으로부터 지키려면 반대편도 필요하다 — 특히 아내 PC·외부
//   노트북이 이 PC 의 ComfyUI 로 이미지를 보낼 때(앱 GPU 레인은 한 프로세스 안에서만 작동한다).
//   🔑 OmniVoice api.py 에 GET /busy 를 신설해 물어본다(2026-08-26 2단계, 서버 파일은 저장소 밖).
//     ⚠ 그냥 붙이면 소용없었다 — 합성이 **이벤트 루프를 막아** 정작 바쁠 때 대답을 못 했다(실측:
//       합성 초반 약 5초 동안 /health 가 3초 타임아웃). 그래서 서버의 TTS 엔드포인트를 async def →
//       def 로 바꿔 스레드풀에서 돌리고(await 를 쓰지 않아 안전) GPU 직렬화는 락으로 유지했다.
//       수정 뒤 실측: 합성 내내 /busy 가 **1~4ms** 로 busy:true 를 정확히 반환한다.
//   ⚠ **구버전 서버면 404/401 이 온다 → 그냥 진행**(fail-open). 서버를 재시작하기 전까지는 무동작.
//   ⚠ 전제: 이 집 구성은 **GPU 머신이 하나**다. ComfyUI 가 로컬(비클라우드)이면 그 GPU 의 TTS 를 기다린다.
// 🚦 원격 우선(v1.0.15) — 서버가 이 PC 음성을 미루는 동안의 대기도 중단 버튼을 따른다(core/gpu-share · 서버 GpuGate)
require('./tts/providers/omnivoice-provider').setAbortCheck(() => S.abort);
// 🚦 이 PC 의 로컬 그림(ComfyUI)은 장마다 원격(아내 PC) 음성에 양보한다 — 서버 /gpu-status 로 판정 · 상한 없음 · 서버 이상은 그냥 진행
async function _yieldGpuToRemote(logger) {
  let base = '', headers = {};
  try {
    base = String(require('./tts/tts-config').getProvider('omnivoice').baseUrl || '').trim();
    const s = require('./tts/secret-store').get('omnivoice');
    if (s && s.apiKey) headers['X-API-Key'] = s.apiKey;
  } catch { return; }
  const GS = require('./core/gpu-share');
  if (!base || !GS.isLocalBaseUrl(base)) return;   // 음성 서버가 다른 PC 면 이 PC GPU 와 무관
  await GS.waitRemoteIdle({ baseUrl: base, headers, label: '로컬 이미지', log: typeof logger === 'function' ? logger : log, aborted: () => S.abort });
}
const FOREIGN_TTS_WAIT_MS = 10 * 60 * 1000;   // 10분 — 넘으면 경고만 남기고 진행
// untilDone = 10분 상한 없이 음성이 끝날 때까지(👑 로컬 Qwen · v0.9.111 — 10분 뒤 억지로 겹쳐 돌리자 그림 장당 26초→60~78초 · RAM 이 넘쳐 TTS 도 시간초과) · ⏹ 중단이면 멈춘다
async function awaitForeignTtsIdle(label, logger, { untilDone = false } = {}) {
  const say = typeof logger === "function" ? logger : log;
  let base = "";
  let headers = {};
  try {
    base = String(require("./tts/tts-config").getProvider("omnivoice").baseUrl || "").trim();
    const s = require("./tts/secret-store").get("omnivoice");
    if (s && s.apiKey) headers["X-API-Key"] = s.apiKey;
  } catch { return; }
  // 🎙 「끝났다」 = 15초 연속 조용함(core/gpu-share.waitTtsQuiet · v1.0.42 — 문장 사이 0.2초 틈을 끝으로 읽어 그림이 음성과 겹쳤다)
  let lastNote = Date.now();
  const r = await require("./core/gpu-share").waitTtsQuiet({
    baseUrl: base, headers,
    maxMs: untilDone ? 0 : FOREIGN_TTS_WAIT_MS,
    aborted: () => untilDone && S.abort,
    onBusy: (n, sec, first) => {
      if (first) say("  ⏳ " + label + " — 이 GPU 에서 음성 변환이 도는 중입니다(" + n + "건). 끝나고 15초 조용하면 시작합니다 — GPU 경합 방지" + (untilDone ? " (끝까지 기다림)" : ""));
      else if (untilDone && Date.now() - lastNote >= 5 * 60 * 1000) {
        lastNote = Date.now();
        say("  ⏳ " + label + " — 아직 음성 변환 중(" + n + "건 · " + Math.round(sec / 60) + "분째) · 끝까지 기다립니다");
      }
    },
  });
  if (r.result === "aborted") { say("  ⏹ " + label + " — 중단됨(음성 대기 중)"); return; }
  if (r.result === "quiet") { say("  ▶ " + label + " — TTS 가 끝났습니다. 이미지 생성을 시작합니다 (" + r.sec.toFixed(0) + "초 대기)"); return; }
  if (r.result === "timeout") say("  ⚠ " + label + " — 음성 변환이 " + Math.round(FOREIGN_TTS_WAIT_MS / 60000) + "분 넘게 이어집니다. 더 기다리지 않고 시작합니다(둘 다 느려질 수 있습니다).");
}
// 🔴 **다른 PC 가 이 PC 의 로컬 ComfyUI 로 이미지를 만드는 중이면 TTS 를 기다린다** (2026-08-26, 1단계).
//   앱의 GPU 레인(_runOnLanes)은 **같은 프로세스 안에서만** 작동한다. v0.3.46 에서 로컬 ComfyUI 를
//   0.0.0.0 으로 열어 아내 PC·외부 노트북도 쓰게 했는데, 그 요청은 레인 밖이라 이 PC 의 TTS 와 3060 을
//   동시에 다툰다 — 실측: TTS RTF 0.70→1.26(1.8배), 심하면 60초 타임아웃 3회 → **반쪽 .vrew**(v0.3.22).
//   🔑 ComfyUI 는 큐 서버라 /queue 가 **누가 보냈든** 진실을 말해 준다 → 그게 빌 때까지 기다린다.
//   🔑 교착 없음 — 우리 앱의 로컬 이미지·비디오도 localGpu 레인을 잡으므로, 이 함수가 도는 시점에
//     큐에 있는 건 **남의 PC 것**뿐이다(우리 것이면 애초에 이 레인을 못 잡는다).
//   ⚠ **막지 않는다** — 상한을 넘으면 경고만 남기고 진행한다. 무한 대기가 더 나쁘다.
//   ⚠ 클라우드·서버 꺼짐·응답 이상은 전부 **fail-open**(그냥 진행). 진단이 작업을 멈추게 하지 않는다.
const FOREIGN_GPU_WAIT_MS = 10 * 60 * 1000;   // 10분
async function awaitForeignComfyIdle(label) {
  let cfg = null;
  try { cfg = require('./core/comfy-image').loadConfig(); } catch { return; }
  if (!cfg || cfg.cloud) return;                 // 클라우드면 이 PC GPU 와 무관
  let base = String(cfg.baseUrl || '').trim();
  while (base.endsWith('/')) base = base.slice(0, -1);
  if (!base) return;
  // 🚦 원격 우선(v1.0.15) — ComfyUI 가 다른 PC(GPU 주인 PC)에 있으면 이 앱이 원격이다 → 주인 PC 의 그림을 기다리지 않는다
  //   (주인 PC 의 그림이 장마다 이쪽 음성에 양보하고, 음성 서버가 이쪽 요청을 먼저 넣는다)
  if (!require('./core/gpu-share').isLocalBaseUrl(base)) return;
  const t0 = Date.now();
  let waited = false;
  while (Date.now() - t0 < FOREIGN_GPU_WAIT_MS) {
    let busy = 0;
    try {
      const r = await fetch(base + '/queue', { signal: AbortSignal.timeout(4000) });
      if (!r.ok) return;                           // 서버가 이상하면 그냥 진행
      const q = await r.json();
      busy = ((q && q.queue_running) || []).length + ((q && q.queue_pending) || []).length;
    } catch { return; }                            // 꺼져 있거나 못 닿으면 그냥 진행
    if (!busy) {
      if (waited) log('▶ ' + label + ' — 로컬 ComfyUI 가 비었습니다. 시작합니다 (' + ((Date.now() - t0) / 1000).toFixed(0) + '초 대기)');
      return;
    }
    if (!waited) {
      waited = true;
      log('⏳ ' + label + ' — 다른 PC 가 이 PC 의 ComfyUI 로 이미지를 만드는 중입니다(' + busy + '건). 끝나면 시작합니다 — GPU 경합 방지');
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  log('⚠ ' + label + ' — 로컬 ComfyUI 가 ' + Math.round(FOREIGN_GPU_WAIT_MS / 60000) + '분 넘게 바쁩니다. 더 기다리지 않고 시작합니다(TTS 가 느려질 수 있습니다).');
}
// TTS 는 항상 로컬 GPU(OmniVoice)를 쓴다 → tts + localGpu 두 레인을 잡는다.
//   ⚠ make-all·run-batch 도 이 큐를 타므로, 그 안의 로컬 이미지 생성은 **같은 작업 안에서** 순차로 돈다
//     (runMakeAllCore 가 단계 순서를 정한다 — 내부에서 enqueueImageJob 을 다시 부르지 않으므로 교착 없음).
function enqueueTtsJob(label, fn) {
  return _runOnLanes(['tts', 'localGpu'], label, async () => {
    await awaitForeignComfyIdle(label);   // 남의 PC 가 이 PC GPU 로 이미지 만드는 중이면 대기
    return fn();
  });
}

ipcMain.handle('regen-group', (_e, args = {}) => {
  const { shortsNum, groupNum, styleId: _styleArg = null, engine = '' } = args;
  const styleId = effStyleId(_styleArg);   // 🎨 대본 화풍 우선(한 장만 다시 뽑아도 같은 화풍)
  return enqueueImageJob(`G${groupNum} 이미지 재생성`, async () => {
    if (!S.parsed) throw new Error('대본을 먼저 여세요.');
    const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
    const g = pr && pr.groups.find((x) => x.num === groupNum);
    if (!g) return P.toDTO(S.parsed);
    // 문장 인라인 수정 직후에는 옛 프롬프트도 함께 무효화된다. 단건 🔄 에서도 현재 문장으로 먼저 채운다.
    if (!g.imagePrompt || !g.imagePrompt.trim()) await autoFillPrompts([pr], log);
    if (!g.imagePrompt || !g.imagePrompt.trim()) { log(`G${groupNum}: 이미지 프롬프트 없음`); return P.toDTO(S.parsed); }
    resetWorkAbort();
    const mediaDir = shortsDirs(S.outRoot, shortsNum).media;
    _softenCoverOf(pr, g);   // 🪶 덮고 있던 앞 그림이 새 그림을 가리지 않게
    log(`🔄 ${prLabel(pr)} G${groupNum} 이미지 재생성 (${engine})…`);
    const _prevImg = g.imagePath, _prevEng = g.imageEngine;
    const previousState = { imageCleared: g.imageCleared, imageStale: g.imageStale, imagePrompt: g.imagePrompt, imageError: g.imageError, _imgCacheKey: g._imgCacheKey, _userImage: g._userImage };
    const canRestore = !!(_prevImg && fs.existsSync(_prevImg) && (_userAttached(g, 'image') || !await looksBadImage(_prevImg)));
    let restored = false;
    const restorePrevious = () => {
      if (!canRestore || !fs.existsSync(_prevImg)) return;
      g.imagePath = _prevImg; g.imageEngine = _prevEng; g.imageStatus = 'done';
      Object.assign(g, previousState); restored = true;
      log(`↩ G${groupNum} 기존 이미지를 그대로 둡니다 (${path.basename(_prevImg)})`);
    };
    try {
      // ⚠ 실패하면 **원래 있던 이미지 참조가 끊긴 채로 남는다**(파일은 폴더에 그대로인데 그룹은 이미지 없음
      //   → .vrew 게이트에 막힌다). 그래서 이전 경로를 들고 있다가 실패 시 되돌린다(로이 2026-08-26).
      g.imagePath = null; g.imageStatus = 'generating'; g.imageEngine = null; pushDtoUpdate(); // 강제 재생성(기존/캐시 우회)
      // 🔑 **누를 때마다 프롬프트를 바꾼다.** 씨앗만 새로 뽑으면 같은 글자가 다시 나가는데, comfy.org Krea2 CLIP 의
      //   조건 깨짐은 **프롬프트 텍스트에 결정적**이라 똑같이 망가진 그림이 또 온다(로이 2026-08-19:
      //   "재생성 버튼을 클릭하였으나 동일한 이미지가 그대로 다시 들어와"). 1단계↔2단계를 번갈아 쓴다.
      //   버리는 건 맨 끝 부정 절이라 그림 손실이 사실상 없다(cfg=1 + 네거티브 zero-out — v0.2.83).
      g._regenN = (g._regenN || 0) + 1;
      const _lv = ((g._regenN - 1) % 2) + 1;
      await runRotatingImages(pr, mediaDir, log, styleId, engine, [groupNum], _lv, true); // 이 그룹만 (force = 영상이 있어도 이미지를 다시 만든다)
      cacheGeneratedImages(pr, styleId, engine); // 새 결과 캐시 갱신(엔진 태그 맞춤)
      if (g.imagePath && g.imageStatus === 'done') log(`✓ G${groupNum} 재생성 완료`);
      else {
        g.imageStatus = 'fail'; log(`✗ G${groupNum} 재생성 실패 — 이미지가 생성되지 않았습니다 (엔진 한도·오류·결제 확인)`); // 실패 시 'generating' 고착 방지
        restorePrevious();
      }
    } catch (e) { g.imageStatus = 'fail'; g.imageError = e.message; log(`✗ G${groupNum} 재생성 실패: ${e.message}`); restorePrevious(); }
    pushDtoUpdate(); // 성공/실패 최종 상태를 UI 에 반영(스피너 해제)
    if (!restored && (!g.imagePath || g.imageStatus !== 'done') && !S.abort) throw new Error(`G${groupNum} 이미지 복구 필요 — ${g.imageError || '정상 이미지가 없습니다'}`);
    return P.toDTO(S.parsed);
  }, engine);   // 로컬 ComfyUI 면 TTS 와 같은 레인(내 PC GPU)에 줄 세운다
});

// ✏ 그림 고치기(Qwen-Image 2.1 Turbo · 로컬) — 그룹의 지금 그림 + 로이가 적은 지시문 → 고친 그림으로 교체(v0.7.87 · 로이 2026-10-10).
//   🔑 원본은 **지우지 않는다**: 고친 그림은 새 파일(`NN_edit.png`·`NN_edit_2.png`…)로 만들고 그룹이 그쪽을 가리킨다 —
//     옛 그림 파일은 media-N 에 그대로 남아 Ctrl+Z(undoPush)가 되돌린다. 시험 근거·참조 해상도·원크기 복원 = core/comfy-image `buildEditGraph`.
//   ⛔ 이 그림에서 만든 영상(videoPath)은 그대로 둔다 — 영상이 옛 그림 기준이라는 것만 알린다(자동으로 지우지 않는다).
//   ⛔ 헤더에서 고른 이미지 도구와 무관하게 **번들 Qwen 워크플로**(image_qwen21_turbo.json)를 쓴다(고치기는 Qwen 전용) — 설정 파일은 바꾸지 않는다.
ipcMain.handle('edit-group-image', (_e, args = {}) => {
  const { shortsNum, groupNum } = args;
  const instruction = String(args.instruction || '').trim();
  return enqueueImageJob(`G${groupNum} 그림 고치기`, async () => {
    if (!S.parsed) throw new Error('대본을 먼저 여세요.');
    if (!instruction) throw new Error('고칠 내용을 적어 주세요.');
    const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
    const g = pr && pr.groups.find((x) => x.num === groupNum);
    if (!g) return P.toDTO(S.parsed);
    if (!g.imagePath || !fs.existsSync(g.imagePath)) throw new Error('이 그룹에는 고칠 그림이 없습니다.');
    const CI = require('./core/comfy-image');
    const cfg = CI.loadConfig();
    cfg.cloud = false; cfg.baseUrl = cfg.localBaseUrl || 'http://127.0.0.1:8188';   // 로컬 전용(이 실행에만)
    const wfPath = path.join(__dirname, 'comfy', 'image_qwen21_turbo.json');
    if (!fs.existsSync(wfPath)) throw new Error('Qwen-Image 2.1 Turbo 워크플로 파일이 없습니다.');
    cfg.workflowPath = wfPath;
    const eng = new CI.ComfyImage(cfg, log);
    const lc = await require('./core/comfy-launch').ensureLocalComfy({ baseUrl: eng.baseUrl, log });
    if (!lc.ok) throw new Error(lc.message || '로컬 ComfyUI 에 연결할 수 없습니다');
    await awaitForeignTtsIdle('그림 고치기', log);
    const dim = require('./vrew/vrew-builder').readImageSize(g.imagePath);
    if (!dim || !dim.w || !dim.h) throw new Error('그림 크기를 읽지 못했습니다.');
    resetWorkAbort();
    const mediaDir = shortsDirs(S.outRoot, shortsNum).media;
    const want = path.join(mediaDir, String(g.num).padStart(2, '0') + '_edit.png');
    const out = P.claimPath(want, null, P.IMG_EXTS);
    log(`✏ ${prLabel(pr)} G${groupNum} 그림 고치기 — 「${instruction.slice(0, 60)}${instruction.length > 60 ? '…' : ''}」 (${dim.w}x${dim.h})`);
    const prevStatus = g.imageStatus;
    g.imageStatus = 'generating'; pushDtoUpdate();
    const t0 = Date.now();
    const r = await eng.editImage({ imagePath: g.imagePath, instruction: instruction + ' Keep everything else in the image exactly the same.', width: dim.w, height: dim.h, outputPath: out, abortSignal: () => S.abort });
    try { await eng.freeMemory(); } catch {}
    if (!r.success || !r.imagePath) {
      g.imageStatus = prevStatus || 'done'; pushDtoUpdate();
      throw new Error('그림 고치기 실패: ' + (r.error || '알 수 없는 오류'));
    }
    if (await looksBadImage(r.imagePath)) {   // 검정·노이즈·색깨짐이면 버린다 — 원본을 그대로 둔다
      try { fs.rmSync(r.imagePath, { force: true }); } catch {}
      g.imageStatus = prevStatus || 'done'; pushDtoUpdate();
      throw new Error('고친 그림이 이상해서(검정·노이즈) 버렸습니다 — 원본 그대로입니다. 지시문을 바꿔 다시 시도해 보세요.');
    }
    undoPush('그림 고치기');
    g.imagePath = r.imagePath; g.imageStatus = 'done'; g.imageCleared = false; g.imageStale = false;
    g._userImage = _visKey(r.imagePath);   // 「사람이 정한 그림」 — 기계 판정(검정·노이즈 정리)이 지우지 않게(_userAttached)
    log(`✓ G${groupNum} 그림 고침 → ${path.basename(r.imagePath)} (${((Date.now() - t0) / 1000).toFixed(1)}초)` + (g.videoPath ? ' · ⚠ 이 그룹의 영상은 옛 그림으로 만든 것입니다(다시 만들려면 🎬)' : ''));
    pushDtoUpdate();
    return P.toDTO(S.parsed);
  }, 'comfy');
});

// 🔊 영상 파일에 소리 트랙이 있나(미리보기 영상 소리 · v1.0.61) — 비동기 ffmpeg 한 번 · 경로+크기+시각으로 기억
const _hasAudMemo = new Map();
ipcMain.handle('media-has-audio', async (_e, p) => {
  const key = _visKey(p); if (!key) return false;
  if (_hasAudMemo.has(key)) return _hasAudMemo.get(key);
  let v = false; try { v = await require('./core/media-utils').hasAudioStream(p); } catch (_) { v = false; }
  if (_hasAudMemo.size > 2000) _hasAudMemo.clear();
  _hasAudMemo.set(key, v); return v;
});
// ✂ 비디오 시작점 변경 창의 필름 띠·소리 파형(v1.0.63 · core/video-strip · 읽기만 · 결과는 임시 폴더 캐시)
ipcMain.handle('video-strip', async (_e, args = {}) => {
  const f = args && args.file;
  if (!f || !fs.existsSync(f)) return { ok: false, error: '영상 파일을 찾을 수 없습니다' };
  try { return await require('./core/video-strip').makeStrip(f); } catch (e) { return { ok: false, error: e.message }; }
});
// 🎧 AI 목소리 클립의 「미리 듣기」(v1.0.63 · Vrew) — 아직 클립으로 넣지 않은 글을 그 대본 목소리로 임시 폴더에 합성한다.
//   같은 TTS 캐시를 쓰므로 「확인」 뒤 실제 클립 음성은 다시 합성하지 않고 캐시에서 나온다 · 대본·작업본은 바꾸지 않는다.
ipcMain.handle('clip-voice-preview', (_e, args = {}) => enqueueTtsJob('미리 듣기', async () => {
  const text = String(args.text || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: '글을 먼저 쓰세요' };
  if (text.length > 400) return { ok: false, error: '미리 듣기는 400자까지입니다' };
  { const _b = gpuBusyReason(); if (_b) return { ok: false, error: `${_b} 중에는 미리 들을 수 없습니다` }; }
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const preset = scriptVoicePreset(resolvePreset(args.presetName || null), c.pr);
  if (!preset) return { ok: false, error: '프리셋을 찾을 수 없습니다' };
  const { mgr, ok } = await P.makeTtsManager(log, preset);
  if (!ok) return { ok: false, error: `TTS 엔진 '${TtsEngines.resolveEngine(preset)}' 미가동 (서버 또는 API 키 확인)` };
  const sp = (args.speed && Number(args.speed) > 0) ? Number(args.speed) : 1.0;
  const fake = { id: '__clip_preview', num: 'preview_' + Date.now().toString(36), text, speaker: args.speaker || null, isIntro: false };
  const dir = path.join(os.tmpdir(), 'priming-voice-preview');
  resetWorkAbort();
  try { await P.fillTtsList([fake], preset, mgr, dir, log, () => S.abort, sp, '미리 듣기', null, false); }
  finally { try { await mgr.stop(); } catch {} }
  if (!fake.ttsAudioPath || !fs.existsSync(fake.ttsAudioPath)) return { ok: false, error: '음성을 만들지 못했습니다' };
  return { ok: true, path: fake.ttsAudioPath, dur: fake.ttsDurationSec || null };
}));
// ⬆ 그룹 하나 업스케일(v1.0.61 · 로이 2026-11-18 · ② 그룹 메뉴 「⬆ 업스케일」) — 영상이 있으면 영상(core/upscaler.upscaleVideo · 소리 그대로),
//   없으면 그림(upscaleImage · Real-ESRGAN 2배). 새 파일(영상 `NN_1080.mp4` · 그림 `NN_up.png`)로 쓰고 경로만 바꾼다 — ⛔ 원본을 지우지 않는다(Ctrl+Z = 원본으로).
//   이미 목표 해상도(캔버스) 이상이면 하지 않고 알린다 · 레인 'upscale'(자동 업스케일과 겹치지 않게).
ipcMain.handle('upscale-group', (_e, args = {}) => {
  const { shortsNum, groupNum } = args;
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const pr0 = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr0) throw new Error('대본을 찾지 못했습니다.');
  const outRoot0 = S.outRoot;
  return _runOnLanes(['upscale'], `G${groupNum} 업스케일`, () => withAwake('업스케일', async () => {
    const pr = pr0, g = pr.groups.find((x) => x.num === groupNum);
    if (!g) return P.toDTO(S.parsed);
    const MU = require('./core/media-utils'), Up = require('./core/upscaler');
    const [W, H] = (pr.aspect === '1:1') ? [1080, 1080] : (pr.aspect === '9:16') ? [1080, 1920] : [1920, 1080];
    const mediaDir = shortsDirs(outRoot0, shortsNum).media;
    resetWorkAbort();
    const t0 = Date.now();
    if (g.videoPath && fs.existsSync(g.videoPath)) {
      const info = await MU.getMediaInfo(g.videoPath).catch(() => null);
      if (!info || !info.width) throw new Error('영상 해상도를 읽지 못했습니다.');
      if (info.width >= W && info.height >= H) { log(`⬆ G${groupNum} 영상은 이미 ${info.width}x${info.height} — 업스케일할 필요가 없습니다(목표 ${W}x${H})`); return P.toDTO(S.parsed); }
      const want = g.videoPath.replace(/(_1080)?\.mp4$/i, '') + '_1080.mp4';
      const out = P.claimPath(want, null, ['.mp4']);
      const UP = require('./core/upscale-config').load();
      const method = UP.mode === 'fast' ? 'fast' : 'ai';
      log(`⬆ ${prLabel(pr)} G${groupNum} 영상 업스케일 ${info.width}x${info.height} → ${W}x${H} (${method === 'fast' ? '빠름·ffmpeg' : 'AI·Real-ESRGAN'})…`);
      const prev = g.videoStatus; g.videoStatus = 'upscaling'; pushDtoUpdate();
      let r = null;
      try { r = await Up.upscaleVideo(g.videoPath, out, { width: W, height: H, method, logger: log, abortSignal: () => S.abort }); }
      finally { g.videoStatus = prev || 'done'; }
      if (!r || !r.ok) { try { fs.rmSync(out, { force: true }); } catch {} pushDtoUpdate(); throw new Error(r && r.aborted ? '업스케일을 멈췄습니다' : '영상 업스케일 실패'); }
      const wasUser = _userAttached(g, 'video');
      undoPush('업스케일');
      g.videoPath = out; if (wasUser) g._userVideo = _visKey(out);
      log(`✓ G${groupNum} 영상 업스케일 → ${path.basename(out)} (${((Date.now() - t0) / 1000).toFixed(1)}초 · 원본은 그대로 — Ctrl+Z 로 되돌릴 수 있습니다)`);
    } else if (g.imagePath && fs.existsSync(g.imagePath)) {
      const dim = require('./vrew/vrew-builder').readImageSize(g.imagePath);
      if (!dim || !dim.w || !dim.h) throw new Error('그림 크기를 읽지 못했습니다.');
      if (dim.w >= W && dim.h >= H) { log(`⬆ G${groupNum} 그림은 이미 ${dim.w}x${dim.h} — 업스케일할 필요가 없습니다(목표 ${W}x${H})`); return P.toDTO(S.parsed); }
      const out = P.claimPath(path.join(mediaDir, String(g.num).padStart(2, '0') + '_up.png'), null, P.IMG_EXTS);
      log(`⬆ ${prLabel(pr)} G${groupNum} 그림 업스케일 ${dim.w}x${dim.h} → 2배(Real-ESRGAN)…`);
      const prev = g.imageStatus; g.imageStatus = 'generating'; pushDtoUpdate();
      let r = null;
      try { r = await Up.upscaleImage(g.imagePath, out, { scale: 2, logger: log, abortSignal: () => S.abort }); }
      finally { g.imageStatus = prev || 'done'; }
      if (!r || !r.ok) { pushDtoUpdate(); throw new Error('그림 업스케일 실패: ' + ((r && r.error) || '알 수 없는 오류')); }
      const wasUser = _userAttached(g, 'image');
      undoPush('업스케일');
      g.imagePath = out; g.imageCleared = false; g.imageStale = false; if (wasUser) g._userImage = _visKey(out);
      const d2 = require('./vrew/vrew-builder').readImageSize(out);
      log(`✓ G${groupNum} 그림 업스케일 → ${path.basename(out)}${d2 ? ` ${d2.w}x${d2.h}` : ''} (${((Date.now() - t0) / 1000).toFixed(1)}초 · 원본은 그대로 — Ctrl+Z 로 되돌릴 수 있습니다)`);
    } else throw new Error('이 그룹에는 업스케일할 그림·영상이 없습니다.');
    storeActive(); pushDtoUpdate();
    return P.toDTO(S.parsed);
  }));
});

// ── 이미지 프롬프트 내보내기/가져오기/API (prompt-io) ──────────────
const PromptIO = require('./core/prompt-io');

// 내보내기 — 그룹별 대본 요청서 텍스트 생성(렌더러가 클립보드 복사)
ipcMain.handle('export-prompts', (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { styleName = '' } = args;
  const text = PromptIO.buildPromptRequestText(S.parsed.projects, { styleName });
  log('📤 이미지 프롬프트 요청서 생성 — 웹 LLM(claude.ai 등)에 붙여넣으세요');
  return text;
});

// 가져오기 — 웹 LLM 답변 텍스트 파싱 → 그룹 프롬프트 매핑
ipcMain.handle('import-prompts', (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const text = String((args && args.text) || '');
  if (!text.trim()) { log('가져올 텍스트가 비어 있습니다'); return P.toDTO(S.parsed); }
  const r = PromptIO.applyPromptsToProjects(S.parsed.projects, text);
  if (r.groups > 0) {
    log(`📥 가져오기 적용 — ${r.groups}개 그룹 (🖼 이미지 ${r.img} · 🎬 영상 ${r.vid})`);
    if (r.sanitized.length) { log(`🛡 안전 치환 ${r.sanitized.length}건:`); r.sanitized.slice(0, 30).forEach((l) => log('   ' + l)); }
  } else {
    log('⚠ 인식된 프롬프트가 없습니다 — 답변에 `## [편-그룹]` 헤더(예: `## [1-2]`)가 그대로 있는지 확인하세요');
  }
  return P.toDTO(S.parsed);
});

// API 자동작성 — 등록된 LLM 키로 한 번에 프롬프트 작성 → 매핑
// 분할/재구성 후 미디어 파일명을 그룹 새 num 에 맞춤(겹침 방지: 높은 num 부터). g.imagePath/videoPath 갱신.
// ── ↶ 되돌리기 / ↷ 다시 하기 (Ctrl+Z · Ctrl+Y — 로이 2026-09-25) ─────────────────────────────
//   바꾸기 **직전** 상태를 통째로 기억한다: 그룹·문장(서식·챕터 표식 포함) + (문장 편집이면) 대본(.md) 글 + media-N 파일의 「신원」.
//   🔑 그림 파일은 복사하지 않는다 — 번호 정리(renumberMediaFiles)가 이름을 바꿔 놓으므로 **크기+수정시각**으로 파일을 찾아
//      제 이름으로 되돌린다(rename 은 둘 다 그대로 남긴다). 지워질 파일은 지우지 않고 휴지통(<출력>/.priming-undo)으로 옮겨 둔다.
//   ⚠ 대본이 바뀌면(다른 대본 선택 · 밖에서 고쳐 다시 읽음 · 새로 열기) 기억을 비운다 — 다른 대본에 옛 상태를 덮으면 안 된다.
const UNDO = { key: null, parsed: null, outRoot: null, undo: [], redo: [], MAX: 40, seq: 0 };
function _undoTrashDir(outRoot) { const r = outRoot || S.outRoot; return r ? path.join(r, '.priming-undo') : null; }
// 🔴 휴지통은 되돌리기 기억이 비워져도 **7일 동안 남긴다**(2026-09-29 v0.5.85). 옛 코드는 앱을 끄거나 대본을 바꿀 때
//   통째로 지워서, 번호 정리 버그로 휴지통에 간 그림이 앱을 끄는 순간 영영 사라졌다. 파일 이름 앞 숫자 = 치운 시각(ms).
const UNDO_TRASH_KEEP_MS = 7 * 24 * 3600 * 1000;
function _undoPruneTrash(tr, now = Date.now()) {
  let names = []; try { names = fs.readdirSync(tr); } catch { return 0; }
  let n = 0;
  for (const nm of names) {
    const t = Number((/^(\d{12,})_/.exec(nm) || [])[1]);
    if (!(t > 0) || now - t < UNDO_TRASH_KEEP_MS) continue;
    try { fs.rmSync(path.join(tr, nm), { force: true }); n++; } catch {}
  }
  return n;
}
function _undoReset() {
  const tr = UNDO.outRoot ? _undoTrashDir(UNDO.outRoot) : null;
  if (tr) _undoPruneTrash(tr);
  UNDO.undo = []; UNDO.redo = []; UNDO.key = S.scriptPath || null; UNDO.parsed = S.parsed || null; UNDO.outRoot = S.outRoot || null;
}
function _undoCheck() { if (UNDO.key !== (S.scriptPath || null) || UNDO.parsed !== S.parsed || UNDO.outRoot !== (S.outRoot || null)) _undoReset(); }
function _fileId(f) { try { const st = fs.statSync(f); return st.isFile() ? st.size + '|' + Math.round(st.mtimeMs) : null; } catch { return null; } }
function _cloneObj(o) {
  let c; try { c = structuredClone(o); } catch { c = JSON.parse(JSON.stringify(o)); }
  Object.setPrototypeOf(c, Object.getPrototypeOf(o));
  return c;
}
/** 지우는 대신 휴지통으로(되돌리기가 되살릴 수 있게). 옮기지 못하면 지운다(예전 동작). */
function _toTrash(f) {
  const tr = _undoTrashDir();
  try {
    if (tr) { fs.mkdirSync(tr, { recursive: true }); fs.renameSync(f, path.join(tr, Date.now() + '_' + (++UNDO.seq) + '_' + path.basename(f))); return; }
  } catch {}
  try { fs.rmSync(f, { force: true }); } catch {}
}
function _captureState(label, opts = {}) {
  const st = { label, at: Date.now(), projects: [], media: [] };
  for (const pr of S.parsed.projects) {
    // 편 단위 설정도 함께(AI 고지 범위 등) — 안 담으면 그 변경은 되돌려지지 않는다
    st.projects.push({ shortsNum: pr.shortsNum, groups: pr.groups.map(_cloneObj), sentences: pr.sentences.map(_cloneObj), aiNoticeRange: pr.aiNoticeRange ? { ...pr.aiNoticeRange } : null, overlays: (pr.overlays || []).map((o) => require('./core/overlay-layers').cloneOv(o)), logoSide: pr.logoSide || null, logoPos: pr.logoPos ? { ...pr.logoPos } : null, logoOver: pr.logoOver ? { ...pr.logoOver } : null, capAll: pr.capAll ? { ...pr.capAll } : null, dualSub: pr.dualSub ? { ...pr.dualSub } : null });
    const mdir = shortsDirs(S.outRoot, pr.shortsNum).media;
    for (const g of pr.groups) for (const k of ['imagePath', 'videoPath']) {
      const f = g[k]; if (!f || !_inDir(f, mdir)) continue;
      const id = _fileId(f); if (id) st.media.push({ f, id, dir: mdir });
    }
  }
  if (opts.md && S.scriptPath) { try { st.md = fs.readFileSync(S.scriptPath, 'utf8'); } catch {} }
  // 🏷 채널 AI 고지(① 칸에서 고친 문구·서식·자리 · v0.6.94) — 채널 설정이라 대본 상태 밖에 있다 → 그 채널 값만 함께 기억
  if (opts.preset) { try { const p = P.getPreset(opts.preset); st.preset = { name: opts.preset, aiNotice: p && p.aiNotice ? JSON.parse(JSON.stringify(p.aiNotice)) : null }; } catch (_) {} }
  return st;
}
/** 파일을 신원(크기+수정시각)으로 찾아 기억한 이름으로 되돌린다. 두 단계(임시 이름 → 제 이름)라 서로 자리를 바꾼 파일도 안 덮인다. */
function _restoreMedia(list) {
  const need = list.filter((m) => _fileId(m.f) !== m.id);
  if (!need.length) return 0;
  const pool = new Map();
  const dirs = new Set(list.map((m) => m.dir)); const tr = _undoTrashDir(); if (tr) dirs.add(tr);
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch {}
    for (const n of names) { const f = path.join(d, n); const id = _fileId(f); if (!id) continue; if (!pool.has(id)) pool.set(id, []); pool.get(id).push(f); }
  }
  const moves = [];
  for (const m of need) {
    const src = (pool.get(m.id) || []).find((x) => !moves.some((mv) => mv.src === x) && _fileId(x) === m.id && !list.some((o) => o !== m && o.f === x && o.id === m.id));
    if (!src) continue;
    const tmp = src + '.undo-' + (++UNDO.seq);
    try { fs.renameSync(src, tmp); moves.push({ src, tmp, dst: m.f }); } catch {}
  }
  for (const mv of moves) {
    if (fs.existsSync(mv.dst)) _toTrash(mv.dst);
    try { fs.renameSync(mv.tmp, mv.dst); } catch { try { fs.renameSync(mv.tmp, mv.src); } catch {} }
  }
  return moves.length;
}
function _restoreState(st) {
  if (st.preset && st.preset.name) {   // 🏷 채널 AI 고지 되돌리기
    try { const store = require('./tts/preset-store'); const p = store.loadAll().find((x) => x.name === st.preset.name); if (p) store.update(p.id, { aiNotice: st.preset.aiNotice || {} }); } catch (e) { log('⚠ AI 고지 되돌리기 실패: ' + e.message); }
  }
  for (const sp of st.projects) {
    const pr = S.parsed.projects.find((x) => x.shortsNum === sp.shortsNum);
    if (!pr) continue;
    pr.groups = sp.groups.map(_cloneObj);
    pr.sentences = sp.sentences.map(_cloneObj);
    pr.aiNoticeRange = sp.aiNoticeRange ? { ...sp.aiNoticeRange } : undefined;
    pr.overlays = (sp.overlays || []).map((o) => require('./core/overlay-layers').cloneOv(o));
    pr.logoSide = sp.logoSide || undefined;
    if (sp.logoPos) pr.logoPos = { ...sp.logoPos }; else delete pr.logoPos;
    if (sp.logoOver) pr.logoOver = { ...sp.logoOver }; else delete pr.logoOver;
    if (sp.capAll) pr.capAll = { ...sp.capAll }; else delete pr.capAll;
    if (sp.dualSub) pr.dualSub = { ...sp.dualSub }; else delete pr.dualSub;
  }
  if (st.md != null && S.scriptPath) {
    try {
      writeScriptAtomic(S.scriptPath, st.md);
      const nh = scriptHash(S.scriptPath);   // 🔑 밖에서 고친 것으로 보고 다시 읽지 않게
      try { Object.defineProperty(S.parsed, '_srcHash', { value: nh, enumerable: false, writable: true }); } catch { S.parsed._srcHash = nh; }
    } catch (e) { log('⚠ 되돌리기 — 대본(.md)을 쓰지 못했습니다: ' + e.message); }
  }
  return _restoreMedia(st.media);
}
/** 바꾸기 직전에 부른다. 같은 종류가 0.8초 안에 이어지면(색 고르기를 끌 때 등) 한 번으로 친다. */
function undoPush(label, opts = {}) {
  if (UNDO.batch) return null;   // 🧩 묶음 안(add-media-clip) — 맨 앞에서 한 번만 기억한다(Ctrl+Z 한 번에 통째로)
  if (!S.parsed || S.parsed.kind === 'book') return null;
  _undoCheck();
  const last = UNDO.undo[UNDO.undo.length - 1];
  if (opts.coalesce && last && last.label === label && Date.now() - last.at < 800 && !opts.md) { last.at = Date.now(); return null; }
  const st = _captureState(label, opts);
  UNDO.undo.push(st);
  if (UNDO.undo.length > UNDO.MAX) UNDO.undo.shift();
  UNDO.redo = [];
  return st;
}
/** 바꾸지 않고 끝났으면 방금 넣은 기억을 뺀다 */
function undoDrop(st) { if (st && UNDO.undo[UNDO.undo.length - 1] === st) UNDO.undo.pop(); }
ipcMain.handle('undo', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '되돌릴 것이 없습니다' };
  _undoCheck();
  const redo = !!args.redo;
  const from = redo ? UNDO.redo : UNDO.undo, to = redo ? UNDO.undo : UNDO.redo;
  const st = from.pop();
  if (!st) return { ok: false, error: redo ? '다시 할 것이 없습니다' : '되돌릴 것이 없습니다' };
  to.push(_captureState(st.label, { md: st.md != null, preset: st.preset ? st.preset.name : null }));
  const moved = _restoreState(st);
  storeActive(); dtoByReply(); if (st.md != null) syncSnapshotNow();   // 💾 .md 를 되돌렸으면 작업본도 같은 순간에
  log((redo ? '↷ 다시 하기' : '↶ 되돌리기') + ' — ' + st.label + (st.md != null ? ' · 대본(.md)도 되돌렸습니다' : '') + (moved ? ' · 그림 파일 ' + moved + '개 제자리로' : ''));
  return { ok: true, label: st.label, dto: P.toDTO(S.parsed), undoLeft: UNDO.undo.length, redoLeft: UNDO.redo.length,
    ...(st.preset ? { aiNotice: { name: st.preset.name, value: st.preset.aiNotice || {} } } : {}) };   // 🏷 화면이 ① 칸 고지를 바로 바꾸게
});
app.on('before-quit', () => { try { _undoReset(); } catch {} });

// 🔴 두 단계로 옮긴다: ① 옮길 파일을 전부 임시 이름으로 비켜 두고 ② 제 번호로. (2026-09-29 v0.5.85)
//   옛 코드는 「높은 번호부터」 한 번에 옮겼다 — 분할(번호가 늘어남)엔 맞지만 합치기(번호가 줄어듦)에선
//   G10→09.png 가 **아직 안 옮긴 G9 의 09.png** 를 「덮이는 파일」로 보고 휴지통에 넣었고, 이것이 사슬로 이어져
//   합친 자리 뒤 그룹의 그림이 전부 사라졌다(아내 PC 사고). 휴지통으로 가는 것은 **어느 그룹도 가리키지 않는** 파일뿐이다.
function renumberMediaFiles(project, mediaDir) {
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const moves = [];   // { refs:[{g,key}], src, want, tmp }
  for (const g of project.groups) {
    for (const key of ['imagePath', 'videoPath']) {
      const p = g[key];
      if (!p || !fs.existsSync(p)) continue;
      if (!_inDir(p, mediaDir)) continue; // media-N 안의 파일만(외부 첨부는 그대로)
      const want = path.join(mediaDir, `${String(g.num).padStart(2, '0')}${path.extname(p)}`);
      if (same(p, want)) continue;
      const dup = moves.find((m) => same(m.src, p));   // 두 그룹이 한 파일을 가리키면 한 번만 옮긴다
      if (dup) { dup.refs.push({ g, key }); continue; }
      moves.push({ refs: [{ g, key }], src: p, want, tmp: null });
    }
  }
  if (!moves.length) return;
  // ① 비켜 두기
  for (const m of moves) {
    const tmp = m.src + '.renum-' + (++UNDO.seq);
    try { fs.renameSync(m.src, tmp); m.tmp = tmp; } catch {}
  }
  // ② 제 번호로 — 자리에 남은 파일이 **다른 그룹이 가리키는 것**이면 절대 치우지 않는다(그땐 옮기기를 포기)
  const placed = [];   // 이번에 제자리에 놓은 파일
  const refd = (f) => placed.some((x) => same(x, f))
    || project.groups.some((g) => ['imagePath', 'videoPath'].some((k) => g[k] && same(g[k], f) && !moves.some((m) => m.tmp && same(m.src, f))));
  for (const m of moves) {
    if (!m.tmp) continue;
    let dst = m.want;
    if (fs.existsSync(dst)) {
      if (refd(dst)) dst = fs.existsSync(m.src) ? m.tmp : m.src;   // 남의 그림 — 원래 이름으로(그것도 차 있으면 임시 이름 그대로)
      else _toTrash(dst);           // 아무도 안 쓰는 옛 파일만 휴지통으로(↶ 되돌리기)
    }
    if (dst !== m.tmp) {
      try { fs.renameSync(m.tmp, dst); }
      catch { try { fs.renameSync(m.tmp, m.src); dst = m.src; } catch { dst = m.tmp; } }
    }
    placed.push(dst);
    for (const r of m.refs) r.g[r.key] = dst;
  }
}

// ── ✏ 문장 인라인 편집 (화면에서 바로 고치기) ────────────────────────────────
//   옛 「✏ 대본 수정」(전문 textarea)은 적용할 때마다 **재파싱이라 TTS·이미지가 통째로 초기화**됐다.
//   여기서는 정반대로 간다:
//     ① .md 는 **그 문장이 차지한 문자 범위만** 바꾼다(core/script-edit 의 마스킹+전방커서 매칭)
//     ② 파싱본은 **재파싱하지 않고 제자리에서** 고친다 → 그룹 분할(✂)·다른 그룹 자산은 그대로 산다
//     ③ 고친 그룹의 TTS·이미지 프롬프트/참조만 무효화한다 → 현재 대본으로 다시 만들 수 있다
//   🔑 ①과 ②가 어긋나면(=.md 와 화면이 다른 대본이 되면) 다음에 열 때 조용히 틀린다. 그래서
//      **고친 .md 를 실제로 다시 파싱해 문장 시퀀스가 기대와 같은지 확인한 뒤에만** 파일을 쓴다(아래 검증 재파싱).
// 🔗 문장 합치기·나누기의 음성(2026-09-29 로이 기준 · v0.5.87 → v0.5.88 일반화) — 「빈 음성이 생기지 않게」.
//   옛 문장들 → 새 문장들이 **글자가 그대로인 재구성**(합치기 · 나누기 · 클립 하나 끌어올리기)이면, 옛 음성을 새 문장 경계에서
//   자르고(쉼에 가장 가까운 곳 — 경계가 옛 문장 경계와 같으면 자르지 않는다) 새 문장마다 순서대로 이어 붙인다.
//   비교는 공백·따옴표·**문장 끝 부호(.!?。)** 를 뺀 글자 — 합칠 때 가운데 마침표를 빼고 나눌 때 넣기 때문이다
//   (v0.5.87 은 마침표까지 비교해서 실제로는 한 번도 잇지 못했다 — 로그 12:23~12:27 「음성은 다시 만들어야」).
//   글자를 고친 경우는 소리가 달라져야 하므로 비운다(🎤 로 다시). 옛 음성 파일은 지우지 않는다(↶ 되돌리기).
function _looseSig(t) { return require('./core/script-edit').sigOf(t).replace(/[.!?。]/g, ''); }
async function _spliceSentenceAudio(old, made, logf) {
  const has = (x) => !!(x && x.ttsAudioPath && fs.existsSync(x.ttsAudioPath));
  if (!old.length || !made.length || made.every(has)) return null;
  const os_ = old.map((o) => _looseSig(o.text)), ms = made.map((m) => _looseSig(m.text));
  if (os_.join('') !== ms.join('')) return null;
  const any = old.find(has); if (!any) return null;
  const dir = path.dirname(any.ttsAudioPath);
  const AS = require('./core/audio-splice');
  const oc = [0]; os_.forEach((x) => oc.push(oc[oc.length - 1] + x.length));
  const mc = [0]; ms.forEach((x) => mc.push(mc[mc.length - 1] + x.length));
  const temps = [];
  let done = 0;
  try {
    // ① 옛 문장마다 — 새 경계가 그 안에 떨어지면 거기서 자른다
    const segs = [];   // { a, b, file, whole, dur }
    for (let j = 0; j < old.length; j++) {
      const inner = mc.filter((v) => v > oc[j] && v < oc[j + 1]);
      if (!inner.length) { segs.push({ a: oc[j], b: oc[j + 1], file: has(old[j]) ? old[j].ttsAudioPath : null, whole: true, dur: old[j].ttsDurationSec }); continue; }
      const pts = [oc[j], ...inner, oc[j + 1]];
      if (!has(old[j])) { for (let q = 0; q + 1 < pts.length; q++) segs.push({ a: pts[q], b: pts[q + 1], file: null }); continue; }
      const outs = pts.slice(1).map(() => { const t = path.join(dir, '_piece_' + Date.now().toString(36) + '_' + (++UNDO.seq) + '.wav'); temps.push(t); return t; });
      const r = await AS.splitAudioWeights(old[j].ttsAudioPath, pts.slice(1).map((v, q) => Math.max(1, v - pts[q])), outs);
      r.forEach((x, q) => segs.push({ a: pts[q], b: pts[q + 1], file: x.path, whole: false, dur: x.durationSec }));
    }
    // ② 새 문장마다 — 덮는 조각들을 순서대로
    for (let k = 0; k < made.length; k++) {
      if (has(made[k])) continue;
      const parts = segs.filter((g) => g.a >= mc[k] && g.b <= mc[k + 1] && g.b > g.a);
      if (!parts.length || parts.some((g) => !g.file)) continue;
      if (parts.length === 1 && parts[0].whole) { Object.assign(made[k], { ttsAudioPath: parts[0].file, ttsDurationSec: parts[0].dur, ttsStatus: 'done' }); done++; continue; }
      const out = P.claimPath(path.join(dir, made[k].num + '.wav'), null, ['.wav', '.mp3']);
      const r = await AS.concatAudio(parts.map((g) => g.file), out);
      Object.assign(made[k], { ttsAudioPath: out, ttsDurationSec: r.durationSec, ttsStatus: 'done' });
      done++;
    }
  } catch (e) { if (logf) logf('⚠ 음성을 잇거나 나누지 못했습니다: ' + e.message + ' — 🎤 로 다시 만들어 주세요'); }
  finally { for (const t of temps) { try { fs.rmSync(t, { force: true }); } catch {} } }
  if (!done) return null;
  return old.length > made.length ? 'merge' : old.length < made.length ? 'split' : 'move';
}
// 🧩 사람이 정한 줄 나눔(args.breaks = 새 문장마다 줄 시작 위치 배열) — 클립 하나를 끌어올린 뒤 줄이 흘러내리지 않게 굳힌다
function _applyBreaks(made, breaks) {
  if (!Array.isArray(breaks) || breaks.length !== made.length) return;
  const CS = require('./core/caption-splitter');
  made.forEach((m, i) => { if (Array.isArray(breaks[i])) { const nb = CS.normBreaks(m.text, [...breaks[i], String(m.text).length]); m.capBreaks = nb || undefined; } });   // 끝 표식 = 굳힘
}
async function _editSentences(args = {}) {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  if (S.parsed.kind === 'book') throw new Error('출판 원고는 이 방식으로 고칠 수 없습니다.');
  if (!S.scriptPath || !fs.existsSync(S.scriptPath)) throw new Error('대본 파일(.md)을 찾을 수 없습니다.');
  const SE = require('./core/script-edit');
  const { Sentence, hashId, finalizeGroupIds } = require('./core/project-model');
  const { shortsNum, groupNum, sentIdx, count = 1, text = '' } = args;

  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const g = pr.groups.find((x) => x.num === groupNum);
  if (!g) throw new Error('그룹을 찾을 수 없습니다.');
  const gs = pr.getSentencesOfGroup(g);
  const n = Math.max(1, Number(count) || 1);
  const si = Number(sentIdx);
  if (!(si >= 0) || si + n > gs.length) throw new Error('문장 번호가 범위를 벗어납니다.');
  // ⚠ 그룹의 문장을 전부 지우면 빈 그룹이 남아 이미지·타임라인이 갈 곳을 잃는다 → 거부.
  if (!String(text).trim() && n >= gs.length) {
    return { ok: false, error: '그룹의 마지막 문장은 지울 수 없습니다. 그룹째 지우려면 대본(.md)에서 그 부분을 지우세요.' };
  }
  const from = pr.sentences.indexOf(gs[si]);
  if (from < 0) throw new Error('문장을 찾을 수 없습니다.');
  // 🔁 호출자가 「바꾸려는 문장」을 함께 보냈으면 지금 대본과 대조한다 — 그 사이 대본이 밖에서 바뀌어 다시 읽혔다면
  //   번호가 같아도 다른 문장일 수 있다(엉뚱한 문장을 덮어쓰는 것보다 거부가 낫다).
  if (Array.isArray(args.expect)) {
    const SEx = require('./core/script-edit');
    const now = gs.slice(si, si + n).map((s) => s.text);
    if (now.length !== args.expect.length || now.some((t, k) => SEx.sigOf(t) !== SEx.sigOf(args.expect[k]))) {
      return { ok: false, stale: true, error: '그 사이 대본이 바뀌었습니다(밖에서 고쳐져 다시 읽혔습니다) — 화면을 새로 그렸으니 다시 고쳐 주세요.' };
    }
  }

  try { ensureRoyMarks(S.parsed); } catch (_) {}   // 🟥·🟨 표시를 지금 대본 기준으로(고친 문장이 어느 표시에 드는지 아래에서 본다)
  const raw = fs.readFileSync(S.scriptPath, 'utf8');
  const texts = pr.sentences.map((s) => s.text);
  // 🎭 편집칸에 `[이름] 대사` 로 썼으면 화자를 바꾼다 — 화자는 대본 줄 맨 앞 `[이름] ` 으로만 정해지므로 그 문장을 자기 줄로 만든다
  //   (안 하면 `[이름]` 이 자막 글자로만 남는다). 지금 화자와 같으면 접두만 뗀다. 한 문장 고치기에서만.
  //   화자 떼기 = `[내레이션] 대사` 로 쓰거나(args.clearSpeaker — 대본 보기 화자 칩의 ✕) → 그 문장을 화자 없는 줄로.
  let spkNew = null, spkChange = false, editText = text;
  if (n === 1) {
    const sp = SE.splitSpeakerPrefix(text);
    const cur = gs[si].speaker || null;
    if (sp) editText = sp.body;
    const want = args.clearSpeaker ? null : (sp ? sp.name : cur);
    if (want !== cur) { spkChange = true; spkNew = want; }
  }
  const plan = SE.planEdit({ raw, texts, from, count: n, newText: editText });
  if (!plan.ok) return { ok: false, error: plan.error };
  if (spkChange) plan.raw = SE.withSpeakerLine(raw, plan.span, SE.normalizeEditText(editText), spkNew);

  // 🔑 검증 재파싱 — 고친 .md 가 **정말 우리가 의도한 문장들**을 만들어 내는지 확인한다.
  //   이게 없으면 매칭이 한 글자만 어긋나도 .md 와 화면이 갈린 채 조용히 진행된다.
  const expect = SE.expectedTexts(texts, from, n, plan.newTexts);
  let after = null;
  try { after = P.parseScriptText(plan.raw, currentMode(), presetThresholds(S.preset)).projects[0]; } catch (e) {
    return { ok: false, error: '고친 대본을 다시 읽지 못했습니다: ' + e.message };
  }
  if (!after || !SE.sameSequence(expect, after.sentences.map((s) => s.text))) {
    return { ok: false, error: '고친 내용이 대본에서 다른 문장으로 나뉩니다 — 안전을 위해 취소했습니다.\n(따옴표·특수기호·줄바꿈을 빼고 다시 시도해 보세요.)' };
  }
  if (spkChange) {   // 🎭 화자 검증 — 고친 자리는 새 화자, 나머지 문장의 화자는 그대로여야 한다
    const want = pr.sentences.map((s) => s.speaker || null);
    want.splice(from, n, ...plan.newTexts.map(() => spkNew));   // spkNew=null 이면 화자 없음
    if (want.length !== after.sentences.length || want.some((w, i) => w !== (after.sentences[i].speaker || null))) {
      return { ok: false, error: '화자를 바꾸면 이 줄의 다른 문장 화자가 달라집니다 — 안전을 위해 취소했습니다.\n대본(.md)에서 직접 [이름] 을 붙이세요.' };
    }
  }

  // ── 여기서부터 실제 반영 ── (.md 먼저, 그다음 파싱본 — .md 쓰기가 실패하면 화면도 안 바꾼다)
  const _u = undoPush('문장 고치기', { md: true });
  if (_u && args._wordCut) _u.label = '단어 지우기';   // 🗑 단어 지우기는 이름을 따로(Ctrl+Z 안내) — 위 호출 모양은 test:gmerge 가 소스로 찾는다
  try { writeScriptAtomic(S.scriptPath, plan.raw); }
  catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }

  const old = gs.slice(si, si + n);
  const _royTouched = new Set(old.map((o) => pr._roy && pr._roy.bySid[o.id]).filter(Boolean).map((x) => x.mid));   // 🟥·🟨 고친 표시
  // 🎨 줄별·글자별 자막 서식을 새 글로 옮긴다 — 오타 하나를 고쳤다고 서식이 사라지면 안 된다(나누기·합치기도 글자 위치로 따라간다)
  const _spansMoved = old.some((o) => o.capSpans && o.capSpans.length)
    ? require('./core/caption-format').remapSpansMulti(old.map((o) => o.text), old.map((o) => o.capSpans || []), plan.newTexts)
    : null;
  const used = new Set(pr.sentences.map((s) => s.id));
  const made = plan.newTexts.map((t, ti) => {
    let id = hashId('s', t), k = 1;
    while (used.has(id)) id = `${hashId('s', t)}_${++k}`;   // 같은 문장이 여러 번 나와도 id 충돌 없게
    used.add(id);
    const s = new Sentence({ id, num: 0, text: t });
    s.isIntro = !!old[0].isIntro;
    // 합친 그룹의 챕터 표식은 그 자리의 첫 문장을 따라간다(나누거나 고쳐도 챕터가 안 사라지게)
    if (ti === 0 && old[0].chapterMark) s.chapterMark = old[0].chapterMark;
    // 화자는 같은 자리의 옛 문장을 따른다(나누면 조각 모두 · 합치면 첫 문장). .md 의 [이름] 접두는 그대로 남아 있다.
    const _spk = spkChange ? spkNew : (old[Math.min(ti, old.length - 1)].speaker || old[0].speaker);
    if (_spk) s.speaker = _spk;
    if (_spansMoved && _spansMoved[ti] && _spansMoved[ti].length) s.capSpans = _spansMoved[ti];
    // ✂ 사람이 정한 줄 나눔 — 한 문장을 고쳐 한 문장이 되면 새 글 위치로 옮긴다(나누거나 합치면 풀린다 = 자동 줄바꿈)
    if (old.length === 1 && plan.newTexts.length === 1 && old[0].capBreaks) { const nb = require('./core/caption-splitter').remapBreaks(old[0].text, t, old[0].capBreaks); if (nb) s.capBreaks = nb; }
    // 텍스트가 그대로인 조각은 음성을 물려받는다(분할해도 안 바뀐 쪽은 다시 만들 필요가 없다).
    const keep = old.find((o) => SE.sigOf(o.text) === SE.sigOf(t));
    if (keep && !spkChange && keep.ttsAudioPath && fs.existsSync(keep.ttsAudioPath)) {   // 화자가 바뀌면 옛 목소리 음성은 쓰지 않는다
      s.ttsAudioPath = keep.ttsAudioPath; s.ttsDurationSec = keep.ttsDurationSec; s.ttsStatus = 'done';
      // ⏩✂ 사본 체인도 함께 — 물려받은 음성이 배속·쉼 줄인 사본이면 그 기록이 있어야 배속이 두 번 걸리지 않는다
      if (keep.quiet && keep.quiet.out === keep.ttsAudioPath) s.quiet = { ...keep.quiet };
      if (keep.clipSpeed) s.clipSpeed = keep.clipSpeed;
      if (keep.quietOver) s.quietOver = keep.quietOver;
      if (keep.marker) s.marker = true;   // ⚑ 글이 같은 문장은 마커도 따라온다
      if (keep.vol != null) s.vol = keep.vol;   // 🔉 볼륨도
      if (keep.denoise > 0) s.denoise = keep.denoise;   // 🔇 노이즈 줄이기도(글이 같으면 소리도 같다)
      if (keep.keepSil) { s.keepSil = true; if (keep.pauseIn) s.pauseIn = keep.pauseIn; }   // 🕳 정지·빈 워드(글이 같으면 소리도 같다)
      if (keep.padAfter > 0) s.padAfter = keep.padAfter;   // 🕳 빈 클립도(글이 같으면)
      if (keep.voiceOwn) s.voiceOwn = true;   // 🎙 덮어쓴 음성도(글이 같으면 음성도 따라온다)
    } else if (old.length === 1 && plan.newTexts.length === 1 && old[0].clipSpeed) s.clipSpeed = old[0].clipSpeed;   // ⏩ 한 문장을 고쳐 한 문장 = 배속 유지(음성은 새로 만든 뒤 다시 건다)
    if (s.vol == null && old.length === 1 && plan.newTexts.length === 1 && old[0].vol != null) s.vol = old[0].vol;   // 🔉 한 문장을 고쳐 한 문장 = 볼륨 유지
    if (!s.marker && old.length === 1 && plan.newTexts.length === 1 && old[0].marker) s.marker = true;   // ⚑ 한 문장을 고쳐 한 문장 = 마커 유지(Vrew 처럼 글을 고쳐도 표식은 남는다)
    // 🗑 단어 지우기(#11) — 소리를 들어낸 새 음성 파일이 이 문장의 음성이다. 배속·쉼 줄이기는 이미 그 소리에 구워져 있으므로 기록을 비워 두 번 걸리지 않게(wt 는 다시 맞춘다)
    if (args._wordCut && plan.newTexts.length === 1) { s.ttsAudioPath = args._wordCut.path; s.ttsDurationSec = args._wordCut.dur; s.ttsStatus = 'done'; delete s.quiet; delete s.clipSpeed; delete s.quietOver; delete s.wt; }
    return s;
  });
  const gPos = g.sentenceIds.indexOf(old[0].id);
  // 🖼 이어 깐 그림의 범위 끝이 이 문장을 가리키면 새 문장으로 옮긴다(첫 → 첫 · 끝 → 끝)
  { const mp = new Map(); old.forEach((o, i) => mp.set(o.id, made[Math.min(i, made.length - 1)].id)); require('./core/visual-span').remapSpanIds(pr, mp); require('./core/overlay-layers').remapIds(pr, mp); }
  if (old.length === 1 && made.length === 1) { try { require('./core/clip-history').record(old[0], made[0], args.restoreIdx); } catch (e) { log('⚠ 클립 수정 이력 기록 실패: ' + e.message); } }   // 🕘 클립 수정 이력(한 문장 → 한 문장만 잇는다)
  pr.sentences.splice(from, n, ...made);
  if (after.readerParas) pr.readerParas = after.readerParas;   // 📄 고친 대본의 문단(대본 읽기 줄바꿈)
  g.sentenceIds.splice(gPos, n, ...made.map((s) => s.id));
  pr.sentences.forEach((s, i) => { s.num = i + 1; });   // 표시 번호 재부여 (음성은 경로로 물고 있어 안전)
  finalizeGroupIds(pr.groups, pr.sentences);            // sentence.groupId 재지정
  //   🎭 화자가 바뀐 문장은 건너뛴다 — 글자가 그대로라 「옮겨 붙이기(move)」로 옛 목소리 음성이 그대로 붙던 사고(v0.7.35 → 36)
  const _spl = spkChange ? null : await _spliceSentenceAudio(old, made, log);   // 🔗 합치기 = 음성 이어 붙이기 · 나누기 = 쉼에서 자르기
  _applyBreaks(made, args.breaks);                          // 🧩 클립 끌어올리기 — 나머지 줄 나눔 그대로

  // 🖼 **그룹 이미지·영상·프롬프트는 그대로 둔다**(로이 2026-09-25, v0.5.37).
  //   예전(2026-09-19)엔 문장을 고치면 그 그룹 이미지·프롬프트를 비웠는데, 오타 하나에도 그림을 다시 만들어야 했다.
  //   그림을 새로 만들지는 그룹의 🔄 로 사람이 정한다. ⚠ 앱 **밖에서** .md 를 고친 경우의 보호(overlaySnapshot 의
  //   문장 비교 → imageStale)는 그대로다 — 여기서는 새 대본 해시를 심으므로 그 길을 타지 않는다.

  // 🟥·🟨 표시된 문장을 고쳤다 — 🟥 는 자동 「확인」(표시 줄 고침) · 「Claude 원문 → 로이 수정」 한 줄을 은행에(core/roy-bank)
  let royBank = [];
  if (_royTouched.size && ED.has('royBank')) { try { royBank = _royAfterEdit(pr, _royTouched, { noBank: !!args.royNoBank }); } catch (e) { log('⚠ 경험은행 기록 실패: ' + e.message); } }

  // 🔑 **새 대본 해시를 심는다** — 안 하면 다음에 열 때 '대본 수정 감지 → 새로 파싱'이 되어
  //   사용자가 만든 그룹 분할(✂) 같은 구조가 초기화된다. 위 검증 재파싱으로 .md == 파싱본임을 확인했으므로 정당하다.
  _setSrcHash();

  storeActive(); dtoByReply(); syncSnapshotNow();   // 💾 .md 와 작업본을 같은 순간에
  const kind = !String(text).trim() ? '삭제' : (n > 1 ? `${n}문장 병합` : (made.length > 1 ? `${made.length}문장으로 나눔` : '수정'));
  const lost = made.filter((s) => !s.ttsAudioPath).length;
  log(`✏ ${prLabel(pr)} G${groupNum} 문장 ${si + 1} ${kind} — 대본(.md) 갱신`
    + (_spl === 'merge' ? ' · 음성은 두 문장 것을 이어 붙였습니다' : _spl === 'split' ? ' · 음성은 쉼에서 나눠 각 문장에 붙였습니다' : _spl === 'move' ? ' · 음성은 클립 경계에서 잘라 그대로 옮겼습니다' : '')
    + (lost ? ` · 음성 ${lost}개는 다시 만들어야 합니다(🎤)` : (_spl ? '' : ' · 음성 그대로'))
    + ' · 이미지는 그대로(새로 그리려면 그 그룹의 🔄)');
  return { ok: true, dto: P.toDTO(S.parsed), royBank };
}
ipcMain.handle('edit-sentences', (_e, args = {}) => _editSentences(args));   // async

// 🗑 단어 지우기(Lab · 차이표 #11) — 고른 어절을 **글(.md)과 소리에서 함께** 지운다(Vrew 의 단어 삭제).
//   args = { shortsNum, groupNum, sentIdx, from, to } — 글 범위 [from,to) 와 겹치는 어절 전부.
//   🔑 소리는 #10 의 어절 경계(s.wt)로 자른다 — 경계가 소리의 쉼·골짜기라 깨끗이 이어진다 · 정렬이 없으면(채널 「단어 자리 맞추기」 꺼짐 등) 지우지 않는다(글만 지우면 소리와 어긋난다).
//   원본 음성은 두고 새 파일 `<번호>_d<지문>.wav` 를 만든다 → Ctrl+Z 한 번에 글(.md)·음성이 옛 것으로. 글 쪽은 `_editSentences` 가 맡는다(원자 쓰기 · 검증 재파싱 · 이력 · 서식 따라가기).
ipcMain.handle('delete-words', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  if (_jobsBusy()) return { ok: false, error: '작업(만들기·음성·이미지·영상) 중에는 단어를 지울 수 없습니다 — 끝난 뒤에 해 주세요.' };
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  const s = g ? pr.getSentencesOfGroup(g)[Number(args.sentIdx)] : null;
  if (!s) return { ok: false, error: '그 문장을 찾지 못했습니다.' };
  const WAl = require('./core/word-align'), PASS = require('./core/word-align-pass');
  if (!s.ttsAudioPath || !fs.existsSync(s.ttsAudioPath)) return { ok: false, error: '이 문장은 음성이 없습니다 — 음성을 만든 뒤에 단어를 지울 수 있습니다(글만 고치려면 클립을 고쳐 주세요).' };
  const b = WAl.validBounds(s);
  if (!b) return { ok: false, error: '이 문장은 단어 시각이 없어 소리를 자를 수 없습니다 — 채널 편집 → 음성 → 「단어 자리 맞추기」를 켜면(한국어) 잠시 뒤 맞춰집니다.' };
  const rg = WAl.tokenRange(s.text, Number(args.from) || 0, Number(args.to) || 0);
  const newText = rg ? WAl.textWithout(s.text, rg.j0, rg.j1) : null;
  if (!rg || !newText) return { ok: false, error: rg ? '문장 전체를 지울 수는 없습니다 — 클립을 지우려면 🗑(클립 도구 막대)를 쓰세요.' : '지울 단어를 고르지 못했습니다.' };
  const toks = WAl.tokenize(s.text);
  const removed = s.text.slice(toks[rg.j0].from, toks[rg.j1 - 1].to);
  let tag = ''; try { const st = fs.statSync(s.ttsAudioPath); tag = require('crypto').createHash('sha1').update([s.ttsAudioPath, rg.j0, rg.j1, st.size, Math.round(st.mtimeMs)].join('|')).digest('hex').slice(0, 8); } catch (_) {}
  const out = P.claimPath(path.join(shortsDirs(S.outRoot, pr.shortsNum).tts, `${s.num}_d${tag}.wav`));
  const cut = await PASS.deleteWordsAudio({ src: s.ttsAudioPath, bounds: b, j0: rg.j0, j1: rg.j1, outPath: out, ffmpegPath: require('./core/media-utils').getFfmpegPath() });
  if (!cut.ok) return { ok: false, error: cut.error };
  const r = await _editSentences({ shortsNum: args.shortsNum, groupNum: args.groupNum, sentIdx: Number(args.sentIdx), count: 1, text: newText, expect: [s.text], _wordCut: { path: out, dur: cut.dur } });
  if (!r || !r.ok) { try { fs.rmSync(out, { force: true }); } catch (_) {} return r || { ok: false, error: '지우지 못했습니다.' }; }
  log(`🗑 단어 지우기 — 「${removed}」 소리 ${cut.removedSec.toFixed(2)}초 · 글(.md)과 음성이 함께 바뀌었습니다 (Ctrl+Z 되돌리기)`);
  return { ...r, removed, removedSec: cut.removedSec };
});

// ── 🟥 경험 · 🟨 해석 표시 + 경험은행 (v0.7.3 · 채널사업부 요청 2026-10-06 「화자는 실제 로이」) ─────────────────
//   표시 문법·문장 맞추기 = core/roy-marks(순수) · 은행 쓰기·원문 기억 = core/roy-bank. 여기는 .md 를 읽고 쓰는 접착만.
//   🔑 표시는 파싱본에 저장하지 않는다 — pr._roy(열거 안 됨 · 작업본에 안 실림)에 (.md 수정 시각 + 문장 id) 열쇠로 캐시하고
//     DTO 를 만들 때마다(P.setRoyHook) 열쇠가 바뀌었으면 .md 를 다시 읽는다. .md 가 정본이라 밖에서 고쳐도 저절로 따라간다.
const RoyMarks = require('./core/roy-marks');
const RoyBank = ED.optional('royBank', () => require('./core/roy-bank'));   // 판매판엔 파일이 없다 — 🟥·🟨 표시 읽기(RoyMarks)는 남는다
function _royScriptOf(parsed) {
  if (!parsed || parsed.kind === 'book') return null;
  if (parsed === S.parsed && S.scriptPath) return S.scriptPath;
  for (const it of (S.modes.longform && S.modes.longform.items) || []) if (it.parsed === parsed) return it.scriptPath || null;
  return null;
}
const _royBase = (sp) => path.basename(sp || '').replace(/\.md$/i, '');
function _royChannelOf(parsed) {
  const it = ((S.modes.longform && S.modes.longform.items) || []).find((x) => x.parsed === parsed);
  return (it && it.settings && it.settings.presetName) || (S.preset && S.preset.name) || '';
}
function ensureRoyMarks(parsed, force = false) {
  const sp = _royScriptOf(parsed); if (!sp) return;
  let st; try { st = fs.statSync(sp); } catch { return; }   // 드라이브가 잠깐 없으면 옛 표시 그대로
  let raw = null;
  for (const pr of parsed.projects || []) {
    const key = `${st.mtimeMs}|${st.size}|${(pr.sentences || []).map((x) => x.id).join(',')}`;
    if (!force && pr._roy && pr._roy.key === key) continue;
    if (raw == null) raw = fs.readFileSync(sp, 'utf8');
    const r = (raw.includes('🟥') || raw.includes('🟨')) ? RoyMarks.attachMarks(raw, pr.sentences) : { marks: [], bySid: {} };
    const lost = r.marks.filter((m) => !m.found).length;
    if (lost && !(pr._roy && pr._roy.lost === lost)) log(`⚠ 🟥·🟨 표시 ${lost}곳이 가리키는 문단을 찾지 못했습니다 — 표시 줄 바로 아래에 본문 문단이 있는지 대본(.md)에서 확인하세요`);
    try { Object.defineProperty(pr, '_roy', { value: { key, lost, ...r }, enumerable: false, writable: true, configurable: true }); } catch (_) { pr._roy = { key, lost, ...r }; }
    if (r.marks.length && ED.has('royBank')) RoyBank.rememberOriginals(_royBase(sp), r.marks);
  }
}
P.setRoyHook((parsed) => ensureRoyMarks(parsed));
// ⏸ 화면 DTO 의 문장별 막간 쉼(Lab · 차이표 #12) — 그 편이 든 큐 항목의 채널로 본 pausePlanOf(.vrew 빌드와 같은 계산)
P.setPauseHook((pr) => {
  let presetName = null;
  for (const m of ['longform']) for (const it of ((S.modes[m] && S.modes[m].items) || [])) if (it.parsed && (it.parsed.projects || []).includes(pr)) presetName = (it.settings && it.settings.presetName) || null;
  const preset = presetName ? resolvePreset(presetName) : S.preset;
  return P.pausePlanOf(pr, preset).map;
});
/** 미확인 🟥 개수(렌더·TTS 관문) — open = 미확인 전체(떨어진 표시 포함) · lostOpen = 그중 문단을 못 찾은 것 */
function royOpenInfo(parsed) {
  try { ensureRoyMarks(parsed); } catch (_) { return { open: 0, lostOpen: 0 }; }
  return ((parsed && parsed.projects) || []).reduce((a, pr) => {
    const c = pr._roy ? RoyMarks.countMarks(pr._roy.marks) : null;
    return c ? { open: a.open + c.expOpen, lostOpen: a.lostOpen + c.lostOpen } : a;
  }, { open: 0, lostOpen: 0 });
}
function royOpenCount(parsed) { return royOpenInfo(parsed).open; }
function _setSrcHash(parsed = S.parsed, sp = S.scriptPath) {
  const nh = scriptHash(sp);
  try { Object.defineProperty(parsed, '_srcHash', { value: nh, enumerable: false, writable: true }); } catch { parsed._srcHash = nh; }
}
function _royAppend(parsed, sp, m, how, o = {}) {
  const b = RoyBank.append({ scriptBase: _royBase(sp), channel: _royChannelOf(parsed), mark: m, how, source: o.source, extra: o.extra });
  log(`🏦 ${m.k === 'exp' ? '경험은행' : '해석해설은행'}에 적었습니다 — ${b.id} (${how})${b.pending ? ` · ⚠ 은행 폴더(${RoyBank.bankDir()})가 없어 ${b.file} 에 모아 두었습니다` : ''}`);
  return { id: b.id, mid: m.mid, k: m.k, how, pending: b.pending };
}
// 표시된 문장을 고친 뒤 — 원문은 「고침」 표시로 굳히고(다시 읽어도 로이 글이 원문이 되지 않게), 🟥 는 확인으로, 은행에 한 줄
function _royAfterEdit(pr, mids, { noBank = false } = {}) {   // noBank = 맞춤법 반영(roy-spell-apply 가 「교정」 한 줄을 따로 적는다)
  const sp = S.scriptPath, base = _royBase(sp), out = [];
  for (const mid of mids) RoyBank.markEdited(base, mid);   // ⚠ 다시 읽기(rememberOriginals) **전에** — 순서가 바뀌면 로이 글이 원문이 된다
  ensureRoyMarks(S.parsed, true);
  for (const mid of mids) {
    let m = pr._roy && pr._roy.marks.find((x) => x.mid === mid && x.found);
    if (!m) { log(`⚠ 고친 문장의 🟥·🟨 표시(${mid})를 다시 찾지 못해 은행에 적지 않았습니다`); continue; }
    if (m.k === 'exp' && m.st !== '확인') {
      const nr = RoyMarks.setMarkState(fs.readFileSync(sp, 'utf8'), m.line, '확인');
      if (nr) { writeScriptAtomic(sp, nr); ensureRoyMarks(S.parsed, true); m = pr._roy.marks.find((x) => x.mid === mid) || m; log(`🟥 고쳐 저장한 경험 문단을 「확인」으로 바꿨습니다(${mid})`); }
    }
    if (!noBank) out.push(_royAppend(S.parsed, sp, m, '수정'));
  }
  return out;
}

// ── ✂🤖 자막 끊어 읽기(Claude) — 대본을 열거나 문장이 바뀌면 백그라운드로(v0.7.23 · 로이 「불러오면 바로」 · core/cap-marks) ──
//   결과는 문장 글 해시로 기억(다시 열기 = 0 토큰) → s.capMarks 에 붙이고 caption-splitter 가 그 자리에서만 끊는다.
//   ⚡ 만들기 4단계 · 💾 .vrew 직전에는 capMarksEnsure 로 기다린다(이 PC 에 claude 가 없으면 규칙대로 — fail-open).
//   ⛔ E2E(PM_UI_SMOKE)는 PM_CLAUDE_EXE(가짜) 없이는 부르지 않는다 — 로이의 구독 사용량.
const CapMarks = require('./core/cap-marks');
let _cmTimer = null, _cmRun = null, _cmOff = '', _cmFailAt = 0;
const _cmSents = (parsed) => ((parsed && parsed.kind !== 'book' && Array.isArray(parsed.projects)) ? parsed.projects : []).flatMap((pr) => pr.sentences || []);
const _cmMin = (parsed) => { const p = parsed && parsed.projects && parsed.projects[0]; const n = Number(p && p.thresholds && p.thresholds.longLen); return n >= 6 ? n : 20; };
const _cmAllowed = () => !(process.env.PM_UI_SMOKE && !process.env.PM_CLAUDE_EXE) && !process.env.PM_CAPMARKS_OFF;
// 붙어 있는 표시가 바뀌었는가(바뀐 문장 수) — 바뀌었을 때만 화면을 다시 보낸다(끝없이 서로 부르지 않게)
function _cmAttach(parsed) {
  const ss = _cmSents(parsed);
  const before = ss.map((s) => (s.capMarks ? s.capMarks.t + '|' + s.capMarks.w.join(',') : ''));
  CapMarks.attach(ss, _cmMin(parsed));   // 🧩 max = 2차(긴 덩어리 안) 자리도 합친다
  let ch = 0; ss.forEach((s, i) => { if ((s.capMarks ? s.capMarks.t + '|' + s.capMarks.w.join(',') : '') !== before[i]) ch++; });
  return ch;
}
function capMarksKick() {
  if (S.mode !== 'longform' || !S.parsed || S.parsed.kind === 'book') return;
  if (_cmTimer) clearTimeout(_cmTimer);
  _cmTimer = setTimeout(() => { _cmTimer = null; capMarksTick().catch((e) => log('⚠ 끊어 읽기 오류: ' + e.message)); }, 2500);
}
async function capMarksTick() {
  const parsed = S.parsed;
  if (!parsed || parsed.kind === 'book') return;
  if (_cmAttach(parsed)) pushDtoUpdate();
  if (!_cmAllowed() || _cmOff || _cmRun) return;
  if (_cmFailAt && Date.now() - _cmFailAt < 10 * 60000) return;   // 방금 실패했으면 10분 쉼
  if (!(await _cmBoth(parsed, ''))) return;
  capMarksKick();   // 도는 사이 바뀐 문장이 있으면 다시
}
// 1차(문장 전체 · 길이 모름) → 2차(1차 덩어리가 한 줄보다 길 때 그 덩어리만 · 길이 줌) — 물은 게 있으면 true
async function _cmBoth(parsed, why) {
  const max = _cmMin(parsed);
  let asked = false;
  const need = CapMarks.needs(_cmSents(parsed), max);
  if (need.length) { await _cmRunFor(need, why); asked = true; }
  if (_cmOff) return asked;
  const inner = CapMarks.needsInner(_cmSents(parsed), max);
  if (inner.length) { await _cmRunFor(inner, why, max); asked = true; }
  return asked;
}
async function _cmRunFor(need, why, innerMax = 0) {
  if (_cmRun) { await _cmRun.catch(() => {}); return; }
  log(innerMax ? `✂🤖 끊어 읽기 2차 — 한 줄(${innerMax}자)보다 긴 덩어리 ${need.length}개${why}`
    : `✂🤖 끊어 읽기(Claude) — ${need.length}문장${why} · 같은 문장은 한 번만 묻습니다`);
  const onBatch = ({ done, failed, total }) => { log(`   ✂🤖 ${done + failed} / ${total}`); if (_cmAttach(S.parsed)) pushDtoUpdate(); };
  _cmRun = innerMax ? CapMarks.runInner(need, innerMax, { onBatch }) : CapMarks.run(need, { onBatch });
  try {
    const r = await _cmRun;
    if (r.error && /claude 가 없습니다|로그인/.test(r.error)) { _cmOff = r.error; log(`ℹ 끊어 읽기는 규칙대로 합니다 — ${r.error}`); }
    else if (r.error && !r.done) { _cmFailAt = Date.now(); log(`⚠ 끊어 읽기(Claude) 실패 — ${r.error} (10분 뒤 다시 · 그동안 규칙대로)`); }
    else log(`✂🤖 끊어 읽기 완료 — ${r.done}문장${r.failed ? ` · ${r.failed}문장은 규칙대로` : ''} (${Math.round(r.ms / 1000)}초)`);
  } finally { _cmRun = null; }
  if (_cmAttach(S.parsed)) pushDtoUpdate();
}
// ⚡ 만들기 4단계 · 💾 .vrew 직전 — 이 대본의 끊어 읽기를 마저 받고 붙인다(못 받으면 규칙대로 · 막지 않는다)
async function capMarksEnsure(parsed) {
  if (!parsed || parsed.kind === 'book') return;
  if (_cmRun) { log('⏳ 끊어 읽기(Claude) 끝나기를 기다립니다…'); await _cmRun.catch(() => {}); }
  if (_cmAllowed() && !_cmOff) await _cmBoth(parsed, ' (출력 전에 마저)');
  _cmAttach(parsed);
}

// ── 🔎 맞춤법 검사 — 로이가 고친 🟥·🟨 문단만 · Claude 구독(claude -p sonnet) · 제안만(v0.7.13 · 화자 규약 §4-1) ─────────
//   부르는 때는 화면이 정한다(고친 문단을 벗어날 때 · 대본 보기를 닫을 때 — 자동 저장마다 ⛔ · 안 고친 문단 ⛔).
//   결과는 (대본 파일명 · 표시) 마다 기억한다 — 그 글이 바뀌면(지문이 다르면) 버린다. 실패는 한 줄 알림만(렌더를 막지 않는다).
const SpellCheck = require('./core/spell-check');
const _spell = new Map();   // '<대본 파일명>|<mid>' → { sig, items }
const _spellKey = (sp, mid) => _royBase(sp) + '|' + mid;
function _royMarkOf(args) {
  ensureRoyMarks(S.parsed, true);
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum) || S.parsed.projects[0];
  const m = pr && pr._roy && pr._roy.marks.find((x) => x.mid === args.mid && x.found);
  return { pr, m };
}
ipcMain.handle('roy-spell', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book' || !S.scriptPath) return { ok: false, error: '대본을 먼저 여세요.' };
  const sp = S.scriptPath;
  const { m } = _royMarkOf(args);
  if (!m) return { ok: false, mid: args.mid, error: '표시를 찾을 수 없습니다' };
  const r = await SpellCheck.check(m.text);
  if (!r.ok) { log(`🔎 맞춤법 검사 못 함 — ${r.error}`); return { ok: false, mid: m.mid, error: r.error }; }
  _spell.set(_spellKey(sp, m.mid), { sig: RoyMarks.sig(m.text), items: r.items });
  log(`🔎 맞춤법 검사 ${_royBase(sp)} · ${m.mid} — ${r.items.length ? r.items.map((x) => `${x['틀림']}→${x['바름']}`).join(' · ') : '고칠 곳 없음'} (${(r.ms / 1000).toFixed(1)}초)`);
  return { ok: true, mid: m.mid, items: r.items };
});
// 지금 대본의 남은 제안 — 글이 바뀐 표시의 제안은 버린다
ipcMain.handle('roy-spell-list', () => {
  if (!S.parsed || S.parsed.kind === 'book' || !S.scriptPath) return [];
  const sp = S.scriptPath; ensureRoyMarks(S.parsed);
  const out = [];
  for (const pr of S.parsed.projects) for (const m of (pr._roy && pr._roy.marks) || []) {
    const k = _spellKey(sp, m.mid), v = _spell.get(k);
    if (!v) continue;
    if (!m.found || v.sig !== RoyMarks.sig(m.text)) { _spell.delete(k); continue; }
    if (v.items.length) out.push({ shortsNum: pr.shortsNum, mid: m.mid, k: m.k, head: m.text.slice(0, 24), items: v.items });
  }
  return out;
});
ipcMain.handle('roy-spell-dismiss', (_e, args = {}) => {
  if (!S.scriptPath) return { ok: false };
  const k = _spellKey(S.scriptPath, args.mid), v = _spell.get(k);
  if (v) { const drop = new Set((args.items || []).map((x) => x['틀림'])); v.items = args.items ? v.items.filter((x) => !drop.has(x['틀림'])) : []; }
  return { ok: true };
});
// 반영 — 고른 짝을 문장마다 고쳐 저장(문장 고치기 길 그대로 · 은행 「수정」 줄은 빼고) → 은행 같은 id 에 「교정」 한 줄
ipcMain.handle('roy-spell-apply', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book' || !S.scriptPath) return { ok: false, error: '대본을 먼저 여세요.' };
  const sp = S.scriptPath;
  const { pr, m } = _royMarkOf(args);
  if (!m) return { ok: false, error: '표시를 찾을 수 없습니다 — 대본이 바뀌었으면 대본 보기를 다시 여세요.' };
  const want = (args.items || []).filter((x) => x && x['틀림'] && x['바름']);
  let left = [...want];
  const edits = [];
  for (const id of m.sids) {
    const sen = pr.sentences.find((x) => x.id === id); if (!sen) continue;
    let t = sen.text, ch = false;
    for (const it of [...left]) { const i = t.indexOf(it['틀림']); if (i >= 0) { t = t.slice(0, i) + it['바름'] + t.slice(i + it['틀림'].length); left = left.filter((x) => x !== it); ch = true; } }
    if (ch) edits.push({ sen, t });
  }
  const applied = want.filter((x) => !left.includes(x));
  if (!applied.length) return { ok: false, error: '고칠 글자를 문장에서 찾지 못했습니다(문장 경계를 걸친 지적일 수 있습니다 — 대본 보기에서 직접 고치세요)' };
  for (const e of edits.reverse()) {   // 뒤 문장부터 — 앞 문장 번호가 안 흔들리게
    const g = pr.groups.find((x) => x.sentenceIds.includes(e.sen.id));
    const idx = g ? pr.getSentencesOfGroup(g).indexOf(e.sen) : -1;
    if (idx < 0) return { ok: false, error: '문장을 찾을 수 없습니다', dto: P.toDTO(S.parsed) };
    const r = await _editSentences({ shortsNum: pr.shortsNum, groupNum: g.num, sentIdx: idx, count: 1, text: e.t, expect: [e.sen.text], royNoBank: true });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '고치지 못했습니다', dto: P.toDTO(S.parsed) };
  }
  ensureRoyMarks(S.parsed, true);
  const m2 = pr._roy.marks.find((x) => x.mid === m.mid && x.found) || m;
  let bank = null;
  try { bank = _royAppend(S.parsed, sp, m2, '교정', { source: '교정', extra: { 교정: SpellCheck.correctionNote(applied) } }); } catch (e) { log('⚠ 은행 기록 실패: ' + e.message); }
  const k = _spellKey(sp, m.mid), v = _spell.get(k);
  if (v) { const done = new Set(applied.map((x) => x['틀림'])); _spell.set(k, { sig: RoyMarks.sig(m2.text), items: v.items.filter((x) => !done.has(x['틀림'])) }); }
  log(`🔎 맞춤법 반영 ${_royBase(sp)} · ${m.mid} — ${applied.map((x) => `${x['틀림']}→${x['바름']}`).join(' · ')}${left.length ? ` (못 찾음 ${left.length})` : ''}`);
  return { ok: true, dto: P.toDTO(S.parsed), applied, skipped: left, bank };
});
// 🟥 「사실 확인」 — 고치지 않았어도 누르면 확인(손대지 않음 ≠ 확인 · 화자 규약 §4)
ipcMain.handle('roy-confirm', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const sp = S.scriptPath;
  if (!sp || !fs.existsSync(sp)) throw new Error('대본 파일(.md)을 찾을 수 없습니다.');
  ensureRoyMarks(S.parsed, true);
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum) || S.parsed.projects[0];
  let m = pr && pr._roy && pr._roy.marks.find((x) => x.mid === args.mid);
  if (!m || !m.found) return { ok: false, error: '표시를 찾을 수 없습니다 — 대본이 밖에서 바뀌었으면 대본 보기를 닫았다 다시 여세요.' };
  if (m.k !== 'exp') return { ok: false, error: '🟨 해석은 확인하지 않아도 됩니다(고치고 싶을 때만 고치세요).' };
  if (m.st === '확인') return { ok: true, already: true, dto: P.toDTO(S.parsed) };
  const nr = RoyMarks.setMarkState(fs.readFileSync(sp, 'utf8'), m.line, '확인');
  if (!nr) return { ok: false, error: '표시 줄을 고치지 못했습니다 — 대본(.md)의 표시 줄을 확인하세요.' };
  const _u = undoPush('사실 확인', { md: true });
  try { writeScriptAtomic(sp, nr); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  _setSrcHash();
  ensureRoyMarks(S.parsed, true);
  m = pr._roy.marks.find((x) => x.mid === args.mid) || m;
  const rec = RoyBank.loadStore(_royBase(sp)).marks[m.mid];
  const how = rec && RoyMarks.sig(rec.orig) !== RoyMarks.sig(m.text) ? '수정' : '그대로';
  let bank = null;
  try { bank = _royAppend(S.parsed, sp, m, how); } catch (e) { log('⚠ 경험은행 기록 실패: ' + e.message); }
  log(`🟥 사실 확인 — ${_royBase(sp)} · ${m.mid}`);
  storeActive(); dtoByReply(); syncSnapshotNow();
  return { ok: true, dto: P.toDTO(S.parsed), bank };
});
// 🟥 미확인이 남은 편 — 단건은 묻고(멈춤 기본), 큐는 그 편을 건너뛴다(밤새 창이 떠서 큐가 서지 않게)
async function royGate(parsed, { queue = false, what = '만들기' } = {}) {
  const { open: n, lostOpen } = royOpenInfo(parsed);
  if (!n) return true;
  const title = (parsed && parsed.fileTitle) || '';
  const lostTxt = lostOpen ? ` (그중 ${lostOpen}곳은 표시가 문단에서 떨어짐 — 표시 줄 바로 아래에 본문 문단이 오게 대본(.md)을 고치세요)` : '';
  if (queue) throw new Error(`🟥 미확인 경험 ${n}곳${lostTxt} — 대본 보기에서 「사실 확인」을 하세요(이 대본은 건너뜁니다)`);
  let go = false;
  try {
    const c = await dialog.showMessageBox(win, {
      type: 'warning', title: '🟥 확인 안 된 경험', buttons: ['멈춤', '그래도 진행'], defaultId: 0, cancelId: 0, noLink: true,
      message: `「${title}」 — 🟥 미확인 경험 ${n}곳이 남아 있습니다.${lostTxt}`,
      detail: '대본의 「나」는 실제 로이입니다. 📄 대본 보기에서 🟥 문단을 실제 일로 고치거나 「사실 확인」을 누른 뒤 진행하세요.\n그래도 진행하면 로그에 남깁니다.',
    });
    go = c.response === 1;
  } catch (_) { go = false; }
  if (!go) { log(`⏹ ${what} 멈춤 — 🟥 미확인 경험 ${n}곳(📄 대본 보기에서 확인하세요)`); return false; }
  log(`⚠ 🟥 미확인 경험 ${n}곳인 채로 ${what} 진행(로이 선택)`);
  return true;
}

require('./core/clip-history').setScopeFn(() => (S.scriptPath ? path.basename(S.scriptPath) : ''));   // 이력은 대본 파일명 안에서만 이어진다(같은 글이 다른 대본에 있어도 안 섞인다)
// 🕘 클립 수정 이력 — 한 문장의 지난 글들을 보여 주고(clip-history) 그 글로 되돌린다(clip-history-restore · 되돌려도 이력은 남는다)
function _histSentence(args = {}) {
  if (!S.parsed || S.parsed.kind === 'book') return null;
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  return g ? (pr.getSentencesOfGroup(g)[Number(args.sentIdx)] || null) : null;
}
ipcMain.handle('clip-history', (_e, args = {}) => {
  const sen = _histSentence(args);
  if (!sen) return { ok: false, error: '문장을 찾을 수 없습니다.' };
  return { ok: true, ...require('./core/clip-history').listOf(sen) };
});
ipcMain.handle('clip-history-restore', async (_e, args = {}) => {
  const sen = _histSentence(args);
  if (!sen) return { ok: false, error: '문장을 찾을 수 없습니다.' };
  const h = require('./core/clip-history').listOf(sen);
  const to = Number(args.idx);
  if (!(to >= 0 && to < h.versions.length) || to === h.idx) return { ok: false, error: '이미 그 글입니다.' };
  return _editSentences({ shortsNum: args.shortsNum, groupNum: args.groupNum, sentIdx: args.sentIdx, count: 1, text: h.versions[to].text, restoreIdx: to });
});

// ✂ 자막 줄 나누기·합치기 — 한 문장 안에서 사람이 줄 나눔을 정한다(음성은 그대로 · 대본 .md 무변경).
//   breaks = 새 줄이 시작하는 글자 위치 배열(null/[] = 자동 줄바꿈으로). text 를 함께 보내면 먼저 그 글로 고친다(편집 중 나누기).
ipcMain.handle('set-caption-breaks', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum, sentIdx } = args;
  const pr = S.parsed.projects.find((x) => x.shortsNum === shortsNum);
  const g = pr && pr.groups.find((x) => x.num === groupNum);
  if (!g) return { ok: false, error: '그룹을 찾을 수 없습니다.' };
  let sen = pr.getSentencesOfGroup(g)[Number(sentIdx)];
  if (!sen) return { ok: false, error: '문장을 찾을 수 없습니다.' };
  if (args.text != null && String(args.text) !== sen.text) {
    const r = await _editSentences({ shortsNum, groupNum, sentIdx, count: 1, text: String(args.text) });
    if (!r || !r.ok) return r;
    const g2 = pr.groups.find((x) => x.num === groupNum);
    const ss = g2 ? pr.getSentencesOfGroup(g2) : [];
    sen = ss[Number(sentIdx)];
    if (!sen || String(sen.text) !== String(args.text).trim() && String(sen.text) !== String(args.text)) return { ok: true, dto: P.toDTO(S.parsed), note: '문장이 나뉘어 줄 나눔은 적용하지 않았습니다' };
  }
  const CS = require('./core/caption-splitter');
  // 🔒 fixed = 사람이 정한 줄 나눔 그대로 굳힘(끝 표식) — 줄을 합쳐 한 줄이 돼도 자동 줄바꿈이 다시 쪼개지 않는다(v0.5.88)
  const nb = CS.normBreaks(sen.text, args.fixed ? [...(Array.isArray(args.breaks) ? args.breaks : []), String(sen.text).length] : args.breaks);
  undoPush(nb ? '자막 줄 나누기' : '자막 줄 자동으로');
  sen.capBreaks = nb || undefined;
  storeActive(); dtoByReply(); syncSnapshotNow();
  log('✂ ' + prLabel(pr) + ' G' + groupNum + ' 문장 ' + (Number(sentIdx) + 1) + ' 자막 줄 — ' + (nb ? CS.splitCaptionLines(sen.text, 99, nb).map((x) => '「' + x + '」').join(' / ') : '자동 줄바꿈'));
  return { ok: true, dto: P.toDTO(S.parsed) };
});

// 🖼 그룹 그림 모양 — 채우기(auto·cover·contain) · 반전(좌우·상하) · 움직임(켄번스). 그림 메뉴에서 바꾼다(Vrew 「채우기·반전·애니메이션」).
// ✂ 영상이 새것으로 바뀌면 옛 시작점(look.vtrim)은 버린다 — 다른 영상의 자리를 가리키게 되므로(v1.0.63 · 업스케일 사본은 같은 영상이라 둔다)
function _dropVtrim(g) {
  if (!g || !g.look || !g.look.vtrim) return;
  const VL = require('./core/visual-look'); const l = { ...g.look }; delete l.vtrim;
  g.look = VL.isDefault(l) ? undefined : VL.normLook(l);
}
ipcMain.handle('set-group-look', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  if (!g) throw new Error('그룹을 찾을 수 없습니다.');
  const VL = require('./core/visual-look');
  const merged = { ...(g.look || {}), ...(args.patch || {}) };
  if (args.patch && args.patch.box === null) delete merged.box;   // 📐 「자리 원래대로」
  const next = VL.normLook(merged);
  const _vsChan = S.preset && S.preset.videoSound;
  const _vsPrev = VL.effVsound(g, _vsChan);
  undoPush('그림 모양');
  g.look = VL.isDefault(next) ? undefined : next;
  storeActive(); pushDtoUpdate();
  log('🖼 ' + prLabel(pr) + ' G' + g.num + ' 그림 — ' + VL.describe(next));
  // 🔊 영상 소리 선택을 새로 골랐으면 그 그룹 영상에 소리가 있는지 바로 알려 준다(없으면 내레이션을 끄지 않는다 — 소리를 켠 채 영상을 다시 만들어야 한다)
  const _vsNow = VL.effVsound({ look: next }, _vsChan);
  if (_vsNow && (!_vsPrev || _vsPrev.mode !== _vsNow.mode)) {
    const _gn = g.num, _vp = g.videoPath;
    (async () => {
      try {
        if (!_vp || !fs.existsSync(_vp)) { log(`🔊 G${_gn} 영상 소리 선택 — 이 그룹은 아직 영상이 없습니다(영상을 만들 때 소리를 켭니다)`); return; }
        const has = await require('./core/media-utils').hasAudioStream(_vp);
        log(has ? `🔊 G${_gn} 영상에 소리가 있습니다 — 만들 때 ${_vsNow.mode === 'video' ? '내레이션을 무음으로 하고 영상 소리만' : '내레이션과 영상 소리를 함께'} 냅니다(${VL.vsoundLabel(_vsNow)})`
          : `⚠ 🔊 G${_gn} 영상에는 소리가 없습니다 — 지금은 내레이션(TTS)을 그대로 씁니다. 소리를 켠 채 영상을 다시 만들어야 합니다(영상 삭제 → 영상 만들기)`);
      } catch (_) {}
    })();
  }
  return P.toDTO(S.parsed);
});
// 🏷 이 대본의 로고 자리(채널 로고가 켜져 있을 때) — right(기본) | left. 켜기·파일·크기는 채널 설정.
ipcMain.handle('set-logo-side', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  undoPush('로고 위치');
  pr.logoSide = args.side === 'left' ? 'left' : undefined;
  delete pr.logoPos;   // ↗/↖ 를 고르면 끌어 옮긴 자리는 푼다(v0.6.85)
  storeActive(); pushDtoUpdate();
  log('🏷 ' + prLabel(pr) + ' 로고 위치 → ' + (pr.logoSide === 'left' ? '왼쪽 위' : '오른쪽 위'));
  return P.toDTO(S.parsed);
});
// 🏷 롱폼 큐의 대본 모두에 로고 넣기/빼기(v0.6.86 · 로이 「채널 전체가 아니라 롱폼 큐에 올라와 있는 것에서만」).
//   mode: 'on'(넣기 · path 없으면 채널 그림) | 'off'(빼기) | 'chan'(채널 설정대로 — 덮어쓰기 지움). 채널 설정 파일은 바꾸지 않는다.
//   대본마다 pr.logoOver → 작업본(.smproj)에 쓴다(활성 아닌 대본도). 크기·자리는 그대로(채널 크기 · 대본별 ↗/↖/끌어 옮긴 자리).
ipcMain.handle('set-queue-logo', (_e, args = {}) => {
  const mode = args.mode === 'on' ? 'on' : args.mode === 'off' ? 'off' : 'chan';
  const pth = typeof args.path === 'string' ? args.path.trim() : '';
  if (mode === 'on' && pth && !fs.existsSync(pth)) return { ok: false, error: '그림 파일을 찾지 못했습니다: ' + pth };
  storeActive();
  const items = S.modes.longform.items.filter((it) => it.parsed && it.parsed.kind !== 'book');
  if (!items.length) return { ok: false, error: '롱폼 큐에 대본이 없습니다.' };
  if (mode === 'on' && !pth) {
    const noPic = items.filter((it) => { const p = P.getPreset((it.settings && it.settings.presetName) || null) || S.preset || {}; return !p.logoPath; });
    if (noPic.length) return { ok: false, needPath: true, error: '채널에 로고 그림이 없는 대본이 있습니다 — 넣을 그림을 고르세요.' };
  }
  const over = mode === 'chan' ? null : (mode === 'on' ? (pth ? { on: true, path: pth } : { on: true }) : { on: false });
  const names = [];
  for (const it of items) {
    for (const pr of it.parsed.projects) { if (over) pr.logoOver = { ...over }; else delete pr.logoOver; }
    writeSnapshotSync({ parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot });
    names.push(path.basename(it.scriptPath || '').replace(/\.md$/i, ''));
  }
  log(`🏷 롱폼 큐 ${items.length}개 대본 로고 → ${mode === 'on' ? '넣기' + (pth ? ' (' + path.basename(pth) + ')' : ' (채널 그림)') : mode === 'off' ? '빼기' : '채널 설정대로'} — ${names.join(', ')} · 채널 설정은 그대로`);
  pushDtoUpdate(); syncSnapshotNow();
  return { ok: true, count: items.length, dto: S.parsed ? P.toDTO(S.parsed) : null };
});
// 🏷 로고를 ① 칸에서 끌어 옮긴 자리(v0.6.85 · 로이 「지금 기능은 그대로 두고 마우스로 자유롭게」) — 대본마다 pr.logoPos {x,y}(캔버스 0..1 · 왼쪽 위 모서리).
//   .vrew·MP4 는 logoBox(pos) 한 곳에서 같은 자리를 쓴다 · pos=null = 위 ↗/↖ 자리로 돌아감 · Ctrl+Z 되돌리기.
ipcMain.handle('set-logo-pos', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const p = require('./core/overlay-layers').normLogoPos(args.pos);
  undoPush('로고 옮기기');
  if (p) pr.logoPos = { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000 }; else delete pr.logoPos;
  storeActive(); pushDtoUpdate();
  log('🏷 ' + prLabel(pr) + ' 로고 ' + (p ? `옮김 → 왼쪽에서 ${Math.round(pr.logoPos.x * 100)}% · 위에서 ${Math.round(pr.logoPos.y * 100)}%` : '끌어 옮긴 자리 풀기'));
  return P.toDTO(S.parsed);
});
// ➕ 삽입 — 그림·영상·오디오를 정한 **클립(문장) 범위** 동안(v0.5.52 · 「삽입」 메뉴 v0.5.54). 그림·영상은 모든 그룹 그림 위층.
//   op = add {kind, from, to}(문장 번호 1부터 · 비우면 전체) | range {from, to} | box | vol {volume} | remove | order
// 🅣 글 삽입 — 렌더러가 그린 투명 PNG(data URL)를 임시 폴더에 저장하고 경로를 돌려준다(그 뒤 overlay-op add 가 작업 폴더로 복사해 그림 위층으로 넣는다)
ipcMain.handle('text-png-save', (_e, args = {}) => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(args.dataUrl || ''));
  if (!m) return { ok: false, error: '그림 데이터가 올바르지 않습니다' };
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 100 || buf.length > 8 * 1048576) return { ok: false, error: '그림 크기가 올바르지 않습니다' };
  const dir = path.join(require('os').tmpdir(), 'priming-text'); fs.mkdirSync(dir, { recursive: true });
  const hash = require('crypto').createHash('sha1').update(buf).digest('hex').slice(0, 8);
  const base = String(args.name || '텍스트').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 24) || '텍스트';
  const fp = path.join(dir, `${base}_${hash}.png`);
  try { fs.writeFileSync(fp, buf); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, path: fp };
});
ipcMain.handle('overlay-op', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const OL = require('./core/overlay-layers'); const VL = require('./core/visual-look');
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const list = pr.overlays || (pr.overlays = []);
  const op = args.op;
  const KIND = { image: ['그림', ['png', 'jpg', 'jpeg', 'webp']], video: ['영상', ['mp4', 'mov', 'webm', 'm4v']], audio: ['오디오', ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg']] };
  const rangeTxt = (ids) => { const r = OL.rangeOf(pr, ids); const n = pr.sentences.length; if (!r) return '?';
    if (r.a === 0 && r.b === n - 1 && !(ids.sc > 0) && ids.ec == null) return '전체';
    return `문장 ${r.a + 1}${ids.sc > 0 ? `(${ids.sc}자~)` : ''}~${r.b + 1}${ids.ec != null ? `(~${ids.ec}자 줄)` : ''}`; };
  // 🖼 원본 크기(w×h px) — 자르기·꽉 채우기를 ① 칸·.vrew·MP4 가 같은 비율로 계산하려면 필요(없는 옛 삽입은 모양을 만질 때 채운다)
  const ensureDim = async (ov, force) => {
    if (ov.kind === 'audio' || (!force && ov.dim && ov.dim.w > 0)) return;
    try {
      if (ov.kind === 'image') { const z = require('./vrew/vrew-builder').readImageSize(ov.file); ov.dim = z && z.w > 0 ? { w: z.w, h: z.h } : undefined; }
      else { const m = await require('./core/media-utils').getMediaInfo(ov.file); ov.dim = m && m.width > 0 ? { w: m.width, h: m.height } : undefined; }
    } catch (_) { ov.dim = undefined; }
    if (!ov.dim) delete ov.dim;
  };
  if (op === 'add') {
    let file = args.file;
    if (!file) {
      const K = KIND[args.kind] || null;
      const r = await dialog.showOpenDialog(win, { title: '삽입할 ' + (K ? K[0] : '그림·영상·오디오'), properties: ['openFile'],
        filters: [K ? { name: K[0], extensions: K[1] } : { name: '그림·영상·오디오', extensions: [].concat(KIND.image[1], KIND.video[1], KIND.audio[1]) }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      file = r.filePaths[0];
    }
    const kind = OL.kindOf(file);
    if (!kind) return { ok: false, error: '그림(png·jpg·webp) · 영상(mp4·mov·webm) · 오디오(mp3·wav·m4a) 파일이어야 합니다' };
    const ids = OL.idsFromOrds(pr, args.from, args.to, args.sc, args.ec);
    if (!ids) return { ok: false, error: '문장 범위를 찾지 못했습니다' };
    // 작업 폴더로 복사(원본을 옮기거나 지워도 끊기지 않게) — media-N/overlays/ (그룹 그림 정리·번호 매기기와 섞이지 않는 하위 폴더)
    const id = 'ov' + Date.now().toString(36);
    let dst = file;
    try {
      const dir = path.join(shortsDirs(S.outRoot, pr.shortsNum).media, 'overlays');
      fs.mkdirSync(dir, { recursive: true });
      dst = path.join(dir, id + path.extname(file).toLowerCase());
      fs.copyFileSync(file, dst);
    } catch (e) { dst = file; log('⚠ 삽입 파일을 작업 폴더로 복사하지 못해 원본을 가리킵니다: ' + e.message); }
    undoPush('삽입');
    { const ov = { id, file: dst, name: path.basename(file), kind, box: null, ...(kind === 'audio' ? { volume: OL.normVol(args.volume) } : kind === 'video' ? { volume: OL.volOfVideo(args.volume) } : {}) }; OL.applyIds(ov, ids); await ensureDim(ov, true); list.push(ov); }
    log(`➕ ${prLabel(pr)} ${KIND[kind][0]} 삽입 — ${path.basename(file)} · ${rangeTxt(ids)}`);
    storeActive(); pushDtoUpdate();
    return { ok: true, id, dto: P.toDTO(S.parsed) };
  } else {
    const ov = list.find((o) => o.id === args.id);
    if (!ov) return { ok: false, error: '위층을 찾지 못했습니다' };
    if (op === 'range') {
      const ids = OL.idsFromOrds(pr, args.from, args.to, args.sc, args.ec); if (!ids) return { ok: false, error: '문장 범위를 찾지 못했습니다' };
      undoPush('삽입 범위'); OL.applyIds(ov, ids); delete ov.once;   // 사람이 범위를 고르면 「1회 재생」은 풀린다(다시 반복)
      log(`➕ ${prLabel(pr)} ${ov.name || path.basename(ov.file)} 범위 → ${rangeTxt(ids)}`);
    } else if (op === 'once') {
      // 🎵 오디오 1회 재생까지(v0.5.59) — 시작 클립은 그대로, 끝 = 소리 길이만큼 흐른 클립 · 반복하지 않는다(끝나면 멈춘다)
      if (ov.kind === 'image') return { ok: false, error: '그림에는 소리가 없습니다' };
      let dur = 0;
      try { dur = Number(await require('./core/media-utils').getMediaDuration(ov.file)) || 0; } catch (_) {}
      if (!(dur > 0.2)) return { ok: false, error: '파일 길이를 읽지 못했습니다' };
      const VS = require('./core/visual-span');
      const c = VS.orderOf(pr); const r = OL.rangeOf(pr, ov, c);
      if (!r) return { ok: false, error: '범위를 잃은 삽입입니다' };
      const byId = new Map(pr.sentences.map((x) => [x.id, x]));
      let t = 0, k = r.a, est = 0;
      for (; k < c.order.length; k++) {
        const se = byId.get(c.order[k]);
        let d = se && se.ttsDurationSec > 0 ? se.ttsDurationSec : 0;
        if (!d) { d = Math.max(1, String((se && se.text) || '').replace(/\s/g, '').length * 0.18); est++; }
        t += d;
        if (t >= dur - 0.05) break;
      }
      k = Math.min(k, c.order.length - 1);
      undoPush('삽입 1회 재생'); ov.startId = c.order[r.a]; ov.endId = c.order[k]; delete ov.ec; ov.once = true;   // 시작 클립(sc)은 그대로 · 끝은 문장 끝
      const mm = Math.floor(dur / 60), ss = Math.round(dur % 60);
      log(`🎵 ${prLabel(pr)} ${ov.name || path.basename(ov.file)} — 1회 재생(${mm}분 ${ss}초) → 클립 ${r.a + 1}~${k + 1}${t < dur - 0.05 ? ' · ⚠ 편 끝까지 가도 소리가 남습니다' : ''}${est ? ` · 음성 없는 문장 ${est}개는 글자수로 어림` : ''}`);
      storeActive(); pushDtoUpdate();
      return { ok: true, dto: P.toDTO(S.parsed), from: r.a + 1, to: k + 1, dur, short: t < dur - 0.05, est };
    } else if (op === 'vol') {
      undoPush('삽입 음량', { coalesce: true }); ov.volume = ov.kind === 'video' ? OL.volOfVideo(args.volume) : OL.normVol(args.volume);
    } else if (op === 'box') {
      undoPush('삽입 자리', { coalesce: true }); ov.box = args.box === null ? null : OL.normBox(args.box);
      if (ov.box) delete ov.fill;   // 사람이 자리를 정하면 「꽉 채우기」는 풀린다(자리가 이긴다)
    } else if (op === 'remove') {
      undoPush('삽입 지우기'); list.splice(list.indexOf(ov), 1);   // 파일은 남긴다(↶ 되돌리기)
      log(`➕ ${prLabel(pr)} 삽입 지움 — ${ov.name || path.basename(ov.file)}`);
    } else if (op === 'order') {
      // 🔝 순서 = 목록 순서(뒤가 위 · vrew zIndex 900+) — up·down 한 층 · front·back 맨 앞·맨 뒤(⚠ 그룹 그림 아래로는 못 내린다: 삽입은 늘 그룹 그림 위)
      const i = list.indexOf(ov);
      const j = args.dir === 'front' ? list.length - 1 : args.dir === 'back' ? 0 : i + (args.dir === 'down' ? -1 : 1);
      if (j < 0 || j >= list.length || j === i) return { ok: true, dto: P.toDTO(S.parsed) };
      undoPush('삽입 순서'); list.splice(i, 1); list.splice(j, 0, ov);
      log(`➕ ${prLabel(pr)} ${ov.name || path.basename(ov.file)} 순서 → ${args.dir === 'front' ? '맨 앞으로' : args.dir === 'back' ? '맨 뒤로' : args.dir === 'down' ? '뒤로' : '앞으로'}`);
    } else if (op === 'look') {
      // 🖼 모양 — patch: fill('cover'|null) · flipH · flipV · motion('in'..|'' ) · opacity(0~100) · crop({t,r,b,l}|null)
      if (ov.kind === 'audio') return { ok: false, error: '오디오에는 모양이 없습니다' };
      const pt = args.patch || {};
      await ensureDim(ov);
      undoPush('삽입 모양', { coalesce: true });
      if ('fill' in pt) { if (pt.fill === 'cover') { ov.fill = 'cover'; ov.box = null; } else delete ov.fill; if (pt.fill === 'cover' || pt.fill === 'contain') ov.box = null; }
      if ('flipH' in pt) { if (pt.flipH) ov.flipH = true; else delete ov.flipH; }
      if ('flipV' in pt) { if (pt.flipV) ov.flipV = true; else delete ov.flipV; }
      if ('motion' in pt) { const m = VL.normOvMotion(pt.motion); if (m && ov.kind === 'image') ov.motion = m; else delete ov.motion; }
      if ('opacity' in pt) { const o = VL.normOpacity(pt.opacity); if (o < 100) ov.opacity = o; else delete ov.opacity; }
      if ('crop' in pt) {
        // 자르기 — 자리(box)가 있으면 **그림이 놓인 자리는 그대로** 잘린 만큼만 box 를 줄인다(Vrew 처럼 제자리에서 자른다)
        const oldV = VL.cropVis(ov.crop), nc = VL.normCrop(pt.crop), newV = VL.cropVis(nc);
        if (ov.box) {
          const w = ov.box.w * (newV.w / oldV.w), h = ov.box.h * (newV.h / oldV.h);
          const ocx = ov.box.x - (ov.crop ? ov.crop.l : 0) / oldV.w * ov.box.w;   // 잘리기 전 전체 그림의 왼쪽 위(캔버스 0..1)
          const ocy = ov.box.y - (ov.crop ? ov.crop.t : 0) / oldV.h * ov.box.h;
          const fullW = ov.box.w / oldV.w, fullH = ov.box.h / oldV.h;
          const nl = nc ? nc.l : 0, nt = nc ? nc.t : 0;
          ov.box = OL.normBox({ x: ocx + nl * fullW, y: ocy + nt * fullH, w, h }) || ov.box;
        }
        if (nc) ov.crop = nc; else delete ov.crop;
      }
      log(`➕ ${prLabel(pr)} ${ov.name || path.basename(ov.file)} 모양 → ${Object.keys(pt).join('·')}`);
    } else if (op === 'replace') {
      // ⟳ 교체 — 범위·자리·모양은 그대로, 파일만 다른 것으로(그림 ↔ 영상도 된다 · 소리 없는 그림이 되면 음량·1회 재생은 버린다)
      if (ov.kind === 'audio') return { ok: false, error: '오디오는 지우고 다시 삽입하세요' };
      let file = args.file;
      if (!file) {
        const r = await dialog.showOpenDialog(win, { title: '바꿀 그림·영상', properties: ['openFile'], filters: [{ name: '그림·영상', extensions: [].concat(KIND.image[1], KIND.video[1]) }] });
        if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
        file = r.filePaths[0];
      }
      const kind = OL.kindOf(file);
      if (kind !== 'image' && kind !== 'video') return { ok: false, error: '그림(png·jpg·webp) 또는 영상(mp4·mov·webm) 파일이어야 합니다' };
      let dst = file;
      try {
        const dir = path.join(shortsDirs(S.outRoot, pr.shortsNum).media, 'overlays');
        fs.mkdirSync(dir, { recursive: true });
        dst = path.join(dir, ov.id + '_' + Date.now().toString(36) + path.extname(file).toLowerCase());   // 옛 파일을 덮지 않는다(↶ 되돌리기)
        fs.copyFileSync(file, dst);
      } catch (e) { dst = file; log('⚠ 교체 파일을 작업 폴더로 복사하지 못해 원본을 가리킵니다: ' + e.message); }
      undoPush('삽입 교체');
      const keepKind = ov.kind === kind;
      ov.file = dst; ov.name = path.basename(file); ov.kind = kind; ov.dim = undefined;
      if (!keepKind) { if (kind === 'video') ov.volume = OL.volOfVideo(undefined); else { delete ov.volume; delete ov.once; } if (kind === 'video') delete ov.motion; }
      await ensureDim(ov, true);
      log(`➕ ${prLabel(pr)} 삽입 교체 → ${path.basename(file)}`);
    } else return { ok: false, error: '알 수 없는 동작' };
  }
  storeActive(); pushDtoUpdate();
  return { ok: true, dto: P.toDTO(S.parsed) };
});
// 🏷 AI 고지를 보일 문장 범위(Vrew 텍스트 적용 범위). from/to = 편 전체 문장 번호(1부터). clear = 채널 기본(5초 뒤 5초)으로
// 🏷 채널 AI 고지 문구·서식·자리(① 칸에서 고치기 · v0.6.94 「되돌리기도」) — 되돌리기(Ctrl+Z)에 채널 값이 실린다. 빠르게 잇따른 고침(끌기·막대)은 한 번으로.
ipcMain.handle('set-ai-notice', (_e, args = {}) => {
  const name = String(args.presetName || '');
  const store = require('./tts/preset-store');
  const p = store.loadAll().find((x) => x.name === name);
  if (!p) return { ok: false, error: '채널을 찾을 수 없습니다.' };
  const next = args.aiNotice && typeof args.aiNotice === 'object' ? args.aiNotice : {};
  if (JSON.stringify(p.aiNotice || {}) === JSON.stringify(next)) return { ok: true, same: true };
  undoPush('AI 고지 고치기', { coalesce: true, preset: name });
  store.update(p.id, { aiNotice: next });
  log(`🏷 채널 「${name}」 AI 고지 고침 — ${[next.text ? '문구' : '', next.fmt ? '서식' : '', next.pos ? '자리' : ''].filter(Boolean).join('·') || '기본'} (Ctrl+Z 되돌리기)`);
  return { ok: true };
});
ipcMain.handle('set-ai-notice-range', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  undoPush('AI 고지 범위');
  if (args.clear) { pr.aiNoticeRange = undefined; log('🏷 ' + prLabel(pr) + ' AI 고지 범위 — 채널 설정대로(⚙ 채널편집 → 기본 → AI 고지)'); }
  else {
    const n = pr.sentences.length;
    const a = Math.max(1, Math.min(n, Math.floor(Number(args.from) || 1)));
    const b = Math.max(a, Math.min(n, Math.floor(Number(args.to) || a)));
    pr.aiNoticeRange = { from: a, to: b };
    log('🏷 ' + prLabel(pr) + ' AI 고지 범위 → 문장 ' + a + '~' + b);
  }
  storeActive(); pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// 🧩 그룹 경계를 넘는 문장 합치기 — 그룹 마지막 문장 끝에서 Del(= 다음 그룹 첫 문장을 당겨 옴) ·
//   그룹 첫 문장 맨 앞에서 Backspace(= 앞 그룹 마지막 문장에 붙음). 합친 문장은 **앞쪽 그룹**에 남는다(Vrew 처럼 앞 클립에 붙는다).
//   .md 는 두 번 고친다: 뒤 문장을 지우고 → 앞 문장을 합친 글로. 사이의 제목(###)·지침 줄은 그대로 남는다.
//   뒤 그룹이 그 문장 하나뿐이면 그룹이 사라진다(그림은 휴지통 — ↶ 로 되살린다). 검증 재파싱은 edit-sentences 와 같다.
ipcMain.handle('merge-sentence-across', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  if (!S.scriptPath || !fs.existsSync(S.scriptPath)) throw new Error('대본 파일(.md)을 찾을 수 없습니다.');
  const SE = require('./core/script-edit');
  const { Sentence, hashId, finalizeGroupIds } = require('./core/project-model');
  const { shortsNum, groupNum, dir } = args;
  const pr = S.parsed.projects.find((x) => x.shortsNum === shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const gi = pr.groups.findIndex((x) => x.num === groupNum);
  if (gi < 0) throw new Error('그룹을 찾을 수 없습니다.');
  const A = dir === 'prev' ? pr.groups[gi - 1] : pr.groups[gi];
  const B = dir === 'prev' ? pr.groups[gi] : pr.groups[gi + 1];
  if (!A || !B) return { ok: false, error: dir === 'prev' ? '맨 앞 클립입니다 — 합칠 앞 클립이 없습니다' : '맨 끝 클립입니다 — 합칠 뒤 클립이 없습니다' };
  const sMap = new Map(pr.sentences.map((x) => [x.id, x]));
  const sa = sMap.get(A.sentenceIds[A.sentenceIds.length - 1]), sb = sMap.get(B.sentenceIds[0]);
  if (!sa || !sb) return { ok: false, error: '문장을 찾을 수 없습니다.' };
  if ((sa.speaker || null) !== (sb.speaker || null)) return { ok: false, error: '화자가 다른 문장입니다 — 합칠 수 없습니다(대본의 [이름] 이 다릅니다)' };
  const ia = pr.sentences.indexOf(sa), ib = pr.sentences.indexOf(sb);
  if (ib !== ia + 1) return { ok: false, error: '두 문장이 이웃해 있지 않습니다.' };
  const text = String(args.text || '').trim();
  if (!text) return { ok: false, error: '합친 글이 비었습니다.' };
  // 🧩 클립 하나만 끌어올릴 때(v0.5.88) — 아래 문장의 남은 줄(rest)은 제 그룹에 제 문장으로 남는다
  const rest = String(args.rest || '').trim();

  const raw = fs.readFileSync(S.scriptPath, 'utf8');
  const texts = pr.sentences.map((x) => x.text);
  const p1 = SE.planEdit({ raw, texts, from: ib, count: 1, newText: rest });
  if (!p1.ok) return { ok: false, error: p1.error };
  if (rest && p1.newTexts.length !== 1) return { ok: false, error: '남는 줄이 한 문장이 아닙니다.' };
  const t1 = SE.expectedTexts(texts, ib, 1, p1.newTexts);
  const p2 = SE.planEdit({ raw: p1.raw, texts: t1, from: ia, count: 1, newText: text });
  if (!p2.ok) return { ok: false, error: p2.error };
  if (p2.newTexts.length !== 1) return { ok: false, error: '합친 글이 한 문장이 아닙니다 — 가운데 마침표를 빼 주세요.' };
  const expect = SE.expectedTexts(t1, ia, 1, p2.newTexts);
  let after = null;
  try { after = P.parseScriptText(p2.raw, currentMode(), presetThresholds(S.preset)).projects[0]; } catch (e) { return { ok: false, error: '고친 대본을 다시 읽지 못했습니다: ' + e.message }; }
  if (!after || !SE.sameSequence(expect, after.sentences.map((x) => x.text))) {
    return { ok: false, error: '고친 내용이 대본에서 다른 문장으로 나뉩니다 — 안전을 위해 취소했습니다.' };
  }
  const _u = undoPush('클립 합치기', { md: true });
  try { writeScriptAtomic(S.scriptPath, p2.raw); }
  catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }

  const merged = p2.newTexts[0];
  const used = new Set(pr.sentences.map((x) => x.id));
  let id = hashId('s', merged), k = 1; while (used.has(id)) id = hashId('s', merged) + '_' + (++k);
  const ns = new Sentence({ id, num: 0, text: merged });
  ns.isIntro = !!sa.isIntro;
  if (sa.chapterMark) ns.chapterMark = sa.chapterMark;
  if (sa.speaker) ns.speaker = sa.speaker;
  if ((sa.capSpans && sa.capSpans.length) || (sb.capSpans && sb.capSpans.length)) {
    const mv = require('./core/caption-format').remapSpansMulti([sa.text, sb.text], [sa.capSpans || [], sb.capSpans || []], [merged]);
    if (mv && mv[0] && mv[0].length) ns.capSpans = mv[0];
  }
  let nr = null;   // 🧩 남은 줄 문장(끌어올리고 남은 아래 클립들 — 제 그룹 · 제 그림 그대로)
  if (rest) {
    const rt = p1.newTexts[0];
    let rid = hashId('s', rt), rk = 1; while (used.has(rid) || rid === ns.id) rid = hashId('s', rt) + '_' + (++rk);
    nr = new Sentence({ id: rid, num: 0, text: rt });
    nr.isIntro = !!sb.isIntro; if (sb.chapterMark) nr.chapterMark = sb.chapterMark; if (sb.speaker) nr.speaker = sb.speaker;
    if (ns.chapterMark && ns.chapterMark === sb.chapterMark && !sa.chapterMark) delete ns.chapterMark;
    if ((sa.capSpans && sa.capSpans.length) || (sb.capSpans && sb.capSpans.length)) {
      const mv2 = require('./core/caption-format').remapSpansMulti([sa.text, sb.text], [sa.capSpans || [], sb.capSpans || []], [merged, rt]);
      ns.capSpans = (mv2 && mv2[0] && mv2[0].length) ? mv2[0] : undefined; nr.capSpans = (mv2 && mv2[1] && mv2[1].length) ? mv2[1] : undefined;
    }
  }
  { const mp = new Map([[sa.id, ns.id], [sb.id, nr ? nr.id : ns.id]]); require('./core/visual-span').remapSpanIds(pr, mp); require('./core/overlay-layers').remapIds(pr, mp); }
  if (nr) pr.sentences.splice(ia, 2, ns, nr); else pr.sentences.splice(ia, 2, ns);
  A.sentenceIds[A.sentenceIds.length - 1] = ns.id;
  if (nr) B.sentenceIds[0] = nr.id; else B.sentenceIds.shift();
  const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
  let goneG = null;
  if (!B.sentenceIds.length) {
    goneG = B.num;
    const keepF = new Set(pr.groups.filter((x) => x !== B).flatMap((x) => [x.imagePath, x.videoPath]).filter(Boolean));
    for (const f of [B.imagePath, B.videoPath]) if (f && !keepF.has(f) && _inDir(f, mediaDir)) _toTrash(f);
    pr.groups.splice(pr.groups.indexOf(B), 1);
  }
  pr.groups.forEach((x, i) => { x.num = i + 1; });
  pr.sentences.forEach((x, i) => { x.num = i + 1; });
  finalizeGroupIds(pr.groups, pr.sentences);
  if (goneG) { try { renumberMediaFiles(pr, mediaDir); } catch {} }
  const _spl = await _spliceSentenceAudio([sa, sb], nr ? [ns, nr] : [ns], log);   // 🔗 음성은 클립 경계에서 잘라 이어 붙인다(로이 2026-09-29)
  _applyBreaks(nr ? [ns, nr] : [ns], args.breaks);   // 🧩 나머지 줄 나눔 그대로
  const nh = scriptHash(S.scriptPath);
  try { Object.defineProperty(S.parsed, '_srcHash', { value: nh, enumerable: false, writable: true }); } catch { S.parsed._srcHash = nh; }
  storeActive(); dtoByReply(); syncSnapshotNow();   // 💾 .md 와 작업본을 같은 순간에
  log('🧩 ' + prLabel(pr) + ' 클립 합치기(그룹 경계 넘음) — G' + A.num + ' 끝에 붙였습니다 · 대본(.md) 갱신'
    + (goneG ? ' · 문장이 하나뿐이던 G' + goneG + ' 는 사라졌습니다(↶ Ctrl+Z 로 되돌릴 수 있습니다)' : '')
    + (nr ? ' · 끌어올린 클립만 G' + A.num + ' 로(남은 줄은 G' + B.num + ' 그대로)' : '')
    + (_spl ? ' · 음성은 클립 경계에서 잘라 이어 붙였습니다' : ' · 음성은 다시 만들어야 합니다(🎤)'));
  return { ok: true, dto: P.toDTO(S.parsed), goneGroup: goneG, intoGroup: A.num, sentIdx: A.sentenceIds.length - 1 };
});

// ── 🧩 클립 도구 막대(v0.5.94 · 로이 2026-09-30 — Vrew 처럼 클립을 고르면 뜨는 ✂ 잘라내기 · ⧉ 복사 · 📋 붙여넣기 · 🗑 삭제 · ⊟ 합치기) ──
//   클립 = 자막 줄(문장 안의 글자 범위). 음성은 **문장** 단위라 줄 경계의 쉼에서 자르고 잇는다(core/audio-splice) — 빈 음성·빈 그림을 만들지 않는다.
//   화면은 문장마다 그 문장의 **모든 줄**(지금 보이는 모양)과 고른 줄 표시를 보낸다: sents = [{ groupNum, sentIdx, lines:[{from, to, sel}] }].
//   대본(.md)은 문장 단위로만 바꾸고 **검증 재파싱 뒤에만** 쓴다 · 되돌리기(Ctrl+Z) 한 번에 통째로 · 남은 줄 모양은 굳힌다(끝 표식).
const _END_P = /[.!?。]+\s*$/;
/** ⏱ 느린 편집 명령의 어디가 느린지 로그에 남긴다(v0.7.72 · 로이 「클립 추가·그룹 나누기가 딜레이」) — 250ms 넘을 때만 한 줄 */
function _stopwatch(tag) {
  const t0 = Date.now(); let last = t0; const parts = [];
  const f = (l) => { const n = Date.now(); parts.push(l + ' ' + (n - last)); last = n; };
  f.done = () => { const tot = Date.now() - t0; if (tot > ((typeof process !== 'undefined' && process.env && Number(process.env.PM_SW_MS) >= 0) ? Number(process.env.PM_SW_MS) : 250)) log(`⏱ ${tag} ${tot}ms — ${parts.join(' · ')}`); };
  return f;
}
function _clipCtx(shortsNum) {
  if (!S.parsed || S.parsed.kind === 'book') return { error: '대본을 먼저 여세요.' };
  if (!S.scriptPath || !fs.existsSync(S.scriptPath)) return { error: '대본 파일(.md)을 찾을 수 없습니다.' };
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  return pr ? { pr } : { error: '편을 찾을 수 없습니다.' };
}
function _sentAt(pr, groupNum, sentIdx) { const g = pr.groups.find((x) => x.num === groupNum); return g ? (pr.getSentencesOfGroup(g)[sentIdx] || null) : null; }
/** 화면이 보낸 문장·줄 → [{ s, idx, lines:[{from,to,sel,t}] }] (pr.sentences 순서) · 대본이 그새 바뀌었으면 null */
function _clipSents(pr, sents) {
  const out = [];
  for (const it of sents || []) {
    const s = _sentAt(pr, it.groupNum, it.sentIdx); if (!s) return null;
    const T = String(s.text || ''), L = T.length;
    const lines = (it.lines || []).map((l) => {
      const from = Math.max(0, Math.min(L, Math.floor(Number(l.from) || 0))), to = Math.max(from, Math.min(L, Math.floor(Number(l.to) || 0)));
      return { from, to, sel: !!l.sel, t: T.slice(from, to).trim() };
    }).filter((l) => l.to > l.from);
    if (!lines.length) return null;
    out.push({ s, idx: pr.sentences.indexOf(s), lines });
  }
  return out.sort((a, b) => a.idx - b.idx);
}
/** 한 문장 음성을 줄 조각으로 — [{…line, file, dur, temp}] · 음성이 없으면 null (임시 파일은 호출자가 지운다) */
async function _linePieces(s, lines, tmpDir) {
  if (!ttsFileOk(s.ttsAudioPath)) return null;   // 헤더만 있는 빈 음성도 없는 것(게이트와 같은 판정)
  if (lines.length === 1) return [{ ...lines[0], file: s.ttsAudioPath, dur: s.ttsDurationSec, temp: false }];
  const AS = require('./core/audio-splice');
  fs.mkdirSync(tmpDir, { recursive: true });
  const outs = lines.map(() => path.join(tmpDir, '_piece_' + Date.now().toString(36) + '_' + (++UNDO.seq) + '.wav'));
  const r = await AS.splitAudioWeights(s.ttsAudioPath, lines.map((l) => AS.textWeight(l.t)), outs);
  return lines.map((l, k) => ({ ...l, file: r[k].path, dur: r[k].durationSec, temp: true }));
}
/** 조각들을 이어 새 음성 파일로(하나뿐이고 임시가 아니면 새로 복사) → {file, dur} | null */
async function _joinPieces(pieces, ttsDir, stem) {
  if (!pieces || !pieces.length || pieces.some((p) => !p.file)) return null;
  const out = P.claimPath(path.join(ttsDir, stem + '.wav'), null, ['.wav', '.mp3']);
  const r = await require('./core/audio-splice').concatAudio(pieces.map((p) => p.file), out);
  return { file: out, dur: r.durationSec };
}
/** 여러 문장을 한 번에 고친다 — edits = [{idx, text, n}] (text '' = 지움 · n = 나와야 할 문장 수). 높은 번호부터 치환 → 검증 재파싱. */
function _planMdEdits(pr, edits) {
  const SE = require('./core/script-edit');
  let raw = fs.readFileSync(S.scriptPath, 'utf8');
  let texts = pr.sentences.map((x) => x.text);
  const outs = new Map();
  for (const e of [...edits].sort((a, b) => b.idx - a.idx)) {
    const p = SE.planEdit({ raw, texts, from: e.idx, count: 1, newText: e.text });
    if (!p.ok) return { ok: false, error: p.error };
    if (e.n != null && p.newTexts.length !== e.n) return { ok: false, error: '고친 글이 예상과 다른 수의 문장으로 나뉩니다 — 문장 부호(. ? !)를 확인하세요.' };
    texts = SE.expectedTexts(texts, e.idx, 1, p.newTexts);
    // 🧹 문장을 지우면 앞뒤 띄어쓰기가 겹친다(「…입니다.  다섯째」) — **바뀐 자리 안에서만** 겹친 칸을 하나로(대본의 다른 곳은 손대지 않는다)
    let nr = p.raw;
    { let a = 0; while (a < raw.length && a < nr.length && raw[a] === nr[a]) a++;
      let b = 0; while (b < raw.length - a && b < nr.length - a && raw[raw.length - 1 - b] === nr[nr.length - 1 - b]) b++;
      const s0 = Math.max(0, a - 2), s1 = Math.min(nr.length, nr.length - b + 2);
      nr = nr.slice(0, s0) + nr.slice(s0, s1).replace(/ {2,}/g, ' ').replace(/ +(?=\r?\n)/g, '').replace(/(\n) +(?=\S)/g, '$1') + nr.slice(s1); }   // 문단 끝·첫 문장을 빼면 남는 꼬리·머리 칸도
    raw = nr; outs.set(e.idx, p.newTexts);
  }
  let after = null;
  try { after = P.parseScriptText(raw, currentMode(), presetThresholds(S.preset)).projects[0]; } catch (e) { return { ok: false, error: '고친 대본을 다시 읽지 못했습니다: ' + e.message }; }
  if (!after || !SE.sameSequence(texts, after.sentences.map((x) => x.text))) return { ok: false, error: '고친 내용이 대본에서 다른 문장으로 나뉩니다 — 안전을 위해 취소했습니다.' };
  return { ok: true, raw, outs };
}
function _mkSent(text, like, used) {
  const { Sentence, hashId } = require('./core/project-model');
  let id = hashId('s', text), k = 1; while (used.has(id)) id = hashId('s', text) + '_' + (++k);
  used.add(id);
  const s = new Sentence({ id, num: 0, text });
  if (like) { s.isIntro = !!like.isIntro; if (like.speaker) s.speaker = like.speaker; }
  return s;
}
/** 줄 텍스트들 → 그 문장의 줄 시작 위치(끝 표식 포함 — 굳힘). 각 줄의 첫머리를 새 글에서 **찾아서** 잡는다(합칠 때 마침표를 빼므로 길이로 세면 어긋난다). */
function _fixedBreaks(text, parts) {
  const T = String(text); const starts = []; let cur = 0;
  parts.forEach((p, k) => {
    const key = String(p).replace(_END_P, '').trim().slice(0, 8);
    let at = key ? T.indexOf(key, cur) : -1;
    if (at < 0) at = cur;
    if (k > 0) starts.push(at);
    cur = at + Math.max(1, key.length);
  });
  return require('./core/caption-splitter').normBreaks(T, [...starts, T.length]) || undefined;
}
function _endMark(t) { return _END_P.test(t) ? t : t + '.'; }
/** 공통 마무리 — 빈 그룹 치우기(그림은 휴지통 · ↶ 로 되살린다) · 번호 · 범위 끝 정리 · 해시 · 저장 */
function _afterClipOp(pr, idMap) {
  const _sw = _stopwatch('편집 마무리');
  const { finalizeGroupIds } = require('./core/project-model');
  if (idMap && idMap.size) { require('./core/visual-span').remapSpanIds(pr, idMap); require('./core/overlay-layers').remapIds(pr, idMap); }
  const gone = pr.groups.filter((g) => !(g.sentenceIds || []).length);
  const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
  if (gone.length) {
    const keep = new Set(pr.groups.filter((x) => !gone.includes(x)).flatMap((x) => [x.imagePath, x.videoPath]).filter(Boolean));
    for (const B of gone) { for (const f of [B.imagePath, B.videoPath]) if (f && !keep.has(f) && _inDir(f, mediaDir)) _toTrash(f); pr.groups.splice(pr.groups.indexOf(B), 1); }
  }
  pr.groups.forEach((x, i) => { x.num = i + 1; });
  pr.sentences.forEach((x, i) => { x.num = i + 1; });
  finalizeGroupIds(pr.groups, pr.sentences);
  const ids = new Set(pr.sentences.map((x) => x.id));
  for (const g of pr.groups) {
    const sp = g.visSpan; if (!sp) continue;
    if (sp.startId && !ids.has(sp.startId)) sp.startId = null;
    if (sp.endId && !ids.has(sp.endId)) sp.endId = null;
    if (!sp.startId && !sp.endId) g.visSpan = undefined;
  }
  _sw('정리');
  if (gone.length) { try { renumberMediaFiles(pr, mediaDir); } catch {} }
  _sw('그림 번호');
  const nh = scriptHash(S.scriptPath);
  try { Object.defineProperty(S.parsed, '_srcHash', { value: nh, enumerable: false, writable: true }); } catch { S.parsed._srcHash = nh; }
  _sw('해시');
  storeActive(); dtoByReply(); _sw('보관'); syncSnapshotNow(); _sw('작업본 저장');
  _sw.done();
  return gone.length;
}
const _rmTemps = (list) => { for (const p of list || []) if (p && p.temp && p.file) { try { fs.rmSync(p.file, { force: true }); } catch {} } };

// 🗑 클립 삭제(선택 + Del · 도구 막대 🗑) — 고른 줄만 지운다. 문장의 줄을 다 지우면 문장째 · 그룹이 비면 그룹째(그림은 휴지통).
ipcMain.handle('delete-clips', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const list = _clipSents(pr, args.sents);
  if (!list) return { ok: false, error: '클립을 찾을 수 없습니다(대본이 그새 바뀌었을 수 있습니다) — 다시 골라 주세요.' };
  const jobs = [];
  for (const j of list) {
    if (!j.lines.some((l) => l.sel)) continue;
    const kept = j.lines.filter((l) => !l.sel && l.t);
    let text = kept.map((l) => l.t).join(' ').trim();
    if (text && _END_P.test(j.s.text) && !_END_P.test(text)) text += String(j.s.text).match(_END_P)[0].trim();
    jobs.push({ ...j, kept, text });
  }
  if (!jobs.length) return { ok: false, error: '지울 클립을 고르세요.' };
  if (jobs.filter((j) => !j.text).length >= pr.sentences.length) return { ok: false, error: '모든 클립을 지울 수는 없습니다 — 대본에 한 문장은 남아야 합니다.' };
  const plan = _planMdEdits(pr, jobs.map((j) => ({ idx: j.idx, text: j.text, n: j.text ? 1 : 0 })));
  if (!plan.ok) return plan;
  const _u = undoPush('클립 삭제', { md: true });
  try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  const used = new Set(pr.sentences.map((x) => x.id));
  const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
  const tmp = path.join(ttsDir, '.clip-tmp');
  const idMap = new Map();
  let nDel = 0, lost = 0;
  for (const j of jobs) {
    nDel += j.lines.filter((l) => l.sel).length;
    const g = pr.groups.find((x) => x.sentenceIds.includes(j.s.id));
    if (!j.text) {
      const gi = g.sentenceIds.indexOf(j.s.id);
      if (j.s.chapterMark && g.sentenceIds[gi + 1]) { const nx = pr.sentences.find((x) => x.id === g.sentenceIds[gi + 1]); if (nx && !nx.chapterMark) nx.chapterMark = j.s.chapterMark; }
      pr.sentences.splice(pr.sentences.indexOf(j.s), 1); g.sentenceIds.splice(gi, 1);
      continue;
    }
    const ns = _mkSent(plan.outs.get(j.idx)[0], j.s, used);
    if (j.s.chapterMark) ns.chapterMark = j.s.chapterMark;
    ns.capBreaks = _fixedBreaks(ns.text, j.kept.map((l) => l.t));
    let pieces = null;
    try {
      pieces = await _linePieces(j.s, j.lines, tmp);
      const got = pieces ? await _joinPieces(pieces.filter((p) => !p.sel), ttsDir, String(j.s.num)) : null;
      if (got) Object.assign(ns, { ttsAudioPath: got.file, ttsDurationSec: got.dur, ttsStatus: 'done' }); else lost++;
    } catch (e) { lost++; log('⚠ 클립 삭제 — 음성을 자르지 못했습니다: ' + e.message); }
    finally { _rmTemps(pieces); }
    pr.sentences.splice(pr.sentences.indexOf(j.s), 1, ns);
    g.sentenceIds[g.sentenceIds.indexOf(j.s.id)] = ns.id;
    idMap.set(j.s.id, ns.id);
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  const goneG = _afterClipOp(pr, idMap);
  log(`🗑 ${prLabel(pr)} 클립 ${nDel}개 삭제 — 대본(.md) 갱신`
    + (goneG ? ` · 클립이 모두 지워진 그룹 ${goneG}개는 사라졌습니다(그림은 휴지통)` : '')
    + (lost ? ` · 음성 ${lost}문장은 다시 만들어야 합니다(🎤)` : ' · 남은 클립의 음성은 그대로 이어 붙였습니다') + ' (Ctrl+Z 되돌리기)');
  return { ok: true, dto: P.toDTO(S.parsed), deleted: nDel, goneGroups: goneG };
});

// ⧉ 복사 — 고른 줄의 글 + 그 구간 음성(줄 경계 쉼에서 잘라 클립보드 폴더에). 문장마다 이어진 줄 묶음 = 붙여넣을 때 한 문장.
ipcMain.handle('copy-clips', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const list = _clipSents(pr, args.sents);
  if (!list) return { ok: false, error: '클립을 찾을 수 없습니다 — 다시 골라 주세요.' };
  const dir = path.join(S.outRoot, '.priming-clip');
  try { fs.mkdirSync(dir, { recursive: true }); for (const n of fs.readdirSync(dir)) { const f = path.join(dir, n); try { if (Date.now() - fs.statSync(f).mtimeMs > 86400e3) fs.rmSync(f, { force: true }); } catch {} } } catch {}
  const chunks = [];
  for (const j of list) {
    const runs = []; let cur = null;
    j.lines.forEach((l, k) => { if (l.sel) { if (cur && cur.end === k - 1) { cur.end = k; } else { cur = { start: k, end: k }; runs.push(cur); } } });
    if (!runs.length) continue;
    let pieces = null;
    try { pieces = await _linePieces(j.s, j.lines, path.join(dir, 'tmp')); } catch (e) { pieces = null; log('⚠ 클립 복사 — 음성을 자르지 못했습니다(글만 복사): ' + e.message); }
    for (const r of runs) {
      const ls = j.lines.slice(r.start, r.end + 1);
      const text = _endMark(ls.map((l) => l.t).join(' ').trim());
      let audio = null, dur = null;
      if (pieces) {
        try {
          const out = path.join(dir, Date.now().toString(36) + '_' + (++UNDO.seq) + '.wav');
          const got = await require('./core/audio-splice').concatAudio(pieces.slice(r.start, r.end + 1).map((p) => p.file), out);
          audio = out; dur = got.durationSec;
        } catch (e) { log('⚠ 클립 복사 — 음성 조각을 만들지 못했습니다: ' + e.message); }
      }
      chunks.push({ text, parts: ls.map((l) => l.t), audio, dur, speaker: j.s.speaker || null, isIntro: !!j.s.isIntro });
    }
    _rmTemps(pieces);
  }
  try { fs.rmSync(path.join(dir, 'tmp'), { recursive: true, force: true }); } catch {}
  if (!chunks.length) return { ok: false, error: '복사할 클립을 고르세요.' };
  log(`⧉ 클립 ${chunks.reduce((a, x) => a + x.parts.length, 0)}개 복사${chunks.some((x) => !x.audio) ? ' (음성이 없는 클립은 글만)' : ''}`);
  return { ok: true, chunks };
});

// 📋 붙여넣기 — 고른 클립 **뒤**에. 줄 가운데면 그 문장을 줄 경계에서 둘로 나눠(음성도 쉼에서) 사이에 넣는다. 음성은 복사한 조각을 그대로.
async function _pasteClips(args = {}) {
  const _sw = _stopwatch('클립 붙여넣기');
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const list = _clipSents(pr, [args.at]);
  if (!list || !list.length) return { ok: false, error: '붙일 자리를 찾을 수 없습니다 — 클립을 다시 고르세요.' };
  const j = list[0];
  const chunks = (args.chunks || []).filter((x) => x && String(x.text || '').trim());
  if (!chunks.length) return { ok: false, error: '붙여넣을 클립이 없습니다 — 먼저 ⧉ 복사하거나 ✂ 잘라내세요.' };
  if (chunks.some((x) => (x.speaker || null) !== (j.s.speaker || null))) return { ok: false, error: '화자가 다른 클립은 이 자리에 붙일 수 없습니다(대본의 [이름] 이 다릅니다).' };
  const li = Math.max(0, Math.min(j.lines.length - 1, Number(args.at.after) | 0));
  const isLast = li >= j.lines.length - 1;
  const headParts = j.lines.slice(0, li + 1).map((l) => l.t), tailParts = isLast ? [] : j.lines.slice(li + 1).map((l) => l.t);
  const head = isLast ? String(j.s.text).trim() : _endMark(headParts.join(' ').trim());
  const tail = tailParts.join(' ').trim();
  const texts = [head, ...chunks.map((x) => _endMark(String(x.text).trim())), ...(tail ? [tail] : [])];
  const plan = _planMdEdits(pr, [{ idx: j.idx, text: texts.join(' '), n: texts.length }]);
  _sw('대본 다시 읽기');
  if (!plan.ok) return plan;
  const _u = undoPush('클립 붙여넣기', { md: true });
  _sw('되돌리기 기억');
  try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  const made = plan.outs.get(j.idx);
  const used = new Set(pr.sentences.map((x) => x.id));
  const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
  const g = pr.groups.find((x) => x.sentenceIds.includes(j.s.id));
  const idMap = new Map();
  const out = [];
  let pieces = null, lost = 0;
  try {
    let hs = j.s, ts = null;
    if (!isLast) {
      pieces = await _linePieces(j.s, j.lines, path.join(ttsDir, '.clip-tmp')).catch(() => null);
      hs = _mkSent(made[0], j.s, used); if (j.s.chapterMark) hs.chapterMark = j.s.chapterMark;
      hs.capBreaks = _fixedBreaks(hs.text, headParts);
      const gh = pieces ? await _joinPieces(pieces.slice(0, li + 1), ttsDir, String(j.s.num)) : null;
      if (gh) Object.assign(hs, { ttsAudioPath: gh.file, ttsDurationSec: gh.dur, ttsStatus: 'done' }); else lost++;
      ts = _mkSent(made[made.length - 1], j.s, used);
      ts.capBreaks = _fixedBreaks(ts.text, tailParts);
      const gt = pieces ? await _joinPieces(pieces.slice(li + 1), ttsDir, String(j.s.num)) : null;
      if (gt) Object.assign(ts, { ttsAudioPath: gt.file, ttsDurationSec: gt.dur, ttsStatus: 'done' }); else lost++;
      idMap.set(j.s.id, hs.id);
    }
    out.push(hs);
    chunks.forEach((x, k) => {
      const ns = _mkSent(made[1 + k], { isIntro: j.s.isIntro, speaker: j.s.speaker }, used);
      if (Array.isArray(x.parts) && x.parts.length > 1) ns.capBreaks = _fixedBreaks(ns.text, x.parts);
      if (x.audio && fs.existsSync(x.audio)) {
        const dst = P.claimPath(path.join(ttsDir, 'p' + (j.s.num) + '_' + (k + 1) + '.wav'), null, ['.wav', '.mp3']);
        try { fs.copyFileSync(x.audio, dst); Object.assign(ns, { ttsAudioPath: dst, ttsDurationSec: Number(x.dur) || null, ttsStatus: 'done' }); } catch { lost++; }
      } else lost++;
      out.push(ns);
    });
    if (ts) out.push(ts);
  } finally { _rmTemps(pieces); try { fs.rmSync(path.join(ttsDir, '.clip-tmp'), { recursive: true, force: true }); } catch {} }
  const si = pr.sentences.indexOf(j.s), gi = g.sentenceIds.indexOf(j.s.id);
  pr.sentences.splice(si, 1, ...out);
  g.sentenceIds.splice(gi, 1, ...out.map((x) => x.id));
  _sw('음성');
  _afterClipOp(pr, idMap);
  _sw('마무리');
  const firstNew = pr.sentences.indexOf(out[1]);
  log(`📋 ${prLabel(pr)} 클립 ${chunks.reduce((a, x) => a + ((x.parts && x.parts.length) || 1), 0)}개 붙여넣기 — G${g.num} · 대본(.md) 갱신`
    + (lost ? ` · 음성 ${lost}문장은 다시 만들어야 합니다(🎤)` : ' · 음성도 함께') + ' (Ctrl+Z 되돌리기)');
  const _dto = P.toDTO(S.parsed); _sw('DTO'); _sw.done();
  return { ok: true, dto: _dto, groupNum: g.num, firstSentence: firstNew };
}
ipcMain.handle('paste-clips', (_e, args = {}) => _pasteClips(args));

// ↕ 클립 옮기기(v0.7.69 · 로이 2026-10-09) — ② 칸에서 클립 번호 칸을 끌어 다른 클립 앞/뒤에 놓는다(체크한 클립 모두 · 하나면 체크 없이 그 클립).
//   잘라내기 + 붙여넣기를 **대본(.md) 한 번 고치기 · 되돌리기 한 번**으로(중간에 실패하면 아무것도 안 바뀐다).
//   그림·영상은 그룹 것이라 다른 그룹으로 옮긴 클립은 **놓은 그룹의 그림·영상**을 쓴다(클립 문장이 그 그룹에 들어간다).
//   음성은 줄 경계 쉼에서 잘라 그대로 들고 간다 · to = { groupNum, sentIdx, lines:[{from,to}], line(그 문장 몇 번째 줄), before }
ipcMain.handle('move-clips', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const to = args.to || {};
  const list = _clipSents(pr, args.sents);
  const tl = _clipSents(pr, [{ groupNum: to.groupNum, sentIdx: to.sentIdx, lines: to.lines }]);
  if (!list || !tl || !tl.length) return { ok: false, error: '클립을 찾을 수 없습니다(대본이 그새 바뀌었을 수 있습니다) — 다시 골라 주세요.' };
  const moving = list.filter((j) => j.lines.some((l) => l.sel));
  if (!moving.length) return { ok: false, error: '옮길 클립을 고르세요.' };
  const jobs = [...moving];
  let T = jobs.find((j) => j.idx === tl[0].idx);   // 놓을 문장이 옮기는 문장 가운데 하나면 그쪽 줄 표시(sel)를 쓴다
  if (!T) { T = tl[0]; jobs.push(T); jobs.sort((a, b) => a.idx - b.idx); }
  const tli = Math.floor(Number(to.line));
  if (!(tli >= 0 && tli < T.lines.length)) return { ok: false, error: '놓을 자리를 찾을 수 없습니다 — 다시 끌어 놓으세요.' };
  if (T.lines[tli].sel) return { ok: false, error: '옮기는 클립 위에는 놓을 수 없습니다.' };
  if (moving.some((j) => (j.s.speaker || null) !== (T.s.speaker || null))) return { ok: false, error: '화자가 다른 자리로는 옮길 수 없습니다(대본의 [이름] 이 다릅니다).' };
  // 옮길 덩어리 = 문장마다 이어진 고른 줄 묶음(붙여넣기와 같다 — 덩어리 하나 = 새 문장 하나)
  const runs = [];
  for (const j of moving) { let cur = null; j.lines.forEach((l, k) => { if (!l.sel) return; if (cur && cur.b === k - 1) cur.b = k; else { cur = { j, a: k, b: k }; runs.push(cur); } }); }
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  // 문장마다 나올 조각 — { own: [줄 번호…] } | { run }
  const segsOf = new Map();
  for (const j of jobs) {
    const keep = j.lines.map((l, k) => (l.sel ? -1 : k)).filter((k) => k >= 0);
    if (j !== T) { segsOf.set(j, keep.length ? [{ own: keep }] : []); continue; }
    const p = keep.filter((k) => k < tli).length + (to.before ? 0 : 1);
    const head = keep.slice(0, p), tail = keep.slice(p);
    segsOf.set(j, [...(head.length ? [{ own: head }] : []), ...runs.map((r) => ({ run: r })), ...(tail.length ? [{ own: tail }] : [])]);
  }
  const whole = (j, sg) => sg.own && sg.own.length === j.lines.length;   // 문장 통째(그대로 둔다 — 음성·서식 유지)
  const segText = (j, sg, last) => {
    if (sg.run) return _endMark(range(sg.run.a, sg.run.b).map((k) => sg.run.j.lines[k].t).join(' ').trim());
    if (whole(j, sg)) return String(j.s.text).trim();
    let t = sg.own.map((k) => j.lines[k].t).join(' ').trim();
    if (!last) return _endMark(t);
    if (t && _END_P.test(j.s.text) && !_END_P.test(t)) t += String(j.s.text).match(_END_P)[0].trim();   // 문장 끝 부호(?·!)는 그대로
    return t;
  };
  const edits = jobs.map((j) => { const sg = segsOf.get(j); const texts = sg.map((x, k) => segText(j, x, k === sg.length - 1)); return { idx: j.idx, text: texts.join(' '), n: texts.length }; });
  const plan = _planMdEdits(pr, edits);
  if (!plan.ok) return plan;
  const _u = undoPush('클립 옮기기', { md: true });
  try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  const used = new Set(pr.sentences.map((x) => x.id));
  const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
  const tmp = path.join(ttsDir, '.clip-tmp');
  const pcs = new Map(), built = new Map(), idMap = new Map();
  let lost = 0, firstMoved = null;
  try {
    for (const j of jobs) { let pc = null; try { pc = await _linePieces(j.s, j.lines, tmp); } catch (e) { log('⚠ 클립 옮기기 — 음성을 자르지 못했습니다: ' + e.message); } pcs.set(j, pc); }
    for (const j of jobs) {
      const made = plan.outs.get(j.idx) || [];
      const out = [];
      for (const [k, sg] of segsOf.get(j).entries()) {
        if (whole(j, sg) && made[k] === j.s.text) { out.push(j.s); continue; }
        const src = sg.run ? sg.run.j : j, idxs = sg.run ? range(sg.run.a, sg.run.b) : sg.own;
        const ns = _mkSent(made[k], sg.run ? { isIntro: T.s.isIntro, speaker: T.s.speaker } : j.s, used);
        if (idxs.length > 1 || !sg.run) ns.capBreaks = _fixedBreaks(ns.text, idxs.map((i) => src.lines[i].t));
        const pc = pcs.get(src);
        let got = null;
        try { got = pc ? await _joinPieces(idxs.map((i) => pc[i]), ttsDir, (sg.run ? 'm' : '') + src.s.num + (sg.run ? '_' + (runs.indexOf(sg.run) + 1) : '')) : null; }
        catch (e) { log('⚠ 클립 옮기기 — 음성을 잇지 못했습니다: ' + e.message); }
        if (got) Object.assign(ns, { ttsAudioPath: got.file, ttsDurationSec: got.dur, ttsStatus: 'done' }); else lost++;
        if (sg.run && !firstMoved) firstMoved = ns;
        out.push(ns);
      }
      if (j.s.chapterMark && out[0] && !out[0].chapterMark) out[0].chapterMark = j.s.chapterMark;   // 챕터 시작은 그 자리 첫 문장에
      built.set(j, out);
    }
  } finally { for (const pc of pcs.values()) _rmTemps(pc); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
  for (const j of jobs) {
    const out = built.get(j);
    const g = pr.groups.find((x) => x.sentenceIds.includes(j.s.id));
    const gi = g.sentenceIds.indexOf(j.s.id);
    if (!out.length && j.s.chapterMark && g.sentenceIds[gi + 1]) { const nx = pr.sentences.find((x) => x.id === g.sentenceIds[gi + 1]); if (nx && !nx.chapterMark) nx.chapterMark = j.s.chapterMark; }
    pr.sentences.splice(pr.sentences.indexOf(j.s), 1, ...out);
    g.sentenceIds.splice(gi, 1, ...out.map((x) => x.id));
    if (out[0] && out[0] !== j.s) idMap.set(j.s.id, out[0].id);
  }
  const goneG = _afterClipOp(pr, idMap);
  const intoG = pr.groups.find((x) => firstMoved && x.sentenceIds.includes(firstMoved.id));
  const nMoved = runs.reduce((a, r) => a + r.b - r.a + 1, 0);
  log(`↕ ${prLabel(pr)} 클립 ${nMoved}개 옮김 → G${intoG ? intoG.num : '?'}${intoG ? ' (그림·영상은 G' + intoG.num + ' 것)' : ''} · 대본(.md) 갱신`
    + (goneG ? ` · 클립이 모두 빠진 그룹 ${goneG}개는 사라졌습니다(그림은 휴지통)` : '')
    + (lost ? ` · 음성 ${lost}문장은 다시 만들어야 합니다(🎤)` : ' · 음성도 함께') + ' (Ctrl+Z 되돌리기)');
  return { ok: true, dto: P.toDTO(S.parsed), moved: nMoved, groupNum: intoG ? intoG.num : null, firstSentence: firstMoved ? pr.sentences.indexOf(firstMoved) : -1, goneGroups: goneG };
});

// ⊟ 클립 합치기(2개 이상 고름) — 이어진 클립들을 **한 클립**으로. 한 문장 안이면 줄 나눔만 · 여러 문장에 걸치면 그 문장들을 하나로 잇는다
//   (앞 그룹 그림이 이긴다 · 음성은 이어 붙이고 끝 문장의 남은 줄은 제 그룹에 그대로 — 클립 합치기 기준 2026-09-29).
ipcMain.handle('merge-clips', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const list = _clipSents(pr, args.sents);
  if (!list) return { ok: false, error: '클립을 찾을 수 없습니다 — 다시 골라 주세요.' };
  const flat = []; list.forEach((j, a) => j.lines.forEach((l, b) => flat.push({ a, b, sel: l.sel })));
  const selIdx = flat.map((x, i) => (x.sel ? i : -1)).filter((i) => i >= 0);
  if (selIdx.length < 2) return { ok: false, error: '합칠 클립을 2개 이상 고르세요.' };
  if (selIdx[selIdx.length - 1] - selIdx[0] + 1 !== selIdx.length) return { ok: false, error: '이어진 클립만 합칠 수 있습니다(사이에 고르지 않은 클립이 있습니다).' };
  const A = flat[selIdx[0]], B = flat[selIdx[selIdx.length - 1]];
  const js = list.slice(A.a, B.a + 1);
  for (let k = 1; k < js.length; k++) if (js[k].idx !== js[k - 1].idx + 1) return { ok: false, error: '이웃한 문장의 클립만 합칠 수 있습니다.' };
  if (js.some((j) => (j.s.speaker || null) !== (js[0].s.speaker || null))) return { ok: false, error: '화자가 다른 클립은 합칠 수 없습니다(대본의 [이름] 이 다릅니다).' };
  // 한 문장 안 — 줄 나눔만 바꾼다(음성·대본 그대로)
  if (js.length === 1) {
    const j = js[0];
    const parts = []; j.lines.forEach((l, b) => { if (b > A.b && b <= B.b) parts[parts.length - 1] += ' ' + l.t; else parts.push(l.t); });
    const starts = []; j.lines.forEach((l, b) => { if (b > 0 && !(b > A.b && b <= B.b)) starts.push(l.from); });
    undoPush('클립 합치기');
    j.s.capBreaks = require('./core/caption-splitter').normBreaks(j.s.text, [...starts, String(j.s.text).length]) || undefined;
    storeActive(); dtoByReply(); syncSnapshotNow();
    log(`⊟ ${prLabel(pr)} 클립 ${B.b - A.b + 1}개를 한 클립으로 — 음성·대본은 그대로(자막 줄만)`);
    return { ok: true, dto: P.toDTO(S.parsed) };
  }
  // 여러 문장 — 첫 문장(앞 줄 + 고른 줄) · 끝 문장의 남은 줄은 따로
  const first = js[0], last = js[js.length - 1];
  const strip = (t) => String(t).replace(_END_P, '').trim();
  const lastSelParts = last.lines.slice(0, B.b + 1).map((l) => l.t);
  const trailParts = last.lines.slice(B.b + 1).map((l) => l.t);
  const leadParts = first.lines.slice(0, A.b).map((l) => l.t);
  const selParts = [...first.lines.slice(A.b).map((l) => l.t), ...js.slice(1, -1).flatMap((j) => j.lines.map((l) => l.t)), ...lastSelParts];
  let mergedLine = selParts.map((t, k) => (k < selParts.length - 1 ? strip(t) : t)).join(' ').replace(/\s+/g, ' ').trim();
  const trail = trailParts.join(' ').trim();
  let merged = [...leadParts.map(strip), mergedLine].filter(Boolean).join(' ').trim();
  if (trail) merged = _endMark(merged);
  const edits = js.map((j, k) => ({ idx: j.idx, text: k === 0 ? merged : (k === js.length - 1 ? trail : ''), n: k === 0 ? 1 : (k === js.length - 1 && trail ? 1 : 0) }));
  const plan = _planMdEdits(pr, edits);
  if (!plan.ok) return plan;
  const _u = undoPush('클립 합치기', { md: true });
  try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  const used = new Set(pr.sentences.map((x) => x.id));
  const ns = _mkSent(plan.outs.get(first.idx)[0], first.s, used); if (first.s.chapterMark) ns.chapterMark = first.s.chapterMark;
  ns.num = first.s.num;
  ns.capBreaks = _fixedBreaks(ns.text, [...leadParts, mergedLine]);
  let nr = null;
  if (trail) { nr = _mkSent(plan.outs.get(last.idx)[0], last.s, used); nr.num = last.s.num; nr.capBreaks = _fixedBreaks(nr.text, trailParts); if (last.s.chapterMark) nr.chapterMark = last.s.chapterMark; }
  if ((first.s.capSpans && first.s.capSpans.length) || js.some((j) => j.s.capSpans && j.s.capSpans.length)) {
    const mv = require('./core/caption-format').remapSpansMulti(js.map((j) => j.s.text), js.map((j) => j.s.capSpans || []), nr ? [ns.text, nr.text] : [ns.text]);
    if (mv) { ns.capSpans = (mv[0] && mv[0].length) ? mv[0] : undefined; if (nr) nr.capSpans = (mv[1] && mv[1].length) ? mv[1] : undefined; }
  }
  const spl = await _spliceSentenceAudio(js.map((j) => j.s), nr ? [ns, nr] : [ns], log);
  const idMap = new Map(); js.forEach((j, k) => idMap.set(j.s.id, (k === js.length - 1 && nr) ? nr.id : ns.id));
  // 모델 — 첫 문장 자리에 ns · 끝 문장 자리에 nr · 가운데는 뺀다(비는 그룹은 사라진다 — 앞 그림이 이긴다)
  for (let k = js.length - 1; k >= 0; k--) {
    const j = js[k]; const g = pr.groups.find((x) => x.sentenceIds.includes(j.s.id)); const gi = g.sentenceIds.indexOf(j.s.id);
    const rep = k === 0 ? ns : (k === js.length - 1 ? nr : null);
    if (rep) { pr.sentences.splice(pr.sentences.indexOf(j.s), 1, rep); g.sentenceIds[gi] = rep.id; }
    else { pr.sentences.splice(pr.sentences.indexOf(j.s), 1); g.sentenceIds.splice(gi, 1); }
  }
  const goneG = _afterClipOp(pr, idMap);
  log(`⊟ ${prLabel(pr)} 클립 ${selIdx.length}개를 한 클립으로 — 문장 ${js.length}개를 이었습니다 · 대본(.md) 갱신`
    + (goneG ? ` · 모두 합쳐진 그룹 ${goneG}개는 앞 그룹 그림을 씁니다` : '')
    + (spl ? ' · 음성은 이어 붙였습니다' : ' · 음성은 다시 만들어야 합니다(🎤)') + ' (Ctrl+Z 되돌리기)');
  return { ok: true, dto: P.toDTO(S.parsed) };
});

// 🎙 대본 목소리(v0.6.83 · 로이 「리본 음성 설정 = 열려 있는 대본의 음성 · 2개 이상이면 모두」) — 롱폼 큐의 **모든 대본**(itemIds 로 좁힐 수 있다).
//   pr.ttsVoice 에 담고 작업본에 쓴다(채널 설정은 그대로 = 채널 기본은 ⚙ 채널편집에서).
//   이미 만든 음성 중 **이 목소리로 읽을 문장**(화자 목소리가 있는 화자 제외)은 떼어 낸다 — 한 영상에 두 목소리가 섞이지 않게.
//   dry = 세기만(화면이 「음성 N개를 다시 만듭니다」 확인창을 띄운다).
function _setScriptVoice(items, v, dry) {
  const rows = [];
  for (const it of items) {
    const chanSpk = P.speakerVoiceMap(P.getPreset((it.settings && it.settings.presetName) || null) || S.preset || {});
    let changed = false, audio = 0, n = 0;
    for (const pr of it.parsed.projects) {
      for (const s of pr.sentences) if (_readsBaseVoice(pr, s, chanSpk)) n++;
      if (JSON.stringify(pr.ttsVoice || null) === JSON.stringify(v)) continue;
      changed = true;
      for (const s of pr.sentences) if (_readsBaseVoice(pr, s, chanSpk) && s.ttsAudioPath) audio++;
      if (dry) continue;
      if (v) pr.ttsVoice = v; else delete pr.ttsVoice;
      for (const s of pr.sentences) if (_readsBaseVoice(pr, s, chanSpk) && s.ttsAudioPath) { s.ttsAudioPath = null; s.ttsDurationSec = null; }
    }
    rows.push({ id: it.id, name: path.basename(it.scriptPath || '').replace(/\.md$/i, ''), changed, audio, clips: n });
    if (changed && !dry) writeSnapshotSync({ parsed: it.parsed, scriptPath: it.scriptPath, outRoot: it.outRoot });
  }
  return rows;
}
ipcMain.handle('set-script-voice', (_e, args = {}) => {
  const v = args.voice == null ? null : TtsEngines.normVoice(args.voice);
  if (args.voice != null && !v) return { ok: false, error: '목소리 값이 올바르지 않습니다.' };
  storeActive();
  const q = S.modes.longform;
  const items = q.items.filter((it) => it.parsed && it.parsed.kind !== 'book' && (!Array.isArray(args.itemIds) || args.itemIds.includes(it.id)));
  const rows = _setScriptVoice(items, v, !!args.dry);
  if (!args.dry) {
    const ch = rows.filter((r) => r.changed);
    log(`🎙 대본 목소리 ${v ? '→ ' + TtsEngines.voiceText(v) : '지움 → 채널 목소리로'} — ${ch.length ? ch.map((r) => r.name).join(', ') : '바뀐 대본 없음'}`
      + (ch.some((r) => r.audio) ? ` · 옛 목소리 음성 ${ch.reduce((a, r) => a + r.audio, 0)}개를 떼어 냈습니다(다음 🎤/⚡ 만들기 때 새 목소리로)` : ''));
    syncSnapshotNow();
  }
  return { ok: true, rows, dto: S.parsed ? P.toDTO(S.parsed) : null };
});
// 🎙 화자 목소리 — 클립 「🗣」(v0.6.84 · 로이 2026-10-05 「선택한 클립 1개가 아니라 그 화자 기준 · 1인 내레이션이면 그 대본 전체」).
//   **지금 대본 하나**에만: speaker 없음(🗣 내레이션) = 이 대본의 내레이션 목소리(pr.ttsVoice — 리본과 같은 칸, 이 대본만) ·
//   speaker = 이 대본의 그 화자 클립 모두(pr.spkVoices[화자] — 채널 화자 목소리보다 먼저). 대본에 그 화자 줄을 더 쓰면 그 줄도 따라간다.
//   그 목소리로 읽을 문장의 옛 음성은 떼어 낸다(dry = 세기만).
ipcMain.handle('set-speaker-voice', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '대본을 먼저 여세요.' };
  const v = args.voice == null ? null : TtsEngines.normVoice(args.voice);
  if (args.voice != null && !v) return { ok: false, error: '목소리 값이 올바르지 않습니다(OmniVoice 는 서버 목소리 · 유료 엔진은 목소리 카드를 고르세요).' };
  const name = String(args.speaker || '').trim();
  storeActive();
  const it = activeItem();
  if (!name) {   // 🗣 내레이션 = 이 대본의 기본 목소리
    if (!it || !it.parsed) return { ok: false, error: '대본을 먼저 여세요.' };
    const r = _setScriptVoice([it], v, !!args.dry)[0];
    if (!args.dry && r.changed) { log(`🎙 「${r.name}」 내레이션 목소리 ${v ? '→ ' + TtsEngines.voiceText(v) : '지움 → 채널 목소리로'} · 클립 ${r.clips}개${r.audio ? ` · 옛 음성 ${r.audio}개를 떼어 냈습니다` : ''}`); syncSnapshotNow(); }
    return { ok: true, changed: r.changed, audio: r.audio, clips: r.clips, dto: P.toDTO(S.parsed) };
  }
  let changed = false, audio = 0, clips = 0;
  for (const pr of S.parsed.projects) {
    const ss = pr.sentences.filter((s) => s.speaker === name);
    clips += ss.length;
    if (!ss.length) continue;
    const cur = (pr.spkVoices && pr.spkVoices[name]) || null;
    if (JSON.stringify(cur) === JSON.stringify(v)) continue;
    changed = true;
    audio += ss.filter((s) => s.ttsAudioPath).length;
    if (args.dry) continue;
    if (v) pr.spkVoices = { ...(pr.spkVoices || {}), [name]: v };
    else if (pr.spkVoices) { const m = { ...pr.spkVoices }; delete m[name]; pr.spkVoices = Object.keys(m).length ? m : undefined; if (!pr.spkVoices) delete pr.spkVoices; }
    for (const s of ss) if (s.ttsAudioPath) { s.ttsAudioPath = null; s.ttsDurationSec = null; }
  }
  if (!clips) return { ok: false, error: `이 대본에 화자 「${name}」 클립이 없습니다.` };
  if (!args.dry && changed) {
    log(`🎙 화자 「${name}」 목소리(이 대본) ${v ? '→ ' + TtsEngines.voiceText(v) : '지움 → 채널 화자 목소리/내레이션으로'} · 클립 ${clips}개${audio ? ` · 옛 음성 ${audio}개를 떼어 냈습니다` : ''}`);
    storeActive(); syncSnapshotNow();
  }
  return { ok: true, changed, audio, clips, dto: P.toDTO(S.parsed) };
});

// 🎤 목소리 수정 — 고른 클립의 **문장** 음성만 다시(채널 시드 그대로) · roll = 🎲 다른 톤으로 새로 뽑기
// ⏩ 클립 배속(Lab · core/quiet-trim) — 고른 문장들의 s.clipSpeed 를 바꾸고 음성 사본을 바로 맞춘다(Ctrl+Z 한 번)
//   args = { shortsNum, items:[{groupNum, sentIdx}], speed, presetName } · 원본 음성은 그대로 · 로컬 ffmpeg 만(GPU 안 씀)
ipcMain.handle('clip-speed', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const QT = require('./core/quiet-trim');
  const sp = QT.normSpeed(args.speed);
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const _u = undoPush('클립 배속');
  for (const s of sents) { if (sp === 1) delete s.clipSpeed; else s.clipSpeed = sp; }
  const _it = activeItem();
  const preset = resolvePreset((_it && _it.settings && _it.settings.presetName) || args.presetName || null);   // 🔀 쉼 줄이기 설정은 그 대본의 채널
  const r = await P.quietPass(sents, preset, shortsDirs(S.outRoot, pr.shortsNum).tts, log, () => false);
  const noAudio = sents.filter((s) => !s.ttsAudioPath).length;
  log(`⏩ 클립 배속 ${sp}× — 문장 ${sents.length}개${noAudio ? ` (음성 없는 ${noAudio}개는 음성을 만들 때 적용)` : ''}${r && r.failed ? ` · ⚠ 실패 ${r.failed}개` : ''}`);
  if (!r && !sents.some((s) => s.clipSpeed)) undoDrop(_u);
  storeActive(); syncSnapshotNow();
  return { ok: true, speed: sp, dto: P.toDTO(S.parsed) };
});
// ✂ 무음 구간 줄이기(Lab · Vrew 「무음 구간 줄이기」) — 고른 클립 문장에만 채널 값 대신 이 값을 쓴다
//   args = { shortsNum, items, maxSec(0 = 이 클립은 줄이지 않음 · null = 채널 값으로 되돌림), edge, presetName } · 원본 음성 그대로 · Ctrl+Z 한 번
ipcMain.handle('clip-quiet', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const _u = undoPush('무음 구간 줄이기');
  const reset = args.maxSec == null;
  const mx = reset ? 0 : Math.max(0, Math.min(3, Number(args.maxSec) || 0));
  for (const s of sents) { if (reset) delete s.quietOver; else s.quietOver = { max: mx, edge: !!args.edge }; }
  const _it = activeItem();
  const preset = resolvePreset((_it && _it.settings && _it.settings.presetName) || args.presetName || null);
  const r = await P.quietPass(sents, preset, shortsDirs(S.outRoot, pr.shortsNum).tts, log, () => false);
  const noAudio = sents.filter((s) => !s.ttsAudioPath).length;
  log(`✂ 무음 구간 줄이기 — ${reset ? '채널 값으로 되돌림' : mx > 0 ? '쉼 최대 ' + mx + '초' + (args.edge ? ' · 앞뒤 여백 포함' : '') : '이 클립은 줄이지 않음'} · 문장 ${sents.length}개${noAudio ? ` (음성 없는 ${noAudio}개는 음성을 만들 때 적용)` : ''}${r && r.cut ? ' · 쉼 ' + r.cut + '곳' : ''}`);
  storeActive(); syncSnapshotNow();
  return { ok: true, reset, maxSec: mx, cut: r ? r.cut : 0, removedSec: r ? r.removedSec : 0, dto: P.toDTO(S.parsed) };
});
// ⚑ 마커(Lab · Vrew 「마커」) — 고른 클립이 든 문장에 표식. mode: 'toggle'(전부 달려 있으면 지움 · 아니면 모두 닮) | 'on' | 'off'
//   args = { shortsNum, items:[{groupNum, sentIdx}], mode } · 대본(.md)·음성·출력(.vrew·MP4)에는 영향 없음 — 편집 보조 표식 · Ctrl+Z 한 번
ipcMain.handle('clip-marker', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const mode = args.mode === 'on' || args.mode === 'off' ? args.mode : 'toggle';
  const on = mode === 'on' ? true : mode === 'off' ? false : !sents.every((s) => !!s.marker);
  undoPush(on ? '마커 달기' : '마커 지우기');
  for (const s of sents) { if (on) s.marker = true; else delete s.marker; }
  log(`⚑ 마커 ${on ? '달기' : '지우기'} — 문장 ${sents.length}개`);
  storeActive(); syncSnapshotNow();
  return { ok: true, on, count: sents.length, dto: P.toDTO(S.parsed) };
});
// 🔉 볼륨 조절(Lab · Vrew 「볼륨 조절」 · 효과 ④) — 고른 클립이 든 문장의 음성 배율 s.vol(0~2 · 1 = 기본 = 필드 없음).
//   args = { shortsNum, items:[{groupNum, sentIdx}], vol } · 음성 파일은 건드리지 않는다 — .vrew 를 만들 때 문장 MP3 에 구워진다(1 초과는 피크 여유 안에서만) · Ctrl+Z 한 번
// 🌐 이중 자막(Lab · 남은 기능 ⑤) — 번역 SRT(ai-translate 가 만든 `<자막 폴더>/<대본>_<언어>.srt`)를 MP4 의 둘째 자막 줄로 굽도록 이 대본에 골라 둔다.
//   args = { shortsNum, lang, path } · lang '' = 끄기 · 파일이 있어야 한다 · `.vrew` 는 자막 트랙이 한 벌이라 MP4 에만(전환·빈 클립 쉼과 같은 옆 파일 `.vrew.fx.json` 의 dualSub) · Ctrl+Z
ipcMain.handle('set-dual-sub', (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr; const lang = String(args.lang || '');
  if (!lang) { undoPush('이중 자막 끄기'); delete pr.dualSub; log('🌐 이중 자막 끔'); storeActive(); syncSnapshotNow(); pushDtoUpdate(); return { ok: true, off: true, dto: P.toDTO(S.parsed) }; }
  const file = String(args.path || '');
  if (!file || !fs.existsSync(file)) return { ok: false, error: '번역 자막(.srt) 파일을 찾을 수 없습니다 — 먼저 「AI 자막 번역」으로 만드세요', dto: P.toDTO(S.parsed) };
  undoPush('이중 자막');
  pr.dualSub = { lang, srt: file };
  log(`🌐 이중 자막 켬 — ${lang} · ${path.basename(file)} (유튜브 MP4 의 첫 자막 아래 둘째 줄 · .vrew 에는 안 들어감)`);
  storeActive(); syncSnapshotNow(); pushDtoUpdate();
  return { ok: true, lang, dto: P.toDTO(S.parsed) };
});
// 🌐 AI 자막 교정·번역(Lab · Vrew 「AI 자막 교정/번역」) — core/ai-subtitle(프롬프트·답 해석) + core/claude-api `ask({use})` 한 곳.
//   대상 = args.items(고른 클립 · 없으면 이 편 전체) · 번호 n = 편 안의 문장 순번(1부터).
function _aiTargets(args) {
  const c = _clipCtx(args.shortsNum); if (c.error) return { error: c.error };
  const pr = c.pr; const want = (args.items && args.items.length) ? new Set(args.items.map((it) => it.groupNum + ':' + it.sentIdx)) : null;
  const list = []; let n = 0;
  for (const g of pr.groups) pr.getSentencesOfGroup(g).forEach((s, i) => { n++; if (!want || want.has(g.num + ':' + i)) list.push({ n, text: s.text, s, ref: { groupNum: g.num, sentIdx: i } }); });
  return { pr, list };
}
// 교정 = 제안만(대본을 고치지 않는다) — 적용은 화면이 문장마다 edit-sentences 로
ipcMain.handle('ai-proof', async (_e, args = {}) => {
  const AS = require('./core/ai-subtitle'), CA = require('./core/claude-api');
  const t = _aiTargets(args); if (t.error) return { ok: false, error: t.error };
  if (!t.list.length) return { ok: false, error: '교정할 문장이 없습니다' };
  const proposals = []; let dropped = 0;
  log(`🌐 AI 자막 교정 — 문장 ${t.list.length}개`);
  for (const part of AS.chunks(t.list)) {
    const rq = AS.proofRequest(part);
    const r = await CA.ask({ use: 'spell', system: rq.system, text: rq.text, maxTokens: 8000, log, label: '자막 교정' });
    if (!r.ok) { log(`🌐 AI 자막 교정 못 함 — ${r.error}`); return { ok: false, error: r.error, noKey: !!r.noKey }; }
    const p = AS.parseProof(CA.parseJson(r.text), part); proposals.push(...p.proposals); dropped += p.dropped;
  }
  log(`🌐 AI 자막 교정 — 제안 ${proposals.length}개${dropped ? ` (안전 검사로 ${dropped}개 버림)` : ''}`);
  return { ok: true, proposals: proposals.map((x) => ({ n: x.n, before: x.before, after: x.after, why: x.why, groupNum: x.ref.groupNum, sentIdx: x.ref.sentIdx })), asked: t.list.length, dropped };
});
// 번역 = SRT 파일만(나레이션·대본·음성 불변) — <subtitles-N>/<대본이름>_<언어>.srt · 시각은 한국어 .srt 와 같다
ipcMain.handle('ai-translate', async (_e, args = {}) => {
  const AS = require('./core/ai-subtitle'), CA = require('./core/claude-api');
  const L = AS.langOf(args.lang); if (!L) return { ok: false, error: '번역할 언어를 고르세요' };
  const t = _aiTargets({ ...args, items: null }); if (t.error) return { ok: false, error: t.error };   // 시각이 이어지므로 항상 편 전체
  if (!t.list.length) return { ok: false, error: '번역할 문장이 없습니다' };
  const map = new Map(); const missing = [];
  log(`🌐 AI 자막 번역(${L.label}) — 문장 ${t.list.length}개`);
  for (const part of AS.chunks(t.list)) {
    const rq = AS.translateRequest(part, L.id);
    const r = await CA.ask({ use: 'translate', system: rq.system, text: rq.text, maxTokens: 12000, log, label: '자막 번역' });
    if (!r.ok) { log(`🌐 AI 자막 번역 못 함 — ${r.error}`); return { ok: false, error: r.error, noKey: !!r.noKey }; }
    const p = AS.parseTranslate(CA.parseJson(r.text), part); for (const [k, v] of p.map) map.set(k, v); missing.push(...p.missing);
  }
  const byId = new Map(t.list.map((x) => [x.s.id, x.n]));
  const base = path.basename(S.scriptPath || 'subtitle', path.extname(S.scriptPath || '')) || 'subtitle';
  const out = path.join(shortsDirs(S.outRoot, t.pr.shortsNum).subtitles, `${base}_${L.id}.srt`);
  P.writeSrt(t.pr, out, L.maxChars, resolvePreset(args.presetName || null), (s) => map.get(byId.get(s.id)) || '');
  log(`🌐 AI 자막 번역 → ${out}${missing.length ? ` (번역이 빠진 문장 ${missing.length}개는 한국어 그대로)` : ''}`);
  return { ok: true, path: out, count: map.size, missing, lang: L.id };
});
// 🕳 정지 워드·빈 워드 삽입(Lab · Vrew 「정지 워드 삽입」「빈 워드 삽입」) — 문장 음성의 어절 경계에 N초 무음을 끼운다(새 WAV · 원본 불변 · 글 불변).
//   args = { shortsNum, groupNum, sentIdx, at(글자 위치 — 가까운 어절 경계), sec, kind:'pause'|'blank' } · 가운데 자리는 단어 시각(s.wt)이 있어야 · 문장 맨 앞(at=0)·끝(at=글 길이 이상)은 없어도 된다
//   설계 docs/VrewLab/빈클립_정지워드_설계.md — wt 경계는 지우지 않고 뒤를 sec 만큼 민다 · s.keepSil 로 쉼 줄이기에서 지킨다 · 배속·쉼 줄이기 기록(이미 소리에 구워짐)은 비운다(단어 지우기와 같다)
ipcMain.handle('clip-pause-word', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '대본을 먼저 여세요.' };
  if (_jobsBusy()) return { ok: false, error: '작업(만들기·음성·이미지·영상) 중에는 소리를 바꿀 수 없습니다 — 끝난 뒤에 해 주세요.' };
  const pr = S.parsed.projects.find((x) => x.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  const s = g ? pr.getSentencesOfGroup(g)[Number(args.sentIdx)] : null;
  if (!s) return { ok: false, error: '그 문장을 찾지 못했습니다.' };
  if (!s.ttsAudioPath || !fs.existsSync(s.ttsAudioPath)) return { ok: false, error: '이 문장은 음성이 없습니다 — 음성을 먼저 만드세요.' };
  const WAl = require('./core/word-align'), PASS = require('./core/word-align-pass');
  const blank = args.kind === 'blank';
  const sec = Math.round(Math.max(0.1, Math.min(5, Number(args.sec) || (blank ? 0.3 : 1))) * 10) / 10;   // Vrew 기본: 빈 워드 0.3초 · 정지 워드 1초
  const b = WAl.validBounds(s);
  const toks = WAl.tokenize(s.text); const n = toks.length;
  const at = Number(args.at); if (!isFinite(at)) return { ok: false, error: '넣을 자리를 정하지 못했습니다(글 안에 커서를 두세요).' };
  const j = at <= 0 ? 0 : at >= s.text.length ? n : WAl.boundaryAt(s.text, at);
  if (j == null) return { ok: false, error: '넣을 자리를 정하지 못했습니다.' };
  if (j > 0 && j < n && !b) return { ok: false, error: '문장 가운데에 넣으려면 단어 시각이 필요합니다 — 채널 편집 → 음성 → 「단어 자리 맞추기」를 켜면(한국어) 잠시 뒤 맞춰집니다. 문장 맨 앞·맨 끝에는 지금도 넣을 수 있습니다.' };
  let tag = ''; try { const st = fs.statSync(s.ttsAudioPath); tag = require('crypto').createHash('sha1').update([s.ttsAudioPath, j, sec, st.size, Math.round(st.mtimeMs)].join('|')).digest('hex').slice(0, 8); } catch (_) {}
  const out = P.claimPath(path.join(shortsDirs(S.outRoot, pr.shortsNum).tts, `${s.num}_p${tag}.wav`));
  const r = await PASS.insertSilenceAudio({ src: s.ttsAudioPath, bounds: b ? (j === 0 || j === n ? b : b) : null, j: (!b && j === n) ? Infinity : j, sec, outPath: out, ffmpegPath: require('./core/media-utils').getFfmpegPath() });
  if (!r.ok) return { ok: false, error: r.error };
  undoPush(blank ? '빈 워드 삽입' : '정지 워드 삽입');
  s.ttsAudioPath = out; s.ttsDurationSec = r.dur; s.ttsStatus = 'done';
  delete s.quiet; delete s.clipSpeed; delete s.quietOver;
  if (b && r.bounds && s.wt) s.wt = { ...s.wt, b: r.bounds, k: WAl.keyOf(s) }; else delete s.wt;   // 🔑 열쇠 k 는 음성 경로·길이를 품는다 — 새 소리 기준으로 다시 찍어야 경계가 계속 유효하다
  s.keepSil = true; (s.pauseIn = s.pauseIn || []).push({ j, sec });
  log(`🕳 컷${s.num} ${blank ? '빈 워드' : '정지 워드'} ${sec}초 — ${j === 0 ? '문장 맨 앞' : j === n ? '문장 맨 끝' : '어절 ' + j + ' 앞'} (소리에 무음이 끼었습니다 · Ctrl+Z 되돌리기)`);
  storeActive(); syncSnapshotNow(); pushDtoUpdate();
  return { ok: true, sec, j, n, dur: r.dur, dto: P.toDTO(S.parsed) };
});
// 🎞 영상 장면 전환 찾기(Lab · 남은 기능 ⑥ · Vrew 「영상 분석」) — 그룹 영상에서 ffmpeg 장면 점수로 전환 시각을 찾는다(core/scene-detect · 찾기만).
//   args = { shortsNum, groupNum, threshold?(0.1~0.9 · 기본 0.35), mark?(true = 전환이 든 클립에 ⚑ 마커 달기 — 되돌릴 수 있다) }
//   시각 → 클립: 영상은 그 그룹의 첫 문장과 함께 시작한다고 보고, 문장 길이(음성 + 막간 쉼)를 이어 붙인 시간표에서 찾는다(영상이 더 짧으면 그 안의 전환만)
ipcMain.handle('video-scenes', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr; const g = pr.groups.find((x) => x.num === args.groupNum);
  if (!g) return { ok: false, error: '그룹을 찾을 수 없습니다' };
  if (!g.videoPath || !fs.existsSync(g.videoPath)) return { ok: false, error: '이 그룹에는 영상이 없습니다 — 영상을 만들거나 불러온 그룹에서 찾으세요' };
  const SD = require('./core/scene-detect');
  const r = await SD.detect({ src: g.videoPath, threshold: args.threshold, ffmpegPath: require('./core/media-utils').getFfmpegPath() });
  if (!r.ok) return { ok: false, error: r.error };
  const sents = pr.getSentencesOfGroup(g);
  const pz = P.pausePlanOf(pr, resolvePreset(args.presetName || null)).map;
  const durs = sents.map((s) => ((s.ttsAudioPath && s.ttsDurationSec > 0) ? s.ttsDurationSec + (pz.get(s.id) || 0) : 0));
  const scenes = r.scenes.map((x) => { const i = SD.sentenceAt(durs, x.t); return { t: Math.round(x.t * 100) / 100, score: Math.round(x.score * 1000) / 1000, sentIdx: i, num: i >= 0 ? sents[i].num : null }; });
  let marked = 0;
  if (args.mark) {
    const idxs = [...new Set(scenes.filter((x) => x.sentIdx >= 0).map((x) => x.sentIdx))];
    if (idxs.length) { undoPush('장면 전환 마커'); for (const i of idxs) sents[i].marker = true; marked = idxs.length; storeActive(); syncSnapshotNow(); pushDtoUpdate(); }
  }
  log(`🎞 G${g.num} 영상 장면 전환 ${scenes.length}곳(민감도 ${r.threshold})${marked ? ` · ⚑ 마커 ${marked}개` : ''}`);
  return { ok: true, threshold: r.threshold, scenes, marked, videoSec: null, dto: marked ? P.toDTO(S.parsed) : undefined };
});
// 📋 효과 템플릿(Lab · 남은 기능 ⑨) — 그림 그룹 효과 + 문장 소리 효과(볼륨·노이즈)를 이름 붙여 저장해 두고 다른 클립에 한 번에 입힌다(core/templates · 저장 ~/.priming-maker/templates.json).
//   tpl-list → [{id,name,desc,at}] · tpl-save {shortsNum, items, name} (고른 첫 클립의 효과 · 같은 이름이면 덮어씀) · tpl-apply {shortsNum, items, id} (되돌릴 수 있게 undoPush · 자리·순서·켄번스 구간은 그대로) · tpl-delete {id}
const TPL_FILE = () => path.join(os.homedir(), '.priming-maker', 'templates.json');
function _tplLoad() { try { const j = JSON.parse(fs.readFileSync(TPL_FILE(), 'utf8')); return Array.isArray(j) ? j.filter((t) => t && t.id && t.name) : []; } catch (_) { return []; } }
function _tplSave(list) { fs.mkdirSync(path.dirname(TPL_FILE()), { recursive: true }); require('./core/atomic-write').writeTextAtomicSync(TPL_FILE(), JSON.stringify(list, null, 2)); }
function _tplView(list) { const TP = require('./core/templates'); return list.map((t) => ({ id: t.id, name: t.name, desc: TP.describe(t), at: t.at })); }
ipcMain.handle('tpl-list', () => ({ ok: true, list: _tplView(_tplLoad()) }));
ipcMain.handle('tpl-save', (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const TP = require('./core/templates'); const pr = c.pr;
  const it = (args.items || [])[0]; const g = it && pr.groups.find((x) => x.num === it.groupNum); const s = it && _sentAt(pr, it.groupNum, it.sentIdx);
  if (!g || !s) return { ok: false, error: '템플릿으로 저장할 클립을 먼저 고르세요' };
  const t = TP.make(args.name, g.look, { vol: s.vol, denoise: s.denoise });
  if (!t) return { ok: false, error: '템플릿 이름을 적으세요' };
  if (TP.isEmpty(t)) return { ok: false, error: '이 클립에는 저장할 효과가 없습니다(그림 효과·볼륨·노이즈 줄이기를 먼저 주세요)' };
  const list = _tplLoad(); const old = list.findIndex((x) => x.name === t.name);
  const rec = { id: old >= 0 ? list[old].id : 'tp' + Date.now().toString(36), ...t, at: Date.now() };
  if (old >= 0) list[old] = rec; else list.push(rec);
  try { _tplSave(list); } catch (e) { return { ok: false, error: '저장하지 못했습니다: ' + e.message }; }
  log(`📋 템플릿 ${old >= 0 ? '덮어씀' : '저장'} — 「${t.name}」 · ${TP.describe(t)}`);
  return { ok: true, replaced: old >= 0, list: _tplView(list) };
});
ipcMain.handle('tpl-apply', (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error, dto: P.toDTO(S.parsed) };
  const TP = require('./core/templates'); const VLk = require('./core/visual-look'); const pr = c.pr;
  const t = _tplLoad().find((x) => x.id === args.id);
  if (!t) return { ok: false, error: '템플릿을 찾을 수 없습니다', dto: P.toDTO(S.parsed) };
  const gs = new Set(), ss = new Map();
  for (const it of args.items || []) { const g = pr.groups.find((x) => x.num === it.groupNum); const s = _sentAt(pr, it.groupNum, it.sentIdx); if (g) gs.add(g); if (s) ss.set(s.id, s); }
  if (!gs.size && !ss.size) return { ok: false, error: '입힐 클립을 먼저 고르세요', dto: P.toDTO(S.parsed) };
  undoPush('템플릿 적용');
  for (const g of gs) g.look = TP.applyLook(g.look, t.look);
  for (const s of ss.values()) { if (t.vol != null) s.vol = t.vol; else delete s.vol; if (t.denoise) s.denoise = t.denoise; else delete s.denoise; }
  log(`📋 템플릿 「${t.name}」 적용 — 그룹 ${gs.size}개 · 문장 ${ss.size}개`);
  storeActive(); syncSnapshotNow(); pushDtoUpdate();
  return { ok: true, groups: gs.size, sentences: ss.size, dto: P.toDTO(S.parsed) };
});
ipcMain.handle('tpl-delete', (_e, args = {}) => {
  const list = _tplLoad(); const i = list.findIndex((x) => x.id === args.id);
  if (i < 0) return { ok: false, error: '템플릿을 찾을 수 없습니다', list: _tplView(list) };
  const [gone] = list.splice(i, 1); try { _tplSave(list); } catch (e) { return { ok: false, error: e.message, list: _tplView(list) }; }
  log(`📋 템플릿 지움 — 「${gone.name}」`);
  return { ok: true, list: _tplView(list) };
});
// 🕳 빈 클립 삽입(Lab · Vrew 「빈 클립 삽입」) — 고른 클립들 **맨 뒤 문장** 음성 뒤에 N초 무음(s.padAfter · 화면은 이어지고 자막은 없다).
//   args = { shortsNum, items:[{groupNum, sentIdx}], sec, mode:'add'(기본 · 더한다)|'set'(그 값으로) } · sec 0 + set = 지움 · 음성 있는 문장만
//   설계 docs/VrewLab/빈클립_정지워드_설계.md — 합치는 곳은 pipeline.pausePlanOf 한 곳(빌더·SRT·챕터·카드·지문이 그걸 읽는다)
ipcMain.handle('clip-pad', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr; const SCd = require('./core/screen-cards');
  let last = null, lastKey = -1;
  for (const it of args.items || []) {
    const g = pr.groups.find((x) => x.num === it.groupNum); const s = _sentAt(pr, it.groupNum, it.sentIdx); if (!g || !s) continue;
    const key = pr.groups.indexOf(g) * 100000 + Number(it.sentIdx); if (key > lastKey) { lastKey = key; last = s; }
  }
  if (!last) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const mode = args.mode === 'set' ? 'set' : 'add';
  const cur = SCd.normPad(last.padAfter);
  const next = mode === 'set' ? SCd.normPad(args.sec) : SCd.normPad(cur + (Number(args.sec) || 0));
  if (next > 0 && !(last.ttsAudioPath && last.ttsDurationSec > 0)) return { ok: false, error: '빈 클립은 음성이 있는 문장 뒤에만 넣을 수 있습니다(음성을 먼저 만드세요)', dto: P.toDTO(S.parsed) };
  undoPush(next > 0 ? '빈 클립 삽입' : '빈 클립 지우기');
  if (next > 0) last.padAfter = next; else delete last.padAfter;
  log(`🕳 컷${last.num} 뒤 빈 클립 ${next > 0 ? next + '초' : '지움'}`);
  storeActive(); syncSnapshotNow(); pushDtoUpdate();
  return { ok: true, sec: next, prev: cur, dto: P.toDTO(S.parsed) };
});
// 🎤 마이크 녹음 저장(v1.0.51 · 로이 2026-11-17 되살림) — 화면 MediaRecorder 가 만든 소리(webm/ogg/wav)를 임시 폴더에 쓰고 경로를 돌려준다.
//   그 뒤 화면이 clip-voice-overwrite(path, fromMic)로 문장 음성을 바꾼다 · 300MB 넘으면 거부 · 소리 머리(WebM·Ogg·RIFF)가 아니면 거부
ipcMain.handle('rec-save', (_e, args = {}) => {
  const b = args.bytes ? Buffer.from(args.bytes) : null;
  if (!b || b.length < 100) return { ok: false, error: '녹음된 소리가 없습니다' };
  if (b.length > 300 * 1048576) return { ok: false, error: '녹음이 너무 깁니다(300MB 넘음)' };
  const head = b.slice(0, 4).toString('latin1');
  const webm = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
  if (!webm && head !== 'OggS' && head !== 'RIFF') return { ok: false, error: '소리 데이터가 아닙니다' };
  const dir = path.join(require('os').tmpdir(), 'priming-rec');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const fp = path.join(dir, `rec_${Date.now()}.${head === 'RIFF' ? 'wav' : head === 'OggS' ? 'ogg' : 'webm'}`);
  try { fs.writeFileSync(fp, b); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, path: fp, bytes: b.length };
});
// 🎙 음성 덮어쓰기(Lab · Vrew 「음성 덮어쓰기」) — 고른 **한 문장**의 음성을 내가 가진 녹음 파일로 바꾼다.
//   args = { shortsNum, items:[{groupNum, sentIdx}], path?(시험 · 없으면 파일 고르기), clear?(true = 덮어쓰기 해제) }
//   녹음은 24kHz 모노 WAV 새 파일(`<번호>_o<지문>.wav` — Ctrl+Z 가 옛 소리로)로 바꿔 tts-N 에 두고 원본 녹음은 그대로 둔다 ·
//   쉼 줄이기·배속은 새 소리에서 다시 만들고(옛 사본·단어 정렬은 비운다) · 「다시 변환」·만들기가 이 음성을 덮지 않는다(해제 = 음성을 비워 TTS 가 다시 채운다)
ipcMain.handle('clip-voice-overwrite', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const wipe = (s) => { delete s.quiet; delete s.wt; };
  if (args.clear) {
    undoPush('덮어쓴 음성 해제');
    let n = 0; for (const s of sents) { if (!s.voiceOwn) continue; delete s.voiceOwn; s.ttsAudioPath = null; s.ttsDurationSec = null; wipe(s); n++; }
    log(`🎙 덮어쓴 음성 해제 — 문장 ${n}개 (음성 단계를 다시 돌리면 목소리로 채워집니다)`);
    storeActive(); syncSnapshotNow();
    return { ok: true, cleared: n, dto: P.toDTO(S.parsed) };
  }
  // 여러 문장(v1.0.54 · 로이 「6·7번을 고르면 작동 안 한다」) — 대본 순서로 · 파일 수 = 문장 수면 이름 순서대로 하나씩 · 파일 하나면 쉼 자리에서 나눈다
  const order = new Map(_phoneFlat(pr).map((x, i) => [x.s, i]));
  sents.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  let srcs = Array.isArray(args.paths) ? args.paths.slice() : (args.path ? [args.path] : null);
  if (!srcs) {
    const r = await dialog.showOpenDialog(win, { title: sents.length > 1 ? `녹음 파일 — 고른 클립 ${sents.length}개(파일 ${sents.length}개 = 이름 순서대로 · 파일 1개 = 쉼 자리에서 나눔)` : '녹음 파일', properties: sents.length > 1 ? ['openFile', 'multiSelections'] : ['openFile'], filters: [{ name: '녹음 파일', extensions: require('./core/phone-recv').AUDIO_EXT.filter((x) => x !== 'qta') }] });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true, dto: P.toDTO(S.parsed) };
    srcs = r.filePaths;
  }
  srcs.sort((a, b) => path.basename(a).localeCompare(path.basename(b), 'ko', { numeric: true }));
  const label = (src) => (args.fromMic ? '마이크 녹음' : path.basename(src));
  const tmpRec = path.join(require('os').tmpdir(), 'priming-rec');
  const dropMic = (src) => { if (args.fromMic && path.dirname(src) === tmpRec) { try { fs.rmSync(src, { force: true }); } catch {} } };   // 임시 녹음은 tts-N 에 옮겼으니 지운다
  if (sents.length === 1) {
    if (srcs.length !== 1) return { ok: false, error: '클립 하나에는 녹음 파일 하나를 고르세요', dto: P.toDTO(S.parsed) };
    const r = await _ownVoiceFromFile(pr, sents[0], srcs[0], { trim: args.trim, label: label(srcs[0]) });
    dropMic(srcs[0]);
    return { ...r, n: r.ok ? 1 : 0, dto: P.toDTO(S.parsed) };
  }
  let pairs = null, split = null;
  if (srcs.length === sents.length) pairs = sents.map((s, i) => ({ s, src: srcs[i], label: label(srcs[i]) }));
  else if (srcs.length === 1) {
    const ff = require('./core/media-utils').getFfmpegPath(); const QT = require('./core/quiet-trim');
    const pcm = await QT.decodePcm(srcs[0], ff);
    if (!pcm) return { ok: false, error: '이 파일을 소리로 읽지 못했습니다', dto: P.toDTO(S.parsed) };
    const sp = QT.splitAtPauses(pcm, 24000, sents.map((s) => String(s.text || '').replace(/\s+/g, '').length));
    if (!sp) return { ok: false, error: `녹음에서 문장 사이 쉼을 ${sents.length - 1}곳 찾지 못했습니다 — 문장 사이를 조금(0.3초쯤) 쉬어 녹음하거나, 클립마다 파일을 따로 고르세요`, dto: P.toDTO(S.parsed) };
    try { fs.mkdirSync(tmpRec, { recursive: true }); } catch {}
    const stamp = Date.now();
    pairs = sp.pieces.map((pc, i) => { const fp = path.join(tmpRec, `split_${stamp}_${i + 1}.wav`); fs.writeFileSync(fp, QT.wavOf(pc, 24000)); return { s: sents[i], src: fp, label: `${label(srcs[0])} (${i + 1}/${sents.length})`, tmp: true }; });
    split = sp.cutsSec;
  } else return { ok: false, error: `고른 클립 ${sents.length}개에 녹음 파일 ${srcs.length}개입니다 — 파일을 클립 수만큼 고르거나(이름 순서대로 넣음) 한 파일만 고르세요(쉼 자리에서 나눔)`, dto: P.toDTO(S.parsed) };
  undoPush(`음성 덮어쓰기 ${pairs.length}개`);   // 한 번의 Ctrl+Z 로 모두 되돌린다
  const res = [];
  for (const pp of pairs) {
    const r = await _ownVoiceFromFile(pr, pp.s, pp.src, { trim: args.trim, label: pp.label, noUndo: true });
    res.push({ num: pp.s.num, ...r });
    if (pp.tmp) { try { fs.rmSync(pp.src, { force: true }); } catch {} }
  }
  for (const x of srcs) dropMic(x);
  const okN = res.filter((x) => x.ok).length, bad = res.filter((x) => !x.ok);
  if (split) log(`🎙 녹음 하나를 쉼 ${split.length}곳(${split.map((x) => x.toFixed(1) + '초').join(' · ')})에서 나눠 클립 ${okN}개에 넣었습니다`);
  return { ok: okN > 0, n: okN, failed: bad.map((x) => `컷${x.num}: ${x.error}`), split, dur: res.reduce((m, x) => m + (x.dur || 0), 0), trimmed: 0, error: okN ? null : (bad[0] && bad[0].error), dto: P.toDTO(S.parsed) };
});
// 🎙 내 녹음 파일 → 그 문장 음성(한 길 — 파일 고르기 · 🎤 마이크 · 📱 핸드폰 모두 여기를 거친다 · v1.0.53 에 핸들러에서 뽑음)
//   24kHz 모노로 읽고 → ✂ 앞뒤 무음만 자른다(녹음 버튼을 누른 뒤·끄기 전의 빈 소리 · 사이 쉼은 그대로 · 판정은 quiet-trim 한 곳) → 새 WAV `<번호>_o<지문>.wav`
//   o = { trim?(false = 자르지 않음), label(로그용), noUndo?(되돌리기 기록은 부른 쪽이 한 번) } → { ok, dur, trimmed } | { ok:false, error }
async function _ownVoiceFromFile(pr, s, src, o = {}) {
  if (!src || !fs.existsSync(src)) return { ok: false, error: '파일을 찾을 수 없습니다' };
  const ff = require('./core/media-utils').getFfmpegPath();
  if (!ff || !fs.existsSync(ff)) return { ok: false, error: 'ffmpeg 를 쓸 수 없습니다' };
  const st = fs.statSync(src);
  const hash = require('crypto').createHash('sha1').update(src + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex').slice(0, 8);
  const dir = shortsDirs(S.outRoot, pr.shortsNum).tts;
  const out = path.join(dir, `${s.num}_o${hash}.wav`);
  const QT = require('./core/quiet-trim');
  let pcm = await QT.decodePcm(src, ff);
  if (!pcm || pcm.length < 24000 * 0.05) return { ok: false, error: pcm ? '소리가 거의 없는 파일입니다' : '이 파일을 소리로 읽지 못했습니다' };
  let trimmed = 0;
  if (o.trim !== false) { const t = QT.trimEdges(pcm, 24000); if (t) { pcm = t.pcm; trimmed = t.removedSec; } }
  const dur = pcm.length / 24000;
  try { fs.mkdirSync(dir, { recursive: true }); const tmp = out + '.tmp'; fs.writeFileSync(tmp, QT.wavOf(pcm, 24000)); fs.renameSync(tmp, out); }
  catch (e) { return { ok: false, error: '녹음을 저장하지 못했습니다: ' + e.message }; }
  if (!o.noUndo) undoPush('음성 덮어쓰기');   // 여러 개를 한꺼번에 넣는 곳은 앞에서 한 번만
  s.ttsAudioPath = out; s.ttsDurationSec = dur; s.voiceOwn = true; delete s.quiet; delete s.wt;
  log(`🎙 컷${s.num} 음성을 내 녹음으로 덮어씀 — ${o.label || path.basename(src)} (${dur.toFixed(1)}초${trimmed > 0.05 ? ` · 앞뒤 무음 ${trimmed.toFixed(1)}초 자름` : ''})`);
  storeActive(); syncSnapshotNow();
  return { ok: true, dur, trimmed };
}
// 📱 핸드폰에서 받기(v1.0.53 · 로이 2026-11-17) — core/phone-recv 가 같은 Wi-Fi 에 작은 페이지를 열고(QR) 핸드폰이 녹음을 올린다.
//   받은 파일은 _ownVoiceFromFile 한 길로 · 대상 = 문장 id(편집으로 번호가 밀려도 같은 문장) · 대본이 바뀌면 받지 않는다(다른 대본에 들어가지 않게)
//   🧪 E2E(PM_UI_SMOKE)는 127.0.0.1 에만 연다(시험 때 Windows 방화벽 창이 뜨지 않게)
let _phone = null;   // { srv, scriptPath, shortsNum, sentId, autoNext, done[], queue:[문장 id]|null(여러 클립을 골랐을 때 그 차례만 · v1.0.54) }
function _phoneFlat(pr) { return pr.groups.flatMap((g) => pr.getSentencesOfGroup(g).map((s, i) => ({ s, groupNum: g.num, sentIdx: i }))); }
function _phoneTarget() {   // 롱폼 세계에서 부를 것 → { pr, s, groupNum, sentIdx } | { error }
  if (!_phone) return { error: '받기 창이 닫혔습니다' };
  if (!S.parsed || S.parsed.kind === 'book' || S.scriptPath !== _phone.scriptPath) return { error: 'PC 에서 다른 대본으로 바뀌었습니다 — PC 받기 창을 다시 여세요' };
  const pr = S.parsed.projects.find((p) => p.shortsNum === _phone.shortsNum); if (!pr) return { error: '편을 찾을 수 없습니다' };
  const hit = _phoneFlat(pr).find((x) => x.s.id === _phone.sentId);
  return hit ? { pr, ...hit } : { error: '받을 클립을 찾지 못했습니다 — PC 에서 클립을 다시 고르세요' };
}
const _phoneInfo = (t) => ({ groupNum: t.groupNum, sentIdx: t.sentIdx, num: t.s.num, text: String(t.s.text || ''), own: !!t.s.voiceOwn });
function _phoneState() {
  return WORLD.run('longform', () => { const t = _phoneTarget(); if (t.error) return { ok: false, error: t.error }; const q = _phone.queue; return { ok: true, ..._phoneInfo(t), done: _phone.done.slice(-20), qi: q ? q.indexOf(t.s.id) + 1 : null, qn: q ? q.length : null }; });
}
async function _phoneOnFile({ path: fp, name, bytes }) {
  return WORLD.run('longform', async () => {
    const t = _phoneTarget(); if (t.error) return { ok: false, error: t.error };
    const r = await _ownVoiceFromFile(t.pr, t.s, fp, { label: '📱 핸드폰 ' + name + ' (' + (bytes / 1048576).toFixed(1) + 'MB)' });
    if (!r.ok) return r;
    const snip = (x) => { const q = String(x || '').replace(/\s+/g, ' ').trim(); return '「' + (q.length > 14 ? q.slice(0, 14) + '…' : q) + '」'; };
    const line = `${snip(t.s.text)} · ${r.dur.toFixed(1)}초`;
    _phone.done.push(line);
    let next = null;
    if (_phone.autoNext) {
      const fl = _phoneFlat(t.pr);
      if (_phone.queue) { const qi = _phone.queue.indexOf(t.s.id); const nid = qi >= 0 ? _phone.queue[qi + 1] : null; next = nid ? fl.find((x) => x.s.id === nid) || null : null; }
      else { const i = fl.findIndex((x) => x.s === t.s); next = i >= 0 ? fl[i + 1] || null : null; }
      if (next) _phone.sentId = next.s.id;
    }
    const nt = _phoneTarget(); const target = nt.error ? null : _phoneInfo(nt);
    try { if (win && !win.isDestroyed()) win.webContents.send('phone-recv-got', { ok: true, num: t.s.num, got: { groupNum: t.groupNum, sentIdx: t.sentIdx }, dur: r.dur, trimmed: r.trimmed, name, target, last: !!(_phone.autoNext && !next), dto: P.toDTO(S.parsed) }); } catch {}
    return { ok: true, msg: `${snip(t.s.text)}에 넣었습니다 (${r.dur.toFixed(1)}초${r.trimmed > 0.05 ? ` · 앞뒤 무음 ${r.trimmed.toFixed(1)}초 자름` : ''})${_phone.autoNext && !next ? (_phone.queue ? ' — 고른 클립을 모두 받았습니다' : ' — 마지막 클립입니다') : ''}`, state: _phoneState() };
  });
}
function _phoneStop() { if (_phone && _phone.srv) { try { _phone.srv.stop(); } catch {} } _phone = null; }
ipcMain.handle('phone-recv-start', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const s = _sentAt(c.pr, args.groupNum, args.sentIdx); if (!s) return { ok: false, error: '고른 클립이 없습니다' };
  const PR = require('./core/phone-recv');
  const smoke = !!process.env.PM_UI_SMOKE;
  const addrs = smoke ? [{ ip: '127.0.0.1', name: '시험', kind: 'lan' }] : PR.lanAddrs();
  if (!addrs.length) return { ok: false, error: '이 PC 가 Wi-Fi·랜에 연결돼 있지 않습니다 — 핸드폰과 같은 Wi-Fi 에 연결한 뒤 다시 여세요' };
  if (!_phone || !_phone.srv || !_phone.srv.running) {
    const srv = PR.createPhoneRecv({ host: smoke ? '127.0.0.1' : '0.0.0.0', getState: _phoneState, onFile: _phoneOnFile, log,
      onIdleStop: () => { _phone = null; try { if (win && !win.isDestroyed()) win.webContents.send('phone-recv-got', { ok: false, closed: true }); } catch {} } });
    try { await srv.start(); } catch (e) { return { ok: false, error: '받기 서버를 열지 못했습니다: ' + e.message }; }
    _phone = { srv, done: [] };
    log(`📱 핸드폰 받기 열림 — ${addrs.map((a) => a.ip).join(' · ')} :${srv.port} (창을 닫으면 닫힙니다)`);
  }
  // 여러 클립을 골랐으면 그 문장들만 대본 순서로 차례를 돈다(v1.0.54)
  const fl = _phoneFlat(c.pr); const ids = new Set();
  for (const it of args.items || []) { const x = _sentAt(c.pr, it.groupNum, it.sentIdx); if (x) ids.add(x.id); }
  const queue = ids.size > 1 ? fl.filter((x) => ids.has(x.s.id)).map((x) => x.s.id) : null;
  Object.assign(_phone, { scriptPath: S.scriptPath, shortsNum: c.pr.shortsNum, sentId: queue ? queue[0] : s.id, autoNext: args.autoNext !== false, queue });
  const urls = addrs.map((a) => ({ ...a, url: _phone.srv.url(a.ip) }));
  const t = _phoneTarget();
  return { ok: true, urls, qrSvg: require('./core/qr').qrSvg(urls[0].url), target: t.error ? null : _phoneInfo(t), queue: queue ? queue.map((id) => { const x = fl.find((y) => y.s.id === id); return { groupNum: x.groupNum, sentIdx: x.sentIdx }; }) : null };
});
ipcMain.handle('phone-recv-target', async (_e, args = {}) => {
  if (!_phone) return { ok: false, error: '받기 창이 닫혔습니다' };
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const s = _sentAt(c.pr, args.groupNum, args.sentIdx); if (!s) return { ok: false, error: '고른 클립이 없습니다' };
  Object.assign(_phone, { scriptPath: S.scriptPath, shortsNum: c.pr.shortsNum, sentId: s.id });
  if (args.autoNext != null) _phone.autoNext = !!args.autoNext;
  const t = _phoneTarget();
  return { ok: true, target: t.error ? null : _phoneInfo(t) };
});
ipcMain.handle('phone-recv-stop', async () => { const was = !!_phone; _phoneStop(); if (was) log('📱 핸드폰 받기 닫힘'); return { ok: true }; });
// 🔇 기본 노이즈 줄이기(Lab · 남은 기능 ②) — 고른 클립이 든 문장의 소리에 ffmpeg afftdn 을 굽는다(s.denoise 0~3 · 0 = 끔).
//   args = { shortsNum, items:[{groupNum, sentIdx}], level } · 음성 파일은 건드리지 않는다 — .vrew 를 만들 때 문장 MP3 사본에 구워진다(볼륨과 같은 길) · Ctrl+Z 한 번
ipcMain.handle('clip-denoise', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr; const CEf = require('./core/clip-effects');
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const lv = CEf.normDenoise(args.level);
  undoPush(lv ? '노이즈 줄이기' : '노이즈 줄이기 끄기');
  for (const s of sents) { if (lv) s.denoise = lv; else delete s.denoise; }
  log(`🔇 노이즈 줄이기 ${lv ? CEf.DENOISE[lv].label : '끔'} — 문장 ${sents.length}개`);
  storeActive(); syncSnapshotNow(); pushDtoUpdate();
  return { ok: true, level: lv, count: sents.length, dto: P.toDTO(S.parsed) };
});
ipcMain.handle('clip-volume', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const CEf = require('./core/clip-effects');
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return { ok: false, error: '고른 클립이 없습니다', dto: P.toDTO(S.parsed) };
  const v = CEf.normVol(args.vol);   // null = 기본(1)
  undoPush(v == null ? '볼륨 되돌리기' : '볼륨 조절');
  for (const s of sents) { if (v == null) delete s.vol; else s.vol = v; }
  log(`🔉 볼륨 ${v == null ? '기본(100%)으로' : Math.round(v * 100) + '%'} — 문장 ${sents.length}개`);
  storeActive(); syncSnapshotNow();
  return { ok: true, vol: v, count: sents.length, dto: P.toDTO(S.parsed) };
});
ipcMain.handle('tts-sentences', (_e, args = {}) => enqueueTtsJob('클립 음성 변환', async () => {
  { const _b = gpuBusyReason(); if (_b) { log(`⚠ ${_b} 중에는 음성변환을 할 수 없습니다. 끝난 뒤 다시 시도하세요.`); return currentDTO(); } }
  const c = _clipCtx(args.shortsNum); if (c.error) throw new Error(c.error);
  const pr = c.pr;
  const seen = new Set(); const sents = [];
  for (const it of args.items || []) { const s = _sentAt(pr, it.groupNum, it.sentIdx); if (s && !seen.has(s.id)) { seen.add(s.id); sents.push(s); } }
  if (!sents.length) return P.toDTO(S.parsed);
  const preset = scriptVoicePreset(resolvePreset(args.presetName || null), pr);   // 🎙 대본 목소리(클립 목소리는 fillTtsList 가 문장마다)
  if (!preset) throw new Error('프리셋을 찾을 수 없습니다.');
  const { mgr, ok } = await P.makeTtsManager(log, preset);
  if (!ok) throw new Error(`TTS 엔진 '${TtsEngines.resolveEngine(preset)}' 미가동 (서버 또는 API 키 확인)`);
  const roll = !!args.roll;
  const usePreset = roll ? { ...preset, seed: Math.floor(Math.random() * 1e9) } : preset;
  const sp = (args.speed && Number(args.speed) > 0) ? Number(args.speed) : 1.0;
  resetWorkAbort();
  log(roll ? `🎲 클립 음성 새로 뽑기 (${sents.length}문장 · ${voiceLabel(preset)} → 시드 ${usePreset.seed} · 이 문장들만 톤이 달라집니다)`
    : `🎤 클립 음성 다시 만들기 (${sents.length}문장 · ${voiceLabel(preset)} · 채널 시드 그대로)`);
  await P.fillTtsList(sents, usePreset, mgr, shortsDirs(S.outRoot, pr.shortsNum).tts, log, () => S.abort, sp, '클립', pushDtoUpdate, true);
  try { await mgr.stop(); } catch {}
  pushDtoUpdate(); syncSnapshotNow();
  return P.toDTO(S.parsed);
}));

// ⤒ 그룹 합치기 — 이 그룹을 **앞 그룹에** 합친다 = 앞 그림을 여기까지 이어 쓴다(로이 2026-09-24).
//   앞 그룹의 그림·영상·프롬프트가 이긴다(core/group-merge). 이 그룹 자신의 그림 파일은 번호 정리 때 치워진다
//   (media-N 안의 것만 — 사용자가 밖에서 첨부한 원본은 건드리지 않는다). 음성은 문장 것이라 그대로 산다.
//   ⚠ 대본(.md)은 바꾸지 않는다 — ✂ 분할과 같다(대본이 그대로면 작업본 이어받기가 구조를 유지하고,
//     대본을 고치면 새로 파싱돼 풀린다). 영구히 두려면 대본에 `> 🖼️ 이미지: 이어서` 를 쓴다.
// 🎨 자막 서식 — 줄·글자 범위에 서식을 얹거나 지운다(2026-09-25 로이: 브루 자막 서식 창과 같은 기능을).
//   targets = [{ shortsNum, groupNum, sentIdx, from, to }] — 여러 줄을 한 번에(고른 줄들). from/to 는 **문장 글자 위치**.
//   patch = 서식 조각(core/caption-format normPatch) · clear = true(전부 지우기) | ['키', …](그 키만).
//   ⚠ 대본(.md)은 바꾸지 않는다 — 서식은 작업본에 저장된다(자막 글이 같으면 대본을 다시 읽어도 되살아난다).
ipcMain.handle('set-caption-format', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '대본을 먼저 여세요.' };
  const CFm = require('./core/caption-format');
  const targets = Array.isArray(args.targets) ? args.targets : [];
  // 🌐 모든 자막(v0.6.87) — 문장마다 써 넣지 않고 대본 서식(pr.capAll)에 둔다 → 새로 쓴 문장도 저절로 같은 서식.
  //   같은 키의 문장 덮어쓰기는 지운다(「전부 같게」) · clear = 대본 서식 지우기(true = 문장 덮어쓰기까지 전부)
  if (args.all) {
    const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum) || S.parsed.projects[0];
    if (!pr) return { ok: false, error: '편을 찾을 수 없습니다.' };
    undoPush('자막 서식(모든 자막)', { coalesce: true });
    const keys = args.clear ? (Array.isArray(args.clear) ? args.clear : null) : Object.keys(args.patch || {});
    if (args.clear) {
      if (keys) { const m = { ...(pr.capAll || {}) }; for (const k of keys) delete m[k]; pr.capAll = CFm.mergeAll(m, {}) || undefined; } else delete pr.capAll;
      if (!pr.capAll) delete pr.capAll;
    } else { const m = CFm.mergeAll(pr.capAll, args.patch || {}); if (m) pr.capAll = m; else delete pr.capAll; }
    for (const sen of pr.sentences) {
      if (!sen.capSpans) continue;
      const L = String(sen.text || '').length;
      const next = CFm.clearSpan(sen.capSpans, L, 0, L, keys && keys.length ? keys : null);
      sen.capSpans = next.length ? next : undefined;
    }
    storeActive(); pushDtoUpdate();
    return { ok: true, count: pr.sentences.length, all: true, dto: P.toDTO(S.parsed) };
  }
  const _u = undoPush('자막 서식', { coalesce: true });
  let n = 0;
  for (const t of targets) {
    const pr = S.parsed.projects.find((p) => p.shortsNum === t.shortsNum);
    const g = pr && pr.groups.find((x) => x.num === t.groupNum);
    const ss = g ? pr.getSentencesOfGroup(g) : [];
    const sen = ss[Number(t.sentIdx)];
    if (!sen) continue;
    const L = String(sen.text || '').length;
    const from = Math.max(0, Math.min(L, Math.floor(Number(t.from) || 0)));
    const to = Math.max(from, Math.min(L, Math.floor(t.to == null ? L : Number(t.to))));
    if (!(to > from)) continue;
    let next;
    if (args.clear) next = CFm.clearSpan(sen.capSpans, L, from, to, Array.isArray(args.clear) ? args.clear : null);
    else next = CFm.applySpan(sen.capSpans, L, from, to, args.patch || {});
    sen.capSpans = next.length ? next : undefined;
    n++;
  }
  if (!n) { undoDrop(_u); return { ok: false, error: '서식을 줄 자막을 찾지 못했습니다(대본이 그새 바뀌었을 수 있습니다).' }; }
  storeActive(); pushDtoUpdate();
  return { ok: true, count: n, dto: P.toDTO(S.parsed) };
});
// 이 대본의 줄별 서식을 전부 지운다(채널 기본 서식으로)
ipcMain.handle('clear-all-caption-formats', () => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false };
  undoPush('줄별 자막 서식 모두 지우기');
  let n = 0;
  for (const pr of S.parsed.projects) { delete pr.capAll; for (const sen of pr.sentences) if (sen.capSpans) { sen.capSpans = undefined; n++; } }   // 🌐 「모든 자막」 서식도
  storeActive(); pushDtoUpdate();
  log(`🎨 줄별 자막 서식 ${n}문장을 지웠습니다 — 채널 기본 서식으로 돌아갑니다`);
  return { ok: true, count: n, dto: P.toDTO(S.parsed) };
});
// ⤢ 고른 줄의 서식을 **대본 전체 자막**에 — 한 줄을 다듬어 보고 마음에 들면 전부 같게(로이 2026-09-25).
//   다른 줄의 기존 덮어쓰기는 지우고 이 서식 하나로 맞춘다(섞이면 「전체를 같게」가 아니다). 채널 기본 서식은 그대로.
ipcMain.handle('apply-caption-format-all', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') return { ok: false, error: '대본을 먼저 여세요.' };
  const CFm = require('./core/caption-format');
  const patch = CFm.normPatch(args.patch || {});
  if (!Object.keys(patch).length) return { ok: false, error: '고른 줄에 따로 준 서식이 없습니다 — 채널 기본 서식을 바꾸려면 ⚙ 채널편집 → 📝 자막·분할' };
  undoPush('자막 서식 전체에 적용');
  let n = 0;
  // 🌐 v0.6.87 — 문장마다 써 넣지 않고 대본 서식(pr.capAll)으로 → 나중에 쓴 문장도 같은 서식. 문장 덮어쓰기는 지운다(「이 서식 하나로」)
  for (const pr of S.parsed.projects) {
    const m = CFm.mergeAll(pr.capAll, patch); if (m) pr.capAll = m;
    for (const sen of pr.sentences) { sen.capSpans = undefined; if (String(sen.text || '').length) n++; }
  }
  storeActive(); pushDtoUpdate();
  log(`⤢ 자막 서식을 전체 ${n}문장에 적용했습니다 (${Object.keys(patch).join('·')})`);
  return { ok: true, count: n, dto: P.toDTO(S.parsed) };
});
// 글꼴 — Vrew 가 쓰는 글꼴 목록(앱·사용자·Vrew 설치본·Vrew 캐시). 미리보기는 변환한 ttf 를 base64 로 보낸다.
ipcMain.handle('list-caption-fonts', () => {
  try { return { ok: true, fonts: require('./core/font-store').listFonts().map((x) => ({ vrewName: x.vrewName, label: x.label, family: x.family, weight: x.weight, src: x.src })) }; }
  catch (e) { return { ok: false, error: e.message, fonts: [] }; }
});
ipcMain.handle('caption-font-data', (_e, vrewName) => {
  try {
    const c = require('./core/font-store').convertedFile(String(vrewName || ''));
    if (!c) return { ok: false, error: '이 PC 에 없는 글꼴입니다' };
    return { ok: true, family: c.family, data: fs.readFileSync(c.file).toString('base64') };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('add-caption-font', async () => {
  const r = await dialog.showOpenDialog(win, { title: '자막 글꼴 추가 (ttf · otf · woff2)', properties: ['openFile', 'multiSelections'], filters: [{ name: '글꼴', extensions: ['ttf', 'otf', 'woff2'] }] });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  const added = [], errors = [];
  for (const fp of r.filePaths) {
    try { added.push(require('./core/font-store').addUserFont(fp)); } catch (e) { errors.push(`${path.basename(fp)}: ${e.message}`); }
  }
  if (added.length) log(`🔤 자막 글꼴 추가 — ${added.map((a) => a.label + ' ' + a.weight).join(', ')}`);
  if (errors.length) log(`⚠ 글꼴 추가 실패 — ${errors.join(' / ')}`);
  return { ok: added.length > 0, added, errors };
});
// 저장된 서식(Vrew 의 「저장된 서식」 — 최대 18개) — 이 PC 에 저장한다.
const CAP_FMT_FILE = path.join(os.homedir(), '.priming-maker', 'caption-formats.json');
ipcMain.handle('get-saved-cap-formats', () => {
  try { const j = JSON.parse(fs.readFileSync(CAP_FMT_FILE, 'utf8')); return Array.isArray(j) ? j : []; } catch (_) { return []; }
});
ipcMain.handle('set-saved-cap-formats', (_e, list) => {
  const CFm = require('./core/caption-format');
  const clean = (Array.isArray(list) ? list : []).slice(0, 18).map((x, i) => ({ id: String((x && x.id) || ('f' + Date.now() + i)), name: String((x && x.name) || ('서식 ' + (i + 1))).slice(0, 30), fmt: CFm.normPatch(x && x.fmt) }));
  try { fs.mkdirSync(path.dirname(CAP_FMT_FILE), { recursive: true }); fs.writeFileSync(CAP_FMT_FILE, JSON.stringify(clean, null, 1), 'utf8'); return { ok: true, list: clean }; }
  catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('merge-group', (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const idx = pr.groups.findIndex((g) => g.num === groupNum);
  if (idx < 0) throw new Error('그룹을 찾을 수 없습니다.');
  const cur = pr.groups[idx];
  const prevG = pr.groups[idx - 1];
  const lostImg = !!(cur.imagePath && prevG && prevG.imagePath);
  // 앞 그룹이 이기므로 버려지는 뒤 그룹 파일 — media-N 안에서 만든 것만 지운다(사용자 첨부 원본은 그대로)
  const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
  const orphans = [];
  if (prevG && cur.imagePath && prevG.imagePath && cur.imagePath !== prevG.imagePath) orphans.push(cur.imagePath);
  if (prevG && cur.videoPath && prevG.videoPath && cur.videoPath !== prevG.videoPath) orphans.push(cur.videoPath);
  const _u = undoPush('그룹 합치기');
  const r = require('./core/group-merge').mergeIntoPrev(pr, idx);
  if (!r.ok) undoDrop(_u);
  if (!r.ok) {
    throw new Error(r.reason === 'no-prev' ? '첫 그룹은 합칠 앞 그룹이 없습니다.'
      : r.reason === 'cross-intro' ? '도입부와 본론은 합칠 수 없습니다(도입부는 영상 범위·재배치의 기준입니다).'
      : '합치지 못했습니다: ' + r.reason);
  }
  // 남겨 두면 뒤 그룹 번호의 옛 그림(NN.png)이 폴더에 떠돌아 엉뚱한 그룹 것으로 오해된다
  for (const f of orphans) { if (_inDir(f, mediaDir)) _toTrash(f); }   // ↶ 되돌리기가 되살릴 수 있게 휴지통으로
  try { renumberMediaFiles(pr, mediaDir); } catch {}
  storeActive(); dtoByReply();
  log(`⤒ ${prLabel(pr)} G${groupNum} → G${groupNum - 1} 에 합침 — G${groupNum - 1} 그림을 이어 씁니다`
    + (lostImg ? ` · G${groupNum} 의 그림은 쓰지 않습니다` : '') + ` (그룹 ${pr.groups.length}개)`);
  return P.toDTO(S.parsed);
});

// 🖼 적용 범위 — 그룹 그림이 편 문장 from~to(1부터, 끝 포함)를 덮게 한다(Vrew 「적용 범위 변경」·범위 막대 끌기).
//   범위에 들어온 그룹은 남은 문장으로 줄어들고, 통째로 덮인 그룹은 사라진다. 떨어져 나간 문장은 새 이미지 필요 그룹.
ipcMain.handle('set-visual-range', (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const idx = pr.groups.findIndex((g) => g.num === groupNum);
  if (idx < 0) throw new Error('그룹을 찾을 수 없습니다.');
  const G = pr.groups[idx];
  const _u = undoPush('그림 적용 범위');
  const r = require('./core/group-merge').setVisualRange(pr, idx, Number(args.from) - 1, Number(args.to) - 1);
  if (!r.ok || r.unchanged) undoDrop(_u);
  if (!r.ok) {
    throw new Error(r.reason === 'no-overlap' ? '범위가 이 그림의 원래 문장과 겹쳐야 합니다.'
      : r.reason === 'bad-range' ? '문장 번호 범위가 올바르지 않습니다.' : '범위를 바꾸지 못했습니다: ' + r.reason);
  }
  if (r.unchanged) return P.toDTO(S.parsed);
  // 사라진 그룹의 그림·영상 — media-N 안에서 만든 것만 지운다(사용자 첨부 원본은 그대로)
  const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
  const keep = new Set(pr.groups.flatMap((g) => [g.imagePath, g.videoPath]).filter(Boolean));
  let lost = 0;
  for (const g of r.removed) for (const f of [g.imagePath, g.videoPath]) {
    if (!f || keep.has(f)) continue;
    lost++;
    if (_inDir(f, mediaDir)) _toTrash(f);   // 지우지 않고 휴지통으로 — ↶ 되돌리기가 되살린다
  }
  try { renumberMediaFiles(pr, mediaDir); } catch {}
  storeActive(); pushDtoUpdate();
  const ord = new Map(); let k = 0; for (const g of pr.groups) for (const id of g.sentenceIds) ord.set(id, ++k);
  const nG = pr.groups.indexOf(G) + 1;
  const _er = require('./core/visual-span').effRange(pr, pr.groups.indexOf(G));
  log(`🖼 ${prLabel(pr)} G${groupNum} 그림 범위 → 문장 ${_er ? _er.a + 1 : '?'}~${_er ? _er.b + 1 : '?'} (이제 G${nG})`
    + (G.visSpan ? ' · 자기 그룹 밖은 **아래층**으로 깝니다(그 사이 그룹의 그림은 그대로 위에 · 그림 없는 그룹엔 이 그림이 보입니다)' : '')
    + (r.removed.length ? ` · 덮인 그룹 ${r.removed.length}개 사라짐${lost ? `(그림 ${lost}개 안 씀)` : ''}` : '')
    + (r.orphans ? ` · 떨어져 나간 문장은 새 그룹 ${r.orphans}개(새 이미지 필요)` : '') + ` (그룹 ${pr.groups.length}개)`);
  return P.toDTO(S.parsed);
});

// 그룹 분할 — TTS 길이 절반(균형)에 가장 가까운 문장 경계에서 2개로.
//   🔒 그림·영상은 **나뉜 두 그룹 모두에 유지**(로이 2026-09-29 — 「나누기를 하더라도 빈 공간이 없게」): 앞 그룹이 원래 그룹을 그대로
//   이어받고(그림·영상·프롬프트) 그 그림을 뒤 그룹 끝까지 **이어 깐다**(visSpan — 영상도 끊기지 않고 이어 재생).
//   뒤 그룹은 프롬프트만 물려받아 「덮인 그룹」이 된다 — 새 그림이 필요하면 그 그룹의 🔄 로 만든다(자동으로는 만들지 않는다).
//   다른 그룹의 프롬프트·자산은 절대 건드리지 않음(같은 Group 객체 유지). 미디어 파일은 새 num 에 맞춰 정렬.
ipcMain.handle('split-group', (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { shortsNum, groupNum } = args;
  const pr = S.parsed.projects.find((p) => p.shortsNum === shortsNum);
  if (!pr) throw new Error('편을 찾을 수 없습니다.');
  const { Group, finalizeGroupIds } = require('./core/project-model');
  const idx = pr.groups.findIndex((g) => g.num === groupNum);
  if (idx < 0) throw new Error('그룹을 찾을 수 없습니다.');
  const g = pr.groups[idx];
  const sents = pr.getSentencesOfGroup(g);
  if (sents.length < 2) throw new Error('이 그룹은 문장이 1개라 나눌 수 없습니다 (대본에서 문장을 더 나눠주세요).');
  // 균형 분할 — 누적 TTS 가 전체의 절반에 가장 가까운 경계
  const total = sents.reduce((a, s) => a + (s.ttsDurationSec || 0), 0);
  let acc = 0, best = 1, bestDiff = Infinity;
  for (let i = 1; i < sents.length; i++) {
    acc += (sents[i - 1].ttsDurationSec || 0);
    const diff = Math.abs(acc - total / 2);
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  }
  undoPush('그룹 분할');
  const { firstS, secondS, had: _had } = _splitGroupCore(pr, idx, best);
  storeActive(); dtoByReply();
  const t1 = firstS.reduce((a, s) => a + (s.ttsDurationSec || 0), 0);
  const t2 = secondS.reduce((a, s) => a + (s.ttsDurationSec || 0), 0);
  log(`✂ ${prLabel(pr)} G${groupNum}(${total.toFixed(1)}초) → 2그룹 분할 (${t1.toFixed(1)}+${t2.toFixed(1)}초, ${firstS.length}+${secondS.length}문장)`
    + (_had ? ` · 그림·영상은 G${groupNum + 1} 끝까지 그대로 이어 씁니다(G${groupNum + 1} 에 새 그림이 필요하면 그 그룹의 🔄)` : ' · 두 그룹 모두 아직 그림 없음'));
  return P.toDTO(S.parsed);
});
// ✏ 그룹 이름 바꾸기(v0.7.74 · 로이 「그룹 나누기로 생긴 그룹의 이름을 정할 수 있어야」) — 그룹 머리의 이름(= 유튜브 챕터 이름의 바탕)을 고친다.
//   이름은 작업본(.smproj)에만 저장된다 — 대본(.md)의 `###` 제목은 안 바꾼다(그룹 나누기가 .md 에 제목을 안 쓰는 것과 같다). 되돌리기 한 번.
ipcMain.handle('set-group-title', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind === 'book') throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects.find((p) => p.shortsNum === args.shortsNum);
  const g = pr && pr.groups.find((x) => x.num === args.groupNum);
  if (!g) throw new Error('그룹을 찾을 수 없습니다.');
  const t = String(args.title == null ? '' : args.title).replace(/\s+/g, ' ').trim().slice(0, 80);
  if ((g.phase || '') === t) return P.toDTO(S.parsed);
  undoPush('그룹 이름');
  g.phase = t; g.title = t;
  storeActive(); dtoByReply();
  log(`✏ ${prLabel(pr)} G${g.num} 이름 → ${t ? '「' + t + '」' : '(빈칸)'} (유튜브 챕터 이름의 바탕 · Ctrl+Z 되돌리기)`);
  return P.toDTO(S.parsed);
});
// ✂ 그룹을 문장 경계 best(앞 조각 문장 수)에서 둘로 — split-group · split-group-at 공용(되돌리기·저장·DTO 는 호출자). 그림·영상 규칙은 위 split-group 설명 그대로.
function _splitGroupCore(pr, idx, best, opts = {}) {
  const { Group, finalizeGroupIds } = require('./core/project-model');
  const g = pr.groups[idx];
  const sents = pr.getSentencesOfGroup(g);
  const firstS = sents.slice(0, best), secondS = sents.slice(best);
  const ng = new Group({ num: 0, sentenceIds: secondS.map((s) => s.id) });
  ng.phase = opts.blankTitle ? '' : g.phase; ng.title = opts.blankTitle ? '' : g.phase; ng.h2Title = g.h2Title || null; ng.isIntro = g.isIntro;   // 🏷 blankTitle = 그룹 나누기로 생긴 새 그룹의 이름은 빈칸(브루 「씬 나누기」 · v0.7.72 — 유튜브 챕터는 앞 챕터에 붙는다)
  ng.imagePrompt = g.imagePrompt || null; ng.videoPrompt = g.videoPrompt || null; ng.motionNote = g.motionNote || null;   // 🔄 로 새로 그릴 때 쓸 것
  ng.imagePath = null; ng.videoPath = null; ng.imageStatus = null; ng.videoStatus = null;
  ng.isI2V = false; ng.mode = g.mode || 'motion';
  const _had = !!((g.imagePath && fs.existsSync(g.imagePath)) || (g.videoPath && fs.existsSync(g.videoPath)));
  g.sentenceIds = firstS.map((s) => s.id);   // 앞 조각 = 원래 그룹 그대로(그림·영상·프롬프트·보기 설정 유지)
  if (_had && !opts.noExtend) {
    const lastId = secondS[secondS.length - 1].id;
    const ordNow = new Map(); pr.sentences.forEach((s, i) => ordNow.set(s.id, i));
    const cur = g.visSpan && g.visSpan.endId;
    if (!cur || !(ordNow.get(cur) > ordNow.get(lastId))) g.visSpan = { ...(g.visSpan || {}), endId: lastId, soft: true };   // 뒤 조각 끝까지 이어 깔기 — 🪶 soft: 뒤 그룹이 자기 그림을 가지면 그 앞에서 멈춘다(v0.5.90)
  }
  pr.groups.splice(idx + 1, 0, ng);   // 원본 뒤에 새 그룹 하나(나머지 그대로)
  pr.groups.forEach((gg, i) => { gg.num = i + 1; });  // 재번호
  finalizeGroupIds(pr.groups, pr.sentences);          // sentence.groupId 재지정
  try { renumberMediaFiles(pr, shortsDirs(S.outRoot, pr.shortsNum).media); } catch {}
  return { firstS, secondS, had: _had };
}

// ✂ 그룹 나누기(v0.7.71 · 로이 「브루처럼 클립 사이에서 씬 나누기」) — 고른 클립 **바로 뒤**에서 그룹을 둘로. 문장 경계면 그대로 나누고,
//   문장 한가운데(줄 경계)면 그 문장을 줄에서 둘로 나눈 뒤(대본 .md 도 함께 · 음성은 쉼에서 자른다 — 붙여넣기와 같은 길) 그 경계에서 나눈다.
//   그림·영상 = 앞 그룹이 그대로 이어받고 뒤 그룹 끝까지 이어 깐다(split-group 과 같다). 되돌리기 한 번.
ipcMain.handle('split-group-at', async (_e, args = {}) => {
  const _sw = _stopwatch('그룹 나누기');
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const list = _clipSents(pr, [args.at]);
  if (!list || !list.length) return { ok: false, error: '클립을 찾을 수 없습니다 — 다시 골라 주세요.' };
  const j = list[0];
  const li = Math.floor(Number(args.at.after));
  if (!(li >= 0 && li < j.lines.length)) return { ok: false, error: '나눌 자리를 찾을 수 없습니다.' };
  const isLast = li >= j.lines.length - 1;
  const g0 = pr.groups.find((x) => x.sentenceIds.includes(j.s.id));
  const gi0 = g0.sentenceIds.indexOf(j.s.id);
  if (isLast && gi0 >= g0.sentenceIds.length - 1) return { ok: false, error: '그룹의 마지막 클립 뒤에서는 나눌 수 없습니다 — 나눌 자리 바로 앞의 클립을 고르세요.' };
  let hs = null;
  if (!isLast) {
    const headParts = j.lines.slice(0, li + 1).map((l) => l.t), tailParts = j.lines.slice(li + 1).map((l) => l.t);
    const texts = [_endMark(headParts.join(' ').trim()), tailParts.join(' ').trim()];
    const plan = _planMdEdits(pr, [{ idx: j.idx, text: texts.join(' '), n: 2 }]);
    if (!plan.ok) return plan;
    const _u = undoPush('그룹 나누기', { md: true });
    try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
    const made = plan.outs.get(j.idx);
    const used = new Set(pr.sentences.map((x) => x.id));
    const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
    let pieces = null, lost = 0;
    try {
      pieces = await _linePieces(j.s, j.lines, path.join(ttsDir, '.clip-tmp')).catch(() => null);
      hs = _mkSent(made[0], j.s, used); if (j.s.chapterMark) hs.chapterMark = j.s.chapterMark;
      hs.capBreaks = _fixedBreaks(hs.text, headParts);
      const gh = pieces ? await _joinPieces(pieces.slice(0, li + 1), ttsDir, String(j.s.num)) : null;
      if (gh) Object.assign(hs, { ttsAudioPath: gh.file, ttsDurationSec: gh.dur, ttsStatus: 'done' }); else lost++;
      const ts = _mkSent(made[1], j.s, used);
      ts.capBreaks = _fixedBreaks(ts.text, tailParts);
      const gt = pieces ? await _joinPieces(pieces.slice(li + 1), ttsDir, String(j.s.num)) : null;
      if (gt) Object.assign(ts, { ttsAudioPath: gt.file, ttsDurationSec: gt.dur, ttsStatus: 'done' }); else lost++;
      pr.sentences.splice(pr.sentences.indexOf(j.s), 1, hs, ts);
      g0.sentenceIds.splice(gi0, 1, hs.id, ts.id);
    } finally { _rmTemps(pieces); try { fs.rmSync(path.join(ttsDir, '.clip-tmp'), { recursive: true, force: true }); } catch {} }
    pr.sentences.forEach((x, i) => { x.num = i + 1; });
    require('./core/project-model').finalizeGroupIds(pr.groups, pr.sentences);
    require('./core/visual-span').remapSpanIds(pr, new Map([[j.s.id, hs.id]]));
    require('./core/overlay-layers').remapIds(pr, new Map([[j.s.id, hs.id]]));
    if (lost) log(`⚠ 그룹 나누기 — 음성 ${lost}문장은 다시 만들어야 합니다(🎤)`);
  } else undoPush('그룹 나누기');
  const gIdx = pr.groups.indexOf(g0);
  const best = g0.sentenceIds.indexOf(isLast ? j.s.id : hs.id) + 1;
  const num0 = g0.num;
  _sw('문장·음성');
  const r = _splitGroupCore(pr, gIdx, best, { blankTitle: true });
  _sw('그룹 나누기');
  _afterClipOp(pr, null);
  _sw('마무리');
  log(`✂ ${prLabel(pr)} G${num0} → G${num0}·G${num0 + 1} 그룹 나누기 (${r.firstS.length}+${r.secondS.length}문장${isLast ? '' : ' · 문장 한가운데를 줄에서 나눔 · 대본(.md) 갱신'} · 새 그룹 이름은 빈칸)`
    + (r.had ? ` · 그림·영상은 G${num0 + 1} 끝까지 그대로 이어 씁니다(G${num0 + 1} 에 새 그림이 필요하면 그 그룹의 🔄)` : ' · 두 그룹 모두 아직 그림 없음') + ' (Ctrl+Z 되돌리기)');
  const _dto = P.toDTO(S.parsed); _sw('DTO'); _sw.done();
  return { ok: true, dto: _dto, groupNum: num0 + 1, firstSentence: pr.sentences.findIndex((x) => x.id === r.secondS[0].id) };
});

// 🖼 카드 클립 만들기(v1.0.17 · 로이 2026-10-29 「전체 화면 해설카드는 1개의 클립」) — 자리 없는 **해설** 카드가 가리킨 문장들만으로 그룹 하나를 만들고(앞 A · 카드 N · 뒤 B — add-media-clip 과 같은 방식),
//   그 그룹의 그림을 카드 그림(MP4 와 같은 ASS 엔진으로 그린 PNG · <출력>/_card/)으로 한다. 카드 클립이 된 카드는 MP4·① 미리보기가 따로 그리지 않는다(screen-cards.clipGroupOf).
//   args { shortsNum, line? } — line 이 있으면 그 대본 줄의 카드만, 없으면 아직 클립이 아닌 해설 카드 전부. 문장이 여러 그룹에 걸치거나 이어지지 않으면 그 카드만 건너뛴다(알린다). 되돌리기 한 번.
ipcMain.handle('card-clip-make', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  if (!Array.isArray(pr.screenCards) || !pr.screenCards.length) return { ok: false, error: '이 대본에는 📜 화면카드 줄이 없습니다.' };
  const SC = require('./core/screen-cards'), VR = require('./core/vrew-render');
  let todo = SC.previewCards(pr, pr.screenCards).cards.filter((x) => x.eligible && !x.clip);
  if (args.line != null) todo = todo.filter((x) => x.line === Number(args.line));
  if (!todo.length) return { ok: true, made: 0, skipped: [], dto: P.toDTO(S.parsed) };
  const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
  const cardDir = path.join(S.outRoot, SC.CARD_DIR);
  const order = []; for (const g of pr.groups) for (const id of g.sentenceIds) order.push(id);
  const _u = undoPush('카드 클립 만들기');
  UNDO.batch = true;
  let made = 0; const skipped = [];
  try {
    for (const card of todo.sort((a, b) => b.s0 - a.s0)) {   // 뒤에서부터 — 앞 카드의 문장 위치가 그대로
      const tag = `대본 ${card.line}줄 해설 카드`;
      const ids = order.slice(card.s0, card.s1 + 1);
      const A = pr.groups.find((x) => x.sentenceIds.includes(ids[0]));
      const k = A ? A.sentenceIds.indexOf(ids[0]) : -1;
      if (!A || k < 0 || A.sentenceIds.slice(k, k + ids.length).join('|') !== ids.join('|')) { skipped.push(`${tag} — 가리킨 문장이 한 그룹 안에 이어져 있지 않습니다(그룹 하나 안에 두세요)`); continue; }
      const hash = require('crypto').createHash('sha1').update(JSON.stringify([card.orig, card.trans, card.lang || ''])).digest('hex').slice(0, 8);
      const png = path.join(cardDir, `해설_${hash}.png`);
      const rr = await VR.renderCardStill(card, png);
      if (!rr.ok) { skipped.push(`${tag} — ${rr.error}`); continue; }
      const gIdx = pr.groups.indexOf(A), len0 = A.sentenceIds.length, n = ids.length;
      const src0 = { imagePath: A.imagePath, videoPath: A.videoPath, userImage: A._userImage, userVideo: A._userVideo };   // 뒤 그룹이 이어 갖도록 — 카드가 맨 앞이면 N 이 곧 A 라서 바꾸기 전에 잡아 둔다
      if (k + n < len0) _splitGroupCore(pr, gIdx, k + n, { blankTitle: true, noExtend: true });   // A(…카드) | B
      let N = A;
      if (k > 0) { _splitGroupCore(pr, gIdx, k, { blankTitle: true, noExtend: true }); N = pr.groups[gIdx + 1]; }   // A | N(카드) | B
      const B = k + n < len0 ? pr.groups[gIdx + (k > 0 ? 2 : 1)] : null;
      N.imagePrompt = null; N.videoPrompt = null; N.motionNote = null; N.imagePath = null; N.videoPath = null; N.imageStatus = null; N.videoStatus = null;
      if (k === 0) { N.phase = A.phase; N.title = A.title; }
      if (B) {   // 뒤 그룹이 앞 그림·영상을 복사해 이어 갖는다(빈 공간이 없게 · 한 파일을 두 그룹이 쓰지 않게)
        for (const key of ['imagePath', 'videoPath']) {
          const src = src0[key]; if (!src || !fs.existsSync(src)) continue;
          try {
            fs.mkdirSync(mediaDir, { recursive: true });
            const ext = path.extname(src);
            const dst = P.claimPath(path.join(mediaDir, '_dup' + Date.now().toString(36) + ext), null, [ext]);
            fs.copyFileSync(src, dst);
            B[key] = dst;
            if (key === 'imagePath') { B.imageStatus = 'done'; if (src0.userImage) B._userImage = _visKey(dst); } else { B.videoStatus = 'done'; B.videoCleared = false; if (src0.userVideo) B._userVideo = _visKey(dst); }
          } catch (e) { log('⚠ 카드 클립 — 뒤 그룹에 앞 그림을 복사하지 못했습니다: ' + e.message); }
        }
      }
      _softenCoverOf(pr, N);
      N.imagePath = png; N.imageStatus = 'done'; N.imageCleared = false; N._userImage = _visKey(png);   // 사람이 넣은 그림과 같이 — 기계 판정·다시 그리기 제외
      made++;
      log(`🖼 ${prLabel(pr)} ${tag} → 전용 클립(새 그룹) · 문장 ${n}개${B ? ' · 뒤 그룹은 앞 그림을 복사해 이어 갖습니다' : ''}`);
    }
    try { renumberMediaFiles(pr, mediaDir); } catch {}
    UNDO.batch = false;
    if (!made) { undoDrop(_u); } else _afterClipOp(pr, null);
    for (const w of skipped) log('⚠ 카드 클립 — ' + w);
    return { ok: true, made, skipped, dto: P.toDTO(S.parsed) };
  } catch (e) {
    UNDO.batch = false;
    log('⚠ 카드 클립 만들기 오류: ' + ((e && e.message) || e) + ' — 중간까지 바뀌었을 수 있습니다(Ctrl+Z 로 되돌리세요)');
    return { ok: false, error: String((e && e.message) || e) };
  } finally { UNDO.batch = false; }
});

// 🖼🎬 이미지 클립 · 비디오 클립(v0.7.72 · 로이 「브루처럼 — 파일을 고르면 그것을 넣은 그룹이 생긴다」) — 고른 클립 **바로 뒤**에 새 클립(문장 「새 클립입니다.」 — 바로 고친다) **한 개짜리 새 그룹**을 만들고
//   고른 그림·영상 파일을 그 그룹에 넣는다. 클립이 그룹 한가운데면 그룹이 앞(A) · 새 그룹(N) · 뒤(B) 셋이 된다 — **뒤 그룹(B)은 A 의 그림·영상을 복사해 가진다**(빈 공간이 없게 · 로이 2026-09-29).
//   파일은 복사하지 않고 원본을 가리킨다(그림 첨부와 같다 — 지우지 않는다). 대본(.md)·그룹·음성 모두 되돌리기 한 번(UNDO.batch).
const NEW_CLIP_TEXT = '새 클립입니다.';
ipcMain.handle('add-media-clip', async (_e, args = {}) => {
  let kind = args.kind === 'video' ? 'video' : 'image';
  const anyKind = args.kind === 'any';   // 「이미지 • 비디오 클립 추가하기」 창의 전체 탭 — 대화상자에 둘 다 · 종류는 확장자로
  const c0 = _clipCtx(args.shortsNum); if (c0.error) return { ok: false, error: c0.error };
  const j0 = _clipSents(c0.pr, [args.at]);
  if (!j0 || !j0.length) return { ok: false, error: '클립을 찾을 수 없습니다 — 다시 골라 주세요.' };
  let fp = typeof args.file === 'string' && args.file ? args.file : null;
  if (!fp) {
    let defaultPath; try { const d = shortsDirs(S.outRoot, args.shortsNum); if (d && d.media) { fs.mkdirSync(d.media, { recursive: true }); defaultPath = d.media; } } catch {}
    const r = await dialog.showOpenDialog(win, {
      defaultPath, properties: ['openFile'],
      filters: anyKind ? [{ name: '이미지·비디오', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'mov', 'webm', 'm4v'] }] : kind === 'video' ? [{ name: '비디오', extensions: ['mp4', 'mov', 'webm', 'm4v'] }] : [{ name: '이미지', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: true, canceled: true };
    fp = r.filePaths[0];
  }
  if (!fs.existsSync(fp)) return { ok: false, error: '파일을 찾지 못했습니다: ' + fp };
  { const ext = path.extname(fp).toLowerCase(); if (/^\.(mp4|mov|webm|m4v)$/.test(ext)) kind = 'video'; else if (/^\.(png|jpe?g|webp|gif)$/.test(ext)) kind = 'image'; else return { ok: false, error: '그림·영상 파일이 아닙니다: ' + path.basename(fp) }; }   // 파일 종류가 이긴다(창에서 고른 파일)
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };   // 대화상자가 떠 있는 동안 대본이 바뀌었을 수 있다
  const pr = c.pr;
  const j = _clipSents(pr, [args.at]);
  if (!j || !j.length) return { ok: false, error: '클립을 찾을 수 없습니다(대본이 그새 바뀌었습니다) — 다시 골라 주세요.' };
  const _u = undoPush('클립 추가(그림·영상)', { md: true });
  UNDO.batch = true;
  try {
    const T = NEW_CLIP_TEXT;
    const rr = await _pasteClips({ shortsNum: args.shortsNum, at: args.at, chunks: [{ text: T, parts: [T], audio: null, dur: null, speaker: j[0].s.speaker || null, isIntro: !!j[0].s.isIntro }] });
    if (!rr || !rr.ok) { UNDO.batch = false; undoDrop(_u); return rr || { ok: false, error: '클립을 만들지 못했습니다.' }; }
    const ns = pr.sentences[rr.firstSentence];
    const mediaDir = shortsDirs(S.outRoot, pr.shortsNum).media;
    const A = pr.groups.find((x) => x.sentenceIds.includes(ns.id));
    const gIdx = pr.groups.indexOf(A);
    const k = A.sentenceIds.indexOf(ns.id), len0 = A.sentenceIds.length;
    if (k < len0 - 1) _splitGroupCore(pr, gIdx, k + 1, { blankTitle: true, noExtend: true });   // A(…ns) | B
    let N = A;
    if (k > 0) { _splitGroupCore(pr, gIdx, k, { blankTitle: true, noExtend: true }); N = pr.groups[gIdx + 1]; }   // A | N(ns) | B
    const B = k < len0 - 1 ? pr.groups[gIdx + (k > 0 ? 2 : 1)] : null;
    // 새 그룹은 이름도 프롬프트도 비어 있다 — 파일이 그림이다
    N.imagePrompt = null; N.videoPrompt = null; N.motionNote = null; N.imagePath = null; N.videoPath = null; N.imageStatus = null; N.videoStatus = null;
    if (k === 0) { N.phase = A.phase; N.title = A.title; }   // (맨 앞이면 N 이 곧 A — 이름 유지)
    if (B) {   // 뒤 그룹이 앞 그림·영상을 이어 갖게(복사 — 번호 바꾸기가 파일을 옮기므로 한 파일을 두 그룹이 쓰지 않게)
      for (const key of ['imagePath', 'videoPath']) {
        const src = A[key];
        if (!src || !fs.existsSync(src)) continue;
        try {
          fs.mkdirSync(mediaDir, { recursive: true });
          const ext = path.extname(src);
          const dst = P.claimPath(path.join(mediaDir, '_dup' + Date.now().toString(36) + ext), null, [ext]);
          fs.copyFileSync(src, dst);
          B[key] = dst;
          if (key === 'imagePath') { B.imageStatus = 'done'; if (A._userImage) B._userImage = _visKey(dst); } else { B.videoStatus = 'done'; B.videoCleared = false; if (A._userVideo) B._userVideo = _visKey(dst); }
        } catch (e) { log('⚠ 클립 추가 — 뒤 그룹에 앞 그림을 복사하지 못했습니다: ' + e.message); }
      }
    }
    // 고른 파일 = 새 그룹의 그림/영상 (원본을 가리킨다)
    //   ⚠ 「이미지 • 비디오 클립 추가하기」 창의 「내 이미지」는 이 대본 출력 폴더(media-N) 안의 그룹 그림일 수 있다 — 그대로 가리키면 두 그룹이 한 파일을 쓰고
    //     번호 정리(renumberMediaFiles)가 옮긴다 → 그 안의 파일이면 사본을 만든다(v1.0.63 · B 그룹 복사와 같은 방식)
    try {
      const md0 = path.resolve(mediaDir).toLowerCase() + path.sep;
      if (path.resolve(fp).toLowerCase().startsWith(md0)) {
        const ext = path.extname(fp);
        const dst = P.claimPath(path.join(mediaDir, '_pick' + Date.now().toString(36) + ext), null, [ext]);
        fs.copyFileSync(fp, dst); fp = dst;
      }
    } catch (e) { log('⚠ 클립 추가 — 고른 그림의 사본을 만들지 못해 원본을 가리킵니다: ' + e.message); }
    _softenCoverOf(pr, N);
    _dropVtrim(N); if (kind === 'video') { N.videoPath = fp; N.videoStatus = 'done'; N.videoCleared = false; N._userVideo = _visKey(fp); }
    else { N.imagePath = fp; N.imageStatus = 'done'; N.imageCleared = false; N._userImage = _visKey(fp); }
    try { renumberMediaFiles(pr, mediaDir); } catch {}
    UNDO.batch = false;
    _afterClipOp(pr, null);
    const gn = pr.groups.indexOf(N) + 1;
    log(`${kind === 'video' ? '🎬' : '🖼'} ${prLabel(pr)} 클립 ${args.at.after != null ? '' : ''}뒤에 ${kind === 'video' ? '비디오' : '이미지'} 클립 — 새 그룹 G${gn}(${path.basename(fp)}) · 문장 「${T}」는 바로 고치세요${B ? ` · 뒤 그룹 G${gn + 1} 은 앞 그림·영상을 복사해 이어 갖습니다` : ''} (Ctrl+Z 되돌리기)`);
    return { ok: true, dto: P.toDTO(S.parsed), groupNum: gn, firstSentence: pr.sentences.indexOf(ns), kind };
  } catch (e) {
    UNDO.batch = false;
    log('⚠ 클립 추가(그림·영상) 오류: ' + ((e && e.message) || e) + ' — 중간까지 바뀌었을 수 있습니다(Ctrl+Z 로 되돌리세요)');
    return { ok: false, error: String((e && e.message) || e) };
  } finally { UNDO.batch = false; }
});

// ➕ 그룹 추가(v0.7.71 · 로이 「브루 씬 추가 — 클릭한 그룹 아래 새 그룹」) — 고른 그룹 **바로 아래**에 문장 하나짜리 새 그룹. 문장은 자리표시 글(대본 .md 에도 들어간다)이라 바로 고치게 한다.
//   그림·영상·프롬프트는 비어 있다(새 그룹이 이어받지 않는다) — 이미지 프롬프트를 쓰거나 첨부하면 된다 · 음성은 🎤 · 되돌리기 한 번.
const NEW_GROUP_TEXT = '새 그룹의 문장입니다.';
ipcMain.handle('add-group', async (_e, args = {}) => {
  const c = _clipCtx(args.shortsNum); if (c.error) return { ok: false, error: c.error };
  const pr = c.pr;
  const g = pr.groups.find((x) => x.num === args.groupNum);
  if (!g) return { ok: false, error: '그룹을 찾을 수 없습니다.' };
  const last = pr.sentences.find((x) => x.id === g.sentenceIds[g.sentenceIds.length - 1]);
  if (!last) return { ok: false, error: '그룹의 마지막 문장을 찾을 수 없습니다.' };
  const head = String(last.text).trim();
  if (!_END_P.test(head)) return { ok: false, error: '그룹의 마지막 문장 끝에 문장 부호(. ? !)가 없어 새 그룹을 붙일 수 없습니다 — 문장 끝에 마침표를 찍어 주세요.' };
  const idx = pr.sentences.indexOf(last);
  const plan = _planMdEdits(pr, [{ idx, text: head + ' ' + NEW_GROUP_TEXT, n: 2 }]);
  if (!plan.ok) return plan;
  const _u = undoPush('그룹 추가', { md: true });
  try { writeScriptAtomic(S.scriptPath, plan.raw); } catch (e) { undoDrop(_u); return { ok: false, error: '대본 파일을 저장하지 못했습니다: ' + e.message }; }
  const made = plan.outs.get(idx);
  const used = new Set(pr.sentences.map((x) => x.id));
  const ns = _mkSent(made[1], { isIntro: g.isIntro }, used);
  const { Group } = require('./core/project-model');
  const ng = new Group({ num: 0, sentenceIds: [ns.id] });
  ng.phase = g.phase; ng.title = g.phase; ng.h2Title = g.h2Title || null; ng.isIntro = g.isIntro; ng.mode = g.mode || 'motion';
  ng.imagePrompt = null; ng.videoPrompt = null; ng.motionNote = null;
  ng.imagePath = null; ng.videoPath = null; ng.imageStatus = null; ng.videoStatus = null; ng.isI2V = false;
  pr.sentences.splice(idx + 1, 0, ns);
  pr.groups.splice(pr.groups.indexOf(g) + 1, 0, ng);
  _afterClipOp(pr, null);
  const nn = pr.groups.indexOf(ng) + 1;
  log(`➕ ${prLabel(pr)} G${g.num} 아래에 새 그룹 G${nn} — 문장 「${NEW_GROUP_TEXT}」(대본 .md 에도 들어갔습니다 · 바로 고치세요) · 그림·프롬프트·음성은 비어 있습니다 (Ctrl+Z 되돌리기)`);
  return { ok: true, dto: P.toDTO(S.parsed), groupNum: nn, firstSentence: pr.sentences.indexOf(ns) };
});

// ✍ 프롬프트 자동 작성 — Claude API 하나(v0.7.94 · 옛 provider: ollama/gemini 는 무시)
//   mode: 'fill'(기본 — 빈 칸만 채움) · 'image'(🔁 이미지 프롬프트 다시 쓰기) · 'video'(🔁 영상 프롬프트 다시 쓰기)
//   groups: 그룹 번호 목록(체크박스로 고른 그룹) — 없으면 image = 전체 그룹 · video = 영상 범위/방식 그룹
ipcMain.handle('generate-prompts-api', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const { styleName = '', fromNum = null, toNum = null } = args;
  const mode = args.mode === 'image' || args.mode === 'video' ? args.mode : 'fill';
  if (!require('./core/claude-api').available()) throw new Error('Claude API 키가 없습니다 — ⚙ 설정 → 🔑 API 키에 넣으세요.');
  resetWorkAbort();
  const callAnswer = (req) => PromptIO.callLlmTextApi('claude', '', req, { log, label: '프롬프트' });
  const _pr0 = S.parsed.projects[0];
  const _vm = VSel.matcher((_pr0 && _pr0.groups) || [], args.vidSel, fromNum, toNum);
  const _inRange = (g) => _vm(g.num);
  const pick = Array.isArray(args.groups) && args.groups.length ? new Set(args.groups.map(Number)) : null;
  let includeFn;
  if (mode === 'image') includeFn = (g) => (pick ? pick.has(g.num) : true);
  else if (mode === 'video') includeFn = (g) => (pick ? pick.has(g.num) : _inRange(g));
  // 빈 프롬프트만 채움 — 이미지는 모든 그룹, i2v(영상)는 '영상 범위' 그룹만(롱폼=도입부). 이미 있는 것은 덮어쓰지 않는다.
  else includeFn = (g) => (!g.imagePrompt || !g.imagePrompt.trim()) || (_inRange(g) && (!g.videoPrompt || !g.videoPrompt.trim()));
  const n = S.parsed.projects.reduce((k, pr) => k + pr.groups.filter(includeFn).length, 0);
  const what = mode === 'image' ? '🔁 이미지 프롬프트 다시 쓰기' : mode === 'video' ? '🔁 영상 프롬프트 다시 쓰기' : '✍ 빈 프롬프트 채우기';
  if (!n) { log(`${what} — 대상 그룹이 없습니다`); return P.toDTO(S.parsed); }
  log(`🤖 [Claude] ${what} — ${n}개 그룹${pick ? '(고른 그룹)' : ''} (${require('./core/claude-api').cfg().model})`);
  if (mode !== 'fill') undoPush(what);   // 덮어쓰기 — Ctrl+Z 로 옛 프롬프트로
  const r = await generatePromptsChunked(S.parsed.projects, { styleName, includeFn, only: mode === 'fill' ? '' : mode }, callAnswer, log);
  if (mode === 'image') for (const pr of S.parsed.projects) for (const g of pr.groups) if (includeFn(g) && g.imagePrompt) g.imagePromptStale = false;
  if (r.groups > 0) {
    log(`📥 [Claude] 적용 — ${r.groups}개 그룹 (🖼 ${r.img} · 🎬 ${r.vid})${mode === 'image' ? ' · 그림은 그대로입니다 — 새 프롬프트로 그리려면 그룹의 🔄' : ''}`);
    if (r.sanitized.length) { log(`🛡 안전 치환 ${r.sanitized.length}건`); }
    scheduleAutoSave();
  } else {
    log('⚠ [Claude] 응답에서 프롬프트를 인식하지 못했습니다');
  }
  return P.toDTO(S.parsed);
});

// 모드 전환 — 모드별로 보관된 대본을 활성화(재파싱·초기화 없음). 롱폼/출판 대본은 독립.
ipcMain.handle('set-mode', (_e, args = {}) => {
  storeActive();                 // 지금 보던 세계의 작업물 보관
  const nm = normMode(args.mode);
  WORLD.setView(nm);             // 이 순간부터 화면을 따르는 호출은 새 세계로 간다 — 돌고 있는 작업은 자기 세계에 그대로 남는다
  return WORLD.run(nm, () => {
    syncActiveToS();             // 그 세계 활성 항목 → 미러(재파싱 없음)
    writeWorkspace();
    log(`↔ 모드 전환: ${nm}${S.parsed ? '' : ' (이 모드 대본 없음 — 대본을 여세요)'}`);
    return { dto: currentDTO(), queue: queueDTO() };
  });
});

// GPU 뮤텍스: 보이스디자인 중엔 음성변환·제작을 막는다(한 번에 하나만 GPU 무겁게).
//   ⚠ 이 함수는 tts-build·tts-group·runMakeAllCore 가 부른다 — 지우면 셋이 런타임 즉사(2026-08-20 계열 사고).
function gpuBusyReason() {
  if (S.voiceDesignActive) return '보이스디자인';
  return null;
}


// ── 출판(POD) — MD 원고 → 내지·표지 PDF ─────────────────────────────
// 다중 파일 원고: S.parsed._files = [{path, kind, startLine, lineCount}] (결합 라인 오프셋).
//   필수파일(메타·부속물) + 회차 .md N개 → 한 권. 편집은 결합 라인 → 원본 파일 역매핑.
function isMultiBook() { return !!(S.parsed && Array.isArray(S.parsed._files) && S.parsed._files.length > 1); }
function bookFilePaths() {
  if (S.parsed && Array.isArray(S.parsed._files)) return S.parsed._files.map((f) => f.path);
  return S.scriptPath ? [S.scriptPath] : [];
}
// 메타·부속물 편집 대상 파일 — 필수(essential) 파일 우선, 없으면 첫 파일.
function bookEssentialPath() {
  if (S.parsed && Array.isArray(S.parsed._files)) {
    const e = S.parsed._files.find((f) => f.kind === 'essential');
    return (e || S.parsed._files[0]).path;
  }
  return S.scriptPath;
}
// 원고 파일들 재파싱(다중=재합침) — 편집·섹션 토글 후 항상 이걸로 갱신.
function rebuildBook() {
  _bookRebuiltAt = Date.now();
  const BK = require('./core/parsers/book-parser');
  const paths = bookFilePaths();
  if (!paths.length) return currentDTO();
  const prevCover = S.parsed && S.parsed.coverImagePath;
  const prevPages = S.parsed && S.parsed._lastPages;
  const prevCoverCheck = S.parsed && S.parsed._coverCheck;   // 이미지 치수(imgW·imgH)를 이어 가야 bookDTO 가 지금 설정으로 다시 잰다(예전엔 메타를 고칠 때마다 판정이 사라졌다)
  const files = paths.map((p) => ({ path: p, text: fs.readFileSync(p, 'utf8') }));
  S.parsed = BK.parseBookFiles(files, path.basename(paths[0]).replace(/\.md$/i, ''));
  if (prevCover) S.parsed.coverImagePath = prevCover;
  if (prevPages) S.parsed._lastPages = prevPages;
  if (prevCover && prevCoverCheck) S.parsed._coverCheck = prevCoverCheck;
  storeActive();
  return currentDTO();
}
// (단일 파일 전용) 원고 텍스트 재파싱 + 파일 저장
function applyBookText(text) {
  if (isMultiBook()) { log('⚠ 다중 파일 원고 — 전체 텍스트 일괄 수정은 지원하지 않습니다. 미리보기에서 문단을 클릭해 수정하세요.'); return currentDTO(); }
  const fallback = S.scriptPath ? path.basename(S.scriptPath).replace(/\.md$/i, '') : '책';
  if (S.scriptPath) { try { writeScriptAtomic(S.scriptPath, text); } catch (e) { log('원고 저장 실패: ' + e.message); } }
  return rebuildBook();
}
function bookScriptText() {
  // 다중 파일이면 원본들을 파일 배너와 함께 이어붙여 반환(읽기 전용 참고용)
  if (isMultiBook()) {
    return S.parsed._files.map((f) => {
      let t = ''; try { t = fs.readFileSync(f.path, 'utf8'); } catch (_) {}
      return `<!-- ═══ 파일: ${path.basename(f.path)} (읽기 전용 — 수정은 미리보기 문단 클릭) ═══ -->\n${t}`;
    }).join('\n\n');
  }
  try { return fs.readFileSync(S.scriptPath, 'utf8'); } catch { return ''; }
}
// 출판 조판 옵션 — 렌더러가 넘긴 layout 을 활성 항목 settings 에 보관(워크스페이스 영속).
function rememberBookLayout(layout) {
  const it = activeItem();
  if (it && layout) { it.settings = { ...(it.settings || {}), book: { ...((it.settings || {}).book || {}), ...layout } }; writeWorkspace(); }
}
// 📝 글꼴에 없는 글자 경고(삼국지 R12) — 조판 HTML 의 보이는 글자 중 글꼴 사슬(KoPub → Noto Serif KR → 나눔명조 → 바탕 → 한자 보강)
//   어디에도 없는 글자는 시스템 대체 글꼴(고딕)로 튀어 한 글자만 굵게 보인다. 같은 목록이면 다시 알리지 않는다(미리보기는 고칠 때마다 조판한다).
// 📏 제목 길이 기준(title-fit) — 머리글(전체 회목 사용 시)·목차에 안 들어가는 회목을 조판 때 알린다. 같은 목록이면 다시 알리지 않는다.
let _titleWarnSig = '';
function bookTitleFit(layoutOpts) {
  const TF = require('./core/book/title-fit');
  const HB = require('./core/book/html-builder');
  const { o } = HB.resolveBookOptions(S.parsed, layoutOpts);
  return TF.analyze(S.parsed, o, path.join(__dirname, 'assets', 'fonts', 'book'), { excluded: layoutOpts.excluded || [], chapterExcluded: HB.chapterExcluded });
}
function warnLongTitles(layoutOpts, label) {
  try {
    const TF = require('./core/book/title-fit');
    const fit = bookTitleFit(layoutOpts);
    const ws = TF.warnings(fit);
    const sig = ws.join('|');
    if (sig === _titleWarnSig) return fit;
    _titleWarnSig = sig;
    for (const w of ws) log(w + (label ? ` (${label})` : ''));
    return fit;
  } catch (_) { return null; }
}
let _footnoteWarnSig = '';
// 각주 번호 중복·정의 없는 참조를 조판 때 로그로 — 같은 내용은 한 번만(R20 · 로이 2026-10-01 「전부 진행」)
function warnFootnotes(label) {
  try {
    if (!S.parsed || S.parsed.kind !== 'book') return;
    const F = require('./core/book/footnote-check');
    const w = F.warnings(F.footnoteIssues(S.parsed)).filter((x) => !x.startsWith('ℹ'));
    const sig = w.join('|');
    if (sig === _footnoteWarnSig) return;
    _footnoteWarnSig = sig;
    for (const x of w) log(x + (label ? ` (${label})` : ''));
  } catch (_) {}
}
let _glyphWarnSig = '';
let _lastGlyph = null;
let _fontFileWarnSig = null;
// 선언했는데 설치 폴더에 없는 동봉 글꼴 — 조용히 시스템 대체(고딕)로 넘어가지 않게(삼국지 R15). 같은 목록은 한 번만 알린다.
function warnMissingFontFiles(label) {
  try {
    const miss = require('./core/book/pdf-builder').missingBundledFonts();
    const sig = miss.join(',');
    if (sig === _fontFileWarnSig) return miss;
    _fontFileWarnSig = sig;
    if (miss.length) log(`⚠ 동봉 글꼴 파일 없음: ${miss.join(', ')} — 이 앱의 설치 폴더(${path.join(__dirname, 'assets', 'fonts', 'book')})에 없어 시스템 대체 글꼴로 조판됩니다(한자가 고딕으로 튈 수 있음). 앱을 한 번 더 껐다 켜서 업데이트를 받아 보세요${label ? ` (${label})` : ''}`);
    return miss;
  } catch (_) { return []; }
}
function warnMissingGlyphs(html, label) {
  try {
    const G = require('./core/book/glyph-check');
    // 🔑 판정 기준 = 지금 실행 중인 앱의 폴더(__dirname)에 실제로 있는 글꼴 파일. 못 읽는 글꼴이 있으면 「누락 0」이라 하지 않는다.
    const r = G.missingGlyphs(G.visibleText(html), G.defaultChain(path.join(__dirname, 'assets', 'fonts', 'book')));
    const unread = (r.unreadable || []);
    _lastGlyph = r;   // 출고 전 점검이 마지막 조판의 결과를 쓴다
    const sig = r.missing.map((m) => m.cp).join(',') + '|' + unread.join(',');
    if (sig === _glyphWarnSig) return r;
    _glyphWarnSig = sig;
    if (r.missing.length) log(G.formatWarning(r) + (label ? ` (${label})` : ''));
    else if (unread.length) log(`ℹ 글꼴 확인 불완전 — 읽지 못한 글꼴: ${unread.join(', ')} (읽은 글꼴 안에서는 누락 글자 없음)`);
    else if (r.checked) log(`✓ 글꼴 확인 — 원고의 비ASCII 글자 ${r.checked}종이 모두 글꼴 목록 안에서 해결됩니다`);
    return r;
  } catch (_) { return null; }
}
// 🖼 표지 계획 한 곳 — 표지 PDF 와 **미리보기 첫 화면(표지 펼침면)** 이 같은 입력을 쓴다(미리보기 = 실제 PDF 에 들어갈 모습).
//   이미지(첨부) 유무 · 표지 문구 섹션(구조 탭에서 체크 해제한 것 제외) · 앞표지 글 얹기 · ISBN 바코드. 아무것도 없으면 표지가 없다.
function bookCoverPlan(layoutOpts, meta, log) {
  const imagePath = (S.parsed.coverImagePath && fs.existsSync(S.parsed.coverImagePath)) ? S.parsed.coverImagePath : null;
  const covers = (S.parsed.covers || []).filter((s) => !(layoutOpts.excluded || []).includes(s.key));
  const hasText = covers.some((s) => (s.blocks || []).length) || !!layoutOpts.coverOverlay;
  let barcode = null;
  const _pf = require('./core/book/platform-presets').getPlatform(require('./core/book/html-builder').metaPlatformId(meta));
  // 🇺🇸 KDP·D2D — 바코드는 플랫폼이 넣는다(앱이 한국 ISBN 바코드를 그려 넣지 않는다 · 자리만 비운다: spread.barcodeKeepout)
  if (layoutOpts.coverBarcode !== false && meta.isbn && !_pf.barcodeKeepout && !_pf.noFlaps) {
    // 바 높이 200px(≈17.6mm@80%배율) — 표준 스캔 높이 확보. quiet 11모듈 = GS1 좌측 최소.
    try { barcode = require('./core/book/isbn-barcode').isbnBarcodeSvg(meta.isbn, meta.isbnAddon || '', { height: 200, quiet: 11 }); } catch (_) {}
    if (!barcode && log) log(`⚠ ISBN 체크섬/형식 오류 — 표지에 바코드가 포함되지 않습니다: ${meta.isbn}`);
  }
  return {
    hasImg: !!imagePath, imagePath, covers, hasText,
    has: !!(imagePath || hasText),
    compose: { meta, covers, overlay: !!layoutOpts.coverOverlay, textColor: layoutOpts.coverTextColor, barcode },
  };
}
function bookLayoutOpts(args = {}) {
  const it = activeItem();
  const saved = (it && it.settings && it.settings.book) || {};
  const l = { ...saved, ...(args.layout || {}) };
  return {
    // 본문 타이포
    fontKey: l.fontKey, fontSizePt: l.fontSizePt, lineHeight: l.lineHeight, fontWeight: l.fontWeight,
    letterSpacingPt: l.letterSpacingPt, indentPt: l.indentPt, paragraphSpacingPt: l.paragraphSpacingPt,
    // 여백·장
    marginsMm: l.marginsMm, chapterStart: l.chapterStart, footnoteMode: l.footnoteMode,
    // 머리글/쪽번호
    headerEven: l.headerEven, headerOdd: l.headerOdd,
    headerEvenAlign: l.headerEvenAlign, headerOddAlign: l.headerOddAlign,
    headerLine: l.headerLine, pageNum: l.pageNum,
    // 소제목
    h2SizePt: l.h2SizePt, h2Gothic: l.h2Gothic, h2Weight: l.h2Weight, h2Align: l.h2Align,
    h2Prefix: l.h2Prefix, h2MarginTopPt: l.h2MarginTopPt, h2MarginBottomPt: l.h2MarginBottomPt,
    // 판권·표지
    colophonFields: l.colophonFields, colophonAlign: l.colophonAlign,
    coverOverlay: l.coverOverlay, coverBarcode: l.coverBarcode,
    coverTextColor: l.coverTextColor,
    pagesHint: S.parsed && S.parsed._lastPages ? S.parsed._lastPages : 0,   // 🇺🇸 KDP·D2D 안쪽 여백 구간표(쪽수 → 여백) — 직전 조판의 쪽수
    // 특별 섹션(반복 코너) 키워드 + 출력 제외 섹션(구조 패널 체크 해제 — 원고 보존)
    specialKeyword: l.specialKeyword, excluded: Array.isArray(l.excluded) ? l.excluded : [],
    // 영상 대본 모드 — 제작용 블록을 조판에서만 제외(대본 파일 불변). 미리보기·PDF·ePub 공통.
    scriptMode: !!l.scriptMode, scriptHideShots: !!l.scriptHideShots,
    // 작업용 파일 경로(../참고문헌/…/x.pdf) → 파일명만. 종이에선 경로가 무의미하고 줄만 잡아먹는다.
    hidePaths: !!l.hidePaths,
    // 목차 글자(pt)·행간 — 0/빈칸 = 본문과 같음. 원고 메타 `> 목차글자:` `> 목차행간:` 이 있으면 메타가 이긴다(html-builder)
    tocSizePt: l.tocSizePt, tocLineHeight: l.tocLineHeight,
    // 줄바꿈 방식(어절|글자|절충) — 원고 메타 `> 줄바꿈:` 이 있으면 메타가 이긴다(html-builder)
    lineBreak: l.lineBreak,
  };
}

// 원고(.md) 열기 — 다중 선택 가능(필수파일 + 회차 여러 개 = 한 권). book-parser 로 파싱해 출판 큐에 적재.
ipcMain.handle('open-book-script', async (_e, args = {}) => {
  const preset = args.presetName ? P.getPreset(args.presetName) : (S.preset || null);
  if (preset) S.preset = preset;
  const opt = {
    title: '출판 원고(.md) 열기 — 여러 파일 선택 가능 (필수파일 + 회차들)',
    properties: ['openFile', 'multiSelections'], filters: [{ name: 'Markdown', extensions: ['md'] }],
  };
  if (preset && preset.scriptFolder && fs.existsSync(preset.scriptFolder)) opt.defaultPath = preset.scriptFolder;
  const r = await dialog.showOpenDialog(win, opt);
  if (r.canceled || !r.filePaths.length) return null;
  return openBookPaths(r.filePaths, preset);
});
// 경로 지정 열기 — 롱폼 「📖 출판편집」 버튼(무인자=현재 대본) 또는 scriptPaths 배열(다중 파일).
ipcMain.handle('open-book-path', (_e, args = {}) => {
  const arr = (args && Array.isArray(args.scriptPaths) && args.scriptPaths.length) ? args.scriptPaths
    : [(args && args.scriptPath) || S.scriptPath];
  const paths = arr.filter((p) => p && fs.existsSync(p));
  if (!paths.length) { log('원고 파일이 없습니다 — 대본을 먼저 여세요.'); return null; }
  return openBookPaths(paths, S.preset);
});
// 📁 원고를 열 때 표지를 자동으로 붙인다 — 메타 `> 표지파일:` > 수동 첨부 기억값 > `../표지/` 의 유일한 `표지*.png|jpg`(시안 제외).
//   수동 첨부 경로(settings.book.coverImage)만 쓰던 옛 동작은 그대로(메타·후보가 없으면 그것). 치수 판정(R11 날개)은 첨부와 같은 coverCheckFor.
function attachWorkCover(parsed, scriptPath, manual, verbose) {
  try {
    const WF = require('./core/book/work-folder');
    const r = WF.resolveCoverFile({ meta: parsed.meta, scriptPath, manual });
    if (r.warn) log(r.warn);
    if (!r.path) return null;
    parsed.coverImagePath = r.path;
    if (r.note) log('🖼 ' + r.note);
    else if (r.source === 'meta' && manual && manual !== r.path) log(`🖼 원고 메타 「표지파일」을 씁니다: ${path.basename(r.path)} (이전 수동 첨부 ${path.basename(manual)} 보다 우선)`);
    try {
      const { readImageSize } = require('./vrew/vrew-builder');
      const dim = readImageSize ? readImageSize(r.path) : null;
      if (dim && dim.w) {
        parsed._coverCheck = coverCheckFor(parsed, dim.w, dim.h, parsed._lastPages || 0);
        const c = parsed._coverCheck;
        if (!c.ok && c.flapHint) log(`⚠ 이 표지 파일은 날개 ${c.flapHint === 'file-has-flaps' ? '포함' : '없는'} 치수입니다 — 날개 설정을 확인하세요`);
        if (verbose) log(`🖼 표지 첨부(${r.source === 'meta' ? '원고 메타' : r.source === 'auto' ? '자동 후보' : '수동'}): ${path.basename(r.path)} (${dim.w}×${dim.h}px)`);
      }
    } catch (_) {}
    return r;
  } catch (e) { log('표지 자동 첨부 실패: ' + e.message); return null; }
}
function openBookPaths(paths, preset) {
  try {
    const BK = require('./core/parsers/book-parser');
    // 정렬: 필수파일(메타·부속물) 먼저 → 나머지 파일명 숫자 인식 정렬(제001회 < 제002회 …)
    const items = paths.map((p) => ({ p, kind: BK.detectBookFileKind(fs.readFileSync(p, 'utf8')) }));
    items.sort((a, b) => {
      if (a.kind === 'essential' && b.kind !== 'essential') return -1;
      if (b.kind === 'essential' && a.kind !== 'essential') return 1;
      return path.basename(a.p).localeCompare(path.basename(b.p), 'ko', { numeric: true });
    });
    const sorted = items.map((x) => x.p);
    // 📚 파일이 2개 이상이고 **전부 완결된 한 권짜리 원고**(native)면 권마다 따로 큐에 올린다(로이 2026-10-02 — 합치면 제1+제2권이 한 책으로 섞여 범례·판권이 중복되고 이름은 제1권이 된다).
    //   필수파일+회차 파일처럼 합쳐야 하는 묶음은 예전처럼 한 권.
    const separate = sorted.length >= 2 && items.every((x) => x.kind === 'native');
    S.mode = 'book';
    WORLD.setView('book');   // 열기 응답(r.mode)으로 화면이 출판으로 바뀐다
    const openGroup = (group) => {
      const files = group.map((p) => ({ path: p, text: fs.readFileSync(p, 'utf8') }));
      const parsed = BK.parseBookFiles(files, path.basename(group[0]).replace(/\.md$/i, ''));
      // 출력 폴더 — 책제목(메타) 우선, 없으면 첫 파일명
      const folderKey = parsed.meta.title || path.basename(group[0]).replace(/\.md$/i, '');
      const outRoot = bookOutRoot(folderKey + '.md', preset || S.preset, group[0]);
      try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
      const it = addItem(parsed, group[0], outRoot);
      it.settings = { ...(it.settings || {}), book: { ...((it.settings || {}).book || {}), files: group } };
      attachWorkCover(parsed, group[0], it.settings.book.coverImage, true);
      return { parsed, outRoot, it };
    };
    const groups = separate ? sorted.map((p) => [p]) : [sorted];
    const opened = groups.map(openGroup);
    if (separate) {
      const q = S.modes[S.mode];
      q.activeId = opened[0].it.id; syncActiveToS();   // 첫 권을 활성으로
      log(`📚 완결된 원고 ${opened.length}개 — 권마다 따로 큐에 올렸습니다(${opened.map((o) => path.basename(o.it.scriptPath)).join(' · ')}) · 합쳐서 한 책으로 만들려면 필수파일 + 회차 파일로 여세요`);
    }
    writeWorkspace();
    const first = opened[0];
    const chapters = first.parsed.parts.reduce((n, p) => n + p.chapters.length, 0);
    log(`📖 출판 원고 열기: ${first.parsed.fileTitle} — 파일 ${groups[0].length}개 · 장 ${chapters}개 · 앞부속 ${first.parsed.front.length} · 뒷부속 ${first.parsed.back.length}`);
    return { dto: currentDTO(), scriptPath: sorted[0], outRoot: first.outRoot, queue: queueDTO(), mode: S.mode };
  } catch (e) { log('출판 원고 파싱 실패: ' + e.message); return null; }
}

// 원고 작성 가이드(.md) 저장 — 규약 설명이 주석으로 들어 있는 "살아있는 예시" 파일.
ipcMain.handle('book-save-guide', async () => {
  const src = path.join(__dirname, 'docs', '출판-원고-가이드.md');
  if (!fs.existsSync(src)) { log('가이드 파일이 없습니다: ' + src); return null; }
  const r = await dialog.showSaveDialog(win, {
    title: '원고 작성 가이드 저장 — 이 파일을 복사해 내용을 바꾸면 바로 책이 됩니다',
    defaultPath: '출판원고_가이드.md',
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
  if (r.canceled || !r.filePath) return null;
  try {
    fs.copyFileSync(src, r.filePath);
    log('📄 원고 작성 가이드 저장: ' + r.filePath);
    try { shell.showItemInFolder(r.filePath); } catch {}
    return { path: r.filePath };
  } catch (e) { log('가이드 저장 실패: ' + e.message); return null; }
});

// 실제 페이지 미리보기 — 조판 HTML 을 출력폴더에 쓰고 media:// URL 반환(렌더러 vivliostyle 이 로드).
// 🖼 미리보기 첫 화면 = 표지 펼침면(삼국지 R13 · 로이 2026-10-01 「맨 첫 페이지에서 표지·책등·뒷표지가 한눈에」) — **미리보기 전용**.
//   표지 장은 Vivliostyle 문서에 넣지 않는다(쪽번호·목차 쪽이 실제 PDF 와 어긋나지 않게) — 화면(BookView)이 표지를 맨 앞 한 화면으로 얹는다.
//   내용 = 표지 PDF 가 실제로 만들 모습(같은 bookCoverPlan + buildCoverHtml): 첨부 표지 이미지(+ 구조 탭에서 켜 둔 표지 문구) 또는 원고 [뒷표지]·[앞날개]·[뒷날개]·[책등] 조판.
// 📏 제목 길이 기준 — 구조 탭이 보여 준다(조판 없이 글꼴 폭으로 계산 · 가볍다)
ipcMain.handle('book-title-fit', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  try { return bookTitleFit(bookLayoutOpts(args)); } catch (e) { log('제목 길이 검사 오류: ' + e.message); return null; }
});
ipcMain.handle('book-cover-preview', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  try {
    const PB = require('./core/book/pdf-builder');
    const layoutOpts = bookLayoutOpts(args);
    const meta = S.parsed.meta || {};
    const ps = bookPagesState();   // 📌 확정(내지 PDF) / 잠정(미리보기) — 잠정이면 치수 불일치를 경고로 띄우지 않는다
    const pages = ps.n;
    const { spread, flaps } = bookSpec(meta, pages);
    const plan = bookCoverPlan(layoutOpts, meta, null);
    if (!plan.has) return { kind: null };
    const mediaUrl = (abs) => 'media://' + encodeURIComponent(abs);
    const bgTag = plan.hasImg ? `<img class="bg" src="${mediaUrl(plan.imagePath).replace(/"/g, '&quot;')}" />` : '';
    const html = PB.buildCoverHtml({ spread, bgTag, compose: { ...plan.compose, guides: true }, fontCss: PB.bundledFontCss(mediaUrl) });   // 미리보기 전용 안내선(재단·안전·KDP 바코드 자리)
    const warnings = [];
    const fileName = plan.hasImg ? path.basename(plan.imagePath) : '';
    if (plan.hasImg && /시안/.test(fileName)) warnings.push(`파일 이름에 「시안」 — 인쇄용이 아닙니다(접힘선·자리 표시가 들어 있을 수 있습니다): ${fileName}`);
    const cc = S.parsed._coverCheck;
    const notes = [];   // ⏳ 쪽수 확정 전 안내(경고 아님)
    if (plan.hasImg && cc && cc.imgW && pages > 0 && !ps.sure) {
      const chk = coverCheckFor(S.parsed, cc.imgW, cc.imgH, pages);
      // 날개 있음/없음 차이(수백 mm)는 쪽수 몇십 쪽 차이로 생기지 않는다 — 잠정 쪽수여도 그대로 경고
      if (!chk.ok && chk.flapHint) warnings.push(`이 표지 파일은 날개 ${chk.flapHint === 'file-has-flaps' ? '포함' : '없는'} 치수입니다 — 날개 설정을 확인하세요(지금: 날개 ${flaps ? '있음' : '없음'})`);
      else if (!chk.ok || !chk.exact) notes.push(`표지 치수는 쪽수가 확정된 뒤 점검합니다 — 지금 ${pages}쪽은 미리보기 숫자입니다(파일 폭 ${chk.mmW}mm · 미리보기 쪽수로 셈한 폭 ${chk.expected.widthMm}mm). 종이책을 만들면 실제 쪽수로 다시 잽니다`);
      else if (chk.lowDpi) warnings.push(`해상도 낮음(실효 ${chk.effectiveDpi}dpi < 300)`);
    } else if (plan.hasImg && cc && cc.imgW) {
      const chk = coverCheckFor(S.parsed, cc.imgW, cc.imgH, pages);
      if (!chk.ok && chk.flapHint) warnings.push(`이 표지 파일은 날개 ${chk.flapHint === 'file-has-flaps' ? '포함' : '없는'} 치수입니다 — 날개 설정을 확인하세요(지금: 날개 ${flaps ? '있음' : '없음'})`);
      else if (!chk.ok) warnings.push(`표지 치수 불일치 — 기대 ${chk.expected.widthPx}×${chk.expected.heightPx}px (${chk.expected.widthMm}×${chk.expected.heightMm}mm), 파일 ${cc.imgW}×${cc.imgH}px`);
      else if (chk.lowDpi) warnings.push(`해상도 낮음(실효 ${chk.effectiveDpi}dpi < 300)`);
      // 폭이 허용 오차(±1mm) 밖인데 비율 검사(±1%)로만 통과한 경우 — 책등 두께가 어긋난 인쇄용 표지일 수 있다(예: 책등 14.3mm 로 만든 표지인데 쪽수로는 16.6mm)
      if (chk.ok && !chk.exact && pages > 0) warnings.push(`표지 폭이 기대와 ${Math.abs(chk.mmW - chk.expected.widthMm).toFixed(1)}mm 다릅니다(파일 ${chk.mmW}mm · 기대 ${chk.expected.widthMm}mm, 허용 ±1mm) — 쪽수 ${pages}쪽 기준 책등 ${spread.spineMm}mm 로 표지를 다시 만드세요`);
    }
    if (plan.hasImg && plan.hasText) warnings.push('첨부 표지 위에 원고의 표지 문구([뒷표지]·[앞날개]…)·앞표지 글이 얹혀 표지 PDF 가 만들어집니다 — 완성 표지라면 구조 탭 「표지 구성」을 체크 해제하세요');
    if (pages <= 0) notes.push('쪽수 미확정 — 조판이 끝나면 책등 두께가 정해집니다');
    return {
      kind: plan.hasImg ? (plan.hasText ? 'image+text' : 'image') : 'composed',
      html, fileName, warnings, notes, flaps, pagesSure: ps.sure, pages,
      spread: { widthMm: spread.widthMm, heightMm: spread.heightMm, spineMm: spread.spineMm, safeMm: spread.safeMm, parts: spread.parts },
    };
  } catch (e) { log('표지 미리보기 오류: ' + e.message); return { kind: null, error: e.message }; }
});
ipcMain.handle('book-preview', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  try {
    const { buildBookHtml } = require('./core/book/html-builder');
    const { bundledFontCss } = require('./core/book/pdf-builder');
    rememberBookLayout(args.layout);
    S.parsed._previewLayout = args.layout;   // 📌 쪽수 보고(book-report-pages)가 어떤 조판 설정의 미리보기인지
    const mediaUrl = (abs) => 'media://' + encodeURIComponent(abs);
    const { html } = buildBookHtml(S.parsed, {
      ...bookLayoutOpts(args),
      baseDir: S.scriptPath ? path.dirname(S.scriptPath) : undefined,
      imageUrl: mediaUrl,
      fontCss: bundledFontCss(mediaUrl),
      sourceMap: true,
    });
    warnMissingFontFiles('미리보기');
    warnFootnotes('미리보기');
    warnMissingGlyphs(html, '미리보기');
    warnLongTitles(bookLayoutOpts(args), '미리보기');
    const dir = WF.tmpDir(S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset), '_preview', 'preview');   // 완성 폴더면 _작업/preview
    fs.mkdirSync(dir, { recursive: true });
    // 조판마다 새 파일명 — URL 쿼리(?t=) 캐시버스터는 vivliostyle target-counter(목차 쪽번호)의
    //   같은문서 판정을 깨뜨림(로드 URL 은 ?t= 포함, anchor 절대화는 쿼리 없음 → 불일치 → '??').
    //   파일명 자체를 바꾸면 쿼리 없이도 항상 새 URL = 캐시 무효 + anchor 일치.
    for (const f of fs.readdirSync(dir)) {
      if (/^book.*\.html$/.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} }
    }
    const htmlPath = path.join(dir, `book-${Date.now()}.html`);
    fs.writeFileSync(htmlPath, html, 'utf8');
    return { url: 'media://' + encodeURIComponent(htmlPath), htmlPath };
  } catch (e) { log('미리보기 조판 실패: ' + e.message); return null; }
});
// 📚 출판 핸들러를 이름으로 보관 — 큐 일괄 만들기(book-build-queue)가 같은 함수를 권마다 부른다
const _BOOK_H = {};
let _bookQueueBusy = false;
function regBook(channel, fn) { _BOOK_H[channel] = fn; ipcMain.handle(channel, fn); }
// 미리보기 페이지 수 보고 — 렌더러 vivliostyle 이 조판 완료 후 알려줌(책등 계산용).
ipcMain.handle('book-report-pages', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  if (_bookQueueBusy) return currentDTO();   // 큐 일괄 만들기 중에는 화면 미리보기의 쪽수 보고를 받지 않는다(다른 권의 쪽수로 덮어쓰는 것 방지)
  const n = Number(args.pages);
  const built = S.parsed._builtPages;
  if (built && built.n && built.sig === _bookPagesSig(S.parsed._previewLayout)) {
    if (n !== built.n) log(`ℹ 미리보기 ${n}쪽 보고는 무시 — 같은 원고·조판으로 만든 내지 PDF 가 ${built.n}쪽입니다`);
    if (S.parsed._lastPages !== built.n) { S.parsed._lastPages = built.n; storeActive(); }
    return currentDTO();
  }
  if (Number.isFinite(n) && n > 0) { S.parsed._lastPages = n; storeActive(); }
  return currentDTO();
});
// ⏹ 출판 만들기 취소(만들기 팝업의 「취소」) — 돌고 있는 조판(vivliostyle·크롬)을 끝내고, 그 판의 다음 단계(표지·완성본)를 만들지 않는다.
//   큐는 다음 권으로 넘어가지 않는다. ⛔ S.abort(롱폼 제작 중단)와 섞지 않는다 — 출판 취소가 롱폼 제작을 멈추면 안 된다.
//   취소 표시는 새 만들기가 시작될 때 푼다(큐 안에서 권마다 부르는 핸들러는 풀지 않는다 — 큐 전체가 멈춰야 한다).
function bookCancelReset() { if (_bookQueueBusy) return; try { require('./core/book/pdf-builder').resetCancel(); } catch (_) {} }
function bookCancelledResult(step) { log(`⏹ 만들기 취소 — ${step} 단계에서 멈췄습니다(만들던 파일은 완성되지 않았습니다)`); return { dto: currentDTO(), error: '취소됨', cancelled: true }; }
ipcMain.handle('book-build-cancel', () => {
  const PB = require('./core/book/pdf-builder');
  const n = PB.cancelAll();
  log(`⏹ 출판 만들기 취소 요청 — ${n ? '조판 중인 작업을 끝냅니다' : '다음 단계부터 멈춥니다'}`);
  return true;
});
// 📌 쪽수가 확정됐나 — 확정 = 같은 원고·조판으로 만든 내지 PDF 의 쪽수(이번 실행) 또는 원고보다 새로운 종이책 내지 PDF 의 실제 쪽수(앱을 다시 켠 뒤).
//   그 밖(미리보기가 보고한 숫자)은 잠정 — 쪽 나누기 도중의 숫자(31·71쪽)를 보고한 사고가 있어 표지 치수·최소 쪽수를 「고쳐야 할 것」으로 판정하지 않는다(v0.9.87).
const _pdfPagesMemo = new Map();
function bookPagesState() {
  const p = S.parsed; const n = (p && p._lastPages) || 0;
  if (!p) return { n: 0, sure: false, from: '' };
  const built = p._builtPages;
  if (built && built.n && built.sig === _bookPagesSig(p._previewLayout)) return { n: built.n, sure: true, from: 'pdf' };
  try {
    let src = 0; for (const f of bookFilePaths()) { try { src = Math.max(src, fs.statSync(f).mtimeMs); } catch (_) {} }
    const iv = listBookOutputs().filter((k) => k.kind === 'interior').sort((a, b) => b.mtime - a.mtime)[0];
    if (iv && src && iv.mtime + 1000 >= src) {
      const key = iv.path + '|' + iv.mtime;
      if (!_pdfPagesMemo.has(key)) _pdfPagesMemo.set(key, require('./core/book/pdf-builder').pdfPageCount(iv.path) || 0);
      const pn = _pdfPagesMemo.get(key);
      if (pn > 0) return { n: pn, sure: true, from: 'pdf-file' };
    }
  } catch (_) {}
  return { n, sure: false, from: n ? 'preview' : '' };
}
// 원고 파일(크기·수정 시각) + 조판 설정 지문 — 이게 같으면 내지 PDF 쪽수가 미리보기보다 정확하다
function _bookPagesSig(layout) {
  const files = bookFilePaths().map((p) => { try { const s = fs.statSync(p); return `${p}:${s.size}:${s.mtimeMs}`; } catch (_) { return p; } });
  let lay = ''; try { lay = JSON.stringify(layout || {}); } catch (_) {}
  return files.join('|') + '#' + lay;
}

// PDF 생성 — 내지.pdf (+표지 이미지 있으면 표지.pdf). 완료 후 출력폴더 열기.
regBook('book-build-pdf', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') { log('열린 출판 원고가 없습니다.'); return { dto: currentDTO() }; }
  // 구버전 설치본 가드 — vivliostyle CLI(또는 중첩 archiver)가 없으면 크래시 덤프 대신 재설치 안내.
  //   (라이트 업데이트는 node_modules 를 못 바꾸므로, deps 포함 릴리스는 설치파일 재설치가 필요)
  try {
    const cliPkg = require.resolve('@vivliostyle/cli/package.json');
    const cliDir = path.dirname(cliPkg);
    const hasArchiver = fs.existsSync(path.join(cliDir, 'node_modules', 'archiver'))
      || (() => { try { require.resolve('archiver'); return true; } catch { return false; } })();
    if (!hasArchiver) throw new Error('archiver 미포함');
  } catch (e) {
    const msg = '이 설치본에는 PDF 조판 모듈이 없습니다(구버전 설치) — 새 설치파일 Priming-Setup-0.2.8.exe 로 재설치하세요.';
    log('✗ ' + msg);
    return { dto: currentDTO(), error: msg };
  }
  const t0 = Date.now();
  bookCancelReset();
  try {
    const { buildBookHtml, metaPlatformId } = require('./core/book/html-builder');
    const PB = require('./core/book/pdf-builder');
    const SC = require('./core/book/spine-calc');
    const PP = require('./core/book/platform-presets');
    rememberBookLayout(args.layout);
    const outRoot = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
    // 📕 종이책(POD 입고용: 내지.pdf + 표지.pdf) / 📱 전자책(화면 읽기용 한 파일: 표지 1쪽 + 본문 · 백면 없음 · 링크 살림)
    const edition = args.edition === 'ebook' ? 'ebook' : 'print';
    if (edition === 'ebook') return buildEbookPdf(args, outRoot, t0);
    const workDir = WF.tmpDir(outRoot, '_work', 'work');
    const assets = PB.prepareWorkAssets(workDir);
    const { html } = buildBookHtml(S.parsed, {
      ...bookLayoutOpts(args),
      baseDir: S.scriptPath ? path.dirname(S.scriptPath) : undefined,
      imageUrl: assets.imageUrl, fontCss: assets.fontCss, sourceMap: false,
    });
    warnMissingFontFiles('내지 PDF');
    warnFootnotes('내지 PDF');
    warnMissingGlyphs(html, '내지 PDF');
    warnLongTitles(bookLayoutOpts(args), '내지 PDF');
    const base = bookFileBase();   // 작품 폴더면 「삼국지_제1권」
    const interiorPdf = OL.outPath(outRoot, 'print', 'interior', base);
    const r = await PB.buildInteriorPdf({ html, outPdf: interiorPdf, workDir, log, pressReady: !!args.pressReady, grayScale: !!args.grayScale });
    if (r.cancelled || PB.isCancelled()) return bookCancelledResult('종이책 내지 PDF');
    if (!r.success) { log('✗ 내지 PDF 실패: ' + r.error); return { dto: currentDTO(), error: r.error }; }
    S.parsed._lastPages = r.pages || S.parsed._lastPages || 0;
    // 📌 진짜 PDF 쪽수를 원고·조판 설정 지문과 함께 고정 — 미리보기가 쪽 나누기 도중의 숫자(31·177쪽)를 보고해
    //   245쪽 PDF 의 점검이 「최소 50쪽」·「표지 치수 불일치」로 뜬 사고(삼국지 4 · 2026-10-16). 지문이 같으면 미리보기 보고를 받지 않는다.
    if (r.pages) S.parsed._builtPages = { n: r.pages, sig: _bookPagesSig(args.layout) };

    // 규격 리포트 — 플랫폼 최소쪽수 경고 + 책등/표지 스프레드 안내
    const meta = S.parsed.meta || {};
    const { pf, paperId, flaps, spread } = bookSpec(meta, S.parsed._lastPages);
    if (pf.minPages && S.parsed._lastPages < pf.minPages) {
      log(`⚠ ${pf.label} 최소 ${pf.minPages}쪽 — 현재 ${S.parsed._lastPages}쪽 (승인 거부될 수 있음)`);
    }
    log(`📐 책등 ${spread.spineMm}mm · 표지 스프레드 ${spread.widthMm}×${spread.heightMm}mm (${spread.widthPx}×${spread.heightPx}px @300dpi${flaps ? ' · 날개 포함' : ''})`);

    // 표지 — 배경 이미지(선택) + 표지 문구([뒷표지]/[앞날개]/[뒷날개]/[책등])·제목 오버레이·바코드 조판.
    let coverResult = null;
    const layoutOpts = bookLayoutOpts(args);
    const cvPlan = bookCoverPlan(layoutOpts, meta, log);   // 미리보기 첫 화면(표지 펼침면)과 같은 계획
    const coverHasImg = cvPlan.hasImg, coverSecsAll = cvPlan.covers, coverHasText = cvPlan.hasText;
    let fullPdf = null;    // 📄 완성본 PDF(표지 펼침면 전체 1쪽 + 내지)
    let coverFit = null;   // 표지 이미지 치수 판정(최종 쪽수 기준) — 큐 결과 요약이 「⚠ 치수」 로 보여 준다. 이미지가 없거나 못 재면 null
    if (cvPlan.has) {
      // 🔍 표지 이미지 재검증 — 첨부 시점이 아니라 "최종 쪽수로 계산된 스프레드" 기준으로 다시 확인.
      //   (원고 수정으로 쪽수·책등이 변하면 첨부 때 맞았던 이미지도 어긋남 — 무경고 스트레치 방지)
      if (coverHasImg) {
        try {
          const { readImageSize } = require('./vrew/vrew-builder');
          const dim = readImageSize(S.parsed.coverImagePath); // {w,h}
          if (dim && dim.w) {
            const chk = coverCheckFor(S.parsed, dim.w, dim.h, S.parsed._lastPages || 0);
            S.parsed._coverCheck = chk;
            coverFit = { ok: !!chk.ok, imgW: dim.w, imgH: dim.h, expW: chk.expected && chk.expected.widthPx, expH: chk.expected && chk.expected.heightPx, flapHint: chk.flapHint || '' };
            if (!chk.ok && chk.flapHint) log(`⚠ 이 표지 파일은 날개 ${chk.flapHint === 'file-has-flaps' ? '포함' : '없는'} 치수입니다 — 날개 설정을 확인하세요(지금 설정: 날개 ${flaps ? '있음' : '없음'})`);
            if (!chk.ok) log(`⚠ 표지 치수 불일치(최종 쪽수 기준): ${dim.w}×${dim.h}px — 기대 ${chk.expected.widthPx}×${chk.expected.heightPx}px (${chk.expected.widthMm}×${chk.expected.heightMm}mm). 그대로 진행하면 이미지가 강제로 늘어나 책등이 어긋날 수 있습니다.`);
          }
        } catch (_) {}
      }
      const coverPdf = OL.outPath(outRoot, 'print', 'cover', base);
      coverResult = await PB.buildCoverPdf({
        imagePath: coverHasImg ? S.parsed.coverImagePath : null,
        spread, outPdf: coverPdf, workDir, log,
        compose: cvPlan.compose,
      });
      if (coverResult.cancelled || PB.isCancelled()) return bookCancelledResult('종이책 표지 PDF');
      if (!coverResult.success) log('✗ 표지 PDF 실패: ' + coverResult.error);
      else {
        // 📄 완성본(로이 2026-10-14 · v0.9.28) — 표지 펼침면 전체(뒷표지·책등·날개) 1쪽 + 내지 전체. ⛔ 앞표지만 잘라 붙이지 않는다(그건 전자책).
        //   부크크에 올리는 파일은 아니다(종이책은 내지·표지 PDF 를 따로 올린다) — 한 권을 통째로 보거나 건네는 용도
        try {
          const PK = require('./core/book/pdf-pack');
          fullPdf = OL.outPath(outRoot, 'print', 'full', base);
          const n = await PK.printFullPdf(coverPdf, interiorPdf, fullPdf);
          log(`📄 완성본 PDF — ${n}쪽(표지 펼침면 1 + 내지 ${n - 1})`);
        } catch (e) { fullPdf = null; log('⚠ 완성본 PDF 실패: ' + e.message); }
      }
    } else {
      log('ℹ 표지 이미지·문구 없음 — 내지만 생성. 우측 패널에서 이미지 첨부 또는 [뒷표지]·[책등] 섹션을 추가하세요.');
    }
    // 판권지 존재 확인 — [판권] 마커 섹션이 없으면(또는 구조 패널에서 제외되면) 내지에 판권지가
    // 아예 없음(출판문화산업진흥법 기재사항 누락 위험) → 무경고 입고 방지.
    try {
      const hasColophon = (S.parsed.back || []).some((s) => s.key === 'colophon') && !(layoutOpts.excluded || []).includes('colophon');
      if (!hasColophon) log('⚠ 판권지 없음 — 내지에 판권지가 포함되지 않습니다. 원고에 `## [판권]` 을 추가하세요(내용 비우면 메타로 자동 생성).');
    } catch (_) {}
    S.timings.make = Math.round((Date.now() - t0) / 1000);
    try { const g = OL.removeLegacy(outRoot, 'print', base, ['interior', 'cover', 'full']); if (g.length) log(`🧹 옛 위치의 종이책 파일 ${g.length}개 정리(새 폴더 구조로 이동)`); } catch (_) {}
    const coverFailed = coverResult && !coverResult.success;
    log(`📕 출판 PDF 완료 — 내지 ${S.parsed._lastPages}쪽${coverResult && coverResult.success ? ' + 표지' : (coverFailed ? ' (⚠ 표지 실패 — 로그 확인)' : '')} (${S.timings.make}초) → ${outRoot}`);
    if (!args.noOpen) { try { shell.openPath(outRoot); } catch {} }   // 「한 번에 만들기」는 끝에 한 번만 연다(noOpen)
    storeActive();
    return { dto: currentDTO(), pages: S.parsed._lastPages, interiorPdf, fullPdf, coverPdf: coverResult && coverResult.success ? coverResult.pdfPath : null, coverError: coverFailed ? coverResult.error : null, coverFit };
  } catch (e) {
    log('✗ 출판 PDF 오류: ' + e.message);
    return { dto: currentDTO(), error: e.message };
  }
});

// 📱 전자책 PDF — 종이책과 같은 원고·같은 조판 옵션에서 **판만 다르다**(buildBookHtml edition:'ebook').
//   📄 세 파일(로이 2026-10-12 · 부크크 전자책은 PDF 업로드 — 앞표지 1쪽 PDF 를 표지로 쓴다):
//     `[전자책] <권>_표지.pdf`(앞표지 한 쪽) · `_본문.pdf`(백면 없음 · 안/바깥 같은 여백 · 링크 살림 · 판권은 전자책 ISBN) · `_표지+본문.pdf`(부크크 2단계에 올리는 파일)
//   앞표지 출처 = 전자책 표지 파일(원고 `> 전자책표지:` > 표지 도구 `…_전자책앞표지.jpg`) > 종이책 표지 PDF 의 앞면(벡터) > 표지 이미지·문구로 펼침면을 만들어 앞면. 책등 계산은 없다(종이책 전용).
async function buildEbookPdf(args, outRoot, t0) {
  const { buildBookHtml } = require('./core/book/html-builder');
  const PB = require('./core/book/pdf-builder');
  const PK = require('./core/book/pdf-pack');
  const meta = S.parsed.meta || {};
  const workDir = WF.tmpDir(outRoot, '_work_ebook', 'work_ebook');
  const assets = PB.prepareWorkAssets(workDir);
  const base = bookFileBase();
  const { html } = buildBookHtml(S.parsed, {
    ...bookLayoutOpts(args),
    baseDir: S.scriptPath ? path.dirname(S.scriptPath) : undefined,
    imageUrl: assets.imageUrl, fontCss: assets.fontCss, sourceMap: false,
    edition: 'ebook', ebookCoverPath: null,   // 표지는 조판에 넣지 않고 따로 만든 앞표지 PDF 를 끼운다(_표지+본문.pdf)
  });
  const bodyPdf = OL.outPath(outRoot, 'ebook', 'body', base);
  const r = await PB.buildInteriorPdf({ html, outPdf: bodyPdf, workDir, log });
  if (r.cancelled || PB.isCancelled()) return bookCancelledResult('전자책 본문 PDF');
  if (!r.success) { log('✗ 전자책 본문 PDF 실패: ' + r.error); return { dto: currentDTO(), error: r.error }; }
  const coverPdf = await buildEbookFrontCoverPdf(outRoot, base, workDir, args);
  if (PB.isCancelled()) return bookCancelledResult('전자책 표지 PDF');
  let fullPdf = null, fullPages = 0;
  if (coverPdf) {
    try {
      fullPdf = OL.outPath(outRoot, 'ebook', 'full', base);
      fullPages = await PK.prependCover(coverPdf, bodyPdf, fullPdf);
    } catch (e) { fullPdf = null; log('✗ 전자책 표지+본문 PDF 실패: ' + e.message); }
  } else log('ℹ 전자책 표지 없음 — 본문 PDF 만 만들었습니다(`> 전자책표지:` 메타 또는 인쇄 표지를 첨부하세요). 부크크에 올릴 표지+본문 PDF 가 없습니다.');
  S.timings.make = Math.round((Date.now() - t0) / 1000);
  try { const g = OL.removeLegacy(outRoot, 'ebook', base, ['body', 'cover', 'full']); if (g.length) log(`🧹 옛 위치의 전자책 파일 ${g.length}개 정리(새 폴더 구조로 이동)`); } catch (_) {}
  log(`📱 전자책 PDF 완료 — 본문 ${r.pages || '?'}쪽${coverPdf ? ' · 표지 1쪽' : ''}${fullPdf ? ` · 표지+본문 ${fullPages}쪽` : ''} (${S.timings.make}초) → ${outRoot}`);
  if (!args.noOpen) { try { shell.openPath(outRoot); } catch {} }
  storeActive();
  // ⚠ 종이책 쪽수(_lastPages)는 건드리지 않는다 — 전자책 쪽수는 표지·백면 차이로 달라 책등 계산에 쓰면 안 된다.
  return { dto: currentDTO(), pages: r.pages, edition: 'ebook', ebookPdf: fullPdf, ebookBodyPdf: bodyPdf, ebookCoverPdf: coverPdf, interiorPdf: null, coverPdf: null };
}
// 📱 전자책 앞표지 한 쪽 PDF(`[전자책] <권>_표지.pdf`) — 부크크 전자책 3단계 표지 · 표지+본문의 1쪽. 반환 = 경로 또는 null.
//   outOverride = 다른 곳에 쓸 때(🛒 크몽판은 _작업 안 임시 파일 — 전자책 표지 파일을 건드리지 않는다)
async function buildEbookFrontCoverPdf(outRoot, base, workDir, args = {}, outOverride = '') {
  const PK = require('./core/book/pdf-pack');
  const meta = S.parsed.meta || {};
  const out = outOverride || OL.outPath(outRoot, 'ebook', 'cover', base);
  const { spread } = bookSpec(meta, S.parsed._lastPages || 0);
  const trimW = (PK.frontPanelOf(spread) || {}).widthMm || 0;   // 앞표지 폭 = 판형 폭
  try {
    // ① 전자책 표지 파일(JPG·PDF — PNG 는 JPG 로 바꿔서)
    const f = await resolveEbookCoverFile(outRoot, base);
    if (f && await PK.coverFileToPdf(f, out, trimW)) { log(`🖼 전자책 표지 PDF ← ${path.basename(f)}`); return out; }
    // ② 종이책 표지 PDF(펼침면)의 앞면 — 벡터 그대로(표지 문구·글자 포함)
    const printCover = OL.findOwn(outRoot, 'print', 'cover', base);
    if (printCover && await PK.frontCoverFromSpreadPdf(printCover, spread, out)) { log(`🖼 전자책 표지 PDF ← 종이책 표지 PDF 의 앞표지(${path.basename(printCover)})`); return out; }
    // ③ 종이책 표지 PDF 가 아직 없으면 표지 이미지·문구로 펼침면을 임시로 만들어 앞면만
    const cvPlan = bookCoverPlan(bookLayoutOpts(args), meta, log);
    if (cvPlan.has) {
      const tmpSpread = path.join(workDir, '_spread-cover.pdf');
      const cr = await buildSpreadCoverTmp(cvPlan, spread, tmpSpread, workDir);
      if (cr && await PK.frontCoverFromSpreadPdf(tmpSpread, spread, out)) { log('🖼 전자책 표지 PDF ← 표지 이미지·문구로 만든 펼침면의 앞표지'); return out; }
    }
  } catch (e) { log('✗ 전자책 표지 PDF 실패: ' + e.message); }
  return null;
}
// 🛒 크몽판 PDF(2026-11-11 · 설계 docs/크몽-상세페이지-main분리-설계.md §A-3) — 만들기·점검 본체는 core/book/kmong-build·kmong-check 한 곳.
//   A4·12pt·줄 간격 1.5 · 1쪽 표지 · 처음/끝 저작권 안내 · 쪽마다 워터마크 · 🔴 판권에 부크크 정보 없음(허용 목록) · 점검 통과 때만 편집 잠금(qpdf 있으면)
function logKmongCheck(chk) {
  if (!chk) return;
  const ic = { ok: '✅', fail: '❌', warn: '⚠', manual: '✋' };
  log(`🛒 크몽 점검 — ${chk.ok ? '통과' : '막힘(❌ 항목을 고친 뒤 다시 만드세요)'} · 본문 ${chk.bodyPages}쪽 / 전체 ${chk.totalPages}쪽`);
  for (const i of chk.items) log(`   ${ic[i.status] || '·'} ${i.label} — ${i.detail}`);
}
regBook('book-build-kmong', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') { log('열린 출판 원고가 없습니다.'); return { dto: currentDTO() }; }
  const t0 = Date.now();
  bookCancelReset();
  try {
    const PB = require('./core/book/pdf-builder');
    rememberBookLayout(args.layout);
    const outRoot = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
    const base = bookFileBase();
    const workDir = WF.tmpDir(outRoot, '_work_kmong', 'work_kmong');
    try { fs.mkdirSync(workDir, { recursive: true }); } catch {}
    // 표지 = 전자책 앞표지와 같은 출처(메타 전자책표지 > 표지 도구 전자책앞표지.jpg) — 없으면 종이책 표지 앞면(PDF → 그림)
    let cover = await resolveEbookCoverFile(outRoot, base);
    if (!cover) cover = (await buildEbookFrontCoverPdf(outRoot, base, workDir, args, path.join(workDir, '_kmong-front.pdf'))) || '';
    if (!cover) log('ℹ 크몽판 표지가 없습니다 — 표지 없이 저작권 안내부터 만듭니다(`> 전자책표지:` 메타 또는 인쇄 표지를 첨부하세요)');
    warnMissingFontFiles('크몽판 PDF');
    const outPdf = OL.outPath(outRoot, 'kmong', 'full', base);
    const r = await require('./core/book/kmong-build').buildKmongPdf({
      book: S.parsed, layoutOpts: bookLayoutOpts(args), coverPath: cover, outPdf, workDir,
      baseDir: S.scriptPath ? path.dirname(S.scriptPath) : undefined, log,
    });
    if (r.cancelled || PB.isCancelled()) return bookCancelledResult('크몽판 PDF');
    if (!r.success) { log('✗ 크몽판 PDF 실패: ' + r.error); return { dto: currentDTO(), error: r.error }; }
    log(`🛒 크몽판 PDF 완료 — ${r.pages}쪽(A4${r.hasCover ? ' · 1쪽 표지' : ''}) (${Math.round((Date.now() - t0) / 1000)}초) → ${path.basename(outPdf)}`);
    logKmongCheck(r.check);
    if (!args.noOpen) { try { shell.openPath(path.dirname(outPdf)); } catch {} }
    return { dto: currentDTO(), kmongPdf: outPdf, pages: r.pages, check: r.check };
  } catch (e) { log('✗ 크몽판 PDF 오류: ' + e.message); return { dto: currentDTO(), error: e.message }; }
});
// 🛒 이미 만든 크몽판을 다시 점검(만들지 않는다) — 표지 쪽은 1쪽이 글자 없는 쪽인지로 판단
regBook('book-kmong-check', async () => {
  if (!S.parsed || S.parsed.kind !== 'book') return { error: '열린 출판 원고가 없습니다.' };
  const outRoot = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
  const f = OL.findOwn(outRoot, 'kmong', 'full', bookFileBase());
  if (!f) return { error: '크몽판 PDF 가 아직 없습니다 — 먼저 만드세요' };
  try {
    const chk = await require('./core/book/kmong-check').checkKmongPdf(f, { watermark: require('./core/book/html-builder').kmongWatermarkText(S.parsed.meta || {}) });
    logKmongCheck(chk);
    return { check: chk, kmongPdf: f };
  } catch (e) { return { error: e.message }; }
});
async function buildSpreadCoverTmp(cvPlan, spread, outPdf, workDir) {
  const r = await require('./core/book/pdf-builder').buildCoverPdf({ imagePath: cvPlan.hasImg ? S.parsed.coverImagePath : null, spread, outPdf, workDir, log, compose: cvPlan.compose });
  return r && r.success;
}

// 표지 이미지 첨부 — 스프레드 기대 치수와 검증(±1mm 또는 비율 1%).
ipcMain.handle('book-attach-cover', async () => {
  if (!S.parsed || S.parsed.kind !== 'book') return currentDTO();
  const r = await dialog.showOpenDialog(win, {
    // ⚠ TIFF 는 Chromium <img> 렌더 불가(표지가 빈 흰색으로 인쇄됨) → 필터에서 제외.
    title: '표지 이미지(앞표지+책등+뒷표지 통합 스프레드) 첨부',
    properties: ['openFile'], filters: [{ name: '이미지 (PNG/JPG/WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  if (r.canceled || !r.filePaths[0]) return currentDTO();
  const fp = r.filePaths[0];
  S.parsed.coverImagePath = fp;
  // 치수 검증 (이미지 헤더에서 px 읽기 — readImageSize 는 {w,h} 반환. width/height 아님 주의!)
  try {
    const { readImageSize } = require('./vrew/vrew-builder');
    const dim = readImageSize ? readImageSize(fp) : null;
    if (dim && dim.w) {
      S.parsed._coverCheck = coverCheckFor(S.parsed, dim.w, dim.h, S.parsed._lastPages || 0);
      const c = S.parsed._coverCheck;
      if (!c.ok && c.flapHint) log(`⚠ 이 표지 파일은 날개 ${c.flapHint === 'file-has-flaps' ? '포함' : '없는'} 치수입니다 — 날개 설정을 확인하세요`);
      log(c.ok
        ? `🖼 표지 첨부: ${path.basename(fp)} (${dim.w}×${dim.h}px${c.lowDpi ? ' · ⚠ 실효 ' + c.effectiveDpi + 'dpi < 300' : ''})`
        : `⚠ 표지 치수 불일치: ${dim.w}×${dim.h}px — 기대 ${c.expected.widthPx}×${c.expected.heightPx}px (${c.expected.widthMm}×${c.expected.heightMm}mm)`);
      if ((S.parsed._lastPages || 0) <= 0) log('ℹ 아직 쪽수 미확정(미리보기/PDF 전) — 조판 후 쪽수가 정해지면 표지 치수를 다시 확인하세요.');
    } else { S.parsed._coverCheck = null; log(`🖼 표지 첨부: ${path.basename(fp)} (치수 확인 불가 형식 — PNG/JPG 권장)`); }
  } catch (_) { S.parsed._coverCheck = null; log(`🖼 표지 첨부: ${path.basename(fp)}`); }
  rememberBookLayout({ coverImage: fp });
  storeActive();
  return currentDTO();
});
ipcMain.handle('book-clear-cover', () => {
  if (!S.parsed || S.parsed.kind !== 'book') return currentDTO();
  S.parsed.coverImagePath = null; S.parsed._coverCheck = null;
  rememberBookLayout({ coverImage: null });
  log('표지 이미지 제거');
  return currentDTO();
});

// 결합 라인 → 원본 파일·로컬 라인 (단일 파일이면 그대로)
function bookResolveLine(combinedLine) {
  const BK = require('./core/parsers/book-parser');
  const src = BK.resolveSourceLine(S.parsed, combinedLine);
  return src || { path: S.scriptPath, line: combinedLine };
}
function readFileLines(p) { try { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n'); } catch { return []; } }
function writeFileLines(p, lines) { fs.writeFileSync(p, lines.join('\n'), 'utf8'); }

// 구조 패널 — 예약 섹션 넣기/빼기 = 원고(.md)에 템플릿 삽입/삭제.
ipcMain.handle('book-toggle-section', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book' || !S.scriptPath) return currentDTO();
  const BK = require('./core/parsers/book-parser');
  const key = args.key;
  const rs = BK.reservedSections().find((x) => x.key === key);
  if (!rs) return currentDTO();
  const exists = [...(S.parsed.front || []), ...(S.parsed.back || []), ...(S.parsed.covers || [])].find((s) => s.key === key);
  if (args.on && !exists) {
    // 추가 — 필수(essential) 파일 끝에 템플릿 append (표시 순서는 파서가 관행대로 재배열)
    const target = bookEssentialPath();
    const lines = readFileLines(target);
    const tpl = BK.sectionTemplate(key).trimEnd();
    if (!isMultiBook() && rs.zone === 'front') {
      // 단일 파일 앞부속 — 첫 본문 장(비대괄호 ## 헤딩) 앞에 삽입
      let at = lines.length;
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^##\s+(.+)$/);
        if (m && !/^\[/.test(m[1].trim())) { at = i; break; }
      }
      lines.splice(at, 0, tpl, '');
    } else {
      lines.push(tpl);
    }
    writeFileLines(target, lines);
    log(`＋ [${rs.label}] 섹션 추가 → ${path.basename(target)}`);
  } else if (!args.on && exists) {
    // 제거 — 섹션 헤더가 있는 원본 파일에서 다음 헤딩 직전까지 삭제
    const src = bookResolveLine(exists.lineStart);
    const lines = readFileLines(src.path);
    let end = lines.length;
    for (let i = src.line + 1; i < lines.length; i++) {
      if (/^#{1,6}\s+/.test(lines[i].trim()) || /^===.*===$/.test(lines[i].trim())) { end = i; break; }
    }
    lines.splice(src.line, end - src.line);
    writeFileLines(src.path, lines);
    log(`－ [${rs.label}] 섹션 제거 (${path.basename(src.path)})`);
  } else { return currentDTO(); }
  return rebuildBook();
});

// 책 정보(메타) 편집 — 원고 상단 `> 라벨: 값` 줄을 갱신(없으면 삽입). title 은 H1.
const BOOK_META_LABELS = {
  subtitle: '부제', author: '저자', translator: '옮긴이', publisher: '출판사', issuer: '발행인',
  issueDate: '발행일', isbn: 'ISBN', isbnAddon: '부가기호', price: '정가', ebookPrice: '전자책', regNo: '출판등록',
  address: '주소', phone: '전화', fax: '팩스', homepage: '홈페이지', email: '이메일',
  editor: '편집인', blog: '블로그', facebook: '페이스북', instagram: '인스타그램',
  copyright: '저작권', trim: '판형', platform: '플랫폼', paper: '용지', flaps: '날개',
  colophonPos: '판권위치', halfTitle: '반표제지', footnoteMode: '각주방식', logo: '로고',
  qr: 'QR', qrLabel: 'QR라벨',
  ebookIsbn: '전자책ISBN', ebookIssueDate: '전자책발행일', legalText: '재사용문구', specialSections: '특별섹션', spineMm: '책등두께',
  headerEven: '머리글짝수', headerOdd: '머리글홀수', tocSize: '목차글자', tocLine: '목차행간', titleMax: '회목최대', headerGap: '머리글간격', lineBreak: '줄바꿈',
  ebookCover: '전자책표지', category: '카테고리', keywords: '키워드', tagline: '한줄소개', coverMaterial: '표지재질', printColor: '내지색', aiDisclosure: 'AI사용',
};
// 📜 판권 고지문 저장 — `[판권]` 섹션의 목록 줄(`* …`)만 바꾼다(다른 내용 — 박스·문단 — 은 그대로). 섹션이 없으면 새로 만든다.
//   notes = 줄마다 한 칸(빈 칸은 버린다) → 원고에 `* 줄` 로 적히고 판권에 그대로 실린다.
ipcMain.handle('book-colophon-notes', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book' || !S.scriptPath) return currentDTO();
  const notes = (Array.isArray(args.notes) ? args.notes : []).map((x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const exists = (S.parsed.back || []).find((s) => s.key === 'colophon');
  const bullets = notes.map((t) => '* ' + t);
  if (!exists) {
    if (!notes.length) return currentDTO();
    const target = bookEssentialPath(); const lines = readFileLines(target);
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    lines.push('', '## [판권]', '', ...bullets, '');
    writeFileLines(target, lines);
  } else {
    const src = bookResolveLine(exists.lineStart);
    const lines = readFileLines(src.path);
    let end = lines.length;
    for (let i = src.line + 1; i < lines.length; i++) { if (/^#{1,6}\s+/.test(lines[i].trim()) || /^===.*===$/.test(lines[i].trim())) { end = i; break; } }
    const isBullet = (l) => /^\s*[*\-]\s+\S/.test(l);
    let firstAt = -1;
    const kept = [];
    for (let i = src.line + 1; i < end; i++) {
      if (isBullet(lines[i])) { if (firstAt < 0) firstAt = kept.length; continue; }
      kept.push(lines[i]);
    }
    if (firstAt < 0) { while (kept.length && kept[kept.length - 1].trim() === '') kept.pop(); firstAt = kept.length; if (bullets.length) { kept.splice(firstAt, 0, '', ...bullets); } }
    else kept.splice(firstAt, 0, ...bullets);
    lines.splice(src.line + 1, end - src.line - 1, ...kept);
    writeFileLines(src.path, lines);
  }
  log(`📜 판권 고지문 ${notes.length}줄 저장`);
  return rebuildBook();
});
regBook('book-set-meta', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book' || !S.scriptPath) return currentDTO();
  const key = args.key; const value = String(args.value == null ? '' : args.value).trim();
  const target = bookEssentialPath();
  const lines = readFileLines(target);
  // title — 단일(우리 형식) 파일은 H1, 필수파일(다중)은 `책제목:` 메타 줄로
  if (key === 'title' && !isMultiBook()) {
    let done = false;
    for (let i = 0; i < lines.length; i++) {
      if (/^#\s+/.test(lines[i])) { lines[i] = '# ' + value; done = true; break; }
      if (/^##\s+/.test(lines[i])) break;
    }
    if (!done) lines.unshift('# ' + value);
    writeFileLines(target, lines);
    return rebuildBook();
  }
  const label = key === 'title' ? '책제목' : BOOK_META_LABELS[key];
  if (!label) return currentDTO();
  // 이 표준키에 매핑되는 기존 메타 줄 탐색 — `> 라벨:` 과 평문 `라벨:`(필수파일) 둘 다 인식
  // ⚠ H1(# 책제목)은 메타 영역보다 앞에 오는 '제목'이라 body 시작이 아님 — H2 이상(##)부터 body.
  //   (H1 을 body 로 치면 탐색 범위가 0줄 → 기존 메타 줄을 못 찾고 맨 앞에 중복 삽입 →
  //    파서는 아래(원래) 값을 쓰므로 규격 패널 변경이 전부 안 먹던 버그)
  const { parseBookText } = require('./core/parsers/book-parser');
  let bodyStart = lines.findIndex((l) => /^#{2,6}\s+/.test(l.trim()) || /^===.*===$/.test(l.trim()));
  if (bodyStart < 0) bodyStart = lines.length;
  // 같은 표준키의 메타 줄을 전부 수집 — 과거 버그(H1 오판)로 중복 삽입된 원고도 자가 정리
  const foundAll = []; // [{i, arrow}]
  for (let i = 0; i < bodyStart; i++) {
    const m = lines[i].trim().match(/^(>\s*)?([^:：#>\-*\s][^:：]{0,11})\s*[:：]/);
    if (!m) continue;
    const probe = parseBookText(`# t\n> ${m[2].trim()}: probe`, 't');
    if (probe.meta[key] === 'probe') foundAll.push({ i, arrow: !!m[1] });
  }
  // 파서는 '마지막 값 승리'이므로 마지막 줄을 갱신하고 나머지(중복)는 제거
  const last = foundAll.length ? foundAll[foundAll.length - 1] : null;
  const found = last ? last.i : -1;
  const hadArrow = last ? last.arrow : false;
  // 파일의 메타 줄 스타일(평문/>)을 따라 기록 — 필수파일은 평문 유지
  const style = (arrow) => (arrow ? `> ${label}: ${value}` : `${label}: ${value}`);
  if (value === '' && found >= 0) { for (const f of foundAll.slice().reverse()) lines.splice(f.i, 1); }
  else if (found >= 0) {
    lines[found] = style(hadArrow);
    for (const f of foundAll.slice(0, -1).reverse()) lines.splice(f.i, 1); // 중복 줄 정리
  }
  else if (value !== '') {
    // 마지막 메타 줄(또는 H1) 다음에 삽입 — 스타일은 기존 메타 줄과 통일
    let at = 0; let anyArrow = !isMultiBook();
    for (let i = 0; i < bodyStart; i++) {
      const t = lines[i].trim();
      if (/^#\s+/.test(t)) at = i + 1;
      else if (/^(>\s*)?[^:：#>\-*\s][^:：]{0,11}\s*[:：]/.test(t)) { at = i + 1; anyArrow = t.startsWith('>'); }
    }
    lines.splice(at, 0, style(anyArrow));
  } else return currentDTO();
  writeFileLines(target, lines);
  return rebuildBook();
});

// 미리보기 클릭-편집용 원본 조회 — 결합 라인 → 해당 원본 파일의 실제 줄 텍스트.
ipcMain.handle('book-get-lines', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  const start = Number(args.lineStart), end = Number(args.lineEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return null;
  const src = bookResolveLine(start);
  const lines = readFileLines(src.path);
  const endSrc = bookResolveLine(end);
  const localEnd = Math.min(endSrc.path === src.path ? endSrc.line : src.line + (end - start), lines.length - 1);
  if (src.line >= lines.length) return null;
  return { text: lines.slice(src.line, localEnd + 1).join('\n'), file: path.basename(src.path) };
});

// 미리보기 클릭-편집 — 결합 라인을 원본 파일·라인으로 역매핑해 그 파일만 수정.
ipcMain.handle('book-apply-edit', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book' || !S.scriptPath) return currentDTO();
  const start = Number(args.lineStart), end = Number(args.lineEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return currentDTO();
  const src = bookResolveLine(start);
  const lines = readFileLines(src.path);
  if (src.line >= lines.length) return currentDTO();
  const endSrc = bookResolveLine(end);
  const localEnd = Math.min(endSrc.path === src.path ? endSrc.line : src.line + (end - start), lines.length - 1);
  const newLines = String(args.text == null ? '' : args.text).replace(/\r\n/g, '\n').split('\n');
  lines.splice(src.line, localEnd - src.line + 1, ...newLines);
  writeFileLines(src.path, lines);
  log(`✏ 본문 수정 — ${path.basename(src.path)} ${src.line + 1}~${localEnd + 1}행 → ${newLines.length}행`);
  return rebuildBook();
});

// ePub(전자책) 생성 — 같은 원고로 POD PDF 와 병행 산출.
// ✔ ePub 규격 검증(W3C EPUBCheck) — 도구가 있는 PC(메인 PC)에서만. 가장 최근 .epub 또는 args.path.
regBook('book-epubcheck', async (_e, args = {}) => {
  try {
    const EC = require('./core/book/epubcheck');
    let target = args.path;
    if (!target) {
      const root = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
      const files = OL.listAll(root).filter((f) => /\.epub$/i.test(f));
      target = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    }
    if (!target || !fs.existsSync(target)) return { error: 'ePub 파일이 없습니다 — 먼저 「ePub 만들기」를 누르세요' };
    log(`✔ ePub 검증 중 — ${path.basename(target)}`);
    const r = await EC.runEpubCheck(target);
    if (r.missing) log('ℹ 이 PC 에는 EPUBCheck 도구가 없어 검증을 건너뜁니다(~/.priming-maker/tools)');
    else if (r.error) log('✗ ePub 검증 실패: ' + r.error);
    else log(`${r.ok ? '✅' : '⚠'} ePub 검증 — EPUB ${r.epubVersion} · 치명 ${r.nFatal} · 오류 ${r.nError} · 경고 ${r.nWarning} (EPUBCheck ${r.version})`);
    if (r.messages) for (const m of r.messages.slice(0, 12)) log(`   ${m.severity} ${m.id} ${m.where} — ${m.message}`);
    return { ...r, file: path.basename(target) };
  } catch (e) { return { error: e.message }; }
});
// 📘 전자책 표지 파일(JPG·PDF 만 업로드 가능 — PNG 는 JPG 로 변환해 쓴다). ePub 만들기·부크크 전자책 등록이 같은 함수를 쓴다.
//   반환: 파일 경로 또는 ''. 메타가 PNG/WebP 면 `<완성>/_작업/epub/_ebook-cover_<권>.jpg` 로 변환.
async function resolveEbookCoverFile(outRoot, base) {
  const WFx = require('./core/book/work-folder');
  const ec = WFx.resolveEbookCover({ meta: S.parsed.meta || {}, scriptPath: S.scriptPath, coverImagePath: S.parsed.coverImagePath });
  if (ec.warn) log(ec.warn);
  if (!ec.path) return '';
  if (!ec.needsConvert) { log(`🖼 전자책 표지: ${path.basename(ec.path)} (${ec.source === 'tool' ? '표지 도구 산출물' : '원고 메타'})`); return ec.path; }
  const out = path.join(WFx.tmpDir(outRoot, '', 'epub'), `_ebook-cover_${base}.jpg`);
  const j = await require('./core/book/cover-jpg').toUploadJpg(ec.path, out);
  if (j) log(`🖼 전자책 표지: ${path.basename(ec.path)}(PNG 등) → JPG 로 변환해 사용 (${(fs.statSync(j).size / 1048576).toFixed(1)}MB · 부크크는 JPG·PDF 만 업로드 가능)`);
  else log(`⚠ 전자책 표지 ${path.basename(ec.path)} 를 JPG 로 바꾸지 못했습니다(ffmpeg 없음·10MB 초과) — 인쇄 표지에서 앞표지를 잘라 씁니다`);
  return j || '';
}
// 📱 ePub 만들기 본체 — 「📱 ePub 만들기」와 전자책 미리보기(R22)가 같은 함수를 쓴다(미리보기가 실제 ePub 이어야 점검이 의미 있다).
//   args.previewOut 이 있으면 그 경로(임시)에 만들고 폴더를 열지 않는다 · args.__logs 배열이 있으면 로그 줄을 거기에도 모은다.
const _mainLog = log;   // 아래 함수 안에서 log 를 덮어쓰기 위해(로그 줄 수집)
async function bookBuildEpubImpl(args = {}) {
  if (!S.parsed || S.parsed.kind !== 'book') { log('열린 출판 원고가 없습니다.'); return { dto: currentDTO() }; }
  const log = (m) => { if (args.__logs) args.__logs.push(String(m)); _mainLog(m); };
  bookCancelReset();
  if (require('./core/book/pdf-builder').isCancelled()) return bookCancelledResult('ePub');
  try {
    const { buildEpub } = require('./core/book/epub-builder');
    const lo = bookLayoutOpts(args);   // 구조 패널 제외·대본 모드·경로 축약(내지와 동일)
    const { metaPlatformId } = require('./core/book/html-builder');
    const SC = require('./core/book/spine-calc');
    const PP = require('./core/book/platform-presets');
    const meta = S.parsed.meta || {};
    const outRoot = S.outRoot || bookOutRoot('book.md', S.preset);
    const base = bookFileBase();
    // 전자책 표지 크롭용 스프레드 정보 (인쇄 표지가 첨부돼 있을 때)
    const { spread } = bookSpec(meta, S.parsed._lastPages || 0);
    // 📘 전자책 표지 = 메타 `전자책표지` > 표지 도구가 만든 `부속/…_전자책앞표지.jpg` > (없으면 아래 인쇄 표지에서 크롭). 부크크 업로드는 JPG·PDF 뿐이라 PNG 지정은 JPG 로 바꿔 쓴다.
    const ebookCoverPath = await resolveEbookCoverFile(outRoot, base);
    // 쪽수 미확정(책등 0mm)이면 인쇄 표지 크롭 위치가 어긋남 → 표지 크롭 생략(전자책표지 메타가 있으면 그걸 사용).
    const pagesKnown = (S.parsed._lastPages || 0) > 0;
    if (!pagesKnown && S.parsed.coverImagePath) log('ℹ 쪽수 미확정 — 인쇄 표지에서 앞표지 자동 크롭을 건너뜁니다(미리보기/PDF 후 다시 만들면 포함). `> 전자책표지:` 메타가 있으면 그걸 사용합니다.');
    const r = await buildEpub(S.parsed, {
      outPath: args.previewOut || OL.outPath(outRoot, 'ebook', 'epub', base),
      tmpDir: WF.tmpDir(outRoot, '', 'epub'),   // 전자책 표지 조각(_ebook-cover_<권>.jpg) — 완성 폴더면 _작업/epub
      coverTmpName: `_ebook-cover_${base}.jpg`,
      ebookCoverPath,
      baseDir: S.scriptPath ? path.dirname(S.scriptPath) : outRoot,
      coverImagePath: pagesKnown ? (S.parsed.coverImagePath || null) : null,
      // 🔑 구조 패널 제외·영상 대본 모드·경로 축약을 내지와 똑같이 — 안 넘기면 종이책과 전자책이 갈린다.
      excluded: lo.excluded, scriptMode: lo.scriptMode, scriptHideShots: lo.scriptHideShots,
      hidePaths: lo.hidePaths, specialKeyword: lo.specialKeyword,
      // 📘 기본 EPUB 2.0(부크크 전자책) + 한자 글꼴 동봉 — 화면/호출에서 epubVersion:'3'·embedFonts:'none' 으로 바꿀 수 있다
      epubVersion: args.epubVersion, embedFonts: args.embedFonts,
      spread, log,
    });
    if (r.success && !args.previewOut) { try { OL.removeLegacy(outRoot, 'ebook', base, ['epub']); } catch (_) {} }
    if (r.success && !args.noOpen && !args.previewOut) { try { shell.openPath(outRoot); } catch {} }
    return { dto: currentDTO(), epubPath: r.epubPath };
  } catch (e) {
    log('✗ ePub 오류: ' + e.message);
    return { dto: currentDTO(), error: e.message };
  }
}
regBook('book-build-epub', async (_e, args = {}) => bookBuildEpubImpl(args));

// 📱 전자책 미리보기(R22) — 실제 ePub 을 임시 폴더에 만들어 spine 문서 목록 + 사전 점검을 돌려준다. 문서 하나는 book-ebook-doc 로.
let _ebookPrev = { path: '' };
regBook('book-ebook-preview', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { error: '열린 출판 원고가 없습니다.' };
  const EP = require('./core/book/ebook-preview');
  const outRoot = S.outRoot || bookOutRoot('book.md', S.preset);
  const out = path.join(WF.tmpDir(outRoot, '_preview', 'preview'), 'ebook-preview.epub');   // 완성 폴더면 _작업/preview — 출력 폴더를 어지럽히지 않는다
  try { fs.mkdirSync(path.dirname(out), { recursive: true }); } catch {}
  const logs = [];
  const r = await bookBuildEpubImpl({ ...args, previewOut: out, noOpen: true, __logs: logs });
  if (r.error || !fs.existsSync(out)) return { error: r.error || 'ePub 을 만들지 못했습니다(로그 확인)' };
  _ebookPrev = { path: out };
  try {
    const meta0 = S.parsed.meta || {};
    const pfId = require('./core/book/html-builder').metaPlatformId(meta0);
    const overseas = pfId === 'kdp' || pfId === 'd2d';
    // 🇺🇸 D2D 는 EPUBCheck 통과가 필수 — 도구가 있으면 돌린다(KDP 는 Kindle Previewer 권장이라 참고용 · 도구가 있을 때만)
    let epubcheck = null;
    if (overseas) { try { epubcheck = await require('./core/book/epubcheck').runEpubCheck(out); } catch (e) { epubcheck = { error: e.message }; } }
    const info = EP.inspectEpub(out, { meta: meta0, logs, footnoteCount: Object.keys(S.parsed.footnotes || {}).length, platformId: overseas ? pfId : null, lang: require('./core/book/book-lang').langOf(meta0), bytes: fs.statSync(out).size, epubcheck });
    return { ...info, bytes: fs.statSync(out).size };
  } catch (e) { return { error: 'ePub 점검 실패: ' + e.message }; }
});
regBook('book-ebook-doc', async (_e, args = {}) => {
  if (!_ebookPrev.path || !fs.existsSync(_ebookPrev.path)) return { error: '전자책 미리보기를 먼저 만드세요' };
  return require('./core/book/ebook-preview').readDoc(_ebookPrev.path, String(args.href || ''));
});

// ISBN 바코드(EAN-13 + 부가기호) 생성 — SVG 를 출력폴더에 저장 + 렌더러(PNG 변환용)에 반환.
ipcMain.handle('book-export-barcode', (_e) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { error: '출판 원고가 없습니다' };
  const meta = S.parsed.meta || {};
  if (!meta.isbn) return { error: 'ISBN 이 없습니다 — 책 정보에서 ISBN 을 입력하세요.' };
  const { isbnBarcodeSvg } = require('./core/book/isbn-barcode');
  const r = isbnBarcodeSvg(meta.isbn, meta.isbnAddon || '', { height: 200, quiet: 11 }); // 표지 자동조판과 동일 규격(GS1)
  if (!r) return { error: 'ISBN 형식 오류(체크 자릿수 불일치): ' + meta.isbn };
  const outRoot = S.outRoot || bookOutRoot('book.md', S.preset);
  try { fs.mkdirSync(outRoot, { recursive: true }); } catch {}
  const svgPath = path.join(outRoot, `ISBN바코드_${r.isbn13}.svg`);
  try { fs.writeFileSync(svgPath, r.svg, 'utf8'); } catch (e) { return { error: '저장 실패: ' + e.message }; }
  log(`🏷 ISBN 바코드 생성 — ${r.isbn13}${meta.isbnAddon ? ' + 부가기호 ' + meta.isbnAddon : ''} → ${path.basename(svgPath)} (표지 뒷면 오른쪽 하단에 배치)`);
  return { svg: r.svg, svgPath, isbn13: r.isbn13, widthPx: r.widthPx, heightPx: r.heightPx };
});

// 렌더러가 만든 이미지(dataURL — 표지 가이드 PNG·바코드 PNG)를 출력폴더에 저장.
ipcMain.handle('book-save-asset', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { error: '출판 원고가 없습니다' };
  const name = _safeFolder(String(args.name || 'asset.png'));
  const m = String(args.dataUrl || '').match(/^data:[^;]+;base64,(.+)$/);
  if (!m) return { error: '잘못된 데이터' };
  const outRoot = S.outRoot || bookOutRoot('book.md', S.preset);
  try {
    fs.mkdirSync(outRoot, { recursive: true });
    const p = path.join(outRoot, name);
    fs.writeFileSync(p, Buffer.from(m[1], 'base64'));
    log(`💾 저장: ${name} → ${outRoot}`);
    return { path: p };
  } catch (e) { return { error: '저장 실패: ' + e.message }; }
});

// 대본 수정 — 편집한 텍스트로 재파싱(+원본 .md 갱신). 출판 다중 파일이면 결합본(읽기 전용 배너 포함).
ipcMain.handle('get-script-text', () => {
  if (S.parsed && S.parsed.kind === 'book') return bookScriptText();
  try { return fs.readFileSync(S.scriptPath, 'utf8'); } catch { return ''; }
});
ipcMain.handle('apply-script-text', (_e, args = {}) => {
  const text = String((args && args.text) || '');
  if (!text.trim()) { log('대본 내용이 비어 있습니다'); return S.parsed ? currentDTO() : null; }
  if (S.mode === 'book' || (S.parsed && S.parsed.kind === 'book')) return applyBookText(text); // 출판 — book-parser 로
  S.parsed = P.parseScriptText(text, currentMode(), presetThresholds(S.preset));
  storeActive();
  if (S.scriptPath) { try { writeScriptAtomic(S.scriptPath, text); } catch (e) { log('대본 파일 저장 실패: ' + e.message); } }
  log(`✏ 대본 수정 적용 — 재파싱 (편 ${S.parsed.projects.length})`);
  return P.toDTO(S.parsed);
});


// 롱폼 재분할 — 분할옵션(도입부/본론/짧은/긴) 변경 시 대본을 새 임계값으로 다시 파싱.
//   ⚠ 재파싱이라 기존 TTS/이미지 매핑은 초기화됨(PrimingFlow 자동 재분할과 동일).
ipcMain.handle('resplit', (_e, args = {}) => {
  if (!S.parsed || !S.scriptPath) throw new Error('대본을 먼저 여세요.');
  if (currentMode() !== 'longform') return P.toDTO(S.parsed);
  const splitMode = (args.splitMode === 'sentence' || args.splitMode === 'h2') ? args.splitMode : 'h3';
  const th = { introSentenceSize: args.intro, mainSentenceSize: args.main, shortLen: args.short, longLen: args.long, splitMode };
  S.parsed = P.parseScript(S.scriptPath, 'longform', th);
  storeActive();
  const g = S.parsed.projects[0] ? S.parsed.projects[0].groups.length : 0;
  const smLabel = splitMode === 'h3' ? 'H3 섹션' : splitMode === 'h2' ? 'H2 섹션' : '문장';
  log(`🔁 롱폼 재분할(${smLabel}): 도입부 ${args.intro} · 본론 ${args.main} · 짧은 ${args.short} · 긴 ${args.long} → 그룹 ${g}개`);
  return P.toDTO(S.parsed);
});

// 도입부 비디오 준비 — 도입부(phase 도입) 문장만 TTS → 10초 기준으로 도입부 그룹 재배치(I2V/LTX 10초 한계).
ipcMain.handle('intro-video-prep', async (_e, args = {}) => {
  if (!S.parsed) throw new Error('대본을 먼저 여세요.');
  const pr = S.parsed.projects[0];
  if (!pr) return P.toDTO(S.parsed);
  const preset = scriptVoicePreset(resolvePreset(args.presetName || null), pr);   // 🔑 이름이 이긴다(낡은 전역 금지) · 🎙 대본 목소리
  if (!preset) throw new Error('프리셋을 찾을 수 없습니다.');
  const speed = (args.speed && Number(args.speed) > 0) ? Number(args.speed) : 1.0;
  const introSents = pr.sentences.filter((s) => s.isIntro);
  if (!introSents.length) { log('도입부 문장이 없습니다 — 대본에 "## 도입" 헤더가 필요합니다.'); return P.toDTO(S.parsed); }
  resetWorkAbort();
  log(`🎬 도입부 ${introSents.length}문장 TTS 후 10초 재배치… (${voiceLabel(preset)})`);
  const { mgr, ok } = await P.makeTtsManager(log, preset);
  if (!ok) throw new Error(`TTS 엔진 '${TtsEngines.resolveEngine(preset)}' 미가동 (서버 또는 API 키 확인)`);
  const ttsDir = shortsDirs(S.outRoot, pr.shortsNum).tts;
  await P.fillTtsList(introSents, preset, mgr, ttsDir, log, () => S.abort, speed, '도입부', pushDtoUpdate);
  try { await mgr.stop(); } catch {}
  const { regroupIntroByTtsDuration } = require('./core/group-builder');
  // 🔑 영상 한 개가 덮는 길이 = ComfyUI 비디오 최대 길이(videoMaxSec, 기본 8초). 10초로 묶으면 영상이 최대 2초 모자랐다(2026-09-24).
  //   그래도 남는 차이는 .vrew 를 만들 때 core/video-fit 이 느리게·반복으로 채운다.
  let maxSec = 10;
  try { const vm = Number(require('./core/comfy-video').loadConfig().videoMaxSec); if (vm > 0 && vm < maxSec) maxSec = vm; } catch (_) {}
  const res = regroupIntroByTtsDuration(pr, { maxSec });
  log(`✓ 도입부 ${maxSec}초 재배치 완료 (${maxSec}초 초과 그룹 ${res.overGroupIds.length}개)`);
  pushDtoUpdate();
  return P.toDTO(S.parsed);
});

// 🖼 영상의 한 장면(정지 그림) — ② 칸 오른쪽 작은 그림용(v0.5.59).
//   🔴 클립마다 <video> 를 두면 331개 클립 = 영상 플레이어 331개 → Chromium 한도(약 75개)를 넘어 **검은 화면**이 됐다
//   (0902 · 전체 클립에 깐 삽입 영상). 그래서 ffmpeg 로 한 장만 뽑아 캐시(~/.priming-maker/thumb-cache)에 둔다.
//   t = 그 클립이 보일 때 영상이 흐른 시간(초) — 파일 길이로 나눈 나머지 · 0.5초 단위로 묶어 캐시를 나눠 쓴다.
const _vfDur = new Map();
const _vfQ = { n: 0, wait: [] };
async function _vfSlot(fn) {
  if (_vfQ.n >= 2) await new Promise((r) => _vfQ.wait.push(r));
  _vfQ.n++;
  try { return await fn(); } finally { _vfQ.n--; const nx = _vfQ.wait.shift(); if (nx) nx(); }
}
ipcMain.handle('video-frame', async (_e, args = {}) => {
  const file = args.file;
  try {
    if (!file || !fs.existsSync(file)) return null;
    const st = fs.statSync(file);
    const sig = file + '|' + Math.trunc(st.mtimeMs) + '|' + st.size;
    let dur = _vfDur.get(sig);
    if (dur == null) { dur = Number(await require('./core/media-utils').getMediaDuration(file)) || 0; _vfDur.set(sig, dur); }
    let t = Math.max(0, Number(args.t) || 0);
    if (dur > 0.6) t = t % dur;
    t = Math.max(0.5, Math.round(t * 2) / 2);   // 첫 프레임은 검은 경우가 많다(페이드 인)
    if (dur > 0 && t > dur - 0.2) t = Math.max(0, dur - 0.3);
    const dir = path.join(os.homedir(), '.priming-maker', 'thumb-cache');
    const out = path.join(dir, require('crypto').createHash('sha1').update(sig + '|' + t).digest('hex').slice(0, 20) + '.jpg');
    if (fs.existsSync(out) && fs.statSync(out).size > 200) return out;
    fs.mkdirSync(dir, { recursive: true });
    const FF = require('./core/media-utils').getFfmpegPath();
    await _vfSlot(() => new Promise((resolve) => {
      const cp = require('child_process').spawn(FF, ['-y', '-loglevel', 'error', '-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '5', out], { windowsHide: true });
      cp.on('error', () => resolve()); cp.on('close', () => resolve());
    }));
    return fs.existsSync(out) && fs.statSync(out).size > 200 ? out : null;
  } catch (_) { return null; }
});

const _srvAudioMemo = new Map();   // 이름 → data URL (이 실행 동안)
ipcMain.handle('read-audio', async (_e, p0) => {
  const p = resolveRefPath(p0);   // `srv:<이름>` 도 이 PC 에 실제 파일이 있으면 미리듣기 가능
  // 🔈 이 PC 에 파일이 없는 서버 목소리(아내 PC)는 서버에서 원본을 받아 튼다 — 어느 PC 에서나 같은 소리(v0.7.2 · 로이)
  if (!p && /^srv:./.test(String(p0 || ''))) {
    const nm = String(p0).slice(4);
    if (_srvAudioMemo.has(nm)) return _srvAudioMemo.get(nm);
    try { const buf = await require('./tts/asr-client').getServerVoiceAudio(nm); if (buf) { const u = 'data:audio/wav;base64,' + buf.toString('base64'); _srvAudioMemo.set(nm, u); return u; } } catch {}
    return null;
  }
  if (!p) return null;
  try {
    const buf = fs.readFileSync(p);
    const ext = path.extname(p).toLowerCase();
    const mime = ({ '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mpga': 'audio/mpeg', '.mpeg': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.mp4': 'video/mp4' })[ext] || 'application/octet-stream';   // ⚠ 형식을 모르면 오디오 태그가 못 튼다(m4a·flac·ogg 삽입 음악이 미리듣기에서 안 나왔다)
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return null; }
});

// 🎵 미리보기 — 이 대본에서 실제로 쓰일 채널 배경음악 파일(폴더면 대본마다 고른 한 곡)
ipcMain.handle('bgm-preview-file', (_e, args = {}) => {
  try {
    const p = args.presetName ? P.getPreset(args.presetName) : S.preset;
    const r = _resolveBgm(p || {}, S.scriptPath, null);
    return r && r.bgm && r.bgm.enabled ? { file: r.bgm.audioPath, volume: r.bgm.volume } : null;
  } catch { return null; }
});
// 🎵🤖 지금 대본의 배경음악을 AI 가 다시 고른다(➕ 삽입 리본 🤖 · v1.0.65) — 채널이 폴더 + AI 를 켰을 때만. 기억을 덮어쓴다.
ipcMain.handle('bgm-ai-pick', async (_e, args = {}) => {
  const p = args.presetName ? P.getPreset(args.presetName) : S.preset;
  if (!p || !p.bgmOn || !p.bgmPath) return { ok: false, error: '배경음악이 꺼져 있습니다' };
  try { if (!fs.statSync(p.bgmPath).isDirectory()) return { ok: false, error: 'AI 선곡은 「폴더」를 골랐을 때만 됩니다' }; } catch (_) { return { ok: false, error: '배경음악 폴더를 찾지 못했습니다' }; }
  if (!S.scriptPath) return { ok: false, error: '먼저 대본을 여세요' };
  if (!require('./core/claude-api').available()) return { ok: false, error: 'Claude API 키가 없습니다 — ⚙ 설정 → 🔑 API 키' };
  const r = await ensureBgmAiPick({ ...p, bgmAi: true }, S.scriptPath, ((S.parsed && S.parsed.projects) || [])[0], log, { force: true });
  return r ? { ok: true, name: r.name, why: r.why } : { ok: false, error: 'AI 가 곡을 고르지 못했습니다 — 로그를 보세요' };
});
// 🔎 Pixabay 음악 찾기 — Claude 가 대본 분위기로 영어 검색어를 정하고 Pixabay 음악 검색 페이지를 연다(받기는 사람 · Pixabay 는 음악 API 가 없다)
ipcMain.handle('bgm-pixabay-search', async (_e, args = {}) => {
  const BP = require('./core/bgm-pick'); const CA = require('./core/claude-api');
  const p = (args.presetName ? P.getPreset(args.presetName) : S.preset) || {};
  let kw = null;
  if (S.scriptPath && CA.available()) {
    const brief = BP.scriptBrief({ name: path.basename(S.scriptPath), sentences: (((S.parsed && S.parsed.projects) || [])[0] || {}).sentences || [], scope: BP.normScope(p.bgmScope) });
    const r = await CA.ask({ use: 'bgm', text: BP.buildSearchPrompt(brief), maxTokens: 300, timeoutMs: 60000, log, label: 'Pixabay 검색어' });
    kw = r && r.ok ? BP.parseKeywords(r.text, CA.parseJson) : null;
    if (!kw) log(`⚠ Pixabay 검색어를 정하지 못했습니다 — ${(r && r.error) || '답을 읽지 못했습니다'} · 음악 첫 화면을 엽니다`);
  }
  const url = BP.pixabayUrl(kw && kw.keywords);
  log(`🔎 Pixabay 음악 찾기: ${kw ? kw.keywords.join(' ') : '(검색어 없음)'}${kw && kw.why ? ` — ${kw.why}` : ''} · 받은 곡은 배경음악 폴더에 넣으세요`);
  await openLink(url);
  return { ok: true, url, keywords: kw ? kw.keywords : [], why: kw ? kw.why : '' };
});
// 렌더러(화면)에서 난 줄도 파일에 남긴다 — 🐞 화면 오류처럼 main 을 거치지 않는 것들.
//   ⚠ main 이 보낸 줄은 이미 파일에 있으므로 렌더러가 되보내지 않는다(중복 방지 — App.jsx onLog 참조).
ipcMain.handle('append-log', (_e, line) => { logToFile(`[화면] ${String(line)}`); if (_errRep) { try { _errRep.onLine(`[화면] ${String(line)}`); } catch (_) {} } return true; });

// ── 🔐 회원 확인 IPC · 오류 자동 전송(v0.9.26 · LIC 는 파일 위쪽 · 로그인·토큰은 core/license) ──
//   ⛔ 토큰을 렌더러로 돌려주지 않는다 — 화면에는 이메일·회원 상태·만료일·기기 목록만.
function licPublic(s) {
  s = s || {};
  return { enforced: LIC.enforce, ok: licOk(), member: !!s.ok, admin: !!s.admin, email: s.email || '', expiresAt: s.expiresAt || null,
    points: s.points || null, kie: s.kie == null ? null : s.kie, reason: s.reason || null, offline: !!s.offline, graceUntil: s.graceUntil || null, deviceLimit: s.deviceLimit == null ? null : s.deviceLimit,
    devices: (s.devices || []).map((d) => ({ name: d.name || '', lastSeen: d.last_seen || null, me: d.device_id === (LIC.L ? LIC.L.deviceId() : '') })),
    autoLog: LIC.L ? LIC.L.readState().autoLog !== false : true, owner: isOwner(), site: require('./core/license').SITE_DEVICES,
    edition: ED.EDITION, features: ED.features(isOwner) };   // 🏠🛒 화면은 owner 대신 features 로 로이 전용 기능을 가른다(v1.0.26)
}
async function licCheck(why, quiet) {
  const prevOk = !!(LIC.state && LIC.state.ok);
  const s = await licApi().check();
  LIC.state = s;
  if (quiet && s.ok && prevOk) { licStartReporter(); return s; }   // v0.9.80 — 포인트 갱신용 잦은 확인(1분)은 상태가 그대로면 로그를 남기지 않는다
  log(s.ok ? `🔐 회원 확인 ✓${s.admin ? ' (관리자)' : ''}${s.offline ? ' — 인터넷 연결 없음 · 여유 기간' : ''}${s.expiresAt ? ' · 만료 ' + String(s.expiresAt).slice(0, 10) : ''}`
    : `🔐 회원 확인 — ${({ logged_out: '로그인 필요', bad_login: '이메일·비밀번호가 맞지 않음', not_member: '회원 기간 없음', expired: '회원 기간 만료', device_limit: 'PC 대수 초과', offline: '인터넷 연결 없음(여유 기간 지남)' })[s.reason] || s.reason}${why ? ' · ' + why : ''}`);
  licStartReporter();
  return s;
}
// 오류 자동 전송 — 회원으로 확인된 설치본에서만(개발 실행·E2E 는 끔 · PM_LICENSE_FORCE 면 켬) · ⚙ 계정에서 끌 수 있다
function licStartReporter() {
  if (_errRep || !LIC.enforce) return;
  const { createReporter } = require('./core/error-report');
  _errRep = createReporter({
    delayMs: Number(process.env.PM_ERRREP_DELAY_MS) || 60000,   // 시험만 짧게
    isOn: () => !!(LIC.state && LIC.state.ok && !LIC.state.offline) && licApi().readState().autoLog !== false,
    day: () => _kstDayStr(),
    readTail: async (n) => { const f = path.join(LOG_DIR, `${_kstDayStr()}.log`); const t = await fs.promises.readFile(f, 'utf8'); return t.split(/\r?\n/).slice(-n).join('\n'); },
    send: async (p) => { const r = await licApi().sendLog({ ...p, appVersion: _diskVersion() }); logToFile(`📮 오류 로그 자동 전송 ${r && r.ok ? '— 보냄' : '— 못 보냄(' + ((r && r.reason) || '?') + ')'}`); return r; },
  });
}
function _diskVersion() { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || ''; } catch (_) { return ''; } }
app.whenReady().then(() => { if (LIC.enforce) LIC.ready = licCheck('앱 시작').catch((e) => { LIC.state = { ok: false, reason: 'error' }; log('🔐 회원 확인 중 문제: ' + e.message); }); });
// 🧩 관리자 = 우리 kie 계정 잔액을 「kie크레딧」으로(v0.9.93 · 로이 2026-10-21 「판매자가 가진 크레딧 786 을 관리자는 남은 크레딧으로」)
//   이 PC 의 kie 키로 kie 에 직접 묻는다(무료 GET · 1분 기억) — 같은 키를 넣은 PC 끼리 같은 잔액을 보고 함께 쓴다 · 회원은 묻지 않는다
const _kieBal = { at: 0, v: null };
async function licWithKie(s, force) {
  const out = licPublic(s);
  if (force) _kieBal.at = 0;   // 충전 직후 등 — 1분 기억을 건너뛰고 바로 다시 묻는다(「충전했는데 안 바뀐다」 v0.9.107)
  if (!out.admin) return out;
  try {
    const KIE = require('./core/kie-api');
    if (!KIE.hasKey()) { out.kie = null; out.kieNoKey = true; return out; }
    if (Date.now() - _kieBal.at > 60 * 1000) { const r = await KIE.credits(KIE.kieKey()); _kieBal.at = Date.now(); if (r && r.ok && Number.isFinite(r.credits)) _kieBal.v = r.credits; }
    if (_kieBal.v != null) out.kie = _kieBal.v;
  } catch (_) {}
  return out;
}
ipcMain.handle('license-state', async () => { if (LIC.ready) await LIC.ready; return licWithKie(LIC.state); });
ipcMain.handle('license-recheck', async (_e, o) => { if (LIC.enforce) await licCheck('다시 확인', !!(o && o.quiet)); return licWithKie(LIC.state, !!(o && o.force)); });
ipcMain.handle('license-login', async (_e, a = {}) => {
  if (!LIC.enforce && !process.env.PM_LICENSE_API) return licPublic(LIC.state);
  const s = await licApi().login(a.email, a.password);
  LIC.state = s;
  log(s.ok ? `🔐 로그인 ✓ ${s.email || ''}` : `🔐 로그인 — ${s.reason}`);
  licStartReporter();
  return licPublic(s);
});
// 🆕 앱 안 회원가입 + 가입 코드(v0.9.98) — 가입(세션까지) → 코드가 있으면 이용 기간 부여 요청 → 회원 확인. 코드·비밀번호는 로그에 싣지 않는다
async function _licFinish(extra) {
  LIC.state = await licApi().check();
  log(LIC.state.ok ? '🔐 회원 확인 ✓ (가입·코드 뒤)' : `🔐 회원 확인 — ${LIC.state.reason}`);
  licStartReporter();
  return { ...licPublic(LIC.state), ...extra };
}
ipcMain.handle('license-signup', async (_e, a = {}) => {
  const months = String(a.code || '').trim() ? null : Number(a.months) || null;   // 🗓 코드가 있으면 코드가 이긴다(이벤트·체험) · 없으면 고른 기간으로 신청
  const r = await licApi().signup(a.email, a.password, { consent: true, months });   // 화면이 약관 체크 없이는 가입 버튼을 열지 않는다 · 확인 메일을 거치면 고른 기간은 첫 로그인 뒤 신청
  if (!r.ok) { log(`🔐 앱 가입 — ${r.reason}`); LIC.state = { ok: false, reason: r.reason, email: r.email || String(a.email || '').trim() }; return licPublic(LIC.state); }
  log('🔐 앱 가입 ✓');
  let ex = {};
  if (String(a.code || '').trim()) { const c = await licApi().redeem(a.code); ex = c.ok ? { redeemDays: c.days } : { redeemReason: c.reason }; log(c.ok ? `🔐 가입 코드 ✓${c.days ? ' · ' + c.days + '일' : ''}` : `🔐 가입 코드 — ${c.reason}`); }
  else if (months) { const p = await licApi().apply(months); ex = p.ok ? {} : { applyReason: p.reason }; log(p.ok ? `🔐 이용 신청 ✓ ${months}개월(승인 대기)` : `🔐 이용 신청 — ${p.reason}`); }
  return _licFinish(ex);
});
// 🗓 기간 골라 가입(v1.0.32 · docs/요청서_wise-priming-기간선택가입.md) — 기간표(금액은 서버) · 신청 · 내 신청(승인 대기 화면의 계좌·금액·입금자명 규칙). 계좌는 로그에 싣지 않는다
ipcMain.handle('license-plans', async () => licApi().plans());
ipcMain.handle('license-apply', async (_e, a = {}) => {
  const p = await licApi().apply(a.months);
  log(p.ok ? `🔐 이용 신청 ✓ ${Number(a.months)}개월(승인 대기)` : `🔐 이용 신청 — ${p.reason}`);
  return p;
});
ipcMain.handle('license-application', async () => licApi().applicationMine());
ipcMain.handle('license-redeem', async (_e, a = {}) => {
  const c = await licApi().redeem(a.code);
  log(c.ok ? `🔐 가입 코드 ✓${c.days ? ' · ' + c.days + '일' : ''}` : `🔐 가입 코드 — ${c.reason}`);
  return _licFinish(c.ok ? { redeemDays: c.days } : { redeemReason: c.reason });
});
// 🆕 구글로 계속하기(v0.9.100) — 브라우저 로그인 + 127.0.0.1 복귀(PKCE · core/license-oauth) → 세션 → 회원 확인. 진행 중 하나만.
let _googleLogin = null;
ipcMain.handle('license-google', async () => {
  if (_googleLogin) return { ...licPublic(LIC.state), reason: 'google_busy' };
  const OA = require('./core/license-oauth');
  const pk = OA.makePkce();
  const lis = await OA.listen();
  _googleLogin = lis;
  try {
    if (!lis.port) { log('🔐 구글 로그인 — 돌아올 포트가 모두 사용 중'); return licPublic({ ok: false, reason: 'google_failed' }); }
    try { await openLink(OA.authorizeUrl(licApi().apiBase(), lis.port, pk.challenge)); } catch (_) { lis.cancel(); }
    const res = await lis.wait;
    if (!res.code) { log(`🔐 구글 로그인 — ${res.error}`); return licPublic({ ok: false, reason: res.error === 'cancelled' ? 'logged_out' : res.error === 'timeout' ? 'google_timeout' : 'google_failed' }); }
    const x = await licApi().exchangeCode(res.code, pk.verifier);
    if (!x.ok) { log(`🔐 구글 로그인 — ${x.reason}`); return licPublic({ ok: false, reason: x.reason }); }
    log('🔐 구글 로그인 ✓');
    return _licFinish({});
  } finally { _googleLogin = null; }
});
ipcMain.handle('license-google-cancel', () => { if (_googleLogin) _googleLogin.cancel(); return true; });
ipcMain.handle('license-products', async () => licApi().products());
ipcMain.handle('license-open-url', (_e, url) => { try { if (!require('./core/license').isSiteUrl(url)) return false; openLink(String(url)); return true; } catch (_) { return false; } });
ipcMain.handle('license-logout', async () => { licApi().logout(); LIC.state = { ok: false, reason: 'logged_out' }; log('🔐 로그아웃'); return licPublic(LIC.state); });
ipcMain.handle('license-set-autolog', async (_e, on) => { licApi().writeState({ autoLog: on !== false }); log(`📮 오류 로그 자동 전송 ${on !== false ? '켬' : '끔'}`); return licPublic(LIC.state); });
ipcMain.handle('license-report', async (_e, a = {}) => {   // 🐞 문제 보고(수동) — 그날 로그 전체(끝 64KB) + 회원이 쓴 설명
  const { scrub } = require('./core/log-scrub');
  let tail = ''; try { tail = await fs.promises.readFile(path.join(LOG_DIR, `${_kstDayStr()}.log`), 'utf8'); } catch (_) {}
  const body = scrub(tail).slice(-21000);
  const r = await licApi().sendLog({ kind: 'report', summary: scrub(String(a.text || '문제 보고')).slice(0, 300), body, appVersion: _diskVersion() });
  log(r && r.ok ? '📮 문제 보고를 보냈습니다' : `📮 문제 보고를 못 보냈습니다(${(r && r.reason) || '?'})`);
  return { ok: !!(r && r.ok), reason: r && r.reason };
});
// 💳 크레딧 칸을 누르면 충전 페이지로 — 판매자(관리자) = kie 결제 페이지 · 회원 = primingwave.com 크레딧 충전 페이지(고정 주소 두 개뿐 · 렌더러가 주소를 정하지 않는다)
const KIE_BILLING_URL = (() => { try { return require('./core/studio-env').KIE_BILLING_URL; } catch (_) { return null; } })();   // 로이판 전용 파일 · 판매판엔 관리자가 없다
ipcMain.handle('open-charge-page', () => {
  try {
    if (isOwner() && KIE_BILLING_URL) { openLink(KIE_BILLING_URL); return { ok: true, kind: 'kie' }; }
    openLink(require('./core/license').SITE_CHARGE); return { ok: true, kind: 'site' };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('license-open-site', () => { try { openLink(require('./core/license').SITE_DEVICES); } catch (_) {} return true; });
// 👑 관리자 페이지 열기(v0.9.79) — 로이(관리자 계정)에게만 · 회원 PC 에서는 열지 않는다(주소는 공개돼 있어도 사이트가 관리자만 들인다)
ipcMain.handle('license-open-admin', () => { if (!isOwner()) return false; try { openLink(require('./core/license').SITE_ADMIN); } catch (_) {} return true; });
ipcMain.handle('open-logs', async () => {
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch {}
  shell.openPath(LOG_DIR);
  return LOG_DIR;
});
// 📤 등록 도우미 — 완성 파일 목록(크기 포함). 작가와 50MB 제한 등 사전 점검용.
// 🔎 부크크에 올리기 전 점검 — 흩어진 경고를 한 곳에(core/book/preflight.js). 사실만 모아 순수 함수에 넘긴다.
// 🇺🇸 KDP·D2D 내지 점검에 쓸 사실 — 여백·글자·쪽수 · 직전에 만든 내지 PDF 검사(글꼴 임베드·투명·주석·북마크) · 이미지 크기(·D2D 컬러 여부)
async function overseasInteriorFacts(args, pfId, dto) {
  const HB = require('./core/book/html-builder'), IC = require('./core/book/interior-check');
  const lo = bookLayoutOpts(args);
  const { o, trim, meta } = HB.resolveBookOptions(S.parsed, lo);
  // 이미지 — 본문·부속 블록의 ![](경로)
  const baseDir = S.scriptPath ? path.dirname(S.scriptPath) : process.cwd();
  const blocks = [];
  const take = (arr) => { for (const sec of (arr || [])) for (const b of (sec.blocks || [])) blocks.push(b); };
  take(S.parsed.front); take(S.parsed.back);
  for (const part of (S.parsed.parts || [])) take(part.chapters);
  const imgs = []; const seen = new Set();
  let rs = null; try { rs = require('./vrew/vrew-builder').readImageSize; } catch (_) {}
  for (const b of blocks) {
    if (!b || b.type !== 'image' || !b.src || /^(https?|data):/i.test(b.src) || seen.has(b.src)) continue;
    seen.add(b.src);
    const abs = path.isAbsolute(b.src) ? b.src : path.join(baseDir, b.src);
    if (!fs.existsSync(abs)) { imgs.push({ src: b.src, missing: true }); continue; }
    let sz = null; try { sz = rs && rs(abs); } catch (_) {}
    imgs.push({ src: b.src, abs, pxW: sz && sz.w || 0, pxH: sz && sz.h || 0 });
  }
  if (pfId === 'd2d') {   // D2D 는 그레이스케일 내지만 — 채도가 있는 이미지를 센다(ffmpeg signalstats)
    const { spawn } = require('child_process'); const ff = require('./core/media-utils').getFfmpegPath();
    for (const im of imgs.slice(0, 30)) {
      if (im.missing) continue;
      im.color = await new Promise((resolve) => {
        let out = ''; let ps; try { ps = spawn(ff, ['-v', 'error', '-i', im.abs, '-frames:v', '1', '-vf', 'scale=64:64,signalstats,metadata=print:file=-', '-f', 'null', '-'], { windowsHide: true }); } catch (_) { return resolve(false); }
        const to = setTimeout(() => { try { ps.kill(); } catch (_) {} resolve(false); }, 10000);
        ps.stdout.on('data', (d) => { out += d; }); ps.on('error', () => { clearTimeout(to); resolve(false); });
        ps.on('close', () => { clearTimeout(to); const m = out.match(/SATAVG=([\d.]+)/); resolve(!!(m && Number(m[1]) > 6)); });
      });
    }
  }
  // 직전 내지 PDF
  let pdf = null;
  const iv = listBookOutputs().filter((k) => k.kind === 'interior').sort((a, b) => b.mtime - a.mtime)[0];
  if (iv && iv.bytes < 400 * 1024 * 1024) { try { pdf = IC.scanPdf(fs.readFileSync(iv.path)); } catch (_) {} }
  return { platformId: pfId, pages: dto.lastPages, paper: meta && meta.paper, marginsMm: o.marginsMm, fontSizePt: o.fontSizePt, hasBleed: false, pdf, images: imgs.map(({ src, pxW, pxH, missing, color }) => ({ src, pxW, pxH, missing, color })), textWidthMm: trim.width - o.marginsMm.inner - o.marginsMm.outer };
}
// 🇺🇸 KDP·D2D 등록 복사 도우미(R27) — 등록정보 파일(`기준\등록\<작품>.KDP등록정보.md`)·원고 메타로 항목·체크리스트를 만든다. 자동 입력·제출은 없다.
ipcMain.handle('book-overseas-register', async () => {
  if (!S.parsed || S.parsed.kind !== 'book') return { error: '열린 출판 원고가 없습니다.' };
  try {
    const OR = require('./core/book/overseas-register');
    const meta = S.parsed.meta || {};
    const pid = require('./core/book/html-builder').metaPlatformId(meta);
    if (pid !== 'kdp' && pid !== 'd2d') return { error: '원고 메타 `> 플랫폼:` 이 KDP 또는 D2D 일 때 쓰는 도우미입니다(출판 화면 「책 정보」에서 플랫폼 선택).' };
    const info = OR.loadOverseasInfo(S.scriptPath, pid);
    // 삽화 수 — 본문·부속 블록의 이미지(퍼블릭 도메인 차별판 10점 이상 검사)
    let ill = 0; const take = (arr) => { for (const sec of (arr || [])) for (const b of (sec.blocks || [])) if (b && b.type === 'image') ill++; };
    take(S.parsed.front); take(S.parsed.back); for (const part of (S.parsed.parts || [])) take(part.chapters);
    const outs = listBookOutputs();
    const facts = { illustrations: ill, hasInterior: outs.some((o) => o.kind === 'interior'), hasCoverPdf: outs.some((o) => o.kind === 'cover'), hasEpub: outs.some((o) => o.kind === 'epub'), pages: S.parsed._lastPages || 0 };
    const plan = OR.buildPlan({ platformId: pid, meta, info, facts });
    // 💲 가격 계산기 기본값 — 쪽수·판형(인치)·전자책 파일 크기(직전 ePub)
    const PPx = require('./core/book/platform-presets');
    const spec = bookSpec(meta, S.parsed._lastPages || 0), trimMm = PPx.TRIM_SIZES[spec.trimId] || PPx.TRIM_SIZES['6x9'];
    const epub = outs.filter((o) => o.kind === 'epub').sort((a, b) => b.mtime - a.mtime)[0];
    plan.calc = { pages: S.parsed._lastPages || 0, trimWIn: Math.round(trimMm.width / 25.4 * 1000) / 1000, trimHIn: Math.round(trimMm.height / 25.4 * 1000) / 1000, fileMB: epub ? Math.round(epub.bytes / 1048576 * 100) / 100 : 0, trimLabel: trimMm.label };
    return plan;
  } catch (e) { return { error: (e && e.message) || String(e) }; }
});
ipcMain.handle('book-preflight', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return null;
  try {
    const PF = require('./core/book/preflight');
    const F = require('./core/book/footnote-check');
    const dto = bookDTO(S.parsed);
    let titleFit = null; try { titleFit = bookTitleFit(bookLayoutOpts(args)); } catch (_) {}
    let missingFonts = []; try { missingFonts = require('./core/book/pdf-builder').missingBundledFonts(); } catch (_) {}
    let sourceMtime = 0; for (const p of bookFilePaths()) { try { sourceMtime = Math.max(sourceMtime, fs.statSync(p).mtimeMs); } catch (_) {} }
    const pfId = require('./core/book/html-builder').metaPlatformId(S.parsed.meta || {}), pfDef = require('./core/book/platform-presets').getPlatform(pfId);
    // 📌 쪽수 확정/잠정 — 확정 쪽수(내지 PDF)가 미리보기 숫자와 다르면 확정 쪽수로 책등·표지 치수를 다시 잰다
    const ps = bookPagesState();
    if (ps.sure && ps.n !== dto.lastPages) {
      dto.lastPages = ps.n; dto.spread = bookSpec(S.parsed.meta || {}, ps.n).spread;
      const cc0 = S.parsed._coverCheck; if (cc0 && cc0.imgW) dto.coverCheck = coverCheckFor(S.parsed, cc0.imgW, cc0.imgH, ps.n);
    }
    return PF.preflight({
      pagesSure: ps.sure,
      platformId: pfId, platformLabel: pfDef.label, minPages: pfDef.minPages,
      interior: (pfId === 'kdp' || pfId === 'd2d') ? await overseasInteriorFacts(args, pfId, dto).catch((e) => { log('내지 점검 사실 모으기 오류: ' + e.message); return null; }) : null,
      spread: dto.spread, kdpTemplate: { widthIn: S.parsed.meta && S.parsed.meta.kdpCoverW, heightIn: S.parsed.meta && S.parsed.meta.kdpCoverH, spineIn: S.parsed.meta && S.parsed.meta.kdpSpine },
      meta: S.parsed.meta || {}, pages: dto.lastPages, spineMm: dto.spread && dto.spread.spineMm, coverImagePath: dto.coverImagePath, coverCheck: dto.coverCheck,
      titleFit, footnotes: F.footnoteIssues(S.parsed), glyph: _lastGlyph, missingFonts, sourceMtime, outputs: listBookOutputs(),
    });
  } catch (e) { log('출고 전 점검 오류: ' + e.message); return null; }
});
// 📄 완성 파일 종류 — 이름 앞 [종이책]/[전자책] + 뒤쪽으로 가른다(전자책 _표지.pdf 를 종이책 표지로 잡지 않게 · 옛 이름 _전자책.pdf·.epub 도 그대로 찾는다)
//   판정 본체는 out-layout.outputKind 한 곳(🛒 [크몽] 파일을 종이책·전자책으로 잡지 않게 — 시험 book-kmong.smoke)
function bookOutputKind(f) { return OL.outputKind(f); }
function listBookOutputs() {
  const root = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
  const out = [];
  // 📁 작품 폴더(`<작품>\완성\`)는 여러 권이 한 폴더를 쓴다 — 이 권의 파일만(「001_삼국지_제5권_…」). 안 거르면 5권 점검이 4권 내지 PDF 를 「낡았다」고 봤다(v0.9.87).
  const base = OL.isLayout(root) ? bookFileBase() : '';
  try {
    for (const full of OL.listAll(root)) {
      const f = path.basename(full);
      if (base && !f.replace(/^\[[^\]]*\]\s*/, '').startsWith(base + '_')) continue;
      const kind = bookOutputKind(f);
      if (!kind) continue;
      const st = fs.statSync(full);
      out.push({ kind, name: f, path: full, bytes: st.size, mtime: st.mtimeMs });
    }
  } catch (_) {}
  return out;
}
ipcMain.handle('book-outputs', () => {
  if (!S.parsed || S.parsed.kind !== 'book') return [];
  return listBookOutputs();
});
// 📤 등록 도우미 — 공식 주소(부크크·작가와·KDP·D2D)만 외부 브라우저로 연다(로그인·최종 제출은 사람이 한다).
ipcMain.handle('book-open-platform', (_e, u) => {
  const s = String(u || '');
  if (!/^https:\/\/([a-z0-9-]+\.)?(bookk\.co\.kr|jakkawa\.com|kdp\.amazon\.com|draft2digital\.com)(\/|$)/.test(s)) return false;
  openLink(s); return true;
});
// 🤖 등록 도우미 자동 입력 — 로그인·저장·제출은 사람이 한다(core/book/register-browser.js 머리말).
let _bookRegBusy = false;
ipcMain.handle('book-register-run', async (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { ok: false, error: '열린 출판 원고가 없습니다' };
  if (_bookRegBusy) return { ok: false, error: '이미 자동 입력이 진행 중입니다 — 열린 크롬 창을 확인하세요' };
  const platform = args.platform === 'jakkawa' ? 'jakkawa' : (args.platform === 'bookk-ebook' || args.platform === 'bookkEbook') ? 'bookkEbook' : 'bookk';
  _bookRegBusy = true;
  try {
    const RF = require('./core/book/register-fill');
    const RB = require('./core/book/register-browser');
    const root = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
    const files = OL.listAll(root);
    const pick = (suf) => { const f = files.filter((x) => x.endsWith(suf)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; return f || ''; };
    // 📚 이 권의 파일만 고른다 — 완성 폴더에는 제1~7권 파일이 함께 있어, 접미사로 「가장 최근 것」을 고르면 다른 권의 내지·ePub·표지를 올릴 수 있다(로이 2026-10-02 폴더 화면에서 발견)
    const ownBase = bookFileBase();
    const own = (kind, suffix) => OL.findOwn(root, kind, { '_내지.pdf': 'interior', '_표지.pdf': 'cover' }[suffix], ownBase);
    let plan;
    if (platform === 'jakkawa') {
      plan = RF.jakkawaPlan(S.parsed, { fileType: pick('.epub') || !pick('_전자책.pdf') ? 'EPUB' : 'PDF' });
    } else {
      // 📄 등록 쪽수 = **올릴 내지 PDF 의 실제 쪽수**(부크크 검수: 등록 쪽수 ≠ PDF 쪽수면 「내지 페이지수 비정상」 — 미리보기 쪽수 293 ≠ PDF 255 였다 · 로이 2026-10-02). PDF 가 없으면 미리보기 쪽수.
      let regPages = S.parsed._lastPages || 0;
      try { const n = require('./core/book/pdf-builder').pdfPageCount(own('print', '_내지.pdf')); if (n > 0) { if (n !== regPages) log(`📄 내지 PDF ${n}쪽 — 미리보기/기록 쪽수(${regPages})와 달라 PDF 쪽수로 등록합니다`); regPages = n; } } catch (_) {}
      const spec = bookSpec(S.parsed.meta || {}, regPages);
      // 📋 등록정보 파일(기준/등록/<권>.등록정보.md · 원고 메타 `> 등록정보:`) — 있으면 원고 메타보다 우선(2·5단계 입력값). 캡처는 <출력>/_등록캡처/
      let registerInfo = null;
      try {
        const RI = require('./core/book/register-info');
        registerInfo = RI.loadRegisterInfo(S.scriptPath, S.parsed.meta || {});
        if (registerInfo) log(`📋 등록정보 파일 사용: ${registerInfo.file} — 도서명 「${registerInfo.title}」 · 부제 「${registerInfo.subtitle}」 · 장르 「${registerInfo.genre}」 · 소개 ${registerInfo.intro.length}자 · 목차 ${registerInfo.toc.split('\n').filter(Boolean).length}줄 · 저자소개 ${registerInfo.bio.length}자`);
        else if ((S.parsed.meta || {}).registerInfo) log(`⚠ 원고 메타 「등록정보」 파일을 찾을 수 없습니다: ${S.parsed.meta.registerInfo} — 원고 메타 값으로 진행합니다`);
      } catch (e) { log('⚠ 등록정보 파일 읽기 실패: ' + e.message); }
      const buildEbookPlan = async () => {
        // 📘 전자책(로이 2026-10-12 — ePub 대신 PDF 업로드): 2단계 = `[전자책] <권>_표지+본문.pdf` · 3단계 표지 = `[전자책] <권>_표지.pdf`(앞표지 한 쪽).
        //   표지 PDF 가 없으면 옛 순서(원고 `> 전자책표지:` > 표지 도구 전자책앞표지.jpg). 값은 등록정보 파일이 원고 메타보다 우선(ISBN 은 종이책 값이라 쓰지 않는다).
        //   ⚠ 전자책 파일은 [전자책] 이름만 찾는다 — 접두 없는 옛 `<권>_표지.pdf` 는 종이책 펼침면이다.
        const okCover = (p) => /\.(jpe?g|pdf)$/i.test(p) && fs.existsSync(p) && fs.statSync(p).size <= 10 * 1024 * 1024;   // 부크크 전자책 표지: JPG·PDF 10MB 이하
        const ebOwn = (suffix) => OL.findOwn(root, 'ebook', { '_표지.pdf': 'cover', '_표지+본문.pdf': 'full', '_본문.pdf': 'body' }[suffix], ownBase);
        let cover = ebOwn('_표지.pdf');
        if (cover && !okCover(cover)) { log(`⚠ 전자책 표지 ${path.basename(cover)} 는 10MB 를 넘어 올릴 수 없습니다`); cover = ''; }
        if (!cover) {
          cover = await resolveEbookCoverFile(root, bookFileBase());   // 메타 > 표지 도구 전자책앞표지.jpg (PNG 는 JPG 로 변환)
          if (cover && !okCover(cover)) { log(`⚠ 전자책 표지 ${path.basename(cover)} 는 올릴 수 없는 형식·크기입니다(JPG·PDF 10MB 이하)`); cover = ''; }
        }
        const pdf = ebOwn('_표지+본문.pdf');
        if (pdf && fs.existsSync(ebOwn('_본문.pdf')) && fs.statSync(ebOwn('_본문.pdf')).mtimeMs > fs.statSync(pdf).mtimeMs + 1000) log('⚠ 전자책 본문 PDF 가 표지+본문 PDF 보다 새롭습니다 — 「📱 전자책 만들기」를 다시 누르세요');
        // 💾 종이책을 부크크에 신청할 때 기록해 둔 최종정가(없으면 원고 `> 정가:`) → 전자책 정가 = 그 70% 내림
        const RP = require('./core/book/register-price');
        const rec = RP.loadPaperPrice(root, bookFileBase());
        if (rec) log(`💾 종이책 신청 때 기록한 최종정가 ${rec.price.toLocaleString('ko-KR')}원(${rec.at.slice(0, 10)})을 전자책 정가 계산에 씁니다`);
        else log('ℹ 종이책 신청 기록이 없어 원고 정가로 계산합니다 — 종이책을 부크크에 먼저 신청하면(🤖 자동 입력) 화면의 최종정가를 기록합니다');
        return RF.ebookPlan(S.parsed, { pdf, cover, registerInfo, paperPrice: rec ? rec.price : 0, shotDir: WF.tmpDir(root, '_등록캡처', '등록캡처') });
      };
      if (platform === 'bookkEbook') plan = await buildEbookPlan();
      else {
        plan = RF.bookkPlan(S.parsed, { trimId: spec.trimId, pages: regPages, interiorPdf: own('print', '_내지.pdf'), coverPdf: own('print', '_표지.pdf'), spread: spec.spread, registerInfo, shotDir: WF.tmpDir(root, '_등록캡처', '등록캡처') });
        // 💾 4단계에서 읽은 최종정가를 저장(전자책 정가의 근거)
        const _key = bookFileBase(); const _title = (registerInfo && registerInfo.title) || (S.parsed.meta || {}).title || '';
        plan.onPrice = (n) => { try { const v = require('./core/book/register-price').savePaperPrice(root, _key, n, _title); if (v) log(`💾 종이책 최종정가 ${v.toLocaleString('ko-KR')}원 기록 — 전자책 정가(70%)의 근거로 씁니다`); } catch (e) { log('⚠ 종이책 정가 기록 실패: ' + e.message); } };
      }
    }
    if (args.only === 'cover' && platform === 'bookkEbook') {
      log('📤 [등록 도우미] 부크크 전자책 — 열려 있는 화면의 단계부터 5단계까지 이어서 입력(「도서제출」·저장은 누르지 않습니다)');
      const rc = await RB.runBookkEbookResume({ plan, log });
      return { ok: rc.ok, done: rc.done, failed: rc.failed, manual: rc.manual };
    }
    if (args.only === 'cover' && platform === 'bookk') {
      log('📤 [등록 도우미] 부크크 3단계(표지) 이어서 입력 — 4~5단계까지 채우고 「도서제출」·저장은 누르지 않습니다');
      const rc = await RB.runBookkCoverOnly({ plan, log });
      return { ok: rc.ok, done: rc.done, failed: rc.failed, manual: rc.manual };
    }
    log('📤 [등록 도우미] ' + RB.SITES[platform].label + ' 자동 입력 시작 — 저장·제출 버튼은 누르지 않습니다');
    // 🛑 중단은 이 작업이 시작된 뒤 누른 ⏹ 만 본다(번호표) — 롱폼 제작을 멈춘 뒤 남아 있던 S.abort 때문에 로그인 대기에 들어가자마자 「중단됨」으로 끝났다(2026-10-23)
    const _ep = workAbortEpoch;
    const r = await RB.runRegister({ platform, plan, log, isAborted: () => workAbortEpoch !== _ep });
    return { ok: r.ok, done: r.done, failed: r.failed, manual: r.manual };
  } catch (e) {
    log('✗ [등록 도우미] ' + e.message);
    return { ok: false, error: e.message };
  } finally { _bookRegBusy = false; }
});
// 📊 유통 현황(로이 2026-10-14) — 부크크 외부유통(bookRetail) 화면을 크롬으로 **읽어** 어디에 등록됐고 어디가 못 됐는지 보여 준다 + 아마존 KDP·D2D 수동 기록·내 책 링크. 읽기만(core/book/retail-status).
function _distTitles() {
  const t = [];
  try { const m = (S.parsed && S.parsed.meta) || {}; if (m.title) t.push(m.title); const RI = require('./core/book/register-info').loadRegisterInfo(S.scriptPath, m); if (RI && RI.title) t.push(RI.title); } catch (_) {}
  return t;
}
function _distView() {
  const RS = require('./core/book/retail-status'); const db = RS.load(); const titles = _distTitles(); const key = bookFileBase();
  return { ok: true, fetchedAt: db.fetchedAt, key, titles, summary: RS.summarize(db.items.filter((i) => RS.isMine(i, titles))),
    items: db.items.map((i) => ({ ...i, mine: RS.isMine(i, titles) })), manual: db.manual[key] || {}, url: RS.RETAIL_URL, states: RS.MANUAL_STATES };
}
ipcMain.handle('book-distribution', () => {
  if (!S.parsed || S.parsed.kind !== 'book') return { ok: false, error: '열린 출판 원고가 없습니다' };
  try { return _distView(); } catch (e) { return { ok: false, error: e.message }; }
});
let _distBusy = false;
ipcMain.handle('book-distribution-refresh', async () => {
  if (!S.parsed || S.parsed.kind !== 'book') return { ok: false, error: '열린 출판 원고가 없습니다' };
  if (_bookRegBusy || _distBusy) return { ok: false, error: '크롬 등록 도우미가 이미 열려 있습니다 — 끝낸 뒤 다시 누르세요' };
  _distBusy = true; _bookRegBusy = true;
  try {
    const RB = require('./core/book/register-browser'); const RS = require('./core/book/retail-status');
    const root = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset);
    log('📊 [유통현황] 부크크 외부유통 화면 읽기 시작 — 읽기만 합니다(아무것도 누르지 않음)');
    const r = await (global.__readRetailTest || RB.readBookkRetail)({ log, isAborted: ((ep) => () => workAbortEpoch !== ep)(workAbortEpoch) /* 🛑 남아 있던 S.abort 무시 — 등록 도우미와 같은 번호표 */, rawDir: WF.tmpDir(root, '_등록캡처', '등록캡처') });
    RS.saveItems(r.items);
    log(`📊 [유통현황] ${r.items.length}건 읽음`);
    return { ..._distView(), read: r.items.length };
  } catch (e) { log('✗ [유통현황] ' + e.message); return { ok: false, error: e.message }; }
  finally { _distBusy = false; _bookRegBusy = false; }
});
ipcMain.handle('book-distribution-manual', (_e, a = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { ok: false, error: '열린 출판 원고가 없습니다' };
  try { require('./core/book/retail-status').setManual(bookFileBase(), String(a.channel || ''), { state: a.state, link: a.link, note: a.note }); return _distView(); }
  catch (e) { return { ok: false, error: e.message }; }
});
// 💾 종이책 정가 기록 읽기/직접 입력 — 전자책 정가(종이책의 70% 내림)의 근거. 종이책을 앱 자동 입력 없이 이미 등록한 경우 로이가 정가를 한 번 적어 둔다.
ipcMain.handle('book-register-paper-price', (_e, args = {}) => {
  if (!S.parsed || S.parsed.kind !== 'book') return { ok: false, error: '열린 출판 원고가 없습니다' };
  try {
    const RP = require('./core/book/register-price'); const RF = require('./core/book/register-fill');
    const root = S.outRoot || bookOutRoot(S.scriptPath || 'book.md', S.preset); const key = bookFileBase();
    if (args && args.set != null && args.set !== '') {
      const v = RP.savePaperPrice(root, key, Number(args.set), (S.parsed.meta || {}).title || '');
      if (!v) return { ok: false, error: '종이책 정가는 1원 이상의 숫자로 적어 주세요' };
      log(`💾 종이책 정가 ${v.toLocaleString('ko-KR')}원 기록(직접 입력) — 전자책 정가 ${RF.ebookPriceFromPaper(v).toLocaleString('ko-KR')}원(70% 내림)`);
    }
    const rec = RP.loadPaperPrice(root, key);
    const manuscript = Number(String((S.parsed.meta || {}).price || '').replace(/[^0-9]/g, '')) || 0;
    const paper = rec ? rec.price : manuscript;
    const others = RP.listPaperPrices(root).filter((o) => o.key !== key).slice(0, 4);   // 다른 권의 기록(권마다 따로 기록되므로 새 권은 비어 있다)
    return { ok: true, price: rec ? rec.price : 0, source: rec ? 'record' : (manuscript ? 'manuscript' : ''), paper, ebook: RF.ebookPriceFromPaper(paper), others };
  } catch (e) { return { ok: false, error: e.message }; }
});
// 큐 결과의 표지 표시 — ✓ 치수 맞음 · ⚠치수(이미지 W×H ≠ 기대 W×H) 불일치 · 생성 ✓ 이미지 없음/못 잼 · ✗ 실패
function bookCoverLabel(r) {
  if (!r.cover) return '✗';
  const f = r.coverFit;
  if (!f) return '✓(이미지 없음·치수 미확인)';
  if (f.ok) return '✓';
  return `⚠치수(${f.imgW}×${f.imgH}px ≠ 기대 ${f.expW}×${f.expH}px${f.flapHint ? ' · 날개 ' + (f.flapHint === 'file-has-flaps' ? '포함 파일' : '없는 파일') : ''})`;
}
// 📦 출판 큐 전체 만들기 — 큐의 권마다 종이책(표지·내지·표지+내지 PDF) 또는 전자책(표지·본문·표지+본문 PDF · `withEpub` 이면 ePub → 검증도) 중 `args.edition` 으로 고른 한 판만 차례로(로이 2026-10-07 — ISBN 이 달라 따로). 한 권이 실패해도 다음 권으로 간다. edition 이 없으면 옛 동작(둘 다).
//   같은 핸들러(_BOOK_H)를 권마다 부르므로 한 권씩 「📕 종이책 만들기」·「📱 전자책 만들기」를 누르는 것과 같다. 끝나면 처음 활성이던 권으로 돌아온다.
ipcMain.handle('book-build-queue', async (_e, args = {}) => {
  if (_bookQueueBusy) return { ok: false, error: '이미 큐 만들기가 진행 중입니다' };
  const q = S.modes.book;
  const items = (q.items || []).filter((it) => it.parsed && it.parsed.kind === 'book');
  if (!items.length) return { ok: false, error: '출판 큐가 비어 있습니다' };
  bookCancelReset();   // 큐가 도는 동안엔 풀지 않으므로 시작 전에 한 번
  const PBq = require('./core/book/pdf-builder');
  _bookQueueBusy = true;
  const ed = args.edition === 'print' || args.edition === 'ebook' ? args.edition : 'both';
  const doPrint = ed !== 'ebook', doEbook = ed !== 'print';
  const withEpub = !!args.withEpub;   // 📱 ePub 은 선택(로이 2026-10-12 — 기본은 PDF 셋)
  const ebLabel = `전자책(표지·본문·표지+본문 PDF${withEpub ? ' + ePub → 검증' : ''})`;
  const edLabel = ed === 'print' ? '종이책(표지·내지·표지+내지 PDF)' : ed === 'ebook' ? ebLabel : `종이책 PDF → ${ebLabel}`;
  const bookQueueOk = (r) => (doPrint ? r.pdf : true) && (doEbook ? r.ebook && (withEpub ? r.epub : true) : true);
  const origId = q.activeId; const results = [];
  try {
    S.abort = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (S.abort || PBq.isCancelled()) { log('⏹ 큐 만들기 중단 — 남은 권은 만들지 않습니다'); break; }
      q.activeId = it.id; syncActiveToS();
      const name = path.basename(it.scriptPath || '') || it.parsed.fileTitle;
      log(`📦 [${i + 1}/${items.length}] ${name} 만드는 중 — ${edLabel}`);
      const res = { file: name, title: it.parsed.fileTitle, pdf: false, cover: false, coverFit: null, ebook: false, ebookCover: false, epub: false, check: '', pages: 0, error: '' };
      try {
        let printOk = true;
        if (doPrint) {
          const r1 = await _BOOK_H['book-build-pdf'](null, { ...args, edition: 'print', noOpen: true });
          res.pdf = !!(r1 && !r1.error); res.pages = (r1 && r1.pages) || 0; res.cover = !!(r1 && r1.coverPdf && !r1.coverError); res.coverFit = (r1 && r1.coverFit) || null;
          if (r1 && r1.error) { res.error = '내지 PDF: ' + r1.error; printOk = false; }
        }
        if (PBq.isCancelled()) { res.error = res.error || '취소됨'; results.push(res); break; }
        if (doEbook && printOk) {
          const rE = await _BOOK_H['book-build-pdf'](null, { ...args, edition: 'ebook', noOpen: true });
          res.ebook = !!(rE && !rE.error && rE.ebookPdf); res.ebookCover = !!(rE && rE.ebookCoverPdf);
          if (rE && rE.error) res.error = '전자책 PDF: ' + rE.error;
          else if (!res.ebook) res.error = '전자책 표지 없음 — 표지+본문 PDF 를 못 만들었습니다';
        }
        if (doEbook && printOk && withEpub) {
          const r2 = await _BOOK_H['book-build-epub'](null, { noOpen: true });
          res.epub = !!(r2 && !r2.error); if (r2 && r2.error) res.error = (res.error ? res.error + ' · ' : '') + 'ePub: ' + r2.error;
          if (res.epub) {
            const r3 = await _BOOK_H['book-epubcheck'](null, {});
            res.check = !r3 || r3.error ? '검증 실패' : r3.missing ? '도구 없음' : (r3.ok ? '통과' : '오류 있음');
          }
        }
      } catch (e) { res.error = e.message; }
      results.push(res);
      const fitBad = !!(res.coverFit && !res.coverFit.ok);
      log(`${bookQueueOk(res) && !fitBad ? '✅' : '⚠'} [${i + 1}/${items.length}] ${name}${doPrint ? ` — 내지 ${res.pdf ? res.pages + '쪽' : '실패'} · 표지 ${bookCoverLabel(res)}` : ''}${doEbook ? ` — 전자책 PDF ${res.ebook ? '✓' : '✗'}${withEpub ? ` · ePub ${res.epub ? '✓' : '✗'}` : ''}` : ''}${res.check ? ' · 검증 ' + res.check : ''}${res.error ? ' · ' + res.error : ''}`);
    }
  } finally {
    if (q.items.find((x) => x.id === origId)) { q.activeId = origId; syncActiveToS(); }
    _bookQueueBusy = false;
  }
  const okN = results.filter(bookQueueOk).length;
  const fitN = results.filter((r) => r.coverFit && !r.coverFit.ok).length;
  log(`📦 큐 ${edLabel} 만들기 끝 — ${okN}/${results.length}권 완료${okN < results.length ? ' (실패한 권은 위 로그 확인)' : ''}${fitN ? ` · ⚠ 표지 치수 불일치 ${fitN}권 — 표지를 새 쪽수의 책등으로 다시 만들어야 합니다` : ''}`);
  try { if (!args.noOpen && S.outRoot) shell.openPath(S.outRoot); } catch (_) {}
  return { ok: okN === results.length && !fitN, results, dto: currentDTO(), queue: queueDTO() };
});
// 파일 위치 보기(탐색기에서 선택)
ipcMain.handle('book-reveal-file', (_e, p) => {
  const s = String(p || '');
  const root = S.outRoot || (S.scriptPath ? bookOutRoot(S.scriptPath, S.preset) : '');
  if (!root || !path.resolve(s).startsWith(path.resolve(root))) return false;
  shell.showItemInFolder(s); return true;
});
// 출판 메일: 별도 OAuth·OS 암호화 저장. 메일 내용은 명령으로 실행하지 않는다. 🛒 판매판엔 출판 파일이 없다(설치하지 않음 · v1.0.26)
if (ED.has('book')) require('./core/book/resubmit-ipc').install({
  ipcMain, dialog, shell: { openExternal: (u) => openLink(u), showItemInFolder: (p) => shell.showItemInFolder(p) }, win: () => win,
  client: require('./core/book/gmail-client').createClient({ openExternal: u => openLink(u) }),
  context: () => {
    if (!S.parsed || S.parsed.kind !== 'book' || !S.scriptPath) return null;
    const h = require('crypto').createHash('sha256');
    for (const p of bookFilePaths()) { h.update(p); h.update(fs.readFileSync(p)); }
    return { scriptPath: S.scriptPath, base: bookFileBase(), meta: { ...S.parsed.meta }, sourceHash: h.digest('hex'), dto: currentDTO() };
  },
  setMeta: a => _BOOK_H['book-set-meta'](null, a),
  build: a => _BOOK_H['book-build-pdf'](null, a),
  ask: o => require('./core/claude-api').ask({ use: 'mail', ...o, log }),   // 📬 자동 처리의 메일 확인(키 없으면 정형 문구 검사로)
  // 📬 원고 없이 누르는 회신 — 헤더 채널(출판)의 원고 폴더에서 `# 제목` 줄로 원고를 찾고, 고른 원고는 「원고 열기」와 같은 길로 연다
  findScripts: n => { const pr = resolvePreset(n || null); if (pr) S.preset = pr; return require('./core/book/script-find').findBookScripts(pr && pr.scriptFolder); },
  openBook: (p, n) => openBookPaths([p], resolvePreset(n || null)),
  log,
});
ipcMain.handle('open-folder', async (_e, args = {}) => {
  // 📁 ④ 완성의 「출력폴더」 = 고른 완성물 종류의 폴더(v0.8.7 · 로이) — .vrew = 대본 출력 폴더 · 🎬 유튜브 MP4 = 채널 「저장 폴더」(없으면 다운로드) · ✏ 화이트보드 = 화이트보드 폴더
  const t = args && args.target;
  const preset = (t === 'mp4' || t === 'whiteboard') ? resolvePreset((args && args.presetName) || null) : null;
  let dir = S.outRoot;
  if (t === 'mp4') dir = String((preset && preset.outUpload) || '').trim() || defaultDownloadDir() || S.outRoot;
  else if (t === 'whiteboard') dir = wbFinalDir(preset) || S.outRoot;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  shell.openPath(dir);
});
