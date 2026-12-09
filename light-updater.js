'use strict';

/**
 * light-updater.js — 설치판 재설치 없이 "변경된 파일만" 받아 교체하는 가벼운 자동 업데이트.
 *
 * 동작:
 *   1. GitHub(main 브랜치)의 update-manifest.json 을 받음 (파일별 sha1 목록 + 버전 + deps 해시)
 *   2. 설치폴더(app.getAppPath())의 각 파일 해시와 비교 → 다른 파일만 raw URL 로 내려받아 교체
 *   3. bootstrap.js 가 main.js 를 require 하기 "전에" 호출하므로, 이번 실행이 곧바로 최신 코드로 동작
 *      (팝업·NSIS 인스톨·재시작 단계 없음)
 *
 * 한계: node_modules(의존성)는 파일 교체로 못 바꾼다. deps 해시가 다르면(=새 패키지 필요)
 *   파일 적용을 멈추고 "설치파일 재설치 필요" 안내만 띄운다. (그 외 JS/렌더러 변경은 전부 이 방식으로 처리)
 *
 * 발행: 코드 변경 후 `npm run update:publish` (vite build + 매니페스트 생성) → git commit + push.
 *   (raw.githubusercontent.com 은 public repo 라 토큰 불필요. CDN 캐시 ~5분.)
 *   🔐 v0.9.26: 로그인한 회원은 updates.primingwave.com(Worker — 회원 확인 뒤 같은 raw 파일을 전달)에서 받는다(workerSource).
 *
 * dev(`npm start`, app.isPackaged=false)에선 동작 안 함.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, dialog } = require('electron');

const OWNER = 'getwater-maker';
// 저장소 이름: 2026-07-31 `Priming-Maker` → `Priming` → **2026-12-09 `008_Priming_Longform`**(로이 — 레포 이름 = 로컬 폴더 이름 · v1.0.74).
//   ⚠ 옛 이름 폴백은 두지 않는다 — 쓸모가 없어서다:
//      · 옛 이름(`Priming`)을 가진 구버전 PC 는 GitHub 넘김(리다이렉트)으로 그대로 받는다 → ⛔ `Priming` 이름으로 새 저장소를 만들지 말 것(넘김이 끊긴다).
//      · 신버전 코드는 새 이름이 성공하므로 폴백까지 갈 일이 없다(남겨 두면 앱 시작마다 헛 요청만 는다).
const REPOS = ['008_Priming_Longform'];
const BRANCH = 'main';
const rawBase = (repo) => `https://raw.githubusercontent.com/${OWNER}/${repo}/${BRANCH}/`;

// 📝 업데이터 줄도 그날 앱 로그 파일(~/.shots-maker/logs/YYYY-MM-DD.log · KST)에 남긴다(v0.9.29) — main 보다 먼저 돌아
//   콘솔에만 찍혀서 「회원 경로로 받았는지」를 로그 창 📁 파일로 확인할 수 없었다. 시험은 PM_UPDATER_LOG=0 으로 끈다.
function log(m) {
  try { process.stdout.write(`[updater] ${m}\n`); } catch (_) {}
  if (process.env.PM_UPDATER_LOG === '0') return;
  try {
    const os = require('os');
    const k = new Date(Date.now() + 9 * 3600 * 1000).toISOString();
    const dir = path.join(os.homedir(), '.shots-maker', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, k.slice(0, 10) + '.log'), `[${k.slice(11, 19)}] ⟳ 업데이트 — ${m}\n`);
  } catch (_) {}
}
function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }

// 텍스트는 CRLF→LF 정규화 후 해시 (gen-manifest 와 동일 규칙) — 설치파일이 CRLF 로 패키징돼도
//   매니페스트(LF) 와 일치해 불필요한 재다운로드 방지. 바이너리는 원본 바이트.
const BINARY_EXT = new Set(['.vbin', '.bin', '.mp3', '.wav', '.ttf', '.otf', '.ico', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
function normalizeLF(buf) {
  const out = Buffer.allocUnsafe(buf.length);
  let j = 0;
  for (let i = 0; i < buf.length; i++) { if (buf[i] === 0x0d && buf[i + 1] === 0x0a) continue; out[j++] = buf[i]; }
  return out.subarray(0, j);
}
function hashLocal(absPath, rel) {
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(rel).toLowerCase();
  return sha1(BINARY_EXT.has(ext) ? buf : normalizeLF(buf));
}

async function fetchWithTimeout(url, ms, asText, headers, meta) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store', ...(headers ? { headers } : {}) });
    if (meta && r.headers && typeof r.headers.get === 'function') { try { meta.edition = r.headers.get('x-priming-edition') || null; } catch (_) {} }
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; try { e.body = String(await r.text()).slice(0, 300); } catch (_) {} throw e; }
    return asText ? await r.text() : Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}

// 🔐 회원 업데이트 경로(v0.9.26 · docs/회원제-설계.md §4) — 로그인돼 있으면 회원 확인 Worker(updates.primingwave.com)에서 받는다.
//   로그인 전·Worker 실패면 옛 경로(raw GitHub — 저장소가 공개인 동안만 된다 · 비공개 뒤엔 로그인한 회원만 업데이트).
//   safeStorage 는 app ready 뒤에만 쓸 수 있다 — bootstrap 이 이 await 를 기다리는 동안 어차피 ready 가 된다(main.js 는 whenReady 로 받는다).
//   🛒 v1.0.35(로이 「판매판 올려」 · Worker 66483e8): **판매판 설치본은 로그인 전에도** Worker 에 토큰 없이 묻는다(Worker 가 토큰 없음 = 판매판을 준다)
//   · 🏠 로이판은 토큰이 없으면 Worker 를 건너뛴다(로그아웃한 로이판이 판매판을 받지 않게 · raw 경로는 예전 그대로).
//   🏠🛒 v1.0.38(저장소 분리): 판(edition)은 license 의 주소 만들기 한 곳이 매니페스트·파일 주소 모두에 싣는다 — Worker 가 판으로 저장소를 고른다.
//   돌려주는 authed = 토큰으로 물었는가(서버가 계정으로 판을 정했다 — 로이판→판매판 전환은 이때만 허용).
async function workerSource(localEdition = 'studio') {
  if (process.env.PM_NO_WORKER_UPDATE) return null;
  try {
    await app.whenReady();
    const L = require('./core/license').forApp();
    const s = await L.updateSource(localEdition);
    if (s) return { ...s, authed: true };
    if (localEdition === 'member' && typeof L.anonUpdateSource === 'function') return { ...L.anonUpdateSource(localEdition), authed: false };
    return null;
  }
  catch (e) { log('회원 업데이트 경로 준비 실패 — 옛 경로로: ' + (e && e.message)); return null; }
}
/**
 * 🛡 받은 매니페스트를 이 설치본에 적용해도 되는가(v1.0.35) — 판정 한 곳.
 *   판 = manifest.edition || 응답 머리 X-Priming-Edition || studio.
 *   · 판매판 설치본 ← 판매판만(로이판 매니페스트 ⛔ — 로이 전용 파일이 다시 들어온다)
 *   · 로이판 설치본 ← 로이판 · 판매판은 **토큰으로 물어 서버가 회원으로 판정한 때만**(옛 회원 설치본의 전환) — 토큰 없이 온 판매판 ⛔(로그아웃한 로이판 보호)
 */
