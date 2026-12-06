'use strict';

/**
 * gen-manifest.js — light-updater 용 update-manifest.json 생성.
 *   앱 런타임 파일(JS/JSON/HTML/CSS/dist/아이콘 등)의 sha1 목록 + 버전 + deps 해시.
 *   node_modules·소스·산출물·대용량 정적자산은 제외 (light-updater.js 의 제외 정책과 일치).
 *
 * 사용: vite build 후 `node scripts/gen-manifest.js` (= npm run update:publish).
 *   생성된 update-manifest.json + 변경 파일들을 git commit + push 하면 클라이언트가 변경분만 받음.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// 🏠🛒 판(v1.0.26 · docs/판나누기-설계.md) — 기본 = 로이판(update-manifest.json · 지금 그대로).
//   `--edition member --out <파일>` = 판매판 매니페스트: core/edition 의 로이 전용 파일 + 내부 문서(docs·CLAUDE.md·AGENTS.md·tools)를 뺀다
//   (「📘 대본 작성 기준」은 앱이 쓰므로 보낸다) · `edition`·`source`(이 로이판 커밋 — 기록용)·`remove`(예전 로이판 기능 파일 — 업데이터가 지운다)를 싣는다.
//   v1.0.38(저장소 분리 · 로이 2026-11-05): 판매판 매니페스트는 **판매판 저장소의 update-manifest.json** 이 된다(scripts/export-member.js 가 옮긴다)
//   → ref 고정 없음(저장소 자체가 승격본) · ⛔ 로이판 저장소에 update-manifest.member.json 을 새로 쓰지 않는다(그래서 --out 이 필수).
const _argv = process.argv.slice(2);
const _argOf = (k) => { const i = _argv.indexOf(k); if (i >= 0) return _argv[i + 1]; const e = _argv.find((a) => a.startsWith(k + '=')); return e ? e.slice(k.length + 1) : null; };
const EDITION = (_argOf('--edition') || 'studio').toLowerCase();
if (!['studio', 'member'].includes(EDITION)) { console.error('❌ --edition 은 studio 또는 member'); process.exit(1); }
if (EDITION === 'member' && !_argOf('--out')) { console.error('❌ 판매판 매니페스트는 --out <파일> 로만 만든다(판매판 저장소로 옮기는 일은 scripts/export-member.js)'); process.exit(1); }
const OUT = _argOf('--out') ? path.resolve(_argOf('--out')) : path.join(ROOT, 'update-manifest.json');   // --out = 판매판·시험용(임시 폴더)

// 폴더 단위 제외 (이름 일치) — 주의: 'dist' 는 여기 넣지 않는다(renderer/dist 는 포함해야 함).
// ⚠ '__pycache__' — 파이썬이 만드는 .pyc 는 인터프리터 버전마다 달라 매번 해시가 바뀐다(배포할 것이 아니다).
// ⚠ '.venv' 필수 — whiteboard/.venv 는 앱이 각 PC 에서 만드는 파이썬 가상환경(수백 MB)이다.
//   안 막으면 매니페스트에 섞여 GitHub 에 올라가고 **모든 PC 가 그걸 받는다**(위 미디어 제외와 같은 이유).
// ⚠ 'scripts' 는 이름만 보고 거르므로 whiteboard 의 파이썬 폴더를 'scripts' 로 두면 **조용히 배포에서 빠진다** → 'py' 로 둔 이유.
const EXCLUDE_DIR_NAMES = new Set(['node_modules', '.git', 'output', 'test', 'lora-dataset', 'scripts', 'kaggle-lora', 'qwen-design', '.venv', '__pycache__']);
// 상대경로(슬래시) 정규식 제외 — 대용량/정적/소스 + 루트 설치산출물 dist/
const EXCLUDE_REL = [
  /^dist\//,            // electron-builder 설치파일 산출물 (renderer/dist 는 제외 안 됨)
  /^renderer\/src\//,
  /^docs\/VrewLab\/vrew-화면\//,   // 문서용 캡처(webp) — 앱이 안 쓴다 · 옛 업데이터가 이진 파일을 텍스트로 해시해 업데이트가 막혔다(2026-10-25)
  /^tts\/omnivoice-backend\//,
  // 📝 다른 세션이 쓰는 중인 미커밋 문서 — 앱이 읽지 않는다 · 커밋 안 된 채 매니페스트에 섞이면 서버 404 로
  //   모든 PC 업데이트가 막힌다(2026-11-19 v1.0.66 발행 때 실제로 걸림 · 로이 지정으로 제외).
  /^docs\/Electron-인증서-설계\.md$/,
  /^docs\/알림_2\.0_로이의프라이밍_2026-11-05\.md$/,
  // 📝 요청서(회사·세션 사이 주고받는 문서)는 앱이 읽지 않는다 — 다른 세션이 고치다 커밋 안 한 채로 두는 일이 잦아,
  //   고친 내용 해시가 매니페스트에 섞이면 서버(커밋된 옛 내용)와 어긋나 모든 PC 업데이트가 보류된다(2026-12-07 v1.0.71 · 덧붙임5·기간선택가입).
  /^docs\/요청서_[^/]*\.md$/,
  // 출판용 폰트(56MB)만 제외한다. 🎬 유튜브 MP4 자막 폰트(assets/fonts/Pretendard-Bold.ttf · 2.4MB)는
  //   **배포해야 한다** — 예전엔 assets/fonts/ 전체를 막아서 아내 PC 에 폰트가 없으면 자막이 맑은 고딕으로 나간다.
  //   🔑 단 NotoSerifKR-·HanjaSerif-·CrimsonText-(영어 책 본문 · OFL · 로이 승인 2026-10-13) 로 시작하는 폴백 글꼴(합쳐 ~10MB)과 그 라이선스는 **배포한다** — 라이트 업데이트가 못 가져가면
  //   설치본엔 글꼴 파일이 없는데 @font-face 선언만 들어와 조용히 시스템 대체(고딕)로 보인다(삼국지 R15 · 2026-10-01). KoPub·나눔은 계속 제외.
  /^assets\/fonts\/book\/(?!(NotoSerifKR-|HanjaSerif-|CrimsonText-)|$)/,   // ⚠ `|$` — 폴더 자체(`book/`)는 제외하지 않는다(안 그러면 폴더째 건너뛰어 예외가 소용없다)
  // 프로젝트 루트에 임시로 둔 미디어(영상·음원)는 앱 파일이 아니므로 제외.
  //   ⚠ 안 막으면 mp3 하나만 놔둬도 매니페스트에 섞여 GitHub 에 올라가고 **모든 PC 가 수십MB 를 받는다.**
  //   dummy-tts.mp3(무음 더미)는 앱이 쓰므로 유지. 하위 폴더 미디어(vrew/dummy 등)는 영향 없음.
  //   🔴 **하위 폴더까지** 본다 — 예전엔 `^[^/]+\.mp4$` 라 루트만 걸러서, `video/` 에 둔 mp4 두 개(145MB)가
  //     매니페스트에 그대로 섞였다(2026-09-01 발견, 푸시 직전에 잡음).
  /(^|\/)(?!dummy-tts\.mp3$)[^/]+\.(mp3|mp4|wav|m4a|flac|ogg|aac|mov|mkv|webm|avi|m4v)$/i,
];
// 파일명/경로 제외 (_ 로 시작하는 스크래치/노트 파일 전부 제외)
//   📦 설치·압축 파일도 싣지 않는다 — 작업 폴더에 받아 둔 DadoendayunAuto-Setup-2.3.30.exe(커밋 안 됨)가 섞여 서버 404
//      → 모든 PC 의 업데이트가 「파일 1개를 받지 못했습니다」로 막혔다(2026-10-06, v0.7.19).
const EXCLUDE_FILE = [/\.(exe|msi|zip|7z|rar|dmg|iso)$/i, /\.map$/, /^_/, /\.vrew$/, /\.debug\.json$/, /^\./, /^update-manifest\.json$/, /^update-manifest\.member\.json$/];

// 바이너리 확장자 (.gitattributes 의 binary 선언과 일치) — EOL 정규화 안 함, 원본 바이트로 해시.
const BINARY_EXT = new Set(['.vbin', '.bin', '.mp3', '.wav', '.ttf', '.otf', '.ico', '.png', '.jpg', '.jpeg', '.webp', '.gif']);

function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }

// 텍스트 파일은 CRLF→LF 정규화 후 해시 — git(eol=lf)·raw.githubusercontent 가 LF 로 서빙하므로 일치 보장.
function normalizeLF(buf) {
  const out = Buffer.allocUnsafe(buf.length);
  let j = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0d && buf[i + 1] === 0x0a) continue; // CRLF 의 CR 제거
    out[j++] = buf[i];
  }
  return out.subarray(0, j);
}
function hashFile(abs, name) {
  const buf = fs.readFileSync(abs);
  const ext = path.extname(name).toLowerCase();
  return sha1(BINARY_EXT.has(ext) ? buf : normalizeLF(buf));
}

function walk(dir, rel, out) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    if (st.isDirectory()) {
      if (EXCLUDE_DIR_NAMES.has(name)) continue;
      if (EXCLUDE_REL.some((re) => re.test(r + '/'))) continue;
      walk(abs, r, out);
    } else {
      if (EXCLUDE_REL.some((re) => re.test(r))) continue;
      if (EXCLUDE_FILE.some((re) => re.test(name) || re.test(r))) continue;
      out[r] = hashFile(abs, name);
    }
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// 🔢 **버전 역행 차단** — 2026-08-21·22 에 두 번 났다(0.3.25→0.2.99, 0.3.26→0.3.0).
//   세션이 여러 개 도는 저장소에서 버전을 "내가 아는 값 + 1" 로 쓰면 이렇게 뒤로 간다.
//   코드는 멀쩡해도 로그의 「v0.x.x 시작」이 **어느 코드인지 못 가리키게** 되므로 여기서 막는다.
//   되돌리기가 정말 목적이면 ALLOW_VERSION_DOWNGRADE=1 을 붙여 실행한다.
function _verNum(v) {
  const p = String(v || '0').split('.').map((x) => parseInt(x, 10) || 0);
  return (p[0] || 0) * 1e6 + (p[1] || 0) * 1e3 + (p[2] || 0);
}
try {
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  if (prev && prev.version && _verNum(pkg.version) < _verNum(prev.version) && !process.env.ALLOW_VERSION_DOWNGRADE) {
    console.error(`\n❌ 버전이 거꾸로 갑니다: 지금 배포본 v${prev.version} → package.json v${pkg.version}`);
    console.error(`   package.json 의 version 을 v${prev.version} 보다 큰 값으로 올린 뒤 다시 실행하세요.`);
    console.error(`   (정말 되돌리려면: ALLOW_VERSION_DOWNGRADE=1 npm run update:publish)\n`);
    process.exit(1);
  }
} catch (_) { /* 첫 배포이거나 매니페스트가 없으면 검사 생략 */ }

