; Atualização automática com o instalador assistido: quem tem uma só instalação (só para o usuário ou para todos)
; não escolhe de novo (com as duas instaladas ao mesmo tempo, a página de escolha continua aparecendo), a janela mostra só o progresso e fecha sozinha, e o app volta a abrir.

!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $hasPerMachineInstallation == "1"
    ${andIf} $hasPerUserInstallation == "0"
      StrCpy $isForceMachineInstall "1"
    ${elseIf} $hasPerUserInstallation == "1"
    ${andIf} $hasPerMachineInstallation == "0"
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  ${endIf}
!macroend

!macro customInstall
  ${if} ${isUpdated}
    SetAutoClose true
  ${endif}
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "$1"
  FunctionEnd

  Function FinishPageSkipWhenUpdated
    ${if} ${isUpdated}
      Call StartApp
      Abort
    ${endif}
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE FinishPageSkipWhenUpdated
  !insertmacro MUI_PAGE_FINISH
!macroend
