Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef OUTFILE
  !define OUTFILE "StevePet-1.0.0-x64-Setup.exe"
!endif
!ifndef ROOT
  !define ROOT "."
!endif

!define APPNAME "StevePet"
!define APPEXE "StevePet.exe"
!define VERSION "1.0.0"
!define PUBLISHER "wshuoshuai-alt"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\StevePet"
!define OLDINSTALL "$LOCALAPPDATA\com_doubao_pet_steve"

Name "${APPNAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\StevePet"
InstallDirRegKey HKCU "Software\StevePet" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
CRCCheck on
XPStyle on

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APPNAME} 安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"

!define MUI_ICON "${ROOT}\assets\icons\steve-head.ico"
!define MUI_UNICON "${ROOT}\assets\icons\steve-head.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "接下来可以选择安装目录。${APPNAME} 会安装到你所选的文件夹，并创建桌面快捷方式。"
!define MUI_DIRECTORYPAGE_TEXT_TOP "选择 ${APPNAME} 的安装目录。默认安装到当前用户目录，不需要管理员权限。"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 ${APPNAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "StevePet" SEC_MAIN
  ; 静默安装（自动化验收）时不动旧版，避免误删用户当前安装。
  IfSilent no_old_install

  ; 旧版 Squirrel 安装器固定装在 LocalAppData，先询问是否清理，避免两个版本并存。
  IfFileExists "${OLDINSTALL}\Update.exe" 0 no_old_install
    MessageBox MB_YESNO|MB_ICONQUESTION "检测到旧版 ${APPNAME}。是否先卸载旧版，再安装到新目录？" IDNO no_old_install
    nsExec::ExecToLog 'taskkill /IM "${APPEXE}" /F'
    ExecWait '"${OLDINSTALL}\Update.exe" --uninstall --silent'
  no_old_install:

  SetOutPath "$INSTDIR"
  File /r "${ROOT}\release\StevePet-win32-x64-ready-to-run\*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
  CreateShortcut "$SMPROGRAMS\${APPNAME}\卸载 ${APPNAME}.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0

  WriteRegStr HKCU "Software\${APPNAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${APPEXE}"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" 200000
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}\卸载 ${APPNAME}.lnk"
  RMDir "$SMPROGRAMS\${APPNAME}"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\${APPNAME}"
  RMDir /r "$INSTDIR"
SectionEnd
