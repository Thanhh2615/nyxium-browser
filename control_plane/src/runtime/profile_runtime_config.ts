import fs from "node:fs";
import path from "node:path";

import { NYXIUM_ENGINE_VERSION, type NyxiumProfile } from "../config/profile_schema";
import { GPU_ANCHOR_PROFILES } from "../fingerprint/gpu_anchor_profiles";
import { resolveOsFontFamilies } from "../fingerprint/os_font_lists";
import { createMulberry32, fnv1a32NonZero } from "../fingerprint/real_variation";
import { deriveRuntimeTelemetry } from "../fingerprint/runtime_telemetry";
import { resolveScreenGeometry } from "../fingerprint/screen_geometry";

const FALLBACK_BUILD_VERSION = "154.0.8037.57";
const HEX_ALPHABET_RE = /^[0-9a-f]+$/i;
const CHROMIUM_GREASY_CHARS = [" ", "(", ":", "-", ".", "/", ")", ";", "=", "?", "_"] as const;
const CHROMIUM_GREASED_VERSIONS = ["8", "99", "24"] as const;

export interface ChromiumGreaseBrand {
  brand: string;
  version: string;
  fullVersion: string;
}

export interface RuntimeConfigBuildOptions {
  activeEngineVersion?: string | null | undefined;
  protectedPorts?: readonly number[] | undefined;
}

/**
 * Computes Chromium's exact UA-CH GREASE brand-version pair from
 * `components/embedder_support/user_agent_utils.cc` (`GetGreasedUserAgentBrandVersion`).
 */
export function computeChromiumGreaseBrand(majorVersion: number): ChromiumGreaseBrand {
  const seed = Math.max(0, Math.trunc(Number.isFinite(majorVersion) ? majorVersion : 154));
  const c1 = CHROMIUM_GREASY_CHARS[seed % CHROMIUM_GREASY_CHARS.length] ?? " ";
  const c2 = CHROMIUM_GREASY_CHARS[(seed + 1) % CHROMIUM_GREASY_CHARS.length] ?? "(";
  const version = CHROMIUM_GREASED_VERSIONS[seed % CHROMIUM_GREASED_VERSIONS.length] ?? "99";
  return {
    brand: `Not${c1}A${c2}Brand`,
    version,
    fullVersion: `${version}.0.0.0`,
  };
}

export function extractChromiumBuildVersion(engineVersion: string = NYXIUM_ENGINE_VERSION): string {
  const match = engineVersion.trim().match(/^(\d+\.\d+\.\d+\.\d+)/);
  return match?.[1] ?? FALLBACK_BUILD_VERSION;
}

export function alignUserAgentToBuildVersion(userAgent: string, buildVersion: string): string {
  const major = buildVersion.split(".")[0];
  if (!major || !/^\d+$/.test(major)) return userAgent;
  if (!/\bChrome\/\d+\.\d+\.\d+\.\d+/.test(userAgent)) return userAgent;
  return userAgent.replace(/\bChrome\/\d+\.\d+\.\d+\.\d+/, `Chrome/${major}.0.0.0`);
}

export function clampW3cDeviceMemoryGb(rawGb: number): 2 | 4 | 8 {
  // Chromium W3C Device Memory API caps reported buckets strictly at <= 8 GB on stock builds.
  if (!Number.isFinite(rawGb) || rawGb <= 2) return 2;
  if (rawGb <= 4) return 4;
  return 8;
}

export function encodeRuntimeConfigLine(plaintext: string): string {
  const hex = Buffer.from(plaintext, "utf8").toString("hex");
  if (hex.length <= 7) {
    return hex;
  }
  const tailStart = hex.length - 7;
  const rotatedTail = hex.slice(tailStart).split("").reverse().join("");
  return rotatedTail + hex.slice(0, tailStart);
}

export function decodeRuntimeConfigLine(encodedLine: string): string | null {
  const trimmed = encodedLine.trim();
  if (!trimmed) return null;
  if (trimmed.includes(":")) return trimmed;
  if (!HEX_ALPHABET_RE.test(trimmed) || trimmed.length % 2 !== 0) {
    return null;
  }
  const restored =
    trimmed.length <= 7
      ? trimmed
      : trimmed.slice(7) + trimmed.slice(0, 7).split("").reverse().join("");
  return Buffer.from(restored, "hex").toString("utf8");
}

