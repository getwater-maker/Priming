'use strict';
/**
 * 🔎 글 속 영상 찾기(v1.0.71) — 카페·블로그 글에 끼워 넣은 영상의 진짜 주소를 고른다. 순수 함수만(창·네트워크 없음).
 * 🔑 main `dl-find-embed` 가 로그인 가능한 창으로 글을 열고, 그 창의 모든 프레임 주소(framesInSubtree)를 여기로 넘긴다.
 *    페이지 안에서 스크립트를 돌리지 않는다 — 프레임 주소만 본다.
 * 실측(2026-12-06): 네이버 카페 글 = 카페 글 iframe(ca-fe) 안에 `https://player.vimeo.com/video/1252799228?app_id=122963`.
 */

const VIMEO_PLAYER_RE = /^https?:\/\/player\.vimeo\.com\/video\/(\d+)/i;
const YT_EMBED_RE = /^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?#/]|$)/i;

/** 프레임 주소 하나 → 받을 주소(없으면 null). 비메오는 비공개 링크 열쇠 `h` 만 남기고 나머지 꼬리(app_id 등)는 뗀다. */
function embedOf(frameUrl, extra) {
  const s = String(frameUrl || '');
  let m = s.match(VIMEO_PLAYER_RE);
  if (m) {
    let h = '';
    try { h = new URL(s).searchParams.get('h') || ''; } catch (_) {}
    return { key: 'vimeo:' + m[1], url: `https://player.vimeo.com/video/${m[1]}` + (/^[0-9a-f]+$/i.test(h) ? `?h=${h}` : '') };
  }
  m = s.match(YT_EMBED_RE);
  if (m) return { key: 'yt:' + m[1], url: `https://www.youtube.com/watch?v=${m[1]}` };
  // 🧪 E2E 만 쓰는 추가 무늬(PM_UI_SMOKE · 127.0.0.1 가짜 플레이어) — main 이 시험 때만 넘긴다
  if (extra && extra.test(s)) return { key: 'x:' + s, url: s };
  return null;
}

/** 프레임 주소 목록 → 받을 주소 목록(처음 나온 순서 · 같은 영상은 한 번). */
function pickEmbeds(frameUrls, extra) {
  const seen = new Set();
  const out = [];
  for (const u of frameUrls || []) {
    const e = embedOf(u, extra);
    if (!e || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(e.url);
  }
  return out;
}

/** 열 글 주소 — http·https 만. 사람 말로 거절한다. */
function pageUrlOf(value) {
  const s = String(value || '').trim();
  let u = null;
  try { u = new URL(s); } catch (_) {}
  if (!u || !['http:', 'https:'].includes(u.protocol)) throw new Error('영상이 있는 글 주소(http… 로 시작)를 「🌐 영상이 있던 페이지」 칸이나 주소 칸에 넣으세요');
  return u.href;
}

module.exports = { embedOf, pickEmbeds, pageUrlOf, VIMEO_PLAYER_RE, YT_EMBED_RE };
