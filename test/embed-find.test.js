'use strict';
// 🔎 글 속 영상 찾기(v1.0.71) — core/embed-find 원문 함수 실행
const EF = require('../core/embed-find');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (기대 ${JSON.stringify(b)} / 실제 ${JSON.stringify(a)})`);

console.log('[1] 프레임 주소 → 받을 주소');
// 실측(2026-12-06) 네이버 카페 글의 프레임 목록 그대로
const CAFE = [
  'https://cafe.naver.com/f-e/cafes/31807152/articles/362?boardtype=L&menuid=25',
  'about:blank',
  'https://cafe.naver.com/ca-fe/cafes/31807152/articles/362?menuid=25&referrerAllArticles=false&boardtype=L&fromNext=true',
  'https://player.vimeo.com/video/1252799228?app_id=122963',
  'https://player.vimeo.com/video/1252799228?app_id=122963&autoplay=1',
];
eq(EF.pickEmbeds(CAFE), ['https://player.vimeo.com/video/1252799228'], '🔑 카페 글에서 비메오 플레이어 주소 하나만(꼬리 app_id 는 뗀다 · 같은 영상은 한 번)');
eq(EF.embedOf('https://player.vimeo.com/video/76979871?h=8272103f6e&app_id=1').url, 'https://player.vimeo.com/video/76979871?h=8272103f6e', '비공개 링크 열쇠 h 는 남긴다(없으면 받을 수 없다)');
eq(EF.embedOf('https://www.youtube-nocookie.com/embed/oKRJ0kiHHLw?rel=0').url, 'https://www.youtube.com/watch?v=oKRJ0kiHHLw', '유튜브 끼워 넣기도 보통 주소로');
eq(EF.pickEmbeds(['https://cafe.naver.com/x', 'https://www.youtube.com/watch?v=abc']), [], '판정력: 글·보통 페이지 주소는 영상으로 치지 않는다');
eq(EF.pickEmbeds(['https://player.vimeo.com/video/1', 'https://player.vimeo.com/video/2']), ['https://player.vimeo.com/video/1', 'https://player.vimeo.com/video/2'], '영상이 둘이면 둘 다(나온 순서)');
eq(EF.pickEmbeds(['http://127.0.0.1:5/video/9']), [], '판정력: 시험용 무늬는 넘겨줄 때만');
eq(EF.pickEmbeds(['http://127.0.0.1:5/video/9'], /^http:\/\/127\.0\.0\.1:\d+\/video\/\d+$/), ['http://127.0.0.1:5/video/9'], '시험용 무늬를 넘기면 잡는다');

console.log('[2] 열 글 주소');
eq(EF.pageUrlOf(' https://cafe.naver.com/f-e/cafes/1/articles/2 '), 'https://cafe.naver.com/f-e/cafes/1/articles/2', '앞뒤 공백을 떼고 연다');
let bad = null; try { EF.pageUrlOf('javascript:alert(1)'); } catch (e) { bad = e.message; }
ok(bad && /글 주소/.test(bad), '판정력: http·https 밖은 열지 않고 사람 말로 거절');
bad = null; try { EF.pageUrlOf(''); } catch (e) { bad = e.message; }
ok(!!bad, '빈 값 거절');

console.log('[3] main 연결(소스)');
const fs = require('fs'), path = require('path');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
ok(/ipcMain\.handle\('dl-find-embed'/.test(main) && /dlFindEmbed:/.test(pre), 'IPC dl-find-embed · preload dlFindEmbed');
ok(/fromPartition\('persist:dl-embed'\)/.test(main), '🔒 전용 저장 공간(앱 쿠키와 섞지 않는다)');
ok(/setPermissionRequestHandler\(\(_wc, _perm, cb\) => cb\(false\)\)/.test(main) && /will-download', \(ev\) => ev\.preventDefault\(\)/.test(main), '🔒 권한 요청·다운로드 거절');
const blk = main.slice(main.indexOf("ipcMain.handle('dl-find-embed'"), main.indexOf("ipcMain.handle('ytdlp-update'"));
ok(blk.length > 0 && !/executeJavaScript/.test(blk), '🔒 페이지 안에서 스크립트를 돌리지 않는다(프레임 주소만)');
ok(/sandbox: true/.test(blk) && /nodeIntegration: false/.test(blk), '🔒 창은 sandbox · node 없음');

console.log(`\n결과: ${pass} 통과 / ${fail} 실패\n`);
process.exit(fail ? 1 : 0);
