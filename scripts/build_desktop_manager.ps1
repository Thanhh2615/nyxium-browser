param(
  [string]$DesktopOutDir = "",
  [string]$WebView2Version = "1.0.4402.50",
  [string]$ExpectedNupkgSha256 = "ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if ([string]::IsNullOrWhiteSpace($DesktopOutDir)) {
  $DesktopOutDir = Join-Path (Split-Path -Parent $RepoRoot) "nyxium-desktop"
}
$CsSource = Join-Path $RepoRoot "desktop_manager\NyxiumManager.cs"
$IconPath = Join-Path $RepoRoot "assets\branding\nyxium.ico"
$CscExe = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $CsSource)) { throw "Missing source file: $CsSource" }
if (-not (Test-Path $IconPath)) { throw "Missing icon file: $IconPath" }
if (-not (Test-Path $CscExe)) { throw "Missing .NET Framework 4.x compiler: $CscExe" }

$CacheRoot = Join-Path $env:TEMP ("ai-work\nyxium-browser\webview2-sdk-" + $WebView2Version)
$ExtractDir = Join-Path $CacheRoot "pkg"
$NupkgPath = Join-Path $CacheRoot ("Microsoft.Web.WebView2." + $WebView2Version + ".nupkg")

New-Item -ItemType Directory -Force -Path $CacheRoot | Out-Null
New-Item -ItemType Directory -Force -Path $DesktopOutDir | Out-Null

