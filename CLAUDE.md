# Priming — 규칙과 지도

> ## ✅ Vrew 동일화 이식됨 (v1.0.0 · 2026-10-25 로이 승인) — Lab(Lab 폴더)에서 검증한 기능이 이 저장소에 들어왔다. 설계·차이표·경위 = [`docs/VrewLab/`](docs/VrewLab/). 화면은 **라이트가 기본**(도움말 탭 「테마」로 다크·보라) · 아래 규칙 줄들은 모듈 규칙이므로 그대로 유지한다.
> - 🕘 **세대 백업·되살리기 = `core/gen-backup` 한 곳**(작업본 저장 `writeSnapshotSync` 뒤 · 대본 열 때 · 위치 `workspaceDir()/history`) · 🩹 비정상 종료 = `core/session-lock`(안내만 — 빈 화면 시작 불변) · `test:backup`.
> - ✂ **쉼 줄이기 = `core/quiet-trim` 한 곳**(채널 `quietMaxSec`·`quietEdge` · 원본 음성은 두고 `<번호>_q.wav` 사본 + `s.quiet` · 부르는 곳 `P.quietPass` = fillTtsList 끝 · 4단계·export-vrew 지문보다 먼저) — 길이를 바꾸는 새 음성 처리도 이 길로 · `test:quiet`.
> - ⏩ **클립 배속 = 같은 사본 체인**(`s.clipSpeed` · 열쇠 `sentKey` · IPC `clip-speed`) — 🔴 사본 이름은 `<번호>_q<지문>.wav`(⛔ 고정 이름으로 덮어쓰지 말 것 — Ctrl+Z 가 옛 소리를 잃는다) · 음성을 물려받는 새 편집 경로는 `s.quiet`·`clipSpeed` 도 함께 넘길 것(안 넘기면 배속이 두 번 걸린다).
> - ⏸ **화면 시각의 막간 쉼 = DTO 문장 `pz`(`P.setPauseHook` → `pausePlanOf` 한 곳)** · 화면 누적은 `sentSpan(se)`·`buildProjLines` — ⛔ 화면에서 쉼 규칙을 다시 만들지 않는다 · 새 시각 계산도 `sentSpan` 으로 · `test:pausepv`.
> - 🎞 **켄번스 = `core/ken-burns` 한 곳**(빌더 표·번호 공식·클램프·구간 · ① 미리보기 CSS 는 같은 표에서 생성 — ⛔ styles.css 에 @keyframes kbN 을 다시 손으로 쓰지 말 것 · `test:kbpv`) · 📐 **자막 자리 = `core/caption-geom.boxPx` 한 곳**(MP4 반올림 · 미리보기 소수 — ⛔ 0.72·24.6·105.5 를 다른 파일에 다시 두지 말 것 · `test:capgeom`).
> - 🎨 **디자인 값(색·글꼴·모서리·글자 크기)은 `styles.css` 맨 위 `:root` 토큰 한 곳**(Vrew 동일화 0단계 · 새 CSS 는 `var(--…)` 로 — ⛔ 같은 색 16진수를 다시 흩뿌리지 말 것) · ✂ **클립별 무음 구간 줄이기 = `s.quietOver{max,edge}`(`quiet-trim.effPreset` 한 곳 · IPC `clip-quiet`) — `clipSpeed` 와 같은 자리에서 물려줄 것**(작업본 저장·이어받기·글 고침·DTO `qo`) · `test:quiet`.
> - 🧭 **메뉴 줄 = Vrew 11탭**(`Workspace.MENUS` — 파일·홈·편집·자막·서식·삽입·AI 목소리·템플릿·효과·제작·도움말 · 배치안 `docs/VrewLab/메뉴줄_배치안.md`) — 옛 4리본(대본·음성/이미지/비디오/완성)은 흡수(홈·제작▸이미지|비디오·파일) · **옛 상시 묶음(`rb-reader`)은 없다 — 대본 보기=자막 · 다운로드=제작 · 작성 기준·모니터 끄기·크레딧=도움말 탭, TTS·발음사전·음성 설정=AI 목소리 탭** · 리본 단추는 `ghost` 없이 **`.hgroup` 안에**(안 그러면 세로 두 줄 모양이 안 걸린다) · 홈의 글꼴·크기·글자색은 `CaptionFontBar` → 서식 막대와 같은 `applyCapFmt` · 새 리본 단추는 **`rib*` 조각에 넣고**(지연 함수 — 모든 탭을 매 렌더에 그리지 않게) 탭에 끼운다 · 옛 메뉴 이름은 `pickMenu`/`MENU_ALIAS` 가 받는다 · 시험은 `test/_menu.js`(별칭·`byText`) · 1366px 에서 11탭 모두 리본 넘침 0 · 대조표 `docs/VrewLab/리본_선택자_대조표.md` · `test:menubar`.
> - 🧭 **출판 모드의 5탭(`BOOK_TABS`)·리모션의 음성/그림 탭은 메뉴 줄에 있다**(왼쪽 `.bknav` 는 없다 · 창 이벤트 `bk-set-tab`/`bk-state`·`rx-set-tab`/`rx-state` · ⛔ BookView 의 새 훅은 `if (!loaded) return` **앞에**) · 두 모드는 파일·홈·도움말 탭을 두지 않는다(리본이 없다 · 배치안과 다른 의도적 차이).
> - 👤 **계정·크레딧 화면 = `AccountPage.jsx`(메뉴 줄 「👤 계정」 · 열리면 `#body`·리본을 숨김)** — 값은 `license-state`·`points`·`licKind` 만(새 IPC 없음) · ⛔ 회원 화면에 kie 이름 금지(관리자만) · `test:menubar` 가 `account-page.smoke` 를 함께 돈다.
> - ⚑ **마커 = 문장 필드 `s.marker`(IPC `clip-marker`) — `clipSpeed`·`quietOver` 와 같은 길로 물려줄 것**(작업본 저장·이어받기 2곳·글 고침·DTO `mk`) · ⛔ 출력(.vrew·MP4)에 넣지 않고 **빌드 지문에서도 뺀다**(`build-fingerprint.VOLATILE_KEYS` — 문장 객체가 통째로 지문에 들어가므로 새 문장 필드는 출력에 영향이 없으면 여기에 넣고, 있으면 그대로 둔다 · `test:buildfp` 가 `fpOf` 로 실측) · `test:marker`.
> - 🎛 **클립 효과 규칙은 `core/clip-effects` 한 곳**(확대·회전 = 그룹 `look.zoom`·`look.rot` → 빌더 `applyToTrack`(박스·`track.rotation`) · 렌더러(박스 > 1.09·회전 = 레이어 길 + `rotateFilter`) · 미리보기 `cssTransform`) — 🎨 **배경색 = 굽기**(`look.bg` → Node 전용 `core/clip-effects-bake` 가 캔버스 크기 사본 `os.tmpdir()/priming-fx/<지문>.png` · 빌더가 사본을 가리킴 · 박스(`look.box`)가 있으면 안 씀 · 원본 불변 · 렌더러 변경 없음 · `test:fxbg`) · ✳ **필터 = 굽기 + 한 표**(`FILTERS.params` → `cssFilter`(미리보기)·`ffmpegFilter`(단계마다 colorchannelmixer — CSS 처럼 단계마다 자른다) · 순서 배경색 사본 → 필터 사본 · `test:fxflt` 의 Chromium↔ffmpeg 일치 시험이 표 변경을 먼저 잡는다) · ⛔ 확대·회전·배경색·필터·(앞으로 볼륨·전환) 규칙을 빌더·렌더러·화면에 따로 쓰지 말 것 · 회전하면 켄번스를 끈다 · 설계 `docs/VrewLab/효과_규칙_설계.md` · `test:fxzr`.
> - 🔉 **볼륨 조절 = 문장 `s.vol`(0~2 · 1 = 필드 없음 · `CE.normVol/volGain`)을 .vrew 빌드 때 문장 MP3 에 `volume=` 으로 굽는다**(`_mp3Key` = 파일+볼륨 · 원본 음성 불변 · ⛔ 리미터·압축 금지 — 1 초과는 피크 −1 dBFS 까지만 · 새 문장 필드는 마커처럼 DTO·작업본 2곳·글 고침 유지·IPC 로 넘길 것) · `test:fxvol`.
> - 🔊 **그룹 영상 소리 = 그룹 `look.vsound`({mode:'tts'|'video'|'mix', vol, nar}) > 채널 `videoSound`(제작 도구) — 판정은 `visual-look.effVsound` 한 곳**(빌더 · AI 영상 소리 켜기 · 화면 `VsndMenu`) · 「영상 소리만」·「섞기」의 내레이션은 빌드 때 문장 볼륨 사본으로(원본 불변) · ⛔ 영상에 소리 트랙이 없으면 내레이션을 끄지 않는다 · 채널 값은 `vrewInputsOf` 지문에 · ⬆ **그룹 업스케일 = IPC `upscale-group`(영상 → `NN_1080.mp4` · 그림 → `NN_up.png` 2배 · 원본 불변 · 레인 upscale)** · ▶ 미리보기 재생기도 같은 `effVsound`(+ main `media-has-audio`) — 완성물만 바꾸지 말 것 · `test:vsound`(v1.0.61~62).
> - ✂ **비디오 시작점 = 그룹 `look.vtrim{in,out,d}` → 규칙 `visual-look.vtrimSeg`·`vtrimAt` 한 곳 · 빌더는 `video-fit.trimVideo` 구간 사본을 원본처럼(길이 맞추기·소리·필터·MP4 가 따라온다 · .vrew `sourceIn` 으로 따로 계산하지 말 것) · ① 칸·▶·② 썸네일도 같은 `vtrimAt` · 영상이 새로 들어오는 자리는 `_dropVtrim`**(v1.0.63 · 창 `VtrimModal` · 띠·파형 `core/video-strip` · `test:vtrim`) · ＋ **클립 추가 = ② 칸 인라인 패널(`ClipAddInline` · 이벤트 `pm-clip-add`) → AI 목소리 입력 줄(`clip-voice-preview`) · 빈 클립 5초(`clip-pad`) · 이미지·비디오 창 `ClipMediaPick`(`stock-fetch` · `add-media-clip` file — 출력 폴더 안 그림은 사본)**(`test:groupops`).
> - 🎬 **화면 전환 = 그룹 `look.trans{type,sec}`(`CE.normTrans`) · .vrew 불변 — 빌더가 `<이름>.vrew.fx.json`(trackId → 전환)을 옆에 쓰고 MP4 렌더러(`planDissolves` perTrack · xfade)만 읽는다**(⛔ project.json 에 전환을 넣지 말 것 · 영상 그룹 필터·배경색은 `clip-effects-bake.bakeVideo` 재인코딩 사본) · `test:fxtrans`·`test:fxvid`.
> - 🎙 **음성 덮어쓰기 = 문장 `s.voiceOwn`(IPC `clip-voice-overwrite` · 새 WAV `<번호>_o<지문>.wav` · 원본 녹음 불변) — `fillTtsList` 가 `voiceOwn` 이면 force 에도 건너뛴다**(마커·볼륨과 같은 길로 물려줄 것: DTO `ow`·작업본 2곳·글 고침) · `test:voiceow`. · 🎤 **마이크 녹음 = 화면 MediaRecorder → IPC `rec-save`(임시) → 같은 `clip-voice-overwrite`(⛔ 덮어쓰기 길을 두 벌 만들지 말 것) · 넣는 소리는 파일·마이크·핸드폰 모두 main `_ownVoiceFromFile` 한 길 → `quiet-trim.trimEdges` 로 앞뒤 무음만 자른다**(v1.0.51 · `test:record`) · 📱 **핸드폰에서 받기 = `core/phone-recv`(같은 Wi-Fi 페이지 · 주소에 무작위 열쇠 · 창을 닫으면 서버도 닫음) + `core/qr`(npm 없이 · zbar 로 검증) — ⛔ 방화벽·네트워크 설정을 바꾸지 않는다 · ⛔ E2E 는 127.0.0.1 에만 연다(`PM_UI_SMOKE`)**(v1.0.53 · `test:phonerecv`). · 🎙 **여러 클립(문장)을 고르면: 마이크·핸드폰 = 고른 문장만 대본 순서로 차례 · 파일 = 클립 수만큼(이름 숫자 순서) 또는 한 파일을 `quiet-trim.splitAtPauses` 로 쉼 자리에서 나눔(쉼이 모자라면 억지로 자르지 않고 알린다) · 되돌리기는 한 번**(v1.0.54 · `test:record`).
> - 🖼 **겹친 그림 순서 = 그룹 `look.layer`(±99) → `visual-span.groupRanks` 한 곳**(.vrew zIndex·② 레이어·미리보기·MP4 가 같이 쓴다 — ⛔ 다른 곳에서 쌓는 순서를 따로 계산하지 말 것) · 📋 ① 칸 붙여넣기 = IPC `stage-paste-image`(main 이 클립보드를 읽는다) · `test:stageord`.
> - 🅣 **글 삽입 = 투명 PNG 한 장(`core/text-overlay`)을 기존 그림 위층(`overlay-op add`)으로** — ⛔ 글 전용 트랙·렌더 규칙을 만들지 말 것 · `test:textins`.
> - ▭ **빈 클립 = 문장 `s.padAfter`(초) — 읽는 곳은 `pipeline.pausePlanOf` 한 곳(카드 쉼과 **합**)**: 빌더·SRT·지문·챕터·정보 카드·DTO `pz`·화면 카드 시각이 그걸 따른다(⛔ 다른 곳에서 padAfter 를 직접 읽지 말 것 — 빌더는 읽지 않는다) · MP4 쉼 동안 자막 가림은 `.vrew.fx.json` 의 `pauseWins`(`P.userPauseWins`) · `test:blank`.
> - ❄ **정지·빈 워드 = 문장 소리의 어절 경계에 무음을 끼운 새 WAV(`word-align.insertSilence` · IPC `clip-pause-word`)** — `s.wt` 는 지우지 않고 **뒤로 밀고 열쇠 `k`(=`keyOf`, 경로·길이 포함)를 다시 찍는다**(안 찍으면 `wb` 가 null) · `s.keepSil` 이면 쉼 줄이기가 건너뛴다 · 경계 없는 문장은 앞·끝만 · `test:pauseword`.
> - 🌐 **AI 자막 교정 = 제안만(대본을 고치지 않는다 — 적용은 화면이 `edit-sentences` 로) · 번역 = SRT 파일만(`P.writeSrt` 의 `textOf` — 한국어 .srt 와 같은 시각)** · 호출은 `CA.ask({use:'spell'|'translate'})` 한 곳(`core/ai-subtitle` 이 프롬프트·안전 검사) · `test:aisub`.
> - 🖼 **본 그림 불투명도·자르기 = 그룹 `look.opacity`·`look.crop` → `editInfo`(원본 v0.9.104 삽입 규칙을 그대로 재사용 — 빌더 `_editInfoForLook`·`_cropDims` · 렌더러 `editOf`/`cropFilter`)** · ① 칸 막대는 삽입과 같은 하위 메뉴(`tgtR`·`tgtLook`) · 자른 그룹엔 배경색을 굽지 않는다 · `test:grpopac`.
> - 🔇 **노이즈 줄이기 = 문장 `s.denoise`(1~3) → 문장 MP3 사본에 `afftdn`(볼륨과 같은 굽기)** — ⛔ `tn=1`(추적)은 일정한 잡음을 못 줄인다(실측) → `CE.noiseFloorDb` 로 잰 값을 `nf` 로 · `test:denoise`.
> - 🎵🤖 **배경음악 선곡 = `core/bgm-pick` 한 곳(폴더 읽기만 · AI 선곡은 대본 이름으로 기억 · 실패 = 예전 해시 곡) · 도입부만 = `bgm.scope:'intro'` → 빌더가 도입부 clip 에만 링크 + `.vrew.fx.json` `bgmIntro`** — ⛔ Pixabay 페이지를 자동으로 긁지 않는다(음악 API 없음 · 🔎 는 검색 페이지만 연다) · ⛔ 「전체」일 때 `scope` 를 싣지 않는다(지문) · `test:bgm`(v1.0.65).
> - 🗂🔊 **내 미디어·효과음 = 설정 폴더(`app-folders.json` media·sfx)를 `core/media-lib` 이 읽기만 해 키워드로 찾고, 넣기는 기존 `overlay-op add` 한 길** · `test:medialib`.
> - 🌐 **이중 자막 = 대본 `pr.dualSub{lang,srt}` → `.vrew.fx.json` 의 `dualSub`(전환·`pauseWins` 와 한 옆 파일 — `pipeline._syncFxPauseWins` 한 곳이 쓴다) → MP4 렌더러 `dualEvents`만** — ⛔ `.vrew` 빌더는 읽지 않는다 · `test:dualsub`.
> - 🎞 **장면 전환 찾기 = `core/scene-detect`(ffmpeg 장면 점수 · 찾기만 · 밝기 변화 기준)** · 📋 **효과 템플릿 = `core/templates`(효과 한 벌 · 자리·순서·켄번스 구간은 담지도 건드리지도 않는다)** · `test:scenes`·`test:templates`.
> - 🌗 **화면은 다크가 기본(Vrew 동일화 B단계) — 색은 토큰 `--bg-/--fg-/--bd-<16진>`(라이트 = 원래 색 · 다크 = `[data-theme="dark"]` 계산값)·`--bg`·`--card` 등 기본 토큰만 쓴다**(⛔ 색 속성에 16진을 새로 쓰지 말 것 — 새 색이 필요하면 `:root` 두 블록에 짝으로 추가 · 라이트로 되돌리기 = index.html `data-theme` · `test:theme`).
> - 🏷 **① 칸 로고도 `core/overlay-layers` 를 직접 쓴다**(effLogo · posOfLogo · logoBox · chanLogoPos — ⛔ App.jsx 에 로고 켜기·자리·여백 규칙을 다시 두지 말 것 · `test:logopv`).
> - 🔤 **단어·줄 시각 정렬 = `core/word-align`(순수) 한 곳**(채널 `wordAlign` · 한국어만 · 열쇠 `s.wt.k` 가 안 맞으면 쓰지 않는다 = 예전 글자 비례) — 🔴 .vrew 빌더·SRT·② 화면은 **같은 `offsetsFor`** 를 쓴다(⛔ 줄 경계를 DTO 에 담아 보내지 말 것 — 줄 구분이 쓰는 쪽마다 달라 어긋난다 · DTO 는 어절 경계 `wb` 만) · 음성이 바뀌는 새 처리는 `P.quietPass` 를 거쳐야 정렬이 따라간다 · 서버(Whisper)를 쓰지 않는다(실측 근거 작업노트) · `test:walign`.
> - 🗑 **단어 지우기 = IPC `delete-words` 한 곳**(글은 `_editSentences` + `_wordCut` · 소리는 `word-align.cutWords` — ⛔ 글만 지우고 소리를 두지 말 것(어긋난다) · ⛔ 원본 음성을 덮어쓰지 말 것(새 `<번호>_d<지문>.wav` — Ctrl+Z 가 옛 소리로) · 정렬(`s.wt`)이 없으면 거부) · ▶ 단어부터 재생은 `playCut` 의 `start.offSec` · `test:wdel`.

> 이 폴더에서 여는 모든 세션에 통째로 실리는 문서다. **지금 유효한 규칙·금지선·구조만** 둔다.
> 경위·실측 수치·버전별 기록은 [`docs/작업노트/`](docs/작업노트/) 에 **원문 그대로** 있다(2026-09-26 슬림화 전 CLAUDE.md 전체 = 557,605자).

## 0. 이 문서에 무엇을 두나

