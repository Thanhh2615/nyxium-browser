import { detectCountryCodeForTimezone } from "../config/locale_tzdata";
import { generateSafeProfileId, validateCustomNo } from "../config/profile_id";
import {
  coerceFiniteNumber,
  parseProfilePayload,
  type CpuArch,
  type NoiseStrategy,
  type NyxiumProfile,
  type OsType,
  type UpstreamProxy,
  type WebRtcPolicy,
} from "../config/profile_schema";
import {
  createNyxiumProfilePreset,
  generateUniqueFingerprintSeed,
} from "../fingerprint/presets";
import type { NyxiumProcessOrchestrator } from "../runtime/process_orchestrator";
import type { ProfileStore } from "../runtime/profile_store";
import { asObj } from "./http_helpers";

export interface RedactedProxyView {
  protocol: UpstreamProxy["protocol"];
  host: string;
  port: number;
  username?: string | undefined;
  hasPassword: boolean;
  rotationUrl?: string | undefined;
  redactedUrl: string;
}

/** Mask proxy credentials before exposing profile configuration to UI clients. */
export function redactProxyForUi(proxy: UpstreamProxy | undefined): RedactedProxyView | undefined {
  if (!proxy) return undefined;
  const hostFmt =
    proxy.host.includes(":") && !proxy.host.startsWith("[") ? `[${proxy.host}]` : proxy.host;
  const authPart = proxy.username || proxy.password ? "***:***@" : "";
  return {
    protocol: proxy.protocol,
    host: proxy.host,
    port: proxy.port,
    ...(proxy.username !== undefined ? { username: proxy.username } : {}),
    hasPassword: Boolean(proxy.password && proxy.password.length > 0),
    ...(proxy.rotationUrl !== undefined ? { rotationUrl: proxy.rotationUrl } : {}),
    redactedUrl: `${proxy.protocol}://${authPart}${hostFmt}:${proxy.port}`,
  };
}

/** Serialize a persisted profile combined with active session status for the UI. */
export function serializeProfileView(
  profile: NyxiumProfile,
  orchestrator: NyxiumProcessOrchestrator
): Record<string, unknown> {
  const session = orchestrator.getSession(profile.id);
  const redactedProxy = redactProxyForUi(profile.proxy);
  return {
    id: profile.id,
    name: profile.name,
    engineVersion: profile.engineVersion,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    seed: profile.seed,
    fingerprintSeed: profile.fingerprintSeed,
    ...(profile.customNo !== undefined ? { customNo: profile.customNo } : {}),
    ...(profile.group !== undefined ? { group: profile.group } : {}),
    ...(profile.folderId !== undefined ? { folderId: profile.folderId } : {}),
    ...(profile.tags !== undefined ? { tags: profile.tags } : {}),
    ...(profile.notes !== undefined ? { notes: profile.notes } : {}),
    ...(profile.bookmarks !== undefined ? { bookmarks: profile.bookmarks } : {}),
    browserRuntime: profile.browserRuntime ?? "nyxium",
    hasTotp: Boolean(profile.totpSecret),
    ...(profile.username !== undefined ? { username: profile.username } : {}),
    ...(profile.email !== undefined ? { email: profile.email } : {}),
    ...(profile.platform !== undefined ? { platform: profile.platform } : {}),
    ...(profile.accId !== undefined ? { accId: profile.accId } : {}),
    hasPassword: Boolean(profile.password),
    hasEmailPassword: Boolean(profile.emailPassword),
    revision: profile.revision ?? 1,
    ...(redactedProxy ? { proxy: redactedProxy } : {}),
    fingerprint: profile.fingerprint,
    policy: profile.policy,
    session,
  };
}

