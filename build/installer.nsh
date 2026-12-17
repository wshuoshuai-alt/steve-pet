; StevePet NSIS 安装向导自定义页与快捷方式处理。
; 产品使用 electron-builder 的辅助安装向导（oneClick: false）：
; 欢迎页 -> 安装范围 -> 安装目录 -> 快捷方式选择 -> 安装 -> 完成。

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
Var DesktopShortcutCheckbox
Var StartMenuShortcutCheckbox
Var DesktopShortcutEnabled
Var StartMenuShortcutEnabled

Function ShortcutOptionsPage
  !insertmacro MUI_HEADER_TEXT "选择快捷方式" "选择安装时要创建的快捷方式。"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "请选择安装时创建的快捷方式："
  Pop $0

  ${NSD_CreateCheckbox} 0 32u 100% 12u "创建桌面快捷方式"
  Pop $DesktopShortcutCheckbox
  ${If} $DesktopShortcutEnabled == "0"
    ${NSD_Uncheck} $DesktopShortcutCheckbox
  ${Else}
    ${NSD_Check} $DesktopShortcutCheckbox
  ${EndIf}

  ${NSD_CreateCheckbox} 0 52u 100% 12u "创建开始菜单快捷方式"
  Pop $StartMenuShortcutCheckbox
  ${If} $StartMenuShortcutEnabled == "0"
    ${NSD_Uncheck} $StartMenuShortcutCheckbox
  ${Else}
    ${NSD_Check} $StartMenuShortcutCheckbox
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function ShortcutOptionsPageLeave
  ${NSD_GetState} $DesktopShortcutCheckbox $DesktopShortcutEnabled
  ${NSD_GetState} $StartMenuShortcutCheckbox $StartMenuShortcutEnabled
FunctionEnd
!endif

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "欢迎安装 ${PRODUCT_NAME}"
  !define MUI_WELCOMEPAGE_TEXT "本向导将引导你完成 ${PRODUCT_NAME} 的安装。$\r$\n$\r$\n你可以选择安装目录和是否创建快捷方式。$\r$\n$\r$\n点击“下一步”继续，或点击“取消”退出安装。"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  Page custom ShortcutOptionsPage ShortcutOptionsPageLeave
!macroend

!macro customInit
  StrCpy $DesktopShortcutEnabled ${BST_CHECKED}
  StrCpy $StartMenuShortcutEnabled ${BST_CHECKED}
!macroend

!macro customInstall
  ${If} $DesktopShortcutEnabled == ${BST_CHECKED}
    CreateShortCut "$DESKTOP\StevePet.lnk" "$INSTDIR\StevePet.exe" "" "$INSTDIR\StevePet.exe" 0
  ${EndIf}
  ${If} $StartMenuShortcutEnabled == ${BST_CHECKED}
    CreateShortCut "$SMPROGRAMS\StevePet.lnk" "$INSTDIR\StevePet.exe" "" "$INSTDIR\StevePet.exe" 0
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$DESKTOP\StevePet.lnk"
  Delete "$SMPROGRAMS\StevePet.lnk"
!macroend