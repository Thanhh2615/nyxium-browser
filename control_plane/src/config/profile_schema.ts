import { fnv1a32NonZero } from "../fingerprint/real_variation";
import { isForbiddenIp, isLocalhostName } from "../network/ssrf_policy";
import type { CpuArch, OsType, ScreenSpec, TextVariationBucket } from "./fingerprint_types";
import { assertSafeProfileId, validateCustomNo } from "./profile_id";

export type { CpuArch, OsType, ScreenSpec, TextVariationBucket } from "./fingerprint_types";
export type NoiseStrategy = "zero-pixel-noise" | "noise-pro" | "noise-brave";
export type ProxyProtocol = "http" | "https" | "socks5";
export type WebRtcPolicy = "default_public_interface_only" | "disable_non_proxied_udp";
export type PopupMode = "native" | "block" | "allow";
export type ClipboardMode = "native" | "block" | "isolate";
export type AdBlockLevel = "standard" | "strict";
export type DohMode = "off" | "cloudflare" | "google" | "quad9" | "custom";
export type BrowserRuntimeId = "nyxium" | "chromium-159" | "firefox-159" | "cloakbrowser";
export const BROWSER_RUNTIME_IDS: readonly BrowserRuntimeId[] = [
  "nyxium",
  "chromium-159",
  "firefox-159",
  "cloakbrowser",
];

export interface UpstreamProxy {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string | undefined;
  password?: string | undefined;
  rotationUrl?: string | undefined;
}

export interface FingerprintConfig {
  os: OsType;
  cpuArch: CpuArch;
  cpuCores: number;
  deviceMemoryGb: number;
  gpuAnchor: string;
  webglVendor: string;
  webglRenderer: string;
  userAgent: string;
  platform: string;
  noiseStrategy: NoiseStrategy;
  locale: string;
  languages: string[];
  timezoneId: string;
  screen: ScreenSpec;
  textVariation?: TextVariationBucket | undefined;
  tlsProfile?: string | undefined;
  fontPack?: string | undefined;
  webrtcPolicy: WebRtcPolicy;
  webrtcPublicIp?: string | undefined;
}

export interface ProfileBookmark {
  title: string;
  url: string;
}

export interface ProfilePolicyConfig {
  hideInspector: boolean;
  disableAiMode: boolean;
  disableMachineId: boolean;
  popupMode: PopupMode;
  clipboardMode: ClipboardMode;
  maxCookieAgeDays?: number | undefined;
  adBlockEnabled: boolean;
  adBlockLevel: AdBlockLevel;
  adBlockCustomDomains?: string[] | undefined;
  dohMode: DohMode;
  dohCustomUrl?: string | undefined;
  tlsFragmentEnabled: boolean;
  tlsFragmentSize: number;
  stripTrackingParams: boolean;
  cnameUncloakEnabled: boolean;
  blockCookieBanners: boolean;
  httpsOnlyMode: boolean;
}

export interface NyxiumProfile {
  id: string;
  name: string;
  engineVersion: string;
  createdAt: string;
  updatedAt: string;
  seed: string;
  fingerprintSeed: number;
  customNo?: string | undefined;
  group?: string | undefined;
  folderId?: string | undefined;
  tags?: string[] | undefined;
  notes?: string | undefined;
  bookmarks?: ProfileBookmark[] | undefined;
  browserRuntime?: BrowserRuntimeId | undefined;
  totpSecret?: string | undefined;
  username?: string | undefined;
  password?: string | undefined;
  email?: string | undefined;
  emailPassword?: string | undefined;
  platform?: string | undefined;
  accId?: string | undefined;
  revision?: number | undefined;
  proxy?: UpstreamProxy | undefined;
  fingerprint: FingerprintConfig;
  policy: ProfilePolicyConfig;
}

export const NYXIUM_ENGINE_VERSION = "154.0.8037.57-nyx.1";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function coerceFiniteNumber(
  value: unknown,
  field: string,
  min: number,
  max: number
): number {
  let num: number;
  if (typeof value === "number") {
    num = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      throw new Error(`Invalid numeric value for ${field}: empty string`);
    }
    num = Number(trimmed);
  } else {
    throw new Error(`Expected numeric value for ${field}`);
  }
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new Error(`Numeric field ${field}=${num} out of bounds [${min}, ${max}]`);
  }
  return num;
}