| 둔다 (여기) | 옮긴다 (docs/작업노트/<월>.md) |
|---|---|
| 지금 규칙 · 🔴 금지선 · ⛔ 로이 확정 결정 | 원인 추적 과정 · 실측 표 · 전후 비교 |
| 모듈 지도 · 폴더·설정 위치 · 서버 포트 | 버전별 변경 내역 · 검증 단언 개수 |
| 기능별 ⛔/🔴 요약 + `docs/규칙/` 링크 | 그 기능의 상세 규칙 원문 → [`docs/규칙/`](docs/규칙/)(TTS·자막·대본편집·채널설정·출판·다국어·클립화면·비디오엔진·유튜브업로드·나노바나나 — 고치기 전에 읽는다) |
| 기능별 「지금 동작」 한 줄 + 작업노트 링크 | 폐기된 기능의 옛 설명(쇼츠·플리·ACE-Step) |

**기록 규칙(2026-09-26 로이 확정)**: 코드를 고치면 경위는 `docs/작업노트/YYYY-MM.md` 맨 위에 절을 추가하고(형식: `## 제목 (YYYY-MM-DD, v0.x.y)`),
여기에는 **새로 생긴 규칙·금지선이 있을 때만 한 줄**을 해당 절에 더한다. 이 문서는 4만 자 안쪽을 유지한다.
작업노트 목차: [2026-09](docs/작업노트/2026-09.md) · [2026-08](docs/작업노트/2026-08.md) · [2026-07](docs/작업노트/2026-07.md) · [2026-06](docs/작업노트/2026-06.md) · [초기(날짜 없는 절)](docs/작업노트/초기.md)

---

## 1. 프로젝트 한 줄

**롱폼(16:9) 대본(.md) → TTS·이미지·(선택)비디오 → Vrew 4.0.1 `.vrew` / 유튜브 MP4 / 화이트보드 MP4** 를 만드는 Electron 앱 + **출판(POD) PDF·ePub** + **리모션(TSV → 음성·그림)**.
- 모드: **롱폼 · 🎬 리모션 · 📖 출판** 셋. 쇼츠·플리·ACE-Step 생성은 2026-08-22 **제거**(옛 기록은 작업노트 — 따라 하지 말 것). 🎵 배경음악은 「내 음악 파일」 방식으로만 있다.
- PC: **메인 PC**(RTX 3060 12GB · OmniVoice·ComfyUI 서버 보유) + **아내 PC**(GPU 없음 · 원격으로 메인 PC 서버 사용). 주소는 IP 대신 컴퓨터 이름 `DESKTOP-CBQLOLJ`(DHCP 로 IP 가 바뀐 사고가 있다) 또는 Tailscale `desktop-cbqlolj`.
- 사용자(로이)는 비전문가. 설정 파일을 손으로 만지게 하지 말고 앱 UI 로 해결한다.

## 2. 실행 · 발행 · 버전

- 실행: `npm start`(= vite build + electron). 엔트리 `bootstrap.js` → `light-updater.applyUpdates()` → `main.js`.
- **발행 = 수정 → 테스트 → `npm run update:publish`(vite build + 매니페스트) → git add(소스·테스트·`renderer/dist`·`update-manifest.json`·package.json·CLAUDE.md·작업노트) → commit → push.** 각 PC 는 앱 재시작 때 바뀐 파일만 받는다(asar 비활성, raw.githubusercontent, 저장소 `getwater-maker/Priming`, CDN 캐시 ~5분).
  - 🔴 **빌드가 커밋보다 먼저** — `renderer/dist` 와 매니페스트가 함께 올라가야 다른 PC 가 받는다.
  - 🏠🛒 **판이 둘이다 — 코드는 하나, 저장소·폴더는 둘(v1.0.38 · 로이 2026-11-05 「분리 + 한 방향 복사」 · [`docs/판나누기-설계.md`](docs/판나누기-설계.md))**: 로이판 = 이 폴더·`getwater-maker/Priming`(관리자 · 커밋마다) / 판매판 = `D:\Priming-Member`·비공개 `getwater-maker/Priming-Member`(회원 · **롱폼만** · 로이가 「판매판 올려」 한 때만 `release:member -- --confirm [--installer]` 가 `scripts/export-member.js` 로 **한 방향 복사** → 그 폴더 시험 → 판매판 저장소 커밋·태그·푸시) — ⛔ **코드는 로이판에서만 고친다**(판매판 폴더는 복사 때 덮인다 · 그 폴더 CLAUDE.md 원본 = `docs/판매판-폴더-CLAUDE.md`) · 고르는 기준은 `core/edition` 의 `FEATURES`·`gen-manifest --edition member` 한 곳(⛔ 두 벌) · 업데이트 Worker 는 앱이 보낸 판(edition)으로 저장소를 고른다(`docs/요청서_wise-priming-판별업데이트.md` 덧붙임 2).
    - 🔑 로이 전용 기능 판정 = main `feat('…')`·화면 `feat('…')`(licPublic `features`) — ⛔ `isOwner()`/`owner` 를 기능 판정에 새로 쓰지 않는다(관리자 **계정** 판정 — 충전·관리자 페이지·판매자 설정 칸만) · 빠질 모듈은 맨 위에서 `require` 하지 말고 `ED.optional(id, …)`·함수 안 · 로이 PC 경로·관리자 결제 주소는 `core/studio-env` 에만 · 판매판 매니페스트 = `gen-manifest --edition member --out …`(판매판 저장소의 `update-manifest.json` · ⛔ 로이판 저장소에 판매판 매니페스트를 새로 쓰지 않는다) · 업데이트 주소의 판(edition)은 `core/license` 주소 만들기 한 곳이 매니페스트·파일 **둘 다**에 싣는다 · `test:edition`(금지 파일·금지 문자열·한 방향 복사 · `--dir D:\Priming-Member` = 그 폴더 검사·켜기 + 롱폼 무음 만들기).
    - 🏠 로이 PC 의 판매판 = `npm run dist:member:preview`(「Priming 판매판」 · 따로 설치 · edition.json `dataHome` → bootstrap 이 `os.homedir()` 를 `홈\PrimingMember` 로 = 설정·채널·로그인 따로 · v1.0.27) — ⛔ 앱 데이터 경로는 `os.homedir()` 로만 만든다(환경 변수·`app.getPath('home')` 로 만들면 미리보기가 로이판 데이터를 건드린다) · 판매판 설치본은 판매판 매니페스트만 적용(`not_member_manifest`).
    - 🛡 **받은 매니페스트를 적용할지는 `light-updater.editionGate` 한 곳**(v1.0.35 · `manifest.edition` → 머리 `X-Priming-Edition`) — 판매판은 로그인 전에도 토큰 없이 Worker 에 묻고(`license.anonUpdateSource`) · 로이판은 토큰이 없으면 Worker 를 묻지 않는다 · ⛔ 토큰 없이 온 판매판을 로이판에 적용하지 않는다(토큰으로 물어 서버가 회원이라 한 때만 전환 — 옛 회원 설치본의 길).
  - 🔴 **`package.json` dependencies 가 바뀌면 라이트 업데이트가 막힌다**(매니페스트 `deps` 해시) → 설치본 재배포(`npm run dist`) 필요. ⛔ **npm 의존성을 쉽게 늘리지 않는다**(아내 PC 재설치가 따라온다). 형태소 분석기 등도 같은 이유로 안 쓴다.
  - 🔴 **버전은 앞으로만** — 고치기 전에 `package.json` 을 먼저 읽는다(다른 세션이 낡은 값으로 0.3.25→0.2.99 역행시킨 사고). `gen-manifest` 가 역행을 막는다(`ALLOW_VERSION_DOWNGRADE=1` 로만 우회).
  - 매니페스트 제외: 폴더 **이름**이 `scripts`·`.venv`·`qwen-design` 등인 곳 전체, `assets/fonts/book/`, **git 무시 파일**(`git check-ignore`). 🔴 배포할 파이썬은 `scripts/` 라는 이름 폴더에 두지 말 것(조용히 빠진다). 해시는 LF 정규화 기준.
  - 🔴 **`assets/fonts/book/` 는 매니페스트에서 제외되지만 `NotoSerifKR-`·`HanjaSerif-`·`CrimsonText-`(영어 책 본문 · 로이 승인 2026-10-13) 로 시작하는 글꼴은 예외로 배포한다**(안 그러면 설치본에 글꼴 파일이 없어 한자가 고딕으로 튄다 · R15). 새 동봉 글꼴은 `BUNDLED_FACES` 에 올리고 이 예외 접두사도 함께 본다(`test:book` font-ship).
  - 설치본 버전 확인: `%LOCALAPPDATA%\Programs\priming\resources\app\package.json`. 발행 직후 「안 된다」면 먼저 이걸 본다(CDN 이 옛 매니페스트를 준 적 있음 — 한 번 더 재시작).
- 로그: `~/.shots-maker/logs/YYYY-MM-DD.log`(KST · 7일 보관 · 화면 줄은 `[화면]` 접두). 로그창 「📁 파일」. 엔진 로그도 파일로 후킹돼 있다.

- 📘 **기능을 고치면 「📘 대본 작성 기준」(`docs/대본-작성-가이드.md`)도 같은 커밋에서 고친다 — 발행 세트의 일부다**(2026-10-12 로이 지정). 대상 = 대본을 쓰는 사람·AI 가 알아야 하는 변화 전부: 대본 문법·파서(문장·문단·장면 나누기) · 음성으로 읽는 법(숫자·기호·발음) · 자막 · 그림/영상 프롬프트 · 화면·정보 카드 · 화자 · 챕터 · 새 표시 줄. 고친 절 + 머리의 「마지막 정리: 날짜 (버전)」 줄을 함께 바꾼다. 「쓰지 말라」던 제약이 풀렸으면 그 경고부터 지운다(v0.8.10 소수점 경고가 그 예). **영향이 없으면 작업노트 그 절에 「📘 가이드 영향 없음」 한 줄**을 남긴다(빠뜨린 것과 구분되게).
- 🔴 **문서(CLAUDE.md·작업노트·docs)만 고친 커밋도 푸시 전에 `npm run update:manifest` 로 매니페스트를 다시 만들어 같은 커밋에 넣는다**(매니페스트에 든 파일의 해시가 서버와 어긋나면 업데이터가 「파일 1개를 못받았습니다」로 전 PC 업데이트를 막는다 · 2026-10-07 작업노트 문서만 고친 커밋 사고) — 푸시 뒤 `update:verify --all` 로 확인.
- 🚑 **발행 뒤 `npm run update:verify` 가 「안전」을 찍기 전에는 「앱 다시 켜면 반영」이라고 안내하지 않는다**(2026-10-06 — raw 서버가 이미 있던 파일을 약 5분 옛 내용으로 보여 줘 그 사이 켠 PC 의 화면이 백지가 됐다). 업데이터(`light-updater.js`)는 **전부 받아 해시 확인 → 그 뒤에만 교체**(하나라도 못 받으면 아무것도 안 바꿈 · 옛 asset 은 교체가 끝난 뒤에만 정리) — 파일마다 받는 대로 교체하는 방식으로 되돌리지 말 것(`test:updater` 가 잡는다). 🔴 **매니페스트 파일은 전부 커밋돼 있어야 한다**(하나라도 404 면 모든 PC 업데이트가 막힌다 · v0.7.19 .exe 사고) — `update:verify` 가 저장소에 없는 매니페스트 파일을 ❌ 로 잡는다 · 설치·압축 파일은 `gen-manifest` 가 뺀다.

## 3. 모듈 지도

| 영역 | 파일 | 먼저 읽을 규칙 |
|---|---|---|
| IPC·오케스트레이션·큐·게이트·레인 | `main.js`(권위 상태 `S`) · `preload.js` | 고치는 함수의 기능으로 ↓ 아래 줄 |
| 파싱 | `core/parsers/longform-parser.js` · `core/sentence-splitter.js`(🔑 문장 규칙 정본, `MATCH_PATTERNS`) · `core/group-builder.js` · `core/project-model.js` | [대본편집](docs/규칙/대본편집.md) · ja/vi 는 [다국어](docs/규칙/다국어.md) |
| 공용 파이프라인 | `core/pipeline.js`(parseScript·toDTO·fillTts·buildProjectVrew·retryFs·buildImagePrompt) | fillTts → [TTS](docs/규칙/TTS.md) · 그 밖 → [대본편집](docs/규칙/대본편집.md) |
| 대본 편집·보기 | `core/script-edit.js`(문장 범위 치환) · `core/script-reader.js`(대본 보기·A4 PDF) · `core/group-merge.js` · `core/visual-span.js`(그림 범위·레이어) · `core/visual-look.js` · `core/overlay-layers.js`(삽입·로고) | [대본편집](docs/규칙/대본편집.md) |
| 자막 | `core/caption-splitter.js`(🔑 줄 나누기 **유일한 구현** — 렌더러 `renderer/src/lib/captions.js` 는 re-export) · `core/caption-format.js`(서식 모델) · `core/caption-ass.js` · `core/caption-anim*.js` · `core/font-store.js` | [자막](docs/규칙/자막.md) |
| TTS | `tts/tts-manager.js`(싱글톤) · `tts/providers/omnivoice-provider.js` · `tts/text-pronouncer.js`(🔑 `processForTTS` = TTS 텍스트 가공 유일한 문) · `tts/preset-store.js`(채널) · `core/tts-cache.js` · `core/audio-normalize.js` · `tts/asr-client.js`(STT) | [TTS](docs/규칙/TTS.md) · 채널·목소리 분류 → [채널설정](docs/규칙/채널설정.md) · ja/vi → [다국어](docs/규칙/다국어.md) |
| 이미지 | `core/comfy-image.js` · `core/comfy-models.js`(모델 자동 대체) · `core/comfy-perf.js` · `core/kie-models.js`·`core/kie-api.js`(☁ AI 이미지·영상) · `core/style-store.js` · `core/media-cache.js` | Gemini → [나노바나나](docs/규칙/나노바나나.md) · 스타일 → [채널설정](docs/규칙/채널설정.md) |
| 비디오 | `core/comfy-video.js` · `core/video-fit.js` · `core/upscaler.js` | [비디오엔진](docs/규칙/비디오엔진.md) |
| 출력 | `vrew/vrew-builder.js`(.vrew) · `core/vrew-render.js`(.vrew → MP4) · `core/whiteboard-*.js` + `whiteboard/`(벤더링) · `core/youtube-upload.js`·`yt-packaging.js`·`yt-chapters.js` | youtube-*·yt-* → [유튜브업로드](docs/규칙/유튜브업로드.md) |
| 리모션 | `core/tsv-tts.js` · `core/tsv-images.js` · `core/audio-trim.js` · `renderer/src/RemotionView.jsx` | [출판](docs/규칙/출판.md) |
| 출판 | `core/book/*`(parser·html-builder·pdf-builder·epub-builder·spine-calc·isbn-barcode) · `renderer/src/BookView.jsx` | [출판](docs/규칙/출판.md) |
| 받기·STT | `core/media-download.js`(yt-dlp) · `core/merge-assets.js`(통합본 이어받기) · `core/vrew-audio.js`(Vrew 음성 가져오기) | — |
| 화면 | `renderer/src/App.jsx`(헤더·리본·모달) · `Workspace.jsx`(① 영상 ② 클립 ③ 설정 3칸 · 🔑 `buildProjLines` = 줄 번호 정본) · `CaptionFormat.jsx` · `ScriptReader.jsx` | ② 클립·그룹 칸·막대 → [클립화면](docs/규칙/클립화면.md) · ⚙ 설정·채널 편집 → [채널설정](docs/규칙/채널설정.md) · CaptionFormat → [자막](docs/규칙/자막.md) |

> 🔎 **`main.js`·`App.jsx` 는 기능이 섞여 있다 — 고치는 함수·IPC 이름으로 규칙 문서를 고른다**: `runYtUpload`·`enqueueYtUpload` → 유튜브업로드 · `runGeminiBatchImages`·`gemini*` → 나노바나나 · `book-*`·`remotion-*` → 출판 · `_editSentences`·`merge-*`·`split*`·`delete/copy/paste-clips`·`undo*`·`roy*` → 대본편집 · `tts*`·`voice*`·`*-ref-*`·`qwen-design*` → TTS · `cap*` → 자막 · `get/save-preset*`·`api-key-*`·`*-style*` → 채널설정 · `video-build`·`video-group` → 비디오엔진. 어느 것에도 안 맞으면 이 문서의 해당 절만으로 판단한다.

## 4. 폴더 · 설정 위치