$RequiredSdkRelPaths = @(
  "lib\net462\Microsoft.Web.WebView2.Core.dll",
  "lib\net462\Microsoft.Web.WebView2.WinForms.dll",
  "runtimes\win-x64\native\WebView2Loader.dll"
)
$MissingSdk = @($RequiredSdkRelPaths | Where-Object { -not (Test-Path (Join-Path $ExtractDir $_)) })
if ($MissingSdk.Count -gt 0) {
  if (Test-Path $ExtractDir) {
    Remove-Item -LiteralPath $ExtractDir -Recurse -Force -ErrorAction Stop
  }
  if (-not (Test-Path $NupkgPath)) {
    $PkgUrl = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$WebView2Version/microsoft.web.webview2.$WebView2Version.nupkg"
    Write-Host "[NyxiumManager] Downloading official Microsoft.Web.WebView2 $WebView2Version SDK..."
    Invoke-WebRequest -Uri $PkgUrl -OutFile $NupkgPath -UseBasicParsing -TimeoutSec 45
  }
  $ActualHash = (Get-FileHash -Path $NupkgPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($ActualHash -ne $ExpectedNupkgSha256.ToLowerInvariant()) {
    Remove-Item -LiteralPath $NupkgPath -Force -ErrorAction SilentlyContinue
    throw "WebView2 NuGet SHA-256 mismatch: expected $ExpectedNupkgSha256, got $ActualHash"
  }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($NupkgPath, $ExtractDir)
}

function Find-SdkBinary([string]$FileName, [string[]]$CandidateRelDirs) {
  foreach ($rel in $CandidateRelDirs) {
    $cand = Join-Path $ExtractDir (Join-Path $rel $FileName)
    if (Test-Path $cand) { return $cand }
  }
  throw "Could not locate $FileName inside expected SDK paths at $ExtractDir"
}

$CoreDllSrc = Find-SdkBinary "Microsoft.Web.WebView2.Core.dll" @("lib\net462")
$WinFormsDllSrc = Find-SdkBinary "Microsoft.Web.WebView2.WinForms.dll" @("lib\net462")
$LoaderDllSrc = Find-SdkBinary "WebView2Loader.dll" @("runtimes\win-x64\native")

$CoreDllDst = Join-Path $DesktopOutDir "Microsoft.Web.WebView2.Core.dll"
$WinFormsDllDst = Join-Path $DesktopOutDir "Microsoft.Web.WebView2.WinForms.dll"
$LoaderDllDst = Join-Path $DesktopOutDir "WebView2Loader.dll"
$ExeDst = Join-Path $DesktopOutDir "NyxiumManager.exe"

Copy-Item -Path $CoreDllSrc -Destination $CoreDllDst -Force
Copy-Item -Path $WinFormsDllSrc -Destination $WinFormsDllDst -Force
Copy-Item -Path $LoaderDllSrc -Destination $LoaderDllDst -Force

$DesktopIconDst = Join-Path $DesktopOutDir "nyxium.ico"
Copy-Item -Path $IconPath -Destination $DesktopIconDst -Force

$AppVersion = "1.0.0"
$PkgJsonPath = Join-Path $RepoRoot "package.json"
if (Test-Path $PkgJsonPath) {
  $PkgObj = Get-Content -LiteralPath $PkgJsonPath -Raw | ConvertFrom-Json
  if ($PkgObj -and -not [string]::IsNullOrWhiteSpace([string]$PkgObj.version)) {
    $AppVersion = [string]$PkgObj.version
  }
}
$AsmVersion = "1.0.0.0"
if ($AppVersion -match '^(\d+)\.(\d+)\.(\d+)') {
  $AsmVersion = "$($Matches[1]).$($Matches[2]).$($Matches[3]).0"
}
$AsmInfoPath = Join-Path $CacheRoot ("AssemblyInfo-" + [guid]::NewGuid().ToString("N").Substring(0, 8) + ".cs")
$AsmInfoContent = @"
using System.Reflection;
[assembly: AssemblyTitle("Nyxium Control Center")]
[assembly: AssemblyProduct("Nyxium Control Center")]
[assembly: AssemblyVersion("$AsmVersion")]
[assembly: AssemblyFileVersion("$AsmVersion")]
[assembly: AssemblyInformationalVersion("$AppVersion")]
"@
Set-Content -LiteralPath $AsmInfoPath -Value $AsmInfoContent -Encoding UTF8

Write-Host "[NyxiumManager] Compiling $ExeDst (v$AppVersion) via csc.exe..."
try {
  & $CscExe `
    /nologo `
    /codepage:65001 `
    /optimize+ `
    /platform:x64 `
    /target:winexe `
    "/win32icon:$IconPath" `
    "/out:$ExeDst" `
    /r:System.dll `
    /r:System.Drawing.dll `
    /r:System.Windows.Forms.dll `
    "/r:$CoreDllDst" `
    "/r:$WinFormsDllDst" `
    $CsSource `
    $AsmInfoPath
} finally {
  if (Test-Path -LiteralPath $AsmInfoPath) {
    Remove-Item -LiteralPath $AsmInfoPath -Force -ErrorAction SilentlyContinue
  }
}

if ($LASTEXITCODE -ne 0) {
  throw "csc.exe failed with exit code $LASTEXITCODE"
}

$OpenManagerScript = @'
$ErrorActionPreference = "Stop"
$ExePath = Join-Path $PSScriptRoot "NyxiumManager.exe"
if (-not (Test-Path $ExePath)) {
  throw "Missing standalone executable: $ExePath"
}
Start-Process -FilePath $ExePath -WorkingDirectory $PSScriptRoot
'@
Set-Content -Path (Join-Path $DesktopOutDir "open_manager.ps1") -Value $OpenManagerScript -Encoding UTF8

$Wsh = New-Object -ComObject WScript.Shell
$LnkPath = Join-Path $DesktopOutDir "Nyxium Manager.lnk"
$Shortcut = $Wsh.CreateShortcut($LnkPath)
$Shortcut.TargetPath = $ExeDst
$Shortcut.WorkingDirectory = $DesktopOutDir
$Shortcut.IconLocation = "$DesktopIconDst,0"
$Shortcut.Description = "Nyxium Control Center Standalone Desktop App"
$Shortcut.Save()

Write-Host "[NyxiumManager] Build succeeded: $ExeDst"
