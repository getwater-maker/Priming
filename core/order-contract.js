'use strict';
/**
 * order-contract.js — 🤖 2.0 무인 제작의 주문서 · 결과서 계약(v1.0.18 · 요청서_2.0무인제작_2026-11-04 ② ⑬)
 *   머리(아도나이로이 2.0)와 손(Priming)은 서로 부르지 않고 **파일로만** 주고받는다.
 *     <root>\주문\제작\<주문>.json(+ .md 제작본)  ← 2.0 이 씀
 *     <root>\결과\제작\<주문>.받음 · <주문>.진행 · <주문>.json ← Priming 이 씀(결과서는 덮어쓰지 않고 한 번만 · 다시 = _2 …)
 *     <root>\운영\운영상태.json                     ← 2.0 이 씀 · Priming 은 시작 전·업로드 직전에 읽기만(못 읽으면 멈춤)
 *     <root>\주문\등록\<이름>.json → <root>\결과\등록\<이름>.json ← ⑭ 새 채널 등록(꼴·판정은 core/channel-register)
 *   🔑 이 파일은 순수(fs 만) — 판정·꼴은 여기 한 곳, 제작·업로드는 main.js `runOrderHeadless` 가 한다(test:order).
 *   ⛔ 주문서에 없는 값을 기본값으로 메우지 않는다(다른 채널 목소리·그림체 = 「같은 공장」 표지 · 빈 지시문 = 유료 호출) → 거절.
 */
const fs = require('fs');
const path = require('path');

const VERSION = 1;
// ⛔ 2.0 은 2026-11-15 폐지 — 이 폴더는 없다(채널사업부 새 이름 규칙에 맞춘 자리 표시 · v1.0.73). 다시 쓰려면 order-config.json 의 root.
const DEFAULT_ROOT = 'D:\\009_아도나이로이 2.0';
const DEFAULT_OUT = 'D:\\Priming_무인제작';
// 2.0 주문이 쓸 수 있는 엔진 — 로컬만(로이 결정 11-03 「2.0 주문의 기본은 로컬 엔진만 · 유료 호출 0」)
const VOICE_ENGINES = ['omnivoice'];
//   🎨 codex:imagegen(덧붙임3 ㉞ · v1.0.33) = 코덱스 구독 로그인 + 내장 그림 도구 — API 키 · 크레딧 없음(실행 전 확인 셋이 막는다) · 막히면 편 통째로 로컬 Qwen
const IMAGE_ENGINES = ['local:qwen-2-1', 'codex:imagegen'];
const CODEX_ENGINE = 'codex:imagegen';
const CHAR_NAME_OK = /^[가-힣A-Za-z0-9 ぀-ヿ㐀-鿿々]{1,20}$/;
const STATUS = { ok: '성공', fail: '실패', abort: '중단됨', reject: '거절' };
const STAGES = ['주문 읽기', '음성', '그림', '렌더', '썸네일 배경', '업로드', '끝'];
// 켄번스 패턴 번호(core/ken-burns KEN_BURNS_PATTERNS 순서) → 사람이 읽는 이름
const MOTION_NAMES = ['줌인', '줌아웃', '좌→우 팬', '우→좌 팬', '하→상 팬', '상→하 팬', '좌상 대각', '우상 대각', '좌하 대각', '우하 대각', '우상 코너', '좌하 코너'];
const RUN_WORDS = new Set(['운영', '운영중', '켬', 'run', 'running', 'on', 'go']);

function configFile() { return process.env.PM_ORDER_CONFIG || path.join(require('os').homedir(), '.priming-maker', 'order-config.json'); }   // PM_ORDER_CONFIG = 시험용
/** 설정 — 폴더 자리는 root 하나(요청서 C). 나머지는 root 아래 정해진 자리 · outDir(완성 파일)은 통로 밖. */
function loadConfig(file = configFile()) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) {}
  const root = String(c.root || DEFAULT_ROOT);
  return {
    root,
    ordersDir: path.join(root, '주문', '제작'),
    resultsDir: path.join(root, '결과', '제작'),
    opsFile: path.join(root, '운영', '운영상태.json'),
    regDir: path.join(root, '주문', '등록'),           // ⑭ 새 채널 등록 파일(2.0 이 씀) — core/channel-register
    regResultsDir: path.join(root, '결과', '등록'),    // ⑭ 등록 결과서(Priming 이 씀 · 한 번만)
    outDir: String(c.outDir || DEFAULT_OUT),
    uploadApps: (c.uploadApps && typeof c.uploadApps === 'object') ? c.uploadApps : {},   // { "<앱 이름>": "<youtube 인증 프로필>" } — 비면 이름 그대로 프로필
  };
}