const files = {};
walk(ROOT, '', files);

// 🙈 **git 이 무시하는 파일은 싣지 않는다** — 클라이언트는 raw.githubusercontent 에서 받는데 그런 파일은 GitHub 에 없다
//   → 앱을 켤 때마다 404 로 「다운로드 실패」가 쌓였다(usage-coach/ — .gitignore 14행, v0.5.41 무렵부터 섞임).
//   ⚠ ls-files(추적 목록)로 거르면 안 된다 — 방금 vite build 한 renderer/dist 새 에셋은 아직 커밋 전이라 빠진다.
//   check-ignore 는 추적 중인 파일을 무시 대상으로 보고하지 않는다(=기존 배포 파일에 영향 없음).
try {
  const cand = Object.keys(files);
  // -z: 한글 경로가 따옴표·8진수로 바뀌지 않게(core.quotePath) NUL 로 주고받는다.
  const out = execFileSync('git', ['check-ignore', '-z', '--stdin'], { cwd: ROOT, input: cand.join('\0') + '\0', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const ign = out.split('\0').filter(Boolean);
  for (const r of ign) delete files[r];
  if (ign.length) console.log(`git 무시 파일 ${ign.length}개 제외 (예: ${ign.slice(0, 3).join(', ')})`);
} catch (e) {
  // check-ignore 는 무시 대상이 하나도 없으면 종료코드 1 — 정상.
  if (!(e && e.status === 1)) console.warn('⚠ git check-ignore 실패 — 무시 파일 필터 없이 진행:', e && e.message);
}
const depsHash = sha1(Buffer.from(JSON.stringify(pkg.dependencies || {})));
let manifest = { version: pkg.version, deps: depsHash, files };
if (EDITION === 'member') {
  const ED = require('../core/edition');
  const kept = {}, removed = [];
  for (const [r, h] of Object.entries(files)) { if (ED.inEditionFile(r, 'member')) kept[r] = h; else removed.push(r); }
  // remove = 로이 전용 **기능 파일**만(문서는 지우지 않는다 — 예전 판이 받아 둔 문서는 앱이 읽지 않는다)
  const remove = removed.filter((r) => ED.fileFeature(r)).sort();
  let source = '';
  try { source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (_) {}
  manifest = { version: pkg.version, deps: depsHash, edition: 'member', source, remove, files: kept };
  console.log(`🛒 판매판: 로이판 ${Object.keys(files).length}개 중 ${removed.length}개 뺌(기능 파일 ${remove.length}) · 로이판 ${source.slice(0, 8)}`);
}
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 2));
console.log(`${path.basename(OUT)} 생성: v${pkg.version} · ${Object.keys(manifest.files).length}개 파일 · deps ${depsHash.slice(0, 8)}`);