function parseStrictBoolean(value: unknown, field: string, defaultVal: boolean): boolean {
  if (value === undefined) return defaultVal;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === "string") {
    const low = value.trim().toLowerCase();
    if (low === "true" || low === "1" || low === "yes") return true;
    if (low === "false" || low === "0" || low === "no") return false;
  }
  throw new Error(`Invalid boolean value for ${field}: ${String(value)}`);
}

function asNonEmptyString(v: unknown, field: string): string {
  if (typeof v !== "string" || v.trim().length === 0) {
    throw new Error(`Missing or invalid string field: ${field}`);
  }
  return v.trim();
}

function parseOs(v: unknown): OsType {
  const s = asNonEmptyString(v, "fingerprint.os").toLowerCase();
  if (s === "windows" || s === "macos" || s === "linux") return s;
  throw new Error(`Unsupported os: ${s}`);
}

function parseCpuArch(v: unknown): CpuArch {
  if (v === undefined) return "x64";
  const s = asNonEmptyString(v, "fingerprint.cpuArch").toLowerCase();
  if (s === "x64" || s === "arm64") return s;
  throw new Error(`Unsupported cpuArch: ${s}`);
}

export function parseNoiseStrategy(v: unknown): NoiseStrategy {
  if (v === undefined) return "zero-pixel-noise";
  const s = asNonEmptyString(v, "fingerprint.noiseStrategy").toLowerCase();
  if (s === "zero-pixel-noise" || s === "noise-pro" || s === "noise-brave") return s;
  throw new Error(`Unsupported noiseStrategy: ${s}`);
}

function parseProxy(raw: unknown, allowPrivateProxy = false): UpstreamProxy | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error("proxy must be an object");
  const protocolRaw = asNonEmptyString(raw.protocol, "proxy.protocol").toLowerCase();
  if (protocolRaw !== "http" && protocolRaw !== "https" && protocolRaw !== "socks5") {
    throw new Error(`Unsupported proxy protocol: ${protocolRaw}`);
  }
  const host = asNonEmptyString(raw.host, "proxy.host");
  if (/[\s\/\\@#?\x00-\x1f\x7f]/.test(host)) {
    throw new Error(`Invalid proxy.host: ${host}`);
  }
  if (!allowPrivateProxy) {
    const bareHost = host.replace(/^\[|\]$/g, "");
    if (isLocalhostName(bareHost) || isForbiddenIp(bareHost)) {
      throw new Error(`Blocked unsafe proxy.host by SSRF guard: ${host}`);
    }
  }
  const port = Math.trunc(coerceFiniteNumber(raw.port, "proxy.port", 1, 65535));
  let rotationUrl: string | undefined;
  if (typeof raw.rotationUrl === "string" && raw.rotationUrl.trim().length > 0) {
    const trimmedRot = raw.rotationUrl.trim();
    if (/[\x00-\x1f\x7f\\]/.test(trimmedRot)) {
      throw new Error("Invalid control or backslash character in proxy.rotationUrl");
    }
    let parsedRot: URL;
    try {
      parsedRot = new URL(trimmedRot);
    } catch {
      throw new Error(`Invalid proxy.rotationUrl: ${trimmedRot}`);
    }
    const rotProto = parsedRot.protocol.toLowerCase();
    if (rotProto !== "http:" && rotProto !== "https:") {
      throw new Error(`Unsupported proxy.rotationUrl scheme: ${rotProto}`);
    }
    if (!allowPrivateProxy) {
      const rotHost = parsedRot.hostname.replace(/^\[|\]$/g, "");
      if (isLocalhostName(rotHost) || isForbiddenIp(rotHost)) {
        throw new Error(`Blocked unsafe proxy.rotationUrl by SSRF guard: ${rotHost}`);
      }
    }
    rotationUrl = trimmedRot;
  }
  return {
    protocol: protocolRaw,
    host,
    port,
    ...(typeof raw.username === "string" && raw.username.length > 0 ? { username: raw.username } : {}),
    ...(typeof raw.password === "string" && raw.password.length > 0 ? { password: raw.password } : {}),
    ...(rotationUrl !== undefined ? { rotationUrl } : {}),
  };
}