function editionGate(localEdition, manifest, headerEdition, authed) {
  const served = (manifest && manifest.edition) || headerEdition || 'studio';
  if (localEdition === 'member') return served === 'member' ? { ok: true, served } : { ok: false, served, reason: 'not_member_manifest' };
  if (served === 'member' && !authed) return { ok: false, served, reason: 'other_edition' };
  return { ok: true, served };
}

/** 원격 매니페스트만 읽는다(파일은 건드리지 않음) — 「업데이트 확인」 버튼용. 실패하면 null. */
async function fetchManifest(timeoutMs = 6000) {
  let localEdition = 'studio';
  try { localEdition = require('./core/edition').readEdition(app.getAppPath()); } catch (_) {}
  const member = localEdition === 'member';
  const W = await workerSource(localEdition);
  if (W) {
    try {
      const meta = {};
      const m = JSON.parse(await fetchWithTimeout(W.manifestUrl(Date.now()), timeoutMs, true, W.headers, meta));
      if (m && m.files && typeof m.files === 'object') return editionGate(localEdition, m, meta.edition, W.authed).ok ? m : null;   // applyUpdates 와 같은 판정
    }
    catch (e) { log('회원 경로 매니페스트 실패 — 옛 경로로: ' + e.message); }
  }
  if (member) return null;   // 🛒 판매판은 옛 경로(로이판)를 보지 않는다
  for (const repo of REPOS) {
    try {
      const txt = await fetchWithTimeout(rawBase(repo) + 'update-manifest.json?t=' + Date.now(), timeoutMs, true);
      const m = JSON.parse(txt);
      if (m && m.files && typeof m.files === 'object') return m;
    } catch (_) {}
  }
  return null;
}
function localPackage() {
  try { return JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')); } catch (_) { return {}; }
}

/**
 * 변경 파일을 받아 설치폴더에 교체. main.js require 전에 await 로 호출.
 * 네트워크 실패/오프라인이면 조용히 현재 버전으로 진행.
 */
async function applyUpdates({ manifestTimeoutMs = 4000, fileTimeoutMs = 15000 } = {}) {
  if (!app.isPackaged) { log('dev 모드 — 업데이트 건너뜀'); return { updated: 0, failed: 0, reason: 'dev' }; }
  // 🧪 Priming Lab(복제본) — 원본 저장소의 파일로 Lab 코드를 덮어쓰지 않는다(설치본이어도).
  if (process.env.PM_LAB) { log('Lab — 업데이트 건너뜀'); return { updated: 0, failed: 0, reason: 'lab' }; }
  const appDir = app.getAppPath(); // asar:false → resources/app
  // 🏠🛒 이 설치본의 판(v1.0.26 · edition.json · 없으면 studio) — Worker 에 알려 준다(v1.0.38: member 는 판매판 저장소 · studio 는 관리자만 로이판 — 관리자 아님은 판매판)
  let localEdition = 'studio';
  try { localEdition = require('./core/edition').readEdition(appDir); } catch (_) {}

  // 저장소 이름 후보를 순서대로 시도 — 성공한 base 로 이후 파일도 받는다(이름 전환기에도 안 끊김).
  let manifest, RAW_BASE = null, lastErr = '', W = await workerSource(localEdition), headerEdition = null;
  if (W) {
    try { const meta = {}; manifest = JSON.parse(await fetchWithTimeout(W.manifestUrl(Date.now()), manifestTimeoutMs, true, W.headers, meta)); headerEdition = meta.edition || null; RAW_BASE = 'worker'; log(W.authed ? '회원 경로로 업데이트 확인' : '판매판 — 로그인 전 업데이트 확인'); }
    catch (e) {
      // 🛒 판매판이 아직 없다(Worker 404 no_member_release) — 로이판(raw main)으로 떨어지지 않고 지금 판으로 켠다
      if (e.status === 404 && /no_member_release/.test(e.body || '')) { log('판매판이 아직 발행되지 않았습니다 — 지금 버전으로 실행'); return { updated: 0, failed: 0, reason: 'no_member_release' }; }
      log('회원 경로 매니페스트 실패 — 옛 경로로: ' + e.message); W = null; manifest = undefined;
    }
  }
  // 🛒 판매판 설치본은 옛 경로(raw main = 로이판)로 받지 않는다 — 로이 전용 파일이 다시 들어온다
  if (!RAW_BASE && localEdition !== 'studio') { log('판매판 — 회원 경로가 안 돼 지금 버전으로 실행'); return { updated: 0, failed: 0, reason: 'offline' }; }
  for (const repo of (RAW_BASE ? [] : REPOS)) {
    try {
      const base = rawBase(repo);
      const txt = await fetchWithTimeout(base + 'update-manifest.json?t=' + Date.now(), manifestTimeoutMs, true);
      manifest = JSON.parse(txt); RAW_BASE = base;
      if (repo !== REPOS[0]) log(`저장소 '${repo}' 로 조회 성공(옛 이름 폴백)`);
      break;
    } catch (e) { lastErr = e.message; }
  }
  if (!RAW_BASE) { log(`매니페스트 조회 실패(오프라인일 수 있음) — 현재 버전으로 실행: ${lastErr}`); return { updated: 0, failed: 0, reason: 'offline' }; }
  if (!manifest || !manifest.files || typeof manifest.files !== 'object') { log('매니페스트 형식 오류 — 건너뜀'); return { updated: 0, failed: 0, reason: 'format' }; }
  // 🛒 판매판 설치본은 판매판 매니페스트만 받는다(v1.0.27) — Worker 가 아직 판을 안 나누거나 관리자 계정으로 로그인한 판매판(로이 PC 의 판매판 미리보기)이
  //   로이판 매니페스트를 받으면 로이 전용 파일이 다시 들어온다 → 지금 판 그대로 켠다
  //   🛡 v1.0.35: 판정은 editionGate 한 곳(응답 머리 X-Priming-Edition 까지 본다 · 토큰 없이 온 판매판은 로이판에 적용 ⛔)
  const gate = editionGate(localEdition, manifest, RAW_BASE === 'worker' ? headerEdition : null, !!(W && W.authed));
  if (!gate.ok) {
    log(gate.reason === 'not_member_manifest' ? '판매판 — 받은 매니페스트가 판매판이 아니라 건너뜀(지금 버전으로 실행)' : '로이판 — 로그인 없이 받은 판매판 매니페스트라 건너뜀(지금 버전으로 실행)');
    return { updated: 0, failed: 0, reason: gate.reason };
  }

  // 로컬 package.json (버전·deps 비교용) — 루프에서 덮어쓰기 전에 미리 읽음
  let localPkg = {};
  try { localPkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')); } catch (_) {}

  // 🔴 설치본보다 GitHub 매니페스트가 낮으면 절대 적용하지 않는다.
  // 실제 사고(2026-09-19): v0.5.16 설치 직후 원격 manifest v0.5.15의 모든 파일을 받아
  // package.json·main.js·렌더러까지 다시 v0.5.15로 내려갔다. 발행 쪽 역행 차단만으로는
  // "새 설치본을 아직 GitHub에 올리기 전"의 이 창을 막지 못하므로 클라이언트에서도 차단한다.
  const { compareVersions } = require('./core/version-order');
  if (localPkg.version && manifest.version && compareVersions(manifest.version, localPkg.version) < 0) {
    log(`원격 매니페스트가 더 낮아 건너뜀 (설치본 v${localPkg.version} > 원격 v${manifest.version})`);
    return { updated: 0, failed: 0, reason: 'older' };
  }

  // 의존성(node_modules) 변경은 파일 교체로 불가 → 재설치 안내 후 현재 버전 유지
  const localDeps = sha1(Buffer.from(JSON.stringify(localPkg.dependencies || {})));
  if (manifest.deps && manifest.deps !== localDeps) {
    log(`의존성 변경 감지 — 전체 재설치 필요 (현재 ${localPkg.version} → ${manifest.version})`);
    app.whenReady().then(() => {
      try {
        dialog.showMessageBox({
          type: 'info', buttons: ['확인'], defaultId: 0,
          title: '업데이트 — 재설치 필요',
          message: `새 버전(${manifest.version})은 구성요소가 변경되어 설치파일 재설치가 필요합니다.`,
          detail: 'primingwave.com → 「내 기기 · Priming 앱」(www.primingwave.com/member/devices)의 「Priming 앱 내려받기」에서 최신 설치파일을 받아 설치해 주세요.\n(이번 실행은 현재 버전으로 계속됩니다.)',   // v1.0.28 — wise-priming 회신 2026-11-05(로그인 필요 · 판에 맞는 설치본을 Worker 가 고른다)   // 🔐 저장소 비공개 뒤엔 회원이 GitHub 에 갈 수 없다(v0.9.27)
        });
      } catch (_) {}
    });
    return { updated: 0, failed: 0, reason: 'deps', from: localPkg.version, to: manifest.version };
  }

  // 🔒 두 단계로 바꾼다(2026-10-06 사고 — 화면이 백지가 됐다):
  //   raw.githubusercontent.com 은 **이미 있던 파일을 발행 뒤 약 5분 옛 내용으로** 보여 주고, 새로 생긴 파일(렌더러 asset 해시 이름)만 바로 새것을 준다.
  //   예전 코드는 파일마다 받는 대로 교체했고 해시가 안 맞는 파일은 「건너뜀」으로 넘어간 뒤 **옛 asset 을 지웠다**
  //   → 새 asset 만 있고 index.html 은 옛 것(= 지워진 asset 을 가리킴) → 백지. 지금은:
  //   ① 바뀐 파일 **전부**를 임시 이름으로 받아 해시까지 확인한다 — 하나라도 못 받으면 **아무것도 바꾸지 않는다**(옛 버전이 그대로 온전하다 · 다음 실행에서 다시)
  //   ② 전부 받았을 때만 교체한다 — renderer index.html → package.json 은 맨 끝(중간에 끊겨도 package.json 이 옛 버전이라 다음 실행이 이어 받는다)
  //   ③ 옛 asset 정리는 ②가 끝난 뒤에만.
  const changed = [];
  for (const rel of Object.keys(manifest.files)) {
    const want = manifest.files[rel];
    const dest = path.join(appDir, rel.split('/').join(path.sep));
    let have = null;
    try { have = hashLocal(dest, rel); } catch (_) {}
    if (have !== want) changed.push({ rel, want, dest, tmp: dest + '.tmp-update' });
  }
  const dropStaged = () => { for (const c of changed) { try { fs.unlinkSync(c.tmp); } catch (_) {} } };
  let failed = 0;
  for (const c of changed) {
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      try {
        const buf = W
          ? await fetchWithTimeout(W.fileUrl(c.rel, attempt ? Date.now() : 0), fileTimeoutMs, false, W.headers)
          : await fetchWithTimeout(RAW_BASE + c.rel + (attempt ? '?t=' + Date.now() : ''), fileTimeoutMs, false);
        if (sha1(buf) !== c.want) { log(`해시 불일치(발행 직후 서버 캐시 또는 손상) ${c.rel}${attempt ? '' : ' — 한 번 더'}`); await new Promise((r) => setTimeout(r, 800)); continue; }
        fs.mkdirSync(path.dirname(c.tmp), { recursive: true });
        fs.writeFileSync(c.tmp, buf);
        ok = true;
      } catch (e) { log(`다운로드 실패 ${c.rel}: ${e.message}`); }
    }
    if (!ok) { failed++; break; }   // 하나라도 못 받으면 더 받지 않는다
  }
  if (failed) {
    dropStaged();
    log(`⚠ 업데이트 보류 — 새 파일을 전부 받지 못했습니다(발행 직후 서버가 아직 옛 파일을 보여 줄 수 있음 · 5분쯤 뒤 다시 켜면 됩니다). 지금 버전(${localPkg.version || '?'})은 그대로 온전합니다.`);
    return { updated: 0, failed, reason: 'failed', from: localPkg.version, to: manifest.version };
  }
  // 🛒 판매판 매니페스트를 받았다(Worker 가 회원으로 판정) → 이 설치본을 판매판으로 표시한다(core/edition 이 읽는다) · 로이판 매니페스트(edition 없음)는 건드리지 않는다
  const toMember = gate.served === 'member';
  if (toMember && localEdition !== 'member') {
    try { fs.writeFileSync(path.join(appDir, 'edition.json'), JSON.stringify({ edition: 'member' }) + '\n'); log('🛒 판매판으로 표시(edition.json)'); }
    catch (e) { log('edition.json 쓰기 실패: ' + e.message); }
  }
  const lastOf = (rel) => (rel === 'package.json' ? 2 : rel === 'renderer/dist/index.html' ? 1 : 0);
  let updated = 0;
  for (const c of changed.slice().sort((x, y) => lastOf(x.rel) - lastOf(y.rel))) {
    try { fs.renameSync(c.tmp, c.dest); updated++; }   // 같은 볼륨 → 원자적 교체
    catch (e) { failed++; log(`교체 실패 ${c.rel}: ${e.message}`); }
  }

  // 오래된 렌더러 에셋(이전 빌드 해시 파일) 정리 — **모든 교체가 끝난 뒤에만**, manifest 에 없는 dist/assets 파일 삭제
  if (!failed) {
    try {
      const assetsDir = path.join(appDir, 'renderer', 'dist', 'assets');
      if (fs.existsSync(assetsDir)) {
        const keep = new Set(
          Object.keys(manifest.files)
            .filter((f) => f.startsWith('renderer/dist/assets/'))
            .map((f) => f.split('/').pop())
        );
        for (const f of fs.readdirSync(assetsDir)) {
          if (!keep.has(f)) { try { fs.unlinkSync(path.join(assetsDir, f)); } catch (_) {} }
        }
      }
    } catch (_) {}
  }

  // 🛒 판매판에서 빠진 로이 전용 기능 파일(manifest.remove)을 지운다 — 교체가 다 끝난 뒤에만 · 판매판 파일 목록에 있는 것·설치폴더 밖은 건드리지 않는다
  if (!failed && toMember && Array.isArray(manifest.remove)) {
    let n = 0;
    for (const rel of manifest.remove) {
      const r = String(rel || '');
      if (!r || r.includes('..') || path.isAbsolute(r) || manifest.files[r]) continue;
      try { const f = path.join(appDir, r.split('/').join(path.sep)); if (fs.existsSync(f)) { fs.unlinkSync(f); n++; } } catch (_) {}
    }
    if (n) log(`🛒 판매판에 없는 파일 ${n}개를 지웠습니다`);
  }

  if (updated === 0 && failed === 0) { log(`최신 상태 (${localPkg.version || '?'})`); return { updated: 0, failed: 0, reason: 'same', from: localPkg.version, to: manifest.version }; }
  if (updated === 0 && failed > 0) { log(`업데이트 실패 ${failed}건 — 현재 버전 유지`); return { updated: 0, failed, reason: 'failed', from: localPkg.version, to: manifest.version }; }
  log(`✅ 업데이트 적용: ${updated}개 파일 (v${localPkg.version} → v${manifest.version}${failed ? `, 실패 ${failed}` : ''})`);
  return { updated, failed, reason: 'applied', from: localPkg.version, to: manifest.version };
}

module.exports = { applyUpdates, fetchManifest, localPackage, editionGate };