export function parseOptionalProxy(
  rawProxy: unknown,
  existingProxy: UpstreamProxy | undefined,
  clearPassword: boolean,
  allowPrivate: boolean
): UpstreamProxy | undefined {
  if (rawProxy === null) {
    return undefined;
  }
  if (rawProxy === undefined) {
    if (!existingProxy) {
      return undefined;
    }
    if (!clearPassword) {
      return existingProxy;
    }
    const { password: _omitted, ...withoutPassword } = existingProxy;
    return withoutPassword;
  }
  if (typeof rawProxy !== "object" || Array.isArray(rawProxy)) {
    throw new Error("Invalid proxy payload: expected object or null");
  }
  const obj = asObj(rawProxy);
  const proto = typeof obj.protocol === "string" ? obj.protocol : "http";
  const host = typeof obj.host === "string" ? obj.host.trim() : "";
  const port = obj.port;
  if (!host) {
    throw new Error("Invalid proxy payload: proxy.host is required");
  }
  const username =
    typeof obj.username === "string" && obj.username.length > 0 ? obj.username : undefined;
  let password: string | undefined;
  if (!clearPassword) {
    if (typeof obj.password === "string" && obj.password.length > 0) {
      password = obj.password;
    } else if (
      existingProxy &&
      existingProxy.host === host &&
      existingProxy.port === Number(port) &&
      existingProxy.password
    ) {
      password = existingProxy.password;
    }
  }
  const rotationUrl =
    typeof obj.rotationUrl === "string" && obj.rotationUrl.trim().length > 0
      ? obj.rotationUrl.trim()
      : undefined;
  return parseProfilePayload(
    {
      id: "tmp_check_id",
      name: "tmp",
      proxy: {
        protocol: proto,
        host,
        port,
        ...(username !== undefined ? { username } : {}),
        ...(password !== undefined ? { password } : {}),
        ...(rotationUrl !== undefined ? { rotationUrl } : {}),
      },
      fingerprint: {
        os: "windows",
        gpuAnchor: "windows-d3d11-intel-79dfeb5b4f99",
        webglVendor: "Google Inc. (Intel)",
        webglRenderer:
          "ANGLE (Intel, Intel(R) UHD Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
        platform: "Win32",
      },
    },
    { allowPrivateProxyForTesting: allowPrivate }
  ).proxy;
}

