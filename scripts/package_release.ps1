param(
  [string]$Version = "",
  [string]$EngineSourceDir = "",
  [string]$OutDir = "",
  [switch]$SkipEngine,
  [switch]$SkipControlPlane,
  [switch]$SkipBuildTests
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

if ([string]::IsNullOrWhiteSpace($Version)) {
  $pkg = Get-Content (Join-Path $RepoRoot "package.json") -Raw | ConvertFrom-Json
  $Version = [string]$pkg.version
}
if ($Version -notmatch '^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$') {
  throw "Invalid SemVer version string: $Version"
}

if ([string]::IsNullOrWhiteSpace($OutDir)) {
  $OutDir = Join-Path $RepoRoot ("dist\release-v" + $Version)
}
if ([string]::IsNullOrWhiteSpace($EngineSourceDir)) {
  $EngineSourceDir = Join-Path (Split-Path -Parent $RepoRoot) "nyxium-desktop"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$StageRoot = Join-Path $env:TEMP ("ai-work\nyxium-browser\release-stage-v" + $Version + "-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $StageRoot | Out-Null

function Resolve-VcVars64 {
  $vsWherePath = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
  if (Test-Path $vsWherePath) {
    $vsInstallDir = & $vsWherePath -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1
    if (-not [string]::IsNullOrWhiteSpace($vsInstallDir)) {
      $cand = Join-Path $vsInstallDir "VC\Auxiliary\Build\vcvars64.bat"
      if (Test-Path $cand) { return $cand }
    }
  }
  foreach ($cand in @(
    "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat",
    "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat",
    "C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
  )) {
    if (Test-Path $cand) { return $cand }
  }
  throw "Could not locate vcvars64.bat for MSVC packaging."
}

function New-ZipFromDirectory([string]$SourceDir, [string]$ZipPath) {
  if (Test-Path $ZipPath) {
    Remove-Item -LiteralPath $ZipPath -Force
  }
  $tarCmd = Get-Command tar.exe -ErrorAction SilentlyContinue
  if ($tarCmd) {
    $entries = @(Get-ChildItem -LiteralPath $SourceDir -Force | ForEach-Object { $_.Name })
    if ($entries.Count -eq 0) {
      throw "Refusing to create empty zip from $SourceDir"
    }
    Push-Location $SourceDir
    try {
      & $tarCmd.Source -a -c -f $ZipPath @entries
      if ($LASTEXITCODE -ne 0) {
        throw "tar.exe failed with exit code $LASTEXITCODE while creating $ZipPath"
      }
    } finally {
      Pop-Location
    }
    return
  }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $SourceDir,
    $ZipPath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )
}

try {
  if (-not $SkipBuildTests) {
    Write-Host "[package_release] Building and testing C++20 core (MSVC /W4 /WX)..."
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RepoRoot "scripts\build_and_test.ps1") -CppOnly
    if ($LASTEXITCODE -ne 0) {
      throw "C++20 core build/test failed with exit code $LASTEXITCODE"
    }
  }

  # 1. Build static library nyxium_core.lib and package C++ core bundle
  $VcVars = Resolve-VcVars64
  $CoreObjFiles = @(
    "crypto_codec.obj",
    "nyxium_switches.obj",
    "scoped_storage.obj",
    "ssrf_guard.obj",
    "tls_ja4_h2.obj",
    "http_job_hooks.obj",
    "webrtc_socks5_bridge.obj",
    "rotating_proxy_service.obj",
    "stock_cost_parity.obj",
    "canvas_gpu_variation.obj",
    "audio_clientrects_preset.obj",
    "fonts_navigator_coherent.obj",
    "one_shot_setter_registry.obj",
    "v8_reflection_cloak.obj",
    "isolated_automation_controller.obj",
    "win_device_identity.obj",
    "policy_switches.obj",
    "NyxiumCoreCBridge.obj"
  )
  $BuildDir = Join-Path $RepoRoot "build"
  $CoreLibPath = Join-Path $BuildDir "nyxium_core.lib"
  $QuotedObjs = ($CoreObjFiles | ForEach-Object { "`"build\$_`"" }) -join " "
  Push-Location $RepoRoot
  try {
    $libCmd = "`"$VcVars`" >nul && lib.exe /nologo /OUT:`"build\nyxium_core.lib`" $QuotedObjs"
    Write-Host "[package_release] Archiving static library build\nyxium_core.lib..."
    & cmd.exe /c $libCmd
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $CoreLibPath)) {
      throw "lib.exe failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }

  $CoreStage = Join-Path $StageRoot "core"
  New-Item -ItemType Directory -Force -Path (Join-Path $CoreStage "lib") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $CoreStage "bin") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $CoreStage "include\nyxium_core") | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $CoreStage "include\NyxiumCoreCBridge") | Out-Null
  Copy-Item -LiteralPath $CoreLibPath -Destination (Join-Path $CoreStage "lib\nyxium_core.lib") -Force
  Copy-Item -LiteralPath (Join-Path $BuildDir "nyxium_cpp_tests.exe") -Destination (Join-Path $CoreStage "bin\nyxium_cpp_tests.exe") -Force
  Get-ChildItem -Path (Join-Path $RepoRoot "engine\nyxium_core") -Recurse -File -Filter "*.h" | ForEach-Object {
    $rel = $_.FullName.Substring((Join-Path $RepoRoot "engine\nyxium_core").Length).TrimStart('\')
    $dest = Join-Path (Join-Path $CoreStage "include\nyxium_core") $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
  }
  Copy-Item -LiteralPath (Join-Path $RepoRoot "ios\NyxiumCoreCBridge\NyxiumCoreCBridge.h") -Destination (Join-Path $CoreStage "include\NyxiumCoreCBridge\NyxiumCoreCBridge.h") -Force
  Copy-Item -LiteralPath (Join-Path $RepoRoot "LICENSE") -Destination (Join-Path $CoreStage "LICENSE") -Force

  $CoreZip = Join-Path $OutDir ("Nyxium-Core-CPP-Windows-x64-v" + $Version + ".zip")
  Write-Host "[package_release] Creating $CoreZip..."
  New-ZipFromDirectory $CoreStage $CoreZip

  # 2. Build standalone NyxiumManager.exe and package manager zip
  $ManagerStage = Join-Path $StageRoot "manager"
  New-Item -ItemType Directory -Force -Path $ManagerStage | Out-Null
  Write-Host "[package_release] Building standalone NyxiumManager.exe..."
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RepoRoot "scripts\build_desktop_manager.ps1") -DesktopOutDir $ManagerStage
  if ($LASTEXITCODE -ne 0) {
    throw "build_desktop_manager.ps1 failed with exit code $LASTEXITCODE"
  }
  # Also keep sibling nyxium-desktop wrapper updated when EngineSourceDir exists and exe is not locked.
  if ((Test-Path $EngineSourceDir) -and ([System.IO.Path]::GetFullPath($EngineSourceDir) -ne [System.IO.Path]::GetFullPath($ManagerStage))) {
    $TargetManagerExe = Join-Path $EngineSourceDir "NyxiumManager.exe"
    $RunningManager = Get-Process -Name "NyxiumManager" -ErrorAction SilentlyContinue | Where-Object {
      $_.Path -and ([System.IO.Path]::GetFullPath($_.Path) -eq [System.IO.Path]::GetFullPath($TargetManagerExe))
    }
    if ($RunningManager) {
      Write-Warning "[package_release] Skipping overwrite of $TargetManagerExe because NyxiumManager.exe is currently running."
    } else {
      Write-Host "[package_release] Updating local desktop host in $EngineSourceDir..."
      & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RepoRoot "scripts\build_desktop_manager.ps1") -DesktopOutDir $EngineSourceDir
      if ($LASTEXITCODE -ne 0) {
        throw "Updating desktop host failed with exit code $LASTEXITCODE"
      }
    }
  }
  # Do not ship machine-specific .lnk shortcut inside portable zip.
  Get-ChildItem -LiteralPath $ManagerStage -Filter "*.lnk" -ErrorAction SilentlyContinue | Remove-Item -Force
  Copy-Item -LiteralPath (Join-Path $RepoRoot "LICENSE") -Destination (Join-Path $ManagerStage "LICENSE") -Force

  $ManagerZip = Join-Path $OutDir ("NyxiumManager-win-x64-v" + $Version + ".zip")
  Write-Host "[package_release] Creating $ManagerZip..."
  New-ZipFromDirectory $ManagerStage $ManagerZip

  # 3. Package standalone Control Plane + Agent bundle (includes agent/nyxium-tools.mjs)
  $PackagedArtifacts = @($ManagerZip, $CoreZip)
  if (-not $SkipControlPlane) {
    $ControlPlaneStage = Join-Path $StageRoot "control_plane"
    New-Item -ItemType Directory -Force -Path $ControlPlaneStage | Out-Null
    Write-Host "[package_release] Staging Control Plane and agent/nyxium-tools.mjs..."
    Copy-Item -LiteralPath (Join-Path $RepoRoot "control_plane") -Destination (Join-Path $ControlPlaneStage "control_plane") -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $RepoRoot "agent") -Destination (Join-Path $ControlPlaneStage "agent") -Recurse -Force
    foreach ($cpFile in @("package.json", "tsconfig.json", "bun.lock", "bun.lockb", "LICENSE")) {
      $cpSrc = Join-Path $RepoRoot $cpFile
      if (Test-Path -LiteralPath $cpSrc) {
        Copy-Item -LiteralPath $cpSrc -Destination (Join-Path $ControlPlaneStage $cpFile) -Force
      }
    }
    $ControlPlaneZip = Join-Path $OutDir ("Nyxium-ControlPlane-v" + $Version + ".zip")
    Write-Host "[package_release] Creating $ControlPlaneZip..."
    New-ZipFromDirectory $ControlPlaneStage $ControlPlaneZip
    $PackagedArtifacts = @($ControlPlaneZip) + $PackagedArtifacts
  }

  # 4. Package NyxiumEngine-win-x64-v<version>.zip from EngineSourceDir when available
  if (-not $SkipEngine) {
    $EngineExe = Join-Path $EngineSourceDir "nyxium.exe"
    if (-not (Test-Path $EngineExe)) {
      throw "Missing nyxium.exe in EngineSourceDir ($EngineSourceDir). Pass -SkipEngine or set -EngineSourceDir."
    }
    $EngineStage = Join-Path $StageRoot "engine"
    New-Item -ItemType Directory -Force -Path $EngineStage | Out-Null

    $AllowedTopFiles = @(
      "nyxium.exe",
      "chrome_proxy.exe",
      "nyxium.ico",
      "nyxium_browser.ico",
      "nyxium_logo.png",
      "launch_nyxium.ps1",
      "welcome.html"
    )
    foreach ($fileName in $AllowedTopFiles) {
      $src = Join-Path $EngineSourceDir $fileName
      if (Test-Path $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $EngineStage $fileName) -Force
      }
    }
    $VersionDirs = @(Get-ChildItem -LiteralPath $EngineSourceDir -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' })
    if ($VersionDirs.Count -eq 0) {
      throw "No Chromium version directory (x.y.z.w) found under $EngineSourceDir"
    }
    foreach ($verDir in $VersionDirs) {
      Write-Host "[package_release] Staging browser engine payload $($verDir.Name)..."
      Copy-Item -LiteralPath $verDir.FullName -Destination (Join-Path $EngineStage $verDir.Name) -Recurse -Force
    }
    Copy-Item -LiteralPath (Join-Path $RepoRoot "LICENSE") -Destination (Join-Path $EngineStage "LICENSE") -Force

    $EngineZip = Join-Path $OutDir ("NyxiumEngine-win-x64-v" + $Version + ".zip")
    Write-Host "[package_release] Creating $EngineZip..."
    New-ZipFromDirectory $EngineStage $EngineZip
    $PackagedArtifacts = @($EngineZip) + $PackagedArtifacts
  }

  # 5. Generate SHA256SUMS.txt
  $ChecksumsPath = Join-Path $OutDir "SHA256SUMS.txt"
  $Lines = foreach ($artifact in $PackagedArtifacts) {
    $hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $([System.IO.Path]::GetFileName($artifact))"
  }
  Set-Content -LiteralPath $ChecksumsPath -Value $Lines -Encoding ASCII

  Write-Host "[package_release] Release bundle ready at $OutDir"
  Get-ChildItem -LiteralPath $OutDir | Select-Object Name, Length
} finally {
  if (Test-Path $StageRoot) {
    Remove-Item -LiteralPath $StageRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
