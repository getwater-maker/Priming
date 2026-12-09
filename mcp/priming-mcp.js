#!/usr/bin/env node
'use strict';
/**
 * mcp/priming-mcp.js — 🤖 「프라이밍 롱폼」 MCP 중계(stdio · v1.0.77 읽기 · v1.0.78 만들기와 허락 · 기획 docs/기획_MCP연결_2026-12-09.md)
 *
 *   Claude Code·Claude 데스크톱이 띄운다(연결 이름 `priming-longform`). 상태를 갖지 않는다.
 *     · 파일만 읽는 도구(앱이 꺼져 있어도 답함): longform_logs · longform_script_check · longform_inbox
 *     · 앱에 묻는 도구(core/mcp-bridge 통로): longform_status · queue · today · cost · make · upload · request · stop · reload — 꺼져 있으면 「꺼져 있음」만 알린다(⛔ 앱을 켜지 않는다)
 *       만들기·업로드의 허락·상한·밤 판정은 앱(core/mcp-requests)이 한다 — 이 중계는 상태 없이 넘기기만 한다(⛔ 상한을 바꾸는 도구를 두지 않는다)
 *   MCP 프로토콜(JSON-RPC 2.0 · 줄 단위)은 npm SDK 없이 직접 짠다(의존성이 바뀌면 라이트 업데이트가 막힌다).
 *   ⛔ stdout 에는 JSON-RPC 만 쓴다(사람 말은 stderr) · ⛔ Claude 로 나가는 로그는 core/log-scrub 을 거친다(Claude 도 바깥 서비스).
 *   시험용 덮어쓰기: PM_MCP_PIPE · PM_MCP_TOKEN_FILE(통로) · PM_MCP_LOG_DIR(로그 폴더) · PM_UI_SMOKE+PM_INBOX_HOME(받은 편지함)
 * 테스트: test/mcp.test.js · test/mcp.smoke.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BR = require(path.join(ROOT, 'core', 'mcp-bridge'));
const SERVER_NAME = 'priming-longform';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function appVersion() { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || ''; } catch (_) { return ''; } }
function kstNow() { return new Date(Date.now() + 9 * 3600e3); }
function kstDay(d = kstNow()) { return d.toISOString().slice(0, 10); }
function scrub(t) { try { return require(path.join(ROOT, 'core', 'log-scrub')).scrub(t); } catch (_) { return String(t); } }
const OFF_MSG = '프라이밍 롱폼 앱이 꺼져 있습니다 — 앱을 켜면 답합니다(Claude 는 앱을 켜지 않습니다).';

// ── 도구 ──────────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'longform_status',
    description: '프라이밍 롱폼 앱의 지금 상태: 켜져 있는지, 버전·판, 작업 중인지, 지금 만드는 대본과 단계(음성·그림·영상·출력)별 진행·남은 시간, 받은 편지함(자동 제작) 상태. 읽기만 한다.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    app: true,
  },
  {
    name: 'longform_queue',
    description: '프라이밍 롱폼 작업 순서(큐)에 있는 대본 목록: 대본마다 채널·상태·음성/그림/영상 진행 개수·마지막 제작 시각·업로드 상태·누가 넣었는지(로이/편지함). 읽기만 한다.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200, description: '최대 몇 편(기본 50)' } }, additionalProperties: false },
    app: true,
  },
  {
    name: 'longform_today',
    description: '오늘 작업할 대본: 채널마다 게시일(파일 이름의 날짜)이 오늘(KST) 이후인데 아직 만들지 않은 편, 패키징(제목·설명·태그·고정댓글·썸네일) 완료 여부와 빠진 것, 이미 큐에 있는지. 읽기만 한다.',
    inputSchema: { type: 'object', properties: { channel: { type: 'string', description: '이 채널만(채널 프리셋 이름 · 비우면 전부)' } }, additionalProperties: false },
    app: true,
  },
  {
    name: 'longform_cost',
    description: 'Claude 요청의 하루 유료 상한(달러)·오늘 잡힌 금액·남은 금액·밤 시간 여부를 읽는다. script 를 주면 그 대본을 지금 채널 설정대로 만들 때 드는 그림·영상·음성 어림 금액과, longform_make 를 부르면 어떻게 되는지(바로 / 허락 창 / 거절)도 알려 준다. 읽기만 한다 — 상한은 앱 ⚙ 설정에서 사람만 바꾼다.',
    inputSchema: { type: 'object', properties: { script: { type: 'string', description: '대본 .md 절대 경로(선택)' }, redo: { type: 'boolean', description: '고친 대본 다시 만들기 기준으로 볼지' } }, additionalProperties: false },
    app: true,
  },
  {
    name: 'longform_make',
    description: '대본 하나를 프라이밍 롱폼 작업큐에 넣어 만든다(받은 편지함 자동 제작과 같은 길 · 큐가 놀 때 그 채널 설정값으로). 돈이 들지 않으면 바로 넣고, 돈이 들거나(그림·영상·유료 음성) 유튜브에 올리는 채널이면 앱에 허락 창을 띄워 로이가 「허락」해야 시작한다(30분 무응답 = 거절). 밤(KST 23~07시)·하루 상한 초과·요금을 셀 수 없는 경우는 거절. 패키징이 끝나지 않았거나 이미 만든 대본도 거절(redo:true 면 고친 대본으로 다시). 곧바로 requestId 를 돌려주니 longform_request 로 상태를 본다.',
    inputSchema: { type: 'object', properties: { script: { type: 'string', description: '대본 .md 절대 경로' }, redo: { type: 'boolean', description: '이미 만든 대본을 고친 뒤 다시 만들기(옛 완성물은 _구판 으로 옮김)' } }, required: ['script'], additionalProperties: false },
    app: true, write: true, open: true,
  },
  {
    name: 'longform_upload',
    description: '이미 만든 MP4 를 그 채널의 유튜브에 올린다(다시 만들지 않는다). 언제나 앱 허락 창에서 로이가 「허락」해야 한다(30분 무응답 = 거절). requestId 를 돌려주니 longform_request 로 상태를 본다.',
    inputSchema: { type: 'object', properties: { script: { type: 'string', description: '대본 .md 절대 경로' } }, required: ['script'], additionalProperties: false },
    app: true, write: true, open: true,
  },
  {
    name: 'longform_request',
    description: 'longform_make·longform_upload 요청 하나의 지금 상태: 허락 기다림·거절(까닭)·받은 편지함 대기·만드는 중·끝(업로드 상태)·실패(까닭)와 어림 금액.',
    inputSchema: { type: 'object', properties: { requestId: { type: 'string', description: 'longform_make·upload 가 돌려준 requestId' } }, required: ['requestId'], additionalProperties: false },
    app: true,
  },
  {
    name: 'longform_stop',
    description: '프라이밍 롱폼 제작을 멈춘다. how="now" = 앱 머리의 ■ 중단과 같다(지금 단계를 마치는 대로 멈추고 받은 편 자동 제작도 보류) · how="afterItem" = ⏸ 이번 편까지만(만들던 대본은 끝까지).',
    inputSchema: { type: 'object', properties: { how: { type: 'string', enum: ['now', 'afterItem'] } }, required: ['how'], additionalProperties: false },
    app: true, write: true, destructive: true,
  },
  {
    name: 'longform_reload',
    description: '밖에서(Claude 세션 등) 고친 대본 .md 를 작업큐의 그 항목에 다시 읽힌다. 문장이 같은 그룹의 음성·그림은 이어받는다. 작업 중이면 미룬다. 큐에 없는 대본이면 아무것도 하지 않는다.',
    inputSchema: { type: 'object', properties: { script: { type: 'string', description: '대본 .md 절대 경로' } }, required: ['script'], additionalProperties: false },
    app: true, write: true,
  },
  {
    name: 'longform_script_check',
    description: '대본 .md 하나를 프라이밍 롱폼 파서로 읽어 점검한다(앱이 꺼져 있어도 된다): 문장·그룹 수, 🖼 이미지 프롬프트가 빈 그룹, 🟥 확인 안 된 경험 표시(있으면 만들기가 막힌다), 가리키는 문단을 못 찾은 🟥·🟨 표시, 화풍 줄, 아주 긴 문장. 파일을 고치지 않는다.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: '대본 .md 의 절대 경로' } }, required: ['path'], additionalProperties: false },
  },
  {
    name: 'longform_logs',
    description: '프라이밍 롱폼 로그(하루 한 파일 · KST)의 끝부분을 읽는다(앱이 꺼져 있어도 된다). 낱말 거르기·오류만 보기. API 키·이메일·사용자 폴더·유튜브 제목 같은 값은 가려서 돌려준다. 읽기만 한다.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (KST · 비우면 오늘)' },
        tail: { type: 'integer', minimum: 1, maximum: 2000, description: '끝에서 몇 줄(기본 200 · 거른 뒤 기준)' },
        grep: { type: 'string', description: '이 글자가 든 줄만(대소문자 무시)' },
        errorsOnly: { type: 'boolean', description: '오류·경고 줄만(✗ ❌ ⚠ 🐞 오류 실패 error)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'longform_inbox',
    description: '받은 편지함(1.0 자동 넘김 — 채널사업부가 놓는 제작 쪽지) 상태를 읽는다(앱이 꺼져 있어도 된다): 자동 제작 멈춤 여부, 받는 채널 목록, 새 쪽지·진행중·처리됨·거절(사유) 최근 목록, progress.json. 쪽지를 옮기거나 쓰지 않는다.',
    inputSchema: { type: 'object', properties: { recent: { type: 'integer', minimum: 1, maximum: 100, description: '칸마다 최근 몇 개(기본 20)' } }, additionalProperties: false },
  },
];

// ── 앱에 묻는 도구 ──
async function viaApp(method, params) {
  const r = await BR.call(method, params);
  if (r && r.off) return { running: false, summary: OFF_MSG };
  if (!r || !r.ok) throw new Error((r && r.error) || '앱이 답하지 못했습니다');
  return r.result;
}
async function toolStatus() {
  const r = await BR.call('status', {});
  if (r && r.off) return { running: false, version: appVersion(), summary: OFF_MSG };
  if (!r || !r.ok) throw new Error((r && r.error) || '앱이 답하지 못했습니다');
  return r.result;
}

// ── 로그 ──
const ERR_RE = /✗|❌|⚠|🐞|오류|실패|\berror\b|\bfail/i;
function logDir() { return process.env.PM_MCP_LOG_DIR || path.join(os.homedir(), '.shots-maker', 'logs'); }
function toolLogs(a = {}) {
  const date = a.date == null || a.date === '' ? kstDay() : String(a.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date 는 YYYY-MM-DD 꼴이어야 합니다');
  const tail = Math.max(1, Math.min(2000, Number.isFinite(+a.tail) ? Math.floor(+a.tail) : 200));
  const file = path.join(logDir(), date + '.log');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) {
    let days = [];
    try { days = fs.readdirSync(logDir()).map((f) => (f.match(/^(\d{4}-\d{2}-\d{2})\.log$/) || [])[1]).filter(Boolean).sort().reverse(); } catch (_) {}
    return { date, lines: [], total: 0, summary: `${date} 로그가 없습니다`, availableDates: days.slice(0, 10) };
  }
  let lines = text.split(/\r?\n/).filter((l) => l.length);
  const total = lines.length;
  if (a.errorsOnly) lines = lines.filter((l) => ERR_RE.test(l));
  if (a.grep) { const g = String(a.grep).toLowerCase(); lines = lines.filter((l) => l.toLowerCase().includes(g)); }
  const matched = lines.length;
  lines = scrub(lines.slice(-tail).join('\n')).split('\n');
  return { date, total, matched, shown: lines.length, lines, summary: `${date} 로그 ${total}줄 중 ${matched}줄${matched > lines.length ? `(끝 ${lines.length}줄만)` : ''}` };
}

// ── 대본 점검 ──
function toolScriptCheck(a = {}) {
  const p = String(a.path || '').trim();
  if (!p || !path.isAbsolute(p)) throw new Error('path 는 대본 .md 의 절대 경로여야 합니다');
  if (!/\.md$/i.test(p)) throw new Error('.md 파일이 아닙니다');
  if (!fs.existsSync(p)) throw new Error('파일이 없습니다: ' + p);
  const P = require(path.join(ROOT, 'core', 'pipeline'));
  const RM = require(path.join(ROOT, 'core', 'roy-marks'));
  const raw = fs.readFileSync(p, 'utf8');
  let parsed;
  try { parsed = P.parseScript(p); } catch (e) { return { ok: false, file: path.basename(p), problems: [{ kind: 'parse', text: '파싱 실패: ' + e.message }], summary: '대본을 읽지 못했습니다' }; }
  const problems = [];
  let sentences = 0, groups = 0, intro = 0, longS = 0, expOpen = 0, lost = 0, marksN = 0;
  const projects = parsed.projects || [];
  for (const pr of projects) {
    const ss = pr.sentences || [];
    sentences += ss.length;
    groups += (pr.groups || []).length;
    const byId = new Map(ss.map((s) => [s.id, s]));
    for (const g of pr.groups || []) {
      if (g.isIntro) intro++;
      if (!String(g.imagePrompt || '').trim()) {
        const first = byId.get((g.sentenceIds || [])[0]);
        problems.push({ kind: 'emptyPrompt', group: g.num, project: pr.shortsNum != null ? pr.shortsNum : undefined, text: `그룹 ${g.num}: 🖼 이미지 프롬프트가 비었습니다${first ? ` — 「${String(first.text).slice(0, 40)}」` : ''}` });
      }
    }
    for (const s of ss) if (s.isLong) longS++;
    if (raw.includes('🟥') || raw.includes('🟨')) {
      const r = RM.attachMarks(raw, ss);
      const c = RM.countMarks(r.marks);
      marksN += r.marks.length; expOpen += c.expOpen; lost += c.lost;
      for (const m of r.marks) {
        if (m.k === 'exp' && m.st !== '확인') problems.push({ kind: 'royOpen', text: `🟥 확인 안 된 경험(${m.st || '상태 없음'})${m.found ? '' : ' · 가리키는 문단을 못 찾음'}` });
        else if (!m.found) problems.push({ kind: 'markLost', text: `${m.k === 'exp' ? '🟥' : '🟨'} 표시가 가리키는 문단을 못 찾음 — 표시 줄 바로 아래에 본문 문단이 있는지 확인` });
      }
    }
  }
  const style = (projects[0] && projects[0].scriptStyle) || null;
  const ok = expOpen === 0 && !problems.some((x) => x.kind === 'parse');
  const sumBits = [`문장 ${sentences} · 그룹 ${groups}(도입부 ${intro})`];
  const empty = problems.filter((x) => x.kind === 'emptyPrompt').length;
  if (empty) sumBits.push(`빈 프롬프트 ${empty}`);
  if (expOpen) sumBits.push(`🟥 미확인 경험 ${expOpen}(만들기가 막힘)`);
  if (lost) sumBits.push(`못 찾은 표시 ${lost}`);
  if (longS) sumBits.push(`아주 긴 문장 ${longS}`);
  return {
    ok, file: path.basename(p), projects: projects.length, sentences, groups, introGroups: intro, longSentences: longS,
    style, royMarks: marksN, royOpen: expOpen, marksLost: lost, problems: problems.slice(0, 200),
    summary: (!ok ? '⛔ ' : problems.length ? '⚠ ' : '✅ ') + sumBits.join(' · '),
  };
}

// ── 받은 편지함 ──
function toolInbox(a = {}) {
  const IB = require(path.join(ROOT, 'core', 'inbox'));
  const recent = Math.max(1, Math.min(100, Number.isFinite(+a.recent) ? Math.floor(+a.recent) : 20));
  const st = IB.loadState();
  const list = (dir) => {
    let ents = [];
    try { ents = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f) && !/^[.~]/.test(f)); } catch (_) { return { count: 0, items: [] }; }
    const rows = ents.map((f) => { let mt = 0; try { mt = fs.statSync(path.join(dir, f)).mtimeMs; } catch (_) {} return { f, mt }; }).sort((x, y) => y.mt - x.mt);
    return {
      count: rows.length,
      items: rows.slice(0, recent).map(({ f, mt }) => {
        let j = {};
        try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '')) || {}; } catch (_) {}
        const o = { file: f, at: IB.kst(mt) };
        if (j.kind) o.kind = j.kind;
        if (j.script) o.script = path.basename(String(j.script));
        if (j.redo) o.redo = true;
        if (j.reason) o.reason = j.reason;
        if (j.detail) o.detail = scrub(String(j.detail)).slice(0, 300);
        return o;
      }),
    };
  };
  const dir = IB.inboxDir();
  const out = {
    dir, paused: !!st.paused, allowChannels: st.allowChannels,
    new: list(dir), doing: list(path.join(dir, IB.SUB.doing)), done: list(path.join(dir, IB.SUB.done)), rejected: list(path.join(dir, IB.SUB.reject)),
  };
  try { out.progress = JSON.parse(fs.readFileSync(IB.progressFile(), 'utf8').replace(/^﻿/, '')); } catch (_) { out.progress = null; }
  out.summary = `${out.paused ? '⏸ 자동 제작 멈춤' : '자동 제작 켜짐'} · 새 쪽지 ${out.new.count} · 진행중 ${out.doing.count} · 처리됨 ${out.done.count} · 거절 ${out.rejected.count}`;
  return out;
}

const RUN = {
  longform_status: () => toolStatus(),
  longform_queue: (a) => viaApp('queue', a),
  longform_today: (a) => viaApp('today', a),
  longform_script_check: (a) => toolScriptCheck(a),
  longform_logs: (a) => toolLogs(a),
  longform_inbox: (a) => toolInbox(a),
  longform_cost: (a) => viaApp('cost', a),
  longform_make: (a) => viaApp('make', a),
  longform_upload: (a) => viaApp('upload', a),
  longform_request: (a) => viaApp('request', a),
  longform_stop: (a) => viaApp('stop', a),
  longform_reload: (a) => viaApp('reload', a),
};

// ── JSON-RPC(stdio · 줄 단위) ──────────────────────────────────────────
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function fail(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handle(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return fail(null, -32600, 'Invalid Request');
  const { id, method, params } = msg;
  const isNote = id === undefined || id === null;
  switch (method) {
    case 'initialize': {
      const want = params && params.protocolVersion;
      return reply(id, {
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: '프라이밍 롱폼', version: appVersion() },
        instructions: '프라이밍 롱폼(롱폼 영상 제작 앱) 도구입니다. longform_logs·script_check·inbox 는 파일만 읽어 언제나 답하고, 나머지는 앱이 켜져 있어야 답합니다(꺼져 있으면 「꺼져 있음」 · Claude 는 앱을 켜지 않습니다). 만들기(longform_make)·업로드(longform_upload)는 받은 편지함 자동 제작과 같은 길로 들어가며, 돈이 들거나 유튜브에 올리는 요청은 앱의 허락 창에서 사람이 허락해야 시작합니다. 하루 유료 상한은 longform_cost 로 읽기만 할 수 있습니다. 요청 뒤에는 longform_request 로 상태를 봅니다. 시각은 모두 KST 입니다.',
      });
    }
    case 'ping': return isNote ? undefined : reply(id, {});
    case 'tools/list': return reply(id, { tools: TOOLS.map(({ app, write, open, destructive, ...t }) => ({ ...t, annotations: { readOnlyHint: !write, destructiveHint: !!destructive, openWorldHint: !!open } })) });
    case 'tools/call': {
      const name = params && params.name;
      const fn = RUN[name];
      if (!fn) return fail(id, -32602, `모르는 도구: ${name}`);
      try {
        const res = await fn((params && params.arguments) || {});
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(res, null, 1) }], structuredContent: res, isError: false });
      } catch (e) {
        return reply(id, { content: [{ type: 'text', text: '⚠ ' + ((e && e.message) || String(e)) }], isError: true });
      }
    }
    default:
      if (isNote || /^notifications\//.test(String(method || ''))) return undefined;   // 알림은 답하지 않는다
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

function main() {
  // stdout 은 JSON-RPC 전용 — 불러 쓰는 core 모듈이 console.log 를 해도 stderr 로 보낸다
  console.log = console.info = console.debug = (...a) => { try { process.stderr.write(a.map(String).join(' ') + '\n'); } catch (_) {} };
  let buf = '';
  let pending = 0, ended = false;
  const maybeExit = () => { if (ended && pending === 0) process.exit(0); };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (_) { fail(null, -32700, 'Parse error'); continue; }
      pending++;
      Promise.resolve(handle(msg)).catch((e) => { try { fail(msg && msg.id != null ? msg.id : null, -32603, (e && e.message) || 'Internal error'); } catch (_) {} })
        .finally(() => { pending--; maybeExit(); });
    }
  });
  process.stdin.on('end', () => { ended = true; maybeExit(); });
}

if (require.main === module) main();
module.exports = { TOOLS, RUN, handle, toolLogs, toolScriptCheck, toolInbox, SERVER_NAME };
