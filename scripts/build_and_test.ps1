param(
  [switch]$CppOnly
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BuildDir = Join-Path $RepoRoot 'build'
if (-not (Test-Path $BuildDir)) {
  New-Item -ItemType Directory -Path $BuildDir | Out-Null
}

$VcVars = $null
$VsWherePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (Test-Path $VsWherePath) {
  $VsInstallDir = & $VsWherePath -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1
  if (-not [string]::IsNullOrWhiteSpace($VsInstallDir)) {
    $CandidateFromVsWhere = Join-Path $VsInstallDir 'VC\Auxiliary\Build\vcvars64.bat'
    if (Test-Path $CandidateFromVsWhere) {
      $VcVars = $CandidateFromVsWhere
    }
  }
}

if (-not $VcVars) {
  $VcVarsCandidates = @(
    'C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat',
    'C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat',
    'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat'
  )
  $VcVars = $VcVarsCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if (-not $VcVars) {
  throw 'Could not locate vcvars64.bat for MSVC C++20 compilation.'
}

$Sources = @(
  'engine\nyxium_core\base\crypto_codec.cc',
  'engine\nyxium_core\base\nyxium_switches.cc',
  'engine\nyxium_core\base\scoped_storage.cc',
  'engine\nyxium_core\net\ssrf_guard.cc',
  'engine\nyxium_core\net\tls_ja4_h2.cc',
  'engine\nyxium_core\net\http_job_hooks.cc',
  'engine\nyxium_core\net\webrtc_socks5_bridge.cc',
  'engine\nyxium_core\net\rotating_proxy_service.cc',
  'engine\nyxium_core\fingerprint\stock_cost_parity.cc',
  'engine\nyxium_core\fingerprint\canvas_gpu_variation.cc',
  'engine\nyxium_core\fingerprint\audio_clientrects_preset.cc',
  'engine\nyxium_core\fingerprint\fonts_navigator_coherent.cc',
  'engine\nyxium_core\isolation\one_shot_setter_registry.cc',
  'engine\nyxium_core\isolation\v8_reflection_cloak.cc',
  'engine\nyxium_core\isolation\isolated_automation_controller.cc',
  'engine\nyxium_core\platform\win_device_identity.cc',
  'engine\nyxium_core\platform\policy_switches.cc',
  'ios\NyxiumCoreCBridge\NyxiumCoreCBridge.cpp',
  'tests\cpp\nyxium_cpp_tests.cc'
)

$QuotedSources = ($Sources | ForEach-Object { "`"$_`"" }) -join ' '
$ExeOut = 'build\nyxium_cpp_tests.exe'
$ObjDir = 'build/'

Push-Location $RepoRoot
try {
  $Cmd = "`"$VcVars`" >nul && cl.exe /nologo /std:c++20 /EHsc /W4 /WX /utf-8 /Iengine /Iios\NyxiumCoreCBridge /Fo$ObjDir /Fe$ExeOut $QuotedSources ws2_32.lib"
  Write-Host '[build_and_test] Compiling Nyxium C++20 core & tests via MSVC (/W4 /WX)...'
  & cmd.exe /c $Cmd
  if ($LASTEXITCODE -ne 0) {
    throw "MSVC compilation failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

Write-Host '[build_and_test] Running nyxium_cpp_tests.exe...'
& (Join-Path $RepoRoot 'build\nyxium_cpp_tests.exe')
if ($LASTEXITCODE -ne 0) {
  throw "nyxium_cpp_tests.exe failed with exit code $LASTEXITCODE"
}

if ($CppOnly) {
  Write-Host '[build_and_test] CppOnly checks passed.'
  exit 0
}

$env:NYXIUM_SKIP_BUILD = '1'
if (Test-Path (Join-Path $RepoRoot 'tests\control_plane')) {
  Write-Host '[build_and_test] Running Bun TypeScript test suite...'
  Push-Location $RepoRoot
  try {
    & bun test
    if ($LASTEXITCODE -ne 0) {
      throw "Bun test suite failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

if (Test-Path (Join-Path $RepoRoot 'tests\node\nyxium_contract.test.mjs')) {
  Write-Host '[build_and_test] Running Node ESM contract tests...'
  & node --test (Join-Path $RepoRoot 'tests\node\nyxium_contract.test.mjs')
  if ($LASTEXITCODE -ne 0) {
    throw "Node contract tests failed with exit code $LASTEXITCODE"
  }
}

Write-Host '[build_and_test] ALL CHECKS PASSED.'
