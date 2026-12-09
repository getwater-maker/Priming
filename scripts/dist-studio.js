#!/usr/bin/env node
/**
 * scripts/dist-studio.js — 🏠 로이판 설치본 만들기(v1.0.76 · `npm run dist`).
 *
 *   담을 파일 = **로이판 매니페스트의 파일 목록 그대로**(허용 목록) + node_modules + update-manifest.json.
 *   - 예전 `build.files` = 「전부(**\/*) + 몇 개 제외」 방식이라 저장소 폴더의 작업 파일이 통째로 섞였다
 *     (2026-12-09 v1.0.75 빌드 1.2GB — `.claude`(작업트리 사본 · settings.local.json) 4.5GB · lora-dataset-clean 2.2GB ·
 *      _실험 · _효과샘플 · _홍보자료 · _벤치 · video · 샘플.vrew). 판매판(scripts/dist-member.js · v1.0.27)이 이미 같은 사고로 이 방식이 됐다.
 *   - 라이트 업데이트가 받는 파일과 설치본이 같아진다(시험·문서 일부·scripts·라이선스 때문에 뺀 책 글꼴은 설치본에도 없다).
 *   - 다 만든 뒤 `dist/win-unpacked/resources/app` 맨 위 항목이 허용 목록 안인지 다시 본다(⛔ 섞였으면 실패 — 그 설치 파일을 나눠 주지 말 것).
 *   ⛔ 게시(--publish)하지 않는다.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const cfg = JSON.parse(JSON.stringify(pkg.build));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'priming-dist-studio-'));
try {
  const manOut = path.join(tmp, 'studio-manifest.json');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'gen-manifest.js'), '--out', manOut], { cwd: ROOT, stdio: 'inherit' });
  const files = Object.keys(JSON.parse(fs.readFileSync(manOut, 'utf8')).files);
  if (files.length < 100) throw new Error('매니페스트 파일 수가 이상합니다: ' + files.length);
  // 🧹 커밋된 것만 설치본으로 — 담을 파일 중 커밋 안 된 것(다른 세션이 고치는 중 · 새 파일)이 있으면 멈춘다
  //   (v1.0.76 첫 빌드에 다른 세션의 미커밋 mcp/·core/edition.js 가 섞였다). 일부러 담을 땐 `--allow-dirty`.
  if (!process.argv.includes('--allow-dirty')) {
    const st = execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0').filter(Boolean).map((l) => l.slice(3));
    const inList = new Set(files);
    const dirty = st.filter((f) => inList.has(f) || inList.has(f.replace(/\/$/, '')));
    if (dirty.length) throw new Error(`설치본에 담을 파일 중 커밋 안 된 것 ${dirty.length}개 — ${dirty.slice(0, 8).join(', ')}${dirty.length > 8 ? ' …' : ''} (커밋한 뒤 다시 · 일부러면 --allow-dirty)`);
  }
  cfg.files = [...files, 'update-manifest.json', 'node_modules/**/*'];
  const tmpCfg = path.join(tmp, 'builder.json');
  fs.writeFileSync(tmpCfg, JSON.stringify(cfg, null, 2));
  execFileSync('npx', ['electron-builder', '--win', 'nsis', '--x64', '--publish', 'never', '--config', JSON.stringify(tmpCfg)], { cwd: ROOT, stdio: 'inherit', shell: true });

  // 🔎 담긴 맨 위 항목 검사 — 허용 목록의 맨 위 이름 + node_modules · package.json 만
  const top = new Set(['node_modules', 'package.json', 'update-manifest.json', ...files.map((f) => f.split('/')[0])]);
  const appDir = path.join(ROOT, cfg.directories && cfg.directories.output || 'dist', 'win-unpacked', 'resources', 'app');
  const extra = fs.readdirSync(appDir).filter((n) => !top.has(n));
  if (extra.length) throw new Error('설치본에 허용 목록 밖 항목이 섞였습니다 — ' + extra.join(', '));
  console.log(`🏠 로이판 설치본 → ${cfg.directories && cfg.directories.output || 'dist'}/ (담은 파일 ${files.length}개 + node_modules)`);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
}
