Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$RepoRoot = Split-Path -Parent $PSScriptRoot
$SourceIcon = Join-Path $RepoRoot 'assets\branding\icons\nyxium_512.png'
if (-not (Test-Path $SourceIcon)) {
  throw "Missing source icon: $SourceIcon"
}

$AssetsDir = Join-Path $RepoRoot 'ios\NyxiumApp\Resources\Assets.xcassets'
$AppIconSetDir = Join-Path $AssetsDir 'AppIcon.appiconset'
New-Item -ItemType Directory -Force -Path $AppIconSetDir | Out-Null

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$AssetsContentsJson = @"
{
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
"@
[System.IO.File]::WriteAllText((Join-Path $AssetsDir 'Contents.json'), $AssetsContentsJson, $Utf8NoBom)

$AppIconContentsJson = @"
{
  "images" : [
    {
      "filename" : "AppIcon.png",
      "idiom" : "universal",
      "platform" : "ios",
      "size" : "1024x1024"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
"@
[System.IO.File]::WriteAllText((Join-Path $AppIconSetDir 'Contents.json'), $AppIconContentsJson, $Utf8NoBom)

$OutputIcon = Join-Path $AppIconSetDir 'AppIcon.png'
$CanvasSize = 1024
$Padding = 0
$DrawSize = $CanvasSize - (2 * $Padding)

$src = $null
$dest = $null
$graphics = $null
try {
  $src = [System.Drawing.Image]::FromFile($SourceIcon)
  $dest = New-Object System.Drawing.Bitmap($CanvasSize, $CanvasSize, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($dest)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceOver

  # Obsidian (#0d0d10) opaque background ensures zero alpha channel for iOS AppIcon.
  $graphics.Clear([System.Drawing.Color]::FromArgb(0x0D, 0x0D, 0x10))
  $graphics.DrawImage($src, $Padding, $Padding, $DrawSize, $DrawSize)
  $dest.Save($OutputIcon, [System.Drawing.Imaging.ImageFormat]::Png)
} finally {
  if ($null -ne $graphics) { $graphics.Dispose() }
  if ($null -ne $dest) { $dest.Dispose() }
  if ($null -ne $src) { $src.Dispose() }
}

$verify = [System.Drawing.Image]::FromFile($OutputIcon)
try {
  if ($verify.Width -ne 1024 -or $verify.Height -ne 1024) {
    throw "Unexpected AppIcon dimensions: $($verify.Width)x$($verify.Height)"
  }
  if ($verify.PixelFormat -ne [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) {
    throw "Unexpected AppIcon PixelFormat: $($verify.PixelFormat)"
  }
  Write-Host "[generate_ios_icon] Generated opaque $($verify.Width)x$($verify.Height) $($verify.PixelFormat) -> $OutputIcon"
} finally {
  $verify.Dispose()
}
