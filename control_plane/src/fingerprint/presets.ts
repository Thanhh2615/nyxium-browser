import crypto from "node:crypto";

import { resolveLocaleForCountry } from "../config/locale_tzdata";
import { assertSafeProfileId, validateCustomNo } from "../config/profile_id";
import {
  NYXIUM_ENGINE_VERSION,
  coerceFiniteNumber,
  type AdBlockLevel,
  type CpuArch,
  type DohMode,
  type NoiseStrategy,
  type NyxiumProfile,
  type OsType,
  type UpstreamProxy,
} from "../config/profile_schema";
import { deriveHardwareVariation, fnv1a32NonZero } from "./real_variation";

export interface PresetOptions {
  id: string;
  name: string;
  os: OsType;
  countryCode?: string | undefined;
  cpuArch?: CpuArch | undefined;
  noiseStrategy?: NoiseStrategy | undefined;
  seed?: string | undefined;
  fingerprintSeed?: number | undefined;
  customNo?: string | undefined;
  group?: string | undefined;
  useHostGpu?: boolean | undefined;
  proxy?: UpstreamProxy | undefined;
  adBlockEnabled?: boolean | undefined;
  adBlockLevel?: AdBlockLevel | undefined;
  adBlockCustomDomains?: string[] | undefined;
  dohMode?: DohMode | undefined;
  dohCustomUrl?: string | undefined;
  tlsFragmentEnabled?: boolean | undefined;
  tlsFragmentSize?: number | undefined;
  stripTrackingParams?: boolean | undefined;
  cnameUncloakEnabled?: boolean | undefined;
  blockCookieBanners?: boolean | undefined;
  httpsOnlyMode?: boolean | undefined;
}

export function generateUniqueFingerprintSeed(taken: ReadonlySet<number>): number {
  for (let i = 0; i < 1000; i += 1) {
    const raw = crypto.randomBytes(4).readUInt32BE(0);
    const candidate = raw === 0 ? 1 : raw;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  throw new Error("Unable to allocate a unique uint32 fingerprintSeed");
}

function defaultUaAndPlatform(os: OsType): { userAgent: string; platform: string } {
  if (os === "macos") {
    return {
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
      platform: "MacIntel",
    };
  }
  if (os === "linux") {
    return {
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
      platform: "Linux x86_64",
    };
  }
  return {
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
    platform: "Win32",
  };
}

export function createNyxiumProfilePreset(opts: PresetOptions): NyxiumProfile {
  const id = assertSafeProfileId(opts.id);
  const fingerprintSeed =
    opts.fingerprintSeed !== undefined
      ? Math.trunc(coerceFiniteNumber(opts.fingerprintSeed, "fingerprintSeed", 1, 4294967295))
      : fnv1a32NonZero(opts.seed ?? id);
  const seed = opts.seed ?? (opts.fingerprintSeed !== undefined ? String(fingerprintSeed) : id);
  const customNo = validateCustomNo(opts.customNo);
  const groupTrimmed = typeof opts.group === "string" ? opts.group.trim() : "";
  const group = groupTrimmed.length > 0 ? groupTrimmed : undefined;
  const cpuArch: CpuArch = opts.cpuArch ?? (opts.os === "macos" ? "arm64" : "x64");
  const hw = deriveHardwareVariation(seed, opts.os, {
    cpuArch,
    useHostGpu: opts.useHostGpu,
  });
  const loc = resolveLocaleForCountry(opts.countryCode ?? "US");
  const uaPlat = defaultUaAndPlatform(opts.os);
  const now = new Date().toISOString();

  return {
    id,
    name: opts.name,
    engineVersion: NYXIUM_ENGINE_VERSION,
    createdAt: now,
    updatedAt: now,
    seed,
    fingerprintSeed,
    ...(customNo !== undefined ? { customNo } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(opts.proxy !== undefined ? { proxy: opts.proxy } : {}),
    fingerprint: {
      os: opts.os,
      cpuArch,
      cpuCores: hw.cpuCores,
      deviceMemoryGb: hw.deviceMemoryGb,
      gpuAnchor: hw.gpuAnchor,
      webglVendor: hw.webglVendor,
      webglRenderer: hw.webglRenderer,
      userAgent: uaPlat.userAgent,
      platform: uaPlat.platform,
      noiseStrategy: opts.noiseStrategy ?? "zero-pixel-noise",
      locale: loc.primaryLocale,
      languages: [...loc.languages],
      timezoneId: loc.defaultTimezone,
      screen: hw.screen,
      ...(hw.textVariation !== undefined ? { textVariation: hw.textVariation } : {}),
      webrtcPolicy: "disable_non_proxied_udp",
    },
    policy: {
      hideInspector: true,
      disableAiMode: true,
      disableMachineId: true,
      popupMode: "block",
      clipboardMode: "isolate",
      maxCookieAgeDays: 400,
      adBlockEnabled: Boolean(opts.adBlockEnabled),
      adBlockLevel: opts.adBlockLevel === "strict" ? "strict" : "standard",
      ...(opts.adBlockCustomDomains && opts.adBlockCustomDomains.length > 0
        ? { adBlockCustomDomains: [...opts.adBlockCustomDomains] }
        : {}),
      dohMode: opts.dohMode ?? "off",
      ...(opts.dohCustomUrl ? { dohCustomUrl: opts.dohCustomUrl } : {}),
      tlsFragmentEnabled: Boolean(opts.tlsFragmentEnabled),
      tlsFragmentSize:
        opts.tlsFragmentSize !== undefined
          ? Math.trunc(coerceFiniteNumber(opts.tlsFragmentSize, "tlsFragmentSize", 1, 64))
          : 2,
      stripTrackingParams: opts.stripTrackingParams ?? true,
      cnameUncloakEnabled: opts.cnameUncloakEnabled ?? true,
      blockCookieBanners: opts.blockCookieBanners ?? true,
      httpsOnlyMode: opts.httpsOnlyMode ?? false,
    },
  };
}
