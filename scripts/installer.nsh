; scripts/installer.nsh — 설치 위치 = %LOCALAPPDATA%\Programs\Priming_Longform (v1.0.79 · 로이 2026-12-09 「롱폼의 파일은 Priming_Longform 폴더에」)
;   package.json build.nsis.include 가 이 파일을 읽는다(electron-builder NSIS · 사용자 설치 · 원클릭).
;   - customInit 은 initMultiUser(레지스트리의 옛 설치 위치 InstallLocation 을 $INSTDIR 에 넣는다) 뒤에 돈다 → 여기서 덮어써야
;     이미 깔린 PC(옛 Programs\priming)도 옮겨 간다. 옛 판은 설치 단계의 uninstallOldVersion 이 옛 폴더에서 지운다.
;   - 설치 명령에 /D=<폴더> 를 주면 그 폴더를 따른다(electron-builder 기본 규칙 그대로).
;   - 데이터 폴더(~/.priming-maker · ~/.shots-maker · ~/.flow-app · userData)는 bootstrap 이 정하므로 설치 위치와 무관하다.
;   ⛔ 판매판 미리보기(dist-member --preview)는 이 파일을 쓰지 않는다(Programs\priming-member-preview 그대로 — 로이판과 섞이지 않게).
!macro customInit
  ${StdUtils.GetParameter} $R0 "D" ""
  ${If} $R0 == ""
    StrCpy $INSTDIR "$LocalAppData\Programs\Priming_Longform"
  ${EndIf}
!macroend