function resolveOsClientHintMeta(
  osType: NyxiumProfile["fingerprint"]["os"],
  cpuArch: "x64" | "arm64",
  seed: string
) {
  const architecture = cpuArch === "arm64" ? "arm" : "x86";
  const rand = createMulberry32(`${seed}:osver:${osType}`);
  if (osType === "macos") {
    const versions = ["14.7.0", "15.2.0", "15.3.0"] as const;
    const platformVersion = versions[Math.min(Math.floor(rand() * versions.length), versions.length - 1)] ?? "15.2.0";
    return {
      platformOs: "macOS",
      platformVersion,
      platforms: "MacIntel",
      architecture,
      bitness: "64",
    };
  }
  if (osType === "linux") {
    const versions = ["6.8.0", "6.11.0"] as const;
    const platformVersion = versions[Math.min(Math.floor(rand() * versions.length), versions.length - 1)] ?? "6.8.0";
    return {
      platformOs: "Linux",
      platformVersion,
      platforms: "Linux x86_64",
      architecture,
      bitness: "64",
    };
  }
  // Windows 11 23H2 ("15.0.0") & 24H2/25H2 ("19.0.0")
  const winVersions = ["15.0.0", "19.0.0"] as const;
  const platformVersion = winVersions[Math.min(Math.floor(rand() * winVersions.length), winVersions.length - 1)] ?? "15.0.0";
  return {
    platformOs: "Windows",
    platformVersion,
    platforms: "Win32",
    architecture,
    bitness: "64",
  };
}

interface SyntheticDeviceIdentity {
  machineId: string;
  computerName: string;
  macAddress: string;
  serialNumber: string;
}

function deriveSyntheticDeviceIdentity(
  profileId: string,
  fingerprintSeed: number,
  osType: NyxiumProfile["fingerprint"]["os"]
): SyntheticDeviceIdentity {
  const scope = `${profileId}:${fingerprintSeed}`;
  const h1 = fnv1a32NonZero(`${scope}|guid1`);
  const h2 = fnv1a32NonZero(`${scope}|guid2`);
  const h3 = fnv1a32NonZero(`${scope}|guid3`);
  const h4 = fnv1a32NonZero(`${scope}|guid4`);

  const hex32 = (v: number): string => (v >>> 0).toString(16).padStart(8, "0");
  const hex16 = (v: number): string => (v & 0xffff).toString(16).padStart(4, "0");
  const mid1 = h2 & 0xffff;
  const ver4 = ((h2 >>> 16) & 0x0fff) | 0x4000;
  const var1 = (h3 & 0x3fff) | 0x8000;
  const tail1 = (h3 >>> 16) & 0xffff;
  const machineId = `${hex32(h1)}-${hex16(mid1)}-${hex16(ver4)}-${hex16(var1)}-${hex16(tail1)}${hex32(h4)}`;

  // Locally administered unicast MAC (RFC 5342: U/L bit 0x02 set, multicast bit 0x01 cleared).
  const b0 = ((h1 & 0xff) & 0xfc) | 0x02;
  const macBytes = [b0, (h1 >>> 8) & 0xff, (h1 >>> 16) & 0xff, h2 & 0xff, (h2 >>> 8) & 0xff, (h2 >>> 16) & 0xff];
  const macAddress = macBytes.map((b) => b.toString(16).padStart(2, "0")).join(":");

  const hostHex = (h1 & 0x0fffffff).toString(16).toUpperCase().padStart(7, "0");
  const computerName =
    osType === "macos"
      ? `MacBook-Pro-${hostHex.slice(0, 4)}`
      : osType === "linux"
        ? `workstation-${hostHex.slice(0, 6).toLowerCase()}`
        : `DESKTOP-${hostHex}`;
  const serialNumber = `${hex32(h3).toUpperCase()}${hex16(h4).toUpperCase()}`;

  return { machineId, computerName, macAddress, serialNumber };
}

function resolveWebGpuMeta(webglVendor: string): { vendor: string; architecture: string } {
  const low = webglVendor.toLowerCase();
  if (low.includes("nvidia")) return { vendor: "nvidia", architecture: "turing" };
  if (low.includes("amd") || low.includes("radeon")) return { vendor: "amd", architecture: "rdna-2" };
  if (low.includes("apple")) return { vendor: "apple", architecture: "common-3" };
  return { vendor: "intel", architecture: "gen-12lp" };
}