function kst(ts = Date.now()) {
  return new Date(ts + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19) + ' KST';
}
function orderName(orderPath) { return path.basename(String(orderPath || '')).replace(/\.json$/i, ''); }
/** 「<채널 ID>_<예정 MMDD>」 의 MMDD(묶음 = 같은 예정일) */
function mmddOf(name) { const m = /_(\d{4})(?:_\d+)?$/.exec(String(name || '')); return m ? m[1] : ''; }

function _str(v) { return v == null ? '' : String(v).trim(); }
/**
 * 주문서 읽기 + 꼴 검사(파일 존재·엔진·빈 칸). 채널·목소리·그림체가 Priming 에 **있는지**는 호출하는 쪽이 본다(checkKnown).
 * 돌려줌 { ok, order, errors[] } — errors 가 있으면 거절.
 */
function readOrder(orderPath) {
  const errors = [];
  let raw;
  try { raw = JSON.parse(fs.readFileSync(orderPath, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { return { ok: false, order: null, errors: [`주문서를 읽을 수 없습니다 — ${e.message}`] }; }
  if (!raw || typeof raw !== 'object') return { ok: false, order: null, errors: ['주문서가 JSON 객체가 아닙니다'] };
  const dir = path.dirname(orderPath);
  const name = orderName(orderPath);
  let script = _str(raw.script);
  if (script && !path.isAbsolute(script)) script = path.join(dir, script);
  const up = raw.upload && typeof raw.upload === 'object' ? raw.upload : {};
  const order = {
    v: Number(raw.v) || VERSION,
    name,
    orderId: _str(raw.orderId) || name,
    script,
    channelId: _str(raw.channelId),
    primingChannel: _str(raw.primingChannel),
    voice: _str(raw.voice).replace(/^srv:/, ''),
    voiceEngine: _str(raw.voiceEngine) || 'omnivoice',
    style: _str(raw.style),
    imageEngine: _str(raw.imageEngine) || 'local:qwen-2-1',
    speed: raw.speed == null || raw.speed === '' ? null : Number(raw.speed),
    thumbPrompt: _str(raw.thumbPrompt),
    lengthMin: raw.lengthMin == null ? null : Number(raw.lengthMin),
    noPaid: raw.noPaid !== false,
    output: null,      // 📺 ⑯ { width, height, fps, bitrate:'8000k', kbps } — 없으면 렌더 기본(1920×1080 · 30 · 950k)
    upscale: false,    // 🖼 ⑰ 그림 확대 켬/끔 — 없으면 끔(지금과 같음)
    review: false,     // 🔍 ㊽ 검수 판 — true 면 렌더 뒤 결과제작<주문>검수판 에 판_NN.jpg + 정지구간.tsv (없으면 만들지 않음 = 지금과 같음)
    redo: [],          // 🔁 ㊾ 장면 다시 주문 — [G번호…] 그 장면 그림만 다시 그리고 다시 굽는다(나머지·음성은 이어 하기) · 업로드한 주문은 거절
    codex: null,       // 🎨 ㉞~㊶ { scope:'all'|'intro', concurrency 1~6(기본 4), capPercent(기본 60), timeoutSec } — imageEngine 이 코덱스일 때만
    characters: [],    // 👤 ㊳ [{ name, prompt, redraw }] — 캐릭터 셋(표정 9칸 + 전신 · 코덱스) · 장면은 `> 👤 인물: 이름, 이름`
    thumbPrompts: [],  // 🖼 ㊲① 썸네일 배경 여러 안(최대 3) — 코덱스면 코덱스로, 아니면 로컬 Qwen 으로 한 장씩
    shots: null,       // 🎞 덧붙임5 52(⑱ ㉕) — { maxSec, transSec, zoomPerSec, panPerSec } 같은 그림 안 샷 나누기 · 속도 상한 · 겹침 전환(없으면 null = 지금과 같음)
    quoteCard: null,   // 💬 덧붙임5 53 — { bg, text, accent, fontFile, fontName, weight } (없으면 null = 지금 고정 값 #211A13 · Pretendard Bold)
    styleDrop: [],     // 🙅 덧붙임5 51 — 그림체 글에서 뺄 마디(적힌 그대로 · 예 "Korean manhwa inspired") · 그림체에 없는 마디면 거절
    beauty: true,      // 🙅 덧붙임5 51 — false 면 그림체 문구에서 사람을 부르는 마디(미남미녀 등)를 모든 그림 지시문에서 뺀다(없으면 true = 지금과 같음)
    upload: {
      enabled: up.enabled !== false,
      title: _str(up.title),
      app: _str(up.app),
      channelId: _str(up.channelId),
    },
  };
  if (!order.script) errors.push('제작본 경로(script)가 비었습니다');
  else if (!fs.existsSync(order.script)) errors.push(`제작본이 없습니다 — ${order.script}`);
  if (!order.channelId) errors.push('채널 ID(channelId)가 비었습니다');
  if (!order.primingChannel) errors.push('Priming 채널 이름(primingChannel)이 비었습니다');
  if (!order.voice) errors.push('목소리(voice)가 비었습니다');
  if (!order.style) errors.push('그림체(style)가 비었습니다');
  if (!VOICE_ENGINES.includes(order.voiceEngine)) errors.push(`음성 엔진 「${order.voiceEngine}」 은 2.0 주문에서 쓸 수 없습니다(로컬만: ${VOICE_ENGINES.join(', ')})`);
  if (!IMAGE_ENGINES.includes(order.imageEngine)) errors.push(`그림 엔진 「${order.imageEngine}」 은 2.0 주문에서 쓸 수 없습니다(로컬만: ${IMAGE_ENGINES.join(', ')})`);
  if (!order.noPaid) errors.push('「바깥 유료 엔진 끔」(noPaid)이 꺼진 주문은 받지 않습니다 — 2.0 주문은 로컬 엔진만');
  if (order.speed != null && !(order.speed >= 0.5 && order.speed <= 2)) errors.push(`낭독 배속 ${raw.speed} 가 범위(0.5~2) 밖입니다`);
  const oo = parseOutput(raw.output);
  if (oo.error) errors.push(oo.error); else order.output = oo.output;
  if (raw.upscale != null) {
    const u = typeof raw.upscale === 'object' ? raw.upscale.on : raw.upscale;
    if (typeof u !== 'boolean') errors.push(`그림 확대(upscale)는 true/false 여야 합니다 — ${JSON.stringify(raw.upscale)}`);
    else order.upscale = u;
  }
  if (raw.review != null) {
    if (typeof raw.review !== 'boolean') errors.push(`검수 판(review)은 true/false 여야 합니다 — ${JSON.stringify(raw.review)}`);
    else order.review = raw.review;
  }
  if (raw.beauty != null) {
    if (typeof raw.beauty !== 'boolean') errors.push(`그림체 사람 마디(beauty)는 true/false 여야 합니다 — ${JSON.stringify(raw.beauty)}`);
    else order.beauty = raw.beauty;
  }
  if (raw.styleDrop != null) {
    if (!Array.isArray(raw.styleDrop) || raw.styleDrop.some((x) => !_str(x) || /,/.test(String(x)))) errors.push(`그림체에서 뺄 마디(styleDrop)는 글 목록이어야 합니다(한 칸 = 쉼표 없는 마디 하나) — ${JSON.stringify(raw.styleDrop)}`);
    else order.styleDrop = raw.styleDrop.map(_str);
  }
  if (raw.shots != null) {
    const sp = require('./shot-plan').parseShots(raw.shots);
    if (sp.error) errors.push(sp.error); else order.shots = sp.shots;
  }
  if (raw.quoteCard != null) {
    const qc = parseQuoteCard(raw.quoteCard, dir);
    if (qc.error) errors.push(qc.error); else order.quoteCard = qc.quoteCard;
  }
  if (raw.redo != null) {
    const rr = parseRedo(raw.redo);
    if (rr.error) errors.push(rr.error); else order.redo = rr.redo;
  }
  // 🎨 코덱스 칸(덧붙임3) — 엔진이 코덱스가 아니면 받지 않는다(조용히 무시하지 않음)
  if (raw.codex != null) {
    const c = raw.codex;
    if (order.imageEngine !== CODEX_ENGINE) errors.push('codex 칸은 imageEngine 이 codex:imagegen 일 때만 받습니다');
    else if (!c || typeof c !== 'object') errors.push(`codex 칸은 객체여야 합니다 — ${JSON.stringify(c)}`);
    else {
      const scope = c.scope == null ? 'all' : String(c.scope);
      if (!['all', 'intro'].includes(scope)) errors.push(`codex.scope 는 all(편 전체) 또는 intro(도입부만)입니다 — ${JSON.stringify(c.scope)}`);
      const conc = c.concurrency == null ? 4 : Number(c.concurrency);
      if (!(Number.isInteger(conc) && conc >= 1 && conc <= 6)) errors.push(`codex.concurrency 는 1~6 입니다(6 위는 열지 않음) — ${JSON.stringify(c.concurrency)}`);
      const cap = c.capPercent == null ? 60 : Number(c.capPercent);
      if (!(cap > 0 && cap <= 100)) errors.push(`codex.capPercent 는 0 초과 100 이하입니다 — ${JSON.stringify(c.capPercent)}`);
      const to = c.timeoutSec == null ? null : Number(c.timeoutSec);
      if (to != null && !(to >= 5 && to <= 3600)) errors.push(`codex.timeoutSec 는 5~3600 입니다 — ${JSON.stringify(c.timeoutSec)}`);
      order.codex = { scope, concurrency: conc, capPercent: cap, timeoutSec: to };
    }
  } else if (order.imageEngine === CODEX_ENGINE) order.codex = { scope: 'all', concurrency: 4, capPercent: 60, timeoutSec: null };
  if (raw.characters != null) {
    if (!Array.isArray(raw.characters)) errors.push('characters 는 [{ name, prompt }] 목록이어야 합니다');
    else if (order.imageEngine !== CODEX_ENGINE) errors.push('characters(캐릭터 셋)는 imageEngine 이 codex:imagegen 일 때만 받습니다');
    else {
      const seen = new Set();
      for (const x of raw.characters) {
        const name = _str(x && x.name), prompt = _str(x && x.prompt);
        if (!CHAR_NAME_OK.test(name)) { errors.push(`인물 이름이 이상합니다 — ${JSON.stringify(x && x.name)}(한글·영문·숫자·빈칸 20자 안)`); continue; }
        if (!prompt) { errors.push(`인물 「${name}」 의 생김새 지시문(prompt)이 비었습니다`); continue; }
        if (seen.has(name)) { errors.push(`인물 「${name}」 이 두 번 있습니다`); continue; }
        seen.add(name); order.characters.push({ name, prompt, redraw: x.redraw === true });
      }
    }
  }
  if (raw.thumbPrompts != null) {
    if (!Array.isArray(raw.thumbPrompts) || !raw.thumbPrompts.length || raw.thumbPrompts.length > 3 || raw.thumbPrompts.some((t) => !_str(t))) errors.push('thumbPrompts 는 지시문 1~3개 목록이어야 합니다(빈 칸 없이)');
    else if (_str(raw.thumbPrompt)) errors.push('thumbPrompt 와 thumbPrompts 를 함께 쓰지 않습니다 — 하나만');
    else order.thumbPrompts = raw.thumbPrompts.map(_str);
  }
  if (order.upload.enabled) {
    if (!order.upload.title) errors.push('업로드 임시 제목(upload.title)이 비었습니다');
    if (!order.upload.app) errors.push('업로드 앱(upload.app)이 비었습니다 — 어느 OAuth 앱으로 올릴지 주문이 정합니다');
  }
  return { ok: !errors.length, order, errors };
}

/**
 * 💬 덧붙임5 53 — 대사 카드 모양 { bg, font, accent, text? }(채널마다 다른 카드 · 묶음 표지 피하기).
 *   색 = "#RRGGBB"(또는 RRGGBB) · bg = 판 · accent = 말한 사람(강조) · text = 대사 글자(없으면 지금 값).
 *   font = "Pretendard"(동봉 · 지금 값) 또는 글꼴 파일(.ttf/.otf · 주문서 폴더 기준 상대 경로도 됨) — 한글이 있어야 한다.
 *   모르는 칸 · 빈 객체 = 거절(조용히 무시하지 않음). 빈 칸은 지금 값으로(칸마다 따로).
 *   돌려줌 { quoteCard: { bg, text, accent: 'RRGGBB'|null, fontFile, fontName, weight }, error }
 */
const QUOTE_KEYS = ['bg', 'font', 'accent', 'text'];
function parseQuoteCard(v, dir = '') {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { quoteCard: null, error: `대사 카드 모양(quoteCard)은 { bg, font, accent } 객체여야 합니다 — ${JSON.stringify(v)}` };
  const extra = Object.keys(v).filter((k) => !QUOTE_KEYS.includes(k));
  if (extra.length) return { quoteCard: null, error: `대사 카드 모양(quoteCard)에 모르는 칸 — ${extra.join(', ')}(쓸 수 있는 칸: ${QUOTE_KEYS.join(', ')})` };
  if (!QUOTE_KEYS.some((k) => v[k] != null && v[k] !== '')) return { quoteCard: null, error: '대사 카드 모양(quoteCard)이 비었습니다 — 칸을 하나 이상 적거나 quoteCard 를 빼세요' };
  const out = { bg: null, text: null, accent: null, fontFile: null, fontName: null, weight: null };
  for (const k of ['bg', 'accent', 'text']) {
    if (v[k] == null || v[k] === '') continue;
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(v[k]).trim());
    if (!m) return { quoteCard: null, error: `quoteCard.${k} 는 #RRGGBB 색이어야 합니다 — ${JSON.stringify(v[k])}` };
    out[k] = m[1].toUpperCase();
  }
  if (v.font != null && v.font !== '') {
    const f = String(v.font).trim();
    if (!/^pretendard$/i.test(f)) {
      const file = path.isAbsolute(f) ? f : path.join(dir, f);
      if (!/\.(ttf|otf)$/i.test(file)) return { quoteCard: null, error: `quoteCard.font 는 "Pretendard" 또는 .ttf/.otf 글꼴 파일입니다 — ${JSON.stringify(v.font)}` };
      if (!fs.existsSync(file)) return { quoteCard: null, error: `quoteCard.font 글꼴 파일이 없습니다 — ${file}` };
      try {
        const FS = require('./font-store');
        const t = FS.readTables(fs.readFileSync(file));
        const id = FS.fontIdentity(t.tables);
        if (!id.family) throw new Error('글꼴 이름을 읽지 못했습니다');
        if (!FS.hasCodepoint(t.tables.cmap, 0xAC00)) return { quoteCard: null, error: `quoteCard.font 글꼴에 한글이 없습니다 — ${file}` };
        Object.assign(out, { fontFile: file, fontName: id.family, weight: id.weight });
      } catch (e) { return { quoteCard: null, error: `quoteCard.font 글꼴을 읽지 못했습니다 — ${file} · ${e.message}` }; }
    }
  }
  return { quoteCard: out, error: '' };
}

/**
 * 🔁 ㊾ 다시 주문할 장면 — [3, 5] 또는 [{ scene: 3 }] (장면 = 검수 판 · 결과서 prompts 의 G번호).
 *   ⛔ 장면의 지시 줄·그림 지시문은 **제작본 .md 를 고쳐** 같은 이름으로 다시 넣는다 — 주문서에 지시 줄을 따로 싣지 않는다(`lines` 가 오면 거절 · 조용히 무시하지 않음).
 *   돌려줌 { redo: number[] (오름차순 · 중복 없음), error }
 */
function parseRedo(v) {
  if (!Array.isArray(v)) return { redo: [], error: `다시 주문(redo)은 장면 번호 목록이어야 합니다 — ${JSON.stringify(v)}` };
  const out = new Set(), bad = [];
  for (const x of v) {
    const o = (x && typeof x === 'object') ? x : { scene: x };
    if (o && typeof o === 'object' && Object.keys(o).some((k) => k !== 'scene')) { bad.push(`${JSON.stringify(x)}(scene 말고 다른 칸 — 지시 줄은 제작본 .md 를 고쳐 다시 넣습니다)`); continue; }
    const n = Number(o.scene);
    if (!Number.isInteger(n) || n < 1) { bad.push(JSON.stringify(x)); continue; }
    out.add(n);
  }
  if (bad.length) return { redo: [], error: `다시 주문(redo) 항목을 읽을 수 없습니다 — ${bad.join(', ')}` };
  return { redo: [...out].sort((a, b) => a - b), error: '' };
}

/**
 * 📺 ⑯ 출력 규격 — { width, height, fps, bitrate } 넷 다 있어야 한다(일부만 오면 거절 · 빈 칸을 기본값으로 메우지 않는다).
 *   bitrate = "8M" · "16M" · "8000k" 꼴 글자 또는 Mbps 숫자(8). 크기 16:9 · 짝수 · 가로 1280~2560 · 프레임 30 만 · 1~40Mbps.
 *   maxrate·bufsize 는 렌더러가 지금 비율대로(목표 × 1.05 · × 2) 붙인다.
 *   돌려줌 { output: null(칸 없음) | { width, height, fps, bitrate:'8000k', kbps } , error }
 */
function parseOutput(o) {
  if (o == null) return { output: null, error: '' };
  if (typeof o !== 'object') return { output: null, error: '출력 규격(output)이 객체가 아닙니다' };
  const miss = ['width', 'height', 'fps', 'bitrate'].filter((k) => o[k] == null || o[k] === '');
  if (miss.length) return { output: null, error: `출력 규격(output)에 빈 칸이 있습니다 — ${miss.join(', ')}` };
  const w = Number(o.width), h = Number(o.height), fps = Number(o.fps);
  let kbps = NaN;
  if (typeof o.bitrate === 'number') kbps = o.bitrate * 1000;
  else { const m = /^\s*(\d+(?:\.\d+)?)\s*([kKmM])\s*$/.exec(String(o.bitrate)); if (m) kbps = Number(m[1]) * (/m/i.test(m[2]) ? 1000 : 1); }
  const errs = [];
  if (!(Number.isInteger(w) && Number.isInteger(h)) || w % 2 || h % 2 || w * 9 !== h * 16 || w < 1280 || w > 2560) errs.push(`출력 크기 ${o.width}×${o.height} 는 받지 않습니다(16:9 · 짝수 · 가로 1280~2560)`);
  if (fps !== 30) errs.push(`프레임 ${o.fps} 는 받지 않습니다(30 만)`);
  if (!(kbps >= 1000 && kbps <= 40000)) errs.push(`비트레이트 ${JSON.stringify(o.bitrate)} 는 받지 않습니다("8M" · "8000k" · 8 꼴 · 1~40Mbps)`);
  if (errs.length) return { output: null, error: errs.join(' / ') };
  kbps = Math.round(kbps);
  return { output: { width: w, height: h, fps, bitrate: `${kbps}k`, kbps }, error: '' };
}

/**
 * Priming 에 있는 값인가 — known = { channels:[이름], voices:[이름]|null(서버 목록을 못 읽음), styles:[id] }.
 * 서버 목록을 못 읽으면(null) 목소리를 확인할 수 없으니 거절한다(fail-closed — 엉뚱한 목소리로 만들지 않는다).
 */
function checkKnown(order, known) {
  const errors = [];
  if (!(known.channels || []).includes(order.primingChannel)) errors.push(`Priming 에 없는 채널입니다 — 「${order.primingChannel}」`);
  if (known.voices == null) errors.push('음성 서버의 목소리 목록을 읽지 못했습니다 — 목소리를 확인할 수 없어 만들지 않습니다');
  else if (!known.voices.includes(order.voice)) errors.push(`음성 서버에 없는 목소리입니다 — 「${order.voice}」`);
  if (!(known.styles || []).includes(order.style)) errors.push(`Priming 에 없는 그림체입니다 — 「${order.style}」`);
  return errors;
}

/** 제작본의 그룹 가운데 그림 지시문이 빈 것(번호) — 비면 거절(Priming 이 유료 호출로 채우지 않게) */
function emptyPromptGroups(parsed) {
  const out = [];
  for (const pr of (parsed && parsed.projects) || []) for (const g of pr.groups || []) if (!_str(g.imagePrompt)) out.push(g.num);
  return out;
}

/** 운영상태.json — 「운영」류가 아니면 멈춤 · 못 읽으면 멈춤(안전 쪽). 칸 이름은 `상태`(또는 `state`). */
function readOps(file) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { return { run: false, why: `운영 상태를 읽지 못했습니다(멈춤으로 봅니다) — ${e.code === 'ENOENT' ? '파일 없음' : e.message}` }; }
  const v = _str(j && (j['상태'] != null ? j['상태'] : j.state)).toLowerCase();
  if (RUN_WORDS.has(v)) return { run: true, why: '' };
  return { run: false, why: `운영 상태가 「${v || '(비어 있음)'}」 입니다 — 멈춤` };
}

/** 이번 결과서 자리 — 처음은 <주문>.json, 이미 있으면 <주문>_2.json, _3 … (덮어쓰지 않는다) */
function nextResultPath(resultsDir, name) {
  for (let k = 1; k < 1000; k++) {
    const p = path.join(resultsDir, k === 1 ? `${name}.json` : `${name}_${k}.json`);
    if (!fs.existsSync(p)) return p;
  }
  throw new Error('결과서 자리가 1000개를 넘었습니다');
}
/** 한 번만 쓰기 — 있으면 다음 번호로(경쟁 대비 wx) */
function writeResultOnce(resultsDir, name, obj) {
  fs.mkdirSync(resultsDir, { recursive: true });
  for (let i = 0; i < 20; i++) {
    const p = nextResultPath(resultsDir, name);
    try { fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' }); return p; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('결과서를 쓰지 못했습니다(자리 경쟁)');
}
function receiptPath(resultsDir, name) { return path.join(resultsDir, `${name}.받음`); }
function beatPath(resultsDir, name) { return path.join(resultsDir, `${name}.진행`); }
/** 중단 요청 — 이 주문만(<주문>.중단요청) 또는 전부(_중단요청) */
function stopPaths(resultsDir, name) { return [path.join(resultsDir, `${name}.중단요청`), path.join(resultsDir, '_중단요청')]; }
function stopRequested(resultsDir, name) { return stopPaths(resultsDir, name).some((p) => fs.existsSync(p)); }

function _writeJson(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, p);
}
function writeReceipt(resultsDir, name, info) { _writeJson(receiptPath(resultsDir, name), { at: kst(), ...info }); }
function writeBeat(resultsDir, name, info) { _writeJson(beatPath(resultsDir, name), { at: kst(), ms: Date.now(), ...info }); }

/** 같은 예정일 묶음 안에서 같은 목소리를 쓰는 **다른 채널** 주문(⑦) — 주문 폴더를 읽기만 */
function sameVoiceInBatch(ordersDir, order) {
  const mm = mmddOf(order.name);
  if (!mm) return [];
  const out = [];
  let files = [];
  try { files = fs.readdirSync(ordersDir).filter((f) => /\.json$/i.test(f)); } catch (_) { return []; }
  for (const f of files) {
    const nm = orderName(f);
    if (nm === order.name || mmddOf(nm) !== mm) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(ordersDir, f), 'utf8').replace(/^\uFEFF/, ''));
      if (_str(j.voice).replace(/^srv:/, '') === order.voice && _str(j.channelId) !== order.channelId) out.push({ order: nm, channelId: _str(j.channelId) });
    } catch (_) {}
  }
  return out;
}