const VALID_CUSTOM_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function parseCustomAdBlockDomains(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  const items: string[] =
    typeof raw === "string"
      ? raw.split(/[\r\n,;]+/)
      : Array.isArray(raw)
        ? raw.filter((v): v is string => typeof v === "string")
        : (() => {
            throw new Error("policy.adBlockCustomDomains must be an array of hostnames or delimited string");
          })();

  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    let clean = item.trim().toLowerCase();
    if (!clean) continue;
    if (clean.startsWith("||")) clean = clean.slice(2);
    if (clean.startsWith("*.")) clean = clean.slice(2);
    if (clean.startsWith(".")) clean = clean.slice(1);
    if (clean.endsWith("^")) clean = clean.slice(0, -1);
    const slashIdx = clean.indexOf("/");
    if (slashIdx !== -1) clean = clean.slice(0, slashIdx);
    clean = clean.replace(/\.+$/, "");
    if (!VALID_CUSTOM_DOMAIN_RE.test(clean) || clean.length > 253) {
      throw new Error(`Invalid custom ad-block domain: ${item}`);
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length > 200) {
      throw new Error("policy.adBlockCustomDomains exceeds maximum of 200 domains");
    }
  }
  return out.length > 0 ? out : undefined;
}

function parseDohMode(raw: unknown): DohMode {
  if (raw === undefined || raw === null) return "off";
  if (typeof raw === "string" && raw.trim().length === 0) return "off";
  const s = asNonEmptyString(raw, "policy.dohMode").toLowerCase();
  if (s === "off" || s === "cloudflare" || s === "google" || s === "quad9" || s === "custom") {
    return s;
  }
  throw new Error(`Unsupported policy.dohMode: ${s}`);
}

function parseDohCustomUrl(raw: unknown, allowPrivate: boolean): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error("policy.dohCustomUrl must be a string");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) {
    throw new Error("Invalid control or backslash character in policy.dohCustomUrl");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid policy.dohCustomUrl: ${trimmed}`);
  }
  if (parsed.protocol.toLowerCase() !== "https:") {
    throw new Error(`policy.dohCustomUrl must use https://: ${parsed.protocol}`);
  }
  if (parsed.username.length > 0 || parsed.password.length > 0 || /:\/\/[^/]*@/.test(trimmed)) {
    throw new Error("policy.dohCustomUrl must not contain embedded credentials");
  }
  if (!allowPrivate) {
    const bareHost = parsed.hostname.replace(/^\[|\]$/g, "");
    if (isLocalhostName(bareHost) || isForbiddenIp(bareHost)) {
      throw new Error(`Blocked unsafe policy.dohCustomUrl by SSRF guard: ${bareHost}`);
    }
  }
  return trimmed;
}

export function parseGroupName(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error("group must be a string");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (/[\x00-\x1f\x7f]/.test(trimmed) || trimmed.length > 64) {
    throw new Error("Invalid group name: exceeds 64 chars or contains control characters");
  }
  return trimmed;
}

function parseProfileTags(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length > 20) throw new Error("Thẻ phải là danh sách tối đa 20 mục");
  const tags = raw.map((value: unknown) => {
    if (typeof value !== "string" || /[\x00-\x1f\x7f-\x9f]/.test(value)) throw new Error("Thẻ chứa ký tự không hợp lệ");
    const tag = value.trim().normalize("NFC");
    if (!tag || tag.length > 32) throw new Error("Mỗi thẻ phải có từ 1 đến 32 ký tự");
    return tag;
  });
  return [...new Set(tags)];
}

function parseNotes(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new Error("notes must be a string");
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw)) {
    throw new Error("notes contains invalid control characters");
  }
  if (raw.length > 2000) {
    throw new Error("notes exceeds maximum length of 2000 characters");
  }
  return raw.trim().length > 0 ? raw : undefined;
}

