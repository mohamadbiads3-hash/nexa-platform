# Creates a desktop shortcut for the NEXA desktop app.
# Uses the 8.3 short path because WScript.Shell rejects non-ASCII TargetPath values.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$electron = Join-Path $here 'node_modules\electron\dist\electron.exe'
$main = Join-Path $here 'main.js'
$icon = Join-Path $here 'icon.ico'
if (-not (Test-Path $electron)) { throw "Electron is not installed. Run: cd desktop; npm install" }
function ShortPath([string]$p) {
  $s = (& cmd /c "for %I in (`"$p`") do @echo %~sI") | Select-Object -First 1
  if ($s -and (Test-Path $s)) { return $s }
  return $p
}
$sExe = ShortPath $electron
$sMain = ShortPath $main
$sRoot = ShortPath $here
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'NEXA.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = $sExe
$sc.Arguments = '"' + $sMain + '"'
$sc.WorkingDirectory = $sRoot
if (Test-Path $icon) { $sc.IconLocation = $icon }
$sc.Description = 'NEXA Desktop'
$sc.Save()
Write-Host "Shortcut created: $lnk"
