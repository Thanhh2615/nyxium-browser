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

# Generate transparent monochrome template brand mark for SwiftUI (.renderingMode(.template)).
# Converts dark pig linework over the white squircle backing into RGB(0,0,0) + anti-aliased alpha.
$BrandMarkDir = Join-Path $AssetsDir 'NyxiumBrandMark.imageset'
New-Item -ItemType Directory -Force -Path $BrandMarkDir | Out-Null

$BrandMarkContentsJson = @"
{
  "images" : [
    {
      "filename" : "NyxiumBrandMark.png",
      "idiom" : "universal",
      "scale" : "1x"
    },
    {
      "filename" : "NyxiumBrandMark@2x.png",
      "idiom" : "universal",
      "scale" : "2x"
    },
    {
      "filename" : "NyxiumBrandMark@3x.png",
      "idiom" : "universal",
      "scale" : "3x"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  },
  "properties" : {
    "template-rendering-intent" : "template"
  }
}
"@
[System.IO.File]::WriteAllText((Join-Path $BrandMarkDir 'Contents.json'), $BrandMarkContentsJson, $Utf8NoBom)

$srcMark = $null
$alphaMaster = $null
try {
  $srcMark = New-Object System.Drawing.Bitmap($SourceIcon)
  $w = $srcMark.Width
  $h = $srcMark.Height
  $alphaMaster = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  for ($y = 0; $y -lt $h; $y++) {
    for ($x = 0; $x -lt $w; $x++) {
      $px = $srcMark.GetPixel($x, $y)
      if ($px.A -lt 8) {
        $alphaMaster.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, 0, 0, 0))
        continue
      }
      $lum = (0.299 * $px.R) + (0.587 * $px.G) + (0.114 * $px.B)
      # Map white squircle backing (>= 240) to alpha 0, dark ink (<= 110) to full alpha.
      $norm = [Math]::Min(1.0, [Math]::Max(0.0, (240.0 - $lum) / 130.0))
      $outAlpha = [int][Math]::Round($norm * $px.A)
      $alphaMaster.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($outAlpha, 0, 0, 0))
    }
  }
  $targets = @(
    @{ Name = 'NyxiumBrandMark.png'; Size = 20 },
    @{ Name = 'NyxiumBrandMark@2x.png'; Size = 40 },
    @{ Name = 'NyxiumBrandMark@3x.png'; Size = 60 }
  )
  foreach ($target in $targets) {
    $scaled = $null
    $sg = $null
    try {
      $scaled = New-Object System.Drawing.Bitmap($target.Size, $target.Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
      $sg = [System.Drawing.Graphics]::FromImage($scaled)
      $sg.Clear([System.Drawing.Color]::Transparent)
      $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $sg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $sg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $sg.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $sg.DrawImage($alphaMaster, 0, 0, $target.Size, $target.Size)
      $scaled.Save((Join-Path $BrandMarkDir $target.Name), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      if ($null -ne $sg) { $sg.Dispose() }
      if ($null -ne $scaled) { $scaled.Dispose() }
    }
  }
  Write-Host "[generate_ios_icon] Generated template brand mark imageset -> $BrandMarkDir"
} finally {
  if ($null -ne $alphaMaster) { $alphaMaster.Dispose() }
  if ($null -ne $srcMark) { $srcMark.Dispose() }
}
