Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir
cmd = "cmd /c set OPEN_BROWSER=1&& set PORT=5050&& node server.js"
WshShell.Run cmd, 0, False
