; The installer doesn't ask "for everyone or just me". It always installs per-user, in %LOCALAPPDATA%\Programs\Orwell, and
; whoever is there updates without admin.
;
; Why this is a macro and not an option in `electron-builder.yml`: with
; `oneClick: false`, electron-builder puts the install mode page WHENEVER
; `perMachine` is not `true` (`assistedInstaller.nsh`, PAGE_INSTALL_MODE).
; `allowElevation: false` only disables the "for everyone" button, and the page
; still appears. `oneClick: true` would remove the page, but also the folder
; choice, which must stay. The loophole left is this: the
; `customInstallMode`, which the page entry function calls before drawing it.
; With one of the two `isForce...` set to "1", the page does `Abort` and
; doesn't appear.
;
; The logic, in this order:
;  - there's already an all-users install (HKLM) and no per-user one: it stays
;    where it is, in Program Files. The installer asks for UAC once and
;    overwrites it. Without this, whoever is already in Program Files would end
;    up with two copies;
;  - everything else (nothing installed, or already per-user): just for me.
;
; The two variables come from `initMultiUser` (`assistedInstaller.nsh`), which
; reads `InstallLocation` from HKLM and HKCU in `.onInit`, before any page.
; The uninstaller goes through the same macro, with the same logic.
;
; The `!echo` writes to the build log when the macro enters the page function
; (with `DEBUG=electron-builder`, which shows makensis output). It's the proof,
; in each build, that electron-builder found it: the template looks for
; `customInstallmode`, and NSIS macro names are case-insensitive. The
; `!verbose 4` is just to make `!echo` print: makensis runs at 3, which
; silences it.
!macro customInstallMode
  !verbose push 4
  !echo "Orwell: customInstallMode dentro da pagina do modo de instalacao"
  !verbose pop
  ${if} $hasPerMachineInstallation == "1"
  ${andIf} $hasPerUserInstallation == "0"
    StrCpy $isForceMachineInstall "1"
  ${else}
    StrCpy $isForceCurrentInstall "1"
  ${endIf}
!macroend

; Finish page link to Ko-fi. MUI_PAGE_FINISH (assistedInstaller.nsh) reads
; these defines; this file is included before it. Installer only: the
; uninstaller's finish page would show the link too.
!ifndef BUILD_UNINSTALLER
  !define MUI_FINISHPAGE_LINK "Support Orwell on Ko-fi"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://ko-fi.com/orwell_eu"
!endif

; ---------------------------------------------------------------------------
; Never delete files that Orwell did not install.
;
; The stock uninstaller (app-builder-lib `templates/nsis/uninstaller.nsh`)
; ends with `RMDir /r $INSTDIR` unless `customRemoveFiles` is defined. On an
; update the installer runs the OLD version's uninstaller first
; (`uninstallOldVersion`, `include/installUtil.nsh`). So with a custom folder
; such as D:\PortableApps\Orwell, everything in that folder was wiped: a
; portable profile (--user-data-dir), vault.enc, backups. Accounts are
; local-only, so that is total loss.
;
; The fix has two halves:
;  1. `customRemoveFiles`: this uninstaller (1.3.38 and later) removes only
;     the entries listed in `orwellAppEntries`, then `RMDir` (not /r), which
;     removes the folder only when it is empty.
;  2. Uninstallers already shipped (1.3.37 and older) still do `RMDir /r`. The
;     installer cannot change them, so before it runs one it moves every entry
;     that is not Orwell's to a sibling folder, Orwell-preserved-<timestamp>,
;     and moves them back when the install section ends. If it cannot move
;     them out, it stops before any uninstaller runs.
;
; The hook for (2) is `customCheckAppRunning`: it is the only custom macro
; that runs inside the install section before `uninstallOldVersion`, and after
; the user has confirmed (in `/S` mode too). Defining it replaces the stock
; app-running check, so the macro calls the stock one first. The app must be
; closed first: a running Orwell keeps its profile files open.
; ---------------------------------------------------------------------------

!include LogicLib.nsh
!include FileFunc.nsh
!include nsDialogs.nsh

; With `customCheckAppRunning` defined, `allowOnlyOneInstallerInstance.nsh`
; skips these two lines; the stock check below still needs them.
!include "getProcessInfo.nsh"
Var pid