function parseBrowserRuntime(raw: unknown): BrowserRuntimeId | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error("browserRuntime must be a string");
  const value = raw.trim().toLowerCase();
  if (!value) return undefined;
  if (value === "nyxium" || value === "nyxium-154" || value === "chromium-154" || value === "154") {
    return "nyxium";
  }
  if (value === "chromium-159" || value === "chromium159" || value === "159") {
    return "chromium-159";
  }
  if (value === "firefox-159" || value === "firefox" || value === "camoufox") {
    return "firefox-159";
  }
  if (value === "cloakbrowser" || value === "cloak") {
    return "cloakbrowser";
  }
  throw new Error(`Unsupported browserRuntime: ${raw}`);
}

function parseFolderId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error("folderId must be a string");
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(trimmed)) {
    throw new Error("folderId must be 1..64 alphanumeric, underscore or dash characters");
  }
  return trimmed;
}

function parseTotpSecret(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error("totpSecret must be a string");
  const normalized = raw.replace(/[\s-]+/g, "").toUpperCase();
  if (!normalized) return undefined;
  if (!/^[A-Z2-7]{8,128}$/.test(normalized)) {
    throw new Error("totpSecret must be a Base32 string (8..128 chars, A-Z and 2-7)");
  }
  return normalized;
}

function parseAccountText(raw: unknown, field: string, maxLen: number): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error(`${field} must be a string`);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw)) {
    throw new Error(`${field} contains invalid control characters`);
  }
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) throw new Error(`${field} exceeds maximum length of ${maxLen}`);
  return trimmed;
}

function parseRevision(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const num = Math.trunc(coerceFiniteNumber(raw, "revision", 1, 1_000_000_000));
  return num;
}

function parseBookmarks(raw: unknown): ProfileBookmark[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error("bookmarks must be an array");
  }
  if (raw.length > 100) {
    throw new Error("bookmarks exceeds maximum of 100 entries");
  }
  const out: ProfileBookmark[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      throw new Error("Each bookmark must be an object with title and url");
    }
    const title = asNonEmptyString(item.title, "bookmark.title");
    if (/[\x00-\x1f\x7f]/.test(title) || title.length > 200) {
      throw new Error("Invalid bookmark.title");
    }
    const rawUrl = asNonEmptyString(item.url, "bookmark.url");
    if (/[\x00-\x1f\x7f\\]/.test(rawUrl) || rawUrl.length > 2048) {
      throw new Error("Invalid bookmark.url");
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error(`Invalid bookmark.url: ${rawUrl}`);
    }
    const proto = parsed.protocol.toLowerCase();
    if (proto !== "http:" && proto !== "https:") {
      throw new Error(`Bookmark URL must use http:// or https://: ${proto}`);
    }
    out.push({ title, url: rawUrl });
  }
  return out.length > 0 ? out : undefined;
}

export function parseProxyString(
  raw: string,
  opts: { allowPrivateProxyForTesting?: boolean | undefined } = {}
): UpstreamProxy {
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n\t\0\s]/.test(trimmed)) {
    throw new Error("Proxy string must be a single non-empty line without whitespace");
  }

  let protocol: ProxyProtocol = "http";
  let host = "";
  let portStr = "";
  let username: string | undefined;
  let password: string | undefined;

  if (trimmed.includes("://")) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      throw new Error(`Malformed proxy URL: ${trimmed}`);
    }
    const protoRaw = parsedUrl.protocol.replace(":", "").toLowerCase();
    if (protoRaw !== "http" && protoRaw !== "https" && protoRaw !== "socks5") {
      throw new Error(`Unsupported proxy protocol: ${protoRaw}`);
    }
    protocol = protoRaw;
    host = parsedUrl.hostname.replace(/^\[|\]$/g, "");
    portStr = parsedUrl.port;
    if (parsedUrl.username.length > 0) username = decodeURIComponent(parsedUrl.username);
    if (parsedUrl.password.length > 0) password = decodeURIComponent(parsedUrl.password);
  } else if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx <= 1) throw new Error(`Invalid bracketed IPv6 proxy: ${trimmed}`);
    host = trimmed.slice(1, closeIdx);
    const rest = trimmed.slice(closeIdx + 1);
    if (!rest.startsWith(":")) throw new Error(`Missing :port on IPv6 proxy: ${trimmed}`);
    const parts = rest.slice(1).split(":");
    portStr = parts[0] ?? "";
    if (parts.length >= 2 && (parts[1] ?? "").length > 0) username = parts[1];
    if (parts.length >= 3) password = parts.slice(2).join(":");
  } else {
    const parts = trimmed.split(":");
    if (parts.length === 2) {
      host = parts[0] ?? "";
      portStr = parts[1] ?? "";
    } else if (parts.length >= 4) {
      host = parts[0] ?? "";
      portStr = parts[1] ?? "";
      username = parts[2] || undefined;
      const passJoined = parts.slice(3).join(":");
      password = passJoined.length > 0 ? passJoined : undefined;
    } else {
      throw new Error(
        `Unsupported proxy string format "${trimmed}". Expected protocol://[user:pass@]host:port or host:port[:user:pass]`
      );
    }
  }

  if (!/^\d+$/.test(portStr)) {
    throw new Error(`Missing or non-numeric proxy port in "${trimmed}"`);
  }
  const validated = parseProxy(
    {
      protocol,
      host,
      port: Number(portStr),
      ...(username !== undefined ? { username } : {}),
      ...(password !== undefined ? { password } : {}),
    },
    Boolean(opts.allowPrivateProxyForTesting)
  );
  if (!validated) {
    throw new Error("Failed to normalize proxy string");
  }
  return validated;
}

