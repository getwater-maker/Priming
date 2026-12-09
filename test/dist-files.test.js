#!/usr/bin/env node
/**
 * test/dist-files.test.js — 설치본에 담을 파일 = 매니페스트 허용 목록(v1.0.76 · 2026-12-09 1.2GB 설치본 사고).
 *   소스 검사 + 허용 목록 계산만(실제 electron-builder 빌드는 하지 않는다 — 10분 · 1GB+).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
ok(/node scripts\/dist-studio\.js/.test(pkg.scripts.dist) && !/electron-builder/.test(pkg.scripts.dist), 'npm run dist = dist-studio.js(허용 목록) — electron-builder 를 「전부 + 제외」로 직접 부르지 않는다');
const DS = fs.readFileSync(path.join(ROOT, 'scripts', 'dist-studio.js'), 'utf8');
ok(/gen-manifest\.js'\), '--out'/.test(DS) && /cfg\.files = \[\.\.\.files, 'update-manifest\.json', 'node_modules\/\*\*\/\*'\]/.test(DS), 'dist-studio: files = 로이판 매니페스트 목록 + update-manifest.json + node_modules');
ok(/허용 목록 밖 항목이 섞였습니다/.test(DS) && /win-unpacked/.test(DS), 'dist-studio: 다 만든 뒤 resources/app 맨 위 항목을 다시 검사');
ok(/'status', '--porcelain'/.test(DS) && /커밋 안 된 것/.test(DS) && /--allow-dirty/.test(DS), 'dist-studio: 담을 파일 중 커밋 안 된 것이 있으면 멈춘다');
ok(!/--publish', 'always'/.test(DS) && /'--publish', 'never'/.test(DS), 'dist-studio: 게시하지 않는다');
const DM = fs.readFileSync(path.join(ROOT, 'scripts', 'dist-member.js'), 'utf8');
ok(/cfg\.files = \[\.\.\.memberFiles, 'node_modules\/\*\*\/\*'\]/.test(DM), '판매판도 허용 목록(변함없음)');
for (const g of ['!.claude/**', '!lora-dataset-clean/**', '!_*/**', '!video/**', '!*.vrew']) ok(pkg.build.files.includes(g), 'build.files 두 번째 방어: ' + g);

// 📁 설치 위치 = Programs\Priming_Longform(v1.0.79) — 이미 깔린 PC 도 옮기려면 initMultiUser 뒤(customInit)에서 덮어써야 한다
const NSH = fs.readFileSync(path.join(ROOT, 'scripts', 'installer.nsh'), 'utf8');
ok(pkg.build.nsis && pkg.build.nsis.include === 'scripts/installer.nsh', 'build.nsis.include = scripts/installer.nsh');
ok(/!macro customInit[\s\S]*StrCpy \$INSTDIR "\$LocalAppData\\Programs\\Priming_Longform"[\s\S]*!macroend/.test(NSH) && /GetParameter\} \$R0 "D" ""/.test(NSH), 'installer.nsh: customInit 이 /D 없으면 $LocalAppData\\Programs\\Priming_Longform');
const TPL = path.join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'installer.nsi');
if (fs.existsSync(TPL)) { const t = fs.readFileSync(TPL, 'utf8'); ok(t.indexOf('insertmacro initMultiUser') > 0 && t.indexOf('insertmacro initMultiUser') < t.indexOf('insertmacro customInit'), 'electron-builder 틀: customInit 이 initMultiUser(옛 InstallLocation 읽기) 뒤 — 판이 바뀌면 다시 본다'); }
ok(/if \(cfg\.nsis\) delete cfg\.nsis\.include/.test(DM.slice(DM.indexOf('if (PREVIEW)'), DM.indexOf('} else {', DM.indexOf('if (PREVIEW)')))), '판매판 미리보기는 설치 위치 규칙을 빼고 priming-member-preview 그대로');
const MAIN = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
ok(/app\.isPackaged && !process\.env\.PM_UI_SMOKE && !process\.env\.PM_HEADLESS\) \{\s*try \{ fs\.writeFileSync\(path\.join\(os\.homedir\(\), '\.priming-maker', 'app-exe\.json'\)/.test(MAIN), 'main: 설치본만 ~/.priming-maker/app-exe.json 에 실행 파일 위치를 쓴다(자동 넘김이 읽는다)');

// 허용 목록 계산 — 저장소 밖 작업 폴더가 하나도 없어야 한다
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'priming-distfiles-'));
try {
  const out = path.join(tmp, 'm.json');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'gen-manifest.js'), '--out', out], { cwd: ROOT, stdio: 'pipe' });
  const files = Object.keys(JSON.parse(fs.readFileSync(out, 'utf8')).files);
  const tops = new Set(files.map((f) => f.split('/')[0]));
  const bad = [...tops].filter((t) => /^(\.claude|lora-dataset|_|video$|test$|dist$|output$|node_modules$)/.test(t) || /\.vrew$/i.test(t));
  ok(files.length > 100 && bad.length === 0, `허용 목록 ${files.length}개 · 맨 위 ${tops.size}개 — 작업 폴더 섞임 ${bad.length ? bad.join(',') : '없음'}`);
  ok(files.includes('main.js') && files.includes('bootstrap.js') && files.some((f) => f.startsWith('renderer/dist/')), '허용 목록에 main.js · bootstrap.js · renderer/dist');
  ok(!files.some((f) => /^assets\/fonts\/book\/(?!(NotoSerifKR-|HanjaSerif-|CrimsonText-))/.test(f)), '허용 목록에 부크크·라이선스 제외 책 글꼴 없음');
} finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }

console.log(fail ? `\n❌ dist-files ${pass}/${pass + fail}` : `\n✅ dist-files ${pass}/${pass} 통과`);
process.exit(fail ? 1 : 0);
