import fs from "node:fs";
import path from "node:path";

import { NYXIUM_ENGINE_VERSION, type NyxiumProfile } from "../config/profile_schema";

const FALLBACK_BUILD_VERSION = "154.0.8037.57";
const HEX_ALPHABET_RE = /^[0-9a-f]+$/i;

export function extractChromiumBuildVersion(engineVersion: string = NYXIUM_ENGINE_VERSION): string {
  const match = engineVersion.trim().match(/^(\d+\.\d+\.\d+\.\d+)/);
  return match?.[1] ?? FALLBACK_BUILD_VERSION;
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

function resolveOsClientHintMeta(osType: NyxiumProfile["fingerprint"]["os"], cpuArch: "x64" | "arm64") {
  const architecture = cpuArch === "arm64" ? "arm" : "x86";
  if (osType === "macos") {
    return {
      platformOs: "macOS",
      platformVersion: "15.2.0",
      platforms: "MacIntel",
      architecture,
      bitness: "64",
    };
  }
  if (osType === "linux") {
    return {
      platformOs: "Linux",
      platformVersion: "6.8.0",
      platforms: "Linux x86_64",
      architecture,
      bitness: "64",
    };
  }
  return {
    platformOs: "Windows",
    platformVersion: "15.0.0",
    platforms: "Win32",
    architecture,
    bitness: "64",
  };
}

function resolveWebGpuMeta(webglVendor: string): { vendor: string; architecture: string } {
  const low = webglVendor.toLowerCase();
  if (low.includes("nvidia")) return { vendor: "nvidia", architecture: "turing" };
  if (low.includes("amd") || low.includes("radeon")) return { vendor: "amd", architecture: "rdna-2" };
  if (low.includes("apple")) return { vendor: "apple", architecture: "common-3" };
  return { vendor: "intel", architecture: "gen-12lp" };
}

export function buildRuntimeConfigMap(profile: NyxiumProfile): Record<string, string> {
  const fp = profile.fingerprint;
  const pol = profile.policy;
  const buildVer = extractChromiumBuildVersion(profile.engineVersion);
  const osMeta = resolveOsClientHintMeta(fp.os, fp.cpuArch);
  const gpuMeta = resolveWebGpuMeta(fp.webglVendor);
  const deviceMem = clampW3cDeviceMemoryGb(fp.deviceMemoryGb);
  const availHeight = Math.max(400, Math.trunc(fp.screen.height) - (fp.os === "windows" ? 40 : 28));
  const noiseMode = fp.noiseStrategy === "zero-pixel-noise" ? "off" : "noise";

  const entries: Record<string, string> = {
    "nyx_core.name_profile": profile.name,
    "nyx_core.navigator.product_name": "Google Chrome",
    "nyx_core.navigator.useragent.useragent": fp.userAgent,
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
    "nyx_core.navigator.hardware_concurrency": String(fp.cpuCores),
    "nyx_core.navigator.max_touch_point": "0",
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
    "nyx_core.navigator.screen.avail_width": String(Math.trunc(fp.screen.width)),
    "nyx_core.navigator.screen.avail_height": String(availHeight),
    "nyx_core.navigator.screen.avail_left": "0",
    "nyx_core.navigator.screen.avail_top": "0",
    "nyx_core.navigator.screen.color_depth": String(Math.trunc(fp.screen.colorDepth)),
    "nyx_core.navigator.screen.pixcel_depth": String(Math.trunc(fp.screen.colorDepth)),
    "nyx_core.navigator.pixel_ratio": String(fp.screen.deviceScaleFactor),
    "nyx_core.popup.mode": pol.popupMode,
    "nyx_core.webrtc.mode": fp.webrtcPolicy,
    "chrome.timezone": fp.timezoneId,
    "chrome.languages": fp.languages.join(","),
    "chrome.webrtc.mode": fp.webrtcPolicy,
  };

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

  return entries;
}

export function serializeRuntimeConfig(entries: Readonly<Record<string, string>>): string {
  const lines: string[] = [];
  for (const [key, val] of Object.entries(entries)) {
    lines.push(encodeRuntimeConfigLine(`${key}:${val}`));
  }
  return lines.join("\n") + "\n";
}

export function writeProfileRuntimeConfig(userDataDir: string, profile: NyxiumProfile): string {
  fs.mkdirSync(userDataDir, { recursive: true });
  const targetPath = path.join(userDataDir, "config.nyxium");
  const content = serializeRuntimeConfig(buildRuntimeConfigMap(profile));
  fs.writeFileSync(targetPath, content, "utf8");
  return targetPath;
}