; Every top-level entry that an Orwell install writes in its folder. This is
; the whole list of what the uninstaller may delete, and anything else in the
; folder is the user's. `apps/client/src/main/instalador-windows.test.ts`
; compares it with `win-unpacked` after a build. Entries of older Electron
; versions stay listed so that their leftovers are not treated as user files.
!macro orwellAppEntries CB
  !insertmacro ${CB} "${APP_EXECUTABLE_FILENAME}" file
  !insertmacro ${CB} "${UNINSTALL_FILENAME}" file
  !insertmacro ${CB} "uninstallerIcon.ico" file
  !insertmacro ${CB} "LICENSE.electron.txt" file
  !insertmacro ${CB} "LICENSES.chromium.html" file
  !insertmacro ${CB} "chrome_100_percent.pak" file
  !insertmacro ${CB} "chrome_200_percent.pak" file
  !insertmacro ${CB} "resources.pak" file
  !insertmacro ${CB} "icudtl.dat" file
  !insertmacro ${CB} "snapshot_blob.bin" file
  !insertmacro ${CB} "v8_context_snapshot.bin" file
  !insertmacro ${CB} "d3dcompiler_47.dll" file
  !insertmacro ${CB} "dxcompiler.dll" file
  !insertmacro ${CB} "dxil.dll" file
  !insertmacro ${CB} "ffmpeg.dll" file
  !insertmacro ${CB} "libEGL.dll" file
  !insertmacro ${CB} "libGLESv2.dll" file
  !insertmacro ${CB} "vk_swiftshader.dll" file
  !insertmacro ${CB} "vk_swiftshader_icd.json" file
  !insertmacro ${CB} "vulkan-1.dll" file
  !insertmacro ${CB} "locales" dir
  !insertmacro ${CB} "resources" dir
  !insertmacro ${CB} "swiftshader" dir
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    !verbose push 4
    !echo "Orwell: customCheckAppRunning preserves user files before uninstallOldVersion"
    !verbose pop
    Call orwellPreserveUserFiles
  !endif
!macroend

; --- Uninstaller: delete only what Orwell installed -------------------------

!macro orwellRemoveEntry NAME KIND
  !if "${KIND}" == "dir"
    RMDir /r "$INSTDIR\${NAME}"
  !else
    Delete "$INSTDIR\${NAME}"
  !endif
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\orwell"
  ; The copy of the installer that an all-users update left (D-10). Not during
  ; an update: the installer that runs this uninstaller runs from there.
  ${ifNot} ${isUpdated}
    RMDir /r "$PROGRAMFILES64\Orwell Update"
  ${endIf}
!macroend

!macro customRemoveFiles
  !verbose push 4
  !echo "Orwell: customRemoveFiles replaces RMDir /r $$INSTDIR"
  !verbose pop
  ${if} ${isUpdated}
    ; Same guard as the stock code: if the app is still busy, fail, and the
    ; installer retries (`uninstallOldVersion` loops on a non-zero exit code).
    ClearErrors
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${if} ${Errors}
      DetailPrint `File is busy, aborting: $INSTDIR\${APP_EXECUTABLE_FILENAME}`
      Abort `Can't remove "$INSTDIR\${APP_EXECUTABLE_FILENAME}".`
    ${endif}
  ${endif}
  ; Out of $INSTDIR, so that the folder itself can go when it is empty.
  SetOutPath $TEMP
  !insertmacro orwellAppEntries orwellRemoveEntry
  ; Not /r: only an empty folder is removed. User files keep it alive.
  RMDir $INSTDIR
!macroend

; --- Installer: keep user files away from old uninstallers ------------------

