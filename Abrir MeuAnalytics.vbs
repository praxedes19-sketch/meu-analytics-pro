Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
pythonw = baseDir & "\.venv\Scripts\pythonw.exe"
runPy = baseDir & "\run.py"

If fso.FileExists(pythonw) Then
    shell.CurrentDirectory = baseDir
    shell.Run """" & pythonw & """ """ & runPy & """", 0, False
Else
    shell.CurrentDirectory = baseDir
    shell.Run """" & baseDir & "\iniciar.bat""", 1, False
End If
