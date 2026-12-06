; ==============================================================================
; Aura play: NSIS Installer Hooks
; Интерактивная регистрация ассоциаций файлов и интеграция с Windows Default Apps
; ==============================================================================

!macro REGISTER_EXT EXT PROGID
  WriteRegStr SHCTX "Software\Classes\${EXT}" "" "${PROGID}"
  WriteRegStr SHCTX "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}" ""
  WriteRegStr SHCTX "Software\AuraPlayer\Capabilities\FileAssociations" "${EXT}" "${PROGID}"
!macroend

!macro UNREGISTER_EXT EXT PROGID
  ReadRegStr $0 SHCTX "Software\Classes\${EXT}" ""
  StrCmp $0 "${PROGID}" 0 +2
    DeleteRegValue SHCTX "Software\Classes\${EXT}" ""
  DeleteRegValue SHCTX "Software\Classes\${EXT}\OpenWithProgids" "${PROGID}"
!macroend

!macro NSIS_HOOK_PREINSTALL
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; При тихой установке (/S) пропускаем диалоговые окна
  IfSilent skip_file_associations

  ; Запрос у пользователя подтверждения ассоциаций видеофайлов в зависимости от выбранного языка
  ${If} $LANGUAGE == 1049
    MessageBox MB_YESNO|MB_ICONQUESTION "Связать видеофайлы (.mp4, .mkv, .avi и др.) с Aura play?" IDNO skip_file_associations
    StrCpy $0 "Видеофайл Aura play"
    StrCpy $1 "Современный легковесный медиаплеер Aura play"
  ${Else}
    MessageBox MB_YESNO|MB_ICONQUESTION "Associate video files (.mp4, .mkv, .avi, etc.) with Aura play?" IDNO skip_file_associations
    StrCpy $0 "Aura play Video File"
    StrCpy $1 "Modern Lightweight Media Player Aura play"
  ${EndIf}

  ; Регистрация ProgID для видеофайлов
  WriteRegStr SHCTX "Software\Classes\AuraPlayer.Video" "" $0
  WriteRegStr SHCTX "Software\Classes\AuraPlayer.Video\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\AuraPlayer.Video\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; Регистрация возможностей программы (Capabilities) для страницы "Приложения по умолчанию" Windows 10/11
  WriteRegStr SHCTX "Software\AuraPlayer\Capabilities" "ApplicationName" "Aura play"
  WriteRegStr SHCTX "Software\AuraPlayer\Capabilities" "ApplicationDescription" $1
  WriteRegStr SHCTX "Software\RegisteredApplications" "AuraPlayer" "Software\AuraPlayer\Capabilities"

  ; Регистрация видеоформатов
  !insertmacro REGISTER_EXT ".mp4" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".mkv" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".avi" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".mov" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".webm" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".ts" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".m4v" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".flv" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".wmv" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".3gp" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".mpeg" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".mpg" "AuraPlayer.Video"
  !insertmacro REGISTER_EXT ".yuv" "AuraPlayer.Video"

  ; Оповещение Проводника Windows об обновлении ассоциаций и иконок
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'

  skip_file_associations:
!macroend

!macro NSIS_HOOK_PREUNINSTALL
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Удаление зарегистрированных ключей ProgID и Capabilities
  DeleteRegKey SHCTX "Software\Classes\AuraPlayer.Video"
  DeleteRegKey SHCTX "Software\Classes\AuraPlayer.Audio"
  DeleteRegKey SHCTX "Software\AuraPlayer"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "AuraPlayer"

  ; Очистка видеоформатов
  !insertmacro UNREGISTER_EXT ".mp4" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".mkv" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".avi" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".mov" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".webm" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".ts" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".m4v" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".flv" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".wmv" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".3gp" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".mpeg" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".mpg" "AuraPlayer.Video"
  !insertmacro UNREGISTER_EXT ".yuv" "AuraPlayer.Video"

  ; Очистка аудиоформатов
  !insertmacro UNREGISTER_EXT ".mp3" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".flac" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".wav" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".aac" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".ogg" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".m4a" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".opus" "AuraPlayer.Audio"
  !insertmacro UNREGISTER_EXT ".wma" "AuraPlayer.Audio"

  ; Оповещение Проводника Windows об очистке ассоциаций
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
