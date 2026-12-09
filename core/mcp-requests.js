'use strict';
/**
 * mcp-requests.js — 🤖 Claude 요청(MCP 2단계 · v1.0.78) 판정·기록·하루 상한 한 곳
 *   기획 docs/기획_MCP연결_2026-12-09.md §4·§7 · 로이 2026-12-09 「하루 유료 상한 10달러 · 언제든 조절 · 0 이면 유료 전부 거절」
 *
 *   · 설정  = `~/.priming-maker/mcp/settings.json` { dailyCapUsd } — ⚙ 설정 → 🖧 서버 → 🤖 Claude 연결 칸만 바꾼다.
 *             ⛔ MCP 통로(core/mcp-bridge)에는 바꾸는 요청을 두지 않는다(Claude 가 스스로 한도를 올리는 길이 없게 · test:mcp 가 센다).
 *             읽을 때마다 파일을 다시 읽는다(바꾸면 바로 반영 · 기억하지 않는다).
 *   · 기록  = `~/.priming-maker/mcp/requests/<id>.json` 요청 하나 = 파일 하나(누가·언제·얼마·허락/거절).
 *   · 하루  = KST 자정 경계 · 「쓴 돈」 = 그날 허락(또는 무료로 바로 넣은)된 요청의 **어림 금액 합**(허락하는 순간 그날 몫으로 잡는다).
 *   · 밤    = KST 23:00~07:00 은 유료 요청을 받지 않는다(사람이 허락 창을 볼 수 없는 시간 — 30분 기다림이 늘 거절로 끝난다).
 *   · 값을 모르면(요금 정보 없는 엔진) 유료로 보고 막는다(fail-closed).
 *   ⚠ Node 전용(main) — 렌더러 번들에 넣지 않는다 · npm 의존성 없음.
 * 테스트: test/mcp-requests.test.js · test/mcp.smoke.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_CAP_USD = 10;          // 로이 2026-12-09 — 롱폼 하루 10달러(쇼츠는 따로 10달러)
const MAX_CAP_USD = 1000;            // 칸에 넣을 수 있는 가장 큰 값(오타로 0 을 여러 개 붙이는 것을 막는다)
const APPROVAL_MS = 30 * 60 * 1000;  // 허락 창 무응답 = 30분 뒤 거절(로이 ④)
const NIGHT = { from: 23, to: 7 };   // KST — 이 시간엔 유료 요청 거절
const KST_MS = 9 * 3600e3;

function homeDir() { return process.env.PM_MCP_HOME || path.join(os.homedir(), '.priming-maker', 'mcp'); }
const settingsFile = () => path.join(homeDir(), 'settings.json');
const reqDir = () => path.join(homeDir(), 'requests');

function _writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function _readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (_) { return null; } }

// ── 시각(KST) ──
const kstDay = (ms = Date.now()) => new Date(ms + KST_MS).toISOString().slice(0, 10);
const kstHour = (ms = Date.now()) => new Date(ms + KST_MS).getUTCHours();
const kstStamp = (ms = Date.now()) => new Date(ms + KST_MS).toISOString().replace('T', ' ').slice(0, 19);
const isNight = (ms = Date.now()) => { const h = kstHour(ms); return h >= NIGHT.from || h < NIGHT.to; };

// ── 설정 ──
function normCap(v) {
  const n = typeof v === 'string' ? Number(v.trim()) : Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(MAX_CAP_USD, Math.round(n * 100) / 100);
}
function loadSettings() {
  const j = _readJson(settingsFile()) || {};
  const cap = j.dailyCapUsd == null ? DEFAULT_CAP_USD : normCap(j.dailyCapUsd);
  return { dailyCapUsd: cap == null ? 0 : cap };   // 파일이 망가졌으면 0(= 유료 전부 거절 · fail-closed)
}
/** 화면(⚙ 설정)에서만 부른다 — ⛔ MCP 통로에서 부르지 않는다 */
function saveSettings(patch = {}) {
  const cap = normCap(patch.dailyCapUsd);
  if (cap == null) throw new Error('하루 상한은 0 이상의 숫자(달러)여야 합니다');
  const cur = _readJson(settingsFile()) || {};
  _writeJson(settingsFile(), { ...cur, dailyCapUsd: cap, savedAt: kstStamp() });
  return loadSettings();
}