function resolveEffectiveBuildVersion(
  profile: NyxiumProfile,
  opts?: RuntimeConfigBuildOptions
): string {
  const profileBuild = extractChromiumBuildVersion(profile.engineVersion);
  const activeRaw = typeof opts?.activeEngineVersion === "string" ? opts.activeEngineVersion.trim() : "";
  const activeMatch = activeRaw.match(/^(\d+\.\d+\.\d+\.\d+)/);
  if (activeMatch?.[1] && profile.engineVersion === NYXIUM_ENGINE_VERSION) {
    return activeMatch[1];
  }
  return profileBuild;
}

export function buildRuntimeConfigMap(
  profile: NyxiumProfile,
  opts?: RuntimeConfigBuildOptions
): Record<string, string> {
  const fp = profile.fingerprint;
  const pol = profile.policy;
  const buildVer = resolveEffectiveBuildVersion(profile, opts);
  const effectiveUserAgent = alignUserAgentToBuildVersion(fp.userAgent, buildVer);
  const osMeta = resolveOsClientHintMeta(fp.os, fp.cpuArch, `${profile.seed}:${profile.fingerprintSeed}`);
  const anchorProfile = GPU_ANCHOR_PROFILES[fp.gpuAnchor];
  const gpuMeta = anchorProfile?.webgpu
    ? { vendor: anchorProfile.webgpu.vendor, architecture: anchorProfile.webgpu.architecture }
    : resolveWebGpuMeta(fp.webglVendor);
  const deviceMem = clampW3cDeviceMemoryGb(fp.deviceMemoryGb);
  const geometry = resolveScreenGeometry(fp.screen, fp.os);
  const telemetry = deriveRuntimeTelemetry(profile.seed, profile.fingerprintSeed, fp.gpuAnchor);
  const noiseMode = fp.noiseStrategy === "zero-pixel-noise" ? "off" : "noise";

  const entries: Record<string, string> = {
    "nyx_core.name_profile": profile.name,
    "nyx_core.navigator.product_name": "Google Chrome",
    "nyx_core.chrome.version": buildVer,
    "nyx_core.navigator.useragent.useragent": effectiveUserAgent,
    "nyx_core.navigator.useragent.version_useragent": buildVer,
    "nyx_core.navigator.useragent.fullversion": buildVer,
    "nyx_core.navigator.useragent.platforms": fp.platform || osMeta.platforms,
    "nyx_core.navigator.useragent.architecture": osMeta.architecture,
    "nyx_core.navigator.useragent.bitness": osMeta.bitness,
    "nyx_core.navigator.useragent.model": "",
    "nyx_core.navigator.useragent.wow64": "false",
    "nyx_core.navigator.os.platform_os": osMeta.platformOs,
    "nyx_core.navigator.os.platforms_version": osMeta.platformVersion,
    "nyx_core.navigator.is_mobile": "false",
    "nyx_core.navigator.device_memory": String(deviceMem),
    "nyx_core.navigator.physical_memory": String(Math.max(deviceMem, Math.trunc(fp.deviceMemoryGb))),
    "nyx_core.navigator.hardware_concurrency": String(fp.cpuCores),
    "nyx_core.navigator.max_touch_point": "0",
    "nyx_core.ssl.ja4_profile": "chrome",
    "nyx_core.h2.profile": "chrome",
    "nyx_core.webgl.vendor": fp.webglVendor,
    "nyx_core.webgl.renderer": fp.webglRenderer,
    "nyx_core.webgl.image_mode": noiseMode,
    "nyx_core.webgpu.vendor": gpuMeta.vendor,
    "nyx_core.webgpu.architecture": gpuMeta.architecture,
    "nyx_core.canvas.mode": noiseMode,
    "nyx_core.audio_context.mode": noiseMode,
    "nyx_core.navigator.client_rects.mode": noiseMode,
    "nyx_core.navigator.screen.width": String(Math.trunc(fp.screen.width)),
    "nyx_core.navigator.screen.height": String(Math.trunc(fp.screen.height)),
    "nyx_core.navigator.screen.avail_width": String(geometry.availWidth),
    "nyx_core.navigator.screen.avail_height": String(geometry.availHeight),
    "nyx_core.navigator.screen.avail_left": String(geometry.availLeft),
    "nyx_core.navigator.screen.avail_top": String(geometry.availTop),
    "nyx_core.navigator.screen.color_depth": String(Math.trunc(fp.screen.colorDepth)),
    "nyx_core.navigator.screen.pixcel_depth": String(Math.trunc(fp.screen.colorDepth)),
    "nyx_core.navigator.pixel_ratio": String(fp.screen.deviceScaleFactor),
    "nyx_core.popup.mode": pol.popupMode,
    "nyx_core.webrtc.mode": fp.webrtcPolicy,
    "chrome.timezone": fp.timezoneId,
    "chrome.languages": fp.languages.join(","),
    "chrome.webrtc.mode": fp.webrtcPolicy,
  };

  if (pol.disableMachineId) {
    const identity = deriveSyntheticDeviceIdentity(profile.id, profile.fingerprintSeed, fp.os);
    entries["nyx_core.registry.machine_id"] = identity.machineId;
    entries["nyx_core.registry.computer_name"] = identity.computerName;
    entries["nyx_core.registry.mac_address"] = identity.macAddress;
    entries["nyx_core.registry.serial_number"] = identity.serialNumber;
  }

  if (opts?.protectedPorts && opts.protectedPorts.length > 0) {
    const validPorts = Array.from(
      new Set(
        opts.protectedPorts
          .map((p) => Math.trunc(p))
          .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535)
      )
    ).sort((a, b) => a - b);
    if (validPorts.length > 0) {
      entries["nyx_core.port_protect"] = validPorts.join(",");
    }
  }

  if (noiseMode === "noise") {
    const seedFraction = (((profile.fingerprintSeed % 997) + 1) / 10000).toFixed(4);
    entries["nyx_core.canvas.value"] = seedFraction;
    entries["nyx_core.audio_context.value"] = seedFraction;
    entries["nyx_core.navigator.client_rects.value"] = seedFraction;
    entries["nyx_core.webgl.image_value"] = seedFraction;
  }

  if (fp.webrtcPublicIp) {
    entries["webrtc.public_ip"] = fp.webrtcPublicIp;
  }

  entries["nyx_core.network.rtt"] = String(telemetry.network.rtt);
  entries["nyx_core.network.downlink"] = String(telemetry.network.downlink);
  entries["nyx_core.network.effective_type"] = telemetry.network.effectiveType;
  entries["nyx_core.network.save_data"] = String(telemetry.network.saveData);
  entries["nyx_core.value.battery.level"] = String(telemetry.battery.level);
  entries["nyx_core.value.battery.charging"] = telemetry.battery.charging ? "1" : "0";
  entries["nyx_core.value.battery.charging_time"] = String(telemetry.battery.chargingTime);
  entries["nyx_core.value.battery.discharging_time"] = String(telemetry.battery.dischargingTime);

  const osFonts = resolveOsFontFamilies(fp.os);
  if (osFonts && osFonts.length > 0) {
    entries["nyx_core.fonts"] = osFonts.join(",");
  }

  if (anchorProfile) {
    for (const [paramKey, paramValue] of Object.entries(anchorProfile.webgl.params)) {
      entries[`nyx_core.webgl.webgl_param.${paramKey}`] = paramValue;
    }
    for (const [precisionKey, precisionValue] of Object.entries(anchorProfile.webgl.precision)) {
      entries[`nyx_core.webgl.webgl_param.${precisionKey}`] = precisionValue;
    }
    entries["nyx_core.webgl.webgl_param.webgl_extension"] = anchorProfile.webgl.extensions1;
    entries["nyx_core.webgl.webgl_param.webgl_extension_2"] = anchorProfile.webgl.extensions2;
    if (anchorProfile.webgpu) {
      entries["nyx_core.webgpu.features"] = anchorProfile.webgpu.features;
      for (const [limitKey, limitValue] of Object.entries(anchorProfile.webgpu.limits)) {
        entries[`nyx_core.webgpu.param.${limitKey}`] = limitValue;
      }
    }
  }

  return entries;
}

export function serializeRuntimeConfig(entries: Readonly<Record<string, string>>): string {
  const lines: string[] = [];
  for (const [key, val] of Object.entries(entries)) {
    lines.push(encodeRuntimeConfigLine(`${key}:${val}`));
  }
  return lines.join("\n") + "\n";
}

export function writeProfileRuntimeConfig(
  userDataDir: string,
  profile: NyxiumProfile,
  opts?: RuntimeConfigBuildOptions
): string {
  fs.mkdirSync(userDataDir, { recursive: true });
  const targetPath = path.join(userDataDir, "config.nyxium");
  const content = serializeRuntimeConfig(buildRuntimeConfigMap(profile, opts));
  fs.writeFileSync(targetPath, content, "utf8");
  return targetPath;
}
