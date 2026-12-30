<#
.SYNOPSIS
  Stamps a multi-resolution Windows .ico file into a PE executable's primary RT_GROUP_ICON resource
  using Win32 BeginUpdateResourceW / UpdateResourceW / EndUpdateResourceW.
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$ExePath,
  [Parameter(Mandatory = $true)]
  [string]$IconPath,
  [switch]$IncludeChromeDll = $true
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ExePath)) {
  throw "Executable not found: $ExePath"
}
if (-not (Test-Path -LiteralPath $IconPath)) {
  throw "Icon file not found: $IconPath"
}

$code = @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;

public static class PeIconStamper {
    private const uint LOAD_LIBRARY_AS_DATAFILE = 0x00000002;
    private static readonly IntPtr RT_ICON = new IntPtr(3);
    private static readonly IntPtr RT_GROUP_ICON = new IntPtr(14);

    private delegate bool EnumResNameProc(IntPtr hModule, IntPtr lpszType, IntPtr lpszName, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibraryExW(string lpFileName, IntPtr hFile, uint dwFlags);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool FreeLibrary(IntPtr hModule);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EnumResourceNamesW(IntPtr hModule, IntPtr lpszType, EnumResNameProc lpEnumFunc, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr BeginUpdateResourceW(string pFileName, bool bDeleteExistingResources);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool UpdateResourceW(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool UpdateResourceW(IntPtr hUpdate, IntPtr lpType, string lpName, ushort wLanguage, byte[] lpData, uint cbData);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool EndUpdateResourceW(IntPtr hUpdate, bool fDiscard);

    private static bool IsIntResource(IntPtr p) {
        return ((ulong)p.ToInt64() >> 16) == 0;
    }

    public static string Stamp(string exePath, string icoPath) {
        byte[] icoBytes = File.ReadAllBytes(icoPath);
        if (icoBytes.Length < 6 || icoBytes[0] != 0 || icoBytes[1] != 0 || icoBytes[2] != 1 || icoBytes[3] != 0) {
            throw new InvalidOperationException("Invalid ICO header: " + icoPath);
        }
        int count = BitConverter.ToUInt16(icoBytes, 4);
        if (count < 1 || icoBytes.Length < 6 + count * 16) {
            throw new InvalidOperationException("Corrupt ICO directory: " + icoPath);
        }

        // Discover primary RT_GROUP_ICON name/ID inside target EXE (e.g. IDR_MAINFRAME = 101 in Chromium).
        var groupIds = new List<ushort>();
        var groupNames = new List<string>();
        var existingIconIds = new List<ushort>();
        IntPtr hMod = LoadLibraryExW(exePath, IntPtr.Zero, LOAD_LIBRARY_AS_DATAFILE);
        if (hMod != IntPtr.Zero) {
            try {
                EnumResourceNamesW(hMod, RT_GROUP_ICON, (m, t, name, lp) => {
                    if (IsIntResource(name)) groupIds.Add((ushort)name.ToInt64());
                    else {
                        string s = Marshal.PtrToStringUni(name);
                        if (!string.IsNullOrEmpty(s)) groupNames.Add(s);
                    }
                    return true;
                }, IntPtr.Zero);
                EnumResourceNamesW(hMod, RT_ICON, (m, t, name, lp) => {
                    if (IsIntResource(name)) existingIconIds.Add((ushort)name.ToInt64());
                    return true;
                }, IntPtr.Zero);
            } finally {
                FreeLibrary(hMod);
            }
        }

        uint baseIconId = 32000;
        foreach (ushort id in existingIconIds) {
            if ((uint)id >= baseIconId) baseIconId = (uint)id + 1;
        }
        if (baseIconId + (uint)count > 65535u) {
            var used = new HashSet<ushort>(existingIconIds);
            baseIconId = 1;
            while (baseIconId + (uint)count <= 65535u) {
                bool conflict = false;
                for (uint j = 0; j < (uint)count; j++) {
                    if (used.Contains((ushort)(baseIconId + j))) { conflict = true; break; }
                }
                if (!conflict) break;
                baseIconId++;
            }
            if (baseIconId + (uint)count > 65535u) {
                throw new InvalidOperationException("No free RT_ICON ID range available");
            }
        }

        IntPtr hUpdate = BeginUpdateResourceW(exePath, false);
        if (hUpdate == IntPtr.Zero) {
            throw new InvalidOperationException("BeginUpdateResourceW failed (err=" + Marshal.GetLastWin32Error() + ")");
        }

        bool finalized = false;
        try {
            // Build GRPICONDIR payload (6-byte header + 14 bytes per icon entry).
            byte[] grpData = new byte[6 + count * 14];
            grpData[0] = 0; grpData[1] = 0;
            grpData[2] = 1; grpData[3] = 0;
            grpData[4] = (byte)(count & 0xFF);
            grpData[5] = (byte)((count >> 8) & 0xFF);

            for (int i = 0; i < count; i++) {
                int src = 6 + i * 16;
                int dst = 6 + i * 14;
                uint size = BitConverter.ToUInt32(icoBytes, src + 8);
                uint offset = BitConverter.ToUInt32(icoBytes, src + 12);
                if (size > int.MaxValue || offset > int.MaxValue || (ulong)offset + (ulong)size > (ulong)icoBytes.Length) {
                    throw new InvalidOperationException("ICO image entry out of bounds");
                }
                byte[] img = new byte[size];
                Buffer.BlockCopy(icoBytes, (int)offset, img, 0, (int)size);
                ushort iconId = (ushort)(baseIconId + (uint)i);

                if (!UpdateResourceW(hUpdate, RT_ICON, new IntPtr(iconId), 1033, img, size)) {
                    throw new InvalidOperationException("UpdateResourceW(RT_ICON) failed: " + Marshal.GetLastWin32Error());
                }

                // Copy first 12 bytes (width, height, colorCount, reserved, planes, bitCount, bytesInRes) + 2-byte iconId
                Buffer.BlockCopy(icoBytes, src, grpData, dst, 12);
                grpData[dst + 12] = (byte)(iconId & 0xFF);
                grpData[dst + 13] = (byte)((iconId >> 8) & 0xFF);
            }

            // Replace the first/primary group icon (and IDR_MAINFRAME = 101 if present) so Explorer, Taskbar, and Chrome window icon all use Nyxium.
            var stampedTargets = new List<string>();
            if (groupIds.Count > 0) {
                groupIds.Sort();
                ushort primaryId = groupIds[0];
                if (!UpdateResourceW(hUpdate, RT_GROUP_ICON, new IntPtr(primaryId), 1033, grpData, (uint)grpData.Length)) {
                    throw new InvalidOperationException("UpdateResourceW(RT_GROUP_ICON primary) failed: " + Marshal.GetLastWin32Error());
                }
                stampedTargets.Add("#" + primaryId);
                if (groupIds.Contains(101) && primaryId != 101) {
                    if (!UpdateResourceW(hUpdate, RT_GROUP_ICON, new IntPtr(101), 1033, grpData, (uint)grpData.Length)) {
                        throw new InvalidOperationException("UpdateResourceW(RT_GROUP_ICON #101) failed: " + Marshal.GetLastWin32Error());
                    }
                    stampedTargets.Add("#101");
                }
            } else if (groupNames.Count > 0) {
                string primaryName = groupNames[0];
                if (!UpdateResourceW(hUpdate, RT_GROUP_ICON, primaryName, 1033, grpData, (uint)grpData.Length)) {
                    throw new InvalidOperationException("UpdateResourceW(RT_GROUP_ICON name) failed: " + Marshal.GetLastWin32Error());
                }
                stampedTargets.Add(primaryName);
            } else {
                if (!UpdateResourceW(hUpdate, RT_GROUP_ICON, new IntPtr(101), 1033, grpData, (uint)grpData.Length)) {
                    throw new InvalidOperationException("UpdateResourceW(RT_GROUP_ICON fallback) failed: " + Marshal.GetLastWin32Error());
                }
                stampedTargets.Add("#101");
            }

            finalized = true;
            if (!EndUpdateResourceW(hUpdate, false)) {
                throw new InvalidOperationException("EndUpdateResourceW failed: " + Marshal.GetLastWin32Error());
            }
            return "Stamped " + count + " icon frames into " + string.Join(",", stampedTargets);
        } catch {
            if (!finalized) EndUpdateResourceW(hUpdate, true);
            throw;
        }
    }
}
"@

if (-not ("PeIconStamper" -as [type])) {
  Add-Type -TypeDefinition $code -Language CSharp
}
$resolvedExe = (Resolve-Path -LiteralPath $ExePath).Path
$resolvedIco = (Resolve-Path -LiteralPath $IconPath).Path
$msg = [PeIconStamper]::Stamp($resolvedExe, $resolvedIco)
Write-Output "[stamp_exe_icon] $resolvedExe -> $msg"

if ($IncludeChromeDll -and $resolvedExe.ToLowerInvariant().EndsWith(".exe")) {
  $exeDir = Split-Path -Parent $resolvedExe
  $dllCandidates = New-Object System.Collections.Generic.List[string]
  $directDll = Join-Path $exeDir "chrome.dll"
  if (Test-Path -LiteralPath $directDll) { $dllCandidates.Add($directDll) }
  Get-ChildItem -LiteralPath $exeDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $subDll = Join-Path $_.FullName "chrome.dll"
    if (Test-Path -LiteralPath $subDll) { $dllCandidates.Add($subDll) }
  }
  foreach ($dll in $dllCandidates) {
    $dllMsg = [PeIconStamper]::Stamp($dll, $resolvedIco)
    Write-Output "[stamp_exe_icon] $dll -> $dllMsg"
  }
}