function parseTextVariation(raw: unknown): TextVariationBucket | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error("fingerprint.textVariation must be an object");
  const bucket: TextVariationBucket = {
    id: asNonEmptyString(raw.id, "textVariation.id"),
    weight: coerceFiniteNumber(raw.weight ?? 10, "textVariation.weight", 0, 1000),
    fontHinting: asNonEmptyString(raw.fontHinting, "textVariation.fontHinting"),
    subpixelRendering: asNonEmptyString(raw.subpixelRendering, "textVariation.subpixelRendering"),
  };
  if (raw.clearTypeGamma !== undefined) {
    bucket.clearTypeGamma = coerceFiniteNumber(raw.clearTypeGamma, "clearTypeGamma", 1.0, 2.6);
  }
  if (raw.clearTypeContrast !== undefined) {
    bucket.clearTypeContrast = coerceFiniteNumber(
      raw.clearTypeContrast,
      "clearTypeContrast",
      0.0,
      1.0
    );
  }
  return bucket;
}

export interface ParseProfileOptions {
  allowPrivateProxyForTesting?: boolean | undefined;
}

export function parseProfilePayload(
  raw: unknown,
  opts: ParseProfileOptions = {}
): NyxiumProfile {
  if (!isRecord(raw)) {
    throw new Error("Profile payload must be a JSON object");
  }
  const id = assertSafeProfileId(raw.id);
  const name = asNonEmptyString(raw.name, "name");
  const nowIso = new Date().toISOString();
  const fpRaw = raw.fingerprint;
  if (!isRecord(fpRaw)) {
    throw new Error("Missing fingerprint configuration object");
  }
  const screenRaw = isRecord(fpRaw.screen) ? fpRaw.screen : {};
  const languagesRaw = Array.isArray(fpRaw.languages)
    ? fpRaw.languages.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const locale = asNonEmptyString(fpRaw.locale ?? "en-US", "fingerprint.locale");
  const policyRaw = isRecord(raw.policy) ? raw.policy : {};
  const popupRaw = typeof policyRaw.popupMode === "string" ? policyRaw.popupMode : "native";
  const clipRaw = typeof policyRaw.clipboardMode === "string" ? policyRaw.clipboardMode : "native";
  const popupMode: PopupMode = popupRaw === "block" || popupRaw === "allow" ? popupRaw : "native";
  const clipboardMode: ClipboardMode = clipRaw === "block" || clipRaw === "isolate" ? clipRaw : "native";
  const adLevelRaw =
    typeof policyRaw.adBlockLevel === "string" ? policyRaw.adBlockLevel.trim().toLowerCase() : "standard";
  const adBlockLevel: AdBlockLevel = adLevelRaw === "strict" ? "strict" : "standard";
  const adBlockCustomDomains = parseCustomAdBlockDomains(policyRaw.adBlockCustomDomains);
  const dohMode = parseDohMode(policyRaw.dohMode);
  const dohCustomUrl = parseDohCustomUrl(
    policyRaw.dohCustomUrl,
    Boolean(opts.allowPrivateProxyForTesting)
  );
  if (dohMode === "custom" && dohCustomUrl === undefined) {
    throw new Error("policy.dohCustomUrl is required when policy.dohMode is custom");
  }
  const tlsFragmentEnabled = parseStrictBoolean(
    policyRaw.tlsFragmentEnabled,
    "policy.tlsFragmentEnabled",
    false
  );
  const tlsFragmentSize = Math.trunc(
    coerceFiniteNumber(policyRaw.tlsFragmentSize ?? 2, "policy.tlsFragmentSize", 1, 64)
  );

  const parsedFingerprintSeed =
    raw.fingerprintSeed !== undefined && raw.fingerprintSeed !== null
      ? Math.trunc(coerceFiniteNumber(raw.fingerprintSeed, "fingerprintSeed", 1, 4294967295))
      : undefined;
  const seed =
    typeof raw.seed === "string" && raw.seed.trim().length > 0
      ? raw.seed.trim()
      : parsedFingerprintSeed !== undefined
        ? String(parsedFingerprintSeed)
        : id;
  const fingerprintSeed = parsedFingerprintSeed ?? fnv1a32NonZero(seed);
  const customNo = validateCustomNo(raw.customNo);
  const group = parseGroupName(raw.group);
  const tags = parseProfileTags(raw.tags);
  const notes = parseNotes(raw.notes);
  const bookmarks = parseBookmarks(raw.bookmarks);
  const folderId = parseFolderId(raw.folderId);
  const browserRuntime = parseBrowserRuntime(raw.browserRuntime);
  const totpSecret = parseTotpSecret(raw.totpSecret);
  const username = parseAccountText(raw.username, "username", 512);
  const password = parseAccountText(raw.password, "password", 512);
  const email = parseAccountText(raw.email, "email", 512);
  const emailPassword = parseAccountText(raw.emailPassword, "emailPassword", 512);
  const platform = parseAccountText(raw.platform, "platform", 128);
  const accId = parseAccountText(raw.accId, "accId", 64);
  const revision = parseRevision(raw.revision);

  const webrtcRaw =
    typeof fpRaw.webrtcPolicy === "string" ? fpRaw.webrtcPolicy : "disable_non_proxied_udp";
  const webrtcPolicy: WebRtcPolicy =
    webrtcRaw === "default_public_interface_only" || webrtcRaw === "disable_non_proxied_udp"
      ? webrtcRaw
      : "disable_non_proxied_udp";

  const proxy = parseProxy(raw.proxy, Boolean(opts.allowPrivateProxyForTesting));
  const textVariation = parseTextVariation(fpRaw.textVariation);

  return {
    id,
    name,
    engineVersion:
      typeof raw.engineVersion === "string" && raw.engineVersion.trim().length > 0
        ? raw.engineVersion.trim()
        : NYXIUM_ENGINE_VERSION,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : nowIso,
    seed,
    fingerprintSeed,
    ...(customNo !== undefined ? { customNo } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(folderId !== undefined ? { folderId } : {}),
    ...(tags !== undefined ? { tags } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(bookmarks !== undefined ? { bookmarks } : {}),
    ...(browserRuntime !== undefined ? { browserRuntime } : {}),
    ...(totpSecret !== undefined ? { totpSecret } : {}),
    ...(username !== undefined ? { username } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(email !== undefined ? { email } : {}),
    ...(emailPassword !== undefined ? { emailPassword } : {}),
    ...(platform !== undefined ? { platform } : {}),
    ...(accId !== undefined ? { accId } : {}),
    ...(revision !== undefined ? { revision } : {}),
    ...(proxy !== undefined ? { proxy } : {}),
    fingerprint: {
      os: parseOs(fpRaw.os),
      cpuArch: parseCpuArch(fpRaw.cpuArch),
      cpuCores: Math.trunc(coerceFiniteNumber(fpRaw.cpuCores ?? 8, "fingerprint.cpuCores", 1, 128)),
      deviceMemoryGb: Math.trunc(
        coerceFiniteNumber(fpRaw.deviceMemoryGb ?? 8, "fingerprint.deviceMemoryGb", 1, 256)
      ),
      gpuAnchor: asNonEmptyString(fpRaw.gpuAnchor, "fingerprint.gpuAnchor"),
      webglVendor: asNonEmptyString(fpRaw.webglVendor, "fingerprint.webglVendor"),
      webglRenderer: asNonEmptyString(fpRaw.webglRenderer, "fingerprint.webglRenderer"),
      userAgent: asNonEmptyString(fpRaw.userAgent, "fingerprint.userAgent"),
      platform: asNonEmptyString(fpRaw.platform, "fingerprint.platform"),
      noiseStrategy: parseNoiseStrategy(fpRaw.noiseStrategy),
      locale,
      languages: languagesRaw.length > 0 ? languagesRaw : [locale, "en"],
      timezoneId: asNonEmptyString(fpRaw.timezoneId ?? "America/New_York", "fingerprint.timezoneId"),
      screen: {
        width: Math.trunc(coerceFiniteNumber(screenRaw.width ?? 1920, "screen.width", 320, 7680)),
        height: Math.trunc(coerceFiniteNumber(screenRaw.height ?? 1080, "screen.height", 240, 4320)),
        colorDepth: Math.trunc(coerceFiniteNumber(screenRaw.colorDepth ?? 24, "screen.colorDepth", 8, 48)),
        deviceScaleFactor: coerceFiniteNumber(
          screenRaw.deviceScaleFactor ?? 1,
          "screen.deviceScaleFactor",
          1,
          5
        ),
      },
      ...(textVariation !== undefined ? { textVariation } : {}),
      ...(typeof fpRaw.tlsProfile === "string" && fpRaw.tlsProfile.trim().length > 0
        ? { tlsProfile: fpRaw.tlsProfile.trim() }
        : {}),
      ...(typeof fpRaw.fontPack === "string" && fpRaw.fontPack.trim().length > 0
        ? { fontPack: fpRaw.fontPack.trim() }
        : {}),
      webrtcPolicy,
      ...(typeof fpRaw.webrtcPublicIp === "string" && fpRaw.webrtcPublicIp.trim().length > 0
        ? { webrtcPublicIp: fpRaw.webrtcPublicIp.trim() }
        : {}),
    },
    policy: {
      hideInspector: parseStrictBoolean(policyRaw.hideInspector, "policy.hideInspector", true),
      disableAiMode: parseStrictBoolean(policyRaw.disableAiMode, "policy.disableAiMode", true),
      disableMachineId: parseStrictBoolean(policyRaw.disableMachineId, "policy.disableMachineId", true),
      popupMode,
      clipboardMode,
      ...(policyRaw.maxCookieAgeDays !== undefined
        ? {
            maxCookieAgeDays: Math.trunc(
              coerceFiniteNumber(policyRaw.maxCookieAgeDays, "policy.maxCookieAgeDays", 1, 400)
            ),
          }
        : {}),
      adBlockEnabled: parseStrictBoolean(policyRaw.adBlockEnabled, "policy.adBlockEnabled", false),
      adBlockLevel,
      ...(adBlockCustomDomains !== undefined ? { adBlockCustomDomains } : {}),
      dohMode,
      ...(dohCustomUrl !== undefined ? { dohCustomUrl } : {}),
      tlsFragmentEnabled,
      tlsFragmentSize,
      stripTrackingParams: parseStrictBoolean(
        policyRaw.stripTrackingParams,
        "policy.stripTrackingParams",
        true
      ),
      cnameUncloakEnabled: parseStrictBoolean(
        policyRaw.cnameUncloakEnabled,
        "policy.cnameUncloakEnabled",
        true
      ),
      blockCookieBanners: parseStrictBoolean(
        policyRaw.blockCookieBanners,
        "policy.blockCookieBanners",
        true
      ),
      httpsOnlyMode: parseStrictBoolean(
        policyRaw.httpsOnlyMode,
        "policy.httpsOnlyMode",
        false
      ),
    },
  };
}
