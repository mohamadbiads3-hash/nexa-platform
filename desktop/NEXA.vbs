' NEXA Desktop launcher: starts the desktop app without a console window.
' Usage: double-click NEXA.vbs (or create a shortcut with create-shortcut.ps1).
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
electron = dir & "\desktop\node_modules\electron\dist\electron.exe"
main = dir & "\desktop\main.js"
If Not fso.FileExists(electron) Then
  MsgBox "Electron is not installed. Run 'npm install' inside the desktop folder first.", 16, "NEXA Desktop"
  WScript.Quit 1
End If
sh.CurrentDirectory = dir & "\desktop"
sh.Run """" & electron & """ """ & main & """", 0, False