// ── 요청 기록 ──
const ID_RE = /^r\d{6}-\d{6}-[0-9a-f]{4}$/;
function newId(ms = Date.now()) {
  const s = new Date(ms + KST_MS).toISOString();
  return `r${s.slice(2, 4)}${s.slice(5, 7)}${s.slice(8, 10)}-${s.slice(11, 13)}${s.slice(14, 16)}${s.slice(17, 19)}-${crypto.randomBytes(2).toString('hex')}`;
}
const isId = (id) => ID_RE.test(String(id || ''));
function saveReq(rec) { if (!isId(rec.id)) throw new Error('요청 번호 꼴이 아닙니다'); _writeJson(path.join(reqDir(), rec.id + '.json'), rec); return rec; }
function loadReq(id) { return isId(id) ? _readJson(path.join(reqDir(), id + '.json')) : null; }
function listReqs() {
  let fsn = [];
  try { fsn = fs.readdirSync(reqDir()).filter((f) => /^r\d{6}-\d{6}-[0-9a-f]{4}\.json$/.test(f)); } catch (_) {}
  return fsn.map((f) => _readJson(path.join(reqDir(), f))).filter(Boolean);
}
/** 그날(KST) 잡힌 돈 = charged 가 찍힌 요청의 어림 합 */
function spentOn(day = kstDay(), list = listReqs()) {
  return Math.round(list.filter((r) => r && r.charged && r.chargedDay === day).reduce((a, r) => a + (Number(r.usd) || 0), 0) * 10000) / 10000;
}
function budget(now = Date.now()) {
  const { dailyCapUsd } = loadSettings();
  const day = kstDay(now), spent = spentOn(day);
  return { day, capUsd: dailyCapUsd, spentUsd: spent, remainingUsd: Math.max(0, Math.round((dailyCapUsd - spent) * 10000) / 10000), night: isNight(now), nightRule: `KST ${NIGHT.from}:00~0${NIGHT.to}:00 유료 요청 거절` };
}

// ── 비용 어림 ──
//   단가 = core/media-cost(이미지·영상 · kie 는 core/kie-models 표 · 1크레딧 = $0.005) · tts/tts-engines(음성 요금표) — 새 단가를 여기에 두지 않는다.
//   counts = { img, vid, ttsChars, ttsSec? } · engines = { image, video } (inbox.autoItemOpts 가 정한 그 채널 값)
function estimate({ preset, engines = {}, counts = {} } = {}) {
  const MC = require('./media-cost');
  const EM = require('./engine-migrate');
  const TE = require('../tts/tts-engines');
  const lines = [], unknown = [];
  let usd = 0;
  const img = Math.max(0, counts.img | 0), vid = Math.max(0, counts.vid | 0), chars = Math.max(0, counts.ttsChars | 0);
  // 그림
  if (img) {
    const e = String(engines.image || '');
    const u = EM.isLocalQwen(e) ? { kind: 'local', usd: 0, label: '로컬 Qwen-Image(이 PC GPU · 무료)' } : MC.imageUnit(e, false);
    if (u.kind === 'unknown' || u.usd == null) unknown.push(`그림 ${img}장 — ${e || '도구 없음'} 요금 정보 없음`);
    else { usd += u.usd * img; lines.push({ what: '그림', n: img, unitUsd: u.usd, usd: u.usd * img, label: u.label }); }
  }
  // 영상
  if (vid) {
    const e = String(engines.video || 'none');
    const u = MC.videoUnit(e, false);
    if (u) {
      if (u.kind === 'unknown' || u.usd == null) unknown.push(`영상 ${vid}편 — ${e} 요금 정보 없음`);
      else { usd += u.usd * vid; lines.push({ what: '영상', n: vid, unitUsd: u.usd, usd: u.usd * vid, label: u.label }); }
    }
  }
  // 음성
  if (chars) {
    const id = TE.resolveEngine(preset || null);
    const cv = TE.channelVoice(preset || null);
    const u = TE.estimateUsd(id, cv.model, chars, counts.ttsSec || null);
    if (u == null) unknown.push(`음성 ${chars}자 — ${id} 요금 정보 없음`);
    else { usd += u; lines.push({ what: '음성', n: chars, unitUsd: null, usd: u, label: TE.priceLine(id, cv.model) }); }
  }
  usd = Math.round(usd * 10000) / 10000;
  return { usd, lines: lines.map((l) => ({ ...l, usd: Math.round(l.usd * 10000) / 10000 })), unknown, paid: usd > 0 || unknown.length > 0 };
}

