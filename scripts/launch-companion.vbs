Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)
electronExe = rootDir & "\node_modules\electron\dist\electron.exe"
mainJs = rootDir & "\dist-desktop\main.cjs"
shell.CurrentDirectory = rootDir
shell.Run """" & electronExe & """ """ & mainJs & """", 0, False