/** Construct a validated preset or merged update payload from UI JSON input. */
export function buildPresetOrMergedProfile(
  rawBody: unknown,
  existing: NyxiumProfile | null,
  allowPrivate: boolean,
  store: ProfileStore
): NyxiumProfile {
  const b = asObj(rawBody);
  const clearPassword = Boolean(b.clearPassword);

  const customNoResolved =
    b.customNo === undefined
      ? existing
        ? existing.customNo
        : store.nextCustomNo()
      : validateCustomNo(b.customNo);
  const groupResolved =
    b.group === undefined
      ? existing?.group
      : typeof b.group === "string" && b.group.trim().length > 0
        ? b.group.trim()
        : undefined;

  if (b.fingerprint !== undefined && typeof b.fingerprint === "object") {
    const rawId =
      existing?.id ??
      (typeof b.id === "string" && b.id.trim().length > 0
        ? b.id.trim()
        : generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand)));
    const resolvedFingerprintSeed =
      existing?.fingerprintSeed ??
      (b.fingerprintSeed !== undefined
        ? Math.trunc(coerceFiniteNumber(b.fingerprintSeed, "fingerprintSeed", 1, 4294967295))
        : generateUniqueFingerprintSeed(store.getAllFingerprintSeeds()));
    const nextProxy = parseOptionalProxy(b.proxy, existing?.proxy, clearPassword, allowPrivate);
    const mergedRaw: Record<string, unknown> = {
      ...(existing ?? {}),
      ...b,
      id: rawId,
      fingerprintSeed: resolvedFingerprintSeed,
    };
    if (nextProxy !== undefined) {
      mergedRaw.proxy = nextProxy;
    } else {
      delete mergedRaw.proxy;
    }
    if (customNoResolved !== undefined) {
      mergedRaw.customNo = customNoResolved;
    } else {
      delete mergedRaw.customNo;
    }
    if (groupResolved !== undefined) {
      mergedRaw.group = groupResolved;
    } else {
      delete mergedRaw.group;
    }
    const parsed = parseProfilePayload(mergedRaw, {
      allowPrivateProxyForTesting: allowPrivate,
    });
    if (b.proxy === null) {
      delete parsed.proxy;
    }
    return parsed;
  }

  const polObj = asObj(b.policy);
  const nextProxy = parseOptionalProxy(b.proxy, existing?.proxy, clearPassword, allowPrivate);
  const osRaw = typeof b.os === "string" ? b.os.toLowerCase() : existing?.fingerprint.os ?? "windows";
  const os: OsType = osRaw === "macos" || osRaw === "linux" ? osRaw : "windows";
  const cpuArch: CpuArch | undefined = os === "macos" ? "arm64" : "x64";
  const rawCountry = typeof b.countryCode === "string" ? b.countryCode.trim() : "";
  const hasExplicitCountry = rawCountry.length > 0;
  const hostTimezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  })();
  const defaultCountry =
    existing === undefined && nextProxy === undefined
      ? (detectCountryCodeForTimezone(hostTimezone) ?? "US")
      : "US";
  const countryCode = hasExplicitCountry ? rawCountry : defaultCountry;
  const noiseRaw =
    typeof b.noiseStrategy === "string" ? b.noiseStrategy : existing?.fingerprint.noiseStrategy;
  const noiseStrategy: NoiseStrategy =
    noiseRaw === "noise-pro" || noiseRaw === "noise-brave" ? noiseRaw : "zero-pixel-noise";

  const id =
    existing?.id ??
    (typeof b.id === "string" && b.id.trim().length > 0
      ? b.id.trim()
      : generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand)));
  const name =
    typeof b.name === "string" && b.name.trim().length > 0 ? b.name.trim() : existing?.name ?? id;
  const fingerprintSeed =
    existing?.fingerprintSeed ??
    (b.fingerprintSeed !== undefined
      ? Math.trunc(coerceFiniteNumber(b.fingerprintSeed, "fingerprintSeed", 1, 4294967295))
      : generateUniqueFingerprintSeed(store.getAllFingerprintSeeds()));
  const seed =
    existing?.seed ??
    (typeof b.seed === "string" && b.seed.trim().length > 0
      ? b.seed.trim()
      : String(fingerprintSeed));

  const preset = createNyxiumProfilePreset({
    id,
    name,
    os,
    countryCode,
    cpuArch,
    noiseStrategy,
    seed,
    fingerprintSeed,
    ...(customNoResolved !== undefined ? { customNo: customNoResolved } : {}),
    ...(groupResolved !== undefined ? { group: groupResolved } : {}),
  });

  const webrtcRaw =
    typeof b.webrtcPolicy === "string"
      ? b.webrtcPolicy
      : existing?.proxy === undefined && nextProxy !== undefined
        ? "disable_non_proxied_udp"
        : existing?.fingerprint.webrtcPolicy ??
          (nextProxy === undefined ? "default_public_interface_only" : "disable_non_proxied_udp");
  const webrtcPolicy: WebRtcPolicy =
    webrtcRaw === "default_public_interface_only"
      ? "default_public_interface_only"
      : "disable_non_proxied_udp";
  const notesResolved = b.notes !== undefined ? b.notes : existing?.notes;
  const bookmarksResolved = b.bookmarks !== undefined ? b.bookmarks : existing?.bookmarks;
  const pickAccount = (key: "browserRuntime" | "folderId" | "totpSecret" | "username" | "password" | "email" | "emailPassword" | "platform" | "accId") =>
    b[key] !== undefined ? b[key] : existing?.[key];

  return parseProfilePayload(
    {
      ...preset,
      tags: b.tags === undefined ? existing?.tags : b.tags,
      ...(existing ? { createdAt: existing.createdAt } : {}),
      ...(notesResolved !== undefined ? { notes: notesResolved } : {}),
      ...(bookmarksResolved !== undefined ? { bookmarks: bookmarksResolved } : {}),
      ...(pickAccount("browserRuntime") !== undefined ? { browserRuntime: pickAccount("browserRuntime") } : {}),
      ...(pickAccount("folderId") !== undefined ? { folderId: pickAccount("folderId") } : {}),
      ...(pickAccount("totpSecret") !== undefined ? { totpSecret: pickAccount("totpSecret") } : {}),
      ...(pickAccount("username") !== undefined ? { username: pickAccount("username") } : {}),
      ...(pickAccount("password") !== undefined ? { password: pickAccount("password") } : {}),
      ...(pickAccount("email") !== undefined ? { email: pickAccount("email") } : {}),
      ...(pickAccount("emailPassword") !== undefined ? { emailPassword: pickAccount("emailPassword") } : {}),
      ...(pickAccount("platform") !== undefined ? { platform: pickAccount("platform") } : {}),
      ...(pickAccount("accId") !== undefined ? { accId: pickAccount("accId") } : {}),
      ...(nextProxy !== undefined ? { proxy: nextProxy } : {}),
      fingerprint: {
        ...(existing && existing.fingerprint.os === os
          ? hasExplicitCountry
            ? {
                ...existing.fingerprint,
                locale: preset.fingerprint.locale,
                languages: preset.fingerprint.languages,
                timezoneId: preset.fingerprint.timezoneId,
              }
            : existing.fingerprint
          : preset.fingerprint),
        noiseStrategy,
        webrtcPolicy,
      },
      policy: {
        ...preset.policy,
        ...(existing ? existing.policy : {}),
        ...polObj,
      },
    },
    { allowPrivateProxyForTesting: allowPrivate }
  );
}
