$ErrorActionPreference = "Stop"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExePath = Join-Path $AppDir "target\release\discord-layer.exe"
$IconPath = Join-Path $AppDir "assets\discord-layer.ico"

if (-not (Test-Path $ExePath)) {
  Write-Host "Release binary not found at: $ExePath" -ForegroundColor Red
  Write-Host "Run 'cargo build --release' first, then re-run this script." -ForegroundColor Yellow
  exit 1
}

$WshShell = New-Object -ComObject WScript.Shell

$Targets = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Discord Layer.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "Discord Layer.lnk")
)

foreach ($ShortcutPath in $Targets) {
  $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
  $Shortcut.TargetPath = $ExePath
  $Shortcut.WorkingDirectory = $AppDir
  $Shortcut.Description = "Discord Layer (Native Rust)"
  if (Test-Path $IconPath) {
    $Shortcut.IconLocation = "$IconPath,0"
  }
  $Shortcut.Save()
  Write-Host "Created shortcut: $ShortcutPath" -ForegroundColor Green
}

Write-Host ""
Write-Host "Done! Launch Discord Layer anytime from your Desktop or Start Menu (and pin it to your Taskbar)." -ForegroundColor Cyan