- 출력: `<채널 출력폴더>/<대본이름>/` 아래 **`media-N`(그림·영상 `NN.png`·`NN.mp4`·`NN_1080.mp4`) · `tts-N`(`<문장번호>.wav/mp3`) · `subtitles-N`** + 루트 `.vrew`. 롱폼은 N=1(`shortsNum`·`shortsDirs` 이름은 옛 쇼츠 잔재 — ⛔ 바꾸지 말 것, 스냅샷·IPC 키다).
- `~/.shots-maker/` 앱 상태(logs · tts-cache · electron userData · anti-detect) · `~/.priming-maker/` 설정(projects/*.smproj.json = **작업본, ⛔ 지우지 말 것** · comfy-*-config · *-accounts · image-rotation · youtube-auth · workspace.json) · `~/.flow-app/` TTS 채널·참조음성·스타일(`tts-presets.json`·`styles.json`·`channel-styles.json`).
- 📁 **「대본 PDF」·「URL 받기」 폴더는 모든 채널 공통**(⚙ 설정 → 📁 폴더 · `~/.priming-maker/app-folders.json` · main `appFolder(kind)` 한 곳 · v0.9.16) — ⛔ 채널 `outReader`·`downloadFolder` 를 다시 읽지 않는다. 🖼 같은 곳의 「썸네일」 폴더(`thumbs` · 비우면 안 본다 · 로이 PC 값 `D:\009_아도나이로이\99_썸네일`)를 로그 상자 🖼 탭이 `core/thumb-find` 로 읽기만 한다(v0.9.24 · `test:thumbs`).
- 작업본(.smproj) 키 = **대본 파일명**(경로 아님). 대본을 옮겨도 이름이 같으면 이어받는다.
- 📁 **로이판 폴더 = `D:\008_Priming`**(v1.0.72 · 로이 2026-12-07 · 옛 `D:\Priming` 은 숨김 정션 — 채널사업부·출판·프라이밍클립이 경로를 고친 뒤 걷는다 · 요청서 `D:\009_아도나이로이\_본사\기록\인계\`) — ⛔ 코드에 이 폴더의 절대 경로를 새로 쓰지 않는다(`__dirname` 기준) · 설치본이 고정 경로로 찾는 곳은 `core/qwen-design.resolveDir` 하나.
- ⛔ **시작은 빈 화면**(로이 2026-06-22 — 큐 자동 복원 안 함). 지난 큐는 `workspace.last.json`(대본이 있을 때만 씀 · 빈 큐로 덮지 않음) → 큐 자리 「♻ 지난 큐 다시 열기」. 🔀 **헤더 채널을 바꿔도 작업 순서(롱폼 큐)를 비우지 않는다 — 채널이 섞인 큐**(v0.9.42 · 로이 2026-10-16 · 옛 v0.7.37 「비운다」 폐기): 그 뒤에 여는 대본이 새 채널로 들어가고, 헤더가 다른 채널일 때는 `set-queue-settings` 가 그 값을 다른 채널 대본에 쓰지 않는다 · `test:chqueue`.
- 🛡 **E2E(`PM_UI_SMOKE=1`)의 큐 파일(workspace·last·saves)은 `%TEMP%\priming-smoke-workspace` 로 간다**(`workspaceDir()` · v0.6.59 — 새 E2E 는 반드시 `PM_UI_SMOKE` 를 켤 것). 🧪 **E2E 의 Electron 저장 공간(userData·localStorage)은 `%TEMP%priming-smoke-electron`**(bootstrap.js · v0.6.81) → **로이 앱을 켜 둔 채로 E2E 를 돌릴 수 있다**. ⚠ `~/.flow-app`(채널 목록 등)·`~/.priming-maker` 설정 파일은 여전히 같이 쓴다 — 임시 채널(`__…`)·임시 출력폴더를 쓰고 지운다.

## 5. 외부 서버 (메인 PC)

| 서버 | 주소 | 핵심 규칙 |
|---|---|---|
| **OmniVoice TTS·STT** | `:9881` · `D:\TTS_Model\omnivoice\`(자족형: env·hf·data·api.py) | 예약작업 `OmniVoice_Backend`(SYSTEM) → **`pythonw.exe -s start_server.pyw`**. 🔴 `-s` 없으면 사용자 site-packages 의 omnivoice 0.1.5 가 끼어 500. 🔴 pythonw 는 stdout 이 무효 → 런처가 파일 로그로 돌린다. api.py 는 저장소 밖(라이트 업데이트 안 됨) — 고치면 **관리자 권한으로 예약작업 재시작**. `X-API-Key` 필요(`tts/secret-store` 'omnivoice'.apiKey). `/busy` · `/languages`(646개) · `/ref-voices`(+ `deleted`) · `/save-ref-voice` · `/ref-voice-audio`(원본) · `/delete-ref-voice`(휴지통 `REF_LIB/_trash`) · `/voice-faces`·`/voice-face`·`/save-voice-face`(얼굴 공유 · `data/voice-faces`) · `/styles`(rev 잠금) · `/dict` · `/asr-upload`(whisper-large-v3-turbo) · 💤 `/release`·`/wake`(v0.9.59 — 음성 단계가 끝나면 앱이 모델을 내려놓게 한다 · 합성 중이거나 **다른 PC 가 최근 180초 안에 썼으면 서버가 거절** · 내려놓은 동안 `/health` 200 `released` · 판정은 서버 한 곳). · ⏱ **합성 요청 머리 `X-Client-Timeout`(앱이 기다리는 초) — 그 안에 GPU 차례가 안 오면 서버가 합성하지 않고 408**(v0.9.113 · 포기된 요청이 쌓이던 것 · 머리 없는 옛 요청은 예전대로 · 이미 시작한 합성은 끝까지 · `test:omnirelease` [6]). |
| 참조음성 라이브러리 | `D:\TTS_Model\ref-audio`(서버 공용 · 🗂 **서버가 있는 PC 는 앱도 이 폴더 하나를 그대로 쓴다** — `core/ref-voice.REF_DIR`/`isServerHost` · v0.7.35 · 아내 PC 만 `~/.flow-app/ref-audio` → 업로드 · ⛔ 시험·E2E 는 `PRIMING_REF_DIR` 없이 저장 경로를 부르지 말 것 — 진짜 라이브러리에 쓰인다) | 채널 값 `srv:<이름>` → 합성 때 이름만 보낸다(아내 PC 에 wav 불필요). 없는 이름·빈 참조텍스트는 **400**(조용히 Auto 목소리 금지). 앱 시작 4초 뒤 로컬 전용 wav 를 서버로 동기화(실패=null, 빈 목록과 구분). ⛔ 이름이 다른 동일 내용은 지우지 않는다(채널이 이름으로 가리킨다). |
| **ComfyUI 로컬** | `:8188` · 런처 `comfy/comfy-server.pyw` | 시작프로그램 「ComfyUI 서버 (Priming 이미지용).lnk」 → `<install>\ComfyUI\.venv\Scripts\pythonw.exe`(🔴 standalone-env 아님 — torch 없음). `--listen 0.0.0.0 --enable-manager --disable-auto-launch` + 모델 yaml. 설치 경로는 `%APPDATA%\Comfy Desktop\installations.json` 에서 찾는다. 웹 UI = 바로가기 「ComfyUI (웹)」(`comfy-open.pyw`), 「ComfyUI 서버 재시작」. ⛔ **Comfy Desktop 창으로 인스턴스를 열지 말 것**(서버 두 벌 → RAM 부족으로 장당 17배 느려진 사고 · 127.0.0.1 바인딩이라 아내 PC 원격도 죽는다). 생성 뒤 `/free` 로 VRAM 반납. |
| ComfyUI 클라우드 | `cloud.comfy.org` | `/api` 접두 + `X-API-Key`. 로컬노드 워크플로만(= 구독 GPU 시간). ⛔ **파트너 API 노드 워크플로 금지**(영상당 추가 과금). |
| 보이스디자인(Qwen) | `:9893` · `qwen-design/` | 지연 로딩 + 유휴 자동 해제. 앱은 서버를 죽이지 않고 `/release` 만. 바로가기로 pythonw 직접 실행(bat 금지 — 검은 창). |
| 방화벽 | Private 프로필 인바운드 9881·8188·9893 | Wi-Fi 가 Public 으로 바뀌면 LAN 이 막힌다(앱 문제 아님). 방화벽·네트워크 설정은 로이가 직접. |

## 6. 만들기 파이프라인 규칙

- 「⚡ 만들기」 = `runMakeAllCore`: 1 TTS → 2 이미지 → 3 비디오 → 4 출력(.vrew / 유튜브 MP4 / 화이트보드). 완성 버튼은 이것 하나(💾 .vrew·MP4 굽기·✏ 렌더 버튼은 없앴다 — IPC 는 남김).
- **병렬**: 로컬 GPU 를 쓰는 작업끼리는 겹치지 않는다. 레인 `_LANES = {tts, image, localGpu, upscale, whiteboard}` · `_runOnLanes`. TTS 는 항상 `localGpu`, 로컬 ComfyUI 이미지·비디오도 `localGpu`, 클라우드는 안 잡는다. 🔴 make-all 내부에서 `enqueue*Job` 을 다시 부르면 자기 자신을 기다려 교착 — 래퍼는 수동 버튼 경로에만. 남의 PC 가 쓰는 GPU 는 `awaitForeignComfyIdle`·`awaitForeignTtsIdle`(fail-open · 상한 10분).
- **게이트(빠진 채로 내보내지 않는다)**: `missingTtsNums`(파일 실재 + 크기 — 헤더만 44바이트 WAV 도 누락) · `missingVisualGroups`(imagePrompt 있는데 그림·영상 없음 · `imageStale` 포함) · `sweepBadVisuals`(검정·노이즈·색깨짐 + **그림 비율이 프로젝트 비율과 다름** 재검사, `.vrew` 직전 — 틀린 비율은 비우고 재생성). 막히면 팝업으로 어느 그룹인지 알린다. 두 경로(export-vrew · make-all 4단계) 모두. 🎤 **make-all 4단계는 게이트 직전에 빠진 음성만 한 번 보충**(v0.9.58 — 제작 중에 고친 문장 · 그래도 빠지면 막는다 · `test:makeview`).
- **출력 방식** `outMode`: 전체 / 🎤 음성만(`withoutVisuals` — 빌드 중에만 그림 참조를 비움, 파일은 안 지움) / 🖼 화면만(`withSilentTts` — 무음은 임시폴더, tts-N 오염 금지). 판정은 `gateVisual`/`gateTts`/`buildForMode` 한 곳.
- **큐(여러 대본) 설정 우선순위** — 헤더(공통)가 이기는 것과 항목이 이기는 것이 다르다:
  - 헤더 우선: 이미지·비디오 **도구**, 이미지 **스타일**, 출력 방식, 완성물 종류, 자막 서식.
  - 항목 우선(없으면 헤더 폴백): **채널**(없으면 헤더 채널 — ⛔ 기본 채널로 조용히 떨어지지 않게), 배속, AI 고지.
  - 🎬 **채널 비디오가 「없음」인 대본은 헤더 비디오 도구를 따르지 않는다**(v1.0.14 · 끄는 쪽만 · `channelOverrides.videoEngine` · 다산의뜰 22편 과금 사고 · `test:chqueue`·channel-voice ⓥ).
  - 🔀 **헤더와 다른 채널 대본 = 그림 스타일·자막 모양·자막 글자 수·완성 종류도 그 채널**(v0.9.42 · `core/queue-channel.channelOverrides` 한 곳 · 같은 채널이면 `{}` = 위 규칙 그대로) — ⚡ 만들기(run-batch)·단계 버튼(`_stageStyle`) 모두 · 이미지·비디오 **도구**는 헤더 하나 · 단계 버튼 TTS 는 그 대본 채널 목소리.
  - **영상 범위 = 대본마다 자기 범위**(`_itemRange`: 저장값 → 그 대본 도입부 끝 → G1). ⛔ 「미지정 = 전체 그룹」 금지(47개 영상 비용 사고). 큐 전체에 같은 범위는 ③ 비디오 「모두 적용」(`apply-range-all` — 누를 때만 · 확인창)으로만.
  - 대본을 열 때 헤더 채널을 그 항목에 박는다(`addItem` 은 settings **병합**). 🔴 모드·엔진 값 **정규화 함수가 선택을 조용히 되돌린 사고가 여러 번** 있었다 — 값을 추가하면 정규화하는 곳(App.jsx 2~4곳 + main run-batch)을 전부 grep.
- 🎬 **영상 만들 그룹 = 범위(N~M) 또는 방식(`vidSel`: 도입부 전체·도입부 홀수·도입부 1번+짝수(항상 1번 포함) · **직접 입력 `list:1,2,5,7` = 적은 번호 그대로**, 빈 입력 = 0개 · 헤더에 N~M 칸은 없다 · 기본 = 도입부 전체 · 우선순위 대본 > 채널 > 도입부 · 옛 vidFrom/vidTo 는 읽지 않는다)**(v0.6.60 · `core/video-select` 한 곳 · 채널 `vidSel` 이 헤더 기본값). 영상 대상을 세는 새 경로는 `rangeNums`/`matcher` 를 거칠 것(범위 직접 비교 금지).
- 🔒 **제작 경로(`runMakeAllBody`·`export-vrew`)는 시작 때 `runCtx = {parsed, scriptPath, outRoot}` 를 고정하고 이름·업로드 제목·배경음악에 넘긴다**(v0.6.98 — 제작 중 큐에서 다른 대본을 클릭하면 `S.*` 가 그 대본으로 바뀐다 · 1009 내용이 `[역사_1007]` 이름·제목으로 구워져 업로드된 사고). 고정 뒤 `S.scriptPath/parsed/outRoot` 읽기 금지 · `vrewBaseName`·`ytMetaFor` 는 ctx 와 함께(`test:runctx`).
- 🎬 **제작은 그 큐 항목만의 칸(`makeRun` · `world-ctx.runPrivate` · v0.9.23)에서 돈다 — ⛔ 제작·큐 루프가 `activeId`/`selectQueueItem` 으로 화면을 옮기지 않는다**(사람은 제작 중 다른 대본을 보고 고친다 · 큐 단계 루프는 `__item` · 제작 칸 DTO 는 그 항목을 볼 때만 · `test:makeview`). 새 제작 입구도 `makeRun` 을 거칠 것. 🔴 **작업 줄을 서는 제작·단건 생성은 누른 순간의 대본에 묶는다**(핸들러에서 `activeItem()` 을 먼저 집거나 `PIN_ON_CLICK` · v0.9.24 — 줄 서는 사이 고른 대본에 작업하던 구멍).
- 🧭 **리본 메뉴(대본·음성/이미지/비디오/완성)도 도는 작업을 따라간다 — 판정은 `core/menu-follow.pick` 한 곳**(v0.9.72 · 동시 진행 우선순위 완성 > 비디오 > 이미지 > 음성 · 사람이 메뉴를 누르면 따라갈 메뉴가 바뀔 때까지 그대로 · 새 진행 팝업·단계를 만들면 여기에도 신호를 넣을 것 · `test:makeview`) · 🪙 회원 크레딧(옛 「포인트」 — 1크레딧 = kie 1크레딧)은 서버 `priming_license` 의 `points_granted`·`points_remaining` 을 **표시만**(`license.pointsOf` · 차감 기준 미정) · 💳 **화면 이름은 「크레딧」(⛔ 「포인트」) — 관리자만 「🧩 kie크레딧 남은 N」 = 이 PC 의 kie 키로 main `licWithKie` 가 직접 조회한 우리 계정 잔액, 회원 화면엔 kie 이름 없음**(v0.9.93 · 로이 2026-10-21 · `test/api-key-ui.smoke.js`).
- 📍 **화면은 렌더러가 만드는 대본을 따라간다**(v0.9.43 · 로이 2026-10-16) — main 제작 루프는 여전히 화면을 옮기지 않고, 렌더러가 진행 정보(`make-progress.itemId`)로 `selectQueueItem` 한다 · ①·② 기준은 `core/follow-target` 한 곳(② = 지금 음성 문장 · 음성이 끝났으면 그리는 그룹 · **① = ② 와 같은 곳**(v1.0.43 · 로이 2026-11-06 — 옛 「방금 완성된 그룹 먼저」 폐기) · ② 가 없을 때만 방금 완성된 그룹) · **사람이 제작 중 다른 대본을 누르면 그 제작 동안 멈춤**(「📍 제작 화면으로」로 다시) · 칸을 만지면 15초 쉼 · `test:makeview`·`test/follow-target.test.js`.
- 중단: `S.abort` 는 main, 렌더러 큐 루프는 `queueAbortRef`. 새 작업 시작 시 반드시 `S.abort = false`. 중단 시 생성 중 표시(`clearGeneratingStatus`) 정리, 폴더·.vrew 자동 열기 안 함.
- 📅 **「오늘 대본」 = 채널마다 게시일(파일 이름 `_MMDD]`·`YYYY-MM-DD`) ≥ 오늘(KST) 중 안 만든 편 전부 · 채널이 섞인 채 게시일 순(= 큐 순서)**(v0.9.85 · 「전부」는 v1.0.60 로이 — 옛 「가장 이른 한 편」 폐기 · 고르기 `core/today-scripts` 한 곳 · 「만들었다」 = main `_scriptMade`(.vrew · 같은 이름 MP4 · 업로드 기록) · 큐 항목마다 그 채널 설정 `_channelItemSettings` · 열기는 `📂 열기`와 같은 `_openScriptEntries` · 📦 **패키징(제목·설명글·태그·고정댓글·썸네일 문구 A) + 🖼 문구가 있는 안마다 썸네일 그림(⚙ 썸네일 폴더 · 없으면 미완 · v1.0.56)이 끝난 대본만 큐에 — 판정 `today-scripts.packagingStatus` 한 곳 · main `open-scripts-list` 가 다시 막는다**(v1.0.55) · 창의 「📦 패키징 없이도 넣기」(기본 꺼짐 · v1.0.69)로 넣은 대본(`it.noPack`)은 ⚡ 만들기 때 패키징을 다시 보고 미완이면 업로드하지 않는다(`noUpload`) · `test:today`).
- 📥 **1.0 자동 넘김 = 받은 편지함(`홈\.priming-maker\inbox\` · 쪽지 JSON) → 이 화면 앱 작업큐 → 큐가 놀면 `_runBatch({common:{auto:true}})`**(v1.0.57 · 요청서 `docs/요청서_1.0자동넘김_렌더큐_2026-11-17.md`) — 받기·거절 사유·쪽지 옮기기(진행중→처리됨/거절)·멈춤 상태·progress.json 은 `core/inbox` 한 곳 · 판정은 `today-scripts.packagingStatus` 를 그대로 · 켜는 스위치 없음(「⏸ 자동 멈춤」 하나) · 🧪 받을 채널 = `auto-make.json` `allowChannels`(기본 고전 하나 · `["*"]` = 전 채널 · 밖이면 거절 「시범 채널 아님」 — 로이 11-17 밤 재개정) · 자동 run 은 묻는 창 없음 · 도구·스타일·완성·**업로드(채널 업로드채널 `ytChannelId` 가 있으면 · ⛔ 옛 `ytAuto` 는 화면에 칸이 없어 보지 않는다)** = 그 채널 설정값(`inbox.autoItemOpts` · v1.0.66 — ⛔ 시험 채널은 `ytChannelId: ''` 로(진짜 업로드) · ⛔ 화면 큐의 「업로드는 헤더 체크박스만」 규칙을 자동 제작에 걸지 않는다 · 그 반대도) · ⬆ **쪽지 `kind:"upload"` = 이미 만든 MP4 만 올린다**(판정 `inbox.checkUploadNote` · 처리 main `_inboxUploadOnly` = 화면 ⬆ 업로드와 같은 `ytMetaFor`·`enqueueYtUpload` · `it.inboxUpload` 는 `_inboxPlan` 이 빼므로 ⛔ 다시 만들지 않는다 · ⛔ 시험에서 진짜 유튜브로 올리지 않는다) · 🔁 **render 쪽지 `"redo": true` = 고친 대본 다시 만들기 — 판정·옮기기는 `inbox.prepareRedo` 한 곳**(대본이 옛 완성물보다 새로워야 · 업로드한 영상이 유튜브에 아직 있거나 확인이 안 되면 거절 · 옛 .vrew·MP4 는 `_구판\<KST>\` 로 ⛔ 지우지 않는다 · v1.0.67) · 🗑 **유튜브에서 지운 영상 = 업로드 기록에 `gone` 을 찍고 기록은 남긴다 — 「올렸음」 판정(`findUploaded`·`_uploadedNames`·`recordsByName`)은 `gone` 을 빼고, 중복 관문은 기록이 맞으면 `videoExists` 로 확인(확인 실패 = 중복)** · ⛔ 로이가 넣은 항목(`it.inbox` 없음)을 자동으로 돌리지 않는다 · ⛔ 화면 없는 order.js 로 돌리지 않는다 · 다시 켜면 진행중 쪽지만 되살린다(「빈 화면」 규칙 유지) · 🪟 단일 실행 잠금은 bootstrap(`--inbox` 두 번째 실행 = 켜진 앱이 받는다) · `test:inbox`.
- 🤖 **2.0 무인 제작 = `node tools/order.js run <주문서>` → 창 없는 Electron(`PM_HEADLESS` · bootstrap 이 업데이트하지 않고 `electron-order` 저장 공간) → main `runOrderHeadless` 한 곳**(v1.0.18 · 계약·판정 `core/order-contract` · 결과서는 한 번만 · 회신 `docs/요청서_2.0무인제작_2026-11-04.md`) — 제작·업로드는 화면과 같은 길(`makeRun`·`enqueueYtUpload`) · ⛔ 주문에 없는 값을 기본값으로 메우지 않는다(거절) · ⛔ 채널 설정 파일을 바꾸지 않는다(`P.setPresetOverride`) · 유료 호출 문 `PM_NO_PAID`(Claude·kie·Gemini 입구) — **새 유료 입구를 만들면 여기도 막을 것** · 2.0 업로드 = 인증 프로필 `youtube-auth.<앱>.json`(공용 클라이언트로 떨어지지 않음) · `test:order`.
- 📺 **2.0 주문의 렌더 규격(주문서 `output` 크기·비트레이트 · `upscale` 그림 확대)은 main `_orderRender` 한 곳 → `renderUploadMp4` 만 읽는다**(v1.0.22 · 덧붙임2 ⑯ ⑰ · 없으면 1920×1080 · 950k · 확대 없음 = 회원 렌더 그대로 · ⛔ 회원·채널사업부 렌더에 이 값을 기본으로 넣지 말 것) — 확대 = `vrew-render.prepareUpscale`(Real-ESRGAN `realesr-animevideov3` · 원본 불변 · 사본 `<편>/_업스케일` · 큰 캔버스에서 perspective → 출력 크기 · 겹친 그림·영상은 확대 안 함) · 자막·카드 ASS 는 1920×1080 좌표 그대로(libass 가 늘린다 — ⛔ 좌표를 출력 크기로 다시 계산하지 말 것) · 규격은 빌드 지문에 들어간다 · `test:order` [7] · `test:mp4` [8b].
- 🎞 **장면 지시 줄(`> 🎞 움직임:` · `> 🎞 판:`) = `core/scene-directives.apply` 한 곳(파서 · 이어받기 둘 다 부른다 · .md 가 정본 · v1.0.31)** — 움직임 값은 ① 칸 메뉴의 여섯 + 없음만(⛔ `VLook.MOTIONS` 에 없는 값을 쓰지 말 것 — 화면이 `.find().label` 로 읽는다) · `test:scenedir`.
- 🎞 **판 따로(`> 🎞 판: 따로` + `> 🖼️ 배경:` · `> 🖼️ 인물:` · v1.0.33) = 무인 주문 `_orderLayerPlates` → `core/layer-plates`(색 빼기 · 점검 · 그림자 · 박스) — 그룹 그림 = 배경판 · 삽입(overlay `kb:'layerFig'`) = 투명 인물판 · 층 움직임 값은 `core/ken-burns` `LAYER_KB` 한 곳(`g.layerOk` 일 때만)** — ⛔ 분리 모델(배경 제거 AI)을 쓰지 않는다(⑩ 라이선스 · 색 빼기만) · 어긋나면 그 장면만 한 장으로 되돌리고 까닭을 결과서에 · 판 그리는 법이 바뀌면 `LP.RECIPE` 를 올린다(지난 판 기록을 다시 쓰지 않게) · `test:plates`.
- 🎨 **코덱스 그림 엔진(`codex:imagegen` · 무인 주문만 · v1.0.33) = `core/codex-image` 한 곳(찾기 · 실행 전 확인 셋 · 사용량 · 한 장)** — ⛔ API 키 · 크레딧 · 스킬의 API 폴백을 쓰지 않는다(확인 셋 하나라도 어긋나면 코덱스 0) · `~\.codex\generated_images` 는 복사만 · 실패하면 재시도 한 번 뒤 **편 통째로 로컬 Qwen**(`_orderCodexRevert` · 섞지 않음) · 동시 ≤ 6 · ⛔ 시험은 `PM_CODEX_FAKE`(가짜 코덱스) 없이 그림을 부르지 않는다(할당량) · `test:codex`.
- 🙅 **2.0 주문 그림체 다듬기 = 주문 `"beauty": false`(사람을 부르는 마디 · PERSON_RE) · `"styleDrop": [마디]`(적힌 마디 그대로) → `style-store.getPrompt` 한 곳**(덧붙임5 51 · `setOrderStyle` 을 켜는 곳은 `runOrderHeadless` 뿐 · finally 에서 끈다 · 그림 캐시 열쇠도 `orderStyleKey` 로 그때만 달라진다 — 안 넣으면 미남미녀 그림이 캐시로 되살아난다) — ⛔ 채널·씨앗 그림체 값을 바꾸지 않는다 · `test:flowfix`.
- 🎞 **2.0 샷 나누기 = 주문 `shots{maxSec,transSec,zoomPerSec,panPerSec}` → `core/shot-plan` → MP4 렌더러만(.vrew 불변)**(덧붙임5 52 · ⑱ ㉕) — 화면 가운데 꽉 찬 한 장만 같은 그림 안에서 틀·움직임을 바꿔 나눈다(겹친 그림·판 따로·영상·「없음」은 그대로 + 정지 목록) · 속도 상한 = smoothstep 꼭대기 속도(평균 × 1.5)로 잰다 · `kb.ease` 없는 트랙은 예전 선형 필터 그대로 · 검수 판 = 샷마다 한 칸 · `test:shots`. 💬 대사 카드 모양 = 주문 `quoteCard{bg,font,accent,text}` → 카드 `qs` → `quoteEvents` 한 곳(없으면 #211A13 · Pretendard 그대로 · `test:nodirective` [3]).
- 🔍 **2.0 주문 검수 판(`review`) = 구운 MP4 에서 프레임을 뽑는다(`core/review-sheet` · ⛔ 렌더러 두 벌 금지) · 🔁 장면 다시 주문(`redo`) = 그 장면 그림을 `_다시주문` 로 옮기고 `imageCleared` → 같은 제작 길**(v1.0.30 · ⛔ 그림을 지우지 않는다 · 지시 줄은 .md 로만 · 업로드한 주문은 거절 · `test:review`).
- 🤖 **2.0 새 채널 등록 = `node tools/order.js register <등록 파일>` → main `_headlessRegister` → `core/channel-register` 한 곳**(v1.0.19 · 결과서 `결과\등록`) — ⛔ 기존 채널·그림체·목소리를 덮거나 지우지 않는다(같은 이름 = 거절 · 같은 값 다시 등록만 됨) · 복사 원본의 정체 칸(`IDENTITY_KEYS` — 유튜브 채널 ID·로고·배경 음악·폴더…)은 새 채널로 옮기지 않는다(새 정체 칸을 채널에 더하면 여기에도) · `test:chreg`.
- 🛫 **큐 ⚡ 만들기는 시작 전에 모든 대본을 `_batchPreflight` 로 점검한다**(v0.9.75 · 막힐 대본(🟥 미확인 경험)을 미리 알리고 멈춤/빼고 진행 선택 · 시작 전에 알 수 있는 새 차단 사유는 여기에 넣을 것 · `test:preflight`).
- ⏸ **「이번 편까지만」**(헤더, 큐 작업 중에만 보임 · v0.5.107): 만들던 대본은 끝까지 마치고 다음 대본부터 안 시작. main `_stopAfterItem` 은 **`S.abort` 와 별개 플래그**(합치면 「끝까지」가 「바로 멈춤」이 된다) — run-batch 시작·끝에서 풀고, 검사는 다음 대본 시작 **전**. `test:stopafter`.
- ⏭ **4단계 .vrew 는 입력 지문이 같고 파일이 기록 그대로면 건너뛴다**(v0.5.108 · `core/build-fingerprint` · 기록 `<출력>/.priming-build/`). `buildProjectVrew` 가 읽는 입력을 늘리면 **`P.vrewInputsOf` 에도 넣을 것**(빠뜨리면 바뀐 설정이 반영 안 된 채 건너뛴다 · `test:buildfp`). 판정은 fail-closed(실패 = 새로 만든다).
- ⬆ **⚡ 만들기가 MP4 를 다시 굽지 않고 넘어가도(「입력이 그대로」·「같은 이름 MP4 건너뛰기」) 자동 업로드 채널이면 업로드 관문으로 보낸다**(v0.6.97 · `uploadExisting` → `maybeAutoUpload` → `runYtUpload` 중복 관문 · `test:makeupload`) — 새로 「건너뛰는」 출구를 만들면 여기도 부를 것.
- 📂 **MP4 모드에서 저장 폴더에 같은 이름 MP4 가 있으면 `askMp4Exists` 로 묻는다**(v0.6.1 · 기본 건너뛰기 · 60초 무응답 = 건너뛰기 · 지문이 같으면 묻지 않음). 새 출력 경로를 만들면 같은 관문을 거칠 것.
- 📊 **진행 팝업**(v0.6.44): 셈은 `core/make-progress` 한 곳(메모리 필드만 — fs 금지), 끝은 `runMakeAllCore` finally 한 곳. 새 단계를 만들면 `_mk.begin/end` 를 달 것. 진행 팝업(만들기·MP4·업로드)은 **한 자리에 겹치고**(zIndex 뒤 단계가 위) 끝나면(실패 포함) 3초 뒤 닫힌다 — 🔴 타이머는 **팝업마다 따로**(`useAutoCloseProg` · 한 효과에 묶으면 1초마다 갱신되는 팝업이 남의 타이머를 지운다 · `test:progclose`).
- 작업 중 절전 차단 `withAwake`(참조 카운트). 완료 후 탐색기를 자동으로 열지 않는다(.vrew 만 연다).
- 🌙 모니터 끄기 감시(v0.5.102): 켜짐은 **전원 기록(566)의 새 RecordId**로 본다(입력 시각 API 는 137초 HID 켜짐을 못 본다 — 실측). **사람 = 키보드(31) 또는 커서 이동일 때만**, 그 밖은 다시 끈다(이유를 못 읽어도 사람으로 치지 않는다) · 8시간·최대 400회. 이 PC 는 끈 지 ~137초에 HID 보고로 켜지고 윈도우 화면 꺼짐 180초 순환(DP 모니터·커서 이동 아님).
- 헤더 버전 표시는 앞 「0.」을 뺀다(`v6.22`) — package.json 은 0.x.y 그대로. 🔢 **패치가 100 을 넘기기 전에 마이너를 올린다**(0.6.0 부터 · 헤더가 패치를 두 자리까지만 보여 5.113 이 5.11 로 잘렸다).
- 🌐 **롱폼/출판은 「세계」가 따로다**(v0.5.103 · `core/world-ctx.js`): `S.parsed·scriptPath·outRoot·preset·mode` 는 **호출이 시작된 세계**의 칸을 읽는다(AsyncLocalStorage). 새 IPC 는 기본이 **롱폼**, `book-*`·`open-book-*` 는 출판, 큐·모드·폴더처럼 화면을 따를 것만 `VIEW_FOLLOW_CHANNELS` 에 넣는다(렌더러가 여러 번 나눠 부르는 제작 루프는 `__world` 를 명시). 화면으로 DTO 를 밀 땐 `pushDtoUpdate`(보는 세계만 보냄)를 쓰고, 렌더러 `setDto` 는 다른 세계 DTO 를 버린다. ⛔ `S.mode = …` 를 세계 전환 용도로 새로 쓰지 말 것(열기 핸들러는 `WORLD.setView`). `npm run test:world`.
- 🩹 **화면(렌더러) 프로세스가 죽으면 main `_guardRenderer`(`core/renderer-guard`)가 이유·화면 메모리를 로그에 적고 다시 띄운다**(v1.0.47 · 제작 도중 백지 사고 · 덤프 `~/.priming-maker/electron/Crashpad`) — 다시 띄운 화면은 `list-queue` 로 상태를 되받으므로 ⛔ 화면만 가진 상태를 새로 만들지 말 것 · `test:rendguard`.
- 🔴 **`pushDtoUpdate`(전체 DTO 생성·전송)를 await 없는 반복 안에서 부르지 않는다** — 몰아서 끝에 한 번, 또는 1초 간격(`TTS_PROGRESS_GAP_MS`). 통합본 3,534문장 건너뛰기에서 응답없음(v0.5.84).
- 🐢 **화면이 자주 부르는 IPC(dto·큐가 바뀔 때마다)는 큐 전체를 동기 fs 로 훑지 않는다** — 💰 큐 비용 셈은 `core/queue-media-count`(비동기 stat 한 번씩 · 대본마다 양보 · 겹친 호출은 한 번에)(v1.0.68 · 큐 28편에서 5초마다 3초씩 얼어 「응답 없음」으로 창이 닫혔다 · `test:qmedia`).
- 🔴 **메인 프로세스에서 동기 자식 프로세스(`execFileSync`) 금지** — 이미지 검사로 앱이 54초 얼었다. 검사는 비동기 + 결과 기억(`_visMemo`) + 동시 4개.
- G: 는 구글드라이브 스트리밍 — 순간 언마운트(16초)가 실제로 있었다. 쓰기·mkdir 은 `P.retryFs`(비동기 1·2·4·8·15초). ENOENT 도 일시 장애로 본다(쓰기 경로에서만).
- 밖에서 .md 가 바뀌면 1.5초 stat 감시로 자동 다시 읽기(`checkExternalScriptChange` — 작업 중엔 미룸, 🔴 비동기 판정 사이 대본이 바뀌었는지 `same()` 을 네 번 확인). 작업본 이어받기 판정은 **문장 시퀀스 비교 + `hashVer` 가 찍힌 해시만 신뢰**(savedAt 금지).

## 7. 기능별 규칙

### TTS
> 🔊 **TTS·목소리·음성 파일을 고치기 전에 [`docs/규칙/TTS.md`](docs/규칙/TTS.md) 를 먼저 읽는다**(목소리 우선순위·두 PC 공유·유료 엔진·요금·캐시 키·빈 음성·숫자 읽기 — 2026-10-09 원문 그대로 옮김).
- ⛔ 속도를 위해 `num_step` 등 품질 설정을 깎는 제안 금지(32) · ⛔ **리미터·압축 금지**(「지지지」 — 정규화는 피크 여유만큼) · 합성은 언제나 정속(배속은 ffmpeg `atempo`) · 결과가 이상하면 엔진보다 **참조음성부터** 의심.
- 📞 **전화번호는 음성만 한 자리씩**(「1577-1000」→「일오칠칠에 일공공공」 · 로이 지정 · v0.8.11 · `readPhoneNumbers` · `test:phone`) — 연도 범위처럼 보이는 것은 문장에 전화 낱말이 있고 뒤에 「년」이 없을 때만 번호로 본다(생몰년 헛변환 금지).
- 🔑 TTS 텍스트 가공은 `processForTTS` 한 곳(⛔ 다른 곳에 가공 추가 금지) · 캐시 키 = 실제 합성 문자열 + 목소리·시드·배속·정규화·무음 — 설정을 더하면 캐시 키에 넣을지 판단 · 엔진 해석·요금은 `tts/tts-engines.js` 한 곳(새 TTS 입구는 preset 을 넘기고 `scriptVoicePreset` 을 거칠 것) · 채널은 `resolvePreset`(낡은 `S.preset` 금지).
- 🔴 TTS 는 직렬 큐 `enqueueTtsJob` · 빈 음성(헤더만)·무음 음성은 시드를 갈아 다시 만들고 게이트가 막는다 · 문장 사이 쉼은 음성 파일의 `apad`(⛔ vrew 에 빈 클립 금지) · 테스트의 정상 음성 픽스처는 소리가 든 WAV.
- 🔊 **Gemini TTS 는 Google 키가 아니라 kie 키·크레딧으로**(v1.0.4 · 로이 2026-10-29 · `core/kie-api.speechToBuffer` 한 곳 · 모델은 3.8 Flash·Flash-Lite 둘뿐 · ⛔ Google API 로 되돌리거나 모델을 더하지 말 것 · provider id `'gemini'` 유지 · `test:tts`).
- 😮‍💨 **문장 앞 들숨 = OmniVoice provider 의 `muteLeadBreath` 한 곳**(v0.9.20 · 길이 불변 · 정적 30ms 기준 · 캐시 키 `lb` 와 짝) — 상세 [TTS](docs/규칙/TTS.md).

### 이미지
- 🧩 **kie.ai = 이미지·비디오 주력 방향(로이 2026-10-17 「장기적으로 kie 하나로」 · v0.9.66)** — 모델 표·가격은 `core/kie-models` 한 곳(엔진 값 `kie:<id>` · ⛔ id 를 바꾸지 말 것) · 요청은 `core/kie-api` 한 곳(오류도 HTTP 200 → 몸의 code · 402/401 = 멈춤) · 키 secret-store `kie` · ② 이미지·③ 비디오 목록은 헤더·채널 편집 모두 `EngineOptions` 하나(= AI 모델만 + 비디오 「없음」 · 옛 엔진은 저장값일 때만 「(옛 설정)」) · `test:kie`.
- 🔁 **ComfyUI·Genspark 는 더 쓰지 않는다(로이 2026-10-21 · v0.9.92)** — 옛 도구 값(`comfy`·`comfy::…`·`genspark`·`rotate`·이미지 빈 값)은 **`core/engine-migrate` 한 곳**이 AI 이미지(`kie:qwen-2-1`)·AI 영상(`kie:minimax-h3`)으로 바꾼다: 채널 저장소(`preset-store.loadAll` 이 바꿔 저장 → main 시작 때 로그) · 화면(`normImgEngine`·`normVideoEngine`) · 제작 입구(`runRotatingImages`·`_genGroupVideosCore`·`runMakeAllBody`) · ⛔ 비디오 「없음」·빈 값은 바꾸지 않는다(조용히 유료 영상을 켜지 않게) · ComfyUI 엔진 코드(`comfy-*`)는 남겼다(관리자 로컬 Qwen·2.0 무인 주문) · `test:engmig`.
- 🗑 **Genspark(브라우저 이미지·영상)·Grok(브라우저·API 영상)·LoRA 수집·Wan 워크플로 코드는 v1.0.49 에 저장소에서 지웠다**(엔진·계정·로그인 자동 입력·순환 설정·xAI 키·`gensparkBrowser` 레인 · ⛔ 되살리지 말 것) — 옛 저장값은 **`core/engine-migrate` 한 곳**이 읽는다(Genspark → AI 이미지·영상 · Grok·Wan 영상 → 「없음」 · 이름표 `LEGACY_LABEL`) · ⛔ 지운 엔진 이름을 코드에 다시 두지 않는다(`test:engmig` [3c] 가 engine-migrate·kie 모델 표 밖을 센다 — kie 의 「Grok Imagine」 모델은 별개).
- 👑 **예외 = 관리자 전용 「🖥 로컬 Qwen-Image 2.1」(`local:qwen-2-1` · v0.9.109)** — 화면은 `owner` 일 때만 · main 은 `isOwner()` 아니면 AI 이미지로 · 이 PC ComfyUI 강제(`_forceLocalComfy`) · GPU 레인은 `_imgUsesLocalGpu` 한 곳 · ⛔ 값을 `comfy…` 꼴로 바꾸지 말 것(이전 규칙이 되돌린다 · `test:engmig` [6]). · 🛑 **그림이 끝나면 ComfyUI 서버를 끈다**(`_withLocalQwenStop` → `comfy-launch.stopLocalComfy` · 전체 = 곧바로 · 그룹 몇 개 = 3분 쉬면 · 런처 `comfy-server.pyw` 프로세스만 · 큐에 남의 작업이 있으면 안 끔 · v0.9.111) · 음성이 도는 중이면 10분 상한 없이 **끝까지** 기다린다(`untilDone` · ⛔ 억지로 겹쳐 돌리지 말 것 — RAM 이 넘쳐 TTS 가 시간초과됐다 · `test:comfylaunch` [12]). · ⏹ **헤더 중단 = 로컬 Qwen 이 그리는 중이면 대기열 비우기 → 멈춤 신호 → 서버 끄기(force)**(`_abortLocalQwenComfy` · v0.9.112 — ComfyUI 는 모델을 올리는 중엔 멈춤 신호를 못 받는다 · `test:comfylaunch` [13]).
- 🖥 **두 PC 가 한 ComfyUI(메인 PC)를 쓴다 — 켜고 끄는 판단은 메인 PC 음성 서버(api.py `/comfy-wake·touch·recent·stop`) 한 곳 · 앱 쪽은 `core/comfy-remote`**(v1.0.39 · 원격 주소면 `ensureLocalComfy` 가 깨우기를 부탁 · 메인 PC 는 끄기 전에 `othersRecent` · 켜기는 예약 작업 `Priming_ComfyUI`(메인 PC 앱이 시작 때 등록) — ⛔ 다른 PC 사용을 묻지 않고 끄는 새 경로를 만들지 말 것 · 연결 실패는 Claude 복구로 넘기지 않는다 · `test:comfylaunch`).
- 🚦 **GPU 우선순위 = 원격(아내 PC) → 이 PC**(v1.0.15 · 로이 2026-11-04) — 차례는 음성 서버 `GpuGate`(api.py) 한 곳 · 「로컬」은 주소로 가른다(⛔ 「Tailscale = 원격」 금지 — 이 PC 앱도 100.x 로 접속) · 미룸 답(503 `X-GPU-Deferred`)은 실패로 세지 않는다 · 로컬 그림은 장마다 `core/gpu-share` 로 양보 · 🖼 **원격 그림(아내 PC 로컬 Qwen · `/comfy-touch`) 중엔 이 PC 음성이 들어가지 않고 모델을 내렸다가 끝나면 다시 올린다**(v1.0.41 · `extra_hold`·`_remote_img_guard` · ⛔ 막힌 로컬 요청을 `/busy` 에 세지 말 것 — 서로 막힌다) · 기록 `data\gpu-priority.log` · 트레이 `scripts\gpu-tray` · `test:gpuprio`. · 🖼🎙 **같은 PC 의 두 Priming(화면 앱 + 무인 제작)도 프로그램 표지 `X-Priming-Proc`(`gpu-share.procId`)로 가른다 — 남의 그림 중엔 이 프로그램 음성이 기다린다(api.py `img-owner`) · 「음성 끝」은 `waitTtsQuiet`(15초 연속 조용) 한 곳 · ⛔ `/busy` 한 번의 0 으로 그림을 시작하지 말 것 · ⛔ 로컬 프로그램끼리 `/gpu-status` 원격 표시로 양보하게 하지 말 것(서로 멈춘다) · 408 은 실패로 세지 않고 10분 뒤 `serverStuck`**(v1.0.42 · `test:gpusame`). · 🧠 **음성 모델은 빈 VRAM(NVML) 5GB 가 있을 때만 다시 올린다(모자라면 503 `X-GPU-Deferred: vram`) · 합성이 3번 연속 음성 길이의 2배를 넘으면 스스로 다시 올린다**(v1.0.44 · api.py `_wait_vram_or_defer`·`_note_speed` — 그림이 VRAM 을 쥔 채 올린 모델이 공유 메모리로 밀려 4~12배 느려졌다 · ⛔ 빈 VRAM 을 `torch.cuda.mem_get_info` 로 재지 말 것(WDDM 은 남의 몫을 안 뺀다) · `test:gpuprio`). · 👥 **GPU 를 「누가·어떤 프로그램이」 쓰나(이름 = 로이판 · 판매판 · 2.0판 — 서버 `_APP_NAMES`·트레이 `EditionOf` 두 곳) = 서버 `/gpu-status` 의 `tts_user`·`img_users`(머리 `X-Priming-App` = `gpu-share.appCode`) + 트레이 「실제:」(성능 카운터) — ⛔ 트레이가 ComfyUI 작업만 보고 「로이」로 단정하지 않는다**(v1.0.45 · 새 GPU 입구는 `procHeaders` 를 실을 것). · 🧹 **음성 모델 내려놓기 = `_drop_model_locked` 한 곳이 라이브러리 lru_cache(`_clear_model_caches` — HiggsAudioV2 `_get_conv1d_layers` 가 토크나이저를 붙잡는다) → cuBLAS 작업 공간 → `empty_cache` 순으로 비운다**(v1.0.48 · 안 비우면 합성한 모델이 내려놓은 뒤에도 VRAM 에 남아 되풀이마다 쌓였다 — 6.7GB · 진단 `GET /mem?deep=1` · ⛔ 「모델 = None」만으로 비웠다고 여기지 말 것 · 시험은 실제 합성을 거쳐야 잡힌다).
- 🧠 **로컬 ComfyUI 는 `--disable-pinned-memory` 로 뜬다**(`comfy-server.pyw` `MEM_FLAGS` · v1.0.3 — 작업 메모리 10.3→2.7GB · 대가 장당 +10초 · ⛔ 이 옵션을 빼지 말 것 · 시험용 덮어쓰기 `PRIMING_COMFY_EXTRA` · 실측 표 작업노트 2026-10).
- 🙈 **사용자 화면에 서비스 이름(kie)·달러 가격을 보이지 않는다**(로이 2026-10-17 — 판매용) — 목록 묶음은 「AI 이미지」·「AI 영상」, 항목은 `☁ 모델 이름` · 로그·오류도 「AI 이미지/영상」·「생성 서비스」 · 🔑 **kie 키 칸은 회원에게도 연다**(v0.9.76 · 로이 2026-10-18 — kie 지원팀이 「회원이 자기 키를 앱에 넣는 것」·「우리 백엔드·키로 대신 호출하고 포인트로 과금」을 허용 · 키를 kie.ai 에서 받으므로 **그 칸에는 서비스 이름이 보인다** — 목록·로그의 이름·달러 숨김은 그대로) · 포인트 정책 정본 = [`docs/회원제-설계.md`](docs/회원제-설계.md) §7-3 · 서버 대행 요청서 `docs/요청서_wise-priming-kie대행.md`(`test:ribbonlead`).
- 📐 **좁은 창(≤1300px) 규칙은 `styles.css` 맨 끝 「v0.9.73」 블록 한 곳** — ② 칸 최소 폭·헤더 `.lbl`·리본 촘촘히를 다른 곳에 따로 두지 말 것(1075px 에서 헤더·리본·#body 가로 넘침 0 이 기준 · 헤더 버튼 글자는 `<span className="lbl">` 로 감싸면 좁을 때 아이콘만) · 🔲 **1366px 은 네 메뉴 리본 모두 한 줄**(넘침 0 · `test:groupops`·`test:relink`) — 1440px 이하 리본 압축(도구 선택 170px · 화풍 표시 62px · 오른쪽 공통 칸 아이콘만)은 그 블록 바로 앞 「v0.9.95」 블록 · 리본 버튼은 `rb-ic`/`rb-t` 두 칸 꼴로(글 한 줄 버튼은 넓다).
- 📐 **리본 첫 칸(📂 열기 · 이미지 도구 · 비디오 도구)은 메뉴를 바꿔도 같은 x** — 줄 첫 이름표 폭 고정(styles.css `.ribbon > .hgroup:first-child > .glabel`) · 도구 선택은 이름표 바로 뒤 · `test:ribbonlead`.
- 🆕 **Qwen-Image 2.1 Turbo (☁ 클라우드 · 🖥 로컬 둘 다 · v0.9.65)** = ComfyUI 워크플로 `comfy/image_qwen21_turbo.json`(v0.7.83 · 프롬프트는 `TextEncodeQwenImage21.prompt` · 1344x768 약 18초 · 서버 ComfyUI ≥0.39 + 모델 3개 필요 · 시험·비교 근거는 작업노트 2026-10). 인물 묘사 충실도는 Krea2 가 낫다 — 이 엔진으로 바꿀 때 인물 일관성을 눈으로 확인할 것.
- 👤 **Qwen 인물 참조 = 얼굴 시트(`characters/<이름>.face.png`) + `char-refs.refGate` 를 통과한 장면만**(v0.7.84 · 샷 크기 낱말 close-up·medium 이 없거나 원경·군중·3명+·18세 미만·카드와 10살+ 차이면 안 붙인다 — ⛔ 지시문만으로 풀려고 게이트를 넓히지 말 것: P0 에서 안 막혔다 · 설계안 `docs/인물일관성-Qwen-설계.md`).
- 🗑 **Flow(이미지·Veo 비디오)는 v0.9.67 에 지웠다**(로이 2026-10-17 「flow 는 더이상 필요없어」 · `flow-engine.js`·`core/flow-accounts.js`·Flow 테스트 삭제) — 옛 저장값 `flow` 는 이미지면 「삭제됐다」 로그 후 건너뜀 · 비디오면 「없음」(큐는 `none` 으로 보정) · ⛔ 되살리지 말 것. 남은 옛 엔진(목록에 없음 · 저장값일 때만 돈다): 나노바나나(유료 API).
- 🧥 **노출 방지 = 인물이 나오는 장면엔 `POS_MODEST`(옷차림 **긍정** 서술 — 부정문 금지) 자동**(v0.6.96 · `buildImagePrompt` 한 곳 · 사람 없는 장면엔 붙이지 않는다 — 사람을 그려 넣는다 · 판정 `PERSON_RE` · 🚫 `no people` 류 부정 토막은 `PERSON_NEG_RE` 로 먼저 지운다 — v0.9.22) · ✍ 자동 작성 요청·대본 작성 가이드도 「옷차림 명시(필수)」. ⚠ 리모션 TSV 그림은 프롬프트를 가공하지 않으므로 해당 없음.
- 🎨 **화풍 = 헤더 스타일 목록의 「📜 대본스타일」(`__script__`)을 고른 때만 대본 `> 🎨 화풍: <id>` 를 쓴다**(v0.7.38 — 옛 「대본 > 헤더」 우선은 폐기 · 대본에 줄이 없으면 만들기 전 `runStyleId` 팝업 · `effStyleId` 한 곳 — 이미지 입구를 새로 만들면 반드시 거칠 것(렌더러는 `runStyleId`) · 캐시 키도 같은 값). id 로 찾는다(같은 이름 둘 있음) · 모르는 id = 경고 + 채널.
- 프롬프트 = `<스타일>, <대본 프롬프트>, …` 부정 절은 **맨 끝으로 모으고 중복 제거**(`normalizePromptNegations`) + 긍정 억제 표현. **항상 마침표로 끝낸다**(Krea2 CLIP 토큰 경계 버그 회피). 재시도·🔄 는 프롬프트 변형 단계를 번갈아 적용.
- 🔴 Krea2 Turbo 는 cfg=1 + negative ZeroOut → **네거티브 프롬프트는 무효**. 글자·잡물은 positive 긍정 서술로, 또는 대본에서 글자 있는 사물을 묘사하지 않는다.
- 이상 판정(`visualStats` rgb24 한 번 호출): 검정 = 평균밝기<10 · 노이즈 = 거칠기≥9 **AND** 구조≤12 · 색깨짐 = 형광 화소≥2.5% **AND** 색거칠기≥5(상수 `BAD_*`, main.js). 🔴 **사람이 첨부한 그림은 판정 제외**(`_userAttached` — `_visKey` 경로+mtime+크기) · 🔴 **`_inDir(media-N)` 밖 파일은 지우지 않는다**(첨부는 원본 경로를 가리킨다). 캐시에서 꺼낸 것도 검사하고 이상하면 캐시 항목까지 삭제.
- ComfyUI: 워크플로 번들(`comfy/*.json`, API 포맷)은 `_ensureBundled` 가 매번 등록·경로 복구. **모델 파일명 불일치는 자동 대체**(`comfy-models`: 정밀도 토큰만 뗀 이름이 같을 때만 — ⛔ turbo·distilled 같은 정체성이 바뀌는 대체 금지). 로컬 3060 은 fp8 에뮬레이션이라 int8/convrot 판으로 자동 교체. 이미지 동시 **클라우드 2 · 로컬 1**(상한 코드 고정 — 3 이상은 검정 유발). 이미지 출력에 안 이어진 가지(LLM 프롬프트 확장)는 걷어낸다. 채널 `imgEngine` 은 bare `comfy`(절대경로 고정 금지). 서버에 모델이 있는지는 로더 하나만 보지 말고 UNET·CLIP·VAE·LoRA·Checkpoint 옵션을 전부 본다(클라우드는 `/api/object_info` 통째 · 9.5MB 라 생성 경로에선 쓰지 않는다).
- `✕` 로 지운 그림은 `imageCleared`(스냅샷 저장) → 캐시에서 되살리지 않는다. 🔄 재생성은 영상이 있어도 이미지만 본다(`imgDone(g, force)`). 대상 0개면 그렇게 로그.
- 🔎 **무료 스톡(Pexels·Pixabay) = 검색은 `core/free-stock` 한 곳 · 넣기는 main `stock-attach` 한 곳**(v0.7.67) — 받은 파일은 `<출력>/_stock/`(media-N 밖 · 번호 이름 금지) · 사람이 고른 자산 표시 · 출처는 `스톡_출처.txt` · 키는 ⚙ API 키(secret-store `pexels`·`pixabay`) · ⛔ E2E 는 `global.__stockKeysTest` + 가짜 fetch 로(진짜 키·API 금지 · `test:stock`).
- 👤 **캐릭터셋 보기 = 로그 상자 👤 탭 + 클립 정보 줄 얼굴 띠(관리자 · 인물 카드 있는 대본만 · 읽기만 · `core/char-sheets` → main `list-char-sheets`)** — 인물 그림 이름은 `characters/<이름>[.<종류>].png`(옆 `.json` 의 `engine` 이 화면에 보임) · ⛔ 이 화면에서 시트를 그리거나 지우지 않는다 · `test:charsheets`(v1.0.25 · 2.0 덧붙임4 ㊺).
- 👤 **인물 일관성 = 나노바나나 즉시 생성 전용**(v0.6.94 · `core/char-refs` 한 곳): 대본 앵커 줄 인물 카드 → `<출력>/characters/<이름>.png` 시트 → 장면마다 이름-그림 쌍 참조 + 「나이·옷은 장면대로」 지시. ⛔ Krea2·Flow 에 붙이지 않는다(로이 실험 2026-10-05 — klein 참조·얼굴 보정 모두 기각, Krea2 + 카드 글 반복 유지). 카드 형식을 늘리면 `parseCards` 와 `test:charrefs` 에.
- 🔑 **Gemini 키는 둘로 나뉜다 — 🍌 나노바나나(이미지) = secret-store `gemini-image`(`SecretStore.IMAGE_ID`) · 🔊 Gemini TTS(음성) = `gemini`**(v0.9.32 · 로이 지정) — ⛔ 이미지 코드가 `gemini` 를, TTS 코드가 `gemini-image` 를 읽지 않는다(`test:keys`).
- 🌙 **나노바나나 2.1 = `gemini`(즉시 · 인물 참조) · `gemini-batch`(배치 · 반값 · 참조 불가)** — 배치 흐름·job 이어받기·429 분류 상세는 [`docs/규칙/나노바나나.md`](docs/규칙/나노바나나.md)(고치기 전에 읽는다) · 엔진 값을 더하면 `runRotatingImages`·헤더/채널 드롭다운 두 곳·`settingsTabForEngine` 함께 · 🛑 하루·무료·충전 한도면 재시도 없이 멈춘다(새 Gemini 입구도 `classify429` 규칙을 탈 것 · `test:g429`).

### 비디오
- 엔진: **☁ AI 영상(kie)** · ComfyUI i2v(LTX2.5 · MiniMax H3 레퍼런스 · LTX2.3 — 목록에는 없고 옛 값·무인 주문용) · 없음(옛 브라우저 영상 엔진은 v1.0.49 에 지웠다 — 위 🗑). 드롭다운은 **헤더 + 채널편집 두 곳이 같은 `EngineOptions`**(v0.9.92 — 목록 = ☁ AI 영상 → 없음 · 엔진 추가는 `core/kie-models` 표에).
- 대상 = 영상 범위 안에서 **이미지 있고 영상 없는** 그룹(이어받기). 직전에 `autoRelinkVideos`(폴더에 남은 `NN_1080.mp4`/`NN.mp4` 다시 잇기, `videoCleared` 는 제외).
- 업스케일은 해상도를 재서 목표 이상이면 생략, **못 재면 건너뛴다(fail-closed)**, `upscale` 전용 레인, auto 모드는 한 영상 5분 넘으면 ffmpeg 로 강등.
- 영상이 TTS 보다 짧으면 `video-fit`(≤1.3배 느리게 / 넘으면 반복+크로스페이드, 결과는 캐시 폴더 · 원본 불변). 🔴 **맞출 길이가 90초 넘으면 파일을 늘리지 않고 Vrew 반복 재생**(`endBehavior:'loop'`) — 18분짜리를 구워 Vrew 가 응답없음이 된 사고.
- 엔진별 노드·판정(LTX·MiniMax)은 [`docs/규칙/비디오엔진.md`](docs/규칙/비디오엔진.md) — **엔진 코드를 고치기 전에 읽는다**. ⛔ 첨부 실패면 그 컷을 만들지 않는다(크레딧 낭비 금지) · 🎬 **MiniMax H3 = 두 꼴**(v0.8.12 · 로이 2026-10-12 「R2V · 공식 가이드」): 🎬 가 `subject_definitions:` 로 시작하면 **공식 R2V 꼴**(대본이 여섯 절·라벨을 쓴다 · 접두사 없음 · `<Subject N> [카드]` → 인물 시트 `<Picture k+1>` · 부정 절 정리 안 함 · `core/mm-r2v` 한 곳) — 그 밖은 옛 꼴(엔진이 `<Picture 1>` 접두사 · 대본에 태그 금지 그대로 · 렌더 전 재고 보호). 👤 **R2V 시트가 없으면 영상 단계가 먼저 만든다**(`_ensureR2vSheets` · v0.9.19 · 나노바나나 → ComfyUI 이미지 클라우드 · ⛔ 로컬 GPU 로 만들지 않는다 — 클라우드 영상은 localGpu 레인을 안 잡는다 · 실패 = 시트 없이).

### .vrew · MP4
- 🔴 캔버스 비율은 **web/shape 오버레이 트랙의 x좌표계**로 인식된다(미디어·자막은 스케일 안 함). 제목 web 트랙에 `assetEffectInfo` 금지(내보내기 실패).
- 자막 위치는 클립별 `captions[].style` 이 지배. 배경음악 = files `BGM` + tracks `type:'bgm'` + asset + **전 clip 링크**(넷 다 있어야 들린다). 트랙 zIndex = `stackRanks`(늘려 끌어온 그림이 위층).
- **유튜브 MP4 = `.vrew` 를 읽어 굽는다**(`core/vrew-render.js`). ⛔ 앱 모델에서 렌더 규칙을 다시 계산하지 않는다(두 벌이 된다). 보정값(글자 ×0.72 · 여백 공식)·함정(zoompan 좌표 · mp3 선언 길이 맞춤 · web 트랙 · 폭 1.008 미반영)은 작업노트 2026-09 「Vrew 없이 유튜브 MP4」. 인코딩 `-bf 0` + maxrate(켄번스 떨림), ⛔ `-aac_coder fast` 금지(음질). 투명 PNG 는 `yuva420p`. 소리 없는 영상은 `hasAudioStream` 으로 거른다. 새 트랙 종류가 생기면 렌더러도 그려야 한다.
- 📥 Vrew 음성 가져오기(`core/vrew-audio.js`): .vrew 는 **읽기만**. 음성 경로 = `clip.words[].assetIds → assets → tracks.mediaId → zip media/<mediaId>.*`(⚠ `files[].name` 은 사람용 이름 · `clip.assetIds` 엔 음성이 없다) · 자막은 `words` 우선(captions 는 남의 문장일 수 있다) · 문장부호 무시 매칭 · 한 문장 = clip 여러 개면 이어붙인다 · 게이트는 **쓴 clip 비율 80%**(일부만 만든 .vrew 는 통과).
- 🔴 **ffmpeg 에 SRT 를 물리면 384x288 좌표계로 3.75배 커진다** → 자막은 PlayRes 를 영상 해상도로 박은 ASS 로. 테스트는 1080 이상에서 화소로 잰다.
- 🏷 **로고 넣기/빼기 = 대본마다 `pr.logoOver{on, path?}`(삽입 리본 「큐 전체: …」 = 롱폼 큐 모두 · 채널 설정 불변 · v0.6.86)** — 실제로 얹을 로고는 `overlay-layers.effLogo(채널, pr)` 한 곳(빌드·지문·① 칸 같은 규칙) · `logoOptsOf` 는 꺼져 있어도 그림·크기를 돌려준다.
- 🏷 **채널 로고 자리 = 대본마다 `logoSide`(↗/↖) 또는 ① 칸에서 끌어 옮긴 `logoPos{x,y}`(이기는 쪽 · v0.6.85)** — 좌표 계산은 `overlay-layers.logoBox(pos)` 한 곳(.vrew 트랙 → MP4 는 .vrew 를 읽는다) · ↗/↖ 를 고르거나 기본 자리 14px 안에 놓으면 `logoPos` 를 푼다 · 작업본·되돌리기·빌드 지문(`vrewInputsOf` 의 `inp.logo.pos`)에 실려 있다.
- 📍 **채널 로고 기본 자리 = 채널 `logoX`·`logoY`(%)** — 자리 우선순위 = 대본이 끌어 옮긴 자리 > 대본 ↖ > 채널 기본 자리 > 오른쪽 위, 판정은 `overlay-layers.posOfLogo` 한 곳(.vrew·MP4·① 칸 · v0.7.71).
- ⛔ **채널 화면 연출(켄번스 구간 · 디졸브 · 오버레이 모션 · 불빛 깜박임)은 v0.9.18 에 뺐다 — 제작이 채널 `kbSeg`·`dissolveSec`·`fx` 를 읽지 않는다**(로이 2026-10-14 · 다시 읽게 하면 칸 없이 숨은 채로 적용된다 · `test:kbseg`·`test:dissolve`). 그룹별 `look.kbSeg` 는 남는다.
- 💡 **설명글은 화면에 늘어놓지 않는다 — `<Hint>` 로 감싸면 바로 앞 칸(없으면 뒤 칸)에 마우스를 올릴 때 팝업**(v0.9.18 · ⓘ 없음 · 줄 차지 없음 · `#hint-float` 한 장 · 칸을 누르면 닫힌다 v1.0.59) — 새 설명도 `<Hint>` 로(`.meta` 설명 줄 금지) · 🔴 **칸 사이에 새 칸을 끼울 땐 옛 `<Hint>` 가 엉뚱한 칸에 붙지 않게 순서를 본다**(`<Hint>` 는 바로 앞 칸에 붙는다 · v1.0.58 사고).
- 💬 **대사 카드 = 화면 카드의 한 종류(`quote` · `> 💬 대사카드:` · v1.0.29)** — 무음은 막간 쉼 길(`pausesOf`)로만 · 그리기는 `quoteEvents` · 🔒 **2.0 의 새 지시 줄은 줄이 있을 때만 켠다 — 줄 없는 출력은 `test:nodirective` 기준(v1.0.28 코드로 찍은 MP4 SHA)과 같아야 한다**(깨지면 의도한 변화일 때만 `--write` + 작업노트에 까닭).
- 📍 **화면 카드 좌표는 `screen-cards.layoutOf` 한 곳 — MP4(`cardEvents`)와 ① 미리보기(`CardPreview.jsx`)가 같이 쓴다**(v1.0.7 · 카드 줄 `| 자리=왼쪽위` = 한쪽 카드 · ⛔ 카드 좌표를 다른 곳에서 다시 계산하지 말 것 · `test:cards` [7] · [화면연출](docs/규칙/화면연출.md)) · 🖼 **자리 없는 해설 카드는 ② 표식을 눌러 전용 클립(그룹 · 그림 = `renderCardStill` 카드 그림 `<출력>/_card/`)으로 만들 수 있다**(v1.0.17 · 클립이 된 카드는 MP4·① 가 따로 안 그린다 — 판정 `clipGroupOf` 한 곳 · ⛔ 카드 그림을 media-N 안에 두지 말 것(번호 정리가 옮긴다) · `test:cards` [8]).
- 🎞 **화면 연출(켄번스 구간 · 디졸브 · 오버레이 모션 — 삼국지 R1~R3)은 [`docs/규칙/화면연출.md`](docs/규칙/화면연출.md)** — 고치기 전에 읽는다 · 전부 opt-in(기본값이면 예전 결과와 같다). 🔴 **ffmpeg `blend` 에서 색 판(c1/c2)에 불투명도 0 을 주면 영상이 흑백이 된다**(v0.7.96) — 효과 시험은 **색 있는 그림 + 채도 측정**으로. 📜 **화면 카드(R4)**: 대본 `> 📜 화면카드: 병기|막간 …` 마커 → MP4 에 낭독 문장 그대로 어두운 판 카드(문장 앞부분이 열쇠 · 못 찾으면 ⚠ 로그 후 그 카드만 건너뜀 · 마커 없으면 예전과 같다). ⏸ **막간 쉼(v0.9.25)** = 채널 `interludePauseSec`·카드 칸 `쉼=` → `.vrew` 빌드가 그 문장 음성 뒤에 무음을 덧댄 임시 사본으로 넣는다 — 🔴 시각을 계산하는 곳(화면 카드·정보 카드·챕터·지문·**SRT** — v0.9.94)은 모두 `P.pausePlanOf` 를 거칠 것(R4 · `test:pause`).
- 📇 **정보 카드(낱말·구간 표지·표·확인표 — 정보튜브 · v0.8.2)는 채널 옵션 `infoCards` 가 켜진 때만**(꺼짐 = 예전과 같다) — 표시 줄 판별은 `이미지:` 가로채기 정규식보다 **먼저**(`sentence-splitter`) · 표·구간 표지는 자막을 가린다 · 규칙 [`docs/규칙/화면연출.md`](docs/규칙/화면연출.md) R5 · `test:info`.
- 📇 **정보 카드 ① 미리보기 = main(`info-preview`)이 렌더와 같은 계산으로 준 프리미티브를 `InfoPreview.jsx` 가 그대로 그린다 — 배치를 화면에서 다시 계산하지 않는다**(MP4 와 어긋난다). 판 자리는 대본 꼬리표 `@왼쪽위` > 얼굴 가림 거부권 > 프롬프트 힌트 > 빈 자리 점수(`core/info-theme`). 미리보기에서 끌기·글자 고치기는 **대본(.md)의 그 표시 줄만** 바꾼다(`core/info-edit` — 검증 재파싱 뒤에만 쓰고 낭독·🖼️·🎬 줄은 불변 · 숫자가 바뀌면 팩트시트 경고).
- 🎞 **정보 카드 안에서 시간에 따라 바뀌는 조각(📊 줄 강조 · ✅ 체크 찍기)은 프리미티브의 `on`(영상 시각)·`onS`(① 미리보기 문장)로만** — 판을 시간으로 쪼개 새 판을 만들지 않는다(판 페이드가 겹친다) · 그리는 법을 바꾸면 빌드 지문 `inp.infoLook` 을 올린다(v0.9.106 · `test:info`).
- ➕ **삽입 그림·영상 모양(채우기·반전·움직임·불투명도·자르기 · v0.9.104)** — 필드는 `core/visual-look` 「삽입 모양」 · 자리 계산은 `ovBox` **한 곳**(.vrew·① 칸 공용) · .vrew 는 Vrew 실측 `editInfo{crop:'inset(..)',opacity,flip}` · 자르기는 사각만 · **배경제거는 하지 않기로 했다(로이)** · 삽입 필드를 더하면 `lookFields`·`cloneOv`·DTO 를 함께(`test:overlay`).
- 🏷 AI 고지 = 채널 `aiNotice{text, unit:time|clip, fromSec/toSec, fromClip/toClip}`(끝 0 = 끝까지) → `aiNoticeTiming` 한 곳(**core/visual-look** · v0.6.88 에 main 에서 옮김 · ① 칸 미리보기는 같은 규칙의 `aiNoticeOn` — MP4 와 같은 자리·크기) · 🏷 **AI 고지 모양 = 채널 `aiNotice.fmt`(자막과 같은 서식 키)·`pos{x,y}`** — 기본·해석은 `CF.aiNoticeFmt/aiNoticePos` 한 곳(① 칸 · .vrew) · **안 고친 고지(`aiNoticeEdited` 거짓)는 .vrew 를 예전과 한 글자도 다르지 않게** · MP4 는 상자 값이 `rgba(…)`(고친 고지)일 때만 글꼴·굵게·기울임·상자를 따른다 · ① 칸에서 고치는 채널 AI 고지는 `set-ai-notice` 로만 저장한다(되돌리기 상태에 채널 값 `st.preset` 이 실린다 — 채널 설정을 바꾸는 새 ① 칸 편집도 이 방식으로) · 대본 🏷 문장 범위가 이긴다 · 켜기는 작업바 토글.
- 👁 **올릴 때 공개 상태 = 채널 `ytPrivacy` → `yt-schedule.privacyFor` 한 곳 — 기본 일부 공개(고정댓글용 · 로이 2026-11-18) · 'private' 만 비공개 · 예약이면 언제나 비공개 · ⛔ 'public' 없음**(v1.0.58 · 업로드 모듈은 `privacy` 만 받는다 · 2.0 주문은 비공개 · 확인표가 다시 읽어 ✅/⚠ · `test:youtube`).
- 🧷 **업로드 마무리(썸네일 A · 재생목록 → 다시 읽어 확인표) = `core/yt-finish` 한 곳**(v0.9.33) — 새 업로드 줄 세우기는 `finish: ytFinishJob(ctx, preset)` 를 싣는다 · 고정댓글·A/B·종료화면·예약은 API 가 없어 Studio 몫(확인표에 ✋).
- ⏰ **예약 업로드 = 채널 `ytSchedule` → `core/yt-schedule` 한 곳 · `runYtUpload` 입구**(v0.9.68) — 적용 여부는 업로드 뒤 `videos.list` 로 다시 읽어 확인표로 · 🔑 「미심사 프로젝트는 API 영상이 비공개로 잠긴다」는 **틀렸다**(2026-10-19 실측 — 구글 공식 문서도 「not restricted to private viewing mode」 · API 감사는 할당량 확대용 · 시험 근거는 작업노트 2026-10) · ⛔ 공개 즉시 업로드 금지 · 심사 서류 `docs/유튜브-API심사-신청서.md`.
- 유튜브 업로드 상세(연결·한도·중복 관문·챕터)는 [`docs/규칙/유튜브업로드.md`](docs/규칙/유튜브업로드.md) — 고치기 전에 읽는다. ⛔ 분석용 `adonairoy` 프로젝트 토큰·`client_secret_*.json` 원본을 쓰거나 저장소에 넣지 않는다 · 🛡 새 업로드 경로는 반드시 `enqueueYtUpload`(중복 관문 `runYtUpload` 우회 금지) · 공용 연결 PC 하루 상한 30편 · API 한도 하루 100편.
- 화이트보드 MP4: 장면 = 그룹(결정론 · 분할은 문장 경계), 주석은 있으면 건너뛰고 그림 지문(`imageSig`)이 바뀌면 영역 재추출, 굶는 영역은 배정 순서로 해결(`findStarved`), 음성은 장면 실측 길이에 맞춰 얹고, 완성물만 다운로드 폴더로. 벤더링 `whiteboard/` 는 여기서 고치지 않는다(상류 `D:\화이트보드` → PATCHES.md). 화풍 이미지 단계는 미완(후처리 우선). 장면 길이 = 그 장면 문장 TTS 합(A/V 싱크) · 영역 하나 2.5초 이상 · 화이트보드로 낼 대본은 H3 당 문장 6개 안팎(25~30초) · 앱 이미지 스타일(스케치 등)은 화이트보드와 충돌한다.

### 자막
> 📝 **자막을 고치기 전에 [`docs/규칙/자막.md`](docs/규칙/자막.md) 를 먼저 읽는다**(줄 나누기 DP · Claude 끊어 읽기 · 적용 범위 · 재생 막대 · 서식 조각·위치 · 글꼴 — 2026-10-09 원문 그대로 옮김).
- 🔑 줄 나누기는 `core/caption-splitter` **유일한 구현**(새로 부르는 곳은 끊어 읽기 marks 를 넘길 것 · `test:capmarks`) · 「모든 자막」 서식은 읽는 곳마다 `CF.withAll(capAll, capSpans, len)` · ⛔ 끊어 읽기에 haiku 금지 · ⛔ E2E 는 가짜 claude 없이 부르지 않는다 · 채널 편집 창에 새 값은 **읽기·저장 두 곳 다**(안 실으면 저장 때 지워진다).
- 🔴 **`core/*.js` 는 렌더러 번들에 들어간다 — CJS 런타임 참조(`require.main` 류 자기검사) 금지**(앱 화면이 백지가 된 사고).

### 🌏 다국어 (일본어·베트남어)
> 일본어·베트남어(참조음성·역대조·루비·글꼴)를 건드리기 전에 [`docs/규칙/다국어.md`](docs/규칙/다국어.md) 를 읽는다.
- 🔴 새 규칙은 **ja/cjk/vi 일 때만**(`core/lang.js` `detectLang` 한 곳) — ⛔ 한국어 경로를 바꾸지 않는다(바꾸면 `test:lang` [7]).
- 🇯🇵 **일본어 인용 뒤 이어지는 글(「…。」と言った)은 한 문장** — `sentence-splitter._protectJaQuotes`(가나 있고 한글 없는 줄만 · 표식 `\uE010~2` — ⛔ 루비 표식 `\uE000~2` 와 겹치게 쓰지 말 것 · v0.9.7 · `test:jaquote`) · 📜 카드는 일본어 문장에 걸리면 명조 Noto Serif JP Medium(`assets/fonts` · 로이 승인 동봉 2026-10-14 · 없으면 Noto Sans JP 폴백) · 인물 카드 이름은 `char-refs.NAME_OK`(가나·한자 포함).
- 🔎 **일본어 역대조 = 읽기(가나) 대조**(v0.9.60 · `scoreJaKana` · 서버 `/ja-kana` fugashi · 받아쓰기 `language:'ja'` 고정 · 루비 낱말 인식 · v0.9.61 루비 낱말마다 읽기가 받아쓰기에 없으면 문장 점수와 상관없이 미달 — 탁음 무시·3글자+ 1글자 차이 허용) — ⛔ 한자 글자 대조로 되돌리지 않는다(루비 있음·없음을 58%·57% 로 못 가렸다) · 서버 기능 없으면 글자 대조로 fail-open · `test:bcja`.
- 🇯🇵 **일본어 읽기는 자리마다 루비(`漢字《よみ》`)로 정한다 — 전역 발음사전보다 루비**(로이 2026-10-17 · 같은 한자가 자리마다 다르게 읽힌다) · 🔴 **루비 읽기(`ttsText`)만 바뀐 문장은 옛 음성을 이어받지 않는다**(v0.9.62 · `overlaySnapshot`·`snapshotMatchesScript` 가 `tt` 를 함께 본다 · `test:jaruby`) · TTS 시작 때 상용한자표(2,136자) 밖인데 루비 없는 한자를 로그·`루비확인_목록.tsv` 로 알린다(`core/ja-ruby-check` · 경고만).
- 🔴 **참조음성은 어느 언어든(한국어 포함) 낱말 도중에 끝나면 안 된다** — 쉼에서 끊고 참조텍스트를 그 구간에 맞춘다(`cutRange`·`refTextForCut` — 안 그러면 끝 글자가 새 문장 앞에 샌다).

- 🖼 **썸네일 편집기(로그 상자 🖼 탭 ✏ 수정 · v0.9.102)** — 설계·약속 정본 [`docs/썸네일-편집기-설계.md`](docs/썸네일-편집기-설계.md). ⛔ 패키징 .md·바탕·`_미확정` 은 읽기만(쓰는 곳 = 완성본 폴더 안 + `_캔바원본\` 보존) · ⛔ 기존 완성본을 보존 없이 덮지 않는다(`core/thumb-edit.saveFinal` 한 곳) · 한 썸네일 모든 줄 같은 크기 · 글자는 왼쪽·가운데 6칸만 · 문구를 고치면 사이드카 `로이수정`(패키징 반영은 채널사업부) · 살색 판정은 `core/skin-region` 한 곳 · 문구 = 한 줄 입력(「/」 줄바꿈) + 글자 범위 색(모델은 `core/thumb-edit` 한 곳) · 이전 버전 되돌리기도 **먼저 지금 파일을 보존한 뒤** 복사(`restoreVersion`) · 새 글꼴을 동봉하려면 로이 승인(`test:thumbedit`).

### 대본 · 편집 · 보기
> ✏ **대본 파싱·문장 편집·합치기/나누기·🟥 경험 표시·되돌리기·작업본을 고치기 전에 [`docs/규칙/대본편집.md`](docs/규칙/대본편집.md) 를 먼저 읽는다**(2026-10-09 원문 그대로 옮김 · 대본 형식 정본은 `docs/대본-작성-가이드.md`).
- 📄 **대본 보기·A4·인쇄의 문단 = 대본(.md)의 빈 줄 문단**(그룹 아님 · v0.8.9 · DTO 문장 `para` ← `readerParas`/`alignParas`) — 새 문장 생성 경로가 .md 를 다시 파싱하면 `pr.readerParas` 도 갈아 끼울 것 · 📘 대본 작성 기준 정본 = `docs/대본-작성-가이드.md`(앱 「📘 작성 기준」이 그대로 보여 준다 — 기능을 바꿀 때마다 함께 고친다 · §2 발행 세트).
- 🔢 **문장 분할 식은 `sentence-splitter` 의 `SENT_RE` 한 곳 — 숫자 사이 마침표(3.5)는 문장을 끝내지 않는다**(v0.8.10 · `test:decimal`) · 🔴 분할 규칙을 바꾸면 **`SNAP_HASH_VER` 를 올린다**(해시가 같은 옛 작업본이 옛 문장을 들고 이어받아 화면 편집 검증이 전부 거부된다) · 경계만 바뀐 그룹은 `sameGroupText` 로 그림을 이어받는다.
- ⛔ 「이미지 줄이 없으면 앞 그림」 식 암묵 규칙 금지 · .md 는 **그 범위만 치환 + 검증 재파싱 뒤에만** 쓴다 · 문장을 고치는 새 경로는 이력 `record` 를 거치고 끝에 `syncSnapshotNow()` · 🔴 화자가 바뀐 문장은 음성을 물려받지 않는다.
- 💾 **대본 .md 덮어쓰기는 `writeScriptAtomic`(`core/atomic-write` · 임시 파일 → rename) 한 곳**(v0.9.94 — 제자리 `writeFileSync` 는 쓰는 도중 꺼지면 대본이 반쪽이 된다) · 새로 대본을 쓰는 곳도 이것으로(`test:atomicmd` 가 직접 쓰기 0곳·호출 수를 센다).
- ⛔ **분할·합치기에서 프롬프트·그림·음성을 비우지 않는다**(빈 그림·빈 음성 금지 — 이어 붙이기·쉼에서 자르기·visSpan) · 지우는 파일은 `.priming-undo/` 로 옮긴다 · 작업본 스냅샷은 지우지 말고 격리 · 통합본은 자산을 **복사**(⛔ 원본 참조 · ⛔ .vrew 자르기·합치기).
- 🟥 경험·🟨 해석 표시 문법은 채널사업부 화자 규약과 공유(바꾸면 알릴 것) · ⛔ E2E 는 `PM_ROY_BANK_DIR`·`PM_ROY_HOME` 없이 은행을 쓰지 않는다(로이의 진짜 은행) · 맞춤법 검사 ⛔ haiku·자동 저장마다 호출 · 대본 글자 수를 제목 줄에 적지 않는다.
- ⌨ **② 클립: 한 번 클릭·방향키 = 선택만 · Enter·더블클릭 = 편집 · Space = 재생/멈춤**(로이 확정 2026-10-20 — 옛 「옮기면 바로 자막 칸」 폐기 · 상세 [클립화면](docs/규칙/클립화면.md)) · 🔴 코드가 편집칸을 열 땐 `openEditAt` 또는 `detail:2` 클릭으로(`el.click()` = 선택만 — 「＋ 클립 추가」 뒤 편집이 안 열린 v0.9.95 사고).
- 🧩 **② 클립 칸·그룹 칸·클립 도구 막대의 화면 규칙**(막대 메뉴·숨김·스크롤 · 도입부 노랑 · AI 고지 팝업 · 체크박스 · 그룹 칸 · 재생 멈춤 · Home/End)은 [`docs/규칙/클립화면.md`](docs/규칙/클립화면.md) — **그 화면을 고치기 전에 읽는다**. 🔴 「막대가 안 보인다」는 코드가 지워졌다는 뜻이 아닐 수 있다(먼저 `test:cliptb`·`test:cliptbscroll` 로 재현) · E2E 는 `renderer/dist` 를 읽는다 — 화면 코드를 고치면 `npm run build:renderer` 뒤에 돌린다.

### 채널 · 스타일 · 공유
> ⚙ **채널 프리셋·채널 편집 창·⚙ 설정 팝업·API 키·이미지 스타일·목소리 분류·계정을 고치기 전에 [`docs/규칙/채널설정.md`](docs/규칙/채널설정.md) 를 먼저 읽는다**(2026-10-09 원문 그대로 옮김).
- 🧩 **채널 편집 창 = 5탭(채널·기본·음성·자막·제작 도구·폴더에서 기본+음성을 합침 · 탭 id `basic`)** — 칸은 균등 카드 `.eqgrid`(`--n`), 탭마다 본문 490px 안·스크롤 없음(v0.9.84 · `speaker-ui.smoke` 가 높이 검사).
- 🔒 자격증명은 `safeStorage` 암호화(평문 저장 거부 · 렌더러로 비밀번호를 돌려주지 않는다) · API 키 원문을 로그·메시지에 싣지 않는다 · 키 검증은 `core/api-key-check.js` 한 곳(**읽기 전용·무료 GET 만** — 새 유료 키도 여기에) · 자동 로그인은 1회 시도 후 CAPTCHA/2FA 면 사람에게.
- ⚙ **설정 탭 = 판매자 🔑 API 키 · 🖧 서버(TTS 서버 주소·영상 업스케일) · 📺 · 📁 · 👤 / 회원 = 🔑 · 📺 · 📁 · 👤**(v0.9.92 · `SETTINGS_TABS(owner)`·옛 탭 이름은 `SETTINGS_TAB_ALIAS` 한 곳 · 🎛 ComfyUI·🌐 브라우저 탭은 뺐다) · 회원 🔑 = 맨 위 🪙 포인트 안내 + 「내 kie.ai 키(선택)」 · Claude · 스톡 · TTS(나노바나나 칸은 판매자만) · 서버 대행이 붙으면 `KIE_PROXY_READY` 를 true 로(`test:keys`).
- 새 설정 칸은 ⚙ 설정 탭에, 설명글은 `<Hint>` 로 · 채널 편집 「자막·분할」 탭은 스크롤 없이 한 화면 · ⛔ 채널 이름 유사도 자동 매칭 금지 · 채널 목록은 파일 순서 그대로(`srv:` 참조음성은 정규화에서 지우지 않는다) · 목소리 분류는 `tts/voice-tags.js` 한 곳(서버 공유).
- 🎬 **밖으로 나가는 로그에 YouTube 에서 받은 값(채널 이름·영상 제목·재생목록 이름·영상 ID)을 싣지 않는다**(v0.9.69 · `log-scrub.scrubYouTube` — 새 유튜브 로그 줄은 이름·제목을 「」 로 감쌀 것 · 구글 심사 방침 문장의 근거).
- 🔄 **앱 안 업데이트 단추(헤더 ⟳) = 시작 때와 같은 `light-updater.applyUpdates` 한 곳**(v0.7.9) — 작업 중(`_awake.n`)·개발 실행·새 버전 아님이면 적용하지 않고, 파일을 바꾼 뒤에만 다시 시작한다. 업데이트 방식을 바꾸면 시작 경로와 단추 경로를 함께 본다(`test:update`). 앱 이름 클릭은 고정 주소(`open-tube-site`) 하나만 연다.
- 🌐 **바깥 링크는 main `openLink` → `core/link-opener` 한 곳**(v1.0.21 · ⚙ 설정 → 👤 계정·📺 「링크 브라우저」 = 시스템 기본 · 깔린 Chrome·Edge·ego lite(+ 프로필 `--profile-directory`) · 주소만 넘기기(클립보드 · 무인은 JSON)) — ⛔ main 에서 `shell.openExternal` 을 직접 부르지 않는다(`test:linkopen` 이 센다) · 무인 실행은 유튜브 연결 말고는 열지 않는다 · E2E 는 로이 설정 파일 대신 TEMP·`PM_LINK_SETTING`.

### 🤖 Claude API
- **LLM 글·그림 판단은 `core/claude-api` 한 곳**(v0.7.94 · 키·모델 = secret-store `claude` · ⚙ 설정 → 🔑 API 키) — ⛔ **Ollama·Gemini 글 생성은 뺐다**(로이 2026-10-11 · Gemini 키는 나노바나나·Gemini TTS 용으로 그대로) · 쓰는 곳: ✍ 빈 프롬프트 채우기 · 🔁 이미지/영상 프롬프트 다시 쓰기(`generate-prompts-api` mode) · 🔍 그림 검수(보고만 — 다시 그리기는 로이가 고름 · 첨부 그림 제외) · 끊어 읽기·맞춤법(키 없으면 CLI) · 목소리 설명 번역 · 🎨 보이스디자인 설명 · 📖 책 소개·교정(원고 불변 · 보고서만).
- 🎯 **Claude 모델은 쓰는 곳마다 고른다**(v0.9.67 · `CA.USES` 표 · secret-store `claude.uses` · 비우면 기본 모델) — 새 Claude 입구는 `ask({ use: … })` 로 이름을 댄다(이름 없는 입구는 `test:claude` 의 claude-uses 가 잡는다) · 쓰임을 새로 만들면 `USES` 에 넣는다.
- 💬 **「프로그램에 묻기」(로그 상자 💬 탭 · v0.9.77)는 읽기 전용 — 입구는 main `app-ask` 한 곳(`CA.ask({use:'helper'})` · 기본 Sonnet) · 로그는 `log-scrub` 후에만 보낸다 · 질문으로 설정·작업을 바꾸게 만들지 말 것**(`test:apphelper`).
- ⛔ **E2E 는 `global.__claudeApiTest = {cfg, fetch}` 가짜 없이 부르지 않는다**(`PM_UI_SMOKE` 면 가짜가 없을 때 키 없음으로 본다 — 로이 충전금 · `test:claude`) · ⛔ 모델 목록에 haiku 를 넣지 않는다(끊어 읽기가 관형절을 가른다) · 새 LLM 입구는 `CA.ask` 를 거칠 것(비용 로그 💳 가 한 곳에서 나온다) · ⛔ npm SDK 를 들이지 않는다(전역 fetch — 라이트 업데이트).

### 브라우저 자동화 공통
- 크롬 실행 실패 = 프로필 정리(`core/chrome-profile.cleanProfile` — 락 + `exit_type`) 후 1회 재시도 → 번들 Chromium → 사람 말 오류. 번들 설치는 ⚙ 계정 「⬇ 브라우저 설치」(⛔ `npx playwright install` 은 버전이 달라 소용없다).
- 접속 대기는 `load` + 준비 신호 폴링(⛔ `networkidle` 금지 — SPA 는 닿지 않는다). 셀렉터를 못 찾으면 화면 상태를 덤프(`[DUMP …]`)해 로그로 — 다음 수정의 근거.
- 다운로드는 새 탭(about:blank)을 남긴다 → 전송이 끝난 뒤 `_closeBlankTabs`. ⛔ 앱 밖에서 같은 프로필을 열지 말 것. ⛔ 모더레이션을 우회하지 않는다(순환이 정답).

### STT · 받기
- STT 입력은 **mp3·wav·flac 만 직접**, 그 밖은 `transcribeLong` 입구에서 mp3 변환(화이트리스트 — ⛔ 확증 없이 넓히지 말 것). 청크 0.3초 미만 꼬리는 버린다.
- 📥 **다운로드 · STT = 한 창**(v0.9.44): MP4 최대 해상도·MP3/M4A·자막만 또는 함께 저장(SRT/VTT/TXT), 언어·수동/자동 트랙 선택. STT와 자막 파일 저장은 독립. 실행해도 창을 유지해 안에서 진행·결과를 표시한다. 영상 기본은 최고 화질, 같은 해상도는 H.264/AAC 우선.
- 📥 다운로드(yt-dlp): 작업 시작마다 공식 nightly 최신 릴리스 확인 → 새 버전만 자동 설치(실행·버전 검증 후 교체). 최신이면 재설치·하향하지 않으며 동시 준비는 공유한다. 다운로드 실행 중에는 교체를 보류하고 실패하면 기존 도구를 보존한다. 버전·채널·수동 업데이트 버튼은 표시하지 않는다(v0.9.45). 403을 구버전으로 단정하지 않는다. `--no-playlist` 기본(채널·재생목록 전체만 명시 선택하고 편수 확인) · 한글 제목 유지. 자막 원본 언어 기본, 다른 언어는 명시 선택. 원본은 한 트랙만 요청한다. 비메오는 플레이어 주소 재시도. 전사는 한 번에 하나.
- 🐢 **여러 편 받기는 유튜브에 몰아치지 않는다**(v0.9.116 · 429): 정보 확인 결과로 받기(`--load-info-json` — 같은 영상 두 번 묻지 않음) · 이미 전사한 `[id].txt` 는 묻지 않고 건너뜀 · 막히면 실패로 넘기지 말고 쉬었다 같은 영상부터(3·10·20분 → 멈춤 · 「로봇 확인」도 막힘 · ⛔ 클라이언트 바꾸기·남의 프로그램 쿠키 가져오기로 우회하지 않는다 — 5종 모두 같은 거절 실측 · ✅ **예외(로이 2026-11-04 · v1.0.23) = 관리자 전용 「🔑 유튜브 로그인」**: **진짜 크롬(없으면 엣지) 새 임시 프로필 창**(`core/yt-login` · CDP 로 쿠키만 읽음 — ⛔ 앱 안 Electron 로그인 창·UA 꾸미기는 구글이 막는다·쓰지 않는다)에서 **채널·애드센스와 무관한 전용 구글 계정**으로 로그인 → 쿠키를 `core/yt-cookies` 가 OS 암호화로 저장 → `_spawnYt` 한 곳이 `--cookies` 로 붙인다(4K Video Downloader+ 가 막히지 않는 이유 = 구글 로그인 쿠키 · ⛔ 회원 PC·채널 계정 금지 · ⛔ 쿠키 값을 렌더러·로그로 보내지 않는다 · `test:ytcookies`)) · 🔁 「실패한 영상만 다시」 항목은 main `_lastDlRetry` 만(화면에서 폴더 경로를 받지 않는다 · v0.9.117 · `test:dlretry`) · 🔤 yt-dlp 는 늘 `--encoding utf-8`(v0.9.115 — 새 판이 CP949 로 이름을 내 받은 파일을 못 찾았다) · `test:urldl`.
- 🌐 **「영상이 있던 페이지」(referer) = `MD.normalizeReferer` 한 곳(origin 만 보낸다) → `refererArgs` 를 정보 확인·받기·자막 복사가 함께 싣는다**(v1.0.70 · 카페 안에서만 재생되는 비메오 embed-only · 「실패한 영상만 다시」는 항목에 실린 값 · ⛔ 글 주소 전체를 밖으로 보내지 않는다 · `test:urldl`) · 🔎 **글 속 영상 찾기 = main `dl-find-embed`(전용 저장 공간 `persist:dl-embed` 창 · 로그인은 사람이) → 프레임 주소만 `core/embed-find.pickEmbeds` 한 곳이 고른다**(v1.0.71 · ⛔ 그 창에서 페이지 스크립트를 돌리지 않는다 · ⛔ 앱 쿠키와 저장 공간을 섞지 않는다 · E2E 는 127.0.0.1 가짜 글 + `global.__embedFindExtra`).
- 🧹 **받기가 성공하면 그 영상의 `.part`·`.ytdl` 조각을 지운다**(v1.0.16 · 이름 모르면 이번에 새로 생긴 것만 · 실패 땐 이어받기용으로 둔다 · `test:urldl`).
- 🎵 mp3 추출은 ID3v2.3(스마트폰 한글 태그).
- 📥 **받기·전사·mp3 추출은 제작과 중단 플래그·GPU 를 따로**(v0.5.104): 자기 플래그 `_dlAbort`(받기 패널 ⏹ = `dl-abort`), ⛔ 이 핸들러들에 `S.abort` 를 다시 쓰지 말 것 · 전사만 `localGpu` 레인(TTS 와 직렬). 헤더 버전은 `shortVer`(v5.10).

### 리모션 · 출판
> 📖 **출판·리모션 코드를 고치기 전에 [`docs/규칙/출판.md`](docs/규칙/출판.md) 를 먼저 읽는다**(조판·판권·표지·ePub·부크크 등록 자동 입력 규칙 전부 — 2026-10-09 이 문서에서 원문 그대로 옮김).
- 🔁 **부크크 판권은 두 단계 — ① 발행일·ISBN 없이 PDF 로 심사 신청 → ② 통과 뒤 부크크 메일이 준 발행일·ISBN 을 넣고 다시 만들어 회신**(로이 2026-10-21) · ⛔ ① 에서 빈 발행일·ISBN 을 오류로 막거나 값을 지어내지 않는다 · 정본 발행일 = 부크크 메일의 날 · 값은 날짜만(「발행일」 라벨은 판권이 붙인다 · v0.9.90).
- 📬 **부크크 판권 수정 회신 = 출판 패널 버튼 하나(`book-mail-auto` · v0.9.53 · 확인창 없이 발송 — 로이 2026-10-16)** — 대신 책·판이 메일 제목과 다르거나, 추가 요청·정규식/Claude 값 불일치·이미 회신이면 그 판은 보내지 않는다(⛔ 이 멈춤 조건을 풀지 말 것) · 두 판 판권 값은 **먼저 다 쓰고** 판마다 PDF→발송(초안 뒤 원고가 바뀌면 발송이 막힌다) · Gmail 연결 칸은 ⚙ 설정 → 👤 계정 탭(`BookMailConnect`) · 🔑 `invalid_grant`(연결 만료 — OAuth 앱이 「테스트」면 7일마다)는 `gmail-client.token()` 한 곳이 연결을 끊고 「만료」로 알린다(v1.0.12) · `test:bookmail`. · 📬 **원고 없이 = 출판 첫 화면 단추(`book-mail-inbox` · v1.0.8)** — 메일 → 원고 폴더에서 `# 제목`(짧은 제목·부제 포함 둘 다)으로 원고 찾기(`core/book/script-find`) → 「원고 열기」와 같은 길로 열고 같은 `runAuto` · 원고를 못 찾거나 여럿이면 그 책은 보내지 않는다 · 메일의 ⓒ 줄은 판권지 정보(`> 저작권:` 에 넣는다 · 추가 요청 아님 · v1.0.11) · 📮 자동으로 못 보낸 판(첨부 18MB 초과·추가 요청 등)은 결과의 `manual` → 「직접 보내기」 팝업(단추는 main 이 알려 준 메일·파일만 연다 · v1.0.13).
- 📌 **출판 쪽수는 확정(내지 PDF)·잠정(미리보기)을 가른다 — main `bookPagesState` 한 곳**(v0.9.87) · ⛔ 잠정 쪽수로 표지 치수·최소 쪽수를 「고쳐야 할 것」으로 판정하지 않는다(점검 상태 `pending`·`todo`) · 작품 폴더 완성 파일은 이 권 이름으로 거른다(`listBookOutputs`) · ⏹ 만들기 취소 = `pdf-builder.cancelAll`(⛔ `S.abort` 와 섞지 않음 · `test:book` book-cancel) · 🔴 **미리보기 쪽수 보고는 지금 뷰어 + 화면에 그려진 쪽 수와 같을 때만**(`core/book/preview-pages` · v0.9.88 — 새 미리보기가 시작돼도 옛 뷰어가 버려진 문서에서 돌다 중간 쪽수를 보고했다).
- 🔢 **판권 ISBN 은 업체 메일에 적힌 꼴 그대로(하이픈 포함)** — 비교만 숫자로(`resubmit-mail` `isbnText` · 숫자만 넣어 하이픈 없는 PDF 를 보낸 사고 v0.9.53) · 📌 **내지 PDF 를 만든 뒤 원고·조판이 그대로면 미리보기 쪽수 보고로 덮어쓰지 않는다**(`_builtPages` — 미리보기가 31·177쪽 같은 중간 숫자를 보고했다).
- 🔁 **이미 회신한 업체 메일에 다시 보내는 것은 로이가 「다시 보내기」를 누른 때만**(`resend` · 회차 `round` 로 중복 열쇠 분리 · v0.9.55) · 📜 출판 로그는 왼쪽 「로그」 탭에서만(패널 아래 고정 칸 없음).
- ⛔ 부크크 자동 입력은 **입력·파일 첨부까지만** — 저장·5단계 「도서제출」·유통 신청·최종 입점 클릭 금지(테스트가 소스로 검사) · 판매 등록·ISBN·최종 제출은 로이 몫 · 종이책+전자책 한 번에 **등록**은 없다(항상 종이책 먼저). · 🛑 등록·유통 현황의 중단 판정은 번호표 `workAbortEpoch`(⛔ `S.abort` — 롱폼을 멈춘 뒤 남은 값으로 바로 「중단됨」 · v0.9.108).
- ⛔ 부크크 글꼴은 이 PC 의 `_공통\부크크자료\글꼴` 에서 읽기만(`assets/fonts/book` 복사·동봉 금지) · 그 밖의 글꼴도 로이 승인 없이 동봉하지 않는다.
- 🧰 **리모션 그림·영상 도구는 리모션 화면에서 따로 고른다**(v0.7.86 · `_remotionImgTool`/`_remotionVidTool` — ⛔ 헤더·ComfyUI 설정 파일을 바꾸지 않는다 · 레인은 고른 도구로) · 그림 TSV 6번 칸 = 영상 지시문(채운 장면만 같은 이름 .mp4).
- 🎓 **강의 HTML 굽기 = 리모션 화면표(`파일명<탭>틀<탭>내용`) → `core/lecture-html`(CSS 애니메이션만 · ⛔ GSAP · ⛔ HyperFrames clip) → `core/lecture-render`(HyperFrames 는 저장소 밖 `~/.priming-maker/hyperframes` · ⛔ package.json)**(v1.0.34 · 2.0 ㊿ · 관리자 전용 `FEATURES.lecture` · 화면표를 열 때만 · 상세 [출판](docs/규칙/출판.md) · `test:lecture`).
- 📐 **출판 왼쪽 탭(495px)은 카드(`.bkcard`) + 2~4열 격자(`.bkg2`·`.bkg3`·`.bkg4`·`.bkreg-2`)로 짜고, 설명은 화면 줄 대신 `title` 팝업으로만**(v0.9.56 · 로이 2026-10-17 — 버튼만 키우지 말 것 · `field`/`select` 는 도움말을 title 로만).
- 📑 **출판 왼쪽 메뉴 = 4탭**(구조·정보 / 판권 / 표지·조판 / 등록·유통 · v0.9.15 · 옛 id 는 `TAB_ALIAS`) · 📊 유통 현황 = `core/book/retail-status` — 부크크 bookRetail 은 **읽기만**(⛔ 클릭·제출 금지 · `test:book` 이 소스 검사) · 아마존·D2D 는 수동 기록뿐(자동 조회 없음).
- 📁 **완성 폴더 = `종이책/`·`전자책/` × `01_완성본·02_표지·03_내지(·04_epub)`, 완성본 이름 꼬리 `_완성`**(v0.9.12 · 로이 2026-10-14) — 경로·찾기는 `core/book/out-layout` 한 곳(⛔ main 에서 `path.join(outRoot, …)` 로 완성 파일 경로를 직접 만들지 말 것) · 다시 만들면 같은 경로를 덮어써 첫(발행일·ISBN 없는) 파일은 남지 않는다 · 종이책 완성본 첫 쪽 = 표지 펼침면 전체(전자책만 앞표지 1쪽 · `pdf-pack.printFullPdf` 한 곳 — 기록만 바꾸고 코드는 앞표지 자르기로 남았던 v0.9.13 사고 · `test:book` print-full) · 아래 줄의 「표지+본문」은 평면(비-완성 폴더) 옛 이름.
- 📄 **완성 PDF = 판마다 표지 · 본문(내지) · 표지+본문 셋 · 부크크 전자책은 `[전자책] …_표지+본문.pdf` 업로드(3단계 = `_표지.pdf`) · ePub 은 선택**(v0.8.14 · 로이 2026-10-12 · 묶기는 `core/book/pdf-pack` · 종류 판정은 `bookOutputKind` 한 곳 — 접두로 가른다).
- 🛒 **크몽판 PDF = `edition:'kmong'` → `core/book/kmong-build`·`kmong-check` 한 곳 · 규격 값 `PLATFORMS.kmong` 한 곳**(v1.0.50) — 🔴 크몽판 판권은 허용 목록(`kmongColophonMeta`)만(⛔ ISBN·발행일·펴낸곳·정가 등 부크크 판권 정보 · 로이 2026-11-11) · 🔴 완성 PDF 에 「부크크」·「BOOKK」·「ISBN」·ISBN 꼴이 있으면 점검이 막는다(fail-closed · 막힌 파일은 잠그지 않는다) · `[크몽]` 파일 종류는 `out-layout.outputKind` 한 곳 · 상세 [출판](docs/규칙/출판.md) · `test:kmong`.
- 🇺🇸 **영어책(KDP·D2D 해외 플랫폼 · v0.9.0)**: 메타 `> 언어: en` → 조판·ePub 영어(`core/book/book-lang` 한 곳 · 본문 글꼴 Crimson Text) · ⛔ 한국어 경로 불변(`test:book`) · KDP + 한국어 = 점검 오류 · 규격 값은 `platform-presets` 한 곳(내지 `interior-check` · 전자책 `ebook-overseas`) · [`docs/규칙/출판.md`](docs/규칙/출판.md).
- 규격(용지·책등·날개)은 main `bookSpec()` 한 곳 · 출력 폴더는 `bookOutRoot` 한 곳 · 원고 메타 문법(`날개`·`[앞날개]` 등)을 바꾸면 출판 세션에 알린다 · 리모션은 전용 TTS 캐시(⛔ 공용 캐시 — 롱폼 타이밍이 깨진다).

## 8. 코딩 함정 (이 환경에서 실제로 밟은 것)

- 🔴 **미정의 식별자는 빌드·단위테스트가 못 잡는다**(`imgEngine`·`onPickImgEngine`·`label`·`failCount` 사고). main.js 를 고치면 **`npm run test:makeall`(무음 E2E, 20초)** 을 반드시 돌린다. 함수 블록을 지울 땐 아래 어디까지 지워지는지 눈으로 확인.
- 🔴 **셸이 역슬래시·백틱을 먹는다**(heredoc·`node -e` 에서 `\b`→0x08, `\n`→줄바꿈, `'\0'` NUL). 백슬래시가 든 코드는 **Write/Edit 도구**로, 편집 뒤 제어문자 검사. 한글 파일명 비교는 node 로(PowerShell 5.1 은 ANSI 로 읽는다).
- 줄끝: `.gitattributes` `* text=auto eol=lf` → 커밋 blob 은 LF. 원문을 `\n` 으로 자르는 테스트는 먼저 정규화. ⛔ `grep -c $'\r'` 로 재지 말 것(Git Bash 에서 글자 r 을 센다).
- ⚡ **목록(Cards)은 그룹마다 `MemoCut` — 열쇠(`cutKey`)가 같으면 다시 그리지 않는다**(v0.5.95). 그룹 모양에 새 값을 쓰면 **`cutKey` 에 넣을 것**(안 넣으면 바뀌어도 화면이 그대로) · 그룹 안 처리기는 **안정 래퍼 `_S`·`_E` 로만**(옛 렌더의 함수·상태를 쓰지 않게) · 줄 번호·순번은 누르는 순간 DOM(효과가 고쳐 둔 `data-ln`·`data-ord`)에서. 응답으로 DTO 를 돌려주는 명령은 `pushDtoUpdate` 대신 `dtoByReply`(같은 DTO 두 번 = 두 번 다시 그리기). `test:editspeed` 가 다시 그린 그룹 수를 센다.
- React: ⛔ `setState` 직후 그 state 를 읽지 않는다(값을 직접 넘긴다) · 한 번 만든 클로저(`onended` 등)에서 state 읽지 않는다 · ⛔ 제어 checkbox/radio 의 click 에서 `preventDefault` 금지 · 편집면(contentEditable)은 React 가 다시 그리지 않게 고정 · 한글 조합 중(`isComposing`)엔 저장·Enter 처리 안 함 · 서식 막대는 mousedown 을 막아 초점을 지킨다.
- 비동기 재생·루프는 **번호표**(`playGenRef` 식)로 「내가 아직 현재 작업인가」를 확인한다 — 멈춘 옛 재생의 await 가 깨어나 새 재생을 닫은 사고. 대본 전환 전 밀린 자동저장을 먼저 쓴다(`syncActiveToS` → `flushAutoSave`).
- 🔴 **그린 뒤마다 재서 상태를 바꾸는 효과(`useLayoutEffect(measure)` 류)는 `core/rail-geo` 의 `sameGeo`(2px 허용) + `frameGuard`(한 프레임 6번)를 쓴다** — 아니면 값이 흔들릴 때 React #185(최대 갱신 깊이)로 영역이 지워진다(v0.9.114 · RailLayer · `test:railgeo`).
- ⚡ **그룹 칸 `.cut` 은 `content-visibility:auto`(화면 밖 배치 건너뜀 · v0.9.29) — 그룹마다 위치를 재는 코드는 화면 근처 그룹만 잴 것**(화면 밖 그룹 안의 `getBoundingClientRect` 가 억지 배치를 일으켜 큰 대본 큐 전환이 2.8초로 돌아간다 · 레일 `near()` · `test:railvis`).
- 🔴 **헤더·리본 안에서 펼치는 목록(팝업)은 `createPortal` 로 body 고정 층에 띄운다** — 리본 안에 두면 z-index 를 올려도 아래 칸에 가려 눌리지 않는다(v0.9.65 스타일 고르개 · E2E 는 `elementFromPoint` 로 실제로 눌리는지).
- 목록에 `<video>` 를 수백 개 두지 않는다(Chromium 플레이어 한도 ≈75 — 썸네일은 `video-frame` 한 장 이미지). 렌더 예외는 `ErrorBoundary` + `window.onerror` 가 로그창(`🐞 화면 오류`)에 남긴다.
- Electron `findInPage(text, {findNext})` 의 findNext 는 「새 세션을 시작하는가」다(true = 새 검색). 타이핑은 디바운스. 🔴 **검색창 자기 글자도 일치로 잡혀 입력창을 선택·포커스를 가져간다** — 결과마다 자기 일치 건너뛰기 + 포커스·캐럿 복구 + 개수 −1(App.jsx `onFindResult`, `test:find`).
- Electron: 모달 대화상자는 부모 창을 앞으로 끌어온 뒤 연다(숨으면 입력 전체가 잠긴다 — 10초 넘게 잠기면 자동 해제 + 🩹 로그) · `media://` 는 **자르기 → 디코드** 순(경로의 `#`) · 스트리밍 응답(동기 읽기 금지) · 클립보드는 main 에서 읽는다 · `app.getVersion()` 은 라이트 업데이트 전 값이라 디스크의 package.json 을 읽는다.
- pythonw 로 띄우는 서버는 파일 로그 필수(stdout 무효 → 조용히 죽음). bat 에서 `start` 금지, bat 은 ASCII 만(cmd 는 CP949 로 읽는다). 백그라운드 상시 실행은 바로가기 대상을 pythonw 로 직접.
- ffmpeg 필터에 경로를 넣지 않는다(드라이브 콜론·한글) — cwd 를 작업폴더로 두고 ASCII 파일명만. ffmpeg 필터 기본값은 `-h filter=<이름>` 으로 확인(alimiter auto level 사고).
- `readImageSize` 는 `{w, h}` 를 돌려준다(`width` 로 읽어 검증이 통째로 죽은 사고). 번호를 한꺼번에 바꿀 땐 **두 단계**(전부 임시 이름으로 비킨 뒤 제 번호로) — 「높은 번호부터」는 번호가 늘 때만 맞고, 줄어드는 합치기에선 이웃 그림을 치운다(아내 PC 그림 전부 소실, v0.5.85). 휴지통 `.priming-undo` 는 7일 보관(통째로 지우지 않는다). 줄 인덱스로 블록을 자를 땐 시작·끝을 둘 다 단언한다.
- 🔒 **그림·영상·음성을 새로 쓰는 자리는 전부 `P.claimPath`** 를 거친다(번호 이름은 합치기·나누기 뒤 이웃 것일 수 있다 — 자기 파일이 아니면 `NN_2` 로 비켜 쓴다). 번호로 다시 잇는 곳은 `_usedByOther` 로 남의 파일을 거른다. 새 쓰기 자리를 만들면 `test:isolation` [3] 이 잡는다. 📥 엔진 다운로드는 %TEMP% 가 아니라 `<대본 폴더>/_받기`(못 옮긴 파일은 지우지 않는다).
- 🔴 **`git worktree remove` 는 node_modules 를 junction/symlink 로 이은 작업트리에 쓰지 않는다** — 링크를 따라가 원본을 지운다(2026-10-01 · 작업노트 2026-10). 비교 실행이 필요하면 링크를 `rmdir` 로 먼저 끊거나 `git stash` 로.
- 「같은 일을 하는 코드가 여러 곳」이 이 저장소의 단골 사고다 — 정규화·저장 경로·성공 후처리·드롭다운·판정 함수를 **한 곳으로 모으고**, 추가할 땐 grep 으로 개수를 세는 테스트를 둔다. 설정을 추가했으면 **그 값을 읽는 곳이 있는지** grep(「문장무음」은 읽는 코드가 0이었다).
- 판정은 fail-closed(내보내기 게이트·업스케일 측정)와 fail-open(진단·경고·서버 대기)을 구분해 정한다. 조용히 틀리는 쪽보다 막고 알리는 쪽을 택한다.

## 9. 테스트

- 원칙: **원문 함수를 뽑아 실행**(복사본 금지) · A/B 역검증(고치기 전 코드로 되돌리면 실패하는지) · 판정력 검증(틀린 입력이 실제로 다르게 나오는지 — 헛단언 방지) · 실측 가능한 것은 실측(ffmpeg 화소·volumedetect·ASR).
- 필수 회귀: main.js 수정 → `test:makeall` · 화면 수정 → `test:workspace` · 자막 → `test:caption`·`test:capfmt` · TTS → `test:tts` · ComfyUI → `test:comfy` · 출력 → `test:mp4`·`test:vrewaudio`.
- 스크립트 목록은 `package.json`(test:* 40여 개). 알려진 기존 실패: `img-rotate-resume`(27/34 — v0.3.84 부터, 원인 미확정) · `remotion-ui.smoke` 채널편집 대기 타임아웃 · `comfy-video-minimax` 의 「기본 활성」 단언(로이 PC 설정을 읽음).
- 🧪 **`PM_UI_SMOKE=1` 이면 main 이 `shell.openPath` 를 막는다**(시험이 만든 임시 .vrew 가 설치된 Vrew 를 띄워 오류 창이 쌓였다 · 시험이 직접 바꿔 끼우면 그쪽이 이김) — 새 E2E 도 반드시 `PM_UI_SMOKE=1` 로.
- 🔴 E2E 는 큐 파일(PM_UI_SMOKE → TEMP)·Electron 저장 공간(→ TEMP)을 로이 앱과 나눴다. 채널 목록 파일(`~/.flow-app/tts-presets.json`)은 같이 쓰므로 전후 백업·비교를 권한다(v0.5.79 사고 계열). 헤더에 버튼을 더하면 **대본을 연 상태**의 1366px 한 줄을 본다(`test:workspace`).
- 버튼·라벨을 고치면 그 라벨·title 로 찾는 테스트를 함께 grep 한다(완전 일치 선택자가 조용히 깨진 사고 여러 번). 화면 배치 검증은 `elementFromPoint` 로 **실제로 눌리는지**까지 본다.
- E2E 는 Playwright `_electron` · `app.evaluate` 로 `dialog.showOpenDialog` 를 스텁해 실제 파일을 연다. 무음(`dry`) 만들기로 음성만 채우는 E2E 는 **`outMode:'audio'`** 를 넘긴다(그림이 빠지면 제작 실패로 throw — v0.9.44) · 클립 위치·막대를 재는 E2E 는 그 클립을 `scrollIntoView({block:'center'})` 로 먼저 가운데에(목록 아래 끝에 걸리면 막대·틈이 칸 밖이다). E2E 는 상태를 바꾸는 블록을 뒤에 둔다.

## 10. 로이 확정 결정 (⛔ 다시 꺼내지 말 것)

- 모드는 롱폼/리모션/출판. 쇼츠·플리·ACE-Step 생성 제거(2026-08-22). 내부 이름(`shortsNum`·`shortsDirs`·`~/.shots-maker`)은 유지.
- Flow 는 삭제(2026-10-17). **ComfyUI·Genspark(브라우저)도 쓰지 않는다**(2026-10-21 — 목록·설정 탭에서 뺐다 · 옛 값은 AI 이미지·AI 영상 · Genspark·Grok 코드는 v1.0.49 에 지웠다). 모델 파일명 `krea2Int4Convrot…` 바꾸지 않음(int4 는 로컬 전용).
- 비디오 로컬 항목 유지(여유 있을 때 MiniMax turbo4). 기본 비디오 = ☁ LTX2.5. LTX2.5 t2v 도입 안 함(파트너 과금·대본 비호환).
- TTS = OmniVoice 유지(CosyVoice3 A/B 기각 · 3~4배 느림). 품질 설정 축소 금지.
- 그룹 영상은 **기본** 음소거(내레이션과 겹침) — 영상 소리는 그룹·채널 「🔊 볼륨」을 고른 때만(v1.0.61 · 로이 2026-11-18) · 삽입 영상은 소리.
- 레인 분리(같은 모드 안 대본 간 동시 진행) 안 함 — 모드(롱폼/출판) 안에선 `S.parsed` 슬롯 1개라 대본이 섞인다. **모드끼리는 분리됨**(v0.5.103 세계 분리 — 제작 중에도 출판 탭 자유).
- 사람이 첨부한 그림은 기계 판정으로 지우지 않는다.
- 🖼 그룹 그림 범위 선은 문장 단위(➕ 삽입만 클립 단위).
- 로컬 이미지 주력 = **Krea2 + 인물 카드 글 반복 유지 · Qwen-Image-2.1 은 도입 안 함**(2026-10-07 — 속도 Krea2 약 17초 대 Qwen 52초·참조 90초 · 인물 시트 참조는 klein 때처럼 옷·시선이 샌다 · 작업노트 2026-10).
- 🖼 **Qwen-Image 2.1 은 쓴다**(로이 2026-10-14) — 근거: Qwen 공식 `@QwenDevs` 글(2026-09-21, `x.com/QwenDevs/status/2101917379785838660`) 「Outputs are not part of the licensed Materials. Users retain the rights to images…」= 산출물 권리는 사용자 몫 · 상업 라이선스 메일(2026-10-10)은 답이 없어도 진행 · 라이선스 원문이 바뀌면 다시 본다(위 「도입 안 함」은 2026-10-07 속도·품질 판단이고 라이선스 사유가 아니다).
- 프로그램(Priming) ↔ 콘텐츠(아도나이로이) 역할 분리(2026-09-26) — 콘텐츠·채널 기획은 아도나이로이 세션, 코드는 이 저장소 세션.

## 11. 진행 중 · 실물 미검증

- 🏷 **용어(로이 2026-10-21)**: **판매자** = 프라이밍을 개발해 서비스를 제공하는 우리 쪽(로이) · **회원** = 비용을 내고 프로그램을 쓰는 쪽. 문서·화면·코드 주석에서 이 뜻으로만 쓴다(「사용자」라고만 쓰면 어느 쪽인지 밝힌다).
- 🔐 **회원제·오류 로그 자동 전송(2026-10-15 로이 결정)** — 설계·서버/앱 약속은 [`docs/회원제-설계.md`](docs/회원제-설계.md)(고치기 전에 읽는다). ⛔ **저장소 비공개 전환은 맨 마지막**(회원 인증 업데이트 경로를 담은 판이 로이 PC 두 대에 깔린 뒤 — 먼저 바꾸면 전 PC 업데이트 정지).
  - 앱(v0.9.26): 로그인·토큰·회원 확인은 `core/license` 한 곳(⛔ 토큰을 렌더러로 · 평문 저장 금지 · ⛔ npm SDK) · main 은 로그인 전 `LIC_OPEN` 밖 IPC 를 거부한다 — **로그인 화면이 새로 부르는 IPC 는 `LIC_OPEN` 에 넣을 것** · 밖으로 보내는 로그는 반드시 `core/log-scrub` 을 거친다 · 오류 자동 전송이 보내는 결과 로그에 ✗·❌·🐞 를 쓰지 않는다(자기 자신을 다시 잡는다) · ⛔ E2E 는 `PM_LICENSE_API`(127.0.0.1 가짜 서버) 없이 `PM_LICENSE_FORCE` 를 켜지 않는다(`test:license`). 👑 **로이 전용 동작·안내(GPU 온도 기록·아도나이로이 대시보드 안내 등)는 main `isOwner()` / 화면 `owner` 뒤에만**(v0.9.27) · ⛔ 화면·코드에 로이 PC 주소(IP·컴퓨터 이름)를 예시로 박지 않는다.

  - 🆕 **앱 안 회원가입 = 이메일·비밀번호 + 기간(1·3·6·12개월) 고르기 → 입금 → 관리자 승인 한 번**(v1.0.32 · 로이 2026-11-05 — 승인 전엔 이용 기간이 안 붙는다 = 공짜 가입 금지 · `core/license.signup`·`apply`·`applicationMine` 한 곳 · ⛔ 금액·계좌번호를 앱·저장소에 적지 않는다(서버 값만) · 가입 코드는 이벤트·체험용으로 「코드가 있으신가요?」에 접어 둠(`redeem`) · 서버에 새 RPC 가 없으면(404) 예전 코드 흐름 · 약속 `docs/요청서_wise-priming-기간선택가입.md` · 확인용 `tools/member-preview.js`).

  - 🔐 **로그인은 「Google 로 계속하기」 한 번이 기본(브라우저 + 127.0.0.1 복귀 PKCE · `core/license-oauth`)** · 같은 계정으로 **앱·강의 교차 노출**(`Upsell.jsx` · 안 가진 상품만 · 주소는 primingwave.com 만 · v0.9.100 · 로이 2026-10-23) — ⛔ 로그인 방식을 더 어렵게 만들지 않는다(로이: 「로그인에서 불편함이 있어서는 안 된다」).
  - 💳 **헤더 크레딧 칸 = 누르면 충전 페이지**(관리자 = kie 결제 · 회원 = primingwave.com `SITE_CHARGE` · main `open-charge-page` 한 곳) — 돌아오면 `force` 로 잔액 기억을 건너뛰고 다시 읽는다(`test:charge`).

- 🌏 일본어·베트남어(v0.5.76~78): 참조음성 4개 등록·역대조 검증 완료. 원어민 청취 검수 · Vrew 에서 일본어 자막 표시 · 5천 클립 .vrew 를 Vrew 로 여는 것은 실물 확인 대기. 루비 문장을 앱에서 고치면 읽기(ttsText)가 사라진다(대본에서 고칠 것). 콘텐츠 판단은 아도나이로이 「다음 작업」 세션.
- Vrew 실물 확인 대기: 줄별 자막 서식·효과, 일부 clip 에만 건 bgm 트랙, 배경음악(업데이트 후).
- 화이트보드 3단계(화풍 이미지) 미착수 · 확인 그림 일부 실패 원인 미확정.
- 큐의 대본별 영상 범위(v0.5.73) 실사용 확인 — 로그 `🎬 영상 범위 G1~G3 (도입부 기본)`.
