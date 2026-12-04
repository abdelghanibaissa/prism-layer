$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PortableExe = Join-Path $AppDir "prism-layer.exe"
$CargoExe = Join-Path $AppDir "target\release\prism-layer.exe"
$IconPath = Join-Path $AppDir "assets\prism-layer.ico"

if (Test-Path $PortableExe) {
  $ExePath = $PortableExe
} elseif (Test-Path $CargoExe) {
  $ExePath = $CargoExe
} else {
  Write-Host "prism-layer.exe not found in $AppDir or target\release\" -ForegroundColor Red
  Write-Host "Build with 'cargo build --release' or extract the full release zip first." -ForegroundColor Yellow
  exit 1
}

$WshShell = New-Object -ComObject WScript.Shell

$Targets = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "PrismLayer.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "PrismLayer.lnk")
)

foreach ($ShortcutPath in $Targets) {
  $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
  $Shortcut.TargetPath = $ExePath
  $Shortcut.WorkingDirectory = $AppDir
  $Shortcut.Description = "PrismLayer - Personal Customization Layer for Discord"
  if (Test-Path $IconPath) {
    $Shortcut.IconLocation = "$IconPath,0"
  }
  $Shortcut.Save()
  Write-Host "Created shortcut: $ShortcutPath" -ForegroundColor Green
}

Write-Host ""
Write-Host "Done! Launch PrismLayer anytime from your Desktop or Start Menu (and pin it to your Taskbar)." -ForegroundColor Cyan