/**
 * 판정 — { kind:'render'|'upload', est, uploads, now, budget } →
 *   { action:'reject', reason, detail } | { action:'ask', why:[…] } | { action:'run' }
 *   · 유료(또는 값 모름) → 밤이면 거절 · 값 모름이면 거절 · 상한 넘으면 거절 · 아니면 허락 창
 *   · 업로드(밖으로 나간다) → 언제나 허락 창(돈이 안 들어 밤·상한은 보지 않는다)
 *   · 둘 다 아니면 바로(무료 작업 · 로이 ③)
 */
function judge({ kind = 'render', est = null, uploads = false, now = Date.now(), budget: b = null } = {}) {
  const why = [];
  if (kind === 'upload') return { action: 'ask', why: ['유튜브에 올림'] };
  const e = est || { usd: 0, unknown: [], paid: false };
  if (e.paid) {
    const bb = b || budget(now);
    if (isNight(now)) return { action: 'reject', reason: 'night', detail: `밤(${bb.nightRule})이라 유료 요청을 받지 않습니다 — 07:00 뒤에 다시 요청하세요` };
    if (e.unknown && e.unknown.length) return { action: 'reject', reason: 'unknownCost', detail: '요금을 셀 수 없어 유료로 보고 막았습니다: ' + e.unknown.join(' · ') };
    if (!(bb.capUsd > 0)) return { action: 'reject', reason: 'cap', detail: '하루 상한이 0 달러입니다(⚙ 설정 → 🖧 서버 → 🤖 Claude 연결)' };
    if (bb.spentUsd + e.usd > bb.capUsd + 1e-9) return { action: 'reject', reason: 'cap', detail: `하루 상한 $${bb.capUsd} 을 넘습니다 — 오늘 $${bb.spentUsd} 잡힘 + 이번 약 $${e.usd} (남은 $${bb.remainingUsd})` };
    why.push(`유료 약 $${e.usd}`);
  }
  if (uploads) why.push('만든 뒤 유튜브에 올림(채널에 업로드채널이 있음)');
  return why.length ? { action: 'ask', why } : { action: 'run' };
}

const REASON_KO = { night: '밤 시간 유료 거절', unknownCost: '요금을 셀 수 없음', cap: '하루 상한 초과', denied: '로이가 거절', timeout: '30분 동안 답이 없어 거절', expired: '허락 창이 닫힌 채 앱이 다시 켜짐', check: '조건 미달', error: '오류' };

module.exports = {
  DEFAULT_CAP_USD, MAX_CAP_USD, APPROVAL_MS, NIGHT, REASON_KO,
  homeDir, settingsFile, reqDir, kstDay, kstHour, kstStamp, isNight,
  normCap, loadSettings, saveSettings, newId, isId, saveReq, loadReq, listReqs, spentOn, budget, estimate, judge,
};