/** 화면 측정(⑨) — 장면 [{sec, motion}] → 평균·최장 초 · 움직임 종류별 개수 */
function sceneStats(scenes) {
  const secs = scenes.map((s) => Number(s.sec) || 0).filter((x) => x > 0);
  const motions = {};
  for (const s of scenes) { const k = s.motion || '없음'; motions[k] = (motions[k] || 0) + 1; }
  const round1 = (x) => Math.round(x * 10) / 10;
  return {
    scenes: scenes.length,
    sceneAvgSec: secs.length ? round1(secs.reduce((a, b) => a + b, 0) / secs.length) : null,
    sceneMaxSec: secs.length ? round1(Math.max(...secs)) : null,
    motions,
  };
}
function motionName(idx) { return idx < 0 ? '없음' : (MOTION_NAMES[idx] || `패턴 ${idx}`); }
/** 낭독 속도 = 공백 제외 글자 ÷ 낭독 분 */
function charsPerMin(texts, speechSec) {
  const n = texts.reduce((a, t) => a + String(t || '').replace(/\s+/g, '').length, 0);
  return speechSec > 0 ? Math.round(n / (speechSec / 60)) : null;
}

// 🧾 주문 업로드 장부(④ 멱등) — 주문 열쇠(orderId) → 영상 ID. 같은 주문이 다시 오면 만들지도 올리지도 않고 이 ID 를 돌려준다.
//   (유튜브 업로드 관문 runYtUpload 의 같은 파일·같은 제목·채널 목록 확인은 그 아래에서 따로 돈다)
function ledgerFile() { return process.env.PM_ORDER_LEDGER || path.join(require('os').homedir(), '.priming-maker', 'order-uploads.json'); }   // PM_ORDER_LEDGER = 시험용
function _ledger(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) { return {}; } }
function ledgerGet(orderId, file = ledgerFile()) { const r = _ledger(file)[orderId]; return r && r.videoId ? r : null; }
function ledgerSet(orderId, rec, file = ledgerFile()) {
  const all = _ledger(file);
  all[orderId] = { ...rec, at: kst() };
  _writeJson(file, all);
  return all[orderId];
}