!ifndef BUILD_UNINSTALLER
  Var orwellOldDir    ; folder of the previous install, as in the registry
  Var orwellKeepDir   ; Orwell-preserved-<timestamp>, "" when nothing moved
  Var orwellKeepList  ; UTF-16 list of the moved names, one per line
  Var orwellName
  Var orwellIsApp
  Var orwellHandle
  Var orwellFind
  Var orwellCount
  Var orwellLeft
  Var orwellTarget

  ; If $orwellName is a known app entry, $orwellIsApp = "1".
  !macro orwellMatchEntry NAME KIND
    ${if} $orwellName == "${NAME}"
      StrCpy $orwellIsApp "1"
    ${endif}
  !macroend

  ; Put back every name in $orwellKeepList. A name that exists again in the
  ; old folder stays in the preserved folder: nothing is overwritten.
  ; $orwellLeft = number of names that stay in the preserved folder.
  !macro orwellMoveBack
    StrCpy $orwellLeft 0
    CreateDirectory "$orwellOldDir"
    ClearErrors
    FileOpen $orwellHandle "$orwellKeepList" r
    ${ifNot} ${Errors}
      ${Do}
        ClearErrors
        FileReadUTF16LE $orwellHandle $orwellName
        ${if} ${Errors}
          ${Break}
        ${endif}
        !insertmacro orwellTrimLine
        ${if} $orwellName == ""
          ${Continue}
        ${endif}
        ${ifNot} ${FileExists} "$orwellKeepDir\$orwellName"
          ${Continue}
        ${endif}
        ${if} ${FileExists} "$orwellOldDir\$orwellName"
          DetailPrint `Orwell: kept in the preserved folder (name taken): $orwellName`
          IntOp $orwellLeft $orwellLeft + 1
          ${Continue}
        ${endif}
        ClearErrors
        Rename "$orwellKeepDir\$orwellName" "$orwellOldDir\$orwellName"
        ${if} ${Errors}
          DetailPrint `Orwell: could not move back: $orwellName`
          IntOp $orwellLeft $orwellLeft + 1
        ${else}
          DetailPrint `Orwell: moved back: $orwellName`
        ${endif}
      ${Loop}
      FileClose $orwellHandle
    ${endif}
    ; Not /r: the preserved folder goes only when it is empty.
    RMDir "$orwellKeepDir"
    ${if} ${FileExists} "$orwellKeepDir\*.*"
    ${andIf} $orwellLeft == 0
      ; Something there that the list does not name (should not happen).
      StrCpy $orwellLeft 1
    ${endif}
  !macroend

  !macro orwellTrimLine
    ${Do}
      StrCpy $orwellIsApp $orwellName 1 -1
      ${if} $orwellIsApp == "$\r"
      ${orIf} $orwellIsApp == "$\n"
        StrCpy $orwellName $orwellName -1
      ${else}
        ${Break}
      ${endif}
    ${Loop}
  !macroend

  ; Functions go in `customHeader`: it is inserted after common.nsh and the
  ; page macros, so APP_EXECUTABLE_FILENAME and friends are defined.
  !macro customHeader
    Function orwellIsAppEntry
      StrCpy $orwellIsApp "0"
      !insertmacro orwellAppEntries orwellMatchEntry
    FunctionEnd

    Function orwellPreserveUserFiles
      StrCpy $orwellKeepDir ""
      StrCpy $orwellOldDir ""

      ; Same lookup as `uninstallOldVersion`: no uninstall string, no
      ; uninstaller runs, nothing to protect.
      ReadRegStr $orwellName SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
      !ifdef UNINSTALL_REGISTRY_KEY_2
        ${if} $orwellName == ""
          ReadRegStr $orwellName SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
        ${endif}
      !endif
      ${if} $orwellName == ""
        Return
      ${endif}

      ReadRegStr $orwellOldDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${if} $orwellOldDir == ""
        Push $orwellName
        Call GetInQuotes
        Pop $orwellName
        ${if} $orwellName == ""
          Return
        ${endif}
        Push $orwellName
        Call GetFileParent
        Pop $orwellOldDir
      ${endif}
      ; No trailing backslash.
      StrCpy $orwellName $orwellOldDir 1 -1
      ${if} $orwellName == "\"
        StrCpy $orwellOldDir $orwellOldDir -1
      ${endif}
      ${ifNot} ${FileExists} "$orwellOldDir\*.*"
        StrCpy $orwellOldDir ""
        Return
      ${endif}

      ; 1. List the entries that are not Orwell's.
      StrCpy $orwellKeepList "$PLUGINSDIR\orwell-preserved.txt"
      StrCpy $orwellCount 0
      FileOpen $orwellHandle "$orwellKeepList" w
      FindFirst $orwellFind $orwellName "$orwellOldDir\*.*"
      ${Do}
        ${if} $orwellName == ""
          ${Break}
        ${endif}
        ${if} $orwellName != "."
        ${andIf} $orwellName != ".."
          Call orwellIsAppEntry
          ${if} $orwellIsApp == "0"
            FileWriteUTF16LE $orwellHandle "$orwellName$\r$\n"
            IntOp $orwellCount $orwellCount + 1
          ${endif}
        ${endif}
        FindNext $orwellFind $orwellName
      ${Loop}
      FindClose $orwellFind
      FileClose $orwellHandle

      ${if} $orwellCount == 0
        DetailPrint `Orwell: no user files in $orwellOldDir`
        Return
      ${endif}

      ; 2. A sibling folder: same volume, so Rename is a move, not a copy.
      ${GetParent} "$orwellOldDir" $orwellTarget
      ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
      StrCpy $orwellKeepDir "$orwellTarget\${PRODUCT_FILENAME}-preserved-$2$1$0-$4$5$6"
      DetailPrint `Orwell: moving $orwellCount user entries to $orwellKeepDir`

      StrCpy $orwellLeft 0
      ${if} $orwellTarget == ""
        ; The install folder is a drive root: no sibling folder exists.
        StrCpy $orwellLeft 1
      ${else}
        ClearErrors
        CreateDirectory "$orwellKeepDir"
        ${ifNot} ${FileExists} "$orwellKeepDir\*.*"
          StrCpy $orwellLeft 1
        ${endif}
      ${endif}

      ${if} $orwellLeft == 0
        ClearErrors
        FileOpen $orwellHandle "$orwellKeepList" r
        ${if} ${Errors}
          StrCpy $orwellLeft 1
        ${endif}
      ${endif}

      ${if} $orwellLeft == 0
        ${Do}
          ClearErrors
          FileReadUTF16LE $orwellHandle $orwellName
          ${if} ${Errors}
            ${Break}
          ${endif}
          !insertmacro orwellTrimLine
          ${if} $orwellName == ""
            ${Continue}
          ${endif}
          ClearErrors
          Rename "$orwellOldDir\$orwellName" "$orwellKeepDir\$orwellName"
          ${ifNot} ${Errors}
            DetailPrint `Orwell: moved out: $orwellName`
            ${Continue}
          ${endif}
          ; Rename failed (an open file, another volume): copy. The old
          ; uninstaller deletes the source; the copy is what survives.
          ClearErrors
          ${if} ${FileExists} "$orwellOldDir\$orwellName\*.*"
            CopyFiles /SILENT "$orwellOldDir\$orwellName" "$orwellKeepDir"
          ${else}
            CopyFiles /SILENT "$orwellOldDir\$orwellName" "$orwellKeepDir\$orwellName"
          ${endif}
          ${if} ${Errors}
          ${OrIfNot} ${FileExists} "$orwellKeepDir\$orwellName"
            DetailPrint `Orwell: could not move or copy: $orwellName`
            StrCpy $orwellLeft 1
            ${Break}
          ${endif}
          DetailPrint `Orwell: copied out: $orwellName`
        ${Loop}
        FileClose $orwellHandle
      ${endif}

      ${if} $orwellLeft != 0
        ; 3. Could not protect everything: undo, and stop before any
        ; uninstaller runs. Nothing has been deleted.
        ${if} $orwellTarget != ""
          !insertmacro orwellMoveBack
        ${endif}
        StrCpy $orwellName ""
        ${if} ${FileExists} "$orwellKeepDir\*.*"
          StrCpy $orwellName "$\r$\n$\r$\nSome of your files are now in:$\r$\n$orwellKeepDir"
        ${endif}
        DetailPrint `Orwell: could not move user files out of $orwellOldDir. Update stopped.`
        MessageBox MB_OK|MB_ICONSTOP "The update stopped. Nothing was deleted.$\r$\n$\r$\nThe Orwell folder has files that are not part of Orwell:$\r$\n$orwellOldDir$\r$\n$\r$\nThe installer could not move them to a safe place. Move them to another folder, then run the installer again.$orwellName" /SD IDOK
        SetErrorLevel 2
        Quit
      ${endif}
    FunctionEnd

    ; Called at the end of the install section, and before the installer
    ; quits when the old uninstaller fails.
    Function orwellRestoreUserFiles
      ${if} $orwellKeepDir == ""
        Return
      ${endif}
      !insertmacro orwellMoveBack
      ${if} $orwellLeft != 0
        DetailPrint `Orwell: some user files stay in $orwellKeepDir`
        MessageBox MB_OK|MB_ICONEXCLAMATION "Some of your files could not be put back. They are safe in:$\r$\n$orwellKeepDir$\r$\n$\r$\nMove them back to:$\r$\n$orwellOldDir" /SD IDOK
      ${else}
        DetailPrint `Orwell: user files are back in $orwellOldDir`
      ${endif}
      StrCpy $orwellKeepDir ""
    FunctionEnd
  !macroend

  !macro customInstall
    !verbose push 4
    !echo "Orwell: customInstall restores user files"
    !verbose pop
    Call orwellRestoreUserFiles
    WriteRegStr HKCU "Software\Classes\orwell" "" "URL:Orwell"
    WriteRegStr HKCU "Software\Classes\orwell" "URL Protocol" ""
    WriteRegStr HKCU "Software\Classes\orwell\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
    ; An all-users update runs from a copy under Program Files (`guiaoElevado`
    ; in actualizacao-windows.ts), some 120 MB. A running program cannot delete
    ; itself: Windows does it at the next restart (D-10). The flag is cleared,
    ; so nobody is asked to restart for this.
    StrLen $orwellCount "$PROGRAMFILES64\Orwell Update\"
    StrCpy $orwellName $EXEDIR $orwellCount
    ${if} $orwellName == "$PROGRAMFILES64\Orwell Update\"
      Delete /REBOOTOK "$EXEPATH"
      RMDir /REBOOTOK "$EXEDIR"
      SetRebootFlag false
    ${endIf}
  !macroend

  ; Replaces the stock result check (`handleUninstallResult`) with the same
  ; logic, plus: if the old uninstaller failed, put the user files back
  ; before the installer quits.
  !macro customUnInstallCheck
    ${if} ${Errors}
      DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
    ${elseif} $R0 != 0
      Call orwellRestoreUserFiles
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
      DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
      SetErrorLevel 2
      Quit
    ${endif}
  !macroend

  ; A folder that is not empty and is not an Orwell install: say, on its own
  ; page after the folder page, that the files there stay. Back returns to the
  ; folder page. Skipped on updates (the folder page is skipped too) and in
  ; /S mode (no pages run).
  !macro customPageAfterChangeDir
    Page custom orwellFolderNoticePre

    Function orwellFolderNoticePre
      ${if} ${isUpdated}
        Abort
      ${endif}
      ; Same rule as the template's `instFilesPre`: the app folder name is
      ; added when the path does not contain it.
      ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
      StrCpy $orwellTarget $INSTDIR
      ${if} $0 == ""
        StrCpy $orwellTarget "$INSTDIR\${APP_FILENAME}"
      ${endif}
      ${if} ${FileExists} "$orwellTarget\${APP_EXECUTABLE_FILENAME}"
      ${orIf} ${FileExists} "$orwellTarget\${UNINSTALL_FILENAME}"
        Abort
      ${endif}
      StrCpy $orwellCount 0
      FindFirst $orwellFind $orwellName "$orwellTarget\*.*"
      ${Do}
        ${if} $orwellName == ""
          ${Break}
        ${endif}
        ${if} $orwellName != "."
        ${andIf} $orwellName != ".."
          IntOp $orwellCount $orwellCount + 1
        ${endif}
        FindNext $orwellFind $orwellName
      ${Loop}
      FindClose $orwellFind
      ${if} $orwellCount == 0
        Abort
      ${endif}

      !insertmacro MUI_HEADER_TEXT "This folder is not empty" "Your files there will be kept."
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateLabel} 0 0 100% 100% "This folder already has files in it:$\r$\n$orwellTarget$\r$\n$\r$\nOrwell installs next to them. It does not delete them, now or when you uninstall.$\r$\n$\r$\nAn empty folder is simpler. To choose another folder, click Back."
      Pop $0
      nsDialogs::Show
    FunctionEnd
  !macroend
!endif
