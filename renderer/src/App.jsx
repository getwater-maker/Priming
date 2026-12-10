import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { sameGeo, frameGuard } from '../../core/rail-geo.js';
import Upsell from './Upsell.jsx';
import ThumbEditor from './ThumbEditor.jsx';
import { createPortal } from 'react-dom';
import InfoPreview, { loadInfoFont, infoFontFamily } from './InfoPreview.jsx';
import CardPreview from './CardPreview.jsx';   // 📜 화면 카드 ① 미리보기(v1.0.7)
import api from './lib/ipc.js';
import { splitLines, mLen } from './lib/captions.js';
import { VID_MODES, VID_LIST, normVidSel, vidSelLabel, vidMatcher, vidIsList, vidListText } from './lib/videoSelect.js';
import { mcImageUnit, mcVideoUnit, mcCostText } from './lib/mediaCost.js';
import ytChapters from '../../core/yt-chapters.js';
import VLook from '../../core/visual-look.js';
import KB from '../../core/ken-burns.js';
import WA from '../../core/word-align.js';   // 🔤 어절 경계 → 줄 시작(재생이 .vrew 와 같은 자리에서 자막을 바꾼다)
import OL from '../../core/overlay-layers.js';   // 🏷 로고 켜기·자리·상자 = .vrew 빌드와 같은 함수(effLogo · posOfLogo · logoBox · chanLogoPos)
// 🎞 켄번스 CSS = core/ken-burns 표에서 만든다(.vrew 빌더와 같은 표 · 옛 styles.css 손글씨 kb0~kb11 대신 · Lab 차이표 #12)
(() => { try { if (typeof document === 'undefined' || document.getElementById('kb-css')) return; const el = document.createElement('style'); el.id = 'kb-css'; el.textContent = KB.patternCss(); document.head.appendChild(el); } catch (_) {} })();
// 🎞 켄번스 구간(그룹 look.kbSeg) — 빌더와 같은 planSegments 로 웨이포인트·구간 경계를 정해 그룹마다 @keyframes 를 만든다
const _kbSegNames = new Set();
function kbSegKeyframes(frames, stops) {
  const key = JSON.stringify([frames, stops]); let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  const name = 'kbs_' + (h >>> 0).toString(36);
  if (!_kbSegNames.has(name)) {
    _kbSegNames.add(name);
    try { let el = document.getElementById('kb-seg-css'); if (!el) { el = document.createElement('style'); el.id = 'kb-seg-css'; document.head.appendChild(el); } el.textContent += KB.cssKeyframes(name, frames, stops) + '\n'; } catch (_) {}
  }
  return name;
}
import VSpan from '../../core/visual-span.js';
import ClipJoin from '../../core/clip-join.js';
import FollowT from '../../core/follow-target.js';
import MenuFollow from '../../core/menu-follow.js';
import KM from '../../core/kie-models.js';
import EM from '../../core/engine-migrate.js';
import BookView, { BOOK_TABS } from './BookView.jsx';
import { BookMailConnect } from './BookMail.jsx';
import RemotionView from './RemotionView.jsx';
import UrlProgress from './UrlProgress.jsx';
import SttProgress from './SttProgress.jsx';
import Mp3Progress from './Mp3Progress.jsx';
import Mp4Progress from './Mp4Progress.jsx';
import MakeProgress from './MakeProgress.jsx';
import YtProgress from './YtProgress.jsx';
import StockDialog from './StockDialog.jsx';
import VtrimModal from './VtrimModal.jsx';   // ✂ 비디오 시작점 변경(v1.0.63)
import ClipMediaPick from './ClipMediaPick.jsx';   // 🖼🎬 이미지 • 비디오 클립 추가하기(v1.0.63)
import BackupModal from './BackupModal.jsx';
import AccountPage from './AccountPage.jsx';
import CEff from '../../core/clip-effects.js';
import AISub from '../../core/ai-subtitle.js';
import TxO from '../../core/text-overlay.js';
import SCards from '../../core/screen-cards.js';   // 🎛 확대·회전 규칙(빌더·렌더러와 같은 모듈)
import ScriptReader from './ScriptReader.jsx';
import ScriptGuide from './ScriptGuide.jsx';
import TtsEngineDialog, { Face } from './TtsEngineDialog.jsx';
import { CF, CaptionToolbar, CaptionFontBar, CaptionMiniBar, CaptionFormatPanel, CaptionAnimPanel, LineRuns, selectionRange, renderStageLine, fmtCss } from './CaptionFormat.jsx';
import { MENUS, MENU_ALIAS, lsGet, lsSet, buildProjLines, stageCapGeom, applyStageGeom, fmtClipTime, lineWords } from './Workspace.jsx';

// 같은 01.png 경로를 새 이미지로 덮어써도 Chromium 메모리 캐시가 옛 그림을 보여주지 않게
// main 이 준 파일 수정 버전을 URL query 로 붙인다(media 프로토콜은 query 를 제거한 뒤 파일을 읽는다).
// 긴 파일 이름 → 앞 몇 글자 + … + 확장자(메뉴·목록 폭이 파일 이름 때문에 늘지 않게)
function shortName(n, max = 14) {
  const s = String(n || ''); const m = s.match(/(\.[A-Za-z0-9]{2,5})$/); const ext = m ? m[1] : '';
  const body = ext ? s.slice(0, -ext.length) : s;
  return [...body].length > max ? [...body].slice(0, max).join('') + '…' + ext : s;
}
const media = (p, version = '') => 'media://' + encodeURIComponent(p) + (version ? `?v=${encodeURIComponent(version)}` : '');
// 🎛 묶음 버튼 아이콘(v0.9.39 · 로이 「글자 없이 간단하게」) — 단계 아이콘을 작은 + 로 잇는다. 대본 머리(그 대본)·④ 완성(작업 순서 전체)이 같은 모양.
const COMBO_TI = ['🎤', '🖼'], COMBO_IV = ['🖼', '🎬'], COMBO_TIV = ['🎤', '🖼', '🎬'];
function ComboIc({ ics }) { return <span className="combo">{ics.map((ic, i) => <React.Fragment key={i}>{i ? <b className="cplus">+</b> : null}<span className="cic">{ic}</span></React.Fragment>)}</span>; }
// 👥 구독자 수 → 「1.2만명」·「3,456명」(유튜브는 3자리 유효숫자로 반올림해 준다 · v0.9.37)
const fmtSubs = (n) => { n = Number(n) || 0; if (n >= 1e4) { const v = n / 1e4; return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}만명`; } return `${n.toLocaleString('ko-KR')}명`; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ComfyUI = 드롭다운에서 **모델(워크플로)까지 직접 고른다** (로이 2026-08-14).
//   예전엔 「ComfyUI 로컬/클라우드」 2개만 두고 모델은 ⚙ 설정 팝업에서 골랐는데, 팝업을 열어야 해서 번거로웠다.
//   이제 로컬/클라우드를 optgroup 으로 묶고 그 아래에 LTX2.5·LTX2.3(이미지는 Krea2·Z-Image)를 나열한다.
//   · select 값 = `comfy::<local|cloud>::<워크플로 경로>` (표시 전용)
//   · **저장되는 엔진 값 = `comfy::<워크플로 경로>`** — 로컬/클라우드(주소)는 설정파일이 단일 진실이라
//     값에 중복해 넣지 않는다. main.js 는 이미 `comfy::<path>` 를 인식한다.
const DEF_LOCAL_URL = 'http://127.0.0.1:8188';
const DEF_CLOUD_URL = 'https://cloud.comfy.org';
const isComfyEngine = (v) => v === 'comfy' || String(v || '').indexOf('comfy::') === 0;
const comfyWfPath = (v) => (String(v || '').indexOf('comfy::') === 0 ? String(v).slice(7) : '');
const mkComfyVal = (cloud, wfPath) => `comfy::${cloud ? 'cloud' : 'local'}::${wfPath || ''}`;
// select 값 → { cloud, path }. 모드가 없는 레거시 `comfy::<path>` 도 받는다(cloud=null).
function parseComfyVal(v) {
  if (String(v || '').indexOf('comfy::') !== 0) return null;
  const rest = String(v).slice(7);
  const m = /^(local|cloud)::([\s\S]*)$/.exec(rest);
  return m ? { cloud: m[1] === 'cloud', path: m[2] } : { cloud: null, path: rest };
}
// 워크플로 목록 — 설정의 workflows[] + (목록에 없는) 현재 활성 워크플로. 활성이 목록에 없으면
//   select 값과 일치하는 option 이 없어 드롭다운이 빈칸으로 보이므로 반드시 채워 넣는다.
function comfyWorkflows(cfg) {
  const list = ((cfg && cfg.workflows) || []).filter((w) => w && w.path);
  const cur = (cfg && cfg.workflowPath) || '';
  if (cur && !list.some((w) => w.path === cur)) list.push({ name: (cur.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, ''), path: cur });
  return list;
}
// select 에 표시할 값 — comfy 면 (설정의 cloud 여부) × (항목에 저장된 워크플로 ‖ 설정의 활성 워크플로).
const comfySelectValue = (engine, cfg) => (isComfyEngine(engine)
  ? mkComfyVal(!!(cfg && cfg.cloud), comfyWfPath(engine) || ((cfg && cfg.workflowPath) || ''))
  : engine);

// 🎬 R2V 꼴 🎬(core/mm-r2v isR2V 와 같은 판정 — `subject_definitions:` 로 시작) · 고른 비디오 엔진이 MiniMax H3 레퍼런스(R2V)인가(v0.8.14)
const R2V_HEAD_RE = /^\s*subject_definitions\s*[:：]/i;
const isMmVideoVal = (v) => { const p = parseComfyVal(v); return !!(p && /minimax/i.test(String(p.path || '')) && !/turbo_i2v/i.test(String(p.path || ''))); };   // ☁ Turbo i2v 는 인물 시트를 안 쓴다 → R2V 아님
// ⚙ 설정 팝업의 「워크플로」 행 — **선택이 아니라 관리(추가·삭제)** 전용.
//   모델 선택은 헤더 드롭다운이 하므로(2026-08-14), 여기 select 를 두면 "어느 쪽이 진짜인지" 헷갈린다.
function WorkflowManageRow({ cfg, kind, onAdd, onRemove, side = null }) {
  // side = ⚙ 설정의 보기(☁/🖥) — 반대쪽 전용 워크플로(이름 끝 「(로컬)」·「(클라우드)」)는 숨긴다(v0.9.38 · 지우지 않는다)
  const wfs = comfyWorkflows(cfg).filter((w) => !side || !wfSide(w) || wfSide(w) === side);
  const chip = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 4px 2px 9px', border: '1px solid var(--line)', borderRadius: 14, fontSize: 12 };
  return (<div className="frow" style={{ alignItems: 'flex-start' }}><label>워크플로</label>
    <div style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {!wfs.length && <span className="meta">— 없음 (＋추가로 등록) —</span>}
      {wfs.map((w) => (
        <span key={w.path} style={chip} title={w.path}>{w.name}
          <button className="ghost" style={{ padding: '0 4px', lineHeight: 1.4 }} title={`"${w.name}" 을 목록에서 제거 (파일은 안 지웁니다)`} onClick={() => onRemove(w.path)}>🗑</button>
        </span>
      ))}
      <button className="ghost" title="ComfyUI '저장(API 포맷)' JSON 추가 (이름 지정)" onClick={onAdd}>＋ 추가</button>
    </div>
  </div>);
}


// ⚙ 설정 — ComfyUI 「어디로 보낼까」 **2분할 패널** (이미지·비디오 공용 1벌).
//   🔑 여기서는 **주소·API 키만** 관리한다. 로컬↔클라우드 전환은 **헤더 드롭다운(☁/🖥 × 모델) 하나로만.**
//     예전엔 이 팝업에도 「클라우드」 체크박스 + 「서버 프로필」 이 있어 헤더와 같은 값을 두 곳에서 만졌다 →
//     실제로 **"서버=comfy.org 인데 주소는 127.0.0.1"** 인 어긋난 상태가 만들어졌다(2026-08-20 로이 지적).
//     v0.3.2 에서 워크플로 select 를 관리 전용으로 바꾼 것과 같은 정리다.
//   설정파일이 로컬·클라우드 주소를 각각 기억하므로(localBaseUrl/cloudBaseUrl) 두 칸을 그대로 보여주면 된다.
//   ⚠ 엔진이 실제로 쓰는 값은 `baseUrl` 이므로, **지금 쓰는 쪽을 고칠 때만** baseUrl 도 같이 갱신한다.
function ComfyTargets({ cfg, setCfg, save, kind, probes, onProbe, view = null, title = null }) {   // title = 구역 이름(🖼 이미지) — 「지금 보내는 곳」 줄 앞에 붙여 한 줄로(v0.9.38 공간 절약)   // view = ⚙ 설정의 보기(☁/🖥) — 그쪽 칸 하나만(v0.9.38)
  const cloud = !!cfg.cloud;
  // 이름은 comfyWorkflows() 가 만든 목록에서 가져온다 — 활성 경로가 목록에 없어도 보강해 주므로 경로 파싱을 중복하지 않는다.
  const wfName = (comfyWorkflows(cfg).find((w) => w.path === cfg.workflowPath) || {}).name || "";
  const hdr = kind === "video" ? "③ 비디오" : "② 이미지";
  const Lamp = ({ side }) => {
    const st = probes && probes[side];
    if (!st) return <span className="lamp idle">● 미확인</span>;
    if (st.ing) return <span className="lamp ing">● 확인 중…</span>;
    if (st.ok) return <span className="lamp ok" title={st.baseUrl}>● 연결됨{st.version ? <> · <b>{st.version}</b></> : null}</span>;
    return <span className="lamp no" title={(st.baseUrl || "") + " " + (st.error || "")}>● 안 됨 — {st.error || "실패"}</span>;
  };
  // 한 칸(로컬/클라우드) — 주소(+키) 입력과 실측 버튼. 지금 쓰는 쪽은 테두리·배지로 표시.
  const pane = (side) => {
    const isCloud = side === "cloud";
    const on = isCloud === cloud;
    const url = (isCloud ? cfg.cloudBaseUrl : cfg.localBaseUrl) || "";
    return (
      <div className={"tpane" + (on ? " on" : "") + (view ? " row" : "")}>
        <div className="thead">{isCloud ? (view ? "☁ 클라우드" : "☁ 클라우드(comfy.org)") : (view ? "🖥 로컬" : "🖥 로컬(내 PC)")}{on && <span className="use">지금 사용</span>}</div>
        <input value={url} placeholder={isCloud ? "https://cloud.comfy.org" : "http://127.0.0.1:8188"}
          title={isCloud ? "comfy.org 클라우드 주소 (보통 그대로 두면 됩니다)" : "내 PC 에서 도는 ComfyUI 주소. 다른 PC 면 그 PC 의 IP:8188"}
          onChange={(e) => setCfg({ ...cfg, [isCloud ? "cloudBaseUrl" : "localBaseUrl"]: e.target.value })}
          onBlur={() => {
            const u = (url || "").trim();
            // 지금 쓰는 쪽을 고쳤으면 엔진이 읽는 baseUrl 까지 함께 갱신(안 하면 화면과 실제가 갈라진다)
            save(isCloud ? { cloudBaseUrl: u, ...(cloud ? { baseUrl: u } : {}) }
                         : { localBaseUrl: u, ...(cloud ? {} : { baseUrl: u }) });
          }} />
        {isCloud && <input type="password" value={cfg.apiKey || ""} placeholder="🔑 X-API-Key (Standard+ 구독)"
          title="cloud.comfy.org 의 API 키. 이 키가 없으면 클라우드로는 생성할 수 없습니다."
          onChange={(e) => setCfg({ ...cfg, apiKey: e.target.value })}
          onBlur={() => save({ apiKey: (cfg.apiKey || "").trim() })} />}
        <div className="tfoot">
          <button className="ghost" title="이 주소에 실제로 요청을 보내 확인합니다(설정은 바뀌지 않습니다)"
            onClick={() => onProbe(side, { baseUrl: (url || "").trim(), apiKey: isCloud ? (cfg.apiKey || "").trim() : "" })}>🔌 테스트</button>
          <Lamp side={side} />
        </div>
      </div>
    );
  };
  // 칸 수는 **COMFY_SIDES 하나로** 결정한다(2026-08-20 오후 — 로이 "비디오에서 로컬 LTX2.5도 추가해줘"로
  //   그날 오전에 없앴던 로컬 칸을 되살렸다). 예전엔 여기와 COMFY_SIDES **두 곳**을 맞춰 고쳐야 해서
  //   한쪽만 고치면 "드롭다운엔 있는데 주소칸이 없다" 같은 어긋남이 생겼다 → 진입점을 하나로 묶었다.
  const localAllowed = (COMFY_SIDES[kind] || [true, false]).includes(false);
  return (<>
    <div className="nowuse">
      {title && <b className="ctitle">{title}</b>}
      <span>지금 보내는 곳 <b>{cloud ? "☁ 클라우드(comfy.org)" : "🖥 로컬(내 PC)"}</b>{wfName ? <> · 모델 <b>{wfName}</b></> : <> · <span className="meta">워크플로 없음</span></>}</span>
      <Hint>— 바꾸려면 헤더 「{hdr}」 드롭다운에서 ☁/🖥 × 모델을 고르세요(여기선 주소·키만 관리).</Hint>
    </div>
    {view && (view === "cloud" || localAllowed)
      ? <div className="split2 one">{pane(view)}</div>
      : localAllowed
        ? <div className="split2">{pane("local")}{pane("cloud")}</div>
        : <div className="split2 one">{pane("cloud")}</div>}
  </>);
}

// 렌더 중 예외가 나면 React 는 트리를 통째로 버린다 → 화면이 그대로 멈춘 것처럼 보이고
//   클릭·입력이 전부 안 먹는다(2026-08-14 "대본수정 창에서 아무것도 안 됨" 제보). 원인을 화면에 남긴다.
class ErrorBoundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err, info) {
    const where = String((info && info.componentStack) || '').trim().split(/\r?\n/)[0] || '';
    try { window.__logline && window.__logline(`🐞 화면 오류: ${(err && err.message) || err} ${where}`); } catch (_) {}
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (<div style={{ padding: 16, margin: 12, border: '1px solid #c0392b', borderRadius: 8, background: 'var(--bg-fff5f5,#fff5f5)', color: 'var(--fg-c0392b,#c0392b)', fontSize: 13 }}>
      <b>🐞 화면 오류로 이 영역을 그릴 수 없습니다.</b>
      <div style={{ margin: '6px 0', whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: 12 }}>{String(this.state.err && this.state.err.message)}</div>
      <button className="ghost" onClick={() => this.setState({ err: null })}>다시 시도</button>
    </div>);
  }
}

// 헤더 드롭다운에 어느 쪽(☁ 클라우드 / 🖥 로컬)을 보여줄지 — **이 배열이 유일한 스위치**다.
//   ⚙ 설정의 주소칸(ComfyTargets.localAllowed)도 이걸 읽으므로 여기만 고치면 화면 전체가 따라온다.
//   비디오 로컬: 2026-08-20 오전에 뺐다가(LTX 22B 는 3060 에서 못 돈다) 같은 날 오후 로이 요청으로 복구.
//   ⚠ 로컬로 i2v 를 보내려면 **그 PC ComfyUI 에 워크플로가 요구하는 모델 파일이 있어야** 한다
//     (LTX2.5 = unet ltx-2.5-22b-* · clip gemma4-12b-with-proj-ltx-2.5-* · vae ltx-2.5-*-vae-*).
//     없으면 comfy-models 가 「그 서버에 있는 것: …」 을 붙여 사람 말로 알려 준다.
const COMFY_SIDES = { image: [true, false], video: [true, false] };
// 워크플로 이름 끝의 「(로컬)」·「(클라우드)」 = **그 모델이 반대쪽에는 없다**는 표시다.
//   · Krea2 int4 (로컬) — comfy.org 에 그 모델이 없다(v0.3.45)
//   · MiniMax H3 레퍼런스 (클라우드) — 클라우드는 ComfyUI 네이티브 노드, 로컬판은 Deno 커스텀 노드라 서로 안 돈다(v0.3.85)
//   그런데 optgroup 이 이미 로컬/클라우드를 가르므로 이름에 또 쓰면 「ComfyUI 로컬 > 🖥 Krea2 int4 Turbo (로컬)」 처럼
//   **같은 말이 두 번** 보인다(로이 2026-09-16 지적). → 표시에선 접미사를 떼고, **반대쪽 그룹에서는 아예 감춘다.**
//   🔑 라벨로 경고하던 것을 **구조로** 바꾼 것이다 — 고르면 반드시 실패하는 항목을 애초에 보여주지 않는다.
//   ⚠ 판정 근거는 설정의 이름 하나뿐이다(＋추가할 때 사용자가 붙인다). 한쪽에서만 도는 워크플로를 새로 등록할 땐
//     이름 끝에 「(로컬)」 또는 「(클라우드)」 를 붙일 것 — 그러면 자동으로 그쪽 그룹에만 나온다.
const WF_SIDE_RE = /\s*\((로컬|local|클라우드|cloud)\)\s*$/i;
const wfSide = (w) => { const m = WF_SIDE_RE.exec((w && w.name) || ''); return m ? (/로컬|local/i.test(m[1]) ? 'local' : 'cloud') : null; };
const wfLabel = (w) => String((w && w.name) || '').replace(WF_SIDE_RE, '').trim() || '워크플로';
function ComfyEngineOptions({ cfg, kind = 'image', value = '' }) {
  const suffix = kind === 'video' ? ' 비디오' : '';   // 「i2v」 라 쓰면 MiniMax H3 레퍼런스(R2V)까지 i2v 로 보인다(v0.8.14 · 로이)
  const wfs = comfyWorkflows(cfg);
  if (!wfs.length) return <option value={mkComfyVal(true, '')}>ComfyUI{suffix} — 워크플로 없음(⚙ 에서 추가)</option>;
  return (<>
    {(COMFY_SIDES[kind] || [true, false]).map((cloud) => (
      <optgroup key={cloud ? 'c' : 'l'} label={`ComfyUI ${cloud ? '클라우드' : '로컬'}${suffix}`}>
        {/* 접힌 상태에선 optgroup 라벨이 안 보이므로 ☁/🖥 로 어느 쪽인지 드러낸다 */}
        {/* ⚠ 지금 선택된 값이면 감추지 않는다 — 일치하는 option 이 없으면 드롭다운이 **빈칸**으로 보인다(v0.3.1 함정) */}
        {wfs.filter((w) => !wfSide(w) || wfSide(w) === (cloud ? 'cloud' : 'local') || value === mkComfyVal(cloud, w.path))
            .map((w) => <option key={(cloud ? 'c' : 'l') + w.path} value={mkComfyVal(cloud, w.path)}>{cloud ? '☁' : '🖥'} {wfLabel(w)}</option>)}
      </optgroup>
    ))}
  </>);
}
// 🧩 ② 이미지 · ③ 비디오 도구 목록(v0.9.66 · 로이 2026-10-17 「장기적으로 kie 하나로 운영」) — **헤더·채널 편집이 이 하나를 쓴다**
//   이미지 = 🖥 Qwen-Image 2.1 Turbo(로컬) → kie 이미지 모델 · 비디오 = ☁ MiniMax H3 레퍼런스(R2V) → kie 비디오 모델 → 없음.
//   Flow·나노바나나·다른 ComfyUI 워크플로는 목록에서 뺐다(코드는 남김) — 저장된 값이 그것이면 「(옛 설정) …」으로 그대로 보이고 그대로 돈다
//   (일치하는 option 이 없으면 드롭다운이 빈칸이 되고, 조용히 다른 엔진으로 바꾸면 요금이 바뀐다).
const QWEN_LOCAL_WF_RE = /image_qwen21_turbo\.json$/i;
const MM_R2V_WF_RE = /video_minimax_h3_ref2v_cloud\.json$/i;
// 지운 옛 도구의 이름표는 core/engine-migrate 의 LEGACY_LABEL 한 곳(이름을 화면에 다시 두지 않는다)
const LEGACY_ENGINE_LABEL = { ...EM.LEGACY_LABEL, flow: 'Flow (구독)', gemini: '나노바나나 2.1 즉시', 'gemini-batch': '나노바나나 2.1 배치' };
function legacyEngineLabel(v, cfg) {
  const c = parseComfyVal(v);
  if (c) { const w = comfyWorkflows(cfg).find((x) => x.path === c.path); return `${c.cloud ? '☁' : '🖥'} ${w ? wfLabel(w) : (String(c.path).split(/[\\/]/).pop() || 'ComfyUI')}`; }
  if (KM.isKieVal(v)) return `AI · ${KM.idOf(v)}`;
  return LEGACY_ENGINE_LABEL[v] || v;
}
function EngineOptions({ kind = 'image', cfg, value = '', owner = false }) {
  const isVid = kind === 'video';
  const models = isVid ? KM.VIDEO : KM.IMAGE;
  const localQwen = !isVid && owner;   // 👑 🖥 로컬 Qwen-Image 2.1 = 관리자 화면에만(v0.9.109 · 회원 PC 엔 로컬 GPU 서버가 없다)
  const known = new Set([...models.map((m) => KM.valOf(m)), isVid ? 'none' : null, localQwen ? EM.LOCAL_QWEN : null].filter(Boolean));
  const legacy = value && !known.has(value) ? value : null;
  return (<>
    <optgroup label={isVid ? 'AI 영상 (그림 → 영상)' : 'AI 이미지'}>
      {models.map((m) => <option key={m.id} value={KM.valOf(m)} title={m.note || ''}>☁ {m.label}</option>)}
    </optgroup>
    {localQwen && <optgroup label="관리자 · 이 PC"><option value={EM.LOCAL_QWEN} title="이 PC 의 ComfyUI 로 그립니다(무료 · 꺼져 있으면 앱이 켬 · 음성과 GPU 를 번갈아 씀)">🖥 로컬 Qwen-Image 2.1</option></optgroup>}
    {isVid && <option value="none">없음 (이미지만)</option>}
    {legacy && <option value={legacy}>(옛 설정) {legacyEngineLabel(legacy, cfg)}</option>}
  </>);
}
const CAP_POS_OPTIONS = [0.3, 0.15, 0, -0.15, -0.3]; // 상하위치 select 값 (capFine 으로 미세조정)
// yOffset → {pos, fine} (가장 가까운 select 옵션 + 미세조정)
// 🎨 자막 모양(2026-09-24 로이 「자막 형태를 변경하는 기능」) — 채널 capLong 에 함께 저장한다.
//   기본값 = 지금까지의 모양(흰 글자 · 검정 테두리 6 · 배경 없음) → 안 건드린 채널은 결과가 그대로다.
//   🎨 2026-09-25 — 채널 기본 **자막 서식** 전체(글꼴·기울임·밑줄·취소선·간격·이중 테두리·형광펜·그림자·효과)로 넓혔다.
//   정리 규칙은 core/caption-format 하나(.vrew·MP4·화이트보드와 같은 코드). 키 이름이 옛 모양과 같아 옛 채널도 그대로 읽힌다.
//   ⚠ capLookOf 가 채널 편집의 **읽기(mkCap)·저장(capToStyle) 두 곳**에서 쓰인다 — 여기서 키를 빠뜨리면 저장할 때 사라진다(v0.3.8 계열).
const CAP_LOOK_DEFAULT = { ...CF.FMT_DEFAULT };
function capLookOf(c) {
  const o = CF.normFmt(c);
  delete o.size;   // 크기는 채널 자막 칸(size)이 따로 가진다
  return o;
}
// 모양 → vrew-builder 의 captionStyle 필드. fmt = 서식 전체(빌더가 이것을 쓴다) · 옛 낱값(fontColor·boxColor rgba …)도 함께 둔다.
function capLookToStyle(c) {
  const l = capLookOf(c);
  const h = l.boxColor;
  const rgba = 'rgba(' + parseInt(h.slice(1, 3), 16) + ', ' + parseInt(h.slice(3, 5), 16) + ', ' + parseInt(h.slice(5, 7), 16) + ', ' + (l.boxOpacity / 100) + ')';
  return { fontColor: l.fontColor, bold: l.bold, outlineOn: l.outlineOn, outlineColor: l.outlineColor, outlineWidth: l.outlineWidth, boxColor: l.boxOn ? rgba : null, fmt: l };
}

function decomposeYOffset(yOffset) {
  let best = CAP_POS_OPTIONS[0];
  for (const o of CAP_POS_OPTIONS) if (Math.abs(o - yOffset) < Math.abs(best - yOffset)) best = o;
  return { pos: String(best), fine: Math.round((yOffset - best) / 0.0025) };
}
const yOffsetOf = (cap) => (parseFloat(cap.pos) || 0) + (parseFloat(cap.fine) || 0) * 0.0025;

// 초 → 보기 좋은 시간 ('12.3s' 또는 '1:23'). 0 이하는 '–'.
function fmtSec(s) {
  s = Number(s) || 0;
  if (s <= 0) return '–';
  return s < 60 ? s.toFixed(1) + 's' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
}
// 타임스탬프 → "7월 18일 오전 11:08" — 한도 재설정(생성 가능) 시각 표시용.
function fmtKoTime(ts) {
  const d = new Date(ts);
  const ap = d.getHours() < 12 ? '오전' : '오후';
  let h = d.getHours() % 12; if (h === 0) h = 12;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${ap} ${h}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// ⏱ 초 → 「m:ss」(1시간 넘으면 「h:mm:ss」) — ① 칸 아래 재생시간
function fmtHMS(s) {
  s = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
/** ⏱ ① 칸 아래 「지금 / 전체」(v0.6.89~90) — 재생 중엔 1초마다 흐른다: 줄이 바뀌면 그 줄 시작에 맞추고, 그 뒤엔 실제 흐른 시간만큼(그 줄 길이까지).
 *   🔑 자기 칸만 다시 그린다(App 전체를 1초마다 다시 그리지 않게). */
function StageClock({ t, playing, onSeek }) {
  const [, setTick] = useState(0);
  const [drag, setDrag] = useState(null);   // 🎚 끄는 중인 시각(초) — 놓으면 onSeek
  const anchorRef = useRef({ key: null, at: 0 });
  if (anchorRef.current.key !== t.key + ':' + t.cur) anchorRef.current = { key: t.key + ':' + t.cur, at: Date.now() };
  useEffect(() => {
    if (!playing) return undefined;
    anchorRef.current = { ...anchorRef.current, at: Date.now() };   // 재생을 누른 순간부터 센다
    const id = setInterval(() => setTick((n) => n + 1), 250);   // 1초 경계를 늦지 않게 넘기려고 0.25초마다 본다(숫자는 1초 단위로 바뀐다)
    return () => clearInterval(id);
  }, [playing]);
  const cur = playing ? t.cur + Math.min(t.dur, Math.max(0, (Date.now() - anchorRef.current.at) / 1000)) : t.cur;
  const shown = drag != null ? drag : cur;
  // 🔑 누르고 있을 때만 값을 받는다 — 놓은 뒤 Chromium 이 「change」를 한 번 더 쏘는데, 그때 값은 이미 재생 시각으로 돌아가 있어 막대가 그 자리에 붙어 버렸다(E2E 가 잡음)
  const downRef = useRef(false);
  const commit = (e) => { if (!downRef.current) return; downRef.current = false; const v = e && e.currentTarget ? Number(e.currentTarget.value) : drag; setDrag(null); if (onSeek && v != null && isFinite(v)) onSeek(v); };
  return (<span className="stage-seekwrap">
    {/* 🎚 재생 막대(v0.6.91 · 로이 「끌어서 원하는 시간으로」) — 놓으면 그 시각의 자막 줄로(재생 중이면 거기서 이어 재생) */}
    {onSeek && <input type="range" className="stage-seek" data-testid="stage-seek" min={0} max={Math.max(0.1, t.tot)} step={0.1} value={Math.min(shown, Math.max(0.1, t.tot))}
      title="끌어서 원하는 시각으로 — 놓으면 그 자리의 자막 줄로 옮깁니다(재생 중이면 거기서 이어 재생)"
      onPointerDown={() => { downRef.current = true; }} onKeyDown={() => { downRef.current = true; }}
      onChange={(e) => { if (downRef.current) setDrag(Number(e.target.value)); }} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />}
    <span className="stage-time" data-testid="stage-time"
      title={'⏱ 지금 시각 / 전체 재생시간(문장 음성 길이 합 — .vrew 와 같다) · 재생 중엔 1초마다 흐른다' + (t.miss ? `
음성이 아직 없는 문장 ${t.miss}개는 문장당 2.5초로 어림했습니다` : '')}>
      ⏱ {fmtHMS(shown)} / <b>{fmtHMS(t.tot)}</b>{t.miss ? <span className="meta"> (어림)</span> : null}</span>
  </span>);
}
// 초 → "N분 N초" (1시간 이상이면 "N시간 N분 N초"). 합계 표시용.
function fmtMinSec(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}시간 ${m}분 ${sec}초` : `${m}분 ${sec}초`;
}
// ⏱ 유튜브 챕터(타임스탬프) 계산 = core/yt-chapters.js (⬆ 유튜브 업로드 설명글과 같은 함수)
const { tsFmt, tsCleanTitle, tsChaptersOf, tsBuild } = ytChapters;
function phaseBadge(p) {
  if (!p) return ['', '-'];
  return ['', p];   // 섹션 제목 그대로 (키워드 축약 안 함 — '본론 진입'이 '본론'으로 잘못 표시되던 문제)
}

// 🎬 지운 옛 영상 도구 값은 「없음(이미지만)」으로 읽는다(core/engine-migrate 한 곳) — 조용히 다른 유료 엔진으로 넘어가 크레딧을 쓰지 않게.
const normVideoEngine = (v) => EM.migrateVideo(v).v;
// 🔁 옛 이미지 도구(ComfyUI · 옛 브라우저 순환)·빈 값 → AI 이미지(v0.9.92 · 로이 2026-10-21 「컴피유아이와 브라우저는 사용하지 않아」 · core/engine-migrate 한 곳 · 비디오도 위 normVideoEngine 이 같은 모듈)
const normImgEngine = (v) => EM.migrateImage(v).v;
// ⚙ 설정 탭(v0.9.92) — 판매자(owner) = 🔑 API 키 · 🖧 서버 · 📺 · 📁 · 👤 / 회원 = 🔑 · 📺 · 📁 · 👤 · 🎛 ComfyUI·🌐 브라우저 탭은 뺐다(로이 2026-10-21)
// 🪙 회원 포인트로 AI 이미지·영상을 대신 부르는 서버 대행이 붙었는가 — 붙으면 true 로(회원 🔑 API 키 맨 위 안내 문구가 바뀐다 · v0.9.92)
const KIE_PROXY_READY = false;
const SETTINGS_TABS = (owner) => [['keys', '🔑 API 키'], ...(owner ? [['server', '🖧 서버']] : []), ['yt', '📺 채널 연결'], ['folders', '📁 폴더'], ['account', '👤 계정']];
const SETTINGS_TAB_ALIAS = (tab, owner) => {
  const t = ({ comfy: 'server', img: 'server', vid: 'server', tts: 'server', flow: 'keys', free: 'keys', acct: 'keys' })[tab] || tab || 'keys';
  return SETTINGS_TABS(owner).some(([id]) => id === t) ? t : 'keys';
};
const SCRIPT_STYLE_ID = '__script__';   // 📜 이미지 스타일 목록의 「대본스타일」 — main.js 의 SCRIPT_STYLE_ID 와 같은 값
const QSTATUS = { idle: '대기', running: '진행중', done: '완료', failed: '실패' };

// ✏ 화이트보드 자막 기본값 — ⚠ core/whiteboard-subtitle.js 의 SUB_DEFAULTS·FONT_CANDIDATES 와 **같은 값**이어야 한다.
//   렌더러는 core 를 require 할 수 없어 두 벌이다 → test/whiteboard-subtitle.test.js 가 어긋나면 실패시킨다.
const WB_SUB_DEFAULT = { font: 'Malgun Gothic', sizePct: 5.2, pos: 'bottom', marginPct: 7.5, bold: true };
const WB_SUB_FONTS = ['Malgun Gothic', 'Noto Sans KR', 'NanumGothic', 'Gulim', 'Batang'];
const WB_SUB_POS = [['bottom', '아래'], ['middle', '가운데'], ['top', '위']];

// 스타일 편집 모달의 한 행 — **모든 스타일이 같다**(이름·프롬프트 수정 · 삭제 · 순서변경).
//   🔑 옛 「기본 · 읽기전용」 구분은 폐기했다(로이 2026-09-16) — 기본이라고 고칠 수 없을 이유가 없고,
//     두 종류가 섞여 있으면 「왜 이건 안 고쳐지지」를 매번 다시 배워야 한다.
// 🎨 스타일 고르개(v0.9.30 · 로이 「선택된 스타일이 어떤 이미지인지 미리 보게」) — 헤더 ② 이미지의 <select> 자리.
//   펼치면 스타일마다 샘플 그림(Qwen-Image 2.1 · 같은 장면) · 마우스를 올리면 크게 · 샘플이 없으면 「샘플 없음」(✎ 편집창에서 그린다).
function StylePicker({ value, onChange, styles, samples, scriptId }) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(null);
  const [at, setAt] = useState(null);   // 팝업 자리(화면 좌표) — body 로 띄운다(리본 안에 두면 아래 칸들에 가려 눌리지 않았다 · v0.9.65)
  const ref = useRef(null);
  const popRef = useRef(null);
  const toggle = () => {
    if (open) { setOpen(false); return; }
    const b = ref.current && ref.current.getBoundingClientRect();
    setAt(b ? { left: Math.max(8, Math.min(b.left, window.innerWidth - 308)), top: b.bottom + 4 } : { left: 8, top: 8 });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (ref.current && !ref.current.contains(e.target) && !(popRef.current && popRef.current.contains(e.target))) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const sm = (id) => (samples && samples[id]) || null;
  const items = [{ id: '', name: '스타일 없음' }, { id: scriptId, name: '📜 대본스타일', tip: '대본의 「> 🎨 화풍:」 줄로 그립니다. 줄이 없으면 만들 때 스타일을 고르는 팝업이 뜹니다' }, ...styles.map((s) => ({ id: s.id, name: s.name }))];
  const cur = items.find((x) => x.id === value) || { id: value, name: value ? '(알 수 없는 스타일)' : '스타일 없음' };
  const thumb = (id, cls) => { const x = sm(id); return x ? <img className={cls} src={media(x.path, x.v)} alt="" /> : <span className={cls + ' none'}>{id === scriptId ? '📜' : id ? '샘플 없음' : '—'}</span>; };
  return (
    <span className="stpick" ref={ref} data-testid="style-picker">
      <button className="ghost stpick-btn" title="이미지 스타일" data-testid="style-picker-btn" onClick={toggle}>
        <span className="stpick-name">{cur.name}</span>
      </button>
      {open && at && createPortal(<div ref={popRef} className="stpick-layer" style={{ left: at.left, top: at.top }}>
        <div className="stpick-pop" data-testid="style-picker-pop" onMouseLeave={() => setPeek(null)}>
          {items.map((it) => (
            <div key={it.id || '_none'} className={'stpick-item' + (it.id === value ? ' on' : '')} data-testid="style-picker-item" data-id={it.id} title={it.tip || it.name}
              onMouseEnter={() => setPeek(sm(it.id) ? it.id : null)}
              onClick={() => { onChange(it.id); setOpen(false); setPeek(null); }}>
              {thumb(it.id, 'stpick-ith')}<span className="stpick-iname">{it.name}</span>
            </div>
          ))}
        </div>
        {peek && sm(peek) && (
          <div className="stpick-peek" data-testid="style-picker-peek"><img src={media(sm(peek).path, sm(peek).v)} alt="" /><span>{(items.find((x) => x.id === peek) || {}).name}</span></div>
        )}
      </div>, document.body)}
    </span>
  );
}

function StyleRow({ s, index, total, onCopy, onSave, onDelete, onMove, sample, onSampleMake, onSamplePick, onSampleClear, sampleBusy }) {
  const [name, setName] = useState(s.name);
  const [prompt, setPrompt] = useState(s.prompt);
  useEffect(() => { setName(s.name); setPrompt(s.prompt); }, [s.id]);
  const dirty = name !== s.name || prompt !== s.prompt;
  return (
    <div style={{ border: '1px solid var(--border,var(--bd-dddddd,#ddd))', borderRadius: 8, padding: 8, marginBottom: 8, display: 'flex', gap: 8 }}>
      {/* 🎨 샘플 그림(v0.9.30) — 그리기 = 🖥 로컬 Qwen-Image 2.1(무료) · 📎 = 직접 지정 */}
      <div className="st-sample" data-testid="style-sample" data-id={s.id}>
        {sample ? <img src={media(sample.path, sample.v)} alt="" /> : <span className="none">샘플 없음</span>}
        <span className="st-sample-btns">
          <button className="ghost" disabled={sampleBusy} title={dirty ? '먼저 저장하세요 — 저장된 프롬프트로 그립니다' : '이 스타일로 같은 장면을 그립니다(🖥 로컬 Qwen-Image 2.1 · 무료)'} onClick={() => onSampleMake(s.id)}>{sampleBusy ? '…' : '🖼'}</button>
          <button className="ghost" title="샘플 그림을 직접 고르기" onClick={() => onSamplePick(s.id)}>📎</button>
          {sample && <button className="ghost" title="샘플 지우기" onClick={() => onSampleClear(s.id)}>✕</button>}
        </span>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <button className="ghost" title="위로" style={{ padding: '0 5px', lineHeight: 1.1 }} disabled={index === 0} onClick={() => onMove(s.id, 'up')}>▲</button>
          <button className="ghost" title="아래로" style={{ padding: '0 5px', lineHeight: 1.1 }} disabled={index === total - 1} onClick={() => onMove(s.id, 'down')}>▼</button>
        </span>
        <input style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="스타일 이름" />
        <button className="ghost" title="이 스타일의 프롬프트 복사" onClick={() => onCopy(prompt)}>📋 복사</button>
        <button title="저장" disabled={!dirty} onClick={() => onSave(s.id, name, prompt)}>저장</button>
        <button className="ghost" title="삭제" onClick={() => onDelete(s.id, s.name)}>🗑</button>
      </div>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={2} style={{ width: '100%', resize: 'vertical' }} placeholder="영문 스타일 프롬프트" />
      </div>
    </div>
  );
}

// 💡 설명글은 화면에 늘어놓지 않고 마우스를 올릴 때만 팝업으로 보인다(v0.7.39 · v0.9.18 로이 「ⓘ 도 안 보이게 · 다음 줄에 홀로 남지 않게」).
//   <Hint> 자체는 아무것도 그리지 않는다 — 바로 **앞 칸**(없으면 뒤 칸, 그것도 없으면 감싼 칸)에 마우스를 올리면
//   화면 맨 위 한 장짜리 팝업(#hint-float)에 내용을 띄운다. 그래서 줄을 차지하지 않고 ⓘ 도 없다.
let _hintTimer = null;
function hintFloat() {
  let el = document.getElementById('hint-float');
  if (!el) { el = document.createElement('div'); el.id = 'hint-float'; el.className = 'hint-pop'; document.body.appendChild(el); }
  return el;
}
function hintShow(tgt, html) {
  clearTimeout(_hintTimer);
  _hintTimer = setTimeout(() => {
    if (!tgt.isConnected || !html) return;
    const el = hintFloat();
    el.innerHTML = html;
    el.style.display = 'block'; el.style.left = '0px'; el.style.top = '0px';
    const r = tgt.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(8, Math.min(r.left, vw - w - 8));
    const top = r.bottom + 6 + h <= vh - 8 ? r.bottom + 6 : Math.max(8, r.top - h - 6);
    el.style.left = left + 'px'; el.style.top = top + 'px';
  }, 250);
}
function hintHide() { clearTimeout(_hintTimer); const el = document.getElementById('hint-float'); if (el) el.style.display = 'none'; }
function hintTarget(me) {
  const sib = (el, k) => { let x = el[k]; while (x && x.classList && x.classList.contains('hint-src')) x = x[k]; return x; };
  return sib(me, 'previousElementSibling') || sib(me, 'nextElementSibling') || me.parentElement;
}
// 📥 다운로드 창 — 받을 수 있는 대표 사이트 로고(v0.9.18). 브랜드 색·모양을 SVG 로 직접 그린 배지(외부 그림 파일·의존성 없음).
const SITE_LOGOS = [
  ['YouTube', <><rect x="2" y="7" width="28" height="19" rx="5" fill="#FF0000" /><path d="M13 11.5v10l8.5-5z" fill="#fff" /></>],
  ['SoundCloud', <><rect x="3" y="15" width="2" height="7" rx="1" fill="#FF5500" /><rect x="7" y="13" width="2" height="9" rx="1" fill="#FF5500" /><rect x="11" y="11" width="2" height="11" rx="1" fill="#FF5500" /><path d="M15 10.5c1.2-.6 2.5-.9 3.8-.9 4 0 7.3 3 7.7 6.9 2.3.3 3.5 1.9 3.5 3.3 0 1.8-1.3 3.2-3.2 3.2H15z" fill="#FF5500" /></>],
  ['Facebook', <><circle cx="16" cy="16" r="14" fill="#1877F2" /><path d="M17.6 29.8V20h3.3l.5-3.9h-3.8v-2.4c0-1.1.3-1.9 1.9-1.9h2V8.3c-.4 0-1.6-.2-3-.2-3 0-5 1.8-5 5.1v2.9H10.2V20h3.3v9.8z" fill="#fff" /></>],
  ['Vimeo', <><rect x="2" y="2" width="28" height="28" rx="6" fill="#1AB7EA" /><path d="M24.5 11.6c-.1 1.9-1.4 4.5-4 7.9-2.7 3.5-4.9 5.2-6.8 5.2-1.2 0-2.1-1.1-2.9-3.2l-1.6-5.8c-.6-2.1-1.2-3.2-1.9-3.2-.1 0-.6.3-1.5.9l-.9-1.2 2.8-2.5c1.3-1.1 2.2-1.7 2.9-1.7 1.5-.1 2.5.9 2.8 3.1.4 2.4.6 3.9.8 4.5.4 1.9.9 2.9 1.4 2.9.4 0 1.1-.7 1.9-2 .9-1.4 1.3-2.4 1.4-3.1.1-1.2-.4-1.8-1.4-1.8-.5 0-1 .1-1.5.3 1-3.3 2.9-4.9 5.7-4.8 2.1.1 3.1 1.4 2.8 4.1z" fill="#fff" /></>],
  ['TikTok', <><rect x="2" y="2" width="28" height="28" rx="7" fill="#111" /><path d="M18.6 7.5h-3.3v12.6a2.8 2.8 0 1 1-2-2.7v-3.4a6.1 6.1 0 1 0 5.3 6.1v-6.4a7.6 7.6 0 0 0 4.4 1.4v-3.3a4.4 4.4 0 0 1-4.4-4.3z" fill="#25F4EE" transform="translate(-.8 -.6)" /><path d="M18.6 7.5h-3.3v12.6a2.8 2.8 0 1 1-2-2.7v-3.4a6.1 6.1 0 1 0 5.3 6.1v-6.4a7.6 7.6 0 0 0 4.4 1.4v-3.3a4.4 4.4 0 0 1-4.4-4.3z" fill="#FE2C55" transform="translate(.8 .6)" /><path d="M18.6 7.5h-3.3v12.6a2.8 2.8 0 1 1-2-2.7v-3.4a6.1 6.1 0 1 0 5.3 6.1v-6.4a7.6 7.6 0 0 0 4.4 1.4v-3.3a4.4 4.4 0 0 1-4.4-4.3z" fill="#fff" /></>],
  ['Rumble', <><path d="M9 6.5c0-1.6 1.7-2.6 3.1-1.8l13.6 8.6c1.4.9 1.4 3 0 3.8L12.1 26c-1.4.9-3.1-.2-3.1-1.8z" fill="#85C742" /><path d="M13.5 12.5v7l6-3.5z" fill="#fff" /></>],
  ['Twitch', <><path d="M6 3 3.5 8.5v18H10V30h3.5l3.5-3.5h5.2L29 19.7V3z" fill="#9146FF" /><path d="M7.5 5.5h19v13.2L22.6 22.5h-6.3L13 25.8v-3.3H7.5z" fill="#fff" /><path d="M14 10h2.5v6.5H14zM20.3 10h2.5v6.5h-2.5z" fill="#9146FF" /></>],
  ['Dailymotion', <><rect x="2" y="2" width="28" height="28" rx="7" fill="#0A0A0A" /><path d="M19.2 7h3.4v18h-3.2v-1.3a5.4 5.4 0 0 1-3.8 1.6c-3.4 0-6-2.8-6-6.4s2.6-6.4 6-6.4c1.5 0 2.7.5 3.6 1.4zm-3.1 9a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2z" fill="#fff" /></>],
  ['bilibili', <><rect x="3" y="8" width="26" height="19" rx="5" fill="#00A1D6" /><path d="M10 4.5 13 8M22 4.5 19 8" stroke="#00A1D6" strokeWidth="2.2" strokeLinecap="round" /><rect x="6.5" y="11.5" width="19" height="12" rx="3" fill="#fff" /><path d="M10.5 15.5l3 1.2M21.5 15.5l-3 1.2" stroke="#00A1D6" strokeWidth="2" strokeLinecap="round" /></>],
  ['Instagram', <><defs><linearGradient id="igg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#FEDA75" /><stop offset=".35" stopColor="#FA7E1E" /><stop offset=".6" stopColor="#D62976" /><stop offset="1" stopColor="#4F5BD5" /></linearGradient></defs><rect x="2" y="2" width="28" height="28" rx="8" fill="url(#igg)" /><rect x="8" y="8" width="16" height="16" rx="5" fill="none" stroke="#fff" strokeWidth="2.2" /><circle cx="16" cy="16" r="3.8" fill="none" stroke="#fff" strokeWidth="2.2" /><circle cx="21.2" cy="10.8" r="1.2" fill="#fff" /></>],
];
function SiteLogos() {
  return SITE_LOGOS.map(([name, g]) => (
    <span key={name} className="dl-site" title={name} data-site={name}><svg viewBox="0 0 32 32" width="30" height="30" aria-label={name}>{g}</svg></span>
  ));
}
function Hint({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const me = ref.current; if (!me) return undefined;
    const tgt = hintTarget(me); if (!tgt) return undefined;
    const on = () => hintShow(tgt, me.innerHTML);
    // 🖱 누르면(목록 펼치기·입력 시작) 설명을 닫는다 — 펼친 목록을 가리지 않게(v1.0.59 · 로이 「팝업이 가려지네」) · 다시 보려면 칸 밖으로 나갔다 들어온다
    tgt.addEventListener('mouseenter', on); tgt.addEventListener('mouseleave', hintHide); tgt.addEventListener('mousedown', hintHide);
    tgt.setAttribute('data-has-hint', '1');
    return () => { tgt.removeEventListener('mouseenter', on); tgt.removeEventListener('mouseleave', hintHide); tgt.removeEventListener('mousedown', hintHide); tgt.removeAttribute('data-has-hint'); hintHide(); };
  }, []);
  return <span ref={ref} className="hint-src" hidden>{children}</span>;
}

// 🌐 링크를 열 브라우저(v1.0.21 · ⚙ 설정 → 👤 계정) — 유튜브 연결·키 발급·충전·메일 등 앱이 여는 모든 바깥 링크가 따른다(main openLink · core/link-opener)
//   목록 = 시스템 기본 · 이 PC 에 깔린 Chrome·Edge·ego lite · 주소만 넘기기 · 프로필은 그 브라우저에 둘 이상 있을 때만 고른다
function LinkBrowserPick() {
  const [st, setSt] = useState(null);
  useEffect(() => { (async () => { try { setSt(await api.linkBrowserGet()); } catch (_) {} })(); }, []);
  if (!st) return null;
  const cur = st.setting || { browser: 'system', profile: '' };
  const ch = (st.choices || []).find((c) => c.id === cur.browser) || st.choices[0];
  const profs = (ch && ch.profiles) || [];
  const save = async (s) => { try { setSt(await api.linkBrowserSet(s)); } catch (_) {} };
  return (<div data-testid="link-browser">
    <div className="frow"><label>🌐 링크 브라우저</label>
      <select style={{ flex: 1 }} data-testid="link-browser-pick" value={cur.browser} onChange={(e) => save({ browser: e.target.value, profile: '' })}>
        {(st.choices || []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      {profs.length > 1 && (<select style={{ flex: 1 }} data-testid="link-browser-profile" value={cur.profile || ''} onChange={(e) => save({ browser: cur.browser, profile: e.target.value })}>
        <option value="">(마지막에 쓴 프로필)</option>
        {profs.map((p) => <option key={p.dir} value={p.dir}>{p.name}</option>)}
      </select>)}
      {cur.browser !== 'none' && <button className="ghost" style={{ flex: '0 0 auto' }} data-testid="link-browser-test" onClick={() => api.linkBrowserTest()}>시험으로 열기</button>}
    </div>
    <Hint>유튜브 채널 연결 · API 키 발급 · 충전 · 메일처럼 앱이 바깥 링크를 열 때 쓸 브라우저입니다. 채널마다 구글 계정이 다르면 <b>그 채널이 로그인된 프로필</b>을 고른 뒤 「🔄 다시 연결」을 누르세요. 「열지 않고 주소만 넘기기」는 주소를 클립보드에 복사합니다(붙여 넣어 여세요). 목록에는 이 PC 에 설치된 브라우저만 나옵니다.</Hint>
  </div>);
}

// 🔒 네이티브 alert/confirm 은 **창을 잠근다**(EnableWindow(false)) — 다른 창(Vrew·크롬) 뒤에 숨으면
//   앱이 클릭·키·ESC 를 전부 거부하는 "입력 잠김"이 된다(로이 2026-08-14 증상).
//   → 띄우기 직전에 창을 앞으로 끌어와 숨지 못하게 한다. main 은 별도 프로세스라 이 요청을 즉시 처리한다.
// 🩹 네이티브 alert·confirm 이 닫힌 뒤 창 초점을 다시 준다(v0.7.72 · 입력칸이 글자를 못 받던 Electron 버그) — 어느 곳에서 부르든(RemotionView 포함) 같이 걸리게 window 것을 감싼다
if (typeof window !== 'undefined' && !window.__dlgPatched) {
  window.__dlgPatched = true;
  for (const k of ['confirm', 'alert']) {
    const o = window[k].bind(window);
    window[k] = (...a) => { try { api.focusWindow(); } catch (_) {} const r = o(...a); setTimeout(() => { try { api.refocusWindow(); } catch (_) {} }, 0); return r; };
  }
  // 입력칸을 눌렀는데 창에 초점이 없으면(원인이 무엇이든) 한 번 되살린다 — 「안 되다가 다시 되기도」 하던 증상의 자가 복구
  document.addEventListener('mousedown', (ev) => {
    const t = ev.target; if (!t || !t.closest) return;
    const f = t.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]), textarea, [contenteditable="true"]');
    if (!f || f.disabled || f.readOnly) return;
    setTimeout(() => { try { if (!document.hasFocus()) api.refocusWindow(); if (document.activeElement !== f && document.contains(f)) f.focus(); } catch (_) {} }, 0);
  }, true);
}
function uiConfirm(msg) { return window.confirm(msg); }
function uiAlert(msg) { return window.alert(msg); }

function normOutTargetUi(v) { return v === 'whiteboard' || v === 'mp4' ? v : 'vrew'; }

// 🌏 보이스디자인 언어별 기본 문장(약 10초 — 끝 감쇠를 잘라내고도 참조음성으로 쓸 5초가 남게)
const VD_MAX_COUNT = 8;   // 🎨 한 번에 만들 후보 상한 — 하나에 수 초 · GPU 하나라 차례로 만든다
// 🎨 설명 도우미 — 한국어 이름 → 설명에 넣을 영어 낱말(보이스디자인 설명은 영어로 · 로이 2026-10-07)
const VD_CHIPS = [
  ['성별', [['남성', 'male'], ['여성', 'female']]],
  ['나이', [['청년', 'in his or her 20s'], ['30~40대', 'middle-aged'], ['60대 이상', 'elderly']]],
  ['음색', [['낮은', 'low-pitched'], ['중저음', 'mid-to-low pitched'], ['맑은', 'clear'], ['따뜻한', 'warm'], ['허스키', 'slightly husky'], ['부드러운', 'soft']]],
  ['감정', [['기쁜', 'cheerful and joyful'], ['웃음 섞인', 'with a gentle laugh in the voice'], ['화난', 'angry and stern'], ['슬픈', 'sad and sorrowful'], ['속삭이는', 'whispering softly'], ['놀란', 'surprised and excited'], ['떨리는', 'fearful, with a trembling voice']]],
  ['말투', [['차분한', 'calm'], ['느린 속도', 'speaking at a slow, steady pace'], ['또렷한 발음', 'clear articulation'], ['이야기꾼', 'storyteller'], ['다큐 내레이터', 'documentary narrator'], ['오디오북', 'audiobook narration'], ['다정한', 'gentle and kind'], ['신뢰감', 'trustworthy and authoritative']]],
];
// 🎨 한국어 미리듣기 문장 길이 3단 — 모두 쉼표(쉼)가 있다: 참조음성을 **쉼에서 끊어** 저장하려면 그 자리가 필요하다(「…습니다」 꼬리가 새 문장 앞에 붙는 사고 처방 · 2026-10-07)
const VD_SAMPLE_LEN = [
  ['짧게', '옛날 어느 마을에, 마음씨 고운 할머니가 살고 있었습니다.'],
  ['보통', '오래전 이 땅에 살았던 사람들의 이야기를, 차분한 목소리로 하나씩 풀어 보겠습니다.'],
  ['길게', '오래전 이 땅에 살았던 사람들의 이야기를, 차분한 목소리로 하나씩 풀어 보겠습니다. 때로는 웃음을, 때로는 눈물을 머금고, 먼 길을 걸어온 사람들의 마음을 따라가 보겠습니다.'],
];
// 🏷 저장할 때 붙이는 태그의 자동값 — 설명 칩(성별·나이)·언어·고른 칩의 한국어 이름에서(사람이 바꾸면 그 칸은 사람 값)
function vdTagAuto(instruct, lang, omni) {
  const low = String(instruct || '').toLowerCase(), parts = low.split(/\s*,\s*/);
  const isVi = lang === 'vi';
  const gender = isVi ? (omni.gender === 'female' ? 'female' : 'male') : (/\bfemale\b/.test(low) ? 'female' : (/\bmale\b/.test(low) ? 'male' : ''));
  const age = isVi ? ({ child: 'child', teenager: 'young', 'young adult': 'young', 'middle-aged': 'middle', elderly: 'old' }[omni.age] || '')
    : (/elderly/.test(low) ? 'old' : /middle-aged/.test(low) ? 'middle' : /20s/.test(low) ? 'young' : '');
  const kw = isVi ? [] : VD_CHIPS.filter(([g]) => g !== '성별' && g !== '나이').flatMap(([, items]) => items.filter(([, en]) => parts.includes(en.toLowerCase())).map(([ko]) => ko));
  return { gender, age, lang: lang === 'Japanese' ? 'ja' : (lang === 'vi' ? 'vi' : 'ko'), kw: kw.join(', ') };
}
const VD_SAMPLE_TEXT = {
  Korean: '오래전 이 땅에 살았던 사람들의 이야기를, 차분한 목소리로 하나씩 풀어 보겠습니다.',   // 로이 2026-10-07 — 예전 두 문장은 너무 길었다
  Japanese: 'ある村に、貧しいけれど心の優しい若者が住んでいました。彼は毎朝早く起きて、山へ薪を拾いに行きました。',   // 「昔々」로 시작하지 않는다 — Qwen3 ja 가 자주 잘못 읽고, 가나로 쓰면 받아쓰기 표기가 갈린다(2026-10-05 · core/ref-voice SAMPLE_TEXT 와 같아야 한다)
  vi: 'Ngày xửa ngày xưa, ở một ngôi làng nhỏ bên bờ sông, có một chàng trai nghèo nhưng rất tốt bụng. Mỗi sáng, anh dậy thật sớm và lên núi nhặt củi.',
};

// 헤더 버전 표시 — 0.5.103 → 5.10 (앞 「0.」 생략 · 소수 둘째 자리까지 · 로이 2026-10-01). 전체 버전은 마우스를 올리면.
const shortVer = (v) => { const m = /^0\.(\d+)\.(\d+)/.exec(String(v || '')); return m ? m[1] + '.' + String(m[2]).slice(0, 2) : String(v || ''); };
const PROG_AUTOCLOSE_MS = 3000;   // 🗂 진행 팝업 자동 닫기(끝난 뒤)
const PROG_END_PHASES = ['done', 'aborted', 'error'];
// 팝업 하나의 자동 닫기 — 그 팝업의 소식(prog)이 바뀔 때만 타이머를 다시 건다.
function useAutoCloseProg(prog, setProg) {
  useEffect(() => {
    if (!prog || !PROG_END_PHASES.includes(prog.phase)) return undefined;
    const t = setTimeout(() => setProg((cur) => (cur === prog ? null : cur)), PROG_AUTOCLOSE_MS);
    return () => clearTimeout(t);
  }, [prog, setProg]);
}

export default function App() {
  const [mode, setModeRaw] = useState('longform'); // 'longform'(주 사용) | 'book'(출판)
  // 🌐 화면이 보는 모드를 ref 로도 든다 — setMode 는 비동기라, 바로 뒤의 setDto 가 「지금 어느 모드인가」를 정확히 알아야 한다.
  const modeRef = useRef('longform');
  const setMode = useCallback((m) => { if (typeof m === 'string') modeRef.current = m; setModeRaw(m); }, []);
  const isLf = mode === 'longform';
  const isBk = mode === 'book';
  const isRx = mode === 'remotion';   // 🎬 리모션 — 음성(mp3)만 만드는 모드
  // 제작 파이프라인(대본 열기·①음성~④완성·자막 분할바)이 **없는** 모드.
  // 🔑 세 곳을 각각 `!isBk` 로 적으면 모드가 늘 때 반드시 한 곳을 빠뜨린다 → 플래그 하나로 묶는다.
  const noProduction = isBk || isRx;
  const [dto, setDtoRaw] = useState(null);
  // 🌐 출판 화면을 보는 중에 끝난 롱폼 작업의 응답(또는 그 반대)은 **버린다** — 다른 세계의 DTO 로 화면이 덮이면 출판 화면이 빈 화면이 된다.
  //   작업은 자기 세계에서 계속 돌고, 그 모드로 돌아오면 set-mode 가 최신 DTO 를 준다.
  const setDto = useCallback((d) => {
    if (d && typeof d === 'object' && typeof d !== 'function') {
      if ((d.kind === 'book') !== (modeRef.current === 'book')) return;
    }
    setDtoRaw(d);
  }, []);
  const [queue, setQueue] = useState(null); // 현재 모드 작업 큐(적재 대본 목록) — main 의 queueDTO
  const [presets, setPresets] = useState([]);
  // (채널 순서는 이제 편집창 「📋 채널」 탭에서 ▲▼ 로 바꾸고 **즉시 저장**한다 — 버퍼도 모달도 없다)
  const [styles, setStyles] = useState([]);

  // 헤더 컨트롤
  const [presetName, setPresetName] = useState('');
  // 🔊 지금 채널의 기본 영상 소리(채널 편집 ▸ 제작 도구) — ② 그룹 메뉴 「볼륨」의 「채널 기본값」
  const chanVsound = useMemo(() => VLook.normChanVsound(((presets || []).find((p) => p.name === presetName) || {}).videoSound), [presets, presetName]);
  const chanVsoundRef = useRef(null); chanVsoundRef.current = chanVsound;
  const vaMemoRef = useRef(new Map());   // 🔊 영상 경로 → 소리 트랙 있음(미리보기)   // ▶ 미리보기 재생(한 번 만든 비동기 흐름)이 지금 값을 읽게
  const preBookPresetRef = useRef('');   // 출판 탭에 들어오기 전 채널
  const [reloadTick, setReloadTick] = useState(0);   // 🔁 밖에서 바뀐 대본을 자동으로 다시 읽은 횟수
  const [styleId, setStyleId] = useState('chibi');
  const [imgEngine, setImgEngine] = useState(EM.IMG_DEFAULT); // 'kie:<모델>'(v0.9.66 · 기본 = AI 이미지 Qwen-Image 2.1 · v0.9.92) | 옛 'comfy[::경로]' | 옛 'flow' | 'gemini' (그 밖의 옛 값은 core/engine-migrate 가 바꾼다)
  const [videoEngine, setVideoEngine] = useState('none'); // 비디오 제작 도구 — 기본 「없음(이미지만)」
  const [vidFrom, setVidFrom] = useState(1);   // I2V 범위 시작 그룹
  const [vidTo, setVidTo] = useState(1);        // I2V 범위 끝 그룹 (롱폼 기본=도입부 끝)
  const [vidSel, setVidSel] = useState('intro');   // 🎬 영상 대상 방식(기본 = 도입부 전체 · odd/even/intro_odd… — 채널에 미리 등록, 1번 그룹 항상 포함)
  // 항목 복원(applySettings) 중엔 기본값 effect 들이 항목별 저장값을 덮어쓰지 않게 하는 가드.
  //   hasStoredRangeRef: 이 항목에 저장된 영상범위가 있으면 범위 기본값 계산을 건너뜀.
  //   restoringItemRef: 항목 복원 중이면 프리셋/모드 기본값(배속·스타일·AI고지) 덮어쓰기를 건너뜀.
  const hasStoredRangeRef = useRef(false);
  const restoringItemRef = useRef(false);
  const modeSwitchingRef = useRef(false);   // 모드 전환 중 — 헤더 값이 바뀌어도 활성 항목에 저장하지 않는다
  const [timings, setTimings] = useState({ tts: 0, image: 0, video: 0, make: 0 }); // 작업 소요시간(초)
  const [flowVideoModel, setFlowVideoModel] = useState('Veo 3.1 - Lite');
  const [flowCount, setFlowCount] = useState('1x');
  const [upscale, setUpscale] = useState(false);

  // 자막/음성 — 초기값은 롱폼 기준(주 사용 모드). 마운트 시 mode-profiles 로 재확정.
  const [capSize, setCapSize] = useState('100');
  const [capLook, setCapLook] = useState(CAP_LOOK_DEFAULT);   // 🎨 자막 모양(채널 capLong 에서 읽는다)
  const [capPos, setCapPos] = useState('-0.15');
  const [capFine, setCapFine] = useState(10);
  const [capAlign, setCapAlign] = useState('start');
  const [capYAlign, setCapYAlign] = useState('bottom'); // 세로 기준 (middle/bottom/top)
  const [capXOff, setCapXOff] = useState(0);            // 📐 가로 미세(Vrew xOffset — 1 = 화면 폭 절반, + = 오른쪽) · 채널 capLong.xOffset
  const [ttsSpeed, setTtsSpeed] = useState('1.15');
  const [cardPause, setCardPause] = useState(0);   // ⏸ 채널 「막간 쉼(초)」 — ② 클립 칸 📜 카드 표시에 ⏸ N초
  const [aiNotice, setAiNotice] = useState(false); // AI 고지 — 작업바 체크박스(기본 ON, 마운트 시 세팅)
  // 🔴 .vrew 출력 방식 — 'full'(전체) / 'audio'(음성만, 이미지 없이) / 'visual'(화면만, TTS 없이).
  //   'visual' 은 음성을 **Vrew 에서** 만들 때 쓴다 → 완성 후 「📥 Vrew 음성」으로 되가져온다.
  //   ⚠ 고르는 곳은 여기 하나뿐이다(채널 기본값을 두지 않는다 — 작업마다 달라지는 선택이라
  //     채널에 박으면 오히려 헷갈리고, 진입점이 둘이면 반드시 어긋난다).
  const [outMode, setOutMode] = useState('full');
  // ✏ 완성물 종류 — 'vrew'(Vrew 에서 마무리) | 'whiteboard'(손그림 MP4 · 4단계 2026-09-05). 헤더 「④ 완성」에서 고른다.
  // 🎬 'mp4' = .vrew 를 만든 뒤 Vrew 없이 유튜브 업로드용 MP4 로 굽는다(core/vrew-render.js).
  //   ⚠ 정규화는 반드시 이 함수 하나로 — 예전엔 4곳에 `=== 'whiteboard' ? 'whiteboard' : 'vrew'` 가 박혀 있어
  //     새 값을 고르면 저장·복원 때 조용히 .vrew 로 되돌아갔다(v0.3.50 「골라도 되돌아가던 것」과 같은 계열).
  const [outTarget, setOutTarget] = useState('vrew');
  const [wbCfg, setWbCfg] = useState(null);   // 화이트보드 렌더 설정(출력 긴변·동시 개수) — PC 별 파일
  // 📂 완성 후 열기 — 만든 .vrew·MP4 를 바로 열지(ON, 기본) · 열지 않을지(OFF — 자는 동안 돌릴 때 MP4 가 재생되지 않게, 로이 2026-09-26).
  //   단건 ⚡ 만들기와 큐 순차 제작이 **같은 체크 하나**를 쓴다. PC 별로 기억한다(pm.openAfterMake).
  const [openEachVrew, setOpenEachVrew] = useState(() => lsGet('pm.openAfterMake', '1') !== '0');
  const pickOpenAfterMake = (on) => { setOpenEachVrew(on); lsSet('pm.openAfterMake', on ? '1' : '0'); };
  // ⬆ 완성 후 업로드(v0.8.7) — 'auto' = 채널 설정(⚙ 채널편집 → 폴더 → 자동 업로드)대로 · 'on'/'off' = 이 PC 에서 고른 값이 채널 설정보다 이긴다(올릴 채널은 늘 채널의 업로드채널)
  const [uploadAfter, setUploadAfter] = useState(() => { const v = lsGet('pm.uploadAfterMake', ''); return v === '1' ? 'on' : v === '0' ? 'off' : 'auto'; });
  const pickUploadAfter = (on) => { setUploadAfter(on ? 'on' : 'off'); lsSet('pm.uploadAfterMake', on ? '1' : '0'); };
  const uploadArg = uploadAfter === 'auto' ? null : uploadAfter;
  const [modeProfiles, setModeProfiles] = useState(null); // mode-profiles.js (음성배속 등 모드 기본값 출처)
  // 롱폼 분할옵션(도입부/본론/짧은/긴) — 프리셋에서 초기화, capbar 패널에서 조절 시 재분할.
  const [splitOpts, setSplitOpts] = useState({ intro: 3, main: 10, short: 10, long: 20, mode: 'h3' });

  const [ftitle, setFtitle] = useState('');
  const [status, setStatus] = useState('');
  const [autoSavedAt, setAutoSavedAt] = useState(0); // 마지막 자동저장 시각(ms)
  const [appVersion, setAppVersion] = useState(''); // 앱 버전 (타이틀 표시)
  // 🔄 업데이트 — latest 가 있으면 새 버전 있음(헤더에 「⬆ 업데이트」). 시작 15초 뒤 · 30분마다 조용히 확인.
  const [upd, setUpd] = useState({ latest: '', busy: false });
  async function checkUpdate(quiet) {
    try {
      const r = await api.appUpdateCheck();
      setUpd((u) => ({ ...u, latest: r && r.state === 'newer' ? r.latest : '' }));
      if (!quiet && r) setStatus(r.state === 'newer' ? `⬆ ${r.message}` : (r.state === 'deps' ? '⚠ ' + r.message : r.message));
      return r;
    } catch (e) { if (!quiet) setStatus('업데이트 확인 실패: ' + e.message); return null; }
  }
  async function runUpdate() {
    if (upd.busy) return;
    setUpd((u) => ({ ...u, busy: true }));
    try {
      const r = await checkUpdate(false);
      if (!r || r.state !== 'newer') return;
      if (!uiConfirm(`새 버전 v${shortVer(r.latest)} 이(가) 있습니다 (지금 v${shortVer(r.current)}).\n\n지금 업데이트하고 앱을 다시 시작할까요?\n· 작업(만들기·음성·이미지·영상)이 진행 중이면 끝난 뒤에 눌러 주세요\n· 열어 둔 큐는 다시 켠 뒤 「♻ 지난 큐 다시 열기」로 이어집니다`)) return;
      setStatus('🔄 업데이트 받는 중… 끝나면 앱이 다시 시작됩니다');
      const a = await api.appUpdateApply();
      if (!a || !a.ok) { setStatus('⚠ ' + ((a && a.message) || '업데이트하지 못했습니다')); uiAlert((a && a.message) || '업데이트하지 못했습니다'); }
    } finally { setUpd((u) => ({ ...u, busy: false })); }
  }
  useEffect(() => {
    const t1 = setTimeout(() => checkUpdate(true), 15000);
    const t2 = setInterval(() => checkUpdate(true), 30 * 60 * 1000);
    return () => { clearTimeout(t1); clearInterval(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [comfyOpen, setComfyOpen] = useState(false);
  const [comfyCfg, setComfyCfg] = useState(null); // ComfyUI(z-image) 설정
  const [comfyView, setComfyView] = useState(null); // ⚙ ComfyUI 탭 보기(☁/🖥) — null = 이미지가 지금 쓰는 쪽(v0.9.38 · 보기만 · 저장 안 함)
  const [cvidOpen, setCvidOpen] = useState(false);
  const [cvidCfg, setCvidCfg] = useState(null); // ComfyUI 비디오(i2v LTX) 설정
  const [settingsOpen, setSettingsOpen] = useState(false); // 통합 설정 팝업(ComfyUI 이미지·비디오 · API키 · TTS서버)
  const [settingsMsg, setSettingsMsg] = useState('');      // 연결테스트 결과 — 로그창이 아니라 팝업 안에서 바로 보이게
  // 👑 로이(관리자) PC 인가(v0.9.27) — 로이 전용 안내(아도나이로이 대시보드 등)는 회원 화면에 보이지 않게 · 개발 실행·E2E 는 로이 PC
  const [owner, setOwner] = useState(true);
  // 🏠🛒 판별 기능(v1.0.26 · main core/edition) — 로이 전용 기능은 owner 가 아니라 이것으로 가른다 · 읽기 전엔 전부 열림(예전 owner 기본값 true 와 같다)
  const [features, setFeatures] = useState(null);
  const [edition, setEdition] = useState(null);   // 🏠🛒 'studio' = 로이판(헤더 「프라이밍 롱폼」 + 작은 줄 「v…」 · v1.0.75 Studio 꼬리 없앰) · 'member' = 판매판(「프라이밍 롱폼」 · v1.0.74 전 Priming)
  const feat = (id) => (features ? !!features[id] : true);
  useEffect(() => { (async () => { try { const s = await api.licenseState(); setOwner(!s || !s.enforced || !!s.owner); setFeatures(s && s.features ? s.features : null); setEdition(s && s.edition ? s.edition : null); setPoints(s && s.points ? s.points : null); setLicKind(s ? { enforced: !!s.enforced, admin: !!s.admin, kie: s.kie == null ? null : s.kie, kieNoKey: !!s.kieNoKey } : null); } catch (_) {} })(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  // 🪙 회원 포인트(지급 · 남음) — 5분마다 다시 읽는다(v0.9.72). 서버가 값을 안 주는 회원(원장이 비어 있음)·서버가 아직 준비 전이어도
  //   설치본(회원 확인을 켠 앱)에서는 칸이 보인다(v0.9.78 — 「포인트 0」) · 개발 실행·E2E(확인 끔)는 숨김
  const [points, setPoints] = useState(null);
  const [licKind, setLicKind] = useState(null);   // { enforced, admin } — 포인트 칸을 보일지 · 문구 판단용
  // v0.9.80 — 관리자가 포인트를 줘도 앱을 껐다 켜야 보이던 것: 1분마다(창이 보일 때만) · 창을 다시 누를 때 · 포인트 칸을 누를 때 바로 다시 읽는다
  const chargeRef = useRef(false);   // 충전 페이지를 연 뒤 앱으로 돌아오면 바로 다시 읽기
  const openCharge = async () => { chargeRef.current = true; refreshPoints(false, true); try { await api.openChargePage(); } catch (_) {} };
  const refreshPoints = async (quiet, force) => { try { const s = await api.licenseRecheck({ ...(quiet ? { quiet: true } : {}), ...(force ? { force: true } : {}) }); setPoints(s && s.points ? s.points : null); setLicKind(s ? { enforced: !!s.enforced, admin: !!s.admin, kie: s.kie == null ? null : s.kie, kieNoKey: !!s.kieNoKey } : null); } catch (_) {} };
  useEffect(() => {
    let last = 0;
    const tick = () => { if (document.visibilityState !== 'visible') return; last = Date.now(); refreshPoints(true); };
    const t = setInterval(tick, 60 * 1000);
    const onFocus = () => {
      if (chargeRef.current) {   // 충전 페이지를 열었다가 돌아온 때 — 15초 제한·1분 기억을 건너뛰고 바로, 그리고 반영이 늦을 수 있어 두 번 더(8초·25초 뒤)
        chargeRef.current = false; last = Date.now();
        refreshPoints(false, true); setTimeout(() => refreshPoints(true, true), 8000); setTimeout(() => refreshPoints(true, true), 25000);
        return;
      }
      if (Date.now() - last > 15000) tick();   // 15초 안에 또 부르지 않는다
    };
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);
  // 💳 크레딧 칸(v0.9.93 · 로이 2026-10-21 「포인트 → kie크레딧 · 실제로 쓸 수 있는 크레딧을」 · 옛 「포인트」 이름 폐기 · 1크레딧 = kie 1크레딧)
  //   관리자 = 우리 kie 계정 잔액(이 PC 의 kie 키로 main 이 직접 조회) 「🧩 kie크레딧 남은 N」 — 관리자 화면에만 서비스 이름(로이 확정)
  //   회원 = 서버가 준 자기 크레딧 「🪙 크레딧 남은 N / 지급 M」 — ⛔ 회원 화면에 kie 이름을 넣지 않는다
  const pointsEl = (points || (licKind && licKind.enforced)) ? (() => {
    const f = (v) => (v == null ? '-' : Number(v).toLocaleString());
    const box = (bg, fg) => ({ padding: '3px 9px', borderRadius: 6, background: bg, color: fg, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', alignSelf: 'center', cursor: 'pointer' });
    if (licKind && licKind.admin) {
      if (licKind.kie == null) return <span className="pts" data-testid="member-points" data-admin="1" data-empty="1" onClick={openCharge}
        title={(licKind.kieNoKey ? '이 PC 에 kie 키가 없어 잔액을 볼 수 없습니다 — ⚙ 설정 → 🔑 API 키에 같은 키를 넣으면 다른 관리자 PC 와 같은 잔액을 보고 함께 씁니다.' : 'kie 잔액을 불러오지 못했습니다.') + '\n(누르면 충전 페이지가 열리고, 돌아오면 자동으로 다시 읽습니다)'}
        style={box('#eef0f4', '#5a6270')}>🧩 kie크레딧 <b>{licKind.kieNoKey ? '키 없음' : '-'}</b></span>;
      const low = licKind.kie < 100;
      return <span className="pts" data-testid="member-points" data-admin="1" onClick={openCharge}
        title={`우리 kie 계정에 남은 크레딧 ${f(licKind.kie)} — 같은 키를 넣은 관리자 PC 끼리 함께 씁니다${low ? '\n⚠ 거의 다 썼습니다 — kie 에서 충전하세요' : ''}\n(누르면 충전 페이지가 열리고, 돌아오면 자동으로 다시 읽습니다)`}
        style={low ? box('#fde8e8', '#a3352b') : box('#fff6dc', '#7a5a00')}>🧩 kie크레딧 남은 <b>{f(licKind.kie)}</b></span>;
    }
    if (!points) {   // 서버가 크레딧 값을 주지 않음 = 0(아직 지급받지 않음)
      return <span className="pts" data-testid="member-points" data-empty="1" onClick={openCharge}
        title={'아직 지급받은 크레딧이 없습니다.\n🖥 내 PC(로컬)와 내 API 키로 만드는 것은 크레딧 없이 쓸 수 있습니다.\n(누르면 충전 페이지가 열리고, 돌아오면 자동으로 다시 읽습니다)'}
        style={box('#fff6dc', '#7a5a00')}>🪙 크레딧 남은 <b>0</b> / 지급 0</span>;
    }
    const low = points.granted > 0 && points.remaining != null && points.remaining / points.granted <= 0.1;
    return <span className="pts" data-testid="member-points" onClick={openCharge} title={`내 크레딧 — 지급받은 크레딧 ${f(points.granted)} 중 남은 크레딧 ${f(points.remaining)}${low ? '\n⚠ 거의 다 썼습니다' : ''}\n(누르면 충전 페이지가 열리고, 돌아오면 자동으로 다시 읽습니다)`}
      style={low ? box('#fde8e8', '#a3352b') : box('#fff6dc', '#7a5a00')}>
      🪙 크레딧 남은 <b>{f(points.remaining)}</b> / 지급 {f(points.granted)}</span>;
  })() : null;
  // 🏠 홈 탭 맨 오른쪽 「잔여포인트 / N」 — 관리자 = 우리 kie 계정 잔액 · 회원 = 서버가 준 남은 크레딧(없으면 0). 누르면 충전 페이지
  const homePtsEl = (points || (licKind && licKind.enforced)) ? (() => {
    const admin = !!(licKind && licKind.admin);
    const v = admin ? licKind.kie : (points ? points.remaining : 0);
    return <span className="hgroup home-pts" data-testid="home-points" style={{ marginLeft: 'auto', alignSelf: 'center', cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: 700 }} onClick={openCharge}
      title="내가 쓸 수 있는 포인트(크레딧) — 누르면 충전 페이지가 열리고, 돌아오면 자동으로 다시 읽습니다">잔여포인트 / {v == null ? '-' : Number(v).toLocaleString()}</span>;
  })() : null;
  const [appFolders, setAppFolders] = useState({ reader: '', download: '', def: '' });   // 📁 모든 채널 공통 폴더(⚙ 설정 → 📁 폴더)
  const [settingsTab, setSettingsTab] = useState('keys');   // SETTINGS_TABS 의 id — 'keys' | 'server'(판매자) | 'yt' | 'folders' | 'account' (v0.9.92 · 옛 comfy·flow 는 SETTINGS_TAB_ALIAS)
  const [findRes, setFindRes] = useState({ active: 0, total: 0 });
  const findTimerRef = useRef(null);                     // 검색 디바운스 타이머
  // 🔴 큐 순회용 중단 플래그 — main 의 S.abort 는 렌더러가 볼 수 없어서, 큐 루프가 중단을 모른 채
  //    다음 대본을 계속 시작했다(실측 2026-08-21: 0826 중단 → 0827·0828 이 이어서 시작됨).
  //    state 가 아니라 ref 인 이유: setState 는 비동기라 실행 중인 루프에 즉시 보이지 않는다.
  const queueAbortRef = useRef(false);
  // ⏸ 「이번 편까지만」(로이 2026-10-01) — ■ 중단과 달리 지금 만드는 대본은 끝까지 마치고 다음 대본부터 시작하지 않는다.
  //   main 의 run-batch 는 자기 플래그(_stopAfterItem)로, 이 파일의 큐 루프(runStageQueue)는 ref 로 본다.
  //   queueBusy = 여러 대본을 순서대로 도는 중(버튼은 이때만 보인다 — 평소엔 헤더 폭을 쓰지 않는다).
  const queueStopAfterRef = useRef(false);
  const [queueBusy, setQueueBusy] = useState(false);
  const [stopAfter, setStopAfter] = useState(false);
  // 📥 받은 편지함 = 1.0 자동 넘김(v1.0.57) — main 이 받은 편을 큐에 넣고 큐가 놀면 바로 만든다(켜는 스위치 없음). 화면은 「⏸ 자동 제작 멈춤」 단추 하나와 상태 표시만.
  //   inboxSt = { on, paused, hold, running, waiting, pending, lastReject } · 판매판은 null(단추 없음)
  const [inboxSt, setInboxSt] = useState(null);
  const inboxEvtRef = useRef(null);
  const [logText, setLogText] = useState('');

  // 모달/플레이어 상태
  const [chOpen, setChOpen] = useState(false);
  const [chTab, setChTab] = useState('basic'); // 채널편집 탭 (list·basic(기본·음성)·caption·tools·folder)
  // 채널 설정이 저장될 때마다 +1 — 채널 값을 읽어 쓰는 화면이 이걸 보고 다시 읽는다.
  const [presetRev, setPresetRev] = useState(0);
  const [ch, setCh] = useState(null);          // 편집 중 프리셋 폼
  // (새 채널 이름 칸도 「📋 채널」 탭 안에 있다)
  const [newChanName, setNewChanName] = useState('');
  const [chStyles, setChStyles] = useState([]);
  const [chRefList, setChRefList] = useState([]); // 참조음성 파일 목록
  const [tsOpen, setTsOpen] = useState(false);   // ⏱ 유튜브 타임스탬프(챕터) 모달
  // 🔗 URL 다운로드 → STT
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlBusy, setUrlBusy] = useState(false);
  const [subtitleCopyMessage, setSubtitleCopyMessage] = useState('');
  const [embedMsg, setEmbedMsg] = useState('');           // 🔎 글 속 영상 찾기 결과(v1.0.71)
  const [embedBusy, setEmbedBusy] = useState(false);
  const [urlProg, setUrlProg] = useState(null);
  const [mp3Prog, setMp3Prog] = useState(null);   // 📊 🎵 mp3 추출 진행(v0.9.31)
  const [sttProg, setSttProg] = useState(null);   // 📊 🎧 STT(파일 전사) 진행 패널(main 의 stt-progress)
  const [readerOpen, setReaderOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);   // 📘 대본 작성 기준(docs/대본-작성-가이드.md · v0.8.9)   // 📄 대본 읽기(점검·수정 · A4 PDF)
  const [ytProg, setYtProg] = useState(null);     // ⬆ 유튜브 업로드 진행 패널(main 의 yt-progress)
  const [ytSt, setYtSt] = useState(null);         // ⬆ 유튜브 연결 상태 {hasClient, projectId, channels[]}
  const [makeProg, setMakeProg] = useState(null); // 📊 롱폼 ⚡ 만들기 진행 팝업(main 의 make-progress)
  // 📍 제작 화면 따라가기(v0.9.43 · 로이 2026-10-16) — 만드는 대본으로 화면을 옮기고 ①·② 를 core/follow-target 기준으로.
  //   사람이 제작 중 다른 대본을 고르면 이 제작이 끝날 때까지 멈춘다(followOff · 진행 팝업 「📍 제작 화면으로」로 다시) · 칸을 만지면 15초 쉰다.
  const followRef = useRef({ state: null, lastMove: 0, lastUser: 0, lastSel: null, nowEl: null });
  const [followOff, setFollowOff] = useState(false);
  // ⏳ ⚡ 를 눌렀지만 아직 줄을 서는 대본(v0.9.58) — 이때 사람이 다른 대본을 고르면 그 선택도 「사람이 고름」으로 친다
  //   (안 그러면 제작이 시작되는 순간 화면이 만드는 대본으로 끌려가, 보던 대본에 하던 편집이 만드는 대본에 들어간다 · test:makeview)
  const pendingMakeRef = useRef(null);
  const [workGrp, setWorkGrp] = useState(null);   // 🧩 그룹 칸 「⚙ 작업 중」 그룹 번호(제작 따라가기)
  const [stageRun, setStageRun] = useState(null); // 📋 단계 버튼(runStageQueue)이 지금 만드는 대본·단계 {id, phase} — 작업 순서 줄 표시(v0.9.42)
  const [mp4Prog, setMp4Prog] = useState(null);
  // 🗂 진행 팝업(만들기·MP4·업로드)은 끝나면 3초 뒤 저절로 닫는다(로이 2026-10-02 — 겹친 팝업이 목록을 가렸다).
  //   ✗ 실패도 닫는다(이유는 로그창에 남는다) · 닫기 직전 새 작업 소식이 왔으면(객체가 바뀜) 닫지 않는다.
  //   🔴 **팝업마다 따로 센다**(v0.6.49) — 셋을 한 효과에 묶었더니 만들기 팝업이 1초마다 갱신될 때마다
  //     끝난 MP4·업로드 팝업의 타이머까지 지워져 큐가 도는 동안 영영 안 닫혔다(로이 2026-10-03). `test:progclose`.
  useAutoCloseProg(makeProg, setMakeProg);
  useAutoCloseProg(mp4Prog, setMp4Prog);
  useAutoCloseProg(sttProg, setSttProg);
  useAutoCloseProg(ytProg, setYtProg);   // 📊 🎬 유튜브 MP4 굽기 진행 패널(main 의 mp4-progress)   // 📊 URL 받아 전사 진행 패널(main 의 urldl-progress)
  // 🔑 유튜브 로그인(v1.0.23 · 관리자 전용) — 쿠키 값은 안 받고 상태만(main `yt-login-status`)
  const [ytLogin, setYtLogin] = useState(null);
  const [ytLoginMsg, setYtLoginMsg] = useState('');
  const refreshYtLogin = useCallback(async () => { try { setYtLogin(await api.ytLoginStatus()); } catch (_) { setYtLogin(null); } }, []);
  useEffect(() => { refreshYtLogin(); let off; try { off = api.onYtLoginChanged && api.onYtLoginChanged(refreshYtLogin); } catch (_) {} return () => { try { off && off(); } catch (_) {} }; }, [refreshYtLogin]);
  async function ytLoginOpen() {
    setYtLoginMsg('크롬(없으면 엣지) 새 창이 열립니다 — 전용 구글 계정으로 로그인하세요');
    try { const r = await api.ytLoginOpen(); setYtLoginMsg(r && r.ok ? '✓ 로그인이 저장됐습니다' : (r && r.canceled ? '' : '로그인 실패 — ' + ((r && r.error) || '알 수 없음'))); }
    catch (e) { setYtLoginMsg('로그인 실패 — ' + e.message); }
    refreshYtLogin();
  }
  async function ytLoginClear() { try { await api.ytLoginClear(); setYtLoginMsg('로그인을 해제했습니다'); } catch (_) {} refreshYtLogin(); }
  const [urlMode, setUrlMode] = useState('audio');       // 기본은 mp3(로이 확정) — 영상은 크고 STT 엔 불필요
  const [urlAudioFormat, setUrlAudioFormat] = useState('mp3');
  const [urlQuality, setUrlQuality] = useState('best');
  const [urlSaveSubs, setUrlSaveSubs] = useState(false);
  const [urlSubtitleFormat, setUrlSubtitleFormat] = useState('srt');
  const [urlSubtitleLanguage, setUrlSubtitleLanguage] = useState('original');
  const [urlSubtitleTrack, setUrlSubtitleTrack] = useState('any');
  const [urlPlaylistAll, setUrlPlaylistAll] = useState(false);
  const [urlForceStt, setUrlForceStt] = useState(false); // 켜면 자막이 있어도 Whisper 로 전사
  const [urlStt, setUrlStt] = useState(true);            // 📥 링크로 받은 뒤 STT 전사(끄면 받기만 · v0.9.17)
  const [dlTab, setDlTab] = useState('link');            // 📥 다운로드 · STT 창 탭: 'link' | 'file'(옛 리본 🎧 STT·🎵 mp3)
  const [fileMp3, setFileMp3] = useState(false);         // 📂 내 파일 → mp3 추출
  const [fileStt, setFileStt] = useState(true);          // 📂 내 파일 → STT 전사
  const [urlChannelAll, setUrlChannelAll] = useState(false); // 채널 /videos 전체를 기존 단일영상 경로로 순회
  const urlTextRef = useRef(null);                       // 비제어 — 글자마다 재렌더하지 않는다(v0.3.9)
  const urlRefererRef = useRef(null);                    // 🌐 「영상이 있던 페이지」(카페 안 비메오 등 · v1.0.70) — 비제어
  const [tsData, setTsData] = useState(null);    // { text, total, warns } — 열 때 계산
  const tsRef = useRef(null);                    // 편집 가능한 textarea (복사는 여기서 읽는다)
  const [impOpen, setImpOpen] = useState(false);
  const [impText, setImpText] = useState('');
  const [impBusy, setImpBusy] = useState(false);
  const [preview, setPreview] = useState(null); // { kind, src }
  // ⏳ 그림·영상 불러오기 진행 — 작업했던 대본을 열면 썸네일이 한동안 검게 비어 있다(구글드라이브에서 받아 오는 중).
  //   화면의 그림·영상 칸이 **실제로 다 그려질 때까지** 가운데 창으로 보여 준다(0.4초 안에 끝나면 띄우지 않는다).
  const [mediaLoad, setMediaLoad] = useState(null);   // { done, total, img, imgT, vid, vidT, sec }
  const [backupDlg, setBackupDlg] = useState(false);   // 🕘 백업에서 되살리기 창(Lab)
  const [crashed, setCrashed] = useState(false);       // 🩹 지난번 비정상 종료 — 시작 화면 안내만(빈 화면 시작은 그대로)
  const [lastQ, setLastQ] = useState(null);   // ♻ 지난 큐 { count, first } — 큐가 비었을 때만 버튼으로 보인다
  const mediaLoadKeyRef = useRef('');
  const mediaLoadHiddenRef = useRef(false);   // 「숨기기」 — 이 대본이 다 뜰 때까지 다시 띄우지 않는다(세기·로그는 계속)
  const [playerOpen, setPlayerOpen] = useState(false);
  const [playKey, setPlayKey] = useState(null);   // ▶ → ■ — 지금 재생 중인 미리보기(shorts:N · group:N:G · from:N:G · all)
  const playingRef = useRef(false);               // 재생 중(삽입 영상 소리를 켠다)
  // 🔑 재생 번호표 — 멈춘 뒤 새로 재생하면 옛 재생의 타이머가 깨어나 「끝났다」며 새 재생을 닫아 버렸다(v0.5.58).
  //   각 재생은 자기 번호를 들고, 번호가 바뀌었으면(= 멈췄거나 새 재생) 조용히 빠진다.
  const playGenRef = useRef(0);
  const stale = (g) => playAbortRef.current || playGenRef.current !== g;
  const [scriptEditOpen, setScriptEditOpen] = useState(false);
  const impRef = useRef(null);          // 붙여넣기 textarea (비제어)
  const scriptEditRef = useRef(null);   // 대본수정 textarea (비제어 — 재렌더 방지)
  // ✏ 문장 인라인 편집 — 한 번에 한 문장만 열린다. 값은 ref 로만 읽는다(타이핑마다 재렌더 금지).
  const sentEditRef = useRef(null);
  const [sentEdit, setSentEdit] = useState(null);   // { shortsNum, groupNum, sentIdx, count, text }
  // 🎨 자막 서식(2026-09-25) — 채널 편집의 서식 창 · 목록에서 고른 자막 줄/글자 · 열린 옆 패널
  const [capDlg, setCapDlg] = useState(null);       // { key: 'capLong', panel: 'fmt'|'anim' }
  const [aiFmtDlg, setAiFmtDlg] = useState(false);  // 🏷 채널 편집의 AI 고지 서식 창(글꼴·크기·색·테두리·배경 — 자막 서식 창과 같은 패널)
  const [capSel, setCapSel] = useState(null);       // { shortsNum, mode: 'lines'|'chars', items: [{ groupNum, sentIdx, from, to, n }] }
  const [capPanel, setCapPanel] = useState(null);   // 'fmt' | 'anim'
  // 🎤 마이크 녹음 창(v1.0.51) — { sn, groupNum, sentIdx, num, text, own, st:'idle'|'rec'|'done'|'busy', secs, url, err, note }
  const [recPanel, setRecPanel] = useState(null);
  const recRef = useRef({ mr: null, chunks: [], stream: null, timer: null, blob: null, ac: null, raf: 0 });
  const recLevelRef = useRef(null);   // 소리 크기 막대(DOM 을 직접 고친다 — 매 프레임 다시 그리지 않게)
  // 📱 핸드폰에서 받기 창(v1.0.53) — { sn, urls:[{ip,kind,url}], qr(svg), target:{groupNum,sentIdx,num,text,own}|null, auto, got:[], err, busy }
  const [phonePanel, setPhonePanel] = useState(null);
  // 🧭 Vrew 식 작업 화면(v0.5.42) — 메뉴(리본) · 보기(클립/카드) · ① 칸 폭 · 커서(자막 줄)
  // 메뉴는 켤 때마다 「대본·음성」부터(Vrew 도 홈부터) — 기억해 두면 다음 실행이 엉뚱한 메뉴로 열려 「열기」가 안 보인다
  const [menu, setMenu] = useState('home');
  const [makeSub, setMakeSub] = useState('image');
  const [acctPage, setAcctPage] = useState(false);   // 👤 계정·크레딧 화면(메뉴 줄 5단계) — 열려 있으면 본문(#body)을 숨기고 이 화면을 보인다
  const [bkState, setBkState] = useState(null);   // 출판 모드: { tab, badge } — BookView 가 알린다(메뉴 줄 4단계)
  const [rxState, setRxState] = useState(null);   // 리모션 모드: { tab, nRows, nImg }
  useEffect(() => { const f = (e) => setBkState(e.detail || null); const g = (e) => setRxState(e.detail || null); window.addEventListener('bk-state', f); window.addEventListener('rx-state', g); return () => { window.removeEventListener('bk-state', f); window.removeEventListener('rx-state', g); }; }, []);   // 제작 탭 안: 이미지 | 비디오
  // 옛 메뉴 이름(script·image·video·finish)도 받는다 — 메뉴 따라가기·시험·옛 코드가 부른다
  const pickMenu = (id) => { setAcctPage(false); const to = MENU_ALIAS[id] || id; if (id === 'image' || id === 'video') setMakeSub(id); if (MENUS.some((x) => x[0] === to)) setMenu(to); };
  const [view, setView] = useState(() => (lsGet('pm.view', 'clips') === 'cards' ? 'cards' : 'clips'));
  const pickView = (v) => { setView(v); lsSet('pm.view', v); };
  // 🧩 클립 보기의 개요/상세(Vrew 오른쪽 위 토글) — 상세 = 클립마다 화자·시각 머리줄 + 어절 칩 + 자막 줄
  const [clipDetail, setClipDetail] = useState(() => lsGet('pm.clipDetail', '1') !== '0');
  const pickClipDetail = (on) => { setClipDetail(on); lsSet('pm.clipDetail', on ? '1' : '0'); };
  // ① 칸 폭 = **비율**(기본 40% — Vrew 와 비슷). 🔴 px 로 두면 창이 처음 뜰 때의 너비로 계산돼, 창을 줄인 뒤 ① 이 화면을 다 먹었다(실측).
  const [pane1W, setPane1W] = useState(() => { const r = Number(lsGet('pm.pane1R.v2', 0.4)); return r >= 0.2 && r <= 0.7 ? r : 0.4; });
  const [paneAuto, setPaneAuto] = useState(true);

  const [cursor, setCursor] = useState(null);       // { shortsNum, n } — ② 에서 지금 가리키는 자막 줄
  const lastVisRef = useRef(null);                   // ① 에 지금 깔린 그림/영상(같으면 다시 깔지 않는다 — 영상이 처음부터 다시 돈다)
  const stopLineRef = useRef(null);                 // 미리보기 재생 — 지금 도는 자막 효과 멈춤
  // 🎨 옆 패널은 고정 헤더(topsticky) 바로 아래에서 시작해야 툴바를 가리지 않는다 — 헤더 높이는 창 폭·툴바 유무로 바뀌므로 재서 넘긴다
  useEffect(() => {
    const el = document.querySelector('.topsticky');
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const put = () => document.documentElement.style.setProperty('--tophead', Math.round(el.getBoundingClientRect().height) + 'px');
    const ro = new ResizeObserver(put); ro.observe(el); put();
    return () => ro.disconnect();
  }, []);
  const [sentBusy, setSentBusy] = useState(false);
  // 🔑 이 편집 세션이 이미 끝났는가(키로 저장/나누기/합치기/취소했는가).
  //   저장 버튼이 없어 **칸을 벗어나면 저장**하는데, 키로 처리한 뒤 편집칸이 사라질 때도 blur 가 뜬다
  //   → 이 표시가 없으면 같은 편집이 두 번 전송된다.
  const sentDoneRef = useRef(false);
  const findTextRef = useRef('');        // 검색어 (비제어)
  const findComposingRef = useRef(false);                 // 검색창 한글 조합 중
  const findSkipRef = useRef(false);                      // 검색창 자신을 건너뛰는 중(한 번만)
  const findTypingRef = useRef(false);                    // 마지막 검색이 타이핑으로 시작됐나 → 결과 뒤 입력창 포커스 복구
  const findSessionRef = useRef('');                      // 지금 열려 있는 검색 세션의 문자열(Electron findNext 판정용)
  const [scriptText, setScriptText] = useState('');
  const [styleEditOpen, setStyleEditOpen] = useState(false); // 이미지 스타일 편집 모달
  const [todayPick, setTodayPick] = useState(null);           // 📅 오늘 작업할 대본 고르기 창 {loading} | {today, items, empty, sel}
  const [stylePick, setStylePick] = useState(null);          // 📜 대본스타일인데 대본에 🎨 줄이 없을 때 만들기 전에 묻는 팝업 {resolve}
  const [styleSync, setStyleSync] = useState('');            // ☁ 공용 스타일 동기화 상태/경고
  const [newStyle, setNewStyle] = useState({ name: '', prompt: '' }); // 새 스타일 입력 버퍼
  const [dictOpen, setDictOpen] = useState(false);   // 발음사전 모달
  // 🎨 보이스디자인(Qwen3-TTS) 모달
  const [vdOpen, setVdOpen] = useState(false);
  const [vdInTab, setVdInTab] = useState(false);   // 🎨 보이스디자인이 🔊 음성 설정 창의 탭 안에 떠 있음(v0.7.22)
  const [vdInstruct, setVdInstruct] = useState('');
  // 기본 문장 = VD_SAMPLE_TEXT.Korean(한 문장 · 약 6초 — 로이 2026-10-07 「너무 길다」). 끝 감쇠를 잘라도 참조음성 5초 남짓이 남는다.
  const [vdText, setVdText] = useState(VD_SAMPLE_TEXT.Korean);
  const [vdCount, setVdCount] = useState(() => { try { return localStorage.getItem('pm.vdCount') || '3'; } catch { return '3'; } });   // 🎨 한 번에 만들 후보 수
  const [vdCands, setVdCands] = useState([]);          // 🎨 만든 후보 [{tempPath,url,dur,s,e,text,instruct,asrMatch,n}]
  const vdCandsRef = useRef([]);                        // 생성 루프가 최신 목록을 읽게(클로저에 갇힌 state 금지)
  const vdSeqRef = useRef(0);                           // 후보 번호(후보 1, 2, …)
  const vdStopRef = useRef(false);                      // ⏹ 그만 — 지금 만드는 것까지만
  const [vdCur, setVdCur] = useState('');               // 지금 고른 후보(tempPath) — 저장 대상
  const [vdRecent, setVdRecent] = useState(() => { try { const v = JSON.parse(localStorage.getItem('pm.vdRecent') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } });
  const [vdStatus, setVdStatus] = useState('');
  // 🌏 보이스디자인 언어(2026-09-26) — Korean·Japanese = 보이스디자인(Qwen3) · vi = OmniVoice 목소리 설명(Qwen3 은 베트남어 미지원).
  //   베트남어 목소리 설명은 정해진 낱말만 받으므로 고르기 칸 셋(성별·나이·음높이)으로 만든다.
  const [vdLang, setVdLang] = useState('Korean');
  const [vdOmni, setVdOmni] = useState({ gender: 'male', age: 'middle-aged', pitch: 'low pitch' });
  const [vdBusy, setVdBusy] = useState(false);
  // 보이스디자인(Qwen) 서버 준비 중 — 「생성 중」(vdBusy)과 따로 둔다. 베트남어는 OmniVoice 로 만들어 준비를 기다리지 않는다.
  const [vdPreparing, setVdPreparing] = useState(false);
  const [vdReady, setVdReady] = useState(false);         // 디자인 서버 준비 완료 여부 — 준비 전엔 '목소리 생성' 잠금
  const [vdRev, setVdRev] = useState(0);                 // 보이스디자인 창을 닫을 때마다 +1 — 🔊 음성 설정이 새 참조음성을 목록에 다시 읽는다
  const [vdSrv, setVdSrv] = useState('');                // 보이스디자인 서버 주소(빈값=이 PC 로컬 실행)
  const [vdWavUrl, setVdWavUrl] = useState('');
  const [vdGenerated, setVdGenerated] = useState(false);
  const [vdFilename, setVdFilename] = useState('');
  const [vdTags, setVdTags] = useState({});   // 🏷 저장할 때 붙일 태그 — 빈 칸(undefined) = 자동값(vdTagAuto)
  // ✂ 슬라이스 — 보이스디자인 음성은 **끝이 서서히 작아진다**(모델 특성). 그 구간이 참조음성에 들어가면
  //   합성한 문장 끝이 계속 끊기는 느낌이 난다 → 길게 만들고 쓸 구간만 잘라 저장한다(로이 2026-08-14).
  const [vdDur, setVdDur] = useState(0);              // 생성된 원본 길이(초)
  const [vdSel, setVdSel] = useState({ s: 0, e: 0 }); // 저장할 구간(초)
  const [vdPeaks, setVdPeaks] = useState(null);       // 파형 그리기용 [{min,max}...]
  const [vdRefText, setVdRefText] = useState('');     // 잘라낸 구간에 실제로 들리는 말 = 저장될 참조텍스트
  const vdCanvasRef = useRef(null);
  const vdAudioRef = useRef(null);
  const [dictRows, setDictRows] = useState([]);       // [{source, pron, enabled}]
  const [dictFilter, setDictFilter] = useState('');
  const [dictNew, setDictNew] = useState({ source: '', pron: '' });   // 📖 「새 단어 추가」 칸(늘 보이는 입력 영역) — ＋ 추가를 누르면 등록된 목록 맨 위로
  // 🔊 음성 엔진 팝업 — null = 닫힘 · true = 열림(내용·상태는 TtsEngineDialog 가 갖는다)
  const [ttsEng, setTtsEng] = useState(null);
  const [ttsEngActive, setTtsEngActive] = useState({ id: 'omnivoice', label: 'OmniVoice' }); // 헤더 버튼 표시
  const [promptView, setPromptView] = useState(null);   // 그룹 프롬프트 보기 { label, image, video, motion }
  const [finalPrompt, setFinalPrompt] = useState(null); // 실제 전송되는 최종 프롬프트(스타일·네거티브 포함) — main 이 계산
  const [upCfg, setUpCfg] = useState(null);              // 영상 업스케일 방식 { mode, slowLimitSec }
  const [giCfg, setGiCfg] = useState(null);              // Nano Banana 2 Lite (Gemini 이미지 API) 설정
  const [giKey, setGiKey] = useState('');                // 🍌 나노바나나(이미지) 전용 Gemini 키 — secret-store 'gemini-image'(TTS 'gemini' 와 따로 · v0.9.32)
  // 🔊 TTS API 키(⚙ 설정 → 🔑 API 키 · v0.6.78 — 키는 여기 한 곳에서) — info = {엔진: {has, tail}} · 입력값은 저장 뒤 비운다(원문을 들고 있지 않는다)
  const [ttsKeys, setTtsKeys] = useState({ info: {}, draft: {}, region: 'eastus', msg: '' });
  // 🔑 API 키 검증 결과 — { [id]: { busy, level: ok|warn|bad, message } } (읽기 전용·무료 호출 · 방금 붙여넣은 키 우선, 없으면 저장된 키)
  const [keyChk, setKeyChk] = useState({});
  // 🔎 무료 스톡(v0.7.67) — 대화상자 대상 { shortsNum, groupNum, intro } · ⚙ 설정의 키 상태 { info: {pexels:{has,tail}}, draft: {} }
  const [stockDlg, setStockDlg] = useState(null);
  const [stockKeys, setStockKeys] = useState({ info: {}, draft: {}, msg: '' });
  async function loadStockKeys() { try { const r = await api.stockKeysGet(); if (r) setStockKeys((x) => ({ ...x, info: r })); } catch {} }
  async function saveStockKey(id, patch) {
    const r = await api.stockKeySave({ id, ...patch }); await loadStockKeys();
    setStockKeys((x) => ({ ...x, draft: { ...x.draft, [id]: '' }, msg: r && r.ok ? (patch.clear ? '🔑 키를 지웠습니다' : '🔑 저장했습니다') : '❌ 저장 실패' }));
  }
  // 🤖 Claude API 키(v0.7.93) — { info: {has, tail}, draft, msg } · 원문은 다시 보이지 않는다
  const [claudeKey, setClaudeKey] = useState({ info: {}, draft: '', msg: '' });
  async function loadClaudeKey() { try { const r = await api.claudeKeyGet(); if (r) setClaudeKey((x) => ({ ...x, info: r })); } catch {} }
  async function saveClaudeKey(patch) {
    const r = await api.claudeKeySave(patch); await loadClaudeKey();
    setClaudeKey((x) => ({ ...x, draft: '', msg: r && r.ok ? (patch.clear ? '🔑 키를 지웠습니다' : '🔑 저장했습니다') : '❌ 저장 실패' }));
  }
  // 🧩 kie.ai API 키(v0.9.66) — 이미지·비디오 생성(헤더 「kie」 항목) · { info: {has, tail}, draft, msg } · 원문은 다시 보이지 않는다
  const [kieKey, setKieKey] = useState({ info: {}, draft: '', msg: '' });
  async function loadKieKey() { try { const r = await api.kieKeyGet(); if (r) setKieKey((x) => ({ ...x, info: r })); } catch {} }
  async function saveKieKey(patch) {
    const r = await api.kieKeySave(patch); await loadKieKey();
    setKieKey((x) => ({ ...x, draft: '', msg: r && r.ok ? (patch.clear ? '🔑 키를 지웠습니다' : '🔑 저장했습니다') : '❌ 저장 실패' }));
  }
  async function verifyKey(id, draft, extra) {
    setKeyChk((x) => ({ ...x, [id]: { busy: true } }));
    let r; try { r = await api.apiKeyVerify({ id, key: String(draft || '').trim(), ...(extra || {}) }); } catch (e) { r = { level: 'bad', message: e.message }; }
    setKeyChk((x) => ({ ...x, [id]: { busy: false, level: r.level, message: r.message } }));
  }
  // 저장됐거나 붙여넣은 키 전부를 차례로 확인
  async function verifyAllKeys() {
    const inf = ttsKeys.info || {};
    if (giKey.trim()) await verifyKey('gemini-image', giKey, { model: (giCfg && giCfg.model) || '' });
    for (const id of ['mai', 'typecast', 'elevenlabs']) if ((inf[id] && inf[id].has) || (ttsKeys.draft[id] || '').trim()) await verifyKey(id, ttsKeys.draft[id], id === 'mai' ? { region: ttsKeys.region } : undefined);
    for (const id of ['pexels', 'pixabay']) if ((stockKeys.info[id] && stockKeys.info[id].has) || (stockKeys.draft[id] || '').trim()) await verifyKey(id, stockKeys.draft[id]);
    if (claudeKey.info.has || claudeKey.draft.trim()) await verifyKey('claude', claudeKey.draft);
    if (kieKey.info.has || kieKey.draft.trim()) await verifyKey('kie', kieKey.draft);
  }
  const keyChkMark = (id) => { const c = keyChk[id]; return c && !c.busy && c.message ? <div className="meta" data-testid={'keychk-' + id} data-level={c.level} style={{ marginTop: 3, fontWeight: 600, color: c.level === 'ok' ? '#16a34a' : c.level === 'warn' ? '#b45309' : '#c62828' }}>{c.level === 'ok' ? '✅' : c.level === 'warn' ? '⚠' : '❌'} {c.message}</div> : null; };
  const keyChkBtn = (id, draft, extra, tip) => <button className="ghost" style={{ flex: '0 0 auto' }} data-testid={'keychk-btn-' + id} disabled={!!(keyChk[id] && keyChk[id].busy)} title={tip || '이 키가 지금 통하는지 확인합니다(무료 조회 — 요금 없음)'} onClick={() => verifyKey(id, draft, extra)}>{keyChk[id] && keyChk[id].busy ? '⏳ 확인 중…' : '✔ 검증'}</button>;
  const [ttsSrvOpen, setTtsSrvOpen] = useState(false);   // TTS 서버 주소(OmniVoice) 설정 모달
  const [ttsSrv, setTtsSrv] = useState({ omnivoice: { baseUrl: '' } });
  // 🤖 Claude 요청 하루 상한(v1.0.78 · ⚙ 설정 → 🖧 서버) — 바꾸면 main 이 바로 쓴다(다음 요청부터) · ⛔ MCP 로는 못 바꾼다
  const [mcpCap, setMcpCap] = useState(null);   // { settings:{dailyCapUsd}, budget:{spentUsd,…}, pending }
  const [mcpCapIn, setMcpCapIn] = useState('');
  const loadMcpCap = async () => { try { const r = await api.mcpSettingsGet(); setMcpCap(r); setMcpCapIn(String(r.settings.dailyCapUsd)); } catch (_) { setMcpCap(null); } };
  const saveMcpCap = async () => { try { const r = await api.mcpSettingsSet({ dailyCapUsd: mcpCapIn }); setMcpCap(r); setMcpCapIn(String(r.settings.dailyCapUsd)); setSettingsMsg(`🤖 Claude 요청 하루 상한 $${r.settings.dailyCapUsd} 저장`); } catch (e) { setSettingsMsg('⚠ ' + String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); if (mcpCap) setMcpCapIn(String(mcpCap.settings.dailyCapUsd)); } };
  const [nameAsk, setNameAsk] = useState(null);          // 이름 입력 모달 { title, value, resolve } — window.prompt 대체(Electron 미지원)

  const logRef = useRef(null);
  const previewAudioRef = useRef(null);   // 미리듣기 오디오 1개만 재생(새로 누르면 이전 것 정지)
  const [prevKey, setPrevKey] = useState(null);   // ▶ → ■ — 지금 울리는 미리듣기(참조음성·화자·보이스디자인)
  function stopPreviewAudio() {
    try { if (previewAudioRef.current) { previewAudioRef.current.pause(); previewAudioRef.current.currentTime = 0; } } catch {}
    previewAudioRef.current = null; setPrevKey(null);
  }
  function playPreviewUrl(url, key) {
    stopPreviewAudio();
    if (!url) return;
    const a = new Audio(url);
    previewAudioRef.current = a; setPrevKey(key || 'x');
    a.onended = () => { if (previewAudioRef.current === a) { previewAudioRef.current = null; setPrevKey(null); } };
    a.play().catch(() => { if (previewAudioRef.current === a) { previewAudioRef.current = null; setPrevKey(null); } });
  }
  const pvBtn = (key) => (prevKey === key ? '■' : '▶');
  const loaded = !!(dto && ((dto.projects && dto.projects.length) || dto.kind === 'book'));
  // 통합대본('> 📥 자산출처:' 메타)의 소스 개수 — 0 이면 「📥 이어받기」 버튼을 아예 안 그린다.
  const mergeSources = (dto && dto.mergeSources) || 0;

  // 자막 한 줄 글자수 — 분할옵션의 '긴 n자'(longLen) 기준.
  const effCap = Math.max(2, parseInt(splitOpts.long, 10) || 20);
  // 🧭 편마다 자막 줄 목록 — ① 미리보기·② 목록(Cards)·키보드가 **같은 번호**를 쓴다(Workspace.buildProjLines 한 곳)
  const linesMap = useMemo(() => {
    const m = new Map();
    for (const pr of ((dto && Array.isArray(dto.projects)) ? dto.projects : [])) if (pr && pr.cuts) m.set(pr.shortsNum, buildProjLines(pr, effCap));
    return m;
  }, [dto, effCap]);
  // 제작 진행률(완료/전체) — TTS(문장 audio) · 이미지(group imagePath) · 영상(I2V 그룹 videoPath). PrimingFlow 진행률 패널 이식.
  const prog = (() => {
    let ttsD = 0, ttsT = 0, imgD = 0, imgT = 0, vidD = 0, vidT = 0;
    for (const pr of ((dto && dto.projects) || [])) {
      for (const c of (pr.cuts || [])) {
        const sents = c.sentences || [];
        ttsT += sents.length; ttsD += sents.filter((s) => s.audio).length;
        imgT += 1; if (c.imagePath) imgD += 1;
        if (c.isI2V || c.videoPrompt) { vidT += 1; if (c.videoPath) vidD += 1; }
      }
    }
    return { ttsD, ttsT, imgD, imgT, vidD, vidT };
  })();
  const capOverride = useCallback(() => {
    const baseY = parseFloat(capPos) || 0;
    const fine = parseFloat(capFine) || 0;
    return { size: capSize, yOffset: baseY + fine * 0.0025, xOffset: Number(capXOff) || 0, align: capAlign, yAlign: capYAlign, ...capLookToStyle(capLook) };
  }, [capPos, capFine, capSize, capAlign, capYAlign, capXOff, capLook]);

  // fromMain=true 면 main 이 보낸 줄 — 파일에는 이미 기록돼 있으므로 되보내지 않는다(중복 방지).
  const logline = useCallback((t, fromMain) => {
    setLogText((prev) => prev + t + '\n');
    if (!fromMain) { try { api.appendLog(String(t)); } catch (_) {} }
  }, []);

  useEffect(() => {
    api.onLog((line) => logline(line, true));
    if (api.onUrldlProgress) api.onUrldlProgress((d) => { if (d) setUrlProg(d); });
    if (api.onSttProgress) api.onSttProgress((d) => { if (d) setSttProg(d); });
    if (api.onMp3Progress) api.onMp3Progress((d) => { if (d) setMp3Prog(d); });
    if (api.onMp4Progress) api.onMp4Progress((d) => { if (d) setMp4Prog(d); });
    if (api.onMakePending) api.onMakePending((d) => { const id = (d && d.itemId) || null; const was = pendingMakeRef.current; pendingMakeRef.current = id; if (!id && was) setFollowOff(false); });   // ⏳ 제작이 끝나면 「사람이 고름」 멈춤도 푼다
    if (api.onMakeProgress) api.onMakeProgress((d) => { if (d) { if (d.operationId && followRef.current.operationId !== d.operationId) { followRef.current.operationId = d.operationId; followRef.current.state = null; followRef.current.lastMove = 0; followRef.current.lastUser = 0; } setMakeProg(d); } });
    if (api.onYtProgress) api.onYtProgress((d) => { if (d) setYtProg(d); });
    api.onDtoUpdate((d) => { if (d) { setDto(d); if (d.timings) setTimings(d.timings); if (d.queue) setQueue(d.queue); } });
    if (api.onQueueUpdate) api.onQueueUpdate((q) => { if (q) setQueue(q); });   // 📋 작업 순서 줄(보지 않는 대본 상태 포함)
    if (api.onInboxEvent) api.onInboxEvent((d) => { if (d && inboxEvtRef.current) inboxEvtRef.current(d); });   // 📥 받은 편지함(최신 처리기는 ref 로 — 이 효과는 한 번만 돈다)
    if (api.inboxState) api.inboxState().then((st) => { if (st && !st.missing && st.on) setInboxSt(st); }).catch(() => {});
    if (api.onScriptReloaded) api.onScriptReloaded(() => setReloadTick((t) => t + 1));   // 📄 대본 보기가 새로 그리게
    api.onAutosaved((info) => setAutoSavedAt((info && info.at) || Date.now()));
    api.getAppVersion().then((v) => { if (v) setAppVersion(v); }).catch(() => {});
    loadPresets().then(loadStyles);
    api.getWhiteboardConfig().then((c) => { if (c) setWbCfg(c); }).catch(() => {});
    // 시작/재로드 시 큐 복원 — 지난 세션 큐 + 활성 대본 화면 복구
    api.listQueue().then((r) => {
      if (!r) return;
      if (r.queue) setQueue(r.queue);
      if (r.mode) setMode(r.mode === 'book' ? 'book' : 'longform'); // 옛 저장값(shorts/playlist)은 롱폼으로 정규화
      if (r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
      const m = (r.mode === 'book') ? 'book' : 'longform';
      const it = r.queue && r.queue[m] && r.queue[m].items.find((x) => x.active);
      if (it && it.settings) applySettings(it.settings);
    }).catch(() => {});
    // 모드별 기본 음성배속을 mode-profiles 에서 가져와 현재 모드 기본값으로 세팅
    api.getModeProfiles().then((mp) => {
      if (!mp) return;
      setModeProfiles(mp);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 선택 채널 + 현재 모드의 자막/배속/스타일/분할 설정을 라이브 상태에 로드.
  //   프리셋의 값(capLong, speedLong, styleLong, split) 우선, 없으면 mode-profile 기본.
  useEffect(() => {
    if (!presetName) return;
    let cancelled = false;
    api.getPresetDetail(presetName).then((p) => {
      if (cancelled || !p) return;
      setBgmCfg({ on: !!p.bgmOn, path: p.bgmPath || '', volume: p.bgmVolume != null ? Number(p.bgmVolume) : 15, ai: !!p.bgmAi, scope: p.bgmScope === 'intro' ? 'intro' : 'all' });   // 🎵 채널 배경음악(➕ 삽입 메뉴)
      setLogoCfg({ on: !!p.logoOn, path: p.logoPath || '', size: Math.max(4, Math.min(40, Number(p.logoSize) || 12)), pos: OL.chanLogoPos(p) });   // 🏷 채널 로고(➕ 삽입 메뉴 · ① 칸 미리보기)
      setAiCfg(p.aiNotice && typeof p.aiNotice === 'object' ? p.aiNotice : {});   // 🏷 AI 고지 문구·시각(① 칸 미리보기 · v0.6.88)
      setCardPause(Number(p.interludePauseSec) > 0 ? Number(p.interludePauseSec) : 0);   // ⏸ 막간 쉼
      const prof = (modeProfiles && modeProfiles[mode]) || {};
      const cap = p.capLong;
      if (cap) {
        if (cap.size != null) setCapSize(String(cap.size));
        if (cap.align) setCapAlign(cap.align);
        if (cap.yAlign) setCapYAlign(cap.yAlign);
        if (cap.yOffset != null) applyCaptionYOffset(cap.yOffset);
        setCapXOff(Number(cap.xOffset) || 0);
      } else { applyCaptionDefaults(prof); setCapXOff(0); }
      setCapLook(capLookOf(cap));   // 없으면 기본 모양(지금까지와 같다)
      const sp = p.speedLong;
      const st = p.styleLong;
      // 항목 복원 중이면 배속·스타일·AI고지는 항목별 저장값(applySettings)이 우선 — 프리셋 기본값으로 덮지 않음.
      //   (자막·분할은 항목별 저장 대상이 아니라 채널값을 그대로 따르므로 무조건 적용)
      if (!restoringItemRef.current) {
        setTtsSpeed(String(sp != null ? sp : (prof.defaultTtsSpeed != null ? prof.defaultTtsSpeed : 1.0)));
        setStyleId(st || p.styleId || 'chibi');
        setAiNotice(true); // AI 고지 기본값: ON (사용자가 토글로 변경)
        // 채널이 지정한 이미지·비디오 제작 도구를 헤더 기본값으로 (있을 때만). 옛 값은 core/engine-migrate 로 정규화.
        if (p.imgEngine != null) setImgEngine(normImgEngine(p.imgEngine));
        if (p.videoEngine != null) setVideoEngine(normVideoEngine(p.videoEngine));
        if (p.outTarget != null) setOutTarget(normOutTargetUi(p.outTarget));
        setVidSel(normVidSel(p.vidSel) || 'intro');   // 🎬 채널에 등록한 영상 대상 방식(없으면 도입부 전체)
      }
      const sl = p.split || { introSentenceSize: p.introSentenceSize, mainSentenceSize: p.mainSentenceSize, shortLen: p.shortLen, longLen: p.longLen };
      setSplitOpts({ intro: sl.introSentenceSize || 3, main: sl.mainSentenceSize || 10, short: sl.shortLen || 10, long: sl.longLen || 20, mode: sl.splitMode === 'sentence' ? 'sentence' : (sl.splitMode === 'h2' ? 'h2' : 'h3') });
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetName, mode, modeProfiles]);
  // 🏷🎵 채널편집에서 저장하면(같은 채널이면 presetName 이 그대로라 위 effect 가 안 돈다) 로고·배경음악만 다시 읽는다
  //   — 로고를 ✕ 로 지우고 저장했는데 ① 칸에 옛 로고가 남던 것(v0.5.65)
  useEffect(() => {
    if (!presetName || !presetRev) return;
    api.getPresetDetail(presetName).then((p) => {
      if (!p) return;
      setBgmCfg({ on: !!p.bgmOn, path: p.bgmPath || '', volume: p.bgmVolume != null ? Number(p.bgmVolume) : 15, ai: !!p.bgmAi, scope: p.bgmScope === 'intro' ? 'intro' : 'all' });
      setLogoCfg({ on: !!p.logoOn, path: p.logoPath || '', size: Math.max(4, Math.min(40, Number(p.logoSize) || 12)), pos: OL.chanLogoPos(p) });
      setCardPause(Number(p.interludePauseSec) > 0 ? Number(p.interludePauseSec) : 0);   // ⏸ 막간 쉼(채널편집에서 바꾼 값)
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRev]);

  // I2V 범위 기본값 — 도입부 그룹 끝까지.
  //   도입부(isIntro)·그룹수가 바뀌면(로드/복원/재분할) 다시 계산 → 도입부 인식이 늦게 채워져도 반영.
  const _cuts0 = (dto && dto.projects && dto.projects[0] && dto.projects[0].cuts) || [];
  const _introSig = _cuts0.filter((c) => c.isIntro).map((c) => c.num).join(',');
  const _lastNum = _cuts0.length ? _cuts0[_cuts0.length - 1].num : 0;
  useEffect(() => {
    if (!_cuts0.length) return;
    if (hasStoredRangeRef.current) return; // 항목에 저장된 영상범위가 있으면 기본값으로 덮어쓰지 않음(항목별 범위 유지)
    const introNums = _cuts0.filter((c) => c.isIntro).map((c) => c.num);
    setVidFrom(1); setVidTo(introNums.length ? Math.max(...introNums) : _lastNum);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dto && dto.fileTitle, _introSig, _lastNum]);

  // 분할옵션 변경 → 즉시 롱폼 재분할 (대본 로드 상태에서만).
  async function changeSplit(key, val) {
    const next = { ...splitOpts, [key]: (key === 'mode' ? val : (parseInt(val, 10) || 0)) };
    setSplitOpts(next);
    if (!loaded || !isLf) return;
    try { const d = await api.resplit({ intro: next.intro, main: next.main, short: next.short, long: next.long, splitMode: next.mode }); if (d) setDto(d); setStatus('재분할 완료'); }
    catch (e) { logline('재분할 오류: ' + e.message); }
  }
  async function runIntroVideo() {
    setStatus('도입부 TTS + 영상 길이 기준 재배치…');
    try { const d = await api.introVideoPrep({ presetName: presetName || null, speed: ttsSpeed || null }); if (d) setDto(d); setStatus('도입부 재배치 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 📥 통합본 자산 이어받기 — 기존 회차의 TTS·이미지·비디오를 이 작업폴더로 복사·연결(재실행 안전).
  // 🔁 밖에서 .md 가 바뀌면 main 이 자동으로 다시 읽는다(v0.5.39) — 옛 「🔄 대본 다시 읽기」 버튼은 뺐다(IPC 는 남김).

  async function runMergePrefill() {
    setStatus('📥 자산 이어받기…');
    try { const d = await api.mergePrefill(); if (d) setDto(d); setStatus('이어받기 완료'); }
    catch (e) { logline('이어받기 오류: ' + e.message); setStatus('오류'); }
  }

  // 모드의 기본 음성배속(mode-profiles). 미로딩 시 1.0 폴백.
  const defaultSpeedFor = (m) => {
    const v = modeProfiles && modeProfiles[m] && modeProfiles[m].defaultTtsSpeed;
    return v != null ? v : 1.0;
  };
  // 목표 yOffset 을 상하위치 select(가장 가까운 옵션) + 미세조정으로 정확히 표현.
  function applyCaptionYOffset(target) {
    let best = CAP_POS_OPTIONS[0];
    for (const o of CAP_POS_OPTIONS) if (Math.abs(o - target) < Math.abs(best - target)) best = o;
    setCapPos(String(best));
    setCapFine(Math.round((target - best) / 0.0025));
  }
  // 모드 자막 기본 스타일(위치·정렬·크기)을 UI 컨트롤에 반영.
  function applyCaptionDefaults(prof) {
    if (!prof) return;
    if (prof.captionYOffset != null) applyCaptionYOffset(prof.captionYOffset);
    if (prof.captionYAlign != null) setCapYAlign(prof.captionYAlign);
    if (prof.captionAlign != null) setCapAlign(prof.captionAlign);
    if (prof.captionSize != null) setCapSize(String(prof.captionSize));
  }

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
    if ((logTabRef.current === 'thumb' || logTabRef.current === 'chars') && logText) setLogUnseen(true);   // 🖼 탭을 보는 동안 새 로그 → 📜 탭에 점
  }, [logText]);
  // 🖼 로그 상자 탭(v0.9.24 · 로이 2026-10-15) — 기본 = 썸네일(패키징 썸네일 3안 · 2×2) · 📜 로그. #log 는 숨겨도 늘 그린다(E2E 가 글을 읽는다).
  const [logTab, setLogTab] = useState('thumb');
  const logTabRef = useRef('thumb'); logTabRef.current = logTab;
  // 💬 프로그램에 묻기(v0.9.77) — 오늘 로그·큐를 보고 Claude(Sonnet)가 답한다. 읽기 전용 · 대화는 화면에만(저장 안 함)
  const [askMsgs, setAskMsgs] = useState([]);   // [{q, a, err}]
  const [askQ, setAskQ] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const askEndRef = useRef(null);
  async function sendAsk() {
    const q = askQ.trim(); if (!q || askBusy) return;
    const history = askMsgs.filter((m) => m.a).map((m) => ({ q: m.q, a: m.a }));
    setAskQ(''); setAskBusy(true); setAskMsgs((m) => [...m, { q, a: '' }]);
    let r; try { r = await api.appAsk({ question: q, history }); } catch (e) { r = { ok: false, error: e.message }; }
    setAskMsgs((m) => m.map((x, i) => i === m.length - 1 ? (r && r.ok ? { q, a: r.text } : { q, a: '', err: (r && r.error) || '답을 받지 못했습니다' }) : x));
    setAskBusy(false);
    setTimeout(() => { if (askEndRef.current) askEndRef.current.scrollIntoView({ block: 'end' }); }, 0);
  }
  const [logUnseen, setLogUnseen] = useState(false);
  const [thumbs, setThumbs] = useState({ ok: false, msg: '', files: [] });
  const [thumbEd, setThumbEd] = useState(null);   // 🖼 썸네일 편집기 {data} — 로그 상자 🖼 탭의 ✏ 수정
  async function openThumbEditor() { try { const r = await api.thumbEditOpen(); if (!r || !r.ok) { uiAlert((r && r.msg) || '썸네일 편집기를 열 수 없습니다'); return; } setThumbEd(r); } catch (e) { uiAlert('썸네일 편집기: ' + e.message); } }
  async function loadThumbs() { try { setThumbs((await api.listThumbs()) || { ok: false, msg: '', files: [] }); } catch (e) { setThumbs({ ok: false, msg: '썸네일 읽기 실패: ' + e.message, files: [] }); } }
  useEffect(() => { if (logTab === 'thumb' && feat('thumbEdit')) loadThumbs(); }, [logTab, dto && dto.fileTitle]);   // 대본이 바뀌면 다시 찾는다
  // 👤 캐릭터셋 보기(2.0 덧붙임4 ㊺ · v1.0.25 · 관리자만) — 로그 상자 👤 탭 + ① 칸 아래 얼굴 띠. 읽기만(main list-char-sheets)
  const [charSheets, setCharSheets] = useState({ cards: [], byGroup: {}, msg: '' });
  async function loadCharSheets() { try { const r = await api.listCharSheets(); setCharSheets(r && r.cards ? r : { cards: [], byGroup: {}, msg: (r && r.msg) || '' }); } catch (_) { setCharSheets({ cards: [], byGroup: {}, msg: '' }); } }
  useEffect(() => { if (feat('charSheets')) loadCharSheets(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [owner, dto && dto.fileTitle]);
  useEffect(() => { if (logTab === 'chars') loadCharSheets(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [logTab]);
  function pickLogTab(t) { setLogTab(t); if (t === 'log') { setLogUnseen(false); setTimeout(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, 0); } }


  // 처음에 고를 채널 = **드롭다운 맨 위에 보이는 채널** (로이 2026-09-16).
  //   ⚠ 배열 첫 항목이 아니라 **화면 순서**를 따른다 — 드롭다운은 그룹 없는 채널을 먼저 묶어 보여준다.
  //   (예전엔 isDefault 채널을 골랐다 → 목록 순서를 바꿔도 04_역사이야기가 계속 뜨는 이유였다)
  function firstChannelName(ps) {
    const list = ps || [];
    if (!list.length) return '';
    const noGroup = list.find((p) => !p.group);
    return (noGroup || list[0]).name;
  }
  async function loadPresets() {
    const ps = await api.listPresets();
    setPresets(ps || []);
    // 목록은 **사용자가 ↕ 로 정한 순서** 그대로다(더는 기본채널을 맨 위로 올리지 않는다).
    //   그래서 "처음에 고를 채널"은 순서가 아니라 isDefault 로 찾는다.
    if (ps && ps.length && !presetName) setPresetName(firstChannelName(ps));
  }
  async function loadStyles() {
    const ss = await api.listStyles();
    setStyles(ss || []);
  }

  // ── 액션 핸들러 ──────────────────────────────────────────
  // 대본별 생성 설정 묶음(채널·스타일·배속·엔진·영상범위) — 큐 항목마다 개별 저장.
  function currentSettings() {
    return { presetName, styleId, ttsSpeed, imgEngine, videoEngine, vidFrom, vidTo, vidSel, flowVideoModel, flowCount, aiNotice, outMode, outTarget };
  }
  function applySettings(s) {
    if (!s) return;
    restoringItemRef.current = true; // 이 복원 동안 프리셋 기본값 effect 가 배속·스타일·AI고지를 덮지 않게
    if (s.presetName != null) setPresetName(s.presetName);
    if (s.styleId != null) setStyleId(s.styleId);
    if (s.ttsSpeed != null) setTtsSpeed(s.ttsSpeed);
    // 옛 도구 값은 core/engine-migrate 가 AI 이미지·「없음」으로 바꾼다(normImgEngine·normVideoEngine)
    if (s.imgEngine != null) setImgEngine(normImgEngine(s.imgEngine));
    if (s.videoEngine != null) setVideoEngine(normVideoEngine(s.videoEngine));
    if (s.vidFrom != null) setVidFrom(s.vidFrom);
    if (s.vidTo != null) setVidTo(s.vidTo);
    setVidSel(normVidSel(s.vidSel) || 'intro');   // 옛 항목(방식 없음) = 도입부 전체
    hasStoredRangeRef.current = (s.vidFrom != null || s.vidTo != null); // 저장된 범위 있으면 기본값 effect 억제
    if (s.flowVideoModel != null) setFlowVideoModel(s.flowVideoModel);
    if (s.flowCount != null) setFlowCount(s.flowCount);
    if (s.aiNotice != null) setAiNotice(!!s.aiNotice);
    // 「출력」(전체/음성만/화면만) 고르기는 v0.6.67 에 화면에서 뺐다(로이 2026-10-04) — 옛 저장값이 「화면만」이어도 늘 전체로 만든다.
    if (s.outTarget != null) setOutTarget(normOutTargetUi(s.outTarget));
  }
  // 📅 오늘 작업할 대본(v0.9.85) — main 이 채널마다 안 만든 편을 모두 찾아 주면(v1.0.60 · 게시일 순) 골라서 큐에 넣는다. 항목마다 자기 채널(헤더 채널로 덮지 않는다).
  //   📦 패키징 미완(x.pack.ok 거짓)은 보여만 주고 고를 수 없다(v1.0.55 · 판정은 main 의 core/today-scripts 한 곳 — 여기서 다시 판정하지 않는다)
  const todayPackOk = (x) => !!(x && x.pack && x.pack.ok);
  // 📦 「패키징 없이도 넣기」(v1.0.69 · 로이 2026-11-24 — 음성·그림을 먼저 만들 때) · 기본 꺼짐 = 패키징 끝난 대본만 · 업로드는 main 이 막는다
  const todayUsable = (tp, x) => todayPackOk(x) || !!(tp && tp.noPack);
  // 빠진 칸 표시만 줄인다(판정은 그대로) — 「썸네일 그림 A·썸네일 그림 B·썸네일 그림 C」 → 「썸네일 그림 A·B·C」(v1.0.60 · 제목이 가려지지 않게)
  const todayMissShort = (miss) => miss.join('·').replace(/(썸네일 그림 [ABC])((?:·썸네일 그림 [ABC])+)/g, (m, a, rest) => a + rest.replace(/썸네일 그림 /g, ''));
  async function openTodayScripts() {
    setTodayPick({ loading: true });
    try {
      const r = await api.todayScriptsScan();
      setTodayPick({ ...r, noPack: false, sel: Object.fromEntries((r.items || []).map((x) => [x.path, !x.inQueue && todayPackOk(x)])) });
    } catch (e) { setTodayPick(null); logline('오늘 대본 찾기 오류: ' + e.message); }
  }
  async function addTodayScripts() {
    const tp = todayPick; setTodayPick(null);
    const items = ((tp && tp.items) || []).filter((x) => tp.sel[x.path] && todayUsable(tp, x)).map((x) => ({ path: x.path, presetName: x.channel }));
    if (!items.length) return;
    const r = await api.openScriptsList(items, { noPack: !!tp.noPack });
    if (!r) { setStatus('오늘 대본을 열지 못했습니다 — 로그를 보세요'); return; }
    hasStoredRangeRef.current = false;
    if (mode !== 'longform') setMode('longform');
    if (r.queue) setQueue(r.queue);
    const aid = r.queue && r.queue.longform && r.queue.longform.activeId;
    if (aid) await selectQueueItem(aid);   // 헤더를 마지막에 연 대본의 채널·설정으로(칩을 누른 것과 같다)
    else { setDto(r.dto); setFtitle(r.dto.fileTitle); }
    setStatus(`📅 오늘 대본 ${items.length}편 · 큐에 추가`);
  }
  async function openScript() {
    const r = await api.openScript({ presetName: presetName || null, mode });
    if (!r) return;
    hasStoredRangeRef.current = false; restoringItemRef.current = false; // 새 대본 = 기본 범위·채널 기본값 계산 허용
    if (mode !== 'longform') setMode('longform'); // 영상 대본은 롱폼 단일 모드
    setDto(r.dto); setFtitle(r.dto.fileTitle); if (r.queue) setQueue(r.queue);
    try { await api.setQueueSettings(currentSettings()); } catch (_) {} // 이 대본의 설정을 현재 헤더값으로 캡처
    setStatus(`${r.dto.projects.length}편 로드 · 큐에 추가`);
  }
  // 🎬 영상 범위 「모두 적용」(v0.6.48) — 확인 후 롱폼 큐의 모든 대본에 지금 범위를 넣는다(평소엔 대본마다 따로).
  async function applyRangeToAll() {
    const f = parseInt(vidFrom, 10), t = parseInt(vidTo, 10);
    if (!vidSel && (!(f >= 1) || !(t >= 1))) { setStatus('범위를 숫자로 넣으세요'); return; }
    const n = (queue && queue.longform && queue.longform.items.length) || 0;
    const what = vidSel ? `영상 방식을 「${vidSelLabel(vidSel)}」` : `영상 범위를 G${Math.min(f, t)}~G${Math.max(f, t)}`;
    if (!uiConfirm(`작업큐의 대본 ${n}개 모두 ${what} 로 바꿀까요?\n(대본마다 따로 정해 둔 범위·방식은 덮어씁니다)`)) return;
    try {
      const r = await api.applyRangeAll(f, t, vidSel);
      if (r && r.queue) setQueue(r.queue);
      setStatus(`🎬 ${vidSel ? '영상 방식 「' + vidSelLabel(vidSel) + '」' : '영상 범위 G' + r.fromNum + '~G' + r.toNum} — 대본 ${r.count}개 모두 적용`);
    } catch (e) { logline('범위 모두 적용 오류: ' + e.message); }
  }
  // 큐에서 대본 선택 → 활성화 + 그 대본의 설정을 헤더에 로드
  // 👆 작업 순서 줄을 사람이 누름 — 제작 중 다른 대본을 고르면 따라가기를 멈추고, 만드는 대본을 고르면 다시 따라간다
  function pickQueueItem(id) {
    const prodId = (makeProg && makeProg.phase === 'running' && makeProg.itemId) || (stageRun && stageRun.id) || pendingMakeRef.current || null;
    if (prodId) setFollowOff(id !== prodId);
    return selectQueueItem(id);
  }
  function followNow() { setFollowOff(false); followRef.current.lastSel = null; followRef.current.lastUser = 0; }
  // 📥 main 이 보내는 받은 편지함 소식 — opened(큐에 넣음) · batch(자동 제작 시작/끝) · state(멈춤·보류 바뀜)
  inboxEvtRef.current = (d) => {
    if (d.state && d.state.on) setInboxSt(d.state);
    if (d.type === 'opened') {
      if (d.queue) setQueue(d.queue);
      if (d.selectId && modeRef.current === 'longform') selectQueueItem(d.selectId);   // 큐가 비어 있었을 때만 — 보던 대본은 그대로 둔다
      setStatus(`📥 받은 편 ${d.n || 0}편을 큐에 넣었습니다`);
    } else if (d.type === 'batch') {
      if (d.running) {
        queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(true);   // ⏸ 이번 편까지만 단추가 자동 제작에도 그대로 듣는다
        setStatus(`📥 자동 제작 중 — 받은 편 ${d.n}편 (대본마다 그 채널 설정값)`);
      } else {
        queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(false);
        if (d.queue) setQueue(d.queue);
        api.selectQueueItem(null, 'longform').then((r) => { if (r && r.dto && modeRef.current === 'longform') { setDto(r.dto); if (r.queue) setQueue(r.queue); } }).catch(() => {});   // 지금 보는 대본을 새로 받는다(화면은 옮기지 않는다)
        setStatus(d.aborted ? '📥 자동 제작 중단됨 — 「▶ 자동 이어 가기」로 남은 편을 이어 갑니다' : d.stoppedEarly ? '📥 이번 편까지 만들고 멈춤 — 「▶ 자동 이어 가기」로 이어 갑니다' : d.failed ? `📥 자동 제작 — 실패 ${d.failed}편(로그를 보세요)` : '📥 자동 제작 끝');
      }
    }
  };
  // ⏸/▶ 단추 하나 — 보류(■ 중단·⏸ 이번 편까지만·연속 실패) 중이면 이어 가기 · 멈춤이면 풀기 · 아니면 멈춤
  async function toggleInbox() {
    try {
      const st = inboxSt && inboxSt.hold && !inboxSt.paused ? await api.inboxResume() : await api.inboxPause(!(inboxSt && inboxSt.paused));
      if (st) setInboxSt(st);
    } catch (e) { logline('자동 제작 단추 오류: ' + e.message); }
  }
  async function selectQueueItem(id) {
    // 👆 누른 칩을 먼저 「선택됨」으로(v0.9.28) — 큰 대본은 화면을 다시 그리는 데 1초 안팎 걸려, 그동안 눌렸는지 모르고 또 누르게 된다
    setQueue((q) => (q && q[mode] ? { ...q, [mode]: { ...q[mode], activeId: id, items: q[mode].items.map((x) => ({ ...x, active: x.id === id })) } } : q));
    try {
      const r = await api.selectQueueItem(id);
      if (r.queue) setQueue(r.queue);
      setDto(r.dto || null); setFtitle(r.dto ? (r.dto.fileTitle || '') : '');
      const it = r.queue && r.queue[mode] && r.queue[mode].items.find((x) => x.id === id);
      if (it && it.settings) applySettings(it.settings);
    } catch (e) { logline('대본 선택 오류: ' + e.message); }
  }
  // 📚 출판 큐에서 권 선택(출판 화면 상단 큐 줄) — 활성 권을 바꾸고 그 권의 출판 DTO 를 받는다(헤더 설정은 건드리지 않는다)
  async function selectBookItem(id) {
    try {
      const r = await api.selectQueueItem(id, 'book');
      if (r && r.queue) setQueue(r.queue);
      if (r && r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
    } catch (e) { logline('권 선택 오류: ' + e.message); }
  }
  // 큐 전체를 파일로 저장 (다중 작업 세트)
  async function saveQueueFile() {
    try {
      const r = await api.saveQueue();
      if (r && r.ok) setStatus(`💾 큐 저장 완료 — ${r.count}개 대본`);
      else if (r && r.reason === 'empty') setStatus('저장할 큐가 없습니다');
    } catch (e) { logline('큐 저장 오류: ' + e.message); }
  }
  // 저장한 큐를 통째로 불러오기 (현재 큐 교체)
  async function loadQueueFile() {
    try {
      const r = await api.loadQueue();
      if (!r || !r.ok) { if (r && r.reason !== 'cancel') logline('큐 불러오기 실패'); return; }
      if (r.queue) setQueue(r.queue);
      if (r.mode) setMode(r.mode === 'book' ? 'book' : 'longform'); // 옛 저장값(shorts/playlist)은 롱폼으로 정규화
      if (r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
      const m = (r.mode === 'book') ? 'book' : 'longform';
      const it = r.queue && r.queue[m] && r.queue[m].items.find((x) => x.active);
      if (it && it.settings) applySettings(it.settings);
      setStatus(`📂 큐 불러오기 — ${r.count}개 대본 복구`);
    } catch (e) { logline('큐 불러오기 오류: ' + e.message); }
  }
  // ♻ 지난 큐 — 앱은 빈 화면으로 시작한다(로이 2026-06-22). 마지막으로 열어 둔 큐를 버튼 하나로 되살린다(2026-09-27).
  async function restoreLastQueue() {
    try {
      const r = await api.restoreLastQueue();
      if (!r || !r.ok) { setStatus('되살릴 지난 큐가 없습니다'); setLastQ(null); return; }
      if (r.queue) setQueue(r.queue);
      setMode(r.mode === 'book' ? 'book' : 'longform');
      if (r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
      const m = (r.mode === 'book') ? 'book' : 'longform';
      const it = r.queue && r.queue[m] && r.queue[m].items.find((x) => x.active);
      if (it && it.settings) applySettings(it.settings);
      setStatus(`♻ 지난 큐 — ${r.count}개 대본 다시 열기`);
      if (crashed) { setCrashed(false); api.crashDismiss().catch(() => {}); }
    } catch (e) { logline('지난 큐 오류: ' + e.message); }
  }
  // 🕘 백업에서 되살린 뒤 — 되살린 대본이 큐에 다시 열려 활성이 된다(지난 큐 다시 열기와 같은 화면 갱신)
  function onBackupRestored(r) {
    setBackupDlg(false);
    if (r.queue) setQueue(r.queue);
    setMode('longform');
    if (r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
    const it = r.queue && r.queue.longform && r.queue.longform.items.find((x) => x.active);
    if (it && it.settings) applySettings(it.settings);
    setStatus('🕘 백업에서 되살렸습니다' + (r.before ? ' — 되살리기 전 상태도 백업에 남겼습니다' : ''));
    if (crashed) { setCrashed(false); api.crashDismiss().catch(() => {}); }
  }
  // 저장 폴더(saves) 전체삭제 — 확인 팝업 필수
  async function deleteSaves() {
    if (!uiConfirm('저장 폴더(saves)의 「작업·큐 저장 파일」을 모두 삭제합니다.\n\n⚠ 되돌릴 수 없습니다.\n(진행 중 대본의 자동 이어받기 데이터는 삭제되지 않습니다.)\n\n정말 모두 삭제할까요?')) return;
    try { const r = await api.clearSaves(); setStatus(`🗑 저장 파일 ${(r && r.count) || 0}개 삭제됨`); }
    catch (e) { logline('전체삭제 오류: ' + e.message); }
  }
  // 큐에서 대본 제거
  async function removeQueueItem(id) {
    try { const r = await api.removeQueueItem(id); if (r.queue) setQueue(r.queue); setDto(r.dto || null); setFtitle(r.dto ? (r.dto.fileTitle || '') : ''); setStatus('대본 제거됨'); }
    catch (e) { logline('대본 제거 오류: ' + e.message); }
  }
  // 작업 소요시간은 백엔드에서 단계별로 측정해 dto-update(d.timings)로 전송 → setTimings 로 표시.
  // 📂 내 파일 → mp3 추출 · STT 전사(📥 다운로드 · STT 창 · v0.9.17 — 옛 리본 🎧 STT · 🎵 mp3)
  //   파일은 한 번만 고르고 두 작업에 같은 목록을 넘긴다. 둘 다 켜면 mp3(빠름) → STT 순.
  async function runFileJob() {
    if (!fileMp3 && !fileStt) return;
    let files = [];
    try { files = (await api.pickMediaFiles()) || []; } catch (e) { logline('오류: ' + e.message); return; }
    if (!files.length) return;
    setUrlOpen(false);
    const done = [];
    try {
      if (fileMp3) {
        setStatus('mp3 추출 중… (영상 → mp3)');
        const r = await api.extractMp3({ files });
        const rs = (r && r.results) || [];
        done.push(`mp3 ${rs.filter((x) => x.ok).length}/${rs.length}`);
      }
      if (fileStt) {
        setStatus('STT 변환 중… (음성·영상 → txt)');
        const r = await api.sttTranscribe({ files });
        const rs = (r && r.results) || [];
        done.push(`STT ${rs.filter((x) => x.ok).length}/${rs.length}`);
      }
      setStatus(`📂 완료 (${done.join(' · ')}) — 원본 폴더에 생성`);
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 🔗 URL(유튜브·비메오·틱톡·인스타 …) → 받아서 바로 STT
  //   🔑 **자막이 있으면 STT 를 건너뛴다** — 유튜브 자동자막을 그대로 쓰면 GPU 를 0초 쓰고 수 초에 끝난다.
  async function openUrlDl(tab) {
    setDlTab(tab === 'file' ? 'file' : 'link');
    setUrlOpen(true);
  }
  // 🔎 글 속 영상 찾기(v1.0.71) — 「영상이 있던 페이지」 칸(비면 주소 칸 첫 줄)의 글을 창으로 열어 영상 주소를 찾는다.
  //   찾으면 영상 주소는 주소 칸에, 글 주소는 「영상이 있던 페이지」 칸에 넣는다 — 그다음은 평소처럼 「받기」.
  async function findEmbed() {
    const refEl = urlRefererRef.current, txtEl = urlTextRef.current;
    const page = String(refEl?.value || '').trim()
      || (String(txtEl?.value || '').split(/[\n\r]+/).map((s) => s.trim()).find((s) => /^https?:\/\//i.test(s)) || '');
    if (!page) { setEmbedMsg('영상이 있는 글 주소(카페 글 등)를 「🌐 영상이 있던 페이지」 칸에 넣고 다시 누르세요'); return; }
    setEmbedBusy(true); setEmbedMsg('⏳ 창에서 글을 여는 중… 로그인이 필요하면 그 창에서 로그인하세요(영상을 찾으면 창이 저절로 닫힙니다)');
    try {
      const r = await api.dlFindEmbed({ url: page });
      if (r?.canceled) { setEmbedMsg('영상을 찾기 전에 창을 닫았습니다'); return; }
      if (!r?.ok) throw new Error(r?.error || '영상을 찾지 못했습니다');
      if (txtEl) txtEl.value = r.urls.join('\n');
      if (refEl) refEl.value = r.referer || page;
      setEmbedMsg(`✅ 글 속 영상 ${r.urls.length}개를 찾아 주소 칸에 넣었습니다 — 「받기」를 누르세요`);
    } catch (e) {
      logline('영상 찾기 실패: ' + e.message); setEmbedMsg('영상 찾기 실패: ' + e.message);
    } finally { setEmbedBusy(false); }
  }
  async function copyUrlSubtitles() {
    const urls = String(urlTextRef.current?.value || '').trim().split(/\s+/).filter(Boolean);
    if (urls.length !== 1 || !/^https?:\/\//i.test(urls[0])) {
      setSubtitleCopyMessage('자막을 복사할 영상 주소를 하나만 입력하세요'); return;
    }
    if (urlChannelAll || urlPlaylistAll) {
      setSubtitleCopyMessage('자막 복사는 영상 한 개씩 지원합니다. 채널·재생목록 전체를 꺼 주세요'); return;
    }
    setUrlBusy(true); setSubtitleCopyMessage('⏳ 자막 가져오는 중…');
    try {
      const r = await api.copySubtitles({ url: urls[0], subtitleLanguage: urlSubtitleLanguage, subtitleTrack: urlSubtitleTrack, referer: String(urlRefererRef.current?.value || '').trim() });
      if (!r?.ok) throw new Error(r?.error || '자막 복사에 실패했습니다');
      setSubtitleCopyMessage(`✅ 자막 ${r.chars.toLocaleString()}자 복사 완료 — 붙여넣기(Ctrl+V) 하세요`);
    } catch (e) {
      console.error('자막 복사 실패', e);
      logline('자막 복사 실패: ' + e.message); setSubtitleCopyMessage('자막 복사 실패: ' + e.message);
    } finally { setUrlBusy(false); }
  }
  // ⏹ 받기·전사·mp3 를 📥 창 안에서 바로 멈춘다(v0.9.116 · 로이 2026-10-24) — 진행 패널을 닫았어도 창에 늘 있다
  const dlRunning = (p) => p && !['done', 'aborted'].includes(p.phase);
  function dlStopButton() {
    const busy = dlRunning(urlProg) || dlRunning(sttProg) || dlRunning(mp3Prog);
    const stopping = [urlProg, sttProg, mp3Prog].some((p) => p && p.phase === 'aborting');
    return (
      <button className="ghost dl-stop" data-testid="dl-stop" disabled={!busy || stopping}
        title={busy ? '지금 도는 받기·전사·mp3 추출을 멈춥니다(받던 영상까지만 · 받은 파일은 남깁니다)' : '도는 받기·전사가 없습니다'}
        onClick={() => {
          api.dlAbort();
          const mark = (p) => (dlRunning(p) ? { ...p, phase: 'aborting' } : p);
          setUrlProg(mark); setSttProg(mark); setMp3Prog(mark);
        }}>{stopping ? '⏳ 멈추는 중…' : '⏹ 중단'}</button>
    );
  }
  // 🔁 실패한 영상만 다시(v0.9.117) — 항목(주소·폴더·[ID] 이름)은 main 이 기억한 것 · 받는 방식은 지금 창 값
  async function retryUrlFails(retryJobs) {
    if (urlBusy || !retryJobs || !retryJobs.length) return;
    setUrlBusy(true);
    setStatus(`🔁 실패한 ${retryJobs.length}편 다시 받는 중…`);
    try {
      const r = await api.sttFromUrl({ retryLast: true, mode: urlMode, stt: urlStt, forceStt: urlStt && urlForceStt,
        audioFormat: urlAudioFormat, quality: urlQuality, saveSubs: urlSaveSubs, subtitleFormat: urlSubtitleFormat,
        subtitleLanguage: urlSubtitleLanguage, subtitleTrack: urlSubtitleTrack, presetName: presetName || null });
      if (!r || r.canceled) { setStatus('취소'); return; }
      if (!r.ok) { logline('오류: ' + (r.error || '알 수 없음')); setStatus('오류'); return; }
      const okN = (r.results || []).filter((x) => x.ok).length;
      const failedR = (r.results || []).filter((x) => !x.ok && x.error);
      setStatus(`🔁 다시 받기 완료 (${okN}/${(r.results || []).length})${failedR.length ? ` · ✗ ${String(failedR[0].error).slice(0, 90)}` : ''}`);
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
    finally { setUrlBusy(false); }
  }
  async function runUrlDl() {
    const urls = String(urlTextRef.current?.value || '')
      .split(/[\n\r]+/).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
    if (!urls.length) { logline('주소를 한 줄에 하나씩 붙여넣으세요 (http… 로 시작)'); return; }
    setUrlBusy(true);
    setStatus(urlChannelAll ? '📺 채널 영상 목록 확인 중…' : `🔗 ${urls.length}개 받는 중…`);
    try {
      const r = await api.sttFromUrl({ urls, mode: urlMode, stt: urlStt, forceStt: urlStt && urlForceStt, channel: urlChannelAll, playlist: urlPlaylistAll,
        referer: String(urlRefererRef.current?.value || '').trim(),
        audioFormat: urlAudioFormat, quality: urlQuality, saveSubs: urlSaveSubs, subtitleFormat: urlSubtitleFormat,
        subtitleLanguage: urlSubtitleLanguage, subtitleTrack: urlSubtitleTrack, presetName: presetName || null });
      if (!r || r.canceled) { setStatus('취소'); return; }
      if (!r.ok) { logline('오류: ' + (r.error || '알 수 없음')); setStatus('오류'); return; }
      const okN = (r.results || []).filter((x) => x.ok).length;
      const subN = (r.results || []).filter((x) => x.from === 'subtitle').length;
      const failed = (r.results || []).filter((x) => !x.ok && x.error);
      setStatus(`🔗 완료 (${okN}/${(r.results || []).length})${subN ? ` · 자막 ${subN}건은 STT 생략` : ''}${failed.length ? ` · ✗ ${String(failed[0].error).slice(0, 90)}` : ''}`);
      if (failed.length) logline('✗ 받기 실패 사유: ' + String(failed[0].error));
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
    finally { setUrlBusy(false); }
  }
  // 📋 링크 붙여넣기 — 클립보드의 주소를 칸에 넣고 곧바로 받는다(로이 2026-09-26).
  //   🔑 클립보드는 main 에서 읽는다(렌더러 navigator.clipboard 는 창 포커스·권한에 따라 조용히 실패한다).
  //   주소가 없으면 받지 않고 창을 그대로 둔다 — 엉뚱한 글이 복사돼 있어도 아무것도 시작하지 않는다.
  async function pasteAndRunUrlDl() {
    let text = '';
    try { text = String((await api.readClipboardText()) || ''); } catch {}
    const urls = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
    if (!urls.length) { logline('클립보드에 주소가 없습니다 — 유튜브 주소를 복사한 뒤 다시 눌러 주세요'); setStatus('클립보드에 주소 없음'); return; }
    if (urlTextRef.current) urlTextRef.current.value = urls.join('\n');
    await runUrlDl();
  }
  async function runTts(shortsNum) {
    followNow();
    setStatus('TTS 생성중…');
    try {
      const d = await api.ttsBuild({ shortsNum, dry: false, presetName: presetName || null, speed: ttsSpeed || null });
      setDto(d); setStatus('오디오 완료');
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  async function deleteTtsAll() {
    if (!uiConfirm('이미 만든 TTS 음성 파일과 재활용 캐시를 모두 삭제하고, 화면의 시간기록도 지웁니다.\n(다음에 변환 버튼을 누르면 전부 새로 합성됩니다.)\n\n진행할까요?')) return;
    setStatus('TTS 삭제 중…');
    try { const d = await api.deleteTts(); if (d) setDto(d); setStatus('TTS 삭제 완료'); }
    catch (e) { logline('TTS 삭제 오류: ' + e.message); setStatus('TTS 삭제 실패'); }
  }
  // 🎨 「📜 대본스타일」(SCRIPT_STYLE_ID) — 대본에 🎨 화풍 줄이 있으면 그대로 main 에 넘기고(대본 화풍으로 그림),
  //   없으면 만들기 전에 스타일을 고르게 한다(2026-10-07 로이). 반환: 쓸 styleId(문자열|null) · **undefined = 취소**.
  //   다른 스타일을 직접 고른 경우엔 대본 🎨 줄이 있어도 그 스타일이 이긴다(옛 「대본 우선」 폐기).
  function scriptStyleHit() {
    const ssp = dto && dto.projects && dto.projects[0] && dto.projects[0].scriptStyle;
    if (!ssp) return null;
    return styles.find((x) => x.id === ssp.id) || (ssp.name && styles.filter((x) => x.name === ssp.name).length === 1 ? styles.find((x) => x.name === ssp.name) : null) || null;
  }
  async function runStyleId() {
    if (styleId !== SCRIPT_STYLE_ID) return styleId || null;
    if (scriptStyleHit()) return SCRIPT_STYLE_ID;
    return await new Promise((resolve) => setStylePick({ resolve }));
  }
  async function runImg(shortsNum) {
    followNow();
    if (!ensurePromptsFilled(shortsNum, { image: 'all', video: 'none' })) return; // 이미지 버튼=이미지 프롬프트만
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    setStatus(`이미지 생성중(${imgEngine})…`);
    try { const d = await api.imageBuild({ shortsNum, engine: imgEngine, styleId: sid }); setDto(d); setStatus('이미지 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  async function runVid(shortsNum) {
    followNow();
    if (!ensurePromptsFilled(shortsNum, { image: 'range', video: 'range' })) return; // 영상=범위 그룹 이미지+i2v
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    setStatus(`비디오 생성중(G${vidFrom}~${vidTo})…`);
    try { const d = await api.videoBuild({ shortsNum, fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel, engine: videoEngine, flowVideoModel, flowCount, imgEngine, styleId: sid }); setDto(d); setStatus('비디오 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 이미지·비디오 일괄 삭제 — TTS 삭제(🗑)와 같은 방식. 파일 + 재활용 캐시까지 지워 다음 생성 때 새로 만든다.
  //   ⚠ 일괄첨부로 넣은 **출력 폴더 밖 원본 파일은 지우지 않고 참조만 해제**한다(main.js 에서 판정).
  async function deleteImagesAll() {
    const nVid = ((curProject() || {}).cuts || []).filter((c) => c.videoPath).length;   // 영상이 있는 그룹 — 이미지를 지워도 영상 첫 화면이 그림처럼 계속 보인다
    if (!uiConfirm('이 대본의 이미지 파일과 재활용 캐시를 모두 삭제합니다.\n(비디오는 그대로 남습니다. 다음에 이미지 버튼을 누르면 전부 새로 만듭니다.)' + (nVid ? `\n\n⚠ 영상이 있는 그룹 ${nVid}개는 영상의 첫 화면이 ① 칸·② 클립 칸에 그림처럼 계속 보입니다 — 영상까지 지우려면 비디오 메뉴의 🗑 를 누르세요.` : '') + '\n\n진행할까요?')) return;
    setStatus('이미지 삭제 중…');
    try { const d = await api.deleteImages({ styleId: styleId || null, imgEngine }); if (d) setDto(d); setStatus('이미지 삭제 완료' + (nVid ? ` — 영상이 있는 그룹 ${nVid}개는 영상 화면이 남아 있습니다(비디오 메뉴 🗑 로 지움)` : '')); }
    catch (e) { logline('이미지 삭제 오류: ' + e.message); setStatus('이미지 삭제 실패'); }
  }
  async function deleteVideosAll() {
    if (!uiConfirm('이 대본의 비디오 파일과 재활용 캐시를 모두 삭제합니다.\n(이미지는 그대로 남아 켄번스로 진행할 수 있습니다.)\n\n진행할까요?')) return;
    setStatus('비디오 삭제 중…');
    try { const d = await api.deleteVideos(); if (d) setDto(d); setStatus('비디오 삭제 완료'); }
    catch (e) { logline('비디오 삭제 오류: ' + e.message); setStatus('비디오 삭제 실패'); }
  }
  async function runBulk(shortsNum) {
    setStatus('일괄첨부 폴더 선택…');
    try { const d = await api.bulkAttach({ shortsNum }); setDto(d); setStatus('일괄첨부 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // ── 상단 버튼 = 큐 전체(현재 모드) ── 그 단계를 큐의 모든 대본에 순차 적용. 기존 단건 핸들러를 항목마다 재사용(안정).
  //   stage: 'tts' | 'image' | 'video' | 'imgvid'(이미지 전부 → 비디오). 대본 위 버튼은 그대로 그 대본만.
  async function runStageQueue(stage) {
    followNow();
    try { await api.setQueueSettings(currentSettings(), true, 'longform'); } catch (_) {} // 헤더값을 활성 항목에 반영
    const items = (queue && queue[mode] && queue[mode].items) || [];
    if (!items.length) { setStatus('대본을 먼저 여세요'); return; }
    const label = { tts: 'TTS', image: '이미지', video: '비디오', imgvid: '이미지→비디오', ttsimg: 'TTS→이미지', ttsimgvid: 'TTS→이미지→비디오' }[stage] || stage;
    // 이미지+비디오는 콜드스타트(ComfyUI 이미지↔비디오 모델 스왑) 최소화를 위해 '전 항목 이미지 → 전 항목 비디오' 2패스로.
    // (항목마다 이미지·비디오를 번갈아 하면 모델을 2×N번 다시 로드 → 배치로 묶어 스왑 1번.) 단일 stage 는 기존대로 1패스.
    const phases = stage === 'imgvid' ? ['image', 'video'] : stage === 'ttsimg' ? ['tts', 'image'] : stage === 'ttsimgvid' ? ['tts', 'image', 'video'] : [stage];   // ttsimgvid = 전 편 TTS → 전 편 이미지 → 전 편 비디오(v0.9.39)   // ttsimg = 전 편 TTS → 전 편 이미지(GPU 를 번갈아 쓰지 않게 · v0.7.72)
    // 📜 대본스타일 + 이 대본에 🎨 줄 없음 → 시작 전에 한 번 묻는다 — 고른 값은 🎨 줄 **없는** 대본에만(styleFallback · v0.9.64 · 다른 대본은 각자 🎨 줄)
    const qStyle = styleId || null; const qFb = {};
    if (stage !== 'tts' && qStyle === SCRIPT_STYLE_ID && !scriptStyleHit()) { const fb = await runStyleId(); if (fb === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; } qFb.styleFallback = fb; }
    queueAbortRef.current = false;                      // 새 큐 시작 — 지난 중단 기록 초기화
    try { if (api.uiBusy) api.uiBusy(true); } catch (_) {}   // 📥 대본 사이 틈에 자동 제작이 끼어들지 않게(끝에서 푼다)
    queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(items.length > 1);   // ⏸ 지난 예약 초기화 · 대본이 둘 이상일 때만 버튼을 보인다
    let stoppedAfter = 0;                                // ⏸ 「이번 편까지만」으로 멈추며 남긴 편수
    stageLoop: for (const ph of phases) {
      if (queueAbortRef.current || stoppedAfter) break;
      const plabel = { tts: 'TTS', image: '이미지', video: '비디오' }[ph] || ph;
      for (let k = 0; k < items.length; k++) {
        if (queueAbortRef.current) { logline(`⏹ 큐 ${plabel} 중단 — 남은 ${items.length - k}편은 건너뜁니다`); break; }
        if (queueStopAfterRef.current) { stoppedAfter = items.length - k; logline(`⏸ 큐 ${plabel} — 이번 편까지만 만들고 멈춥니다 (남은 ${stoppedAfter}편은 건너뜁니다)`); break; }
        const it = items[k];
        setStatus(`⚡ 큐 ${plabel} — ${k + 1}/${items.length}편…`);
        setStageRun({ id: it.id, phase: ph });
        // 실행시간은 각 실제 작업의 공통 진행 처리에서 기록합니다.
        // 🎬 화면(보는 대본)은 바꾸지 않는다 — __item 으로 그 대본의 제작 칸에서 돈다(v0.9.23). 응답 DTO 는 그 대본 것이라 화면에 넣지 않는다(보고 있으면 main 이 밀어 준다).
        try {
          // 🔀 목소리·배속은 **그 대본 채널**(v0.9.41 — 예전엔 헤더 채널 목소리로 모든 대본을 합성했다) · 그림 스타일은 main 이 같은 규칙(core/queue-channel)으로 정한다
          const _its = it.settings || {};
          const _sameCh = !_its.presetName || _its.presetName === presetName;
          if (ph === 'tts') { await api.ttsBuild({ __item: it.id, shortsNum: null, dry: false, presetName: _its.presetName || presetName || null, speed: (_sameCh ? ttsSpeed : (_its.ttsSpeed != null ? _its.ttsSpeed : ttsSpeed)) || null }); }
          if (ph === 'image') { await api.imageBuild({ __item: it.id, shortsNum: null, engine: imgEngine, styleId: qStyle, ...qFb, headerPresetName: presetName || null }); }
          if (ph === 'video' && videoEngine !== 'none') { await api.videoBuild({ __item: it.id, shortsNum: null, perItem: true /* 대본마다 자기 범위(저장값 → 도입부) — v0.5.73 */, engine: videoEngine, flowVideoModel, flowCount, imgEngine, styleId: qStyle, ...qFb, headerPresetName: presetName || null }); }
        } catch (e) { logline(`큐 ${plabel} 오류: ${e.message}`); queueAbortRef.current = true; break stageLoop; }

      }
    }
    setStageRun(null);
    try { const r = await api.selectQueueItem(null, 'longform'); if (r && r.dto) { setDto(r.dto); if (r.queue) setQueue(r.queue); } } catch (_) {} // 🎬 지금 보는 대본을 새로 받는다(화면을 옮기지 않는다 — 없는 id = 그대로)
    queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(false);
    try { if (api.uiBusy) api.uiBusy(false); } catch (_) {}
    setStatus(queueAbortRef.current ? `⏹ 큐 ${label} 중단됨` : stoppedAfter ? `⏸ 큐 ${label} — 이번 편까지 만들고 멈춤 (남은 ${stoppedAfter}편)` : `⚡ 큐 ${label} 완료`);
  }
  // 대본 위 통합 버튼 — 그 대본만: 이미지 전부 → 비디오.
  async function runImgVid(shortsNum) {
    followNow();
    if (!ensurePromptsFilled(shortsNum, { image: 'all', video: videoEngine === 'none' ? 'none' : 'range' })) return;
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    setStatus('이미지→비디오 생성중…');
    try {
      let d = await api.imageBuild({ shortsNum, engine: imgEngine, styleId: sid }); if (d) setDto(d);
      if (videoEngine !== 'none') { d = await api.videoBuild({ shortsNum, fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel, engine: videoEngine, flowVideoModel, flowCount, imgEngine, styleId: sid }); if (d) setDto(d); }
      setStatus('이미지→비디오 완료');
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 🎤+🖼 · 🎤+🖼+🎬 — 이 대본만(v0.9.39 · 로이). TTS 를 먼저 끝낸 뒤 이미지(→ 비디오) — 단계마다 이미 있는 것은 건너뛴다.
  async function runTtsImg(shortsNum, withVid = false) {
    followNow();
    if (!ensurePromptsFilled(shortsNum, { image: 'all', video: withVid && videoEngine !== 'none' ? 'range' : 'none' })) return;
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    const lbl = withVid ? 'TTS→이미지→비디오' : 'TTS→이미지';
    setStatus(`${lbl} 생성중…`);
    try {
      let d = await api.ttsBuild({ shortsNum, dry: false, presetName: presetName || null, speed: ttsSpeed || null }); if (d) setDto(d);
      d = await api.imageBuild({ shortsNum, engine: imgEngine, styleId: sid }); if (d) setDto(d);
      if (withVid && videoEngine !== 'none') { d = await api.videoBuild({ shortsNum, fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel, engine: videoEngine, flowVideoModel, flowCount, imgEngine, styleId: sid }); if (d) setDto(d); }
      setStatus(`${lbl} 완료`);
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  function runTtsImgVid(shortsNum) { return runTtsImg(shortsNum, true); }
  // ⚡ 만들기·✏ 렌더가 **같은 인자**를 쓴다 — 두 벌로 두면 한쪽만 고쳐져 조용히 갈라진다.
  function makeArgs(shortsNum) {
    return {
      shortsNum, engine: imgEngine, presetName: presetName || null, speed: ttsSpeed || null,
      captionStyle: capOverride(), captionMaxChars: effCap, styleId: styleId || null,
      fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel,
      dry: false, videoEngine, flowVideoModel, flowCount,
      aiNotice, // 사용자 선택(작업바 토글)
      outMode: effOutMode(),  // 전체 / 음성만 / 화면만 (화이트보드는 늘 전체)
      outTarget, // .vrew / ✏ 화이트보드 MP4
      openVrew: openEachVrew, // 📂 완성 후 열기(체크 해제 = 다 만들어도 열지 않는다)
      uploadAfter: uploadArg, // ⬆ 완성 후 업로드(null = 채널 설정대로)
    };
  }
  // ✏ 화이트보드는 음성·그림이 **둘 다** 있어야 만들어진다 → 출력 방식을 늘 「전체」로 본다
  //   (옛 ✏ 렌더 버튼이 서버에서 outMode:'full' 로 강제하던 것을 ⚡ 만들기로 옮겼다 — 2026-09-24 버튼 통일).
  function effOutMode() { return outTarget === 'whiteboard' ? 'full' : outMode; }
  // 이 완성 종류에 비디오 프롬프트가 필요한가 — 화이트보드는 그룹 이미지만 쓴다(비디오 단계를 건너뛴다).
  function needVideoPrompts() { return (outTarget === 'whiteboard' || videoEngine === 'none') ? 'none' : 'range'; }
  async function runMake(shortsNum) {
    const args = makeArgs(shortsNum);
    // ⚠ 「🎤 음성만」은 이미지를 만들지 않으므로 이미지 프롬프트를 요구하지 않는다(요구하면 못 만든다).
    const om = effOutMode();
    const _needImg = (om === 'audio') ? 'none' : 'all';
    const _needVid = (om === 'audio') ? 'none' : needVideoPrompts();
    if (!ensurePromptsFilled(shortsNum, { image: _needImg, video: _needVid })) return; // 만들기=전체 이미지 + 범위 i2v
    if (om !== 'audio') { const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; } args.styleId = sid; }
    const tgt = outTarget === 'whiteboard' ? '✏ 화이트보드 MP4' : outTarget === 'mp4' ? '.vrew → 🎬 유튜브 MP4' : '.vrew';
    setStatus(om === 'audio' ? '⚡ 음성만 제작중… (TTS→.vrew)'
      : om === 'visual' ? '⚡ 화면만 제작중… (이미지→.vrew · 음성은 Vrew 에서)'
      : outTarget === 'whiteboard' ? '⚡ 제작중… (TTS+이미지 → ✏ 화이트보드 렌더)'
      : `⚡ 전체 제작중… (TTS+이미지→영상→${tgt})`);
    try { const d = await api.makeAll(args); setDto(d); setStatus(`⚡ 완료 — ${tgt}`); }
    catch (e) { logline(e.message); setStatus(/제작 중단됨/.test(e.message) ? '⏹ 제작 중단됨 — 다시 만들면 이어서 진행합니다' : '⚠ 제작 미완료 — 로그를 확인하세요'); }
  }
  // ⚡ 만들기(통합) — 큐 대본이 1개면 그것만(.vrew 자동열기 등 기존 동작), 여러 개면 큐 전체 순차 제작.
  async function runMakeOrBatch() {
    try { if (api.uiBusy) await api.uiBusy(true); } catch (_) {}   // 📥 누르고 준비하는 동안(스타일 묻기 등) 자동 제작이 끼어들지 않게
    try {
      try { await api.setQueueSettings(currentSettings(), true, 'longform'); } catch (_) {} // 현재 헤더값을 활성 항목에 반영(채널은 열 때 값 유지)
      const L = (queue && queue.longform && queue.longform.items) || [];
      const total = L.length;
      if (total === 0) { setStatus('대본을 먼저 여세요'); return; }
      if (total === 1) return await runMake(null);  // 단일 대본 → makeAll(.vrew·폴더 자동열기)
      return await runBatchAll();                    // 여러 대본 → 큐 전체 순차
    } finally { try { if (api.uiBusy) api.uiBusy(false); } catch (_) {} }
  }
  // ⚡⚡ 큐 전체 순차 제작 — 각 대본은 자기 설정으로.
  async function runBatchAll() {
    const L = (queue && queue.longform && queue.longform.items) || [];
    const plan = [];
    // 이미 완료(done)된 항목은 제외 — 다시 만들지 않고 .vrew 도 다시 열지 않음(vrew 버튼으로 열면 됨).
    for (const it of L) {
      if (it && (it.status !== 'done' || !it.run?.completed)) plan.push({ mode: 'longform', id: it.id, settings: it.settings || null });
    }
    if (!plan.length) { setStatus('만들 대본이 없습니다 (모두 완료됨 — 다시 만들려면 해당 큐를 지우고 다시 여세요)'); return; }
    if (!ensurePromptsFilled(null, { image: effOutMode() === 'audio' ? 'none' : 'all', video: effOutMode() === 'audio' ? 'none' : needVideoPrompts() })) return; // 현재 표시 대본 기준 빈 프롬프트 검사 ('없음'·화이트보드는 i2v 불요)
    const batchStyle = styleId || null;   // 📜 대본스타일 — 지금 대본에 🎨 줄이 없으면 시작 전에 묻고, 고른 값은 🎨 줄 **없는** 대본에만(styleFallback · v0.9.64)
    const batchFb = {};
    if (effOutMode() !== 'audio') {
      if (styleId === SCRIPT_STYLE_ID && !scriptStyleHit()) { const fb = await runStyleId(); if (fb === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; } batchFb.styleFallback = fb; }
    }
    setStatus(`⚡⚡ 큐 순차 제작중… (${plan.length}개)`);
    queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(true);   // ⏸ 버튼을 보이고, 지난 예약은 초기화(main run-batch 도 시작 때 푼다)
    try { await api.setQueueSettings(currentSettings(), true, 'longform'); } catch (_) {} // 방금 고친 헤더(범위 등)를 지금 대본에 먼저 저장 — 디바운스 300ms 전에 눌러도 반영(v0.5.73)
    try {
      // 비디오·이미지 엔진은 헤더값(이번 실행 공통)으로 전달 — 큐 항목별 stale 값 무시(헤더 '없음'이면 전 대본 영상 없음)
      // 채널(presetName)·배속·AI고지도 함께 보낸다 — 항목에 저장된 값이 우선이고, **없을 때만** 이 헤더값이
      //   폴백으로 쓰인다. 안 보내면 서버가 getPreset(null)=기본 채널로 떨어져 **엉뚱한 목소리**로 합성된다
      //   (2026-08-31 실사고: 대본 4개를 한 번에 열면 마지막 1개만 presetName 이 저장돼 있었다).
      // 영상 범위는 공통으로 보내지 않는다 — main 이 대본마다 자기 범위(저장값 → 도입부)를 쓴다(v0.5.73).
      const r = await api.runBatch({ plan, common: { captionStyle: capOverride(), captionMaxChars: effCap, videoEngine, imgEngine, flowVideoModel, flowCount, styleId: batchStyle, ...batchFb, presetName: presetName || null, ttsSpeed: ttsSpeed != null ? ttsSpeed : null, outTarget, aiNotice, outMode: effOutMode(), uploadAfter: uploadArg }, openEach: openEachVrew });
      if (r && r.queue) setQueue(r.queue);
      if (r && r.dto) { setDto(r.dto); setFtitle(r.dto.fileTitle || ''); }
      setStatus(r && r.aborted ? '⏹ 제작 중단됨 — 다시 만들면 미완료 작업부터 이어갑니다' : r && r.failed ? '⚠ 제작 미완료 — 문제를 해결한 뒤 만들기를 누르면 이 작업부터 재개합니다' : r && r.stoppedEarly ? `⏸ 이번 편까지 만들고 멈춤 — 남은 ${r.remaining}편은 ⚡ 만들기를 다시 누르면 이어서 만듭니다` : '⚡⚡ 큐 제작 완료');
    } catch (e) { logline('큐 제작 오류: ' + e.message); setStatus('큐 제작 오류'); }
    finally { queueStopAfterRef.current = false; setStopAfter(false); setQueueBusy(false); }
  }
  // 📥 Vrew 에서 음성을 입혀 저장한 .vrew → 그 음성만 대본에 물려준다(.vrew 는 읽기만 한다).
  async function runImportVrewAudio() {
    if (!loaded) return;
    setStatus('📥 Vrew 음성 가져오는 중…');
    try {
      const r = await api.importVrewAudio({ shortsNum: null });
      if (!r || r.canceled) { setStatus(''); return; }
      if (r.dto) setDto(r.dto);
      const oks = (r.results || []).filter((x) => !x.error);
      const n = oks.reduce((a, x) => a + (x.injected || 0), 0);
      setStatus(oks.length ? `📥 문장 ${n}개에 Vrew 음성 연결` : '가져오기 실패 — 로그를 보세요');
    } catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 🔗 작업물 다시 연결 — 출력 폴더에 파일은 있는데 그룹·문장이 가리키지 않을 때(그림 media-N/NN · 음성은 .vrew 에서 글자로 맞춰)
  async function runRelinkWork() {
    if (!loaded) return;
    if (!(await uiConfirm('출력 폴더에 남아 있는 그림·영상·음성을 이 대본에 다시 연결합니다.\n\n· 그림·영상: 그룹 번호(media-N/01.png …)로 찾습니다\n· 음성: 음성이 없는 문장만, 출력 폴더의 .vrew 에서 글자로 맞춰 가져옵니다\n\n이미 연결된 것은 건드리지 않습니다. 계속할까요?'))) return;
    setStatus('🔗 작업물 다시 연결하는 중…');
    try {
      const r = await api.relinkWork();
      if (r && r.dto) setDto(r.dto);
      setStatus(r && r.ok ? `🔗 그림 ${r.images} · 영상 ${r.videos} · 음성 ${r.voices} 연결${r.voiceMissing ? ` · 음성 못 찾음 ${r.voiceMissing}` : ''} (Ctrl+Z 되돌리기)` : '다시 연결 실패 — 로그를 보세요');
    } catch (e) { logline('다시 연결 오류: ' + e.message); setStatus('다시 연결 오류'); }
  }
  // 💾 .vrew · 🎬 MP4 굽기 · ✏ 렌더 버튼은 **⚡ 만들기 하나로 통일**했다(로이 2026-09-24).
  //   ⚡ 만들기가 이미 만든 음성·이미지·영상은 건너뛰고(이어받기) ④ 완성의 선택(.vrew / ✏ 화이트보드 / 🎬 유튜브 MP4)대로
  //   끝을 낸다 → 세 버튼은 결과가 사실상 같았다. IPC(export-vrew · whiteboard-build)는 테스트·CLI 용으로 남긴다.
  async function attachAsset(shortsNum, groupNum) {
    setStatus('이미지/영상 첨부…');
    try { const d = await api.attachAsset({ shortsNum, groupNum }); setDto(d); setStatus('첨부 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  async function clearAsset(shortsNum, groupNum) {
    try { const d = await api.clearAsset({ shortsNum, groupNum }); setDto(d); setStatus('자산 삭제'); }
    catch (e) { logline('오류: ' + e.message); }
  }
  // ✏ 그림 고치기(Qwen · 로컬) — 지시문을 받아 그 그룹의 그림을 고친다. 원본은 지우지 않으므로 Ctrl+Z 로 되돌린다.
  async function runEditImg(shortsNum, groupNum) {
    followNow();
    const ins = await askName('✏ G' + groupNum + ' 그림 고치기 — 어떻게 고칠까요? (예: 여자의 검은 드레스를 짙은 초록색으로 바꿔 줘 · 나머지는 그대로 둡니다)', '');
    if (!ins || !String(ins).trim()) return;
    setStatus('G' + groupNum + ' 그림 고치는 중…');
    try { const d = await api.editGroupImage({ shortsNum, groupNum, instruction: String(ins).trim() }); setDto(d); setStatus('✏ 그림 고침 — 마음에 안 들면 Ctrl+Z'); }
    catch (e) { logline('오류: ' + e.message); setStatus('그림 고치기 실패'); }
  }
  // ⬆ 그룹 하나 업스케일(② 그룹 메뉴 · v1.0.61) — 영상이 있으면 영상, 없으면 그림 · 원본은 남는다(Ctrl+Z)
  async function runUpscale(shortsNum, groupNum) {
    followNow();
    setStatus(`G${groupNum} 업스케일 중…`);
    try { const d = await api.upscaleGroup({ shortsNum, groupNum }); if (d) setDto(d); setStatus(`⬆ G${groupNum} 업스케일 — 결과는 로그에서 · 마음에 안 들면 Ctrl+Z`); }
    catch (e) { logline('업스케일 오류: ' + e.message); setStatus('업스케일 실패'); }
  }
  async function runRegen(shortsNum, groupNum) {
    followNow();
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    setStatus(`G${groupNum} 이미지 재생성…`);
    try { const d = await api.regenGroup({ shortsNum, groupNum, styleId: sid, engine: imgEngine }); setDto(d); setStatus('재생성 완료'); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  // 그룹 단위 버튼 (PrimingFlow)
  // roll(Shift+클릭) 일 때만 시드를 갈아끼워 '다른 take' 를 뽑는다. 평소엔 **채널 시드 고정** —
  //   시드가 매번 달라지면 그 그룹만 톤이 달라져 한 영상 안에서 목소리가 바뀐 것처럼 들린다.
  async function runGroupTts(shortsNum, groupNum, roll = false) {
    followNow();
    setStatus(`G${groupNum} TTS…`);
    try { const d = await api.ttsGroup({ shortsNum, groupNum, presetName: presetName || null, speed: ttsSpeed || null, roll: !!roll }); setDto(d); setStatus(`G${groupNum} TTS 완료`); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  async function runGroupVid(shortsNum, groupNum) {
    followNow();
    const sid = await runStyleId(); if (sid === undefined) { setStatus('스타일을 고르지 않아 취소했습니다'); return; }
    setStatus(`G${groupNum} 비디오…`);
    try { const d = await api.videoGroup({ shortsNum, groupNum, engine: videoEngine, flowVideoModel, flowCount, imgEngine, styleId: sid }); setDto(d); setStatus(`G${groupNum} 비디오 완료`); }
    catch (e) { logline('오류: ' + e.message); setStatus('오류'); }
  }
  function playFrom(shortsNum, groupNum, start, tag, force) {
    if (!dto) return;
    const key = (tag === 'cursor' ? 'cursor:' : 'from:') + shortsNum + ':' + groupNum;
    if (!force && playerOpen && playKey === key) { stopPlayer(); return; }   // ■
    const pr = dto.projects.find((p) => p.shortsNum === shortsNum); if (!pr) return;
    const idx = pr.cuts.findIndex((c) => c.num === groupNum); if (idx < 0) return;
    playProjects([{ ...pr, cuts: pr.cuts.slice(idx) }], false, key, start || null); // 이 그룹(start 가 있으면 그 클립)부터 끝까지
  }
  // ⏱ 유튜브 타임스탬프 — TTS 길이 누적으로 챕터 목록을 만들어 창에 띄운다(편집 가능, 복사는 창에서).
  function openTimestamps() {
    if (!loaded) { setStatus('대본을 먼저 여세요'); return; }
    const d = tsBuild(dto);
    if (!d.text.trim()) { setStatus('타임스탬프를 만들 그룹이 없습니다'); return; }
    setTsData(d); setTsOpen(true);
  }
  async function copyTimestamps() {
    const text = (tsRef.current ? tsRef.current.value : (tsData && tsData.text)) || '';
    try { await navigator.clipboard.writeText(text); setStatus('⏱ 타임스탬프 복사됨 — 유튜브 설명글에 붙여넣으세요'); }
    catch (e) { logline('복사 실패: ' + e.message); setStatus('복사 실패'); }
  }
  const styleName = () => { const s = styles.find((x) => x.id === styleId); return s ? s.name : ''; };
  async function exportPrompts() {
    if (!dto) { setStatus('대본을 먼저 여세요'); return; }
    try {
      const text = await api.exportPrompts({ styleName: styleName() });
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {}
      setStatus(ok ? '📤 요청서 클립보드 복사 완료 — 웹 LLM에 붙여넣으세요' : '복사 실패');
    } catch (e) { logline('내보내기 오류: ' + e.message); }
  }
  // ✍ 프롬프트작성 — 빈 그룹의 이미지+i2v 프롬프트를 Claude API 로 채움(v0.7.94 — 옛 GPU Ollama).
  //   GPU 미연결(다른 PC·출장 등)이면 → 요청서를 클립보드에 복사하고 '붙여넣기' 창을 열어
  //   아무 LLM(챗GPT/클로드/제미나이…)에 붙여넣어 답을 받아 등록하는 수동 흐름으로 자동 전환.
  // ☑ 체크박스로 고른 그룹 번호(없으면 null = 전체) — 🔁 다시 쓰기·🔍 검수가 쓴다
  const pickedGroupNums = () => (chkSel && capSel && Array.isArray(capSel.items) && capSel.items.length ? [...new Set(capSel.items.map((x) => x.groupNum))].sort((a, b) => a - b) : null);
  // 🔁 이미지/영상 프롬프트 다시 쓰기(Claude API · v0.7.94) — 고른 그룹이 있으면 그 그룹만, 없으면 이미지 = 전체 · 영상 = 영상 범위/방식
  async function runRewritePrompts(kind) {
    if (!dto) { setStatus('대본을 먼저 여세요'); return; }
    const picked = pickedGroupNums();
    const what = kind === 'video' ? '영상(모션) 프롬프트' : '이미지 프롬프트';
    const scope = picked ? `고른 그룹 ${picked.length}개(G${picked.slice(0, 8).join('·G')}${picked.length > 8 ? '…' : ''})` : (kind === 'video' ? '영상 범위/방식의 그룹 전부' : '모든 그룹');
    if (!uiConfirm(`🔁 ${what}를 Claude API 로 새로 씁니다.\n대상: ${scope}\n\n지금 프롬프트는 덮어씁니다(Ctrl+Z 로 되돌리기). 그림·영상 파일은 그대로입니다.\n(Claude 충전금에서 요금이 빠집니다)`)) return;
    setImpBusy(true); setStatus(`🔁 ${what} 다시 쓰는 중… (Claude)`);
    try {
      const d = await api.generatePromptsApi({ mode: kind === 'video' ? 'video' : 'image', groups: picked || undefined, styleName: styleName(), fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel });
      setDto(d); setStatus(`🔁 ${what} 다시 쓰기 완료`);
    } catch (e) { const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); logline('🔁 다시 쓰기 실패: ' + m); setStatus(m); uiAlert('🔁 다시 쓰기 실패:\n' + m); }
    finally { setImpBusy(false); }
  }
  // 🔍 그림 검수(Claude 가 그림을 봄 · v0.7.94) — 문제 그림을 보여 주고, 고르면 「다시 그리기」 표시
  const [visionBusy, setVisionBusy] = useState(false);
  async function runVisionCheck() {
    if (!dto) { setStatus('대본을 먼저 여세요'); return; }
    const picked = pickedGroupNums();
    if (!uiConfirm(`🔍 그림을 Claude 가 직접 보고 글자·손가락·노출·시대 불일치 같은 문제를 찾습니다.\n대상: ${picked ? `고른 그룹 ${picked.length}개` : '그림이 있는 모든 그룹'}\n한 장 ≈ $0.01 안팎(추정 · Claude 충전금).\n\n보고만 하고, 다시 그릴지는 끝에 고릅니다.`)) return;
    setVisionBusy(true); setStatus('🔍 그림 검수 중… (Claude)');
    try {
      const r = await api.claudeVisionCheck({ groups: picked || undefined });
      if (r && r.dto) setDto(r.dto);
      const fl = (r && r.flagged) || [];
      if (!fl.length) { setStatus(`🔍 검수 끝 — ${r.checked}장 모두 문제 없음${r.failed ? ` · 실패 ${r.failed}장(로그)` : ''}`); return; }
      const redo = fl.filter((x) => !x.attached);
      const list = fl.map((x) => `G${x.num}${x.attached ? ' (첨부 그림 — 표시 안 함)' : ''}: ${x.issues.join(' · ')}`).join('\n');
      setStatus(`🔍 검수 끝 — ${r.checked}장 중 문제 ${fl.length}장`);
      if (redo.length && uiConfirm(`🔍 문제가 보인 그림 ${fl.length}장\n\n${list}\n\n${redo.length}개 그룹을 「다시 그리기」로 표시할까요?\n(그림 파일은 지우지 않습니다 · 🖼 이미지 생성/⚡ 만들기 때 새로 그립니다 · Ctrl+Z 되돌리기)`)) {
        const d = await api.claudeVisionMark({ groups: redo.map((x) => x.num) }); if (d) setDto(d);
        setStatus(`🔍 ${redo.length}개 그룹을 다시 그리기로 표시했습니다`);
      } else if (!redo.length) uiAlert(`🔍 문제가 보인 그림 ${fl.length}장(모두 첨부 그림)\n\n${list}`);
    } catch (e) { const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); logline('🔍 검수 실패: ' + m); setStatus(m); uiAlert('🔍 검수 실패:\n' + m); }
    finally { setVisionBusy(false); }
  }
  async function runMakePrompts() {
    if (!dto) { setStatus('대본을 먼저 여세요'); return; }
    setImpBusy(true); setStatus('✍ 빈 프롬프트 자동작성 중… (Claude)');
    try {
      const d = await api.generatePromptsApi({ mode: 'fill', styleName: styleName(), fromNum: parseInt(vidFrom, 10) || 1, toNum: parseInt(vidTo, 10) || 1, vidSel });
      setDto(d); setStatus('✍ 빈 프롬프트 작성 완료');
    } catch (e) {
      logline('프롬프트작성(Claude) 실패: ' + e.message);
      // Claude 키 없음·실패 → 복사·붙여넣기 방식으로 자동 전환 (요청서를 클립보드에 복사 + 붙여넣기 창 열기)
      let copied = false;
      try {
        const text = await api.exportPrompts({ styleName: styleName() });
        try { await navigator.clipboard.writeText(text); copied = true; } catch (_) {}
      } catch (_) {}
      setImpText('');
      setImpOpen(true);
      setStatus('Claude API 로 못 만들었습니다 — 복사·붙여넣기 방식으로 전환');
      uiAlert(
        'Claude API 로 프롬프트를 만들지 못했습니다(키가 없거나 오류 — 로그 참고).\n'
        + (copied ? '요청서를 클립보드에 복사해 두었습니다.\n' : '※ 자동 복사 실패 — 붙여넣기 창의 [📤 요청서 복사] 버튼을 누르세요.\n')
        + '\n[복사·붙여넣기로 프롬프트 만들기]\n'
        + '① 챗GPT·클로드·제미나이 등 아무 LLM에 붙여넣어 답을 받으세요.\n'
        + '② 받은 답 전체를 붙여넣기 창에 넣고 [붙여넣은 텍스트 적용]을 누르세요.'
      );
    }
    finally { setImpBusy(false); }
  }
  // 그룹 분할 — 10초 초과 그룹을 2개로(균형). 그림·영상은 두 그룹 모두에 유지(앞 그림을 뒤 그룹 끝까지 이어 깐다 · v0.5.87).
  // ⤒ 앞 그룹과 합치기 — 앞 그림을 이 그룹 끝까지 이어 쓴다(로이 2026-09-24 「어디부터 어디까지 같은 그림」).
  async function mergeGroup(shortsNum, groupNum) {
    try { const d = await api.mergeGroup({ shortsNum, groupNum }); setDto(d); setStatus(`⤒ G${groupNum} 을 G${groupNum - 1} 에 합쳤습니다 — G${groupNum - 1} 그림을 이어 씁니다`); }
    catch (e) { const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); logline('⤒ 합치기: ' + m); setStatus(m); }
  }
  // ♻ 큐가 비면 지난 큐가 있는지 본다(시작 직후 · 🆕 초기화 뒤 · 마지막 대본 제거 뒤)
  const _qEmpty = !(queue && queue.longform && queue.longform.items && queue.longform.items.length);
  useEffect(() => {
    if (!_qEmpty) { setLastQ(null); return; }
    let alive = true;
    api.lastQueueInfo().then((r) => { if (alive) setLastQ(r && r.count ? r : null); }).catch(() => {});
    api.backupList().then((r) => { if (alive) setCrashed(!!(r && r.crashed)); }).catch(() => {});
    return () => { alive = false; };
  }, [_qEmpty]);
  // ⏳ 대본이 바뀌면(열기·큐 선택) 화면의 그림·영상이 다 뜰 때까지 센다
  const _mlKey = dto && dto.projects && !isBk && !isRx ? (dto.fileTitle || '') + '|' + ((queue && queue[mode] && queue[mode].activeId) || '') : '';
  useEffect(() => {
    if (!_mlKey) { mediaLoadKeyRef.current = ''; return undefined; }   // 화면을 비우면 다음에 같은 대본을 열어도 다시 센다
    if (_mlKey === mediaLoadKeyRef.current) return undefined;
    mediaLoadKeyRef.current = _mlKey;
    mediaLoadHiddenRef.current = false;
    const t0 = performance.now();
    let shown = false, stop = false, timer = null;
    const scan = () => {
      const imgs = [...document.querySelectorAll('.cut img.thumb, #stageVisual img')];
      const vids = [...document.querySelectorAll('.cut video.thumb, #stageVisual video')];
      // 영상 = 첫 장면이 그려질 때(readyState 2) · 오류가 나도 끝난 것으로 센다(창이 영원히 안 닫히면 안 된다)
      const iDone = imgs.filter((e) => e.complete).length;
      const vDone = vids.filter((e) => e.readyState >= 2 || e.error || e.networkState === 3).length;
      const total = imgs.length + vids.length, done = iDone + vDone;
      const sec = (performance.now() - t0) / 1000;
      const st = { done, total, img: iDone, imgT: imgs.length, vid: vDone, vidT: vids.length, sec };
      if (total === 0 && sec < 1.5) return false;   // 아직 목록이 안 그려졌을 수 있다
      if (done >= total || sec > 90) {
        if (total > 0) { try { api.appendLog(`⏳ 그림·영상 불러오기 ${done}/${total}개 — ${sec.toFixed(1)}초${done < total ? ' (시간 초과 — 나머지는 뒤에서 계속 받습니다)' : ''}`); } catch (_) {} }
        setMediaLoad(null); return true;
      }
      if (!mediaLoadHiddenRef.current && (shown || sec > 0.4)) { shown = true; setMediaLoad(st); }
      return false;
    };
    const tick = () => { if (stop) return; if (!scan()) timer = setTimeout(tick, 250); };
    timer = setTimeout(tick, 120);
    return () => { stop = true; clearTimeout(timer); };
  }, [_mlKey]);
  // 🖼 그림 모양(채우기·반전·움직임) · 🏷 AI 고지 범위
  // ✂ 비디오 시작점 변경 창 — ② 그룹 썸네일 메뉴 「[ ] 비디오 시작점 변경」(target = 그 그림이 보이는 시간)
  const [vtrimDlg, setVtrimDlg] = useState(null);   // { sn, c, target }
  function openVtrim(sn, c, target) { if (c && c.videoPath) setVtrimDlg({ sn, c, target }); }
  async function setGroupLook(shortsNum, groupNum, patch) {
    try { const d = await api.setGroupLook({ shortsNum, groupNum, patch }); if (d) setDto(d); setStatus(patch && 'vtrim' in patch ? (patch.vtrim ? `✂ G${groupNum} 영상은 ${VLook.fmtVtrim(patch.vtrim)} 구간을 씁니다 (Ctrl+Z 되돌리기)` : `✂ G${groupNum} 영상을 처음부터 씁니다 (Ctrl+Z 되돌리기)`) : patch && 'vsound' in patch ? `🔊 G${groupNum} 소리 설정을 바꿨습니다 (Ctrl+Z 되돌리기)` : `🖼 G${groupNum} 그림 모양을 바꿨습니다 (Ctrl+Z 되돌리기)`); }
    catch (e) { logline('그림 모양 오류: ' + e.message); }
  }
  async function setAiRange(shortsNum, from, to, ask) {
    try {
      if (ask) {
        const v = await askName(`AI 고지를 보일 문장 범위 (1~${ask.n}, 예: 1-3)`, ask.cur || '1-3');
        if (v == null) return;
        const mm = String(v).match(/(\d+)\s*[-~–]\s*(\d+)/) || String(v).match(/^\s*(\d+)\s*$/);
        if (!mm) { setStatus('범위는 「1-3」처럼 적습니다'); return; }
        from = Number(mm[1]); to = Number(mm[2] || mm[1]);
      }
      const d = await api.setAiNoticeRange(from == null ? { shortsNum, clear: true } : { shortsNum, from, to });
      if (d) setDto(d);
      setStatus(from == null ? '🏷 AI 고지 — 채널 기본(5초 뒤 5초)' : `🏷 AI 고지 → 문장 ${from}~${to}`);
    } catch (e) { logline('AI 고지 범위 오류: ' + e.message); }
  }
  // 🖼 그림 적용 범위 — 막대 끌기·썸네일 메뉴 공통. 통째로 덮여 사라지는 그룹의 그림이 있으면 먼저 묻는다.
  async function setVisualRange(shortsNum, groupNum, from, to, ask) {
    try {
      if (ask) {
        const v = await askName(`G${groupNum} 그림을 쓸 문장 범위 (1~${ask.n}, 예: ${ask.gs}-${ask.ge})`, `${ask.gs}-${ask.ge}`);
        if (v == null) return;
        const mm = String(v).match(/(\d+)\s*[-~–]\s*(\d+)/) || String(v).match(/^\s*(\d+)\s*$/);
        if (!mm) { setStatus('범위는 「5-20」처럼 적습니다'); return; }
        from = Number(mm[1]); to = Number(mm[2] || mm[1]);
      }
      // 🖼 v0.5.47 — 늘려도 지우지 않는다(겹쳐 깐다) → 확인창이 필요 없다
      const d = await api.setVisualRange({ shortsNum, groupNum, from, to });
      if (d) setDto(d);
      setStatus(`🖼 G${groupNum} 그림 범위 → 문장 ${from}~${to}`);
    } catch (e) { logline('범위 변경 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  async function splitGroup(shortsNum, groupNum) {
    try { const d = await api.splitGroup({ shortsNum, groupNum }); setDto(d); setStatus('✂ 그룹 분할 — 그림·영상은 두 그룹 모두 그대로(뒤 그룹에 새 그림이 필요하면 그 그룹의 🔄)'); }
    catch (e) { logline('분할 오류: ' + e.message); uiAlert('분할 실패:\n' + e.message); }
  }
  // ✏ 그룹 이름(v0.7.74) — 그룹 머리의 이름을 누르거나 그룹 칸의 그룹을 더블클릭 → 이름 입력. 빈칸으로 되돌리려면 Ctrl+Z.
  async function renameGroup(sn, groupNum) {
    const pj = dto && dto.projects ? dto.projects.find((x) => x.shortsNum === sn) : null;
    const cut = pj && pj.cuts.find((x) => x.num === groupNum);
    if (!cut) return;
    const v = await askName(`G${groupNum} 그룹 이름 (유튜브 챕터 이름의 바탕 — 비워 둘 수는 없습니다 · 되돌리기 Ctrl+Z)`, cut.phase || '');
    if (v == null || v === (cut.phase || '')) return;
    try { const d = await api.setGroupTitle({ shortsNum: sn, groupNum, title: v }); if (d) setDto(d); setStatus(`✏ G${groupNum} 이름 → 「${v}」 (Ctrl+Z 되돌리기)`); }
    catch (e) { logline('그룹 이름 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // ✂ 클립 뒤에서 그룹 나누기(v0.7.71 · 브루 「씬 나누기」) — info = 그 클립 { n, groupNum, sentIdx } · 문장 가운데면 줄에서 문장도 나뉜다(main split-group-at)
  async function splitGroupAt(sn, info) {
    const PL = linesMap.get(sn); if (!PL || !info) return;
    const ls = PL.bySent.get(info.groupNum + ':' + info.sentIdx) || [];
    const after = ls.findIndex((l) => l.n === info.n);
    if (after < 0) return;
    setStatus('✂ 그룹 나누는 중…');
    try {
      const r = await api.splitGroupAt({ shortsNum: sn, at: { groupNum: info.groupNum, sentIdx: info.sentIdx, lines: ls.map((l) => ({ from: l.from, to: l.to })), after } });
      if (r && r.ok) { setDto(r.dto); setCapSel(null); setStatus(`✂ G${info.groupNum} 를 클립 ${info.n} 뒤에서 나눴습니다 → G${info.groupNum}·G${r.groupNum} (그림·영상은 앞 그룹 것을 뒤 그룹 끝까지 이어 씁니다 · 새 그림이 필요하면 G${r.groupNum} 의 🔄 · Ctrl+Z 되돌리기)`); }
      else clipErr(r, '그룹 나누기');
    } catch (e) { logline('그룹 나누기 오류: ' + e.message); clipErr(null, '그룹 나누기'); }
  }
  // ＋ 클립 추가(v0.7.72 · 브루 → v1.0.63 Vrew 동선) — 클립 사이에 마우스 → 「＋ 클립 추가」 → **그 자리에 점선 패널**(카드 넷: AI 목소리 · 빈 · 이미지 · 비디오).
  //   패널·입력 줄은 ② 칸 안(Cards → ClipAddInline)에 그려지고, 누른 것은 창 이벤트 'pm-clip-add' 로 여기에 온다(그룹 칸에 처리기를 줄줄이 넘기지 않으려고).
  //   · AI 목소리 = 그 자리에 입력 줄(「텍스트를 입력하시면…」 · 🎧 미리 듣기 · 확인 ↵) → 확인하면 그 클립 **뒤**에 새 문장(paste-clips 와 같은 길) + 그 문장 음성
  //   · 빈 클립 = 그 문장 뒤 5초 무음(clip-pad · s.padAfter — Vrew 「⏱ 1초」 다섯 칸) · 이미지·비디오 = 「이미지 • 비디오 클립 추가하기」 창(ClipMediaPick) → add-media-clip(file)
  const [clipAdd, setClipAdd] = useState(null);   // { sn, n, info, stage:'menu'|'voice' }
  const [clipMediaDlg, setClipMediaDlg] = useState(null);   // { sn, info, kind }
  function openClipAdd(sn, info) { setClipAdd((cur) => (cur && cur.sn === sn && cur.n === info.n && cur.stage === 'menu' ? null : { sn, n: info.n, info, stage: 'menu' })); }
  // 패널(카드 넷)이 열린 채 다른 곳을 누르면 닫는다 — 입력 줄(voice)은 ✕·Esc 로만(쓰던 글을 잃지 않게)
  useEffect(() => {
    if (!clipAdd) return undefined;
    const md = (e) => { if (clipAdd.stage !== 'menu') return; const t = e.target; if (t && t.closest && (t.closest('.clip-add-panel') || t.closest('[data-testid="clip-add"]'))) return; setClipAdd(null); };
    const kd = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { setClipAdd(null); } };
    document.addEventListener('mousedown', md, true); window.addEventListener('keydown', kd);
    return () => { document.removeEventListener('mousedown', md, true); window.removeEventListener('keydown', kd); };
  }, [clipAdd]);
  const clipAddAt = (m) => {
    const PL = linesMap.get(m.sn); const ls = (PL && PL.bySent.get(m.info.groupNum + ':' + m.info.sentIdx)) || [];
    const after = ls.findIndex((l) => l.n === m.info.n);
    return after < 0 ? null : { groupNum: m.info.groupNum, sentIdx: m.info.sentIdx, lines: ls.map((l) => ({ from: l.from, to: l.to })), after, last: after === ls.length - 1 };
  };
  const sentOfInfo = (sn, info) => { const pj = dto && dto.projects ? dto.projects.find((x) => x.shortsNum === sn) : null; const cut = pj && pj.cuts.find((x) => x.num === info.groupNum); return { cut, sent: cut && (cut.sentences || [])[info.sentIdx] }; };
  // 새 문장(편 전체 순번) → { groupNum, sentIdx }
  const sentRefOf = (d, sn, gi) => { const pj = d && d.projects ? d.projects.find((x) => x.shortsNum === sn) : null; if (!pj) return null; let o = 0; for (const c of pj.cuts) { const k = (c.sentences || []).length; if (gi < o + k) return { groupNum: c.num, sentIdx: gi - o }; o += k; } return null; };
  useEffect(() => {
    const h = async (e) => {
      const d = (e && e.detail) || {}; const m = clipAdd; if (!m) return;
      if (d.act === 'close') { setClipAdd(null); return; }
      if (d.act === 'voice') { setClipAdd({ ...m, stage: 'voice' }); return; }
      if (d.act === 'empty') { setClipAdd(null); addBlankClip(m); return; }
      if (d.act === 'image' || d.act === 'video') { setClipAdd(null); setClipMediaDlg({ sn: m.sn, info: m.info, kind: d.act }); return; }
      if (d.act === 'voice-ok') { setClipAdd(null); addVoiceClipText(m, d.text); return; }
      if (d.act === 'voice-pv') {
        const { sent } = sentOfInfo(m.sn, m.info);
        try {
          const r = await api.clipVoicePreview({ shortsNum: m.sn, text: d.text, speaker: (sent && sent.speaker) || null, presetName: presetName || null, speed: ttsSpeed || null });
          if (!r || !r.ok) setStatus('⚠ 미리 듣기: ' + ((r && r.error) || '음성을 만들지 못했습니다'));
          if (d.done) d.done(r && r.ok ? { ...r, url: media(r.path, String(Date.now())) } : null);
        } catch (er) { setStatus('⚠ 미리 듣기 오류: ' + er.message); if (d.done) d.done(null); }
      }
    };
    window.addEventListener('pm-clip-add', h);
    return () => window.removeEventListener('pm-clip-add', h);
  });
  // 🗣 AI 목소리 클립 — 쓴 글을 그 클립 뒤 새 문장으로 넣고(대본 .md 에도) 그 문장 음성을 만든다
  async function addVoiceClipText(m, text) {
    const at = clipAddAt(m); const { cut, sent } = sentOfInfo(m.sn, m.info);
    if (!at || !sent) return;
    const T = String(text || '').trim(); if (!T) return;
    try {
      const r = await api.pasteClips({ shortsNum: m.sn, at, chunks: [{ text: T, parts: [T], audio: null, dur: null, speaker: sent.speaker || null, isIntro: !!(cut && cut.isIntro) }] });
      if (!(r && r.ok)) { clipErr(r, '클립 추가'); return; }
      setDto(r.dto); setCapSel(null);
      const ref = sentRefOf(r.dto, m.sn, r.firstSentence);
      setStatus(`🗣 클립 ${m.info.n} 뒤에 AI 목소리 클립을 넣었습니다 — 음성을 만드는 중… (Ctrl+Z 되돌리기)`);
      if (!ref) return;
      try {
        const d2 = await api.ttsSentences({ shortsNum: m.sn, items: [ref], presetName: presetName || null, speed: ttsSpeed || null });
        if (d2) setDto(d2);
        setStatus(`🗣 AI 목소리 클립 — 음성까지 만들었습니다 (Ctrl+Z 되돌리기)`);
      } catch (er) { logline('AI 목소리 클립 음성 오류: ' + er.message); setStatus('⚠ 클립은 넣었지만 음성을 만들지 못했습니다 — 그 클립을 골라 🎤 로 다시 만드세요 (' + er.message + ')'); }
    } catch (e) { logline('클립 추가 오류: ' + e.message); clipErr(null, '클립 추가'); }
  }
  // ⏱ 빈 클립 — 그 문장 음성 뒤에 5초 무음(Vrew 「⏱ [·· 1초]」 다섯 칸 · 길이는 그 빈 클립을 눌러 바꾼다)
  async function addBlankClip(m) {
    const at = clipAddAt(m); if (!at) return;
    try {
      const r = await api.clipPad({ shortsNum: m.sn, items: [{ groupNum: m.info.groupNum, sentIdx: m.info.sentIdx }], sec: SCards.PAD.def, mode: 'add' });
      if (r && r.dto) setDto(r.dto);
      if (r && r.ok) setStatus(`⏱ 빈 클립 ${r.sec}초${at.last ? '' : ' — 문장 한가운데라 그 문장 끝 뒤에'} 넣었습니다 · 눌러서 길이를 바꿉니다 (Ctrl+Z 되돌리기)`);
      else setStatus('⚠ ' + ((r && r.error) || '빈 클립을 넣지 못했습니다'));
    } catch (e) { setStatus('⚠ 빈 클립 오류: ' + e.message); }
  }
  // 새로 만든 클립의 글 편집칸을 열고 자리표시 글을 통째로 골라 둔다(바로 쓰면 바뀐다)
  function openNewClipEditor(sn, sentIdx) {
    setTimeout(() => {
      const el = document.querySelector('.card[data-pr="' + sn + '"] .sblk[data-ord="' + (sentIdx + 1) + '"] .sblk-lines');
      // 🔴 el.click() 은 한 번 클릭(detail 0) = 선택만이다(로이 확정 2026-10-20) → 편집이 안 열려 「클립 추가 → 바로 쓰기」가 깨졌다(v0.9.95) — 편집 진입 = 두 번째 클릭(detail 2)으로 보낸다
      if (el) { try { el.scrollIntoView({ block: 'center' }); } catch (_) {} window.__pmSelAll = true; el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 2 })); }
    }, 350);
  }
  // 🖼 해설 카드(화면 전체) → 전용 클립 — ② 카드 표식을 누르면 main card-clip-make 가 그 문장들만의 새 그룹(그림 = 카드 그림)을 만든다(창 이벤트 — 그룹 칸에서 prop 을 줄줄이 넘기지 않으려고)
  useEffect(() => {
    const h = async (e) => {
      const d = (e && e.detail) || {};
      if (!uiConfirm('이 해설 카드를 전용 클립으로 만들까요?\n\n가리킨 문장들만 새 그룹이 되고, 그 그룹의 그림이 카드 그림(어두운 판 + 글)이 됩니다. .vrew·MP4·① 칸에 모두 나옵니다.\n(Ctrl+Z 로 되돌릴 수 있습니다)')) return;
      try {
        const r = await api.cardClipMake({ shortsNum: d.sn, line: d.line });
        if (r && r.ok) {
          if (r.dto) setDto(r.dto);
          setStatus(r.made ? `🖼 해설 카드 ${r.made}개를 전용 클립으로 만들었습니다 (Ctrl+Z 되돌리기)` : '🖼 만들 해설 카드가 없습니다');
          if (r.skipped && r.skipped.length) logline('⚠ 카드 클립 건너뜀: ' + r.skipped.join(' / '));
        } else setStatus('⚠ 카드 클립 만들기 실패: ' + ((r && r.error) || ''));
      } catch (er) { logline('카드 클립 오류: ' + er.message); setStatus('⚠ 카드 클립 만들기 오류'); }
    };
    window.addEventListener('priming-card-clip', h);
    return () => window.removeEventListener('priming-card-clip', h);
  }, []);
  // 🖼🎬 이미지 클립·비디오 클립 — 「이미지 • 비디오 클립 추가하기」 창에서 고른 파일(file 없음 = PC 에서 불러오기 대화상자)을 넣은 새 그룹(main add-media-clip)
  async function addMediaClipFile(m, kind, file) {
    const at = clipAddAt(m); if (!at) return;
    try {
      const r = await api.addMediaClip({ shortsNum: m.sn, kind, file: file || undefined, at: { groupNum: at.groupNum, sentIdx: at.sentIdx, lines: at.lines, after: at.after } });
      if (r && r.ok && r.canceled) { setStatus('이미지·비디오 클립 — 파일을 고르지 않아 취소했습니다'); return false; }
      if (r && r.ok) {
        setDto(r.dto); setCapSel(null);
        const k = r.kind || kind;
        setStatus(`${k === 'video' ? '🎬' : '🖼'} 클립 ${m.info.n} 뒤에 ${k === 'video' ? '비디오' : '이미지'} 클립 — 새 그룹 G${r.groupNum} 에 그 파일이 들어갔습니다 · 글을 고치고 🎤 로 음성을 만드세요 (Ctrl+Z 되돌리기)`);
        openNewClipEditor(m.sn, r.firstSentence);
        return true;
      }
      clipErr(r, '클립 추가'); return false;
    } catch (e) { logline('클립 추가 오류: ' + e.message); clipErr(null, '클립 추가'); return false; }
  }
  // ➕ 고른 그룹 바로 아래에 새 그룹(v0.7.71 · 브루 「씬 추가」) — 만든 뒤 새 문장을 바로 고치게 연다
  async function addGroupBelow(sn, groupNum) {
    try {
      const r = await api.addGroup({ shortsNum: sn, groupNum });
      if (r && r.ok) {
        setDto(r.dto); setCapSel(null);
        setStatus(`➕ G${groupNum} 아래에 새 그룹 G${r.groupNum} 을 만들었습니다 — 문장을 고치고 이미지 프롬프트를 쓰거나 그림을 넣으세요 (Ctrl+Z 되돌리기)`);
        openNewClipEditor(sn, r.firstSentence);
      } else clipErr(r, '그룹 추가');
    } catch (e) { logline('그룹 추가 오류: ' + e.message); clipErr(null, '그룹 추가'); }
  }
  // 제작 전 검사 — 빈 프롬프트 있으면 목록 팝업 + 진행 차단. (shortsNum=null → 전체)
  //   opts.image/video = 'all'|'range'|'none' — 어느 그룹에 그 프롬프트가 필요한지.
  //   i2v 는 '영상 범위(vidFrom~vidTo)' 그룹만 필요(롱폼=도입부만). 범위 밖은 영상 안 만드니 i2v 불요.
  function ensurePromptsFilled(shortsNum, opts = {}) {
    if (!dto) return false;
    const image = opts.image || 'all';
    const video = opts.video || 'range';
    const vf = parseInt(vidFrom, 10) || 1, vt = parseInt(vidTo, 10) || 1;
    const projs = dto.projects.filter((p) => shortsNum == null || p.shortsNum === shortsNum);
    const missing = [];
    for (const p of projs) {
      const inRange = vidMatcher(p.cuts, vidSel, vf, vt);   // 🎬 범위 또는 방식(홀수·짝수…)
      for (const c of p.cuts) {
        const needImg = image === 'all' || (image === 'range' && inRange(c.num));
        const needVid = video === 'all' || (video === 'range' && inRange(c.num));
        // 이미 이미지/영상이 첨부돼 있으면(hasVisual) 프롬프트가 없어도 생성 불필요 — 실제 생성 로직(hasVisual)과 기준을 맞춤.
        const hasVisual = !!(c.imagePath || c.videoPath);
        const hasImgSource = hasVisual || (c.imagePrompt && c.imagePrompt.trim()); // 이미지 or 이미지프롬프트
        const noImg = needImg && !hasVisual && (!c.imagePrompt || !c.imagePrompt.trim());
        // i2v 는 '이미지→영상'이라 이미지(또는 이미지프롬프트)만 있으면 videoPrompt 없어도 기본 모션으로 생성됨(선택 사항).
        //   → 이미지 소스가 아예 없을 때만 경고(그건 애초에 이미지 경고로 이미 잡힘).
        const noVid = needVid && !c.videoPath && !hasImgSource;
        if (noImg || noVid) missing.push(`${p.title} G${c.num}: ${[noImg ? '이미지' : null, noVid ? 'i2v' : null].filter(Boolean).join('·')} 없음`);
      }
    }
    if (missing.length) {
      uiAlert(`프롬프트가 비어 있어 진행할 수 없습니다.\n✍ 프롬프트작성 버튼으로 채운 뒤 다시 시도하세요.\n\n빈 그룹 ${missing.length}개:\n` + missing.slice(0, 20).join('\n') + (missing.length > 20 ? `\n…외 ${missing.length - 20}개` : ''));
      setStatus(`⛔ 빈 프롬프트 ${missing.length}개 — 진행 안 함`);
      return false;
    }
    return true;
  }
  async function applyImport() {
    const text = (impRef.current && impRef.current.value != null) ? impRef.current.value : impText;
    if (!text.trim()) { setStatus('붙여넣은 텍스트가 없습니다'); return; }
    setStatus('가져오기 적용 중…');
    try { const d = await api.importPrompts({ text }); setDto(d); setImpOpen(false); setStatus('가져오기 완료'); }
    catch (e) { logline('가져오기 오류: ' + e.message); setStatus('가져오기 실패'); }
  }
  async function resetProject() {
    const r = await api.resetProject();
    if (r && r.queue) setQueue(r.queue);
    setDto(null); setFtitle(''); setStatus('초기화됨 — 현재 모드 큐 비움');
    setAcctPage(false); setMenu('home');   // 초기화하면 늘 「홈」 탭부터(로이 2026-10-26)
  }
  async function saveProject() {
    try { const r = await api.saveProject(); setStatus('프로젝트 저장됨'); logline('저장: ' + r.file); }
    catch (e) { logline('오류: ' + e.message); }
  }
  async function loadProject() {
    const r = await api.loadProject(); if (!r) return;
    if (r.mode && r.mode !== mode) setMode(r.mode === 'book' ? 'book' : 'longform');
    setDto(r.dto); setFtitle(r.dto.fileTitle); if (r.queue) setQueue(r.queue);
    try { await api.setQueueSettings(currentSettings()); } catch (_) {} // 불러온 항목 설정 캡처
    setStatus(`${r.dto.projects.length}편 불러옴`);
  }
  // ── 이미지 스타일 편집 ─────────────────────────────
  async function refreshStyles() { try { const ss = await api.listStyles(); setStyles(ss || []); return ss || []; } catch { return []; } }
  async function copyStylePrompt(p) {
    try { await navigator.clipboard.writeText(p || ''); }
    catch (_) { try { const ta = document.createElement('textarea'); ta.value = p || ''; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); } catch (__) {} }
    setStatus('스타일 프롬프트 복사됨');
  }
  async function addStyle() {
    const name = (newStyle.name || '').trim(), prompt = (newStyle.prompt || '').trim();
    if (!name || !prompt) { setStatus('스타일 이름과 프롬프트를 모두 입력하세요'); return; }
    const r = await api.addStyle({ name, prompt });
    if (r) { setNewStyle({ name: '', prompt: '' }); await refreshStyles(); setStatus(`스타일 「${name}」 추가됨`); }
    else setStatus('스타일 추가 실패');
  }
  async function saveStyle(id, name, prompt) {
    const r = await api.updateStyle({ id, name: (name || '').trim(), prompt: (prompt || '').trim() });
    if (r) { await refreshStyles(); setStatus('스타일 저장됨'); } else setStatus('스타일 저장 실패');
  }
  async function deleteStyle(id, name) {
    if (!uiConfirm(`스타일 「${name}」 삭제할까요?`)) return;
    const ok = await api.removeStyle(id);
    if (ok) { if (styleId === id) setStyleId(''); await refreshStyles(); setStatus('스타일 삭제됨'); }
    else setStatus('스타일 삭제 실패');
  }
  async function moveStyle(id, direction) { const ok = await api.moveStyle({ id, direction }); if (ok) await refreshStyles(); }
  // ☁ 공용 스타일 동기화 — 스타일 목록은 **여러 PC 공용**이다(참조음성과 같은 서버).
  //   편집창을 열 때 한 번 맞춘다 → 다른 PC 가 만든 스타일이 바로 보인다. 실패하면 이 PC 것만 쓴다.
  async function syncStyles(showOk) {
    setStyleSync('☁ 공용 스타일 동기화 중…');
    try {
      const r = await api.syncStyles();
      setStyles((r && r.styles) || []);
      if (r && r.note) setStyleSync('⚠ ' + r.note);
      else setStyleSync(showOk ? '☁ 공용 스타일과 맞췄습니다 — 이 목록은 다른 PC 와 함께 씁니다.' : '');
    } catch (e) { setStyleSync('⚠ 동기화 오류: ' + e.message); }
  }
  async function openStyleEditor() { setStyleEditOpen(true); await syncStyles(false); loadStyleSamples(); }
  // 🎨 스타일 미리보기 그림(v0.9.30) — 저장·공유는 목소리 얼굴 저장소(종류 'style') · 그리기는 main 이 🖥 로컬 Qwen-Image 2.1 로만
  const [styleSamples, setStyleSamples] = useState({});
  const [sampleBusy, setSampleBusy] = useState(false);
  async function loadStyleSamples() { try { setStyleSamples((await api.styleSamples()) || {}); } catch (_) {} }
  useEffect(() => { loadStyleSamples(); const off = api.onStyleSampleDone ? api.onStyleSampleDone(() => loadStyleSamples()) : null; return () => { try { off && off(); } catch (_) {} }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  async function makeStyleSamples(ids, force) {
    setSampleBusy(true); setStyleSync('🖼 샘플 그리는 중… (🖥 로컬 Qwen-Image 2.1 · 스타일당 약 20초)');
    try {
      const r = await api.styleSampleMake({ ids, force });
      setStyleSync(r && r.ok ? `🖼 샘플 ${r.made}개 그림${r.failed ? ` · 못 그림 ${r.failed}개` : ''}${r.note ? ' — ' + r.note : ''}` : '⚠ 샘플을 못 그렸습니다 — ' + ((r && (r.error || (r.errors || [])[0])) || '로그를 보세요'));
    } catch (e) { setStyleSync('⚠ 샘플 그리기 오류: ' + e.message); }
    finally { setSampleBusy(false); loadStyleSamples(); }
  }
  async function pickStyleSample(id) { const r = await api.ttsFacePick({ engine: 'style', voice: id }); if (r && r.ok) loadStyleSamples(); else if (r && r.error) setStyleSync('⚠ ' + r.error); }
  async function clearStyleSample(id) { await api.ttsFaceClear({ engine: 'style', voice: id }); loadStyleSamples(); }
  // ── 발음사전(TTS 교정) ─────────────────────────────
  async function openDict() { try { const d = await api.dictList(); setDictRows(Array.isArray(d) ? d : []); setDictFilter(''); setDictNew({ source: '', pron: '' }); setDictOpen(true); setTimeout(() => { const e = document.querySelector('[data-testid="dict-new-src"]'); if (e) e.focus(); }, 60); } catch (e) { logline('발음사전 읽기 오류: ' + e.message); } }
  async function saveDict() {
    // 「새 단어 추가」 칸에 둘 다 적어 두고 ＋ 추가를 안 눌렀어도 잃지 않게 함께 저장한다
    const pend = { source: (dictNew.source || '').trim(), pron: (dictNew.pron || '').trim(), enabled: true };
    const rows = pend.source && pend.pron ? [pend, ...dictRows] : dictRows;
    const clean = rows.map((r) => ({ source: (r.source || '').trim(), pron: (r.pron || '').trim(), enabled: r.enabled !== false })).filter((r) => r.source && r.pron);
    const r = await api.dictSave(clean);
    if (r) { setDictRows(r); setDictOpen(false); setStatus('발음사전 저장됨 — 다음 TTS 변환부터 적용'); } else setStatus('발음사전 저장 실패');
  }
  function addDictRow() {   // 「새 단어 추가」 칸의 두 칸을 등록된 목록 맨 위에 넣고 칸을 비운 뒤 다시 입력 대기(둘 다 적어야 한다 · 같은 표기는 막지 않고 중복 표시만)
    const source = (dictNew.source || '').trim(), pron = (dictNew.pron || '').trim();
    if (!source || !pron) { setStatus(`📖 ${!source ? '대본 표기' : '발음 표기'}를 적어 주세요`); const e = document.querySelector(`[data-testid="${!source ? 'dict-new-src' : 'dict-new-pron'}"]`); if (e) e.focus(); return; }
    setDictFilter(''); setDictRows((rs) => [{ source, pron, enabled: true }, ...rs]); setDictNew({ source: '', pron: '' });
    setTimeout(() => { const g = document.querySelector('.dict-grid'); if (g) g.scrollTop = 0; const e = document.querySelector('[data-testid="dict-new-src"]'); if (e) e.focus(); }, 30);
  }
  function setDictRow(i, patch) { setDictRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r))); }
  function delDictRow(i) { setDictRows((rs) => rs.filter((_, j) => j !== i)); }
  function showPrompt(shortsNum, c, label) {
    // 편집 대상 = 대본 이미지/비디오 프롬프트(raw). 스타일은 생성 시 앞에 자동으로 붙는다(stylePfx 는 안내용).
    const st = styleId === SCRIPT_STYLE_ID ? scriptStyleHit() : styles.find((x) => x.id === styleId);
    const stylePfx = st && st.prompt ? st.prompt + ', ' : '';
    setPromptView({
      label, shortsNum, groupNum: c.num,
      styleName: st ? st.name : '없음', stylePfx,
      image: c.imagePrompt || '',   // 대본 이미지 프롬프트(편집)
      video: c.videoPrompt || '',   // 대본 비디오 프롬프트(편집)
      motion: c.motionNote || '',
    });
  }
  // 📝 팝업이 열려 있는 동안 '실제 전송 프롬프트'를 main 에서 계산해 표시(편집 중에도 300ms 디바운스로 갱신).
  //    편집칸은 **대본 원문(raw)** 그대로 유지 — 저장 시 대본이 오염되지 않게. 최종본은 읽기전용으로만 보여준다.
  useEffect(() => {
    if (!promptView) { setFinalPrompt(null); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      api.finalPromptPreview({
        styleId: styleId || null,
        imagePrompt: promptView.image || '',
        videoPrompt: promptView.video || '',
        motionNote: promptView.motion || '',
      }).then((r) => { if (!cancelled) setFinalPrompt(r || null); }).catch(() => {});
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptView && promptView.image, promptView && promptView.video, promptView && promptView.motion, styleId, promptView ? 1 : 0]);

  // 🤖 이 그룹의 프롬프트를 Claude API 로 다시 쓴다(v0.7.95) — 칸만 채운다(저장·생성은 로이가 누를 때) · 요청 칸의 글(선택)을 반영
  async function regenPromptView(kind) {
    if (!promptView || promptView.busy) return;
    const { shortsNum, groupNum, image, video, hint } = promptView;
    setPromptView((v) => (v ? { ...v, busy: kind } : v));
    setStatus(`🤖 G${groupNum} ${kind === 'video' ? '영상' : '이미지'} 프롬프트 다시 쓰는 중… (Claude)`);
    try {
      const r = await api.claudeRegenPrompt({ shortsNum, groupNum, kind, hint, image, video, styleName: styleName() });
      if (r && r.ok) {
        setPromptView((v) => (v && v.shortsNum === shortsNum && v.groupNum === groupNum ? { ...v, busy: '', [kind === 'video' ? 'video' : 'image']: r.text, fresh: kind } : v));
        setStatus(`🤖 새 ${kind === 'video' ? '영상' : '이미지'} 프롬프트를 칸에 넣었습니다 — 마음에 들면 「생성」 또는 「저장만」을 누르세요`);
      } else {
        setPromptView((v) => (v ? { ...v, busy: '' } : v));
        const m = (r && r.error) || '프롬프트를 만들지 못했습니다'; logline('🤖 프롬프트 재생성: ' + m); setStatus(m); uiAlert('🤖 프롬프트 재생성 실패:\n' + m);
      }
    } catch (e) {
      setPromptView((v) => (v ? { ...v, busy: '' } : v));
      const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); logline('🤖 프롬프트 재생성: ' + m); setStatus(m);
    }
  }
  // 수정한 프롬프트 저장(+선택적으로 이미지/비디오 재생성). regen: 'image' | 'video' | null(저장만)
  async function savePromptView(regen) {
    if (!promptView) return;
    const { shortsNum, groupNum, image, video } = promptView;
    try { const d = await api.setGroupPrompt({ shortsNum, groupNum, imagePrompt: image, videoPrompt: video }); if (d) setDto(d); setStatus('프롬프트 저장됨'); }
    catch (e) { logline('프롬프트 저장 오류: ' + e.message); return; }
    if (regen === 'image') { setPromptView(null); await runRegen(shortsNum, groupNum); }
    else if (regen === 'video') { setPromptView(null); await runGroupVid(shortsNum, groupNum); }
  }
  const [browserBusy, setBrowserBusy] = useState(false);   // 폴백 브라우저 설치 중
  async function installBrowser() {
    if (browserBusy) return;
    setBrowserBusy(true);
    setSettingsMsg('⬇ 브라우저(Chromium) 설치 중… 수백 MB 라 몇 분 걸립니다. 로그창에 진행이 나옵니다.');
    try {
      const r = await api.installBrowser();
      setSettingsMsg((r && r.ok ? '✅ ' : '❌ ') + ((r && r.message) || '알 수 없는 결과'));
    } catch (e) { setSettingsMsg('❌ ' + e.message); }
    setBrowserBusy(false);
  }
  async function saveUpCfg(patch) { try { setUpCfg(await api.setUpscaleConfig(patch)); } catch (e) { logline('업스케일 설정 오류: ' + e.message); } }
  async function saveGiCfg(patch) { try { setGiCfg(await api.setGeminiImageConfig(patch)); } catch (e) { logline('나노바나나 설정 오류: ' + e.message); } }
  async function saveGiKey(k) { try { await api.setGeminiKey(k || ''); setGiKey(k || ''); setStatus('🍌 나노바나나(이미지) Gemini 키 저장됨'); } catch (e) { logline('Gemini 키 저장 오류: ' + e.message); } }
  // ✏ 화이트보드 — 설정 저장 · 장면 계획(관문 A 만) · 렌더(관문 A→B→렌더)
  async function saveWbCfg(patch) {
    const next = { ...(wbCfg || {}), ...patch }; setWbCfg(next);
    try { const saved = await api.setWhiteboardConfig(patch); if (saved) setWbCfg(saved); } catch (e) { logline('화이트보드 설정 저장 오류: ' + e.message); }
  }
  async function showWhiteboardPlan() {
    try { await api.whiteboardPlan({ shortsNum: null }); } catch (e) { logline('장면 계획 오류: ' + e.message); }
  }
  // window.prompt 대체 — Electron 렌더러에서 prompt()가 미지원/예외라, 이름 입력을 모달로 받아 Promise 로 반환.
  // ➕ 삽입 — 그림·영상·오디오를 정한 클립(문장) 범위 동안(v0.5.54) · 🏷 채널 로고
  const [logoCfg, setLogoCfg] = useState({ on: false, path: '', size: 12, pos: null });   // pos = 채널 기본 자리 {x,y}(0..1) — ⚙ 채널편집 logoX·logoY
  const [aiCfg, setAiCfg] = useState({});   // 🏷 채널 AI 고지 설정 { text, unit, fromSec, toSec, fromClip, toClip, fmt, pos }
  // 🏷 ① 칸에서 AI 고지 고치기(v0.6.93 · 로이 「AI 고지문도 자막처럼」) — 누르면 글자칸 + 서식 막대 · 끌면 자리 · 저장 = 채널 aiNotice(이 채널 모든 영상)
  const [aiEdit, setAiEdit] = useState(false);
  const [aiPanel, setAiPanel] = useState(null);
  const [aiPop, setAiPop] = useState(null);   // 🏷 AI 고지 팝업(v0.7.33) — { x, y, range } · 열려 있는 동안 ① 칸에 고지를 늘 보여 바로바로 확인
  const [aiRangeReq, setAiRangeReq] = useState(null);   // 팝업 → 목록(Cards)의 AI 고지 범위 메뉴 열기 요청
  const [aiPopSel, setAiPopSel] = useState(null);   // 마지막으로 고른 9칸 자리 { h, v, x, y }
  const [aiDrag, setAiDrag] = useState(null);
  const aiSaveRef = useRef(null);
  const aiTaRef = useRef(null);
  const aiInside = (el) => !!(el && el.closest && el.closest('[data-testid=stage-ai-edit], [data-testid=cf-side-ai], [data-testid=ai-pop]'));
  function saveAiCfg(patch, msg) {
    if (!presetName) { setStatus('⚠ 채널을 먼저 고르세요'); return; }
    const name = presetName;
    setAiCfg((cur) => {
      const next = { ...cur, ...patch };
      if (aiSaveRef.current) clearTimeout(aiSaveRef.current);
      aiSaveRef.current = setTimeout(async () => {
        try { const r = await api.setAiNotice({ presetName: name, aiNotice: next }); if (r && r.ok === false) setStatus('⚠ ' + (r.error || 'AI 고지를 저장하지 못했습니다')); else setStatus(msg || `🏷 채널 「${name}」 AI 고지를 저장했습니다 — 이 채널의 모든 영상(.vrew·MP4)에 같은 모양 (Ctrl+Z 되돌리기)`); }
        catch (e) { logline('AI 고지 저장 오류: ' + e.message); }
      }, 350);
      return next;
    });
  }
  useEffect(() => {
    if (!aiEdit) return undefined;
    const down = (e) => {
      if (aiInside(e.target)) return;
      const el = aiTaRef.current; const v = String((el && el.value) || '').replace(/\s+/g, ' ').trim();
      if (v && v !== String(aiCfg.text || '').trim()) saveAiCfg({ text: v });
      setAiEdit(false); setAiPanel(null);
    };
    document.addEventListener('mousedown', down, true);
    return () => document.removeEventListener('mousedown', down, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiEdit, aiCfg]);
  const patchAiFmt = (p) => saveAiCfg({ fmt: CF.mergeAll(aiCfg.fmt, p) || undefined });
  function onAiDown(ev) {
    if (!wsOn || playerOpen || ev.button !== 0 || aiEdit) return;
    ev.preventDefault(); ev.stopPropagation();
    const st = ev.currentTarget.parentElement.getBoundingClientRect(), im = ev.currentTarget.getBoundingClientRect();
    const x0 = ev.clientX, y0 = ev.clientY, base = CF.aiNoticePos(aiCfg);
    let moved = false;
    const at = (e) => ({ x: Math.max(0, Math.min(0.98 - im.width / st.width, base.x + (e.clientX - x0) / st.width)), y: Math.max(0, Math.min(0.98 - im.height / st.height, base.y + (e.clientY - y0) / st.height)) });
    const move = (e) => { if (!moved && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 4) return; moved = true; setAiDrag(at(e)); };
    const up = (e) => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      if (!moved) { setAiDrag(null); setAiEdit({ w: im.width / st.width }); return; }   // 누르기만 = 고치기 · 보이던 고지의 폭(편집칸을 같은 폭으로 — 줄바꿈이 달라지지 않게)
      const p = at(e); setAiDrag(null);
      saveAiCfg({ pos: { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000 } }, `🏷 AI 고지를 옮겼습니다 — 채널 「${presetName}」 모든 영상(.vrew·MP4)에 이 자리`);
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  const curLogoSide = () => { const pj = curProject(); return (pj && pj.logoSide) === 'left' ? 'left' : 'right'; };
  // 🏷 로고 크기(채널 값) — ➕ 삽입 메뉴에서 바꾸면 곧바로 채널(⚙ 채널편집 📁 폴더의 크기)에 저장한다(v0.5.64 · 로이)
  const logoSaveRef = useRef(null);
  function setLogoSize(v) {
    const n = Math.max(4, Math.min(40, Math.round(Number(v) || 0)));
    if (!(Number(v) >= 4)) { setLogoCfg((c) => ({ ...c, size: v })); return; }   // 치는 중(빈칸·한 자리)은 저장하지 않는다
    setLogoCfg((c) => ({ ...c, size: n }));
    if (logoSaveRef.current) clearTimeout(logoSaveRef.current);
    const name = presetName;
    logoSaveRef.current = setTimeout(async () => {
      if (!name) return;
      try { await api.savePreset({ name, patch: { logoSize: n } }); setStatus(`🏷 채널 「${name}」 로고 크기 ${n}% (채널편집에도 같은 값 · 이 채널 모든 영상)`); }
      catch (e) { logline('로고 크기 저장 오류: ' + e.message); }
    }, 350);
  }
  // 📌 채널 기본 로고 자리 저장/해제(v0.7.71 · 로이) — 끌어 옮긴 자리를 채널(logoX·logoY %)에 남긴다 · pos=null → 해제
  async function saveChanLogoPos(pos) {
    if (!presetName) return;
    const px = pos ? Math.round(pos.x * 10000) / 100 : '', py = pos ? Math.round(pos.y * 10000) / 100 : '';
    try {
      await api.savePreset({ name: presetName, patch: { logoX: px, logoY: py } });
      setLogoCfg((c) => ({ ...c, pos: pos ? { x: Math.round(pos.x * 10000) / 10000, y: Math.round(pos.y * 10000) / 10000 } : null }));
      setStatus(pos ? `📌 채널 「${presetName}」 로고 기본 자리 — 왼쪽에서 ${Math.round(pos.x * 100)}% · 위에서 ${Math.round(pos.y * 100)}% (이 채널 모든 영상 · ⚙ 채널편집 📁 폴더에도 같은 값)` : `📌 채널 「${presetName}」 로고 기본 자리를 풀었습니다 — 기본(오른쪽 위)`);
    } catch (e) { logline('로고 기본 자리 저장 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // 🏷 끌어 옮긴 자리(v0.6.85) — 대본마다 logoPos {x,y} · logoDrag = 끄는 중의 자리(놓으면 main 에 저장)
  // 📇 정보 카드 ① 미리보기 — main(info-preview)이 렌더와 같은 계산으로 준 판 · 채널 옵션 「📇 정보 카드」가 켜진 채널만(꺼져 있으면 빈 목록)
  const [infoRev, setInfoRev] = useState(0);            // 고친 뒤 미리보기를 바로 다시 받는다
  const [infoPv, setInfoPv] = useState(null);
  const [infoDrag, setInfoDrag] = useState(null);       // { mi, dx, dy } — 끄는 중(스테이지 폭·높이 비율) · 놓은 뒤 새 미리보기가 올 때까지 유지
  useEffect(() => {
    if (!isLf || !dto || !presetName || !api.infoPreview) { setInfoPv(null); return undefined; }
    const pj = curProject(); if (!pj) return undefined;
    let dead = false;
    const tm = setTimeout(async () => {
      try { const r = await api.infoPreview({ shortsNum: pj.shortsNum, presetName }); if (!dead) { setInfoPv(r && r.ok && r.panels && r.panels.length ? r : null); setInfoDrag(null); } } catch (_) { if (!dead) { setInfoPv(null); setInfoDrag(null); } }
    }, 500);
    return () => { dead = true; clearTimeout(tm); };
  }, [dto, presetName, isLf, cursor && cursor.shortsNum, infoRev]);
  // 📜 화면 카드(해설·막간·병기·낱말) ① 미리보기 — main(screen-card-preview)이 MP4 와 같은 좌표(layoutOf)로 준 카드 · 대본 .md 가 바뀌면(dto) 다시 받는다
  const [cardPv, setCardPv] = useState(null);
  useEffect(() => {
    if (!isLf || !dto || !api.screenCardPreview) { setCardPv(null); return undefined; }
    const pj = curProject(); if (!pj) return undefined;
    let dead = false;
    const tm = setTimeout(async () => {
      try { const r = await api.screenCardPreview({ shortsNum: pj.shortsNum }); if (!dead) setCardPv(r && r.ok && r.cards && r.cards.length ? r.cards : null); } catch (_) { if (!dead) setCardPv(null); }
    }, 400);
    return () => { dead = true; clearTimeout(tm); };
  }, [dto, isLf, cursor && cursor.shortsNum]);
  // 📇 정보 카드 끌어 옮기기·글자 고치기(v0.8.8) — 둘 다 대본(.md)의 그 표시 줄만 바꾼다(자리 = 줄 끝 `@왼쪽위` · 글자 = 줄 안) → 렌더(MP4)도 같은 결과
  const [infoEdit, setInfoEdit] = useState(null);       // { mi, kind, ... } — 글자 고치기 창
  function onInfoDown(ev, p) {
    if (ev.button !== 0 || p.mi == null || !p.box) return;
    ev.preventDefault(); ev.stopPropagation();
    const st = ev.currentTarget.closest('.stage-info').getBoundingClientRect();
    const x0 = ev.clientX, y0 = ev.clientY; let moved = false;
    const at = (e) => ({ dx: (e.clientX - x0) / st.width, dy: (e.clientY - y0) / st.height });
    const move = (e) => { const d = at(e); if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) >= 3) moved = true; if (moved) setInfoDrag({ mi: p.mi, ...d }); };
    const up = async (e) => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      if (!moved) { setInfoDrag(null); return; }
      const d = at(e);
      // 🖱 놓은 자리 그대로(v0.8.13 · 로이 「위치 이동이 안 된다」 — 예전엔 네 자리로만 붙어 놓은 곳에 안 갔다)
      //   판 왼쪽 위 모서리를 화면 %(정수)로 → 대본 줄 끝 `@62,8`. 판 전체가 화면 안에 들게 자른다(렌더 placeBox 도 같은 규칙).
      const bw = p.box.w / 1920 * 100, bh = p.box.h / 1080 * 100;
      const x = Math.round(Math.max(0, Math.min(100 - bw, (p.box.x / 1920 + d.dx) * 100)));
      const y = Math.round(Math.max(0, Math.min(100 - bh, (p.box.y / 1080 + d.dy) * 100)));
      const pos = `${x},${y}`;
      try {
        const r = await api.infoEdit({ op: 'pos', mi: p.mi, pos });
        if (r && r.ok) { setStatus(r.same ? '📇 같은 자리입니다' : `📇 정보 카드를 옮겼습니다 — 왼쪽에서 ${x}% · 위에서 ${y}% (대본(.md)의 그 줄 끝에 @${pos} · 같은 장면의 판이 함께 옮겨집니다)`); setInfoRev((v) => v + 1); }
        else { setInfoDrag(null); setStatus('⚠ ' + ((r && r.error) || '자리를 옮기지 못했습니다')); }
        if (r && r.same) setInfoDrag(null);
      } catch (er) { setInfoDrag(null); logline('정보 카드 옮기기 오류: ' + er.message); }
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  async function onInfoDbl(ev, p) {
    ev.preventDefault(); ev.stopPropagation();
    if (p.mi == null) return;
    try {
      const r = await api.infoEdit({ op: 'read', mi: p.mi });
      if (!r || !r.ok) { setStatus('⚠ ' + ((r && r.error) || '표시 줄을 읽지 못했습니다')); return; }
      setInfoEdit({ mi: p.mi, kind: r.kind, wordsText: (r.words || []).join(' | '), text: r.text || '', title: r.title || '', rowsText: (r.rows || []).map((x) => x.join(' | ')).join('\n'), source: r.source || '', err: '' });
    } catch (er) { logline('정보 카드 읽기 오류: ' + er.message); }
  }
  async function saveInfoEdit() {
    const e = infoEdit; if (!e) return;
    const payload = e.kind === 'words' ? { words: e.wordsText.split('|') } : e.kind === 'check' ? { text: e.text } : { title: e.title, rows: e.rowsText.split('\n').map((l) => l.split('|')).filter((r) => r.some((c) => c.trim())), source: e.source };
    try {
      const r = await api.infoEdit({ op: 'text', mi: e.mi, payload });
      if (!r || !r.ok) { setInfoEdit({ ...e, err: (r && r.error) || '저장하지 못했습니다' }); return; }
      setInfoEdit(null); setInfoRev((v) => v + 1);
      if (r.numChanged) {
        setStatus('⚠ 숫자 변경 — 팩트시트 대조 필요');
        uiAlert('⚠ 카드의 숫자가 바뀌었습니다 — 팩트시트 대조 필요\n\n이전: ' + String(r.before || '').split('\n').join(' / ') + '\n이후: ' + String(r.after || '').split('\n').join(' / ') + '\n\n(발행 게이트를 다시 돌려 확인하세요.)');
      } else setStatus(r.same ? '📇 바뀐 글이 없습니다' : '📇 정보 카드 글을 고쳤습니다 — 대본(.md)의 그 표시 줄만 바꿨습니다');
    } catch (er) { setInfoEdit({ ...e, err: er.message }); }
  }
  const [logoDrag, setLogoDrag] = useState(null);
  const curLogoPos = () => { const pj = curProject(); return (pj && pj.logoPos) || null; };
  // 🏷 이 대본 로고 넣기/빼기(logoOver · 큐 일괄 v0.6.86) — 있으면 채널 켜기보다 이긴다(main overlay-layers.effLogo 와 같은 규칙)
  const curLogoOver = () => { const pj = curProject(); return (pj && pj.logoOver) || null; };
  // 🏷 켜기·그림 = core/overlay-layers.effLogo(.vrew 빌드와 같은 함수 — 채널 켜기 · 대본 logoOver 넣기/빼기)
  const effLogoCfg = () => {
    const base = { enabled: !!(logoCfg.on && logoCfg.path), path: logoCfg.path || '', size: (Number(logoCfg.size) || 12) / 100, pos: logoCfg.pos || null };
    const e = OL.effLogo(base, curProject());
    return e.enabled && e.path ? { ...logoCfg, on: true, path: e.path } : null;
  };
  // 🏷 자리 = 끌기 중 > overlay-layers.posOfLogo(대본 끌어 옮김 > ↖ > 채널 기본 자리 > 오른쪽 위) · 상자 = logoBox(가장자리 여백·화면 안으로 자르기)
  const [logoRatio, setLogoRatio] = useState(1);   // 로고 그림 가로/세로 — 아래 끝 자르기에 쓴다(logoBox 의 imgRatio)
  const stageLogo = (() => {
    const b = effLogoCfg(); if (!b) return null;
    const pos = logoDrag || OL.posOfLogo({ pos: b.pos }, curProject());
    const box = OL.logoBox({ side: curLogoSide(), size: (Number(b.size) || 12) / 100, imgRatio: logoRatio, canvasW: 1920, canvasH: 1080, pos });
    return { ...b, side: curLogoSide(), pos, box };
  })();   // 자리 = 끌기 중 > 대본 끌어 옮김 > ↖ > 채널 기본 자리(overlay-layers.posOfLogo 와 같은 규칙)
  // 🏷 롱폼 큐의 대본 모두에 로고 넣기/빼기 — 채널 설정(⚙ 채널편집)은 그대로
  async function setQueueLogo(mode) {
    const n = (queue && queue.longform && queue.longform.items.length) || 0;
    if (!n) { setStatus('⚠ 롱폼 큐에 대본이 없습니다'); return; }
    const what = mode === 'on' ? '로고를 넣습니다' : mode === 'off' ? '로고를 뺍니다' : '채널 설정대로 되돌립니다';
    if (!uiConfirm(`롱폼 큐에 올라온 대본 ${n}개 모두 ${what}.\n채널 설정(⚙ 채널편집의 로고)은 바뀌지 않습니다 — 이 대본들에만 적용됩니다.\n\n계속할까요?`)) return;
    try {
      let r = await api.setQueueLogo({ mode });
      if (r && r.needPath) {
        const pth = await api.pickFile({ filters: [{ name: '로고 그림', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
        if (!pth) { setStatus('로고 그림을 고르지 않아 취소했습니다'); return; }
        r = await api.setQueueLogo({ mode, path: pth });
      }
      if (r && r.ok) { if (r.dto) setDto(r.dto); setStatus(`🏷 롱폼 큐 대본 ${r.count}개 — ${what.replace(/니다$/, '었습니다').replace('넣습었', '넣었').replace('뺍었', '뺐').replace('되돌립었', '되돌렸')} (채널 설정은 그대로)`); }
      else setStatus('⚠ ' + ((r && r.error) || '로고를 바꾸지 못했습니다'));
    } catch (e) { logline('큐 로고 오류: ' + e.message); }
  }
  // ① 칸 로고 끌기 — 놓은 자리가 기본 자리(↗/↖) 근처면 그 자리로 붙는다(= 위치 칸 「오른쪽 위/왼쪽 위」)
  function onLogoDown(ev) {
    if (ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const pj = curProject(); if (!pj) return;
    const st = ev.currentTarget.parentElement.getBoundingClientRect(); const im = ev.currentTarget.getBoundingClientRect();
    const offX = ev.clientX - im.left, offY = ev.clientY - im.top, w = im.width / st.width, h = im.height / st.height;
    const x0 = ev.clientX, y0 = ev.clientY;
    const my = 0.025 * st.width / st.height;
    const at = (e) => {
      const x = Math.max(0, Math.min(1 - w, (e.clientX - offX - st.left) / st.width));
      const y = Math.max(0, Math.min(Math.max(0, 1 - h), (e.clientY - offY - st.top) / st.height));
      const near = (ax, ay) => Math.abs(x - ax) * st.width < 14 && Math.abs(y - ay) * st.height < 14;   // 화면 14px 안 = 붙기
      return { x, y, snap: near(1 - w - 0.025, my) ? 'right' : near(0.025, my) ? 'left' : null };
    };
    const move = (e) => { const p = at(e); setLogoDrag(p.snap ? null : { x: p.x, y: p.y }); };
    const up = async (e) => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      const p = at(e);
      if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 3) { setLogoDrag(null); return; }   // 누르기만 = 그대로
      try {
        if (p.snap) { await setLogoSide(p.snap); }
        else { const d = await api.setLogoPos({ shortsNum: pj.shortsNum, pos: { x: p.x, y: p.y } }); if (d) setDto(d); setStatus(`🏷 이 대본 로고를 옮겼습니다 — 왼쪽에서 ${Math.round(p.x * 100)}% · 위에서 ${Math.round(p.y * 100)}% (↗/↖ 를 고르면 제자리 · Ctrl+Z 되돌리기)`); }
      } catch (er) { logline('로고 옮기기 오류: ' + er.message); }
      setLogoDrag(null);
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  async function setLogoSide(side) {
    const pj = curProject(); if (!pj) return;
    try { const d = await api.setLogoSide({ shortsNum: pj.shortsNum, side }); if (d) setDto(d); setStatus(`🏷 이 대본 로고 → ${side === 'left' ? '↖ 왼쪽 위' : '↗ 오른쪽 위'} (Ctrl+Z 되돌리기)`); }
    catch (e) { logline('로고 위치 오류: ' + e.message); }
  }
  const [insMenu, setInsMenu] = useState(null);   // { sn, id, x, y } — 적용 범위 메뉴
  // 🎵 채널 배경음악 — 영상 전체(채널의 모든 영상). 구간만 넣을 땐 🎵 오디오 삽입
  const [bgmCfg, setBgmCfg] = useState({ on: false, path: '', volume: 15, ai: false, scope: 'all' });
  const [bgmMenu, setBgmMenu] = useState(null);   // 🎵 배경음악 더 보기 팝업 {x, y}(리본 1366px 한 줄을 지키려고 칸을 접었다)
  const bgmIsDir = !!bgmCfg.path && !/\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(String(bgmCfg.path));   // 폴더를 골랐나(🤖 AI 선곡은 폴더일 때만)
  async function saveBgm(patch) {
    const next = { ...bgmCfg, ...patch };
    setBgmCfg(next);
    if (!presetName) return;
    try {
      const vol = Math.max(0, Math.min(100, Number(next.volume) || 0));
      await api.savePreset({ name: presetName, patch: { bgmOn: !!next.on, bgmPath: next.path || '', bgmVolume: vol, bgmAi: !!next.ai, bgmScope: next.scope === 'intro' ? 'intro' : 'all' } });
      try { audUrlRef.current.delete('__bgm:' + presetName); } catch (_) {}   // ▶ 미리 듣기 곡을 다시 고르게
      setStatus(next.on && next.path ? `🎵 채널 「${presetName}」 배경음악 — ${String(next.path).split(/[\\/]/).pop()}${next.ai ? ' · 🤖 AI 선곡' : ''} · ${next.scope === 'intro' ? '도입부만' : '전체'} · 음량 ${vol}% (이 채널의 모든 영상)` : `🎵 채널 「${presetName}」 배경음악 끔`);
    } catch (e) { logline('배경음악 저장 오류: ' + e.message); }
  }
  // 🤖 지금 대본의 곡을 AI 가 다시 고른다(채널 폴더 · 결과는 대본 이름으로 기억 — 다음 만들기도 같은 곡)
  async function bgmAiRepick() {
    setStatus('🎵🤖 배경음악 고르는 중…');
    try {
      const r = await api.bgmAiPick({ presetName });
      if (r && r.ok) { try { audUrlRef.current.delete('__bgm:' + presetName); } catch (_) {} setStatus(`🎵🤖 이 대본 배경음악 → ${r.name}${r.why ? ` — ${r.why}` : ''}`); }
      else setStatus('🎵 ' + ((r && r.error) || 'AI 선곡 실패'));
    } catch (e) { logline('배경음악 AI 선곡 오류: ' + e.message); }
  }
  async function bgmPixabay() {
    setStatus('🔎 Pixabay 검색어 정하는 중…');
    try { const r = await api.bgmPixabaySearch({ presetName }); setStatus(r && r.keywords && r.keywords.length ? `🔎 Pixabay 음악 「${r.keywords.join(' ')}」 — 받은 곡은 배경음악 폴더에 넣으세요` : '🔎 Pixabay 음악 페이지를 열었습니다 — 받은 곡은 배경음악 폴더에 넣으세요'); }
    catch (e) { logline('Pixabay 찾기 오류: ' + e.message); }
  }
  async function pickBgm(dir) {
    const f = dir ? await api.pickDir() : await api.pickFile({ filters: [{ name: '음악', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] }] });
    if (f) saveBgm({ path: f, on: true });
  }
  function openInsMenu(sn, id, el) { const r = el.getBoundingClientRect(); setInsMenu({ sn, id, x: r.left, y: r.bottom + 4 }); }
  async function overlayOp(args) {
    try {
      const r = await api.overlayOp(args);
      if (r && r.dto) setDto(r.dto);
      if (r && r.error) setStatus('⚠ ' + r.error);
      return r;
    } catch (e) { logline('삽입 오류: ' + e.message); setStatus('⚠ ' + e.message); return null; }
  }
  // 지금 커서가 있는 클립 번호(② 칸 번호) — 「현재 클립」
  function curClip(sn) {
    const PL = linesMap.get(sn);
    const ln = PL && cursor && cursor.shortsNum === sn ? PL.list.find((x) => x.n === cursor.n) : null;
    return ln ? ln.n : 1;
  }
  function curProject() { return dto && dto.projects && (dto.projects.find((x) => cursor && x.shortsNum === cursor.shortsNum) || dto.projects[0]); }

  // ── 🧩 클립 도구 막대(v0.5.94 · 로이 2026-09-30 — Vrew: 클립을 고르면 그 위에 ✂ ⧉ 📋 🗑 · 2개 이상이면 ⊟ 클립 합치기 · 삽입 · 효과 · ⏩ · 목소리 수정) ──
  //   클립 = 자막 줄. 서버(main)는 문장마다 그 문장의 모든 줄과 고른 표시를 받아 음성까지 줄 경계에서 자르고 잇는다.
  const [clipBoard, setClipBoard] = useState(null);   // { chunks, n } — ⧉ 복사한 클립(글 + 음성 조각)
  const [clipTb, setClipTb] = useState(null);         // { left, top, hidden } — 막대 자리(고른 첫 클립 바로 위)
  const [clipMenu, setClipMenu] = useState(null);     // 'ins' | 'fx' | 'voice'
  // ☑ 막대는 **체크박스로 고른 클립**에만 뜬다(v0.7.80 로이 — 클립을 눌러 고르기만 해서는 안 뜬다) · 선택이 풀리면 같이 풀린다
  const [chkSel, setChkSel] = useState(false);
  // 🖱 클립 오른쪽 클릭 메뉴(Vrew 모양) — { x, y, sub: null|'sel'|'img'|'vid'|'fx', subY }
  const [clipCtx, setClipCtx] = useState(null);
  useEffect(() => { if (!capSel && chkSel) setChkSel(false); }, [capSel, chkSel]);
  // ② 칸에는 「체크박스로 골랐는가」(chk)를 얹어 준다 — 체크 표시는 체크박스로 고른 클립에만(번호·본문을 눌러 고른 클립은 선택 색만 · v0.7.82)
  const capSelV = useMemo(() => (capSel ? { ...capSel, chk: chkSel } : null), [capSel, chkSel]);
  const clipFocusRef = useRef(true);   // 마지막 마우스 누름이 클립(또는 클립 막대) 안이었나 — 아니면 Home/End 는 대본 처음·끝
  const groupNavRef = useRef(null);    // 🎞 그룹 칸 방향키 이동용 — 그룹 칸이 그릴 때마다 { step } 을 넣어 둔다
  useEffect(() => {
    const down = (ev) => { const t = ev.target; clipFocusRef.current = !!(t && t.closest && t.closest('.sent, .clip-tb')); };
    document.addEventListener('mousedown', down, true);
    return () => document.removeEventListener('mousedown', down, true);
  }, []);
  // 🎞 그룹 칸 체크 = ② 목록의 클립 선택(capSel)과 한 몸(v0.7.31 · Vrew 처럼) — 그룹의 클립이 모두 골라져 있으면 체크, 체크하면 그 클립들이 골라진다
  async function grpMerge(sn, nums) {
    // 체크한 그룹들을 큰 번호부터 앞 그룹에 합친다 — 이어진 여러 개는 맨 앞 그룹 하나로, 하나만 체크하면 앞(안 고른) 그룹에(⤒ 와 같다)
    const set = new Set(nums); const desc = [...set].sort((a, b) => b - a); let done = 0;
    for (const g of desc) {
      const lowestOfRun = !set.has(g - 1) && [...set].some((x) => x === g + 1);   // 이어진 묶음의 맨 앞 = 앵커 (자기는 합쳐지지 않는다)
      if (lowestOfRun) continue;
      try { const d = await api.mergeGroup({ shortsNum: sn, groupNum: g }); if (d) setDto(d); done++; }
      catch (e) { const m = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); logline('⤒ 그룹 합치기: ' + m); setStatus('⚠ ' + m + (done ? ` (${done}개는 합쳤습니다)` : '')); setCapSel(null); return; }
    }
    setCapSel(null);
    setStatus(`⤒ 그룹 ${done}개를 앞 그룹에 합쳤습니다 (Ctrl+Z 되돌리기)`);
  }
  async function grpDelete(sn, nums) {
    const PL = linesMap.get(sn); if (!PL) return;
    const items = PL.list.filter((l) => nums.includes(l.groupNum)).map((l) => ({ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }));
    if (!items.length) return;
    if (!window.confirm(`그룹 ${nums.map((g) => 'G' + g).join(', ')} 의 클립 ${items.length}개를 삭제합니다.
(대본 파일의 그 문장도 지워집니다 · Ctrl+Z 로 되돌릴 수 있습니다)`)) return;
    try {
      const r = await api.deleteClips(clipPayload({ shortsNum: sn, items }));
      if (r && r.ok) { setDto(r.dto); setCapSel(null); setStatus(`🗑 그룹 ${nums.length}개(클립 ${r.deleted}개) 삭제 (Ctrl+Z 되돌리기)`); }
      else clipErr(r, '그룹 삭제');
    } catch (e) { logline('그룹 삭제 오류: ' + e.message); clipErr(null, '그룹 삭제'); }
  }
  function clipSelOk() { return !!(capSel && capSel.mode === 'lines' && capSel.items && capSel.items.length && !sentEdit); }
  function clipTbOk() { return chkSel && clipSelOk(); }   // 도구 막대를 보일 조건 — 체크박스로 골랐을 때
  function clipPayload(sel) {
    const PL = linesMap.get(sel.shortsNum); const by = new Map();
    for (const it of sel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!by.has(k)) by.set(k, new Set()); by.get(k).add(it.n); }
    const sents = [];
    for (const [k, ns] of by) {
      const [g, si] = k.split(':').map(Number);
      const ls = (PL && PL.bySent.get(k)) || [];
      sents.push({ groupNum: g, sentIdx: si, lines: ls.map((l) => ({ from: l.from, to: l.to, sel: ns.has(l.n) })) });
    }
    return { shortsNum: sel.shortsNum, sents };
  }
  const clipErr = (r, what) => setStatus('⚠ ' + ((r && r.error) || what + '에 실패했습니다'));
  async function clipDelete() {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null);
    try {
      const r = await api.deleteClips(clipPayload(sel));
      if (r && r.ok) { setDto(r.dto); setCapSel(null); setStatus(`🗑 클립 ${r.deleted}개 삭제${r.goneGroups ? ` · 클립이 모두 지워진 그룹 ${r.goneGroups}개 사라짐` : ''} (Ctrl+Z 되돌리기)`); }
      else clipErr(r, '삭제');
    } catch (e) { logline('클립 삭제 오류: ' + e.message); clipErr(null, '삭제'); }
  }
  async function clipCopy(cut) {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null);
    try {
      const r = await api.copyClips(clipPayload(sel));
      if (!r || !r.ok) { clipErr(r, cut ? '잘라내기' : '복사'); return; }
      setClipBoard({ chunks: r.chunks, n: sel.items.length });
      if (cut) await clipDelete(); else setStatus(`⧉ 클립 ${sel.items.length}개 복사(글 + 음성) — 붙일 자리의 클립을 고르고 📋 (Ctrl+V)`);
    } catch (e) { logline('클립 복사 오류: ' + e.message); clipErr(null, '복사'); }
  }
  async function clipPaste() {
    if (!clipSelOk() || !clipBoard) return; const sel = capSel; setClipMenu(null);
    const last = [...sel.items].sort((a, b) => b.n - a.n)[0];
    const PL = linesMap.get(sel.shortsNum);
    const ls = (PL && PL.bySent.get(last.groupNum + ':' + last.sentIdx)) || [];
    const after = Math.max(0, ls.findIndex((l) => l.n === last.n));
    try {
      const r = await api.pasteClips({ shortsNum: sel.shortsNum, at: { groupNum: last.groupNum, sentIdx: last.sentIdx, lines: ls.map((l) => ({ from: l.from, to: l.to })), after }, chunks: clipBoard.chunks });
      if (r && r.ok) { setDto(r.dto); setCapSel(null); setStatus(`📋 클립 ${clipBoard.n}개 붙여넣기 — 고른 클립 뒤 · 음성도 함께 (Ctrl+Z 되돌리기)`); }
      else clipErr(r, '붙여넣기');
    } catch (e) { logline('붙여넣기 오류: ' + e.message); clipErr(null, '붙여넣기'); }
  }
  // ↕ 클립 끌어 옮기기(v0.7.69 · 로이) — 번호 칸을 잡고 끌어 다른 클립의 위·아래 절반에 놓는다.
  //   끈 클립이 체크(선택)돼 있으면 고른 클립 모두, 아니면 그 클립 하나만. 다른 그룹에 놓으면 그 그룹의 그림·영상을 쓴다(main move-clips).
  //   ⚡ 끄는 동안은 다시 그리지 않는다 — 표시는 DOM 클래스(drop-before/after · drag-src)로만(MemoCut 열쇠를 건드리지 않게).
  const clipDragRef = useRef(null);   // { sn, ns:Set, items, target:{n, before}, el, y, stop }
  function clipDragClear() {
    const d = clipDragRef.current; clipDragRef.current = null;
    if (d && d.stop) d.stop();
    document.body.classList.remove('clip-dragging');
    document.querySelectorAll('.sent.clip.drop-before, .sent.clip.drop-after, .sent.clip.drag-src').forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drag-src'));
  }
  function clipMove(op, sn, n, ev) {
    if (op === 'start') {
      clipDragClear();
      const PL = linesMap.get(sn); const l = PL && PL.list.find((x) => x.n === n);
      if (!l || sentEdit) return false;
      const inSel = capSel && capSel.mode === 'lines' && capSel.shortsNum === sn && capSel.items.some((x) => x.n === n);
      const items = inSel ? capSel.items : [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }];
      const d = { sn, items, ns: new Set(items.map((x) => x.n)), target: null, el: null, y: null };
      d.stop = dragAutoScroll(() => d.y);
      clipDragRef.current = d;
      document.body.classList.add('clip-dragging');
      // 끄는 클립 흐리게 — 처리기가 끝난 뒤(드래그 그림이 흐려지지 않게)
      setTimeout(() => { if (clipDragRef.current !== d) return; document.querySelectorAll('.card[data-pr="' + sn + '"] .sent.clip[data-ln]').forEach((el) => { if (d.ns.has(Number(el.getAttribute('data-ln')))) el.classList.add('drag-src'); }); }, 0);
      return true;
    }
    const d = clipDragRef.current;
    if (op === 'end') { clipDragClear(); return; }
    if (!d || sn !== d.sn) return;
    if (op === 'over') {
      d.y = ev.clientY;
      const el = ev.currentTarget;
      if (n == null || d.ns.has(n)) { if (d.el) d.el.classList.remove('drop-before', 'drop-after'); d.el = null; d.target = null; return; }
      ev.preventDefault();
      try { ev.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const r = el.getBoundingClientRect(); const before = ev.clientY < r.top + r.height / 2;
      if (d.el && d.el !== el) d.el.classList.remove('drop-before', 'drop-after');
      el.classList.toggle('drop-before', before); el.classList.toggle('drop-after', !before);
      d.el = el; d.target = { n, before };
      return;
    }
    if (op === 'drop') {
      ev.preventDefault();
      const t = d.target, items = d.items;
      clipDragClear();
      if (t) clipMoveTo(sn, items, t.n, t.before);
    }
  }
  async function clipMoveTo(sn, items, n, before) {
    const PL = linesMap.get(sn); const tl = PL && PL.list.find((x) => x.n === n);
    if (!tl) return;
    // 제자리(고른 클립이 이어져 있고 바로 앞·뒤에 놓음)면 아무것도 안 한다
    const ns = items.map((x) => x.n).sort((a, b) => a - b);
    if (ns[ns.length - 1] - ns[0] + 1 === ns.length && ((before && n === ns[ns.length - 1] + 1) || (!before && n === ns[0] - 1))) { setStatus('↕ 같은 자리입니다 — 옮기지 않았습니다'); return; }
    const ls = PL.bySent.get(tl.groupNum + ':' + tl.sentIdx) || [];
    const line = ls.findIndex((l) => l.n === n);
    try {
      const r = await api.moveClips({ ...clipPayload({ shortsNum: sn, items }), to: { groupNum: tl.groupNum, sentIdx: tl.sentIdx, lines: ls.map((l) => ({ from: l.from, to: l.to })), line, before: !!before } });
      if (r && r.ok) {
        setDto(r.dto); setCapSel(null);
        setStatus(`↕ 클립 ${r.moved}개를 옮겼습니다${r.groupNum ? ` → G${r.groupNum} (그림·영상은 G${r.groupNum} 것)` : ''}${r.goneGroups ? ` · 클립이 모두 빠진 그룹 ${r.goneGroups}개 사라짐` : ''} (Ctrl+Z 되돌리기)`);
      } else clipErr(r, '옮기기');
    } catch (e) { logline('클립 옮기기 오류: ' + e.message); clipErr(null, '옮기기'); }
  }
  async function clipMerge() {
    if (!clipSelOk() || capSel.items.length < 2) return; const sel = capSel; setClipMenu(null);
    try {
      const r = await api.mergeClips(clipPayload(sel));
      if (r && r.ok) { setDto(r.dto); setCapSel(null); setStatus(`⊟ 클립 ${sel.items.length}개를 한 클립으로 (Ctrl+Z 되돌리기)`); }
      else clipErr(r, '합치기');
    } catch (e) { logline('클립 합치기 오류: ' + e.message); clipErr(null, '합치기'); }
  }
  async function clipTts(roll) {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null);
    const items = []; const seen = new Set();
    for (const it of sel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    setStatus(roll ? '🎲 고른 클립 음성을 다른 톤으로 새로 뽑는 중…' : '🎤 고른 클립 음성을 다시 만드는 중…');
    try {
      const d = await api.ttsSentences({ shortsNum: sel.shortsNum, items, roll: !!roll, presetName: presetName || null, speed: ttsSpeed || null });
      if (d) setDto(d);
      setStatus(`${roll ? '🎲' : '🎤'} 고른 클립 음성 완료 (${items.length}문장)`);
    } catch (e) { logline('클립 음성 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // ⏩ 클립 배속(Lab) — 고른 클립이 든 문장 전체에 건다(문장 = 음성 한 개). 원본 음성은 그대로 · Ctrl+Z 한 번
  async function clipSpeedSet(speed) {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null);
    const items = []; const seen = new Set();
    for (const it of sel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    setStatus(`⏩ 클립 배속 ${speed}× 적용 중…`);
    try {
      const r = await api.clipSpeed({ shortsNum: sel.shortsNum, items, speed, presetName: presetName || null });
      if (r && r.dto) setDto(r.dto);
      setStatus(r && r.ok ? `⏩ 클립 배속 ${r.speed}× — 문장 ${items.length}개 (Ctrl+Z 되돌리기)` : '⚠ ' + ((r && r.error) || '배속 실패'));
    } catch (e) { logline('클립 배속 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // ✂ 무음 구간 줄이기(Lab · Vrew 「무음 구간 줄이기」) — 고른 클립 문장에만. maxSec: 0 = 이 클립은 안 줄임 · null = 채널 값으로
  async function clipQuietSet(maxSec, edge) {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null); setClipCtx(null);
    const items = []; const seen = new Set();
    for (const it of sel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    setStatus('✂ 무음 구간 줄이는 중…');
    try {
      const r = await api.clipQuiet({ shortsNum: sel.shortsNum, items, maxSec, edge: !!edge, presetName: presetName || null });
      if (r && r.dto) setDto(r.dto);
      setStatus(r && r.ok ? (r.reset ? '✂ 채널 값으로 되돌렸습니다' : maxSec > 0 ? `✂ 무음 구간 줄임 — 문장 ${items.length}개 · 쉼 ${r.cut || 0}곳 · ${Math.abs(r.removedSec || 0).toFixed(1)}초 짧아짐 (Ctrl+Z 되돌리기)` : '✂ 이 클립은 쉼을 줄이지 않습니다') : '⚠ ' + ((r && r.error) || '무음 구간 줄이기 실패'));
    } catch (e) { logline('무음 구간 줄이기 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // ✂ 클립 나누기 — 고른 첫 클립의 자막 칸을 열어 준다(나눌 자리에 커서를 놓고 Enter = 기존 문장 나누기)
  function clipSplitHere() {
    if (!clipSelOk()) return; const first = [...capSel.items].sort((a, b) => a.n - b.n)[0]; const sn = capSel.shortsNum;
    setClipMenu(null); setClipCtx(null);
    if (openEditAt(sn, first.n, undefined, 'end')) setStatus('✂ 나눌 자리에 커서를 놓고 Enter 를 누르세요 (Esc = 취소)');
  }
  // #️⃣ 번호로 선택 — "1-5, 8, 10~12" 같은 글을 번호 목록으로
  function parseNumSpec(txt) {
    const out = new Set();
    for (const part of String(txt || '').split(/[,\s]+/).filter(Boolean)) {
      const m = /^(\d+)\s*[-~]\s*(\d+)$/.exec(part);
      if (m) { let a0 = +m[1], b0 = +m[2]; if (a0 > b0) [a0, b0] = [b0, a0]; for (let i = a0; i <= b0 && out.size < 100000; i++) out.add(i); }
      else if (/^\d+$/.test(part)) out.add(+part);
      else return null;   // 알 수 없는 글자 — 통째로 거부
    }
    return out;
  }
  const [selByNum, setSelByNum] = useState(null);   // { kind: 'clip' | 'scene', text }
  function openSelByNum(kind) { setClipCtx(null); setSelByNum({ kind, text: '' }); }
  function applySelByNum() {
    if (!selByNum) return;
    const sn = capSel && capSel.shortsNum; const PL = sn != null ? linesMap.get(sn) : null;
    const want = parseNumSpec(selByNum.text);
    if (!PL || !PL.list.length) { setSelByNum(null); return; }
    if (!want || !want.size) { setStatus('⚠ 번호를 「1-5, 8」 처럼 적어 주세요'); return; }
    const list = PL.list.filter((x) => (selByNum.kind === 'scene' ? want.has(x.groupNum) : want.has(x.n)));
    setSelByNum(null);
    if (!list.length) { setCapSel(null); setStatus(`고른 ${selByNum.kind === 'scene' ? '씬' : '클립'} 번호에 맞는 클립이 없습니다`); return; }
    const mk = (x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to });
    setCapSel({ shortsNum: sn, mode: 'lines', items: list.map(mk), anchorN: list[0].n }); setChkSel(true);
    setStatus(`${selByNum.kind === 'scene' ? '씬' : '클립'} 번호로 클립 ${list.length}개를 골랐습니다`);
  }
  // ⊞ 선택한 클립으로 새 씬 만들기 — 같은 그룹 안의 이어진 클립을 앞·뒤에서 잘라 그룹(씬) 하나로(기존 그룹 나누기 두 번 · 뒤쪽 먼저)
  async function clipNewScene() {
    if (!clipSelOk()) return; const sel = capSel; setClipCtx(null);
    const sn = sel.shortsNum; const PL = linesMap.get(sn); if (!PL) return;
    const items = [...sel.items].sort((x, y) => x.n - y.n);
    if (new Set(items.map((x) => x.groupNum)).size !== 1) { setStatus('⚠ 한 그룹(씬) 안의 클립만 새 씬으로 만들 수 있습니다'); return; }
    const inG = PL.list.filter((l) => l.groupNum === items[0].groupNum).sort((x, y) => x.n - y.n);
    const i0 = inG.findIndex((l) => l.n === items[0].n), i1 = inG.findIndex((l) => l.n === items[items.length - 1].n);
    if (i0 < 0 || i1 < 0 || i1 - i0 + 1 !== items.length) { setStatus('⚠ 이어진 클립만 새 씬으로 만들 수 있습니다'); return; }
    const last = inG[i1], before = i0 > 0 ? inG[i0 - 1] : null, hasAfter = i1 + 1 < inG.length;
    if (!before && !hasAfter) { setStatus('이미 이 클립들이 한 씬입니다'); return; }
    if (hasAfter) await splitGroupAt(sn, { groupNum: last.groupNum, sentIdx: last.sentIdx, n: last.n });
    if (before) await splitGroupAt(sn, { groupNum: before.groupNum, sentIdx: before.sentIdx, n: before.n });
    setStatus('⊞ 고른 클립을 새 씬(그룹)으로 만들었습니다 (Ctrl+Z 되돌리기)');
  }
  // ✨ AI 이미지 자동삽입 — 고른 클립이 든 그룹의 그림을 AI 로(기존 「AI 이미지 G」 와 같은 일을 그룹마다)
  async function clipAiAuto() {
    if (!clipSelOk()) return; const sel = capSel; setClipCtx(null);
    const gs = [...new Set(sel.items.map((x) => x.groupNum))].sort((x, y) => x - y);
    if (gs.length > 1 && !uiConfirm(`고른 클립이 든 그룹 ${gs.length}개(G${gs.join(', G')})의 그림을 AI 로 만듭니다(유료 도구면 요금이 듭니다). 계속할까요?`)) return;
    for (const g of gs) { await runRegen(sel.shortsNum, g); }
  }
  // 🖼 무료 이미지·비디오 — 지금 고른 클립의 그룹에 스톡 찾기 창을 연다
  function openStockForSel(kind) {
    const cg = clipGroup(); if (!cg) return;
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === cg.sn) : null; const c = pr ? pr.cuts.find((x) => x.num === cg.g) : null;
    setClipCtx(null);
    setStockDlg({ shortsNum: cg.sn, groupNum: cg.g, intro: !!(c && c.isIntro), kind });
  }
  // ▤ 전체 자막 복사하기 — 이 대본의 모든 클립 글을 줄마다 한 줄씩 클립보드로
  async function copyAllCaptions() {
    const sn = capSel && capSel.shortsNum; const PL = sn != null ? linesMap.get(sn) : null; setClipCtx(null);
    if (!PL || !PL.list.length) return;
    const txt = PL.list.map((l) => l.t).join('\n');
    try { await navigator.clipboard.writeText(txt); setStatus(`▤ 자막 ${PL.list.length}줄을 복사했습니다`); } catch (e) { setStatus('⚠ 복사하지 못했습니다: ' + e.message); }
  }
  function clipPlay() { if (!clipSelOk()) return; const first = [...capSel.items].sort((a, b) => a.n - b.n)[0]; setClipMenu(null); playFromCursor({ shortsNum: capSel.shortsNum, n: first.n }, true); }
  async function clipInsertFile() {
    if (!clipSelOk()) return; const sel = capSel; setClipMenu(null);
    const ns = sel.items.map((x) => x.n); const a = Math.min(...ns), b = Math.max(...ns);
    const r = await overlayOp({ shortsNum: sel.shortsNum, op: 'add' });   // 그림·영상·오디오 무엇이든
    if (r && r.ok && r.id) await insRange(sel.shortsNum, r.id, a, b);
  }
  function clipGroup() { if (!clipSelOk()) return null; const first = [...capSel.items].sort((a, b) => a.n - b.n)[0]; return { sn: capSel.shortsNum, g: first.groupNum }; }
  function clipSoon(t) { setClipMenu(null); setClipCtx(null); setStatus(`「${t}」은(는) 준비 중입니다 — 다음 판에서 만듭니다`); }
  // 🖱 클립 오른쪽 클릭 메뉴(v0.7.80 · Vrew) — 클립 어디서나. 안 고른 클립이면 그 클립 하나를 고른다(막대는 안 띄움 — 체크박스만).
  //   고치는 중인 글칸·입력칸에서는 기본 메뉴(복사·붙여넣기)를 그대로 둔다.
  const clipCtxOpenRef = useRef(null);
  clipCtxOpenRef.current = (ev) => {
    if (!wsOn || ev.defaultPrevented) return;
    const t = ev.target; if (!t || !t.closest) return;
    const row = t.closest('main.pane2 .sent.clip[data-ln]'); if (!row) return;
    if (t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
    const card = row.closest('.card[data-pr]'); const sn = card ? Number(card.getAttribute('data-pr')) : (cursor && cursor.shortsNum);
    const PL = sn != null ? linesMap.get(sn) : null; if (!PL) return;
    const n = Number(row.getAttribute('data-ln')); const l = PL.list.find((x) => x.n === n); if (!l) return;
    ev.preventDefault();
    if (!sentEdit) {
      const inSel = capSel && capSel.mode === 'lines' && capSel.shortsNum === sn && capSel.items.some((x) => x.n === n);
      if (!inSel) { setCapSel({ shortsNum: sn, mode: 'lines', items: [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: l.n }); setChkSel(false); userCursor({ shortsNum: sn, n }); }
    }
    clipFocusRef.current = true; setClipMenu(null);
    setClipCtx({ x: ev.clientX, y: ev.clientY, sub: null, subY: 0 });
  };
  useEffect(() => {
    const h = (ev) => { if (clipCtxOpenRef.current) clipCtxOpenRef.current(ev); };
    document.addEventListener('contextmenu', h);
    return () => document.removeEventListener('contextmenu', h);
  }, []);
  /** 클립 선택 하위 메뉴 — 현재 클립 · 전체 · 홀수 · 짝수 · 선택 반전 */
  function ctxSelect(kind) {
    setClipCtx(null);
    const sn = capSel && capSel.shortsNum; const PL = sn != null ? linesMap.get(sn) : null; if (!PL || !PL.list.length) return;
    const mk = (x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to });
    const cur = new Set(clipSelOk() ? capSel.items.map((x) => x.n) : []);
    const first = [...cur].sort((a, b) => a - b)[0];
    let list;
    if (kind === 'cur') list = PL.list.filter((x) => x.n === first);
    else if (kind === 'all') list = PL.list;
    else if (kind === 'odd') list = PL.list.filter((x) => x.n % 2 === 1);
    else if (kind === 'even') list = PL.list.filter((x) => x.n % 2 === 0);
    else if (kind === 'voice') list = PL.list.filter((x) => { const s = capSentence(sn, x.groupNum, x.sentIdx); return !!(s && s.audio); });   // AI 목소리(음성)가 이미 있는 클립
    else list = PL.list.filter((x) => !cur.has(x.n));   // 반전
    if (!list.length) { setCapSel(null); setStatus('고른 클립이 없습니다'); return; }
    setCapSel({ shortsNum: sn, mode: 'lines', items: list.map(mk), anchorN: list[0].n }); setChkSel(true);
    setStatus(`클립 ${list.length}개를 골랐습니다`);
  }
  async function insertMedia(kind, ev) {
    const pj = curProject(); if (!pj) return;
    const rect = ev && ev.currentTarget ? ev.currentTarget.getBoundingClientRect() : null;
    const r = await overlayOp({ shortsNum: pj.shortsNum, op: 'add', kind });   // 기본 = 전체 클립
    if (r && r.ok && r.id) {
      setStatus(`➕ ${({ image: '그림', video: '영상', audio: '오디오' })[kind]}을 전체 클립에 넣었습니다 — 적용 범위를 고르세요${kind === 'audio' ? '' : ' · ① 칸에서 끌어 옮기고 모서리로 크기'} (Ctrl+Z 되돌리기)`);
      setInsMenu({ sn: pj.shortsNum, id: r.id, x: rect ? rect.left : 200, y: rect ? rect.bottom + 4 : 120 });
    }
  }
  async function insRange(sn, id, from, to, ask) {
    if (ask) {
      const n = ask.n;
      const v = await askName(`적용 범위 — 클립 번호 (1~${n}, 예: 5-20)`, ask.cur);
      if (v == null) return;
      const mm = String(v).match(/(\d+)\s*[-~–]\s*(\d+)/) || String(v).match(/^\s*(\d+)\s*$/);
      if (!mm) { setStatus('범위는 「5-20」처럼 적습니다'); return; }
      from = Number(mm[1]); to = Number(mm[2] || mm[1]);
    }
    // ➕ 클립 번호 → 문장 번호 + 그 문장 안 글자 위치(v0.5.65 · 자막 글자수를 바꿔도 그 글자가 든 클립을 따라간다)
    const L = (linesMap.get(sn) || {}).list || [];
    const N = L.length || 1;
    const f = Math.max(1, Math.min(N, Math.min(from, to))), t = Math.max(1, Math.min(N, Math.max(from, to)));
    const a = clipPos(L, f), b = clipPos(L, t);
    if (!a || !b) { setStatus('⚠ 클립 번호를 찾지 못했습니다'); return; }
    const r = await overlayOp({ shortsNum: sn, op: 'range', id, from: a.ord, to: b.ord, sc: a.first ? 0 : a.lf, ec: b.last ? null : b.lf });
    if (r && r.ok) setStatus(`➕ 적용 범위 → 클립 ${f}~${t} (Ctrl+Z 되돌리기)`);
  }
  // 🎵 오디오 1회 재생까지 — 시작 클립부터 소리 길이만큼 흐른 클립까지 · 반복 안 함(main 이 길이를 재서 정한다)
  async function insOnce(sn, id) {
    const r = await overlayOp({ shortsNum: sn, op: 'once', id });
    if (r && r.ok) {
      const d = r.dur || 0;
      const pj = r.dto && r.dto.projects ? r.dto.projects.find((x) => x.shortsNum === sn) : null;
      const cc = ovClips((linesMap.get(sn) || {}).list, pj && (pj.overlays || []).find((x) => x.id === id));
      setStatus(`🎵 1회 재생 — ${Math.floor(d / 60)}분 ${Math.round(d % 60)}초 → 클립 ${cc.f}~${cc.t}${r.short ? ' (편 끝까지 가도 소리가 남습니다)' : ''}${r.est ? ` · 음성 없는 문장 ${r.est}개는 글자수로 어림` : ''} (Ctrl+Z 되돌리기)`);
    }
  }
  function askName(title, def) { return new Promise((resolve) => setNameAsk({ title, value: def || '', resolve })); }
  function nameAskOk() { if (nameAsk) { const r = nameAsk.resolve, v = (nameAsk.value || '').trim(); setNameAsk(null); r(v || null); } }
  function nameAskCancel() { if (nameAsk) { const r = nameAsk.resolve; setNameAsk(null); r(null); } }
  // TTS 서버 주소(OmniVoice) — 다른 PC에서 메인 GPU 서버(LAN/Tailscale)를 가리키게.
  async function openTtsSrv() { return openSettings('comfy'); }
  async function saveTtsSrv(id) {
    try { await api.setTtsServer({ id, baseUrl: (ttsSrv[id] && ttsSrv[id].baseUrl) || '' }); setStatus(`TTS 서버(${id}) 저장됨`); } catch (e) { logline('TTS 서버 저장 오류: ' + e.message); }
  }
  async function testTtsSrv(id) {
    const url = (ttsSrv[id] && ttsSrv[id].baseUrl) || '';
    setStatus(`${id} 연결 확인 중…`); setSettingsMsg(`⏳ ${id} 연결 확인 중… (${url || '주소 없음'})`);
    try {
      const r = await api.testTtsServer({ baseUrl: url });
      const msg = r && r.ok ? `✅ ${id} 연결 OK — ${url}`
        : `❌ ${id} 연결 실패 — ${url}${r && (r.error || r.status) ? ` (${r.error || r.status})` : ''}`;
      setStatus(msg); setSettingsMsg(msg);
    } catch (e) { logline(e.message); setSettingsMsg('❌ 오류: ' + e.message); }
  }
  // ─── 🔊 채널 목소리 팝업(TtsEngineDialog.jsx · v0.6.69 채널별) — 여기는 열기·닫기·헤더 표시만 ───
  //   헤더 버튼 = 지금 채널(presetName)의 목소리 얼굴 + 엔진·목소리 이름
  async function refreshTtsEngActive() {
    try {
      const r = await api.ttsEnginesGet();
      const ch = r && (r.channels || []).find((x) => x.name === presetName);
      // 💰 단가표는 채널을 못 찾아도 싣는다 — 안 실으면 대본·화자에 유료 목소리를 골라도 「무료」로 보였다(v0.6.84 E2E 가 잡음)
      const prices = Object.fromEntries(((r && r.engines) || []).map((x) => [x.id, { label: String(x.label || x.id).replace(/ TTS$/, '').replace(/^(Microsoft|Google) /, ''), unit: x.unit || {}, first: ((x.models || [])[0] || {}).id || '' }]));
      if (!ch) { const k0 = r && r.fx && r.fx.rate ? r.fx.rate * (1 + (Number(r.cardFee) || 0) / 100) : ((r && r.krw) || 1400); setTtsEngActive({ id: 'omnivoice', label: 'OmniVoice', prices, krw: k0, koCps: (r && r.koCps) || 7, chVe: { id: 'omnivoice' }, chSpk: [] }); return r; }
      const id = (ch.voiceEngine && ch.voiceEngine.id) || 'omnivoice';
      const e = (r.engines || []).find((x) => x.id === id) || {};
      const vid = id === 'omnivoice' ? ch.ref : ch.voiceEngine.voice;
      const vv = (e.voices || []).find((x) => x.id === vid);
      const vname = vv ? vv.name : String(vid || '').replace(/^srv:/, '').replace(/^.*[\\/]/, '');
      // 💰 예상 비용용 — 이 채널 엔진·모델의 단가(main 단가표) + 환율(시장 × 카드 수수료 · 없으면 지난 값)
      const model = id === 'omnivoice' ? '' : (ch.voiceEngine.model || ((e.models || [])[0] || {}).id);
      const krw = r.fx && r.fx.rate ? r.fx.rate * (1 + (Number(r.cardFee) || 0) / 100) : (r.krw || 1400);
      setTtsEngActive({ id, label: `${String(e.label || id).replace(/ TTS$/, '').replace(/^(Microsoft|Google) /, '')}${vname ? ' · ' + vname : ''}`, face: (e.faces || {})[vid] || null, gender: vv && vv.gender, vname,
        model, unit: id === 'omnivoice' ? null : ((e.unit || {})[model] || null), krw, koCps: r.koCps || 7,
        // 💰 문장마다 실제 목소리로 셈(v0.6.84) — 엔진별 단가표 · 채널 목소리 · 채널에 목소리를 연결한 화자
        prices,
        chVe: ch.voiceEngine || { id: 'omnivoice' }, chSpk: ch.spk || [] });
      return r;
    } catch { return null; }
  }
  useEffect(() => { refreshTtsEngActive(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [presetName]);
  // channel 을 주면 그 채널을 고른 채로 연다(채널편집 🎙 음성 → 「🔊 음성 설정에서 바꾸기」) = **채널 기본 목소리**
  function openTtsEngines(channel) { setTtsEng({ channel: typeof channel === 'string' ? channel : '' }); }
  // 🎙 리본 「🔊 음성 설정」(v0.6.83 · 로이 2026-10-05) = **열려 있는 대본의 목소리** — 큐에 대본이 여럿이면 모두에.
  //   대본이 하나도 없으면 채널 기본 목소리 창으로 연다(고를 대본이 없다).
  function openScriptVoice() {
    const items = ((queue && queue.longform && queue.longform.items) || []);
    if (mode !== 'longform' || !items.length) { openTtsEngines(); return; }
    const act = items.find((x) => x.active) || items[0];
    const cur = (dto && dto.projects && dto.projects[0] && dto.projects[0].ttsVoice) || act.ttsVoice || null;
    setTtsEng({ target: { kind: 'script', names: items.map((x) => String(x.file || x.title || '대본').replace(/\.md$/i, '')), channel: presetName || '', current: cur,
      currentText: (dto && dto.projects && dto.projects[0] && dto.projects[0].ttsVoiceText) || '', itemIds: items.map((x) => x.id) } });
  }
  async function applyScriptVoice(t, voice) {
    try {
      const dry = await api.setScriptVoice({ voice, itemIds: t.itemIds, dry: true });
      if (!dry || !dry.ok) { setStatus('⚠ ' + ((dry && dry.error) || '대본 목소리를 바꾸지 못했습니다')); return false; }
      const ch = (dry.rows || []).filter((r) => r.changed);
      if (!ch.length) { setStatus('🎙 열린 대본이 이미 이 목소리입니다'); return true; }
      const nA = ch.reduce((a, r) => a + r.audio, 0);
      if (nA) {
        const yes = await uiConfirm(`열린 대본 ${ch.length}개의 목소리를 ${voice ? '「' + (voice.label || '') + '」(으)로 바꿉니다' : '채널 기본으로 되돌립니다'}.\n\n이미 만든 음성 ${nA}개는 옛 목소리라 지웁니다 — 다음 🎤 TTS·⚡ 만들기 때 새 목소리로 다시 만듭니다(클립에 따로 고른 목소리·[화자] 목소리는 그대로).\n\n${ch.map((r) => '· ' + r.name + (r.audio ? ` — 음성 ${r.audio}개` : '')).join('\n')}\n\n계속할까요?`);
        if (!yes) return false;
      }
      const r = await api.setScriptVoice({ voice, itemIds: t.itemIds });
      if (!r || !r.ok) { setStatus('⚠ ' + ((r && r.error) || '대본 목소리를 바꾸지 못했습니다')); return false; }
      if (r.dto) setDto(r.dto);
      try { const q = await api.listQueue(); if (q && q.queue) setQueue(q.queue); } catch (_) {}
      setStatus(`🎙 열린 대본 ${ch.length}개 목소리 → ${voice ? voice.label : '채널 기본'}${nA ? ` · 옛 음성 ${nA}개를 지웠습니다(🎤 TTS 로 새로 만드세요)` : ''}`);
      return true;
    } catch (e) { logline('대본 목소리 오류: ' + e.message); setStatus('⚠ ' + e.message); return false; }
  }
  // 🎙 클립의 「🗣」(v0.6.84 · 로이 「클립 1개가 아니라 그 화자 기준」) — **지금 대본**의 그 화자 클립 모두.
  //   🗣 내레이션 = 이 대본의 내레이션(기본) 목소리 → 1인 내레이션 대본이면 대본 전체 · 🗣 엄마 = 이 대본의 「엄마」 클립 모두.
  async function openSpeakerVoice(sn, se) {
    if (!se) return;
    const pr = ((dto && dto.projects) || []).find((p) => p.shortsNum === sn) || (dto && dto.projects && dto.projects[0]) || {};
    const sp = se.speaker || null;
    const current = sp ? ((pr.spkVoices && pr.spkVoices[sp]) || null) : (pr.ttsVoice || null);
    const currentText = sp ? ((pr.spkVoiceText && pr.spkVoiceText[sp]) || '') : (pr.ttsVoiceText || '');
    let clips = null;
    try { const d = await api.setSpeakerVoice({ speaker: sp, voice: current, dry: true }); if (d && d.ok) clips = d.clips; } catch (_) {}
    setTtsEng({ target: { kind: 'speaker', speaker: sp, script: String((dto && dto.fileTitle) || pr.title || '대본'), clips, channel: presetName || '', current, currentText } });
  }
  async function applySpeakerVoice(t, voice) {
    const who = t.speaker ? `화자 「${t.speaker}」` : '내레이션';
    try {
      const dry = await api.setSpeakerVoice({ speaker: t.speaker, voice, dry: true });
      if (!dry || !dry.ok) { setStatus('⚠ ' + ((dry && dry.error) || '목소리를 바꾸지 못했습니다')); return false; }
      if (!dry.changed) { setStatus(`🎙 ${who} 은(는) 이미 이 목소리입니다`); return true; }
      if (dry.audio) {
        const yes = await uiConfirm(`이 대본의 ${who} 클립 ${dry.clips}개를 ${voice ? '「' + (voice.label || '') + '」(으)로 읽습니다' : '기본 목소리로 되돌립니다'}.\n\n이미 만든 음성 ${dry.audio}개는 옛 목소리라 지우고, 다음 🎤 TTS·⚡ 만들기 때 새 목소리로 만듭니다.\n\n계속할까요?`);
        if (!yes) return false;
      }
      const r = await api.setSpeakerVoice({ speaker: t.speaker, voice });
      if (!r || !r.ok) { setStatus('⚠ ' + ((r && r.error) || '목소리를 바꾸지 못했습니다')); return false; }
      if (r.dto) setDto(r.dto);
      try { const q = await api.listQueue(); if (q && q.queue) setQueue(q.queue); } catch (_) {}
      setStatus(`🎙 ${who} 목소리(이 대본 · 클립 ${r.clips}개) → ${voice ? voice.label : '기본'}${r.audio ? ` · 옛 음성 ${r.audio}개를 지웠습니다 — 🎤 TTS 로 새로 만드세요` : ''}`);
      return true;
    } catch (e) { logline('화자 목소리 오류: ' + e.message); setStatus('⚠ ' + e.message); return false; }
  }
  // 🎙 채널편집 음성 탭 요약 — 그 채널의 엔진·목소리(얼굴) · 탭을 열 때·음성 설정을 저장했을 때 다시 읽는다
  const [chVoiceInfo, setChVoiceInfo] = useState(null);
  async function loadChVoiceInfo(name) {
    try {
      const r = await api.ttsEnginesGet(); const c = r && (r.channels || []).find((x) => x.name === name); if (!c) { setChVoiceInfo(null); return; }
      const id = (c.voiceEngine && c.voiceEngine.id) || 'omnivoice'; const e = (r.engines || []).find((x) => x.id === id) || {};
      const vid = id === 'omnivoice' ? c.ref : c.voiceEngine.voice; const vv = (e.voices || []).find((x) => x.id === vid);
      setChVoiceInfo({ name, id, engLabel: String(e.label || id).replace(/ TTS$/, '').replace(/^(Microsoft|Google) /, ''), vname: vv ? vv.name : String(vid || '').replace(/^srv:/, ''), face: (e.faces || {})[vid] || null, gender: vv && vv.gender });
    } catch { setChVoiceInfo(null); }
  }
  useEffect(() => { if (chOpen && chTab === 'basic' && ch && ch.name) loadChVoiceInfo(ch.name); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [chOpen, chTab, ch && ch.name]);
  // 🔑 TTS API 키 — ⚙ 설정 → 🔑 API 키 탭(음성 설정 팝업의 「키 넣기」도 여기로 온다)
  async function loadTtsKeys() {
    try { const r = await api.ttsEnginesGet(); if (r) setTtsKeys((x) => ({ ...x, info: r.keys || {}, region: r.region || 'eastus' })); } catch {}
  }
  async function saveTtsKey(id, patch) {
    const r = await api.ttsEnginesSave({ keys: { [id]: patch }, channels: [], region: ttsKeys.region });
    await loadTtsKeys();
    setTtsKeys((x) => ({ ...x, draft: { ...x.draft, [id]: '' }, msg: r && r.ok ? (patch.clear ? '🔑 키를 지웠습니다' : '🔑 저장했습니다') : '❌ 저장 실패' }));
  }
  // 🔴 반드시 openSettings('keys') 로 연다 — 그냥 열면 위 🍌 Gemini 칸이 빈 채로 떠서, 칸을 눌렀다 나가면(onBlur) **빈 키로 저장**된다
  async function openTtsKeySettings() { setTtsEng(null); await openSettings('keys'); }
  useEffect(() => { if (settingsOpen && settingsTab === 'keys') { loadTtsKeys(); loadStockKeys(); loadClaudeKey(); loadKieKey(); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [settingsOpen, settingsTab]);
  // 💰 TTS 예상 비용(원) — 지금 대본 · 채널 목소리 엔진 단가 · 음성 없는 문장만(TTS 는 있는 문장을 건너뛴다)
  //   식은 팝업·main(tts-engines.estimateUsd)과 같다: 글자당 단가 또는 음성 초당 단가(한국어 초당 koCps 자로 추정)
  //   🎙 문장마다 **실제로 읽을 목소리**의 단가로 센다(v0.6.84) — 순서는 main/pipeline 과 같다:
  //   이 대본 화자 목소리(pr.spkVoices) > 채널 화자 목소리(OmniVoice 일 때만 — 유료 기본이면 무시된다) > 대본 목소리(pr.ttsVoice) > 채널 목소리
  const ttsCost = useMemo(() => {
    const a = ttsEngActive || {};
    const P = a.prices || {};
    const effVe = (pr, se) => {
      if (se.speaker && pr.spkVoices && pr.spkVoices[se.speaker]) return pr.spkVoices[se.speaker].voiceEngine || { id: 'omnivoice' };
      const base = (pr.ttsVoice && pr.ttsVoice.voiceEngine) || a.chVe || { id: a.id || 'omnivoice' };
      if (se.speaker && (a.chSpk || []).includes(se.speaker) && (base.id || 'omnivoice') === 'omnivoice') return { id: 'omnivoice' };
      return base;
    };
    const usdOf = (ve, n) => {
      const id = (ve && ve.id) || 'omnivoice'; if (id === 'omnivoice') return 0;
      const e = P[id]; const u = e && (e.unit[ve.model] || e.unit[e.first]); if (!u) return null;
      return u.kind === 'char' ? n * u.usd : (n / (a.koCps || 7)) * u.usd;
    };
    let total = 0, need = 0, chars = 0, allChars = 0, usd = 0, usdAll = 0, unknown = false;
    const by = new Map();   // 목소리 이름 → 남은 글자 수(설명용)
    for (const pr of ((dto && dto.projects) || [])) for (const cu of (pr.cuts || [])) for (const se of (cu.sentences || [])) {
      const n = String(se.ttsText || se.text || '').length; total++; allChars += n;
      const ve = effVe(pr, se); const u = usdOf(ve, n);
      if (u == null) unknown = true; else usdAll += u;
      if (!se.audio) {
        need++; chars += n; if (u != null) usd += u;
        const k = ve.id === 'omnivoice' ? 'OmniVoice' : `${(P[ve.id] || {}).label || ve.id} · ${ve.voice || ''}`;
        by.set(k, (by.get(k) || 0) + n);
      }
    }
    if (!total) return null;
    const krw = a.krw || 1400;
    const fmt = (w) => (w == null ? '요금 정보 없음' : w === 0 ? '무료' : w < 10 ? `${w.toFixed(1)}원` : `${Math.round(w).toLocaleString()}원`);
    const paid = [...by.keys()].some((k) => k !== 'OmniVoice');
    const note = (by.size ? '목소리별 남은 글자: ' + [...by.entries()].map(([k, n]) => `${k} ${n.toLocaleString()}자`).join(' · ') + '\n' : '')
      + (paid ? `유료 목소리는 ${'글자 수 또는 음성 길이(한국어 초당 약 7자)로 추정'} · 1달러 ≈ ${Math.round(krw).toLocaleString()}원(카드 수수료 포함) · 실제 청구와 다를 수 있음` : 'OmniVoice = 내 GPU 서버(무료)')
      + (unknown ? '\n⚠ 단가를 모르는 목소리가 있어 그 문장은 빼고 셌습니다' : '');
    return { total, need, chars, allChars, txt: fmt(usd * krw), allTxt: fmt(usdAll * krw), note };
  }, [dto, ttsEngActive]);
  // 💰 이미지·비디오 예상 비용 — 지금 대본에서 **아직 안 만든 것만**(이미 있는 그림·영상은 건너뛰므로) · 단가표 = core/media-cost
  //   이미지 대상 = 이미지 프롬프트가 있고 그림·영상이 아직 없는 그룹(앞 그림이 이어지는 그룹 제외) · 영상 대상 = 고른 범위/방식 안에서 영상이 아직 없는 그룹
  // 작업큐 전체의 남은 이미지·영상 수(main) — 대본이 2개 이상일 때만 합계를 보인다
  const [qMedia, setQMedia] = useState(null);
  useEffect(() => {
    if (!api.queueMediaCost) return undefined;
    const tm = setTimeout(() => { api.queueMediaCost({ videoEngine }).then((r) => setQMedia(r || null)).catch(() => {}); }, 600);
    return () => clearTimeout(tm);
  }, [queue, dto, videoEngine]);
  const qSum = (k) => { const its = (qMedia && qMedia.items) || []; if (its.length < 2) return null; return { n: its.length, sum: its.reduce((x, it) => x + (it[k] || 0), 0), unk: its.filter((it) => it[k] == null).length }; };
  const imgCost = useMemo(() => {
    const ps = (dto && dto.projects) || []; if (!ps.length) return null;
    let need = 0;
    for (const pr of ps) for (const cu of (pr.cuts || [])) if (cu.imagePrompt && !cu.imagePath && !cu.videoPath && !cu.covered) need++;
    const u = mcImageUnit(imgEngine, !!(comfyCfg && comfyCfg.cloud));
    const krw = (ttsEngActive && ttsEngActive.krw) || 1400;
    const qs = qSum('img');
    return { need, unit: u, txt: mcCostText(u, need, krw), krw, q: qs ? { n: qs.n, unk: qs.unk, txt: mcCostText(u, qs.sum, krw), sum: qs.sum } : null };
  }, [dto, imgEngine, comfyCfg, ttsEngActive, qMedia]);
  const vidCost = useMemo(() => {
    const ps = (dto && dto.projects) || []; if (!ps.length) return null;
    const u = mcVideoUnit(videoEngine, !!(cvidCfg && cvidCfg.cloud)); if (!u) return null;
    let need = 0;
    for (const pr of ps) {
      const gs = (pr.cuts || []).map((c) => ({ num: c.num, isIntro: !!c.isIntro }));
      const hit = vidMatcher(gs, vidSel, parseInt(vidFrom, 10) || 1, parseInt(vidTo, 10) || 1);
      for (const cu of (pr.cuts || [])) if (hit(cu.num) && !cu.videoPath) need++;
    }
    const krw = (ttsEngActive && ttsEngActive.krw) || 1400;
    const qs = qSum('vid');
    return { need, unit: u, txt: mcCostText(u, need, krw), krw, q: qs ? { n: qs.n, unk: qs.unk, txt: mcCostText(u, qs.sum, krw), sum: qs.sum } : null };
  }, [dto, videoEngine, vidSel, vidFrom, vidTo, cvidCfg, ttsEngActive, qMedia]);
  async function openScriptEdit() {
    if (!loaded) { setStatus('대본을 먼저 여세요'); return; }
    try { const t = await api.getScriptText(); setScriptText(t || ''); setScriptEditOpen(true); }
    catch (e) { logline('대본 읽기 오류: ' + e.message); }
  }

  // ── ✏ 문장 인라인 편집 — 버튼 없이 키보드로 ──────────────────────
  //   문장을 클릭하면 그 자리가 편집칸이 된다. 저장·나누기·합치기 버튼은 없다 — 글쓰기는 도구 조작이 아니라서다.
  //     · Enter              → 커서 자리에서 **나눈다**(마침표를 넣어 두 문장으로)
  //     · 맨 앞에서 Backspace → **윗줄과 합친다**
  //     · 맨 끝에서 Delete    → **아랫줄을 끌어올려 합친다**
  //     · 칸을 벗어나면(blur) 저장 · Esc 취소 · 글을 다 지우면 그 문장을 삭제
  //   ⚠ 편집칸은 **비제어(ref)** 다 — 제어 state 로 두면 글자마다 컷 카드 수십 개가 다시 그려져
  //     타이핑이 멈춘다(2026-08-14 사고, 위 대본수정 textarea 와 같은 이유).
  // ── 🎨 자막 서식 — 목록에서 고른 줄·글자에 서식을 얹는다(2026-09-25) ──────────────
  //   저장 단위는 **문장 글자 위치**(core/caption-format) — 자막 줄은 글자수 설정에 따라 다시 계산되므로 줄 번호로 저장하지 않는다.
  const capBase = { ...capLook, size: Number(capSize) || 100 };
  function capSentence(shortsNum, groupNum, sentIdx) {
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === shortsNum) : null;
    const c = pr ? pr.cuts.find((x) => x.num === groupNum) : null;
    return c && c.sentences ? c.sentences[sentIdx] : null;
  }
  // 지금 서식 = 채널 기본 + 첫 고른 글자의 덮어쓰기(툴바·패널이 보여 줄 값)
  function capSelFmt() {
    if (!capSel || !capSel.items.length) return CF.normFmt(capBase);
    const it = capSel.items[0];
    const s = capSentence(capSel.shortsNum, it.groupNum, it.sentIdx);
    const base = CF.normFmt(capBase); base.size = capBase.size;
    if (!s) return base;
    return { ...base, ...CF.fmtAt(CF.cleanSpans(s.spans, String(s.text || '').length), it.from) };
  }
  // 📐 채널 위치(헤더 상태) — 줄별 위치 덮어쓰기의 바탕
  function capChanPos() {
    return { align: capAlign === 'random' ? 'center' : capAlign, yAlign: capYAlign, yOffset: (parseFloat(capPos) || 0) + (parseFloat(capFine) || 0) * 0.0025, xOffset: Number(capXOff) || 0 };
  }
  // 📐 지금 위치 = 채널 위치 + 첫 고른 줄의 덮어쓰기(core/caption-format linePos — .vrew·MP4 와 같은 규칙)
  function capSelPos() {
    const chan = capChanPos();
    if (!capSel || !capSel.items.length) return chan;
    const it = capSel.items[0];
    const s = capSentence(capSel.shortsNum, it.groupNum, it.sentIdx);
    if (!s || !s.spans) return chan;
    return CF.linePos(chan, CF.lineProps(s.spans, { from: it.from, to: it.to }, {}, String(s.text || '').length));
  }
  function capSelLabel() {
    if (!capSel) return '';
    if (capSel.mode === 'chars') return `글자 ${capSel.items.reduce((a, it) => a + (it.to - it.from), 0)}자`;
    const ns = capSel.items.map((x) => x.n).sort((a, b) => a - b);
    return ns.length === 1 ? `자막 ${String(ns[0]).padStart(2, '0')}` : `자막 ${ns.length}줄`;
  }
  /** 줄 번호 클릭 — 그 줄만 · Shift = 앞서 고른 줄부터 범위 · Ctrl = 더하기/빼기. allLines = 이 편의 모든 줄(화면 순서). */
  function pickCapLine(shortsNum, info, ev, allLines) {
    if (sentEdit) return;
    userCursor({ shortsNum, n: info.n }); pickMenu('format');   // 🧭 커서 + 서식 메뉴
    // 막대는 체크박스(ev.chk)로 골랐을 때만 — 체크로 시작한 선택에 Shift·Ctrl 로 더하는 건 이어서 켠다
    setChkSel((p) => !!(ev && ev.chk) || (p && !!ev && (ev.shiftKey || ev.ctrlKey || ev.metaKey)));
    setCapSel((cur) => {
      const same = cur && cur.shortsNum === shortsNum && cur.mode === 'lines';
      // ☑ 체크박스를 처음 누르면(앞서 번호·본문으로 고른 것은 체크가 아니었다) 그 선택은 버리고 이 클립 하나로 새로 시작
      if (ev && ev.chk && !chkSel) return { shortsNum, mode: 'lines', items: [info], anchorN: info.n };
      if (ev && ev.shiftKey && same && cur.anchorN != null) {
        const a = Math.min(cur.anchorN, info.n), b = Math.max(cur.anchorN, info.n);
        return { ...cur, items: allLines.filter((l) => l.n >= a && l.n <= b) };
      }
      if (ev && (ev.ctrlKey || ev.metaKey) && same) {
        const has = cur.items.some((x) => x.n === info.n);
        const items = has ? cur.items.filter((x) => x.n !== info.n) : [...cur.items, info].sort((x, y) => x.n - y.n);
        return items.length ? { ...cur, items, anchorN: info.n } : null;
      }
      if (same && cur.items.length === 1 && cur.items[0].n === info.n) return null;   // 한 번 더 누르면 해제
      return { shortsNum, mode: 'lines', items: [info], anchorN: info.n };
    });
  }
  /** 글자 드래그 — 한 문장 안의 글자 범위. */
  function pickCapChars(shortsNum, groupNum, sentIdx, range) {
    if (sentEdit) return;
    { const PL = linesMap.get(shortsNum); const l = PL && (PL.bySent.get(groupNum + ':' + sentIdx) || []).find((x) => range.from >= x.from && range.from < x.to);
      if (l) userCursor({ shortsNum, n: l.n }); pickMenu('format'); }
    setCapSel({ shortsNum, mode: 'chars', items: [{ groupNum, sentIdx, from: range.from, to: range.to, n: -1 }] });
  }
  // 🎯 서식·위치 적용 범위(v0.6.86 · 로이 「수정한 자막 서식이 전체 적용되는 것이 기본」) — 'all' = 이 대본의 모든 자막(기본) · 'clip' = 고른 클립만
  //   ⚠ 글자 일부(드래그로 고른 낱말)는 늘 그 글자만 — 「모든 자막」은 줄(클립)을 골랐을 때만
  const [capScope, setCapScopeRaw] = useState(() => (lsGet('pm.capScope', 'all') === 'clip' ? 'clip' : 'all'));
  const setCapScope = (v) => { const s = v === 'clip' ? 'clip' : 'all'; setCapScopeRaw(s); lsSet('pm.capScope', s); setStatus(s === 'clip' ? '🎯 이제 서식·위치는 고른 클립만 바뀝니다' : '🌐 이제 서식·위치는 이 대본의 모든 자막에 적용됩니다'); };
  // 🌐 「모든 자막」 = 문장마다 써 넣지 않고 대본 서식(main pr.capAll)으로 — 나중에 쓴 문장도 저절로 같은 서식(v0.6.87)
  const capAllMode = (sel) => capScope === 'all' && sel && sel.mode === 'lines';
  async function applyCapFmt(patch, selArg) {
    const capSel0 = selArg || capSel;
    if (!capSel0) return;
    // 📐 세로 정렬만 바꿨으면 그 정렬의 세로 위치도 함께 정한다(채널이 같은 정렬이면 채널 위치 · 아니면 기본값) — 옛 세로 위치가 남아 엉뚱한 곳에 서지 않게
    if (patch && patch.posV && !('posY' in patch)) {
      const chan = capChanPos();
      patch = { ...patch, posY: chan.yAlign === patch.posV ? chan.yOffset : CF.POS_Y_DEFAULT[patch.posV] };
    }
    try {
      const all = capAllMode(capSel0);
      const r = all ? await api.setCaptionFormat({ all: true, shortsNum: capSel0.shortsNum, patch })
        : await api.setCaptionFormat({ targets: capSel0.items.map((x) => ({ shortsNum: capSel0.shortsNum, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to })), patch });
      if (r && r.ok) { if (r.dto) setDto(r.dto); if (all) setStatus(`🌐 모든 자막(${r.count}문장 · 새로 쓸 문장도)에 적용 — 고른 클립만 바꾸려면 「🌐 모든 자막」을 눌러 🎯 이 클립만 (Ctrl+Z 되돌리기)`); }
      else setStatus('⚠ ' + ((r && r.error) || '서식을 바꾸지 못했습니다'));
    } catch (e) { logline('자막 서식 오류: ' + e.message); }
  }
  // ⤢ 고른 줄(첫 글자)의 덮어쓴 서식을 대본 전체 자막에
  async function applyCapFmtAll() {
    if (!capSel || !capSel.items.length) return;
    const it = capSel.items[0];
    const s = capSentence(capSel.shortsNum, it.groupNum, it.sentIdx);
    const patch = s ? CF.fmtAt(CF.cleanSpans(s.spans, String(s.text || '').length), it.from) : {};
    if (!patch || !Object.keys(patch).length) { setStatus('⚠ 고른 줄에 따로 준 서식이 없습니다 — 먼저 이 줄을 꾸민 뒤 누르세요'); return; }
    if (!uiConfirm(`${capSelLabel()} 의 서식을 이 대본의 모든 자막에 적용합니다.\n다른 줄에 따로 준 서식은 이 서식으로 바뀝니다(Ctrl+Z 로 되돌릴 수 있습니다).\n\n계속할까요?`)) return;
    try {
      const r = await api.applyCaptionFormatAll({ patch });
      if (r && r.ok) { if (r.dto) setDto(r.dto); setStatus(`⤢ 자막 ${r.count}문장에 적용했습니다 (Ctrl+Z 되돌리기)`); }
      else setStatus('⚠ ' + ((r && r.error) || '적용하지 못했습니다'));
    } catch (e) { logline('자막 서식 오류: ' + e.message); }
  }
  // ↶ 되돌리기 / ↷ 다시 하기 — main 이 바꾸기 직전 상태를 기억한다(문장·서식·그림 범위·그룹 합치기/분할)
  async function runUndo(redo, force) {
    // 고치는 중엔 편집칸 자체의 되돌리기 — 단, ↶ 단추·글자를 안 고친 편집칸의 Ctrl+Z 는 편집을 접고 대본 되돌리기(서식 바꾼 직후 ↶ 가 조용히 먹통이던 원인)
    if (sentEdit) { if (!force) return; cancelSentEdit(); }
    try {
      const r = await api.undo({ redo: !!redo });
      if (r && r.ok) {
        if (r.dto) setDto(r.dto); setCapSel(null); setCapPanel(null); setStatus((redo ? '↷ 다시 하기 — ' : '↶ 되돌리기 — ') + r.label);
        if (r.aiNotice && r.aiNotice.name === presetName) { if (aiSaveRef.current) { clearTimeout(aiSaveRef.current); aiSaveRef.current = null; } setAiCfg(r.aiNotice.value || {}); setAiEdit(false); setAiPanel(null); }   // 🏷 ① 칸 고지도 곧바로
      }
      else setStatus((r && r.error) || '되돌릴 것이 없습니다');
    } catch (e) { logline('되돌리기 오류: ' + e.message); }
  }
  useEffect(() => {
    const onKey = (ev) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
      // 🔑 글자가 아니라 **키 자리**(ev.code)로 본다 — 한글 입력 상태에선 ev.key 가 'ㅋ'·'ㅛ' 가 되어 Ctrl+Z 가 안 먹는다
      const k = ev.code === 'KeyZ' ? 'z' : ev.code === 'KeyY' ? 'y' : String(ev.key || '').toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      const t = ev.target;
      // 글자칸·대본 보기 편집면 안에서는 그 칸의 되돌리기(타이핑 취소)를 쓴다
      let untouched = false;   // 글자를 한 자도 안 고친 편집칸 = 칸 되돌리기가 할 일이 없다 → 대본 되돌리기
      if (t && (t.tagName === 'TEXTAREA' || t.isContentEditable) && sentEdit) { try { untouched = t.tagName === 'TEXTAREA' ? t.value === t.defaultValue : false; } catch (_) {} }
      // ☑ 클립 체크박스에 초점이 있어도(체크 뒤 막대로 합치기·삭제를 했을 때) Ctrl+Z 는 대본 되돌리기다 — 체크박스엔 되돌릴 글자가 없다
      const onClipChk = !!(t && t.tagName === 'INPUT' && t.type === 'checkbox' && t.classList && t.classList.contains('clip-chk'));
      if (t && !onClipChk && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) && !untouched) return;
      if (isBk || isRx) return;
      ev.preventDefault();
      runUndo(k === 'y' || (k === 'z' && ev.shiftKey), untouched);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // 🧩 클립(자막 줄) 단위 합치기 계획(v0.5.88 로이 — 「클립 전체가 따라 올라와야지」) — 위 문장 마지막 줄 뒤에 아래 문장 **첫 줄 하나만**.
  //   up/low = { groupNum, si, text, edited } · 남은 줄은 제 문장·제 그룹에 그대로(core/clip-join).
  function clipJoinPlan(e, up, low) {
    const PL = linesMap.get(e.shortsNum);
    const starts = (w) => {
      let st = ((PL && PL.bySent.get(w.groupNum + ':' + w.si)) || []).slice(1).map((l) => l.range.from);
      if (w.edited && e.line) { const d = String(w.text).length - String(e.text || '').length; st = st.map((x) => (x > e.line.from ? x + d : x)); }
      return st;
    };
    return ClipJoin.joinClips(up.text, starts(up), low.text, starts(low));
  }
  function acrossPlan(dir) {
    const e = sentEdit; if (!e) return null;
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null;
    const gi = pr ? pr.cuts.findIndex((c) => c.num === e.groupNum) : -1;
    const other = pr ? pr.cuts[dir === 'prev' ? gi - 1 : gi + 1] : null;
    if (!other || !(other.sentences || []).length) return null;
    const me = { groupNum: e.groupNum, si: e.sentIdx, text: sentEditValue('').trim(), edited: true };
    return dir === 'prev'
      ? clipJoinPlan(e, { groupNum: other.num, si: other.sentences.length - 1, text: other.sentences[other.sentences.length - 1].text }, me)
      : clipJoinPlan(e, me, { groupNum: other.num, si: 0, text: other.sentences[0].text });
  }
  // 🧩 그룹 경계를 넘는 합치기 — 그룹 마지막 문장 끝 Del / 첫 문장 맨 앞 Backspace
  async function mergeAcross(dir) {
    const e = sentEdit; if (!e || sentBusy) return;
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null;
    const gi = pr ? pr.cuts.findIndex((c) => c.num === e.groupNum) : -1;
    const other = pr ? pr.cuts[dir === 'prev' ? gi - 1 : gi + 1] : null;
    if (!other) { setStatus(dir === 'prev' ? '맨 앞 클립입니다' : '맨 끝 클립입니다'); return; }
    const plan = acrossPlan(dir); if (!plan) return;
    const gone = dir === 'prev' ? pr.cuts[gi] : other;   // 문장이 하나뿐이면 사라지는 그룹
    if (!plan.rest && (gone.sentences || []).length === 1 && (gone.imagePath || gone.videoPath)
      && !uiConfirm(`G${gone.num} 은 이 문장 하나뿐이라 합치면 그룹이 사라집니다.\nG${gone.num} 의 그림·영상은 쓰지 않게 됩니다(Ctrl+Z 로 되돌릴 수 있습니다).\n\n계속할까요?`)) return;
    const reopen = mergeReopenAt(dir);
    sentDoneRef.current = true; setSentBusy(true);
    try {
      const r = await api.mergeSentenceAcross({ shortsNum: e.shortsNum, groupNum: e.groupNum, dir, text: plan.merged, rest: plan.rest, breaks: plan.rest ? [plan.breaksMerged, plan.breaksRest] : [plan.breaksMerged] });
      if (r && r.ok) { pendingEditRef.current = reopen; setDto(r.dto); closeSentEdit(e); setStatus('🧩 클립을 합쳤습니다 (Ctrl+Z 되돌리기)'); }
      else { sentDoneRef.current = false; setStatus('⚠ ' + ((r && r.error) || '합치지 못했습니다')); }
    } catch (err) { sentDoneRef.current = false; logline('클립 합치기 오류: ' + err.message); }
    finally { setSentBusy(false); }
  }
  async function clearCapFmt(keys) {
    if (!capSel) return;
    try {
      // 🌐 모든 자막 범위면 이 대본의 「모든 자막」 서식을 지운다(서식 지우기 = 문장 덮어쓰기까지 · 효과 초기화 = 그 키만)
      if (capAllMode(capSel) && !uiConfirm(keys ? '이 대본 모든 자막의 효과를 지웁니다(채널 기본으로). 계속할까요?' : '이 대본 모든 자막의 서식을 지웁니다 — 채널 기본 서식으로 돌아갑니다(Ctrl+Z 로 되돌릴 수 있습니다).\n고른 클립만 지우려면 「🎯 이 클립만」으로 바꾸세요.\n\n계속할까요?')) return;
      const r = capAllMode(capSel) ? await api.setCaptionFormat({ all: true, shortsNum: capSel.shortsNum, clear: keys || true })
        : await api.setCaptionFormat({ targets: capSel.items.map((x) => ({ shortsNum: capSel.shortsNum, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to })), clear: keys || true });
      if (r && r.ok && r.dto) setDto(r.dto);
    } catch (e) { logline('자막 서식 오류: ' + e.message); }
  }

  /** 💾 자막 서식 저장 — 툴바의 지금 서식·위치를 **채널 기본값**(capLong)으로. 📝 자막 탭과 같은 값이라 채널 편집을 다시 열면 그대로 보인다.
   *  ⚠ capLong 은 통째로 바뀌므로 옛 값 위에 얹는다(빠진 키가 사라지지 않게 — v0.3.8 계열). */
  async function saveCapDefault() {
    if (!presetName) { setStatus('⚠ 채널을 먼저 고르세요'); return; }
    const f = capSelFmt(), p = capSelPos();
    try {
      const det = await api.getPresetDetail(presetName);
      const old = (det && det.capLong) || {};
      const capLong = { ...old, size: String(f.size || capSize), align: p.align, yAlign: p.yAlign, yOffset: +(+p.yOffset).toFixed(4), xOffset: +(+p.xOffset || 0).toFixed(4), ...capLookOf(f) };
      await api.savePreset({ name: presetName, patch: { capLong } });
      setCapSize(String(capLong.size)); setCapAlign(capLong.align); setCapYAlign(capLong.yAlign); applyCaptionYOffset(capLong.yOffset);
      setCapXOff(capLong.xOffset); setCapLook(capLookOf(capLong));
      setPresetRev((n) => n + 1);
      setStatus(`💾 자막 서식을 채널 「${presetName}」 기본값으로 저장했습니다 — 앞으로 모든 자막에 적용됩니다`);
      logline(`💾 자막 서식 저장 → 채널 「${presetName}」 (크기 ${capLong.size} · 정렬 ${capLong.align} · 세로 ${capLong.yAlign} ${capLong.yOffset})`);
    } catch (e) { setStatus('⚠ 자막 서식 저장 실패: ' + e.message); }
  }

  /**
   * @param line   🧩 줄 단위 편집(상세 클립 · ① 칸 팝업) — { n, from, to }. 편집칸엔 그 줄 글자만 보이고, 저장할 땐 문장 앞뒤를 이어 붙인다.
   * @param where  'stage' = ① 칸 팝업에서 고친다(② 목록은 평소 모양 그대로 · 서식 선택은 유지)
   */
  function startSentEdit(shortsNum, groupNum, sentIdx, text, count = 1, line = null, where = null) {
    if (where !== 'stage') { setCapSel(null); setCapPanel(null); }   // 🎨 글을 고치는 동안은 서식 선택을 푼다(글자 위치가 바뀐다) — 팝업은 서식을 함께 고치므로 둔다
    sentDoneRef.current = false;
    setSentEdit({ shortsNum, groupNum, sentIdx, count, text, line: line || null, where: where || null });
  }
  function cancelSentEdit() { sentDoneRef.current = true; setSentEdit(null); }
  /** 편집칸의 현재 글 (비제어라 ref 에서 읽는다) */
  function sentEditValue(fallback) {
    const el = sentEditRef.current;
    if (!(el && el.value != null)) return String(fallback == null ? '' : fallback);
    const e = sentEdit;
    if (e && e.line) { const t = String(e.text || ''); return t.slice(0, e.line.from) + el.value + t.slice(e.line.to); }   // 🧩 줄만 고쳤다 → 문장으로
    return el.value;
  }
  // Enter — 커서 자리에서 나누기. 파서는 종결부호로 문장을 가르므로 그 자리에 마침표를 넣고 바로 저장한다.
  function splitSentAtCursor() {
    const el = sentEditRef.current; if (!el) return;
    let p = (el.selectionStart != null) ? el.selectionStart : el.value.length;
    if (sentEdit && sentEdit.line) p += sentEdit.line.from;   // 🧩 줄 안 커서 → 문장 안 위치
    const full = sentEditValue('');
    const a = full.slice(0, p).trim(), b = full.slice(p).trim();
    if (!a || !b) { setStatus('커서를 문장 가운데 두고 Enter 를 누르세요'); return; }
    commitSentEdit(a.replace(/[.!?。]+$/, '') + '. ' + b);
  }
  // Backspace(맨 앞) — 윗문장과 합치기. 두 문장 범위(sentIdx-1, 2개)를 한 문장으로 치환한다.
  function mergeSentUp(sentIdx, prevText) {
    const e = sentEdit; if (!e) return;
    pendingEditRef.current = mergeReopenAt('prev');   // ⌨ 합친 뒤 그 클립의 칸 · 커서는 이은 자리
    const p = clipJoinPlan(e, { groupNum: e.groupNum, si: sentIdx - 1, text: String(prevText || '') }, { groupNum: e.groupNum, si: sentIdx, text: sentEditValue('').trim(), edited: true });
    commitSentEdit(p.merged + (p.rest ? ' ' + p.rest : ''), { sentIdx: sentIdx - 1, count: 2, breaks: p.rest ? [p.breaksMerged, p.breaksRest] : [p.breaksMerged] });
  }
  // Delete(맨 끝) — 아랫문장을 끌어올려 합치기.
  function mergeSentNext(sentIdx, nextText) {
    const e = sentEdit; if (!e) return;
    pendingEditRef.current = mergeReopenAt('next');   // ⌨ 합친 뒤 그 클립의 칸 · 커서는 이은 자리
    const p = clipJoinPlan(e, { groupNum: e.groupNum, si: sentIdx, text: sentEditValue('').trim(), edited: true }, { groupNum: e.groupNum, si: sentIdx + 1, text: String(nextText || '') });
    commitSentEdit(p.merged + (p.rest ? ' ' + p.rest : ''), { sentIdx, count: 2, breaks: p.rest ? [p.breaksMerged, p.breaksRest] : [p.breaksMerged] });
  }
  /**
   * 편집 한 건을 보낸다.
   * @param override  보낼 글(생략하면 편집칸 값). '' 이면 삭제.
   * @param range     다른 범위를 치환할 때(합치기) { sentIdx, count }
   */
  async function commitSentEdit(override, range) {
    const e = sentEdit; if (!e || sentBusy || sentDoneRef.current) return;
    const text = (override != null) ? override : sentEditValue(e.text);
    // 글자를 하나도 안 고쳤으면 서버에 보낼 것이 없다(칸을 벗어나기만 한 흔한 경우).
    if (override == null && !range && String(text).trim() === String(e.text).trim()) { closeSentEdit(e); return; }
    if (!String(text).trim() && !uiConfirm('이 문장을 대본에서 지울까요?\n(음성 파일은 남지만 이 문장은 영상에서 빠집니다)')) return;
    sentDoneRef.current = true;
    setSentBusy(true);
    try {
      const r = await api.editSentences({
        shortsNum: e.shortsNum, groupNum: e.groupNum,
        sentIdx: range ? range.sentIdx : e.sentIdx,
        count: range ? range.count : e.count,
        text,
        breaks: range && range.breaks ? range.breaks : undefined,   // 🧩 클립 끌어올리기 — 나머지 줄 나눔 그대로
      });
      if (!r || !r.ok) {
        // 🔑 여기가 「✏ 대본 수정」의 탈출구다 — 지침 줄을 사이에 둔 문장·표처럼 화면에서 못 고치는 경우.
        const msg = (r && r.error) || '문장을 고치지 못했습니다.';
        pendingEditRef.current = null;
        sentDoneRef.current = false;   // 🔓 거절돼도 열린 편집칸은 계속 고칠 수 있다(예전엔 「처리함」 표시가 켜진 채 남아 다음 저장이 조용히 무시됐다 — 로이 2026-09-30 「락」)
        logline('✏ ' + msg.replace(/\n/g, ' '));
        if (uiConfirm(msg + '\n\n대본(.md) 편집창을 열까요?')) openScriptEdit();
        return;
      }
      setDto(r.dto); closeSentEdit(e);
    } catch (err) { sentDoneRef.current = false; logline('문장 수정 오류: ' + err.message); setStatus('⚠ 문장 수정 오류: ' + err.message); }   // 🔓 예외로 끝나도 잠그지 않는다
    finally { setSentBusy(false); }
  }
  // 🧩 ↑↓ 로 클립 이동 — 고치는 채로 다음 클립을 연다(Vrew 처럼). 저장이 끝난 뒤(대본이 바뀌었으면 새 줄 번호로) 연다.
  const pendingEditRef = useRef(null);
  function openLineEdit(sn, n, where) {
    const PL = linesMap.get(sn); const l = PL && PL.list.find((x) => x.n === n);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null;
    if (!l || !pr) return false;
    const cut = pr.cuts[l.ci]; const sen = cut && cut.sentences ? cut.sentences[l.sentIdx] : null;
    if (!sen) return false;
    setCursor({ shortsNum: sn, n });
    if (where === 'stage') setCapSel({ shortsNum: sn, mode: 'lines', items: [{ n, groupNum: cut.num, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: n });
    startSentEdit(sn, cut.num, l.sentIdx, sen.text, 1, { n, from: l.from, to: l.to }, where);
    setTimeout(() => { const e = document.querySelector('.sent[data-ln="' + n + '"]'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'nearest' }); }, 0);
    return true;
  }
  // ⌨ 클립 n 의 자막 칸을 연다(자세히 = 그 줄 · 개요 = 그 문장) — caret: 'start' | 'end' | 글자 위치(v0.5.95 로이 「키보드로 클립을 오갈 때는 항상 자막 칸에 커서」)
  function openEditAt(sn, n, where, caret) {
    _caretSide = caret == null ? 'end' : caret;
    if (clipDetail || where === 'stage') return openLineEdit(sn, n, where);
    const PL = linesMap.get(sn); const l = PL && PL.list.find((x) => x.n === n);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null;
    const cut = l && pr ? pr.cuts[l.ci] : null; const sen = cut && cut.sentences ? cut.sentences[l.sentIdx] : null;
    if (!sen) { _caretSide = null; return false; }
    setCursor({ shortsNum: sn, n });
    startSentEdit(sn, cut.num, l.sentIdx, sen.text);
    setTimeout(() => { const e = document.querySelector('.sent[data-ln="' + n + '"]'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'nearest' }); }, 0);
    return true;
  }
  // 합친 뒤 다시 열 자리 — 합친 클립 · 커서는 **이어 붙인 자리**(원래 글의 끝)
  function mergeReopenAt(dir) {
    const e = sentEdit; if (!e) return null;
    const END = /[.!?。]+\s*$/;
    const core = (t) => String(t || '').replace(END, '').replace(/\s+$/, '').length;
    const PL = linesMap.get(e.shortsNum); if (!PL) return null;
    const sl = PL.bySent.get(e.groupNum + ':' + e.sentIdx) || [];
    const curN = e.line ? e.line.n : (sl.length ? (dir === 'next' ? sl[sl.length - 1].n : sl[0].n) : null);
    if (curN == null) return null;
    if (dir === 'next') {
      const txt = e.line ? (sentEditRef.current ? sentEditRef.current.value : '') : sentEditValue('');
      return { sn: e.shortsNum, n: curN, where: e.where, caret: core(txt) };
    }
    const pl = PL.list.find((x) => x.n === curN - 1); if (!pl) return null;
    let txt = pl.t;
    if (!e.line) { const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null; const cut = pr ? pr.cuts[pl.ci] : null; const ps = cut && cut.sentences ? cut.sentences[pl.sentIdx] : null; if (ps) txt = ps.text; }
    return { sn: e.shortsNum, n: curN - 1, where: e.where, caret: core(txt) };
  }
  // ⌨ 편집 중 멀리 옮기기(v0.5.95) — 편집칸 안에서 Home/End 는 글자 커서(텍스트 칸 기본)라, 클립 처음·끝은 Ctrl+Home/End · 10개씩은 PageUp/Down
  function navEditTo(target) {
    const e = sentEdit; if (!e) return;
    const PL = linesMap.get(e.shortsNum); if (!PL || !PL.list.length) return;
    const sl = PL.bySent.get(e.groupNum + ':' + e.sentIdx) || [];
    const curN = e.line ? e.line.n : (sl.length ? sl[0].n : 1);
    let n = target === 'first' ? 1 : target === 'last' ? PL.list.length : curN + Number(target);
    n = Math.max(1, Math.min(PL.list.length, n)); if (n === curN) return;
    setCursor({ shortsNum: e.shortsNum, n });
    pendingEditRef.current = { sn: e.shortsNum, n, where: e.where, caret: 'start' };
    commitSentEdit();
  }
  // ⌨ 편집 중 재생 — 칸 안의 Space 는 글자라서 Ctrl+Space = 이 클립부터 재생 · 한 번 더 = 멈춤(v0.5.95)
  function playFromEdit() {
    const e = sentEdit; if (!e) return;
    if (playerOpen) { stopPlayer(); return; }
    const PL = linesMap.get(e.shortsNum); const sl = PL && PL.bySent.get(e.groupNum + ':' + e.sentIdx);
    const n = e.line ? e.line.n : (sl && sl.length ? sl[0].n : null);
    if (n) playFromCursor({ shortsNum: e.shortsNum, n }, true);
  }
  // ⌨ 재생 중에 칸 안에서 Space = 멈춤(글자로 들어가지 않게 — 습관적으로 Space 로 멈추면 자막에 빈칸이 들어가고 음성이 무효가 된다)
  function stopIfPlaying() { if (!playerOpen) return false; stopPlayer(); return true; }
  async function navEdit(delta) {
    const e = sentEdit; if (!e || !e.line) return;
    const PL = linesMap.get(e.shortsNum); if (!PL) return;
    const n = e.line.n + delta;
    if (n < 1 || n > PL.list.length) return;
    pendingEditRef.current = { sn: e.shortsNum, n, where: e.where, caret: delta < 0 ? 'end' : 'start' };
    await commitSentEdit();
  }
  useEffect(() => {
    if (sentEdit || !pendingEditRef.current) return;
    const p = pendingEditRef.current; pendingEditRef.current = null;
    openEditAt(p.sn, p.n, p.where, p.caret);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentEdit, linesMap]);
  // 개요 보기의 문장 편집칸 — 맨 앞 ↑ / 맨 끝 ↓ = 저장하고 윗/아랫 클립으로 커서만 옮긴다
  function navOutOfSentence(delta) {
    const e = sentEdit; if (!e) return;
    const PL = linesMap.get(e.shortsNum); const sl = PL && PL.bySent.get(e.groupNum + ':' + e.sentIdx);
    if (!sl || !sl.length) return;
    const n = delta < 0 ? sl[0].n - 1 : sl[sl.length - 1].n + 1;
    if (n >= 1 && n <= PL.list.length) { setCursor({ shortsNum: e.shortsNum, n }); pendingEditRef.current = { sn: e.shortsNum, n, where: e.where, caret: delta < 0 ? 'end' : 'start' }; }   // ⌨ 옮긴 클립의 칸을 바로 연다
    commitSentEdit();
  }
  /** 🧩 줄 편집칸 키 — Enter 나누기 · ↑↓ 클립 이동 · 맨 앞 Backspace / 맨 끝 Del = 문장 합치기(문장 첫·끝 줄일 때) · Esc 취소 */
  function lineEditKey(ev, ctx) {
    const el = ev.currentTarget; const e = sentEdit; if (!e || !e.line) return;
    const caret = el.selectionStart, sel = el.selectionEnd;
    const PL = linesMap.get(e.shortsNum); const sl = (PL && PL.bySent.get(e.groupNum + ':' + e.sentIdx)) || [];
    const firstLine = !sl.length || sl[0].n === e.line.n, lastLine = !sl.length || sl[sl.length - 1].n === e.line.n;
    const oneRow = el.scrollHeight <= (parseFloat(getComputedStyle(el).lineHeight) || 20) * 1.6;
    let { si, sents, s } = ctx || {};
    if (!sents) {   // ① 칸 팝업은 문맥을 안 넘긴다 — 지금 편집 중인 문장에서 찾는다
      const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null;
      const cut = pr ? pr.cuts.find((c) => c.num === e.groupNum) : null;
      if (cut) { sents = cut.sentences || []; si = e.sentIdx; s = sents[si]; }
    }
    // ✂ 줄(클립) 단위: Enter = 이 줄을 커서 자리에서 둘로(음성 그대로) · Ctrl+Enter = 문장 나누기(마침표 — 예전 Enter)
    if (ev.key === ' ' && !ev.ctrlKey && !ev.metaKey && playerOpen) { ev.preventDefault(); stopPlayer(); }   // ⌨ 재생 중 Space = 멈춤
    else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); splitSentAtCursor(); }
    else if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      if (e.where === 'stage') commitSentEdit();
      else if (caret > 0 && caret < el.value.length && caret === sel) lineBreakOp('split', caret);
      else commitSentEdit();
    }
    else if (ev.key === 'Escape') { ev.preventDefault(); cancelSentEdit(); }
    else if ((ev.ctrlKey || ev.metaKey) && ((ev.key === 'Home' && caret === 0 && sel === 0) || (ev.key === 'End' && caret === el.value.length && sel === el.value.length))) { ev.preventDefault(); navEditTo(ev.key === 'Home' ? 'first' : 'last'); }   // ⌨ 이미 글 처음·끝이면 처음·마지막 클립(아니면 텍스트 칸 기본 = 글 처음·끝)
    else if (ev.key === 'PageUp' || ev.key === 'PageDown') { ev.preventDefault(); navEditTo(ev.key === 'PageDown' ? 10 : -10); }   // ⌨ 10개씩
    else if (ev.key === ' ' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); playFromEdit(); }   // ⌨ Ctrl+Space = 이 클립부터 재생/멈춤
    else if (ev.key === 'ArrowUp' && (oneRow || (caret === 0 && sel === 0))) { ev.preventDefault(); navEdit(-1); }
    else if (ev.key === 'ArrowDown' && (oneRow || (caret === el.value.length && sel === el.value.length))) { ev.preventDefault(); navEdit(1); }
    else if (ev.key === 'Backspace' && caret === 0 && sel === 0) {
      ev.preventDefault();
      if (!firstLine) { lineBreakOp('mergeUp'); return; }
      if (!sents) return;
      if (si === 0) mergeAcross('prev');
      else if (s && s.mark) setStatus('합친 그룹 안의 섹션 경계입니다 — 여기서는 합칠 수 없습니다');
      else if ((s.speaker || null) !== (sents[si - 1].speaker || null)) setStatus('화자가 다른 문장입니다 — 합칠 수 없습니다');
      else mergeSentUp(si, sents[si - 1].text);
    } else if (ev.key === 'Delete' && caret === el.value.length && sel === el.value.length) {
      ev.preventDefault();
      if (!lastLine) { lineBreakOp('mergeDown'); return; }
      if (!sents) return;
      if (si >= sents.length - 1) mergeAcross('next');
      else if (sents[si + 1].mark) setStatus('합친 그룹 안의 섹션 경계입니다 — 여기서는 합칠 수 없습니다');
      else if ((s.speaker || null) !== (sents[si + 1].speaker || null)) setStatus('화자가 다른 문장입니다 — 합칠 수 없습니다');
      else mergeSentNext(si, sents[si + 1].text);
    }
  }
  /**
   * ✂ 자막 줄 나누기·합치기 — 한 문장 안에서. 지금 보이는 줄 시작 위치들을 사람이 정한 줄 나눔으로 굳힌 뒤 하나를 더하거나 뺀다.
   *   편집칸에서 글자도 고쳤으면 그 글(문장 전체)을 함께 보낸다 — 뒤쪽 줄 위치는 글 길이 차이만큼 민다.
   */
  async function lineBreakOp(kind, caret) {
    const e = sentEdit; if (!e || !e.line || sentBusy) return;
    const PL = linesMap.get(e.shortsNum); const sl = (PL && PL.bySent.get(e.groupNum + ':' + e.sentIdx)) || [];
    if (!sl.length) return;
    const full = sentEditValue('');
    const d = full.length - String(e.text || '').length;
    const starts = sl.slice(1).map((l) => (l.range.from > e.line.from ? l.range.from + d : l.range.from));
    const me = sl.findIndex((l) => l.n === e.line.n);
    let breaks = starts, focusN = e.line.n;
    if (kind === 'split') { breaks = [...starts, e.line.from + caret].sort((a, b) => a - b); focusN = e.line.n + 1; }
    else if (kind === 'mergeUp') { if (me <= 0) return; breaks = starts.filter((_, i) => i !== me - 1); focusN = e.line.n - 1; }
    else if (kind === 'mergeDown') { if (me < 0 || me >= sl.length - 1) return; breaks = starts.filter((_, i) => i !== me); }
    sentDoneRef.current = true; setSentBusy(true);
    try {
      const r = await api.setCaptionBreaks({ shortsNum: e.shortsNum, groupNum: e.groupNum, sentIdx: e.sentIdx, text: full, breaks, fixed: true });   // 🔒 이 줄 나눔 그대로 굳힌다(합쳐 한 줄이 된 것이 길어도 다시 쪼개지 않는다 · v0.5.88)
      if (r && r.ok) {
        { const prevT = kind === 'mergeUp' ? ((sl.find((l) => l.n === e.line.n - 1) || {}).t || '') : ''; const cur = sentEditRef.current ? sentEditRef.current.value : '';
          pendingEditRef.current = { sn: e.shortsNum, n: focusN, where: e.where, caret: kind === 'split' ? 'start' : kind === 'mergeDown' ? cur.replace(/\s+$/, '').length : prevT.replace(/\s+$/, '').length }; }   // ⌨ 그 자리 칸을 다시 연다
        setDto(r.dto); closeSentEdit(e); setCursor({ shortsNum: e.shortsNum, n: focusN });
        setStatus(r.note || (kind === 'split' ? '✂ 자막 줄을 나눴습니다 — 음성은 그대로 (Ctrl+Z 되돌리기)' : '✂ 자막 줄을 합쳤습니다 — 음성은 그대로 (Ctrl+Z 되돌리기)'));
      } else { sentDoneRef.current = false; setStatus('⚠ ' + ((r && r.error) || '줄을 바꾸지 못했습니다')); }
    } catch (err) { sentDoneRef.current = false; logline('자막 줄 오류: ' + err.message); }
    finally { setSentBusy(false); }
  }
  function prevCutLastText(e) {
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null;
    const gi = pr ? pr.cuts.findIndex((c) => c.num === e.groupNum) : -1;
    const c = pr && gi > 0 ? pr.cuts[gi - 1] : null; const ss = c ? c.sentences || [] : [];
    return ss.length ? ss[ss.length - 1].text : '';
  }
  function nextCutFirstText(e) {
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === e.shortsNum) : null;
    const gi = pr ? pr.cuts.findIndex((c) => c.num === e.groupNum) : -1;
    const c = pr && gi >= 0 ? pr.cuts[gi + 1] : null; const ss = c ? c.sentences || [] : [];
    return ss.length ? ss[0].text : '';
  }
  /** 「가」 — 이 클립 하나를 고르고 ⚙ 고급(③ 칸)을 연다 */
  function fmtClip(sn, info) {
    setCursor({ shortsNum: sn, n: info.n });
    setCapSel({ shortsNum: sn, mode: 'lines', items: [info], anchorN: info.n });
    pickMenu('format'); setCapPanel('fmt');
  }
  /** 🕘 「이력」 — 이 클립(문장)의 지난 글들을 팝업으로 보고, 고른 글로 되돌린다 */
  const [clipHist, setClipHist] = useState(null);   // { sn, groupNum, sentIdx, n, versions:[{text,at}], idx, busy, error }
  async function openClipHist(sn, info) {
    if (sentEdit) await commitSentEdit();   // 고치던 글이 있으면 먼저 저장해 이력에 넣는다
    setCursor({ shortsNum: sn, n: info.n });
    try {
      const r = await api.clipHistory({ shortsNum: sn, groupNum: info.groupNum, sentIdx: info.sentIdx });
      if (!r || !r.ok) { setStatus('⚠ ' + ((r && r.error) || '이력을 읽지 못했습니다')); return; }
      setClipHist({ sn, groupNum: info.groupNum, sentIdx: info.sentIdx, n: info.n, versions: r.versions, idx: r.idx, busy: false, error: '' });
    } catch (e) { setStatus('⚠ 이력 오류: ' + e.message); }
  }
  async function restoreClipHist(to) {
    const h = clipHist; if (!h || h.busy || to === h.idx) return;
    setClipHist({ ...h, busy: true, error: '' });
    try {
      const r = await api.clipHistoryRestore({ shortsNum: h.sn, groupNum: h.groupNum, sentIdx: h.sentIdx, idx: to });
      if (!r || !r.ok) { setClipHist({ ...h, busy: false, error: (r && r.error) || '되돌리지 못했습니다' }); return; }
      setDto(r.dto);
      logline(`🕘 클립 ${h.n} — ${to === 0 ? '원본' : to + '번째 수정본'} 글로 되돌렸습니다 (음성은 글이 달라졌으면 🎤 로 다시)`);
      setClipHist(null);
    } catch (err) { setClipHist({ ...h, busy: false, error: err.message }); }
  }
  /** Ctrl+A — 이 편의 모든 클립 선택 */
  function selectAllClips() {
    const sn = (cursor && cursor.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum);
    const PL = sn != null ? linesMap.get(sn) : null; if (!PL || !PL.list.length) return;
    setCapSel({ shortsNum: sn, mode: 'lines', items: PL.list.map((x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to })), anchorN: PL.list[0].n }); setChkSel(true);   // 모든 체크박스가 체크된다 — 막대도
    pickMenu('format');
    setStatus(`클립 ${PL.list.length}개를 모두 골랐습니다 — 서식을 바꾸면 전부에 적용됩니다 (Esc 해제)`);
  }
  /** ① 칸 자막을 누르면 — 그 자리에서 글자·서식을 고치는 팝업(Vrew). */
  const [stageEditBox, setStageEditBox] = useState(null);   // { left, top, width, height } — 열 때 잰 자막 자리(스테이지 기준 px)
  // 📐 ① 칸 자막 끌어 옮기기(v0.6.86 · 로이 「마우스로 위치를 옮길 수도」) — 놓으면 posX/posY(화면 절반 = 1)로 저장(🎯 범위 그대로)
  const capDragRef = useRef(null);
  function onStageCapDown(ev) {
    if (!wsOn || playerOpen || sentEdit || ev.button !== 0) return;
    if (!(ev.target.closest && ev.target.closest('.cf-stageline'))) return;
    const cap = stageCapRef.current, st = cap && cap.parentElement; if (!cap || !st || !cursor) return;
    ev.stopPropagation();
    const sr = st.getBoundingClientRect(); const x0 = ev.clientX, y0 = ev.clientY;
    const d = { moved: false, dx: 0, dy: 0 }; capDragRef.current = d;
    const move = (e) => {
      d.dx = e.clientX - x0; d.dy = e.clientY - y0;
      if (!d.moved && Math.abs(d.dx) + Math.abs(d.dy) < 5) return;
      d.moved = true; cap.classList.add('capdragging'); cap.style.translate = `${d.dx}px ${d.dy}px`;
    };
    const up = () => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      cap.classList.remove('capdragging'); cap.style.translate = '';
      if (!d.moved) { capDragRef.current = null; return; }
      setTimeout(() => { capDragRef.current = null; }, 0);   // 이어 오는 click 이 편집칸을 열지 않게
      // 고른 줄 — 줄을 골라 둔 상태면 그 줄들, 아니면 ① 칸에 보이는 줄(커서)
      let sel = capSel && capSel.mode === 'lines' ? capSel : null;
      if (!sel) { const PL = linesMap.get(cursor.shortsNum); const l = PL && PL.list.find((x) => x.n === cursor.n); if (!l) return; sel = { shortsNum: cursor.shortsNum, mode: 'lines', items: [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: l.n }; setCapSel(sel); }
      const it = sel.items[0]; const s = capSentence(sel.shortsNum, it.groupNum, it.sentIdx);
      const p0 = s && s.spans ? CF.linePos(capChanPos(), CF.lineProps(s.spans, { from: it.from, to: it.to }, {}, String(s.text || '').length)) : capChanPos();
      const cl = (v) => Math.max(-1, Math.min(1, Math.round(v * 10000) / 10000));
      applyCapFmt({ posV: p0.yAlign, posX: cl((Number(p0.xOffset) || 0) + d.dx / (sr.width / 2)), posY: cl((Number(p0.yOffset) || 0) + d.dy / (sr.height / 2)) }, sel);
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  function openStageEdit() {
    if (capDragRef.current) return;   // 방금 끌어 옮겼다 — 편집칸을 열지 않는다
    if (playerOpen || sentEdit) return;
    const cap = stageCapRef.current, st = cap && cap.parentElement; if (!cap || !st) return;
    const ln = cap.querySelector('.cf-stageline') || cap;
    const r = ln.getBoundingClientRect(), sr = st.getBoundingClientRect();
    setStageEditBox({ left: r.left - sr.left, top: r.top - sr.top, width: r.width, height: r.height, stageW: sr.width, stageH: sr.height });
    if (cursor) openLineEdit(cursor.shortsNum, cursor.n, 'stage');
  }
  // 팝업 밖을 누르면 저장하고 닫는다(글자칸 blur 로 저장하지 않는다 — 막대의 색·글꼴 칸을 누를 때마다 닫히면 안 된다)
  useEffect(() => {
    if (!(sentEdit && sentEdit.where === 'stage')) return undefined;
    const onDown = (ev) => { if (!(ev.target && ev.target.closest && ev.target.closest('.stage-edit'))) commitSentEdit(); };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  });
  // ⚠ 그사이 사용자가 **다른 문장을 클릭해 열었으면** 그건 닫지 않는다(blur 저장과 클릭이 연달아 일어난다).
  function closeSentEdit(e) { setSentEdit((cur) => (cur === e ? null : cur)); }
  async function applyScriptEdit() {
    setStatus('대본 수정 적용 중…');
    const text = (scriptEditRef.current && scriptEditRef.current.value != null) ? scriptEditRef.current.value : scriptText;
    try { const d = await api.applyScriptText({ text }); if (d) { setDto(d); setFtitle(d.fileTitle || ftitle); } setScriptEditOpen(false); setStatus('대본 수정 적용 완료'); }
    catch (e) { logline('대본 수정 오류: ' + e.message); setStatus('오류'); }
  }
  function abort() { queueAbortRef.current = true; queueStopAfterRef.current = false; setStopAfter(false); api.abort(); setStatus('중단 요청됨'); }
  // ⏸ 누를 때마다 예약 ↔ 취소. main(run-batch)과 이 파일의 큐 루프(runStageQueue) 둘 다에 알린다.
  async function toggleStopAfter() {
    const on = !queueStopAfterRef.current;
    queueStopAfterRef.current = on; setStopAfter(on);
    try { await api.stopAfterItem(on); } catch (e) { logline('이번 편까지만 예약 오류: ' + e.message); }
    setStatus(on ? '⏸ 지금 만드는 대본까지만 만들고 멈춥니다 (다시 누르면 취소)' : '▶ 예약 취소 — 큐를 끝까지 이어갑니다');
  }

  // ── 채널 설정 편집 ──
  // Electron 렌더러는 window.prompt 를 지원하지 않으므로(조용히 null) 이름 입력은 별도 모달로 받는다.
  // 🔑 **만드는 기준은 「지금 편집창에서 보고 있는 채널」**이다(헤더 선택이 아니라) — 창 안에서 보고 있는
  //   설정을 복사하는 것이 눈에 보이는 대로의 동작이다. 이름을 고치는 중일 수 있으므로 **원본 이름**(_raw)을 쓴다.
  async function createChannel() {
    const name = (newChanName || '').trim();
    if (!name) { setStatus('채널 이름을 입력하세요'); return; }
    const from = (ch && ch._raw && ch._raw.name) || presetName || null;
    try {
      const ps = await api.addPreset({ name, fromName: from });
      setPresets(ps || []); setPresetName(name); setNewChanName('');
      setStatus(`채널 "${name}" 추가됨 — 세부 설정을 편집하세요`);
      await openChannelEditor(name);   // 만든 채널을 바로 편집 대상으로
      setChTab('basic');
    } catch (e) { uiAlert('채널 추가 실패:\n' + e.message); }
  }
  async function deleteChannel() {
    if (!ch || !ch.name) return;
    if (!uiConfirm(`채널 "${ch.name}" 을(를) 삭제할까요? 되돌릴 수 없습니다.`)) return;
    try {
      const ps = await api.removePreset({ name: ch.name });
      setChOpen(false); setPresets(ps || []);
      if (ps && ps.length) setPresetName(firstChannelName(ps));
      setStatus(`채널 "${ch.name}" 삭제됨`);
    } catch (e) { uiAlert('채널 삭제 실패:\n' + e.message); }
  }
  // ── 채널 순서 ── 드롭다운에 보이는 순서. **▲▼ 를 누르면 그 자리에서 저장**한다.
  //   🔑 따로 「저장」을 두면 누르지 않고 창을 닫아 순서가 조용히 사라진다 — 이 저장소가 반복해 겪은 유형이라
  //     아예 버퍼를 두지 않았다. reorderPresets 는 작은 파일 쓰기라 즉시 저장이 싸다.
  async function moveChannel(i, dir) {
    const cur = (presets || []).map((p) => p.name);
    const j = i + dir;
    if (j < 0 || j >= cur.length) return;
    const next = cur.slice();
    [next[i], next[j]] = [next[j], next[i]];
    try {
      const ps = await api.reorderPresets(next);
      if (ps) setPresets(ps);
      setStatus('채널 순서 저장됨');
    } catch (e) { logline('채널 순서 저장 오류: ' + e.message); }
  }
  async function openChannelEditor(nameArg) {
    // ⚙ 버튼 onClick 은 이벤트 객체를 넘기므로, 문자열일 때만 인자 이름으로 사용.
    const useName = (typeof nameArg === 'string' && nameArg) ? nameArg : presetName;
    if (!useName) { logline('채널을 먼저 선택하세요'); return; }
    const p = await api.getPresetDetail(useName);
    if (!p) { logline('채널 정보를 찾을 수 없습니다'); return; }
    const ss = await api.listStyles();
    setChStyles(ss || []);
    try { setChRefList(await api.listRefAudio() || []); } catch (_) { setChRefList([]); }
    const lf = (modeProfiles && modeProfiles.longform) || {};
    // 저장된 캡션 or mode-profile 기본값 → {size, align, yAlign, pos, fine}
    const mkCap = (saved, prof) => {
      const yOff = saved && saved.yOffset != null ? saved.yOffset : (prof.captionYOffset != null ? prof.captionYOffset : 0);
      const d = decomposeYOffset(yOff);
      return {
        size: String(saved && saved.size != null ? saved.size : (prof.captionSize || 100)),
        align: (saved && saved.align) || prof.captionAlign || 'center',
        yAlign: (saved && saved.yAlign) || prof.captionYAlign || 'middle',
        pos: d.pos, fine: d.fine,
        xFine: Math.round((saved && Number(saved.xOffset) || 0) / 0.0025),   // 📐 가로 미세 — ⚠ 안 실으면 저장할 때 0 으로 덮인다
        ...capLookOf(saved),   // 🎨 모양 — ⚠ 안 실으면 저장할 때 기본값으로 덮인다
      };
    };
    const sl = p.split || { introSentenceSize: p.introSentenceSize, mainSentenceSize: p.mainSentenceSize, shortLen: p.shortLen, longLen: p.longLen };
    setCh({
      name: p.name || '', group: p.group || '', engine: p.engine || 'omnivoice',
      // 옛 값('shorts'/'playlist')은 여는 순간 정규화 — 안 하면 저장할 때 제거된 값이 파일에 되쓰인다.
      // 🔴 새 모드를 여기 안 넣으면 **고르고 저장해도 다음에 열 때 롱폼으로 되돌아간다**(v0.3.50 과 같은 사고).
      startMode: (p.startMode === 'book' || p.startMode === 'remotion') ? p.startMode : 'longform', voice: p.voice || '',
      voiceCloneRefAudio: p.voiceCloneRefAudio || '', voiceCloneRefText: p.voiceCloneRefText || '',
      scriptFolder: p.scriptFolder || '', seed: p.seed != null ? p.seed : '',
      dictPath: p.dictPath || '',   // 🎬 리모션 발음사전 — 안 실으면 저장할 때 빈 값으로 덮인다
      outImages: p.outImages || '', // 🖼 리모션 그림 출력 뿌리 — 위와 같은 이유로 반드시 싣는다
      imgTsvFolder: p.imgTsvFolder || '', // 🖼 그림목록(TSV) 폴더 — 음성 TSV 의 짝을 여기서 찾는다

      aiNotice: !!(p.aiNotice && p.aiNotice.enabled),
      // 🏷 AI 고지 문구·시간(v0.5.87) — ⚠ 안 실으면 저장할 때 빈 값으로 덮인다
      aiText: (p.aiNotice && p.aiNotice.text) || '', aiUnit: (p.aiNotice && p.aiNotice.unit) === 'clip' ? 'clip' : 'time',
      aiFromSec: p.aiNotice && p.aiNotice.fromSec != null ? p.aiNotice.fromSec : 5, aiToSec: p.aiNotice && p.aiNotice.toSec != null ? p.aiNotice.toSec : 10,
      aiFromClip: p.aiNotice && p.aiNotice.fromClip != null ? p.aiNotice.fromClip : 1, aiToClip: p.aiNotice && p.aiNotice.toClip != null ? p.aiNotice.toClip : 3,
      aiFmt: (p.aiNotice && p.aiNotice.fmt && typeof p.aiNotice.fmt === 'object') ? p.aiNotice.fmt : null,   // 🏷 서식·자리도 이 창에서(⚠ 안 실으면 저장 때 지워진다)
      aiPos: (p.aiNotice && p.aiNotice.pos && typeof p.aiNotice.pos === 'object') ? p.aiNotice.pos : null,
      presetPrompt: p.presetPrompt || '', language: p.language || 'ko',
      silenceSec: p.silenceSec != null ? p.silenceSec : 0,
      quietMaxSec: p.quietMaxSec != null ? p.quietMaxSec : 0, quietEdge: !!p.quietEdge, wordAlign: !!p.wordAlign,   // ✂ 쉼 줄이기(Lab) — ⚠ 안 실으면 저장 때 지워진다
      // 🎭 화자별 목소리 [{name, voice}] — ⚠ 안 실으면 저장할 때 빈 값으로 덮인다(v0.3.8 계열)
      speakers: Array.isArray(p.speakers) ? p.speakers.map((r) => ({ name: r.name || '', voice: r.voice || '' }))
        : (p.speakers && typeof p.speakers === 'object' ? Object.keys(p.speakers).map((k) => ({ name: k, voice: p.speakers[k] })) : []),
      cfgValue: p.cfgValue != null ? p.cfgValue : 2,
      capLong: mkCap(p.capLong, lf),
      speedLong: p.speedLong != null ? p.speedLong : (lf.defaultTtsSpeed != null ? lf.defaultTtsSpeed : 1.15),
      ttsNormalize: p.ttsNormalize !== false,
      // 🎵 배경음악 — ⚠ 안 실으면 저장할 때 빈 값으로 덮인다
      bgmOn: !!p.bgmOn, bgmPath: p.bgmPath || '', bgmVolume: p.bgmVolume != null ? p.bgmVolume : 15,
      infoCards: !!p.infoCards,   // 📇 정보 카드(낱말·구간 표지·표·확인표)
      interludePauseSec: Number(p.interludePauseSec) > 0 ? Number(p.interludePauseSec) : 0,   // ⏸ 막간 쉼(초) — ⚠ 안 실으면 저장할 때 지워진다
      logoOn: !!p.logoOn, logoPath: p.logoPath || '', logoSize: p.logoSize != null ? p.logoSize : 12, logoX: p.logoX != null ? p.logoX : '', logoY: p.logoY != null ? p.logoY : '', kbSeg: VLook.normKbSeg(p.kbSeg), dissolveSec: VLook.normDissolve(p.dissolveSec), fx: VLook.normFxChan(p.fx),   // 🏷 채널 로고(+ 기본 자리 % — 비면 오른쪽 위)
      ttsTargetDb: p.ttsTargetDb != null ? p.ttsTargetDb : -15,
      styleLong: p.styleLong || p.styleId || 'chibi',
      styleThumb: p.styleThumb || '',   // 🖼 썸네일용 화풍 — 비우면 롱폼 것을 쓴다(대시보드가 그렇게 읽는다)
      imgEngine: normImgEngine(p.imgEngine), videoEngine: normVideoEngine(p.videoEngine || 'none'), // 이미지·비디오 제작 도구 기본값(채널 단위)
      outTarget: normOutTargetUi(p.outTarget), // ✏ 완성물 종류(채널 기본값)
      vidSel: normVidSel(p.vidSel),            // 🎬 영상 대상 방식(채널 기본값) — ⚠ 아래 저장 patch 에도 실을 것
      videoSound: VLook.normChanVsound(p.videoSound),   // 🔊 영상 소리(채널 기본값 · v1.0.61) — ⚠ 아래 저장 patch 에도 실을 것
      outLong: p.outLong || p.outputFolder || '',
      // ✏ 화이트보드 완성물이 떨어질 폴더 — 비어 있으면 main 이 윈도우 다운로드 폴더를 채워 보낸다.
      outWhiteboard: p.outWhiteboard || '',
      outUpload: p.outUpload || '',
      // ⬆ 유튜브 자동 업로드 — ⚠ 안 실으면 저장할 때 빈 값으로 덮인다(v0.3.8 계열)
      ytAuto: !!p.ytAuto, ytChannelId: p.ytChannelId || '',
      ytSchedule: { on: !!(p.ytSchedule && p.ytSchedule.on), time: (p.ytSchedule && p.ytSchedule.time) || '18:00' },   // ⏰ 예약 업로드(KST) · ⚠ 저장 patch 에도
      ytPrivacy: p.ytPrivacy === 'private' ? 'private' : 'unlisted',   // 👁 올릴 때 공개 상태(v1.0.58 · 기본 일부 공개 · 판정 core/yt-schedule.privacyFor) · ⚠ 저장 patch 에도
      ytPlaylist: p.ytPlaylist || '',   // 🧷 업로드 마무리 — 이 채널 영상을 담을 재생목록 이름(패키징에 없을 때) · ⚠ 저장 patch 에도
      // 💬 화이트보드 자막 모양(글자·위치·폰트) — 저장된 값이 없으면 기본값으로 시작한다.
      wbSub: { ...WB_SUB_DEFAULT, ...(p.wbSub || {}) },
      split: { intro: sl.introSentenceSize || 3, main: sl.mainSentenceSize || 10, short: sl.shortLen || 10, long: sl.longLen || 20, mode: sl.splitMode === 'sentence' ? 'sentence' : (sl.splitMode === 'h2' ? 'h2' : 'h3') },
      _raw: p,
    });
    setChTab('basic'); // 열 때마다 첫 탭부터
    api.ytStatus().then((st) => { if (st) setYtSt(st); }).catch(() => {});
    setChOpen(true);
  }
  // 채널(프리셋) 선택 시 그 채널이 지정한 시작 화면(startMode)으로 전환.
  async function switchModeForChannel(name) {
    restoringItemRef.current = false; // 사용자가 채널을 직접 골랐으니 그 채널 기본값(배속·스타일·AI고지)을 적용
    // 🔀 채널을 바꿔도 작업 순서를 **비우지 않는다**(v0.9.42 · 로이 2026-10-16 「다른 채널 대본도 넣고 순서대로」 — 옛 v0.7.26 「비운다」 폐기).
    //   그 뒤에 여는 대본이 새 채널로 들어간다 · 이미 든 대본은 자기 채널 그대로(set-queue-settings 가 다른 채널 헤더 값을 그 대본에 쓰지 않는다).
    setPresetName(name);
    setMenu('home');   // 채널을 바꾸면 늘 「홈」(옛 「대본·음성」)부터(로이 2026-09-26)
    try {
      const p = await api.getPresetDetail(name);
      // 옛 저장값(startMode:'shorts'|'playlist')은 롱폼으로 정규화 — 제거된 모드 화면에 진입하지 않게.
      const _sm0 = p && p.startMode;
      const sm = (_sm0 === 'book' || _sm0 === 'remotion') ? _sm0 : 'longform';
      await switchMode(sm, { keepChannel: true });   // 🌐 main 의 「보는 세계」도 함께 바꾼다(UI 만 바뀌면 출판 호출이 롱폼 세계로 간다)
    } catch {}
  }
  // 모달 내 참조음성 미리듣기
  // 참조음성 표시 이름 — `srv:<이름>`(서버 공용 라이브러리)은 ☁ 를 붙여 구분한다.
  function refLabel(p) {
    const s = String(p || '');
    if (!s) return '';
    return s.startsWith('srv:') ? `☁ ${s.slice(4)}` : s.split(/[\\/]/).pop();
  }
  async function playRef(p) {
    if (!p) return;
    if (prevKey === 'ref:' + p) { stopPreviewAudio(); return; }   // ■ — 다시 누르면 멈춤
    try { const url = await api.readAudio(p); playPreviewUrl(url, 'ref:' + p); }
    catch (e) { logline('미리듣기 실패: ' + e.message); }
  }
  // ── 🎨 보이스디자인 (Qwen3-TTS 온디맨드 서버) ─────────────────────────────
  async function openVoiceDesign() {
    setVdOpen(true); setVdWavUrl(''); setVdGenerated(false); setVdFilename('');
    await vdPrepare();
  }
  // 보이스디자인 서버 주소 저장/테스트 — 빈값이면 이 PC 에서 직접 실행(로컬), 값이 있으면 그 PC 의 서버 사용.
  async function saveVdSrv() {
    try { const c = await api.setQwenDesignConfig({ baseUrl: (vdSrv || '').trim() }); if (c && c.baseUrl != null) setVdSrv(c.baseUrl); }
    catch (e) { logline('보이스디자인 주소 저장 오류: ' + e.message); }
  }
  async function testVdSrv() {
    setSettingsMsg('⏳ 보이스디자인 서버 확인 중…');
    try {
      const st = await api.qwenDesignStatus();
      if (!st) { setSettingsMsg('❌ 상태를 확인할 수 없습니다.'); return; }
      const where = st.remote ? `원격 ${st.target}` : `이 PC (${st.target})`;
      const msg = st.loaded ? `✅ 보이스디자인 준비됨 — ${where}`
        : st.loading ? `⏳ 모델 로딩 중 — ${where} (잠시 후 다시 확인)`
        : st.running ? `⏳ 서버는 떠 있으나 모델 미로드 — ${where}`
        : st.remote ? `❌ 원격 서버에 연결할 수 없습니다 — ${where}\n메인 PC 에서 qwen-design 의 "4_서버_상시실행.bat" 을 실행해 두세요(한 번 켜 두면 계속 대기).`
        : `❌ 서버가 꺼져 있습니다 — ${where}\n${st.installed ? '보이스디자인 창을 열면 자동으로 켜집니다.' : '이 PC 엔 설치돼 있지 않습니다(메인 PC 주소를 넣어 원격으로 쓰세요).'}`;
      setSettingsMsg(msg);
    } catch (e) { setSettingsMsg('❌ 오류: ' + e.message); }
  }
  // 서버 준비(설치 확인 → start). 실패해도 재시도할 수 있게 분리 — 준비 전엔 생성 버튼을 못 누르게 vdReady 로 잠근다.
  async function vdPrepare() {
    setVdReady(false); setVdPreparing(true); setVdStatus('설치 확인 중…');
    try {
      const st = await api.qwenDesignStatus();
      if (!st || !st.installed) {
        setVdStatus('⚠ 이 PC 에는 보이스디자인이 설치돼 있지 않습니다.\n⚙ 설정 → 🖧 TTS 서버 의 「보이스디자인」 칸에 메인 PC 주소(예: http://서버PC주소:9893)를 넣으면 원격으로 쓸 수 있습니다.');
        setVdPreparing(false); return;
      }
      setVdStatus(st.remote
        ? `서버 준비 중… (원격 ${st.target})`
        : '서버 준비 중… (첫 실행은 모델 로딩으로 수 분 소요 — 이 창을 닫지 마세요)');
      const r = await api.qwenDesignStart();
      const keep = (msg) => (prev) => (/^(설치 확인|서버 준비)/.test(prev) ? msg : prev);   // 준비 중에 만든 베트남어 결과는 덮지 않는다
      if (r && r.ok) { setVdReady(true); setVdStatus(keep('준비 완료 — 목소리 설명을 입력하고 생성하세요.')); }
      else setVdStatus('⚠ 서버 준비 실패: ' + ((r && r.error) || '알 수 없음') + '\n「🔄 서버 다시 준비」 를 눌러 재시도할 수 있습니다.');
    } catch (e) { setVdStatus('오류: ' + e.message); }
    setVdPreparing(false);
  }
  // 🎨 후보 여러 개(v0.7.23 · 로이 「입력한 개수만큼 만들고 들어보고 맘에 드는 것을 저장」) — 같은 설명도 만들 때마다 목소리가 달라진다.
  //   후보는 차례로 하나씩 만든다(서버 GPU 하나). 처음 나온 후보를 바로 골라 들려주고, 나머지는 목록에 쌓인다(설명을 바꿔 더 만들면 이어 붙는다).
  async function vdGenerate() {
    const isVi = vdLang === 'vi';
    const instruct = isVi ? [vdOmni.gender, vdOmni.age, vdOmni.pitch].filter(Boolean).join(', ') : vdInstruct;
    if (!String(instruct || '').trim()) { setVdStatus('목소리 설명을 먼저 입력하세요.'); return; }
    const n = Math.max(1, Math.min(VD_MAX_COUNT, parseInt(vdCount, 10) || 1));
    if (!isVi) vdRemember(instruct);
    vdStopRef.current = false;
    setVdBusy(true);
    let made = 0, fail = 0, lastErr = '', first = true;
    for (let i = 0; i < n; i++) {
      if (vdStopRef.current) break;
      setVdStatus(`${isVi ? '베트남어 목소리' : '목소리'} 생성 중… ${i + 1} / ${n}${isVi ? ' (OmniVoice · 수 초 + 받아쓰기 확인)' : ' (하나에 수 초)'}`);
      try {
        const r = await api.qwenDesignGenerate({ instruct, text: vdText || undefined, language: vdLang, newBatch: vdCandsRef.current.length === 0 });
        if (r && r.ok) {
          const url = await api.readAudio(r.tempPath);
          const dur = Number(r.durationSec) || 0;
          const sg = r.suggest || {};
          const c = { tempPath: r.tempPath, url: url || '', dur, s: Number(sg.start) || 0, e: Number(sg.end) || dur, text: r.text || vdText || '', cutText: r.suggestText || '', instruct, asrMatch: r.asrMatch, asrText: r.asrText, n: ++vdSeqRef.current };
          vdCandsRef.current = [...vdCandsRef.current, c];
          setVdCands(vdCandsRef.current);
          made++;
          if (first) { first = false; vdPickCand(c, true); }   // 첫 후보는 바로 듣는다 — 나머지는 목록에서 골라 듣기
        } else { fail++; lastErr = (r && r.error) || '알 수 없음'; if (r && /서버|로딩|연결/.test(lastErr)) break; }
      } catch (e) { fail++; lastErr = e.message; }
    }
    setVdBusy(false);
    const stopped = vdStopRef.current ? ' (그만 — 여기까지)' : '';
    if (!made) { setVdStatus('⚠ 생성 실패: ' + lastErr); return; }
    // 🌏 외국어는 후보마다 받아쓰기로 제대로 읽혔는지 알려 준다(로이가 베트남어·일본어를 귀로 판정하기 어렵다)
    const asr = vdCandsRef.current.slice(-made).filter((c) => c.asrMatch != null)
      .map((c) => `\n🔎 받아쓰기 확인: ${Math.round(c.asrMatch * 100)}% 일치${c.asrMatch >= 0.95 ? ' ✅' : ' ⚠ 다시 만들어 보세요'} — 후보 ${c.n} 「${String(c.asrText || '').slice(0, 80)}」`).join('');
    setVdStatus(`후보 ${made}개 생성${fail ? ` · 실패 ${fail}개(${lastErr})` : ''}${stopped} — 후보를 눌러 들어보고, 마음에 드는 것을 고른 뒤 쓸 구간을 정해 저장하세요.${asr}`);
  }
  // 후보 하나를 「지금 고른 목소리」로 — 파형·구간·참조텍스트가 그 후보 것으로 바뀐다(저장도 이 후보)
  function vdPickCand(c, play) {
    setVdCur(c.tempPath);
    setVdWavUrl(c.url); setVdGenerated(true);
    setVdDur(c.dur); setVdSel({ s: c.s, e: c.e });
    setVdRefText(c.cutText || c.text);   // ✂ 쉼에서 끊은 구간이면 그 구간에 맞춘 참조텍스트
    vdBuildPeaks(c.url);
    if (play) playPreviewUrl(c.url, 'vdc:' + c.tempPath);
  }
  function vdDropCand(c) {
    vdCandsRef.current = vdCandsRef.current.filter((x) => x.tempPath !== c.tempPath);
    setVdCands(vdCandsRef.current);
    if (vdCur === c.tempPath) { setVdCur(''); setVdWavUrl(''); setVdGenerated(false); setVdPeaks(null); setVdDur(0); setVdSel({ s: 0, e: 0 }); }
    if (prevKey === 'vdc:' + c.tempPath) stopPreviewAudio();
  }
  function vdClearCands() {
    stopPreviewAudio();
    vdCandsRef.current = []; setVdCands([]); setVdCur('');
    setVdWavUrl(''); setVdGenerated(false); setVdPeaks(null); setVdDur(0); setVdSel({ s: 0, e: 0 });
  }
  // ▶ 후보 이어 듣기 — 앞 3초씩이 아니라 통째로 차례대로(같은 문장이라 목소리만 비교된다). 다시 누르면 멈춤.
  function vdPlayAll() {
    if (prevKey && prevKey.startsWith('vdall')) { stopPreviewAudio(); return; }
    const list = vdCandsRef.current.slice();
    const step = (i) => {
      if (i >= list.length) { stopPreviewAudio(); return; }
      stopPreviewAudio();
      const a = new Audio(list[i].url);
      previewAudioRef.current = a; setPrevKey('vdall:' + list[i].tempPath);
      a.onended = () => { if (previewAudioRef.current === a) step(i + 1); };
      a.play().catch(() => { if (previewAudioRef.current === a) step(i + 1); });
    };
    step(0);
  }
  // 최근 목소리 설명(이 PC · 최근 10개) — 잘 나온 설명을 다시 쓰기 쉽게
  // 🤖 보이스디자인 설명 만들기(v0.7.94 · Claude API)
  const [vdWish, setVdWish] = useState('');
  const [vdWishBusy, setVdWishBusy] = useState(false);
  async function vdMakeInstruct() {
    const wish = vdWish.trim(); if (!wish || vdWishBusy) return;
    setVdWishBusy(true); setVdStatus('🤖 Claude 가 목소리 설명을 쓰는 중…');
    try {
      const r = await api.claudeVoiceInstruct({ wish, lang: vdLang, current: vdInstruct });
      if (r && r.ok) { setVdInstruct(r.instruct); setVdStatus('🤖 설명을 넣었습니다 — 고쳐 쓰거나 바로 「생성」을 누르세요'); }
      else setVdStatus('⚠ ' + ((r && r.error) || '설명을 만들지 못했습니다'));
    } catch (e) { setVdStatus('⚠ ' + e.message); }
    finally { setVdWishBusy(false); }
  }
  function vdRemember(instruct) {
    const t = String(instruct || '').trim(); if (!t) return;
    const next = [t, ...vdRecent.filter((x) => x !== t)].slice(0, 10);
    setVdRecent(next);
    try { localStorage.setItem('pm.vdRecent', JSON.stringify(next)); } catch {}
  }
  // 설명 도우미 — 누르면 영어 낱말을 설명에 넣고, 이미 있으면 뺀다(보이스디자인은 영어 설명을 잘 따른다)
  function vdToggleChip(v) {
    const parts = String(vdInstruct || '').split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
    const has = parts.some((x) => x.toLowerCase() === v.toLowerCase());
    setVdInstruct((has ? parts.filter((x) => x.toLowerCase() !== v.toLowerCase()) : [...parts, v]).join(', '));
  }
  // ── ✂ 슬라이스 도우미 ──
  // 파형 봉우리 계산 — Web Audio 로 디코드(추가 의존성 없음). 실패하면 파형만 안 보이고 나머지는 정상 동작.
  async function vdBuildPeaks(url) {
    setVdPeaks(null);
    if (!url) return;
    try {
      const ab = await (await fetch(url)).arrayBuffer();
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const audio = await ctx.decodeAudioData(ab);
      const ch = audio.getChannelData(0);
      const N = 900, step = Math.max(1, Math.floor(ch.length / N));
      const peaks = [];
      for (let i = 0; i < N; i++) {
        let mn = 1, mx = -1;
        for (let j = i * step, end = Math.min(ch.length, j + step); j < end; j++) { const v = ch[j]; if (v < mn) mn = v; if (v > mx) mx = v; }
        peaks.push(mn > mx ? { min: 0, max: 0 } : { min: mn, max: mx });
      }
      setVdPeaks(peaks);
      try { ctx.close(); } catch {}
    } catch (e) { logline('파형 표시 실패(기능엔 영향 없음): ' + e.message); }
  }
  const vdClamp = (v) => Math.max(0, Math.min(vdDur || 0, Math.round((Number(v) || 0) * 1000) / 1000));
  // 캔버스 x 좌표 → 초
  function vdSecAt(ev) {
    const c = vdCanvasRef.current; if (!c || !vdDur) return 0;
    const r = c.getBoundingClientRect();
    return vdClamp(((ev.clientX - r.left) / r.width) * vdDur);
  }
  // 드래그: 손잡이 근처를 잡으면 그 쪽을 옮기고, 아니면 새 구간을 그린다
  function vdMouseDown(ev) {
    if (!vdDur) return;
    const t = vdSecAt(ev);
    const near = (vdDur / (vdCanvasRef.current?.clientWidth || 600)) * 8; // 8px 이내
    let mode = 'new';
    if (Math.abs(t - vdSel.s) <= near) mode = 's';
    else if (Math.abs(t - vdSel.e) <= near) mode = 'e';
    let anchor = t;
    if (mode === 'new') setVdSel({ s: t, e: t });
    const move = (e2) => {
      const t2 = vdSecAt(e2);
      if (mode === 's') setVdSel((p) => ({ s: Math.min(t2, p.e - 0.02), e: p.e }));
      else if (mode === 'e') setVdSel((p) => ({ s: p.s, e: Math.max(t2, p.s + 0.02) }));
      else setVdSel({ s: Math.min(anchor, t2), e: Math.max(anchor, t2) });
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  }
  // 「≈N초」 — 시작점부터 약 N초 지점에서, **소리가 아직 살아 있는 마지막 순간**에 끊는다.
  //   🔴 처음엔 "가장 조용한 지점(말이 쉬는 곳)"을 찾게 만들었는데 **정반대였다** — 그 조용한 곳이 바로
  //     우리가 없애려던 문장 끝 감쇠·무음이라, 잘라도 끝이 0%인 참조음성이 나왔다(실측 3.0%·0.1%).
  //     에너지 임계 기준으로 끊으면 20~38% 로 살아난다. 끝맺음이 또렷한 게 목적이므로 이쪽을 택한다.
  //   ⚠ 대신 단어 중간에서 끊길 수 있다 → 참조텍스트에서 마지막 조각 단어를 빼라고 안내한다.
  function vdCutAbout(sec) {
    if (!vdDur) return;
    const target = Math.min(vdDur, vdSel.s + sec);
    if (!vdPeaks || !vdPeaks.length) { setVdSel((p) => ({ ...p, e: Math.max(p.s + 0.02, target) })); return; }
    const secOf = (i) => (i / vdPeaks.length) * vdDur;
    const energy = (i) => Math.abs(vdPeaks[i].max) + Math.abs(vdPeaks[i].min);
    // 임계는 **최대 진폭이 아니라 "말하는 구간의 대표 음량"** 기준. 최대값 기준(peak×0.4)으로 하면
    //   순간적으로 튄 한 지점이 기준을 끌어올려 통과 지점이 드물어지고, 결과가 목표보다 훨씬 짧아졌다
    //   (실측: 5초 요청에 3.50초). 대표음량×0.8 이면 4.93초·끝 27.5% 로 균형이 맞는다.
    const all = vdPeaks.map((p) => Math.abs(p.max) + Math.abs(p.min));
    const peak = Math.max(...all);
    const loud = all.filter((v) => v >= peak * 0.1).sort((a, b) => a - b);
    const th = (loud[Math.floor(loud.length / 2)] || peak) * 0.8;
    // 목표(≈N초) 앞뒤 1.5초 안에서, 소리가 또렷한 지점 중 **목표에 가장 가까운** 곳.
    //   앞쪽만 보면 직전에 긴 쉼이 있을 때 3.5초처럼 많이 짧아진다 → 뒤쪽도 함께 본다.
    let at = -1, bestD = Infinity;
    for (let i = 0; i < vdPeaks.length; i++) {
      const t = secOf(i);
      if (t <= vdSel.s + 0.3 || t > Math.min(vdDur, target + 1.5)) continue;
      if (energy(i) < th) continue;
      const d = Math.abs(t - target);
      if (d < bestD) { bestD = d; at = t; }
    }
    const end = vdClamp(Math.max(vdSel.s + 0.02, (at >= 0 ? at + 0.03 : target)));
    setVdSel((p) => ({ ...p, e: end }));
    setVdStatus(`✂ ${end.toFixed(2)}초에서 끊었습니다 (소리가 살아 있는 지점) — ⚠ 참조텍스트를 여기까지 들리는 말로 맞추세요. 끝이 잘린 단어는 빼는 게 좋습니다.`);
  }
  // 선택 구간만 재생 — 잘라낸 결과가 어떻게 들릴지 확인
  const [vdSelPlaying, setVdSelPlaying] = useState(false);
  function vdPlaySel() {
    const a = vdAudioRef.current; if (!a) return;
    if (vdSelPlaying) { a.pause(); setVdSelPlaying(false); return; }   // ■ — 다시 누르면 멈춤
    a.currentTime = vdSel.s; a.play(); setVdSelPlaying(true);
    const stop = () => { if (a.currentTime >= vdSel.e || a.paused) { a.pause(); a.removeEventListener('timeupdate', stop); setVdSelPlaying(false); } };
    a.addEventListener('timeupdate', stop);
    a.onpause = () => setVdSelPlaying(false);
  }
  async function vdSave() {
    const fn = (vdFilename || '').trim();
    if (!fn) { setVdStatus('저장할 파일명을 입력하세요.'); return; }
    if (!vdGenerated) { setVdStatus('먼저 목소리를 생성하세요.'); return; }
    if (vdDur && vdSel.e <= vdSel.s) { setVdStatus('⚠ 저장할 구간이 비어 있습니다.'); return; }
    setVdBusy(true); setVdStatus('저장 중…');
    try {
      const _ta = vdTagAuto(vdLang === 'vi' ? '' : vdInstruct, vdLang, vdOmni);
      const tags = { gender: vdTags.gender ?? _ta.gender, age: vdTags.age ?? _ta.age, lang: vdTags.lang ?? _ta.lang, kw: vdTags.kw ?? _ta.kw };   // 🏷 검색용 태그(OmniVoice 분류 + 키워드)
      const r = await api.qwenDesignSave({ filename: fn, startSec: vdSel.s, endSec: vdSel.e, text: vdRefText, tempPath: vdCur || undefined, tags });   // 🎨 고른 후보
      if (r && r.ok) {
        try { const list = await api.listRefAudio(); setChRefList(Array.isArray(list) ? list : []); } catch {}
        setVdFilename(''); setVdTags({});
        // 🔊 음성 설정의 탭에서 만들었으면 채널 편집 값(ch)을 건드리지 않는다 — 열려 있지 않은 채널 편집에 값이 박힌다(v0.7.22)
        if (vdInTab) setVdStatus(`✔ 저장됨: ${r.name} (${(r.durationSec || 0).toFixed(2)}초) — OmniVoice 탭 목록에 추가됩니다. 그 탭에서 카드를 골라 「저장」하면 채널에 지정됩니다.`);
        else {
          setCh((c) => ({ ...c, voiceCloneRefAudio: r.path, voiceCloneRefText: r.text || vdRefText }));
          setVdStatus(`✔ 저장됨: ${r.name} (${(r.durationSec || 0).toFixed(2)}초) — 참조음성 목록에 추가 + 이 채널에 지정했습니다. (채널편집 창에서 “저장”을 눌러야 최종 반영)`);
        }
      } else setVdStatus('⚠ 저장 실패: ' + ((r && r.error) || '알 수 없음'));
    } catch (e) { setVdStatus('오류: ' + e.message); }
    setVdBusy(false);
  }
  // 🎨 보이스디자인 본문 — 채널 편집의 🎨 디자인(팝업)과 🔊 음성 설정의 🎨 보이스디자인 **탭**(v0.7.22 · 로이 「다른 탭들처럼 그 창 안에」)이 같은 본문을 쓴다
  function vdBodyEl() {
    return (<>
              <p className="meta" style={{ margin: '0 0 12px' }}>목소리를 글로 설명 → <b>생성</b>해서 들어보고 → <b>쓸 구간을 골라</b> 파일명을 입력해 저장하면 참조음성 목록에 추가돼 어느 채널에서든 쓸 수 있습니다. (창을 닫으면 디자인 서버는 자동으로 꺼집니다)<br />
                ✂ <b>끝은 잘라 쓰는 걸 권합니다</b> — 생성된 음성은 문장 끝이 서서히 작아지는데(모델 특성), 그대로 참조음성으로 쓰면 <b>TTS 문장 끝이 계속 끊기는 느낌</b>이 납니다. 길게 만들고 <b>또렷한 5초 남짓</b>만 남기세요.</p>
              <div className="frow"><label title="이 목소리로 읽을 언어. 베트남어는 보이스디자인 모델이 지원하지 않아 OmniVoice 목소리 설명으로 만듭니다(참조음성으로 쓰면 새 문장 12/12 정확 — 실측)">언어</label>
                <select data-testid="vd-lang" value={vdLang} onChange={(e) => {
                  const nl = e.target.value;
                  // 예문이 이전 언어의 기본 문장 그대로면 새 언어의 기본 문장으로 바꿔 준다(직접 고친 문장은 그대로)
                  if (Object.values(VD_SAMPLE_TEXT).includes(vdText.trim()) || VD_SAMPLE_LEN.some(([, t]) => t === vdText.trim())) setVdText(VD_SAMPLE_TEXT[nl] || vdText);
                  setVdLang(nl);
                }}>
                  <option value="Korean">한국어</option>
                  <option value="Japanese">日本語 (일본어)</option>
                  <option value="vi">Tiếng Việt (베트남어 · OmniVoice)</option>
                </select></div>
              {vdLang === 'vi' ? (
                <div className="frow"><label title="OmniVoice 목소리 설명은 정해진 낱말만 받습니다">목소리</label>
                  <select data-testid="vd-gender" value={vdOmni.gender} onChange={(e) => setVdOmni({ ...vdOmni, gender: e.target.value })}>
                    <option value="male">남성</option><option value="female">여성</option></select>
                  <select data-testid="vd-age" value={vdOmni.age} onChange={(e) => setVdOmni({ ...vdOmni, age: e.target.value })}>
                    <option value="child">어린이</option><option value="teenager">청소년</option><option value="young adult">청년</option>
                    <option value="middle-aged">중년</option><option value="elderly">노년</option></select>
                  <select data-testid="vd-pitch" value={vdOmni.pitch} onChange={(e) => setVdOmni({ ...vdOmni, pitch: e.target.value })}>
                    <option value="very low pitch">아주 낮게</option><option value="low pitch">낮게</option><option value="moderate pitch">보통</option>
                    <option value="high pitch">높게</option><option value="very high pitch">아주 높게</option></select>
                  <span className="meta">같은 설정도 만들 때마다 목소리가 달라집니다 — 마음에 들 때까지 다시 만드세요</span>
                </div>
              ) : (
                <div className="frow" style={{ alignItems: 'flex-start' }}><label>목소리 설명</label>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <textarea data-testid="vd-instruct" rows="3" style={{ width: '100%', boxSizing: 'border-box' }} placeholder="영어로 입력해주세요. (아래 🤖 칸에 한국어로 적으면 Claude 가 영어 설명을 써 줍니다)" value={vdInstruct} onChange={(e) => setVdInstruct(e.target.value)} />
                    {/* 🤖 v0.7.94 — 한국어로 원하는 목소리 → Claude API 가 보이스디자인용 영어 설명 한 줄 */}
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input data-testid="vd-wish" style={{ flex: 1, minWidth: 0 }} placeholder="🤖 한국어로 원하는 목소리 (예: 60대 남자, 낮고 따뜻하게, 옛이야기 들려주듯 천천히)" value={vdWish}
                        onChange={(e) => setVdWish(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) vdMakeInstruct(); }} />
                      <button type="button" className="ghost" data-testid="vd-wish-btn" disabled={vdWishBusy || !vdWish.trim()} title="Claude API 로 영어 목소리 설명을 만들어 위 칸에 넣습니다(요금 아주 적음)" onClick={vdMakeInstruct}>{vdWishBusy ? '⏳ 만드는 중…' : '🤖 설명 만들기'}</button>
                    </div>
                    {/* 🧩 설명 도우미 — 눌러서 영어 낱말 넣기/빼기 (v0.7.23) */}
                    <div data-testid="vd-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', marginTop: 4 }}>
                      {VD_CHIPS.map(([grp, items]) => (
                        <span key={grp} style={{ display: 'inline-flex', gap: 3, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span className="meta" style={{ fontSize: 11 }}>{grp}</span>
                          {items.map(([ko, en]) => { const on = String(vdInstruct || '').toLowerCase().split(/\s*,\s*/).includes(en.toLowerCase()); return (
                            <button key={en} type="button" className={on ? '' : 'ghost'} title={en} onClick={() => vdToggleChip(en)}
                              style={{ padding: '1px 7px', fontSize: 11, borderRadius: 10 }}>{ko}</button>); })}
                        </span>))}
                      {vdRecent.length ? (
                        <select data-testid="vd-recent" value="" style={{ fontSize: 11, padding: '1px 4px', maxWidth: 220 }} title="최근에 쓴 목소리 설명(이 PC · 10개)" onChange={(e) => { if (e.target.value) setVdInstruct(e.target.value); }}>
                          <option value="">🕘 최근 설명…</option>
                          {vdRecent.map((t) => <option key={t} value={t}>{t.length > 60 ? t.slice(0, 60) + '…' : t}</option>)}
                        </select>) : null}
                    </div>
                  </div></div>
              )}
              <div className="frow" style={{ alignItems: 'flex-start' }}><label title="자유롭게 바꿀 수 있습니다. 이 문장이 그대로 저장되는 .txt(참조텍스트)가 됩니다">미리들을 문장</label>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <textarea rows="2" style={{ width: '100%', boxSizing: 'border-box' }} placeholder="이 문장을 그 목소리로 읽어 미리듣기 합니다 (자유 수정 가능)" value={vdText} onChange={(e) => setVdText(e.target.value)} />
                  <div className="meta" data-testid="vd-len" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 3, fontSize: 11 }}>
                    {vdLang === 'Korean' ? (<>길이
                      {VD_SAMPLE_LEN.map(([nm, t]) => (
                        <button key={nm} type="button" className={vdText.trim() === t ? '' : 'ghost'} style={{ padding: '1px 8px', fontSize: 11, borderRadius: 10 }}
                          title={t} onClick={() => setVdText(t)}>{nm}</button>))}</>) : null}
                    <span>{vdText.trim().length}자 · 약 {Math.max(1, Math.round(vdText.trim().length / 7))}초 — 쉼표(,)나 문장 사이 쉼이 <b>3초 안팎</b>에 있어야 저장할 때 그 쉼에서 끊습니다(끝이 말 도중에 끊기면 새 문장 앞에 「니다」 같은 꼬리가 붙습니다)</span>
                  </div>
                </div></div>
              <div className="frow"><label></label>
                {/* 준비(vdReady) 전엔 잠금 — 안 잠그면 '서버 미기동' 오류가 뜨면서 진짜 원인(설치 안 됨·준비 실패)이 덮인다 */}
                {/* 베트남어는 OmniVoice 로 만들므로 보이스디자인 서버 준비를 기다리지 않는다 */}
                <input data-testid="vd-count" type="number" min="1" max={VD_MAX_COUNT} className="nbox" style={{ width: 52, flex: '0 0 auto' }} value={vdCount} disabled={vdBusy}
                  title={`한 번에 만들 후보 수(1~${VD_MAX_COUNT}) — 같은 설명도 만들 때마다 목소리가 달라집니다`}
                  onChange={(e) => { setVdCount(e.target.value); try { localStorage.setItem('pm.vdCount', e.target.value); } catch {} }} />
                <span className="meta" style={{ flex: '0 0 auto' }}>개</span>
                <button data-testid="vd-generate" onClick={vdGenerate} disabled={vdBusy || (vdLang !== 'vi' && (!vdReady || vdPreparing))}
                  title={vdReady || vdLang === 'vi' ? '이 설명으로 후보를 입력한 개수만큼 만듭니다' : '서버 준비가 끝나면 활성화됩니다'}>🎨 목소리 생성</button>
                {vdBusy ? <button data-testid="vd-stop" className="ghost" title="지금 만드는 것까지만 만들고 멈춥니다" onClick={() => { vdStopRef.current = true; setVdStatus('⏹ 지금 만드는 것까지만 만들고 멈춥니다…'); }}>⏹ 그만</button> : null}
                {!vdReady && !vdBusy && !vdPreparing ? <button className="ghost" title="설치 확인 + 서버 준비를 다시 시도" onClick={vdPrepare}>🔄 서버 다시 준비</button> : null}
                <button className="ghost" style={{ marginLeft: 'auto' }} title="참조음성이 저장되는 폴더 열기" onClick={() => api.openRefFolder('')}>📂 참조음성 폴더</button>
              </div>
              {/* 🎨 후보 목록 — 눌러서 듣고 고른다. 고른 후보가 아래 파형·저장의 대상(v0.7.23) */}
              {vdCands.length ? (
                <div className="frow" style={{ alignItems: 'flex-start' }}><label>후보</label>
                  <div data-testid="vd-cands" style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {vdCands.map((c) => { const cur = vdCur === c.tempPath; const playing = prevKey === 'vdc:' + c.tempPath || prevKey === 'vdall:' + c.tempPath; return (
                        <span key={c.tempPath} data-testid="vd-cand" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 6px', borderRadius: 8, border: cur ? '2px solid #c18a42' : '1px solid var(--line)', background: cur ? '#fbf1e2' : 'transparent' }}
                          title={`설명: ${c.instruct}
길이 ${c.dur.toFixed(1)}초${c.asrMatch != null ? `
받아쓰기 ${Math.round(c.asrMatch * 100)}% 일치` : ''}`}>
                          <button className="ghost" style={{ padding: '1px 7px' }} onClick={() => (playing ? stopPreviewAudio() : vdPickCand(c, true))}>{playing ? '■' : '▶'} 후보 {c.n}</button>
                          <span className="meta" style={{ fontSize: 11 }}>{c.dur.toFixed(1)}초{c.asrMatch != null ? ` · ${Math.round(c.asrMatch * 100)}%` : ''}</span>
                          {cur ? <b style={{ fontSize: 11, color: 'var(--fg-a8692a,#a8692a)' }}>✔ 고름</b> : <button className="ghost" style={{ padding: '1px 6px', fontSize: 11 }} onClick={() => vdPickCand(c, false)}>고르기</button>}
                          <button className="ghost" style={{ padding: '0 5px', fontSize: 11 }} title="이 후보 버리기" onClick={() => vdDropCand(c)}>✕</button>
                        </span>); })}
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                      {vdCands.length > 1 ? <button className="ghost" data-testid="vd-playall" onClick={vdPlayAll} title="후보를 차례대로 모두 들어 봅니다(같은 문장이라 목소리만 비교됩니다)">{prevKey && prevKey.startsWith('vdall') ? '■ 멈춤' : '▶ 차례로 모두 듣기'}</button> : null}
                      <button className="ghost" disabled={vdBusy} onClick={vdClearCands} title="후보를 모두 지웁니다(저장한 목소리는 그대로)">🗑 후보 비우기</button>
                    </div>
                  </div></div>) : null}
              {vdWavUrl ? <div className="frow"><label></label><audio ref={vdAudioRef} controls src={vdWavUrl} style={{ flex: 1 }} /></div> : null}
              {vdGenerated ? (<>
                {/* ✂ 슬라이스 — 끝의 감쇠(페이드) 구간을 빼고 저장하면 합성 문장 끝이 끊기지 않는다 */}
                <div className="frow" style={{ alignItems: 'flex-start' }}>
                  <label title="드래그해서 저장할 구간을 고르세요. 손잡이(주황=시작·빨강=끝)를 잡아 미세 조정할 수 있습니다.">쓸 구간</label>
                  <div style={{ flex: 1 }}>
                    <canvas ref={vdCanvasRef} onMouseDown={vdMouseDown}
                      style={{ width: '100%', height: 110, border: '1px solid var(--line)', borderRadius: 6, cursor: 'ew-resize', display: 'block' }} />
                    <div className="frow" style={{ marginTop: 6, gap: 6, flexWrap: 'wrap' }}>
                      <span className="meta">시작</span>
                      <input type="number" step="0.05" min="0" max={vdDur || 0} style={{ width: 84 }} value={vdSel.s.toFixed(2)}
                        onChange={(e) => setVdSel((p) => ({ ...p, s: Math.min(vdClamp(e.target.value), p.e - 0.02) }))} />
                      <span className="meta">끝</span>
                      <input type="number" step="0.05" min="0" max={vdDur || 0} style={{ width: 84 }} value={vdSel.e.toFixed(2)}
                        onChange={(e) => setVdSel((p) => ({ ...p, e: Math.max(vdClamp(e.target.value), p.s + 0.02) }))} />
                      <span className="meta">초 · 길이 <b>{Math.max(0, vdSel.e - vdSel.s).toFixed(2)}초</b> / 원본 {vdDur.toFixed(2)}초</span>
                      <button className="ghost" onClick={vdPlaySel} title="선택한 구간만 재생 / 멈춤 — 저장될 소리를 그대로 확인">{vdSelPlaying ? '■ 멈춤' : '▶ 구간 듣기'}</button>
                      <button className="ghost" onClick={() => vdCutAbout(5)} title="시작점부터 약 5초 — 단어가 잘리지 않게 그 부근의 쉬는 지점에서 끊습니다">✂ ≈5초</button>
                      <button className="ghost" data-testid="vd-auto-cut" onClick={() => { const c = vdCandsRef.current.find((x) => x.tempPath === vdCur); if (c) { setVdSel({ s: c.s, e: c.e }); setVdRefText(c.cutText || c.text); setVdStatus(c.cutText ? '✂ 말 사이 쉼에서 끊고, 참조텍스트도 그 구간에 맞췄습니다.' : '✂ 자동 구간으로 되돌렸습니다.'); } }}
                        title="말 사이 쉼에서 자동으로 끊고 참조텍스트를 그 구간에 맞춥니다 — 소리가 말 도중에 끝나면 새 문장 앞에 꼬리(「니다」)가 붙습니다">✂ 쉼에서 끊기(자동)</button>
                      <button className="ghost" onClick={() => setVdSel({ s: 0, e: vdDur })} title="원본 전체로 되돌리기">↺ 전체</button>
                    </div>
                  </div>
                </div>
                <div className="frow" style={{ alignItems: 'flex-start' }}>
                  <label title="참조음성(.wav)과 짝이 되는 .txt 입니다. 실제로 들리는 말과 다르면 음성 복제 품질이 떨어집니다.">참조텍스트</label>
                  <textarea rows="2" value={vdRefText} onChange={(e) => setVdRefText(e.target.value)}
                    placeholder="선택 구간에서 실제로 들리는 말만 남기세요" /></div>
                <div className="meta" style={{ margin: '-6px 0 8px 96px' }}>⚠ 구간을 잘랐으면 <b>이 문장도 들리는 부분만</b> 남겨야 합니다 — 음성과 글이 어긋나면 복제가 흐트러집니다.</div>
                {(() => { const ta = vdTagAuto(vdLang === 'vi' ? '' : vdInstruct, vdLang, vdOmni); const tv = (k) => (vdTags[k] ?? ta[k]); const setT = (k, v) => setVdTags((p) => ({ ...p, [k]: v })); return (
                <div className="frow" data-testid="vd-tags" style={{ alignItems: 'flex-start' }}>
                  <label title="저장하면 음성 설정(OmniVoice 탭)의 거르기·검색에 쓰입니다. 비워 두면 위 설명에서 자동으로 채웁니다.">🏷 태그</label>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select data-testid="vd-tag-gender" value={tv('gender')} onChange={(e) => setT('gender', e.target.value)}>
                      <option value="">성별 —</option><option value="male">♂ 남성</option><option value="female">♀ 여성</option></select>
                    <select data-testid="vd-tag-age" value={tv('age')} onChange={(e) => setT('age', e.target.value)}>
                      <option value="">연령대 —</option><option value="child">어린이</option><option value="young">청년</option><option value="middle">중년</option><option value="old">노년</option></select>
                    <select data-testid="vd-tag-lang" value={tv('lang')} onChange={(e) => setT('lang', e.target.value)}>
                      <option value="ko">한국어</option><option value="ja">일본어</option><option value="vi">베트남어</option><option value="en">영어</option></select>
                    <input data-testid="vd-tag-kw" style={{ flex: 1, minWidth: 180 }} placeholder="키워드(쉼표로) 예: 다정한, 웃음, 할머니, 동화" value={tv('kw')} onChange={(e) => setT('kw', e.target.value)} />
                  </div>
                </div>); })()}
                <div className="frow"><label>파일명</label>
                  <input placeholder="예: 고전서재_내레이터" value={vdFilename} onChange={(e) => setVdFilename(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') vdSave(); }} style={{ flex: 1 }} />
                  <button onClick={vdSave} disabled={vdBusy} title="선택한 구간만 잘라 참조음성 목록에 추가 (.wav + 같은이름.txt 생성)">💾 저장</button>
                </div>
              </>) : null}
              <div className="meta" style={{ minHeight: 22, whiteSpace: 'pre-wrap', color: vdStatus.startsWith('⚠') ? '#c0392b' : undefined }}>{vdBusy || vdPreparing ? '⏳ ' : ''}{vdStatus}</div>
    </>);
  }
  // 🔊 음성 설정 창의 🎨 탭 — 팝업 대신 그 창 안에 그린다. 탭을 떠나거나 창을 닫으면 closeVoiceDesign(서버 끔 · OmniVoice 목록 새로)
  useEffect(() => { if (!ttsEng && vdInTab) closeVoiceDesign(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ttsEng]);
  async function openVoiceDesignTab() {
    setVdInTab(true); setVdWavUrl(''); setVdGenerated(false); setVdFilename('');
    await vdPrepare();
  }
  async function closeVoiceDesign() {
    setVdOpen(false); setVdInTab(false); setVdRev((n) => n + 1); setVdReady(false); // 음성 설정 창이 OmniVoice 목록을 새로 읽게 · 서버를 끄므로 준비 상태도 해제(다시 열면 재준비)
    setVdGenerated(false); setVdWavUrl(''); setVdPeaks(null); setVdDur(0); setVdSel({ s: 0, e: 0 }); // 지난 파형·구간이 남지 않게
    vdStopRef.current = true; vdCandsRef.current = []; setVdCands([]); setVdCur('');   // 후보 목록도(파일은 다음 생성이 치운다)
    try { await api.qwenDesignStop(); } catch {}
  }
  async function saveChannel() {
    if (!ch) return;
    const numOr = (v, d) => (v !== '' && v != null && !isNaN(Number(v)) ? Number(v) : d);
    const capToStyle = (c) => ({ size: String(c.size), align: c.align, yAlign: c.yAlign, yOffset: yOffsetOf(c), xOffset: (parseFloat(c.xFine) || 0) * 0.0025, ...capLookOf(c) });
    const patch = {
      group: (ch.group || '').trim(),                     // 드롭다운 구분(그룹) — 같은 그룹끼리 묶고 ─── 그룹명 ─── 구분선
      engine: ch.engine || 'omnivoice',
      startMode: ch.startMode || 'longform',              // 이 채널 선택 시 시작할 화면(모드)
      dictPath: (ch.dictPath || '').trim(),               // 🎬 리모션 발음사전(.md) — 비우면 사전 없이 합성
      outImages: (ch.outImages || '').trim(),             // 🖼 리모션 그림 출력 뿌리(TSV 1번 칸이 그 아래 경로)
      imgTsvFolder: (ch.imgTsvFolder || '').trim(),       // 🖼 그림목록 TSV 폴더(같은 번호끼리 자동 연결)
      voice: ch.voice || '',                              // 음성 식별자(레거시 값 보존 — 표시용)
      voiceCloneRefAudio: (ch.voiceCloneRefAudio || '').trim(),
      voiceCloneRefText: (ch.voiceCloneRefText || '').trim(),
      scriptFolder: (ch.scriptFolder || '').trim(),       // 대본폴더 공유
      presetPrompt: ch.presetPrompt || '',
      language: ch.language || 'ko',
      silenceSec: numOr(ch.silenceSec, 0),
      quietMaxSec: Math.max(0, Math.min(3, numOr(ch.quietMaxSec, 0))), quietEdge: !!ch.quietEdge, wordAlign: !!ch.wordAlign,   // ✂ 쉼 줄이기 · 🔤 단어 자리 맞추기(Lab)
      bgmOn: !!ch.bgmOn, bgmPath: (ch.bgmPath || '').trim(), bgmVolume: Math.max(0, Math.min(100, numOr(ch.bgmVolume, 15))),   // 🎵 배경음악
      logoOn: !!ch.logoOn, logoPath: (ch.logoPath || '').trim(), logoSize: Math.max(4, Math.min(40, numOr(ch.logoSize, 12))),   // 🏷 채널 로고
      kbSeg: VLook.normKbSeg(ch.kbSeg),   // 🎞 채널 기본 켄번스 구간 — ⚠ 안 실으면 저장할 때 지워진다
      dissolveSec: VLook.normDissolve(ch.dissolveSec),   // 🌫 채널 디졸브 — ⚠ 안 실으면 저장할 때 지워진다
      infoCards: !!ch.infoCards,   // 📇 정보 카드 — ⚠ 안 실으면 저장할 때 지워진다
      interludePauseSec: Math.max(0, Math.min(15, numOr(ch.interludePauseSec, 0))),   // ⏸ 막간 쉼(초 · 0 = 끔) — ⚠ 안 실으면 저장할 때 지워진다
      fx: VLook.normFxChan(ch.fx),   // 🌫 채널 오버레이 모션 — ⚠ 안 실으면 저장할 때 지워진다
      ...(() => { const lp = OL.chanLogoPos({ logoX: ch.logoX, logoY: ch.logoY }); return lp ? { logoX: Math.round(lp.x * 10000) / 100, logoY: Math.round(lp.y * 10000) / 100 } : { logoX: '', logoY: '' }; })(),   // 🏷 기본 자리(% · 둘 다 있을 때만)
      // 🎭 이름이 빈 줄은 버린다(목소리가 빈 줄은 남긴다 — 나중에 고를 수 있게. TTS 는 빈 목소리를 기본 목소리로 읽는다)
      speakers: (ch.speakers || []).map((r) => ({ name: String(r.name || '').replace(/[\[\]]/g, '').trim(), voice: String(r.voice || '').trim() })).filter((r) => r.name),
      cfgValue: numOr(ch.cfgValue, 2),
      // 캡션/배속/스타일/출력 — ⚠ 옛 쇼츠 필드(capShort·speedShort·styleShort·outShort)는 patch 에서 빼기만 한다.
      //   preset-store.update 가 {...old,...patch} 병합이라 기존 저장값은 파일에 무해하게 남는다(마이그레이션 삭제 금지 — v0.3.8 계열).
      capLong: capToStyle(ch.capLong),
      speedLong: numOr(ch.speedLong, 1.15),
      // 🔊 음량 정규화 — ⚠ patch 에 안 실으면 저장할 때 빈 값으로 덮인다(v0.3.8 계열 사고).
      ttsNormalize: ch.ttsNormalize !== false,
      ttsTargetDb: numOr(ch.ttsTargetDb, -15),
      styleLong: ch.styleLong,
      styleThumb: ch.styleThumb || '',
      imgEngine: normImgEngine(ch.imgEngine), videoEngine: normVideoEngine(ch.videoEngine || 'none'), // 이미지·비디오 제작 도구(채널 기본값)
      outTarget: normOutTargetUi(ch.outTarget), // ⚠ patch 에 안 실으면 저장할 때 빈 값으로 덮인다(v0.3.8 계열)
      vidSel: normVidSel(ch.vidSel),            // 🎬 영상 대상 방식 — ⚠ 마찬가지
      videoSound: VLook.normChanVsound(ch.videoSound),   // 🔊 영상 소리 — ⚠ 마찬가지(안 실으면 저장 때 지워진다)
      outLong: (ch.outLong || '').trim(),
      outWhiteboard: (ch.outWhiteboard || '').trim(),    // ✏ 화이트보드 MP4·자막이 떨어질 폴더
      outUpload: (ch.outUpload || '').trim(),            // 🎬 유튜브 업로드용 MP4 가 떨어질 폴더 — ⚠ patch 에 안 실으면 저장 때 빈 값으로 덮인다
      ytAuto: !!ch.ytAuto && !!ch.ytChannelId, ytChannelId: ch.ytChannelId || '',   // ⬆ 유튜브 자동 업로드(공개 상태 = ytPrivacy) — ⚠ patch 에 안 실으면 덮인다
      ytSchedule: { on: !!(ch.ytSchedule && ch.ytSchedule.on) && /^\d{1,2}:\d{2}$/.test((ch.ytSchedule && ch.ytSchedule.time) || ''), time: (ch.ytSchedule && ch.ytSchedule.time) || '18:00' },   // ⏰ 예약 업로드 — ⚠ 마찬가지
      ytPlaylist: String(ch.ytPlaylist || '').trim(),   // 🧷 업로드 마무리 재생목록 이름 — ⚠ 마찬가지
      ytPrivacy: ch.ytPrivacy === 'private' ? 'private' : 'unlisted',   // 👁 올릴 때 공개 상태 — ⚠ 마찬가지
      // 💬 화이트보드 자막 모양 — ⚠ patch 에 안 실으면 저장할 때 빈 값으로 덮인다(v0.3.8 계열)
      wbSub: {
        font: (ch.wbSub && ch.wbSub.font) || WB_SUB_DEFAULT.font,
        sizePct: numOr(ch.wbSub && ch.wbSub.sizePct, WB_SUB_DEFAULT.sizePct),
        pos: (ch.wbSub && ch.wbSub.pos) || WB_SUB_DEFAULT.pos,
        marginPct: numOr(ch.wbSub && ch.wbSub.marginPct, WB_SUB_DEFAULT.marginPct),
        bold: !(ch.wbSub && ch.wbSub.bold === false),
      },
      // 분할옵션(롱폼)
      split: { introSentenceSize: numOr(ch.split.intro, 3), mainSentenceSize: numOr(ch.split.main, 10), shortLen: numOr(ch.split.short, 10), longLen: numOr(ch.split.long, 20), splitMode: ch.split.mode === 'h2' ? 'h2' : (ch.split.mode === 'sentence' ? 'sentence' : 'h3') },
      aiNotice: { ...((ch._raw && ch._raw.aiNotice) || {}), enabled: !!ch.aiNotice,
        text: String(ch.aiText || '').trim(), unit: ch.aiUnit === 'clip' ? 'clip' : 'time',
        fromSec: numOr(ch.aiFromSec, 5), toSec: numOr(ch.aiToSec, 0), fromClip: Math.max(1, Math.floor(numOr(ch.aiFromClip, 1))), toClip: Math.max(0, Math.floor(numOr(ch.aiToClip, 0))),
        fmt: ch.aiFmt || undefined, pos: ch.aiPos || undefined },
    };
    // 🔑 시드는 **목소리 고정의 핵심**이다 — 비거나 숫자가 아니면 서버가 매번 다른 시드를 써서
    //   같은 채널인데 편마다 톤이 달라진다. 값이 이상하면 **저장하지 않고**(기존 시드 보존) 알린다.
    if (ch.seed !== '' && ch.seed != null) {
      const sd = parseInt(ch.seed, 10);
      if (Number.isFinite(sd)) patch.seed = sd;
      else logline(`⚠ 시드 "${ch.seed}" 를 숫자로 읽을 수 없어 기존 시드를 그대로 둡니다.`);
    }
    const origName = (ch._raw && ch._raw.name) || ch.name;
    const newName = (ch.name || '').trim();
    if (!newName) { logline('채널 이름을 입력하세요'); return; }
    try {
      if (newName !== origName) await api.renamePreset({ oldName: origName, newName }); // 이름부터 바꾸고(같은 id) 그 이름으로 설정 저장
      await api.savePreset({ name: newName, patch });
      await loadPresets(); setPresetName(newName); await loadStyles();
      // 🔑 채널 값을 읽어 쓰는 화면(리모션의 발음사전 표시 등)에 **다시 읽으라**고 알린다.
      //   이름이 안 바뀌면 presetName 이 그대로라 화면이 옛 값을 그대로 들고 있는다(2026-08-26 실사고).
      setPresetRev((r) => r + 1);
      setChOpen(false); setStatus(newName !== origName ? `채널 이름 변경·저장됨 ("${origName}" → "${newName}")` : '채널 설정 저장됨');
    } catch (e) { logline('저장 오류: ' + e.message); }
  }
  async function pickRef() { const f = await api.pickFile({ filters: [{ name: '음성', extensions: ['wav', 'mp3', 'flac', 'm4a'] }] }); if (f) setCh((c) => ({ ...c, voiceCloneRefAudio: f })); }
  async function pickOutLong() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, outLong: d })); }
  async function pickScript() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, scriptFolder: d })); }
  // 🖼 그림 출력 뿌리 — 하위 폴더·파일명은 그림목록 TSV 의 1번 칸이 정한다.
  async function pickOutImages() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, outImages: d })); }
  async function pickImgTsvFolder() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, imgTsvFolder: d })); }
  async function pickOutUpload() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, outUpload: d })); }
  // 📁 모든 채널 공통 폴더(⚙ 설정 → 📁 폴더 · 2026-10-14 — 옛 채널편집 「대본 PDF」·「URL 받기」)
  // 👤 계정(v0.9.25) — 회원 상태 · 기기 · 오류 자동 전송 · 문제 보고 · 로그아웃(토큰은 main 에만)
  const [lic, setLic] = useState(null);
  const [licReport, setLicReport] = useState('');
  useEffect(() => { if (settingsOpen && settingsTab === 'server' && feat('mcp')) loadMcpCap(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [settingsOpen, settingsTab]);   // 🤖 Claude 요청 하루 상한
  useEffect(() => { if (settingsOpen && settingsTab === 'account') { (async () => { try { setLic(await api.licenseState()); } catch (_) {} })(); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [settingsOpen, settingsTab]);
  async function sendLicReport() {
    if (!licReport.trim()) { setSettingsMsg('무슨 문제가 있었는지 한 줄 적어 주세요'); return; }
    const r = await api.licenseReport(licReport.trim());
    setSettingsMsg(r && r.ok ? '✅ 문제 보고를 보냈습니다 — 오늘 로그가 함께 갔습니다(키·이메일·사용자 폴더는 지운 뒤)' : '❌ 보내지 못했습니다' + (r && r.reason ? ' (' + r.reason + ')' : ''));
    if (r && r.ok) setLicReport('');
  }
  async function loadAppFolders() { try { setAppFolders(await api.getAppFolders()); } catch (_) {} }
  async function saveAppFolders(patch) {
    try { setAppFolders(await api.saveAppFolders(patch)); setSettingsMsg('✅ 폴더 저장됨 — 모든 채널에 적용됩니다'); if (patch && patch.thumbs != null) loadThumbs(); }
    catch (e) { setSettingsMsg('❌ 폴더 저장 실패 — ' + (e && e.message || e)); }
  }
  async function pickAppFolder(kind) { const d = await api.pickDir(); if (d) saveAppFolders({ [kind]: d }); }
  // ⬆ 유튜브 — 연결 파일 가져오기 · 채널 연결/해제 · 지금 대본 올리기
  // 📍 사람이 ①·② 칸을 만지면(스크롤·클릭·키) 따라가기가 15초 쉰다
  useEffect(() => {
    const on = (e) => { const t = e.target; if (t && t.closest && t.closest('section.pane1, main.pane2')) followRef.current.lastUser = Date.now(); };
    const evs = ['wheel', 'mousedown', 'keydown'];
    for (const ev of evs) window.addEventListener(ev, on, true);
    return () => { for (const ev of evs) window.removeEventListener(ev, on, true); };
  }, []);
  // 📍 단계 버튼(작업 순서 전체) — 만드는 대본으로 화면만 옮긴다(① ② 기준은 ⚡ 만들기 진행 정보가 있을 때만)
  useEffect(() => {
    if (!stageRun || followOff || mode !== 'longform') return;
    const act = queue && queue.longform && queue.longform.activeId;
    if (act !== stageRun.id && followRef.current.lastSel !== stageRun.id) { followRef.current.lastSel = stageRun.id; selectQueueItem(stageRun.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageRun, followOff]);
  // 🧭 리본 메뉴 따라가기(v0.9.72) — 돌아가는 작업에 맞춰 대본·음성 / 이미지 / 비디오 / 완성 메뉴를 연다(동시에 돌면 core/menu-follow 의 우선순위)
  //   사람이 메뉴를 직접 누르면 그대로 둔다 — 따라갈 메뉴가 **바뀔 때만** 다시 옮긴다(같은 작업 도중 되돌리지 않는다).
  const menuFollowRef = useRef(null);
  useEffect(() => {
    const top = MenuFollow.pick({ make: makeProg, stage: stageRun, mp4: mp4Prog, yt: ytProg });
    if (top === menuFollowRef.current) return;
    menuFollowRef.current = top;
    if (top && mode === 'longform') pickMenu(top);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makeProg, stageRun, mp4Prog, ytProg]);
  // 📍 ⚡ 만들기 — 만드는 대본으로 옮기고, ①·② = 지금 작업 중인 클립(음성 문장 · 그리는 그룹 — core/follow-target · v1.0.43)
  useEffect(() => {
    const P = makeProg, F = followRef.current;
    const clearNow = () => { if (F.nowEl) { try { F.nowEl.classList.remove('tts-now'); } catch (_) {} F.nowEl = null; } };
    const clearGrp = () => { if (F.workG != null) { F.workG = null; setWorkGrp(null); } };
    if (!P || P.phase !== 'running') { F.state = null; F.lastSel = null; clearNow(); clearGrp(); if (followOff && !pendingMakeRef.current) setFollowOff(false); return; }
    if (followOff || mode !== 'longform') { clearNow(); clearGrp(); return; }
    const act = queue && queue.longform && queue.longform.activeId;
    if (P.itemId && act !== P.itemId) {
      if (F.lastSel !== P.itemId) { F.lastSel = P.itemId; F.state = null; selectQueueItem(P.itemId); }
      return;
    }
    F.state = FollowT.step(F.state, P);   // 「방금 완성」을 놓치지 않게 스냅샷마다(이동은 아래에서 쉰다)
    const now = Date.now();
    if (now - F.lastUser < 15000 || now - F.lastMove < 2000) return;
    const t = FollowT.targets(F.state, P);
    const firstSn = dto && dto.projects && dto.projects[0] ? dto.projects[0].shortsNum : null;
    const lineOf = (x) => {
      if (!x) return null;
      const sn = x.sn != null ? x.sn : firstSn;
      const lm = linesMap.get(sn); if (!lm) return null;
      const l = x.ord != null ? lm.list.find((y) => y.ord === x.ord) : lm.list.find((y) => y.groupNum === x.group);
      return l ? { sn, n: l.n, g: l.groupNum } : null;
    };
    const pv = lineOf(t.preview), cl = lineOf(t.clip);
    if (!pv && !cl) return;
    F.lastMove = now;
    if (pv && !(cursor && cursor.shortsNum === pv.sn && cursor.n === pv.n)) setCursor({ shortsNum: pv.sn, n: pv.n });
    // 🧩 그룹 칸 = ② 와 같은 그룹(지금 작업하는 곳) · 「⚙ 작업 중」 표시는 React 상태로(DOM 클래스는 다시 그리기에 지워진다 · v0.9.57 · 로이 2026-10-17)
    if (cl && F.workG !== cl.g) { F.workG = cl.g; setWorkGrp(cl.g); }
    if (cl) {
      requestAnimationFrame(() => {
        const el = document.querySelector('.card[data-pr="' + cl.sn + '"] .sent[data-ln="' + cl.n + '"]') || document.querySelector('main.pane2 .sent[data-ln="' + cl.n + '"]');
        if (!el) return;
        if (t.clip && t.clip.ord != null) { if (F.nowEl !== el) { clearNow(); el.classList.add('tts-now'); F.nowEl = el; } } else clearNow();
        try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        const pane = document.querySelector('.pane-groups');   // 그룹 칸도 그 그룹을 가운데로
        const gi = pane && pane.querySelector('[data-testid="group-item"][data-g="' + cl.g + '"]');
        if (!gi) return;
        const head = pane.querySelector('.pg-head.sticky'); const hh = head ? head.getBoundingClientRect().height : 0;
        const pr = pane.getBoundingClientRect(), er = gi.getBoundingClientRect();
        const top = Math.max(0, pane.scrollTop + (er.top - pr.top) - ((pane.clientHeight + hh) / 2 - er.height / 2));
        if (Math.abs(top - pane.scrollTop) > 4) { try { pane.scrollTo({ top, behavior: 'smooth' }); } catch (_) { pane.scrollTop = top; } }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makeProg, followOff]);
  async function ytLoad() { try { setYtSt(await api.ytStatus()); } catch (_) {} }
  // 👥 채널 순서 = 구독자 많은 순(main yt-status 가 정렬 · v0.9.37 — 옛 「끌어서 순서 바꾸기」는 뺐다 · 로이 2026-10-16)
  async function ytSaveMemo(c, v) {
    const memo = String(v || '').trim();
    if (memo === (c.memo || '')) return;
    const r = await api.ytSetMemo(c.id, memo);
    if (r && r.ok) setYtSt((s) => (s ? { ...s, channels: s.channels.map((x) => (x.id === c.id ? { ...x, memo: r.memo } : x)) } : s));
    else setSettingsMsg(`❌ 메모 저장 실패 — ${(r && r.error) || ''}`);
  }
  async function ytImport() {
    const r = await api.ytImportClient();
    if (r && r.ok) setSettingsMsg(`✅ 내 프로젝트 파일을 가져왔습니다 (프로젝트 ${r.projectId || '?'})${r.cleared ? ` — 다른 프로젝트라 기존 채널 연결 ${r.cleared}개를 지웠습니다. 다시 연결하세요.` : ' — 이제 「🔗 채널 연결」을 누르세요.'}`);
    else if (r && !r.cancelled) setSettingsMsg(`❌ ${r.error}`);
    ytLoad();
  }
  async function ytUseDefault() {
    if (!uiConfirm('내 프로젝트 파일 대신 프라이밍 롱폼 기본 연결을 쓸까요?\n(내 프로젝트로 연결한 채널은 다시 연결해야 합니다)')) return;
    const r = await api.ytUseDefaultClient();
    setSettingsMsg(r && r.ok ? `↩ 프라이밍 롱폼 기본 연결로 돌아왔습니다${r.cleared ? ` — 기존 채널 연결 ${r.cleared}개는 다시 연결하세요.` : '.'}` : `❌ ${(r && r.error) || '실패'}`);
    ytLoad();
  }
  // 🔗 c 없음 = ＋ 새 채널 추가 · c = 그 카드의 🔄 다시 연결(다른 채널을 고르면 main 이 저장하지 않는다 · v0.9.36)
  const [ytBusy, setYtBusy] = useState('');
  async function ytConnect(c = null) {
    if (ytBusy) return;
    setYtBusy(c ? c.id : 'new');
    setSettingsMsg(c ? `⏳ 「${c.title}」 다시 연결 — 브라우저에서 ${c.memo ? `${c.memo} 계정으로 ` : ''}로그인 → 「${c.title}」 채널을 고르고 → 허용 (5분 안에)`
      : '⏳ 새 채널 추가 — 브라우저에서 구글 로그인 → 올릴 채널 선택 → 「확인되지 않은 앱」이면 고급 → Priming(으)로 이동 → 허용 (5분 안에)');
    try {
      const r = await api.ytConnect(c ? c.id : undefined);
      setSettingsMsg(r && r.ok ? (c ? `✅ 「${r.channel.title}」 다시 연결됨` : `✅ 「${r.channel.title}」 연결됨 — ⚙ 채널편집 → 📁 폴더 → 업로드채널에서 이 채널을 고르세요.`)
        : `${r && r.mismatch ? '⚠' : '❌'} ${(r && r.error) || '연결 실패'}`);
    } finally { setYtBusy(''); ytLoad(); }
  }
  async function ytDisconnect(c) {
    if (!uiConfirm(`「${c.title}」 연결을 해제할까요?\n이 PC 에서 이 채널로 자동 업로드가 멈춥니다(다시 연결하면 됩니다).`)) return;
    await api.ytDisconnect(c.id); ytLoad();
  }
  async function runYtUpload() {
    try {
      const r = await api.ytUploadCurrent({ presetName, kind: outTarget === 'whiteboard' ? 'whiteboard' : 'mp4' });
      if (r && r.queued) setStatus(`⬆ 유튜브 업로드 ${r.queued}건 시작 (채널 설정 공개 상태 · 기본 일부 공개)${r.skipped ? ` · 건너뜀 ${r.skipped}건(로그 참고)` : ''}`);
      else if (r && r.skipped) setStatus(`⬆ 올릴 영상이 없습니다 — ${r.skipped}건 건너뜀(로그 참고)`);
    }
    catch (e) { uiAlert(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  }
  async function pickOutWhiteboard() { const d = await api.pickDir(); if (d) setCh((c) => ({ ...c, outWhiteboard: d })); }
  // 🎬 리모션 발음사전(.md 표) — 채널에 저장한다. 매번 손으로 고르면 언젠가 한 번 빠지고,
  //   사전 없이 합성된 것은 캐시 키가 달라 나중에 물릴 때 **그 강 전체가 재합성**된다.
  async function pickDict() {
    const f = await api.pickFile({ filters: [{ name: '발음사전', extensions: ['md', 'txt'] }] });
    if (f) setCh((c) => ({ ...c, dictPath: f }));
  }
  function setSplitField(k, v) { setCh((cur) => ({ ...cur, split: { ...cur.split, [k]: v } })); }
  // (옛) 모달 본문자막 한 컬럼 — 지금은 쓰지 않는다(capTabBody 로 대체).
  // 📝 자막·분할 탭(2026-10-06 · 로이 「AI 고지 모든 설정을 여기서 · 공간을 적극 활용해 스크롤 없이 한 화면」)
  //   ① 본문 자막(두 칸으로 나눠 가로 공간 활용) ② 분할 한 줄 ③ 🏷 AI 고지 전부(사용·문구·시간·서식·자리). 필드·저장(saveChannel)은 그대로 — 배치만 바꿨다.
  function capTabBody() {
    const c = ch.capLong;
    const set = (patch) => setCh((cur) => ({ ...cur, capLong: { ...cur.capLong, ...patch } }));
    const lk = capLookOf(c);
    const ap = CF.aiNoticePos({ pos: ch.aiPos });
    const pct = (v) => Math.round(v * 1000) / 10;
    const setPos = (k, v) => setCh((cur) => { const b = CF.aiNoticePos({ pos: cur.aiPos }); const n = Math.max(0, Math.min(98, Number(v) || 0)) / 100; return { ...cur, aiPos: { x: b.x, y: b.y, [k]: Math.round(n * 10000) / 10000 } }; });
    const clr = { flex: '0 0 38px', height: 24, padding: 0 };
    const chkL = { display: 'flex', alignItems: 'center', gap: 3 };
    return (
      <div className="cap2" data-testid="cap-tab">
        <div className="box">
          <h4>본문 자막 (16:9)</h4>
          <div className="cap2g">
            <div>
              <div className="crow"><span className="l">크기</span><select value={c.size} onChange={(e) => set({ size: e.target.value })}>{['25', '50', '75', '90', '100', '110', '125', '150', '200', '250', '300'].map((v) => <option key={v}>{v}</option>)}</select>
                <span className="l">정렬</span><select value={c.align} onChange={(e) => set({ align: e.target.value })}><option value="center">가운데</option><option value="start">왼쪽</option><option value="end">오른쪽</option></select>
                <span className="l" title="가로 미세 — 1칸 = 0.0025(화면 폭 절반 기준) · + = 오른쪽">가로</span><input className="n" type="number" value={c.xFine || 0} step="10" onChange={(e) => set({ xFine: e.target.value })} /></div>
              <div className="crow"><span className="l">세로</span><select value={c.yAlign} onChange={(e) => set({ yAlign: e.target.value })}><option value="middle">가운데</option><option value="bottom">아래</option><option value="top">위</option></select>
                <span className="l">위치</span><select value={c.pos} onChange={(e) => set({ pos: e.target.value })}><option value="0.3">아래</option><option value="0.15">약간↓</option><option value="0">가운데</option><option value="-0.15">약간↑</option><option value="-0.3">위</option></select>
                <span className="l">미세</span><input className="n" type="number" value={c.fine} step="10" onChange={(e) => set({ fine: e.target.value })} /></div>
              <div className="crow" title="자막 글자색 · 굵게(기본 폰트가 이미 굵은 글꼴이라 더 두꺼워집니다)"><span className="l">글자색</span><input type="color" style={clr} value={lk.fontColor} onChange={(e) => set({ fontColor: e.target.value })} />
                <label style={chkL}><input type="checkbox" checked={!!c.bold} onChange={(e) => set({ bold: e.target.checked })} /><span className="meta">굵게</span></label></div>
            </div>
            <div>
              <div className="crow" title="글자 테두리 — 두께는 px(1080 화면 기준)"><span className="l">테두리</span><label style={chkL}><input type="checkbox" checked={c.outlineOn !== false} onChange={(e) => set({ outlineOn: e.target.checked })} /><span className="meta">켜기</span></label>
                <input type="color" style={clr} disabled={c.outlineOn === false} value={lk.outlineColor} onChange={(e) => set({ outlineColor: e.target.value })} />
                <span className="l">두께</span><input className="n" type="number" min="0" max="20" disabled={c.outlineOn === false} value={lk.outlineWidth} onChange={(e) => set({ outlineWidth: e.target.value })} /></div>
              <div className="crow" title="글자 뒤 배경 상자 — 글자 폭에 맞춰 그려집니다(Vrew 자막 상자와 같은 방식)"><span className="l">배경</span><label style={chkL}><input type="checkbox" checked={!!c.boxOn} onChange={(e) => set({ boxOn: e.target.checked })} /><span className="meta">상자</span></label>
                <input type="color" style={clr} disabled={!c.boxOn} value={lk.boxColor} onChange={(e) => set({ boxColor: e.target.value })} />
                <span className="l">불투명</span><input className="n" type="number" min="0" max="100" step="10" disabled={!c.boxOn} value={lk.boxOpacity} onChange={(e) => set({ boxOpacity: e.target.value })} /><span className="meta">%</span></div>
              <div className="crow" title="Vrew 자막 서식 창과 같은 항목 — 이 채널 모든 자막의 기본 서식. 줄마다 따로 바꾸려면 메인 화면에서 자막 줄 번호를 누르세요"><span className="l">서식</span>
                <button className="ghost" data-testid="ch-capfmt" style={{ flex: '1 1 auto', padding: '3px 6px' }} onClick={() => setCapDlg({ key: 'capLong', panel: 'fmt' })}>🎨 글꼴·간격·그림자…</button>
                <button className="ghost" data-testid="ch-capanim" style={{ flex: '0 0 auto', padding: '3px 6px' }} onClick={() => setCapDlg({ key: 'capLong', panel: 'anim' })}>✨ 효과{lk.anim ? ': ' + ((CF.ANIM_INFO[lk.anim.type] || {}).label || '') : ''}</button></div>
            </div>
          </div>
        </div>
        <div className="box">
          <div className="crow" style={{ margin: 0 }}><span className="l" style={{ color: 'var(--hook)' }}>✂ 분할</span>
            <select value={ch.split.mode === 'sentence' ? 'sentence' : (ch.split.mode === 'h2' ? 'h2' : 'h3')} title={ch.split.mode === 'sentence' ? '도입부/본론을 문장수로' : ch.split.mode === 'h2' ? 'H2 1개=그룹 1개 (H3 모두 묶음)' : 'H3 1개=그룹 1개'} onChange={(e) => setSplitField('mode', e.target.value)}><option value="h3">H3 섹션 단위</option><option value="h2">H2 섹션 단위</option><option value="sentence">문장 단위</option></select>
            {ch.split.mode === 'sentence' && (<><span className="l">도입부</span><input className="n" type="number" value={ch.split.intro} onChange={(e) => setSplitField('intro', e.target.value)} />
              <span className="l">본론</span><input className="n" type="number" value={ch.split.main} onChange={(e) => setSplitField('main', e.target.value)} /></>)}
            <span className="l">짧은</span><input className="n" type="number" value={ch.split.short} onChange={(e) => setSplitField('short', e.target.value)} />
            <span className="l">긴</span><input className="n" type="number" value={ch.split.long} onChange={(e) => setSplitField('long', e.target.value)} />
            <span className="meta">대본 분할 기준</span></div>
        </div>
        <div className="box" data-testid="ai-box">
          <h4>🏷 AI 고지 <span className="meta" style={{ fontWeight: 400 }}>— 실제 표시는 작업바의 「AI 고지」 토글로 결정 · 대본 🏷 문장 범위가 이 시간보다 우선</span></h4>
          <div className="crow"><label style={chkL} title="이 채널의 기본값 — 새 작업을 열 때 AI 고지를 켠 채로 시작"><input type="checkbox" checked={!!ch.aiNotice} onChange={(e) => setCh({ ...ch, aiNotice: e.target.checked })} /><span className="l">사용</span></label>
            <span className="l">문구</span><input data-testid="ai-text" style={{ flex: '1 1 260px', minWidth: 0 }} placeholder="본 영상의 음성과 이미지는 AI 도구를 활용하여 제작되었습니다." value={ch.aiText || ''} onChange={(e) => setCh({ ...ch, aiText: e.target.value })} /></div>
          <div className="crow"><span className="l">시간</span>
            <select data-testid="ai-unit" value={ch.aiUnit || 'time'} onChange={(e) => setCh({ ...ch, aiUnit: e.target.value })}><option value="time">시간(초)</option><option value="clip">클립(자막 줄 번호)</option></select>
            {(ch.aiUnit || 'time') === 'time' ? (<>
              <input data-testid="ai-from" className="n" type="number" min="0" step="0.5" value={ch.aiFromSec} onChange={(e) => setCh({ ...ch, aiFromSec: e.target.value })} /><span className="meta" style={{ whiteSpace: 'nowrap' }}>초부터</span>
              <input data-testid="ai-to" className="n" type="number" min="0" step="0.5" value={ch.aiToSec} onChange={(e) => setCh({ ...ch, aiToSec: e.target.value })} /><span className="meta" style={{ whiteSpace: 'nowrap' }}>초까지 (0 = 끝까지)</span>
            </>) : (<>
              <input data-testid="ai-from" className="n" type="number" min="1" step="1" value={ch.aiFromClip} onChange={(e) => setCh({ ...ch, aiFromClip: e.target.value })} /><span className="meta" style={{ whiteSpace: 'nowrap' }}>번 클립부터</span>
              <input data-testid="ai-to" className="n" type="number" min="0" step="1" value={ch.aiToClip} onChange={(e) => setCh({ ...ch, aiToClip: e.target.value })} /><span className="meta" style={{ whiteSpace: 'nowrap' }}>번 클립까지 (0 = 끝까지)</span>
            </>)}</div>
          <div className="crow" title="AI 고지 글자의 글꼴·크기·색·테두리·배경(자막 서식 창과 같은 패널) · 자리는 화면 왼쪽 위 기준 %(메인 화면 ① 칸에서 끌어 옮겨도 됩니다)"><span className="l">서식</span>
            <button className="ghost" data-testid="ai-fmt-btn" style={{ flex: '0 0 auto', padding: '3px 8px' }} onClick={() => setAiFmtDlg(true)}>🎨 글꼴·크기·색…{ch.aiFmt ? ' ✎' : ''}</button>
            <span className="l">자리</span><span className="meta">가로</span><input data-testid="ai-pos-x" className="n" style={{ width: 62, flex: "0 0 62px" }} type="number" min="0" max="98" step="0.5" value={pct(ap.x)} onChange={(e) => setPos('x', e.target.value)} /><span className="meta">%</span>
            <span className="meta">세로</span><input data-testid="ai-pos-y" className="n" style={{ width: 62, flex: "0 0 62px" }} type="number" min="0" max="98" step="0.5" value={pct(ap.y)} onChange={(e) => setPos('y', e.target.value)} /><span className="meta">%</span>
            <button className="ghost" data-testid="ai-reset" style={{ flex: '0 0 auto', padding: '3px 8px' }} title="서식과 자리를 기본(흰 글자 · 검은 테두리 · 왼쪽 위)으로" onClick={() => setCh({ ...ch, aiFmt: null, aiPos: null })}>기본으로</button></div>
        </div>
      </div>
    );
  }
  function capColumn(key, label, withSplit) {
    const c = ch[key];
    const set = (patch) => setCh((cur) => ({ ...cur, [key]: { ...cur[key], ...patch } }));
    return (
      <div className="col">
        <h4>{label}</h4>
        <div className="crow"><span className="l">크기</span><select value={c.size} onChange={(e) => set({ size: e.target.value })}>{['25', '50', '75', '90', '100', '110', '125', '150', '200', '250', '300'].map((v) => <option key={v}>{v}</option>)}</select>
          <span className="l">정렬</span><select value={c.align} onChange={(e) => set({ align: e.target.value })}><option value="center">가운데</option><option value="start">왼쪽</option><option value="end">오른쪽</option></select>
          <span className="l" title="가로 미세 — 1칸 = 0.0025(화면 폭 절반 기준) · + = 오른쪽">가로</span><input className="n" type="number" value={c.xFine || 0} step="10" onChange={(e) => set({ xFine: e.target.value })} /></div>
        <div className="crow tri"><span className="l">세로</span><select value={c.yAlign} onChange={(e) => set({ yAlign: e.target.value })}><option value="middle">가운데</option><option value="bottom">아래</option><option value="top">위</option></select>
          <span className="l">위치</span><select value={c.pos} onChange={(e) => set({ pos: e.target.value })}><option value="0.3">아래</option><option value="0.15">약간↓</option><option value="0">가운데</option><option value="-0.15">약간↑</option><option value="-0.3">위</option></select>
          <span className="l">미세</span><input className="n" type="number" value={c.fine} step="10" onChange={(e) => set({ fine: e.target.value })} /></div>
        <div className="crow" title="자막 글자색 · 굵게(기본 폰트가 이미 굵은 글꼴이라 더 두꺼워집니다)"><span className="l">글자색</span><input type="color" style={{ flex: '0 0 42px', height: 24, padding: 0 }} value={capLookOf(c).fontColor} onChange={(e) => set({ fontColor: e.target.value })} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={!!c.bold} onChange={(e) => set({ bold: e.target.checked })} /><span className="meta">굵게</span></label></div>
        <div className="crow" title="글자 테두리 — 두께는 px(1080 화면 기준)"><span className="l">테두리</span><label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={c.outlineOn !== false} onChange={(e) => set({ outlineOn: e.target.checked })} /><span className="meta">켜기</span></label>
          <input type="color" style={{ flex: '0 0 42px', height: 24, padding: 0 }} disabled={c.outlineOn === false} value={capLookOf(c).outlineColor} onChange={(e) => set({ outlineColor: e.target.value })} />
          <span className="l">두께</span><input className="n" type="number" min="0" max="20" disabled={c.outlineOn === false} value={capLookOf(c).outlineWidth} onChange={(e) => set({ outlineWidth: e.target.value })} /></div>
        <div className="crow" title="글자 뒤 배경 상자 — 글자 폭에 맞춰 그려집니다(Vrew 자막 상자와 같은 방식)"><span className="l">배경</span><label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={!!c.boxOn} onChange={(e) => set({ boxOn: e.target.checked })} /><span className="meta">상자</span></label>
          <input type="color" style={{ flex: '0 0 42px', height: 24, padding: 0 }} disabled={!c.boxOn} value={capLookOf(c).boxColor} onChange={(e) => set({ boxColor: e.target.value })} />
          <span className="l">불투명</span><input className="n" type="number" min="0" max="100" step="10" disabled={!c.boxOn} value={capLookOf(c).boxOpacity} onChange={(e) => set({ boxOpacity: e.target.value })} /><span className="meta">%</span></div>
        {/* 🎨 나머지 서식(글꼴·기울임·밑줄·간격·이중 테두리·형광펜·그림자)과 효과는 창으로 — 탭 높이를 늘리지 않는다(탭마다 창 크기가 튀지 않게) */}
        <div className="crow" title="Vrew 자막 서식 창과 같은 항목 — 이 채널 모든 자막의 기본 서식. 줄마다 따로 바꾸려면 메인 화면에서 자막 줄 번호를 누르세요"><span className="l">서식</span>
          <button className="ghost" data-testid="ch-capfmt" style={{ flex: '1 1 auto' }} onClick={() => setCapDlg({ key, panel: 'fmt' })}>🎨 글꼴·간격·형광펜·그림자…</button>
          <button className="ghost" data-testid="ch-capanim" style={{ flex: '0 0 auto' }} onClick={() => setCapDlg({ key, panel: 'anim' })}>✨ 효과{capLookOf(c).anim ? ': ' + ((CF.ANIM_INFO[capLookOf(c).anim.type] || {}).label || '') : ''}</button></div>
        {withSplit && (
          <>
            <div className="crow" style={{ borderTop: '1px solid var(--line)', paddingTop: 6, marginTop: 6 }}><span className="l" style={{ color: 'var(--hook)' }}>✂ 분할</span><span className="meta">대본 분할 기준</span></div>
            <div className="crow"><span className="l">방식</span><select value={ch.split.mode === 'sentence' ? 'sentence' : (ch.split.mode === 'h2' ? 'h2' : 'h3')} onChange={(e) => setSplitField('mode', e.target.value)}><option value="h3">H3 섹션 단위</option><option value="h2">H2 섹션 단위</option><option value="sentence">문장 단위</option></select>
              <span className="meta">{ch.split.mode === 'sentence' ? '도입부/본론을 문장수로' : ch.split.mode === 'h2' ? 'H2 1개=그룹 1개 (H3 모두 묶음)' : 'H3 1개=그룹 1개'}</span></div>
            {ch.split.mode === 'sentence' && (
              <div className="crow"><span className="l">도입부</span><input className="n" type="number" value={ch.split.intro} onChange={(e) => setSplitField('intro', e.target.value)} />
                <span className="l">본론</span><input className="n" type="number" value={ch.split.main} onChange={(e) => setSplitField('main', e.target.value)} /></div>
            )}
            <div className="crow"><span className="l">짧은</span><input className="n" type="number" value={ch.split.short} onChange={(e) => setSplitField('short', e.target.value)} />
              <span className="l">긴</span><input className="n" type="number" value={ch.split.long} onChange={(e) => setSplitField('long', e.target.value)} /></div>
          </>
        )}
      </div>
    );
  }

  // ── 미리보기 재생 플레이어 (imperative, refs) ──
  const stageVisualRef = useRef(null);
  const stageCapRef = useRef(null);
  const playerInfoRef = useRef(null);
  const playAbortRef = useRef(false);
  const curAudioRef = useRef(null);

  /** 미리보기 자막 위치 — lp(줄 단위 속성)를 주면 그 줄의 위치 덮어쓰기(posH/posV/posX/posY)를 따른다(core/caption-format linePos). */
  /** 미리보기 자막 크기·위치 — **유튜브 MP4 와 같은 공식**(Workspace.stageCapGeom = core/vrew-render captionAssStyle 의 수치).
   *  lp(줄 단위 속성)를 주면 그 줄의 위치 덮어쓰기(posH/posV/posX/posY)를 따른다(core/caption-format linePos). */
  function stageBoxW() { const cs = stageCapRef.current; const st = cs && cs.parentElement; return st ? st.clientWidth : 0; }
  function applyCaptionStyle(lp) {
    const cap0 = capOverride(); const cs = stageCapRef.current; if (!cs) return 0.28;
    const pos = CF.linePos({ align: cap0.align, yAlign: cap0.yAlign, yOffset: cap0.yOffset, xOffset: cap0.xOffset }, lp || null);
    const g = stageCapGeom(pos, parseFloat(cap0.size) || 100, stageBoxW());
    applyStageGeom(cs, g);
    return g.s;
  }
  const visKey = (c) => (c ? [c.num, c.imagePath, c.videoPath, c.imageVersion, c.videoVersion, JSON.stringify(c.look || null)].join('|') : '');
  // 🖼 한 그림(레이어) — 반전은 바깥 칸에(켄번스가 그림 자체의 transform 을 쓰므로) · 채우기 = object-fit · 움직임 = 켄번스 종류
  //   📐 사람이 옮기고 줄인 자리(look.box)가 있으면 그 자리 · 크기로(그림 비율 그대로 — object-fit:fill)
  function layerHtml(c) {
    const lk = VLook.normLook(c.look);
    const flipT = (lk.flipH || lk.flipV) ? ` style="transform:scale(${lk.flipH ? -1 : 1},${lk.flipV ? -1 : 1})"` : '';
    const fit = lk.box ? 'fill' : (lk.fill === 'auto' ? '' : lk.fill);
    const bgC = CEff.cssBg(lk) || '';   // 🎨 클립 배경색 — 그림 요소에 칠한다(켄번스와 함께 움직인다 = 굽기 사본과 같다)
    const fltC = CEff.cssFilter(lk) || '';   // 🎞 필터 — 그림 요소에(배경색 사본까지 입힌 화면 = .vrew 의 굽기 사본과 같은 범위)
    const _st = [fit ? `object-fit:${fit}` : '', bgC ? `background-color:${bgC}` : '', fltC ? `filter:${fltC}` : ''].filter(Boolean).join(';');
    const fitS = _st ? ` style="${_st}"` : '';
    const bx = lk.box;
    const pos = bx ? `left:${(bx.x * 100).toFixed(3)}%;top:${(bx.y * 100).toFixed(3)}%;width:${(bx.w * 100).toFixed(3)}%;height:${(bx.h * 100).toFixed(3)}%` : 'left:0;top:0;width:100%;height:100%';
    // ➕ 삽입의 자르기(사각 · look.crop)·불투명도(look.opacity) — 보이는 영역 = 자리(box) · 그림은 자른 만큼 키워 밀어 놓는다(Vrew 와 같은 계산)
    const cr = VLook.normCrop(c.look && c.look.crop);
    const opq = c.look && c.look.opacity != null && c.look.opacity < 100 ? `;opacity:${(c.look.opacity / 100).toFixed(3)}` : '';
    let inner;
    const kbIdx = lk.motion === 'auto' ? ((Number(c.num) || 0) * 7 + 3) % 12 : ({ in: 0, out: 1, lr: 2, rl: 3, bt: 4, tb: 5 }[lk.motion]);
    if (cr) {
      const vw = 1 - cr.l - cr.r, vh = 1 - cr.t - cr.b;
      const cs = ` style="position:absolute;left:${(-cr.l / vw * 100).toFixed(3)}%;top:${(-cr.t / vh * 100).toFixed(3)}%;width:${(100 / vw).toFixed(3)}%;height:${(100 / vh).toFixed(3)}%;object-fit:fill"`;
      const kbw = !c.videoPath && lk.motion !== 'none' ? ` kb kb${kbIdx}` : '';   // 움직임은 바깥 칸에(보이는 영역 기준 — .vrew·MP4 와 같다)
      const mm = c.videoPath ? `<video src="${media(c.videoPath, c.videoVersion)}"${playingRef.current ? ' autoplay' : ' preload="auto"'} muted${c.once ? '' : ' loop'} playsinline${cs}></video>` : `<img src="${media(c.imagePath, c.imageVersion)}"${cs}>`;
      inner = `<div class="vcrop${kbw}" style="position:relative;width:100%;height:100%;overflow:hidden">${mm}</div>`;
    } else if (c.videoPath) inner = `<video src="${media(c.videoPath, c.videoVersion)}"${playingRef.current ? ' autoplay' : ' preload="auto"'} muted${c.once ? '' : ' loop'} playsinline${fitS}></video>`;   // ⏸ 평소엔 멈춘 장면(v0.5.62)
    else {
      // 그룹마다 다른 켄번스 변형(vrew 와 동일 분포: (n*7+3)%12) · 움직임을 정했으면 그 종류(vrew-builder _kenBurnsForLook 과 같은 번호)
      const kbCls = (lk.motion === 'none' || lk.rot) ? 'kbnone' : `kb kb${kbIdx}`;   // 🎛 회전하면 켄번스는 끈다(.vrew·MP4 와 같다)
      inner = `<img class="${kbCls}" src="${media(c.imagePath, c.imageVersion)}"${fitS}>`;
    }
    const ce = CEff.cssTransform(lk);   // 🎛 확대·회전 — 박스(= 이 칸) 가운데 기준
    return `<div class="vlayer" data-num="${c.num}" style="${pos}${opq}${ce ? `;transform-origin:center center;transform:${ce}` : ''}"><div class="vlook"${flipT}>${inner}</div></div>`;
  }
  // 🖼 이 문장을 덮는 그림(아래 → 위) — 자기 그룹 그림 + 앞 그룹에서 아래층으로 이어진 그림(core/visual-span 과 같은 규칙: 그룹 순서 = 쌓는 순서)
  function visLayersAt(pr, cut, sentIdx, rg) {
    if (!pr || !cut) return cut && (cut.imagePath || cut.videoPath) ? [cut] : [];
    let o = 0, ord = 0; const out = [];
    for (const c of pr.cuts) { if (c === cut) { ord = o + 1 + (sentIdx || 0); break; } o += (c.sentences || []).length; }
    o = 0;
    const rk = cutRanks(pr); const got = [];
    pr.cuts.forEach((c, ci) => {
      const a = o + 1, b = o + (c.sentences || []).length; o = b;
      if (!(c.imagePath || c.videoPath)) return;
      const r = c.span || { from: a, to: b };
      if (ord >= r.from && ord <= r.to) got.push([rk[ci], c]);
    });
    got.sort((x, y) => x[0] - y[0]); for (const [, c] of got) out.push(c);   // 🖼 늘려 끌어온 그림이 위(v0.5.62)
    for (const o of (pr.overlays || [])) if (o.kind !== 'audio' && ovIn(o, ord, rg)) out.push(ovAsLayer(o));   // ➕ 삽입 그림·영상 — 늘 맨 위 · 클립(줄) 단위
    return out;
  }
  // 🔊 그룹 영상 소리(v1.0.61) — 미리보기도 빌더와 같은 규칙: effVsound(그룹 > 채널) + 영상 파일에 소리 트랙이 있을 때만(main media-has-audio · 기억)
  function vsndOfLayer(L) {
    if (!L || L.ovId || !L.videoPath) return null;
    const vs = VLook.effVsound(L, chanVsoundRef.current); if (!vs) return null;
    return vaMemoRef.current.get(L.videoPath) === true ? vs : null;
  }
  async function prepVsound(pr) {   // 재생 전에 소리를 고른 영상 그룹의 소리 트랙 유무를 물어 둔다(처음 한 번 · 이후 기억)
    if (!pr || !api.mediaHasAudio) return;
    const ps = (pr.cuts || []).filter((x) => x.videoPath && VLook.effVsound(x, chanVsoundRef.current) && !vaMemoRef.current.has(x.videoPath)).map((x) => x.videoPath);
    await Promise.all(ps.map(async (p) => { try { vaMemoRef.current.set(p, !!(await api.mediaHasAudio(p))); } catch (_) { vaMemoRef.current.set(p, false); } }));
  }
  /** 지금 화면 그림들 기준 내레이션 배율 — 영상 소리만 = 0 · 섞기 = nar% · 없으면 1 */
  function narFactorNow() {
    let f = 1;
    for (const L of ((stageLayersRef.current || {}).layers || [])) { const vs = vsndOfLayer(L); if (vs) f = Math.min(f, vs.mode === 'video' ? 0 : (vs.nar != null ? vs.nar : 100) / 100); }
    return f;
  }
  function setVisual(c, pr, sentIdx, extraSec, rg) {
    const v = stageVisualRef.current; if (!v) return;
    const layers = pr ? visLayersAt(pr, c, sentIdx, rg) : (c && (c.imagePath || c.videoPath) ? [c] : []);
    const key = layers.map(visKey).join('/') || ('none|' + (c ? c.num : ''));
    lastVisRef.current = key;
    stageLayersRef.current = { pr, layers };
    if (!layers.length) { v.innerHTML = `<div style="display:flex;width:100%;height:100%;align-items:center;justify-content:center;color:#998">이미지나 비디오가 없음</div>`; return; }
    v.innerHTML = layers.map(layerHtml).join('');
    // 🔊 재생 중이면 삽입 영상의 소리를 켠다 · 그룹 영상은 「🔊 볼륨」(영상 소리)을 고른 그룹만(v1.0.61 · .vrew·MP4 와 같은 effVsound)
    if (playingRef.current) for (const c of layers) if (c.videoPath) {
      const vv = v.querySelector('.vlayer[data-num="' + c.num + '"] video'); if (!vv) continue;
      if (c.ovId) { if (c.ovVol > 0) { vv.muted = false; vv.volume = Math.min(1, c.ovVol / 100); } continue; }
      const vs = vsndOfLayer(c);
      if (vs) {
        vv.muted = false; vv.volume = Math.min(1, vs.vol / 100);   // 미리보기는 100% 까지(그 이상은 .vrew·MP4 에 반영)
        // 반복 재생으로 처음으로 돌아가면 소리를 끈다 — 빌더도 영상 소리는 처음 한 번만 낸다(대사가 되풀이되지 않게)
        let last = 0; vv.addEventListener('timeupdate', () => { if (vv.currentTime + 0.3 < last) vv.muted = true; last = vv.currentTime; });
      }
    }
    // ✂ 비디오 시작점(look.vtrim · v1.0.63) — 영상이 고른 구간 끝에 닿으면 구간 처음으로(반복 · 빌더처럼 반복부터는 영상 소리를 끈다)
    for (const L of layers) if (L.videoPath && !L.ovId && L.look && L.look.vtrim) {
      const vv = v.querySelector('.vlayer[data-num="' + L.num + '"] video'); if (!vv) continue;
      vv.addEventListener('timeupdate', () => { const seg = VLook.vtrimSeg(L.look.vtrim, vv.duration); if (!seg) return; if (vv.currentTime >= seg.out - 0.04 || vv.currentTime < seg.in - 0.25) { try { vv.currentTime = seg.in; } catch (_) {} if (vv.currentTime >= seg.out - 0.04) vv.muted = true; } });
      vv.addEventListener('ended', () => { const seg = VLook.vtrimSeg(L.look.vtrim, vv.duration); if (seg && !L.once) { try { vv.currentTime = seg.in; vv.muted = true; vv.play(); } catch (_) {} } });
    }
    // 🎬 재생 중엔 영상을 **흐른 시간만큼 건너뛴 자리**에서 튼다 — 중간 클립부터 재생하거나 그룹이 바뀌어 화면을 다시 깔아도
    //   삽입 영상·이어 깐 영상이 처음으로 되돌아가지 않게(v0.5.59 · .vrew 는 원래 이어진다)
    if (playingRef.current && pr) {
      const ord = ordOf(pr, c, sentIdx || 0);
      for (const L of layers) if (L.videoPath) {
        const vv = v.querySelector('.vlayer[data-num="' + L.num + '"] video'); if (!vv) continue;
        const so = L.ovId ? L.ovFrom : (L.span ? L.span.from : ordOf(pr, L, 0));
        const t = secBetween(pr, so, ord) + (Number(extraSec) || 0);
        const vt = !L.ovId && L.look && L.look.vtrim;   // ✂ 시작점 — 처음(t=0)이어도 구간 처음으로 옮긴다
        if (!(t > 0.05) && !vt) continue;
        const seek = () => { const d = vv.duration; if (!(d > 0)) return; const sg = vt && VLook.vtrimSeg(vt, d); if (sg) { try { vv.currentTime = VLook.vtrimAt(vt, d, t, L.once); } catch (_) {} if (t >= sg.out - sg.in) vv.muted = true; return; } if (L.once && t >= d) { try { vv.currentTime = Math.max(0, d - 0.05); vv.pause(); } catch (_) {} } else { try { vv.currentTime = t % d; } catch (_) {} if (t >= d && !L.ovId) vv.muted = true; /* 🔊 한 바퀴 지난 자리 — 영상 소리는 이미 끝났다 */ } };
        if (vv.readyState >= 1) seek(); else vv.addEventListener('loadedmetadata', seek, { once: true });
      }
    }
    for (const im of v.querySelectorAll('img.kb')) { im.style.animation = 'none'; void im.offsetWidth; im.style.animation = ''; }
    // 🎞 켄번스 = 그림이 보이는 **그룹 길이 전체**에 걸쳐 일정 속도로(2026-10-07 로이 — CSS 기본 7초·ease-out 이라 초반에만 움직이고 멈춘 듯 보였다).
    //   MP4(core/vrew-render kenBurnsFilter)와 같은 규칙. 재생 중 중간에서 다시 깔면 흐른 시간만큼 건너뛴 데서 잇는다.
    if (pr) for (const L of layers) {
      if (L.ovId || L.videoPath) continue;
      const im = v.querySelector('.vlayer[data-num="' + L.num + '"] img.kb'); if (!im) continue;
      const tot = kbTotalSec(pr, L);
      { const sa = kbSegAnim(pr, L); if (sa) im.style.animationName = sa; }   // 🎞 켄번스 구간(빌더와 같은 웨이포인트)
      im.style.animationDuration = tot.toFixed(2) + 's'; im.style.animationTimingFunction = 'linear';
      if (playingRef.current) {
        const so = L.span ? L.span.from : ordOf(pr, L, 0);
        const t = secBetween(pr, so, ordOf(pr, c, sentIdx || 0)) + (Number(extraSec) || 0);
        if (t > 0.05) im.style.animationDelay = (-Math.min(t, tot)).toFixed(2) + 's';
      }
    }
  }
  // 🎞 켄번스 구간 애니메이션 이름 — 그룹 look.kbSeg 가 없으면 null(기본 kbN 그대로). 빌더: 그 그림이 보이는 문장들(음성 + 막간 쉼) → planSegments
  function kbSegAnim(pr, L) {
    const lk = VLook.normLook(L.look);
    const want = lk.kbSeg === 'off' ? 1 : (lk.kbSeg || 1);
    if (want === 1 || want === '1' || lk.motion === 'none') return null;
    const so = L.span ? L.span.from : ordOf(pr, L, 0);
    const n = L.span ? (L.span.to - L.span.from + 1) : ((L.sentences || []).length || 1);
    const all = []; for (const x of pr.cuts) for (const se of (x.sentences || [])) all.push(se);
    const vis = all.slice(so - 1, so - 1 + n).map((se) => ({ d: se.dur > 0 ? sentSpan(se) : 0 }));
    const pl = KB.planSegments(want, vis, KB.forLook({ num: L.num, look: lk }), L.num);
    if (!pl || !(pl.total > 0)) return null;
    const stops = []; let acc = 0;
    vis.forEach((x, i) => { const k = pl.segOf[i]; if (stops[k] == null) stops[k] = acc / pl.total; acc += x.d; });
    stops[0] = 0; stops.push(1);
    return kbSegKeyframes(pl.wp, stops);
  }
  // 그림 하나가 화면에 머무는 전체 시간(초) — 그림 범위(span)가 있으면 그 문장들, 없으면 그 그룹 문장 전부
  function kbTotalSec(pr, L) {
    const so = L.span ? L.span.from : ordOf(pr, L, 0);
    const n = L.span ? (L.span.to - L.span.from + 1) : ((L.sentences || []).length || 1);
    return Math.max(2, secBetween(pr, so, so + n));
  }
  // ⏸ ① 칸 평소 화면 = 커서 클립의 **정지 장면**(v0.5.62 · 로이) — 재생할 때만 움직인다.
  //   영상은 멈춘 채 「그 클립이 보일 때 흐른 시간」으로 옮기고, 켄번스 그림은 같은 시점에서 멈춘다(재생과 같은 규칙).
  function applyStill(pr, c, sentIdx, lineStart) {
    const v = stageVisualRef.current; if (!v || !pr || !c) return;
    const ord = ordOf(pr, c, sentIdx || 0);
    const sSt = secBetween(pr, 1, ord);
    const intra = lineStart != null ? Math.max(0, lineStart - sSt) : 0;
    for (const L of (stageLayersRef.current.layers || [])) {
      const el = v.querySelector('.vlayer[data-num="' + L.num + '"]'); if (!el) continue;
      const so = L.ovId ? L.ovFrom : (L.span ? L.span.from : ordOf(pr, L, 0));
      const t = Math.max(0, secBetween(pr, so, ord) + intra);
      const vv = el.querySelector('video');
      if (vv) {
        try { vv.pause(); } catch (_) {}
        const seek = () => { const d = vv.duration; if (!(d > 0)) return; try { vv.currentTime = (!L.ovId && L.look && L.look.vtrim) ? VLook.vtrimAt(L.look.vtrim, d, t, L.once) : (L.once && t >= d) ? Math.max(0, d - 0.05) : (t % d); } catch (_) {} };   // ✂ 시작점이면 그 구간 안의 자리
        if (vv.readyState >= 1) seek(); else vv.addEventListener('loadedmetadata', seek, { once: true });
      }
      const im = el.querySelector('img.kb');
      if (im) {
        const tot = (!L.ovId && !L.videoPath) ? kbTotalSec(pr, L) : 7;   // 그룹 길이 전체(setVisual 과 같은 규칙)
        if (!L.ovId && !L.videoPath) { const sa = kbSegAnim(pr, L); if (sa) im.style.animationName = sa; }   // 🎞 켄번스 구간
        im.style.animationDuration = tot.toFixed(2) + 's'; im.style.animationTimingFunction = 'linear';
        im.style.animationPlayState = 'paused'; im.style.animationDelay = (-Math.min(t, tot)).toFixed(2) + 's';
      }
    }
  }
  const visKeyAt = (c, pr, sentIdx, rg) => (pr ? visLayersAt(pr, c, sentIdx, rg) : [c]).map(visKey).join('/') || ('none|' + (c ? c.num : ''));

  // 📐 ① 칸에서 그림 옮기기·크기 바꾸기(Vrew) — 누르면 맨 위 그림을 고르고 끌면 옮긴다 · 모서리 = 크기(비율 유지) · 가운데 선에 붙는다
  const [stageSel, setStageSel] = useState(null);   // { sn, num, box:{x,y,w,h}, guides:{v,h} }
  const stageLayersRef = useRef({ pr: null, layers: [] });
  const stageDragRef = useRef(null);
  function defaultBoxOf(c, el) {
    const lk = VLook.normLook(c.look);
    if (lk.box) return { ...lk.box };
    const m = el && (el.querySelector('img') || el.querySelector('video'));
    const nw = m ? (m.naturalWidth || m.videoWidth || 0) : 0, nh = m ? (m.naturalHeight || m.videoHeight || 0) : 0;
    const st = stageVisualRef.current; const sw = st ? st.clientWidth : 16, sh = st ? st.clientHeight : 9;
    if (!(nw > 0 && nh > 0)) return { x: 0, y: 0, w: 1, h: 1 };
    const rImg = nw / nh, rSt = sw / sh;
    const mode = lk.fill === 'auto' ? (Math.abs(rImg - rSt) > 0.06 ? 'contain' : 'full') : lk.fill;
    if (mode === 'full') return { x: 0, y: 0, w: 1, h: 1 };
    const sc = mode === 'cover' ? Math.max(sw / nw, sh / nh) : Math.min(sw / nw, sh / nh);
    const w = (nw * sc) / sw, h = (nh * sc) / sh;
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }
  function onStageDown(ev) {
    // ⌨ v0.5.95 — 키보드로 옮기면 늘 자막 칸이 열려 있다 → 목록의 칸이 열려 있어도 ① 칸 그림은 한 번에 고른다(칸은 blur 로 저장된다) · ① 칸 자막 편집 중만 막는다
    if (!wsOn || playerOpen || (sentEdit && sentEdit.where === 'stage') || ev.button !== 0) return;
    if (ev.target.closest && (ev.target.closest('.cf-stageline') || ev.target.closest('.stage-edit'))) return;
    const st = stageVisualRef.current; if (!st) return;
    const R = st.getBoundingClientRect();
    const px = (ev.clientX - R.left) / R.width, py = (ev.clientY - R.top) / R.height;
    const handle = ev.target.closest && ev.target.closest('.ssel-h');
    const { pr, layers } = stageLayersRef.current || {};
    if (!pr || !layers || !layers.length) return;
    let pick = null;
    if (handle && stageSel) pick = layers.find((c) => c.num === stageSel.num) || null;
    else {
      // 맨 위부터 — 누른 점을 덮는 그림
      for (let i = layers.length - 1; i >= 0 && !pick; i--) {
        const el = st.querySelector('.vlayer[data-num="' + layers[i].num + '"]');
        const b = stageSel && stageSel.num === layers[i].num ? stageSel.box : defaultBoxOf(layers[i], el);
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) pick = layers[i];
      }
    }
    if (!pick) { setStageSel(null); return; }
    ev.preventDefault();
    const el = st.querySelector('.vlayer[data-num="' + pick.num + '"]');
    const box = stageSel && stageSel.num === pick.num ? { ...stageSel.box } : defaultBoxOf(pick, el);
    stageDragRef.current = { sn: pr.shortsNum, num: pick.num, start: box, px, py, corner: handle ? handle.dataset.c : null, moved: false, R, el };
    setStageSel({ sn: pr.shortsNum, num: pick.num, box, guides: {} });
  }
  // 🖱 ① 칸 그림 오른쪽 클릭 메뉴(v0.7.81 · Vrew) — 잘라내기·그림 복사·그림+자막 복사·삭제 · 비디오 생성 ▸ · 채우기 ▸ · 순서 ▸(준비 중)
  //   누른 점을 덮는 맨 위 그림을 고르고(왼쪽 클릭과 같은 선택) 메뉴를 연다. 자막·AI 고지·로고 위에서는 기본 동작을 둔다.
  const [stageCtx, setStageCtx] = useState(null);   // { x, y, sub, subY, num, cap, info, only }
  const stageInfoRef = useRef(null);                  // 📇 지금 ① 칸에 보이는 정보 카드 판(복사 메뉴용 · 아래 stageInfo 가 채운다)
  const stageCapText = () => { const cs = stageCapRef.current; return cs ? String(cs.innerText || '').replace(/\s+/g, ' ').trim() : ''; };
  function onStageCtx(ev) {
    if (!wsOn || playerOpen || (sentEdit && sentEdit.where === 'stage')) return;
    if (ev.target.closest && ev.target.closest('.cf-stageline, .stage-edit, .stage-ai, .stage-logo, .stage-vtb')) return;
    const st = stageVisualRef.current; if (!st) return;
    const R = st.getBoundingClientRect();
    const px = (ev.clientX - R.left) / R.width, py = (ev.clientY - R.top) / R.height;
    const { pr, layers } = stageLayersRef.current || {};
    if (!pr || !layers || !layers.length) return;
    let pick = null;
    for (let i = layers.length - 1; i >= 0 && !pick; i--) {
      const el = st.querySelector('.vlayer[data-num="' + layers[i].num + '"]');
      const b = stageSel && stageSel.num === layers[i].num ? stageSel.box : defaultBoxOf(layers[i], el);
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) pick = layers[i];
    }
    if (!pick) return;
    ev.preventDefault();
    if (!(stageSel && stageSel.num === pick.num)) { const el = st.querySelector('.vlayer[data-num="' + pick.num + '"]'); setStageSel({ sn: pr.shortsNum, num: pick.num, box: defaultBoxOf(pick, el), guides: {} }); }
    setStageCtx({ x: ev.clientX, y: ev.clientY, sub: null, subY: 0, num: pick.num, cap: stageCapText(), info: stageInfoRef.current });
  }
  /** ① 칸 그림을 클립보드로 — withCap 이면 지금 보이는 자막을 그림 아래에 얹는다 · info 면 정보 카드 판도(v0.8.13). 영상이면 지금 장면 한 장. */
  async function stageCopyImage(num, withCap, cap, info = null) {
    const st = stageVisualRef.current; const lay = st && st.querySelector('.vlayer[data-num="' + num + '"]');
    const m = lay && lay.querySelector('img, video');
    if (!m) { setStatus('복사할 그림이 없습니다'); return false; }
    const text = withCap ? (cap != null ? cap : stageCapText()) : '';
    try {
      if (text || info) await copyStageImage(m, text ? stageCapRef.current : null, st, info);   // 화면에 보이는 자막·정보 카드 모양 그대로
      else await copyPreviewImage(m.tagName === 'IMG' ? m.src : null, '', m.tagName === 'VIDEO' ? m : null);
      setStatus(info ? (text ? '📋 그림 + 자막 + 정보 카드 복사됨' : '📋 그림 + 정보 카드 복사됨') : withCap && text ? '📋 그림 + 자막 복사됨' : '📋 그림 복사됨'); return true; }
    catch (e) { setStatus('그림 복사 실패: ' + e.message); return false; }
  }
  /** 📋 ① 칸 그림 붙여넣기 — 클립보드의 그림을 그 그룹의 그림으로(main 이 읽는다) */
  async function stagePaste(num) {
    const sn = (stageLayersRef.current && stageLayersRef.current.pr && stageLayersRef.current.pr.shortsNum) || 1;
    try { const r = await api.stagePasteImage({ shortsNum: sn, groupNum: num }); if (r && r.dto) setDto(r.dto); setStatus(r && r.ok ? '📋 클립보드 그림을 G' + num + ' 그림으로 붙여넣었습니다 (Ctrl+Z 되돌리기)' : '⚠ ' + ((r && r.error) || '붙여넣지 못했습니다')); }
    catch (e) { setStatus('⚠ ' + e.message); }
  }
  /** ① 칸 그림 지우기(✕ 와 같다 — 삽입 그림은 목록의 ➕ 마크에서) */
  async function stageDeleteImage(num, confirmFirst = true) {
    const { pr } = stageLayersRef.current || {}; if (!pr || typeof num !== 'number') return;
    if (confirmFirst && !uiConfirm(`G${num} 의 그림·영상을 지웁니다.\n(다시 만들거나 새로 붙이면 됩니다)\n\n계속할까요?`)) return;
    await clearAsset(pr.shortsNum, num); setStageSel(null);
  }
  useEffect(() => {
    const move = (ev) => {
      const d = stageDragRef.current; if (!d) return;
      const px = (ev.clientX - d.R.left) / d.R.width, py = (ev.clientY - d.R.top) / d.R.height;
      const dx = px - d.px, dy = py - d.py;
      if (!d.moved && Math.abs(dx) < 0.004 && Math.abs(dy) < 0.004) return;
      d.moved = true;
      let b = { ...d.start };
      const SNAP = 0.012, g = { v: false, h: false };
      if (!d.corner) {
        b.x = d.start.x + dx; b.y = d.start.y + dy;
        // 가운데 · 가장자리에 붙기 — 붙으면 선을 보인다(Vrew)
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        if (Math.abs(cx - 0.5) < SNAP) { b.x = 0.5 - b.w / 2; g.v = true; }
        else if (Math.abs(b.x) < SNAP) { b.x = 0; g.l = true; } else if (Math.abs(b.x + b.w - 1) < SNAP) { b.x = 1 - b.w; g.r = true; }
        if (Math.abs(cy - 0.5) < SNAP) { b.y = 0.5 - b.h / 2; g.h = true; }
        else if (Math.abs(b.y) < SNAP) { b.y = 0; g.t = true; } else if (Math.abs(b.y + b.h - 1) < SNAP) { b.y = 1 - b.h; g.b = true; }
      } else {
        // 모서리 — 맞은편 모서리를 고정하고 비율을 지킨다(화면 비율 보정: 가로 1 = 세로 H/W)
        const ar = d.start.w / d.start.h;
        const ax = d.corner.includes('l') ? d.start.x + d.start.w : d.start.x;
        const ay = d.corner.includes('t') ? d.start.y + d.start.h : d.start.y;
        let w = Math.max(0.05, Math.abs(px - ax));
        let h = w / ar;
        const hh = Math.max(0.05, Math.abs(py - ay));
        if (hh > h) { h = hh; w = h * ar; }
        b = { x: d.corner.includes('l') ? ax - w : ax, y: d.corner.includes('t') ? ay - h : ay, w, h };
        if (Math.abs(b.x + b.w / 2 - 0.5) < SNAP) g.v = true;
        if (Math.abs(b.y + b.h / 2 - 0.5) < SNAP) g.h = true;
      }
      d.box = b;
      if (d.el) Object.assign(d.el.style, { left: (b.x * 100) + '%', top: (b.y * 100) + '%', width: (b.w * 100) + '%', height: (b.h * 100) + '%' });
      const m = d.el && (d.el.querySelector('img') || d.el.querySelector('video')); if (m) m.style.objectFit = 'fill';
      setStageSel({ sn: d.sn, num: d.num, box: b, guides: g });
    };
    const up = () => {
      const d = stageDragRef.current; stageDragRef.current = null;
      if (!d) return;
      setStageSel((cur) => (cur ? { ...cur, guides: {} } : cur));
      if (d.moved && d.box) {
        if (String(d.num)[0] === 'O') overlayOp({ shortsNum: d.sn, op: 'box', id: String(d.num).slice(1), box: d.box });
        else setGroupLook(d.sn, d.num, { box: d.box });
      }
    };
    const esc = (ev) => { if (ev.key === 'Escape' && !stageDragRef.current) setStageSel(null); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.removeEventListener('keydown', esc); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // ↶ 되돌리기·다른 곳에서 그림 자리가 바뀌면 선택 틀도 지금 자리로 맞춘다(옛 틀이 남아 있었다 — 로이 2026-09-25)
  useEffect(() => {
    if (!stageSel || stageDragRef.current) return;
    const pj = dto && dto.projects ? dto.projects.find((x) => x.shortsNum === stageSel.sn) : null;
    const lay = String(stageSel.num)[0] === 'O'
      ? ((pj && pj.overlays) || []).map(ovAsLayer).find((c) => c.num === stageSel.num) || null
      : (pj && pj.cuts ? pj.cuts.find((c) => c.num === stageSel.num) : null);
    if (!lay) return;
    const st = stageVisualRef.current;
    const el = st ? st.querySelector('.vlayer[data-num="' + lay.num + '"]') : null;
    const b = defaultBoxOf(lay, el), o = stageSel.box;
    if (Math.abs(b.x - o.x) + Math.abs(b.y - o.y) + Math.abs(b.w - o.w) + Math.abs(b.h - o.h) > 1e-4) setStageSel({ ...stageSel, box: b, guides: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dto]);
  // 커서가 다른 그룹으로 가면 선택을 푼다(그 그림이 안 보일 수 있다)
  useEffect(() => { if (stageSel && !(stageLayersRef.current.layers || []).some((c) => c.num === stageSel.num)) setStageSel(null); });

  // 📜 재생 중 ② 목록이 읽는 클립을 따라간다 — 그 클립을 목록 가운데로(v0.7.0 · 로이 「읽는 그룹을 가운데에」).
  //   사람이 목록을 굴린 뒤 4초 동안은 따라가지 않는다(내가 보려고 내린 자리를 재생이 빼앗지 않게).
  const userScrollAtRef = useRef(0);
  useEffect(() => {
    const on = (ev) => { if (ev.target && ev.target.closest && ev.target.closest('.pane2')) userScrollAtRef.current = Date.now(); };
    window.addEventListener('wheel', on, { passive: true });
    return () => window.removeEventListener('wheel', on);
  }, []);
  function followPlayLine(n) {
    if (Date.now() - userScrollAtRef.current < 4000) return;
    const e = document.querySelector('.sent[data-ln="' + n + '"]');
    if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  async function stepCaptions(clips, durMs, s, where, startLi, vis, skipMs) {
    const _g = playGenRef.current;
    // 🧭 재생 중에도 ② 커서가 따라간다 — where = { shortsNum, groupNum, sentIdx }
    const PLw = where ? linesMap.get(where.shortsNum) : null;
    const wLines = PLw ? (PLw.bySent.get(where.groupNum + ':' + where.sentIdx) || []) : [];
    const total = clips.reduce((a, c) => a + Math.max(1, mLen(c)), 0) || 1;
    // 🔤 정렬이 있으면(DTO wb = 어절 경계) 이 화면의 줄 구분으로 core/word-align.offsetsFor — .vrew 와 같은 자리로 줄 시간을 나눈다 · 없으면 예전 글자 비례
    const _lo = s && Array.isArray(s.wb) && clips.length > 1 && durMs > 0 ? WA.offsetsFor(String(s.text || ''), s.wb, CF.lineRanges(String(s.text || ''), clips), durMs / 1000) : null;
    const _fr = (i) => (_lo ? (_lo[i + 1] - _lo[i]) / (durMs / 1000) : (Math.max(1, mLen(clips[i])) / total));
    // 🎨 서식·효과 — 채널 기본 + 문장 덮어쓰기(core/caption-format)를 그대로 그리고, 효과는 core/caption-anim 로 움직인다(MP4 와 같은 키프레임)
    const text = s ? String(s.text || '') : '';
    const ranges = s ? CF.lineRanges(text, clips) : null;
    const base = CF.normFmt(capBase); base.size = capBase.size;
    const i0 = Math.max(0, startLi || 0);
    let elapsed = clips.slice(0, i0).reduce((a, c, k) => a + durMs * _fr(k), 0);
    for (let i = i0; i < clips.length; i++) {
      const cl = clips[i];
      if (stale(_g)) return;
      const d = Math.max(250, durMs * _fr(i) - (i === i0 && skipMs > 0 ? skipMs : 0));   // 단어부터 재생(▶)이면 첫 줄은 남은 시간만
      // ➕ 클립 단위 삽입 — 문장 한가운데 줄에서 그림·소리가 바뀔 수 있다(첫 줄은 playCut 이 이미 깔았다)
      if (vis && ranges && i > i0) {
        if (lastVisRef.current !== visKeyAt(vis.c, vis.pr, vis.si, ranges[i])) setVisual(vis.c, vis.pr, vis.si, elapsed / 1000, ranges[i]);
        syncInsAudio(vis.pr, ordOf(vis.pr, vis.c, vis.si), ranges[i]);
      }
      elapsed += d;
      if (stopLineRef.current) { stopLineRef.current(); stopLineRef.current = null; }
      if (where && wLines[i]) {
        setCursor({ shortsNum: where.shortsNum, n: wLines[i].n });
        // ▶ 재생 중에도 멈춰 있을 때와 같은 모양(v0.7.0 · 로이) — 정보줄 = 「G · 자막 n / 전체」(대본 제목을 쓰면 재생 막대가 짧아졌다)
        if (playerInfoRef.current) playerInfoRef.current.textContent = `G${where.groupNum} · 자막 ${wLines[i].n} / ${PLw.list.length}`;
        followPlayLine(wLines[i].n);
      }
      const el = stageCapRef.current;
      if (el) {
        if (s && cl) {
          const runs = CF.lineRuns(text, s.spans, ranges[i], base);
          const lp = CF.lineProps(s.spans, ranges[i], base, text.length);
          const k = applyCaptionStyle(lp);   // 📐 줄별 위치 · k = 미리보기 px / 1080 화면 px(테두리·그림자 두께 환산)
          const box = el.parentElement ? { w: el.parentElement.clientWidth, h: el.parentElement.clientHeight } : null;
          stopLineRef.current = renderStageLine(el, runs, lp, d, k, box);
        } else { applyCaptionStyle(); el.textContent = cl; }
      }
      await wait(d);
    }
  }
  // 🎵 미리보기 소리 — 문장마다 「지금 들려야 할 것」(오디오 삽입 · 채널 배경음악)을 맞춘다. 파일은 한 번만 읽는다.
  const insAudRef = useRef(new Map());   // key → Audio
  const audUrlRef = useRef(new Map());   // file → data URL
  const insAudStartRef = useRef({ ord: -1, sec: 0 });   // 재생을 문장 중간(클립)에서 시작했을 때 그 문장 안에서 흐른 초
  function stopInsAudio() { for (const a of insAudRef.current.values()) { try { a.pause(); } catch (_) {} } insAudRef.current.clear(); }
  async function audUrl(file) {
    if (audUrlRef.current.has(file)) return audUrlRef.current.get(file);
    const u = await api.readAudio(file); if (u) audUrlRef.current.set(file, u); return u;
  }
  async function syncInsAudio(pr, ord, rg) {
    const _g = playGenRef.current;
    const want = [];
    for (const o of (pr && pr.overlays) || []) if (o.kind === 'audio' && ovIn(o, ord, rg)) want.push({ key: 'ov:' + o.id, file: o.file, vol: (o.volume == null ? 30 : o.volume) / 100, from: o.from, once: !!o.once });
    if (bgmCfg.on && bgmCfg.path) {
      if (!audUrlRef.current.has('__bgm:' + presetName)) { try { audUrlRef.current.set('__bgm:' + presetName, await api.bgmPreviewFile({ presetName })); } catch (_) {} }
      const b = audUrlRef.current.get('__bgm:' + presetName);
      if (b && b.file) want.push({ key: 'bgm', file: b.file, vol: b.volume != null ? b.volume : 0.15, from: 1 });
    }
    const keys = new Set(want.map((w) => w.key));
    try { window.__pmInsAudio = () => [...insAudRef.current].map(([k, x]) => ({ key: k, paused: x.paused, vol: x.volume, t: x.currentTime })); } catch (_) {}   // 🧪 E2E 확인용(지금 울리는 삽입 소리)
    for (const [k, a] of insAudRef.current) if (!keys.has(k)) { try { a.pause(); } catch (_) {} insAudRef.current.delete(k); }
    for (const w of want) {
      if (insAudRef.current.has(w.key)) { insAudRef.current.get(w.key).volume = Math.min(1, w.vol); continue; }
      const u = await audUrl(w.file);
      if (!u || stale(_g)) continue;
      const a = new Audio(u); a.loop = !w.once; a.volume = Math.min(1, Math.max(0, w.vol));   // once = 1회 재생(끝나면 멈춘다)
      // 🔑 구간 시작(from)부터 지금 문장(ord) 앞까지 흐른 시간만큼 건너뛴다 — 중간 그룹에서 재생을 시작해도 음악이 이어진다
      //   (클립 중간에서 시작했으면 그 문장 안에서 흐른 몫까지)
      const off = secBetween(pr, w.from, ord) + (ord === insAudStartRef.current.ord ? insAudStartRef.current.sec : 0);
      if (off > 0.05) a.addEventListener('loadedmetadata', () => { try { if (w.once && a.duration > 0 && off >= a.duration) { a.pause(); return; } a.currentTime = a.duration > 0 ? (w.once ? off : off % a.duration) : off; } catch (_) {} }, { once: true });
      insAudRef.current.set(w.key, a);
      a.play().catch((e) => logline('🎵 미리보기 소리 실패: ' + (w.file.split(/[\\/]/).pop()) + ' — ' + e.message));
    }
  }
  // 편 문장 번호 a 부터 b 앞까지 음성 길이 합(초) — 미리보기에서 삽입 소리의 이어 틀 위치
  function secBetween(pr, a, b) { let o = 0, t = 0; for (const x of pr.cuts) for (const se of (x.sentences || [])) { o++; if (o >= a && o < b) t += sentSpan(se); } return t; }
  function ordOf(pr, cut, si) { let o = 0; for (const x of pr.cuts) { if (x.num === cut.num) return o + si + 1; o += (x.sentences || []).length; } return 0; }
  // start = { si, li } — 이 그룹의 si 번째 문장 · li 번째 자막 줄(클립)부터(🧭 Space = 커서 클립부터 · v0.5.59)
  async function playCut(c, info, sn, start) {
    const _g = playGenRef.current;
    const _prP = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null;
    const N = effCap;
    const sents = (c.sentences && c.sentences.length) ? c.sentences : [{ text: '', audio: null, dur: c.groupDurationSec || 2.5 }];
    const si0 = start && start.si > 0 && start.si < sents.length ? start.si : 0;
    // 첫 문장 안에서 건너뛸 몫(글자수 비례 — .vrew · 자막 줄 시간과 같은 규칙)
    const clips0 = splitLines(sents[si0].text || '', N, sents[si0].breaks, sents[si0].marks);
    const li0 = start && start.li > 0 && start.li < clips0.length ? start.li : 0;
    const tot0 = clips0.reduce((a, x) => a + Math.max(1, mLen(x)), 0) || 1;
    const frac0 = li0 ? clips0.slice(0, li0).reduce((a, x) => a + Math.max(1, mLen(x)), 0) / tot0 : 0;
    // 🔤 정렬(DTO wb)이 있으면 그 줄의 소리 기준 시작부터(글자 비례 위치에서 시작하면 .vrew 와 어긋난 자리에서 재생된다) · 단어부터(▶)는 offSec — 그 줄 시작 이후
    const _d0 = sents[si0].dur || 2.5;
    const _lo0 = Array.isArray(sents[si0].wb) && clips0.length > 1 && sents[si0].dur > 0 ? WA.offsetsFor(String(sents[si0].text || ''), sents[si0].wb, CF.lineRanges(String(sents[si0].text || ''), clips0), sents[si0].dur) : null;
    const lineStart0 = _lo0 ? _lo0[li0] : frac0 * _d0;
    const skip0 = (start && start.offSec != null) ? Math.max(lineStart0, Math.min(_d0, start.offSec)) : lineStart0;
    const skipMs0 = (skip0 - lineStart0) * 1000;   // 그 줄 안에서 이미 지나간 시간 — 첫 줄 자막이 그만큼 짧게 보인다
    insAudStartRef.current = { ord: _prP ? ordOf(_prP, c, si0) : -1, sec: skip0 };
    await prepVsound(_prP);   // 🔊 영상 소리를 고른 그룹 — 소리 트랙 유무(처음 한 번)
    if (stale(_g)) return;
    const rg0 = CF.lineRanges(sents[si0].text || '', clips0)[li0];
    setVisual(c, _prP, si0, skip0, rg0); if (playerInfoRef.current) playerInfoRef.current.textContent = info;
    for (let si = si0; si < sents.length; si++) {
      const s = sents[si];
      if (stale(_g)) return;
      // ⏹ 아직 TTS 를 만들지 않은 클립(문장)을 만나면 재생을 멈추고 그 클립에 커서를 둔다(v0.7.29 로이)
      if (c.sentences && c.sentences.length && String(s.text || '').trim() && !s.audio && !(api.isSmoke && lsGet('pm.stopNoTts') !== '1')) {
        const ln = sn != null ? ((linesMap.get(sn) || { bySent: new Map() }).bySent.get(c.num + ':' + si) || [])[0] : null;
        stopPlayer();
        if (ln) setCursor({ shortsNum: sn, n: ln.n });
        setStatus(`⏹ G${c.num} ${ln ? '클립 ' + ln.n : (si + 1) + '번째 문장'} — 아직 TTS 를 만들지 않아 재생을 멈췄습니다`);
        return;
      }
      const clips = splitLines(s.text || '', N, s.breaks, s.marks); const dur = s.dur || 2.5;
      const first = si === si0 && li0 > 0;
      const rgF = CF.lineRanges(s.text || '', clips)[first ? li0 : 0];   // 이 문장에서 처음 보일 줄
      if (_prP && lastVisRef.current !== visKeyAt(c, _prP, si, rgF)) setVisual(c, _prP, si, undefined, rgF);
      if (_prP) syncInsAudio(_prP, ordOf(_prP, c, si), rgF);   // 🎵 삽입 오디오 · 배경음악
      if (curAudioRef.current) { try { curAudioRef.current.pause(); } catch (_) {} curAudioRef.current = null; }
      if (s.audio) {
        try {
          const url = await api.readAudio(s.audio);
          if (url) {
            const a = new Audio(url); curAudioRef.current = a;
            a.volume = Math.max(0, Math.min(1, (s.vl != null ? s.vl : 1) * narFactorNow()));   // 🔉 볼륨 조절(미리보기는 100% 까지 — 그 이상은 .vrew·MP4 에 반영) · 🔊 영상 소리를 고른 그룹이면 내레이션을 줄이거나 끈다
            if (si === si0 && skip0 > 0.001) {
              await new Promise((r) => { if (a.readyState >= 1) r(); else { a.addEventListener('loadedmetadata', r, { once: true }); a.addEventListener('error', r, { once: true }); } });
              try { a.currentTime = Math.min(skip0 * ((a.duration || dur) / dur), (a.duration || dur)); } catch (_) {}
            }
            await a.play();
          }
          else logline('미리듣기: 오디오 파일을 읽지 못함 (' + s.audio + ')');
        } catch (e) { logline('미리듣기 오디오 실패: ' + e.message); }
      }
      if (stale(_g)) return;
      await stepCaptions(clips.length ? clips : [''], dur * 1000, s, sn != null && c.sentences && c.sentences.length ? { shortsNum: sn, groupNum: c.num, sentIdx: si } : null, first ? li0 : 0, _prP ? { c, pr: _prP, si } : null, si === si0 ? skipMs0 : 0);
      // ⏸ 막간 쉼 — .vrew 는 이 문장 음성 뒤에 무음을 덧댄다(pausePlanOf) → 미리보기도 그만큼 쉰다(자막은 지운다 — MP4 가 그 구간 자막을 가린다)
      if (s.audio && s.pz > 0) {
        if (stopLineRef.current) { stopLineRef.current(); stopLineRef.current = null; }
        const capEl = stageCapRef.current;
        if (capEl) capEl.style.visibility = 'hidden';
        try {
          const until = Date.now() + s.pz * 1000;
          while (Date.now() < until) { if (stale(_g)) return; await new Promise((r) => setTimeout(r, 100)); }
        } finally { if (capEl) capEl.style.visibility = ''; }   // 멈춰도 자막이 숨은 채로 남지 않게
      }
    }
  }
  async function playProjects(projs, blackBetween, key, start) {
    stopInsAudio(); playAbortRef.current = false; const _g = ++playGenRef.current; playingRef.current = true; setPlayerOpen(true); setPlayKey(key || 'all');
    await wait(0); applyCaptionStyle();
    for (let pi = 0; pi < projs.length; pi++) {
      const pr = projs[pi];
      for (let ci = 0; ci < pr.cuts.length; ci++) { const c = pr.cuts[ci]; if (stale(_g)) return; await playCut(c, `${pr.title} · G${c.num} ${c.phase || ''}`, pr.shortsNum, pi === 0 && ci === 0 ? start : null); }
      if (blackBetween && pi < projs.length - 1 && !stale(_g)) {
        if (stageVisualRef.current) stageVisualRef.current.innerHTML = '';
        if (stageCapRef.current) stageCapRef.current.textContent = '';
        if (playerInfoRef.current) playerInfoRef.current.textContent = '— 다음 영상 —';
        await wait(1000);
      }
    }
    stopStageVideo(); // 마지막 그룹 영상 무한반복 방지 — 시퀀스 끝나면 정지
    if (!stale(_g)) { stopInsAudio(); playingRef.current = false; setPlayKey(null); }
    if (!stale(_g) && playerInfoRef.current) playerInfoRef.current.textContent = '재생 완료';
    if (!stale(_g) && view === 'clips') setPlayerOpen(false);   // 🧭 클립 보기: 끝나면 커서 자리의 정지 화면으로
  }
  // 스테이지의 영상 정지 (loop 무한반복 차단)
  function stopStageVideo() {
    const v = stageVisualRef.current && stageVisualRef.current.querySelector('video');
    if (v) { try { v.pause(); } catch (_) {} }
  }
  function playShorts(shortsNum) {
    if (!dto) return;
    const key = shortsNum == null ? 'all' : 'shorts:' + shortsNum;
    if (playerOpen && playKey === key) { stopPlayer(); return; }   // ■
    const projs = dto.projects.filter((p) => shortsNum == null || p.shortsNum === shortsNum);
    if (projs.length) playProjects(projs, shortsNum == null, key);
  }
  function playGroup(shortsNum, groupNum) {
    if (!dto) return;
    const pr = dto.projects.find((p) => p.shortsNum === shortsNum); if (!pr) return;
    const c = pr.cuts.find((x) => x.num === groupNum); if (!c) return;
    const key = 'group:' + shortsNum + ':' + groupNum;
    if (playerOpen && playKey === key) { stopPlayer(); return; }   // ■
    stopInsAudio(); playAbortRef.current = false; const _g = ++playGenRef.current; playingRef.current = true; setPlayerOpen(true); setPlayKey(key);
    (async () => { await wait(0); applyCaptionStyle(); await playCut(c, `${pr.title} · G${c.num}`, shortsNum); stopStageVideo(); if (!stale(_g)) { stopInsAudio(); playingRef.current = false; setPlayKey(null); } if (!stale(_g) && playerInfoRef.current) playerInfoRef.current.textContent = '재생 완료'; if (!stale(_g) && view === 'clips') setPlayerOpen(false); })();
  }
  function stopPlayer() {
    userPickRef.current = null;
    playAbortRef.current = true; playGenRef.current++; playingRef.current = false; setPlayKey(null); stopInsAudio();
    if (stopLineRef.current) { stopLineRef.current(); stopLineRef.current = null; }   // 🎨 도는 자막 효과 멈춤
    if (curAudioRef.current) { try { curAudioRef.current.pause(); } catch (_) {} curAudioRef.current = null; }
    if (stageVisualRef.current) stageVisualRef.current.innerHTML = '';
    if (stageCapRef.current) stageCapRef.current.textContent = '';
    lastVisRef.current = null;   // 🧭 비웠으니 커서 화면을 다시 깐다
    setPlayerOpen(false);
  }
  /** 🧭 커서 줄부터 재생(클립 보기 · Space) — 그 줄이 든 그룹부터 끝까지. */
  // ② 클립 칸의 마우스 — (1) 재생 중 누르면 재생을 멈춘다 (2) 클립 밖(카드 사이 빈 곳)을 누르면 가장 가까운 클립을 고른다(v0.7.29 로이)
  useEffect(() => {
    if (!wsOn) return undefined;
    const down = (ev) => {
      const t = ev.target; if (!t || !t.closest || ev.button !== 0) return;
      if (!t.closest('main.pane2') || t.closest('.clip-tb, .clipbar, .vr-menu, .modal-bg')) return;
      if (playingRef.current && (t.closest('.sent') || t.matches('.cut, .sents, .cuts-grid, main.pane2'))) stopPlayer();   // 클립·빈 곳을 누르면 멈춘다(단추·그림 메뉴는 제 일을 한다)
      const inGap = !!t.closest('.clip-gap') && !t.closest('.cg-bar');   // 클립 사이 호버 막대의 빈 자리(v0.7.72)는 카드 사이 빈 곳과 같다
      if (!inGap && t.closest('.sent, button, input, textarea, select, a, label, .rail, [contenteditable="true"]')) return;
      if ((!inGap && !t.matches('.cut, .sents, .cuts-grid, main.pane2')) || sentEdit) return;   // 배경을 직접 눌렀을 때만(썸네일·표지 같은 자식 요소는 제 일을 한다)
      const cutEl = t.closest('.cut[data-sn]') || t;
      const rows = [...document.querySelectorAll('main.pane2 .sent[data-ln]')].filter((x) => x.offsetParent !== null);
      let best = null, bd = Infinity;
      for (const r of rows) { const b = r.getBoundingClientRect(); const d = ev.clientY < b.top ? b.top - ev.clientY : ev.clientY > b.bottom ? ev.clientY - b.bottom : 0; if (d < bd) { bd = d; best = r; } }
      if (!best) return;
      const sn = Number((best.closest('.cut[data-sn]') || cutEl).getAttribute('data-sn')); const n = Number(best.getAttribute('data-ln'));
      const PL = linesMap.get(sn); const l = PL && PL.list.find((x) => x.n === n); if (!l) return;
      const info = (x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to });
      ev.preventDefault();
      pickCapLine(sn, info(l), ev, PL.list.map(info));
    };
    document.addEventListener('mousedown', down, true);
    return () => document.removeEventListener('mousedown', down, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });
  // 🧭 재생 중 사람이 클립을 고르면 기억한다 — 그 뒤 Space = 지금 재생을 멈추고 **고른 클립부터** 다시(v0.5.62 · 로이).
  //   재생이 자막마다 옮기는 커서(stepCaptions 의 setCursor)는 여기로 오지 않는다 → 고르지 않았으면 Space = 그냥 멈춤.
  const userPickRef = useRef(null);
  function userCursor(c) { setCursor(c); if (playingRef.current) userPickRef.current = c; }
  // ▶ 단어부터 재생(Lab #11) — 정렬(DTO wb)이 가리키는 소리 기준 위치에서. 자막은 그 줄의 남은 시간만큼만 보인다(playCut 의 offSec).
  function playFromWord(sn, groupNum, si, from) {
    if (!dto) return;
    const pr = dto.projects.find((p) => p.shortsNum === sn); const c = pr && pr.cuts.find((x) => x.num === groupNum); const s = c && (c.sentences || [])[si];
    if (!s || !Array.isArray(s.wb) || !(s.dur > 0)) { setStatus('이 문장은 단어 시각이 없어 그 자리부터 재생할 수 없습니다 — 채널 「단어 자리 맞추기」를 켜세요'); return; }
    const T = WA.timeMapper(String(s.text || ''), s.wb.slice(0, -1).concat([s.dur]));
    if (!T) return;
    const lines = splitLines(s.text || '', effCap, s.breaks, s.marks); const rg = CF.lineRanges(String(s.text || ''), lines);
    let li = 0; rg.forEach((r, i) => { if (from >= r.from) li = i; });
    playFrom(sn, groupNum, { si, li, offSec: T(from) }, 'word', true);
  }
  // 🗑 단어 지우기(Lab #11) — 글(.md)과 소리에서 함께. 되돌리기 = Ctrl+Z 한 번(확인창 없음 — 되돌릴 수 있다)
  async function deleteWords(sn, groupNum, si, from, to) {
    setStatus('🗑 단어를 글(.md)과 소리에서 지우는 중…');
    try {
      const r = await api.deleteWords({ shortsNum: sn, groupNum, sentIdx: si, from, to });
      if (r && r.ok) { if (r.dto) setDto(r.dto); setCapSel(null); setStatus('🗑 「' + r.removed + '」 지움 — 소리 ' + Number(r.removedSec).toFixed(2) + '초 · Ctrl+Z 로 되돌립니다'); }
      else setStatus('⚠ ' + ((r && r.error) || '단어를 지우지 못했습니다').replace(/\n/g, ' '));
    } catch (e) { logline('단어 지우기 오류: ' + e.message); setStatus('⚠ 단어 지우기 오류: ' + e.message); }
  }
  function playFromCursor(cur0, force) {
    const cur = cur0 || cursor;
    userPickRef.current = null;
    if (!dto || !cur) return;
    const PL = linesMap.get(cur.shortsNum); const l = PL && PL.list.find((x) => x.n === cur.n);
    if (!l) return;
    // 🔑 그룹 처음이 아니라 **그 클립(자막 줄)부터** — 문장 안 몇 번째 줄인지까지(로이 2026-09-25)
    const same = PL.bySent.get(l.groupNum + ':' + l.sentIdx) || [];
    const li = Math.max(0, same.findIndex((x) => x.n === l.n));
    playFrom(cur.shortsNum, l.groupNum, { si: l.sentIdx || 0, li }, 'cursor', force);
  }
  // 팝업/모달 닫기 = 바깥 클릭이 아니라 ESC 또는 취소·닫기 버튼으로만 (실수 클릭에 입력 유실 방지).
  //   여러 개가 겹쳐 떠 있어도 최상단(가장 나중에 연) 하나만 닫는다.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (clipCtx) { setClipCtx(null); return; }   // 🖱 클립 오른쪽 클릭 메뉴가 가장 위
      if (stageCtx) { setStageCtx(null); return; }   // 🖱 ① 칸 그림 오른쪽 클릭 메뉴
      if (preview) { setPreview(null); return; }
      if (aiPop && !aiEdit) { setAiPop(null); return; }
      if (playerOpen) { stopPlayer(); return; }
      if (nameAsk) { nameAskCancel(); return; }        // 이름 입력(다른 모달 위에 뜸) — 가장 먼저
      if (aiFmtDlg) { setAiFmtDlg(false); return; }     // 🏷 AI 고지 서식 창
      if (capDlg) { setCapDlg(null); return; }          // 🎨 채널 편집 위의 자막 서식 창
      if (promptView) { setPromptView(null); return; }
      if (settingsOpen) { setSettingsOpen(false); return; }
      if (ttsSrvOpen) { setTtsSrvOpen(false); return; }
      if (comfyOpen) { setComfyOpen(false); return; }
      if (cvidOpen) { setCvidOpen(false); return; }
      if (urlOpen) { setUrlOpen(false); return; }
      if (tsOpen) { setTsOpen(false); return; }
      if (impOpen) { setImpOpen(false); return; }
      if (scriptEditOpen) { setScriptEditOpen(false); return; }
      if (vdOpen) { closeVoiceDesign(); return; }   // 🔊 음성 설정의 🎨 탭으로 열면 그 위에 떠 있다 → 먼저 닫는다
      if (ttsEng) { setTtsEng(null); return; }
      if (dictOpen) { setDictOpen(false); return; }
      if (styleEditOpen) { setStyleEditOpen(false); return; }
      if (chOpen) { setChOpen(false); return; }
      if (capPanel) { setCapPanel(null); return; }      // 🎨 옆 패널 → 한 번 더 누르면 선택 해제
      if (capSel && !sentEdit) { setCapSel(null); return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipCtx, stageCtx, preview, playerOpen, nameAsk, aiFmtDlg, promptView, settingsOpen, ttsSrvOpen, comfyOpen, cvidOpen, urlOpen, tsOpen, impOpen, scriptEditOpen, ttsEng, vdOpen, dictOpen, styleEditOpen, chOpen, capDlg, capPanel, capSel, sentEdit]);
  // 🧭 ① 칸 = 커서 줄의 그림/영상 + **그 줄 자막**(효과 없이 최종 모양). 재생 중엔 재생이 그린다.
  const wsOn = !noProduction && view === 'clips';
  useEffect(() => {
    const body = document.getElementById('body');
    const pane = body?.querySelector('.pane1');
    const top = body?.querySelector('.work-top');
    if (!body) return;
    const measure = () => {
      if (top) top.closest('main').style.setProperty('--work-top-height', top.offsetHeight + 'px');
      if (!paneAuto || !pane) return;
      const children = [...pane.children];
      const fixed = children.filter(e => e.id !== 'stage' && e.id !== 'logwrap').reduce((n,e) => n + e.offsetHeight, 0)
        + 20 + Math.max(0, children.length - 1) * 8 + (pane.querySelector('#logbar')?.offsetHeight || 0) + 14;
      const width = Math.max(320, Math.min((body.clientHeight - fixed) * 8 / 9 + 20, body.clientWidth - 836));
      setPane1W((width + 196) / body.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    if (top) observer.observe(top);
    measure();
    return () => observer.disconnect();
  }, [wsOn, paneAuto, menu, loaded]);
  // 🔎 리본(이미지·비디오 탭)에서 무료 스톡 열기 — 지금 커서의 그룹 · 탭에 맞춰 사진/영상(v0.7.68)
  function openStockFor(kind) {
    const ci = cursorInfo();
    const pr = ci ? ci.pr : (dto && dto.projects && dto.projects[0]); const c = ci ? ci.cut : (pr && pr.cuts && pr.cuts[0]);
    if (!pr || !c) { setStatus('대본을 먼저 여세요'); return; }
    setStockDlg({ shortsNum: pr.shortsNum, groupNum: c.num, intro: !!c.isIntro, kind });
  }
  function cursorInfo() {
    if (!cursor || !dto || !dto.projects) return null;
    const pr = dto.projects.find((p) => p.shortsNum === cursor.shortsNum); const PL = linesMap.get(cursor.shortsNum);
    const l = PL && PL.list.find((x) => x.n === cursor.n);
    if (!pr || !l) return null;
    const cut = pr.cuts[l.ci]; const sen = cut && cut.sentences ? cut.sentences[l.sentIdx] : null;
    return { pr, cut, s: sen, l, total: PL.list.length };
  }
  useEffect(() => {
    if (!wsOn || playerOpen) return;
    const el = stageCapRef.current; if (!el) return;
    const ci = cursorInfo();
    if (stopLineRef.current) { stopLineRef.current(); stopLineRef.current = null; }
    if (!ci || !ci.s) { el.textContent = ''; if (stageVisualRef.current && !ci) { stageVisualRef.current.innerHTML = ''; lastVisRef.current = null; } return; }
    if (lastVisRef.current !== visKeyAt(ci.cut, ci.pr, ci.l.sentIdx, ci.l.range)) setVisual(ci.cut, ci.pr, ci.l.sentIdx, undefined, ci.l.range);
    applyStill(ci.pr, ci.cut, ci.l.sentIdx, ci.l.start);
    const text = String(ci.s.text || '');
    const base = CF.normFmt(capBase); base.size = capBase.size;
    const runs = CF.lineRuns(text, ci.s.spans, ci.l.range, base);
    const lp = CF.lineProps(ci.s.spans, ci.l.range, base, text.length);
    const k = applyCaptionStyle(lp);
    const box = el.parentElement ? { w: el.parentElement.clientWidth, h: el.parentElement.clientHeight } : null;
    renderStageLine(el, runs, { ...lp, anim: null }, 0, k, box);
    // 🧩 ① 칸 편집칸이 열려 있으면 새 자리로 다시 잰다(v0.6.88 · 로이 「정렬을 눌러도 다른 곳을 눌러야 바뀐다」) — 가린 자막은 이미 새 자리에 그려졌다
    if (sentEdit && sentEdit.where === 'stage') {
      const ln = el.querySelector('.cf-stageline') || el; const stg = el.parentElement;
      if (stg) {
        const r = ln.getBoundingClientRect(), sr = stg.getBoundingClientRect();
        const nb = { left: r.left - sr.left, top: r.top - sr.top, width: r.width, height: r.height, stageW: sr.width, stageH: sr.height };
        setStageEditBox((b) => (b && Math.abs(b.left - nb.left) < 0.5 && Math.abs(b.top - nb.top) < 0.5 && Math.abs(b.width - nb.width) < 0.5 && Math.abs(b.stageW - nb.stageW) < 0.5 ? b : nb));
      }
    }
    if (playerInfoRef.current) playerInfoRef.current.textContent = `G${ci.cut.num} · 자막 ${ci.l.n} / ${ci.total}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsOn, playerOpen, cursor, linesMap, capLook, capSize, capPos, capFine, capAlign, capYAlign, capXOff, pane1W]);
  // 커서가 없거나 사라진 줄이면 첫 줄로(대본을 열었을 때 · 문장을 합쳐 줄이 줄었을 때)
  useEffect(() => {
    if (!dto || !dto.projects || !dto.projects.length) { if (cursor) setCursor(null); return; }
    const ok = cursor && linesMap.get(cursor.shortsNum) && linesMap.get(cursor.shortsNum).list.some((x) => x.n === cursor.n);
    if (ok) return;
    const pr = dto.projects[0]; const PL = linesMap.get(pr.shortsNum);
    if (PL && PL.list.length) setCursor({ shortsNum: pr.shortsNum, n: Math.min(PL.list.length, cursor && cursor.shortsNum === pr.shortsNum ? cursor.n : 1) });
    else if (cursor) setCursor(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesMap]);
  // ① 칸 폭이 바뀌면(창 크기·경계 끌기) 자막 배율을 다시 잰다
  useEffect(() => {
    if (!wsOn) return undefined;
    const st = stageCapRef.current && stageCapRef.current.parentElement;
    if (!st || typeof ResizeObserver === 'undefined') return undefined;
    let w0 = st.clientWidth;
    const ro = new ResizeObserver(() => { if (st.clientWidth !== w0) { w0 = st.clientWidth; setPane1W((x) => x); if (!playerOpen) setCursor((c) => (c ? { ...c } : c)); } });
    ro.observe(st);
    return () => ro.disconnect();
  }, [wsOn, playerOpen]);
  /** 🧭 키보드로 줄 이동(클립 보기) — ↑↓ 한 줄 · Shift 범위 · PageUp/Down 10줄 · Home/End · Enter 고치기 · Space 재생/멈춤.
   *  입력칸·편집칸·열린 창이 있으면 손대지 않는다. */
  function moveCursor(delta, extend, abs) {
    const PL = cursor && linesMap.get(cursor.shortsNum); if (!PL || !PL.list.length) return;
    const idx = Math.max(0, PL.list.findIndex((x) => x.n === cursor.n));
    // ⌨ Home/End(v0.7.24 로이): 고른 클립이 있으면 **그 그룹**의 첫·마지막 클립, 없으면 대본 첫·마지막 클립 — 자막 칸을 열지 않고 클립을 고른다
    let gNum = null;
    if (abs && clipSelOk() && capSel.shortsNum === cursor.shortsNum && clipFocusRef.current) {   // 클립 밖을 누른 뒤엔 그룹이 아니라 대본 처음·끝
      const inSel = capSel.items.find((x) => x.n === cursor.n) || capSel.items[0];
      gNum = inSel.groupNum;
    }
    const inG = gNum == null ? PL.list : PL.list.filter((x) => x.groupNum === gNum);
    const ni = abs ? PL.list.indexOf(abs === 'home' ? inG[0] : inG[inG.length - 1]) : Math.max(0, Math.min(PL.list.length - 1, idx + delta));
    const l = PL.list[ni];
    const info = { n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to };
    userCursor({ shortsNum: cursor.shortsNum, n: l.n });
    // 방향키는 선택만 이동합니다. Enter로 편집을 시작합니다.

    setCapSel((cur) => {
      if (extend && cur && cur.mode === 'lines' && cur.shortsNum === cursor.shortsNum && cur.anchorN != null) {
        const a = Math.min(cur.anchorN, l.n), b = Math.max(cur.anchorN, l.n);
        return { ...cur, items: PL.list.filter((x) => x.n >= a && x.n <= b).map((x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to })) };
      }
      return { shortsNum: cursor.shortsNum, mode: 'lines', items: [info], anchorN: extend ? cursor.n : l.n };
    });
    setTimeout(() => { const e = [...document.querySelectorAll('.sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: abs ? 'center' : 'nearest' }); }, 0);
  }
  const anyModal = !!(preview || nameAsk || capDlg || aiFmtDlg || promptView || settingsOpen || ttsSrvOpen || comfyOpen || cvidOpen || urlOpen || tsOpen || impOpen || scriptEditOpen || ttsEng || vdOpen || dictOpen || styleEditOpen || chOpen || readerOpen || stockDlg || recPanel || phonePanel);
  useEffect(() => {
    if (!wsOn) return undefined;
    const onKey = (e) => {
      if (anyModal || e.altKey) return;
      if (sentEdit && !((e.ctrlKey || e.metaKey) && e.code === 'KeyA')) return;
      const t = e.target; const tag = t && t.tagName;
      const isA = (e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || e.key === 'a' || e.key === 'A');   // 🔑 한글 입력 상태에선 key 가 'ㅁ' 이라 키 자리(code)로 본다(Ctrl+A 가 작업창 전체 선택으로 새던 원인)
      // 🎞 그룹 칸에 초점이 있으면 방향키는 그룹 단위 — ↑·← 앞 그룹 / ↓·→ 다음 그룹(로이 v0.7.66)
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && t && t.closest && t.closest('.pane-groups') && groupNavRef.current) {
        const d = (e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1 : (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : 0;
        if (d) { e.preventDefault(); groupNavRef.current.step(d); return; }
      }
      // ☑ 체크박스를 누른 뒤엔 초점이 체크박스에 있다 — 클립 잘라내기·복사·붙여넣기·삭제 키는 그래도 받는다(v0.7.70 · 로이 「체크하고 Ctrl+X」)
      const onChk = tag === 'INPUT' && t.type === 'checkbox' && t.classList.contains('clip-chk');
      const clipKey = onChk && (((e.ctrlKey || e.metaKey) && ['KeyC', 'KeyX', 'KeyV'].includes(e.code)) || (!e.ctrlKey && !e.metaKey && e.key === 'Delete'));
      if (!clipKey && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;
      if (t && t.isContentEditable) {
        // 고치는 중인 자막칸: 첫 Ctrl+A 는 그 칸 글자 전체(기본) — 이미 칸 전체가 골라져 있으면 한 번 더 눌러 모든 클립
        if (isA) { const sel = window.getSelection && window.getSelection(); if (sel && String(sel).length && String(sel).length >= String(t.innerText || '').replace(/\n$/, '').length) { e.preventDefault(); selectAllClips(); } }
        return;
      }
      if (isA) { e.preventDefault(); selectAllClips(); return; }   // 🧩 Ctrl+A = 모든 클립
      // 🖼 ① 칸 그림을 골라 둔 채(마지막으로 누른 곳이 그림) Ctrl+C = 그림 복사 · Ctrl+X = 복사 + 지우기(v0.7.81) — 클립 키보다 먼저
      if (stageSel && !clipFocusRef.current && (e.ctrlKey || e.metaKey) && (e.code === 'KeyC' || e.code === 'KeyX') && !String((window.getSelection && window.getSelection()) || '').trim()) {
        e.preventDefault();
        const num = stageSel.num;
        stageCopyImage(num, false).then((ok2) => { if (ok2 && e.code === 'KeyX') stageDeleteImage(num); });
        return;
      }
      // 🧩 클립 도구 — 고른 클립이 있을 때만(글자를 드래그로 고른 중이면 평소 복사)
      if (clipSelOk() && (e.ctrlKey || e.metaKey) && !String((window.getSelection && window.getSelection()) || '').trim()) {
        if (e.code === 'KeyC') { e.preventDefault(); clipCopy(false); return; }
        if (e.code === 'KeyX') { e.preventDefault(); clipCopy(true); return; }
        if (e.code === 'KeyV' && clipBoard) { e.preventDefault(); clipPaste(); return; }
      }
      if (!e.ctrlKey && !e.metaKey && e.key === 'Delete' && clipSelOk()) { e.preventDefault(); clipDelete(); return; }   // 🗑 선택 + Del = 클립 삭제
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1, e.shiftKey); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1, e.shiftKey); }
      else if (e.key === 'PageDown') { e.preventDefault(); moveCursor(10, e.shiftKey); }
      else if (e.key === 'PageUp') { e.preventDefault(); moveCursor(-10, e.shiftKey); }
      else if (e.key === 'Home') { e.preventDefault(); moveCursor(0, e.shiftKey, 'home'); }
      else if (e.key === 'End') { e.preventDefault(); moveCursor(0, e.shiftKey, 'end'); }
      else if (e.key === 'Enter') {
        const ci = cursorInfo(); if (!ci || !ci.s) return;
        e.preventDefault();
        if (clipDetail) openLineEdit(ci.pr.shortsNum, ci.l.n, null);
        else startSentEdit(ci.pr.shortsNum, ci.cut.num, ci.l.sentIdx, ci.s.text);
      } else if (e.key === ' ') { e.preventDefault(); if (e.repeat) return; if (tag === 'BUTTON' && t.blur) t.blur();
        const pick = userPickRef.current;
        if (playerOpen && pick) { stopPlayer(); setCursor(pick); playFromCursor(pick, true); }   // 재생 중 클립을 골랐으면 → 그 클립부터
        else if (playerOpen) stopPlayer(); else playFromCursor(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });
  useLayoutEffect(() => {
    if (!wsOn || !clipTbOk()) { setClipTb(null); setClipMenu(null); return undefined; }
    const firstN = Math.min(...capSel.items.map((x) => x.n));
    const place = () => {
      const el = [...document.querySelectorAll('.sent[data-ln="' + firstN + '"]')].find((x) => x.offsetParent !== null);
      if (!el) { setClipTb(null); return; }
      const r = el.getBoundingClientRect();
      // 고른 클립이 화면 밖으로 스크롤돼도 막대는 사라지지 않고 화면 위/아래 가장자리에 붙어 따라온다(로이 2026-09-30 「또 사라졌네」 —
      //   예전엔 숨겨서 스크롤·재생 중 막대가 없어진 것처럼 보였다). 그 클립 위에 있을 땐 전과 같다.
      //   🔲 가장자리 = 창이 아니라 **목록 칸(스크롤 칸)** 의 위·아래(v0.7.24 로이 「화면 높은 곳으로 올라가 버린다」 — 헤더 위에 떴다)
      let sc = el.parentElement;
      while (sc && sc !== document.body) { const oy = getComputedStyle(sc).overflowY; if ((oy === 'auto' || oy === 'scroll') && sc.scrollHeight > sc.clientHeight) break; sc = sc.parentElement; }
      const box = sc && sc !== document.body ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const minTop = Math.max(4, box.top + 4), maxTop = Math.min(window.innerHeight, box.bottom) - 56;
      // 🔲 그룹의 첫 클립을 골랐으면 막대를 위에 두면 그 그룹의 번호·제목·단추를 가린다(v0.7.33 로이 캡처) → 고른 클립들 **아래**에 둔다
      const cutEl = el.closest('.cut'); const firstInCut = !!(cutEl && cutEl.querySelector('.sent[data-ln]') === el);
      let ref = r.top - 44;
      if (firstInCut) {
        const lastN = Math.max(...capSel.items.map((x) => x.n));
        const lastEl = [...document.querySelectorAll('.sent[data-ln="' + lastN + '"]')].find((x) => x.offsetParent !== null) || el;
        ref = lastEl.getBoundingClientRect().bottom + 6;
      }
      const top = Math.round(Math.max(minTop, Math.min(maxTop, ref))), left = Math.round(Math.max(4, Math.min(window.innerWidth - 600, r.left + 24)));
      const hidden = r.bottom < box.top || r.top > box.bottom;   // 고른 클립이 목록 칸 밖으로 스크롤되면 막대도 함께 사라진다(v0.7.25 로이 — v0.5.99 「남아 있기」를 뒤집음)
      setClipTb((cur) => (cur && cur.top === top && cur.left === left && cur.hidden === hidden ? cur : { top, left, hidden }));
    };
    place();
    window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsOn, capSel, chkSel, sentEdit, dto, linesMap]);
  /** ① ↔ ② 경계 끌기 — 폭을 기억한다. */
  function startPaneDrag(e) {
    e.preventDefault();
    const body = document.getElementById('body'); const BW = body ? body.clientWidth : window.innerWidth;
    const x0 = e.clientX, w0 = pane1W * BW;
    const mv = (ev) => setPane1W(Math.max(0.2, Math.min(0.7, (w0 + ev.clientX - x0) / BW)));
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); setPane1W((w) => { lsSet('pm.pane1R.v2', w.toFixed(3)); return w; }); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  }
  // 자막 옵션 변경 시 재생 중이면 즉시 반영
  useEffect(() => { if (playerOpen) applyCaptionStyle(); /* eslint-disable-next-line */ }, [capPos, capFine, capAlign, capSize, capYAlign, playerOpen]);
  // 화면 내 검색(Ctrl+F) — 모든 모드 공통. Electron find-in-page 로 렌더 텍스트 찾기·이동.
  useEffect(() => {
    // 🔴 검색창 자기 글자도 find-in-page 가 「찾은 글」로 잡아 입력창 글자를 통째로 선택(주황 강조)하고 포커스를 가져가
    //   그 다음 글자가 선택된 글을 덮어써 **타이핑이 끊기고 검색이 안 됐다**(로이 2026-10-01 「대마」 1/1). 결과가 올 때마다:
    //   ① 입력창에 선택이 잡혔으면 = 활성 일치가 검색창 자신 → 한 번 다음으로 넘긴다 ② 타이핑 중이었으면 포커스·캐럿을 끝으로 되돌린다
    //   ③ 개수에서 검색창 자신(1)을 뺀다.
    api.onFindResult((r0) => {
      const r = r0 || { active: 0, total: 0 };
      const el = document.getElementById('find-input');
      const text = findTextRef.current;
      const selfActive = !!(el && text && el.selectionStart != null && el.selectionStart !== el.selectionEnd);
      if (selfActive && r.total > 1 && !findSkipRef.current) { findSkipRef.current = true; api.findInPage({ text, findNext: false, forward: true }); return; }
      findSkipRef.current = false;
      const hr = findHitRef.current;
      if (hr && hr.total > 0 && hr.idx >= 0) setFindRes({ active: hr.idx + 1, total: hr.total });   // 🔎 클립 단위 번호(▲▼ 가 클립을 옮긴다)
      else setFindRes({ active: Math.max(r.active - 1, 0), total: Math.max(r.total - 1, 0), none: !!text && r.total <= 1 });
      if (el && findTypingRef.current) {
        el.focus({ preventScroll: true });
        try { const n = el.value.length; el.setSelectionRange(n, n); } catch {}
      }
    });
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyF' || e.key === 'f' || e.key === 'F')) {   // 🔑 한글 입력 상태에선 key 가 'ㄹ' — 키 자리(code)로도 본다
        // 검색창은 늘 떠 있으므로 **포커스만** 옮긴다(2026-09-16).
        e.preventDefault();
        const el = document.getElementById('find-input'); if (el) { el.focus(); el.select(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // findInPage 는 무거운 DOM(대본 수십 컷+영상)에서 호출당 전체 스캔이라, 타이핑마다 부르면 프리징.
  //   → 타이핑은 디바운스(280ms)로 멈춘 뒤 1번만, Enter/▲▼(move)는 즉시.
  // 🔴 **Electron 의 findNext 는 「다음으로 이동」이 아니라 「새 세션을 시작하는가」다**(2026-09-16 실측).
  //   옛 코드는 반대로 써서 **타이핑만으로는 검색이 아예 안 됐다**(found-in-page 이벤트 0건 — 실측 확인).
  //   그래서 문자열이 바뀌면 새 세션(true), 같은 문자열에서 이동이면 follow-up(false) 으로 보낸다.
  // 🔎 검색어가 든 **클립**으로 이동 — 새 검색어면 지금 클립 이후 첫 일치, 같은 검색어의 ▲▼/Enter 면 이전·다음 일치(끝에서 돌아온다).
  //   화면 글자 강조·개수는 find-in-page 가 그대로 맡고, 클립 커서·스크롤만 여기서 옮긴다(findHitRef = 개수 표시의 근거).
  const findHitRef = useRef({ total: 0, idx: -1 });
  const findElectronRef = useRef(false);
  function gotoFindClip(text, fresh, forward) {
    const hr = findHitRef.current; hr.total = 0;
    const sn = (cursor && cursor.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum);
    const PL = sn != null ? linesMap.get(sn) : null; if (!PL || !PL.list.length || !text) return;
    const q = text.toLowerCase();
    const hits = PL.list.filter((x) => { const s = capSentence(sn, x.groupNum, x.sentIdx); return s && String(s.text || '').slice(x.from, x.to).toLowerCase().includes(q); });
    hr.hits = hits; hr.total = hits.length; if (!hits.length) { hr.idx = -1; paintFind(''); return; }
    let i;
    if (fresh || hr.idx < 0) { const cn = cursor && cursor.n != null ? cursor.n : 0; i = hits.findIndex((x) => x.n >= cn); if (i < 0) i = 0; }
    else i = (hr.idx + (forward ? 1 : -1) + hits.length) % hits.length;
    hr.idx = i;
    const l = hits[i];
    userCursor({ shortsNum: sn, n: l.n });
    setCapSel({ shortsNum: sn, mode: 'lines', items: [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: l.n });
    setFindRes({ active: i + 1, total: hits.length });
    setTimeout(() => { const e = [...document.querySelectorAll('.sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); paintFind(text, l.n); }, 0);
  }
  // 🔎 작업 화면(② 클립 목록)에서는 find-in-page 를 쓰지 않고 **목록의 글자만** 칠한다(CSS Custom Highlight) — ① 미리보기 화면 자막에는 표시가 안 생기고,
  //   검색창 글자를 지울 때 find-in-page 가 포커스를 가져가던 일도 없다. 현재 클립의 일치는 주황, 나머지는 노랑.
  function paintFind(text, curN) {
    try {
      if (!window.CSS || !CSS.highlights || typeof Highlight === 'undefined') return;
      CSS.highlights.delete('pm-find'); CSS.highlights.delete('pm-find-cur');
      const q = String(text || '').toLowerCase(); if (!q) return;
      const all = [], cur = [];
      document.querySelectorAll('main.pane2 .sent').forEach((el) => {
        const isCur = String(curN) === el.getAttribute('data-ln');
        el.querySelectorAll('.clip-cap, .clip-chips').forEach((root) => {
          const nodes = []; let full = '';
          const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let nd = w.nextNode(); nd; nd = w.nextNode()) { nodes.push({ nd, at: full.length }); full += nd.nodeValue; }
          const low = full.toLowerCase();
          const locate = (pos) => { for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].at <= pos) return { nd: nodes[i].nd, off: pos - nodes[i].at }; return null; };
          for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) {
            const a = locate(i), b = locate(i + q.length - 1); if (!a || !b) continue;
            const r = document.createRange(); r.setStart(a.nd, a.off); r.setEnd(b.nd, b.off + 1);
            (isCur ? cur : all).push(r);
          }
        });
      });
      if (all.length) CSS.highlights.set('pm-find', new Highlight(...all));
      if (cur.length) CSS.highlights.set('pm-find-cur', new Highlight(...cur));
    } catch (_) {}
  }
  // ☑ 검색된 클립을 한꺼번에 선택(음성 다시 만들기·삭제·서식 등 클립 도구가 그대로 먹는다)
  // 🔑 검색 중에 입력칸이 **사람이 떠난 게 아닌데** 포커스를 잃으면(find-in-page 시작·정지·결과 처리가 가져간다) 곧바로 되돌린다 —
  //   글을 지우고 다시 쓰려는데 마우스로 칸을 또 눌러야 하던 문제. 사람이 떠난 것(마우스 누름·Tab·Esc)이나 창 자체가 비활성이면 건드리지 않는다.
  const findUserLeftRef = useRef(0);
  useEffect(() => {
    const mark = () => { findUserLeftRef.current = Date.now(); };
    const key = (e) => { if (e.key === 'Tab' || e.key === 'Escape') mark(); };
    window.addEventListener('mousedown', mark, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', mark, true); window.removeEventListener('keydown', key, true); };
  }, []);
  function keepFindFocus(ev) {
    const el = ev.currentTarget;
    if (Date.now() - findUserLeftRef.current < 600) return;   // 사람이 다른 곳을 누르고 떠난 것
    setTimeout(() => { try { if (document.hasFocus() && document.activeElement !== el && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true }); } catch (_) {} }, 0);
  }
  function selectFindHits() {
    const hr = findHitRef.current; const sn = (cursor && cursor.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum);
    if (!hr.hits || !hr.hits.length || sn == null) return;
    const items = hr.hits.map((x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to }));
    setCapSel({ shortsNum: sn, mode: 'lines', items, anchorN: items[0].n }); setChkSel(true);   // 검색 「☑ 모두」 = 체크 — 막대를 켠다
    setStatus(`🔎 검색된 클립 ${items.length}개를 모두 골랐습니다 — 클립 도구 막대(🎤 목소리 수정 → 다시 만들기 · 🗑 삭제 등)를 쓰세요 (Esc 해제)`);
  }
  function runFind(text, move, forward) {
    findTextRef.current = text;              // state 로 두면 타이핑마다 전 화면 재렌더 → 입력이 멈춘다
    if (findTimerRef.current) { clearTimeout(findTimerRef.current); findTimerRef.current = null; }
    if (!text) {
      const el = document.getElementById('find-input'); const had = !!el && document.activeElement === el;
      paintFind(''); findHitRef.current = { total: 0, idx: -1 };
      if (findElectronRef.current || !wsOn) { findElectronRef.current = false; Promise.resolve(api.findStop()).then(() => { if (had && document.hasFocus()) document.getElementById('find-input')?.focus({ preventScroll: true }); }); }
      findSessionRef.current = ''; setFindRes({ active: 0, total: 0 });
      // 🔑 전부 지웠을 때 포커스를 잃어 마우스로 다시 눌러야 하던 문제 — 검색 정지가 입력칸 포커스를 가져간다
      if (had) { el.focus({ preventScroll: true }); setTimeout(() => { if (document.activeElement !== el) el.focus({ preventScroll: true }); }, 40); }
      return;
    }
    const fire = () => {
      if (findComposingRef.current) { findTimerRef.current = setTimeout(fire, 120); return; }   // 한글 조합 중에는 검색·포커스 이동을 미룬다(조합이 끊긴다)
      { const el = document.getElementById('find-input'); findTypingRef.current = !!el && document.activeElement === el; }   // 타이핑 중이면 결과 뒤 포커스를 돌려준다
      const fresh = findSessionRef.current !== text;   // 세션이 잡고 있는 문자열과 다르면 새로 시작해야 한다
      findSessionRef.current = text;
      // 작업 화면 = 클립 목록 안에서 찾고 목록 글자만 칠한다. 클립에 없는 말(헤더 단추 등)만 예전처럼 find-in-page
      if (wsOn) gotoFindClip(text, fresh, forward !== false);
      const clipHits = wsOn ? findHitRef.current.total : 0;
      if (!clipHits) { findElectronRef.current = true; api.findInPage({ text, findNext: fresh, forward: forward !== false }); }
      else if (findElectronRef.current) {
        findElectronRef.current = false; api.findStop();
        const el = document.getElementById('find-input'); if (el && findTypingRef.current) setTimeout(() => el.focus({ preventScroll: true }), 40);
      }
    };
    if (move) fire(); else findTimerRef.current = setTimeout(fire, 280);
  }
  // 검색창은 상시 표시라 「닫기」가 없다 — Esc·✕ 는 **검색어를 지우고 강조를 푼다**.
  //   ⚠ 비제어 입력이라 DOM 값을 직접 비운다(state 로 두면 타이핑마다 전 화면이 재렌더된다).
  function clearFind() {
    if (findTimerRef.current) { clearTimeout(findTimerRef.current); findTimerRef.current = null; }
    findTextRef.current = ''; findSessionRef.current = '';
    const el = document.getElementById('find-input'); if (el) el.value = '';
    paintFind(''); findHitRef.current = { total: 0, idx: -1 };
    Promise.resolve(api.findStop()).then(() => document.getElementById('find-input')?.focus({ preventScroll: true })); setFindRes({ active: 0, total: 0 });
    el?.focus({ preventScroll: true });
  }
  // 보이스디자인 파형 그리기 — 봉우리/선택구간이 바뀔 때마다 다시 그린다.
  useEffect(() => {
    const c = vdCanvasRef.current;
    if (!c || (!vdOpen && !vdInTab)) return;
    const W = c.width = c.clientWidth * (window.devicePixelRatio || 1);
    const H = c.height = 110 * (window.devicePixelRatio || 1);
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#faf6ef'; g.fillRect(0, 0, W, H);
    const x = (sec) => (vdDur ? (sec / vdDur) * W : 0);
    // 선택 구간 강조 + 버리는 구간은 흐리게
    if (vdDur) {
      g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, 0, x(vdSel.s), H); g.fillRect(x(vdSel.e), 0, W - x(vdSel.e), H);
      g.fillStyle = 'rgba(193,138,66,0.13)'; g.fillRect(x(vdSel.s), 0, x(vdSel.e) - x(vdSel.s), H);
    }
    if (vdPeaks && vdPeaks.length) {
      const mid = H / 2;
      for (let i = 0; i < vdPeaks.length; i++) {
        const px = (i / vdPeaks.length) * W, sec = vdDur * (i / vdPeaks.length);
        g.fillStyle = (sec >= vdSel.s && sec <= vdSel.e) ? '#8a6a3a' : '#c9c2b6';   // 선택 밖은 회색
        const y1 = mid - vdPeaks[i].max * mid * 0.92, y2 = mid - vdPeaks[i].min * mid * 0.92;
        g.fillRect(px, y1, Math.max(1, W / vdPeaks.length), Math.max(1, y2 - y1));
      }
    } else {
      g.fillStyle = '#b9b2a6'; g.font = `${12 * (window.devicePixelRatio || 1)}px sans-serif`;
      g.fillText('파형 준비 중…', 10, H / 2);
    }
    // 손잡이
    if (vdDur) for (const [sec, col] of [[vdSel.s, '#c18a42'], [vdSel.e, '#c0392b']]) {
      g.fillStyle = col; g.fillRect(Math.max(0, Math.min(W - 2, x(sec) - 1)), 0, 3, H);
    }
  }, [vdPeaks, vdSel, vdDur, vdOpen, vdInTab]);
  // 렌더러에서 난 예외·거부를 로그창에 남긴다 — 예전엔 조용히 죽어 "아무것도 안 된다"만 남았다.
  useEffect(() => {
    window.__logline = logline;
    const onErr = (e) => {
      const m = (e && e.message) || (e && e.reason && e.reason.message) || String((e && e.reason) || '');
      if (m) logline('🐞 화면 오류: ' + m);
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onErr);
    return () => { window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); };
    /* eslint-disable-next-line */
  }, []);
  // 참조음성 목록이 **서버(☁) 기준**으로 바뀌었으므로, 옛 로컬 경로로 저장된 채널 값을 같은 이름의 ☁ 항목으로 맞춘다.
  //   같은 목소리를 가리키는 값 정규화일 뿐이고, 실제 반영은 사용자가 「저장」을 눌러야 된다.
  useEffect(() => {
    if (!ch || !chRefList.length) return;
    const cur = String(ch.voiceCloneRefAudio || '');
    if (!cur || cur.startsWith('srv:')) return;
    const base = (cur.split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '');
    const hit = chRefList.find((r) => r.path === `srv:${base}`);
    if (hit) setCh((c) => ({ ...c, voiceCloneRefAudio: hit.path }));
    /* eslint-disable-next-line */
  }, [chRefList, ch && ch.voiceCloneRefAudio]);
  // ComfyUI 설정을 마운트 시 로드 — 헤더 드롭다운이 등록된 워크플로(z-image·Krea2 등) 목록을 알도록.
  useEffect(() => {
    api.getComfyImageConfig().then((c) => {
      if (!c) return;
      if ((!c.workflows || !c.workflows.length) && c.workflowPath) c.workflows = [{ name: (c.workflowPath.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, ''), path: c.workflowPath }];
      setComfyCfg(c);
    }).catch(() => {});
    api.getComfyVideoConfig().then((c) => {
      if (!c) return;
      if ((!c.workflows || !c.workflows.length) && c.workflowPath) c.workflows = [{ name: (c.workflowPath.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, ''), path: c.workflowPath }];
      setCvidCfg(c);
    }).catch(() => {});
  }, []);
  // ── 통합 설정 팝업 — API 키 · 서버 · 채널 연결 · 폴더 · 계정을 한 곳에서(탭). ──
  // ⚙ 설정의 로컬/클라우드 램프 — { local:{ing|ok|error}, cloud:{…} }. 실측 결과만 담는다(설정은 안 바뀜).
  const [comfyProbe, setComfyProbe] = useState({});
  const [cvidProbe, setCvidProbe] = useState({});
  //   over = { baseUrl, apiKey } — 화면에서 방금 고친(아직 저장 전일 수 있는) 값. 없으면 저장된 설정으로 실측.
  async function probeComfyTarget(kind, side, over) {
    const set = kind === "video" ? setCvidProbe : setComfyProbe;
    set((p) => ({ ...p, [side]: { ing: true } }));
    const args = { side, ...(over || {}) };
    try {
      const r = kind === "video" ? await api.testComfyVideo(args) : await api.testComfyImage(args);
      set((p) => ({ ...p, [side]: r || { ok: false, error: "응답 없음" } }));
    } catch (e) { set((p) => ({ ...p, [side]: { ok: false, error: e.message } })); }
  }
  // 탭을 열 때 두 쪽을 함께 찔러 본다 — "로컬이 꺼져 있다"를 만들기 전에 알 수 있게.
  function probeBoth(kind) { probeComfyTarget(kind, "local"); probeComfyTarget(kind, "cloud"); }
  // 지금 고른 엔진에 맞는 설정 탭 — 옛 「② 이미지」 줄 ⚙ 가 쓰던 판정을 그대로 가져왔다(그 버튼은 제거).
  function settingsTabForEngine() {
    return 'keys';   // 🧩 AI 이미지·영상·나노바나나 모두 🔑 API 키 탭(ComfyUI·브라우저 탭은 v0.9.92 에 뺐다)
  }
  async function openSettings(tab) {
    // 옛 탭 이름으로 부르는 곳이 많아 여기서 한 번에 새 탭으로 옮긴다 — 🎛 ComfyUI·🌐 브라우저 탭은 v0.9.92 에 뺐다(로이 2026-10-21)
    //   음성 서버 주소·영상 업스케일은 판매자 전용 「🖧 서버」 탭으로 옮겼다 · 회원은 🔑 API 키로
    const tabId = SETTINGS_TAB_ALIAS(tab, owner);
    setSettingsTab(tabId);
    try { setUpCfg(await api.getUpscaleConfig()); } catch (_) {}
    setSettingsMsg(''); // 지난 연결테스트 결과가 남아 오해하지 않게 초기화
    try {
      const ci = (await api.getComfyImageConfig()) || {};
      if ((!ci.workflows || !ci.workflows.length) && ci.workflowPath) ci.workflows = [{ name: (ci.workflowPath.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, ''), path: ci.workflowPath }];
      setComfyCfg(ci);
    } catch (_) {}
    try {
      const cv = (await api.getComfyVideoConfig()) || {};
      if ((!cv.workflows || !cv.workflows.length) && cv.workflowPath) cv.workflows = [{ name: (cv.workflowPath.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, ''), path: cv.workflowPath }];
      setCvidCfg(cv);
    } catch (_) {}
    try { setGiCfg(await api.getGeminiImageConfig()); } catch (_) {}
    try { setGiKey(await api.getGeminiKey() || ''); } catch (_) {}
    try { const c = await api.getTtsServers(); if (c && !c.error) setTtsSrv({ omnivoice: { baseUrl: (c.omnivoice && c.omnivoice.baseUrl) || '' } }); } catch (_) {}
    try { const q = await api.getQwenDesignConfig(); setVdSrv((q && q.baseUrl) || ''); } catch (_) {}
    // ⚙ 를 열면 로컬·클라우드 양쪽을 바로 찔러 본다 — "로컬이 꺼져 있는데 로컬로 보내고 있었다"를 미리 안다.
    setSettingsOpen(true);
  }
  async function openComfy() { return openSettings('comfy'); }
  async function saveComfyCfg(patch) {
    try { const c = await api.setComfyImageConfig(patch); setComfyCfg(c); } catch (e) { logline('ComfyUI 설정 저장 오류: ' + e.message); }
  }
  async function pickComfyWf() {
    try {
      const r = await api.pickComfyWorkflow();
      if (!r || !r.path) return;
      const guess = (r.path.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, '');
      const name = ((await askName('이 워크플로 이름 (예: z-image, Krea2)', guess)) || guess).trim();
      const list = Array.isArray(comfyCfg.workflows) ? comfyCfg.workflows.slice() : [];
      const i = list.findIndex((w) => w.path === r.path);
      if (i >= 0) list[i] = { name, path: r.path }; else list.push({ name, path: r.path });
      await saveComfyCfg({ workflows: list, workflowPath: r.path });
    } catch (e) { logline('워크플로 추가 오류: ' + e.message); }
  }
  async function removeComfyWf(p) { return removeWf(p, comfyCfg, saveComfyCfg); }
  // 워크플로 목록에서 제거 — 지운 게 활성이었으면 남은 것 중 첫 번째로 활성 이동(빈 활성 방지)
  async function removeWf(p, cur, saveCfg) {
    const list = ((cur && cur.workflows) || []).filter((w) => w.path !== p);
    const patch = { workflows: list };
    if ((cur && cur.workflowPath) === p) patch.workflowPath = list[0] ? list[0].path : '';
    await saveCfg(patch);
  }
  // ── ComfyUI 비디오(i2v LTX) ──
  async function openCvid() { return openSettings('comfy'); }
  async function saveCvidCfg(patch) {
    try { const c = await api.setComfyVideoConfig(patch); setCvidCfg(c); } catch (e) { logline('ComfyUI 비디오 설정 저장 오류: ' + e.message); }
  }
  async function pickCvidWf() {
    try {
      const r = await api.pickComfyVideoWorkflow();
      if (!r || !r.path) return;
      const guess = (r.path.split(/[\\/]/).pop() || '워크플로').replace(/\.json$/i, '');
      const name = ((await askName('이 i2v 워크플로 이름 (예: LTX2.5)', guess)) || guess).trim();
      const list = Array.isArray(cvidCfg.workflows) ? cvidCfg.workflows.slice() : [];
      const i = list.findIndex((w) => w.path === r.path);
      if (i >= 0) list[i] = { name, path: r.path }; else list.push({ name, path: r.path });
      await saveCvidCfg({ workflows: list, workflowPath: r.path });
    } catch (e) { logline('i2v 워크플로 추가 오류: ' + e.message); }
  }
  async function removeCvidWf(p) { return removeWf(p, cvidCfg, saveCvidCfg); }
  // 헤더 이미지 드롭다운 — ComfyUI 항목은 **모델(워크플로)까지** 고른다.
  //   고르면 그 모드의 주소 + 워크플로를 설정에 저장하고, 엔진 값엔 워크플로 경로만 담는다.
  async function onPickImgEngine(val) { return pickComfy(val, setImgEngine, comfyCfg, saveComfyCfg, 'img'); }
  // 이미지·비디오 공통 처리 (동작이 같아 한 함수로 — 예전엔 두 벌 복사돼 있었다)
  async function pickComfy(val, setEngine, cur, saveCfg, tab) {
    const c = parseComfyVal(val);
    if (!c) { setEngine(val); return; }
    const cloud = (c.cloud == null) ? !!(cur && cur.cloud) : c.cloud;   // 레거시 값이면 현재 모드 유지
    setEngine(c.path ? `comfy::${c.path}` : 'comfy');
    const patch = { cloud, baseUrl: cloud ? ((cur && cur.cloudBaseUrl) || DEF_CLOUD_URL) : ((cur && cur.localBaseUrl) || DEF_LOCAL_URL) };
    if (c.path) patch.workflowPath = c.path;
    await saveCfg(patch);
    if (!c.path) openSettings(tab);                                     // 워크플로가 하나도 없을 때만 설정 안내
  }
  // 비디오 드롭다운 — ComfyUI 항목은 로컬/클라우드 × 모델(LTX2.5·LTX2.3)을 직접 고른다.
  // 🎬 열린 대본의 R2V 꼴 장면 수 — 엔진이 MiniMax 가 아니면 ③ 비디오 드롭다운에 노란 테두리 · 고를 때 안내(main 도 만들기 시작 때 로그 ⚠)
  const r2vN = ((dto && dto.projects) || []).reduce((a, pj) => a + ((pj.cuts || []).filter((c) => R2V_HEAD_RE.test(c.videoPrompt || '')).length), 0);
  const r2vBad = r2vN > 0 && !isMmVideoVal(comfySelectValue(videoEngine, cvidCfg));
  async function onPickVideoEngine(val) {
    if (r2vN > 0 && !isMmVideoVal(val)) setStatus(`⚠ 이 대본에 R2V 꼴 🎬 장면이 ${r2vN}개 있습니다 — 이 비디오 도구는 인물 시트를 받지 않아 🎬 글만 넣습니다`);
    return pickComfy(val, setVideoEngine, cvidCfg, saveCvidCfg, 'vid');
  }
  // 헤더 생성설정 변경 → 현재 활성 큐 항목에 저장(디바운스). 대본별 개별 설정 보존.
  useEffect(() => {
    const aid = queue && queue[mode] ? queue[mode].activeId : null;
    if (!aid) return;
    if (modeSwitchingRef.current) return;   // 모드 전환 중(채널·기본값이 바뀌는 중)엔 저장하지 않는다 — 전환이 끝나 값이 제자리를 찾으면 다시 돈다
    const t = setTimeout(() => { api.setQueueSettings(currentSettings(), true, mode === 'book' ? 'book' : 'longform').catch(() => {}); }, 300); // keepChannel: 채널은 열 때 값 유지(다음 대본용 채널 선택이 이 항목을 오염시키지 않게)
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetName, styleId, ttsSpeed, imgEngine, videoEngine, vidFrom, vidTo, vidSel, flowVideoModel, flowCount, aiNotice]);

  async function copyLog() {
    try { await navigator.clipboard.writeText(logText || ''); setStatus('로그 복사됨'); }
    catch (e) { logline('복사 실패: ' + e.message); }
  }

  // 롱폼 분할바 — 카드 헤더(TTS 버튼 앞)로 이동. App 상태(splitOpts/changeSplit)를 쓰므로 여기서 만들어 Cards 로 전달.
  const splitBar = isLf ? (
    <span className="splitbar" title="값 변경 시 자동 재분할 (TTS/이미지 초기화됨)">
      <span className="lab">✂ 분할</span>
      <select title="분할 방식 — H3 섹션 / H2 섹션(그 아래 H3 모두 묶음) / 문장 단위" value={splitOpts.mode} onChange={(e) => changeSplit('mode', e.target.value)}><option value="h3">H3</option><option value="h2">H2</option><option value="sentence">문장</option></select>
      {splitOpts.mode === 'sentence' && (<>
        도입부 <input type="number" value={splitOpts.intro} onChange={(e) => changeSplit('intro', e.target.value)} />
        본론 <input type="number" value={splitOpts.main} onChange={(e) => changeSplit('main', e.target.value)} />
      </>)}
      짧은 <input type="number" value={splitOpts.short} onChange={(e) => changeSplit('short', e.target.value)} />
      긴 <input type="number" value={splitOpts.long} onChange={(e) => changeSplit('long', e.target.value)} />
      {splitOpts.mode === 'sentence' && <button className="ghost introvid" disabled={!loaded} title="도입부 문장만 TTS 후 영상 한 개 길이(⚙ 설정의 비디오 최대 길이 · 기본 8초) 기준으로 도입부 그룹 재배치 — 그래도 남는 차이는 .vrew 를 만들 때 느리게·반복으로 채웁니다" onClick={runIntroVideo}>🎬 도입부 TTS+재배치</button>}
      {/* 📥 통합대본('> 📥 자산출처:' 메타)일 때만 — 각 부의 기존 음성·이미지·비디오를 이어받는다(재생성 0). */}
      {mergeSources > 0 && <button className="ghost" disabled={!loaded} title={`자산출처 ${mergeSources}개에서 기존 TTS·이미지·비디오를 이 작업폴더로 복사해 연결합니다 (대본 열 때 자동 실행 — 이 버튼은 재실행용)`} onClick={runMergePrefill}>📥 이어받기</button>}
    </span>
  ) : null;

  // 🎞 가운데 「그룹」 칸(v0.7.30 · Vrew 의 씬 칸 — 로이) — 그룹마다 번호·첫 문장·클립 수·시작 시각 · 누르면 그 그룹의 첫 클립으로(재생 중이면 멈춤) · 지금 커서의 그룹을 표시
  const groupCol = (() => {
    if (!wsOn || !dto || !dto.projects || !dto.projects.length) return null;
    if ((aiEdit && aiPanel === 'fmt') || (!aiEdit && capSel && capPanel)) return null;   // ③ 칸이 열리면 1366px 창에 다 들어가도록 이 칸은 접는다
    const pr = dto.projects.find((p) => cursor && p.shortsNum === cursor.shortsNum) || dto.projects[0];
    const PL = linesMap.get(pr.shortsNum); if (!PL) return null;
    const curL = cursor && cursor.shortsNum === pr.shortsNum ? PL.list.find((x) => x.n === cursor.n) : null;
    let acc = 0; const rows = [];
    // 🎬 썸네일은 ① 칸·② 클립 칸과 같은 기준 — 영상이 있으면 영상의 한 장면(v0.9.22 · 로이 — 그룹 칸만 그림을 보여 어긋났다)
    for (const c of pr.cuts) {
      const sents = c.sentences || []; const t0 = acc; for (const se of sents) acc += se.dur > 0 ? se.dur : 2.5;
      const lines = PL.list.filter((x) => x.groupNum === c.num);
      rows.push({ num: c.num, text: String((sents[0] && sents[0].text) || '').trim(), n: lines.length, lines, first: lines[0] || null, t0, dur: acc - t0, intro: !!c.isIntro, title: c.phase || '', vid: !!c.videoPath, vidFile: c.videoPath || null, vidVer: c.videoVersion, img: c.imagePath ? media(c.imagePath, c.imageVersion) : null });
    }
    const go = (r) => {
      if (!r.first) return;
      if (playingRef.current) stopPlayer();
      const l = r.first; const info = { n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to };
      setCursor({ shortsNum: pr.shortsNum, n: l.n });
      setCapSel({ shortsNum: pr.shortsNum, mode: 'lines', items: [info], anchorN: l.n }); setChkSel(false);
      clipFocusRef.current = true;   // 그룹을 눌렀으니 Home/End 는 이 그룹 안
      setTimeout(() => { const e = [...document.querySelectorAll('main.pane2 .sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 0);
    };
    groupNavRef.current = { step: (d) => {
      const live = rows.filter((r) => r.first); if (!live.length) return;
      const ci = curL ? live.findIndex((r) => r.num === curL.groupNum) : -1;
      const r = live[ci < 0 ? (d > 0 ? 0 : live.length - 1) : Math.max(0, Math.min(live.length - 1, ci + d))];
      go(r);
      setTimeout(() => { const b = document.querySelector('[data-testid="group-item"][data-g="' + r.num + '"]'); if (b && b.focus) b.focus({ preventScroll: true }); }, 0);   // 초점을 새 그룹으로 — 계속 눌러 이어 간다
    } };
    const selNs = new Set(clipSelOk() && chkSel && capSel.shortsNum === pr.shortsNum ? capSel.items.map((x) => x.n) : []);   // 체크 표시는 체크로 고른 것만
    const isOn = (r) => r.lines.length > 0 && r.lines.every((l) => selNs.has(l.n));
    const sel = rows.filter(isOn).map((x) => x.num);
    const setGroups = (rs, on) => {
      const drop = new Set(rs.flatMap((r) => r.lines.map((l) => l.n)));
      const keep = (clipSelOk() && chkSel && capSel.shortsNum === pr.shortsNum ? capSel.items : []).filter((x) => !drop.has(x.n));
      const add = on ? rs.flatMap((r) => r.lines.map((l) => ({ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }))) : [];
      const items = [...keep, ...add].sort((a, b) => a.n - b.n);
      setCapSel(items.length ? { shortsNum: pr.shortsNum, mode: 'lines', items, anchorN: items[0].n } : null);
      setChkSel(items.length > 0);   // 그룹 칸 체크도 체크박스 — 막대를 켠다
    };
    const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    return (
      <aside className="pane-groups" data-testid="group-col" title="그룹 — 누르면 그 그룹의 첫 클립으로">
        <div className="pg-head sticky" data-testid="group-head">그룹 ({rows.length})<span className="pg-introcnt" data-testid="group-intro-cnt" title="도입부 = 영상(비디오)이 들어가는 그룹 — ② 클립 칸에서 노랑으로 보이는 그룹">🎬 도입부 {rows.filter((r) => r.intro).length}개</span></div>
        <div className="pg-tools">
          <button type="button" className="pg-act del" data-testid="group-del" disabled={!sel.length} title="체크한 그룹의 클립을 모두 지웁니다(Ctrl+Z 되돌리기)" onClick={() => grpDelete(pr.shortsNum, sel)}><span className="pg-ic">🗑</span><span className="pg-tx">삭제</span></button>
          <button type="button" className="pg-act" data-testid="group-add" disabled={!curL} title="지금(누른) 그룹 바로 아래에 새 그룹을 만듭니다 — 문장 하나짜리 · 그림·프롬프트·음성은 비어 있고 문장은 바로 고칩니다(Ctrl+Z 되돌리기)" onClick={() => { if (curL) addGroupBelow(pr.shortsNum, curL.groupNum); }}><span className="pg-ic">➕</span><span className="pg-tx">그룹추가</span></button>
          <button type="button" className="pg-act" data-testid="group-merge" disabled={!sel.length} title="체크한 그룹을 앞 그룹에 합칩니다 — 이어진 여러 그룹은 맨 앞 그룹 하나로 · 하나만 체크하면 바로 앞 그룹에" onClick={() => grpMerge(pr.shortsNum, sel)}><span className="pg-ic">⤒</span><span className="pg-tx">합치기</span></button>
        </div>
        <label className="pg-all"><input type="checkbox" data-testid="group-all" checked={rows.length > 0 && sel.length === rows.length} onChange={(e) => setGroups(rows, e.target.checked)} /> 전체 선택</label>
        {rows.map((r) => (
          <div key={r.num} className={'pg-row' + (r.intro ? ' intro' : '')}>
            <span className="pg-lead"><span className="pg-no">{r.num}</span><input type="checkbox" data-testid="group-chk" data-g={r.num} checked={isOn(r)} onChange={(e) => setGroups([r], e.target.checked)} /></span>
            <button type="button" className={'pg-item' + (curL && curL.groupNum === r.num ? ' cur' : '') + (workGrp === r.num ? ' work-now' : '')} data-testid="group-item" data-g={r.num} onClick={() => go(r)} onDoubleClick={() => renameGroup(pr.shortsNum, r.num)} title="누르면 그 그룹으로 · 더블클릭 = 그룹 이름 바꾸기">
              <span className={'pg-title' + (r.title ? '' : ' none')}>{r.title || '제목 없는 그룹'}</span>
              <span className="pg-thumb">{r.vidFile ? <FrameImg file={r.vidFile} version={r.vidVer} t={0.5} fit="contain" /> : r.img ? <img src={r.img} alt="" draggable={false} /> : <em>{r.vid ? '🎬 영상만 있음' : '그림 없음'}</em>}<b>{r.text}</b></span>
              <span className="pg-meta">{mmss(r.t0)} + {Math.round(r.dur)}초 · 클립 {r.n}</span>
            </button>
          </div>
        ))}
      </aside>
    );
  })();
  // 🎯 그룹 칸 — 지금 위치(파란 그룹)가 바뀌면 그 그룹이 칸의 **가운데**에 오게 스크롤(재생 중 따라가기 · 검색·클립 이동 포함)
  const pgCurGroup = (() => {
    if (!wsOn || !cursor) return null;
    const PL = linesMap.get(cursor.shortsNum); if (!PL) return null;
    const l = PL.list[cursor.n - 1] && PL.list[cursor.n - 1].n === cursor.n ? PL.list[cursor.n - 1] : PL.list.find((x) => x.n === cursor.n);
    return l ? l.groupNum : null;
  })();
  useEffect(() => {
    if (pgCurGroup == null || !groupCol) return;
    if (followRef.current.workG != null && Date.now() - followRef.current.lastMove < 1500) return;   // 📍 제작 따라가기가 그룹 칸을 ② 작업 그룹에 두는 중
    const pane = document.querySelector('.pane-groups'); const el = pane && pane.querySelector('.pg-item.cur'); if (!pane || !el) return;
    const head = pane.querySelector('.pg-head.sticky'); const hh = head ? head.getBoundingClientRect().height : 0;
    const pr = pane.getBoundingClientRect(), er = el.getBoundingClientRect();
    const target = pane.scrollTop + (er.top - pr.top) - ((pane.clientHeight + hh) / 2 - er.height / 2);
    pane.scrollTop = Math.max(0, target);
  }, [pgCurGroup, !!groupCol]);
  const curGroupNum = (() => { if (!cursor) return null; const PL = linesMap.get(cursor.shortsNum); const l = PL && PL.list.find((x) => x.n === cursor.n); return l ? l.groupNum : null; })();
  useEffect(() => {   // 지금 그룹이 칸 안에 보이게(재생·이동을 따라간다)
    if (!wsOn || curGroupNum == null) return;
    if (followRef.current.workG != null && Date.now() - followRef.current.lastMove < 1500) return;
    const e =document.querySelector('[data-testid="group-item"][data-g="' + curGroupNum + '"]'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'nearest' });
  }, [wsOn, curGroupNum]);
  /** 🏷 AI 고지를 화면의 9칸(상·중·하 × 좌·중·우)에 놓는다 — ① 칸에 그려진 고지의 실제 크기를 재서 가장자리 여백(기본 자리와 같은 여백)을 지킨다 */
  function placeAi(h, v) {
    const st = document.getElementById('stage'); const el = document.querySelector('[data-testid="stage-ai"]');
    let w = 0.5, hh = 0.09;
    if (st && el) { const sr = st.getBoundingClientRect(), er = el.getBoundingClientRect(); if (sr.width > 0 && er.width > 0) { w = er.width / sr.width; hh = er.height / sr.height; } }
    const mx = (0.02 * 1920 + 23.6) / 1920, my = (0.047 * 1080 + 12.2) / 1080;   // 기본 자리(왼쪽 위)의 화면 여백
    const fx = h === 'l' ? mx : h === 'r' ? 1 - mx - w : (1 - w) / 2;
    const fy = v === 't' ? my : v === 'b' ? 1 - my - hh : (1 - hh) / 2;
    const cl = (n) => Math.max(0, Math.min(0.98, n));
    const x = Math.round(cl(fx - 23.6 / 1920) * 10000) / 10000, y = Math.round(cl(fy - 12.2 / 1080) * 10000) / 10000;
    setAiPopSel({ h, v, x, y });
    saveAiCfg({ pos: { x, y } }, `🏷 AI 고지 자리 — ${{ t: '상단', m: '가운데', b: '하단' }[v]} ${{ l: '왼쪽', c: '중앙', r: '오른쪽' }[h]} (채널 「${presetName}」 모든 영상)`);
  }
  const aiPopEl = (wsOn && aiPop) ? (() => {
    const ap = CF.aiNoticePos(aiCfg); const pct = (n) => Math.round(n * 1000) / 10;
    const unit = aiCfg.unit === 'clip' ? 'clip' : 'time';
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    const selOn = aiPopSel && aiPopSel.x === ap.x && aiPopSel.y === ap.y ? aiPopSel : null;
    const setPosField = (k, v) => saveAiCfg({ pos: { x: ap.x, y: ap.y, [k]: Math.round(Math.max(0, Math.min(98, num(v, 0))) * 100) / 10000 } });
    const left = Math.max(8, Math.min(window.innerWidth - 660, aiPop.x - 320)), top = Math.max(8, Math.min(window.innerHeight - 330, aiPop.y + 10));
    const POS_V = { t: '상단', m: '가운데', b: '하단' }, POS_H = { l: '왼쪽', c: '중앙', r: '오른쪽' };
    return (
      <div className="ai-pop" data-testid="ai-pop" style={{ left, top }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="ai-pop-h"><b>🏷 AI 고지</b><span className="meta">채널 「{presetName}」 — 바꾸면 곧바로 ① 칸에 보이고 저장됩니다 · 실제 표시는 작업바의 「AI 고지」 토글</span><button type="button" className="ghost" data-testid="ai-pop-x" onClick={() => setAiPop(null)}>✕</button></div>
        <div className="ai-pop-r"><label><input type="checkbox" data-testid="aip-on" checked={!!aiCfg.enabled} onChange={(e) => saveAiCfg({ enabled: e.target.checked })} /> 사용</label>
          <span className="l">문구</span><input data-testid="aip-text" className="grow" placeholder="본 영상의 음성과 이미지는 AI 도구를 활용하여 제작되었습니다." value={aiCfg.text || ''} onChange={(e) => saveAiCfg({ text: e.target.value })} /></div>
        <div className="ai-pop-r"><span className="l">시간</span>
          <select data-testid="aip-unit" value={unit} onChange={(e) => saveAiCfg({ unit: e.target.value })}><option value="time">시간(초)</option><option value="clip">클립(자막 줄 번호)</option></select>
          {unit === 'time' ? (<>
            <input className="n" type="number" min="0" step="0.5" value={aiCfg.fromSec != null ? aiCfg.fromSec : 5} onChange={(e) => saveAiCfg({ fromSec: num(e.target.value, 0) })} /><span className="meta">초부터</span>
            <input className="n" type="number" min="0" step="0.5" value={aiCfg.toSec != null ? aiCfg.toSec : 10} onChange={(e) => saveAiCfg({ toSec: num(e.target.value, 0) })} /><span className="meta">초까지 (0 = 끝까지)</span>
          </>) : (<>
            <input className="n" type="number" min="1" step="1" value={aiCfg.fromClip != null ? aiCfg.fromClip : 1} onChange={(e) => saveAiCfg({ fromClip: Math.max(1, Math.floor(num(e.target.value, 1))) })} /><span className="meta">번 클립부터</span>
            <input className="n" type="number" min="0" step="1" value={aiCfg.toClip != null ? aiCfg.toClip : 3} onChange={(e) => saveAiCfg({ toClip: Math.max(0, Math.floor(num(e.target.value, 0))) })} /><span className="meta">번 클립까지 (0 = 끝까지)</span>
          </>)}</div>
        <div className="ai-pop-r"><span className="l">서식</span>
          <span className="meta">크기</span><input className="n" data-testid="aip-size" type="number" min="20" max="400" step="5" title="AI 고지 글자 크기 — 바꾸면 곧바로 ① 칸에 반영(기본 75)" value={CF.aiNoticeFmt(aiCfg).size} onChange={(e) => { const v = Math.round(num(e.target.value, 75)); if (v >= 20 && v <= 400) patchAiFmt({ size: v }); }} />
          <button type="button" className="ghost" data-testid="aip-fmt" onClick={() => { setAiEdit({ w: 0.6 }); setAiPanel('fmt'); }}>🎨 글꼴·크기·색…{aiCfg.fmt ? ' ✎' : ''}</button>
          <button type="button" className="ghost" data-testid="aip-range" title="이 대본만 — 문장 번호 범위(채널 시간보다 우선)" onClick={() => { const r = aiPop.range; const at = { x: aiPop.x, y: aiPop.y }; setAiPop(null); if (r) setAiRangeReq({ ...r, ...at }); }}>📍 이 대본 문장 범위…</button></div>
        <div className="ai-pop-r pos"><span className="l">자리</span>
          <div className="ai-grid" data-testid="aip-grid" title="화면 기준 9칸 — 누르면 곧바로 ① 칸에 반영">
            {['t', 'm', 'b'].map((v) => ['l', 'c', 'r'].map((h) => (
              <button type="button" key={v + h} data-testid={'aip-' + v + h} className={selOn && selOn.h === h && selOn.v === v ? 'on' : ''} title={POS_V[v] + ' ' + POS_H[h]} onClick={() => placeAi(h, v)}>
                <i style={{ justifySelf: { l: 'start', c: 'center', r: 'end' }[h], alignSelf: { t: 'start', m: 'center', b: 'end' }[v] }} /></button>)))}
          </div>
          <div className="ai-xy"><div><span className="meta">가로</span><input data-testid="aip-x" className="n" type="number" min="0" max="98" step="0.5" value={pct(ap.x)} onChange={(e) => setPosField('x', e.target.value)} /><span className="meta">%</span></div>
            <div><span className="meta">세로</span><input data-testid="aip-y" className="n" type="number" min="0" max="98" step="0.5" value={pct(ap.y)} onChange={(e) => setPosField('y', e.target.value)} /><span className="meta">%</span></div>
            <button type="button" className="ghost" data-testid="aip-reset" onClick={() => { setAiPopSel(null); saveAiCfg({ fmt: undefined, pos: undefined }, '🏷 AI 고지 모양·자리를 기본으로 되돌렸습니다'); }}>기본으로</button></div>
        </div>
      </div>
    );
  })() : null;
  // ⏱ ① 칸 아래 「지금 / 전체」 재생시간(v0.6.89 · 로이) — 문장 음성 길이 합(목록 시각·.vrew 와 같다) · 음성이 없는 문장은 2.5초로 어림
  const stageTime = (() => {
    if (!cursor || !dto || !dto.projects) return null;
    const ci = cursorInfo(); if (!ci) return null;
    let tot = 0, miss = 0, before = 0, ord = 0, myOrd = ci.l.sentIdx + 1;
    for (let i = 0; i < ci.l.ci; i++) myOrd += ((ci.pr.cuts[i] && ci.pr.cuts[i].sentences) || []).length;
    for (const cu of ci.pr.cuts) for (const se of (cu.sentences || [])) { ord++; if (!(se.dur > 0)) miss++; const d = sentSpan(se); if (ord < myOrd) before += d; tot += d; }   // ⏸ 막간 쉼 포함(출력과 같은 시각)
    return { cur: ci.l.start != null ? ci.l.start : before, tot, miss, dur: ci.l.dur > 0 ? ci.l.dur : 2.5, key: ci.l.n };
  })();
  // 🎚 재생 막대로 옮기기 — 그 시각이 든 자막 줄(시작 ≤ 시각 중 마지막)로 커서 · 재생 중이면 그 줄부터 다시 재생. 음성이 없는 문장은 2.5초 어림(시계와 같다)
  function seekToTime(sec) {
    const ci = cursorInfo(); if (!ci) return;
    const sn = ci.pr.shortsNum; const PL = linesMap.get(sn); if (!PL) return;
    const sStart = new Map(); let acc = 0;
    for (const cu of ci.pr.cuts) (cu.sentences || []).forEach((se, si) => { sStart.set(cu.num + ':' + si, acc); acc += sentSpan(se); });
    let pick = PL.list[0] || null;
    for (const l of PL.list) { const st = l.start != null ? l.start : (sStart.get(l.groupNum + ':' + l.sentIdx) || 0); if (st <= sec + 1e-6) pick = l; else break; }
    if (!pick) return;
    if (playerOpen) playFromCursor({ shortsNum: sn, n: pick.n }, true);
    else {
      userCursor({ shortsNum: sn, n: pick.n });
      // ② 목록도 그 클립으로(v0.6.92 · 로이 「진행바를 고르면 작업의 해당 클립으로」) — 고른 클립 표시 + 가운데로 스크롤(⌨ 옮기기와 같은 선택)
      setCapSel({ shortsNum: sn, mode: 'lines', items: [{ n: pick.n, groupNum: pick.groupNum, sentIdx: pick.sentIdx, from: pick.from, to: pick.to }], anchorN: pick.n });
    }
    setTimeout(() => { const e = document.querySelector('.sent[data-ln="' + pick.n + '"]'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 0);
  }
  // 🏷 ① 칸 AI 고지(v0.6.88 · 로이 「설정된 시간에 미리보기에서도」) — 지금 줄(커서 · 재생 중엔 재생이 옮기는 줄)이 고지 시각에 걸리면.
  //   규칙 = core/visual-look aiNoticeOn(aiNoticeTiming) — .vrew·MP4 가 쓰는 시각 규칙과 같은 함수 · 모양 = MP4 와 같은 자리·크기(왼쪽 위 · 75 · 흰 글자 검은 테두리 · 1.5초 나타나기)
  const stageAi = (() => {
    if (aiPop && isLf && cursor) return { text: String(aiCfg.text || '').trim() || VLook.AI_NOTICE_TEXT, key: 'ai-pop' };   // 🏷 팝업이 열려 있으면 시각·토글과 무관하게 보여 준다(고치는 모습을 바로 본다)
    if (!aiNotice || !isLf || !cursor) return null;
    const ci = cursorInfo(); if (!ci) return null;
    let ord = ci.l.sentIdx + 1; for (let i = 0; i < ci.l.ci; i++) ord += ((ci.pr.cuts[i] && ci.pr.cuts[i].sentences) || []).length;
    const start = ci.l.start != null ? ci.l.start : (ord - 1) * 2.5;   // 음성이 없으면 문장당 2.5초로 어림(목록 시각과 같은 어림)
    const on = VLook.aiNoticeOn(VLook.aiNoticeTiming(aiCfg), ci.pr.aiNoticeRange, { n: ci.l.n, ord, start, dur: ci.l.dur || 2.5 });
    return on ? { text: String(aiCfg.text || '').trim() || VLook.AI_NOTICE_TEXT, key: 'ai-' + (ci.pr.aiNoticeRange ? JSON.stringify(ci.pr.aiNoticeRange) : JSON.stringify(aiCfg)) } : null;
  })();
  // 📇 지금 문장에서 보이는 정보 카드(문장 범위 s0~s1 — 그룹 순서 번호 = ② 목록의 순번)
  const stageInfo = (() => {
    if (!infoPv || !isLf || !cursor) return null;
    const ci = cursorInfo(); if (!ci) return null;
    let ord = ci.l.sentIdx; for (let i = 0; i < ci.l.ci; i++) ord += ((ci.pr.cuts[i] && ci.pr.cuts[i].sentences) || []).length;
    const act = infoPv.panels.filter((q) => q.s0 <= ord && ord <= q.s1)
      // ⏱ 시간 창이 있는 조각(📊 강조할 줄 · v0.9.106)은 그 문장에서만 — onS 는 main 이 렌더와 같은 계산으로 준 문장 범위
      .map((q) => (q.prims && q.prims.some((x) => x.onS) ? { ...q, prims: q.prims.filter((x) => !x.onS || (x.onS[0] <= ord && ord <= x.onS[1])) } : q));
    return act.length ? act : null;
  })();
  // 📜 지금 문장에서 보이는 화면 카드(문장 범위 s0~s1 · 정보 카드와 같은 순번)
  const stageCards = (() => {
    if (!cardPv || !isLf || !cursor) return null;
    const ci = cursorInfo(); if (!ci) return null;
    let ord = ci.l.sentIdx; for (let i = 0; i < ci.l.ci; i++) ord += ((ci.pr.cuts[i] && ci.pr.cuts[i].sentences) || []).length;
    const act = cardPv.filter((q) => !q.clip && q.s0 <= ord && ord <= q.s1);   // 🖼 전용 클립이 된 해설 카드는 그 그룹의 그림이 카드 — 따로 그리지 않는다
    return act.length ? act : null;
  })();
  stageInfoRef.current = stageInfo;   // 📇 오른쪽 클릭 복사 메뉴가 「지금 보이는 판」을 집는다
  // 🎞 스테이지(① 칸 · 카드 보기에선 덮는 창) — 하나만 그린다(ref 가 같아야 재생 코드가 그대로 돈다)
  const stageEl = (<>
    <div id="stage" className={'lf' + (sentEdit && sentEdit.where === 'stage' ? ' capediting' : '')} data-testid="stage" onMouseDown={onStageDown} onContextMenu={onStageCtx}>
      <div id="stageVisual" ref={stageVisualRef} />
      {stageAi && !aiEdit && (() => {
        const k = (stageBoxW() || 540) / 1920, fa = CF.aiNoticeFmt(aiCfg), pa = aiDrag || CF.aiNoticePos(aiCfg);
        const css = fmtCss(fa, k, true);
        return <div key={stageAi.key} className={'stage-ai' + (wsOn && !playerOpen ? ' edit' : '') + (aiDrag ? ' dragging' : '')} data-testid="stage-ai" onMouseDown={onAiDown}
          title={'🏷 AI 고지 — 채널 설정 시각(또는 대본 🏷 범위) · 작업바 「AI 고지」로 켜고 끕니다' + (wsOn && !playerOpen ? '\n누르면 글자·서식 고치기 · 끌면 자리 옮기기(채널의 모든 영상)' : '')}
          style={{ ...css, left: ((pa.x * 1920 + 23.6) / 19.2).toFixed(3) + '%', top: ((pa.y * 1080 + 12.2) / 10.8).toFixed(3) + '%', fontSize: fa.size * 0.72 * k,
            ...(fa.boxOn ? { backgroundColor: CF.boxColorValue(fa).replace(/^rgba\(0, 0, 0, 0\)$/, 'transparent'), padding: `${2 * k * 4}px ${5 * k * 4}px`, borderRadius: 2 } : {}) }}>{stageAi.text}</div>;
      })()}
      {stageAi && aiEdit && wsOn && (() => {
        const k = (stageBoxW() || 540) / 1920, fa = CF.aiNoticeFmt(aiCfg), pa = CF.aiNoticePos(aiCfg);
        const done = (el) => { const v = String((el && el.value) || '').replace(/\s+/g, ' ').trim(); if (v && v !== stageAi.text) saveAiCfg({ text: v }); setAiEdit(false); setAiPanel(null); };
        return (
          <div className="stage-edit ai" data-testid="stage-ai-edit">
            {/* 🧩 글자칸과 막대를 한 줄기로 쌓는다 — 막대는 늘 글자칸 바로 아래(글이 두 줄이 돼도 겹치지 않는다 · v0.6.94 로이 캡처) */}
            <div className="stage-ai-stack" style={{ left: `calc(${((pa.x * 1920 + 23.6) / 19.2).toFixed(3)}% - 12px)`, top: `calc(${((pa.y * 1080 + 12.2) / 10.8).toFixed(3)}% - 6px)` }}>
            <textarea className="stage-ta" rows={1} spellCheck={false} autoFocus data-testid="stage-ai-ta" defaultValue={stageAi.text}
              style={{ ...fmtCss(fa, k, true), position: 'relative', left: 0, top: 0, width: `max(220px, calc(${(Math.min(0.94, (aiEdit && aiEdit.w) || 0.6) * 100).toFixed(2)}cqw + 28px))`, fontSize: fa.size * 0.72 * k }}
              ref={(el) => { aiTaRef.current = el; if (el) fitSentBox(el); }} onInput={(ev) => fitSentBox(ev.currentTarget)}
              onBlur={(ev) => { if (!aiInside(ev.relatedTarget)) done(ev.currentTarget); }}
              onKeyDown={(ev) => { ev.stopPropagation(); if (ev.key === 'Escape') { ev.preventDefault(); setAiEdit(false); setAiPanel(null); } else if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) { ev.preventDefault(); done(ev.currentTarget); } }} />
            <div className="stage-ai-bar"><CaptionMiniBar fmt={fa} onPatch={patchAiFmt} onPanel={(p) => setAiPanel((cur) => (cur === p ? null : p))} panel={aiPanel} noPos noAnim /></div>
            </div>
          </div>
        );
      })()}
      {stageLogo && <img className={'stage-logo' + (wsOn && isLf && !playerOpen ? ' drag' : '') + (logoDrag ? ' dragging' : '')} data-testid="stage-logo" alt="" src={media(stageLogo.path)} draggable={false}
        title={wsOn && isLf && !playerOpen ? '🏷 끌어서 로고 옮기기(이 대본) — 오른쪽 위·왼쪽 위 근처에 놓으면 제자리에 붙습니다' : undefined}
        onMouseDown={wsOn && isLf && !playerOpen ? onLogoDown : undefined}
        onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth > 0 && im.naturalHeight > 0) setLogoRatio(im.naturalWidth / im.naturalHeight); }}
        data-x={stageLogo.box.x.toFixed(4)} data-y={stageLogo.box.y.toFixed(4)} data-w={stageLogo.box.w.toFixed(4)}
        style={{ width: (stageLogo.box.w * 100).toFixed(3) + '%', left: (stageLogo.box.x * 100).toFixed(3) + '%', top: (stageLogo.box.y * 100).toFixed(3) + '%' }} />}
      {wsOn && stageSel && !playerOpen && (
        <div className="ssel" data-testid="stage-sel" style={{ left: (stageSel.box.x * 100) + '%', top: (stageSel.box.y * 100) + '%', width: (stageSel.box.w * 100) + '%', height: (stageSel.box.h * 100) + '%' }}
          title="끌어서 옮기기 · 모서리를 끌어 크기(비율 유지) · 가운데에 가까우면 붙는다 · Esc 해제">
          {['tl', 'tr', 'bl', 'br'].map((k) => <span key={k} className={'ssel-h ' + k} data-c={k} />)}
          <span className="ssel-tag">{String(stageSel.num)[0] === 'O' ? '➕ 삽입' : 'G' + stageSel.num}</span>
        </div>
      )}
      {wsOn && stageSel && !playerOpen && !(sentEdit && sentEdit.where === 'stage') && (() => {
        // 🧰 그림을 누르면 오른쪽 가장자리에 세로 도구 막대(Vrew) — 채우기 · 순서 · 투명도 · 자르기 · 좌우 반전 · 교체. 없는 기능은 「준비 중」
        const grpNum = typeof stageSel.num === 'number' ? stageSel.num : null;
        const lay = ((stageLayersRef.current || {}).layers || []).find((c) => c.num === stageSel.num);
        const lk = lay ? VLook.normLook(lay.look) : null;
        const sn = stageSel.sn;
        const stop = (e) => { e.stopPropagation(); };
        if (String(stageSel.num)[0] === 'O' && lay && lay.ovRaw) {
          // ➕ 삽입 그림·영상 — 채우기 · 애니메이션 · 순서 · 불투명도 · 자르기 · 반전 · 교체(v0.9.104 · 배경제거는 하지 않기로 했다)
          const ov = lay.ovRaw, isImg = ov.kind === 'image';
          const open = (name) => (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx((c) => (c && c.sub === name && c.only ? null : { x: Math.max(4, r.left - 196), y: r.top, sub: name, subY: r.top, num: stageSel.num, cap: '', only: true })); };
          const ob = (icon, title, fn, tid, on) => (<button key={title} className={'vtb-b' + (on ? ' on' : '')} title={title} data-testid={tid} onClick={(e) => { e.stopPropagation(); fn(e); }}>{icon}</button>);
          const filled = ov.fill === 'cover' && !ov.box;
          return (
            <div className="stage-vtb" data-testid="stage-vtb" onMouseDown={stop} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
              {ob('⛶', filled ? '채우기 — 지금 꽉 채움(누르면 맞추기로)' : '채우기 — 화면 전체로 키웁니다(비율 유지 · 넘치는 쪽은 잘림)', () => overlayOp({ shortsNum: sn, op: 'look', id: ov.id, patch: { fill: filled ? 'contain' : 'cover' } }), 'vtb-fill', filled)}
              {ob('🎞', '애니메이션', isImg ? open('motion') : () => setStatus('영상은 제 움직임이 있어 애니메이션을 따로 주지 않습니다'), 'vtb-motion', isImg && !!ov.motion)}
              {ob('☰', '순서 — 앞으로·뒤로', open('ord'), 'vtb-ord')}
              {ob('◐', '불투명도', open('opac'), 'vtb-opac', ov.opacity != null && ov.opacity < 100)}
              {ob('⌗', '자르기 — 사각', open('crop'), 'vtb-crop', !!ov.crop)}
              {ob('⇋', '반전 — 좌우·상하', open('flip'), 'vtb-flip', !!(ov.flipH || ov.flipV))}
              {ob('⟳', '교체하기 — 범위·자리는 그대로, 파일만 바꿉니다', async () => { const r = await overlayOp({ shortsNum: sn, op: 'replace', id: ov.id }); if (r && r.ok) setStatus('⟳ 삽입을 바꿨습니다 (Ctrl+Z 되돌리기)'); }, 'vtb-replace')}
            </div>
          );
        }
        const tb = (icon, title, fn, extra = {}) => (
          <button key={title} className={'vtb-b' + (extra.soon || (!extra.any && grpNum == null) ? ' soon' : '') + (extra.on ? ' on' : '')} title={title} data-testid={extra.tid}
            onClick={(e) => { e.stopPropagation(); if (extra.soon) { setStatus(`「${title}」은(는) 준비 중입니다 — 다음 판에서 만듭니다`); return; } if (!extra.any && grpNum == null) { setStatus('삽입 그림·영상은 이 막대로 바꿀 수 없습니다 — 목록의 ➕ 마크에서'); return; } fn(e); }}>{icon}</button>
        );
        return (
          <div className="stage-vtb" data-testid="stage-vtb" onMouseDown={stop} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
            {tb('⛶', '채우기 — 맞추기·꽉 채우기', (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx({ x: Math.max(4, r.left - 196), y: r.top, sub: 'fill', subY: r.top, num: stageSel.num, cap: '', only: true }); }, { tid: 'vtb-fill' })}
            {tb('☰', '순서 — 앞으로·뒤로', (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx({ x: Math.max(4, r.left - 196), y: r.top, sub: 'ord', subY: r.top, num: stageSel.num, cap: '', only: true }); }, { tid: 'vtb-ord' })}
            {tb('◐', '불투명도 — 그림을 반투명으로', (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx((c) => (c && c.sub === 'opac' && c.only ? null : { x: Math.max(4, r.left - 196), y: r.top, sub: 'opac', subY: r.top, num: stageSel.num, cap: '', only: true })); }, { tid: 'vtb-opac', on: !!(lk && lk.opacity != null && lk.opacity < 100) })}
            {tb('⌗', '자르기 — 사각(위·아래·왼쪽·오른쪽)', (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx((c) => (c && c.sub === 'crop' && c.only ? null : { x: Math.max(4, r.left - 196), y: r.top, sub: 'crop', subY: r.top, num: stageSel.num, cap: '', only: true })); }, { tid: 'vtb-crop', on: !!(lk && lk.crop) })}
            {tb('⇋', '좌우 반전', () => setGroupLook(sn, grpNum, { flipH: !(lk && lk.flipH) }), { tid: 'vtb-flip', on: !!(lk && lk.flipH) })}
            {lay && lay.videoPath && tb('🔊', '소리 — 이 영상 그룹에서 내레이션(TTS)과 영상 소리 중 무엇을 낼지', (e) => { const r = e.currentTarget.getBoundingClientRect(); setStageCtx((c) => (c && c.sub === 'vsnd' && c.only ? null : { x: Math.max(4, r.left - 196), y: r.top, sub: 'vsnd', subY: r.top, num: stageSel.num, cap: '', only: true })); }, { tid: 'vtb-vsnd', on: !!(lk && lk.vsound) })}
            {tb('⟳', '그림 교체 — 파일을 골라 바꾸기', () => attachAsset(sn, grpNum), { tid: 'vtb-replace' })}
          </div>
        );
      })()}
      {wsOn && stageSel && stageSel.guides && stageSel.guides.v && <div className="sguide v" data-testid="guide-v" />}
      {wsOn && stageSel && stageSel.guides && stageSel.guides.h && <div className="sguide h" data-testid="guide-h" />}
      {stageCards && <CardPreview cards={stageCards} />}
      {stageInfo && <InfoPreview panels={stageInfo} drag={infoDrag} onPanelDown={wsOn && !playerOpen ? onInfoDown : undefined} onPanelDbl={wsOn && !playerOpen ? onInfoDbl : undefined} />}
      <div id="stageCap" ref={stageCapRef} style={(stageInfo && stageInfo.some((q) => q.hide)) || (stageCards && stageCards.some((q) => q.hide)) ? { visibility: 'hidden' } : undefined} className={wsOn && !playerOpen ? 'capdrag' : undefined} title={wsOn ? '누르면 이 자리에서 글자·서식 고치기 · 끌면 자막 자리 옮기기' : undefined}
        onMouseDown={onStageCapDown}
        onClick={(ev) => { if (wsOn && ev.target.closest && ev.target.closest('.cf-stageline')) openStageEdit(); }} />
      {wsOn && sentEdit && sentEdit.where === 'stage' && stageEditBox && (() => {
        // 🧩 Vrew 팝업 — 위: 작은 서식 막대 · 아래: 자막 자리 그대로의 글자칸(초록 테두리). Enter/밖 누르기 = 저장 · ↑↓ 다음 클립 · Esc 취소
        const f = capSelFmt(); const k = stageEditBox.stageW / 1920;
        const css = fmtCss(f, k, true);
        const w = Math.max(220, stageEditBox.width + 24);
        const left = Math.max(4, Math.min(stageEditBox.stageW - w - 4, stageEditBox.left - 12));
        return (
          <div className="stage-edit" data-testid="stage-edit">
            <div className="stage-mini" style={{ left, bottom: stageEditBox.stageH - stageEditBox.top + 10 }}>
              <CaptionMiniBar fmt={f} pos={capSelPos()} onPatch={(p) => applyCapFmt(p)} onPanel={(p) => setCapPanel((cur) => (cur === p ? null : p))} panel={capPanel} scope={capScope} onScope={setCapScope} />
            </div>
            <textarea className="stage-ta" rows={1} spellCheck={false} autoFocus data-testid="stage-ta"
              defaultValue={String(sentEdit.text || '').slice(sentEdit.line.from, sentEdit.line.to)}
              style={{ ...css, left, top: stageEditBox.top - 6, width: w, fontSize: (Number(f.size) || 100) * 0.72 * k, textAlign: capSelPos().align === 'end' ? 'right' : capSelPos().align === 'center' ? 'center' : 'left' }}
              ref={(el) => { sentEditRef.current = el; fitStageTa(el, left, stageEditBox.stageW); }}
              onInput={(ev) => fitStageTa(ev.currentTarget, left, stageEditBox.stageW)}
              onKeyDown={(ev) => lineEditKey(ev, null)} />
          </div>
        );
      })()}
    </div>
    <div id="playerBar">
      {wsOn && <button className={playerOpen ? 'ghost' : ''} data-testid="play-btn" title="커서 줄부터 재생 / 멈춤 (Space)" onClick={() => (playerOpen ? stopPlayer() : playFromCursor())}>{playerOpen ? '■ 멈춤' : '▶ 재생'}</button>}
      <span id="playerInfo" ref={playerInfoRef} />
      {wsOn && stageTime && <StageClock t={stageTime} playing={!!playerOpen} onSeek={seekToTime} />}
      {!wsOn && <button className="ghost" onClick={stopPlayer}>■ 닫기</button>}
    </div>
  </>);
  // 🧭 클립 정보 상자(① 아래) — 커서 줄의 그룹 · 그림/영상 · 자주 쓰는 그룹 단추
  // 👤 얼굴 띠 — 지금 장면(그룹)에 나오는 인물의 시트를 작게(얼굴 시트 → 표정 9칸 → 인물 시트 순으로 하나) · 클릭 = 크게
  const showChars = feat('charSheets') && !isBk && charSheets.cards.length > 0;
  function charFace(card) { const fs_ = card.files || []; return fs_.find((f) => f.kind === 'face') || fs_.find((f) => f.kind === 'expr') || fs_[0] || null; }
  function charStrip(shortsNum, groupNum) {
    if (!showChars) return null;
    const names = charSheets.byGroup[shortsNum + ':' + groupNum] || [];
    if (!names.length) return null;
    return (<span className="charstrip" data-testid="char-strip">
      {names.map((nm) => {
        const card = charSheets.cards.find((x) => x.name === nm); const f = card && charFace(card);
        return f ? <img key={nm} src={media(f.path, String(f.mtimeMs || 0))} alt={nm} title={`👤 ${nm} — ${f.label} · 클릭: 크게 보기`}
          onClick={() => setPreview({ kind: 'img', src: media(f.path, String(f.mtimeMs || 0)), caption: `${nm} · ${f.label}` })} />
          : <span key={nm} className="charnone" title={`👤 ${nm} — 아직 시트 없음`}>👤{nm}</span>;
      })}
    </span>);
  }
  const clipInfo = (() => {
    if (!wsOn) return null;
    const ci = cursorInfo();
    if (!ci) return <div className="clipinfo" data-testid="clipinfo"><span className="meta">대본을 열면 커서 자리의 그림·자막이 여기에 보입니다</span></div>;
    const c = ci.cut; const base = (p) => (p ? String(p).split(/[\\/]/).pop() : '');
    return (
      <div className="clipinfo" data-testid="clipinfo">
        <b>G{c.num}</b> <span className="meta">{c.phase || ''} · 자막 {ci.l.n}/{ci.total}</span>
        <span className="meta clipfile" title={c.videoPath || c.imagePath || ''}>{c.videoPath ? '🎬 ' + base(c.videoPath) : c.imagePath ? '🖼 ' + base(c.imagePath) : '그림 없음'}</span>
        {charStrip(ci.pr.shortsNum, c.num)}
        <span className="grow" />
        <button className="gprev" title="이 그룹 그림/영상 첨부" onClick={() => attachAsset(ci.pr.shortsNum, c.num)}>📎</button>
        <button className="gprev" data-testid="stock-open" title="무료 스톡(Pexels · Pixabay)에서 사진·영상을 찾아 이 그룹에 넣기" onClick={() => setStockDlg({ shortsNum: ci.pr.shortsNum, groupNum: c.num, intro: !!c.isIntro })}>🔎</button>
        {(c.imagePath || c.videoPath) && <button className="gprev" title="첨부 지우기" onClick={() => clearAsset(ci.pr.shortsNum, c.num)}>✕</button>}
        <button className="gprev" title="이미지 재생성" onClick={() => runRegen(ci.pr.shortsNum, c.num)}>🔄</button>
        <button className="gprev" title="이 그룹 미리듣기" onClick={() => playGroup(ci.pr.shortsNum, c.num)}>{playerOpen && playKey === 'group:' + ci.pr.shortsNum + ':' + c.num ? '■' : '▶'}</button>
      </div>
    );
  })();
  // 📜 로그 상자 — 클립 보기에선 ① 칸 아래(docked), 카드 보기·출판·리모션에선 예전의 떠 있는 창(.docked 를 떼면 그 모양).
  const logDocked = (!noProduction && view === 'clips') || isBk;   // 출판 모드 = 왼쪽 패널 하단에 붙인다
  const thumbOn = feat('thumbEdit');   // 🛒 판매판엔 썸네일 탭이 없다 → 로그
  const lt = isBk ? (logTab === 'ask' ? 'ask' : 'log') : (logTab === 'chars' && !showChars ? (thumbOn ? 'thumb' : 'log') : (logTab === 'thumb' && !thumbOn ? 'log' : logTab));   // 👤 탭은 인물 카드가 있을 때만(관리자)   // 🖼 썸네일 탭은 롱폼 대본용 — 출판 화면은 로그 · 💬 질문
  const selectedStyle = styles.find((s) => s.id === styleId);
  const selectedSample = styleSamples[styleId];
  const selectedStyleName = selectedStyle?.name || (styleId === SCRIPT_STYLE_ID ? '대본스타일' : '스타일 없음');
  const logBox = (
        <aside id="logwrap" className={logDocked ? 'docked' : ''}>
            <div id="logbar">
              {isBk ? <span className="logtabs">
                <button data-testid="logtab-log" className={lt === 'log' ? 'on' : ''} onClick={() => pickLogTab('log')}>📜 로그{logUnseen ? <span className="logdot">●</span> : null}</button>
                <button data-testid="logtab-ask" className={lt === 'ask' ? 'on' : ''} title="지금 상황(로그)을 보고 프로그램이 답해 줍니다" onClick={() => pickLogTab('ask')}>💬 질문</button>
              </span> : <span className="logtabs">
                {thumbOn && <button data-testid="logtab-thumb" className={lt === 'thumb' ? 'on' : ''} onClick={() => pickLogTab('thumb')}>🖼 썸네일</button>}
                {showChars && <button data-testid="logtab-chars" className={lt === 'chars' ? 'on' : ''} title="이 대본 인물 카드의 시트(얼굴 · 표정 · 전신) — 장면 그림과 같은 얼굴인지 눈으로 견주는 곳(읽기만)" onClick={() => pickLogTab('chars')}>👤 캐릭터셋</button>}
                <button data-testid="logtab-log" className={logTab === 'log' ? 'on' : ''} onClick={() => pickLogTab('log')}>📜 로그{logUnseen ? <span className="logdot">●</span> : null}</button>
                <button data-testid="logtab-ask" className={logTab === 'ask' ? 'on' : ''} title="지금 상황(로그·큐)을 보고 프로그램이 답해 줍니다 — 예: 왜 1028 은 진행을 안 했어?" onClick={() => pickLogTab('ask')}>💬 질문</button>
              </span>}
              <span id="status">{status ? '· ' + status : ''}</span>
              {lt === 'log' ? (<>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={copyLog}>📋 복사</button>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setLogText('')}>지우기</button>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} title="로그 파일 폴더 열기 (하루 1개 · 7일 보관)" onClick={() => { try { api.openLogs(); } catch (_) {} }}>📁 파일</button>
              </>) : lt === 'chars' ? (<>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} title="인물 시트 다시 읽기" onClick={loadCharSheets}>🔄</button>
              </>) : lt === 'ask' ? (<>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} title="대화 지우기" onClick={() => setAskMsgs([])}>지우기</button>
              </>) : (<>
                <button className="ghost" data-testid="thumb-folder" title="이 PC에서 사용할 썸네일 폴더 선택" onClick={() => pickAppFolder('thumbs')}>📁 폴더</button>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} title="썸네일 폴더를 다시 읽기" onClick={loadThumbs}>🔄</button>
                <button className="ghost" style={{ padding: '2px 8px', fontSize: 11 }} data-testid="thumb-edit" title="썸네일 문구·자리를 고쳐 다시 내보내기(기존 파일은 _캔바원본 에 보존)" onClick={openThumbEditor}>✏ 수정</button>
              </>)}
            </div>
            {lt === 'thumb' && (
              <div className="thumbgrid" data-testid="thumbgrid" title={thumbs.root || ''}>
                <div className={'thumbcell' + (selectedSample ? '' : ' empty')} data-testid="style-preview"
                  title={selectedStyleName + (selectedSample ? ' — 클릭: 크게 보기' : ' — 샘플 없음')}
                  onClick={() => selectedSample && setPreview({ kind: 'img', src: media(selectedSample.path, selectedSample.v), caption: selectedStyleName })}>
                  {selectedSample ? <img src={media(selectedSample.path, selectedSample.v)} alt={selectedStyleName} /> : <span>{selectedStyleName}<br />샘플 이미지 없음</span>}
                  <span className="thumblbl">이미지 스타일 · {selectedStyleName}</span>
                </div>
                {[0, 1, 2].map((i) => {
                  const f = thumbs.files?.[i];
                  if (!f) return <div key={i} className="thumbcell empty" data-testid={i === 0 ? 'thumbmsg' : undefined}>{i === 0 ? (thumbs.msg || '썸네일이 없습니다') : `썸네일 ${i + 1}`}</div>;
                  const src = media(f.path, String(Math.round(f.mtimeMs || 0)));
                  const lbl = f.name.replace(/\.[^.]+$/, '').replace(thumbs.key || '', '').trim();
                  return (
                    <div key={i} className="thumbcell" data-testid="thumbcell" title={f.name + ' — 클릭: 크게 보기'} onClick={() => setPreview({ kind: 'img', src, caption: f.name })}>
                      <img src={src} alt="" />
                      <span className="thumblbl">{lbl || f.name}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {lt === 'chars' && (() => {
              const ci = cursorInfo(); const cur = ci ? (charSheets.byGroup[ci.pr.shortsNum + ':' + ci.cut.num] || []) : [];
              const list = [...charSheets.cards].sort((a, b) => (cur.includes(b.name) ? 1 : 0) - (cur.includes(a.name) ? 1 : 0));
              return (
                <div className="charset" data-testid="charset" title={charSheets.dir || ''}>
                  {charSheets.msg && <div className="charmsg">{charSheets.msg}</div>}
                  {list.map((card) => (
                    <div key={card.name} className={'charcard' + (cur.includes(card.name) ? ' cur' : '')} data-testid="charcard">
                      <div className="charhead"><b>👤 {card.name}</b>
                        <span className="meta">{cur.includes(card.name) ? `이 장면(G${ci.cut.num}) · ` : ''}장면 {card.scenes.length}개{card.scenes.length ? ` (G${card.scenes.slice(0, 8).join('·G')}${card.scenes.length > 8 ? '…' : ''})` : ''}</span>
                      </div>
                      <div className="charimgs">
                        {card.files.length ? card.files.map((f) => {
                          const src = media(f.path, String(f.mtimeMs || 0));
                          return (<div key={f.path} className="charimg" title={`${f.name} — ${f.engine || f.label} · 클릭: 크게 보기
바꾸려면 같은 이름 그림으로 바꿔 넣으세요`}
                            onClick={() => setPreview({ kind: 'img', src, caption: `${card.name} · ${f.label}` })}>
                            <img src={src} alt="" /><span className="thumblbl">{f.label}{f.engine ? ' · ' + f.engine : ''}</span>
                          </div>);
                        }) : <div className="charimg empty" title={card.desc}>아직 시트 없음</div>}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
            {lt === 'ask' && (
              <div className="askbox" data-testid="askbox">
                <div className="askmsgs">
                  {!askMsgs.length && <div className="askhint">오늘 로그와 작업 순서를 보고 답합니다(읽기만 하고 아무것도 바꾸지 않아요).<br />예: 「1028 은 왜 진행을 안 했어?」 · 「이미지가 왜 멈췄어?」</div>}
                  {askMsgs.map((m, i) => (
                    <div key={i} className="askturn">
                      <div className="askq">🙋 {m.q}</div>
                      <div className={'aska' + (m.err ? ' err' : '')}>{m.err ? '⚠ ' + m.err : m.a ? m.a : '⏳ 로그를 읽는 중…'}</div>
                    </div>
                  ))}
                  <div ref={askEndRef} />
                </div>
                <div className="askrow">
                  <input data-testid="ask-input" value={askQ} placeholder="프로그램에 대해 물어보세요" disabled={askBusy}
                    onChange={(e) => setAskQ(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); sendAsk(); } }} />
                  <button className="ghost" data-testid="ask-send" disabled={askBusy || !askQ.trim()} onClick={sendAsk}>{askBusy ? '⏳' : '보내기'}</button>
                </div>
              </div>
            )}
            <div id="log" ref={logRef} style={lt === 'log' ? undefined : { display: 'none' }}>{logText}</div>
        </aside>
  );
  const workTimes = (
        <span className="worktimes" title="진행률(완료/전체) · 괄호=마지막 작업 소요시간">
          ⏱ TTS {prog.ttsD}/{prog.ttsT} ({fmtSec(timings.tts)}) · 이미지 {prog.imgD}/{prog.imgT} ({fmtSec(timings.image)}) · 영상 {prog.vidD}/{prog.vidT} ({fmtSec(timings.video)}) · <b>합계 {fmtSec(timings.tts + timings.image + timings.video)}</b>
          {timings.make > 0 && <> · ⚡전체 {fmtSec(timings.make)}</>}
        </span>
  );
  // ── 렌더 ─────────────────────────────────────────────────

  // 🧭 메뉴 줄(Vrew 12탭 · Lab) — 옛 리본 블록을 조각으로 잘라 새 탭에 다시 끼운 것. 기능·testid 는 그대로(대조표 docs/VrewLab/리본_선택자_대조표.md)
  const ribOpen = (compact) => (<span className="hgroup" data-testid="rib-open">{!compact && <span className="glabel">대본</span>}
            <button onClick={openScript}><span className="rb-ic">📂</span> <span className="rb-t">열기</span></button>
            {!compact && feat('todayScripts') && <button data-testid="today-scripts" title="채널마다 게시일이 오늘 이후인 대본 중 아직 안 만든 편을 모두 찾아(게시일이 이른 편부터) 작업큐에 넣습니다(파일 이름의 날짜 [고전_1021] · 2026-10-21 · 채널 「대본 폴더」 아래 · 이미 .vrew·MP4·업로드 기록이 있으면 만든 것으로 봅니다 · 📦 패키징(제목·설명글·태그·고정댓글·썸네일 문구 A)과 🖼 썸네일 그림(⚙ 설정 → 📁 썸네일 폴더)까지 끝난 대본만 넣습니다 — 창의 「📦 패키징 없이도 넣기」를 켜면 미완도 넣을 수 있고, 그 대본은 업로드하지 않습니다)" onClick={openTodayScripts}><span className="rb-ic">📅</span> <span className="rb-t">오늘 대본</span></button>}
            {!compact && ribReaderBtn}
            {/* ✏ 수정 버튼은 없앴다 — 문장을 클릭해 화면에서 바로 고친다(Enter 나누기 · Backspace/Del 합치기).
                화면에서 못 고치는 예외(지침 줄을 사이에 둔 문장·표)는 그때 편집창을 열어 준다. */}
</span>);
  const ribVoice = (noLabel) => (<span className="hgroup" data-testid="rib-voice">{!noLabel && <span className="glabel">음성</span>}
            <span title="음성 배속 (합성 1.0 → atempo 변환)">배속 <input type="number" value={ttsSpeed} step="0.05" min="0.5" max="2" style={{ width: 52 }} onChange={(e) => setTtsSpeed(e.target.value)} /></span>
            <button disabled={!loaded} title="상단 버튼 = 작업큐의 모든 대본 음성 합성 (이미 있는 문장은 건너뜀)" onClick={() => runStageQueue('tts')}><span className="rb-ic">🎤</span> <span className="rb-t">TTS</span></button>
            {/* 💰 TTS 예상 비용 — 지금 대본 · 이 채널 목소리 엔진 기준 · 음성이 아직 없는 문장만(이미 있는 문장은 건너뛰므로) */}
            {loaded && ttsCost && (
              <span data-testid="tts-cost" className="meta" style={{ alignSelf: 'center', fontSize: 11, lineHeight: 1.25, maxWidth: 130, cursor: 'pointer' }} onClick={openTtsEngines}
                title={`TTS 예상 비용 — 채널 「${presetName || ''}」 · ${ttsEngActive.label}\n음성이 없는 문장 ${ttsCost.need}개 · ${ttsCost.chars.toLocaleString()}자 (전체 ${ttsCost.total}개 · ${ttsCost.allChars.toLocaleString()}자)\n전체를 새로 만들면 ≈ ${ttsCost.allTxt}\n${ttsCost.note}\n누르면 🔊 음성 설정`}>
                💰 예상 <b>{ttsCost.txt}</b><br />{ttsCost.chars ? `${ttsCost.chars.toLocaleString()}자` : '남은 문장 없음'}
              </span>
            )}
            <button className="ghost" disabled={!loaded} title="이미 만든 음성 파일·재활용 캐시를 삭제하고 화면의 시간기록도 지웁니다 (다음 변환은 전부 새로 합성)" onClick={deleteTtsAll}><span className="rb-ic">🗑</span> <span className="rb-t">삭제</span></button>
            <button className="ghost" title="발음사전 — TTS가 잘못 읽는 단어를 발음대로 교정(자막은 대본 그대로)" onClick={openDict}><span className="rb-ic">📖</span> <span className="rb-t">발음사전</span></button>
          </span>);
  const [pwMenu, setPwMenu] = useState(null);   // { x, y } — 포털 목록 위치
  const [pwLast, setPwLast] = useState('pause');   // 마지막으로 고른 것(Vrew 처럼 단추 이름이 따라간다)
  const pwPick = (k) => { setPwMenu(null); setPwLast(k); if (k === 'clip') openPadPanel(); else openWordPause(k); };
  const ribPauseWord = () => (<span className="hgroup" data-testid="rib-pauseword"><span className="glabel">정지</span>
    <button data-testid="rb-pauseword" disabled={!loaded || !isLf} title="정지 워드 — 빈 클립(문장 뒤 무음) · 빈 워드(0.3초) · 정지 워드(1초)를 고른 클립 자리에 넣습니다. 누르면 마지막으로 고른 것을 엽니다" onClick={() => pwPick(pwLast)}><span className="rb-ic">{pwLast === 'clip' ? '▭' : pwLast === 'blank' ? '⋯' : '❄'}</span> <span className="rb-t">{pwLast === 'clip' ? '빈 클립' : pwLast === 'blank' ? '빈 워드' : '정지 워드'}</span></button>
    <button data-testid="rb-pauseword-more" disabled={!loaded || !isLf} title="빈 클립 · 빈 워드 · 정지 워드 중에서 고르기" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPwMenu((v) => (v ? null : { x: r.left - 60, y: r.bottom + 2 })); }}><span className="rb-ic">▾</span></button>
  </span>);
  // 🎤 내 목소리(v1.0.51) — 고른 클립 하나의 음성을 마이크 녹음 · 녹음 파일(휴대폰 등)로 바꾸거나 되돌린다(편집 탭·클립 우클릭과 같은 함수)
  const ribMyVoice = () => (<span className="hgroup" data-testid="rib-myvoice"><span className="glabel">내 목소리</span>
    <button data-testid="rb-v-record" disabled={!selOk} title="녹음 — 고른 클립 하나를 마이크로 녹음해 그 음성으로 바꿉니다(문장 글을 보며 녹음 · Space 녹음/정지 · Enter 덮어쓰고 다음 클립)" onClick={openRec}><span className="rb-ic">🎤</span> <span className="rb-t">녹음</span></button>
    <button data-testid="rb-v-file" disabled={!selOk} title="녹음 파일 — 휴대폰 등으로 녹음한 파일(m4a·mp3·wav…)을 고른 클립 하나의 음성으로 넣습니다(앞뒤 무음은 자동으로 자름)" onClick={() => clipVoiceOverwrite(false)}><span className="rb-ic">📂</span> <span className="rb-t">파일</span></button>
    <button data-testid="rb-v-phone" disabled={!selOk} title="핸드폰에서 받기 — QR 을 핸드폰 카메라로 찍으면 핸드폰에서 녹음 파일을 바로 보낼 수 있습니다(같은 Wi-Fi · 받을 때마다 다음 클립으로)" onClick={openPhone}><span className="rb-ic">📱</span> <span className="rb-t">핸드폰</span></button>
    <button data-testid="rb-v-clear" disabled={!selOk} title="녹음 해제 — 고른 클립의 내 녹음을 빼고 AI 목소리로 다시 채우게 합니다" onClick={() => clipVoiceOverwrite(true)}><span className="rb-ic">↩</span> <span className="rb-t">해제</span></button>
  </span>);
  const ribVoiceExtra = () => (
              <span className="hgroup rb-extra">
        {/* 🔊 음성 엔진 — 옛 「출력(전체/음성만/화면만)」·「📥 Vrew 음성」 자리(로이 2026-10-04 — 더는 안 쓴다).
            ⚠ 그 기능의 IPC·main 코드와 렌더러 함수(runImportVrewAudio)는 그대로 둔다 — 되살리려면 이 자리만 되돌리면 된다.
            🔗 「다시 연결」은 2026-10-21 로이 「다시 쓰고 싶다」로 되살렸다(v0.9.94 · 🔊 음성 설정 바로 뒤). */}
        <span className="rb-stack">
        <button className="ghost" data-testid="tts-engine-btn" onClick={openScriptVoice}
          title={(loaded && mode === 'longform'
            ? '열려 있는 대본의 목소리를 고릅니다 — 큐에 대본이 여럿이면 모두에 적용(채널 기본은 그대로 · ⚙ 채널편집에서).\n'
              + '지금 대본: ' + ((dto && dto.projects && dto.projects[0] && dto.projects[0].ttsVoiceText) || '채널 목소리') + '\n'
            : '대본이 없어 채널 기본 목소리를 고릅니다.\n')
            + '얼굴·샘플 듣기·요금도 여기서 · 채널 「' + (presetName || '') + '」: ' + ttsEngActive.label}>
          {/* 🔊 음성 설정 팝업을 여는 버튼(로이 2026-10-05) — 지금 목소리는 마우스를 올리면(title) 보인다 */}
          <span className="rb-ic">🔊</span> <span className="rb-t">음성 설정</span></button>
        <button className="ghost" disabled={!loaded} data-testid="relink-work"
          title={'출력 폴더에 파일은 남아 있는데 화면에 그림·영상·음성이 비어 있을 때 — 다시 연결합니다.\n(그림·영상 = 그룹 번호 · 음성 = 출력 폴더 .vrew 의 자막 글자로 맞춤 · 이미 연결된 것은 그대로 · Ctrl+Z 로 되돌리기)'}
          onClick={runRelinkWork}><span className="rb-ic">🔗</span> <span className="rb-t">다시 연결</span></button>
        </span>
              </span>
              );
  const ribImage = () => (<>
          <span className="hgroup">
            <span className="glabel">② 이미지</span>
            <select data-testid="img-engine" title="이미지 도구 — ☁ AI 이미지 모델"
              value={comfySelectValue(imgEngine, comfyCfg)}
              onChange={(e) => onPickImgEngine(e.target.value)}>
              <EngineOptions kind="image" owner={feat('localQwen')} cfg={comfyCfg} value={comfySelectValue(imgEngine, comfyCfg)} />
            </select>
            <button className="ghost" disabled={!loaded || impBusy} title="프롬프트가 빈 그룹의 이미지·영상 프롬프트를 Claude API 로 채웁니다(이미 있는 것은 그대로)" onClick={runMakePrompts}><span className="rb-ic">{impBusy ? '⏳' : '✍'}</span> <span className="rb-t">{impBusy ? '작성중…' : '프롬프트'}</span></button>
            <button className="ghost" data-testid="rewrite-img-prompts" disabled={!loaded || impBusy} title="🔁 이미지 프롬프트를 Claude API 로 새로 씁니다 — ☑ 체크박스로 고른 그룹이 있으면 그 그룹만, 없으면 모든 그룹 (덮어씀 · Ctrl+Z · 그림은 그대로)" onClick={() => runRewritePrompts('image')}><span className="rb-ic">🔁</span> <span className="rb-t">이미지 프롬프트</span></button>
            <button className="ghost" data-testid="vision-check" disabled={!loaded || visionBusy} title="🔍 Claude 가 그림을 직접 보고 글자·손가락·노출·시대 불일치를 찾습니다 — 고른 그룹 또는 전체 · 끝에 다시 그릴 그룹을 고릅니다" onClick={runVisionCheck}><span className="rb-ic">{visionBusy ? '⏳' : '🔍'}</span> <span className="rb-t">{visionBusy ? '검수중…' : '검수'}</span></button>
            <button className="ghost" disabled={!loaded} title="웹 LLM(claude.ai 등) 답변을 직접 붙여넣어 프롬프트 적용(고급)" onClick={() => { setImpText(''); setImpOpen(true); }}>📥</button>
            {/* 🎨 그림 목록 고르개(v0.9.30) — 옛 <select> 자리 · 샘플 그림은 ✎ 편집창에서 그린다 */}
            <StylePicker value={styleId} onChange={setStyleId} styles={styles} samples={styleSamples} scriptId={SCRIPT_STYLE_ID} />
            <button className="ghost" title="이미지 스타일 편집(추가·수정·삭제·프롬프트 복사) — 목록은 다른 PC 와 공유됩니다" onClick={openStyleEditor}>✎</button>
            {(() => {   // 🎨 「📜 대본스타일」을 골랐을 때만 대본 화풍 상태를 보인다 — 다른 스타일을 고르면 대본 🎨 줄은 무시(2026-10-07 대본 우선 폐기)
              if (!loaded || styleId !== SCRIPT_STYLE_ID) return null;
              const ssp = dto && dto.projects && dto.projects[0] && dto.projects[0].scriptStyle;
              if (!ssp) return <span className="meta" data-testid="style-src" style={{ color: 'var(--fg-b45309,#b45309)' }} title="이 대본에는 🎨 화풍 줄이 없습니다 — 이미지를 만들 때 스타일을 고르는 팝업이 뜹니다">⚠ 🎨 없음</span>;   // 짧게 — 리본 1366px 한 줄(v0.9.95) · 설명은 마우스 글
              const hit = scriptStyleHit();
              if (!hit) return <span className="meta" data-testid="style-src" style={{ color: 'var(--fg-b45309,#b45309)' }} title={`대본의 🎨 화풍 「${ssp.raw}」 — 이런 스타일이 없습니다. 만들 때 스타일을 고르는 팝업이 뜹니다`}>⚠ 🎨 「{ssp.id}」 없음</span>;
              return <span className="meta" data-testid="style-src" style={{ fontWeight: 700 }} title={`대본의 「> 🎨 화풍: ${ssp.raw}」 줄로 그립니다(이 대본의 모든 그림 · 한 장 다시 뽑기도 같은 화풍)`}>🎨 대본: {hit.name}</span>;
            })()}
            {loaded && imgCost && (
              <span data-testid="img-cost" className="meta" style={{ alignSelf: 'center', fontSize: 11, lineHeight: 1.25, whiteSpace: 'nowrap' }}
                title={`이미지 예상 비용 — ${imgCost.unit.label}\n아직 안 만든 그림 ${imgCost.need}장 기준(이미 있는 그림은 건너뜁니다)${imgCost.q ? `\n작업큐 전체 ${imgCost.q.n}편 · 남은 그림 ${imgCost.q.sum}장 합계 ${imgCost.q.txt}(고른 이미지 도구 기준 · 헤더 설정이 모든 대본에 적용됩니다)${imgCost.q.unk ? ` · ${imgCost.q.unk}편은 아직 읽지 않아 뺐습니다` : ''}` : ''} · 1달러 ≈ ${Math.round(imgCost.krw).toLocaleString()}원 · 실제 청구와 다를 수 있습니다`}>
                💰 <b>{imgCost.txt.replace('개', '장')}</b>{imgCost.q && <> · <span data-testid="img-cost-q">큐 {imgCost.q.n}편 <b>{imgCost.q.txt.replace('개', '장')}</b></span></>}
              </span>
            )}
            {/* ⚙ 는 없앴다 (로이 2026-09-16) — 첫 줄의 「⚙ 설정」과 **같은 팝업**이었다.
                대신 그 버튼이 지금 고른 엔진에 맞는 탭을 연다(settingsTabForEngine). */}
            <button disabled={!loaded} title="상단 버튼 = 작업큐의 모든 대본 이미지 생성 (이미 있는 그룹은 건너뜀)" onClick={() => runStageQueue('image')}><span className="rb-ic">🖼</span> <span className="rb-t">이미지</span></button>
            <button disabled={!loaded} data-testid="rb-tts-image" title="작업큐의 모든 대본을 TTS(음성) 먼저 만들고 이어서 이미지까지 만듭니다 — 이미 있는 음성·그림은 건너뜁니다 (비디오는 안 만듭니다)" onClick={() => runStageQueue('ttsimg')}><span className="rb-ic">🎤</span> <span className="rb-t">TTS+이미지</span></button>
            <button className="ghost" disabled={!loaded} title="이미 만든 이미지 파일·재활용 캐시를 삭제합니다 (비디오는 유지 · 다음 생성은 전부 새로 만듭니다)" onClick={deleteImagesAll}><span className="rb-ic">🗑</span> <span className="rb-t">삭제</span></button>
            <button data-testid="rb-stock-image" disabled={!loaded} title="무료 스톡(Pexels · Pixabay)에서 사진을 찾아 지금 그룹에 넣습니다 — 사진은 화면 비율로 잘려 들어갑니다" onClick={() => openStockFor('photo')}><span className="rb-ic">🔎</span> <span className="rb-t">무료이미지</span></button>

          </span>
            </>);
  const ribVideo = () => (<>
          <span className="hgroup">
            <span className="glabel">③ 비디오</span>
            <select data-testid="video-engine" data-r2v-bad={r2vBad ? '1' : undefined} style={r2vBad ? { outline: '2px solid #e0a800', outlineOffset: 1 } : undefined}
              title={(r2vBad ? `⚠ 이 대본의 🎬 ${r2vN}개 장면이 R2V 꼴(인물 시트를 함께 넣는 MiniMax H3 공식 꼴)입니다 — 지금 비디오 도구는 인물 시트를 받지 않아 글만 넣습니다.\n\n` : '') + '비디오 도구 — ☁ AI 영상 모델(그룹 그림에서 영상)'}
              value={comfySelectValue(videoEngine, cvidCfg)} onChange={(e) => onPickVideoEngine(e.target.value)}>
              <EngineOptions kind="video" cfg={cvidCfg} value={comfySelectValue(videoEngine, cvidCfg)} />
            </select>
            <button className="ghost" data-testid="rewrite-vid-prompts" disabled={!loaded || impBusy} title="🔁 영상(모션) 프롬프트를 Claude API 로 새로 씁니다 — ☑ 체크박스로 고른 그룹이 있으면 그 그룹만, 없으면 영상 범위/방식의 그룹 (그림 프롬프트에 맞는 움직임 · 덮어씀 · Ctrl+Z)" onClick={() => runRewritePrompts('video')}><span className="rb-ic">{impBusy ? '⏳' : '🔁'}</span> <span className="rb-t">영상 프롬프트</span></button>
            {loaded && vidCost && (
              <span data-testid="vid-cost" className="meta" style={{ alignSelf: 'center', fontSize: 11, lineHeight: 1.25, whiteSpace: 'nowrap' }}
                title={`영상 예상 비용 — ${vidCost.unit.label}\n고른 범위/방식 안에서 아직 영상이 없는 그룹 ${vidCost.need}개 기준${vidCost.q ? `\n작업큐 전체 ${vidCost.q.n}편 · 남은 영상 ${vidCost.q.sum}개 합계 ${vidCost.q.txt}(대본마다 자기 범위/방식 기준)${vidCost.q.unk ? ` · ${vidCost.q.unk}편은 아직 읽지 않아 뺐습니다` : ''}` : ''} · 1달러 ≈ ${Math.round(vidCost.krw).toLocaleString()}원 · 실제 청구와 다를 수 있습니다`}>
                💰 <b>{vidCost.txt}</b>{vidCost.q && <> · <span data-testid="vid-cost-q">큐 {vidCost.q.n}편 <b>{vidCost.q.txt}</b></span></>}
              </span>
            )}
            {videoEngine === 'none'
              ? <span className="meta" title="비디오 없이 이미지만으로 .vrew 생성 (켄번스)">이미지만(켄번스)</span>
              : (<>
                  <select data-testid="vid-sel" title="영상으로 만들 그룹을 고르는 방식 — 「직접 입력」은 그룹 번호를 쉼표로 적는다(예: 1,2,5,7). 채널 편집 ▸ 제작 도구에 미리 등록해 둘 수 있다" value={vidIsList(vidSel) ? 'list' : (vidSel || 'intro')} onChange={(e) => setVidSel(e.target.value === 'list' ? VID_LIST + (vidListText(vidSel) || '1') : (normVidSel(e.target.value) || 'intro'))}>
                    {VID_MODES.map((m) => <option key={m.id} value={m.id} title={m.hint}>{m.label}</option>)}
                    <option value="list">직접 입력 (쉼표)</option>
                  </select>
                  {vidIsList(vidSel) && <input data-testid="vid-list" type="text" inputMode="numeric" style={{ width: 120 }} placeholder="1,2,5,7" title="영상을 만들 그룹 번호 — 쉼표로 구분(예: 1,2,5,7). 3-5 처럼 구간도 됩니다. 이 번호의 그룹만 만든다" value={vidListText(vidSel)} onChange={(e) => setVidSel(normVidSel(VID_LIST + e.target.value))} />}
                  <button className="ghost" data-testid="range-all" disabled={!loaded || !(queue && queue.longform && queue.longform.items.length > 1)}
                    title="이 범위를 작업큐의 모든 대본에 넣습니다 (평소엔 대본마다 자기 범위 — 누를 때만 전체에 적용)" onClick={applyRangeToAll}><span className="rb-t">모두 적용</span></button>
                  <button disabled={!loaded} title="상단 버튼 = 작업큐의 모든 대본을 i2v 비디오로 변환 — 범위는 대본마다 자기 것(큐에서 그 대본을 눌러 고친 값, 안 고쳤으면 그 대본의 도입부)" onClick={() => runStageQueue('video')}><span className="rb-ic">🎬</span> <span className="rb-t">비디오</span></button>
                  <button disabled={!loaded} title="작업큐 전체 — 모든 대본의 이미지를 먼저 다 만든 뒤, 모든 대본의 비디오 (모델 스왑 1번으로 콜드스타트 최소화)" onClick={() => runStageQueue('imgvid')}><span className="rb-ic">🖼→🎬</span> <span className="rb-t">이미지+비디오</span></button>
                </>)}
            <button className="ghost" disabled={!loaded} title="이미 만든 비디오 파일·재활용 캐시를 삭제합니다 (이미지는 유지 → 켄번스로 진행 가능)" onClick={deleteVideosAll}><span className="rb-ic">🗑</span> <span className="rb-t">삭제</span></button>
            <button data-testid="rb-stock-video" disabled={!loaded} title="무료 스톡(Pexels · Pixabay)에서 영상을 찾아 지금 그룹에 넣습니다" onClick={() => openStockFor('video')}><span className="rb-ic">🔎</span> <span className="rb-t">무료비디오</span></button>
          </span>
            </>);
  const ribFinish = () => (<>
          <span className="hgroup">
            <span className="glabel">④ 완성</span>
            <select title="완성물 종류 — .vrew(Vrew 에서 마무리) 또는 ✏ 화이트보드 MP4(손그림 애니메이션 · 이미지가 종이 위에 그려지듯 드러남). 화이트보드는 음성·자막까지 얹혀 그대로 올릴 수 있습니다." value={outTarget} onChange={(e) => setOutTarget(e.target.value)}>
              <option value="vrew">.vrew (Vrew)</option>
              {feat('whiteboard') && <option value="whiteboard">✏ 화이트보드 MP4</option>}
              <option value="mp4">🎬 유튜브 MP4</option>
            </select>
            {/* 📂 완성 후 열기(v0.5.79) — 헤더(⚡ 만들기 옆)에 두면 1366px 에서 ■ 중단이 둘째 줄로 밀린다(v0.5.81 실측) → 완성 종류 옆으로 */}
            <label className="chk" data-testid="open-after-make" title="체크: 다 만들면 .vrew·MP4 를 바로 엽니다(MP4 는 재생됩니다 · 큐면 대본마다). 해제: 아무것도 열지 않습니다 — 자는 동안 돌릴 때" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={openEachVrew} onChange={(e) => pickOpenAfterMake(e.target.checked)} />완성 후 열기</label>
            {(outTarget === 'mp4' || outTarget === 'whiteboard') && (() => {
              const chp = (presets || []).find((q) => q.name === presetName) || null;
              const eff = uploadAfter === 'on';   // 업로드 여부는 이 체크박스 하나만 정한다(채널 설정 무관)
              return <label className="chk" data-testid="upload-after-make" title={'체크: 다 만들면 채널의 업로드채널로 업로드합니다(공개 상태 = 채널 설정 · 기본 일부 공개 · MP4·화이트보드 MP4 만 · 큐면 대본마다). 해제: 올리지 않습니다 — 확인하고 직접 올릴 때. 업로드 여부는 이 체크박스 하나만 정합니다(이 PC 에 기억 · 채널 설정에는 올릴 채널만 고릅니다).' + (eff && chp && !chp.ytChannelId ? '\n⚠ 이 채널은 업로드채널이 정해지지 않았습니다 — ⚙ 채널편집 → 📁 폴더' : '')} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={eff} onChange={(e) => { pickUploadAfter(e.target.checked); if (e.target.checked && chp && !chp.ytChannelId) setStatus('⚠ 이 채널은 업로드채널이 정해지지 않아 올리지 못합니다 — ⚙ 채널편집 → 📁 폴더 → 업로드채널'); }} />완성 후 업로드</label>;
            })()}
            {outTarget === 'whiteboard' && (<>
              <select title="출력 긴변(px) — 렌더 시간은 픽셀 수에 비례합니다. 1920 은 22분 편에 약 30분. 확인·튜닝 중엔 1080·640 으로 낮춰 돌리세요." value={String((wbCfg && wbCfg.capLongEdge) || 1920)} onChange={(e) => saveWbCfg({ capLongEdge: parseInt(e.target.value, 10) })}>
                <option value="1920">1920 (최종)</option>
                <option value="1080">1080 (빠름)</option>
                <option value="640">640 (시험)</option>
              </select>
              <label className="chk" title="자막을 영상에 굽습니다(하드번) — 화이트보드는 Vrew 를 거치지 않는 최종물이라 굽지 않으면 화면에 글자가 안 보입니다. ⚠ 구우면 영상을 다시 인코딩하므로 길이에 비례해 몇 분 더 걸립니다. 꺼도 .srt 파일은 옆에 남습니다." style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={!wbCfg || wbCfg.subtitle !== false} onChange={(e) => saveWbCfg({ subtitle: e.target.checked })} />💬 자막
              </label>
              <button className="ghost" disabled={!loaded} title="관문 A — 장면 계획만 봅니다(그룹→장면 · 영역 수 · 예상 렌더 시간). 파이썬을 부르지 않아 즉시 뜹니다." onClick={showWhiteboardPlan}><span className="rb-ic">📋</span> <span className="rb-t">장면 계획</span></button>
            </>)}
            {/* 🎛 작업 순서(롱폼 큐) **전체**에 묶음 단계(v0.9.39 · 로이) — 대본 머리의 같은 아이콘은 그 대본만 */}
            <span className="hdiv" />
            <button disabled={!loaded} className="combo-btn" data-testid="rb-combo-ti" title="작업 순서의 모든 대본 — 🎤 TTS 를 전부 만든 뒤 🖼 이미지 (이미 있는 것은 건너뜀)" onClick={() => runStageQueue('ttsimg')}><ComboIc ics={COMBO_TI} /></button>
            <button disabled={!loaded} className="combo-btn" data-testid="rb-combo-iv" title="작업 순서의 모든 대본 — 🖼 이미지를 전부 만든 뒤 🎬 비디오 (모델 스왑 1번 · 이미 있는 것은 건너뜀)" onClick={() => runStageQueue('imgvid')}><ComboIc ics={COMBO_IV} /></button>
            <button disabled={!loaded} className="combo-btn" data-testid="rb-combo-tiv" title="작업 순서의 모든 대본 — 🎤 TTS → 🖼 이미지 → 🎬 비디오를 단계마다 전부 (이미 있는 것은 건너뜀 · 완성 파일은 만들지 않음 — 완성은 ⚡ 만들기)" onClick={() => runStageQueue('ttsimgvid')}><ComboIc ics={COMBO_TIV} /></button>
            <span className="hdiv" />
            {/* 📄 대본 보기는 리본 오른쪽 끝(■ 중단 아래)으로 옮겨 어느 메뉴에서나 보인다(로이 2026-09-26) */}
            {/* ▶ 미리보기는 대본 카드 아래 버튼 줄에 있다 — ④ 완성의 중복 버튼은 뺐다(로이 2026-09-25) */}
            {(outTarget === 'mp4' || outTarget === 'whiteboard') && <button className="ghost" disabled={!loaded} title="이 대본의 🎬 유튜브 MP4(✏ 화이트보드면 화이트보드 MP4)를 채널에 올립니다(공개 상태 = 채널 설정 · 기본 일부 공개 · 자동 업로드를 끈 채널 · 실패 뒤 다시). 채널은 ⚙ 채널편집 → 📁 폴더 → 업로드채널에서 고릅니다." onClick={runYtUpload}><span className="rb-ic">⬆</span> <span className="rb-t">업로드</span></button>}
            <button className="ghost" disabled={!loaded} data-testid="open-out-folder" title={outTarget === 'mp4' ? '🎬 유튜브 MP4 가 저장되는 폴더(채널 「저장 폴더」)를 엽니다' : outTarget === 'whiteboard' ? '✏ 화이트보드 MP4 폴더를 엽니다' : '.vrew 가 저장되는 대본 폴더를 엽니다'} onClick={() => api.openFolder({ target: outTarget, presetName: presetName || null })}><span className="rb-ic">📁</span> <span className="rb-t">출력폴더</span></button>
          </span>
              <span className="hgroup rb-extra" id="capbar">
        <button className="ghost" disabled={!loaded || prog.ttsD === 0}
          title="유튜브 설명글에 넣을 챕터 타임스탬프 — 각 그룹의 TTS 길이를 누적해 만듭니다(상위 H2 섹션 = 챕터 1개). TTS 변환을 끝낸 뒤 누르세요."
          onClick={openTimestamps}><span className="rb-ic">⏱</span> <span className="rb-t">타임스탬프</span></button>
        <label className="chk" title="AI 고지 자막 — 체크 시 .vrew 에 삽입 (기본 표시 · 언제든 변경 가능)" style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={aiNotice} onChange={(e) => setAiNotice(e.target.checked)} />AI 고지</label>
              </span>
            </>);
  const ribInsert = () => (
              <span className="hgroup" data-testid="ins-ribbon">
                <span className="glabel">➕ 삽입</span>
                <button className="ghost" data-testid="ins-image" disabled={!loaded || !isLf} title="그림 삽입 — 정한 클립 범위 동안 모든 그림·영상 위층에(인물 사진·지도·글 카드 등). 배경 투명 PNG 도 됩니다." onClick={(e) => insertMedia('image', e)}><span className="rb-ic">🖼</span> <span className="rb-t">이미지</span></button>
                <button className="ghost" data-testid="ins-video" disabled={!loaded || !isLf} title="영상 삽입 — 정한 클립 범위 동안 위층에서 반복 재생" onClick={(e) => insertMedia('video', e)}><span className="rb-ic">🎬</span> <span className="rb-t">비디오</span></button>
                <button className="ghost" data-testid="ins-pad" disabled={!loaded || !isLf} title="빈 클립 삽입 — 고른 클립 음성 뒤에 N초 무음(그림은 이어지고 자막은 없음)" onClick={() => openPadPanel()}>▭ 빈 클립</button>
                <button className="ghost" data-testid="ins-lib" disabled={!loaded || !isLf} title="내 이미지·비디오 — 내 미디어 폴더에서 키워드로 찾아 넣기" onClick={() => openLib('media')}>🗂 내 미디어</button>
                <button className="ghost" data-testid="ins-sfx" disabled={!loaded || !isLf} title="효과음 — 효과음 폴더에서 키워드로 찾아 미리 듣고 넣기" onClick={() => openLib('sfx')}>🔊 효과음</button>
                <button className="ghost" data-testid="ins-audio" disabled={!loaded || !isLf} title="오디오 삽입 — 정한 클립 범위 동안 음악·효과음(반복 · 앞뒤 부드럽게). 영상 전체 배경음악은 ⚙ 채널편집 → 📁 폴더 → 🎵 배경음악" onClick={(e) => insertMedia('audio', e)}><span className="rb-ic">🎵</span> <span className="rb-t">오디오</span></button>
                <span className="hdiv" />
                <span className="ins-logo" data-testid="ins-bgm" title={`🎵 채널 배경음악 — 채널 「${presetName || ''}」의 모든 영상 전체에 낮게 깝니다(폴더면 대본마다 한 곡). 구간만 넣으려면 🎵 오디오`}>
                  <label className="chk"><input type="checkbox" data-testid="bgm-on" checked={!!bgmCfg.on} disabled={!presetName} onChange={(e) => (e.target.checked && !bgmCfg.path ? pickBgm(false) : saveBgm({ on: e.target.checked }))} />🎵 배경음악</label>
                  <button className="ghost" data-testid="bgm-file" disabled={!presetName} title={bgmCfg.path || '음악 파일 고르기'} onClick={() => pickBgm(false)}>{bgmCfg.path ? String(bgmCfg.path).split(/[\\/]/).pop() : '파일'}</button>
                  <button className="ghost" data-testid="bgm-dir" disabled={!presetName} title="폴더 — 대본마다 그 안의 한 곡" onClick={() => pickBgm(true)}>폴더</button>
                  <button className="ghost" data-testid="bgm-more" style={{ padding: "0 3px", minWidth: 0 }} disabled={!presetName} title={`🎵 배경음악 더 보기 — 깔 곳(지금 ${bgmCfg.scope === 'intro' ? '도입부만' : '전체'}) · 🤖 AI 선곡(${bgmCfg.ai && bgmIsDir ? '켬' : '끔'}) · 🔎 Pixabay 무료 음악 찾기`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setBgmMenu({ x: r.left, y: r.bottom + 4 }); }}>{bgmCfg.ai && bgmIsDir ? '🤖' : ''}{bgmCfg.scope === 'intro' ? '도입' : ''}▾</button>
                  <input className="nbox" data-testid="bgm-vol" type="number" style={{ width: 44 }} min="0" max="100" step="5" disabled={!bgmCfg.on} value={bgmCfg.volume} title="배경음악 음량 % (기본 15)" onChange={(e) => saveBgm({ volume: e.target.value })} /><span className="meta">%</span>
                </span>
                <span className="hdiv" />
                <span className="ins-logo" data-testid="ins-logo" title={stageLogo ? '🏷 이 대본의 로고 자리 — 로고 그림·크기·켜기는 ⚙ 채널편집 → 📁 폴더' : '이 채널은 로고가 꺼져 있습니다 — ⚙ 채널편집 → 📁 폴더 → 🏷 채널 로고'}>
                  <span className="meta">🏷 로고</span>
                  <select data-testid="logo-side" disabled={!loaded || !isLf} value={curLogoPos() ? 'free' : curLogoSide()} onChange={(e) => { if (e.target.value !== 'free') setLogoSide(e.target.value); }}
                    title="↗/↖ = 정해진 자리 · ① 칸에서 로고를 끌면 「✋ 직접 옮김」(이 대본만) — ↗/↖ 를 다시 고르면 제자리">
                    <option value="right">↗ 오른쪽 위</option><option value="left">↖ 왼쪽 위</option>
                    {curLogoPos() && <option value="free">✋ 직접 옮김</option>}</select>
                  <button className="ghost" data-testid="logo-pos-chan" disabled={!presetName || !isLf || !(curLogoPos() || logoCfg.pos)}
                    title={curLogoPos() ? '📌 채널 기본으로 — 이 대본에서 끌어 옮긴 로고 자리를 채널 기본 자리로 저장 — 이 채널의 모든 영상(.vrew·MP4)에 늘 그 자리' : (logoCfg.pos ? `📌✕ 채널 기본 자리 해제(지금 왼쪽에서 ${Math.round(logoCfg.pos.x * 100)}% · 위에서 ${Math.round(logoCfg.pos.y * 100)}%) — 기본(오른쪽 위)으로` : '① 칸에서 로고를 끌어 옮기면 켜집니다')}
                    onClick={() => saveChanLogoPos(curLogoPos() ? curLogoPos() : null)}>{curLogoPos() ? '📌' : '📌✕'}</button>
                  <span className="meta">크기</span>
                  <input className="nbox" data-testid="logo-size" type="number" min="4" max="40" step="1" style={{ width: 44 }} disabled={!presetName}
                    title="로고 크기 — 화면 너비 대비 % (4~40 · 기본 12) · 채널 값이라 ⚙ 채널편집의 크기와 늘 같고, 바꾸면 곧바로 저장됩니다"
                    value={logoCfg.size} onChange={(e) => setLogoSize(e.target.value)} onBlur={() => { if (!(Number(logoCfg.size) >= 4)) setLogoSize(12); }} /><span className="meta">%</span>
                  {!stageLogo && <span className="meta" data-testid="logo-off">{curLogoOver() && !curLogoOver().on ? '(이 대본 로고 뺌)' : '(이 채널 로고 꺼짐)'}</span>}
                  <select data-testid="logo-queue" disabled={!loaded || !isLf} value={(() => { const o = curLogoOver(); return !o ? 'chan' : o.on ? 'on' : 'off'; })()}
                    title="🏷 롱폼 큐에 올라온 대본 모두에 로고 넣기·빼기 — 채널 설정(⚙ 채널편집의 로고)은 그대로 · 채널에 로고 그림이 없으면 그림을 고르라고 묻습니다"
                    onChange={(e) => setQueueLogo(e.target.value)}>
                    <option value="chan">큐: 채널대로</option><option value="on">큐: 로고 넣기</option><option value="off">큐: 로고 빼기</option></select>
                </span>
              </span>
            );
  const ribFormat = () => (
              <CaptionToolbar fmt={capSelFmt()} pos={capSelPos()} active={!!capSel} label={capSelLabel()} panel={capSel ? capPanel : null}
                onPatch={(p) => applyCapFmt(p)} onClear={() => clearCapFmt(null)} onApplyAll={applyCapFmtAll} scope={capScope} onScope={setCapScope}
                onPanel={(p) => setCapPanel((cur) => (cur === p ? null : p))}
                onDone={() => { setCapSel(null); setCapPanel(null); }}
                onSaveDefault={saveCapDefault} />
            );
  const selOk = clipSelOk();

  // 🧭 메뉴 줄 2단계 — 옛 상시 묶음(rb-reader)의 단추를 탭으로: 대본 보기 → 자막 · 다운로드 → 제작 · 모니터 끄기·작성 기준·크레딧 → 도움말
  const ribMonitor = !feat('monitorOff') ? null : (<button className="ghost" data-testid="monitor-off" title="지금 바로 모니터만 끕니다 — PC 와 작업(음성·이미지·MP4·업로드)은 계속 돕니다. 키보드의 ScrollLock 키로도 됩니다(앱이 뒤에 있어도). 마우스·키보드를 건드리면 다시 켜집니다. 자기 전에 ⚡ 만들기를 누른 뒤 누르세요." onClick={async () => { const r = await api.monitorOff(); if (r && !r.ok) logline('✗ 모니터 끄기 실패 — ' + (r.error || '')); }}><span className="rb-ic">🌙</span> <span className="rb-t">모니터 끄기</span></button>);
  const ribDl = (<button className="ghost" data-testid="urldl-open" disabled={urlBusy} title="📥 다운로드 · STT — 🔗 링크(유튜브·틱톡·비메오 …)에서 오디오·영상을 최고 화질로 받고(선택: STT 전사) · 📂 내 파일에서 mp3 추출·STT 전사" onClick={() => openUrlDl('link')}><span className="rb-ic">📥</span> <span className="rb-t">다운로드</span></button>);
  const ribReaderBtn = (<button className="ghost" data-testid="reader-open" disabled={!loaded} title="대본 내용만 깔끔하게 읽기 — 문장을 눌러 바로 고치고, A4 PDF(한 장에 1·2·4·6·9쪽)로 뽑습니다" onClick={() => setReaderOpen(true)}><span className="rb-ic">📄</span> <span className="rb-t">대본 보기</span></button>);
  const ribGuide = (<button className="ghost" data-testid="guide-open-btn" title="프라이밍 기능을 빠짐없이 쓰는 대본(.md) 형식 — 내용과 파일 위치를 보여 줍니다(다른 사람·AI 에게 이 파일을 건네세요)" onClick={() => setGuideOpen(true)}><span className="rb-ic">📘</span> <span className="rb-t">작성 기준</span></button>);
  // ⚑ 마커 — 달기/지우기(고른 클립의 문장) · 모아 보기(목록 → 그 클립으로 이동)
  const [markerList, setMarkerList] = useState(null);   // { x, y } | null
  // 🎛 확대 및 회전(효과 ①) — 고른 클립이 든 그룹(여럿이면 각각)에 look.zoom·rot 을 적는다
  const [zrPanel, setZrPanel] = useState(null);   // { sn, gs:[그룹 번호], zoom, rot }
  const zrTimerRef = useRef(null);
  // 🎨 클립 배경색(효과 ②) — 맞추기(띠)·투명 PNG 바닥. 그림 그룹만 · 사람이 옮긴 자리(look.box)가 있으면 쓰이지 않는다
  const [bgPanel, setBgPanel] = useState(null);   // { sn, gs, color('' = 없음), boxed }
  const bgTimerRef = useRef(null);
  // 🔉 볼륨 조절(효과 ④) — 고른 클립이 든 **문장**의 음성 배율(0~200%) · 음성은 .vrew 를 만들 때 구워진다
  const [volPanel, setVolPanel] = useState(null);   // { sn, items, pct, n }
  const volTimerRef = useRef(null);
  function openVolPanel() {
    if (!clipSelOk()) { setStatus('🔉 볼륨을 줄 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum; const items = []; const seen = new Set();
    for (const it of capSel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    const s0 = capSentence(sn, items[0].groupNum, items[0].sentIdx);
    setVolPanel({ sn, items, n: items.length, pct: Math.round(((s0 && s0.vl != null) ? s0.vl : 1) * 100) });
  }
  function volChange(pct) {
    setVolPanel((p) => (p ? { ...p, pct } : p));
    if (volTimerRef.current) clearTimeout(volTimerRef.current);
    const sel = volPanel; if (!sel) return;
    volTimerRef.current = setTimeout(async () => {
      try { const r = await api.clipVolume({ shortsNum: sel.sn, items: sel.items, vol: pct / 100 }); if (r && r.dto) setDto(r.dto); setStatus(r && r.ok ? `🔉 볼륨 ${pct}% — 문장 ${r.count}개 (Ctrl+Z 되돌리기)` : '⚠ ' + ((r && r.error) || '볼륨 실패')); }
      catch (e) { logline('볼륨 오류: ' + e.message); setStatus('⚠ ' + e.message); }
    }, 250);
  }
  // 🎞 필터(효과 ③) — 그림 그룹 · 프리셋 9종 + 없음
  // 🎬 화면 전환(효과 ⑥) — 고른 클립이 든 그룹의 그림이 앞 그림에서 바뀌는 자리 · MP4 에만 들어간다(.vrew 는 담지 못한다)
  const [trPanel, setTrPanel] = useState(null);   // { sn, gs, type, sec }
  function openTransPanel() {
    if (!clipSelOk()) { setStatus('◐ 전환을 줄 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum;
    const gs = [...new Set(capSel.items.map((x) => x.groupNum))].sort((x, y) => x - y);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const c = pr ? pr.cuts.find((x) => x.num === gs[0]) : null;
    const lk = VLook.normLook(c && c.look);
    setTrPanel({ sn, gs, type: (lk.trans && lk.trans.type) || '', sec: (lk.trans && lk.trans.sec) || CEff.TRANS_SEC.def });
  }
  async function transChange(type, sec) {
    setTrPanel((p) => (p ? { ...p, type, sec } : p));
    const sel = trPanel; if (!sel) return;
    for (const g of sel.gs) await setGroupLook(sel.sn, g, { trans: type ? { type, sec } : null });
  }
  // 🌗 화면 테마(다크 · 보라 · 라이트) — <html data-theme> + localStorage 'priming-theme'(index.html 이 시작 때 읽는다)
  const [themeId, setThemeId] = useState(() => { const t = document.documentElement.getAttribute('data-theme'); return t === 'purple' || t === 'light' ? t : 'dark'; });
  function cycleTheme() {
    const next = ({ dark: 'purple', purple: 'light', light: 'dark' })[themeId] || 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('priming-theme', next); } catch (_) {}
    setThemeId(next);
  }
  const [flPanel, setFlPanel] = useState(null);   // { sn, gs, id, video }
  function openFilterPanel() {
    if (!clipSelOk()) { setStatus('🎞 필터를 줄 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum;
    const gs = [...new Set(capSel.items.map((x) => x.groupNum))].sort((x, y) => x - y);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const c = pr ? pr.cuts.find((x) => x.num === gs[0]) : null;
    const lk = VLook.normLook(c && c.look);
    setFlPanel({ sn, gs, id: lk.filter || '', video: !!(c && c.videoPath) });
  }
  async function pickFilter(id) {
    setFlPanel((p) => (p ? { ...p, id } : p));
    const sel = flPanel; if (!sel) return;
    for (const g of sel.gs) await setGroupLook(sel.sn, g, { filter: id || '' });
  }
  function openBgPanel() {
    if (!clipSelOk()) { setStatus('🎨 배경색을 줄 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum;
    const gs = [...new Set(capSel.items.map((x) => x.groupNum))].sort((x, y) => x - y);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const c = pr ? pr.cuts.find((x) => x.num === gs[0]) : null;
    const lk = VLook.normLook(c && c.look);
    setBgPanel({ sn, gs, color: lk.bg || '', boxed: !!lk.box, video: !!(c && c.videoPath) });
  }
  function bgChange(color) {
    setBgPanel((p) => (p ? { ...p, color } : p));
    if (bgTimerRef.current) clearTimeout(bgTimerRef.current);
    const sel = bgPanel; if (!sel) return;
    bgTimerRef.current = setTimeout(async () => { for (const g of sel.gs) await setGroupLook(sel.sn, g, { bg: color || '' }); }, 250);
  }
  function openZoomRot() {
    if (!clipSelOk()) { setStatus('🎛 확대·회전을 줄 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum;
    const gs = [...new Set(capSel.items.map((x) => x.groupNum))].sort((x, y) => x - y);
    const pr = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const c = pr ? pr.cuts.find((x) => x.num === gs[0]) : null;
    const lk = VLook.normLook(c && c.look);
    setZrPanel({ sn, gs, zoom: lk.zoom || 100, rot: lk.rot || 0 });
  }
  function zrChange(patch) {
    setZrPanel((p) => (p ? { ...p, ...patch } : p));
    if (zrTimerRef.current) clearTimeout(zrTimerRef.current);
    const sel = zrPanel; if (!sel) return;
    const next = { zoom: sel.zoom, rot: sel.rot, ...patch };
    zrTimerRef.current = setTimeout(async () => {   // 슬라이더를 끄는 동안 매번 보내지 않는다
      for (const g of sel.gs) await setGroupLook(sel.sn, g, { zoom: next.zoom, rot: next.rot });
    }, 250);
  }
  // 📋 효과 템플릿 — 그림 효과 + 문장 소리 효과를 이름 붙여 저장하고 다른 클립에 한 번에 입힌다(core/templates · main tpl-*)
  const [tplPanel, setTplPanel] = useState(null);   // { list, name, sn, items, n, busy, msg }
  async function openTpl() {
    let sn = null, items = [];
    if (clipSelOk()) { sn = capSel.shortsNum; const seen = new Set(); for (const it of capSel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } } }
    setClipMenu(null); setClipCtx(null);
    setTplPanel({ list: [], name: '', sn, items, n: items.length, busy: true, msg: '' });
    try { const r = await api.tplList(); setTplPanel((p) => (p ? { ...p, list: (r && r.list) || [], busy: false } : p)); } catch (e) { setTplPanel((p) => (p ? { ...p, busy: false, msg: '⚠ ' + e.message } : p)); }
  }
  async function tplSave() {
    const p = tplPanel; if (!p || p.busy) return;
    if (!p.items.length) { setTplPanel({ ...p, msg: '⚠ 템플릿으로 저장할 클립을 먼저 고르세요(고른 첫 클립의 효과를 저장합니다)' }); return; }
    setTplPanel({ ...p, busy: true, msg: '' });
    try { const r = await api.tplSave({ shortsNum: p.sn, items: p.items, name: p.name }); setTplPanel((q) => (q ? { ...q, busy: false, list: (r && r.list) || q.list, name: r && r.ok ? '' : q.name, msg: r && r.ok ? '✓ ' + (r.replaced ? '같은 이름을 덮어썼습니다' : '저장했습니다') : '⚠ ' + ((r && r.error) || '실패') } : q)); }
    catch (e) { setTplPanel((q) => (q ? { ...q, busy: false, msg: '⚠ ' + e.message } : q)); }
  }
  async function tplApply(id) {
    const p = tplPanel; if (!p || p.busy) return;
    if (!p.items.length) { setTplPanel({ ...p, msg: '⚠ 입힐 클립을 먼저 고르세요' }); return; }
    setTplPanel({ ...p, busy: true, msg: '' });
    try { const r = await api.tplApply({ shortsNum: p.sn, items: p.items, id }); if (r && r.dto) setDto(r.dto); setTplPanel((q) => (q ? { ...q, busy: false, msg: r && r.ok ? `✓ 그룹 ${r.groups}개 · 문장 ${r.sentences}개에 입혔습니다 (Ctrl+Z 되돌리기)` : '⚠ ' + ((r && r.error) || '실패') } : q)); }
    catch (e) { setTplPanel((q) => (q ? { ...q, busy: false, msg: '⚠ ' + e.message } : q)); }
  }
  async function tplDelete(id) {
    const p = tplPanel; if (!p) return;
    try { const r = await api.tplDelete({ id }); setTplPanel((q) => (q ? { ...q, list: (r && r.list) || q.list, msg: r && r.ok ? '✓ 지웠습니다' : '⚠ ' + ((r && r.error) || '실패') } : q)); } catch (e) { setTplPanel((q) => (q ? { ...q, msg: '⚠ ' + e.message } : q)); }
  }
  // 🎞 영상 장면 전환 찾기 — 그룹 영상에서 전환 시각을 찾아 보여 주고(찾기만) 원하면 그 클립에 ⚑ 마커(core/scene-detect · main video-scenes)
  const [scenePanel, setScenePanel] = useState(null);   // { sn, groupNum, th, busy, res, err }
  function openSceneFind(pre) {
    let sn, groupNum;
    if (pre && pre.sn != null) { sn = pre.sn; groupNum = pre.groupNum; }
    else { if (!clipSelOk()) { setStatus('🎞 영상이 있는 그룹의 클립을 먼저 고르세요'); return; } const it = [...capSel.items].sort((x, y) => x.n - y.n)[0]; sn = capSel.shortsNum; groupNum = it.groupNum; }
    setClipMenu(null); setClipCtx(null);
    const pj = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const cut = pj ? pj.cuts.find((x) => x.num === groupNum) : null;
    if (!cut || !cut.videoPath) { setStatus('🎞 G' + groupNum + ' 에는 영상이 없습니다 — 영상이 있는 그룹의 클립을 고르세요'); return; }
    setScenePanel({ sn, groupNum, th: 0.35, busy: false, res: null, err: '' });
  }
  async function sceneRun(mark) {
    const p = scenePanel; if (!p || p.busy) return;
    setScenePanel({ ...p, busy: true, err: '' });
    try {
      const r = await api.videoScenes({ shortsNum: p.sn, groupNum: p.groupNum, threshold: p.th, mark: !!mark });
      if (r && r.dto) setDto(r.dto);
      if (r && r.ok) { setScenePanel({ ...p, busy: false, res: r, err: '' }); if (mark) setStatus(r.marked ? '⚑ 장면 전환이 든 클립 ' + r.marked + '개에 마커를 달았습니다 (Ctrl+Z 되돌리기)' : '마커를 달 클립이 없습니다(전환이 음성이 있는 문장 시간 밖)'); }
      else setScenePanel({ ...p, busy: false, err: (r && r.error) || '찾지 못했습니다' });
    } catch (e) { setScenePanel({ ...p, busy: false, err: e.message }); }
  }
  // 🗂 내 미디어 · 🔊 효과음 — 폴더를 키워드로 찾아 고른 클립 구간에 넣는다(core/media-lib · main lib-search · 넣기는 기존 overlay-op add)
  const [libPanel, setLibPanel] = useState(null);   // { lib, q, res, busy, sn, a, b, playing }
  const libAudioRef = useRef(null);
  const libTimerRef = useRef(null);
  async function libLoad(lib, q, refresh) {
    try { const r = await api.libSearch({ lib, query: q, refresh: !!refresh }); setLibPanel((p) => (p && p.lib === lib ? { ...p, res: r, busy: false } : p)); }
    catch (e) { setLibPanel((p) => (p ? { ...p, res: { ok: false, error: e.message }, busy: false } : p)); }
  }
  function openLib(lib) {
    if (!clipSelOk()) { setStatus((lib === 'sfx' ? '🔊 효과음' : '🗂 내 미디어') + '를 넣을 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const ns = capSel.items.map((x) => x.n);
    setLibPanel({ lib, q: '', res: null, busy: true, sn: capSel.shortsNum, a: Math.min(...ns), b: Math.max(...ns), playing: '' });
    libLoad(lib, '', true);
  }
  function libQuery(q) {
    setLibPanel((p) => (p ? { ...p, q, busy: true } : p));
    if (libTimerRef.current) clearTimeout(libTimerRef.current);
    const lib = libPanel && libPanel.lib; libTimerRef.current = setTimeout(() => libLoad(lib, q, false), 250);
  }
  function libPlay(it) {
    try { if (libAudioRef.current) { libAudioRef.current.pause(); libAudioRef.current = null; } } catch (_) {}
    setLibPanel((p) => {
      if (!p) return p;
      if (p.playing === it.path) return { ...p, playing: '' };
      const au = new Audio(media(it.path)); au.onended = () => setLibPanel((q) => (q ? { ...q, playing: '' } : q)); au.play().catch(() => {}); libAudioRef.current = au;
      return { ...p, playing: it.path };
    });
  }
  async function libInsert(it) {
    const p = libPanel; if (!p) return;
    try { if (libAudioRef.current) { libAudioRef.current.pause(); libAudioRef.current = null; } } catch (_) {}
    const r = await overlayOp({ shortsNum: p.sn, op: 'add', file: it.path });
    if (r && r.ok && r.id) { await insRange(p.sn, r.id, p.a, p.b); setStatus((p.lib === 'sfx' ? '🔊 ' : '🗂 ') + it.name + ' 을(를) 고른 클립 구간에 넣었습니다 (Ctrl+Z 되돌리기)'); setLibPanel(null); }
  }
  // 🕳 정지 워드·빈 워드 삽입 — 문장 음성의 어절 경계에 N초 무음(새 WAV · 글 불변 · main `clip-pause-word`)
  const [wpPanel, setWpPanel] = useState(null);   // { sn, groupNum, sentIdx, kind, pos:'word'|'start'|'end', at, sec, hasWord, hasWb, busy, num }
  function openWordPause(kind, pre) {
    let sn, groupNum, sentIdx, at = null;
    if (pre) { ({ sn, groupNum, sentIdx, at } = pre); }
    else {
      if (!clipSelOk()) { setStatus('❄ 정지 워드를 넣을 클립을 먼저 고르세요'); return; }
      const it = [...capSel.items].sort((x, y) => x.n - y.n)[0];
      sn = capSel.shortsNum; groupNum = it.groupNum; sentIdx = it.sentIdx;
      if (capSel.mode === 'chars' && capSel.items[0] && capSel.items[0].from != null) at = capSel.items[0].from;
    }
    setClipMenu(null); setClipCtx(null);
    const s = capSentence(sn, groupNum, sentIdx);
    if (!s || !s.audio) { setStatus('❄ 이 문장은 음성이 없습니다 — 음성을 먼저 만드세요'); return; }
    setWpPanel({ sn, groupNum, sentIdx, kind, pos: at != null ? 'word' : 'start', at, sec: kind === 'blank' ? 0.3 : 1, hasWord: at != null, hasWb: Array.isArray(s.wb), busy: false, num: s.num });
  }
  useEffect(() => { const h = (e) => { const d = e.detail || {}; openWordPause(d.kind || 'pause', d); }; window.addEventListener('pm-word-pause', h); return () => window.removeEventListener('pm-word-pause', h); });
  async function wordPauseRun() {
    const p = wpPanel; if (!p || p.busy) return;
    const at = p.pos === 'start' ? 0 : p.pos === 'end' ? 1e9 : p.at;
    setWpPanel({ ...p, busy: true });
    try {
      const r = await api.clipPauseWord({ shortsNum: p.sn, groupNum: p.groupNum, sentIdx: p.sentIdx, at, sec: p.sec, kind: p.kind });
      if (r && r.dto) setDto(r.dto);
      if (r && r.ok) { setStatus((p.kind === 'blank' ? '⋯ 빈 워드 ' : '❄ 정지 워드 ') + r.sec + '초 — 소리에 무음이 끼었습니다 (Ctrl+Z 되돌리기)'); setWpPanel(null); }
      else { setStatus('⚠ ' + ((r && r.error) || '넣지 못했습니다')); setWpPanel({ ...p, busy: false }); }
    } catch (e) { setStatus('⚠ ' + e.message); setWpPanel({ ...p, busy: false }); }
  }
  // 🕳 빈 클립 삽입 — 고른 클립들 맨 뒤 문장 음성 뒤에 N초 무음(s.padAfter · 합치는 곳은 pausePlanOf 한 곳)
  const [padPanel, setPadPanel] = useState(null);   // { sn, items, sec, cur, num, busy }
  function openPadPanel(pre) {
    let sn, items, lastIt;
    if (pre && pre.sn != null) { sn = pre.sn; items = [{ groupNum: pre.groupNum, sentIdx: pre.sentIdx }]; lastIt = items[0]; }
    else {
      if (!clipSelOk()) { setStatus('▭ 빈 클립을 넣을 위치의 클립을 먼저 고르세요'); return; }
      sn = capSel.shortsNum; items = capSel.items.map((it) => ({ groupNum: it.groupNum, sentIdx: it.sentIdx }));
      lastIt = [...capSel.items].sort((x, y) => x.n - y.n)[capSel.items.length - 1];
    }
    setClipMenu(null); setClipCtx(null);
    const s = capSentence(sn, lastIt.groupNum, lastIt.sentIdx);
    setPadPanel({ sn, items, sec: SCards.PAD.def, cur: (s && s.pa) || 0, num: s ? s.num : null, busy: false, sound: !!(s && s.audio) });
  }
  useEffect(() => { const h = (e) => openPadPanel(e.detail); window.addEventListener('pm-open-pad', h); return () => window.removeEventListener('pm-open-pad', h); });
  async function padApply(mode, sec) {
    const p = padPanel; if (!p || p.busy) return;
    setPadPanel({ ...p, busy: true });
    try {
      const r = await api.clipPad({ shortsNum: p.sn, items: p.items, sec, mode });
      if (r && r.dto) setDto(r.dto);
      if (r && r.ok) { setStatus(r.sec > 0 ? `▭ 컷${p.num} 뒤 빈 클립 ${r.sec}초 (Ctrl+Z 되돌리기)` : '▭ 빈 클립을 지웠습니다 (Ctrl+Z 되돌리기)'); setPadPanel({ ...p, busy: false, cur: r.sec }); }
      else { setStatus('⚠ ' + ((r && r.error) || '빈 클립을 넣지 못했습니다')); setPadPanel({ ...p, busy: false }); }
    } catch (e) { setStatus('⚠ ' + e.message); setPadPanel({ ...p, busy: false }); }
  }
  // 🔇 기본 노이즈 줄이기 — 문장 소리에 afftdn(약·중·강) 굽기 · main `clip-denoise`
  const [dnPanel, setDnPanel] = useState(null);   // { sn, items, level, n }
  function openDenoise() {
    if (!clipSelOk()) { setStatus('🔇 노이즈를 줄일 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const sn = capSel.shortsNum; const items = []; const seen = new Set();
    for (const it of capSel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    const s0 = capSentence(sn, items[0].groupNum, items[0].sentIdx);
    setDnPanel({ sn, items, n: items.length, level: (s0 && s0.dn) || 0 });
  }
  async function denoiseSet(level) {
    const p = dnPanel; if (!p) return;
    setDnPanel({ ...p, level });
    try { const r = await api.clipDenoise({ shortsNum: p.sn, items: p.items, level }); if (r && r.dto) setDto(r.dto); setStatus(r && r.ok ? `🔇 노이즈 줄이기 ${level ? CEff.DENOISE[level].label : '끔'} — 문장 ${r.count}개 (Ctrl+Z 되돌리기)` : '⚠ ' + ((r && r.error) || '실패')); }
    catch (e) { setStatus('⚠ ' + e.message); }
  }
  // 🅣 글 삽입 — 투명 PNG 한 장으로 그려 그림 위층(overlay-op add)으로 넣는다(core/text-overlay · 새 트랙·렌더 규칙 없음)
  const [textIns, setTextIns] = useState(null);   // { presetId, o:{text,size,color,bold,box,shadow,pos}, sn, a, b, busy }
  const textCvRef = useRef(null);
  function drawTextPng(cv, o) {
    const ctx = cv.getContext('2d'); cv.width = TxO.W; cv.height = TxO.H; ctx.clearRect(0, 0, TxO.W, TxO.H);
    const font = (o.bold ? '700 ' : '400 ') + o.size + 'px "Pretendard","Malgun Gothic",sans-serif';
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const L = TxO.layout(o, (s) => ctx.measureText(s).width); if (!L) return false;
    if (o.box) { ctx.fillStyle = o.box; ctx.beginPath(); const r = Math.round(o.size * 0.25), b = L.box; ctx.moveTo(b.x + r, b.y); ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r); ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r); ctx.arcTo(b.x, b.y + b.h, b.x, b.y, r); ctx.arcTo(b.x, b.y, b.x + b.w, b.y, r); ctx.closePath(); ctx.fill(); }
    if (o.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = Math.round(o.size * 0.12); ctx.shadowOffsetY = Math.round(o.size * 0.04); }
    ctx.fillStyle = o.color;
    L.lines.forEach((ln, i) => ctx.fillText(ln, L.textX, L.textY0 + i * L.lh));
    return true;
  }
  function openTextIns(presetId) {
    if (!clipSelOk()) { setStatus('T 글을 넣을 클립을 먼저 고르세요'); return; }
    setClipMenu(null); setClipCtx(null);
    const ns = capSel.items.map((x) => x.n);
    setTextIns({ presetId, o: TxO.norm({ text: '' }, presetId), sn: capSel.shortsNum, a: Math.min(...ns), b: Math.max(...ns), busy: false });
  }
  async function textInsRun() {
    const cur = textIns; if (!cur || cur.busy) return;
    const cv = document.createElement('canvas');
    if (!drawTextPng(cv, cur.o)) { setStatus('T 넣을 글을 적으세요'); return; }
    setTextIns({ ...cur, busy: true });
    try {
      const s = await api.textPngSave({ dataUrl: cv.toDataURL('image/png'), name: TxO.fileNameOf(cur.o.text) });
      if (!s || !s.ok) { setStatus('⚠ ' + ((s && s.error) || '글 그림을 저장하지 못했습니다')); setTextIns({ ...cur, busy: false }); return; }
      const r = await overlayOp({ shortsNum: cur.sn, op: 'add', file: s.path });
      if (r && r.ok && r.id) { await insRange(cur.sn, r.id, cur.a, cur.b); setStatus('T 글을 위층으로 넣었습니다 — ① 칸에서 끌어 자리·크기를 바꿀 수 있습니다 (Ctrl+Z 되돌리기)'); setTextIns(null); }
      else setTextIns({ ...cur, busy: false });
    } catch (e) { setStatus('⚠ ' + e.message); setTextIns({ ...cur, busy: false }); }
  }
  useEffect(() => { if (textIns && textCvRef.current) drawTextPng(textCvRef.current, textIns.o); }, [textIns]);
  // 🌐 AI 자막 교정(제안만) · 번역(SRT) — core/ai-subtitle · main `ai-proof`·`ai-translate`
  const [aiProof, setAiProof] = useState(null);   // { busy, error, items:[{...제안, on, done}], asked, dropped, sn }
  const [aiTr, setAiTr] = useState(null);   // { lang, busy, res }
  async function aiProofRun() {
    const sn = (capSel && capSel.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum) || 1;
    const items = (clipSelOk() ? capSel.items : []).map((it) => ({ groupNum: it.groupNum, sentIdx: it.sentIdx }));
    setAiProof({ busy: true, error: '', items: [], sn });
    try {
      const r = await api.aiProof({ shortsNum: sn, items });
      if (!r || !r.ok) { setAiProof({ busy: false, error: (r && r.error) || '교정하지 못했습니다', items: [], sn }); return; }
      setAiProof({ busy: false, error: '', items: r.proposals.map((p) => ({ ...p, on: true, done: false })), asked: r.asked, dropped: r.dropped, sn });
    } catch (e) { setAiProof({ busy: false, error: e.message, items: [], sn }); }
  }
  async function aiProofApply() {
    const cur = aiProof; if (!cur) return;
    let ok = 0;
    for (const it of cur.items) {
      if (!it.on || it.done) continue;
      try { const r = await api.editSentences({ shortsNum: cur.sn, groupNum: it.groupNum, sentIdx: it.sentIdx, count: 1, text: it.after }); if (r && r.ok) { ok++; it.done = true; if (r.dto) setDto(r.dto); } } catch (e) { logline('AI 교정 적용 오류: ' + e.message); }
    }
    setAiProof({ ...cur, items: [...cur.items] }); setStatus('✓ AI 교정 ' + ok + '개 적용(Ctrl+Z 되돌리기) — 고친 문장의 음성은 다시 만드세요');
  }
  async function dualSet(lang, srt) {
    const cur = aiTr; if (!cur) return;
    const sn = (capSel && capSel.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum) || 1;
    try { const r = await api.setDualSub({ shortsNum: sn, lang, path: srt }); if (r && r.dto) setDto(r.dto); setStatus(r && r.ok ? (lang ? '🌐 이중 자막을 켰습니다 — 유튜브 MP4 에 첫 자막 아래 둘째 줄로 굽습니다 (Ctrl+Z 되돌리기)' : '🌐 이중 자막을 껐습니다') : '⚠ ' + ((r && r.error) || '실패')); }
    catch (e) { setStatus('⚠ ' + e.message); }
  }
  async function aiTrRun() {
    const cur = aiTr; if (!cur || cur.busy) return;
    const sn = (capSel && capSel.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum) || 1;
    setAiTr({ ...cur, busy: true, res: null });
    try { const r = await api.aiTranslate({ shortsNum: sn, lang: cur.lang }); setAiTr({ ...cur, busy: false, res: r }); }
    catch (e) { setAiTr({ ...cur, busy: false, res: { ok: false, error: e.message } }); }
  }
  // 🎤 마이크로 녹음해서 덮어쓰기(v1.0.51 · 로이 2026-11-17) — MediaRecorder → rec-save(임시 파일) → 이미 있는 clip-voice-overwrite(path)
  //   창에 그 클립(문장) 글을 크게 보여 주고 · 「덮어쓰고 다음 클립」으로 대본을 이어서 녹음한다 · Space = 녹음/정지 · Enter = 덮어쓰고 다음 · Esc = 닫기
  // 작업창에 보이는 클립 번호(② 줄 번호) — 한 문장이 여러 클립(줄)이면 「클립 7~8」 · DTO 문장에는 번호가 없다(v1.0.51~53 창 제목이 「컷」만 보였다)
  function clipLabel(sn, groupNum, sentIdx) {
    const PL = linesMap.get(sn); const ls = PL ? PL.list.filter((x) => x.groupNum === groupNum && x.sentIdx === sentIdx) : [];
    return ls.length ? '클립 ' + ls[0].n + (ls.length > 1 ? '~' + ls[ls.length - 1].n : '') : '클립';
  }
  function recInfo(sn, groupNum, sentIdx) {
    const s = capSentence(sn, groupNum, sentIdx);
    return { sn, groupNum, sentIdx, lbl: clipLabel(sn, groupNum, sentIdx), text: s ? String(s.text || '') : '', own: !!(s && s.ow) };
  }
  function recStopMeter() {
    const r = recRef.current;
    try { if (r.raf) cancelAnimationFrame(r.raf); } catch (_) {} r.raf = 0;
    try { if (r.ac) r.ac.close(); } catch (_) {} r.ac = null;
    if (recLevelRef.current) recLevelRef.current.style.width = '0%';
  }
  function recCleanup() {
    const r = recRef.current;
    try { if (r.timer) clearInterval(r.timer); } catch (_) {} r.timer = null;
    if (r.mr) { r.mr.onstop = null; try { if (r.mr.state !== 'inactive') r.mr.stop(); } catch (_) {} } r.mr = null;
    try { if (r.stream) r.stream.getTracks().forEach((t) => t.stop()); } catch (_) {} r.stream = null;
    recStopMeter(); r.blob = null; r.chunks = [];
    setRecPanel((p) => { if (p && p.url) { try { URL.revokeObjectURL(p.url); } catch (_) {} } return p; });
  }
  function recClose() { recCleanup(); setRecPanel(null); }
  // 고른 클립 → 문장 목록(대본 순서 · 같은 문장의 여러 줄은 하나) — 여러 클립 녹음·핸드폰 받기의 차례(v1.0.54)
  function selSents(sel) {
    const out = []; const seen = new Set();
    for (const it of [...((sel && sel.items) || [])].sort((a, b) => a.n - b.n)) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); out.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    return out;
  }
  function openRec() {
    if (!clipSelOk()) { setStatus('🎤 녹음해서 덮어쓸 클립을 먼저 고르세요'); return; }
    // 여러 클립(문장)을 골랐으면 그 문장들을 차례로 녹음한다(v1.0.54 · 로이 「6·7번을 고르면 작동 안 한다」)
    const q = selSents(capSel);
    setClipMenu(null); setClipCtx(null);
    if (playerOpen) stopPlayer();
    const it = q[0];
    setRecPanel({ ...recInfo(capSel.shortsNum, it.groupNum, it.sentIdx), st: 'idle', secs: 0, url: '', err: '', note: '', queue: q.length > 1 ? q : null, qi: 0 });
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (_) {}   // 리본 단추에 초점이 남으면 Space 가 그 단추를 다시 누른다
  }
  async function recStart() {
    const r = recRef.current; recCleanup();
    if (playerOpen) stopPlayer();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false } });
      r.stream = stream; r.chunks = []; r.blob = null;
      // 소리 크기 막대 — 마이크가 실제로 소리를 받는지 눈으로 본다
      try {
        const ac = new (window.AudioContext || window.webkitAudioContext)(); r.ac = ac;
        const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize);
        const tick = () => {
          an.getFloatTimeDomainData(buf); let m = 0; for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > m) m = v; }
          const db = m > 0 ? 20 * Math.log10(m) : -100;
          if (recLevelRef.current) recLevelRef.current.style.width = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
          r.raf = requestAnimationFrame(tick);
        };
        r.raf = requestAnimationFrame(tick);
      } catch (_) {}
      const mr = new MediaRecorder(stream); r.mr = mr;
      mr.ondataavailable = (e) => { if (e.data && e.data.size) r.chunks.push(e.data); };
      mr.onstop = () => {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {} r.stream = null; recStopMeter();
        const blob = new Blob(r.chunks, { type: mr.mimeType || 'audio/webm' }); const has = blob.size > 100; r.blob = has ? blob : null;
        setRecPanel((p) => (p ? { ...p, st: has ? 'done' : 'idle', url: has ? URL.createObjectURL(blob) : '', err: has ? '' : '녹음된 소리가 없습니다' } : p));
      };
      mr.start(250);
      r.timer = setInterval(() => setRecPanel((p) => (p && p.st === 'rec' ? { ...p, secs: p.secs + 1 } : p)), 1000);
      setRecPanel((p) => (p ? { ...p, st: 'rec', secs: 0, url: '', err: '', note: '' } : p));
    } catch (e) {
      recCleanup();
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      const none = e && (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError');
      setRecPanel((p) => (p ? { ...p, st: 'idle', err: denied ? '마이크를 쓸 수 없습니다 — Windows 설정 → 개인 정보 및 보안 → 마이크 에서 「데스크톱 앱이 마이크에 액세스하도록 허용」을 켜 주세요' : none ? '연결된 마이크가 없습니다 — 마이크를 꽂은 뒤 다시 누르세요' : '마이크를 쓸 수 없습니다 — ' + ((e && e.message) || e) } : p));
    }
  }
  function recStop() { const r = recRef.current; try { if (r.timer) clearInterval(r.timer); } catch (_) {} r.timer = null; try { if (r.mr && r.mr.state !== 'inactive') r.mr.stop(); } catch (_) {} }
  // 다음 클립(문장) — ② 목록 줄 순서에서 지금 문장 다음의 첫 줄 · 없으면 null
  function recNextLine(p) {
    const PL = linesMap.get(p.sn); if (!PL || !PL.list.length) return null;
    let last = -1; PL.list.forEach((x, i) => { if (x.groupNum === p.groupNum && x.sentIdx === p.sentIdx) last = i; });
    if (last < 0) return null;
    for (let i = last + 1; i < PL.list.length; i++) { const x = PL.list[i]; if (x.groupNum !== p.groupNum || x.sentIdx !== p.sentIdx) return x; }
    return null;
  }
  function recGoNext(p, note) {
    recCleanup();
    if (p.queue) {   // 고른 클립 차례 — 선택은 그대로 두고 커서만 옮긴다
      const qi = (p.qi || 0) + 1; const nx = p.queue[qi];
      if (!nx) { setRecPanel(null); setStatus((note ? note + ' — ' : '🎤 ') + `고른 클립 ${p.queue.length}개를 다 돌았습니다`); return; }
      const l = lineOfSent(p.sn, nx.groupNum, nx.sentIdx);
      if (l) { userCursor({ shortsNum: p.sn, n: l.n }); setTimeout(() => { const e = [...document.querySelectorAll('.sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 0); }
      setRecPanel({ ...recInfo(p.sn, nx.groupNum, nx.sentIdx), st: 'idle', secs: 0, url: '', err: '', note: note || '', queue: p.queue, qi });
      return;
    }
    const l = recNextLine(p);
    if (!l) { setRecPanel(null); setStatus(note ? note + ' — 마지막 클립입니다' : '🎤 마지막 클립입니다'); return; }
    userCursor({ shortsNum: p.sn, n: l.n });
    setCapSel({ shortsNum: p.sn, mode: 'lines', items: [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: l.n });
    setTimeout(() => { const e = [...document.querySelectorAll('.sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 0);
    setRecPanel({ ...recInfo(p.sn, l.groupNum, l.sentIdx), st: 'idle', secs: 0, url: '', err: '', note: note || '' });
  }
  async function recApply(goNext) {
    const p = recPanel; const r = recRef.current; if (!p || !r.blob || p.st !== 'done') return;
    setRecPanel({ ...p, st: 'busy' });
    try {
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      const sv = await api.recSave({ bytes: buf });
      if (!sv || !sv.ok) { setRecPanel({ ...p, st: 'done', err: (sv && sv.error) || '저장하지 못했습니다' }); return; }
      const o = await api.clipVoiceOverwrite({ shortsNum: p.sn, items: [{ groupNum: p.groupNum, sentIdx: p.sentIdx }], path: sv.path, fromMic: true });
      if (o && o.dto) setDto(o.dto);
      if (!(o && o.ok)) { setRecPanel({ ...p, st: 'done', err: (o && o.error) || '덮어쓰지 못했습니다' }); return; }
      const msg = `🎤 ${p.lbl} 내 녹음으로 덮어씀 (${o.dur.toFixed(1)}초${o.trimmed > 0.05 ? ` · 앞뒤 무음 ${o.trimmed.toFixed(1)}초 자름` : ''} · Ctrl+Z 되돌리기)`;
      setStatus(msg);
      if (goNext) recGoNext(p, msg); else recClose();
    } catch (e) { setRecPanel({ ...p, st: 'done', err: e.message }); }
  }
  // 창이 열려 있는 동안 키: Space = 녹음/정지 · Enter = 덮어쓰고 다음 · Esc = 닫기(작업창 키는 anyModal 로 멈춘다)
  const recKeyRef = useRef(null);
  recKeyRef.current = (e) => {
    if (!recPanel || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target && e.target.tagName;
    if (e.key === 'Escape') { e.preventDefault(); if (recPanel.st !== 'busy') recClose(); return; }
    if (e.key === ' ' && tag !== 'AUDIO') { e.preventDefault(); e.stopPropagation(); if (e.repeat) return; if (recPanel.st === 'rec') recStop(); else if (recPanel.st !== 'busy') recStart(); return; }
    if (e.key === 'Enter' && tag !== 'BUTTON' && recPanel.st === 'done') { e.preventDefault(); recApply(true); }
  };
  useEffect(() => {
    if (!recPanel) return undefined;
    const h = (e) => recKeyRef.current && recKeyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [!!recPanel]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { try { recCleanup(); } catch (_) {} }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // 📱 핸드폰에서 받기(v1.0.53 · 로이 2026-11-17) — main 이 같은 Wi-Fi 에 페이지를 열고(QR) 핸드폰이 녹음을 올리면 고른 클립 음성이 된다(덮어쓰기 한 길)
  //   받을 때마다 다음 클립으로(끄기 가능) · ◀ ▶ 로 받을 클립을 옮김 · 창을 닫으면 서버도 닫힌다
  function selectClipLine(sn, l) {
    userCursor({ shortsNum: sn, n: l.n });
    setCapSel({ shortsNum: sn, mode: 'lines', items: [{ n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to }], anchorN: l.n });
    setTimeout(() => { const e = [...document.querySelectorAll('.sent[data-ln="' + l.n + '"]')].find((x) => x.offsetParent !== null); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 0);
  }
  function lineOfSent(sn, groupNum, sentIdx) { const PL = linesMap.get(sn); return PL ? PL.list.find((x) => x.groupNum === groupNum && x.sentIdx === sentIdx) || null : null; }
  async function openPhone() {
    if (!clipSelOk()) { setStatus('📱 핸드폰 녹음을 넣을 클립을 먼저 고르세요'); return; }
    // 여러 클립(문장)을 골랐으면 그 문장들만 차례로 받는다(v1.0.54)
    const q = selSents(capSel);
    setClipMenu(null); setClipCtx(null);
    const it = q[0]; const sn = capSel.shortsNum;
    setPhonePanel({ sn, urls: [], qr: '', target: null, auto: true, got: [], err: '', busy: true, queue: null });
    try {
      const r = await api.phoneRecvStart({ shortsNum: sn, groupNum: it.groupNum, sentIdx: it.sentIdx, items: q, autoNext: true });
      if (!r || !r.ok) { setPhonePanel((p) => (p ? { ...p, busy: false, err: (r && r.error) || '열지 못했습니다' } : p)); return; }
      setPhonePanel((p) => (p ? { ...p, busy: false, urls: r.urls, qr: r.qrSvg, target: r.target, queue: r.queue || null } : p));
    } catch (e) { setPhonePanel((p) => (p ? { ...p, busy: false, err: e.message } : p)); }
  }
  async function phoneClose() { setPhonePanel(null); try { await api.phoneRecvStop(); } catch (_) {} }
  async function phoneMove(dir) {
    const p = phonePanel; if (!p || !p.target) return;
    const PL = linesMap.get(p.sn); if (!PL) return;
    const keys = [];
    if (p.queue) for (const x of p.queue) { const l = lineOfSent(p.sn, x.groupNum, x.sentIdx); if (l) keys.push({ k: x.groupNum + ':' + x.sentIdx, l }); }   // 고른 클립 안에서만
    else for (const x of PL.list) { const k = x.groupNum + ':' + x.sentIdx; if (!keys.length || keys[keys.length - 1].k !== k) keys.push({ k, l: x }); }
    const i = keys.findIndex((x) => x.k === p.target.groupNum + ':' + p.target.sentIdx); const nx = keys[i + dir];
    if (i < 0 || !nx) return;
    const r = await api.phoneRecvTarget({ shortsNum: p.sn, groupNum: nx.l.groupNum, sentIdx: nx.l.sentIdx });
    if (r && r.ok) { setPhonePanel((q) => (q ? { ...q, target: r.target, err: '' } : q)); if (p.queue) userCursor({ shortsNum: p.sn, n: nx.l.n }); else selectClipLine(p.sn, nx.l); }
  }
  async function phoneSetAuto(v) {
    const p = phonePanel; if (!p) return; setPhonePanel({ ...p, auto: v });
    if (p.target) { try { await api.phoneRecvTarget({ shortsNum: p.sn, groupNum: p.target.groupNum, sentIdx: p.target.sentIdx, autoNext: v }); } catch (_) {} }
  }
  const phoneGotRef = useRef(null);
  phoneGotRef.current = (d) => {
    if (!d) return;
    if (d.closed) { setPhonePanel(null); setStatus('📱 30분 동안 쓰지 않아 핸드폰 받기를 닫았습니다'); return; }
    if (d.dto) setDto(d.dto);
    const glbl = phonePanel && d.got ? clipLabel(phonePanel.sn, d.got.groupNum, d.got.sentIdx) : '클립';
    const msg = `📱 ${glbl} 핸드폰 녹음을 넣었습니다 (${Number(d.dur || 0).toFixed(1)}초${d.trimmed > 0.05 ? ` · 앞뒤 무음 ${d.trimmed.toFixed(1)}초 자름` : ''} · Ctrl+Z 되돌리기)${d.last ? (phonePanel && phonePanel.queue ? ' — 고른 클립을 모두 받았습니다' : ' — 마지막 클립입니다') : ''}`;
    setStatus(msg);
    setPhonePanel((p) => (p ? { ...p, target: d.target || p.target, got: [...p.got, `${glbl} · ${Number(d.dur || 0).toFixed(1)}초`].slice(-30), err: '' } : p));
    if (d.target) { const sn = phonePanel ? phonePanel.sn : null; const l = sn != null ? lineOfSent(sn, d.target.groupNum, d.target.sentIdx) : null; if (l) { if (phonePanel.queue) userCursor({ shortsNum: sn, n: l.n }); else selectClipLine(sn, l); } }
  };
  useEffect(() => (api.onPhoneRecvGot ? api.onPhoneRecvGot((d) => phoneGotRef.current && phoneGotRef.current(d)) : undefined), []);   // eslint-disable-line react-hooks/exhaustive-deps
  // 🎙 음성 덮어쓰기 — 고른 클립 하나의 음성을 내 녹음으로(clear = 해제). 파일 고르기는 main 이 연다
  async function clipVoiceOverwrite(clear) {
    setClipMenu(null); setClipCtx(null);
    if (!clipSelOk()) { setStatus('🎙 클립을 먼저 고르세요'); return; }
    const sn = capSel.shortsNum; const items = selSents(capSel);
    try {
      // 여러 클립(v1.0.54): 파일을 클립 수만큼 고르면 이름 순서대로 · 파일 하나면 문장 사이 쉼에서 나눠 넣는다(main)
      const r = await api.clipVoiceOverwrite({ shortsNum: sn, items, clear: !!clear });
      if (r && r.dto) setDto(r.dto);
      if (r && r.canceled) return;
      if (!(r && r.ok)) { const m = (r && r.error) || '음성 덮어쓰기 실패'; setStatus('⚠ ' + m); if (!clear) uiAlert('🎙 녹음 파일 넣기\n\n' + m); return; }
      const fails = (r.failed && r.failed.length) ? ` · ⚠ 못 넣음 ${r.failed.join(' / ')}` : '';
      setStatus(clear ? `🎙 덮어쓴 음성 ${r.cleared}개 해제 — 음성 단계가 다시 채웁니다 (Ctrl+Z 되돌리기)`
        : (r.n > 1 ? `🎙 클립 ${r.n}개에 내 녹음을 넣었습니다${r.split ? ` — 녹음 하나를 쉼 ${r.split.length}곳에서 나눔(들어 보고 어긋나면 Ctrl+Z)` : ' — 파일 이름 순서대로'} (Ctrl+Z 한 번에 모두 되돌림)${fails}`
          : `🎙 내 녹음으로 덮어썼습니다 (${r.dur.toFixed(1)}초 · Ctrl+Z 되돌리기)`));
      if (fails) uiAlert('🎙 녹음 파일 넣기 — 일부를 넣지 못했습니다\n\n' + r.failed.join('\n'));
    } catch (e) { logline('음성 덮어쓰기 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  async function clipMarker(mode) {
    if (!clipSelOk()) { setStatus('⚑ 마커를 달 클립을 먼저 고르세요'); return; } const sel = capSel; setClipMenu(null); setClipCtx(null);
    const items = []; const seen = new Set();
    for (const it of sel.items) { const k = it.groupNum + ':' + it.sentIdx; if (!seen.has(k)) { seen.add(k); items.push({ groupNum: it.groupNum, sentIdx: it.sentIdx }); } }
    try {
      const r = await api.clipMarker({ shortsNum: sel.shortsNum, items, mode: mode || 'toggle' });
      if (r && r.dto) setDto(r.dto);
      setStatus(r && r.ok ? `⚑ 마커 ${r.on ? '달기' : '지우기'} — 문장 ${r.count}개 (Ctrl+Z 되돌리기)` : '⚠ ' + ((r && r.error) || '마커 실패'));
    } catch (e) { logline('마커 오류: ' + e.message); setStatus('⚠ ' + e.message); }
  }
  // 마커가 달린 문장들 — [{ sn, groupNum, sentIdx, n(첫 줄 번호), text }] (화면 순서)
  function markerEntries() {
    const out = [];
    if (!dto || !dto.projects) return out;
    for (const pr of dto.projects) {
      const PL = linesMap.get(pr.shortsNum);
      for (const c of (pr.cuts || [])) (c.sentences || []).forEach((s, si) => {
        if (!s.mk) return;
        const ls = PL ? (PL.bySent.get(c.num + ':' + si) || []) : [];
        out.push({ sn: pr.shortsNum, groupNum: c.num, sentIdx: si, n: ls.length ? ls[0].n : null, text: String(s.text || '') });
      });
    }
    return out;
  }
  function jumpToClip(sn, n) {
    if (n == null) return;
    userCursor({ shortsNum: sn, n });
    setTimeout(() => { const e = document.querySelector('.sent[data-ln="' + n + '"]'); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); }, 60);
  }
  const showFileInfo = () => {
    if (!loaded || !dto || !dto.projects) { setStatus('ⓘ 열려 있는 대본이 없습니다'); return; }
    let groups = 0, clips = 0, voiced = 0, imgs = 0;
    for (const p of dto.projects) for (const c of (p.cuts || [])) { groups++; if (c.imagePath || c.image) imgs++; for (const s of (c.sentences || [])) { clips++; if (s.audio) voiced++; } }
    setStatus(`ⓘ 작업 파일 「${dto.fileTitle || ''}」 — 그룹 ${groups} · 클립(문장) ${clips} · 음성 ${voiced}/${clips} · 그림 ${imgs}/${groups} · 채널 「${presetName || ''}」`);
  };
  const ribUndo = () => (<>
    <button data-testid="rb-undo" disabled={!loaded} title="되돌리기 (Ctrl+Z)" onClick={() => runUndo(false, true)}><span className="rb-ic">↶</span> <span className="rb-t">되돌리기</span></button>
    <button data-testid="rb-redo" disabled={!loaded} title="다시 실행 (Ctrl+Shift+Z)" onClick={() => runUndo(true, true)}><span className="rb-ic">↷</span> <span className="rb-t">다시실행</span></button>
  </>);
  const ribClipboard = () => (<>
    <button data-testid="rb-cut" disabled={!selOk} title="잘라내기 (Ctrl+X) — 고른 클립(글 + 음성)을 잘라 냅니다" onClick={() => clipCopy(true)}><span className="rb-ic">✂</span> <span className="rb-t">잘라내기</span></button>
    <button data-testid="rb-copy" disabled={!selOk} title="복사하기 (Ctrl+C) — 고른 클립(글 + 음성)" onClick={() => clipCopy(false)}><span className="rb-ic">⧉</span> <span className="rb-t">복사하기</span></button>
    <button data-testid="rb-paste" disabled={!selOk || !clipBoard} title={clipBoard ? '붙여넣기 (Ctrl+V) — 고른 클립 뒤에' : '붙여넣기 — 먼저 복사하거나 잘라내세요'} onClick={clipPaste}><span className="rb-ic">📋</span> <span className="rb-t">붙여넣기</span></button>
  </>);
  const ribClipOps = () => (<>
    <button data-testid="rb-clip-merge" disabled={!selOk || (capSel && capSel.items.length < 2)} title="클립 합치기 — 고른 클립을 하나로(두 개 이상 고를 때)" onClick={clipMerge}><span className="rb-ic">⊟</span> <span className="rb-t">클립 합치기</span></button>
    <button data-testid="rb-clip-split" disabled={!selOk} title="클립 나누기 — 고른 클립의 자막 칸을 열어 줍니다(나눌 자리에 커서를 놓고 Enter)" onClick={clipSplitHere}><span className="rb-ic">✂</span> <span className="rb-t">클립 나누기</span></button>
    <button data-testid="rb-clip-quiet" disabled={!selOk} title="무음 구간 줄이기 — 고른 클립의 쉼을 최대 0.3초로(세부 값은 클립 우클릭 ▸ 무음 구간 줄이기)" onClick={() => clipQuietSet(0.3, false)}><span className="rb-ic">⇥</span> <span className="rb-t">무음 구간 줄이기</span></button>
  </>);
  const ribEdit = (<span className="hgroup" data-testid="rib-edit"><span className="glabel">편집</span>
    {ribUndo()}
    <span className="hdiv" />
    <span className="rb-stack" title="클립 선택 — 현재 클립 · 전체 · 홀수 · 짝수 · 선택 반전">
      <span className="meta">☑ 클립 선택</span>
      <select data-testid="rb-clip-select" disabled={!loaded} value="" onChange={(e) => { if (e.target.value) ctxSelect(e.target.value); e.target.value = ''; }}>
        <option value="">고르기…</option><option value="cur">현재 클립</option><option value="all">전체</option><option value="odd">홀수 클립</option><option value="even">짝수 클립</option><option value="inv">선택 반전</option>
      </select>
    </span>
    <span className="hdiv" />
    {ribClipboard()}
    <span className="hdiv" />
    {ribClipOps()}
    <span className="hdiv" />
    <button data-testid="rb-marker" disabled={!selOk} title="마커 — 고른 클립에 표식을 달거나 지웁니다(이미 다 달려 있으면 지움 · 대본·출력에는 영향 없음)" onClick={() => clipMarker('toggle')}><span className="rb-ic">⚑</span> <span className="rb-t">마커</span></button>
    <button data-testid="rb-marker-list" disabled={!loaded} title="마커 모아 보기 — 표식이 달린 클립 목록 · 누르면 그 클립으로 이동" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMarkerList((v) => (v ? null : { x: r.left, y: r.bottom + 4 })); }}><span className="rb-ic">⚑</span> <span className="rb-t">마커 목록{markerEntries().length ? ` (${markerEntries().length})` : ''}</span></button>
    <button data-testid="rb-overwrite-voice" disabled={!selOk} title="음성 덮어쓰기 — 고른 클립 하나의 음성을 내 녹음 파일로 바꿉니다(Ctrl+Z 로 되돌림 · 다시 변환·만들기가 덮지 않습니다)" onClick={() => clipVoiceOverwrite(false)}><span className="rb-ic">🎙</span> <span className="rb-t">음성 덮어쓰기</span></button>
    <button data-testid="rb-record" disabled={!selOk} title="녹음해서 덮어쓰기 — 고른 클립 하나의 음성을 마이크로 녹음해 바꿉니다(문장 글을 보며 녹음 · 덮어쓰고 다음 클립으로 이어서)" onClick={openRec}><span className="rb-ic">🎤</span> <span className="rb-t">녹음</span></button>
    <button data-testid="rb-overwrite-clear" disabled={!selOk} title="덮어쓴 음성 해제 — 고른 클립의 녹음을 빼고 음성 단계가 목소리로 다시 채우게 합니다" onClick={() => clipVoiceOverwrite(true)}><span className="rb-ic">↩</span> <span className="rb-t">녹음 해제</span></button>
    <span className="hdiv" />
    <button data-testid="rb-find-edit" title="찾아서 편집하기 — 검색 칸으로 이동(Ctrl+F). 찾은 클립은 ☑ 로 모두 골라 한꺼번에 고칠 수 있습니다" onClick={() => { const i = document.getElementById('find-input'); if (i) { i.focus(); i.select(); } }}><span className="rb-ic">🔎</span> <span className="rb-t">찾아서 편집하기</span></button>
  </span>);
  const ribEffect = (<span className="hgroup" data-testid="rib-effect"><span className="glabel">효과</span>
    <span className="rb-stack" title="배속 효과 — 고른 클립이 든 문장의 음성을 빠르게·느리게(원본 음성은 그대로 · Ctrl+Z 한 번)">
      <span className="meta">⏩ 배속 효과</span>
      <span style={{ display: 'flex', gap: 3 }}>{[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].map((v) => <button key={v} className="ghost" data-testid={'rb-speed-' + v} disabled={!selOk} onClick={() => clipSpeedSet(v)}>{v === 1 ? '1×' : v}</button>)}</span>
    </span>
    <span className="hdiv" />
    <button data-testid="rb-fit-contain" disabled={!selOk} title="맞춤 — 고른 클립의 그림·영상을 화면에 맞춰 통째로 보이게" onClick={() => { const cg = clipGroup(); if (cg) setGroupLook(cg.sn, cg.g, { fill: 'contain' }); }}><span className="rb-ic">▣</span> <span className="rb-t">맞춤</span></button>
    <button data-testid="rb-fit-cover" disabled={!selOk} title="채움 — 고른 클립의 그림·영상으로 화면을 가득 채우기" onClick={() => { const cg = clipGroup(); if (cg) setGroupLook(cg.sn, cg.g, { fill: 'cover' }); }}><span className="rb-ic">■</span> <span className="rb-t">채움</span></button>
    <button data-testid="rb-zoomrot" disabled={!selOk} title="확대 및 회전 — 고른 클립이 든 그림·영상 그룹을 확대(100~300%)하거나 돌립니다(−180~180°). 돌리면 켄번스(천천히 움직임)는 꺼집니다" onClick={openZoomRot}><span className="rb-ic">⤢</span> <span className="rb-t">확대·회전</span></button>
    <button data-testid="rb-bg" disabled={!selOk} title="클립 배경색 — 맞추기로 생기는 띠와 투명 PNG 바닥에 색을 칠합니다(그림 그룹 · 그림을 직접 옮긴 자리에는 쓰이지 않음)" onClick={openBgPanel}><span className="rb-ic">🎨</span> <span className="rb-t">배경색</span></button>
    <button data-testid="rb-filter" disabled={!selOk} title="필터 — 고른 클립이 든 그림 그룹의 색감을 바꿉니다(흑백·세피아·따뜻하게 …). 원본 그림은 그대로 두고 필터를 입힌 사본을 만듭니다" onClick={openFilterPanel}><span className="rb-ic">✳</span> <span className="rb-t">필터</span></button>
    <button data-testid="rb-trans" disabled={!selOk} title="화면 전환 — 고른 클립이 든 그룹의 그림이 앞 그림에서 바뀔 때의 전환(디졸브·닦아내기·밀기 …). 유튜브 MP4 에만 들어갑니다(.vrew 는 담지 못합니다)" onClick={openTransPanel}><span className="rb-ic">◐</span> <span className="rb-t">전환</span></button>
    <button data-testid="rb-volume" disabled={!selOk} title="볼륨 조절 — 고른 클립이 든 문장의 음성을 0~200% 로(1 초과는 찌그러지지 않는 만큼만 · 완성 파일에 구워집니다)" onClick={openVolPanel}><span className="rb-ic">🔉</span> <span className="rb-t">볼륨</span></button>
    <button data-testid="rb-denoise" disabled={!selOk} title="노이즈 줄이기 — 고른 클립이 든 문장 소리의 잡음을 줄입니다(약·중·강 · ffmpeg 기본 필터 — AI 가 아니라서 심한 잡음에는 한계가 있습니다 · 완성 파일에 구워집니다)" onClick={openDenoise}><span className="rb-ic">🔇</span> <span className="rb-t">노이즈</span></button>
  </span>);
  const ribHelp = (<span className="hgroup" data-testid="rib-help"><span className="glabel">도움말</span>
    <button data-testid="theme-switch" title={`화면 테마: ${({ dark: '다크', purple: '보라', light: '라이트' })[themeId]} — 누르면 ${({ dark: '보라', purple: '라이트', light: '다크' })[themeId]}로(다크 → 보라 → 라이트)`} onClick={cycleTheme}><span className="rb-ic">{({ dark: '🌙', purple: '🟣', light: '☀' })[themeId]}</span> <span className="rb-t">테마</span></button>
    {pointsEl}
    <button data-testid="rb-help-settings" title="통합 설정 — API 키 · 서버 · 채널 연결 · 폴더 · 계정" onClick={() => openSettings(settingsTabForEngine())}><span className="rb-ic">⚙</span> <span className="rb-t">설정</span></button>
    <button data-testid="rb-help-update" disabled={upd.busy} title="업데이트 확인 — 새 버전이 있으면 받아서 다시 시작합니다(작업 중이 아닐 때)" onClick={runUpdate}><span className="rb-ic">⟳</span> <span className="rb-t">업데이트</span></button>
    {ribGuide}
    {ribMonitor}
  </span>);
  const ribTemplate = (<span className="hgroup" data-testid="rib-template"><span className="glabel">템플릿</span>
    <button data-testid="rb-tpl-save" disabled={!loaded} title="효과 템플릿으로 저장 — 고른 클립의 그림 효과(확대·회전·배경색·필터·불투명도·자르기·전환·반전·채우기)와 소리 효과(볼륨·노이즈)를 이름 붙여 저장합니다" onClick={openTpl}><span className="rb-ic">💾</span> <span className="rb-t">템플릿 저장</span></button>
    <button data-testid="rb-tpl-apply" disabled={!loaded} title="효과 템플릿 불러오기 — 저장한 효과를 고른 클립에 한 번에 입힙니다(자리·순서·켄번스 구간은 그대로)" onClick={openTpl}><span className="rb-ic">📋</span> <span className="rb-t">템플릿 불러오기</span></button>
    <span className="meta" style={{ alignSelf: 'center' }}>Vrew 의 .vrt 틀은 만들지 않았습니다 — 프라이밍 롱폼의 효과 묶음을 저장합니다. 로고는 삽입 메뉴, 정보 카드는 대본의 표시 줄로 만듭니다</span>
  </span>);
  const ribCaption = () => (<>
    {splitBar}
    <span className="hgroup" data-testid="rib-caption"><span className="glabel">자막</span>
      <button data-testid="rb-copy-all-caps" disabled={!loaded} title="전체 자막 복사하기 — 이 대본의 모든 줄을 클립보드로" onClick={copyAllCaptions}><span className="rb-ic">▤</span> <span className="rb-t">전체 자막 복사하기</span></button>
      <button data-testid="rb-ai-translate" disabled={!loaded} title="AI 자막 번역 — 이 편의 자막을 고른 언어로 번역해 SRT 파일로 저장합니다(나레이션·대본·음성은 그대로 · Claude API 키 필요)" onClick={() => setAiTr({ lang: 'en', busy: false, res: null })}><span className="rb-ic">🌐</span> <span className="rb-t">AI 자막 번역</span></button>
      <button data-testid="rb-ai-proof" disabled={!loaded} title="AI 자막 교정 — 고른 클립(없으면 이 편 전체)의 오탈자·띄어쓰기를 찾아 제안합니다. 제안을 눌러 적용할 때만 대본이 바뀝니다(그 문장 음성은 다시 만들어야 합니다 · Claude API 키 필요)" onClick={aiProofRun}><span className="rb-ic">✓</span> <span className="rb-t">AI 자막 교정</span></button>
    </span>
  </>);
  const ribHomeFont = () => (<span className="hgroup" data-testid="rib-home-font">
    <CaptionFontBar fmt={capSelFmt()} active={!!capSel} onPatch={(p) => applyCapFmt(p)} />
    <button data-testid="home-to-format" title="[서식] 메뉴로 이동 — 테두리·배경·형광펜·그림자·정렬·효과 등 자세한 서식" onClick={() => pickMenu('format')}><span className="rb-ic">⋯</span> <span className="rb-t">[서식]</span></button>
  </span>);
  const ribFileVrew = () => (<span className="hgroup" data-testid="rib-file-vrew">
    <button data-testid="rb-new" title="새로 만들기 — 현재 화면을 비웁니다(작업물은 자동저장돼 있어 대본을 다시 열면 이어집니다)" onClick={resetProject}><span className="rb-ic">🆕</span> <span className="rb-t">새로 만들기</span></button>
    <button data-testid="rb-backup" disabled={!loaded} title="백업에서 되살리기 — 대본마다 10분 간격으로 남긴 백업에서 고른 시각으로" onClick={() => setBackupDlg(true)}><span className="rb-ic">🕘</span> <span className="rb-t">백업</span></button>
    <button data-testid="rb-fileinfo" disabled={!loaded} title="작업 파일 정보 — 그룹·클립·음성·그림 개수" onClick={showFileInfo}><span className="rb-ic">ⓘ</span> <span className="rb-t">파일 정보</span></button>
  </span>);
  const ribMakeExtra = (<span className="hgroup" data-testid="rib-make-extra">{ribDl}</span>);
  const ribMakeSub = (<span className="hgroup make-sub" data-testid="rib-make-sub">
    <span className="rb-stack seg-v">
      <button className={makeSub === 'image' ? 'on' : 'ghost'} data-testid="make-sub-image" onClick={() => setMakeSub('image')}>② 이미지</button>
      <button className={makeSub === 'video' ? 'on' : 'ghost'} data-testid="make-sub-video" onClick={() => setMakeSub('video')}>③ 비디오</button>
    </span>
  </span>);

  return (
    <>
      <div className="topsticky">
      {/* 🧭 v0.5.42 — Vrew 처럼 **메뉴 줄 + 리본**(로이 2026-09-25: 「메뉴를 누르면 그 메뉴에 관련된 항목이 나오게」).
          예전엔 ①~④ 네 줄 + 로그가 한꺼번에 보여 헤더만 약 400px 이었다. 핸들러·버튼은 그대로 옮겼다. */}
      <header className={'vhead' + (acctPage ? ' acct-on' : '')}>
        <div className="menubar">
            <h1 data-testid="app-title" style={{ cursor: 'pointer' }} title="누르면 www.primingwave.com 이 열립니다" onClick={() => api.openTubeSite()}>{api.isLab ? '🧪' : '🎬'} {edition === 'member' ? '프라이밍 롱폼' : <span className="ttl-studio">프라이밍 롱폼{appVersion ? <span className="ver" title={`앱 버전 ${appVersion}`}>v{shortVer(appVersion)}</span> : null}</span>}{edition !== 'member' ? null : appVersion ? <span className="ver" title={`앱 버전 ${appVersion}`}>v{shortVer(appVersion)}</span> : null}</h1>
            <button className={'ghost upd' + (upd.latest ? ' new' : '')} data-testid="app-update" disabled={upd.busy}
              title={upd.latest ? `새 버전 v${shortVer(upd.latest)} — 누르면 받아서 앱을 다시 시작합니다(작업 중이 아닐 때)` : '업데이트 확인 — 새 버전이 있으면 끄지 않고 바로 받아 다시 시작합니다(시작할 때 자동으로 받는 것은 그대로)'}
              onClick={runUpdate}>{upd.busy ? '⏳' : upd.latest ? `⬆ v${shortVer(upd.latest)} 업데이트` : '⟳'}</button>
            <button className={'ghost acct-btn' + (acctPage ? ' on' : '')} data-testid="acct-open" title="내 계정 · 요금제 · 크레딧" onClick={() => { setAcctPage((v) => !v); if (!acctPage) refreshPoints(true); }}><span aria-hidden="true">👤</span><span className="lbl"> 계정</span></button>
            {isBk && <button data-testid="open-book" onClick={openBook}>📖 원고 열기</button>}
            {/* 🌙 모니터 끄기 — 롱폼은 리본 오른쪽 끝에 있고(rb-reader), 리본이 없는 리모션·출판은 메뉴 줄에 둔다(로이 2026-10-01). 같은 동작 */}
            {noProduction && pointsEl}
            {noProduction && feat('monitorOff') && <button className="ghost" data-testid="monitor-off" title="지금 바로 모니터만 끕니다 — PC 와 작업은 계속 돕니다. 키보드의 ScrollLock 키로도 됩니다(앱이 뒤에 있어도). 마우스·키보드를 건드리면 다시 켜집니다." onClick={async () => { const r = await api.monitorOff(); if (r && !r.ok) logline('✗ 모니터 끄기 실패 — ' + (r.error || '')); }}>🌙 모니터 끄기</button>}
          {isBk && bkState && bkState.loaded && (
            <nav className="menus" data-testid="bk-nav" onClickCapture={() => setAcctPage(false)}>
              {BOOK_TABS.map(([id, ic, name]) => (
                <button key={id} data-tab={id} className={'menu bktab' + (bkState && bkState.tab === id ? ' on' : '')} onClick={() => window.dispatchEvent(new CustomEvent('bk-set-tab', { detail: id }))} title={name}>
                  <span className="bkti">{ic}</span> <span>{name}</span>
                  {bkState && bkState.badge && bkState.badge[id] > 0 ? <em className="bkcnt" title={`아직 끝나지 않은 필수 항목 ${bkState.badge[id]}개 — 탭을 열어 확인하세요`}>{bkState.badge[id]}</em> : null}
                </button>
              ))}
            </nav>
          )}
          {isRx && rxState && rxState.nRows > 0 && rxState.nImg > 0 && (
            <nav className="menus" data-testid="rx-nav" onClickCapture={() => setAcctPage(false)}>
              <button className={'menu' + (rxState.tab === 'tts' ? ' on' : '')} onClick={() => window.dispatchEvent(new CustomEvent('rx-set-tab', { detail: 'tts' }))}>🎤 음성 {rxState.nRows}행</button>
              <button className={'menu' + (rxState.tab === 'img' ? ' on' : '')} onClick={() => window.dispatchEvent(new CustomEvent('rx-set-tab', { detail: 'img' }))}>🖼 그림 {rxState.nImg}장</button>
            </nav>
          )}
          {!noProduction && (
            <nav className="menus" data-testid="menus">
              {MENUS.map(([id, label]) => (
                <button key={id} data-menu={id} className={'menu' + (menu === id ? ' on' : '')} onClick={() => pickMenu(id)}>{label}</button>
              ))}
            </nav>
          )}
          <span className="grow" />
            {loaded && (
              <span className="autosave-ind" title="작업은 자동으로 수시 저장됩니다. 같은 대본을 다시 열면 이어서 작업할 수 있어요.">
                {autoSavedAt ? `✓ 자동저장 ${new Date(autoSavedAt).toLocaleTimeString()}` : '자동저장 켜짐'}
              </span>
            )}
            <select title="채널(프리셋) — 고르면 그 채널의 시작 화면으로 전환" value={presetName} onChange={(e) => switchModeForChannel(e.target.value)}>
              {(() => {
                // 그룹별 묶기 + ──── 그룹명 ──── 구분선(선택 불가). 그룹 없는 채널은 위에 먼저.
                const order = []; const byGroup = new Map();
                for (const p of (presets || [])) { const g = p.group || ''; if (!byGroup.has(g)) { byGroup.set(g, []); order.push(g); } byGroup.get(g).push(p); }
                order.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
                const out = [];
                for (const g of order) {
                  if (g) out.push(<option key={`__sep_${g}`} value={`__sep_${g}`} disabled style={{ color: '#999' }}>{`──── ${g} ────`}</option>);
                  for (const p of byGroup.get(g)) out.push(<option key={p.name} value={p.name}>{g ? `　${p.name}` : p.name}</option>);
                }
                return out;
              })()}
            </select>
            {/* 채널 관리 = 이 버튼 하나. 추가·순서·편집·삭제가 전부 그 창의 탭에 있다(로이 2026-09-16 통합). */}
            <button className="ghost" title="채널(프리셋) — 추가·순서·설정 편집·삭제" style={{ padding: '6px 9px' }} onClick={openChannelEditor}>⚙</button>
          <div className="findbar">
            <span title="화면에서 검색 (Ctrl+F) — 대본·문장·곡·원고 등 현재 화면의 글자를 찾아 이동">🔍</span>
            {/* 비제어 — 검색어를 App state 에 두면 글자마다 전 화면이 다시 그려져 입력이 멈춘다(대본수정과 같은 원인) */}
            <input id="find-input" defaultValue={findTextRef.current} onBlur={keepFindFocus} placeholder="검색 · Enter" onCompositionStart={() => { findComposingRef.current = true; }} onCompositionEnd={(e) => { findComposingRef.current = false; findTextRef.current = e.target.value; }} title="Enter로 검색 · Enter / ↓ 다음 클립 · Shift+Enter / ↑ 이전 클립"
              onChange={(e) => { findTextRef.current = e.target.value; }}
              onKeyDown={(e) => { if (e.nativeEvent.isComposing || findComposingRef.current) return; if (e.key === 'Enter') { e.preventDefault(); runFind(e.currentTarget.value, true, !e.shiftKey); } else if (e.key === 'ArrowUp' && findSessionRef.current === e.currentTarget.value) { e.preventDefault(); runFind(findTextRef.current, true, false); } else if (e.key === 'ArrowDown' && findSessionRef.current === e.currentTarget.value) { e.preventDefault(); runFind(findTextRef.current, true, true); } else if (e.key === 'Escape') { e.preventDefault(); clearFind(); } }} />
            <span className="fcnt" title="검색된 클립 수(한 클립에 같은 말이 두 번 나와도 1개로 셉니다)">{findRes.total ? `${findRes.active}/${findRes.total}` : (findRes.none ? '없음' : '')}</span>
            <button className="ghost" title="이전 (Shift+Enter)" onClick={() => runFind(findTextRef.current, true, false)}>▲</button>
            <button className="ghost" title="다음 (Enter)" onClick={() => runFind(findTextRef.current, true, true)}>▼</button>
            {wsOn && findRes.total > 0 && findHitRef.current.total > 0 && <button className="ghost find-selall" data-testid="find-selall" title={`검색된 클립 ${findHitRef.current.total}개(클립 단위 — 한 클립에 두 번 나와도 1개)를 모두 체크 — 음성 다시 만들기·삭제 등을 한 번에`} onClick={selectFindHits}>☑</button>}
            <button className="ghost" title="검색어 지우기 (Esc)" onClick={clearFind}>✕</button>
          </div>
            {/* 🔀 모드 전환(롱폼·리모션·출판) — Vrew 의 오른쪽 위 도구 자리(Lab 메뉴 줄 1단계) */}
            <span className="modetoggle">
              <button className={mode === 'longform' ? 'active' : ''} onClick={() => switchMode('longform')}>롱폼</button>
              {feat('remotion') && <button className={mode === 'remotion' ? 'active' : ''} onClick={() => switchMode('remotion')}>🎬 리모션</button>}
              {feat('book') && <button className={mode === 'book' ? 'active' : ''} onClick={() => switchMode('book')}>📖 출판</button>}
            </span>
            <button className="ghost" title="통합 설정 — API 키 · TTS 서버 주소 · 채널 연결 · 폴더 · 계정"
              style={{ padding: '6px 9px' }} onClick={() => openSettings(settingsTabForEngine())}>⚙<span className="lbl"> 설정</span></button>
            {isBk && (<>
              <button className="ghost" title="원고를 어떻게 작성하는지 규약 설명이 담긴 샘플 .md 저장 — 복사해서 내용만 바꾸면 바로 책이 됩니다" onClick={async () => { try { const r = await api.bookSaveGuide(); if (r) setStatus('가이드 저장: ' + r.path); } catch (e) { logline(e.message); } }}>📄 작성 가이드</button>
              <button className="ghost" disabled={!loaded} title="원고 내용 수정 → 재파싱(원본 .md 갱신)" onClick={openScriptEdit}>✏ 수정</button>
              <button className="ghost" title="새 작업 — 현재 화면 비우기" onClick={resetProject}>🆕 초기화</button>
            </>)}
          {!isBk && (
            <button className="ghost reset-btn" title="새 작업 — 현재 화면 비우기 (작업물은 자동저장돼 있어 대본을 다시 열면 이어집니다)" onClick={resetProject}>🆕<span className="lbl"> 초기화</span></button>
          )}
          {!noProduction && (<>
            {(() => { const qc = (queue && queue.longform ? queue.longform.items.length : 0); return (<>
              <button className="cta" disabled={qc < 1} title={`${qc > 1 ? `큐 ${qc}개 대본을 순서대로` : '이 대본을'} 음성 → 이미지 → 비디오 → 「④ 완성」에서 고른 형태(.vrew / ✏ 화이트보드 MP4 / 🎬 유튜브 MP4)까지 만듭니다. 이미 만든 것은 건너뜁니다(이어받기) — 음성·이미지가 다 있으면 .vrew·MP4 만 다시 나옵니다.`} onClick={runMakeOrBatch}>⚡ 만들기{qc > 1 ? ` (${qc})` : ''}</button>
            </>); })()}
            {queueBusy && (
              <button className={'ghost stop-after' + (stopAfter ? ' armed' : '')} data-testid="stop-after-btn"
                title={stopAfter
                  ? '예약됨 — 지금 만드는 대본까지 끝내고 멈춥니다. 다시 누르면 예약을 취소하고 큐를 끝까지 이어갑니다.'
                  : '지금 만드는 대본은 끝까지 마치고, 다음 대본부터는 시작하지 않고 멈춥니다. (■ 중단은 만들던 것도 바로 멈춥니다) 남은 대본은 그대로 보존돼 ⚡ 만들기를 다시 누르면 이어서 만듭니다.'}
                onClick={toggleStopAfter}>{stopAfter ? <>⏸ 예약됨<span className="sa-long"> · 취소</span></> : <>⏸ 이번 편<span className="sa-long">까지</span>만</>}</button>
            )}
            <button className="ghost stop" title="진행 중인 작업 중단" onClick={abort}>■ 중단</button>
            {inboxSt && inboxSt.on && (() => {   // 📥 자동 제작(받은 편지함) — 켜는 스위치 없음 · 멈춤 단추 하나(v1.0.57)
              const held = inboxSt.hold && !inboxSt.paused;
              const wait = (inboxSt.waiting || 0) + (inboxSt.pending || 0);
              const lr = inboxSt.lastReject;
              const tip = (inboxSt.paused ? `자동 제작 멈춤 — 받은 쪽지를 큐에 넣지 않고 쌓아 둡니다${inboxSt.waiting ? `(쌓인 쪽지 ${inboxSt.waiting}개)` : ''}. 누르면 풀고 오래된 것부터 이어 갑니다.`
                : held ? `자동 제작 보류(${inboxSt.hold}) — 이번 실행 동안 자동 시작을 멈췄습니다. 누르면 남은 받은 편을 이어 만듭니다.`
                : `자동 제작 — 채널사업부가 대본·패키징·썸네일을 마친 편을 받으면 큐에 넣고, 큐가 놀면 그 채널 설정값으로 바로 만듭니다${inboxSt.running ? '(지금 만드는 중)' : ''}. 누르면 멈춥니다(지금 만드는 편은 ■ 중단·⏸ 이번 편까지만으로).`)
                + (inboxSt.allow ? `\n받을 채널: ${inboxSt.allow.includes('*') ? '전 채널' : inboxSt.allow.join(' · ')}` : '')
                + (lr ? `\n마지막으로 받지 않은 쪽지: ${lr.name} — ${lr.reason}${lr.detail ? ' (' + lr.detail + ')' : ''}` : '');
              return (
                <button className={'ghost auto-make' + (inboxSt.paused ? ' paused' : held ? ' held' : inboxSt.running ? ' running' : '')} data-testid="auto-make-btn" title={tip} onClick={toggleInbox}>
                  {inboxSt.paused ? <>▶<span className="lbl"> 자동 풀기</span></> : held ? <>▶<span className="lbl"> 자동 이어 가기</span></> : <>⏸<span className="lbl"> 자동 멈춤</span></>}{wait ? <span className="am-n">{wait}</span> : null}
                </button>
              );
            })()}
          </>)}
        </div>
        {!noProduction && (
          <div className="ribbon" data-testid="ribbon" data-menu-on={menu} onWheel={(e) => { const el = e.currentTarget; if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY; }}>
            {menu === 'file' && (<>{ribOpen(true)}{ribFileVrew()}{ribFinish()}</>)}
            {menu === 'home' && (<>{ribOpen()}<span className="hgroup" data-testid="rib-home-undo">{ribUndo()}</span><span className="hgroup" data-testid="rib-home-clip">{ribClipboard()}</span><span className="hgroup" data-testid="rib-home-ops">{ribClipOps()}</span>{ribHomeFont()}{homePtsEl}</>)}
            {menu === 'edit' && (<>{ribEdit}</>)}
            {menu === 'caption' && (<>{ribCaption()}</>)}
            {menu === 'format' && (<>{ribFormat()}</>)}
            {menu === 'insert' && (<>{ribInsert()}</>)}
            {menu === 'voice' && (<>{ribVoice()}{ribPauseWord()}{ribMyVoice()}{ribVoiceExtra()}</>)}
            {menu === 'template' && (<>{ribTemplate}</>)}
            {menu === 'effect' && (<>{ribEffect}</>)}
            {menu === 'make' && (<>{ribMakeSub}{makeSub === 'video' ? ribVideo() : ribImage()}{ribMakeExtra}</>)}
            {menu === 'help' && (<>{ribHelp}</>)}
          </div>
        )}
      </header>
      </div>
      {/* 🧭 가로 3칸(Vrew) — ① 영상·이미지(커서 줄 자막) ② 자막 클립 목록 ③ 자세한 설정(열릴 때만) */}
      {acctPage && <AccountPage points={points} licKind={licKind} refreshPoints={refreshPoints} onClose={() => setAcctPage(false)}
        onSettings={() => { setAcctPage(false); openSettings('account'); }}
        onLogout={async () => { if (!uiConfirm('로그아웃하면 다시 로그인할 때까지 앱을 쓸 수 없습니다. 로그아웃할까요?')) return; await api.licenseLogout(); location.reload(); }} />}
      <div id="body" className={(wsOn ? 'ws' : '') + (acctPage ? ' acct-hidden' : '')}>
        {wsOn && (<>
          <section className={'pane1' + (paneAuto ? ' auto-size' : '')} data-testid="pane1" style={{ width: `calc(${(pane1W * 100).toFixed(1)}% - 196px)` }}>
            {stageEl}
            {clipInfo}
            {logBox}
          </section>
          <div className="pane-split" data-testid="pane-split" title="끌어서 폭 조절 · 더블클릭: 화면에 맞춰 자동 크기" onDoubleClick={() => setPaneAuto(true)} onMouseDown={(e) => { setPaneAuto(false); startPaneDrag(e); }} />
          {groupCol}
        </>)}
        <main className={wsOn ? 'pane2' : ''}>
          {isRx ? (
            <RemotionView presetName={presetName} presetRev={presetRev} setStatus={setStatus} logline={logline}
              defaultImgTool={comfyCfg && comfyCfg.workflowPath ? mkComfyVal(!!comfyCfg.cloud, comfyCfg.workflowPath) : ''}
              krea2ImgTool={(() => { const w = comfyWorkflows(comfyCfg).find((x) => /image_krea2_int4_turbo\.json$/i.test(String(x.path || ''))); return w ? mkComfyVal(false, w.path) : ''; })()}
              imgToolOptions={<><ComfyEngineOptions cfg={comfyCfg} kind="image" /><option value="gemini">🍌 나노바나나 2.1 (유료 · 장당 약 $0.03)</option></>}
              vidToolOptions={<ComfyEngineOptions cfg={cvidCfg} kind="video" />} lectureOn={feat('lecture')} />
          ) : isBk ? (
            <BookView dto={dto} setDto={setDto} setStatus={setStatus} logline={logline} logBox={logBox} queue={queue && queue.book} setQueue={setQueue} onSelectQueue={selectBookItem} onRemoveQueue={removeQueueItem} presetName={presetName} />
          ) : (<>
          {mode === 'longform' && _qEmpty && (lastQ || crashed) && (
            <div className="qstrip" data-testid="last-queue">
              {crashed && <span className="qlabel" data-testid="crash-note" title="지난번에 앱이 정상적으로 닫히지 않았습니다(강제 종료·정전 등). 작업본은 자동저장돼 있어 대본을 다시 열면 이어집니다.">🩹 지난번에 비정상 종료</span>}
              {lastQ && <span className="qlabel">지난 큐</span>}
              {lastQ && <button className={crashed ? '' : 'ghost'} title={'마지막으로 열어 둔 대본 목록을 그대로 다시 엽니다(작업본도 이어받습니다)\n첫 대본: ' + (lastQ.first || '')}
                onClick={restoreLastQueue}>♻ 지난 큐 다시 열기 ({lastQ.count}개)</button>}
              <button className="ghost" data-testid="backup-open-strip" title="대본마다 10분 간격으로 남긴 백업(대본 .md + 작업본)에서 고른 시각으로 되살립니다" onClick={() => setBackupDlg(true)}>🕘 백업에서 되살리기</button>
              {crashed && <button className="ghost" title="이 안내 닫기" onClick={() => { setCrashed(false); api.crashDismiss().catch(() => {}); }}>✕</button>}
            </div>
          )}
          {aiPopEl}
          {wsOn && clipTb && !clipTb.hidden && clipTbOk() && (() => {
        const n = capSel.items.length;
        const cg = clipGroup();
        // 막대가 창 아래쪽에 있으면 하위 메뉴가 화면 밖으로 잘린다 → 자리가 모자라면 막대 **위로** 펼친다
        const tbFlip = clipTb.top + 300 > window.innerHeight ? { top: 'auto', bottom: 44 } : {};
        const soon = (icon, t) => <button className="soon" onClick={() => clipSoon(t)}>{icon} {t} <i>준비 중</i></button>;
        return (<>
          {clipMenu && <div className="vr-menu-bg" onMouseDown={() => setClipMenu(null)} />}
          <div className="clip-tb" data-testid="clip-tb" style={{ left: clipTb.left, top: clipTb.top }} onMouseDown={(e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); }}>
            <button title="잘라내기 (Ctrl+X) — 글·음성을 복사하고 지웁니다" data-testid="ctb-cut" onClick={() => clipCopy(true)}>✂</button>
            <button title="복사 (Ctrl+C) — 글과 그 구간 음성을 함께" data-testid="ctb-copy" onClick={() => clipCopy(false)}>⧉</button>
            <button title={clipBoard ? `붙여넣기 (Ctrl+V) — 고른 클립 뒤에 ${clipBoard.n}개` : '붙여넣기 — 먼저 ⧉ 복사하거나 ✂ 잘라내세요'} data-testid="ctb-paste" disabled={!clipBoard} onClick={clipPaste}>📋</button>
            <button title="클립 삭제 (Del) — 음성도 그 구간만 빠집니다 · Ctrl+Z 되돌리기" data-testid="ctb-del" onClick={clipDelete}>🗑</button>
            {n >= 2 && <button className="lbl" data-testid="ctb-merge" title="고른 클립을 한 클립으로 — 이어진 클립만 · 음성은 이어 붙입니다" onClick={clipMerge}>⊟ 클립 합치기</button>}
            <span className="sep" />
            <button className={'lbl' + (clipMenu === 'ins' ? ' on' : '')} data-testid="ctb-ins" onClick={() => setClipMenu(clipMenu === 'ins' ? null : 'ins')}>⊞ 삽입 {clipMenu === 'ins' ? '▴' : '▾'}</button>
            <button className={'lbl' + (clipMenu === 'fx' ? ' on' : '')} data-testid="ctb-fx" onClick={() => setClipMenu(clipMenu === 'fx' ? null : 'fx')}>🎛 효과 {clipMenu === 'fx' ? '▴' : '▾'}</button>
            <span className="sep" />
            <button className={'lbl' + (capPanel === 'fmt' ? ' on' : '')} data-testid="ctb-capfmt" title="고른 클립 자막의 고급 설정 — 글꼴·색·테두리·형광펜·그림자 등을 ③ 칸에서 자세히" onClick={() => { setClipMenu(null); setCapPanel((cur) => (cur === 'fmt' ? null : 'fmt')); }}>⚙ 자막 고급</button>
            <button title="고른 클립부터 재생" data-testid="ctb-play" onClick={clipPlay}>⏩</button>
            <span className="sep" />
            <button className={'lbl' + (clipMenu === 'voice' ? ' on' : '')} data-testid="ctb-voice" onClick={() => setClipMenu(clipMenu === 'voice' ? null : 'voice')}>☰ 목소리 수정</button>
            {clipMenu === 'ins' && <div className="vr-menu clip-tb-menu" data-testid="ctb-ins-menu" style={{ left: n >= 2 ? 250 : 150, ...tbFlip }}>
              <button data-testid="ctb-ins-pc" title="그림·영상·오디오 파일을 고른 클립 구간에 위층으로 넣습니다(➕ 삽입과 같은 기능)" onClick={clipInsertFile}>🖥 PC에서 불러오기</button>
              {soon('📱', '모바일에서 불러오기')}
              <button data-testid="ctb-ins-lib" title="내 미디어 폴더(⚙ 설정 → 📁 폴더)의 그림·영상을 키워드로 찾아 고른 클립 구간에 넣습니다" onClick={() => openLib('media')}>🗂 내 이미지 · 비디오</button>
              <button data-testid="ctb-ins-sfx" title="효과음 폴더(⚙ 설정 → 📁 폴더)에서 키워드로 찾아 미리 듣고 고른 클립 구간에 넣습니다" onClick={() => openLib('sfx')}>🔊 효과음</button>
              <button data-testid="ctb-ins-free" title="무료 스톡 사진·영상(Pexels·Pixabay)을 검색해 고른 클립 구간에 넣습니다" onClick={() => openStockForSel('photo')}>🖼 무료 이미지 · 비디오</button>
              <button data-testid="ctb-ins-aiimg" title="이 클립이 든 그룹의 그림을 AI 로 다시 만듭니다(그룹의 🔄 와 같다)" onClick={() => { setClipMenu(null); if (cg) runRegen(cg.sn, cg.g); }}>✨ AI 이미지 <i>G{cg ? cg.g : ''}</i></button>
              <button data-testid="ctb-ins-aivid" title="이 클립이 든 그룹의 그림으로 AI 영상을 만듭니다(그룹의 🎬 와 같다)" onClick={() => { setClipMenu(null); if (cg) runGroupVid(cg.sn, cg.g); }}>🎬 AI 비디오 <i>G{cg ? cg.g : ''}</i></button>
              <button data-testid="ctb-ins-text" title="고른 클립 구간에 글을 위층으로 넣습니다(투명 그림 한 장 — ➕ 삽입과 같은 그림 위층) · 흰 글자 + 그림자" onClick={() => openTextIns('basic')}>T 기본 텍스트</button>
              <button data-testid="ctb-ins-text-design" title="고른 클립 구간에 꾸민 글(굵은 노랑 + 어두운 상자)을 위층으로 넣습니다" onClick={() => openTextIns('design')}>𝕋 디자인 텍스트</button>
            </div>}
            {clipMenu === 'fx' && <div className="vr-menu clip-tb-menu" data-testid="ctb-fx-menu" style={{ left: n >= 2 ? 330 : 230, ...tbFlip }}>
              <button data-testid="ctb-filter" onClick={() => { setClipMenu(null); openFilterPanel(); }}>✳ 필터</button>
              <button data-testid="ctb-zoomrot" onClick={() => { setClipMenu(null); openZoomRot(); }}>⤢ 확대 및 회전</button>
              <button data-testid="ctb-fx-contain" title="그림 전체가 보이게(비율이 다르면 검은 띠) — 이 클립이 든 그룹의 그림" onClick={() => { setClipMenu(null); if (cg) setGroupLook(cg.sn, cg.g, { fill: 'contain' }); }}>▣ 맞춤 <i>G{cg ? cg.g : ''}</i></button>
              <button data-testid="ctb-fx-cover" title="화면을 빈틈없이 채우기(넘치는 쪽은 잘림) — 이 클립이 든 그룹의 그림" onClick={() => { setClipMenu(null); if (cg) setGroupLook(cg.sn, cg.g, { fill: 'cover' }); }}>■ 채움 <i>G{cg ? cg.g : ''}</i></button>
              <button data-testid="ctb-trans" onClick={() => { setClipMenu(null); openTransPanel(); }}>◐ 화면 전환</button>
              <button data-testid="ctb-volume" onClick={() => { setClipMenu(null); openVolPanel(); }}>🔉 볼륨 조절</button>
              <div className="ctb-speed" data-testid="ctb-speed" title="⏩ 클립 배속 — 고른 클립이 든 문장의 음성을 빠르게·느리게(문장 뒤 무음은 그대로 · Ctrl+Z 되돌리기)">
                <span>⏩ 배속</span>
                {[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].map((v) => <button key={v} data-testid={'ctb-speed-' + v} onClick={() => clipSpeedSet(v)}>{v === 1 ? '1×' : v}</button>)}
              </div>
              <button data-testid="ctb-bg" onClick={() => { setClipMenu(null); openBgPanel(); }}>🎨 클립 배경색</button>
            </div>}
            {clipMenu === 'voice' && <div className="vr-menu clip-tb-menu" data-testid="ctb-voice-menu" style={{ right: 0, ...tbFlip }}>
              <button data-testid="ctb-voice-redo" title="고른 클립의 문장 음성을 채널 목소리·시드 그대로 다시 만듭니다(글을 고친 뒤)" onClick={() => clipTts(false)}>🎤 다시 만들기</button>
              <button data-testid="ctb-voice-roll" title="시드를 바꿔 같은 문장을 다른 억양·톤으로 새로 뽑습니다(이 문장들만 톤이 달라집니다)" onClick={() => clipTts(true)}>🎲 다른 톤으로 새로 뽑기</button>
              {/* 🎙 내 목소리(v1.0.52 · 로이 2026-11-17) — AI 목소리 탭 「내 목소리」와 같은 함수(클립 하나 = 문장 하나) */}
              <div className="vr-sep" />
              <button data-testid="ctb-voice-rec" title="고른 클립 하나의 음성을 마이크로 녹음해 바꿉니다(문장 글을 보며 녹음 · Space 녹음/정지 · Enter 덮어쓰고 다음 클립)" onClick={openRec}>🎙 마이크로 녹음</button>
              <button data-testid="ctb-voice-file" title="휴대폰 등으로 녹음한 파일(m4a·mp3·wav…)을 고른 클립 하나의 음성으로 넣습니다(앞뒤 무음은 자동으로 자름)" onClick={() => clipVoiceOverwrite(false)}>📂 녹음 파일 넣기</button>
              <button data-testid="ctb-voice-phone" title="QR 을 핸드폰 카메라로 찍어 핸드폰에서 녹음 파일을 바로 보냅니다(같은 Wi-Fi)" onClick={openPhone}>📱 핸드폰에서 받기</button>
              {capSel && capSel.items.some((it) => { const s = capSentence(capSel.shortsNum, it.groupNum, it.sentIdx); return s && s.ow; }) &&
                <button data-testid="ctb-voice-clear" title="고른 클립의 내 녹음을 빼고 AI 목소리로 다시 채우게 합니다" onClick={() => clipVoiceOverwrite(true)}>↩ 내 녹음 해제</button>}
            </div>}
          </div>
        </>);
      })()}
          {wsOn && stageCtx && (() => {
        // 🖱 ① 칸 그림 오른쪽 클릭 메뉴(Vrew 모양) — 복사는 「그림만 / 그림+자막」 둘 중 고른다
        const { pr, layers } = stageLayersRef.current || {};
        const lay = (layers || []).find((c) => c.num === stageCtx.num);
        const grp = typeof stageCtx.num === 'number';
        const lk = lay ? VLook.normLook(lay.look) : null;
        const W = 268, SW = 210;   // 268 = 「그림 + 자막 + 정보 카드 복사」가 한 줄(v0.8.13)
        const left = Math.max(4, Math.min(stageCtx.x, window.innerWidth - W - 8));
        const top = Math.max(4, Math.min(stageCtx.y, window.innerHeight - 360));
        const subLeft = left + W + 4 + SW > window.innerWidth ? Math.max(4, left - SW - 4) : left + W + 4;
        const run = (fn) => () => { setStageCtx(null); fn(); };
        const hov = (sub) => (e) => { if (!sub && e.currentTarget.closest && e.currentTarget.closest('.clip-ctx-sub')) return; /* 아래 칸(하위 목록) 안의 줄에 마우스가 들어가도 목록을 닫지 않는다 */ const r = e.currentTarget.getBoundingClientRect(); setStageCtx((c) => (c && (c.sub !== sub || (sub && c.subY !== r.top)) ? { ...c, sub, subY: r.top } : c)); };
        const soonT = (t) => { setStageCtx(null); setStatus(`「${t}」은(는) 준비 중입니다 — 다음 판에서 만듭니다`); };
        const Row = ({ icon, label, onClick, soon, sub, kbd, dis, tid, red }) => (
          <button className={'cx-row' + (soon || dis ? ' soon' : '') + (red ? ' red' : '') + (sub && stageCtx.sub === sub ? ' open' : '')} data-testid={tid} onMouseEnter={hov(sub || null)}
            onClick={sub ? hov(sub) : (soon ? () => soonT(label) : dis ? undefined : onClick)} disabled={!!dis && !soon}>
            <span className="cx-ic">{icon}</span><span className="cx-t">{label}</span>
            {kbd ? <span className="cx-k">{kbd}</span> : sub ? <span className="cx-k">▸</span> : soon ? <span className="cx-k">준비 중</span> : null}
          </button>
        );
        const subTop = Math.max(4, Math.min(stageCtx.subY - 6, window.innerHeight - 220));
        const num = stageCtx.num;
        const ovR = lay && lay.ovRaw;   // ➕ 삽입이면 원본 값(오른쪽 도구 막대에서 연 칸)
        const ovLook = (patch) => overlayOp({ shortsNum: pr.shortsNum, op: 'look', id: ovR.id, patch });
        // 🖼 본 그림(삽입이 아닌)의 불투명도·자르기(Lab) = 그룹 look.opacity·look.crop — 같은 하위 메뉴를 삽입과 함께 쓴다
        const grR = !ovR && grp && lk ? { opacity: lk.opacity != null ? lk.opacity : 100, crop: lk.crop || null } : null;
        const tgtR = ovR || grR;
        const tgtLook = (patch) => (ovR ? ovLook(patch) : setGroupLook(pr.shortsNum, stageCtx.num, patch));
        const fillSub = ovR ? <>
          <Row icon={!(ovR.fill === 'cover' && !ovR.box) ? '✓' : ''} label="맞추기" tid="sx-fill-contain" onClick={run(() => ovLook({ fill: 'contain' }))} />
          <Row icon={ovR.fill === 'cover' && !ovR.box ? '✓' : ''} label="꽉 채우기" tid="sx-fill-cover" onClick={run(() => ovLook({ fill: 'cover' }))} />
        </> : <>
          {VLook.FILLS.map((f) => <Row key={f.id} icon={lk && lk.fill === f.id ? '✓' : ''} label={f.label} tid={'sx-fill-' + f.id} dis={!grp} onClick={run(() => setGroupLook(pr.shortsNum, num, { fill: f.id }))} />)}
        </>;
        const sldRow = (label, min, max, val, tid, onVal, edge) => (
          <div className="cx-sld" key={label}><span>{label}</span>
            <input type="range" min={min} max={max} defaultValue={val} data-testid={tid} data-edge={edge} onInput={(e) => { const v = +e.currentTarget.value; e.currentTarget.nextSibling.textContent = v + '%'; onVal(v, e.currentTarget); }} /><b>{val}%</b></div>
        );
        const cropNow = (tgtR && tgtR.crop) || { t: 0, r: 0, b: 0, l: 0 };
        const cropSet = (edge, el) => {
          const box = el.closest('.cx-crop'); const g = (k) => +box.querySelector('[data-edge=' + k + ']').value;
          const c = { t: g('t'), r: g('r'), b: g('b'), l: g('l') };
          const other = { t: 'b', b: 't', l: 'r', r: 'l' }[edge];
          if (c[edge] + c[other] > 90) { c[edge] = 90 - c[other]; el.value = c[edge]; el.nextSibling.textContent = c[edge] + '%'; }
          tgtLook({ crop: { t: c.t / 100, r: c.r / 100, b: c.b / 100, l: c.l / 100 } });
        };
        return (<>
          <div className="vr-menu-bg" data-testid="sx-bg" onMouseDown={() => setStageCtx(null)} onContextMenu={(e) => { e.preventDefault(); setStageCtx(null); }} />
          {!stageCtx.only && <div className="vr-menu clip-ctx" data-testid="stage-ctx" style={{ left, top, width: W }} onMouseDown={(e) => e.preventDefault()}>
            <Row icon="✂" label="잘라내기" kbd="Ctrl + X" dis={!grp} tid="sx-cut" onClick={run(async () => { if (await stageCopyImage(num, false)) stageDeleteImage(num); })} />
            <Row icon="🖼" label="그림 복사" kbd="Ctrl + C" tid="sx-copy-img" onClick={run(() => stageCopyImage(num, false))} />
            <Row icon="💬" label="그림 + 자막 복사" dis={!stageCtx.cap} tid="sx-copy-cap" onClick={run(() => stageCopyImage(num, true, stageCtx.cap))} />
            {/* 📇 그림 + 자막 + 정보 카드(v0.8.13) — 지금 ① 칸에 보이는 그대로(판이 자막을 가리는 표·구간 표지면 자막 없이) */}
            <Row icon="📇" label="그림 + 자막 + 정보 카드 복사" dis={!(stageCtx.info && stageCtx.info.length)} tid="sx-copy-info" onClick={run(() => stageCopyImage(num, true, stageCtx.cap, stageCtx.info))} />
            <Row icon="📋" label="붙여넣기" kbd="그림" dis={!grp} tid="sx-paste" onClick={run(() => stagePaste(num))} />
            <Row icon="🗑" label="삭제" red dis={!grp} tid="sx-del" onClick={run(() => stageDeleteImage(num))} />
            <div className="vr-sep" />
            <Row icon="🎬" label="비디오 생성" sub="vid" dis={!grp} tid="sx-vid" />
            <Row icon="⛶" label="채우기" sub="fill" dis={!grp && !ovR} tid="sx-fill" />
            <Row icon="☰" label="순서" sub="ord" tid="sx-ord" />
          </div>}
          {stageCtx.sub && <div className="vr-menu clip-ctx clip-ctx-sub" data-testid={'sx-sub-' + stageCtx.sub} style={{ left: stageCtx.only ? left : subLeft, top: stageCtx.only ? Math.max(4, Math.min(stageCtx.y, window.innerHeight - 220)) : subTop, width: SW }} onMouseDown={(e) => { if (stageCtx.sub !== 'opac' && stageCtx.sub !== 'crop' && stageCtx.sub !== 'vsnd') e.preventDefault(); }}>
            {stageCtx.sub === 'fill' && fillSub}
            {stageCtx.sub === 'vid' && <>
              <Row icon="🎬" label={'AI 비디오 G' + num} tid="sx-vid-ai" onClick={run(() => runGroupVid(pr.shortsNum, num))} />
              <Row icon="🖥" label="PC 에서 불러오기" tid="sx-vid-pc" onClick={run(() => attachAsset(pr.shortsNum, num))} />
            </>}
            {stageCtx.sub === 'ord' && (ovR ? <>
              <Row icon="⇧" label="맨 앞으로" tid="sx-ord-front" onClick={run(() => overlayOp({ shortsNum: pr.shortsNum, op: 'order', id: ovR.id, dir: 'front' }))} />
              <Row icon="↑" label="앞으로" tid="sx-ord-up" onClick={run(() => overlayOp({ shortsNum: pr.shortsNum, op: 'order', id: ovR.id, dir: 'up' }))} />
              <Row icon="↓" label="뒤로" tid="sx-ord-down" onClick={run(() => overlayOp({ shortsNum: pr.shortsNum, op: 'order', id: ovR.id, dir: 'down' }))} />
              <Row icon="⇩" label="맨 뒤로" tid="sx-ord-back" onClick={run(() => overlayOp({ shortsNum: pr.shortsNum, op: 'order', id: ovR.id, dir: 'back' }))} />
            </> : <>
              {/* 🖼 그룹 그림(삽입이 아닌 본 그림) 순서 = 그룹 look.layer → core/visual-span.groupRanks 한 곳 */}
              <Row icon="⇧" label="맨 앞으로" dis={!grp} tid="sx-ord-front" onClick={run(() => setGroupLook(pr.shortsNum, num, { layer: 99 }))} />
              <Row icon="↑" label="앞으로" dis={!grp} tid="sx-ord-up" onClick={run(() => setGroupLook(pr.shortsNum, num, { layer: Math.min(98, ((lk && lk.layer) || 0) + 1) }))} />
              <Row icon="↓" label="뒤로" dis={!grp} tid="sx-ord-down" onClick={run(() => setGroupLook(pr.shortsNum, num, { layer: Math.max(-98, ((lk && lk.layer) || 0) - 1) }))} />
              <Row icon="⇩" label="맨 뒤로" dis={!grp} tid="sx-ord-back" onClick={run(() => setGroupLook(pr.shortsNum, num, { layer: -99 }))} />
              <Row icon="↺" label="순서 원래대로" dis={!grp || !(lk && lk.layer)} tid="sx-ord-reset" onClick={run(() => setGroupLook(pr.shortsNum, num, { layer: 0 }))} />
            </>)}
            {ovR && stageCtx.sub === 'motion' && VLook.MOTIONS.filter((m) => m.id !== 'auto').map((m) => <Row key={m.id} icon={(ovR.motion || 'none') === m.id ? '✓' : ''} label={m.label} tid={'sx-motion-' + m.id} onClick={run(() => ovLook({ motion: m.id === 'none' ? '' : m.id }))} />)}
            {ovR && stageCtx.sub === 'flip' && <>
              <Row icon={ovR.flipH ? '✓' : ''} label="좌우 반전" tid="sx-flip-h" onClick={run(() => ovLook({ flipH: !ovR.flipH }))} />
              <Row icon={ovR.flipV ? '✓' : ''} label="상하 반전" tid="sx-flip-v" onClick={run(() => ovLook({ flipV: !ovR.flipV }))} />
            </>}
            {/* 🔊 그룹 영상 소리 선택(v1.0.61) — 이 영상 그룹에서 내보낼 소리: 내레이션(TTS)만(기본) · 영상 소리만(내레이션 무음) · 섞기 → 그룹 look.vsound(core/visual-look) */}
            {stageCtx.sub === 'vsnd' && grp && lay && !ovR && <VsndMenu key={'vs' + num} c={lay} chan={chanVsound} tp="sx-vsnd" onSet={(v) => setGroupLook(pr.shortsNum, num, { vsound: v })} />}
            {tgtR && stageCtx.sub === 'opac' && <>
              {sldRow('불투명도', 0, 100, tgtR.opacity != null ? tgtR.opacity : 100, 'sx-opac', (v) => tgtLook({ opacity: v }))}
              <Row icon="" label="100% 로 되돌리기" tid="sx-opac-reset" onClick={run(() => tgtLook({ opacity: 100 }))} />
            </>}
            {tgtR && stageCtx.sub === 'crop' && <div className="cx-crop">
              {sldRow('위', 0, 80, Math.round(cropNow.t * 100), 'sx-crop-t', (v, el) => cropSet('t', el), 't')}
              {sldRow('아래', 0, 80, Math.round(cropNow.b * 100), 'sx-crop-b', (v, el) => cropSet('b', el), 'b')}
              {sldRow('왼쪽', 0, 80, Math.round(cropNow.l * 100), 'sx-crop-l', (v, el) => cropSet('l', el), 'l')}
              {sldRow('오른쪽', 0, 80, Math.round(cropNow.r * 100), 'sx-crop-r', (v, el) => cropSet('r', el), 'r')}
              <Row icon="" label="자르기 없애기" tid="sx-crop-reset" onClick={run(() => tgtLook({ crop: null }))} />
            </div>}
          </div>}
        </>);
      })()}
          {tplPanel && <div className="vr-menu-bg" onMouseDown={() => setTplPanel(null)} />}
          {tplPanel && <div className="vr-menu zr-panel tpl-panel" data-testid="tpl-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>📋 효과 템플릿 {tplPanel.n ? <span className="meta">· 고른 클립 {tplPanel.n}개</span> : <span className="meta" data-testid="tpl-nosel">· 고른 클립 없음(저장·적용은 클립을 고른 뒤)</span>}</b>
            <div className="tpl-save-row"><input data-testid="tpl-name" placeholder="저장할 이름(예: 회상 장면)" maxLength={40} value={tplPanel.name} onChange={(e) => setTplPanel({ ...tplPanel, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') tplSave(); }} /><button data-testid="tpl-save" disabled={tplPanel.busy || !tplPanel.name.trim()} onClick={tplSave}>고른 첫 클립의 효과 저장</button></div>
            {tplPanel.msg && <span className="meta" data-testid="tpl-msg">{tplPanel.msg}</span>}
            <div className="tpl-list" data-testid="tpl-list">
              {tplPanel.list.length === 0 ? <span className="meta" data-testid="tpl-empty">저장한 템플릿이 없습니다</span>
                : tplPanel.list.map((t) => <div key={t.id} className="tpl-item" data-testid="tpl-item"><span className="tpl-nm"><b>{t.name}</b><span className="meta">{t.desc}</span></span><button data-testid="tpl-apply" disabled={tplPanel.busy || !tplPanel.n} onClick={() => tplApply(t.id)}>고른 클립에 입히기</button><button className="ghost" data-testid="tpl-del" onClick={() => tplDelete(t.id)}>삭제</button></div>)}
            </div>
            <span className="meta">저장하는 것: 그림 효과(채우기·반전·움직임·확대·회전·배경색·필터·불투명도·자르기·전환) + 소리 효과(볼륨·노이즈 줄이기) · 입혀도 <b>자리·순서·켄번스 구간</b>은 그대로 · 템플릿에 없는 효과는 입힌 클립에서 꺼집니다(템플릿 = 효과 한 벌)</span>
            <div className="zr-btns"><button data-testid="tpl-close" onClick={() => setTplPanel(null)}>닫기</button></div>
          </div>}
          {recPanel && <div className="vr-menu-bg" onMouseDown={() => { if (recPanel.st !== 'rec' && recPanel.st !== 'busy') recClose(); }} />}
          {recPanel && <div className="vr-menu zr-panel rec-panel" data-testid="rec-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🎤 녹음해서 덮어쓰기 · {recPanel.lbl}{recPanel.queue ? ` (${recPanel.qi + 1}/${recPanel.queue.length})` : ''}{recPanel.own ? ' · 🎙 이미 내 녹음' : ''}</b>
            <div className="rec-text" data-testid="rec-text">{recPanel.text || '(글 없음)'}</div>
            <div className="rec-row">
              {recPanel.st === 'rec'
                ? <button data-testid="rec-stop" onClick={recStop}>■ 정지 ({recPanel.secs}초)</button>
                : <button data-testid="rec-start" disabled={recPanel.st === 'busy'} onClick={recStart}>{recPanel.st === 'done' ? '● 다시 녹음' : '● 녹음 시작'}</button>}
              {recPanel.st === 'rec' && <span className="rec-dot" data-testid="rec-live">● 녹음 중</span>}
              <span className="rec-meter" title="마이크 소리 크기 — 말할 때 막대가 움직이지 않으면 마이크 연결·선택을 확인하세요"><span ref={recLevelRef} /></span>
            </div>
            {recPanel.url && <audio data-testid="rec-audio" controls src={recPanel.url} />}
            {recPanel.err && <span className="meta rec-err" data-testid="rec-err">⚠ {recPanel.err}</span>}
            {recPanel.note && !recPanel.err && <span className="meta" data-testid="rec-note">{recPanel.note}</span>}
            <div className="zr-btns">
              <button data-testid="rec-apply-next" disabled={recPanel.st !== 'done'} title="Enter" onClick={() => recApply(true)}>{recPanel.queue && recPanel.qi + 1 >= recPanel.queue.length ? '덮어쓰고 마치기 ✔' : '덮어쓰고 다음 클립 ▶'}</button>
              <button className="ghost" data-testid="rec-apply" disabled={recPanel.st !== 'done'} onClick={() => recApply(false)}>덮어쓰고 닫기</button>
              <button className="ghost" data-testid="rec-skip" disabled={recPanel.st === 'rec' || recPanel.st === 'busy'} title="이 클립은 그대로 두고 다음 클립으로" onClick={() => recGoNext(recPanel, '')}>건너뛰기 ▷</button>
              <button className="ghost" data-testid="rec-close" disabled={recPanel.st === 'busy'} title="Esc" onClick={recClose}>닫기</button>
            </div>
          </div>}
          {phonePanel && <div className="vr-menu-bg" />}
          {phonePanel && <div className="vr-menu zr-panel phone-panel" data-testid="phone-panel" data-url={phonePanel.urls[0] ? phonePanel.urls[0].url : ''} onMouseDown={(e) => e.stopPropagation()}>
            <b>📱 핸드폰에서 받기</b>
            {phonePanel.busy && <span className="meta">여는 중…</span>}
            {phonePanel.err && <span className="meta rec-err" data-testid="phone-err">⚠ {phonePanel.err}</span>}
            {phonePanel.qr && <div className="phone-top">
              <div className="phone-qr" data-testid="phone-qr" dangerouslySetInnerHTML={{ __html: phonePanel.qr }} />
              <div className="phone-how">
                <div>① 핸드폰 <b>카메라</b>로 QR 을 찍으세요</div>
                <div>② 열린 페이지에서 <b>🎙 녹음해서 보내기</b> 또는 <b>📂 녹음 파일 고르기</b></div>
                <div>③ 보낸 녹음이 아래 클립의 음성이 됩니다</div>
                <div className="meta phone-url" data-testid="phone-url">{phonePanel.urls[0].url}</div>
                {phonePanel.urls.slice(1).map((u) => <div key={u.url} className="meta phone-url">{u.kind === 'tailscale' ? 'Tailscale: ' : '다른 주소: '}{u.url}</div>)}
              </div>
            </div>}
            {phonePanel.target && <>
              <span className="meta" data-testid="phone-target">지금 넣을 클립: {clipLabel(phonePanel.sn, phonePanel.target.groupNum, phonePanel.target.sentIdx)}{phonePanel.queue ? (() => { const i = phonePanel.queue.findIndex((x) => x.groupNum === phonePanel.target.groupNum && x.sentIdx === phonePanel.target.sentIdx); return ` (${i + 1}/${phonePanel.queue.length} · 고른 클립만)`; })() : ''}{phonePanel.target.own ? ' · 🎙 이미 내 녹음(새로 받으면 바뀝니다)' : ''}</span>
              <div className="rec-text" data-testid="phone-text">{phonePanel.target.text || '(글 없음)'}</div>
              <div className="rec-row">
                <button className="ghost" data-testid="phone-prev" onClick={() => phoneMove(-1)}>◀ 이전 클립</button>
                <button className="ghost" data-testid="phone-next" onClick={() => phoneMove(1)}>다음 클립 ▶</button>
                <label className="meta"><input type="checkbox" data-testid="phone-auto" checked={phonePanel.auto} onChange={(e) => phoneSetAuto(e.target.checked)} /> 받으면 다음 클립으로</label>
              </div>
            </>}
            {phonePanel.got.length > 0 && <span className="meta" data-testid="phone-got">받은 것: {phonePanel.got.slice(-6).join(' · ')}</span>}
            <span className="meta">핸드폰에서 안 열리면 — PC 와 핸드폰이 <b>같은 Wi-Fi</b> 인지 · 처음 한 번 뜨는 <b>Windows 방화벽 창에서 「허용」</b>을 눌렀는지 보세요(공용 네트워크로 잡힌 Wi-Fi 는 막힐 수 있습니다). 창을 닫으면 받기도 닫힙니다.</span>
            <div className="zr-btns"><button data-testid="phone-close" onClick={phoneClose}>닫기</button></div>
          </div>}
          {scenePanel && <div className="vr-menu-bg" onMouseDown={() => setScenePanel(null)} />}
          {scenePanel && <div className="vr-menu zr-panel scene-panel" data-testid="scene-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🎞 영상 장면 전환 찾기 · G{scenePanel.groupNum}</b>
            <label>민감도 <input type="range" data-testid="scene-th" min="0.1" max="0.9" step="0.05" value={scenePanel.th} onChange={(e) => setScenePanel({ ...scenePanel, th: Number(e.target.value) })} /><span className="zr-v">{scenePanel.th}</span></label>
            <span className="meta">낮을수록 작은 변화도 전환으로 봅니다(기본 0.35) · 장면 점수는 <b>밝기 변화</b>를 봅니다(밝기가 비슷한 채 색만 바뀌는 전환은 놓칠 수 있습니다) · 찾기만 합니다 — 영상·대본은 바뀌지 않습니다</span>
            {scenePanel.err && <span className="meta" data-testid="scene-err">⚠ {scenePanel.err}</span>}
            {scenePanel.busy && <span className="meta">영상을 분석하는 중입니다…</span>}
            {scenePanel.res && <div className="scene-list" data-testid="scene-list">
              {scenePanel.res.scenes.length === 0 ? <span className="meta" data-testid="scene-none">장면 전환을 찾지 못했습니다(민감도를 낮춰 보세요)</span>
                : scenePanel.res.scenes.map((x, i) => <div key={i} className="scene-row" data-testid="scene-row"><b>{Math.floor(x.t / 60)}:{(x.t % 60).toFixed(1).padStart(4, '0')}</b><span>점수 {x.score}</span><span>{x.num != null ? '클립(문장) ' + x.num : '음성 시간 밖'}</span></div>)}
            </div>}
            <div className="zr-btns">
              <button data-testid="scene-run" disabled={scenePanel.busy} onClick={() => sceneRun(false)}>찾기</button>
              <button className="ghost" data-testid="scene-mark" disabled={scenePanel.busy || !scenePanel.res || !scenePanel.res.scenes.some((x) => x.sentIdx >= 0)} title="찾은 전환이 든 클립에 ⚑ 마커를 답니다(마커 모아 보기로 이동 · 되돌릴 수 있음)" onClick={() => sceneRun(true)}>전환이 든 클립에 ⚑ 마커</button>
              <button className="ghost" data-testid="scene-copy" disabled={!scenePanel.res || !scenePanel.res.scenes.length} onClick={() => { try { navigator.clipboard.writeText(scenePanel.res.scenes.map((x) => x.t.toFixed(2)).join('\n')); setStatus('🎞 전환 시각 ' + scenePanel.res.scenes.length + '개를 복사했습니다'); } catch (_) {} }}>시각 복사</button>
              <button className="ghost" data-testid="scene-close" onClick={() => setScenePanel(null)}>닫기</button>
            </div>
          </div>}
          {libPanel && <div className="vr-menu-bg" onMouseDown={() => { try { if (libAudioRef.current) libAudioRef.current.pause(); } catch (_) {} setLibPanel(null); }} />}
          {libPanel && <div className="vr-menu zr-panel lib-panel" data-testid="lib-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>{libPanel.lib === 'sfx' ? '🔊 효과음' : '🗂 내 이미지 · 비디오'} · 문장 {libPanel.a}~{libPanel.b} 에 넣기</b>
            <input data-testid="lib-q" autoFocus placeholder={libPanel.lib === 'sfx' ? '키워드로 찾기(파일·폴더 이름 — 예: 박수 웃음)' : '키워드로 찾기(파일·폴더 이름)'} value={libPanel.q} onChange={(e) => libQuery(e.target.value)} />
            {libPanel.res && !libPanel.res.ok && <span className="meta" data-testid="lib-err">⚠ {libPanel.res.error}</span>}
            {libPanel.res && libPanel.res.ok && <span className="meta" data-testid="lib-count">{libPanel.res.root} · {libPanel.res.total}개{libPanel.res.total !== libPanel.res.all ? ` (전체 ${libPanel.res.all}개 중)` : ''}{libPanel.res.truncated ? ' · 폴더가 커서 앞 5,000개만 훑었습니다' : ''}{libPanel.res.shown < libPanel.res.total ? ` · 앞 ${libPanel.res.shown}개만 보임 — 키워드를 더 적어 좁히세요` : ''}</span>}
            <div className={'lib-grid' + (libPanel.lib === 'sfx' ? ' sfx' : '')} data-testid="lib-grid">
              {((libPanel.res && libPanel.res.items) || []).map((it) => (
                <div key={it.path} className="lib-item" data-testid="lib-item" title={it.rel}>
                  {it.kind === 'image' ? <img src={media(it.path)} loading="lazy" alt="" /> : it.kind === 'video' ? <span className="lib-ic">🎞</span> : <span className="lib-ic">🔊</span>}
                  <span className="lib-nm">{it.name}</span>
                  <span className="lib-bt">
                    {it.kind === 'audio' && <button className="ghost" data-testid="lib-play" onClick={() => libPlay(it)}>{libPanel.playing === it.path ? '■' : '▶'}</button>}
                    <button data-testid="lib-add" onClick={() => libInsert(it)}>넣기</button>
                  </span>
                </div>
              ))}
            </div>
            <div className="zr-btns"><button className="ghost" data-testid="lib-refresh" onClick={() => { setLibPanel((p) => (p ? { ...p, busy: true } : p)); libLoad(libPanel.lib, libPanel.q, true); }}>폴더 다시 읽기</button><button data-testid="lib-close" onClick={() => { try { if (libAudioRef.current) libAudioRef.current.pause(); } catch (_) {} setLibPanel(null); }}>닫기</button></div>
          </div>}
          {bgmMenu && createPortal(<div className="vr-menu-bg" onMouseDown={() => setBgmMenu(null)} />, document.body)}
          {bgmMenu && createPortal(<div className="vr-menu zr-panel" data-testid="bgm-menu" style={{ position: 'fixed', left: bgmMenu.x, top: bgmMenu.y, zIndex: 9000 }} onMouseDown={(e) => e.stopPropagation()}>
            <b>🎵 채널 배경음악</b>
            <label>깔 곳 <select data-testid="bgm-scope" value={bgmCfg.scope || 'all'} title="전체 = 영상 처음부터 끝까지 · 도입부 = 도입부 문장 동안만(도입부가 없는 대본엔 넣지 않음)" onChange={(e) => saveBgm({ scope: e.target.value })}>
              <option value="all">전체</option><option value="intro">도입부만</option></select></label>
            <label className="chk" title={bgmIsDir ? '대본 분위기와 곡 이름(옆 「곡이름.txt」 설명도)을 보고 편마다 폴더에서 한 곡을 고릅니다(Claude · 고른 곡은 대본마다 기억) · 끄면 대본 이름으로 한 곡' : 'AI 선곡은 「폴더」를 골랐을 때만 됩니다'}><input type="checkbox" data-testid="bgm-ai" checked={!!bgmCfg.ai} disabled={!bgmIsDir} onChange={(e) => saveBgm({ ai: e.target.checked })} />🤖 AI 선곡{bgmIsDir ? '' : ' (폴더일 때만)'}</label>
            {bgmCfg.ai && bgmIsDir && <button className="ghost" data-testid="bgm-ai-pick" disabled={!loaded || !isLf} title="이 대본의 배경음악을 AI 가 다시 고릅니다(기억을 덮어씀)" onClick={() => { setBgmMenu(null); bgmAiRepick(); }}>🔄 이 대본 곡 다시 고르기</button>}
            <button className="ghost" data-testid="bgm-pixabay" title="AI 가 대본 분위기로 검색어를 정해 Pixabay 무료 음악 페이지를 엽니다. 받은 곡은 배경음악 폴더에 넣으세요(Pixabay 는 자동 받기를 지원하지 않습니다)" onClick={() => { setBgmMenu(null); bgmPixabay(); }}>🔎 Pixabay 에서 음악 찾기</button>
          </div>, document.body)}
          {pwMenu && createPortal(<div className="vr-menu-bg" onMouseDown={() => setPwMenu(null)} />, document.body)}
          {pwMenu && createPortal(<div className="vr-menu pw-menu" data-testid="pw-menu" style={{ position: 'fixed', left: pwMenu.x, top: pwMenu.y, zIndex: 9000 }} onMouseDown={(e) => e.stopPropagation()}>
            <button data-testid="pw-clip" onClick={() => pwPick('clip')}>빈 클립</button>
            <button data-testid="pw-blank" onClick={() => pwPick('blank')}>빈 워드</button>
            <button data-testid="pw-pause" onClick={() => pwPick('pause')}>정지 워드</button>
          </div>, document.body)}
          {wpPanel && <div className="vr-menu-bg" onMouseDown={() => setWpPanel(null)} />}
          {wpPanel && <div className="vr-menu zr-panel wp-panel" data-testid="wp-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>{wpPanel.kind === 'blank' ? '⋯ 빈 워드 삽입' : '❄ 정지 워드 삽입'} · 컷{wpPanel.num}</b>
            <label>자리 <select data-testid="wp-pos" value={wpPanel.pos} onChange={(e) => setWpPanel({ ...wpPanel, pos: e.target.value })}>
              {wpPanel.hasWord && <option value="word">고른 단어 앞</option>}
              <option value="start">문장 맨 앞</option><option value="end">문장 맨 끝</option></select></label>
            <label>길이 <input type="range" data-testid="wp-sec" min="0.1" max="5" step="0.1" value={wpPanel.sec} onChange={(e) => setWpPanel({ ...wpPanel, sec: Number(e.target.value) })} /><span className="zr-v" data-testid="wp-v">{wpPanel.sec}초</span></label>
            {!wpPanel.hasWord && <span className="meta">문장 가운데에 넣으려면 ② 칸에서 <b>단어(칩)를 먼저 고른 뒤</b> 단어 곁 ⏸ 단추를 누르세요(채널 「단어 자리 맞추기」를 켠 한국어 문장)</span>}
            <span className="meta">문장 <b>소리 안</b>에 무음이 끼고 글(자막 글자)은 그대로입니다 — 자막 줄 시각은 쉼만큼 늘어납니다 · 새 음성 파일이 만들어지고 원본은 그대로(Ctrl+Z) · 쉼 줄이기가 이 무음을 줄이지 않습니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button data-testid="wp-run" disabled={wpPanel.busy} onClick={wordPauseRun}>넣기</button><button className="ghost" data-testid="wp-close" onClick={() => setWpPanel(null)}>닫기</button></div>
          </div>}
          {padPanel && <div className="vr-menu-bg" onMouseDown={() => setPadPanel(null)} />}
          {padPanel && <div className="vr-menu zr-panel pad-panel" data-testid="pad-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>▭ 빈 클립 삽입 · 컷{padPanel.num} 뒤</b>
            <span className="meta" data-testid="pad-cur">{padPanel.cur > 0 ? `지금 이 클립 뒤에 빈 클립 ${padPanel.cur}초가 있습니다 — 넣으면 더해집니다` : '지금은 이 클립 뒤에 빈 클립이 없습니다'}</span>
            <label>길이 <input type="range" data-testid="pad-sec" min={SCards.PAD.min} max={SCards.PAD.max} step={SCards.PAD.step} value={padPanel.sec} onChange={(e) => setPadPanel({ ...padPanel, sec: Number(e.target.value) })} /><span className="zr-v" data-testid="pad-v">{padPanel.sec}초</span></label>
            <span className="meta">이 클립 음성 <b>뒤에 무음</b>이 들어가고 그림은 그대로 이어집니다(자막은 쉼 동안 없습니다) — 고른 클립이 여럿이면 맨 뒤 클립 뒤에 넣습니다 · 클립 앞에는 넣지 않습니다(앞 클립 뒤에 넣으세요) · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button data-testid="pad-run" disabled={padPanel.busy || !padPanel.sound} onClick={() => padApply('add', padPanel.sec)}>넣기(더하기)</button><button className="ghost" data-testid="pad-clear" disabled={padPanel.busy || !(padPanel.cur > 0)} onClick={() => padApply('set', 0)}>빈 클립 지우기</button><button className="ghost" data-testid="pad-close" onClick={() => setPadPanel(null)}>닫기</button></div>
          </div>}
          {textIns && <div className="vr-menu-bg" onMouseDown={() => setTextIns(null)} />}
          {textIns && <div className="vr-menu zr-panel text-panel" data-testid="text-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>T {TxO.PRESETS[textIns.presetId].label} · 문장 {textIns.a}~{textIns.b}</b>
            <textarea data-testid="text-input" rows={3} placeholder="넣을 글을 적으세요(Enter = 줄바꿈)" value={textIns.o.text} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, text: e.target.value } })} />
            <label>크기 <input type="range" data-testid="text-size" min={TxO.SIZE.min} max={TxO.SIZE.max} step={TxO.SIZE.step} value={textIns.o.size} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, size: Number(e.target.value) } })} /><span className="zr-v">{textIns.o.size}</span></label>
            <label>글자색 <input type="color" data-testid="text-color" value={textIns.o.color} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, color: e.target.value } })} /></label>
            <label>자리 <select data-testid="text-pos" value={textIns.o.pos} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, pos: e.target.value } })}>{TxO.POS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
            <label><input type="checkbox" data-testid="text-bold" checked={textIns.o.bold} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, bold: e.target.checked } })} /> 굵게</label>
            <label><input type="checkbox" data-testid="text-box" checked={!!textIns.o.box} onChange={(e) => setTextIns({ ...textIns, o: { ...textIns.o, box: e.target.checked ? 'rgba(20,20,20,0.78)' : '' } })} /> 어두운 상자</label>
            <canvas ref={textCvRef} data-testid="text-preview" style={{ width: '100%', background: 'repeating-conic-gradient(var(--bg-555555,#555) 0 25%, var(--bg-777777,#777) 0 50%) 0 0/16px 16px', borderRadius: 6 }} />
            <span className="meta">글은 투명 그림 한 장으로 만들어 고른 클립 구간 <b>위층</b>에 넣습니다(➕ 삽입과 같은 그림 · 범위·순서·지우기도 같음) — 넣은 뒤 ① 칸에서 끌어 자리·크기를 바꿀 수 있고, 글을 고치려면 지우고 다시 넣습니다 · 화이트보드 MP4 에는 들어가지 않습니다</span>
            <div className="zr-btns"><button data-testid="text-run" disabled={textIns.busy || !textIns.o.text.trim()} onClick={textInsRun}>넣기</button><button className="ghost" data-testid="text-close" onClick={() => setTextIns(null)}>닫기</button></div>
          </div>}
          {aiProof && <div className="vr-menu-bg" onMouseDown={() => setAiProof(null)} />}
          {aiProof && <div className="vr-menu zr-panel ai-panel" data-testid="ai-proof-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>✓ AI 자막 교정</b>
            {aiProof.busy && <span className="meta" data-testid="ai-proof-busy">Claude 가 읽는 중입니다…</span>}
            {aiProof.error && <span className="meta" data-testid="ai-proof-err">⚠ {aiProof.error}</span>}
            {!aiProof.busy && !aiProof.error && !aiProof.items.length && <span className="meta" data-testid="ai-proof-none">고칠 곳을 찾지 못했습니다(문장 {aiProof.asked}개 검사)</span>}
            <div className="ai-list">{aiProof.items.map((it) => <label key={it.n} className={'ai-item' + (it.done ? ' done' : '')} data-testid="ai-proof-item"><input type="checkbox" checked={it.on && !it.done} disabled={it.done} onChange={(e) => { it.on = e.target.checked; setAiProof({ ...aiProof, items: [...aiProof.items] }); }} /><span><s>{it.before}</s><br />{it.after}{it.why ? <em> — {it.why}</em> : null}{it.done ? ' ✓ 적용됨' : ''}</span></label>)}</div>
            <span className="meta">제안만 합니다 — 체크한 것만 적용하고, 적용하면 그 문장 글이 바뀌어 음성은 다시 만들어야 합니다(Ctrl+Z 로 되돌림)</span>
            <div className="zr-btns"><button data-testid="ai-proof-apply" disabled={!aiProof.items.some((x) => x.on && !x.done)} onClick={aiProofApply}>체크한 것 적용</button><button className="ghost" data-testid="ai-proof-close" onClick={() => setAiProof(null)}>닫기</button></div>
          </div>}
          {aiTr && <div className="vr-menu-bg" onMouseDown={() => setAiTr(null)} />}
          {aiTr && <div className="vr-menu zr-panel ai-panel" data-testid="ai-tr-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🌐 AI 자막 번역</b>
            <label>언어 <select data-testid="ai-tr-lang" value={aiTr.lang} disabled={aiTr.busy} onChange={(e) => setAiTr({ ...aiTr, lang: e.target.value, res: null })}>{AISub.LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
            {aiTr.busy && <span className="meta" data-testid="ai-tr-busy">번역하는 중입니다…</span>}
            {aiTr.res && aiTr.res.ok && <span className="meta" data-testid="ai-tr-done">✓ SRT 로 저장했습니다 — {aiTr.res.path}{aiTr.res.missing && aiTr.res.missing.length ? ` (번역이 빠진 문장 ${aiTr.res.missing.length}개는 한국어 그대로)` : ''}</span>}
            {aiTr.res && !aiTr.res.ok && <span className="meta" data-testid="ai-tr-err">⚠ {aiTr.res.error}</span>}
            {aiTr.res && aiTr.res.ok && (() => { const sn = (capSel && capSel.shortsNum) || (dto && dto.projects && dto.projects[0] && dto.projects[0].shortsNum) || 1; const pj = dto && dto.projects ? dto.projects.find((p) => p.shortsNum === sn) : null; const on = pj && pj.dualSub === aiTr.res.lang; return (
              <label className="meta" data-testid="ai-dual-row"><input type="checkbox" data-testid="ai-dual" checked={!!on} onChange={(e) => dualSet(e.target.checked ? aiTr.res.lang : '', aiTr.res.path)} /> 🌐 이 번역을 <b>유튜브 MP4 에 둘째 자막 줄</b>로 굽기(첫 자막 아래 · .vrew 에는 안 들어갑니다)</label>); })()}
            <span className="meta">이 편 전체를 번역해 <b>자막 폴더에 .srt 파일</b>로 저장합니다(시각은 한국어 자막과 같음) · 나레이션·대본·음성은 바뀌지 않습니다 · 영상에 굽으려면 위 「둘째 자막 줄로 굽기」를 켜세요(MP4 만)</span>
            <div className="zr-btns"><button data-testid="ai-tr-run" disabled={aiTr.busy} onClick={aiTrRun}>번역해서 저장</button><button className="ghost" data-testid="ai-tr-close" onClick={() => setAiTr(null)}>닫기</button></div>
          </div>}
          {trPanel && <div className="vr-menu-bg" onMouseDown={() => setTrPanel(null)} />}
          {trPanel && <div className="vr-menu zr-panel tr-panel" data-testid="tr-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>◐ 화면 전환 · {trPanel.gs.map((g) => 'G' + g).join(' ')}</b>
            <label>종류 <select data-testid="tr-type" value={trPanel.type} onChange={(e) => transChange(e.target.value, trPanel.sec)}><option value="">없음(컷)</option>{CEff.TRANS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
            <label>길이 <input type="range" data-testid="tr-sec" min={CEff.TRANS_SEC.min} max={CEff.TRANS_SEC.max} step={CEff.TRANS_SEC.step} value={trPanel.sec} disabled={!trPanel.type} onChange={(e) => transChange(trPanel.type, Number(e.target.value))} /><span className="zr-v" data-testid="tr-v">{trPanel.sec}초</span></label>
            <span className="meta">🎬 이 그룹의 그림이 <b>앞 그림에서 바뀌는 자리</b>에 들어갑니다(경계 앞뒤로 겹쳐 섞음 — 길이·음성·자막 시간은 그대로) · 유튜브 <b>MP4 에만</b> 들어갑니다(.vrew 는 전환을 담지 못합니다) · 앞뒤 둘 다 그림 한 장(영상·겹친 그림 제외)이고 서로 다른 그림일 때만 · 화이트보드 MP4 에는 적용되지 않습니다 · 미리보기 화면에는 보이지 않습니다</span>
            <div className="zr-btns"><button data-testid="tr-close" onClick={() => setTrPanel(null)}>닫기</button></div>
          </div>}
          {dnPanel && <div className="vr-menu-bg" onMouseDown={() => setDnPanel(null)} />}
          {dnPanel && <div className="vr-menu zr-panel dn-panel" data-testid="dn-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🔇 노이즈 줄이기 · 문장 {dnPanel.n}개</b>
            <div className="dn-levels">{CEff.DENOISE.map((d) => <button key={d.id} className={'ghost' + (dnPanel.level === d.id ? ' on' : '')} data-testid={'dn-' + d.id} onClick={() => denoiseSet(d.id)}>{d.label}</button>)}</div>
            <span className="meta">기본 노이즈 억제(ffmpeg afftdn)를 .vrew·MP4 를 만들 때 문장 소리에 구워 넣습니다 — 원본 음성은 그대로 · <b>AI 노이즈 제거가 아니라서</b> 일정한 잡음(바람·히스·험)에 효과가 있고 심한 잡음·소리가 섞인 잡음에는 한계가 있습니다 · 강할수록 목소리도 조금 먹먹해질 수 있습니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button data-testid="dn-close" onClick={() => setDnPanel(null)}>닫기</button></div>
          </div>}
          {volPanel && <div className="vr-menu-bg" onMouseDown={() => setVolPanel(null)} />}
          {volPanel && <div className="vr-menu zr-panel vol-panel" data-testid="vol-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🔉 볼륨 조절 · 문장 {volPanel.n}개</b>
            <label>볼륨 <input type="range" data-testid="vol-range" min={CEff.VOL.min * 100} max={CEff.VOL.max * 100} step={CEff.VOL.step * 100} value={volPanel.pct} onChange={(e) => volChange(Number(e.target.value))} /><span className="zr-v" data-testid="vol-v">{volPanel.pct}%</span></label>
            <span className="meta">100% = 원래 음량 · 0% = 무음 · 100% 를 넘기면 소리가 찌그러지지 않는 만큼만 커집니다(넘치는 부분은 자동으로 깎고 만들 때 알립니다 — 압축·리미터는 쓰지 않습니다) · 음량은 .vrew·MP4 를 만들 때 문장 음성에 구워집니다 · 이 화면 재생은 100% 까지만 들립니다 · 그룹 영상 소리·배경음악·삽입 오디오는 대상이 아닙니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button className="ghost" data-testid="vol-reset" onClick={() => volChange(100)}>100% 로</button><button data-testid="vol-close" onClick={() => setVolPanel(null)}>닫기</button></div>
          </div>}
          {flPanel && <div className="vr-menu-bg" onMouseDown={() => setFlPanel(null)} />}
          {flPanel && <div className="vr-menu zr-panel fl-panel" data-testid="fl-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>✳ 필터 · {flPanel.gs.map((g) => 'G' + g).join(' ')}</b>
            <div className="fl-grid">
              <button className={'fl-item' + (!flPanel.id ? ' on' : '')} data-testid="fl-none" onClick={() => pickFilter('')}>없음</button>
              {CEff.FILTERS.map((f) => <button key={f.id} className={'fl-item' + (flPanel.id === f.id ? ' on' : '')} data-testid={'fl-' + f.id} style={{ filter: CEff.cssFilter(f.id) }} onClick={() => pickFilter(f.id)}>{f.label}</button>)}
            </div>
            {flPanel.video && <span className="meta">🎞 영상 그룹은 .vrew·MP4 를 만들 때 다시 인코딩해 입힙니다(시간이 조금 더 걸립니다)</span>}
            <span className="meta">원본 그림은 그대로 두고 필터를 입힌 사본을 만들어 .vrew·MP4 에 씁니다 · Vrew 에서 열면 필터가 이미 입혀진 그림으로 보입니다(Vrew 쪽에서 끌 수 없음) · 배경색·확대·회전과 함께 쓸 수 있습니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button data-testid="fl-close" onClick={() => setFlPanel(null)}>닫기</button></div>
          </div>}
          {bgPanel && <div className="vr-menu-bg" onMouseDown={() => setBgPanel(null)} />}
          {bgPanel && <div className="vr-menu zr-panel bg-panel" data-testid="bg-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>🎨 클립 배경색 · {bgPanel.gs.map((g) => 'G' + g).join(' ')}</b>
            <label>색 <input type="color" data-testid="bg-color" value={bgPanel.color || '#000000'} onChange={(e) => bgChange(e.target.value)} /><span className="zr-v" data-testid="bg-color-v">{bgPanel.color || '없음'}</span></label>
            <div className="bg-swatches">{['#000000', '#ffffff', '#1f2937', '#0b3d2e', '#7c2d12', '#3b0764'].map((c) => <button key={c} className="bg-sw" data-testid="bg-sw" title={c} style={{ background: c }} onClick={() => bgChange(c)} />)}</div>
            {bgPanel.boxed && <span className="meta" data-testid="bg-note-box">⚠ 이 그림은 ① 칸에서 직접 옮기고 줄인 자리가 있어 배경색이 쓰이지 않습니다(자리 원래대로를 하면 쓰입니다)</span>}
            {bgPanel.video && <span className="meta">🎞 영상 그룹은 화면에 꽉 차지 않는 영상(맞추기·가로↔세로)만 띠에 색이 보이고, 만들 때 다시 인코딩해 입힙니다</span>}
            <span className="meta">맞추기(레터박스)로 생기는 위아래·좌우 띠와 투명한 PNG 의 투명한 부분에 칠합니다 · 꽉 채우기면 보이지 않습니다 · 켄번스·확대·회전과 함께 움직입니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button className="ghost" data-testid="bg-clear" onClick={() => bgChange('')}>없음(기본 검정)</button><button data-testid="bg-close" onClick={() => setBgPanel(null)}>닫기</button></div>
          </div>}
          {zrPanel && <div className="vr-menu-bg" onMouseDown={() => setZrPanel(null)} />}
          {zrPanel && <div className="vr-menu zr-panel" data-testid="zr-panel" onMouseDown={(e) => e.stopPropagation()}>
            <b>⤢ 확대 및 회전 · {zrPanel.gs.map((g) => 'G' + g).join(' ')}</b>
            <label>확대 <input type="range" data-testid="zr-zoom" min={CEff.ZOOM.min} max={CEff.ZOOM.max} step={CEff.ZOOM.step} value={zrPanel.zoom} onChange={(e) => zrChange({ zoom: Number(e.target.value) })} /><span className="zr-v" data-testid="zr-zoom-v">{zrPanel.zoom}%</span></label>
            <label>회전 <input type="range" data-testid="zr-rot" min={CEff.ROT.min} max={CEff.ROT.max} step={CEff.ROT.step} value={zrPanel.rot} onChange={(e) => zrChange({ rot: Number(e.target.value) })} /><span className="zr-v" data-testid="zr-rot-v">{zrPanel.rot}°</span></label>
            <span className="meta">그림 가운데를 기준으로 합니다 · ① 칸에서 끌어 옮긴 자리는 그 자리 가운데 기준 · 회전하면 켄번스는 꺼집니다 · 화이트보드 MP4 에는 적용되지 않습니다</span>
            <div className="zr-btns"><button className="ghost" data-testid="zr-reset" onClick={() => zrChange({ zoom: 100, rot: 0 })}>초기화</button><button data-testid="zr-close" onClick={() => setZrPanel(null)}>닫기</button></div>
          </div>}
          {markerList && <div className="vr-menu-bg" onMouseDown={() => setMarkerList(null)} />}
          {markerList && (() => {
            const es = markerEntries();
            return (<div className="vr-menu marker-list" data-testid="marker-list" style={{ left: Math.max(8, Math.min(markerList.x, window.innerWidth - 340)), top: Math.min(markerList.y, window.innerHeight - 320) }} onMouseDown={(e) => e.stopPropagation()}>
              <b>⚑ 마커 {es.length}개</b>
              {!es.length && <span className="meta">아직 없습니다 — 클립을 고르고 우클릭 ▸ 마커</span>}
              <div className="marker-items">
                {es.map((x, i) => (
                  <button key={x.groupNum + ':' + x.sentIdx} className="marker-item" data-testid="marker-item" data-n={x.n} onClick={() => { setMarkerList(null); jumpToClip(x.sn, x.n); }}>
                    <span className="mi-n">{x.n != null ? String(x.n).padStart(2, '0') : '--'}</span><span className="mi-g">G{x.groupNum}</span><span className="mi-t">{x.text.length > 34 ? x.text.slice(0, 34) + '…' : x.text}</span>
                  </button>
                ))}
              </div>
            </div>);
          })()}
          {selByNum && <div className="vr-menu-bg" onMouseDown={() => setSelByNum(null)} />}
          {selByNum && <div className="vr-menu selnum" data-testid="selnum" onMouseDown={(e) => e.stopPropagation()}>
            <b>{selByNum.kind === 'scene' ? '씬 번호로 선택' : '클립 번호로 선택'}</b>
            <input autoFocus data-testid="selnum-input" value={selByNum.text} placeholder="예: 1-5, 8, 10~12" onChange={(e) => setSelByNum({ ...selByNum, text: e.target.value })}
              onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); applySelByNum(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSelByNum(null); } }} />
            <button data-testid="selnum-ok" onClick={applySelByNum}>선택</button>
          </div>}
          {wsOn && clipCtx && clipSelOk() && (() => {
        // 🖱 클립 오른쪽 클릭 메뉴(Vrew 모양) — 없는 기능은 「준비 중」으로 흐리게(막대와 같은 약속)
        const n = capSel.items.length; const cg = clipGroup();
        const W = 244, SW = 230;
        const left = Math.max(4, Math.min(clipCtx.x, window.innerWidth - W - 8));
        const mh = Math.min(window.innerHeight - 8, 640);
        const top = Math.max(4, Math.min(clipCtx.y, window.innerHeight - mh - 4));
        const subLeft = left + W + 4 + SW > window.innerWidth ? Math.max(4, left - SW - 4) : left + W + 4;
        const run = (fn) => () => { setClipCtx(null); fn(); };
        const hov = (sub) => (e) => { if (!sub && e.currentTarget.closest('.clip-ctx-sub')) return;   // 하위 칸 안의 줄에 닿는다고 그 칸을 닫지 않는다
          const r = e.currentTarget.getBoundingClientRect(); setClipCtx((c) => (c && (c.sub !== sub || (sub && c.subY !== r.top)) ? { ...c, sub, subY: r.top } : c)); };
        const Row = ({ icon, label, onClick, soon, sub, kbd, dis, tid }) => (
          <button className={'cx-row' + (soon || dis ? ' soon' : '') + (sub && clipCtx.sub === sub ? ' open' : '')} data-testid={tid} onMouseEnter={hov(sub || null)}
            onClick={sub ? hov(sub) : (dis || soon ? () => clipSoon(label) : onClick)}>
            <span className="cx-ic">{icon}</span><span className="cx-t">{label}</span>
            {kbd ? <span className="cx-k">{kbd}</span> : sub ? <span className="cx-k">▸</span> : soon ? <span className="cx-k">준비 중</span> : null}
          </button>
        );
        const subTop = Math.max(4, Math.min(clipCtx.subY - 6, window.innerHeight - 330));
        const g = cg ? cg.g : '';
        return (<>
          <div className="vr-menu-bg" data-testid="cx-bg" onMouseDown={() => setClipCtx(null)} onContextMenu={(e) => { e.preventDefault(); setClipCtx(null); }} />
          <div className="vr-menu clip-ctx" data-testid="clip-ctx" style={{ left, top, width: W, maxHeight: mh }} onMouseDown={(e) => e.preventDefault()}>
            {/* 🎤 v0.7.96 — 맨 위: 고른 클립(문장)의 음성을 채널 목소리·시드 그대로 다시 만든다(막대의 「🎤 다시 만들기」와 같은 함수 clipTts) */}
            <Row icon="🎤" label="목소리 다시 만들기" onClick={run(() => clipTts(false))} tid="cx-voice-redo" />
            <div className="vr-sep" />
            <div className="cx-top" onMouseEnter={hov(null)}>
              <button data-testid="cx-cut" title="잘라내기 (Ctrl+X)" onClick={run(() => clipCopy(true))}>✂</button>
              <button data-testid="cx-copy" title="복사 (Ctrl+C)" onClick={run(() => clipCopy(false))}>⧉</button>
              <button data-testid="cx-paste" title={clipBoard ? '붙여넣기 (Ctrl+V)' : '붙여넣기 — 먼저 복사하거나 잘라내세요'} disabled={!clipBoard} onClick={run(clipPaste)}>📋</button>
            </div>
            <div className="vr-sep" />
            <Row icon="☑" label="클립 선택" sub="sel" tid="cx-sel" />
            <Row icon="⊟" label="클립 합치기" dis={n < 2} onClick={run(clipMerge)} tid="cx-merge" />
            <Row icon="✂" label="클립 나누기" onClick={clipSplitHere} tid="cx-split" />
            <Row icon="⊞" label="선택한 클립으로 새 씬 만들기" onClick={clipNewScene} tid="cx-newscene" />
            <Row icon="🎙" label="음성 덮어쓰기" onClick={() => clipVoiceOverwrite(false)} tid="cx-overwrite-voice" />
            <Row icon="🎤" label="녹음해서 덮어쓰기" onClick={() => openRec()} tid="cx-rec" />
            <Row icon="📱" label="핸드폰에서 받기" onClick={() => openPhone()} tid="cx-phone" />
            <Row icon="↩" label="덮어쓴 음성 해제" onClick={() => clipVoiceOverwrite(true)} tid="cx-overwrite-clear" />
            <div className="vr-sep" />
            <Row icon="⚑" label="마커" kbd={(() => { const ss = capSel ? capSel.items.map((it) => capSentence(capSel.shortsNum, it.groupNum, it.sentIdx)).filter(Boolean) : []; return ss.length && ss.every((s) => s.mk) ? '✓' : null; })()} onClick={run(() => clipMarker('toggle'))} tid="cx-marker" />
            <Row icon="⚐" label="마커 모아 보기" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setClipCtx(null); setMarkerList({ x: Math.min(r.left, window.innerWidth - 340), y: Math.max(8, r.top) }); }} tid="cx-marker-list" />
            <Row icon="▤" label="전체 자막 복사하기" onClick={copyAllCaptions} tid="cx-copyall" />
            <div className="vr-sep" />
            <Row icon="🌐" label="번역하기" soon />
            <Row icon="⇥" label="무음 구간 줄이기" sub="quiet" tid="cx-quiet" />
            <div className="vr-sep" />
            <Row icon="✨" label="AI 이미지 자동삽입" onClick={clipAiAuto} tid="cx-ai-auto" />
            <Row icon="🎞" label="영상 장면 전환 찾기" onClick={() => openSceneFind()} tid="cx-scene-find" />
            <Row icon="🖼" label="이미지 삽입" sub="img" tid="cx-img" />
            <Row icon="🎞" label="비디오 삽입" sub="vid" tid="cx-vid" />
            <Row icon="T" label="텍스트 삽입" onClick={() => openTextIns('basic')} tid="cx-text-ins" />
            <Row icon="☺" label="캐릭터 삽입" soon />
            <div className="vr-sep" />
            <Row icon="▭" label="빈 클립 삽입" onClick={() => openPadPanel()} tid="cx-pad" />
            <Row icon="⋯" label="빈 워드 삽입" onClick={() => openWordPause('blank')} tid="cx-blank-word" />
            <Row icon="❄" label="정지 워드 삽입" onClick={() => openWordPause('pause')} tid="cx-pause-word" />
            <div className="vr-sep" />
            <Row icon="🎛" label="효과" sub="fx" tid="cx-fx" />
            <div className="vr-sep" />
            <Row icon="ⓘ" label="작업 파일 정보" onClick={run(showFileInfo)} tid="cx-fileinfo" />
          </div>
          {clipCtx.sub && <div className="vr-menu clip-ctx clip-ctx-sub" data-testid={'cx-sub-' + clipCtx.sub} style={{ left: subLeft, top: subTop, width: SW }} onMouseDown={(e) => e.preventDefault()}>
            {clipCtx.sub === 'sel' && <>
              <Row icon="▢" label="현재 클립" onClick={() => ctxSelect('cur')} tid="cx-sel-cur" />
              <Row icon="▣" label="전체" kbd="Ctrl+A" onClick={() => ctxSelect('all')} tid="cx-sel-all" />
              <Row icon="#" label="클립 번호로 선택" onClick={() => openSelByNum('clip')} tid="cx-sel-num" />
              <Row icon="#" label="씬 번호로 선택" onClick={() => openSelByNum('scene')} tid="cx-sel-scene" />
              <Row icon="1" label="홀수 클립" onClick={() => ctxSelect('odd')} tid="cx-sel-odd" />
              <Row icon="2" label="짝수 클립" onClick={() => ctxSelect('even')} tid="cx-sel-even" />
              <Row icon="⇄" label="선택 반전" onClick={() => ctxSelect('inv')} tid="cx-sel-inv" />
              <Row icon="🎙" label="AI 목소리 클립" onClick={() => ctxSelect('voice')} tid="cx-sel-voice" />
            </>}
            {clipCtx.sub === 'img' && <>
              <Row icon="🖥" label="PC에서 불러오기" onClick={run(clipInsertFile)} tid="cx-img-pc" />
              <Row icon="🗂" label="내 이미지" onClick={run(clipInsertFile)} tid="cx-img-mine" />
              <Row icon="🖼" label="무료 이미지" onClick={() => openStockForSel('photo')} tid="cx-img-free" />
              <Row icon="✨" label={'AI 이미지 G' + g} onClick={run(() => { if (cg) runRegen(cg.sn, cg.g); })} tid="cx-img-ai" />
            </>}
            {clipCtx.sub === 'vid' && <>
              <Row icon="🖥" label="PC에서 불러오기" onClick={run(clipInsertFile)} tid="cx-vid-pc" />
              <Row icon="🗂" label="내 비디오" onClick={run(clipInsertFile)} tid="cx-vid-mine" />
              <Row icon="🎞" label="무료 비디오" onClick={() => openStockForSel('video')} tid="cx-vid-free" />
              <Row icon="🎬" label={'AI 비디오 G' + g} onClick={run(() => { if (cg) runGroupVid(cg.sn, cg.g); })} tid="cx-vid-ai" />
            </>}
            {clipCtx.sub === 'quiet' && <>
              {[0.1, 0.2, 0.3, 0.5, 1].map((v) => <Row key={v} icon="⇥" label={'쉼 최대 ' + v + '초'} onClick={() => clipQuietSet(v, false)} tid={'cx-quiet-' + v} />)}
              <Row icon="⇤" label="앞뒤 여백도 줄이기 (0.3초)" onClick={() => clipQuietSet(0.3, true)} tid="cx-quiet-edge" />
              <Row icon="⊘" label="이 클립은 줄이지 않음" onClick={() => clipQuietSet(0, false)} tid="cx-quiet-off" />
              <Row icon="↺" label="채널 값으로 되돌리기" onClick={() => clipQuietSet(null, false)} tid="cx-quiet-reset" />
            </>}
            {clipCtx.sub === 'speed' && <>
              {[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].map((v) => <Row key={v} icon="⏩" label={v === 1 ? '보통 속도 (1×)' : v + '배속'} onClick={run(() => clipSpeedSet(v))} tid={'cx-speed-' + v} />)}
              <Row icon="◂" label="효과로 돌아가기" onClick={() => setClipCtx((c) => (c ? { ...c, sub: 'fx' } : c))} tid="cx-speed-back" />
            </>}
            {clipCtx.sub === 'fx' && <>
              <Row icon="✳" label="필터" onClick={() => openFilterPanel()} tid="cx-fx-filter" />
              <Row icon="⤢" label="확대 및 회전" onClick={() => openZoomRot()} tid="cx-fx-zoomrot" />
              <Row icon="◐" label="화면 전환" onClick={() => openTransPanel()} tid="cx-fx-trans" />
              <Row icon="🔉" label="볼륨 조절" onClick={() => openVolPanel()} tid="cx-fx-volume" />
              <Row icon="🔇" label="노이즈 줄이기" onClick={() => openDenoise()} tid="cx-fx-denoise" />
              <Row icon="⏩" label="배속 효과" onClick={() => setClipCtx((c) => (c ? { ...c, sub: 'speed' } : c))} tid="cx-speed" />
              <Row icon="▣" label={'맞춤 G' + g} onClick={run(() => { if (cg) setGroupLook(cg.sn, cg.g, { fill: 'contain' }); })} tid="cx-fx-contain" />
              <Row icon="■" label={'채움 G' + g} onClick={run(() => { if (cg) setGroupLook(cg.sn, cg.g, { fill: 'cover' }); })} tid="cx-fx-cover" />
              <Row icon="🎨" label="클립 배경색" onClick={() => openBgPanel()} tid="cx-fx-bg" />
            </>}
          </div>}
        </>);
      })()}
          {insMenu && (() => {
        const pj = dto && dto.projects ? dto.projects.find((x) => x.shortsNum === insMenu.sn) : null;
        const o = pj && (pj.overlays || []).find((x) => x.id === insMenu.id);
        if (!o) return null;
        const cc = ovClips((linesMap.get(insMenu.sn) || {}).list, o);
        const n = cc.total || 1, cur = curClip(insMenu.sn);
        const go = (fn) => () => { setInsMenu(null); fn(); };
        return (<>
          <div className="vr-menu-bg" onMouseDown={() => setInsMenu(null)} />
          <div className="vr-menu fit" data-testid="ins-menu" style={{ left: Math.min(insMenu.x, window.innerWidth - 260), top: Math.min(insMenu.y, window.innerHeight - 260) }}>
            {/* 🔑 파일 이름은 앞 몇 글자만 — 긴 이름이 메뉴 폭을 늘렸다(로이 2026-09-25) · 전체 이름은 툴팁 */}
            {/* 메뉴 폭 = 항목 기준(그림 메뉴와 같은 규칙 · 로이 2026-09-26) — 머리줄은 폭 계산에 안 끼고 이름은 …, 상태는 줄바꿈 */}
            <div className="vr-cur vr-ins-h" title={`${o.name || ''} — 지금: ${ovClipTxt(cc)}${o.once ? ' · 1회' : ''} · 현재 클립 ${cur}`}>
              <span className="t">{o.kind === 'audio' ? '🎵' : o.kind === 'video' ? '🎬' : '🖼'} {shortName(o.name)}</span>
              <span className="s">지금: {ovClipTxt(cc)}{o.once ? ' · 1회' : ''} · 현재 클립 {cur}</span>
            </div>
            <button onClick={go(() => insRange(insMenu.sn, o.id, 1, n))}>전체 클립으로</button>
            <button onClick={go(() => insRange(insMenu.sn, o.id, 1, cur))}>처음부터 현재 클립까지</button>
            <button onClick={go(() => insRange(insMenu.sn, o.id, cur, n))}>현재 클립부터 끝까지</button>
            {(o.kind === 'audio' || o.kind === 'video') && (
              <button data-testid="ins-once" title={`시작 클립(${cc.f})부터 ${o.kind === 'video' ? '영상' : '오디오'} 길이만큼만 — 한 번 재생하고 멈춥니다(반복 안 함)`}
                onClick={go(() => insOnce(insMenu.sn, o.id))}>{o.once ? '✓ ' : ''}{o.kind === 'video' ? '영상(소리) 1회 재생까지' : '오디오 1회 재생까지'}</button>
            )}
            <button onClick={go(() => insRange(insMenu.sn, o.id, null, null, { n, cur: `${cc.f || 1}-${cc.t || n}` }))}>직접 입력…</button>
            <div className="vr-sep" />
            <button className="vr-del" data-testid="ins-del" onClick={go(async () => { const r = await overlayOp({ shortsNum: insMenu.sn, op: 'remove', id: o.id }); if (r && r.ok) setStatus(`🗑 「${o.name || '삽입'}」을 지웠습니다 (Ctrl+Z 되돌리기)`); })}>🗑 삭제</button>
          </div>
        </>);
      })()}
      {/* ② 위 얇은 막대 — 진행 통계 + 보기 전환(Vrew 「개요/상세」 자리) */}
          <div className="work-top" data-testid="work-top">
          {queue && queue[mode] && queue[mode].items.length > 0 && (
            <QueueList onBackup={mode === 'longform' ? () => setBackupDlg(true) : null} items={queue[mode].items} makeProg={makeProg} stageRun={stageRun} headerCh={presetName} onSelect={pickQueueItem} onRemove={removeQueueItem} />
          )}
          <div className="clipbar" data-testid="clipbar">
            {workTimes}
            <span className="grow" />
            <span className="seg" title="되돌리기 Ctrl+Z · 다시 하기 Ctrl+Y — 문장 고치기·클립 합치기·자막 서식·그림 적용 범위·그룹 합치기/분할">
              <button data-testid="undo-btn" disabled={!loaded} onClick={() => runUndo(false, true)}>↶</button>
              <button data-testid="redo-btn" disabled={!loaded} onClick={() => runUndo(true, true)}>↷</button>
            </span>
            {view === 'clips' && (
              <span className="seg" title="개요 = 줄만 촘촘히 · 상세 = 클립마다 화자·시각 + 어절 칩(누르면 그 단어만 서식)">
                <button className={!clipDetail ? 'on' : ''} data-detail="0" onClick={() => pickClipDetail(false)}>개요</button>
                <button className={clipDetail ? 'on' : ''} data-detail="1" onClick={() => pickClipDetail(true)}>상세</button>
              </span>
            )}
            <span className="seg" title="보기 — 클립(Vrew 식 3칸) / 카드(옛 3열 그룹 카드)">
              <button className={view === 'clips' ? 'on' : ''} data-view="clips" onClick={() => { if (playerOpen) stopPlayer(); pickView('clips'); }}>클립</button>
              <button className={view === 'cards' ? 'on' : ''} data-view="cards" onClick={() => { if (playerOpen) stopPlayer(); pickView('cards'); }}>카드</button>
            </span>
          </div>
          </div>
          {isLf && dto && dto.projects && dto.projects.some((pj) => (pj.overlays || []).length) && (
            <div className="ovbar" data-testid="ovbar">
              {dto.projects.map((pj) => (pj.overlays || []).map((o, i, arr) => (
                <span key={o.id} className={'ovchip' + (o.broken ? ' broken' : '')} data-testid="ovchip" title={o.file}>
                  {o.kind === 'video' ? '🎬' : o.kind === 'audio' ? '🎵' : '🖼'} <b title={o.name || ''}>{shortName(o.name || String(o.file || '').split(/[\/]/).pop())}</b>{o.once ? <span className="meta"> · 1회</span> : null}
                  <button className="ghost" data-testid="ov-range" title="적용 범위 변경 · 삭제" onClick={(e) => openInsMenu(pj.shortsNum, o.id, e.currentTarget)}>
                    {o.broken ? '범위 잃음' : ovClipTxt(ovClips((linesMap.get(pj.shortsNum) || {}).list, o))} ▾</button>
                  {(o.kind === 'audio' || o.kind === 'video') && <><span className="meta">{o.kind === 'video' ? '🔊' : ''}</span><input className="nbox" data-testid="ov-vol" type="number" min="0" max="200" step="5" style={{ width: 44 }} title={o.kind === 'video' ? '영상 소리 음량 % (0 = 소리 끔)' : '음량 %'} value={o.volume}
                    onChange={(e) => overlayOp({ shortsNum: pj.shortsNum, op: 'vol', id: o.id, volume: e.target.value })} /><span className="meta">%</span></>}
                  {o.box && o.kind !== 'audio' && <button className="ghost" title="화면 가득으로(자리·크기 원래대로)" onClick={() => overlayOp({ shortsNum: pj.shortsNum, op: 'box', id: o.id, box: null })}>⛶</button>}
                  {arr.length > 1 && <button className="ghost" title="한 층 위로(그림·영상)" disabled={i === arr.length - 1} onClick={() => overlayOp({ shortsNum: pj.shortsNum, op: 'order', id: o.id, dir: 'up' })}>▲</button>}
                  {arr.length > 1 && <button className="ghost" title="한 층 아래로" disabled={i === 0} onClick={() => overlayOp({ shortsNum: pj.shortsNum, op: 'order', id: o.id, dir: 'down' })}>▼</button>}
                  <button className="ghost" title="삭제(파일은 남습니다 · Ctrl+Z 되돌리기)" data-testid="ov-del" onClick={() => overlayOp({ shortsNum: pj.shortsNum, op: 'remove', id: o.id })}>🗑</button>
                </span>
              )))}
            </div>
          )}
          <ErrorBoundary><Cards dto={dto} isLf={isLf} capCharsN={effCap} layout={view} detail={view === 'clips' && clipDetail} linesMap={linesMap}
            cursor={cursor} onCursor={(sn, n) => userCursor({ shortsNum: sn, n })}
            capBase={capBase} capSel={capSelV} onPickCapLine={pickCapLine} onPickCapChars={pickCapChars}
            onTts={runTts} onImg={runImg} onVid={runVid} onImgVid={runImgVid} onTtsImg={runTtsImg} onTtsImgVid={runTtsImgVid} onBulk={runBulk}
            onPlayGroup={playGroup} onRegen={runRegen} onEditImg={runEditImg} onUpscale={runUpscale} chanVsound={chanVsound}
            onAttach={attachAsset} onClear={clearAsset}
            onPreview={(kind, src, caption) => setPreview({ kind, src, caption: caption || '' })}
            onPlayFrom={playFrom} onGroupTts={runGroupTts} onGroupVid={runGroupVid} onShowPrompt={showPrompt} onSplit={splitGroup} onMerge={mergeGroup} onRange={isLf ? setVisualRange : null} onLook={isLf ? setGroupLook : null} aiNotice={isLf && aiNotice} onAiRange={isLf ? setAiRange : null} onAiPop={isLf ? setAiPop : null} aiRangeReq={aiRangeReq} onAiRangeDone={() => setAiRangeReq(null)} onInsMark={isLf ? openInsMenu : null} onInsRange={isLf ? insRange : null} onClipVoice={isLf ? openSpeakerVoice : null} onClipMove={isLf ? clipMove : null} onSplitAt={isLf ? splitGroupAt : null} onClipAdd={isLf ? openClipAdd : null} clipAdd={clipAdd} onVtrim={isLf ? openVtrim : null} onRename={isLf ? renameGroup : null} onWordPlay={isLf ? playFromWord : null} onWordDelete={isLf ? deleteWords : null} cardPause={isLf ? cardPause : 0} playing={playerOpen ? { key: playKey } : null}
            edit={{
              cur: sentEdit, ref: sentEditRef, busy: sentBusy,
              start: startSentEdit, commit: commitSentEdit, cancel: cancelSentEdit,
              splitAt: splitSentAtCursor, mergeUp: mergeSentUp, mergeNext: mergeSentNext,
              note: setStatus, lineKey: lineEditKey, navOut: navOutOfSentence, navTo: navEditTo, play: playFromEdit, stopIfPlaying, fmtClip, openHist: openClipHist,
              across: (d) => { if (!sentEdit) return; mergeAcross(d); },
            }} /></ErrorBoundary>
          </>)}
        </main>
        {/* ③ 자세한 설정 — ⚙ 고급·✨ 효과를 열 때만(예전엔 화면 위에 떠 있는 창이었다) */}
        {aiEdit && aiPanel === 'fmt' && !noProduction && (
          <aside className="cf-side pane3" data-testid="cf-side-ai">
            <CaptionFormatPanel value={CF.aiNoticeFmt(aiCfg)} onChange={patchAiFmt} title="🏷 AI 고지 서식(이 채널 모든 영상)" onClose={() => setAiPanel(null)} onReset={() => saveAiCfg({ fmt: undefined, pos: undefined }, '🏷 AI 고지 모양을 기본으로 되돌렸습니다')} />
          </aside>
        )}
        {!aiEdit && capSel && capPanel && !noProduction && (
          <aside className="cf-side pane3" data-testid="cf-side">
            {capPanel === 'fmt'
              ? <CaptionFormatPanel value={capSelFmt()} onChange={(p) => applyCapFmt(p)} title={(capScope === 'all' && capSel.mode === 'lines' ? '모든 자막' : capSelLabel()) + ' 서식'} onClose={() => setCapPanel(null)} onReset={() => clearCapFmt(null)} pos={capSelPos()} scope={capScope} onScope={setCapScope} />
              : <CaptionAnimPanel value={capSelFmt().anim} onChange={(a) => applyCapFmt({ anim: a })} title={capSelLabel() + ' 애니메이션'} onClose={() => setCapPanel(null)} onReset={() => clearCapFmt(['anim'])} />}
          </aside>
        )}
      </div>
      {!logDocked && logBox}

      {mediaLoad && (
        <div className="mload" data-testid="media-load">
          <div className="mload-card">
            <div className="mload-t"><span className="spin" /> 그림·영상을 불러오는 중… <b>{mediaLoad.done}/{mediaLoad.total}</b></div>
            <div className="mload-bar"><i style={{ width: (mediaLoad.total ? (mediaLoad.done / mediaLoad.total) * 100 : 0).toFixed(1) + '%' }} /></div>
            <div className="mload-d">이미지 {mediaLoad.img}/{mediaLoad.imgT} · 영상 {mediaLoad.vid}/{mediaLoad.vidT} · {mediaLoad.sec.toFixed(0)}초
              <span className="mload-h">구글 드라이브에서 받아 오는 중이라 처음 열 때 오래 걸립니다 — 작업은 그대로 할 수 있습니다</span></div>
            <button className="ghost" onClick={() => { mediaLoadHiddenRef.current = true; setMediaLoad(null); }}>숨기기</button>
          </div>
        </div>
      )}
      {preview && <PreviewModal preview={preview} onClose={() => setPreview(null)} setStatus={setStatus} />}

      {/* 카드 보기·출판·리모션 — 미리보기 재생은 예전처럼 화면을 덮는 창(스테이지 DOM 은 하나 — 클립 보기에선 ① 칸 안에 있다) */}
      {!wsOn && (
        <div id="player" className={playerOpen ? 'show' : ''}>{stageEl}</div>
      )}

      {infoEdit && (
        <div className="modal-bg show" style={{ zIndex: 96 }} data-testid="info-edit-dlg" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setInfoEdit(null); }}>
          <div className="modal-card" style={{ width: 'min(560px, 92vw)' }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>📇 정보 카드 글 고치기 — {infoEdit.kind === 'words' ? '🔤 낱말 카드' : infoEdit.kind === 'check' ? '✅ 확인표' : '📊 표'}</div>
            {infoEdit.kind === 'words' && (<>
              <div className="meta">낱말은 「 | 」 로 나눕니다(최대 3개 권장).</div>
              <input data-testid="info-edit-words" autoFocus style={{ width: '100%', marginTop: 6 }} value={infoEdit.wordsText} onChange={(ev) => setInfoEdit({ ...infoEdit, wordsText: ev.target.value, err: '' })} />
            </>)}
            {infoEdit.kind === 'check' && (<>
              <div className="meta">한 줄 문구(14자 안쪽 권장).</div>
              <input data-testid="info-edit-text" autoFocus style={{ width: '100%', marginTop: 6 }} value={infoEdit.text} onChange={(ev) => setInfoEdit({ ...infoEdit, text: ev.target.value, err: '' })} />
            </>)}
            {infoEdit.kind === 'table' && (<>
              <div className="meta">제목</div>
              <input data-testid="info-edit-title" autoFocus style={{ width: '100%', marginTop: 4 }} value={infoEdit.title} onChange={(ev) => setInfoEdit({ ...infoEdit, title: ev.target.value, err: '' })} />
              <div className="meta" style={{ marginTop: 8 }}>표 — 한 줄이 한 행 · 칸은 「 | 」 로 나눕니다(첫 줄 = 머리)</div>
              <textarea data-testid="info-edit-rows" rows={6} style={{ width: '100%', marginTop: 4, fontFamily: 'inherit' }} value={infoEdit.rowsText} onChange={(ev) => setInfoEdit({ ...infoEdit, rowsText: ev.target.value, err: '' })} />
              <div className="meta" style={{ marginTop: 8 }}>출처(없으면 비움)</div>
              <input data-testid="info-edit-source" style={{ width: '100%', marginTop: 4 }} value={infoEdit.source} onChange={(ev) => setInfoEdit({ ...infoEdit, source: ev.target.value, err: '' })} />
            </>)}
            <div className="meta" style={{ marginTop: 8 }}>⚠ 숫자를 고치면 「팩트시트 대조 필요」 경고가 뜹니다. 대본(.md)의 그 표시 줄만 바뀌고 낭독·🖼️·🎬 줄은 그대로입니다.</div>
            {infoEdit.err && <div style={{ color: 'var(--fg-b00020,#b00020)', marginTop: 6 }} data-testid="info-edit-err">⚠ {infoEdit.err}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button className="ghost" onClick={() => setInfoEdit(null)}>취소</button>
              <button data-testid="info-edit-save" onClick={saveInfoEdit}>저장</button>
            </div>
          </div>
        </div>
      )}
      {/* 🏷 채널 AI 고지 서식 — 채널 편집 값(ch.aiFmt)에 바로 들어가고 「저장」으로 저장 */}
      {aiFmtDlg && ch && (
        <div className="modal-bg show" style={{ zIndex: 95 }} data-testid="aifmtdlg">
          <div className="modal-card cf-dlg wide">
            <div className="cf-dlgh"><h3>🏷 AI 고지 서식</h3><span className="meta">이 채널의 모든 영상(.vrew·MP4)에 적용 · 「저장」을 눌러야 채널에 저장됩니다</span><button className="ghost" onClick={() => setAiFmtDlg(false)}>닫기</button></div>
            <div className="cf-dlgb">
              <CaptionFormatPanel value={CF.aiNoticeFmt({ fmt: ch.aiFmt })} onChange={(p) => setCh((cur) => ({ ...cur, aiFmt: CF.mergeAll(cur.aiFmt, p) || null }))} title="AI 고지 서식" wide />
            </div>
          </div>
        </div>
      )}
      {/* 🎨 채널 기본 자막 서식 — 채널 편집 창 위에 뜬다. 바꾸는 즉시 채널 편집 값(ch.capLong)에 들어가고, 채널 「저장」으로 저장된다 */}
      {capDlg && ch && ch[capDlg.key] && (() => {
        const key = capDlg.key;
        const val = { ...capLookOf(ch[key]), size: Number(ch[key].size) || 100 };
        const onChange = (p) => setCh((cur) => {
          const next = { ...cur[key], ...p };
          if (p.size != null) next.size = String(p.size);
          return { ...cur, [key]: next };
        });
        return (
          <div className="modal-bg show" style={{ zIndex: 95 }} data-testid="capdlg">
            <div className="modal-card cf-dlg wide">
              <div className="cf-dlgh"><h3>🎨 채널 기본 자막 서식</h3><span className="meta">이 채널의 모든 자막에 적용 · 줄마다 다르게 하려면 메인 화면에서 자막 줄 번호를 누르세요 · 「저장」을 눌러야 채널에 저장됩니다</span><button className="ghost" onClick={() => setCapDlg(null)}>닫기</button></div>
              <div className="cf-dlgb">
                <CaptionFormatPanel value={val} onChange={onChange} title="서식" wide />
                <CaptionAnimPanel value={val.anim} onChange={(a) => onChange({ anim: a })} title="애니메이션(모든 줄)" />
              </div>
            </div>
          </div>
        );
      })()}
      {clipHist && (
        <div className="modal-bg show" style={{ zIndex: 96 }} data-testid="clip-hist" onMouseDown={(ev) => { if (ev.target === ev.currentTarget && !clipHist.busy) setClipHist(null); }}>
          <div className="modal-card" style={{ maxWidth: 560, maxHeight: '80vh', display: 'flex', flexDirection: 'column' }} onKeyDown={(ev) => { if (ev.key === 'Escape') setClipHist(null); }}>
            <h3>🕘 클립 {clipHist.n} 수정 이력</h3>
            <div className="meta" style={{ marginBottom: 6 }}>
              {clipHist.versions.length > 1 ? `원본 + 수정 ${clipHist.versions.length - 1}번 — 되돌리고 싶은 때를 고르세요. 되돌려도 다른 기록은 남습니다.` : '아직 고친 기록이 없습니다. 이 클립의 글을 고치면 여기에 쌓입니다.'}
            </div>
            <div className="clip-hist-list" style={{ overflowY: 'auto', flex: '1 1 auto' }}>
              {clipHist.versions.map((v, i) => {
                const cur = i === clipHist.idx;
                return (
                  <div key={i} className={'clip-hist-row' + (cur ? ' cur' : '')} data-testid="clip-hist-row">
                    <div className="ch-top">
                      <b>{i === 0 ? '원본' : `수정 ${i}`}</b>
                      <span className="meta">{v.at ? new Date(v.at).toLocaleString('ko-KR', { hour12: false, timeZone: 'Asia/Seoul' }) : '처음 글'}</span>
                      {cur ? <span className="ch-now">지금</span> : <button disabled={clipHist.busy} onClick={() => restoreClipHist(i)}>이 때로 돌아가기</button>}
                    </div>
                    <div className="ch-text">{v.text}</div>
                  </div>
                );
              })}
            </div>
            {clipHist.error && <div style={{ color: 'var(--fg-b3261e,#b3261e)', marginTop: 6 }}>⚠ {clipHist.error}</div>}
            <div className="mbtns"><button className="ghost" onClick={() => setClipHist(null)} disabled={clipHist.busy}>닫기</button></div>
          </div>
        </div>
      )}
      {clipMediaDlg && <ClipMediaPick kind={clipMediaDlg.kind} sn={clipMediaDlg.sn}
        mine={(() => { const pj = dto && dto.projects ? dto.projects.find((x) => x.shortsNum === clipMediaDlg.sn) : null; const out = []; const seen = new Set();
          for (const c of ((pj && pj.cuts) || [])) for (const [f, v] of [[c.imagePath, c.imageVersion], [c.videoPath, c.videoVersion]]) if (f && !seen.has(f)) { seen.add(f); out.push({ path: f, version: v, name: f.split(/[\\/]/).pop(), from: 'G' + c.num }); }
          for (const o of ((pj && pj.overlays) || [])) if (o.kind !== 'audio' && o.file && !seen.has(o.file)) { seen.add(o.file); out.push({ path: o.file, version: o.version, name: o.file.split(/[\\/]/).pop(), from: '삽입' }); }
          return out; })()}
        onClose={() => setClipMediaDlg(null)}
        onPick={async (file, kind) => { const m = clipMediaDlg; const ok = await addMediaClipFile(m, kind, file); if (ok !== false) setClipMediaDlg(null); return ok; }}
        onOpenKeys={() => { setClipMediaDlg(null); openSettings('keys'); }} />}
      {vtrimDlg && <VtrimModal c={vtrimDlg.c} target={vtrimDlg.target} onClose={() => setVtrimDlg(null)}
        onApply={(v) => { const d0 = vtrimDlg; setVtrimDlg(null); setGroupLook(d0.sn, d0.c.num, { vtrim: v }); }} />}
      {backupDlg && <BackupModal onClose={() => setBackupDlg(false)} onRestored={onBackupRestored} />}
      {stockDlg && <StockDialog target={stockDlg} onClose={() => setStockDlg(null)} onOpenKeys={() => { setStockDlg(null); openSettings('keys'); }}
        onAttached={(d, it) => { if (d) setDto(d); setStatus(`🔎 G${stockDlg.groupNum} 에 ${it.src === 'pexels' ? 'Pexels' : 'Pixabay'} ${it.kind === 'video' ? '영상' : '사진'}을 넣었습니다`); }} />}
      {nameAsk && (
        <div className="modal-bg show name-ask-layer">
          <div className="modal-card" style={{ maxWidth: 420 }}>
            <h3>{nameAsk.title || '이름 입력'}</h3>
            <input autoFocus style={{ width: '100%', boxSizing: 'border-box', padding: '7px 9px' }} value={nameAsk.value}
              onChange={(e) => setNameAsk({ ...nameAsk, value: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') nameAskOk(); else if (e.key === 'Escape') nameAskCancel(); }} />
            <div className="mbtns"><button onClick={nameAskOk}>확인</button><button className="ghost" onClick={nameAskCancel}>취소</button></div>
          </div>
        </div>
      )}

      {chOpen && ch && (
        <div className="modal-bg show">
          <div className="modal-card wide tabbed">
            <h3>⚙ 채널(프리셋) 편집 — {(ch._raw && ch._raw.name) || ch.name}</h3>
            {/* 섹션을 세로로 쌓지 않고 탭으로 나눈다 — 스크롤 없이 한 화면에 들어오게 (2026-08-14) */}
            <div className="tabbar">
              {/* 🎬 리모션 채널은 음성만 만든다 — 자막·이미지·비디오가 없으므로 그 두 탭을 감춘다. */}
              {[['list', '📋 채널'], ['basic', '🏠 기본·음성'],
                ...(ch.startMode === 'remotion' ? [] : [['caption', '📝 자막'], ['tools', '🖼 제작 도구']]),
                ['folder', '📁 폴더']].map(([id, lbl]) => (
                <button key={id} className={chTab === id ? '' : 'ghost'} style={{ padding: '5px 10px' }} onClick={() => setChTab(id)}>{lbl}</button>
              ))}
            </div>
            <div className="tabbody">

              {chTab === 'list' && (<div data-testid="ch-list-tab" style={{ display: 'flex', flexDirection: 'column', minHeight: 490 }}>   {/* v0.9.83 — 목록이 남는 높이를 채우고 「＋ 새 채널」은 맨 아래로(로이 2026-10-18 · 창 높이는 그대로 490) */}
                <Hint>
                  <b>✎ = 지금 편집 중</b> · <b>★ = 헤더에서 고른 작업 채널</b>.
                  <b>▲▼</b> 로 순서를 바꾸면 <b>바로 저장</b>됩니다(헤더 드롭다운에 이 순서로 보입니다).
                  이름을 누르면 그 채널로 <b>편집 대상이 바뀝니다</b> —
                  <b style={{ color: 'var(--danger)' }}>저장하지 않은 변경은 사라집니다.</b>
                </Hint>
                <div data-testid="ch-list-box" style={{ flex: '1 1 0', minHeight: 120, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 8, padding: 6 }}>
                  {(presets || []).map((p, i) => {
                    const editing = p.name === ((ch._raw && ch._raw.name) || ch.name);
                    return (
                      <div key={p.name} className="frow" style={{ gap: 6, alignItems: 'center', padding: '2px 0' }}>
                        <span className="meta" style={{ width: 24, textAlign: 'right', flex: '0 0 auto' }}>{i + 1}.</span>
                        {/* 🔑 테두리를 주면 입력칸처럼 보인다 — 목록은 글자만, 편집 중인 줄만 배경으로 드러낸다. */}
                        <button style={{ flex: 1, textAlign: 'left', padding: '4px 8px', cursor: editing ? 'default' : 'pointer',
                          border: 0, borderRadius: 6, fontSize: 13, color: 'var(--strong)',
                          background: editing ? '#f3ead9' : 'transparent',
                          fontWeight: editing ? 700 : 400 }}
                          title={editing ? '지금 편집 중인 채널입니다' : '이 채널 설정으로 바꿔 편집합니다'}
                          onClick={() => { if (!editing) openChannelEditor(p.name); }}>
                          {editing ? '✎ ' : ''}{p.name}{p.group ? <span className="meta"> · {p.group}</span> : null}
                          {p.name === presetName ? <span className="meta" title="헤더 드롭다운에서 선택된 작업 채널"> ★</span> : null}
                        </button>
                        <button className="ghost" style={{ flex: '0 0 auto', padding: '2px 8px' }} title="위로" disabled={i === 0} onClick={() => moveChannel(i, -1)}>▲</button>
                        <button className="ghost" style={{ flex: '0 0 auto', padding: '2px 8px' }} title="아래로" disabled={i === (presets || []).length - 1} onClick={() => moveChannel(i, 1)}>▼</button>
                      </div>
                    );
                  })}
                </div>
                <div className="subhead" style={{ marginTop: 12 }}>＋ 새 채널</div>
                <Hint>지금 편집 중인 <b>「{(ch._raw && ch._raw.name) || ch.name || '-'}」</b>의 설정을 복사해 만듭니다.</Hint>
                <div className="frow" style={{ gap: 6 }}>
                  <input style={{ flex: 1, padding: '6px 9px' }} placeholder="새 채널 이름"
                    value={newChanName} onChange={(e) => setNewChanName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') createChannel(); }} />
                  <button style={{ flex: '0 0 auto' }} onClick={createChannel}>만들기</button>
                </div>
              </div>)}

              {/* 🏠 기본·음성 탭(v0.9.84 — 옛 🏠 기본 + 🎙 음성을 한 탭으로 · 로이 2026-10-20). 균등 카드(.eqgrid) 5줄, 탭 높이 490px 안(스크롤 없음).
                  ① 이름·그룹·시작 화면·언어 ② 이미지 사전설정 ③ 이 채널 목소리 요약 ④ 시드·Clone강도·배속·문장무음·음량 ⑤ 🎭 화자별 목소리(OmniVoice 전용).
                  ⚠ 필드·저장(saveChannel)은 그대로 — 배치만 바꿨다. */}
              {chTab === 'basic' && (() => {
                const vi = chVoiceInfo && chVoiceInfo.name === ch.name ? chVoiceInfo : null;
                const engId = (vi && vi.id) || 'omnivoice';
                const isOmni = engId === 'omnivoice';
                return (<div className="basicvoice">
                <div className="eqgrid" style={{ '--n': 4 }}>
                  <div className="col"><div className="crow stack"><span className="l">채널 이름</span>
                    <input style={{ fontWeight: 700 }} value={ch.name || ''} placeholder="채널 이름"
                      onChange={(e) => setCh({ ...ch, name: e.target.value })} /></div>
                    <Hint>이름을 바꾸고 저장하면 채널명이 변경됩니다 (설정·큐 참조 유지)</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">그룹(구분)</span>
                    <input value={ch.group || ''} placeholder="예: 고전 / 역사" list="ch-group-list"
                      onChange={(e) => setCh({ ...ch, group: e.target.value })} />
                    <datalist id="ch-group-list">{[...new Set((presets || []).map((p) => p.group).filter(Boolean))].map((g) => <option key={g} value={g} />)}</datalist></div>
                    <Hint>같은 그룹 이름끼리 드롭다운에서 묶이고, 그룹마다 ─── 그룹명 ─── 구분선이 자동으로 들어갑니다. 비우면 구분 없음</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">시작 화면</span>
                    <select value={(ch.startMode === 'book' || ch.startMode === 'remotion') ? ch.startMode : 'longform'}
                      onChange={(e) => setCh({ ...ch, startMode: e.target.value })}>
                      <option value="longform">롱폼 (16:9)</option>
                      {feat('remotion') && <option value="remotion">🎬 리모션 (음성만)</option>}
                      {feat('book') && <option value="book">📖 출판</option>}
                    </select></div>
                    <Hint>{ch.startMode === 'remotion'
                      ? 'TSV(파일명＋문장)를 불러와 그 이름 그대로 mp3 를 만듭니다. 자막·이미지·영상은 리모션이 담당합니다'
                      : '이 채널을 고르면 이 화면으로 시작합니다 (음성 엔진은 OmniVoice 기본)'}</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">언어</span>
                    <select value={ch.language} onChange={(e) => setCh({ ...ch, language: e.target.value })}><option value="ko">한국어</option><option value="ja">日本語 (일본어)</option><option value="vi">Tiếng Việt (베트남어)</option><option value="en">English</option></select></div></div>
                </div>

                <div className="eqgrid" style={{ '--n': 1 }}>
                  <div className="col"><div className="crow stack"><label className="l">이미지 사전설정</label>
                    <textarea rows="2" placeholder="예: 30대 한국 남성, 회색 양복, 따뜻한 조명 (모든 이미지 공통)" value={ch.presetPrompt} onChange={(e) => setCh({ ...ch, presetPrompt: e.target.value })} /></div></div>
                </div>

                <div className="eqgrid" style={{ '--n': 1 }}>
                  <div className="col" data-testid="ch-voice-sum" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Face face={vi && vi.face} name={(vi && vi.vname) || refLabel(ch.voiceCloneRefAudio) || '?'} gender={vi && vi.gender} size={40} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{vi ? vi.engLabel : 'OmniVoice'} · {isOmni ? (refLabel(ch.voiceCloneRefAudio) || '참조음성 없음') : ((vi && vi.vname) || '목소리 없음')}</div>
                      <div className="meta" style={{ fontSize: 11 }}>{isOmni ? '내 GPU 서버 · 무료 · 이 참조음성(목소리)으로 읽습니다' : '유료 API — 목소리·모델·말투는 「🔊 음성 설정」에서 · 참조음성·Clone 강도·화자 목소리는 쓰지 않습니다'}</div>
                    </div>
                    <button className="ghost" data-testid="ch-voice-open" style={{ flex: '0 0 auto' }} title="엔진(OmniVoice·Gemini·MAI·타입캐스트·ElevenLabs)과 목소리를 카드로 고릅니다" onClick={() => openTtsEngines(ch.name)}>🔊 음성 설정에서 바꾸기</button>
                  </div>
                </div>

                <div className="eqgrid" style={{ '--n': 6 }}>
                  <div className="col"><div className="crow stack"><span className="l">시드</span>
                    <input className="nbox" type="number" value={ch.seed} onChange={(e) => setCh({ ...ch, seed: e.target.value })} /></div>
                    <Hint>같은 시드 = 편마다 같은 톤. OmniVoice·ElevenLabs 가 씁니다.</Hint></div>
                  <div className="col" data-testid="ch-omni-settings"><div className="crow stack"><label className="l">Clone강도</label>
                    <input className="nbox" type="number" step="0.1" disabled={!isOmni} value={ch.cfgValue} onChange={(e) => setCh({ ...ch, cfgValue: e.target.value })} /></div>
                    <Hint>{isOmni ? '참조음성을 얼마나 따라 할지(기본 2). 목소리(참조음성)는 「🔊 음성 설정에서 바꾸기」에서 고릅니다 — 미리듣기·🎨 보이스디자인도 그 창에 있습니다.' : '🎙 OmniVoice 로 읽을 때만 씁니다(저장된 값은 그대로 남아 있습니다 — OmniVoice 로 돌아가면 다시 씁니다).'}</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">배속</span>
                    <input className="n" type="number" step="0.05" min="0.5" max="2" value={ch.speedLong} onChange={(e) => setCh({ ...ch, speedLong: e.target.value })} /></div>
                    <Hint>음성 배속(0.5~2). ⚠ 배속·문장무음·음량을 바꾸면 그 채널 음성이 다음 변환 때 새로 만들어집니다.</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">문장무음 (초)</span>
                    <input className="n" type="number" step="0.1" min="0" max="5" value={ch.silenceSec} onChange={(e) => setCh({ ...ch, silenceSec: e.target.value })} /></div>
                    <Hint>문장을 읽고 난 뒤 넣는 무음(초). 모델이 이미 문장마다 0.35초를 붙이므로 실제 문장 간격은 여기에 0.35초가 더해집니다. 배속과 무관하게 넣은 값 그대로 붙습니다. 0 = 사용 안 함, 권장 0.5~1.5초. ⚠ 값을 바꾸면 그 채널 음성이 전량 다시 만들어집니다.</Hint></div>
                  <div className="col" data-testid="ch-quiet"><div className="crow stack"><span className="l">쉼 줄이기 (초)</span>
                    <input className="n" type="number" step="0.05" min="0" max="3" value={ch.quietMaxSec} onChange={(e) => setCh({ ...ch, quietMaxSec: e.target.value })} />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} checked={!!ch.quietEdge} onChange={(e) => setCh({ ...ch, quietEdge: e.target.checked })} /><span className="meta">앞뒤 여백도</span></label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}><input type="checkbox" style={{ width: 'auto' }} data-testid="ch-wordalign" checked={!!ch.wordAlign} onChange={(e) => setCh({ ...ch, wordAlign: e.target.checked })} /><span className="meta">단어 자리 맞추기</span></label></div>
                    <Hint>문장 안에서 이 길이보다 긴 쉼을 이 길이로 줄입니다(Vrew 「무음 구간 줄이기」). 0 = 끔, 권장 0.3~0.5초. 「앞뒤 여백도」를 켜면 모델이 문장 앞뒤에 붙이는 여백(약 0.35초)도 0.05초로 줄입니다(「문장무음」은 그대로). 🔤 「단어 자리 맞추기」(한국어)를 켜면 자막이 바뀌는 자리와 .vrew 단어 시각을 글자 수 비례 대신 **소리의 쉼·골짜기**에 놓습니다 — 「문장무음」이 길수록 지금 방식은 뒤쪽 자막이 늦게 바뀝니다(0.8초면 평균 0.26초). 꺼 두면 예전과 한 글자도 다르지 않습니다. 원래 음성 파일은 그대로 두고 줄인 사본을 쓰므로 0 으로 돌리면 원래 음성으로 돌아갑니다. 이미 만든 음성에도 다음 음성 변환·⚡ 만들기 때 적용됩니다.</Hint></div>
                  <div className="col"><div className="crow stack"><span className="l">음량 맞추기</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input type="checkbox" style={{ width: 'auto' }} checked={ch.ttsNormalize !== false}
                        onChange={(e) => setCh({ ...ch, ttsNormalize: e.target.checked })} />
                      <span className="meta">문장마다 같게</span>
                    </label>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input className="n" type="number" step="1" min="-30" max="-6" style={{ width: 56 }}
                        disabled={ch.ttsNormalize === false}
                        value={ch.ttsTargetDb != null && ch.ttsTargetDb !== '' ? ch.ttsTargetDb : -15}
                        onChange={(e) => setCh({ ...ch, ttsTargetDb: e.target.value })} />
                      <span className="meta">dB (목표)</span>
                    </span></div>
                    <Hint>음량 맞추기 = 짧은 문장·의문문이 작게 나오는 것과 참조음성이 조용해 전체가 작아지는 것을 함께 잡습니다. ⚠ 바꾸면 그 채널 음성이 다음 변환 때 새로 만들어집니다.</Hint></div>
                </div>

                {isOmni ? (
                  <div className="eqgrid" style={{ '--n': 1 }}>
                    <div className="col" title="대본에서 줄 맨 앞에 [이름] 을 쓰면(예: [엄마] 얘야, 밥 먹어라.) 그 줄을 여기서 고른 목소리로 읽습니다. 자막에는 이름이 나오지 않습니다. 연결하지 않은 이름은 위의 채널 목소리로 읽습니다.">
                      <div className="crow" style={{ justifyContent: 'space-between' }}>
                        <span className="l">🎭 화자별 목소리 <span className="meta" style={{ fontWeight: 400 }}>— 대본 줄 맨 앞 [이름] 대사</span></span>
                        <button className="ghost" style={{ flex: '0 0 auto', padding: '2px 8px' }} onClick={() => setCh({ ...ch, speakers: [...(ch.speakers || []), { name: '', voice: '' }] })}>＋ 화자 추가</button>
                      </div>
                      <div className="spkgrid">
                        {(ch.speakers || []).map((r, i) => (
                          <div className="crow" key={i} style={{ gap: 4, margin: 0, flexWrap: 'nowrap' }}>
                            <input style={{ flex: '0 0 70px', width: 70 }} placeholder="이름" value={r.name}
                              onChange={(e) => { const a = [...ch.speakers]; a[i] = { ...a[i], name: e.target.value }; setCh({ ...ch, speakers: a }); }} />
                            <select style={{ flex: 1, minWidth: 0, padding: 3 }} value={r.voice}
                              onChange={(e) => { const a = [...ch.speakers]; a[i] = { ...a[i], voice: e.target.value }; setCh({ ...ch, speakers: a }); }}>
                              {!r.voice ? <option value="">— 목소리 선택 —</option> : null}
                              {r.voice && chRefList.every((x) => x.path !== r.voice) ? <option value={r.voice}>{refLabel(r.voice)}</option> : null}
                              {chRefList.map((x) => <option key={x.path} value={x.path}>{x.name}</option>)}
                            </select>
                            <button className="ghost" style={{ flex: '0 0 auto', padding: '2px 6px' }} title="미리듣기 / 멈춤" disabled={!r.voice} onClick={() => playRef(r.voice)}>{pvBtn('ref:' + r.voice)}</button>
                            <button className="ghost" style={{ flex: '0 0 auto', padding: '2px 6px' }} title="이 화자 지우기" onClick={() => setCh({ ...ch, speakers: ch.speakers.filter((_, j) => j !== i) })}>✕</button>
                          </div>
                        ))}
                        {!(ch.speakers || []).length ? <span className="meta">등록된 화자가 없습니다 — 「＋ 화자 추가」</span> : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <Hint>🎙 OmniVoice 참조음성·Clone 강도·🎭 화자별 목소리는 OmniVoice 로 읽을 때만 씁니다(저장된 값은 그대로 남아 있습니다 — OmniVoice 로 돌아가면 다시 씁니다).</Hint>
                )}
              </div>);
              })()}

              {chTab === 'caption' && (<div>
                {capTabBody()}
              </div>)}

              {chTab === 'tools' && (<div>
                <div className="subhead">🎨 이미지 스타일</div>
                {/* 스타일·썸네일은 한 줄에 나란히 — 🖼 제작 도구 탭이 다른 탭과 같은 높이에 들어가게(v0.6.82) */}
                <div className="crow"><span className="l">스타일</span><select style={{ flex: '1 1 0', minWidth: 0 }} value={ch.styleLong} onChange={(e) => setCh({ ...ch, styleLong: e.target.value })}>
                  <option value={SCRIPT_STYLE_ID} title="이 채널을 고르면 헤더 스타일이 「대본스타일」이 됩니다 — 대본의 「> 🎨 화풍:」 줄로 그립니다(줄이 없으면 만들 때 스타일을 묻습니다)">📜 대본스타일</option>
                  {chStyles.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                  <span className="l" style={{ marginLeft: 10 }}>🖼 썸네일</span>
                  <select style={{ flex: '1 1 0', minWidth: 0 }} value={ch.styleThumb || ''} onChange={(e) => setCh({ ...ch, styleThumb: e.target.value })}>
                    <option value="">— 롱폼과 같게 —</option>
                    {chStyles.map((s2) => <option key={s2.id} value={s2.id}>{s2.name}</option>)}
                  </select></div>
                {owner && <Hint>☁ 이 채널의 화풍은 <b>~/.flow-app/channel-styles.json</b> 으로 자동 내보내집니다 — 아도나이로이 대시보드가 그 값을 읽어 <b>썸네일 프롬프트</b>를 만듭니다. 썸네일은 인물이 주인공이라 본문과 다른 화풍을 쓸 수 있어 따로 고릅니다(비우면 롱폼과 같게).</Hint>}

                <div className="subhead">🖼 이미지 도구 · 🎬 비디오 도구 (이 채널 기본값)</div>
                <div className="eqgrid" style={{ '--n': 3 }}>
                  <div className="col">
                    <div className="crow stack"><span className="l">이미지</span>
                      {/* 헤더와 같은 구조 — 로컬/클라우드 × 모델을 여기서 바로 고른다(2026-08-14) */}
                      <select value={comfySelectValue(normImgEngine(ch.imgEngine), comfyCfg)}
                        onChange={(e) => { const c = parseComfyVal(e.target.value); setCh({ ...ch, imgEngine: c ? (c.path ? `comfy::${c.path}` : 'comfy') : e.target.value }); }}>
                        <EngineOptions kind="image" owner={feat('localQwen')} cfg={comfyCfg} value={comfySelectValue(normImgEngine(ch.imgEngine), comfyCfg)} />
                      </select></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">비디오</span>
                      <select value={comfySelectValue(normVideoEngine(ch.videoEngine || 'none'), cvidCfg)}
                        onChange={(e) => { const c = parseComfyVal(e.target.value); setCh({ ...ch, videoEngine: c ? (c.path ? `comfy::${c.path}` : 'comfy') : e.target.value }); }}>
                        <EngineOptions kind="video" cfg={cvidCfg} value={comfySelectValue(normVideoEngine(ch.videoEngine || 'none'), cvidCfg)} />
                      </select></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">출력</span>
                      <select value={normOutTargetUi(ch.outTarget)}
                        onChange={(e) => setCh({ ...ch, outTarget: e.target.value })}>
                        <option value="vrew">.vrew (Vrew)</option>
                        {feat('whiteboard') && <option value="whiteboard">✏ 화이트보드 MP4</option>}
                        <option value="mp4">🎬 유튜브 MP4</option>
                      </select></div>
                  </div>
                </div>
                {/* 도구 안내 — 예전엔 탭 맨 아래에 있었다(v0.6.82 에 도구 칸 바로 아래로 옮기고 줄였다) */}
                <Hint>이 채널을 고르면 헤더의 이미지·비디오 도구와 <b>출력</b>(완성물 종류)이 이 값으로 세팅됩니다. ComfyUI 는 <b>☁ 클라우드 / 🖥 로컬</b> × 모델을 여기서 고르고 주소·API키는 ⚙ 설정에서, <b>Flow · Veo</b>(그룹 이미지를 시작 프레임으로 i2v)의 모델·첨부방식·해상도는 ⚙ 설정 → 🌐 브라우저 이미지·비디오 에서 정합니다.</Hint>
                <div className="crow stack"><span className="l">🎬 영상 만들 그룹 (이 채널 기본값)</span>
                  <select data-testid="ch-vid-sel" value={vidIsList(ch.vidSel) ? 'list' : (normVidSel(ch.vidSel) || 'intro')} onChange={(e) => setCh({ ...ch, vidSel: e.target.value === 'list' ? VID_LIST + (vidListText(ch.vidSel) || '1') : (normVidSel(e.target.value) || 'intro') })}>
                    {VID_MODES.map((m) => <option key={m.id} value={m.id}>{m.label} — {m.hint}</option>)}
                    <option value="list">직접 입력 — 그룹 번호를 쉼표로 (예: 1,2,5,7)</option>
                  </select>
                  {vidIsList(ch.vidSel) && <input data-testid="ch-vid-list" type="text" style={{ width: 200 }} placeholder="1,2,5,7" value={vidListText(ch.vidSel)} onChange={(e) => setCh({ ...ch, vidSel: normVidSel(VID_LIST + e.target.value) })} />}
                  <Hint>비디오는 그룹마다 비용·시간이 든다 — 쉼표로 적은 번호의 그룹만 만든다(적은 번호 그대로 · 1번 자동 추가 없음). 이 채널을 고르면 헤더의 영상 방식이 이 값으로 시작하고, 큐의 대본마다 바꿀 수 있다.</Hint></div>
                {/* 🔊 영상 소리(v1.0.61 · 로이 2026-11-18) — 만든 영상의 소리를 쓸지 · 그룹 메뉴 「🔊 볼륨」이 그룹마다 이긴다(core/visual-look effVsound) */}
                {(() => {
                  const vs = VLook.normChanVsound(ch.videoSound);
                  const mode = vs ? vs.mode : 'tts';
                  const setVs = (patch) => setCh({ ...ch, videoSound: VLook.normChanVsound({ ...(vs || {}), mode, ...patch }) });
                  const pct = (key, label, val) => (
                    <div className="col"><div className="crow stack"><span className="l">{label}</span>
                      <span><input type="number" data-testid={'ch-vsnd-' + key} min={0} max={200} step={5} style={{ width: 64 }} value={val} onChange={(e) => setVs({ [key]: e.target.value })} /> %</span></div></div>
                  );
                  return (
                    <div className="crow stack"><span className="l">🔊 영상 소리 (이 채널 기본값)</span>
                      <div className="eqgrid" style={{ '--n': 3 }}>
                        <div className="col"><div className="crow stack"><span className="l">소리</span>
                          <select data-testid="ch-vsnd" value={mode} onChange={(e) => setCh({ ...ch, videoSound: e.target.value === 'tts' ? null : VLook.normChanVsound({ mode: e.target.value }) })}>
                            <option value="tts">내레이션(TTS)만 — 영상 소리 끔</option>
                            <option value="video">영상 소리만 — 내레이션 무음</option>
                            <option value="mix">내레이션 + 영상 소리</option>
                          </select></div></div>
                        {vs ? pct('vol', '🎬 영상 소리', vs.vol) : <div className="col" />}
                        {vs && vs.mode === 'mix' ? pct('nar', '🎤 내레이션', vs.nar) : <div className="col" />}
                      </div>
                      <Hint>영상이 있는 그룹에서 내레이션과 영상 자체의 소리(음악·효과음·대사)를 어떻게 낼지 정합니다. 영상 소리를 고르면 소리를 켤 수 있는 AI 영상은 만들 때 소리를 켭니다(요금이 더 들 수 있음). 영상에 소리가 없으면 내레이션을 그대로 씁니다. 그룹마다 ② 그룹 메뉴 「🔊 볼륨」에서 따로 바꿀 수 있습니다.</Hint></div>
                  );
                })()}
                {/* 💬 화이트보드 자막 — 굽는 자막의 모양. 켜고 끄는 스위치는 헤더 ④ 완성의 「💬 자막」이다. */}
                <div className="subhead">💬 화이트보드 자막 (구워 넣는 글자)</div>
                {/* 다섯 칸을 한 줄에(v0.6.82 — 탭 높이를 다른 탭과 맞춘다). 값·저장 키는 그대로 wbSub.{sizePct,marginPct,pos,font,bold} */}
                <div className="eqgrid" style={{ '--n': 5 }}>
                  <div className="col">
                    <div className="crow stack"><span className="l">글자 크기</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input type="number" min="1" max="20" step="0.1" style={{ width: 56 }}
                          value={(ch.wbSub && ch.wbSub.sizePct) != null ? ch.wbSub.sizePct : WB_SUB_DEFAULT.sizePct}
                          onChange={(e) => setCh({ ...ch, wbSub: { ...(ch.wbSub || WB_SUB_DEFAULT), sizePct: e.target.value } })} />
                        <span className="meta">%</span>
                      </span>
                      <span className="meta" title="1080 세로 기준 픽셀로 환산한 값">{Math.round(1080 * (Number((ch.wbSub && ch.wbSub.sizePct) ?? WB_SUB_DEFAULT.sizePct) || WB_SUB_DEFAULT.sizePct) / 100)}px</span></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">가장자리 여백</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input type="number" min="0" max="45" step="0.5" style={{ width: 56 }}
                          value={(ch.wbSub && ch.wbSub.marginPct) != null ? ch.wbSub.marginPct : WB_SUB_DEFAULT.marginPct}
                          onChange={(e) => setCh({ ...ch, wbSub: { ...(ch.wbSub || WB_SUB_DEFAULT), marginPct: e.target.value } })} />
                        <span className="meta">%</span>
                      </span>
                      <span className="meta" title="위치가 가운데일 땐 무시합니다">가운데면 무시</span></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">위치</span>
                      <select value={(ch.wbSub && ch.wbSub.pos) || WB_SUB_DEFAULT.pos}
                        onChange={(e) => setCh({ ...ch, wbSub: { ...(ch.wbSub || WB_SUB_DEFAULT), pos: e.target.value } })}>
                        {WB_SUB_POS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">폰트</span>
                      <select value={(ch.wbSub && ch.wbSub.font) || WB_SUB_DEFAULT.font}
                        onChange={(e) => setCh({ ...ch, wbSub: { ...(ch.wbSub || WB_SUB_DEFAULT), font: e.target.value } })}>
                        {WB_SUB_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select></div>
                  </div>
                  <div className="col">
                    <div className="crow stack"><span className="l">굵게</span>
                      <input type="checkbox" style={{ width: 'auto', alignSelf: 'flex-start' }} checked={!(ch.wbSub && ch.wbSub.bold === false)}
                        onChange={(e) => setCh({ ...ch, wbSub: { ...(ch.wbSub || WB_SUB_DEFAULT), bold: e.target.checked } })} /></div>
                  </div>
                </div>
                <Hint>글자는 <b>검정 + 흰 외곽선</b>입니다(화이트보드 종이색이 미색이라 흰 글자는 안 보입니다). 자막을 <b>구울지 말지</b>는 헤더 「④ 완성」의 <b>💬 자막</b> 체크박스가 정합니다 — 끄면 영상에 글자가 안 들어가고 <b>.srt 파일만</b> 옆에 남습니다.</Hint>
              </div>)}

              {chTab === 'folder' && (<div className="foldertab">
                <div className="fsec">📂 저장 폴더</div>
                <div className="frow"><label>{ch.startMode === 'remotion' ? 'TSV 폴더' : '대본'}</label><input placeholder={ch.startMode === 'remotion' ? 'TSV(.tsv) 폴더' : '대본(.md) 폴더'} value={ch.scriptFolder} onChange={(e) => setCh({ ...ch, scriptFolder: e.target.value })} /><button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickScript}>찾기</button></div>
                {/* 🎬 리모션은 .vrew 를 만들지 않는다 — 나가는 것이 mp3 뿐이라 라벨을 바꿔 오해를 줄인다. */}
                <div className="frow"><label>{ch.startMode === 'remotion' ? 'MP3 출력' : 'Vrew출력'}</label><input placeholder={ch.startMode === 'remotion' ? 'mp3 를 떨어뜨릴 폴더' : '롱폼 .vrew 출력 폴더'} value={ch.outLong} onChange={(e) => setCh({ ...ch, outLong: e.target.value })} /><button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickOutLong}>찾기</button></div>
                {/* ✏ 화이트보드 완성물(MP4 + 자막)이 떨어질 폴더 — 비우면 윈도우 「다운로드」 폴더.
                    ⚠ 장면·중간 파일은 여기가 아니라 작업 폴더(롱폼 출력/대본이름/whiteboard-N)에 남는다. */}
                {ch.startMode !== 'remotion' && (
                  <div className="frow"><label>화이트보드</label>
                    <input placeholder="✏ 화이트보드 MP4 와 자막(.srt)을 떨어뜨릴 폴더 — 기본값은 윈도우 「다운로드」 폴더입니다" value={ch.outWhiteboard || ''}
                      onChange={(e) => setCh({ ...ch, outWhiteboard: e.target.value })} />
                    <button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickOutWhiteboard}>찾기</button></div>
                )}
                {ch.startMode !== 'remotion' && (
                  <div className="frow"><label>MP4</label>
                    <input placeholder="🎬 유튜브 MP4(④ 완성 → 🎬 유튜브 MP4)가 떨어질 폴더 — 기본값은 윈도우 「다운로드」 폴더입니다" value={ch.outUpload || ''}
                      onChange={(e) => setCh({ ...ch, outUpload: e.target.value })} />
                    <button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickOutUpload}>찾기</button></div>
                )}
                {/* 📄 대본 PDF·📥 URL 받기 폴더는 모든 채널 공통 → ⚙ 설정 → 📁 폴더(2026-10-14) */}
                {/* ⬆ 업로드 · 📇 정보 카드 · 🏷 채널 로고 · 📍 로고 자리 — 가로 카드 한 줄(v0.9.18 · 로이 「세로 배열을 1줄 가로로」).
                    🎞 화면 연출(켄번스 구간 · 디졸브 · 오버레이 모션 · 불빛 깜박임)은 채널 설정에서 뺐다(로이 2026-10-14 — 정보 카드로 「슬라이드쇼」 인상을 피한다).
                    채널 파일의 옛 값(kbSeg·dissolveSec·fx)은 남아 있지만 제작이 읽지 않는다(core/pipeline · main renderUploadMp4). */}
                {ch.startMode !== 'remotion' && (
                  <div className="twocol chcards" data-testid="ch-cards">
                    <div className="col" data-testid="yt-card">
                      <div className="crow stack"><span className="l">⬆ 업로드</span>
                        <select value={ch.ytChannelId || ''} onChange={(e) => setCh({ ...ch, ytChannelId: e.target.value })}>
                          <option value="">{ytSt && ytSt.channels && ytSt.channels.length ? '— 올릴 채널 —' : '— 연결 없음 —'}</option>
                          {((ytSt && ytSt.channels) || []).map((c) => <option key={c.id} value={c.id}>{c.title}{c.broken || c.needsReconnect ? ' (⚠ 다시 연결)' : ''}</option>)}
                          {ch.ytChannelId && !((ytSt && ytSt.channels) || []).some((c) => c.id === ch.ytChannelId) && <option value={ch.ytChannelId}>⚠ 이 PC 에서 연결 안 된 채널</option>}
                        </select>
                        <Hint>🎬 유튜브 MP4 · ✏ 화이트보드 MP4 를 만들면 고른 채널에 옆 칸에서 고른 공개 상태(기본 <b>일부 공개</b>)로 올립니다(무음 화이트보드는 올리지 않습니다). 제목·설명·태그는 패키징 파일에서, 설명 끝에 ⏱ 챕터를 붙이고 「AI 합성 콘텐츠」를 표시합니다. 올릴지 말지는 헤더 「④ 완성 → 완성 후 업로드」가 정합니다. 채널 연결은 ⚙ 설정 → 📺 채널 연결.</Hint>
                        <select data-testid="ch-yt-privacy" value={ch.ytPrivacy === 'private' ? 'private' : 'unlisted'} onChange={(e) => setCh({ ...ch, ytPrivacy: e.target.value })}>
                          <option value="unlisted">👁 일부 공개로 올리기</option>
                          <option value="private">🔒 비공개로 올리기</option>
                        </select>
                        <Hint>👁 <b>일부 공개</b>(기본)로 올리면 Studio 에서 바로 고정댓글을 달 수 있습니다 — 검색·구독 피드에는 나오지 않고 링크를 아는 사람만 봅니다. 🔒 <b>비공개</b>는 예전 방식입니다. <b>예약</b>을 켜면 구글 규칙상 언제나 비공개로 올라갑니다. 올린 뒤 실제 공개 상태를 다시 읽어 로그 확인표에 적습니다.</Hint>
                        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }} data-testid="ch-yt-sched">
                          <button data-testid="ch-yt-sched-on" aria-pressed={!!(ch.ytSchedule && ch.ytSchedule.on)} className={'dl-tg' + (ch.ytSchedule && ch.ytSchedule.on ? ' on' : '')} onClick={() => setCh({ ...ch, ytSchedule: { time: '18:00', ...(ch.ytSchedule || {}), on: !(ch.ytSchedule && ch.ytSchedule.on) } })}>{ch.ytSchedule && ch.ytSchedule.on ? '✓ 예약' : '예약 끔'}</button>
                          <input data-testid="ch-yt-sched-time" type="time" style={{ flex: '0 0 92px' }} value={(ch.ytSchedule && ch.ytSchedule.time) || '18:00'} disabled={!(ch.ytSchedule && ch.ytSchedule.on)} onChange={(e) => setCh({ ...ch, ytSchedule: { ...(ch.ytSchedule || {}), time: e.target.value } })} /><span className="meta">KST</span>
                        </span>
                        <Hint>⏰ <b>예약</b>을 켜면 올릴 때 공개 시각을 함께 보냅니다(하루 한 편 · 여러 편이면 다음 날로 이어 붙임 · 시각은 한국 시간). 올린 뒤 유튜브에 예약이 <b>실제로 잡혔는지 다시 읽어</b> 로그에 ✅/⚠ 로 적습니다. 끄면 위에서 고른 공개 상태(기본 일부 공개)로 올립니다. 예약이 안 잡혔으면 ⚠ 로 알려 줍니다.</Hint>
                        <input data-testid="ch-yt-playlist" placeholder="재생목록 이름" value={ch.ytPlaylist || ''} onChange={(e) => setCh({ ...ch, ytPlaylist: e.target.value })} />
                        <Hint>🧷 업로드가 끝나면 썸네일 A 와 이 <b>재생목록</b>을 앱이 넣고 다시 읽어 확인합니다. 이름은 유튜브의 재생목록 제목과 <b>똑같이</b> 적으세요. 패키징 「## 재생목록」이나 고정댓글의 재생목록 링크가 있으면 그것이 먼저입니다. 고정댓글·썸네일 A/B·종료화면·예약은 Studio 에서 합니다.</Hint>
                      </div>
                    </div>
                    <div className="col" data-testid="infocards-row">
                      <div className="crow stack"><span className="l">📇 정보 카드</span>
                        <button data-testid="ch-infocards" aria-pressed={!!ch.infoCards} className={'dl-tg' + (ch.infoCards ? ' on' : '')} onClick={() => setCh({ ...ch, infoCards: !ch.infoCards })}>{ch.infoCards ? '✓ 켬' : '끔'}</button>
                        <Hint>대본의 🔤 낱말 · 📊 표 · ✅ 확인 줄을 화면에 얹고, ## 구간마다 표지(N / M · 진행 막대)를 자동으로 넣습니다. 🎬 유튜브 MP4 에만 나옵니다. 꺼 두면 표시 줄이 있어도 무시합니다.</Hint>
                      </div>
                    </div>
                    <div className="col" data-testid="pause-row">
                      <div className="crow stack"><span className="l">⏸ 막간 쉼</span>
                        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input className="n" data-testid="ch-interlude-pause" style={{ flex: '0 0 62px', width: 62 }} type="number" step="1" min="0" max="15" value={ch.interludePauseSec ?? 0} onChange={(e) => setCh({ ...ch, interludePauseSec: e.target.value })} /><span className="meta">초 (0 = 끔)</span>
                        </span>
                        <Hint>대본의 「📜 화면카드: 막간」 줄마다, 장 제목 문장(때= · +N 이면 마지막 문장)을 읽고 난 뒤 이만큼 소리 없이 쉽니다. 쉬는 동안 막간 카드는 그대로 떠 있고 자막은 비웁니다. 해설·낱말·병기 카드에는 붙지 않습니다. 대본은 바꾸지 않으며, 카드 줄에 「| 쉼=3」을 쓰면 그 카드만 3초(0 = 쉬지 않음). 🎬 .vrew·유튜브 MP4 를 만들 때 들어갑니다(음성 다시 만들기 필요 없음).</Hint>
                      </div>
                    </div>
                    <div className="col" data-testid="logo-row">
                      <div className="crow stack"><span className="l">🏷 채널 로고</span>
                        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <button data-testid="logo-on" aria-pressed={!!ch.logoOn} className={'dl-tg' + (ch.logoOn ? ' on' : '')} style={{ flex: '0 0 auto', padding: '4px 8px' }} onClick={() => setCh({ ...ch, logoOn: !ch.logoOn })}>{ch.logoOn ? '✓ 켬' : '끔'}</button>
                          <button className="ghost" data-testid="logo-file" style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 8px' }}
                            onClick={async () => { const f = await api.pickFile({ filters: [{ name: '그림', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }); if (f) setCh((c) => ({ ...c, logoPath: f, logoOn: true })); }}>{ch.logoPath ? String(ch.logoPath).split(/[\\/]/).pop() : '파일'}</button>
                          {ch.logoPath ? <button className="ghost" data-testid="logo-clear" style={{ flex: '0 0 auto', padding: '4px 6px' }}
                            onClick={() => setCh((c) => ({ ...c, logoPath: '', logoOn: false }))}>✕</button> : null}
                          <input className="nbox" type="number" min="4" max="40" step="1" style={{ width: 42, flex: '0 0 auto' }} disabled={!ch.logoOn} value={ch.logoSize} onChange={(e) => setCh({ ...ch, logoSize: e.target.value })} /><span className="meta">%</span>
                        </span>
                        <Hint>이 채널의 모든 영상에 로고를 올립니다(맨 위층 · 기본 오른쪽 위). 배경이 투명한 PNG 가 좋습니다. 숫자 = 화면 너비 대비 크기 %(기본 12). ✕ 는 경로만 비웁니다(그림 파일은 지우지 않습니다). {ch.logoPath ? <>지금 파일: <b>{ch.logoPath}</b></> : null}</Hint>
                      </div>
                    </div>
                    <div className="col" data-testid="logo-pos-row">
                      <div className="crow stack"><span className="l">📍 로고 자리</span>
                        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input className="nbox" data-testid="logo-x" type="number" min="0" max="100" step="0.5" style={{ width: 50, flex: '0 0 auto' }} placeholder="X%" disabled={!ch.logoOn} value={ch.logoX == null ? '' : ch.logoX} onChange={(e) => setCh({ ...ch, logoX: e.target.value })} />
                          <input className="nbox" data-testid="logo-y" type="number" min="0" max="100" step="0.5" style={{ width: 50, flex: '0 0 auto' }} placeholder="Y%" disabled={!ch.logoOn} value={ch.logoY == null ? '' : ch.logoY} onChange={(e) => setCh({ ...ch, logoY: e.target.value })} />
                          <button className="ghost" data-testid="logo-pos-grab" style={{ flex: '0 0 auto', padding: '4px 6px' }} disabled={!ch.logoOn}
                            onClick={() => { const lp = curLogoPos(); if (!lp) { setStatus('⚠ 지금 대본에는 끌어 옮긴 로고 자리가 없습니다 — ① 칸에서 로고를 끌어 옮긴 뒤 눌러 주세요'); return; } setCh((c) => ({ ...c, logoX: Math.round(lp.x * 10000) / 100, logoY: Math.round(lp.y * 10000) / 100 })); setStatus(`📍 현재 대본의 로고 자리를 가져왔습니다 — 왼쪽에서 ${Math.round(lp.x * 100)}% · 위에서 ${Math.round(lp.y * 100)}% (「저장」을 눌러야 채널에 남습니다)`); }}>📥</button>
                          {(ch.logoX !== '' && ch.logoX != null) || (ch.logoY !== '' && ch.logoY != null) ? <button className="ghost" data-testid="logo-pos-clear" style={{ flex: '0 0 auto', padding: '4px 6px' }} onClick={() => setCh((c) => ({ ...c, logoX: '', logoY: '' }))}>✕</button> : null}
                        </span>
                        <Hint>로고 왼쪽 위 모서리가 화면 <b>왼쪽에서 X%</b>, <b>위에서 Y%</b> 에 놓입니다. 비우면 기본(오른쪽 위). 📥 = 지금 대본에서 ① 칸으로 끌어 옮긴 로고 자리를 가져옵니다(「저장」을 눌러야 남습니다). ✕ = 기본 자리로. 대본에서 끌어 옮기거나 ↖ 를 고른 대본은 그 자리가 이깁니다.</Hint>
                      </div>
                    </div>
                  </div>
                )}
                {ch.startMode === 'remotion' && (<>
                  <div className="frow"><label>발음사전</label>
                    <input placeholder="발음사전(.md) — 비우면 사전 없이 합성합니다" value={ch.dictPath || ''}
                      onChange={(e) => setCh({ ...ch, dictPath: e.target.value })} />
                    <button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickDict}>찾기</button></div>
                  {/* 🖼 그림목록 TSV 폴더 — 음성 TSV 를 열면 **같은 번호**의 그림목록을 여기서 찾아 자동으로 붙인다. */}
                  <div className="frow"><label>그림목록 폴더</label>
                    <input placeholder="그림목록(.tsv) 폴더 — 음성 TSV 와 같은 번호끼리 자동으로 짝지어집니다" value={ch.imgTsvFolder || ''}
                      onChange={(e) => setCh({ ...ch, imgTsvFolder: e.target.value })} />
                    <button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickImgTsvFolder}>찾기</button></div>
                  {/* 🖼 그림은 뿌리가 다르다 — 하위 폴더·파일명을 **그림목록 TSV 의 1번 칸**이 정한다. */}
                  <div className="frow"><label>이미지 출력</label>
                    <input placeholder="그림을 떨어뜨릴 뿌리 폴더 — 비우면 그림 생성을 쓰지 않습니다" value={ch.outImages || ''}
                      onChange={(e) => setCh({ ...ch, outImages: e.target.value })} />
                    <button className="ghost" style={{ flex: '0 0 auto' }} onClick={pickOutImages}>찾기</button></div>
                  <Hint>TSV 한 파일이 폴더 하나가 됩니다 — <b>MP3 출력/&lt;TSV 이름&gt;/</b> 에 파일명 그대로 mp3 가 들어갑니다.
                    <br />🖼 그림은 다릅니다 — <b>이미지 출력 + 그림목록 TSV 의 1번 칸</b>(하위 폴더 포함)에 그대로 만듭니다.
                    <br />🔗 음성 TSV 를 열면 <b>그림목록 폴더</b>에서 <b>같은 번호</b>의 파일을 찾아 자동으로 붙입니다(<code>003_….tsv</code> ↔ <code>003_그림목록.tsv</code>).
                    <br />⚠ <b>발음사전을 나중에 물리면 그 강 전체가 다시 합성됩니다</b>(사전이 캐시 키에 들어갑니다). 처음에 정해 두세요.</Hint>
                </>)}
              </div>)}

            </div>
            <div className="mbtns"><button onClick={saveChannel}>저장</button><button className="ghost" title="이 채널 삭제" style={{ color: 'var(--fg-c0392b,#c0392b)' }} onClick={deleteChannel}>🗑 채널 삭제</button><span style={{ flex: 1 }} /><button className="ghost" onClick={() => setChOpen(false)}>취소</button></div>
          </div>
        </div>
      )}

      {thumbEd && <ThumbEditor data={thumbEd} onClose={() => setThumbEd(null)} onSaved={loadThumbs} />}
      {todayPick && (
        <div className="modal-bg show" data-testid="today-pick">
          <div className="modal-card wide today-card">
            <div className="today-head">
              <h3>📅 오늘 작업할 대본</h3>
              {todayPick.today && <span className="today-date">{todayPick.today}</span>}
            </div>
            {todayPick.loading ? <div className="today-empty">채널 대본 폴더를 찾는 중…</div> : (<>
              <div className="today-sub">
                <span>{(todayPick.items || []).filter((x) => todayPick.sel[x.path] && todayUsable(todayPick, x)).length} / {(todayPick.items || []).filter((x) => todayUsable(todayPick, x)).length}편 선택{(todayPick.items || []).some((x) => !todayPackOk(x)) && <span className="today-unpk-n"> · 📦 패키징 미완 {(todayPick.items || []).filter((x) => !todayPackOk(x)).length}편</span>}</span>
                {(todayPick.items || []).some((x) => !todayPackOk(x)) && <label className="today-nopack" data-testid="today-nopack"><input type="checkbox" checked={!!todayPick.noPack} onChange={(e) => { const on = e.target.checked; setTodayPick((t) => ({ ...t, noPack: on, sel: Object.fromEntries((t.items || []).map((x) => [x.path, todayPackOk(x) ? !!t.sel[x.path] : (on && !x.inQueue)])) })); }} /> 📦 패키징 없이도 넣기</label>}
                <Hint>패키징이 덜 끝난 대본도 큐에 넣습니다 — 리본 「🎤 TTS+이미지」로 음성·그림을 먼저 만들어 둘 때. ⚡ 만들기를 해도 패키징이 끝나기 전에는 유튜브에 올리지 않습니다.</Hint>
                {(todayPick.items || []).some((x) => todayUsable(todayPick, x)) && (() => {
                  const ready = (todayPick.items || []).filter((x) => todayUsable(todayPick, x));
                  const all = ready.every((x) => todayPick.sel[x.path]);
                  return <button className="ghost today-all" onClick={() => setTodayPick((t) => ({ ...t, sel: Object.fromEntries((t.items || []).map((x) => [x.path, todayUsable(t, x) && !all])) }))}>{all ? '모두 해제' : '모두 선택'}</button>;
                })()}
              </div>
              <div className="today-list">
                {!(todayPick.items || []).length && <div className="today-empty">오늘 이후에 아직 안 만든 대본이 없습니다.</div>}
                {(todayPick.items || []).map((x) => {
                  const pk = todayPackOk(x), use = todayUsable(todayPick, x);
                  const on = use && !!todayPick.sel[x.path];
                  const miss = (x.pack && x.pack.missing) || ['패키징 파일'];
                  return (
                    <label key={x.path} className={`today-row${on ? ' on' : ''}${pk ? '' : ' unpk'}`} data-pack={pk ? 'ok' : 'missing'} title={pk ? x.path : `${x.path}
📦 패키징·썸네일 그림이 끝나야 큐에 넣을 수 있습니다 — 빠진 것: ${miss.join(' · ')}`}>
                      <input type="checkbox" checked={on} disabled={!use} onChange={(e) => setTodayPick((t) => ({ ...t, sel: { ...t.sel, [x.path]: e.target.checked } }))} />
                      <span className="today-ch">{x.channel}</span>
                      <span className="today-md">{x.date.slice(5).replace('-', '')}</span>
                      <span className="today-name">{x.name}</span>
                      {!pk ? <span className="today-tag unpk">📦 패키징 미완 · {todayMissShort(miss)}</span> : x.inQueue ? <span className="today-tag q">이미 큐에 있음</span> : null}
                    </label>
                  );
                })}
              </div>
              {(todayPick.empty || []).length > 0 && <div className="today-none">
                <div className="today-none-h">대본이 없는 채널 {todayPick.empty.length}개</div>
                <div className="today-none-grid">
                  {todayPick.empty.map((e) => <div key={e.channel} className="today-none-cell"><span className="n">{e.channel}</span><span className="r">{e.reason}</span></div>)}
                </div>
              </div>}
            </>)}
            <div className="modal-actions today-actions">
              <button className="ghost" onClick={() => setTodayPick(null)}>취소</button>
              <button data-testid="today-add" disabled={todayPick.loading || !(todayPick.items || []).some((x) => todayPick.sel[x.path] && todayUsable(todayPick, x))} onClick={addTodayScripts}>작업큐에 넣기</button>
            </div>
          </div>
        </div>
      )}
      {stylePick && (
        <div className="modal-bg show" data-testid="style-pick">
          <div className="modal-card" style={{ maxHeight: '70vh', display: 'flex', flexDirection: 'column' }}>
            <h3>🎨 이 대본에는 스타일이 없습니다</h3>
            <div className="meta" style={{ marginBottom: 8 }}>「📜 대본스타일」이 선택돼 있는데 대본에 <b>🎨 화풍</b> 줄이 없습니다. 이번 생성에 쓸 스타일을 고르세요. (헤더 선택은 바뀌지 않습니다)</div>
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <button className="ghost" style={{ textAlign: 'left' }} onClick={() => { const r = stylePick.resolve; setStylePick(null); r(null); }}>스타일 없음</button>
              {styles.map((s) => <button key={s.id} className="ghost" style={{ textAlign: 'left' }} onClick={() => { const r = stylePick.resolve; setStylePick(null); r(s.id); }}>{s.name}</button>)}
            </div>
            <div className="modal-actions"><button className="ghost" onClick={() => { const r = stylePick.resolve; setStylePick(null); r(undefined); }}>취소</button></div>
          </div>
        </div>
      )}

      {styleEditOpen && (
        <div className="modal-bg show">
          <div className="modal-card wide" style={{ maxHeight: '82vh', display: 'flex', flexDirection: 'column' }}>
            <h3>🎨 이미지 스타일 편집</h3>
            <div className="meta" style={{ marginBottom: 8 }}><b>모든 스타일을 똑같이</b> 고치고 지울 수 있습니다(이름·프롬프트·순서). 최종 이미지 프롬프트 = <b>선택한 스타일 + 대본 프롬프트</b>.<br />☁ 목록과 순서는 <b>여러 PC 공용</b>입니다(TTS 서버에 보관) — 여기서 고치면 다른 PC 에도 반영됩니다. ⚠ 지운 스타일은 되살아나지 않습니다(그 스타일을 쓰던 채널은 다시 골라 주세요).</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <button className="ghost" style={{ flex: '0 0 auto' }} title="다른 PC 가 바꾼 스타일 받아오기 + 이 PC 것 올리기" onClick={() => syncStyles(true)}>☁ 동기화</button>
              <button className="ghost" style={{ flex: '0 0 auto' }} data-testid="style-sample-all" disabled={sampleBusy} title="샘플 그림이 없는 스타일을 모두 같은 장면으로 그립니다(🖥 로컬 ComfyUI · Qwen-Image 2.1 · 무료 · 스타일당 약 20초) — 그린 그림은 다른 PC 와 공유됩니다" onClick={() => makeStyleSamples(null, false)}>🖼 샘플 없는 것 모두 그리기</button>
              <span className="meta" style={{ flex: 1, color: /^⚠/.test(styleSync) ? '#c0392b' : undefined }}>{styleSync}</span>
            </div>
            <div style={{ overflowY: 'auto', flex: 1, paddingRight: 4 }}>
              {styles.map((s, i) => (
                <StyleRow key={s.id} s={s} index={i} total={styles.length}
                  onCopy={copyStylePrompt} onSave={saveStyle} onDelete={deleteStyle} onMove={moveStyle}
                  sample={styleSamples[s.id]} sampleBusy={sampleBusy} onSampleMake={(id) => makeStyleSamples([id], true)} onSamplePick={pickStyleSample} onSampleClear={clearStyleSample} />
              ))}
            </div>
            <div style={{ borderTop: '1px solid var(--border,var(--bd-dddddd,#ddd))', paddingTop: 8, marginTop: 4 }}>
              <div className="subhead">➕ 새 스타일 추가</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                <input style={{ flex: '0 0 180px' }} placeholder="이름 (예: 나만의 수묵화)" value={newStyle.name} onChange={(e) => setNewStyle({ ...newStyle, name: e.target.value })} />
                <input style={{ flex: 1 }} placeholder="영문 스타일 프롬프트" value={newStyle.prompt} onChange={(e) => setNewStyle({ ...newStyle, prompt: e.target.value })} />
                <button onClick={addStyle}>추가</button>
              </div>
            </div>
            <div className="mbtns"><button className="ghost" onClick={() => setStyleEditOpen(false)}>닫기</button></div>
          </div>
        </div>
      )}
      {dictOpen && (() => {
        // 📖 발음사전 — 2열 격자(한 화면에 두 배) · 검색 · 새 줄은 맨 위에서 바로 입력 · 중복·빈 칸 표시 · Enter 로 다음 줄
        const q = dictFilter.trim().toLowerCase();
        const shown = dictRows.map((r, i) => ({ r, i })).filter(({ r }) => !q || String(r.source || '').toLowerCase().includes(q) || String(r.pron || '').toLowerCase().includes(q));
        const seen = new Map(); for (const r of dictRows) { const k = String(r.source || '').trim(); if (k) seen.set(k, (seen.get(k) || 0) + 1); }
        const half = (r) => !!(String(r.source || '').trim() ? !String(r.pron || '').trim() : String(r.pron || '').trim());
        const nBad = dictRows.filter(half).length, nDup = [...seen.values()].filter((v) => v > 1).length, nOff = dictRows.filter((r) => r.enabled === false).length;
        return (
        <div className="modal-bg show">
          <div className="modal-card wide dict-card" data-testid="dict-dlg">
            <div className="dict-top">
              <h3>📖 발음사전 (TTS 교정)<Hint>TTS가 잘못 읽는 단어를 <b>발음대로</b> 교정합니다. <b>자막·대본은 그대로</b>이고 <b>음성 합성에만</b> 적용됩니다.<br />예) 대본표기 <b>정약용</b> → 발음표기 <b>정냐굥</b> 으로 등록하면 자막엔 「정약용」이 뜨고 음성만 「정냐굥」으로 읽습니다.</Hint></h3>
            </div>
            {/* ➕ 새 단어 추가 영역 — 늘 보이는 입력칸 + 추가 단추(눌러야 칸이 생기던 것을 바꿨다 · 등록된 목록과 따로) */}
            <div className="dict-newbox" data-testid="dict-newbox">
              <span className="dict-newlabel">➕ 새 단어 추가</span>
              <input className="dict-new-src" data-testid="dict-new-src" placeholder="대본 표기 (예: 정약용)" value={dictNew.source} onChange={(e) => setDictNew({ ...dictNew, source: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); const p = document.querySelector('[data-testid="dict-new-pron"]'); if (p) p.focus(); } }} />
              <span className="dict-arrow">→</span>
              <input className="dict-new-pron" data-testid="dict-new-pron" placeholder="발음 표기 (예: 정냐굥)" value={dictNew.pron} onChange={(e) => setDictNew({ ...dictNew, pron: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addDictRow(); } }} />
              <button className="dict-add" data-testid="dict-add" onClick={addDictRow} title="두 칸을 적고 누르거나 발음 칸에서 Enter — 아래 등록된 단어 맨 위에 들어갑니다">＋ 추가</button>
            </div>
            <div className="dict-listhead">
              <b>등록된 단어</b>
              <span className="dict-sub meta">
                전체 {dictRows.length}개{q ? ` · 검색 ${shown.length}개` : ''}{nOff ? ` · 꺼짐 ${nOff}` : ''}
                {nDup > 0 && <span className="dict-warn"> · ⚠ 같은 표기 중복 {nDup}</span>}
                {nBad > 0 && <span className="dict-warn"> · ⚠ 한쪽만 적은 줄 {nBad}(저장 때 빠집니다)</span>}
              </span>
              <input className="dict-find" data-testid="dict-find" placeholder="🔍 등록된 단어 검색 (대본·발음 표기)" value={dictFilter} onChange={(e) => setDictFilter(e.target.value)} />
            </div>
            <div className="dict-grid" data-testid="dict-grid">
              {dictRows.length === 0 && <div className="meta" style={{ padding: 8, gridColumn: '1 / -1' }}>등록된 단어가 없습니다. 위 「➕ 새 단어 추가」에 적고 「＋ 추가」를 누르세요.</div>}
              {dictRows.length > 0 && !shown.length && <div className="meta" style={{ padding: 8, gridColumn: '1 / -1' }}>「{dictFilter}」 와 맞는 줄이 없습니다.</div>}
              {shown.map(({ r, i }) => {
                const dup = (seen.get(String(r.source || '').trim()) || 0) > 1;
                return (
                <div key={i} className={'dict-row' + (r.enabled === false ? ' off' : '') + (half(r) ? ' bad' : '') + (dup ? ' dup' : '')}>
                  <input type="checkbox" checked={r.enabled !== false} onChange={(e) => setDictRow(i, { enabled: e.target.checked })} title="이 교정 사용/해제" />
                  <input className="dict-src" placeholder="대본 표기 (예: 정약용)" title={dup ? '같은 대본 표기가 두 번 있습니다 — 위의 것이 먼저 적용됩니다' : ''} value={r.source || ''} onChange={(e) => setDictRow(i, { source: e.target.value })} />
                  <span className="dict-arrow">→</span>
                  <input className="dict-pron" placeholder="발음 표기 (예: 정냐굥)" value={r.pron || ''} onChange={(e) => setDictRow(i, { pron: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); const n = document.querySelector('[data-testid="dict-new-src"]'); if (n) n.focus(); } }} />
                  <button className="dict-del" title="이 줄 삭제" onClick={() => delDictRow(i)}>🗑</button>
                </div>); })}
            </div>
            <div className="dict-foot">
              <span className="meta">저장 후 <b>TTS를 다시 변환</b>해야 반영됩니다 · 새 단어 칸에서 Enter = 추가</span>
              <span className="grow" />
              <button onClick={saveDict} data-testid="dict-save">저장</button><button className="ghost" onClick={() => setDictOpen(false)}>취소</button>
            </div>
          </div>
        </div>); })()}
      {vdOpen && (
        // z 110 — 🔊 음성 설정 창(🎨 보이스디자인 탭)에서 열면 그 창 위에 떠야 한다(같은 z 면 뒤에 그려진 음성 설정이 덮는다)
        <div className="modal-bg show" style={{ zIndex: 110 }} data-testid="vd-dlg">
          <div className="modal-card wide">
            <h3>🎨 보이스디자인 — 텍스트 설명으로 새 목소리</h3>
            {vdBodyEl()}
            <div className="mbtns"><button className="ghost" onClick={closeVoiceDesign}>닫기</button></div>
          </div>
        </div>
      )}
      {ttsEng && <TtsEngineDialog initialChannel={(ttsEng && ttsEng.channel) || presetName} confirm={uiConfirm} onOpenKeys={openTtsKeySettings} onVoiceDesign={openVoiceDesignTab} onVoiceDesignLeave={closeVoiceDesign} voiceDesignPane={vdInTab ? vdBodyEl() : null} vdRev={vdRev}
        target={ttsEng.target || null}
        onApply={(v) => (ttsEng.target && ttsEng.target.kind === 'speaker' ? applySpeakerVoice(ttsEng.target, v) : applyScriptVoice(ttsEng.target, v))}
        scriptChars={(() => { let n = 0; for (const pr of ((dto && dto.projects) || [])) for (const cu of (pr.cuts || [])) for (const se of (cu.sentences || [])) n += String(se.ttsText || se.text || '').length; return n; })()}
        onClose={() => setTtsEng(null)} onSaved={(n) => {
          refreshTtsEngActive();
          // 채널편집이 열려 있으면 그 채널의 참조음성·요약을 새로(음성 설정이 OmniVoice 참조음성을 바꿨을 수 있다 — 옛 값으로 다시 저장하지 않게)
          if (chOpen && ch && ch.name) { loadChVoiceInfo(ch.name); api.getPresetDetail(ch.name).then((p) => { if (p) setCh((c) => (c ? { ...c, voiceCloneRefAudio: p.voiceCloneRefAudio || '' } : c)); }).catch(() => {}); }
          setStatus(n ? `🔊 채널 목소리 저장 — ${n}개 채널` : '🔊 저장됨'); }} />}
      {/* 모달은 바깥 클릭으로 닫지 않음(ESC·닫기 버튼만) — 실수 클릭에 입력 유실 방지 */}
      {settingsOpen && (
        <div className="modal-bg show">
          <div className="modal-card wide settings-card">
            <div className="st-head"><h3>⚙ 설정</h3><button className="ghost st-x" title="닫기 (Esc)" onClick={() => setSettingsOpen(false)}>✕</button></div>
            <div className="st-tabs">
              {SETTINGS_TABS(owner).map(([id, lbl]) => (
                <button key={id} data-tab={id} className={settingsTab === id ? 'on' : ''} onClick={() => { setSettingsTab(id); setSettingsMsg(''); if (id === 'yt') ytLoad(); if (id === 'folders') loadAppFolders(); }}>{lbl}</button>
              ))}
            </div>
            <div className="st-body">

            {settingsTab === 'keys' && (<div>
              <div className="frow" style={{ margin: '0 0 10px', alignItems: 'center' }}>
                <button className="ghost" data-testid="keychk-all" title="저장된(또는 방금 붙여넣은) 모든 키를 차례로 확인합니다 — 무료 조회, 요금 없음" onClick={verifyAllKeys}>🔍 모든 키 검증</button>
                <Hint>각 키 옆 「✔ 검증」은 그 키만 확인합니다. 읽기 전용 조회라 요금이 들지 않습니다.</Hint>
              </div>
              {/* 🧩 kie.ai(유료 · v0.9.66) — 헤더 ② 이미지 · ③ 비디오의 「kie」 항목이 이 키로 만든다 · secret-store 'kie' · 원문은 다시 보이지 않는다(끝 4자리만) */}
              {/* v0.9.76 — 회원도 자기 kie 키를 넣는다(kie 지원팀 2026-10-18 허용 · 키는 kie.ai 에서 받으므로 이 칸에는 서비스 이름이 보인다 — 목록·로그의 이름 숨김은 그대로) */}
              {/* 🪙 회원 화면(v0.9.92 · 로이 2026-10-21 「회원의 api키 화면과 판매자의 api키 화면이 달라야」) — AI 이미지·영상은 판매자가 산 포인트로 쓴다.
                  ⚠ 회원 대신 부르는 서버 대행(docs/요청서_wise-priming-kie대행.md)이 붙기 전에는 내 키가 있어야 만들어진다 → KIE_PROXY_READY 가 문구를 가른다 */}
              {!owner && (<div data-testid="member-ai-card" className="kp-card">
                <div className="kp-line">
                  <b className="kp-name">🪙 AI 이미지 · 영상 = 크레딧</b>
                  <span className="kp-state">{points ? `남은 ${Number(points.remaining || 0).toLocaleString()} 크레딧` : '남은 0 크레딧'}</span>
                </div>
                <div className="meta" style={{ marginTop: 2 }}>{KIE_PROXY_READY
                  ? <>헤더 「② 이미지」·「③ 비디오」의 ☁ AI 모델은 <b>크레딧</b>으로 만듭니다 — 키를 넣지 않아도 됩니다. 아래에 <b>내 키</b>를 넣으면 크레딧 대신 내 키로 만듭니다.</>
                  : <>크레딧으로 만드는 기능은 <b>준비 중</b>입니다. 그때까지는 아래 <b>내 키</b>를 넣으면 ☁ AI 모델로 만들 수 있습니다.</>}</div>
              </div>)}
              <div data-testid="kie-key" className="kp-card">
                <div className="kp-line">
                  <b className="kp-name">{owner ? '🧩 kie.ai (이미지 · 비디오 · 회원 크레딧의 원천)' : '🧩 내 kie.ai 키 (선택)'}</b>
                  <Hint>kie.ai → API Key 에서 만든 키입니다. 헤더 「② 이미지」·「③ 비디오」에서 <b>kie</b> 항목을 고르면 이 키로 만듭니다. 충전한 크레딧에서 쓴 만큼 빠지고, 실패한 작업은 빠지지 않습니다. 「✔ 검증」은 남은 크레딧만 조회해 요금이 들지 않습니다.</Hint>
                  <span className="kp-state" style={{ color: kieKey.info.has ? '#16a34a' : '#b45309' }}>{kieKey.info.has ? `🔑 저장됨(…${kieKey.info.tail})` : '🔑 없음'}</span>
                  <button className="ghost" style={{ flex: '0 0 auto', marginLeft: 'auto' }} title="키 발급 페이지" onClick={() => api.kieOpenKey()}>발급 ↗</button>
                </div>
                <div className="kp-line">
                  <input type="password" autoComplete="off" className="kp-in" data-testid="kie-key-in" placeholder={kieKey.info.has ? 'API 키 바꿀 때만 붙여넣기' : '🔑 kie.ai API 키 붙여넣기'}
                    value={kieKey.draft} onChange={(e) => { const v = e.target.value; setKieKey((x) => ({ ...x, draft: v })); }}
                    onBlur={() => { const v = kieKey.draft.trim(); if (v) saveKieKey({ key: v }); }} />
                  {keyChkBtn('kie', kieKey.draft, undefined, '키가 통하는지·남은 크레딧을 확인합니다(무료 조회)')}
                  <button className="ghost" style={{ flex: '0 0 auto' }} disabled={!kieKey.info.has} title="저장된 키를 지웁니다" onClick={() => { if (uiConfirm('kie.ai 키를 지울까요?')) saveKieKey({ clear: true }); }}>지우기</button>
                </div>
                {keyChkMark('kie')}
                {kieKey.msg && <div className="meta" style={{ marginTop: 4, fontWeight: 600 }}>{kieKey.msg}</div>}
              </div>
              {/* 🍌 유료 나노바나나2 (Gemini) — 한 줄: 이름 · 비율 전송 · 인물 일관성 · ⓘ / 다음 줄: 키 입력 · 검증 · 모델 (v0.7.40 · 로이 배치)
                  v0.9.92 — 판매자 화면에만(이미지 목록에서 빠진 옛 도구 · 회원에겐 보이지 않는다) */}
              {owner && <div className="kp-card" data-testid="gemini-image-key">
                <div className="kp-line">
                  <b className="kp-name">🍌 유료 나노바나나 2.1 (Gemini)</b>
                  {giCfg && (<>
                    <label className="chk kp-chk"><input type="checkbox" checked={giCfg.sendAspect !== false} onChange={(e) => saveGiCfg({ sendAspect: e.target.checked })} />비율 전송</label>
                    <label className="chk kp-chk"
                      title="대본의 인물 카드(🎨 일관성 앵커 「알리사 카드: …」)로 인물 시트를 한 번 만들어 <출력>/characters/ 에 두고, 그 인물이 보이는 장면마다 참조로 붙입니다.">
                      <input type="checkbox" checked={giCfg.charRefs !== false} onChange={(e) => saveGiCfg({ charRefs: e.target.checked })} />👤 인물 일관성</label>
                  </>)}
                  <Hint>헤더에서 <b>「이미지: 유료」</b>를 고르면 이 키로 나노바나나가 이미지를 만듭니다(유료, ~$0.034/장). <b>이 키는 이미지 생성에만 씁니다</b> — Gemini 음성(TTS)은 아래 🔊 TTS API 칸의 키를 따로 씁니다. 모델명이 안 맞으면(404) 모델 칸을 고치고, 비율 오류면 「비율 전송」을 끄세요. (aistudio.google.com 에서 키 발급) · 인물 일관성은 나노바나나 즉시 생성에서만 씁니다.</Hint>
                </div>
                <div className="kp-line">
                  <input type="password" className="kp-in" placeholder="🔑 Gemini API 키 (이미지 전용)" value={giKey}
                    onChange={(e) => setGiKey(e.target.value)} onBlur={() => saveGiKey(giKey.trim())} />
                  {keyChkBtn('gemini-image', giKey, { model: (giCfg && giCfg.model) || '' }, '키와 오른쪽 모델명이 지금 통하는지 확인합니다(무료 조회)')}
                  {giCfg && (<>
                    <span className="kp-lab">모델</span>
                    <input className="kp-model" list="gi-models" value={giCfg.model || ''} placeholder="gemini-nano-banana-2.1"
                      onChange={(e) => setGiCfg({ ...giCfg, model: e.target.value })} onBlur={() => saveGiCfg({ model: (giCfg.model || '').trim() })} />
                    <datalist id="gi-models">
                      <option value="gemini-nano-banana-2.1">나노바나나 2.1 (기본)</option>
                      <option value="gemini-3.1-flash-lite-image">나노바나나 2 Lite (저렴·배치)</option>
                      <option value="gemini-3.1-flash-image-preview">나노바나나 2</option>
                    </datalist>
                    <button className="ghost" title="모델을 나노바나나 2.1(gemini-nano-banana-2.1 · 기본값)로 되돌립니다. 칸을 눌러 목록에서 2 Lite·2 를 고를 수도 있습니다."
                      onClick={() => saveGiCfg({ model: 'gemini-nano-banana-2.1' })}>2.1 로</button>
                  </>)}
                </div>
                {keyChkMark('gemini-image')}
              </div>}
              {/* 🤖 Claude API(유료 · v0.7.93) — secret-store 'claude' · 원문은 다시 보이지 않는다(끝 4자리만) */}
              <div data-testid="claude-key" className="kp-card">
                <div className="kp-line">
                  <b className="kp-name">🤖 Claude API (유료)</b>
                  <Hint>platform.claude.com → Settings → API Keys 에서 만든 키(sk-ant-…)입니다. 충전된 크레딧에서 쓴 만큼 빠집니다. 「✔ 검증」은 모델 목록만 조회해 요금이 들지 않습니다.</Hint>
                  <span className="kp-state" style={{ color: claudeKey.info.has ? '#16a34a' : '#b45309' }}>{claudeKey.info.has ? `🔑 저장됨(…${claudeKey.info.tail})` : '🔑 없음'}</span>
                  <button className="ghost" style={{ flex: '0 0 auto', marginLeft: 'auto' }} title="키 발급 페이지" onClick={() => api.claudeOpenKey()}>발급 ↗</button>
                </div>
                <div className="kp-line">
                  <input type="password" autoComplete="off" className="kp-in" data-testid="claude-key-in" placeholder={claudeKey.info.has ? 'API 키 바꿀 때만 붙여넣기' : '🔑 Claude API 키 붙여넣기 (sk-ant-…)'}
                    value={claudeKey.draft} onChange={(e) => { const v = e.target.value; setClaudeKey((x) => ({ ...x, draft: v })); }}
                    onBlur={() => { const v = claudeKey.draft.trim(); if (v) saveClaudeKey({ key: v }); }} />
                  {keyChkBtn('claude', claudeKey.draft)}
                  <button className="ghost" style={{ flex: '0 0 auto' }} disabled={!claudeKey.info.has} title="저장된 키를 지웁니다" onClick={() => { if (uiConfirm('Claude API 키를 지울까요?')) saveClaudeKey({ clear: true }); }}>지우기</button>
                </div>
                {keyChkMark('claude')}
                <div className="kp-line">
                  <span className="kp-lab">모델</span>
                  <select data-testid="claude-model" value={claudeKey.info.model || 'claude-opus-5-5'} onChange={async (e) => { const m = e.target.value; await api.claudeKeySave({ model: m }); await loadClaudeKey(); }}>
                    {(claudeKey.info.models || [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }]).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <Hint>이 모델은 아래에서 「기본」으로 둔 곳에 씁니다. 키가 없으면 끊어 읽기·맞춤법은 예전처럼 Claude Code(구독)로 합니다.</Hint>
                  {claudeKey.info.spent > 0 && <span className="meta" data-testid="claude-spent">이번 실행 ≈ ${Number(claudeKey.info.spent).toFixed(3)}</span>}
                </div>
                {/* 🎯 쓰는 곳마다 모델(v0.9.67 · 로이 2026-10-17) — 비우면(기본) 위 모델 · 저장 = secret-store 'claude'.uses */}
                <div data-testid="claude-uses" className="kp-uses" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '3px 8px', alignItems: 'center', marginTop: 4 }}>
                  {(claudeKey.info.uses || []).map((u) => (
                    <React.Fragment key={u.id}>
                      <span className="kp-lab" style={{ minWidth: 0 }}>{u.label}</span>
                      <select data-testid={'claude-use-' + u.id} value={u.model || ''} onChange={async (e) => { await api.claudeKeySave({ use: u.id, model: e.target.value }); await loadClaudeKey(); }}>
                        <option value="">기본 ({((claudeKey.info.models || []).find((m) => m.id === claudeKey.info.model) || {}).label || '기본 모델'})</option>
                        {(claudeKey.info.models || []).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                      </select>
                    </React.Fragment>
                  ))}
                </div>
                {claudeKey.msg && <div className="meta" style={{ marginTop: 4, fontWeight: 600 }}>{claudeKey.msg}</div>}
              </div>
              {/* 🔎 무료 스톡(v0.7.67) — Pexels · Pixabay 검색 키(둘 다 무료) · 원문은 다시 보이지 않는다(끝 4자리만) */}
              <div data-testid="stock-keys" className="kp-card">
                <div className="kp-title">🔎 무료 스톡 (무료 키)</div>
                {[['pexels', 'Pexels', 'pexels.com/api → 무료 가입 → API 키(시간당 200회 검색)'], ['pixabay', 'Pixabay', 'pixabay.com/api/docs → 로그인하면 문서 안 「key」에 보입니다(분당 100회)']].map(([id, label, hint], n) => {
                  const inf = stockKeys.info[id] || {};
                  return (
                    <div key={id} data-testid={'stock-key-' + id} className={'kp-row' + (n ? ' sep' : '')}>
                      <div className="kp-line">
                        <b className="kp-name">{label}</b>
                        <Hint>{hint} · 그룹의 🔎(① 칸 · 리본 이미지·비디오 탭의 「무료이미지」「무료비디오」)에서 사진·영상을 찾아 넣습니다. 상업적 이용 가능 · 출처 표기 권장.</Hint>
                        <span className="kp-state" style={{ color: inf.has ? '#16a34a' : '#b45309' }}>{inf.has ? `🔑 저장됨(…${inf.tail})` : '🔑 없음'}</span>
                        <button className="ghost" style={{ flex: '0 0 auto', marginLeft: 'auto' }} title="키 발급 페이지" onClick={() => api.stockOpenKey(id)}>발급 ↗</button>
                      </div>
                      <div className="kp-line">
                        <input type="password" autoComplete="off" className="kp-in" data-testid={'stock-key-in-' + id} placeholder={inf.has ? 'API 키 바꿀 때만 붙여넣기' : 'API 키 붙여넣기'}
                          value={stockKeys.draft[id] || ''} onChange={(e) => { const v = e.target.value; setStockKeys((x) => ({ ...x, draft: { ...x.draft, [id]: v } })); }}
                          onBlur={() => { const v = String(stockKeys.draft[id] || '').trim(); if (v) saveStockKey(id, { key: v }); }} />
                        {keyChkBtn(id, stockKeys.draft[id])}
                        <button className="ghost" style={{ flex: '0 0 auto' }} disabled={!inf.has} title="저장된 키를 지웁니다" onClick={() => { if (uiConfirm(`${label} 키를 지울까요?`)) saveStockKey(id, { clear: true }); }}>지우기</button>
                      </div>
                      {keyChkMark(id)}
                    </div>
                  );
                })}
                {stockKeys.msg && <div className="meta" style={{ marginTop: 4, fontWeight: 600 }}>{stockKeys.msg}</div>}
              </div>
              {/* 🔊 TTS API (유료) — 음성 설정 팝업의 유료 엔진이 쓰는 키. 원문은 화면에 다시 보이지 않는다(끝 4자리만).
                  한 줄: 이름 · ⓘ · 저장됨 · 발급 / 다음 줄: 입력 · (MAI 는 지역) · 검증 · 지우기 */}
              <div data-testid="tts-keys" className="kp-card">
                <div className="kp-title">🔊 TTS API (유료)</div>
                {[
                  ['mai', 'Microsoft MAI-Voice', 'Speech 키', 'Azure 포털 → Speech(Foundry) 리소스 → 키 및 엔드포인트의 KEY 1 · 지역은 리소스를 만든 곳'],
                  ['typecast', '타입캐스트', 'API 키', 'typecast.ai → Developers → API 키'],
                  ['elevenlabs', 'ElevenLabs', 'API 키', '권한: Text to Speech + Voices 읽기(라이브러리 목소리 추가는 Voices 쓰기도)'],
                ].map(([id, label, keyLabel, hint], n) => {
                  const inf = ttsKeys.info[id] || {};
                  return (
                    <div key={id} data-testid={'tts-key-' + id} className={'kp-row' + (n ? ' sep' : '')}>
                      <div className="kp-line">
                        <b className="kp-name">{label}</b>
                        <Hint>{hint}</Hint>
                        <span className="kp-state" style={{ color: inf.has ? '#16a34a' : '#b45309' }}>{inf.has ? `🔑 저장됨(…${inf.tail})` : '🔑 없음'}</span>
                        <button className="ghost" style={{ flex: '0 0 auto', marginLeft: 'auto' }} title="키 발급 페이지" onClick={() => api.ttsEngineOpenKey(id)}>발급 ↗</button>
                      </div>
                      <div className="kp-line">
                        <input type="password" autoComplete="off" className="kp-in" placeholder={inf.has ? `${keyLabel} 바꿀 때만 붙여넣기` : `${keyLabel} 붙여넣기`}
                          value={ttsKeys.draft[id] || ''} onChange={(e) => { const v = e.target.value; setTtsKeys((x) => ({ ...x, draft: { ...x.draft, [id]: v } })); }}
                          onBlur={() => { const v = String(ttsKeys.draft[id] || '').trim(); if (v) saveTtsKey(id, { key: v }); }} />
                        {id === 'mai' && (<select value={ttsKeys.region} className="kp-region" title="Speech 리소스 지역(모든 채널 공통)"
                          onChange={(e) => { const rg = e.target.value; setTtsKeys((x) => ({ ...x, region: rg })); api.ttsEnginesSave({ channels: [], region: rg }); }}>
                          {['eastus', 'eastasia', 'southeastasia', 'japaneast', 'eastus2', 'westus', 'westus2', 'westus3', 'canadacentral', 'francecentral', 'westeurope', 'northeurope', 'swedencentral', 'centralindia'].map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>)}
                        {keyChkBtn(id, ttsKeys.draft[id], id === 'mai' ? { region: ttsKeys.region } : undefined)}
                        <button className="ghost" style={{ flex: '0 0 auto' }} disabled={!inf.has} title="저장된 키를 지웁니다" onClick={() => { if (uiConfirm(`${label} 키를 지울까요?`)) saveTtsKey(id, { clear: true }); }}>지우기</button>
                      </div>
                      {keyChkMark(id)}
                    </div>
                  );
                })}
                {ttsKeys.msg && <div className="meta" style={{ marginTop: 4, fontWeight: 600 }}>{ttsKeys.msg}</div>}
                <Hint>목소리 고르기·모델·요금은 대본·음성 메뉴의 <b>「🔊 음성 설정」</b>에서 합니다. 키는 이 PC 에만 저장되고, 화면에는 끝 4자리만 보입니다.</Hint>
              </div>
            </div>)}

            {settingsTab === 'yt' && (<div>
              <Hint>
                🎬 유튜브 MP4 · ✏ 화이트보드 MP4 를 만들면 채널에 <b>일부 공개</b>(채널 편집에서 비공개로 바꿀 수 있음 · ⏰ 예약을 켜면 비공개 + 예약 공개)로 올립니다 — 제목·설명·태그(패키징 파일) · ⏱ 챕터 · <b>AI 합성 콘텐츠 표시</b>까지.
                올린 뒤 <b>썸네일·재생목록</b>은 앱이 넣고, 채널 편집에서 <b>⏰ 예약</b>을 켜면 공개 시각도 함께 보냅니다. 고정댓글·종료화면은 Studio 에서 하세요. 연결 정보는 <b>이 PC 에만</b> 암호화돼 저장됩니다(PC·계정마다 따로 연결).
              </Hint>
              {ytSt && !ytSt.available && <Hint>⚠ 이 PC 에서는 OS 암호화(safeStorage)를 쓸 수 없어 유튜브 연결을 저장할 수 없습니다.</Hint>}
              <LinkBrowserPick />{/* 🌐 연결 창을 열 브라우저·프로필 — 👤 계정 탭과 같은 값(채널마다 프로필을 바꾼 뒤 「🔄 다시 연결」) */}
              <div data-testid="yt-client" style={{ background: 'var(--bg-fbf6ee,#fbf6ee)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 10px', marginBottom: 8 }}>
                <div className="frow" style={{ alignItems: 'center' }}>
                  <label style={{ width: 'auto', fontWeight: 700, color: 'var(--hook)' }}>① 앱 연결</label>
                  <span className="meta" style={{ flex: 1 }} data-testid="yt-source">{ytSt && ytSt.hasClient
                    ? (ytSt.clientSource === 'own'
                      ? <>✅ <b>내 구글 프로젝트</b>({ytSt.projectId || '?'}) 사용 중 — 업로드 한도는 내 프로젝트의 것입니다(앱 상한 없음).</>
                      : <>✅ <b>프라이밍 롱폼 기본 연결</b>이 들어 있습니다 — 파일을 가져올 필요 없습니다. 오늘 이 PC <b>{ytSt.uploadsToday || 0}/{ytSt.dailyCap || '?'}편</b>(구글 하루 한도를 모든 사용자가 나눠 씁니다).</>)
                    : <>이 앱에 연결 정보가 없습니다 — 아래 「고급」에서 내 구글 프로젝트 파일(client_secret_….json)을 가져오세요.</>}</span>
                  {ytSt && ytSt.clientSource === 'own'
                    ? <button className="ghost" style={{ flex: '0 0 auto' }} data-testid="yt-use-default" onClick={ytUseDefault}>↩ 기본으로</button>
                    : <button className="ghost" style={{ flex: '0 0 auto' }} data-testid="yt-import" title="고급 — 내 구글 클라우드 프로젝트의 client_secret_….json 을 쓰면 업로드 한도를 나 혼자 씁니다(대량 업로드용)" onClick={ytImport}>고급: 내 프로젝트 파일…</button>}
                </div>
              </div>
              <div data-testid="yt-channels" style={{ background: 'var(--bg-fbf6ee,#fbf6ee)', border: '1px solid var(--line)', borderRadius: 8, padding: '8px 10px', marginBottom: 8 }}>
                <div className="frow" style={{ alignItems: 'center' }}>
                  <label style={{ width: 'auto', fontWeight: 700, color: 'var(--hook)' }}>② 채널</label>
                  <Hint>카드의 <b>🔄 다시 연결</b> = 그 채널만(구글 화면에서 다른 채널을 고르면 저장하지 않습니다 · 메모에 적은 메일 계정을 먼저 잡습니다). <b>＋ 새 채널 추가</b> = 아직 없는 채널. 「확인되지 않은 앱」이 뜨면 <b>고급 → Priming(으)로 이동</b> → 허용.</Hint>
                </div>
                {/* 🃏 채널 카드(v0.9.34 · 로이 「카드 형식 · 채널 로고 · 구글 계정」) — 순서 = 구독자 많은 순(main yt-status 가 정렬 · v0.9.37 · 끌기 없음) */}
                <div className="ytcards" data-testid="yt-cards">
                {((ytSt && ytSt.channels) || []).map((c) => {
                  const warn = c.broken ? '연결이 끊겼습니다 — 다시 연결하세요' : c.needsReconnect ? '재생목록 권한 없음 — 아래 「🔄 다시 연결」을 한 번 눌러 주세요' : '';
                  return (
                  <div key={c.id} className={'ytcard' + (warn ? ' warn' : '')} data-testid="yt-ch-row">
                    <div className="ytcard-top">
                      {c.avatar ? <img className="ytav" src={media(c.avatar.path, c.avatar.v)} alt="" draggable={false} />
                        : <span className="ytav ytav-txt">{Array.from(c.title || '?')[0]}</span>}
                      <div className="ytcard-name">
                        <b title={c.title}>{c.title}</b>
                        <span className="meta">{c.handle || ' '}</span>
                        <span className="ytsubs" data-testid="yt-ch-subs">{c.subsHidden ? '👥 구독자 수 비공개' : c.subs != null ? `👥 구독자 ${fmtSubs(c.subs)}` : '👥 구독자 —'}</span>
                      </div>
                      <button className="ghost ytx" title="연결 해제" onClick={() => ytDisconnect(c)}>✕</button>
                    </div>
                    <div className="ytcard-acct" data-testid="yt-ch-email">{c.brand
                      ? <span title={`구글이 알려 준 값은 브랜드 계정의 내부 주소(${c.email})입니다 — 로그인한 개인 계정은 알려 주지 않아 아래 메모에 적어 둡니다`}>🏢 브랜드 계정</span>
                      : c.email ? <span title={c.email}>👤 {c.email}</span> : <span className="meta">👤 구글 계정 — 다시 연결하면 보입니다</span>}</div>
                    <input className="ytmemo" data-testid="yt-ch-memo" key={c.id + '|' + (c.memo || '')} defaultValue={c.memo || ''} maxLength={200}
                      placeholder="📝 로그인 계정 메모" title="이 채널에 어느 구글 계정으로 로그인하는지 적어 두세요(이 PC 에만 저장 · Enter = 저장)"
                      onBlur={(e) => ytSaveMemo(c, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = c.memo || ''; e.currentTarget.blur(); } }} />
                    <div className="meta ytcard-date">{c.connectedAt ? `${c.connectedAt} 연결` : ''}</div>
                    {warn && <div className="ytcard-warn">⚠ {warn}</div>}
                    <button className={'ytre' + (warn ? ' hot' : '')} data-testid="yt-ch-reconnect" disabled={!ytSt.hasClient || !!ytBusy} onClick={() => ytConnect(c)}>
                      {ytBusy === c.id ? '⏳ 브라우저에서 진행 중…' : '🔄 다시 연결'}</button>
                  </div>);
                })}
                <button className="ytcard ytadd" data-testid="yt-add-channel" disabled={!ytSt || !ytSt.hasClient || !!ytBusy} onClick={() => ytConnect(null)}>
                  {ytBusy === 'new' ? '⏳ 브라우저에서 진행 중…' : <><b>＋ 새 채널 추가</b><span className="meta">아직 연결하지 않은 채널</span></>}</button>
                </div>
              </div>
            </div>)}
            {settingsTab === 'account' && (<div data-testid="account-tab">
              <LinkBrowserPick />
              <BookMailConnect />
              {!lic ? <div className="meta">불러오는 중…</div> : !lic.enforced ? (
                <Hint>개발 실행(또는 시험) 중이라 회원 확인을 하지 않습니다. 설치본에서는 primingwave.com 회원 로그인이 필요합니다.</Hint>
              ) : (<>
                <div className="frow"><label>계정</label><span style={{ flex: 1 }}><b>{lic.email || '(로그인 안 됨)'}</b>{lic.admin ? ' · 관리자' : ''}</span>
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={async () => { if (!uiConfirm('로그아웃하면 다시 로그인할 때까지 앱을 쓸 수 없습니다. 로그아웃할까요?')) return; await api.licenseLogout(); location.reload(); }}>로그아웃</button></div>
                <div className="frow"><label>이용 기간</label><span style={{ flex: 1 }}>{lic.admin ? '제한 없음(관리자)' : lic.expiresAt ? String(lic.expiresAt).slice(0, 10) + ' 까지' : '기한 없음'}{lic.offline ? ' · ⚠ 인터넷 연결 없음 — 여유 기간 ' + (lic.graceUntil ? new Date(lic.graceUntil + 9 * 3600e3).toISOString().slice(0, 10) + ' 까지' : '') : ''}</span>
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={async () => setLic(await api.licenseRecheck())}>다시 확인</button></div>
                <div className="frow"><label>이 계정의 PC</label><span style={{ flex: 1 }}>{(lic.devices || []).map((d, i) => <span key={i} style={{ marginRight: 12 }}>🖥 {d.name || '(이름 없음)'}{d.me ? ' (이 PC)' : ''}</span>)}{lic.deviceLimit ? <span className="meta"> · 최대 {lic.deviceLimit}대</span> : null}</span>
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => api.licenseOpenSite()}>내 기기 관리</button></div>
                <Hint>PC 를 바꿨다면 primingwave.com 「🖥 내 기기」에서 쓰지 않는 PC 를 해제하세요.</Hint>
                {lic.owner && <div className="frow"><label>👑 관리자</label><span style={{ flex: 1 }} className="meta">회원·기기 · 크레딧 지급 · 오류 로그</span>
                  <button className="ghost" data-testid="open-admin" style={{ flex: '0 0 auto' }} onClick={() => api.licenseOpenAdmin()}>관리자 페이지 열기</button></div>}
                {!lic.admin && <Upsell />}
                <div className="frow"><label>오류 로그</label>
                  <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" data-testid="autolog" checked={lic.autoLog !== false} onChange={async (e) => setLic(await api.licenseSetAutoLog(e.target.checked))} /> 오류가 나면 로그를 자동으로 보냅니다</label></div>
                <Hint>오류가 난 앞뒤 로그(최근 200줄)를 보내 문제를 고치는 데 씁니다. API 키·이메일·전화번호·사용자 폴더 이름은 <b>지운 뒤</b> 보내고, 30일 뒤 지웁니다.</Hint>
                <div className="frow"><label>🐞 문제 보고</label>
                  <input style={{ flex: 1 }} data-testid="lic-report" placeholder="무슨 문제가 있었나요? (오늘 로그가 함께 갑니다)" value={licReport} onChange={(e) => setLicReport(e.target.value)} />
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={sendLicReport}>보내기</button></div>
              </>)}
            </div>)}
            {settingsTab === 'folders' && (<div data-testid="app-folders">
              <Hint>여기 폴더는 <b>모든 채널 공통</b>입니다(채널마다 다른 대본·Vrew·MP4 폴더는 ⚙ 채널편집 → 📁 폴더). 비워 두면 윈도우 「다운로드」 폴더{appFolders.def ? <> (<b>{appFolders.def}</b>)</> : null}에 저장합니다.</Hint>
              {[['reader', '대본 PDF', '📄 대본 보기 → 🖨 A4 PDF 를 저장할 폴더'], ['download', 'URL 받기', '📥 다운로드로 받은 mp3·영상·전사본(.txt)을 저장할 폴더']].map(([k, lbl, ph]) => (
                <div className="frow" key={k}><label>{lbl}</label>
                  <input style={{ flex: 1 }} data-testid={'app-folder-' + k} placeholder={ph + ' — 비우면 다운로드 폴더'} value={appFolders[k] || ''}
                    onChange={(e) => setAppFolders((f) => ({ ...f, [k]: e.target.value }))} onBlur={(e) => saveAppFolders({ [k]: e.target.value })} />
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => pickAppFolder(k)}>찾기</button></div>
              ))}
              <div className="frow"><label>썸네일</label>
                <input style={{ flex: 1 }} data-testid="app-folder-thumbs" placeholder={appFolders.thumbsDef ? '비우면 ' + appFolders.thumbsDef : '패키징 썸네일 폴더 — <폴더>\\<채널>\\[약칭_MMDD] 썸네일_A.png'} value={appFolders.thumbs || ''}
                  onChange={(e) => setAppFolders((f) => ({ ...f, thumbs: e.target.value }))} onBlur={(e) => saveAppFolders({ thumbs: e.target.value })} />
                <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => pickAppFolder('thumbs')}>찾기</button></div>
              {[['media', '내 미디어', '🗂 삽입 ▸ 「내 이미지 · 비디오」가 보여 줄 그림·영상 폴더(하위 4단계까지)'], ['sfx', '효과음', '🔊 삽입 ▸ 「효과음」이 찾을 오디오 폴더(mp3·wav·m4a … · 하위 4단계까지)']].map(([k, lbl, ph]) => (
                <div className="frow" key={k}><label>{lbl}</label>
                  <input style={{ flex: 1 }} data-testid={'app-folder-' + k} placeholder={ph} value={appFolders[k] || ''}
                    onChange={(e) => setAppFolders((f) => ({ ...f, [k]: e.target.value }))} onBlur={(e) => saveAppFolders({ [k]: e.target.value })} />
                  <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => pickAppFolder(k)}>찾기</button></div>
              ))}
              <Hint>🖼 로그 상자의 「썸네일」 탭이 이 폴더에서 지금 대본의 <b>[약칭_MMDD]</b> 로 시작하는 그림 3장을 찾습니다(채널 폴더 한 단계 아래까지). 일치하는 파일이 없으면 지정 폴더 바로 안의 일반 이미지 3장을 이름순으로 보여 줍니다. 첫 칸에는 선택한 이미지 스타일을 표시합니다.</Hint>
              <Hint>입력 후 칸 밖을 클릭하거나 「찾기」로 고르면 바로 저장됩니다.</Hint>
            </div>)}
            {settingsTab === 'server' && owner && (<div data-testid="server-tab">
              {feat('mcp') && (<div data-testid="mcp-cap-card">
                <div className="subhead">🤖 Claude 연결</div>
                <div className="frow" style={{ alignItems: 'center' }}><label>Claude 요청 하루 상한(달러)</label>
                  <input data-testid="mcp-cap" type="number" min="0" step="0.5" style={{ width: 110, flex: '0 0 auto' }} value={mcpCapIn}
                    onChange={(e) => setMcpCapIn(e.target.value)} onBlur={saveMcpCap} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  <span className="meta" data-testid="mcp-cap-spent" style={{ flex: '0 0 auto' }}>{mcpCap ? `오늘(${mcpCap.budget.day}) 잡힌 $${mcpCap.budget.spentUsd} · 남은 $${mcpCap.budget.remainingUsd}${mcpCap.pending ? ` · 허락 창 ${mcpCap.pending}개` : ''}` : ''}</span></div>
                <Hint>Claude(MCP)가 요청한 만들기 중 돈이 드는 것의 하루 합계 상한입니다(KST 자정에 새로 셉니다). 0 이면 유료 요청을 모두 거절합니다. 돈이 들거나 유튜브에 올리는 요청은 이 상한 안이어도 앱에 뜨는 허락 창에서 「허락」을 눌러야 시작하고, 30분 동안 답이 없으면 거절합니다. 밤(23:00~07:00)에는 유료 요청을 받지 않습니다. 이 값은 이 화면에서만 바꿀 수 있습니다(Claude 는 읽기만 합니다).</Hint>
              </div>)}
              {/* 🖧 판매자 전용(v0.9.92) — 옛 🎛 ComfyUI 탭 아래에 있던 음성 서버 주소 + 영상 업스케일만 옮겼다(ComfyUI·브라우저 칸은 뺐다) */}
              <div className="subhead">🖧 TTS 서버</div>
              <Hint>
                OmniVoice 는 <b>메인 GPU PC</b>에서 도는 서버입니다. 다른 PC에서 쓰려면 그 주소를 메인 PC의
                <b> LAN IP</b>(예: 192.168.x.x) 또는 <b>Tailscale IP</b>(예: 100.x.x.x)로 바꾸세요. (이 설정은 <b>이 PC에만</b> 저장됩니다)
              </Hint>
              <div className="frow"><label>OmniVoice</label>
                <input style={{ flex: 1 }} placeholder="http://서버PC주소:9881 (이 PC 면 비워 둠 = 127.0.0.1)" value={ttsSrv.omnivoice.baseUrl}
                  onChange={(e) => setTtsSrv({ ...ttsSrv, omnivoice: { baseUrl: e.target.value } })} onBlur={() => saveTtsSrv('omnivoice')} />
                <button className="ghost" style={{ flex: '0 0 auto' }} onClick={() => testTtsSrv('omnivoice')}>연결테스트</button></div>
              {/* 보이스디자인(Qwen3-TTS) — 비우면 이 PC 에서 직접 실행, 주소를 넣으면 그 PC(메인 GPU)의 서버를 사용 */}
              <div className="frow"><label>보이스디자인</label>
                <input style={{ flex: 1 }} placeholder="비우면 이 PC 에서 실행 · 다른 PC 면 http://서버PC주소:9893"
                  value={vdSrv} onChange={(e) => setVdSrv(e.target.value)} onBlur={saveVdSrv} />
                <button className="ghost" style={{ flex: '0 0 auto' }} onClick={testVdSrv}>연결테스트</button></div>
              <Hint>보이스디자인은 <b>GPU 가 있는 메인 PC</b>에서 서버가 돕니다. 다른 PC 에서 쓰려면 위 칸에 <b>메인 PC 주소(포트 9893)</b>를 넣으세요.
                {' '}메인 PC 에서는 <b>비워 두면</b> 창을 열 때 자동으로 서버가 켜집니다.<br /><br />입력 후 칸 밖을 클릭하면 저장됩니다. 「연결테스트」 = 그 주소의 /health 확인.</Hint>
              <div className="subhead" style={{ marginTop: 12 }}>🎞 영상</div>
              {/* ⬆ 영상 업스케일 — 720p 등 저해상도 결과를 1080p 로. LTX2.5 는 처음부터 1920x1088 이라 자동 생략된다.
                  🔴 2026-08-26 아내 PC: NVIDIA GPU 가 없어 Real-ESRGAN 이 영상 하나에 수십 분 걸렸다. */}
              <div className="frow" style={{ alignItems: "center", marginTop: 6, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <label style={{ flex: "0 0 auto", minWidth: 110 }}>영상 업스케일</label>
                <select style={{ flex: "0 0 auto", width: "auto" }} value={(upCfg && upCfg.mode) || "auto"}
                  title="저해상도 영상(720p 등)을 1080p 로 키우는 방식. 이미 1080p 이상이면 어느 방식이든 자동으로 건너뜁니다."
                  onChange={(e) => saveUpCfg({ mode: e.target.value })}>
                  <option value="auto">자동 (AI로 시작 · 너무 느리면 빠름으로)</option>
                  <option value="ai">AI 고정 (Real-ESRGAN · 화질 우선 · GPU 필요)</option>
                  <option value="fast">빠름 고정 (ffmpeg · 몇 초 · 화질 낮음)</option>
                  <option value="off">끔 (원본 해상도 그대로)</option>
                </select>
              </div>
              <Hint>⬆ <b>이미 1920x1080 이상인 영상은 어느 방식이든 건너뜁니다</b>(AI 영상은 대개 720p 라 이 단계를 거칩니다). <b>AI(Real-ESRGAN)는 프레임을 한 장씩 확대</b>해서 15초 영상이 361프레임 — <b>GPU 가 없는 PC 에서는 수십 분</b>이 걸립니다. 「자동」은 한 영상이 5분을 넘으면 남은 영상을 빠른 방식으로 낮춥니다.</Hint>
            </div>)}

            </div>{/* /st-body */}

            {/* 연결테스트 결과를 팝업 안에서 바로 보여준다(로그창을 안 봐도 알 수 있게) */}
            {settingsMsg && (
              <div style={{
                marginTop: 10, padding: '7px 10px', borderRadius: 8, fontSize: 12, lineHeight: 1.45, wordBreak: 'break-all',
                background: /^✅/.test(settingsMsg) ? '#eef7ee' : /^❌/.test(settingsMsg) ? '#fdeeee' : '#f6f2ea',
                border: '1px solid ' + (/^✅/.test(settingsMsg) ? '#bcd9bc' : /^❌/.test(settingsMsg) ? '#e6bcbc' : 'var(--line)'),
              }}>{settingsMsg}</div>
            )}
            <div className="mbtns st-foot">
              <span style={{ flex: 1 }} />
              <button className="ghost" onClick={() => setSettingsOpen(false)}>닫기</button>
            </div>
          </div>
        </div>
      )}
      {scriptEditOpen && (
        <div className="modal-bg show">
          <div className="modal-card" style={{ width: 820, maxWidth: '94vw' }}>
            <h3>✏ 대본 수정</h3>
            <div className="meta" style={{ marginBottom: 8 }}>대본 내용을 수정하고 [적용]하면 재파싱됩니다(원본 .md 파일도 갱신). ⚠ 기존 TTS/이미지는 초기화됩니다.</div>
            {/* 🔴 **비제어(uncontrolled)** — 제어 컴포넌트로 두면 글자 하나마다 App 이 다시 그려지고,
                뒤에 컷 카드 수십 개(영상 포함)가 통째로 재렌더돼 **타이핑·클릭이 먹지 않는다**(2026-08-14 사고).
                값은 [적용] 때 ref 에서 한 번만 읽는다. 모달은 열 때마다 새로 mount 되므로 defaultValue 로 충분. */}
            <textarea ref={scriptEditRef} rows="22" defaultValue={scriptText} spellCheck={false}
              style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12.5, lineHeight: 1.5 }} />
            <div className="mbtns"><button onClick={applyScriptEdit}>적용</button><button className="ghost" onClick={() => setScriptEditOpen(false)}>취소</button></div>
          </div>
        </div>
      )}

      {/* 🔗 URL → 다운로드 → STT. 자막이 있으면 STT 를 건너뛴다(GPU 0초). */}
      {readerOpen && (
        <ScriptReader api={api} dto={dto} onDto={setDto} uiConfirm={uiConfirm} log={logline} presetName={presetName} reloadTick={reloadTick}
          onClose={() => setReaderOpen(false)} />
      )}
      {guideOpen && <ScriptGuide api={api} onClose={() => setGuideOpen(false)} />}
      {ytProg && (
        <YtProgress prog={ytProg}
          onAbort={() => { api.ytAbort(); }}
          onClose={() => setYtProg(null)}
          openUrl={(u) => api.ytOpenUrl(u)} />
      )}
      {makeProg && mode === 'longform' && (
        <MakeProgress prog={makeProg} followOff={followOff} onFollow={followNow}
          onAbort={() => { abort(); }}
          onClose={() => setMakeProg(null)} />
      )}
      {mp4Prog && (
        <Mp4Progress prog={mp4Prog}
          onAbort={() => { abort(); }}
          onClose={() => setMp4Prog(null)} />
      )}
      {sttProg && (
        <SttProgress prog={sttProg}
          onAbort={() => { api.dlAbort(); setSttProg((p) => (p ? { ...p, phase: 'aborting' } : p)); }}
          onClose={() => setSttProg(null)} />
      )}
      {mp3Prog && (
        <Mp3Progress prog={mp3Prog}
          onAbort={() => { api.dlAbort(); setMp3Prog((p) => (p ? { ...p, phase: 'aborting' } : p)); }}
          onClose={() => setMp3Prog(null)} />
      )}
      {urlProg && !urlOpen && (
        <UrlProgress prog={urlProg} onRetry={retryUrlFails}
          onAbort={() => { api.dlAbort(); setUrlProg((p) => (p ? { ...p, phase: 'aborting' } : p)); }}
          onClose={() => setUrlProg(null)} />
      )}
      {urlOpen && (
        <div className="modal-bg show">
          {/* 진행 창을 열어 둬야 선택한 설정과 다운로드 결과를 함께 볼 수 있다. */}
          <div className="modal-card dl-card" data-testid="dl-modal">
            <h3>📥 다운로드 · STT</h3>
            {(() => {   // 📊 이미 도는 받기·전사·mp3 가 있으면 창 맨 위에 알린다(v0.9.31) — 진행은 오른쪽 아래 패널
              const on = (p) => p && !['done', 'aborted'].includes(p.phase);
              const what = [on(urlProg) && '🔗 받기', on(sttProg) && '🎧 전사', on(mp3Prog) && '🎵 mp3 추출'].filter(Boolean);
              return what.length ? <div className="dl-busy" data-testid="dl-busy">⏳ {what.join(' · ')} 진행 중 — 진행 상황은 오른쪽 아래 패널에 보입니다</div> : null;
            })()}
            <div className="dl-tabs">
              {[['link', '🔗 링크'], ['file', '📂 내 파일']].map(([id, lbl]) => (
                <button key={id} data-testid={'dl-tab-' + id} data-on={dlTab === id ? '1' : '0'} className={dlTab === id ? '' : 'ghost'} onClick={() => setDlTab(id)}>{lbl}</button>
              ))}
            </div>
            {dlTab === 'link' && (<div className="dl-body">
              {/* 한 줄 = 링크 붙여넣기 · 다운로드 종류 · STT (4K Video Downloader 식) */}
              <div className="dl-bar" data-testid="dl-linkbar">
                <button disabled={urlBusy} className="dl-paste" onClick={pasteAndRunUrlDl}>📋 링크 붙여넣기</button>
                <Hint>복사해 둔 주소를 붙여넣고 <b>바로 받습니다</b> — 오른쪽 설정을 그대로 따릅니다.</Hint>
                <span className="meta">다운로드</span>
                <select data-testid="dl-mode" disabled={urlBusy} value={urlMode} onChange={(e) => setUrlMode(e.target.value)}>
                  <option value="audio">🎵 오디오 (mp3)</option>
                  <option value="video">🎬 영상 (mp4 · 소리 포함)</option>
                  <option value="subtitles">📝 자막만</option>
                </select>
                <Hint>영상은 기본 최고 화질이며 아래에서 최대 해상도를 고를 수 있습니다.</Hint>
                <button data-testid="dl-stt" disabled={urlBusy || urlMode === 'subtitles'} aria-pressed={urlMode !== 'subtitles' && urlStt} className={'dl-tg' + (urlMode !== 'subtitles' && urlStt ? ' on' : '')} onClick={() => setUrlStt(!urlStt)}>{urlMode !== 'subtitles' && urlStt ? '✓ ' : ''}🎧 STT 전사</button>
                <Hint>{urlStt
                  ? <>받은 뒤 글(.txt)로 옮깁니다 — <b>자막이 있으면 그대로 .txt</b>(수 초 · GPU 0), 자막이 없는 영상만 Whisper 로 전사합니다.</>
                  : <>STT 전사는 끄고 파일을 받습니다. 자막 파일은 아래에서 별도로 선택합니다.</>}</Hint>
              </div>
              <div className="dl-opts" data-testid="dl-format-options">
                {urlMode === 'audio' && <label>음원 형식 <select data-testid="dl-audio-format" disabled={urlBusy} value={urlAudioFormat} onChange={(e) => setUrlAudioFormat(e.target.value)}><option value="mp3">MP3</option><option value="m4a">M4A</option></select></label>}
                {urlMode === 'video' && <label>최대 화질 <select data-testid="dl-quality" disabled={urlBusy} value={urlQuality} onChange={(e) => setUrlQuality(e.target.value)}>{[['best', '최고 화질'], ['2160', '4K'], ['1440', '1440p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>}
                {urlMode !== 'subtitles' && <button data-testid="dl-save-subs" disabled={urlBusy} aria-pressed={urlSaveSubs} className={'dl-tg' + (urlSaveSubs ? ' on' : '')} onClick={() => setUrlSaveSubs(!urlSaveSubs)}>{urlSaveSubs ? '✓ ' : ''}📝 자막 함께 저장</button>}
              </div>
              {(urlSaveSubs || urlMode === 'subtitles') && <div className="dl-opts" data-testid="dl-subtitle-options">
                <label>자막 형식 <select data-testid="dl-sub-format" disabled={urlBusy} value={urlSubtitleFormat} onChange={(e) => setUrlSubtitleFormat(e.target.value)}>{['srt', 'vtt', 'txt'].map((v) => <option key={v} value={v}>{v.toUpperCase()}</option>)}</select></label>
                <label>언어 <select data-testid="dl-sub-lang" disabled={urlBusy} value={urlSubtitleLanguage} onChange={(e) => setUrlSubtitleLanguage(e.target.value)}>{[['original', '원본 언어'], ['ko', '한국어'], ['en', '영어'], ['ja', '일본어'], ['zh-Hans', '중국어(간체)'], ['es', '스페인어']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
                <label>트랙 <select data-testid="dl-sub-track" disabled={urlBusy} value={urlSubtitleTrack} onChange={(e) => setUrlSubtitleTrack(e.target.value)}><option value="any">수동 자막 우선 · 없으면 자동</option><option value="manual">수동 자막</option><option value="auto">자동 자막</option></select></label>
                <Hint>영상에서 제공되는 자막만 저장합니다. 선택한 언어가 없으면 결과에 표시합니다. SRT·VTT는 시간 정보를 유지합니다.</Hint>
              </div>}
              <div className="dl-sites" data-testid="dl-sites"><SiteLogos /></div>
              <Hint>yt-dlp 가 받는 사이트는 이 밖에도 1,800곳이 넘습니다(인스타그램 · X · 네이버TV 등).</Hint>
              <textarea ref={urlTextRef} rows={4} spellCheck={false} autoFocus
                placeholder={urlChannelAll ? 'https://www.youtube.com/@채널주소' : 'https://www.youtube.com/watch?v=...\nhttps://youtu.be/...'}
                style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'Consolas,monospace', fontSize: 13 }} />
              <Hint>주소 여러 개는 <b>한 줄에 하나씩</b> 넣고 「받기」. 저장 위치 = <b>⚙ 설정 → 📁 폴더 「URL 받기」</b>(모든 채널 공통 · 비우면 윈도우 「다운로드」 폴더).</Hint>
              <div className="dl-opts">
                <button data-testid="dl-channel" disabled={urlBusy} aria-pressed={urlChannelAll} className={'dl-tg' + (urlChannelAll ? ' on' : '')} onClick={() => { setUrlChannelAll(!urlChannelAll); setUrlPlaylistAll(false); }}>{urlChannelAll ? '✓ ' : ''}📺 유튜브 채널 전체</button>
                <button data-testid="dl-playlist" disabled={urlBusy} aria-pressed={urlPlaylistAll} className={'dl-tg' + (urlPlaylistAll ? ' on' : '')} onClick={() => { setUrlPlaylistAll(!urlPlaylistAll); setUrlChannelAll(false); }}>{urlPlaylistAll ? '✓ ' : ''}📃 재생목록 전체</button>
                <Hint>영상 주소를 넣어도 <b>그 영상의 채널 일반 영상 전체</b>를 받습니다 — 받기 전에 편수를 묻고, 채널별 폴더에, 이미 완료한 영상은 건너뜁니다.</Hint>
                <input ref={urlRefererRef} data-testid="dl-referer" disabled={urlBusy || urlChannelAll || urlPlaylistAll} spellCheck={false}
                  placeholder="🌐 영상이 있던 페이지 (카페 글 주소 등 · 선택)" style={{ flex: '1 1 140px', minWidth: 120, fontSize: 'var(--fs-sm)' }} />
                <Hint>카페·블로그 안에서만 재생되는 비메오 영상용입니다. 위 칸에 <b>영상 주소</b>(https://player.vimeo.com/video/번호)를, 여기에 <b>그 영상이 있던 글 주소</b>를 넣으세요. 영상 주소를 모르면 옆의 「🔎 찾기」를 누르세요. 보통 영상은 비워 두면 됩니다.</Hint>
                <button className="dl-tg" data-testid="dl-find-embed" disabled={urlBusy || embedBusy || urlChannelAll || urlPlaylistAll} onClick={findEmbed}>{embedBusy ? '⏳ 찾는 중' : '🔎 찾기'}</button>
                <Hint>글 주소(이 칸이 비면 위 주소 칸)를 새 창으로 열어 <b>글 속 영상 주소를 찾아</b> 칸에 채웁니다. 비공개 카페면 그 창에서 한 번 로그인하세요 — 로그인은 다음에도 남고, 비밀번호는 앱이 보지 않습니다. 찾으면 창이 저절로 닫힙니다.</Hint>
                {urlStt && urlMode !== 'subtitles' && <button data-testid="dl-force" disabled={urlBusy} aria-pressed={urlForceStt} className={'dl-tg' + (urlForceStt ? ' on' : '')} onClick={() => setUrlForceStt(!urlForceStt)}>{urlForceStt ? '✓ ' : ''}🎙 자막 있어도 Whisper</button>}
                {urlStt && <Hint>자막이 있어도 Whisper 로 전사합니다 — 자막보다 정확하지만 GPU 를 오래 씁니다.</Hint>}
              </div>
              <div className="dl-foot">
                {/* 🔑 유튜브 로그인 — 줄을 늘리지 않으려 푸터 왼쪽에(두 탭 창 크기가 같아야 한다 · 관리자 전용) */}
                {ytLogin && ytLogin.allowed && <span data-testid="dl-yt-login" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-sm)' }}
                  title="유튜브가 「로봇 확인」으로 막을 때 로그인한 계정으로 받으면 풀립니다. ⚠ 채널·애드센스와 관계없는 전용 구글 계정만 쓰세요(받기를 많이 하면 그 계정이 제한될 수 있습니다). 비밀번호는 앱이 보지 않고, 쿠키는 이 PC 의 OS 암호화로만 보관됩니다.">
                  🔑 유튜브 로그인 <b style={{ color: ytLogin.connected ? 'var(--ok)' : undefined }}>{ytLogin.connected ? '연결됨' : ytLogin.expired ? '만료됨' : '안 함'}</b>
                  <button className="ghost" disabled={urlBusy} data-testid="dl-yt-login-open" onClick={ytLoginOpen}>{ytLogin.connected ? '다시 로그인' : '로그인'}</button>
                  {ytLogin.connected && <button className="ghost" disabled={urlBusy} data-testid="dl-yt-login-clear" onClick={ytLoginClear}>해제</button>}
                  {ytLoginMsg && <span role="status">{ytLoginMsg}</span>}
                </span>}
                <span style={{ flex: 1 }} />
                <button className="ghost" disabled={urlBusy} data-testid="dl-copy-subs" onClick={copyUrlSubtitles} title="영상 한 개의 자막을 시간 정보 없이 복사합니다. 기본은 원본 언어이며 자막 저장 옵션에서 언어·트랙을 선택할 수 있습니다.">📋 자막 복사</button>
                <button disabled={urlBusy} data-testid="dl-run" onClick={runUrlDl}>{(urlChannelAll ? '채널 전체 ' : urlPlaylistAll ? '재생목록 전체 ' : '') + (urlMode === 'subtitles' ? '자막 받기' : urlStt ? '받아서 전사' : '받기')}</button>
                {dlStopButton()}
                <button className="ghost" onClick={() => setUrlOpen(false)}>닫기</button>
              </div>
              {subtitleCopyMessage && <p role="status" data-testid="dl-copy-status">{subtitleCopyMessage}</p>}
              {embedMsg && <p role="status" data-testid="dl-embed-status">{embedMsg}</p>}
              {urlProg && <UrlProgress embedded prog={urlProg} onRetry={retryUrlFails} onAbort={() => { api.dlAbort(); setUrlProg((p) => p ? { ...p, phase: 'aborting' } : p); }} onClose={() => setUrlProg(null)} />}
            </div>)}
            {dlTab === 'file' && (<div className="dl-body">
              <div className="dl-tiles">
                <button data-testid="dl-file-mp3" aria-pressed={fileMp3} className={'dl-tile' + (fileMp3 ? ' on' : '')} onClick={() => setFileMp3(!fileMp3)}>
                  <span className="ic">🎵</span><span className="t">mp3 추출</span><span className="ck">{fileMp3 ? '✓ 켬' : '끔'}</span></button>
                <Hint>영상에서 <b>소리만</b> 뽑아 같은 폴더에 같은 이름 .mp3 로 저장합니다(192kbps · Whisper 서버 불필요 · 같은 이름이 있으면 「(2)」를 붙여 덮지 않습니다).</Hint>
                <button data-testid="dl-file-stt" aria-pressed={fileStt} className={'dl-tile' + (fileStt ? ' on' : '')} onClick={() => setFileStt(!fileStt)}>
                  <span className="ic">🎧</span><span className="t">STT 전사</span><span className="ck">{fileStt ? '✓ 켬' : '끔'}</span></button>
                <Hint>말소리를 <b>글(.txt)</b>로 옮겨 같은 폴더에 같은 이름으로 저장합니다(OmniVoice Whisper). 둘 다 켜면 mp3 → 전사 순서입니다.</Hint>
              </div>
              <div className="dl-foot">
                <span style={{ flex: 1 }} />
                <button data-testid="dl-file-run" disabled={!fileMp3 && !fileStt} onClick={runFileJob}>📂 파일 고르기</button>
                <Hint>이 PC 의 음성·영상 파일을 고릅니다(여러 개 가능).</Hint>
                {dlStopButton()}
                <button className="ghost" onClick={() => setUrlOpen(false)}>닫기</button>
              </div>
            </div>)}
          </div>
        </div>
      )}

      {tsOpen && tsData && (
        <div className="modal-bg show">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <h3>⏱ 유튜브 타임스탬프(챕터)</h3>
            <div className="meta" style={{ marginBottom: 8 }}>
              각 그룹의 <b>TTS 길이를 누적</b>해 계산한 값입니다(챕터 단위 = 대본의 <b>H2 섹션</b>).
              복사해서 설명글 첫 줄에 붙여넣으세요 — 첫 항목이 <b>0:00</b> 이어야 유튜브가 챕터로 인식합니다.
              제목은 아래에서 바로 고쳐도 됩니다(대본은 바뀌지 않음).
              총 길이 <b>{fmtMinSec(tsData.total)}</b>
            </div>
            {tsData.warns.map((w, i) => (
              <div key={i} className="meta" style={{ marginBottom: 4, color: 'var(--fg-a3352b,#a3352b)' }}>⚠ {w}</div>
            ))}
            {/* 비제어(uncontrolled) — 긴 텍스트를 제어 state 로 두면 타이핑마다 전 화면이 재렌더된다(2026-08-14 사고) */}
            <textarea ref={tsRef} rows="14" defaultValue={tsData.text} spellCheck={false}
              style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12.5, lineHeight: 1.5 }} />
            <div className="mbtns">
              <button onClick={copyTimestamps}>📋 복사</button>
              <button className="ghost" onClick={() => setTsOpen(false)}>닫기</button>
            </div>
          </div>
        </div>
      )}

      {impOpen && (
        <div className="modal-bg show">
          <div className="modal-card" style={{ maxWidth: 680 }}>
            <h3>📥 복사·붙여넣기로 프롬프트 만들기</h3>
            <div className="meta" style={{ marginBottom: 8 }}>Claude API 키가 있으면 <b>✍ 프롬프트작성</b>이 자동으로 처리합니다. <b>키가 없거나 API 가 실패할 때</b>는 이 방법을 쓰세요: ① <b>📤 요청서 복사</b> → 챗GPT·클로드·제미나이 등 <b>아무 LLM</b>에 붙여넣기 → ② 받은 답변 전체를 아래에 붙여넣고 [적용].</div>
            <div style={{ marginBottom: 6 }}><button className="ghost" disabled={!loaded} title="이 대본의 프롬프트 요청서를 클립보드에 복사" onClick={exportPrompts}>📤 요청서 복사</button></div>
            {/* 대본수정과 같은 이유로 비제어 — 긴 텍스트를 제어 state 로 두면 타이핑마다 전 화면이 재렌더된다 */}
            <textarea ref={impRef} rows="12" defaultValue={impText} spellCheck={false} placeholder="여기에 웹 LLM 답변(## [1-1] … 이미지: …)을 붙여넣으세요" style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }} />
            <div className="mbtns"><button onClick={applyImport}>붙여넣은 텍스트 적용</button><button className="ghost" onClick={() => setImpOpen(false)}>닫기</button></div>
          </div>
        </div>
      )}

      {promptView && (
        <div className="modal-bg show">
          <div className="modal-card" style={{ maxWidth: 620 }}>
            <h3>📝 {promptView.label} — 프롬프트 수정</h3>
            <div className="meta" style={{ marginBottom: 6 }}>대본 프롬프트를 직접 고쳐 이미지·비디오를 다시 만들 수 있습니다. 수정 후 아래 <b>생성</b> 버튼을 누르면 이 그룹만 새로 생성됩니다.</div>
            {/* 🤖 Claude API — 요청(선택)을 적고 아래 🤖 버튼을 누르면 이 그룹 프롬프트만 새로 씁니다(v0.7.95) */}
            <div className="frow" style={{ margin: '0 0 8px' }}>
              <label title="비워 두면 지금 프롬프트와 다른 구도로 새로 씁니다. 예: 밤 장면으로 · 인물 얼굴이 보이게 · 더 넓은 풍경으로">🤖 요청</label>
              <input data-testid="regen-hint" style={{ flex: 1, minWidth: 0 }} value={promptView.hint || ''} onChange={(e) => setPromptView({ ...promptView, hint: e.target.value })}
                placeholder="(선택) 어떻게 바꿀까? 예: 밤 장면으로 · 얼굴이 보이게 · 더 넓은 풍경" />
            </div>
            {/* 🖼 이미지 프롬프트 (편집) */}
            <div className="meta" style={{ marginBottom: 4 }}>🖼️ 이미지 프롬프트 <span style={{ fontWeight: 400 }}>— 생성 시 앞에 <b>스타일 「{promptView.styleName}」</b> 이 자동으로 붙습니다</span></div>
            <textarea rows="6" style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }} value={promptView.image} onChange={(e) => setPromptView({ ...promptView, image: e.target.value })} placeholder="영문 이미지 프롬프트" />
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 4 }}>
              <button className="ghost" data-testid="regen-image-prompt" disabled={!loaded || !!promptView.busy} title="Claude API 가 이 그룹 대본(과 앞뒤 장면)에 맞춰 이미지 프롬프트를 새로 씁니다 — 칸만 채우고, 저장·생성은 따로 누릅니다(프롬프트가 비었을 때도 됩니다)" onClick={() => regenPromptView('image')}>{promptView.busy === 'image' ? '⏳ 쓰는 중…' : '🤖 프롬프트 재생성'}</button>
              <button disabled={!loaded || !!promptView.busy} title="이 프롬프트를 저장하고 이 그룹 이미지를 새로 생성" onClick={() => savePromptView('image')}>🖼 이미지 생성</button>
            </div>
            {/* ▼ 실제 전송되는 최종 프롬프트(읽기전용) — main 이 생성 코드와 같은 함수로 계산 */}
            <div className="meta" style={{ margin: '8px 0 3px' }}>
              ✅ <b>실제 생성에 전송되는 이미지 프롬프트 전체</b>
              <span style={{ fontWeight: 400 }}> — 스타일 「{(finalPrompt && finalPrompt.styleName) || promptView.styleName}」
                {finalPrompt && !finalPrompt.styleHasPrompt ? ' ⚠(스타일 프롬프트 비어있음)' : ''} + 자동 네거티브 포함</span>
            </div>
            <textarea readOnly rows="7" style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 11, background: 'var(--bg-f6f2ea,#f6f2ea)' }}
              value={(finalPrompt && finalPrompt.image) || '(계산 중…)'} />
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 4 }}>
              <button className="ghost" disabled={!finalPrompt} onClick={() => { try { navigator.clipboard.writeText(finalPrompt.image); } catch (_) {} setStatus('최종 이미지 프롬프트 복사됨'); }}>📋 최종 프롬프트 복사</button>
            </div>
            {/* 🎬 비디오 프롬프트 (편집) */}
            <div className="meta" style={{ margin: '10px 0 4px' }}>🎬 영상(I2V) 프롬프트 <span style={{ fontWeight: 400 }}>— 모션만 (스타일은 원본 이미지가 이미 가짐)</span></div>
            <textarea rows="3" style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }} value={promptView.video} onChange={(e) => setPromptView({ ...promptView, video: e.target.value })} placeholder="영문 모션 프롬프트 (비우면 기본 모션)" />
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 4 }}>
              <button className="ghost" data-testid="regen-video-prompt" disabled={!loaded || !!promptView.busy} title="Claude API 가 위 이미지 프롬프트와 대본에 맞는 영상(모션) 프롬프트를 새로 씁니다 — 칸만 채우고, 저장·생성은 따로 누릅니다(영상 프롬프트가 비었을 때도 됩니다)" onClick={() => regenPromptView('video')}>{promptView.busy === 'video' ? '⏳ 쓰는 중…' : '🤖 프롬프트 재생성'}</button>
              <button disabled={!loaded || !!promptView.busy} title="이 프롬프트를 저장하고 이 그룹 비디오를 새로 생성 (이미지 있어야 함)" onClick={() => savePromptView('video')}>🎬 비디오 생성</button>
            </div>
            {/* ▼ 실제 전송되는 최종 영상 프롬프트(읽기전용) — 비어있으면 모션노트/기본모션이 대신 전송됨 */}
            <div className="meta" style={{ margin: '8px 0 3px' }}>
              ✅ <b>실제 생성에 전송되는 영상 프롬프트 전체</b>
              <span style={{ fontWeight: 400 }}> — 출처: {(finalPrompt && finalPrompt.videoSrc) || '…'} · 영상엔 스타일을 붙이지 않습니다(원본 이미지가 화풍을 가짐)</span>
            </div>
            <textarea readOnly rows="3" style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 11, background: 'var(--bg-f6f2ea,#f6f2ea)' }}
              value={(finalPrompt && finalPrompt.video) || '(계산 중…)'} />
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 4 }}>
              <button className="ghost" disabled={!finalPrompt} onClick={() => { try { navigator.clipboard.writeText(finalPrompt.video); } catch (_) {} setStatus('최종 영상 프롬프트 복사됨'); }}>📋 최종 프롬프트 복사</button>
            </div>
            {promptView.motion ? <div className="meta" style={{ marginTop: 6 }}>🎞 모션 노트: {promptView.motion}</div> : null}
            <div className="mbtns"><button onClick={() => savePromptView(null)}>💾 저장만</button><button className="ghost" onClick={() => setPromptView(null)}>닫기</button></div>
          </div>
        </div>
      )}
    </>
  );

  async function switchMode(m, opts = {}) {
    // 🔴 새 모드를 여기 안 넣으면 **버튼을 눌러도 롱폼으로 되돌아간다**(v0.3.50 과 같은 계열의 조용한 되돌림).
    const nm = (m === 'book' || m === 'remotion') ? m : 'longform';
    if (nm === mode) return;
    const fromBook = mode === 'book';
    hasStoredRangeRef.current = false; restoringItemRef.current = false; // 모드 전환 = 그 모드 기본값 계산 허용
    modeSwitchingRef.current = true;   // 채널·기본값이 바뀌는 동안 헤더 값을 활성 항목에 저장하지 않는다(돌고 있는 작업의 설정을 건드리지 않게)
    // 롱폼으로 돌아갈 땐 그 대본이 저장해 둔 설정을 그대로 되살린다 — 채널 기본값이 덮지 않게 미리 표시
    const _q0 = queue && queue[nm];
    const _it0 = _q0 && (_q0.items || []).find((x) => x.id === _q0.activeId);
    if (fromBook && nm !== 'book' && _it0 && _it0.settings) restoringItemRef.current = true;
    setMode(nm);
    // 모드별 보관된 대본으로 전환 (없으면 빈 화면). 롱폼/출판 대본은 독립.
    try {
      const r = await api.setMode({ mode: nm });
      if (r && r.queue) setQueue(r.queue);
      setDto(r ? r.dto : null); setFtitle(r && r.dto ? (r.dto.fileTitle || '') : '');
      if (!opts.keepChannel) {
        // 📖 출판 탭 = 「출판」 채널로 자동 선택(로이 2026-10-01). 나올 땐 그 모드 대본이 저장해 둔 설정(없으면 들어오기 전 채널)으로 되돌린다.
        //   main 이 새 모드로 바뀐 **뒤에** 바꾼다 — 그래야 바뀐 값이 다른 모드의 활성 항목으로 저장되지 않는다.
        if (nm === 'book') {
          const bk = (presets || []).find((p) => p.startMode === 'book' && p.name === '출판') || (presets || []).find((p) => p.startMode === 'book');
          if (bk && bk.name !== presetName) { preBookPresetRef.current = presetName; setPresetName(bk.name); }
        } else if (fromBook) {
          const q1 = r && r.queue && r.queue[nm];
          const it1 = q1 && (q1.items || []).find((x) => x.id === q1.activeId);
          if (it1 && it1.settings) applySettings(it1.settings);
          else if (preBookPresetRef.current && (presets || []).some((p) => p.name === preBookPresetRef.current)) setPresetName(preBookPresetRef.current);
          preBookPresetRef.current = '';
        }
      }
    } catch (e) { logline('모드 전환 오류: ' + e.message); }
    setTimeout(() => { modeSwitchingRef.current = false; }, 50);   // 값이 제자리를 찾은 뒤 저장 재개(그 사이 바뀐 값은 새 모드의 항목으로 저장된다)
  }

  // 출판 원고(.md) 열기 — book-parser 로 파싱해 출판 큐에 적재.
  async function openBook() {
    try {
      const r = await api.openBookScript({ presetName: presetName || null });
      if (!r) return;
      if (r.mode) setMode(r.mode);
      setDto(r.dto); if (r.queue) setQueue(r.queue);
      setFtitle(r.dto ? (r.dto.fileTitle || '') : '');
      setStatus('출판 원고 로드');
    } catch (e) { logline('원고 열기 오류: ' + e.message); }
  }
}

// ✏ 편집칸을 글 높이에 딱 맞춘다 — 그 줄 자리에서 고치는 느낌이 나도록(빈 줄·스크롤 없음).
// 🖱 자막을 눌러 고치기 시작할 때 커서 자리 — 글자 위 = 맨 앞 · 글자 뒤 빈 곳 = 맨 끝(로이 2026-09-25)
let _caretSide = null;
function caretSideFromClick(ev, box) {
  try {
    if (!box) return 'start';
    const r = document.createRange(); r.selectNodeContents(box);
    const rs = [...r.getClientRects()].filter((q) => q.width > 0);
    if (!rs.length) return 'end';
    const last = rs[rs.length - 1];
    if (ev.clientY > last.bottom + 1) return 'end';
    if (ev.clientY >= last.top - 1 && ev.clientX > last.right + 1) return 'end';
    return 'start';
  } catch (_) { return 'start'; }
}
function applyCaretSide(el) {
  if (el && window.__pmSelAll && !el.dataset.selSet) {   // 새로 만든 클립(클립 추가·그룹추가) — 자리표시 글을 통째로 골라 바로 쓰면 바뀌게
    el.dataset.selSet = '1'; window.__pmSelAll = false;
    const all = () => { try { el.focus(); el.select(); } catch (_) {} };
    all(); setTimeout(all, 30); requestAnimationFrame(all);
  }
  if (!el || !_caretSide || el.dataset.caretSet) return;
  el.dataset.caretSet = '1';
  const side = _caretSide; _caretSide = null;
  const put = () => { try { const n = typeof side === 'number' ? Math.max(0, Math.min(el.value.length, side)) : side === 'end' ? el.value.length : 0; el.setSelectionRange(n, n); } catch (_) {} };   // ⌨ 숫자 = 그 글자 자리(합친 자리 · v0.5.95)
  // 🔴 한 프레임 뒤에 한 번 더 놓는 건 autoFocus 가 커서를 옮기는 경우 대비 — 그 사이 사람이 키·마우스로 커서를 옮겼으면
  //   덮지 않는다(v0.5.51 · 누르자마자 → 를 치면 커서가 맨 앞으로 되돌아가 Enter 가 엉뚱한 자리에서 줄을 나눴다).
  let touched = false;
  const mark = () => { touched = true; };
  el.addEventListener('keydown', mark, { once: true });
  el.addEventListener('mousedown', mark, { once: true });
  put();
  requestAnimationFrame(() => { el.removeEventListener('keydown', mark); el.removeEventListener('mousedown', mark); if (!touched) put(); });
}
/** ① 칸 자막 고치기 상자 — 한 줄 자막은 **한 줄로** 보이게 글자 폭에 맞춘다(서식을 바꿔 글자가 커져도 「나가 / 면,」처럼 낱말 중간에서 꺾이지 않게). 화면 밖으로 넘칠 때만 줄바꿈. */
function fitStageTa(el, left, stageW) {
  if (!el) return;
  const maxW = Math.max(120, stageW - left - 4);
  el.style.whiteSpace = 'pre'; el.style.width = '0px';
  const need = el.scrollWidth + 8;
  if (need <= maxW) el.style.width = Math.max(120, need) + 'px';
  else { el.style.whiteSpace = 'pre-wrap'; el.style.width = maxW + 'px'; }
  el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px';
}
function fitSentBox(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

// ── 카드 목록 (편별 그룹/컷) ──────────────────────────────
// ⚡ 그룹 하나 — 열쇠(rk)가 같으면 다시 그리지 않는다(Cards 의 cutKey 참고)
const MemoCut = React.memo(function MemoCut({ render }) { try { window.__pmCutRenders = (window.__pmCutRenders || 0) + 1; } catch (_) {} return render(); }, (a, b) => a.rk === b.rk);   // __pmCutRenders = 다시 그린 그룹 수(테스트가 센다)
// 📋 작업 순서 — 세로 목록(v0.9.42 · 로이 「앞에 진행 상황 · 파일명은 … · 끝에 구분자 + 총 제작시간」)
//   한 줄 = [상태 배지들] [채널(섞였을 때)] 파일명… │ ⏱ 제작시간 · ✕
//   상태: ⚡ 만들기 = main 진행 정보(makeProg.itemId) · 단계 버튼 = stageRun · 그 밖 = 항목 상태 / 업로드 = 항목 upload
const STAGE_BADGE = { tts: '🎤 TTS', image: '🖼 이미지', video: '🎬 비디오', out: '📦 출력' };
const UP_BADGE = { queued: ['⬆ 업로드 대기', 'up-wait'], uploading: ['⬆ 업로드 중', 'up-run'], done: ['✅ 업로드 완료', 'up-ok'], failed: ['⚠ 업로드 실패', 'up-bad'] };
function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}시간 ${m}분` : m ? `${m}분 ${String(r).padStart(2, '0')}초` : `${r}초`;
}
function queueBadges(it, makeProg, stageRun) {
  const out = [];
  const live = makeProg && makeProg.itemId === it.id && makeProg.phase === 'running';
  if (live) {
    const st = makeProg.stages || {};
    const cnt = { tts: makeProg.sent, image: makeProg.image, video: makeProg.video };
    for (const k of ['tts', 'image', 'video', 'out']) if (st[k] && st[k].state === 'run') out.push([STAGE_BADGE[k] + (cnt[k] && cnt[k].total ? ` ${cnt[k].done}/${cnt[k].total}` : ''), 'run']);
    if (!out.length) out.push(['⚡ 진행중', 'run']);
  } else if (stageRun && stageRun.id === it.id) out.push([(STAGE_BADGE[stageRun.phase] || stageRun.phase) + ' 진행', 'run']);
  else if (it.status === 'running') out.push(['⚡ 진행중', 'run']);
  else if (it.status === 'done') out.push(['✓ 완료', 'ok']);
  else if (it.status === 'interrupted') out.push(['⏹ 중단 · 이어하기', 'idle']);
  else if (it.status === 'failed') out.push(['✗ 실패', 'bad']);
  else out.push(['대기', 'idle']);
  const up = it.upload && UP_BADGE[it.upload.state];
  if (up) out.push(up);
  return out;
}
// ⏸ 문장 하나가 타임라인에서 차지하는 길이 — 음성(없으면 2.5초 어림) + 막간 쉼(pz · 음성이 있을 때만 · core/pipeline toDTO = .vrew 빌드와 같은 값)
function sentSpan(se) { const d = se && se.dur > 0 ? Number(se.dur) : 2.5; return d + (se && se.dur > 0 && se.pz > 0 ? Number(se.pz) : 0); }
function QueueList({ items, makeProg, stageRun, headerCh, onSelect, onRemove, onBackup }) {
  const running = items.some((it) => it.run && it.run.startedAt && !it.run.endedAt);
  const [, setTick] = useState(0);
  useEffect(() => { if (!running) return undefined; const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, [running]);
  const chs = new Set(items.map((it) => (it.settings && it.settings.presetName) || headerCh || ''));
  const mixed = chs.size > 1;
  const short = (n) => String(n || '').replace(/^\d+_/, '');
  return (
    <div className="qlist" data-testid="q-list">
      <span className="qlabel">작업 순서 ({items.length}){mixed ? <span className="qmix" title="채널이 섞여 있습니다 — 목소리·스타일·자막·완성 종류는 대본마다 자기 채널, 이미지·비디오 도구는 헤더에서 고른 것"> · 🔀 채널 {chs.size}개</span> : null}</span>{onBackup ? <button className="qx" data-testid="backup-open" style={{ marginLeft: 4 }} title="🕘 백업 — 대본마다 10분 간격으로 남긴 대본(.md)·작업본에서 고른 시각으로 되살립니다(되살리기 전 상태도 남깁니다)" onClick={onBackup}>🕘</button> : null}
      <div className="qrows">
        {items.map((it, qi) => {
          const ch = (it.settings && it.settings.presetName) || '';
          const run = it.run && it.run.startedAt ? ((Number(it.run.elapsedMs) || 0) + (it.run.endedAt || Date.now()) - it.run.startedAt) : null;
          return (
            <div key={it.id} data-testid="q-row" className={'qrow' + (it.active ? ' active' : '') + (it.status && it.status !== 'idle' ? ' s-' + it.status : '')}
              title={(it.file || it.title) + (ch ? `\n채널: ${ch}` : '') + (it.upload && it.upload.url ? `\n${it.upload.url}` : '') + (it.upload && it.upload.error ? `\n업로드 실패: ${it.upload.error}` : '')}
              onClick={() => { if (!it.active) onSelect(it.id); }}>
              <span className="qnum" data-testid="q-num">{qi + 1}</span>{/* 🔢 순번(v0.9.110 · 로이 「앞부분에 넘버링」) */}
              <span className="qbadges">{queueBadges(it, makeProg, stageRun).map(([t, c], i) => <span key={i} className={'qb ' + c}>{t}</span>)}</span>
              {mixed && ch ? <span className={'qch' + (ch === headerCh ? '' : ' other')}>{short(ch)}</span> : null}
              <span className="qttl">{it.title}</span>
              <span className="qtime" data-testid="q-time" title="실제 작업 누적시간 · 중단 후 대기시간 제외">│ ⏱ {run != null ? fmtDur(run) : '—'}</span>
              <button className="qx" title="작업 순서에서 빼기" onClick={(e) => { e.stopPropagation(); onRemove(it.id); }}>✕</button>
            </div>);
        })}
      </div>
    </div>);
}
function Cards({ onEditImg, onUpscale, chanVsound, onVtrim, clipAdd, dto, isLf, capCharsN, layout, detail, linesMap, cursor, onCursor, capBase, capSel, onPickCapLine, onPickCapChars, edit, onOverlay, onInsMark, playing, onTts, onImg, onVid, onImgVid, onTtsImg, onTtsImgVid, onBulk, onPlayGroup, onRegen, onAttach, onClear, onPreview, onPlayFrom, onGroupTts, onGroupVid, onShowPrompt, onSplit, onMerge, onRange, onLook, aiNotice, onAiRange, onAiPop, aiRangeReq, onAiRangeDone, onInsRange, onClipVoice, onClipMove, onSplitAt, onClipAdd, onRename, cardPause, onWordPlay, onWordDelete }) {
  // 🎬 Vrew 식 화면(클립 · 상세 보기 · 롱폼) — 오른쪽 = 클립마다 작은 그림 + 시각 · 왼쪽 = ➕ 삽입 범위 막대(v0.5.57)
  const vrewLay = layout === 'clips' && !!detail && !!isLf;
  // 🖼 그림 적용 범위 — 막대 끌기 상태와 썸네일 메뉴(Vrew 방식)
  const [vrDrag, setVrDrag] = useState(null);   // {shortsNum, groupNum, edge:'start'|'end', gs, ge, ord}
  const [vrMenu, setVrMenu] = useState(null);   // {shortsNum, c, gs, ge, n, x, y, sub}
  // ✂ 비디오 시작점 창의 그룹 길이 — 그 그림이 보이는 문장들(gs~ge · 음성 + 막간 쉼 · .vrew 와 같은 sentSpan)
  const vtrimTarget = (m) => { const p = dto && dto.projects.find((x) => x.shortsNum === m.shortsNum); if (!p) return 0; const all = []; for (const c0 of p.cuts) for (const se of (c0.sentences || [])) all.push(se); let t = 0; for (let k = m.gs; k <= m.ge; k++) { const se = all[k - 1]; if (se && se.dur > 0) t += sentSpan(se); } return t; };
  useEffect(() => { if (aiRangeReq) { setVrMenu(aiRangeReq); if (onAiRangeDone) onAiRangeDone(); } }, [aiRangeReq]);   // 🏷 AI 고지 팝업의 「문장 범위…」 → 이 칸의 범위 메뉴(v0.7.33)
  // 🎬 그룹(Vrew 의 씬) 접기 — 'sn:num'
  const [folded, setFolded] = useState(() => new Set());
  const toggleFold = (k) => setFolded((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const vrDragRef = useRef(null); vrDragRef.current = vrDrag;
  // 🖼 놓은 뒤 main 이 돌려줄 때까지 새 범위로 그려 둔다(v0.5.61 — 삽입 막대와 같다) · dto 가 바뀌면 · 4초 뒤 푼다
  const [vrPending, setVrPending] = useState(null);   // {shortsNum, groupNum, from, to}
  useEffect(() => { if (vrPending) setVrPending(null); /* eslint-disable-next-line */ }, [dto]);
  useEffect(() => { if (!vrPending) return undefined; const t = setTimeout(() => setVrPending(null), 4000); return () => clearTimeout(t); }, [vrPending]);
  // 🖼 그룹 그림 아이콘에 마우스를 올리면 그 그룹 선 강조(Vrew) — 목록 전체를 다시 그리지 않게 RailLayer 에만 알린다
  const railHover = (sn, num) => { try { window.dispatchEvent(new CustomEvent('pm-rail-hover', { detail: { sn, num } })); } catch (_) {} };
  // 📌 그림 아이콘을 눌러 메뉴를 열면 그 그룹 범위 선을 **다음 클릭까지** 보여 둔다(마우스가 떠나도)
  useEffect(() => {
    const g = vrMenu && !vrMenu.kind && vrMenu.c ? { sn: vrMenu.shortsNum, num: vrMenu.c.num } : { sn: null, num: null };
    try { window.dispatchEvent(new CustomEvent('pm-rail-pin', { detail: g })); } catch (_) {}
  }, [vrMenu && !vrMenu.kind && vrMenu.c ? vrMenu.shortsNum + ':' + vrMenu.c.num : '']);
  const grabRail = (sn, c, edge, r) => setVrDrag({ shortsNum: sn, groupNum: c.num, edge, gs: r.from, ge: r.to, ord: edge === 'start' ? r.from : r.to });
  useEffect(() => {
    if (!vrDrag) return undefined;
    let lastY = null;
    const pick = () => {
      const d = vrDragRef.current; if (!d || lastY == null) return;
      const o = ordAtY(d.shortsNum, lastY, d.edge === 'start' ? 's' : 'e');
      if (o != null && o !== d.ord) { vrDragRef.current = { ...d, ord: o }; setVrDrag(vrDragRef.current); }
    };
    const move = (ev) => { lastY = ev.clientY; pick(); };
    const stopScroll = dragAutoScroll(() => lastY);
    const pane = document.querySelector('main.pane2');
    if (pane) pane.addEventListener('scroll', pick);
    const up = () => {
      const d = vrDragRef.current; setVrDrag(null);
      if (!d || !onRange) return;
      const r = vrRangeOf(d);
      if (r.from !== d.gs || r.to !== d.ge) { setVrPending({ shortsNum: d.shortsNum, groupNum: d.groupNum, from: r.from, to: r.to }); onRange(d.shortsNum, d.groupNum, r.from, r.to); }
    };
    const esc = (ev) => { if (ev.key === 'Escape') { vrDragRef.current = null; setVrDrag(null); } };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); document.addEventListener('keydown', esc);
    document.body.classList.add('vr-dragging');
    return () => { stopScroll(); if (pane) pane.removeEventListener('scroll', pick); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.removeEventListener('keydown', esc); document.body.classList.remove('vr-dragging'); };
  }, [!!vrDrag]);
  useEffect(() => {
    if (!vrMenu) return undefined;
    // 범위 선 손잡이를 잡는 것은 「다음 클릭」으로 치지 않는다(메뉴를 연 채 범위를 고친다)
    const close = (ev) => { if (ev.type === 'keydown' ? ev.key === 'Escape' : !(ev.target.closest && (ev.target.closest('.vr-menu') || ev.target.closest('.rail .vr-h')))) setVrMenu(null); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [vrMenu]);
  // 🏷 AI 고지가 보이는 문장 — 범위를 정했으면 그 문장들, 아니면 표시하지 않는다(기본 5초는 첫 문장 위 꼬리표로만)
  const aiIn = (pr, ord) => !!(aiNotice && pr.aiNoticeRange && ord >= pr.aiNoticeRange.from && ord <= pr.aiNoticeRange.to);
  const aiFirst = (pr) => (pr.aiNoticeRange ? pr.aiNoticeRange.from : 1);
  // ⚡ **바뀐 그룹만 다시 그린다**(v0.5.95 · 로이 2026-09-30 「클립 합치기·Del 합치기 딜레이가 심하다」).
  //   실측(627문장 · 903줄 · 어절 칩 수천 개): 합치기 한 번에 서버 73ms · 화면 다시 그리기 약 0.5초 × 2번(밀어 받은 DTO + 응답 DTO).
  //   그룹(씬)마다 그 그룹 모양에 영향을 주는 값을 모두 담은 **열쇠(rk)** 를 만들고, 열쇠가 같으면 React 가 그 그룹을 건너뛴다(MemoCut).
  //   🔴 건너뛴 그룹의 클릭 처리기는 옛 렌더의 것이다 → 처리기는 모두 **최신 함수를 부르는 안정 래퍼(_S · _E)** 로만 부른다(옛 상태를 읽지 않게).
  //   그룹 모양에 새 값을 쓰면 cutKey 에도 넣을 것(안 넣으면 그 값이 바뀌어도 화면이 그대로다).
  const _L = useRef({});
  _L.current = { onPickCapLine, onPickCapChars, onCursor, edit, onSplit, onMerge, onRegen, onPlayGroup, onPlayFrom, onGroupTts, onGroupVid, onShowPrompt, onAttach, onClear, onPreview, onInsMark, onClipVoice, onClipMove, onSplitAt, onClipAdd, onRename, onWordPlay, onWordDelete, linesMap, dto };
  const _S = useMemo(() => {
    const mk = (k) => (...a) => { const f = _L.current[k]; return typeof f === 'function' ? f(...a) : undefined; };
    const o = {};
    for (const k of ['onPickCapLine', 'onPickCapChars', 'onCursor', 'onSplit', 'onMerge', 'onRegen', 'onPlayGroup', 'onPlayFrom', 'onGroupTts', 'onGroupVid', 'onShowPrompt', 'onAttach', 'onClear', 'onPreview', 'onInsMark', 'onClipVoice', 'onClipMove', 'onSplitAt', 'onClipAdd', 'onRename', 'onWordPlay', 'onWordDelete']) o[k] = mk(k);
    // ⚡ 번호가 당겨져도 다시 그리지 않은 그룹이 있다 → 처리기는 **누르는 순간** DOM(아래 효과가 고쳐 둔 data-ln·data-ord)과 최신 목록에서 읽는다
    o.nAt = (el) => { const x = el && el.closest ? el.closest('[data-ln]') : null; const n = x ? Number(x.getAttribute('data-ln')) : NaN; return n > 0 ? n : null; };
    o.lineAt = (sn, n) => { const L = ((_L.current.linesMap && _L.current.linesMap.get(sn)) || {}).list || []; const l = L.find((x) => x.n === n); return l ? { n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to, range: { from: l.from, to: l.to } } : null; };
    o.infoAt = (sn, el) => { const n = o.nAt(el); const l = n ? o.lineAt(sn, n) : null; return l ? { n: l.n, groupNum: l.groupNum, sentIdx: l.sentIdx, from: l.from, to: l.to } : null; };
    o.ordRangeOf = (el) => { const cut = el && el.closest ? el.closest('.cut') : null; const bl = cut ? cut.querySelectorAll('.sblk[data-ord]') : []; if (!bl.length) return null; return { gs: Number(bl[0].getAttribute('data-ord')), ge: Number(bl[bl.length - 1].getAttribute('data-ord')) }; };
    o.nSentOf = (sn) => { const d = _L.current.dto; const p = d && d.projects ? d.projects.find((x) => x.shortsNum === sn) : null; return p ? p.cuts.reduce((a, c) => a + ((c.sentences || []).length), 0) : null; };
    o.projLinesOf = (sn) => ((((_L.current.linesMap && _L.current.linesMap.get(sn)) || {}).list) || []).map((x) => ({ n: x.n, groupNum: x.groupNum, sentIdx: x.sentIdx, from: x.from, to: x.to }));
    return o;
  }, []);
  const _E = useMemo(() => {
    const o = {};
    for (const k of ['start', 'commit', 'cancel', 'splitAt', 'mergeUp', 'mergeNext', 'note', 'lineKey', 'navOut', 'navTo', 'play', 'stopIfPlaying', 'fmtClip', 'openHist', 'across']) o[k] = (...a) => { const e = _L.current.edit; return e && typeof e[k] === 'function' ? e[k](...a) : undefined; };
    return o;
  }, []);
  useLayoutEffect(() => {
    if (!dto || !dto.projects) return;
    for (const pr of dto.projects) {
      const PL = linesMap && linesMap.get(pr.shortsNum); if (!PL) continue;
      const card = document.querySelector('#cards .card[data-pr="' + pr.shortsNum + '"]'); if (!card) continue;
      const bl = card.querySelectorAll('.sblk[data-ord]');
      let k = 0;
      for (const c of pr.cuts) (c.sentences || []).forEach((_, si) => {
        const el = bl[k++]; if (!el) return;
        const ord = String(k); if (el.getAttribute('data-ord') !== ord) el.setAttribute('data-ord', ord);
        const ls = PL.bySent.get(c.num + ':' + si) || [];
        const rows = el.querySelectorAll('.sent[data-ln]');
        if (rows.length === ls.length) ls.forEach((l, i) => {
          const r = rows[i]; const nn = String(l.n);
          if (r.getAttribute('data-ln') !== nn) {
            r.setAttribute('data-ln', nn);
            const no = r.querySelector('.cf-lineno');
            if (no) { const nsp = no.classList.contains('clip-no') ? no.querySelector('.clip-no-n') : null; if (nsp) nsp.textContent = nn; else no.textContent = no.classList.contains('clip-no') ? nn : nn.padStart(2, '0') + ' |'; }
          }
        });
        const edNo = el.classList.contains('editing') ? el.querySelector(':scope > .lineno') : null;
        if (edNo && ls.length) { const t = String(ls[0].n).padStart(2, '0') + ' |'; if (edNo.textContent !== t) edNo.textContent = t; }
      });
    }
  });
  // dto.projects 부재 가드 — 출판 dto 가 모드 전환 직후 한 프레임 남아 들어올 수 있음(크래시 방지)
  if (!dto || !dto.projects || !dto.projects.length) {
    return <div id="cards"><div className="empty">대본(.md)을 열면 편별 그룹과 컷이 여기에 표시됩니다.</div></div>;
  }
  return (
    <div id="cards">
      {dto.projects.map((pr) => {
        const total = pr.cuts.reduce((s, c) => s + (c.groupDurationSec || 0), 0);
        const introSec = pr.cuts.reduce((s, c) => s + (c.isIntro ? (c.groupDurationSec || 0) : 0), 0);   // ⏱ 도입부 길이(합계와 같은 기준 = 그룹 음성 길이 합)
        const totalGen = pr.cuts.reduce((s, c) => s + (c.groupGenSec || 0), 0);
        const rtf = (total > 0 && totalGen > 0) ? (totalGen / total) : null;
        let capN = 0;
        let ordN = 0;   // 🖼 편 전체 문장 번호(1부터) — 그림 적용 범위의 단위
        const nSent = pr.cuts.reduce((a, c) => a + ((c.sentences || []).length), 0);
        const projLines = [];   // 🎨 이 편의 모든 자막 줄(화면 순서) — Shift 로 범위를 고를 때(⚡ 처리기는 _S.projLinesOf 로 최신 목록을 쓴다)
        const _PL = linesMap && linesMap.get(pr.shortsNum);
        // 🖼 편 전체 그림 서명 — 다른 그룹의 그림·범위·삽입이 이 그룹 썸네일(겹쳐 보이는 그림)·삽입 표시에 영향을 준다
        const visSig = JSON.stringify([(pr.cuts || []).map((x) => [x.num, x.imagePath, x.imageVersion, x.videoPath, x.videoVersion, x.span, x.look, x.imageStatus, x.videoStatus]), pr.overlays || null, (pr.overlays || []).length && _PL ? _PL.list.length : 0]);   // 줄 수는 삽입(범위 표시)이 있을 때만
        // ⏱ 편 문장 번호(1부터) → 시작 초(음성 길이 누적 — .vrew 와 같다) · 없으면 2.5초로 어림
        const sStart = [0, 0];
        for (const c0 of pr.cuts) for (const se of (c0.sentences || [])) sStart.push(sStart[sStart.length - 1] + sentSpan(se));
        // ⚡ 그룹 열쇠 — 이 그룹 모양에 영향을 주는 값 전부(하나라도 바뀌면 다시 그린다)
        const cutKey = (pr0, c, gs, sig, PL) => {
          const sn = pr0.shortsNum, ss = c.sentences || [], ge = gs + ss.length - 1;
          const lineNs = [];
          const lines = PL ? ss.map((_, si) => (PL.bySent.get(c.num + ':' + si) || []).map((x) => { lineNs.push(x.n); return x.from + ',' + x.to + ',' + fmtClipTime(x.start, x.dur); }).join(';')).join('|') : '';   // 시각은 **보이는 정밀도로만**(mp3 를 풀면 몇십 ms 길어져 뒤 그룹 전체가 다시 그려졌다)
          const rel = (n) => lineNs.indexOf(n);   // 그룹 안 몇 번째 줄인가(번호가 당겨져도 같다)
          const sel = capSel && capSel.shortsNum === sn ? (capSel.chk ? '☑' : '') + capSel.mode + ':' + capSel.items.filter((x) => x.groupNum === c.num).map((x) => rel(x.n) + '/' + x.sentIdx + '/' + x.from + '-' + x.to).join(',') : '';
          const cur = cursor && cursor.shortsNum === sn && lineNs.includes(cursor.n) ? 'c' + rel(cursor.n) + (playing && playing.key ? 'P' : '') : '';   // P = 재생 중(읽는 클립 표시 · 재생 시작·끝에 다시 그린다)
          const ec = edit && edit.cur;
          const ed = ec && ec.shortsNum === sn && ec.groupNum === c.num ? JSON.stringify(ec) + (edit.busy ? 'B' : '') : '';
          const vr = vrDrag && vrDrag.shortsNum === sn ? (vrDrag.groupNum === c.num ? 'own' : '') + ':' + (() => { const r = vrRangeOf(vrDrag); return Math.max(gs, r.from) + '-' + Math.min(ge, r.to); })() : '';
          const play = playing && playing.key && (playing.key === 'group:' + sn + ':' + c.num || playing.key === 'from:' + sn + ':' + c.num) ? playing.key : '';
          const ca = clipAdd && clipAdd.sn === sn && lineNs.includes(clipAdd.n) ? 'A' + rel(clipAdd.n) + clipAdd.stage : '';   // ＋ 클립 추가 패널·입력 줄이 이 그룹 안에 열렸다
          const ai = aiNotice ? ss.map((_, si) => (aiIn(pr0, gs + si) ? 'i' : '-') + (gs + si === aiFirst(pr0) ? 'F' : '')).join('') + '|' + JSON.stringify(pr0.aiNoticeRange || null) : '';   // 순번 대신 이 그룹 안 몇 번째 문장인가
          // 🔑 DTO 문장의 lines[].n 은 편 전체로 이어지는 번호 — 열쇠에서는 뺀다(한 줄만 줄어도 뒤 그룹 전체가 바뀐 것으로 보였다)
          const cj = JSON.stringify(c, (k, v) => (k === 'lines' && Array.isArray(v) ? v.map((x) => (x && x.text) || '') : v));
          return [cj, JSON.stringify([pr0.ttsVoiceText || '', pr0.spkVoiceText || null]), lines, sel, cur, ed, vr, ca, folded.has(sn + ':' + c.num) ? 'f' : '', play, ai, sig, fmtClipTime(sStart[gs] || 0, 1), Math.round(sStart[ge + 1] || 0), pr0.title, dto.mode,
            layout, detail ? 1 : 0, isLf ? 1 : 0, capCharsN, JSON.stringify(capBase || null), onRange ? 1 : 0, onInsMark ? 1 : 0, onAiRange ? 1 : 0, onMerge ? 1 : 0, onPickCapChars ? 1 : 0, onSplitAt ? 1 : 0, onClipAdd ? 1 : 0, onRename ? 1 : 0, onWordPlay ? 1 : 0, cardPause || 0].join('#');   // ⏸ 채널 막간 쉼(📜 카드 표시의 ⏸ N초)
        };
        return (
          <div className="card" key={pr.shortsNum} data-pr={pr.shortsNum}>
            <h2>🎞 {dto.mode === 'longform'
              ? (dto.fileTitle || pr.title)
              : <>{dto.fileTitle ? `${dto.fileTitle} | ` : ''}{pr.title}</>} <span className="meta">({pr.aspect} · {pr.cuts.length}컷)</span>
              {pr.cardBad && <span className="card-bad" data-testid="card-bad" title={pr.cardBad.join('\n') + '\n→ 이 카드들은 🎬 유튜브 MP4 에서 건너뜁니다(대본의 카드 줄을 고치세요)'}>⚠ 📜 카드 {pr.cardBad.length}줄 문장 못 찾음</span>}
              {total > 0 && <span className="total">합계 {fmtMinSec(total)}{rtf != null && <span className="rtf" title="RTF = TTS 생성시간 ÷ 음성길이 (낮을수록 빠름)">│ RTF {rtf.toFixed(2)}</span>}{introSec > 0 && <span className="rtf" data-testid="intro-len" title="도입부(노란 그룹) 음성 길이 합 — 합계와 같은 기준">│ 도입부 {String(Math.floor(Math.round(introSec) / 60)).padStart(2, '0')}:{String(Math.round(introSec) % 60).padStart(2, '0')}</span>}</span>}
              <span className="cardbtns">
                {/* 🎛 대본 머리 버튼(v0.9.39 · 로이) — 이 대본에만 · 순서 TTS → 일괄첨부 → 이미지 → 비디오 → 묶음(글자 없는 아이콘) · ▶ 미리보기·⚡ 만들기·🎞 프리미어는 뺐다 */}
                <button className="ghost" onClick={() => onTts(pr.shortsNum)}>🎤 TTS</button>
                <button className="ghost" title="폴더 선택 → 파일명 숫자로 그룹 자동첨부" onClick={() => onBulk(pr.shortsNum)}>📎 일괄첨부</button>
                <button className="ghost" onClick={() => onImg(pr.shortsNum)}>🖼 이미지</button>
                <button className="ghost" onClick={() => onVid(pr.shortsNum)}>🎬 비디오</button>
                <span className="combo-sep" />
                <button className="ghost combo-btn" data-testid="card-combo-ti" title="이 대본만 — 🎤 TTS 를 만든 뒤 🖼 이미지까지 (이미 있는 것은 건너뜀)" onClick={() => onTtsImg(pr.shortsNum)}><ComboIc ics={COMBO_TI} /></button>
                <button className="ghost combo-btn" data-testid="card-combo-iv" title="이 대본만 — 🖼 이미지를 전부 만든 뒤 🎬 비디오까지 (이미 있는 것은 건너뜀)" onClick={() => onImgVid(pr.shortsNum)}><ComboIc ics={COMBO_IV} /></button>
                <button className="ghost combo-btn" data-testid="card-combo-tiv" title="이 대본만 — 🎤 TTS → 🖼 이미지 → 🎬 비디오를 차례로 (이미 있는 것은 건너뜀 · 완성 파일은 만들지 않음)" onClick={() => onTtsImgVid(pr.shortsNum)}><ComboIc ics={COMBO_TIV} /></button>
              </span>
            </h2>
            <div className={'cuts-grid' + (isLf ? ' lf' : '') + (layout === 'clips' ? ' clips' : '') + (detail ? ' detail' : '') + (vrewLay ? ' vrew' : '')}
              style={vrewLay ? { '--lanes': Math.max(1, (pr.overlays || []).length) } : undefined}>
              {pr.cuts.map((c, ci) => {
                const _gs0 = ordN + 1; ordN = ordN + (c.sentences || []).length;
                return <MemoCut key={c.num} rk={cutKey(pr, c, _gs0, visSig, _PL)} render={() => {
                const ph = phaseBadge(c.phase);
                // ✏ 문장 단위 블록 — 화면 번호(01|02|…)는 **자막 줄** 번호이고, 편집 단위는 **문장**이다.
                //   한 문장이 자막 두 줄이 되기도 하므로(글자수 설정에 따라) 문장 경계를 블록으로 드러낸다.
                const sents = c.sentences || [];
                const gs = _gs0, ge = _gs0 + sents.length - 1;
                const vrR = vrDrag && vrDrag.shortsNum === pr.shortsNum ? vrRangeOf(vrDrag) : null;
                const ed = edit.cur;
                const edHere = ed && ed.shortsNum === pr.shortsNum && ed.groupNum === c.num;
                const thumbEl = (
                  <Thumb c={c} isLf={isLf} onAttach={() => _S.onAttach(pr.shortsNum, c.num)} onClear={() => _S.onClear(pr.shortsNum, c.num)} onPreview={_S.onPreview}
                    onMenu={onRange ? (ev) => {
                      // 🖼 메뉴는 그 그룹 범위 선의 **오른쪽**에 — 선·손잡이를 가리지 않아 메뉴를 연 채 범위를 끌어 고칠 수 있다(v0.5.68 · 로이)
                      const grid = ev.currentTarget && ev.currentTarget.closest ? ev.currentTarget.closest('.cuts-grid') : null;
                      const rl = grid ? grid.querySelector(`.rail[data-g="${c.num}"]`) : null;
                      const rr = rl ? rl.getBoundingClientRect() : null;
                      const ic = ev.currentTarget && ev.currentTarget.getBoundingClientRect ? ev.currentTarget.getBoundingClientRect() : null;
                      const _or = _S.ordRangeOf(ev.currentTarget) || { gs, ge };
                      setVrMenu({ shortsNum: pr.shortsNum, c, gs: c.span ? c.span.from : _or.gs, ge: c.span ? c.span.to : _or.ge, n: _S.nSentOf(pr.shortsNum) || nSent,
                        x: rr ? Math.round(rr.right + 8) : ev.clientX, y: ic ? Math.round(ic.top) : ev.clientY, byRail: !!rr, sub: null });
                    } : null} />
                );
                const lineEls = sents.map((s, si) => {
                  // 🧭 줄 번호는 App 의 linesMap(Workspace.buildProjLines)이 정본 — ①·키보드와 같은 번호
                  const _pl = linesMap && linesMap.get(pr.shortsNum);
                  const _got = _pl && _pl.bySent.get(c.num + ':' + si);
                  let lines;
                  if (_got) { lines = _got.map((x) => ({ n: x.n, t: x.t, range: x.range, start: x.start, dur: x.dur })); capN = lines.length ? lines[lines.length - 1].n : capN; }
                  else {
                    const _lt = splitLines(s.text, capCharsN, s.breaks, s.marks);
                    const _rg = CF.lineRanges(s.text || '', _lt);
                    lines = _lt.map((t, li) => ({ n: ++capN, t, range: _rg[li] }));
                  }
                  for (const l of lines) projLines.push({ n: l.n, groupNum: c.num, sentIdx: si, from: l.range.from, to: l.range.to });
                  if (edHere && si === ed.sentIdx && !ed.line && ed.where !== 'stage') {
                    return (
                      <div className="sblk editing" key={'e' + si} data-ord={gs + si} data-sn={pr.shortsNum}>
                        {/* 🔑 줄 번호는 편집 중에도 그대로 둔다 — 고치는 동안에도 몇 번째 자막인지 보이게(로이 2026-09-15).
                            번호는 원문 기준이라 글자를 고쳐도 그 자리에서 움직이지 않는다(나누면 그때 다시 매겨진다). */}
                        <span className="lineno">{String(lines.length ? lines[0].n : capN).padStart(2, '0')} |</span>
                        {/* 비제어 — 값은 저장할 때 ref 에서 한 번만 읽는다.
                            🔑 그 줄 자리에서 그대로 고친다 — 글 높이에 맞춰 늘어나므로 화면이 튀지 않는다. */}
                        <textarea defaultValue={ed.text} rows={1} spellCheck={false} autoFocus
                          disabled={edit.busy}
                          title="Enter 나누기 · 맨 앞 ←Backspace 윗줄과 합치기 · 맨 끝 Del 아랫줄 올리기 · Esc 취소"
                          ref={(el) => { edit.ref.current = el; fitSentBox(el); applyCaretSide(el); }}
                          onInput={(ev) => fitSentBox(ev.currentTarget)}
                          onBlur={() => _E.commit()}
                          onKeyDown={(ev) => {
                            const el = ev.currentTarget;
                            const caret = el.selectionStart, sel = el.selectionEnd;
                            if (ev.key === ' ' && !ev.ctrlKey && !ev.metaKey && _E.stopIfPlaying()) { ev.preventDefault(); }   // ⌨ 재생 중 Space = 멈춤(글자로 안 들어감)
                            else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); _E.splitAt(); }
                            else if (ev.key === 'Escape') { ev.preventDefault(); _E.cancel(); }
                            else if ((ev.ctrlKey || ev.metaKey) && ((ev.key === 'Home' && caret === 0 && sel === 0) || (ev.key === 'End' && caret === el.value.length && sel === el.value.length))) { ev.preventDefault(); _E.navTo(ev.key === 'Home' ? 'first' : 'last'); }
                            else if (ev.key === 'PageUp' || ev.key === 'PageDown') { ev.preventDefault(); _E.navTo(ev.key === 'PageDown' ? 10 : -10); }
                            else if (ev.key === ' ' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); _E.play(); }
                            // 🧩 맨 앞 ↑ / 맨 끝 ↓ = 저장하고 윗·아랫 클립으로(키보드로 클립 이동)
                            else if (ev.key === 'ArrowUp' && caret === 0 && sel === 0 && edit.navOut) { ev.preventDefault(); _E.navOut(-1); }
                            else if (ev.key === 'ArrowDown' && caret === el.value.length && sel === el.value.length && edit.navOut) { ev.preventDefault(); _E.navOut(1); }
                            // 🔑 맨 앞에서 ←Backspace = 윗줄과 합치기. 지울 글자가 없을 때만이라 평소 지우기를 가로채지 않는다.
                            else if (ev.key === 'Backspace' && caret === 0 && sel === 0) {
                              ev.preventDefault();
                              if (si === 0) _E.across('prev');
                              else if (s.mark) _E.note('합친 그룹 안의 섹션 경계입니다(대본에선 제목 줄이 사이에 있습니다) — 여기서는 합칠 수 없습니다');
                              else if ((s.speaker || null) !== (sents[si - 1].speaker || null)) _E.note('화자가 다른 문장입니다 — 합칠 수 없습니다(대본의 [이름] 이 다릅니다)');
                              else _E.mergeUp(si, sents[si - 1].text);
                            }
                            // 🔑 맨 끝에서 Del = 아랫줄을 끌어올려 합치기.
                            else if (ev.key === 'Delete' && caret === el.value.length && sel === el.value.length) {
                              ev.preventDefault();
                              if (si >= sents.length - 1) _E.across('next');
                              else if (sents[si + 1].mark) _E.note('합친 그룹 안의 섹션 경계입니다(대본에선 제목 줄이 사이에 있습니다) — 여기서는 합칠 수 없습니다');
                              else if ((s.speaker || null) !== (sents[si + 1].speaker || null)) _E.note('화자가 다른 문장입니다 — 합칠 수 없습니다(대본의 [이름] 이 다릅니다)');
                              else _E.mergeNext(si, sents[si + 1].text);
                            }
                          }} />
                      </div>
                    );
                  }
                  return (
                    <React.Fragment key={si}>
                    {aiNotice && onAiRange && gs + si === aiFirst(pr) && (
                      <button className="ai-tag" data-testid="ai-tag" title="AI 고지 설정 — 문구·시간·서식·자리(9칸) · 이 대본의 문장 범위"
                        onClick={(ev) => { ev.stopPropagation(); (onAiPop || setAiPop)({ x: ev.clientX, y: ev.clientY, range: { kind: 'ai', shortsNum: pr.shortsNum, n: _S.nSentOf(pr.shortsNum) || nSent, cur: pr.aiNoticeRange, ord: ((_S.ordRangeOf(ev.currentTarget) || { gs }).gs) + si } }); }}>
                        🏷 AI 고지 {pr.aiNoticeRange ? `${pr.aiNoticeRange.from}~${pr.aiNoticeRange.to}` : '· 채널 설정대로'}
                      </button>
                    )}
                    <div className={'sblk' + (vrR && gs + si >= vrR.from && gs + si <= vrR.to ? ' vr-hit' : '') + (aiIn(pr, gs + si) ? ' ai-in' : '')} key={si} data-ord={gs + si} data-sn={pr.shortsNum}>
                      {/* 합친 그룹 안의 옛 섹션 경계 — 그림은 앞 그림을 이어 쓰지만 챕터(타임스탬프)는 여기서 갈린다 */}
                      {s.mark && <div className="smark" title="앞 그룹 그림을 이어 쓰는 구간 — 유튜브 챕터는 여기서 새로 시작합니다">⤒ {s.mark.h2 && s.mark.phase && s.mark.h2 !== s.mark.phase ? `${s.mark.h2} · ${s.mark.phase}` : (s.mark.phase || s.mark.h2)}</div>}
                      <div className={'sblk-lines' + (capSel && capSel.mode === 'chars' && capSel.shortsNum === pr.shortsNum && capSel.items.some((x) => x.groupNum === c.num && x.sentIdx === si) ? ' capsel' : '')}
                        title="클릭: 재생 위치 선택 · 더블클릭/Enter: 자막 편집 · Space: 재생/멈춤"
                        onClick={(ev) => {
                          // 🎨 글자를 드래그해 골랐으면 고치기 대신 서식 선택(Vrew 처럼 단어 하나만 굵게·색…)
                          const rg = onPickCapChars ? selectionRange(ev.currentTarget) : null;
                          if (rg && ev.detail < 2) { _S.onPickCapChars(pr.shortsNum, c.num, si, rg); return; }
                          // 클릭은 커서 이동, 두 번째 클릭은 명시적인 편집 진입
                          const lnEl = ev.target && ev.target.closest ? ev.target.closest('[data-ln]') : null;
                          const clickN = lnEl ? Number(lnEl.getAttribute('data-ln')) : (_S.nAt(ev.currentTarget.querySelector('[data-ln]')) || (lines.length ? lines[0].n : 1));
                          if (onCursor) _S.onCursor(pr.shortsNum, clickN);
                          if (ev.detail < 2) return; // 단일 클릭은 선택만: Space가 자막에 입력되지 않게
                          const cl = detail ? (_S.lineAt(pr.shortsNum, clickN) || lines.find((x) => x.n === clickN)) : null;
                          _caretSide = caretSideFromClick(ev, lnEl ? (lnEl.querySelector('.clip-cap') || lnEl) : ev.currentTarget);
                          _E.start(pr.shortsNum, c.num, si, s.text, 1, cl ? { n: cl.n, from: cl.range.from, to: cl.range.to } : null);
                        }}>
                        {lines.map((l, li) => {
                          const info = { n: l.n, groupNum: c.num, sentIdx: si, from: l.range.from, to: l.range.to };
                          const picked = capSel && capSel.mode === 'lines' && capSel.shortsNum === pr.shortsNum && capSel.items.some((x) => x.n === l.n);
                          // ✨ 표시는 **이 줄에 따로 준 효과**만(채널 기본 효과까지 표시하면 모든 줄에 붙는다)
                          const lp = s.spans ? CF.lineProps(s.spans, l.range, {}, String(s.text || '').length) : null;
                          const ai = lp && lp.anim ? CF.ANIM_INFO[lp.anim.type] : null;
                          const isCur = cursor && cursor.shortsNum === pr.shortsNum && cursor.n === l.n;
                          const lineNo = (
                            <span className="lineno cf-lineno" title="이 자막 줄 서식 고르기 — Shift 범위 · Ctrl 더하기"
                              onMouseDown={(ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); }}
                              onClick={(ev) => { ev.stopPropagation(); if (onPickCapLine) _S.onPickCapLine(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info, ev, _S.projLinesOf(pr.shortsNum)); }}>{String(l.n).padStart(2, '0')} |</span>
                          );
                          const ord = gs + si;
                          // ➕ (개요 보기) 이 줄(클립)이 삽입의 시작이면 표시 — 🎵 오디오 · 그림 썸네일 · 🎬 영상
                          const insHere = !vrewLay && onInsMark ? insMarksAt(pr, _pl && _pl.list, l.n) : [];
                          // 📜 이 문장에서 뜨는 화면 카드(v0.9.25 · 문장 첫 줄에만) — 시작 = 종류 · +N 이어짐 = 옅은 📜… · ⏸ = 끝 문장 뒤 쉼(칸 쉼= > 채널 막간 쉼)
                          const cm = li === 0 && s.card ? s.card : null;
                          const cmPause = cm && cm.last ? (s.pz > 0 ? s.pz : (cm.pause != null ? cm.pause : (cm.interlude ? (cardPause || 0) : 0))) : 0;   // ⏸ 음성이 있으면 출력과 같은 값(s.pz) · 음성 전엔 대본·채널 값으로 어림
                          const cardMark = cm ? (
                            <span className={'card-mark' + (cm.role === 'cont' ? ' cont' : '')} data-testid="card-mark" data-role={cm.role}
                              title={cm.tip + (cm.role === 'cont' ? '\n(앞 문장에서 이어지는 카드 — 이 문장 동안에도 떠 있음)' : '') + (cmPause > 0 ? `\n⏸ 이 문장 소리가 끝난 뒤 ${cmPause}초 쉼 — 그동안 카드만 보이고 자막은 없음` : '') + (cm.clip ? '\n🖼 전용 클립(그룹 그림)으로 만들어져 있습니다 — 유튜브 MP4·.vrew·① 칸에 모두 나옵니다' : cm.place ? '\n📍 한쪽 카드 — 유튜브 MP4 · ① 미리보기에 나옵니다' : '\n🎬 유튜브 MP4 · ① 미리보기에 나옵니다') + (cm.canClip && cm.role === 'start' ? '\n👆 누르면 이 카드를 전용 클립(새 그룹 · 그림 = 카드)으로 만듭니다' : '')}
                              onClick={cm.canClip && cm.role === 'start' ? ((ev) => { ev.stopPropagation(); window.dispatchEvent(new CustomEvent('priming-card-clip', { detail: { sn: pr.shortsNum, line: cm.line } })); }) : undefined}
                              style={cm.canClip && cm.role === 'start' ? { cursor: 'pointer' } : undefined}>
                              <span className="cm-ic">{cm.role === 'cont' ? '📜…' : '📜'}</span>{cm.role === 'start' ? <span className="cm-k">{cm.label}</span> : null}
                              {cmPause > 0 ? <span className="cm-p" data-testid="card-pause">⏸{cmPause}초</span> : null}
                            </span>
                          ) : null;
                          const insMarks = (insHere.length || cardMark) ? (
                            <span className="ins-marks" data-testid="ins-marks">
                              {insHere.map((o) => (
                                <button key={o.id} className={'ins-mark ' + o.kind} data-testid="ins-mark" data-kind={o.kind}
                                  title={`${o.kind === 'audio' ? '🎵 오디오' : o.kind === 'video' ? '🎬 영상' : '🖼 그림'} 「${o.name || ''}」 · ${ovClipTxt(ovClips(_pl && _pl.list, o))} — 누르면 적용 범위 · 삭제`}
                                  onMouseDown={(ev) => ev.stopPropagation()}
                                  onClick={(ev) => { ev.stopPropagation(); _S.onInsMark(pr.shortsNum, o.id, ev.currentTarget); }}>
                                  {o.kind === 'image' ? <img src={media(o.file, o.version)} alt="" /> : (o.kind === 'video' ? '🎬' : '🎵')}
                                </button>
                              ))}
                              {cardMark}
                            </span>
                          ) : null;
                          if (detail) {
                            // 🧩 Vrew 클립 모양(로이 2026-09-25 캡처) — 왼쪽 번호 칸(누르면 이 클립 선택 · Shift 범위 · Ctrl 더하기) |
                            //   1행 = 화자 · 시각 · 어절 칩(누르면 그 단어만 서식) / 2행 = 🗨 자막(누르면 **그 줄 글자만** 같은 모양 그대로 고치기) + 가(이 클립 서식)
                            const selChars = capSel && capSel.mode === 'chars' && capSel.shortsNum === pr.shortsNum ? capSel.items.filter((x) => x.groupNum === c.num && x.sentIdx === si) : [];
                            const tm = fmtClipTime(l.start, l.dur);
                            const lineEd = ed && ed.line && ed.where !== 'stage' && edHere && ed.sentIdx === si && ed.line.n === l.n;
                            return (<React.Fragment key={l.n}>
                              <div className={'sent clip' + (vrewLay ? ' vside' : '') + (picked ? ' picked' : '') + (isCur ? ' cur' : '') + (isCur && playing && playing.key ? ' reading' : '') + (lineEd ? ' editing' : '')} key={l.n} data-ln={l.n}
                                onDragOver={onClipMove ? (ev) => _S.onClipMove('over', pr.shortsNum, _S.nAt(ev.currentTarget), ev) : undefined}
                                onDrop={onClipMove ? (ev) => _S.onClipMove('drop', pr.shortsNum, _S.nAt(ev.currentTarget), ev) : undefined}>
                                {vrewLay ? null : insMarks}
                                {/* 📜 Vrew 모양 — 왼쪽 레인 열(삽입 그림 썸네일 아래)에 카드 자리 · 이 줄에서 시작하는 삽입 그림이 있으면 그 아래로 */}
                                {vrewLay && cardMark ? <span className={'card-slot' + (onInsMark && insMarksAt(pr, _pl && _pl.list, l.n).length ? ' below' : '')}>{cardMark}</span> : null}
                                {/* ↕ 번호 칸을 잡고 끌면 클립 옮기기(체크한 클립 모두 · 체크 안 했으면 이 클립 하나) — 다른 클립의 위·아래 절반에 놓는다 */}
                                <div className="clip-no cf-lineno" title={'누르면 이 클립 체크/해제(체크박스와 같음) — Shift 범위 · Ctrl+A 전체' + (onClipMove ? '\n↕ 끌어서 옮기기 — 체크한 클립 모두(체크 안 했으면 이 클립) · 다른 그룹에 놓으면 그 그룹 그림·영상' : '')}
                                  draggable={!!onClipMove && !lineEd}
                                  onDragStart={onClipMove ? (ev) => { ev.stopPropagation(); if (!_S.onClipMove('start', pr.shortsNum, _S.nAt(ev.currentTarget) || l.n, ev)) { ev.preventDefault(); return; } try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-pm-clip', String(l.n)); const row = ev.currentTarget.closest('.sent.clip'); if (row) ev.dataTransfer.setDragImage(row, 20, 16); } catch (_) {} } : undefined}
                                  onDragEnd={onClipMove ? () => _S.onClipMove('end') : undefined}
                                  onMouseDown={(ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); }}
                                  onClick={(ev) => { ev.stopPropagation(); if (!onPickCapLine) return;
                                    // ☑ 번호 칸(노랑·파랑 칸) 어디를 눌러도 체크박스와 같다(v1.0.54 · 로이 「주변을 누르면 체크가 풀린다」) — Shift = 범위 · Ctrl = 더하기/빼기는 예전대로
                                    const plain = !(ev.shiftKey || ev.ctrlKey || ev.metaKey);
                                    _S.onPickCapLine(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info, plain ? { ctrlKey: true, shiftKey: false, chk: true } : ev, _S.projLinesOf(pr.shortsNum)); }}>
                                  <span className="clip-no-n">{l.n}</span>
                                  {/* ☑ 번호 밑 체크박스(v0.7.32 · Vrew) — 누를 때마다 이 클립을 선택에 더하고/뺀다(Ctrl+클릭과 같다) */}
                                  <input type="checkbox" className="clip-chk" data-testid="clip-chk" checked={!!picked && !!capSel.chk} title="이 클립 체크 — 여러 개를 골라 합치기·삭제·복사"
                                    onMouseDown={(ev) => ev.stopPropagation()} onClick={(ev) => ev.stopPropagation()}
                                    onChange={(ev) => { if (onPickCapLine) _S.onPickCapLine(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info, { ctrlKey: true, shiftKey: false, chk: true }, _S.projLinesOf(pr.shortsNum)); }} />
                                </div>
                                <div className="clip-body">
                                  <div className="clip-r1" onClick={(ev) => { if (ev.target === ev.currentTarget) { ev.stopPropagation(); if (onPickCapLine) _S.onPickCapLine(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info, ev, _S.projLinesOf(pr.shortsNum)); } }}>
                                    {/* 🎙 누르면 이 대본의 그 화자(내레이션) 목소리(음성 설정 팝업 · v0.6.84) — 이 대본 화자 > 채널 화자 > 대본 > 채널 */}
                                    {(() => { const vt = s.speaker ? ((pr.spkVoiceText && pr.spkVoiceText[s.speaker]) || '') : (pr.ttsVoiceText || ''); return (
                                    <span className={'clip-spk' + (vt ? ' own' : s.speaker ? '' : ' narr') + (onClipVoice ? ' click' : '')} data-testid="clip-spk" role={onClipVoice ? 'button' : undefined}
                                      title={(vt ? `이 대본의 ${s.speaker ? `화자 「${s.speaker}」` : '내레이션'} 목소리: ${vt}` : s.speaker ? `화자 「${s.speaker}」 — 채널 화자 목소리(⚙ 채널편집 → 🎙 음성) 또는 내레이션 목소리` : '채널 기본 목소리') + (onClipVoice ? `\n누르면 🔊 음성 설정 — 이 대본의 ${s.speaker ? `「${s.speaker}」 클립 모두` : '내레이션 클립 모두'}` : '')}
                                      onClick={onClipVoice ? (ev) => { ev.stopPropagation(); _S.onClipVoice(pr.shortsNum, s); } : undefined}>🗣 {s.speaker || '내레이션'}</span>); })()}
                                    {!vrewLay && tm && <span className="clip-time" data-start={l.start != null ? l.start.toFixed(3) : ''} title="이 줄의 시작 시각 + 길이(문장 음성 길이를 글자수 비례로 나눈 값 · ⏸ 막간 쉼 포함 — .vrew 와 같다)">{tm}</span>}
                                    {li === 0 && s.mk ? <span className="clip-marker" data-testid="clip-marker" title="⚑ 마커 — 클립 우클릭 ▸ 마커 로 지우기 · 편집 탭 ▸ 마커 목록으로 모아 보기">⚑</span> : null}
                                    {li === 0 && s.pi > 0 ? <span className="clip-vol" data-testid="clip-pi" title={`❄ 이 문장 소리 안에 정지·빈 워드 무음 ${Math.round(s.pi * 10) / 10}초(쉼 줄이기가 줄이지 않음)`}>❄{Math.round(s.pi * 10) / 10}초</span> : null}
                                    {li === 0 && s.pa > 0 ? <span className="clip-vol" data-testid="clip-pad" title={`▭ 이 클립 뒤에 빈 클립(무음) ${s.pa}초 — 클립 우클릭 ▸ 삽입 ▸ 빈 클립 삽입`}>▭{s.pa}초</span> : null}
                                    {li === 0 && s.ow ? <span className="clip-vol" data-testid="clip-own" title="🎙 이 문장 음성은 내 녹음으로 덮어썼습니다(다시 변환해도 유지 · 클립 우클릭 ▸ 덮어쓴 음성 해제)">🎙</span> : null}
                                    {li === 0 && s.dn > 0 ? <span className="clip-vol" data-testid="clip-dn" title={`🔇 이 문장 소리에 노이즈 줄이기 ${CEff.DENOISE[s.dn].label} (클립 우클릭 ▸ 효과 ▸ 노이즈 줄이기)`}>🔇{CEff.DENOISE[s.dn].label}</span> : null}
                                    {li === 0 && s.vl != null ? <span className="clip-vol" data-testid="clip-vol" title={`🔉 이 문장 음성 볼륨 ${Math.round(s.vl * 100)}% (클립 우클릭 ▸ 효과 ▸ 볼륨 조절)`}>🔉{Math.round(s.vl * 100)}%</span> : null}
                                    {li === 0 && s.cs ? <span className="clip-speed" data-testid="clip-speed-badge" title={`⏩ 이 문장 음성 배속 ${s.cs}× (클립 도구 막대 → 효과 → 배속에서 바꾸기)`}>⏩{s.cs}×</span> : null}
                                    <span className="clip-chips">
                                      {lineWords(s.text, l.range).map((w) => (
                                        <span key={w.from} className={'chip' + (selChars.some((x) => x.from < w.to && x.to > w.from) ? ' on' : '')}
                                          title="이 단어만 서식 고르기 — Shift = 같은 문장 안에서 범위"
                                          onMouseDown={(ev) => { if (ev.shiftKey) ev.preventDefault(); }}
                                          onClick={(ev) => {
                                            ev.stopPropagation();
                                            if (!onPickCapChars) return;
                                            let from = w.from, to = w.to;
                                            if (ev.shiftKey && selChars.length) { from = Math.min(from, ...selChars.map((x) => x.from)); to = Math.max(to, ...selChars.map((x) => x.to)); }
                                            _S.onPickCapChars(pr.shortsNum, c.num, si, { from, to });
                                          }}>{w.w}</span>
                                      ))}
                                      {onWordPlay && selChars.length > 0 && (() => {
                                        // 🗑▶ 고른 어절(칩) 곁 단추(Lab #11) — 이 줄에서 시작한 선택에만 · 소리 기준 위치는 정렬(s.wb)이 있을 때만
                                        const a0 = Math.min(...selChars.map((x) => x.from)), b0 = Math.max(...selChars.map((x) => x.to));
                                        if (!(a0 >= l.range.from && a0 < l.range.to)) return null;
                                        const has = Array.isArray(s.wb) && s.dur > 0;
                                        const why = has ? '' : '이 문장은 단어 시각이 없습니다 — 채널 편집 → 음성 → 「단어 자리 맞추기」를 켜세요(한국어 · 켠 뒤 잠시 지나면 맞춰집니다)';
                                        return (
                                          <span className="chip-act" data-testid="word-act">
                                            <button className="ghost" data-testid="word-play" disabled={!has} title={has ? '이 단어부터 재생 — 소리 기준 위치에서(자막도 그 자리부터)' : why}
                                              onMouseDown={(ev) => ev.stopPropagation()} onClick={(ev) => { ev.stopPropagation(); _S.onWordPlay(pr.shortsNum, c.num, si, a0); }}>▶</button>
                                            <button className="ghost" data-testid="word-del" disabled={!has} title={has ? '이 단어를 글(.md)과 소리에서 함께 지웁니다 — 소리는 어절 경계(쉼·골짜기)에서 자르고, Ctrl+Z 로 되돌립니다' : why}
                                              onMouseDown={(ev) => ev.stopPropagation()} onClick={(ev) => { ev.stopPropagation(); _S.onWordDelete(pr.shortsNum, c.num, si, a0, b0); }}>🗑</button>
                                            <button className="ghost" data-testid="word-pause" disabled={!has} title={has ? '이 단어 앞에 정지(무음)를 넣습니다 — 소리에 무음이 끼고 글은 그대로(Ctrl+Z 되돌리기)' : why}
                                              onMouseDown={(ev) => ev.stopPropagation()} onClick={(ev) => { ev.stopPropagation(); window.dispatchEvent(new CustomEvent('pm-word-pause', { detail: { sn: pr.shortsNum, groupNum: c.num, sentIdx: si, at: a0, kind: 'pause' } })); }}>⏸</button>
                                          </span>
                                        );
                                      })()}
                                    </span>
                                    {ai && <span className="cf-animbadge" title={`효과: ${ai.label} (${lp.anim.duration / 1000}초)`}>✨</span>}
                                    <button className={'clip-hist' + (s.hn ? ' has' : '')} data-testid="clip-hist-btn" title={s.hn ? `이 클립 수정 이력 — ${s.hn}번 고침 · 눌러서 고치기 전으로 돌아가기` : '이 클립 수정 이력(아직 고친 기록 없음)'}
                                        onMouseDown={(ev) => ev.preventDefault()}
                                        onClick={(ev) => { ev.stopPropagation(); if (edit.openHist) _E.openHist(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info); }}>🕘 이력{s.hn ? <span className="clip-hist-n">{s.hn}</span> : null}</button>
                                  </div>
                                  <div className="clip-r2">
                                    <span className="clip-ic" aria-hidden="true">🗨</span>
                                    {lineEd ? (
                                      // 🔑 줄 글자만 고친다 — 모양(글꼴·크기·칸)은 평소 줄과 같게. 저장은 문장 앞뒤를 이어 붙여 기존 문장 저장 경로로.
                                      <textarea className="clip-edit" defaultValue={String(s.text || '').slice(ed.line.from, ed.line.to)} rows={1} spellCheck={false} autoFocus
                                        disabled={edit.busy}
                                        title="Enter 나누기 · ↑↓ 다음 클립으로(고치는 채로) · 맨 앞 ←Backspace 윗문장과 합치기 · 맨 끝 Del 아랫문장 올리기 · Esc 취소"
                                        ref={(el) => { edit.ref.current = el; fitSentBox(el); applyCaretSide(el); }}
                                        onInput={(ev) => fitSentBox(ev.currentTarget)}
                                        onBlur={() => _E.commit()}
                                        onClick={(ev) => ev.stopPropagation()}
                                        onKeyDown={(ev) => _E.lineKey(ev, { si, sents, s, l })} />
                                    ) : (
                                      <div className="clip-cap"><LineRuns text={s.text || ''} spans={s.spans} range={l.range} base={capBase} boldOnly /></div>
                                    )}
                                    <button className="clip-fmt" title="이 클립 서식(⚙ 고급)" onClick={(ev) => { ev.stopPropagation(); if (edit.fmtClip) _E.fmtClip(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info); }}>가</button>
                                  </div>
                                </div>
                                {vrewLay && (
                                  <div className="clip-side" data-testid="clip-side" onClick={(ev) => ev.stopPropagation()} onMouseDown={(ev) => ev.stopPropagation()}>
                                    {(() => {
                                      // 🖼 ① 칸처럼 겹쳐 그린다 — 영상은 이 클립이 보일 때의 장면(정지 그림 · v0.5.59)
                                      const lays = layersAtOrd(pr, ord, l.range);
                                      const at = l.start != null ? l.start : sStart[ord];
                                      return (
                                        <div className={'cthumb' + (lays.length ? '' : ' empty')} title={lays.length ? '이 클립에 보이는 그림 — 누르면 이 클립으로' : '그림 없음'} data-testid="cthumb" onClick={(ev) => { ev.stopPropagation(); if (onCursor) _S.onCursor(pr.shortsNum, _S.nAt(ev.currentTarget) || l.n); }}>
                                          {lays.length ? <ClipThumb layers={lays} tAt={(so) => Math.max(0, at - (sStart[so] || 0))} /> : <span className="cthumb-none">그림 없음</span>}
                                        </div>
                                      );
                                    })()}
                                    {tm && <span className="clip-time" data-start={l.start != null ? l.start.toFixed(3) : ''} title="이 줄의 시작 시각 + 길이(문장 음성 길이를 글자수 비례로 나눈 값 · ⏸ 막간 쉼 포함 — .vrew 와 같다)">{tm}</span>}
                                  </div>
                                )}
                                {/* ✂ 클립 사이 호버 막대(v0.7.72 · 브루 — 클립 사이에 마우스를 가져가면 「＋ 클립 추가」 와 화살표 단추 · 화살표에 마우스를 올리면 「그룹 나누기」 로 펼쳐진다) */}
                                {onSplitAt && !lineEd && (
                                  <div className="clip-gap" data-testid="clip-gap" onClick={(ev) => ev.stopPropagation()}>
                                    <div className="cg-bar" onClick={(ev) => ev.stopPropagation()} onMouseDown={(ev) => ev.stopPropagation()}>
                                      <button type="button" className="cg-add" data-testid="clip-add" title={`이 클립(${l.n}) 바로 뒤에 클립 추가`}
                                        onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); _S.onClipAdd(pr.shortsNum, { n: l.n, groupNum: c.num, sentIdx: si }, { x: r.left, y: r.bottom + 6 }); }}>＋ 클립 추가</button>
                                      {!(si === sents.length - 1 && li === lines.length - 1) && (
                                        <button type="button" className="cg-split" data-testid="clip-split" title={`이 클립(${l.n}) 바로 뒤에서 그룹 G${c.num} 를 둘로 나눕니다 — 아래 클립부터 새 그룹(이름은 빈칸 · 문장 한가운데면 문장도 줄에서 나뉩니다) · 그림·영상은 앞 그룹 것을 뒤까지 이어 씁니다 · Ctrl+Z 되돌리기`}
                                          onClick={() => _S.onSplitAt(pr.shortsNum, { n: l.n, groupNum: c.num, sentIdx: si })}><span className="cg-ic">↕</span><span className="cg-tx">그룹 나누기</span></button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                              {/* ＋ 클립 추가 — 그 자리에 펼친 점선 패널(카드 넷) 또는 AI 목소리 입력 줄(Vrew · v1.0.63) */}
                              {clipAdd && clipAdd.sn === pr.shortsNum && clipAdd.n === l.n ? <ClipAddInline stage={clipAdd.stage} spk={s.speaker || '내레이션'} nextN={l.n + 1} /> : null}
                              {vrewLay && li === lines.length - 1 && s.pa > 0 && (() => {
                                const full = Math.floor(s.pa + 1e-9), rest = Math.round((s.pa - full) * 10) / 10;
                                const chips = Array.from({ length: Math.min(full, 30) }, (_, k) => '1초').concat(rest > 0 ? [rest + '초'] : []);
                                return (
                                  <div className="clip-padrow" data-testid="clip-pad-row" title="빈 클립 — 이 클립 뒤의 무음(그림은 이어집니다). 눌러서 길이를 바꾸거나 지웁니다"
                                    onClick={(ev) => { ev.stopPropagation(); window.dispatchEvent(new CustomEvent('pm-open-pad', { detail: { sn: pr.shortsNum, groupNum: c.num, sentIdx: si } })); }}>
                                    <span className="cp-ic" aria-hidden="true" /><b>빈 클립</b>
                                    <span className="cp-chips">{chips.map((t, k) => <span key={k} className="cp-chip">🕒[‥ {t}]</span>)}</span>
                                    <span className="cp-time">+{Math.round(s.pa * 10) / 10}초</span>
                                  </div>
                                );
                              })()}
                            </React.Fragment>
                            );
                          }
                          return (
                            <div className={'sent' + (picked ? ' picked' : '') + (cursor && cursor.shortsNum === pr.shortsNum && cursor.n === l.n ? ' cur' : '')} key={l.n} data-ln={l.n}>
                              <span className="lineno cf-lineno" title="이 자막 줄 서식 고르기 — Shift 범위 · Ctrl 더하기"
                                onMouseDown={(ev) => { if (ev.shiftKey || ev.ctrlKey || ev.metaKey) ev.preventDefault(); }}   // Shift+클릭이 브라우저 글자 선택을 만들지 않게
                                onClick={(ev) => { ev.stopPropagation(); if (onPickCapLine) _S.onPickCapLine(pr.shortsNum, _S.infoAt(pr.shortsNum, ev.currentTarget) || info, ev, _S.projLinesOf(pr.shortsNum)); }}>{String(l.n).padStart(2, '0')} |</span>
                              {insMarks}
                              {li === 0 && s.speaker ? <span className="sspk" title={`화자 「${s.speaker}」 — ⚙ 채널편집 → 🎙 음성 → 화자별 목소리 로 읽습니다(자막에는 안 나옵니다)`}>{s.speaker}</span> : null}
                              <LineRuns text={s.text || ''} spans={s.spans} range={l.range} base={capBase} />
                              {ai && <span className="cf-animbadge" title={`효과: ${ai.label} (${lp.anim.duration / 1000}초)`}>✨</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    </React.Fragment>
                  );
                });
                return (
                  <div className={'cut' + (c.isIntro ? ' intro' : '') + (isLf ? ' lf' : '') + (vrewLay ? ' vrewlay' : '') + (vrewLay && folded.has(pr.shortsNum + ':' + c.num) ? ' folded' : '')} key={c.num} data-sn={pr.shortsNum} data-g={c.num}>
                    {vrewLay ? <div className="vgutter" /> : thumbEl}
                    <div>
                      {vrewLay && (() => {
                        // 🎬 그룹 머리줄 = Vrew 의 「씬」 머리줄(v0.5.59 · 로이) — ⌄ 접기 · G번호 · 제목 · 그룹 단추 · 시작 시각 + 길이
                        const fk = pr.shortsNum + ':' + c.num, fo = folded.has(fk);
                        const t0 = sStart[gs] || 0, dur = (c.groupDurationSec || 0) + (c.groupPauseSec || 0);
                        const head = fmtClipTime(t0, 1).replace(/ \+ .*$/, '');
                        return (
                          <div className={'scene-h' + (c.isIntro ? ' intro' : '')} data-testid="scene-h">
                            <button className="sc-fold" data-testid="scene-fold" title={fo ? '이 그룹 펼치기' : '이 그룹 접기'} onClick={() => toggleFold(fk)}>{fo ? '▸' : '▾'}</button>
                            <span className="sc-num">G{c.num}</span>
                            <span className={'sc-title' + (c.phase ? '' : ' empty') + (onRename ? ' editable' : '')} data-testid="sc-title" title={onRename ? `${c.phase ? c.phase + ' — ' : ''}눌러서 그룹 이름 바꾸기(유튜브 챕터 이름의 바탕)` : (c.phase || '')}
                              onClick={onRename ? () => _S.onRename(pr.shortsNum, c.num) : undefined}>{c.phase || (onRename ? '그룹 이름 입력' : '')}</span>
                            <span className="sc-btns">
                              {/* ✂ 분할은 늘 보인다(v0.5.90 로이 — 「어느 때는 나오고 어느 때는 안 나온다」 · 예전엔 10초 넘는 그룹만) · 문장 1개면 흐리게 */}
                              <button className="gprev split" disabled={!(c.sentences && c.sentences.length >= 2)} title={((c.sentences && c.sentences.length >= 2) ? `2개 그룹으로 분할${c.groupDurationSec ? ' (' + c.groupDurationSec.toFixed(1) + '초)' : ''} — 그림·영상·음성은 그대로 이어 씁니다` : '문장이 1개라 나눌 수 없습니다(대본에서 문장을 더 나누거나 Ctrl+Enter)')} onClick={() => _S.onSplit(pr.shortsNum, c.num)}>✂</button>
                              {c.num > 1 && onMerge && <button className="gprev" title={`앞 그룹(G${c.num - 1})과 합치기 — G${c.num - 1} 그림을 이 그룹 끝까지 이어 씁니다(이 그룹의 그림은 쓰지 않습니다 · 음성은 그대로)`} onClick={() => _S.onMerge(pr.shortsNum, c.num)}>⤒</button>}
                              <button className="gprev" title="첨부 이미지 재생성" onClick={() => _S.onRegen(pr.shortsNum, c.num)}>🔄</button>
                              <button className="gprev" data-testid="play-group" title="이 그룹 미리듣기" onClick={() => _S.onPlayGroup(pr.shortsNum, c.num)}>{playing && playing.key === 'group:' + pr.shortsNum + ':' + c.num ? '■' : '▶'}</button>
                              <button className="gprev" data-testid="play-from" title="여기부터 재생" onClick={() => _S.onPlayFrom(pr.shortsNum, c.num)}>{playing && playing.key === 'from:' + pr.shortsNum + ':' + c.num ? '■' : '⏭'}</button>
                              <button className="gprev" title="이 그룹만 TTS 변환 — 채널 목소리·시드 그대로(같은 소리). 다른 톤으로 새로 뽑기 = Shift+클릭 또는 그룹 메뉴의 🎲" onClick={(e) => _S.onGroupTts(pr.shortsNum, c.num, e.shiftKey)}>🎤</button>
                              <button className="gprev" title="이 그룹만 비디오 변환" onClick={() => _S.onGroupVid(pr.shortsNum, c.num)}>🎬</button>
                              <button className="gprev" title="이 그룹 프롬프트 보기·수정" onClick={() => _S.onShowPrompt(pr.shortsNum, c, `${pr.title} · G${c.num}`)}>📝</button>
                            </span>
                            <span className="grow" />
                            {dur > 0 && <span className={'sc-time' + (dur > 10 ? ' over' : '')} title="그룹 시작 시각 + 길이">{head} + {dur < 10 ? dur.toFixed(1) : Math.round(dur)}초</span>}
                          </div>
                        );
                      })()}
                      {!vrewLay && <div className={'narr' + (c.isIntro ? ' intro' : '')}>
                        <div className="narr-top">
                          <span className="num">G{c.num}</span>
                          <div className="narr-btns">
                            {c.groupDurationSec ? <span className={'dur' + (c.groupDurationSec > 10 ? ' over' : '')}>▶ {c.groupDurationSec.toFixed(1)}s</span> : null}
                            <button className="gprev split" disabled={!(c.sentences && c.sentences.length >= 2)} title={((c.sentences && c.sentences.length >= 2) ? `2개 그룹으로 분할${c.groupDurationSec ? ' (' + c.groupDurationSec.toFixed(1) + '초)' : ''} — 그림·영상·음성은 그대로 이어 씁니다` : '문장이 1개라 나눌 수 없습니다(대본에서 문장을 더 나누거나 Ctrl+Enter)')} onClick={() => _S.onSplit(pr.shortsNum, c.num)}>✂ 분할</button>
                            {c.num > 1 && onMerge && <button className="gprev" title={`앞 그룹(G${c.num - 1})과 합치기 — G${c.num - 1} 그림을 이 그룹 끝까지 이어 씁니다(이 그룹의 그림은 쓰지 않습니다 · 음성은 그대로). 대본에 영구히 두려면 H3 아래에 「> 🖼️ 이미지: 이어서」`} onClick={() => _S.onMerge(pr.shortsNum, c.num)}>⤒</button>}
                            <button className="gprev" title="첨부 이미지 재생성" onClick={() => _S.onRegen(pr.shortsNum, c.num)}>🔄</button>
                            <button className="gprev" data-testid="play-group" title="이 그룹 미리듣기" onClick={() => _S.onPlayGroup(pr.shortsNum, c.num)}>{playing && playing.key === 'group:' + pr.shortsNum + ':' + c.num ? '■' : '▶'}</button>
                            <button className="gprev" data-testid="play-from" title="여기부터 재생" onClick={() => _S.onPlayFrom(pr.shortsNum, c.num)}>{playing && playing.key === 'from:' + pr.shortsNum + ':' + c.num ? '■' : '⏭'}</button>
                            <button className="gprev" title="이 그룹만 TTS 변환 — 채널 목소리·시드 그대로(같은 소리). 다른 톤으로 새로 뽑기 = Shift+클릭 또는 그룹 메뉴의 🎲(그 그룹만 톤이 달라집니다)" onClick={(e) => _S.onGroupTts(pr.shortsNum, c.num, e.shiftKey)}>🎤</button>
                            <button className="gprev" title="이 그룹만 비디오 변환" onClick={() => _S.onGroupVid(pr.shortsNum, c.num)}>🎬</button>
                            <button className="gprev" title="이 그룹 프롬프트 보기·수정" onClick={() => _S.onShowPrompt(pr.shortsNum, c, `${pr.title} · G${c.num}`)}>📝</button>
                          </div>
                        </div>
                        <div className="narr-text"><span className={'badge ' + ph[0]}>{ph[1]}</span></div>
                      </div>}
                      <div className={'sents' + (onRange && sents.length ? ' vr' : '') + (vrDrag && vrDrag.shortsNum === pr.shortsNum && vrDrag.groupNum === c.num ? ' vr-own' : '')}>
                        {vrewLay && (
                          <div className="gicon" data-testid="gicon" onMouseEnter={() => railHover(pr.shortsNum, c.num)} onMouseLeave={() => railHover(pr.shortsNum, null)} title={`G${c.num} · ${c.phase || ''}${c.groupDurationSec ? ' · ' + c.groupDurationSec.toFixed(1) + '초' : ''} — 누르면 그림 메뉴(미리듣기 · TTS · 프롬프트 · 합치기 …)`}>{thumbEl}</div>
                        )}
                        {onRange && sents.length && !vrewLay ? <>
                          <span className="vr-h top" title={`그림 시작 — 끌어서 이 그림(G${c.num})이 어느 문장부터 보일지 정합니다`}
                            onMouseDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); const _or = _S.ordRangeOf(ev.currentTarget) || { gs, ge }; setVrDrag({ shortsNum: pr.shortsNum, groupNum: c.num, edge: 'start', gs: c.span ? c.span.from : _or.gs, ge: c.span ? c.span.to : _or.ge, ord: c.span ? c.span.from : _or.gs }); }} />
                          <span className="vr-h bot" title={`그림 끝 — 끌어서 이 그림(G${c.num})을 어느 문장까지 쓸지 정합니다(다른 그룹 문장 위로 끌면 그 문장까지 이 그림이 덮습니다)`}
                            onMouseDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); const _or = _S.ordRangeOf(ev.currentTarget) || { gs, ge }; setVrDrag({ shortsNum: pr.shortsNum, groupNum: c.num, edge: 'end', gs: c.span ? c.span.from : _or.gs, ge: c.span ? c.span.to : _or.ge, ord: c.span ? c.span.to : _or.ge }); }} />
                        </> : null}
                        {c.span && <div className="vr-span" data-testid="vr-span" title="이 그림은 자기 그룹 밖까지 아래층으로 이어집니다 — 그 사이 그룹의 그림은 그 위에 보입니다">🖼 그림 범위 문장 {c.span.from}~{c.span.to} (아래층으로 이어 깔림)</div>}
                        {lineEls}
                      </div>
                    </div>
                  </div>
                );
                }} />;
              })}
              {vrewLay && onRange ? <RailLayer pr={pr} drag={vrDrag && vrDrag.shortsNum === pr.shortsNum ? vrDrag : null} pending={vrPending && vrPending.shortsNum === pr.shortsNum ? vrPending : null} onGrab={(c, edge, r) => grabRail(pr.shortsNum, c, edge, r)} /> : null}
              {vrewLay && onInsMark && (pr.overlays || []).length ? <LaneLayer pr={pr} lines={(linesMap && linesMap.get(pr.shortsNum) || {}).list || []} onInsMark={onInsMark} onInsRange={onInsRange} /> : null}
            </div>
          </div>
        );
      })}
      {vrMenu && <VrMenu m={vrMenu} close={() => setVrMenu(null)} setSub={(v) => setVrMenu((cur) => (cur ? { ...cur, sub: v } : cur))}
        onPreview={onPreview} onAttach={onAttach} onClear={onClear} onRegen={onRegen} onEditImg={onEditImg} onUpscale={onUpscale} onGroupVid={onGroupVid} onRange={onRange} onLook={onLook} onAiRange={onAiRange} onOverlay={onOverlay} chanVsound={chanVsound} onVtrim={onVtrim && onLook ? (sn0, c0, m0) => onVtrim(sn0, c0, vtrimTarget(m0)) : null}
        grp={vrewLay ?{ onPlayGroup, onPlayFrom, onGroupTts, onShowPrompt, onMerge, onSplit, playing } : null} />}
      {vrDrag && <div className="vr-tip">🖼 G{vrDrag.groupNum} 그림 → 문장 {vrRangeOf(vrDrag).from}~{vrRangeOf(vrDrag).to} · 놓으면 적용 · Esc 취소</div>}
    </div>
  );
}

// 🧭 끌기 — **마우스 높이로** 문장(클립)을 고른다(v0.5.60). 🔴 예전엔 마우스 밑의 요소(elementFromPoint)로 찾아서,
//   손잡이를 곧장 아래로 끌면 마우스가 왼쪽 막대 칸에 머물러 클립을 못 찾았다 → 늘리기가 「반응 없음」(로이 2026-09-25).
//   끝 손잡이는 마우스가 그 클립 윗변을 넘으면 · 시작 손잡이는 아랫변 위면 그 클립. 접힌 그룹(높이 0)은 건너뛴다.
function ordAtY(sn, clientY, edge) {
  const bl = [...document.querySelectorAll('.sblk[data-sn="' + sn + '"][data-ord]')];
  let best = null;
  if (edge === 's') {
    for (const b of bl) { const r = b.getBoundingClientRect(); if (!r.height) continue; if (clientY <= r.bottom) return Number(b.dataset.ord); best = Number(b.dataset.ord); }
  } else {
    for (const b of bl) { const r = b.getBoundingClientRect(); if (!r.height) continue; if (clientY >= r.top || best == null) best = Number(b.dataset.ord); else break; }
  }
  return best;
}
// ➕ 마우스 높이 → 클립 번호(② 칸 줄 · data-ln) — ordAtY 와 같은 규칙(끝점 = 그 줄 윗변을 넘으면 · 시작점 = 아랫변 위면)
function clipAtY(sn, clientY, edge) {
  const bl = [...document.querySelectorAll('.sblk[data-sn="' + sn + '"] .sent.clip[data-ln]')];
  let best = null;
  if (edge === 's') {
    for (const b of bl) { const r = b.getBoundingClientRect(); if (!r.height) continue; if (clientY <= r.bottom) return Number(b.dataset.ln); best = Number(b.dataset.ln); }
  } else {
    for (const b of bl) { const r = b.getBoundingClientRect(); if (!r.height) continue; if (clientY >= r.top || best == null) best = Number(b.dataset.ln); else break; }
  }
  return best;
}
// 끌기 중 마우스가 목록 위·아래 끝에 가면 저절로 스크롤(긴 편에서도 끝까지 늘릴 수 있게)
function dragAutoScroll(getY) {
  let on = true;
  const pane = document.querySelector('main.pane2') || document.scrollingElement;
  const tick = () => {
    if (!on) return;
    const y = getY();
    if (y != null && pane) {
      const r = pane === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : pane.getBoundingClientRect();
      const d = y < r.top + 50 ? -(r.top + 50 - y) : (y > r.bottom - 50 ? y - (r.bottom - 50) : 0);
      if (d) pane.scrollTop += Math.max(-30, Math.min(30, d / 2));
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => { on = false; };
}
// 🖼 그룹 그림 쌓는 순위 — core/visual-span stackRanks 와 **같은 함수**(늘려 끌어온 그림이 그 그룹 그림을 덮는다 · v0.5.62)
function cutRanks(pr) {
  let o = 0;
  const ranges = ((pr && pr.cuts) || []).map((c) => {
    const a = o + 1, b = o + (c.sentences || []).length; o = b;
    if (!(c.imagePath || c.videoPath) || b < a) return null;
    return { own: { a, b }, eff: c.span ? { a: c.span.from, b: c.span.to } : { a, b } };
  });
  return VSpan.stackRanks(ranges);
}
// 🖼 편 문장 번호 ord 에 보이는 그림들(아래 → 위) — ① 칸 visLayersAt 과 같은 규칙(앞 그룹 이어 깔기 < 뒤 그룹 < ➕ 삽입).
//   startOrd = 그 그림이 처음 보이는 문장(영상이면 거기서부터 흐른 시간으로 장면을 고른다 · v0.5.59)
function layersAtOrd(pr, ord, rg) {
  const out = [];
  let o = 0;
  const rk = cutRanks(pr);
  for (const [ci, c] of ((pr && pr.cuts) || []).entries()) {
    const a = o + 1, b = o + (c.sentences || []).length; o = b;
    if (!(c.imagePath || c.videoPath)) continue;
    const r = c.span || { from: a, to: b };
    if (ord >= r.from && ord <= r.to) {
      const lk = c.look || null;
      out.push({ rank: rk[ci], key: 'g' + c.num, vtrim: c.videoPath && lk && lk.vtrim ? lk.vtrim : null, video: !!c.videoPath, file: c.videoPath || c.imagePath, version: c.videoPath ? c.videoVersion : c.imageVersion, box: lk && lk.box ? lk.box : null, flipH: !!(lk && lk.flipH), flipV: !!(lk && lk.flipV), startOrd: r.from });
    }
  }
  out.sort((x, y) => x.rank - y.rank);
  for (const v of ((pr && pr.overlays) || [])) {
    if (v.kind === 'audio' || !ovIn(v, ord, rg)) continue;
    out.push({ key: 'o' + v.id, video: v.kind === 'video', file: v.file, version: v.version, box: v.box || null, fit: 'contain', startOrd: v.from, flipH: !!v.flipH, flipV: !!v.flipV });
  }
  return out;
}
// 🖼 영상 한 장면(정지 그림) — 클립마다 <video> 를 두면 영상 플레이어 수 한도(약 75개)를 넘어 검은 화면이 된다.
//   main 이 ffmpeg 로 뽑아 캐시해 둔 jpg 를 보여 준다. 화면에 보일 때만 요청한다.
const _frameCache = new Map();
function FrameImg({ file, version, t, fit }) {
  const key = file + '|' + (version || '') + '|' + (Math.round(Math.max(0, t || 0) * 2) / 2);
  const [src, setSrc] = useState(() => _frameCache.get(key) || null);
  const ref = useRef(null);
  useEffect(() => {
    if (_frameCache.has(key)) { setSrc(_frameCache.get(key)); return undefined; }
    setSrc(null);
    let dead = false;
    const go = () => { api.videoFrame({ file, t }).then((p) => { if (p) _frameCache.set(key, media(p)); if (!dead) setSrc(p ? media(p) : ''); }).catch(() => {}); };
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { go(); return () => { dead = true; }; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '300px' });
    io.observe(el);
    return () => { dead = true; io.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return src ? <img ref={ref} src={src} alt="" data-testid="frame-img" style={fit ? { objectFit: fit } : undefined} /> : <span ref={ref} className="frame-wait" data-testid="frame-wait" />;
}
// 🖼 클립 오른쪽 작은 그림 — ① 칸처럼 그림들을 겹쳐 그린다(삽입 그림·영상은 제 자리 · 크기로). tAt(startOrd) = 그 그림이 흐른 시간
// ＋ 클립 추가 패널(Vrew · v1.0.63) — 클립 사이 「＋ 클립 추가」를 누르면 그 자리에 펼쳐지는 점선 칸. 누른 것은 창 이벤트 'pm-clip-add' 로 App 에 간다.
const CA_ICON = {
  voice: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="8" cy="8" r="3.4" fill="currentColor" /><path d="M2 19c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6z" fill="currentColor" /><path d="M16.5 7.5a4 4 0 0 1 0 5M19 5.2a7.3 7.3 0 0 1 0 9.6" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>,
  empty: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2.5" fill="currentColor" /></svg>,
  image: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2" fill="currentColor" /><path d="M5.5 17l4.5-5.5 3.2 3.8 2.3-2.6 3 4.3z" fill="var(--card)" /><circle cx="16" cy="8.6" r="1.6" fill="var(--card)" /></svg>,
  video: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5" fill="currentColor" /><path d="M10 8.5v7l6-3.5z" fill="var(--card)" /></svg>,
};
function ClipAddInline({ stage, spk, nextN }) {
  const fire = (act, extra) => window.dispatchEvent(new CustomEvent('pm-clip-add', { detail: { act, ...(extra || {}) } }));
  const stop = (ev) => ev.stopPropagation();
  if (stage === 'voice') return <ClipVoiceAdd spk={spk} n={nextN} fire={fire} />;
  return (
    <div className="clip-add-panel" data-testid="clip-add-pop" onClick={stop} onMouseDown={stop} onDoubleClick={stop}>
      <button type="button" data-testid="clip-add-voice" title="그 자리에 새 클립 — 글을 쓰면 AI 목소리가 읽습니다" onClick={() => fire('voice')}>{CA_ICON.voice}<span>AI 목소리 클립</span></button>
      <button type="button" data-testid="clip-add-empty" title="그 문장 음성 뒤에 5초 빈 클립(무음 · 그림은 이어집니다) — 눌러서 길이를 바꿉니다" onClick={() => fire('empty')}>{CA_ICON.empty}<span>빈 클립</span></button>
      <button type="button" data-testid="clip-add-image" title="내 이미지·무료 이미지·PC 파일에서 골라 그 그림을 넣은 새 클립" onClick={() => fire('image')}>{CA_ICON.image}<span>이미지 클립</span></button>
      <button type="button" data-testid="clip-add-video" title="내 비디오·무료 비디오·PC 파일에서 골라 그 영상을 넣은 새 클립" onClick={() => fire('video')}>{CA_ICON.video}<span>비디오 클립</span></button>
    </div>
  );
}
// 🗣 AI 목소리 클립 입력 줄 — 「텍스트를 입력하시면 AI 목소리가 읽어드립니다」 · 🎧 미리 듣기(임시 합성) · 확인 ↵(그 자리에 넣고 음성을 만든다) · ✕
function ClipVoiceAdd({ spk, n, fire }) {
  const [t, setT] = useState('');
  const [pv, setPv] = useState('');   // '' | 'busy' | 'play'
  const audRef = useRef(null), inRef = useRef(null), genRef = useRef(0);
  useEffect(() => {
    const tm = setTimeout(() => { try { inRef.current.focus(); inRef.current.scrollIntoView({ block: 'center' }); } catch (_) {} }, 40);
    return () => { clearTimeout(tm); genRef.current++; try { if (audRef.current) audRef.current.pause(); } catch (_) {} };
  }, []);
  const v = t.trim();
  const ok = () => { if (v) fire('voice-ok', { text: v }); };
  const preview = () => {
    if (pv === 'play') { try { audRef.current.pause(); } catch (_) {} setPv(''); return; }
    if (!v || pv === 'busy') return;
    const my = ++genRef.current; setPv('busy');
    fire('voice-pv', { text: v, done: (r) => {
      if (my !== genRef.current) return;
      if (!r || !r.url) { setPv(''); return; }
      const a = new Audio(r.url); audRef.current = a; a.onended = () => setPv('');
      a.play().then(() => setPv('play')).catch(() => setPv(''));
    } });
  };
  const stop = (ev) => ev.stopPropagation();
  return (
    <div className="clip-voice-add" data-testid="clip-voice-add" onClick={stop} onMouseDown={stop} onDoubleClick={stop}>
      <div className="cva-no">{n}</div>
      <div className="cva-body">
        <div className="cva-r1">
          <span className="clip-spk narr">🗣 {spk}</span>
          <input ref={inRef} data-testid="clip-voice-text" value={t} placeholder="텍스트를 입력하시면 AI 목소리가 읽어드립니다"
            onChange={(e) => setT(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); ok(); } else if (e.key === 'Escape') { e.preventDefault(); fire('close'); } }} />
          <button type="button" className="cva-x" data-testid="clip-voice-x" title="닫기(Esc)" onClick={() => fire('close')}>✕</button>
        </div>
        <div className="cva-r2">
          <button type="button" className="cva-pv" data-testid="clip-voice-pv" disabled={!v || pv === 'busy'} title="넣기 전에 이 글을 그 목소리로 들어 봅니다" onClick={preview}>🎧 {pv === 'busy' ? '만드는 중…' : pv === 'play' ? '멈춤' : '미리 듣기'}</button>
          <button type="button" className="cva-ok" data-testid="clip-voice-ok" disabled={!v} onClick={ok}>확인 ↵</button>
        </div>
      </div>
    </div>
  );
}
function ClipThumb({ layers, tAt }) {
  return (
    <>
      {layers.slice(-3).map((L) => {
        const st = L.box ? { left: L.box.x * 100 + '%', top: L.box.y * 100 + '%', width: L.box.w * 100 + '%', height: L.box.h * 100 + '%' } : null;
        const flip = (L.flipH || L.flipV) ? { transform: `scale(${L.flipH ? -1 : 1},${L.flipV ? -1 : 1})` } : null;
        const fit = L.box ? 'fill' : (L.fit || null);
        return (
          <span key={L.key} className={'cl-layer' + (L.box ? ' bx' : '')} style={{ ...(st || {}), ...(flip || {}) }}>
            {L.video ? <FrameImg file={L.file} version={L.version} t={L.vtrim ? VLook.vtrimAt(L.vtrim, L.vtrim.d, tAt(L.startOrd)) : tAt(L.startOrd)} fit={fit} /> : <img src={media(L.file, L.version)} alt="" style={fit ? { objectFit: fit } : undefined} />}
          </span>
        );
      })}
    </>
  );
}
// ➕ 삽입 범위 막대(Vrew 왼쪽 칸) — 시작 클립 윗변부터 끝 클립 아랫변까지 **한 줄로 이어진** 선(그룹 머리줄·틈을 건너도 끊기지 않는다).
//   위치는 화면에서 잰다(클립 높이·접힌 그룹이 달라도 맞다). 양 끝의 손잡이 = 시작점·끝점 — 끌면 범위를 바꾼다(Vrew).
function LaneLayer({ pr, lines, onInsMark, onInsRange }) {
  // ➕ 막대의 범위 단위 = 클립(② 칸 번호 · v0.5.65) — from/to 는 여기서 클립 번호다(DTO 는 문장+글자)
  const rangeOfO = (o) => { const cc = ovClips(lines, o); return { from: cc.f, to: cc.t, total: cc.total }; };
  const ref = useRef(null);
  const [geo, setGeo] = useState([]);
  const [drag, setDrag] = useState(null);   // { id, edge:'s'|'e', from, to }
  const dragRef = useRef(null); dragRef.current = drag;
  // 놓은 뒤 main 이 새 범위를 돌려줄 때까지 **새 범위로** 그려 둔다(예전엔 옛 범위로 튀었다가 한참 뒤 바뀌었다)
  const [pending, setPending] = useState(null);   // { id, from, to, at }
  const pendRef = useRef(null); pendRef.current = pending;
  useEffect(() => {
    if (!pending) return undefined;
    const o = (pr.overlays || []).find((x) => x.id === pending.id);
    const cr = o ? rangeOfO(o) : null;
    if (!o || (cr.from === pending.from && cr.to === pending.to)) { setPending(null); return undefined; }
    const t = setTimeout(() => setPending(null), 4000);
    return () => clearTimeout(t);
  }, [pending, pr]);
  const measure = () => {
    const layer = ref.current; if (!layer) return;
    const grid = layer.parentElement; if (!grid) return;
    const G = grid.getBoundingClientRect();
    const sn = pr.shortsNum;
    const rectOf = (n, end) => {
      // 클립 번호 n 의 줄 — 보이면 그 줄, 접힌 그룹이면 그 그룹 머리줄
      const ln = grid.querySelector(`.sblk[data-sn="${sn}"] .sent.clip[data-ln="${n}"]`);
      if (ln && ln.offsetParent) return ln.getBoundingClientRect();
      const L = (lines || []).find((x) => x.n === n); if (!L) return null;
      const b = grid.querySelector(`.sblk[data-sn="${sn}"][data-ord="${L.ord}"]`);
      if (!b) return null;
      if (b.offsetParent) {
        const cl = b.querySelectorAll('.sent.clip');
        const t = cl.length ? cl[end ? cl.length - 1 : 0] : b;
        return t.getBoundingClientRect();
      }
      // 접힌 그룹 — 그 그룹 머리줄
      const cut = b.closest('.cut'); const h = cut && cut.querySelector('.scene-h');
      return (h || cut || b).getBoundingClientRect();
    };
    const any = grid.querySelector(`.sblk[data-sn="${sn}"] .sent.clip`);
    const x0 = any ? any.getBoundingClientRect().left - G.left : 120;
    const pane = grid.closest('main') || null;
    const h2 = grid.closest('.card') && grid.closest('.card').querySelector('h2');   // 편 제목 줄은 위에 붙어 있다(sticky) — 그 아래부터가 보이는 곳
    const vis = pane ? Math.round(Math.max(pane.getBoundingClientRect().top, h2 ? h2.getBoundingClientRect().bottom : -1e9) - G.top) : -1e9;   // 지금 보이는 맨 위(층 좌표)
    const out = [];
    (pr.overlays || []).forEach((o, oi) => {
      if (o.broken) return;
      const d = dragRef.current && dragRef.current.id === o.id ? dragRef.current : (pendRef.current && pendRef.current.id === o.id ? pendRef.current : null);
      const cr = rangeOfO(o); if (cr.from == null) return;
      const f = d ? Math.min(d.from, d.to) : cr.from, t = d ? Math.max(d.from, d.to) : cr.to;
      const a = rectOf(f, false), b = rectOf(t, true);
      if (!a || !b) return;
      const top = Math.round(a.top - G.top), bot = Math.round(b.bottom - G.top);
      out.push({ id: o.id, oi, top, bot, left: Math.round(x0 - 58 - 28 * (oi + 1)), mark: Math.max(8, Math.min(bot - top - 36, vis + 10 - top)) });
    });
    setGeo((prev) => (JSON.stringify(prev) === JSON.stringify(out) ? prev : out));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const layer = ref.current; const grid = layer && layer.parentElement;
    if (!grid || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(grid);
    // 📜 스크롤하면 표시가 따라온다(한 프레임에 한 번)
    const pane = grid.closest('main'); let q = 0;
    const onScroll = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; measure(); }); };
    if (pane) pane.addEventListener('scroll', onScroll, { passive: true });
    return () => { ro.disconnect(); if (pane) pane.removeEventListener('scroll', onScroll); if (q) cancelAnimationFrame(q); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 끝점 끌기 — 놓은 자리의 문장까지
  useEffect(() => {
    if (!drag) return undefined;
    let lastY = null;
    const pick = () => {
      const d = dragRef.current; if (!d || lastY == null) return;
      const o = clipAtY(pr.shortsNum, lastY, d.edge); if (o == null) return;
      // 시작점이 끝점을 넘거나 끝점이 시작점보다 앞으로 가지 않게(범위는 최소 한 클립)
      const nd = d.edge === 's' ? { ...d, from: Math.min(o, d.to) } : { ...d, to: Math.max(o, d.from) };
      if (nd.from !== d.from || nd.to !== d.to) { dragRef.current = nd; setDrag(nd); }
    };
    const move = (ev) => { lastY = ev.clientY; pick(); };
    const stopScroll = dragAutoScroll(() => lastY);
    const onScroll = () => pick();
    const pane = document.querySelector('main.pane2');
    if (pane) pane.addEventListener('scroll', onScroll);
    const up = () => {
      const d = dragRef.current; setDrag(null);
      const ov = d && (pr.overlays || []).find((x) => x.id === d.id);
      if (d && ov && onInsRange) {
        const f = Math.min(d.from, d.to), t = Math.max(d.from, d.to);
        const cr = rangeOfO(ov);
        if (f !== cr.from || t !== cr.to) { setPending({ id: d.id, from: f, to: t }); onInsRange(pr.shortsNum, d.id, f, t); }
      }
    };
    const esc = (ev) => { if (ev.key === 'Escape') { dragRef.current = null; setDrag(null); } };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); document.addEventListener('keydown', esc);
    document.body.classList.add('vr-dragging');
    return () => { stopScroll(); if (pane) pane.removeEventListener('scroll', onScroll); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.removeEventListener('keydown', esc); document.body.classList.remove('vr-dragging'); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag]);
  return (
    <div className="lane-layer" ref={ref} data-testid="lane-layer">
      {geo.map((g) => {
        const o = (pr.overlays || []).find((x) => x.id === g.id); if (!o) return null;
        const d = drag && drag.id === o.id ? drag : null;
        const dp = d || (pending && pending.id === o.id ? pending : null);
        const cr = rangeOfO(o);
        const f = dp ? Math.min(dp.from, dp.to) : cr.from, t = dp ? Math.max(dp.from, dp.to) : cr.to;
        const label = `${o.kind === 'audio' ? '🎵 오디오' : o.kind === 'video' ? '🎬 영상' : '🖼 그림'} 「${o.name || ''}」 · ${f === 1 && t === cr.total ? '전체' : `클립 ${f}~${t}`}${o.once ? ' · 1회 재생' : ''}`;
        const cap = (edge) => (
          <span className={'lcap ' + edge} data-testid={'lane-cap-' + edge}
            title={(edge === 's' ? `시작점 — 클립 ${f}` : `끝점 — 클립 ${t}`) + ' · 끌어서 범위 바꾸기'}
            onMouseDown={(ev) => { ev.preventDefault(); ev.stopPropagation(); setDrag({ id: o.id, edge, from: cr.from, to: cr.to }); }} />
        );
        return (
          <div key={o.id} className={'lanev ' + o.kind + (d ? ' drag' : '')} data-testid="ins-lane" data-id={o.id} data-from={f} data-to={t}
            style={{ left: g.left, top: g.top, height: Math.max(8, g.bot - g.top) }} title={label}>
            <span className="lline" />
            {cap('s')}{cap('e')}
            <button className={'ins-mark ' + o.kind} data-testid="ins-mark" data-kind={o.kind} title={label + ' — 누르면 적용 범위 · 삭제'} style={{ top: g.mark }}
              onMouseDown={(ev) => ev.stopPropagation()}
              onClick={(ev) => { ev.stopPropagation(); onInsMark(pr.shortsNum, o.id, ev.currentTarget); }}>
              {o.kind === 'image' ? <img src={media(o.file, o.version)} alt="" /> : (o.kind === 'video' ? '🎬' : '🎵')}
            </button>
          </div>
        );
      })}
      {drag && (() => { const f = Math.min(drag.from, drag.to), t = Math.max(drag.from, drag.to); return <div className="vr-tip">➕ 삽입 범위 → 클립 {f}~{t} · 놓으면 적용 · Esc 취소</div>; })()}
    </div>
  );
}
// 🖼 그룹 그림 범위 선(Vrew 그림의 파란 선 · v0.5.61) — 시작 클립 윗변 ~ 끝 클립 아랫변을 화면에서 재서 **그룹을 넘어 한 줄로**.
//   자기 그룹 안 = 실선 · 밖(다음 그룹 밑으로 이어 깔린 곳 = 아래층) = 조금 왼쪽의 점선(다음 그룹 선에 가려지지 않게).
//   양 끝 손잡이 = 시작점·끝점 — 끌면 Cards 의 vrDrag 가 범위를 바꾸고, 선은 끄는 동안 · 놓은 직후(pending)에도 따라온다.
function blockRect(grid, sn, ord, end, blkMap) {
  // ⚡ 대본이 길면(수천 클립) 그룹마다 속성 선택자로 찾는 것이 클릭마다 2초씩 걸렸다 — measure 가 한 번 만든 순번 표(blkMap)를 쓴다
  const b = blkMap ? blkMap.get(String(ord)) : grid.querySelector(`.sblk[data-sn="${sn}"][data-ord="${ord}"]`);
  if (!b) return null;
  if (b.offsetParent) {
    const cl = b.querySelectorAll('.sent.clip');
    const t = cl.length ? cl[end ? cl.length - 1 : 0] : b;
    return t.getBoundingClientRect();
  }
  const cut = b.closest('.cut'); const h = cut && cut.querySelector('.scene-h');
  return (h || cut || b).getBoundingClientRect();
}
function RailLayer({ pr, drag, pending, onGrab }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const [pin, setPin] = useState(null);   // 📌 메뉴를 연 그룹 — 다음 클릭까지 보인다
  const onHover = setHover;
  useEffect(() => {
    const h = (e) => { if (e.detail && e.detail.sn === pr.shortsNum) setHover(e.detail.num); };
    const hp = (e) => { if (e.detail) setPin(e.detail.sn === pr.shortsNum ? e.detail.num : null); };
    window.addEventListener('pm-rail-hover', h); window.addEventListener('pm-rail-pin', hp);
    return () => { window.removeEventListener('pm-rail-hover', h); window.removeEventListener('pm-rail-pin', hp); };
  }, [pr.shortsNum]);
  const [geo, setGeo] = useState([]);
  const measure = () => {
    const layer = ref.current; if (!layer) return;
    const grid = layer.parentElement; if (!grid) return;
    const G = grid.getBoundingClientRect(); const sn = pr.shortsNum;
    const blk = new Map(); grid.querySelectorAll(`.sblk[data-sn="${sn}"]`).forEach((e) => blk.set(e.getAttribute('data-ord'), e));
    const sentsOf = new Map(); const cutEl = new Map();
    grid.querySelectorAll(`.cut[data-sn="${sn}"]`).forEach((e) => { sentsOf.set(e.getAttribute('data-g'), e.querySelector('.sents')); cutEl.set(e.getAttribute('data-g'), e); });
    // ⚡ 화면 근처(위아래 1.5화면) 그룹만 잰다(v0.9.28) — 화면 밖 그룹은 CSS content-visibility 로 배치를 건너뛰는데,
    //   그 안의 클립 위치를 재면 브라우저가 그 그룹을 억지로 배치한다(1,800문장 대본에서 큐 전환 2.8초 → 0.9초 · 화면 밖 선은 안 보이므로 그리지 않는다).
    const vh = window.innerHeight || 900, near = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.bottom > -1.5 * vh && r.top < 2.5 * vh; };
    const out = []; let o = 0;
    for (const c of pr.cuts) {
      const n = (c.sentences || []).length; const gs = o + 1, ge = o + n; o = ge;
      if (!n) continue;
      if (!near(cutEl.get(String(c.num)))) continue;
      const d = drag && drag.groupNum === c.num ? vrRangeOf(drag) : (pending && pending.groupNum === c.num ? pending : null);
      const r = d || c.span || { from: gs, to: ge };
      const a = blockRect(grid, sn, r.from, false, blk), b = blockRect(grid, sn, r.to, true, blk);
      const a2 = blockRect(grid, sn, gs, false, blk), b2 = blockRect(grid, sn, ge, true, blk);
      const cut = sentsOf.get(String(c.num));
      if (!a || !b || !a2 || !b2 || !cut) continue;
      out.push({ num: c.num, from: r.from, to: r.to, gs, ge, has: !!(c.imagePath || c.videoPath), live: !!d,
        top: Math.round(a.top - G.top), bot: Math.round(b.bottom - G.top), ownTop: Math.round(a2.top - G.top), ownBot: Math.round(b2.bottom - G.top), x: Math.round(cut.getBoundingClientRect().left - G.left) });
    }
    setGeo((prev) => (sameGeo(prev, out) ? prev : out));   // 1~2px 흔들림은 같은 값(재기↔다시 그리기가 끝없이 도는 React #185 막기 · core/rail-geo)
  };
  const measureRef = useRef(measure); measureRef.current = measure;   // 스크롤·크기 변경은 늘 지금 그린 것(대본·끌기 상태)으로 잰다
  // 한 프레임에 연달아 재는 횟수를 막는다 — 넘으면 다음 프레임에 한 번만(그래도 화면 전체가 지워지는 일은 없다)
  const guardRef = useRef(null); if (!guardRef.current) guardRef.current = frameGuard((f) => requestAnimationFrame(f));
  const deferRef = useRef(0);
  useLayoutEffect(() => {
    if (guardRef.current.allow()) { measure(); return; }
    if (!deferRef.current) deferRef.current = requestAnimationFrame(() => { deferRef.current = 0; guardRef.current.reset(); measureRef.current(); });
  });
  useEffect(() => () => { if (deferRef.current) cancelAnimationFrame(deferRef.current); }, []);
  useEffect(() => {
    const grid = ref.current && ref.current.parentElement;
    if (!grid || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measureRef.current()); ro.observe(grid);
    // 스크롤하면 새로 화면에 들어온 그룹의 선을 잰다(한 프레임에 한 번)
    let raf = 0; const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; measureRef.current(); }); };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { ro.disconnect(); window.removeEventListener('scroll', onScroll, { capture: true }); if (raf) cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="rail-layer" ref={ref} data-testid="rail-layer">
      {geo.map((g, i) => {
        const nx = geo[i + 1];
        if (!nx || nx.ownTop <= g.ownBot) return null;
        return <span key={'j' + g.num} className="rail-join" data-testid="rail-join" style={{ left: g.x + 1, top: g.ownBot, height: nx.ownTop - g.ownBot }} />;
      })}
      {geo.map((g) => {
        const c = pr.cuts.find((x) => x.num === g.num); if (!c) return null;
        const segs = [];
        const iT = Math.max(g.top, g.ownTop), iB = Math.min(g.bot, g.ownBot);
        if (iB > iT) segs.push({ k: 'own', t: iT, b: iB, ext: false });
        if (g.top < g.ownTop) segs.push({ k: 'up', t: g.top, b: Math.min(g.bot, g.ownTop), ext: true });
        if (g.bot > g.ownBot) segs.push({ k: 'dn', t: Math.max(g.top, g.ownBot), b: g.bot, ext: true });
        const topExt = g.top < g.ownTop, botExt = g.bot > g.ownBot;
        const L = g.x - 10;   // 층 안 기준 — 실선 = +12 · 점선 = +5
        const grab = (edge) => (ev) => { ev.preventDefault(); ev.stopPropagation(); onGrab(c, edge, { from: g.from, to: g.to }); };
        const pinned = pin === g.num;
        const hov = hover === g.num || g.live || pinned;
        const tip = `G${c.num} 그림 범위 — 문장 ${g.from}~${g.to}${g.to > g.ge || g.from < g.gs ? ' (자기 그룹 밖은 아래층으로 이어 깔림 — 점선)' : ''}`;
        return (
          <div key={g.num} className={'rail' + (g.live ? ' live' : '') + (hov ? ' hov' : '') + (pinned ? ' pin' : '') + (g.has ? '' : ' noimg')} data-testid="rail" data-g={g.num} data-from={g.from} data-to={g.to}
            style={{ left: L, top: g.top, height: Math.max(8, g.bot - g.top) }} title={tip}
            onMouseEnter={() => onHover && onHover(g.num)} onMouseLeave={() => onHover && onHover(null)}>
            <span className="rhit" />
            {segs.map((sg) => <span key={sg.k} className={'rseg' + (sg.ext ? ' ext' : '')} data-testid={sg.ext ? 'rail-ext' : 'rail-own'} style={{ top: sg.t - g.top, height: Math.max(2, sg.b - sg.t) }} />)}
            <span className={'vr-h top' + (topExt ? ' ext' : '')} data-testid="rail-h-s" title={`그림 시작점 — 문장 ${g.from} · 끌어서 이 그림(G${c.num})이 어느 클립부터 보일지`} onMouseDown={grab('start')} />
            {hov && g.has && !g.live && !pinned && (() => {
              // 🔍 큰 그림(Vrew — 아이콘에 마우스를 올리면) · 영상은 한 장면
              const H = { top: Math.max(0, g.ownTop - g.top) + 44 };
              return <span className="rail-peek" data-testid="rail-peek" style={H}>{c.videoPath ? <FrameImg file={c.videoPath} version={c.videoVersion} t={0.5} fit="contain" /> : <img src={media(c.imagePath, c.imageVersion)} alt="" />}</span>;
            })()}
            <span className={'vr-h bot' + (botExt ? ' ext' : '')} data-testid="rail-h-e" title={`그림 끝점 — 문장 ${g.to} · 끌어서 이 그림(G${c.num})을 어느 클립까지 쓸지(다른 그룹 위로 끌면 그 밑에 이어 깔린다)`} onMouseDown={grab('end')} />
          </div>
        );
      })}
    </div>
  );
}
// 끌기 중 범위 — 시작 손잡이는 끝을, 끝 손잡이는 시작을 고정한다
function vrRangeOf(d) {
  if (d.edge === 'start') return { from: Math.min(d.ord, d.ge), to: d.ge };
  return { from: d.gs, to: Math.max(d.ord, d.gs) };
}

// ➕ 클립(자막 줄) 단위 삽입 범위(v0.5.65) — DTO from/to = 편 문장 번호(1부터) · sc/ec = 첫·끝 문장 안 글자(core/visual-span.clipIn 과 같은 규칙)
//   rg = 이 줄의 문장 안 글자 범위 · 없으면 그 문장의 어느 줄이든 걸리면 참
function ovIn(o, ord, rg) { return !!o && !o.broken && VSpan.clipIn(o.from, o.sc, o.to, o.ec, ord, rg ? rg.from : 0, rg ? rg.to : 1e9); }
// 삽입이 덮는 첫·끝 클립 번호(② 칸 번호) — lines = Workspace.buildProjLines(...).list
function ovClips(lines, o) {
  let f = null, t = null;
  for (const l of (lines || [])) if (ovIn(o, l.ord, l.range)) { if (f == null) f = l.n; t = l.n; }
  return { f, t, total: (lines || []).length };
}
function ovClipTxt(c) { return c.f == null ? '범위 잃음' : (c.f === 1 && c.t === c.total ? '전체' : `클립 ${c.f}~${c.t}`); }
// 클립 번호 → { ord, lf(문장 안 글자), first(문장 첫 줄), last(문장 끝 줄) }
function clipPos(lines, n) {
  const L = lines || []; const i = L.findIndex((x) => x.n === n); if (i < 0) return null;
  const l = L[i];
  return { ord: l.ord, lf: l.range ? l.range.from : 0, first: !(i > 0 && L[i - 1].ord === l.ord), last: !(i + 1 < L.length && L[i + 1].ord === l.ord) };
}
// ➕ 이 클립에서 시작하는 삽입
function insMarksAt(pr, lines, n) {
  const L = (pr && pr.overlays) || []; if (!L.length) return [];
  return L.filter((x) => !x.broken && ovClips(lines, x).f === n);
}
function ovAsLayer(o) {
  // 자리가 없으면 화면 가득(비율이 다르면 맞추기 — vrew-builder 와 같다) · 자르기·꽉 채우기는 원본 크기(dim)로 자리를 계산한다(VLook.ovBox — .vrew·MP4 와 같은 식 · 16:9 기준)
  const d = o.dim, cr = o.crop || null, op = o.opacity != null ? o.opacity : 100;
  const box = (o.box || (d && (cr || o.fill === 'cover'))) ? VLook.ovBox(o, d ? d.w : 0, d ? d.h : 0, 1920, 1080) : null;
  return { num: 'O' + o.id, ovId: o.id, once: !!o.once, ovFrom: o.from, ovVol: o.kind === 'video' ? (o.volume == null ? 100 : o.volume) : 0, imagePath: o.kind === 'image' ? o.file : null, videoPath: o.kind === 'video' ? o.file : null,
    imageVersion: o.version, videoVersion: o.version, ovKind: o.kind, ovRaw: o,
    look: { motion: o.kind === 'image' && o.motion ? o.motion : 'none', ...(o.flipH ? { flipH: true } : {}), ...(o.flipV ? { flipV: true } : {}), ...(box ? { box } : { fill: 'contain' }), ...(cr ? { crop: cr } : {}), ...(op < 100 ? { opacity: op } : {}) } };
}
// 🔊 그룹 영상 소리(볼륨) 고르기 — ② 그룹 메뉴 「🔊 볼륨」 · ① 칸 막대 🔊 가 같이 쓴다(v1.0.61 · 판정은 core/visual-look effVsound 한 곳)
//   채널 기본값 따르기(그룹 값 없음) · 내레이션만(명시) · 영상 소리만 · 내레이션 + 영상 소리(두 음량) — 메뉴는 닫지 않고 표시를 바로 바꾼다
function VsndMenu({ c, chan, onSet, tp }) {
  const [own, setOwn] = useState(() => VLook.normVsound(c && c.look && c.look.vsound));
  const eff = VLook.effVsound({ look: { vsound: own } }, chan);
  const set = (v) => { const n = VLook.normVsound(v); setOwn(n); onSet(n); };
  const chk = (on) => <span className="vr-chk">{on ? '✓' : ''}</span>;
  const sld = (label, key, val) => (
    <div className="cx-sld" key={key + ':' + (own ? own.mode : 'chan')} style={{ padding: '4px 10px' }}><span>{label}</span>
      <input type="range" min={0} max={200} step={5} defaultValue={val} data-testid={`${tp}-${key}`}
        onInput={(e) => { e.currentTarget.nextSibling.textContent = e.currentTarget.value + '%'; }}
        onPointerUp={(e) => set({ ...eff, [key]: +e.currentTarget.value })} onKeyUp={(e) => set({ ...eff, [key]: +e.currentTarget.value })} /><b>{val}%</b></div>
  );
  return (<>
    <button data-testid={tp + '-chan'} title="채널 편집 ▸ 제작 도구 「🔊 영상 소리」 값을 따른다" onClick={() => set(null)}>{chk(!own)}채널 기본값 따르기 <span className="vr-val">{VLook.vsoundLabel(chan)}</span></button>
    <button data-testid={tp + '-tts'} onClick={() => set({ mode: 'tts' })}>{chk(own && own.mode === 'tts')}내레이션(TTS)만</button>
    <button data-testid={tp + '-video'} onClick={() => set({ mode: 'video', vol: eff && eff.vol })}>{chk(own && own.mode === 'video')}영상 소리만 (내레이션 무음)</button>
    <button data-testid={tp + '-mix'} onClick={() => set({ mode: 'mix', vol: eff && eff.mode === 'mix' ? eff.vol : undefined, nar: eff && eff.nar })}>{chk(own && own.mode === 'mix')}내레이션 + 영상 소리</button>
    {eff && <div className="vr-sep" />}
    {eff && sld('🎬 영상 소리', 'vol', eff.vol)}
    {eff && eff.mode === 'mix' && sld('🎤 내레이션', 'nar', eff.nar)}
    <div className="meta" data-testid={tp + '-note'} style={{ padding: '4px 10px', maxWidth: 240, whiteSpace: 'normal' }}>영상에 소리가 있어야 합니다. 소리를 켤 수 있는 AI 영상은 만들 때 소리를 켭니다(요금이 더 들 수 있음). 이미 만든 영상에 소리가 없으면 내레이션을 그대로 씁니다.</div>
  </>);
}

// 🖼 썸네일 메뉴(Vrew 의 그림 메뉴) — 흩어져 있던 기능 + 채우기 · 반전 · 움직임 · 적용 범위 변경. kind 'ai' = AI 고지 꼬리표 메뉴
function VrMenu({ m, close, setSub, onPreview, onAttach, onClear, onRegen, onEditImg, onUpscale, onGroupVid, onRange, onLook, onAiRange, onOverlay, onVtrim, grp, chanVsound }) {
  const sn = m.shortsNum;
  const go = (fn) => () => { close(); fn(); };
  const style = { left: Math.min(m.x, window.innerWidth - 260), top: Math.min(m.y, window.innerHeight - 320) };
  // 메뉴가 화면 아래로 넘치면 실제 높이를 재서 올린다(가로 자리는 그대로 — 범위 선을 가리지 않게)
  const [fixTop, setFixTop] = useState(null);
  const mref = useRef(null);
  useLayoutEffect(() => {
    const el = document.querySelector('[data-testid=vr-menu]'); if (!el) return;
    const h = el.getBoundingClientRect().height, top = Math.max(8, Math.min(m.y, window.innerHeight - h - 8));
    if (top !== fixTop) setFixTop(top);
  });
  if (fixTop != null) style.top = fixTop;
  const chk = (on) => <span className="vr-chk">{on ? '✓' : ''}</span>;
  if (m.kind === 'ai') {
    const cur = m.cur;
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        <div className="vr-cur">🏷 AI 고지 — 지금: {cur ? `문장 ${cur.from}~${cur.to}` : '5초 뒤 5초 동안(채널 기본)'}</div>
        <button onClick={go(() => onAiRange(sn, 1, m.n))}>전체 클립으로</button>
        <button onClick={go(() => onAiRange(sn, 1, m.ord))}>처음부터 이 클립까지</button>
        <button onClick={go(() => onAiRange(sn, m.ord, m.n))}>이 클립부터 끝까지</button>
        <button onClick={go(() => onAiRange(sn, null, null, { n: m.n, cur: cur ? `${cur.from}-${cur.to}` : '1-3' }))}>직접 입력…</button>
        {cur && <><div className="vr-sep" /><button onClick={go(() => onAiRange(sn, null, null))}>채널 기본으로(5초 뒤 5초)</button></>}
      </div>
    );
  }
  const c = m.c;
  const has = !!(c.imagePath || c.videoPath);
  const lk = VLook.normLook(c.look);
  const look = (patch) => go(() => onLook(sn, c.num, patch));
  const back = <button className="vr-back" onClick={() => setSub(null)}>‹ {({ range: '적용 범위 변경', fill: '채우기', flip: '반전', motion: '움직임(애니메이션)', vsnd: '볼륨 (영상 소리)' })[m.sub]}</button>;
  if (m.sub === 'vsnd') {
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        {back}
        <VsndMenu c={c} chan={chanVsound} tp="mn-vsnd" onSet={(v) => onLook(sn, c.num, { vsound: v })} />
      </div>
    );
  }
  if (m.sub === 'range') {
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        {back}
        <div className="vr-cur">지금: 문장 {m.gs}~{m.ge} (편 전체 {m.n}문장)</div>
        <button onClick={go(() => onRange(sn, c.num, 1, m.n))}>전체 클립으로</button>
        <button onClick={go(() => onRange(sn, c.num, 1, m.ge))}>처음부터 이 그림 끝까지</button>
        <button onClick={go(() => onRange(sn, c.num, m.gs, m.n))}>이 그림부터 끝까지</button>
        <button onClick={go(() => onRange(sn, c.num, null, null, { gs: m.gs, ge: m.ge, n: m.n }))}>직접 입력…</button>
      </div>
    );
  }
  if (m.sub === 'fill') {
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        {back}
        {VLook.FILLS.map((f) => <button key={f.id} title={f.hint} onClick={look({ fill: f.id })}>{chk(lk.fill === f.id)}{f.label}</button>)}
      </div>
    );
  }
  if (m.sub === 'flip') {
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        {back}
        <button onClick={look({ flipH: !lk.flipH })}>{chk(lk.flipH)}좌우 반전</button>
        <button onClick={look({ flipV: !lk.flipV })}>{chk(lk.flipV)}상하 반전</button>
        {(lk.flipH || lk.flipV) && <><div className="vr-sep" /><button onClick={look({ flipH: false, flipV: false })}>반전 없애기</button></>}
      </div>
    );
  }
  if (m.sub === 'motion') {
    return (
      <div className="vr-menu" style={style} data-testid="vr-menu">
        {back}
        {VLook.MOTIONS.map((x) => <button key={x.id} onClick={look({ motion: x.id })}>{chk(lk.motion === x.id)}{x.label}</button>)}
        <div className="vr-sep" />
        <div className="vr-cur" title="한 그림이 길게 보일 때(몇 분) 한 번의 팬으로 끝나지 않게 — 문장 경계에서 구간을 나눠 구간마다 다른 방향으로 천천히 움직입니다. 구간 사이는 끊김 없이 이어집니다(.vrew·MP4 공통). 짧은 그림은 나누지 않습니다.">🎞 켄번스 구간 (긴 그림을 나눠 움직임)</div>
        {VLook.KB_SEGS_GROUP.map((x) => <button key={String(x.id)} data-testid={'kbseg-' + x.id} onClick={look({ kbSeg: x.id })}>{chk((lk.kbSeg || 0) === x.id)}{x.label}</button>)}
        {/* 🌫 그룹별 오버레이 모션 칸은 뺐다(v0.9.18 — 채널 오버레이 모션을 없애 이 칸이 할 일이 없다) */}
      </div>
    );
  }
  const pk = grp && grp.playing ? grp.playing.key : null;
  return (
    <div className={'vr-menu' + (grp ? ' fit' : '')} style={style} data-testid="vr-menu" ref={mref}>
      {/* 🔑 폭은 메뉴 항목 기준 — 긴 제목은 「…」로 줄이고 뒤의 시간은 그대로(로이 2026-09-26) · 전체 제목은 툴팁 */}
      {grp && <div className="vr-cur vr-grp-h" data-testid="vr-grp" title={`G${c.num} · ${c.phase || ''}${c.groupDurationSec ? ` · ${c.groupDurationSec.toFixed(1)}초` : ''}`}>
        <span className="t">G{c.num} · {c.phase || ''}</span>{c.groupDurationSec ? <span className="d">&nbsp;· {c.groupDurationSec.toFixed(1)}초</span> : null}</div>}
      {grp && <>
        <button data-testid="mn-play-group" title="이 그룹 미리듣기" onClick={go(() => grp.onPlayGroup(sn, c.num))}>{pk === 'group:' + sn + ':' + c.num ? '■ 멈춤' : '▶ 이 그룹 미리듣기'}</button>
        <button data-testid="mn-play-from" title="여기부터 재생" onClick={go(() => grp.onPlayFrom(sn, c.num))}>{pk === 'from:' + sn + ':' + c.num ? '■ 멈춤' : '⏭ 여기부터 재생'}</button>
        <button title="이 그룹만 TTS 변환 — 채널 시드 그대로(같은 목소리·같은 톤)" onClick={(e) => { close(); grp.onGroupTts(sn, c.num, e.shiftKey); }}>🎤 이 그룹 TTS</button>
        <button data-testid="mn-tts-roll" title="시드를 바꿔 같은 문장을 다른 억양·톤으로 새로 뽑습니다(이 그룹만 톤이 달라집니다). 문장을 고쳤는데 소리가 그대로 같게 들릴 때 쓰세요" onClick={() => { close(); grp.onGroupTts(sn, c.num, true); }}>🎲 이 그룹 새로 뽑기 (다른 톤)</button>
        <button title="이 그룹 프롬프트 보기·수정" onClick={go(() => grp.onShowPrompt(sn, c, `G${c.num}`))}>📝 프롬프트</button>
        {(c.num > 1 && grp.onMerge) && <button title={`앞 그룹(G${c.num - 1})과 합치기 — 앞 그룹 그림을 이 그룹 끝까지 이어 씁니다`} onClick={go(() => grp.onMerge(sn, c.num))}>⤒ 앞 그룹과 합치기</button>}
        <button disabled={!(c.sentences && c.sentences.length >= 2)} title={((c.sentences && c.sentences.length >= 2) ? `2개 그룹으로 분할${c.groupDurationSec ? ' (' + c.groupDurationSec.toFixed(1) + '초)' : ''} — 그림·영상·음성은 그대로 이어 씁니다` : '문장이 1개라 나눌 수 없습니다(대본에서 문장을 더 나누거나 Ctrl+Enter)')} onClick={go(() => grp.onSplit(sn, c.num))}>✂ 그룹 분할</button>
        <div className="vr-sep" />
      </>}
      {c.videoPath ? <button onClick={go(() => onPreview('vid', media(c.videoPath, c.videoVersion)))}>🔍 크게 보기</button>
        : c.imagePath ? <button onClick={go(() => onPreview('img', media(c.imagePath, c.imageVersion), groupCaption(c)))}>🔍 크게 보기</button> : null}
      {has && onLook && <>
        <button onClick={() => setSub('fill')}>⛶ 채우기 <span className="vr-val">{VLook.FILLS.find((f) => f.id === lk.fill).label}</span> ›</button>
        <button onClick={() => setSub('flip')}>⇋ 반전 <span className="vr-val">{lk.flipH || lk.flipV ? [lk.flipH ? '좌우' : '', lk.flipV ? '상하' : ''].filter(Boolean).join('·') : '없음'}</span> ›</button>
        {lk.box && <button onClick={look({ box: null })}>📐 자리·크기 원래대로</button>}
        {c.imagePath && !c.videoPath && <button onClick={() => setSub('motion')}>🎞 움직임 <span className="vr-val">{VLook.MOTIONS.find((x) => x.id === lk.motion).label.replace(/\(.*\)/, '')}{lk.kbSeg ? ` · ${lk.kbSeg === 'auto' ? '자동 구간' : lk.kbSeg === 'off' ? '한 번에' : lk.kbSeg + '구간'}` : ''}{lk.fx ? ` · 오버레이 ${lk.fx === 'off' ? '끔' : lk.fx}` : ''}</span> ›</button>}
        {c.videoPath && onVtrim && <button data-testid="mn-vtrim" title="이 영상에서 쓸 구간(시작점·끝점)을 고릅니다 — 원본 영상은 그대로입니다(Vrew 「비디오 시작점 변경」)" onClick={go(() => onVtrim(sn, c, m))}><span className="vr-brk">[ ]</span> 비디오 시작점 변경{lk.vtrim ? <span className="vr-val">{VLook.fmtVtrim(lk.vtrim)}</span> : null}</button>}
        <button data-testid="mn-vsnd" title="이 그룹에서 내레이션(TTS)과 영상 자체의 소리를 어떻게 낼지 — 영상 소리를 쓰면 내레이션을 줄이거나 끈다" onClick={() => setSub('vsnd')}>🔊 볼륨 <span className="vr-val">{VLook.vsoundLabel(VLook.effVsound(c, chanVsound))}{!lk.vsound ? ' (채널)' : ''}</span> ›</button>
        <div className="vr-sep" />
      </>}
      <button onClick={go(() => onAttach(sn, c.num))}>🔁 {has ? '교체' : '첨부'} (파일)</button>
      <button onClick={go(() => onRegen(sn, c.num))}>🖼 AI로 이미지 생성</button>
      {c.imagePath && onEditImg && <button data-testid="mn-edit-img" title="지금 그림을 지시문대로 고칩니다(Qwen-Image 2.1 Turbo · 로컬 · 약 20초) — 원본은 지우지 않으니 Ctrl+Z 로 되돌릴 수 있습니다" onClick={go(() => onEditImg(sn, c.num))}>✏ 그림 고치기 (Qwen)</button>}
      <button onClick={go(() => onGroupVid(sn, c.num))}>🎬 AI로 비디오 생성</button>
      {has && onUpscale && <button data-testid="mn-upscale" title={c.videoPath ? '이 그룹 영상을 화면 크기(1080p)로 키웁니다(Real-ESRGAN · 소리 그대로) — 원본은 지우지 않으니 Ctrl+Z 로 되돌릴 수 있습니다' : '이 그룹 그림을 2배로 키웁니다(Real-ESRGAN) — 원본은 지우지 않으니 Ctrl+Z 로 되돌릴 수 있습니다'} onClick={go(() => onUpscale(sn, c.num))}>⬆ 업스케일 <span className="vr-val">{c.videoPath ? '영상' : '그림'}</span></button>}
      <div className="vr-sep" />
      <button onClick={() => setSub('range')}>↕ 적용 범위 변경 ›</button>
      {has && <><div className="vr-sep" /><button className="vr-del" onClick={go(() => onClear(sn, c.num))}>🗑 삭제</button></>}
    </div>
  );
}

// 🔍 크게 보기용 — 그룹 자막 글(문장을 이어 붙임)
const groupCaption = (c) => ((c && c.sentences) || []).map((s) => (s && s.text) || '').filter(Boolean).join(' ');

// 🔍 미리보기 창 — Ctrl+C = 그림 복사 · 우클릭 = 「그림 복사 / 그림+자막 복사」
//   el(영상 요소)을 주면 그 지금 장면 한 장을 그린다(① 칸 그림이 영상일 때)
async function copyPreviewImage(src, caption, el) {
  let bmp;
  if (el && el.tagName === 'VIDEO' && el.videoWidth > 0) bmp = el;
  else {
    try { bmp = await createImageBitmap(await (await fetch(src)).blob()); }
    catch (_) {
      const im = new Image(); im.src = src; await im.decode(); bmp = im;   // 폴백(캔버스가 오염되면 아래 toBlob 이 실패 → 호출자가 알린다)
    }
  }
  const w = bmp.videoWidth || bmp.width, h = bmp.videoHeight || bmp.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0);
  if (caption) {
    const fs = Math.max(16, Math.round(h * 0.055));
    ctx.font = `700 ${fs}px "Malgun Gothic", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const maxW = w * 0.9, lines = []; let cur = '';
    for (const ch of caption) { if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch.trim() ? ch : ''; } else cur += ch; }
    if (cur) lines.push(cur);
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, fs * 0.16); ctx.strokeStyle = '#000'; ctx.fillStyle = '#fff';
    let y = h - fs * 0.6 - (lines.length - 1) * fs * 1.25;
    for (const ln of lines) { ctx.strokeText(ln, w / 2, y); ctx.fillText(ln, w / 2, y); y += fs * 1.25; }
  }
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  if (!blob) throw new Error('그림 변환 실패');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

// 📋 ① 칸 그림 + 자막 — 화면에 **보이는 자막을 그 모양 그대로**(자리·글꼴·크기·테두리·그림자·상자) 그림 위에 다시 그린다(v0.7.82 로이:
//   「복사본은 자막이 가운데·얇은데 화면은 왼쪽·굵다」). 글자마다 실제 배치(Range 사각형)와 계산된 글자 모양을 읽어 그대로 옮긴다.
function parseTextShadows(s) {
  if (!s || s === 'none') return [];
  const parts = []; let depth = 0, cur = '';
  for (const c of s) { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && !depth) { parts.push(cur); cur = ''; } else cur += c; }
  parts.push(cur);
  return parts.map((p) => {
    const m = p.match(/(rgba?\([^)]*\))/); const color = m ? m[1] : '#000';
    const nums = (m ? p.replace(m[1], '') : p).match(/-?[\d.]+px/g) || []; const [x, y, b] = nums.map(parseFloat);
    return { color, x: x || 0, y: y || 0, blur: b || 0 };
  });
}
function stageCaptionDraws(capEl, R) {
  const out = { bgs: [], chars: [] };
  const wrap = capEl && capEl.querySelector('.cf-stageline'); if (!wrap) return out;
  const rel = (r) => ({ x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height });
  const clear = (c) => !c || c === 'transparent' || /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(c);
  const wbg = getComputedStyle(wrap).backgroundColor;
  if (!clear(wbg)) for (const r of wrap.getClientRects()) out.bgs.push({ ...rel(r), color: wbg });
  const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const el = n.parentElement; const cs = getComputedStyle(el);
    const base = { style: cs.fontStyle, weight: cs.fontWeight, size: parseFloat(cs.fontSize) || 16, family: cs.fontFamily, color: cs.color,
      stroke: parseFloat(cs.webkitTextStrokeWidth) || 0, strokeColor: cs.webkitTextStrokeColor, shadows: parseTextShadows(cs.textShadow),
      bg: el !== wrap && !clear(cs.backgroundColor) ? cs.backgroundColor : null };
    let off = 0;
    for (const ch of n.textContent) {
      const len = ch.length;
      if (!/\s/.test(ch)) {
        const rg = document.createRange(); rg.setStart(n, off); rg.setEnd(n, off + len);
        const rs = rg.getClientRects(); if (rs.length) out.chars.push({ ch, ...rel(rs[0]), ...base });
      }
      off += len;
    }
  }
  return out;
}
/**
 * 📇 정보 카드 판(main info-preview 프리미티브 · 1920x1080 기준)을 캔버스에 그린다 — ① 칸 InfoPreview 와 같은 규칙(층·글꼴·줄 높이 1.22).
 *   which = 'under'(층 0 — 표·구간 표지의 전체 화면 바탕 · 자막 아래) | 'over'(그 위 전부).
 */
const _CHECK_POLY = [[0.20, 0.54], [0.31, 0.43], [0.44, 0.56], [0.71, 0.25], [0.82, 0.36], [0.44, 0.78]];
function drawInfoPanels(ctx, panels, cw, ch, which) {
  const kx = cw / 1920, ky = ch / 1080;
  const col = (c, op) => { const s = String(c || 'FFFFFF'); return `rgba(${parseInt(s.slice(0, 2), 16)},${parseInt(s.slice(2, 4), 16)},${parseInt(s.slice(4, 6), 16)},${Math.max(0, Math.min(1, op))})`; };
  const fam = infoFontFamily() || 'Pretendard, "Malgun Gothic", sans-serif';
  const prims = [];
  for (const p of (panels || [])) for (const q of (p.prims || [])) if ((which === 'under') === ((q.layer || 0) < 1)) prims.push(q);
  prims.sort((a, b) => (a.layer || 0) - (b.layer || 0));
  for (const q of prims) {
    if (q.k === 'rect') {
      ctx.fillStyle = col(q.color, q.op);
      ctx.beginPath(); if (ctx.roundRect && q.r) ctx.roundRect(q.x * kx, q.y * ky, q.w * kx, q.h * ky, q.r * kx); else ctx.rect(q.x * kx, q.y * ky, q.w * kx, q.h * ky); ctx.fill();
    } else if (q.k === 'check') {
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, q.op)); ctx.fillStyle = '#' + String(q.color || 'FFFFFF');
      ctx.beginPath(); _CHECK_POLY.forEach(([x, y], i) => { const X = (q.x + x * q.size) * kx, Y = (q.y + y * q.size) * ky; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.closePath(); ctx.fill(); ctx.restore();
    } else {
      const lines = q.lines || [], fs = q.fs * kx, lh = q.fs * 1.22 * ky;
      ctx.save(); ctx.font = `700 ${fs}px ${fam}`; ctx.fillStyle = col(q.color, q.op);
      if ('letterSpacing' in ctx) ctx.letterSpacing = q.sp ? `${q.sp * kx}px` : '0px';
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      lines.forEach((l, i) => {
        const runs = (q.runs && q.runs[i]) || [{ t: l }], y = q.y * ky + (i - (lines.length - 1) / 2) * lh;   // 🔢 숫자 조각은 강조색(v0.9.106)
        let x = q.x * kx - (q.an === 5 ? ctx.measureText(l).width / 2 : 0);
        for (const r of runs) { ctx.fillStyle = col(r.c || q.color, q.op); ctx.fillText(r.t, x, y); x += ctx.measureText(r.t).width; }
      });
      ctx.restore();
    }
  }
}
/** m = 스테이지의 img/video 요소 · capEl = #stageCap(null = 자막 없이) · visEl = #stageVisual(그림이 놓인 16:9 칸) · info = 지금 보이는 정보 카드 판(없으면 null) */
async function copyStageImage(m, capEl, visEl, info = null) {
  let bmp;
  if (m.tagName === 'VIDEO' && m.videoWidth > 0) bmp = m;
  else { try { bmp = await createImageBitmap(await (await fetch(m.src)).blob()); } catch (_) { const im = new Image(); im.src = m.src; await im.decode(); bmp = im; } }
  const iw = bmp.videoWidth || bmp.width, ih = bmp.videoHeight || bmp.height;
  const R = visEl.getBoundingClientRect(); const sar = R.width / R.height;
  // 그림 비율이 화면과 같으면 그림 원본 크기 그대로 · 다르면 화면 비율(1920 폭)에 맞추기로 놓는다
  let cw = iw, ch = ih, dx = 0, dy = 0, dw = iw, dh = ih;
  if (Math.abs(iw / ih - sar) > 0.02) { cw = 1920; ch = Math.round(1920 / sar); const sc = Math.min(cw / iw, ch / ih); dw = iw * sc; dh = ih * sc; dx = (cw - dw) / 2; dy = (ch - dh) / 2; }
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d'); if (cw !== iw || ch !== ih) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch); }
  ctx.drawImage(bmp, dx, dy, dw, dh);
  if (info) { await loadInfoFont(); drawInfoPanels(ctx, info, cw, ch, 'under'); }
  // 표·구간 표지가 뜨는 동안은 자막이 가려진다(① 칸·MP4 와 같다) — 그때는 자막을 그리지 않는다
  const capOn = capEl && !(info && info.some((q) => q.hide));
  const k = cw / R.width; const d = stageCaptionDraws(capOn ? capEl : null, R);
  for (const b of d.bgs) { ctx.fillStyle = b.color; ctx.fillRect(b.x * k, b.y * k, b.w * k, b.h * k); }
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
  for (const c of d.chars) {
    ctx.font = `${c.style} ${c.weight} ${c.size * k}px ${c.family}`;
    const asc = ctx.measureText(c.ch).fontBoundingBoxAscent || c.size * k * 0.8;
    const x = c.x * k, y = c.y * k + asc;
    if (c.bg) { ctx.fillStyle = c.bg; ctx.fillRect(c.x * k, c.y * k, c.w * k, c.h * k); }
    for (const s of [...c.shadows].reverse()) { ctx.save(); ctx.shadowColor = s.color; ctx.shadowOffsetX = s.x * k; ctx.shadowOffsetY = s.y * k; ctx.shadowBlur = s.blur * k; ctx.fillStyle = c.color; ctx.fillText(c.ch, x, y); ctx.restore(); }
    if (c.stroke > 0) { ctx.lineWidth = c.stroke * k; ctx.strokeStyle = c.strokeColor; ctx.strokeText(c.ch, x, y); }
    ctx.fillStyle = c.color; ctx.fillText(c.ch, x, y);
  }
  if (info) drawInfoPanels(ctx, info, cw, ch, 'over');   // 낱말 카드·확인표·표 글자 = 자막 위 층
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  if (!blob) throw new Error('그림 변환 실패');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

function PreviewModal({ preview, onClose, setStatus }) {
  const [menu, setMenu] = useState(null);   // { x, y }
  const isImg = preview.kind === 'img';
  const copy = async (withCap) => {
    setMenu(null);
    try { await copyPreviewImage(preview.src, withCap ? preview.caption : ''); setStatus && setStatus(withCap && preview.caption ? '📋 그림 + 자막 복사됨' : '📋 그림 복사됨'); }
    catch (e) { setStatus && setStatus('그림 복사 실패: ' + e.message); }
  };
  useEffect(() => {
    if (!isImg) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        const sel = window.getSelection && String(window.getSelection());
        if (sel) return;   // 글자를 골라 둔 경우는 기본 복사
        e.preventDefault(); copy(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div id="preview" className="show" data-testid="preview"
      onClick={(e) => { if (e.target.classList.contains('close')) onClose(); else setMenu(null); }}
      onContextMenu={(e) => { if (!isImg) return; e.preventDefault(); setMenu({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 100) }); }}>
      <div id="previewBody">
        <button className="close" title="닫기">✕</button>
        {preview.kind === 'vid'
          ? <video src={preview.src} controls autoPlay loop />
          : preview.kind === 'audio'
            ? <audio src={preview.src} controls autoPlay style={{ width: 480 }} />
            : <img src={preview.src} alt="" />}
      </div>
      {menu && <div className="vr-menu" style={{ left: menu.x, top: menu.y, zIndex: 90, minWidth: 180 }} data-testid="pv-menu" onClick={(e) => e.stopPropagation()}>
        <button data-testid="pv-copy-img" onClick={() => copy(false)}>🖼 그림 복사 <i style={{ fontStyle: 'normal', opacity: .6 }}>Ctrl+C</i></button>
        <button data-testid="pv-copy-cap" disabled={!preview.caption} title={preview.caption ? '' : '이 그림에 연결된 자막이 없습니다'} onClick={() => copy(true)}>🖼+💬 그림 + 자막 복사</button>
      </div>}
    </div>
  );
}

function Thumb({ c, isLf, onAttach, onClear, onPreview, onMenu }) {
  const cls = isLf ? ' lf' : '';
  // 🖼 메뉴가 있으면 썸네일을 누르면 메뉴(Vrew 방식) — 크게 보기·교체는 메뉴 안에
  const onImgClick = onMenu || (() => onPreview('img', media(c.imagePath, c.imageVersion), groupCaption(c)));
  const onEmpty = onMenu || onAttach;
  const clearBtn = <button className="thumbx" title="첨부 삭제" onClick={(e) => { e.stopPropagation(); onClear(); }}>✕</button>;
  const genOv = (txt) => <div className="genoverlay"><div className="spin" /><div>{txt}</div></div>;
  if (c.videoPath) {
    return (
      <div className={'thumbwrap' + cls}>
        <video className={'thumb' + cls} src={media(c.videoPath, c.videoVersion)} muted loop playsInline preload="metadata" onClick={onMenu || undefined} />
        <button className="vidplay" title="재생 / 정지" onClick={(e) => { e.stopPropagation(); const v = e.currentTarget.parentElement.querySelector('video'); if (!v) return; if (v.paused) { v.play(); e.currentTarget.classList.add('playing'); } else { v.pause(); e.currentTarget.classList.remove('playing'); } }}>▶</button>
        <span className="playbadge">🎬 영상</span>{clearBtn}
        {c.videoStatus === 'upscaling' ? genOv('⬆ 업스케일 중…') : null}
      </div>
    );
  }
  if (c.imagePath) {
    return (
      <div className={'thumbwrap' + cls}>
        <img className={'thumb' + cls} src={media(c.imagePath, c.imageVersion)} title={onMenu ? '클릭: 메뉴(크게 보기 · 교체 · AI 생성 · 적용 범위)' : '클릭: 미리보기'} onClick={onImgClick} alt="" />
        {c.videoStatus === 'generating' ? genOv('🎬 영상 변환 중…') : null}{clearBtn}
      </div>
    );
  }
  if (c.imageStatus === 'generating') {
    return <div className={'thumbwrap' + cls}><div className={'thumb none gen' + cls} />{genOv('🖼 이미지 생성 중…')}</div>;
  }
  if (c.imageStatus === 'fail' && c.imageError) {
    return <div className={'thumb none' + cls} data-testid="image-recovery-needed" title={c.imageError + ' · 클릭: 메뉴에서 재생성'} onClick={onEmpty}>⚠ 이미지 복구 필요</div>;
  }
  if (c.imageStale) {
    return <div className={'thumbwrap' + cls} title="새 이미지가 필요합니다 — 클릭: 메뉴" onClick={onEmpty}>
      <div className={'thumb none gen' + cls} />
      <div className="genoverlay"><div>📝 새 이미지 필요</div></div>
    </div>;
  }
  if (c.covered) {
    return <div className={'thumb none covered' + cls} data-testid="thumb-covered" title={`G${c.covered} 그림이 아래층으로 이어져 이 그룹에도 보입니다 — 따로 그림을 넣으면 그 위에 얹힙니다 · 클릭: 메뉴`} onClick={onEmpty}><span>⤓ G{c.covered} 그림</span></div>;
  }
  return <div className={'thumb none' + cls} title={onMenu ? '클릭: 메뉴(첨부 · AI 생성 · 적용 범위)' : '클릭: 이미지/영상 첨부'} onClick={onEmpty}>＋</div>;
}