/** ComfyUI 워크플로(API 꼴)의 모델 파일 이름 — 로더 노드의 *_name 입력(⑥ 모델 이름 · ⑩ 권리 정리) */
function workflowModels(wfPath) {
  const out = [];
  try {
    const j = JSON.parse(fs.readFileSync(wfPath, 'utf8'));
    for (const n of Object.values(j || {})) {
      if (!n || !/Loader/i.test(String(n.class_type || ''))) continue;
      for (const [k, v] of Object.entries(n.inputs || {})) if (/_name$/.test(k) && typeof v === 'string' && !out.includes(v)) out.push(v);
    }
  } catch (_) {}
  return out;
}

/** 까닭 한 줄 — 비밀 값 없이(log-scrub) · 한 줄 · 300자 */
function reasonLine(e) {
  const msg = String((e && e.message) || e || '').split(/\r?\n/)[0];
  let s = msg;
  try { s = require('./log-scrub').scrub(msg); } catch (_) {}
  return s.slice(0, 300);
}

/** 결과서 뼈대 — 칸이 늘 같은 자리에 있게(빈 값 = null · 「모름」은 note 에) */
function blankResult(order, info = {}) {
  return {
    v: VERSION,
    order: order ? order.name : (info.name || ''),
    orderId: order ? order.orderId : '',
    channelId: order ? order.channelId : '',
    status: null,
    stage: null,
    reason: '',
    uploaded: '안 함',
    videoId: null,
    resumable: false,
    files: { mp4: null, thumbBg: null, thumbBgUp: null, vrew: null, srt: null, outDir: null },   // thumbBgUp = ⑰ 확대가 켜진 주문의 썸네일 배경 2배(2560×1440)
    log: null,
    sameVoice: [],
    startedAt: info.startedAt || kst(),
    endedAt: null,
    priming: info.version || '',
  };
}

module.exports = { parseQuoteCard,
  VERSION, DEFAULT_ROOT, DEFAULT_OUT, VOICE_ENGINES, IMAGE_ENGINES, CODEX_ENGINE, STATUS, STAGES, MOTION_NAMES,
  configFile, loadConfig, kst, orderName, mmddOf, readOrder, checkKnown, emptyPromptGroups, readOps,
  nextResultPath, writeResultOnce, receiptPath, beatPath, stopPaths, stopRequested, writeReceipt, writeBeat,
  parseOutput, parseRedo, sameVoiceInBatch, sceneStats, motionName, charsPerMin, reasonLine, blankResult,
  ledgerFile, ledgerGet, ledgerSet, workflowModels,
};
