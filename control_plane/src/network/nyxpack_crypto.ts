import crypto from "node:crypto";

import { assertSafeProfileId } from "../config/profile_id";
import {
  coerceFiniteNumber,
  parseProfilePayload,
  type NyxiumProfile,
  type ProfileBookmark,
} from "../config/profile_schema";
import { createNyxiumProfilePreset } from "../fingerprint/presets";
import { normalizeCookieRecord, type CookieRecord } from "../runtime/cookie_transfer";
import { MAX_USERSCRIPT_CODE_BYTES } from "../runtime/template_and_script_store";

export const NYXPACK_PBKDF2_ITERATIONS = 210_000;
const KEY_LEN_BYTES = 32;
const IV_LEN_BYTES = 12;
const SALT_LEN_BYTES = 16;
const TAG_LEN_BYTES = 16;

export interface NyxPackEnvelope {
  v: 1;
  alg: "AES-256-GCM";
  kdf: "raw" | "pbkdf2-sha256";
  iter?: number | undefined;
  salt?: string | undefined;
  iv: string;
  tag: string;
  ct: string;
}

export interface NyxPackUserScriptItem {
  id: string;
  name: string;
  matchPattern: string;
  code: string;
  enabled: boolean;
  runAt: "document_start" | "document_idle";
}

export interface NyxPackZapperRuleItem {
  id: string;
  hostPattern: string;
  cssSelector: string;
}

export interface NyxPackPayload {
  version: 1;
  exportedAt: string;
  profile: NyxiumProfile;
  proxyPassword?: string | undefined;
  cookies?: CookieRecord[] | undefined;
  bookmarks?: ProfileBookmark[] | undefined;
  userScripts?: NyxPackUserScriptItem[] | undefined;
  zapperRules?: NyxPackZapperRuleItem[] | undefined;
}

const LOCALE_TO_COUNTRY: Record<string, string> = {
  "vi-vn": "VN",
  "ja-jp": "JP",
  "en-gb": "GB",
  "en-sg": "SG",
  "ko-kr": "KR",
  "de-de": "DE",
  "fr-fr": "FR",
  "en-au": "AU",
  "en-ca": "CA",
};

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validates and normalizes an untrusted bookmark entry inside a .nyxpack payload.
 */
export function normalizeBookmark(raw: unknown): ProfileBookmark {
  if (!isPlainRecord(raw)) {
    throw new Error("Invalid .nyxpack bookmark: expected object");
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length === 0 || title.length > 200 || /[\x00-\x1f\x7f]/.test(title)) {
    throw new Error("Invalid .nyxpack bookmark.title");
  }
  const rawUrl = typeof raw.url === "string" ? raw.url.trim() : "";
  if (rawUrl.length === 0 || rawUrl.length > 2048 || /[\x00-\x1f\x7f\\]/.test(rawUrl)) {
    throw new Error("Invalid .nyxpack bookmark.url");
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid .nyxpack bookmark.url: ${rawUrl}`);
  }
  const proto = parsedUrl.protocol.toLowerCase();
  if (proto !== "http:" && proto !== "https:") {
    throw new Error(`Bookmark URL must use http:// or https://: ${proto}`);
  }
  return { title, url: rawUrl };
}

/**
 * Validates and normalizes an untrusted UserScript entry inside a .nyxpack payload.
 */
export function normalizeUserScriptItem(raw: unknown): NyxPackUserScriptItem {
  if (!isPlainRecord(raw)) {
    throw new Error("Invalid .nyxpack userScript: expected object");
  }
  const id = assertSafeProfileId(raw.id);
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length === 0 || name.length > 128 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error("Invalid .nyxpack userScript.name");
  }
  const matchPattern = typeof raw.matchPattern === "string" ? raw.matchPattern.trim() : "";
  if (
    matchPattern.length === 0 ||
    matchPattern.length > 512 ||
    /[\x00-\x1f\x7f\s]/.test(matchPattern)
  ) {
    throw new Error("Invalid .nyxpack userScript.matchPattern");
  }
  const rawCode =
    raw.code !== undefined ? raw.code : raw.source;
  if (typeof rawCode !== "string" || rawCode.trim().length === 0) {
    throw new Error("Invalid .nyxpack userScript.code");
  }
  if (Buffer.byteLength(rawCode, "utf8") > MAX_USERSCRIPT_CODE_BYTES) {
    throw new Error(`Invalid .nyxpack userScript.code exceeds ${MAX_USERSCRIPT_CODE_BYTES} bytes`);
  }
  if (typeof raw.enabled !== "boolean") {
    throw new Error("Invalid .nyxpack userScript.enabled: expected boolean");
  }
  let runAt: "document_start" | "document_idle";
  if (raw.runAt === "document_start") {
    runAt = "document_start";
  } else if (raw.runAt === "document_idle" || raw.runAt === "document_end") {
    runAt = "document_idle";
  } else {
    throw new Error(`Invalid .nyxpack userScript.runAt: ${String(raw.runAt)}`);
  }
  return {
    id,
    name,
    matchPattern,
    code: rawCode,
    enabled: raw.enabled,
    runAt,
  };
}

/**
 * Validates and normalizes an untrusted Element Zapper rule inside a .nyxpack payload.
 */
export function normalizeZapperRuleItem(raw: unknown): NyxPackZapperRuleItem {
  if (!isPlainRecord(raw)) {
    throw new Error("Invalid .nyxpack zapperRule: expected object");
  }
  const id = assertSafeProfileId(raw.id);
  const hostPattern = typeof raw.hostPattern === "string" ? raw.hostPattern.trim().toLowerCase() : "";
  if (
    hostPattern.length === 0 ||
    hostPattern.length > 253 ||
    /[\s\x00-\x1f\x7f\/\\<>{};"'`]/.test(hostPattern)
  ) {
    throw new Error("Invalid .nyxpack zapperRule.hostPattern");
  }
  const rawSelector = raw.cssSelector !== undefined ? raw.cssSelector : raw.selector;
  const cssSelector = typeof rawSelector === "string" ? rawSelector.trim() : "";
  if (
    cssSelector.length === 0 ||
    cssSelector.length > 512 ||
    /[\x00-\x1f\x7f{}<>;]|\/\*|\*\//.test(cssSelector)
  ) {
    throw new Error("Invalid .nyxpack zapperRule.cssSelector");
  }
  return {
    id,
    hostPattern,
    cssSelector,
  };
}

function synthesizeIosProfileIfMissingFingerprint(rawProfile: unknown): unknown {
  if (!isPlainRecord(rawProfile) || rawProfile.fingerprint !== undefined) {
    return rawProfile;
  }
  const safeId = assertSafeProfileId(rawProfile.id);
  const safeName = typeof rawProfile.name === "string" ? rawProfile.name.trim() : "";
  if (safeName.length === 0) {
    throw new Error("Missing or invalid string field: name");
  }
  const localeRaw = typeof rawProfile.locale === "string" ? rawProfile.locale.trim().toLowerCase() : "";
  const countryCode = LOCALE_TO_COUNTRY[localeRaw] ?? "US";
  const fpSeed =
    rawProfile.fingerprintSeed !== undefined && rawProfile.fingerprintSeed !== null
      ? Math.trunc(coerceFiniteNumber(rawProfile.fingerprintSeed, "fingerprintSeed", 1, 4294967295))
      : undefined;
  const seed =
    typeof rawProfile.seed === "string" && rawProfile.seed.trim().length > 0
      ? rawProfile.seed.trim()
      : fpSeed !== undefined
        ? String(fpSeed)
        : undefined;

  const preset = createNyxiumProfilePreset({
    id: safeId,
    name: safeName,
    os: "macos",
    countryCode,
    ...(seed !== undefined ? { seed } : {}),
    ...(fpSeed !== undefined ? { fingerprintSeed: fpSeed } : {}),
  });

  const normalizedProxy = isPlainRecord(rawProfile.proxy)
    ? {
        ...rawProfile.proxy,
        ...(rawProfile.proxy.protocol === undefined && typeof rawProfile.proxy.proxyProtocol === "string"
          ? { protocol: rawProfile.proxy.proxyProtocol }
          : {}),
        ...(rawProfile.proxy.rotationUrl === undefined && typeof rawProfile.proxy.rotationURL === "string"
          ? { rotationUrl: rawProfile.proxy.rotationURL }
          : {}),
      }
    : rawProfile.proxy === null
      ? undefined
      : rawProfile.proxy;

  const normalizedPolicy = isPlainRecord(rawProfile.policy)
    ? {
        ...preset.policy,
        ...rawProfile.policy,
        ...(rawProfile.policy.dohCustomUrl === undefined && typeof rawProfile.policy.dohCustomURL === "string"
          ? { dohCustomUrl: rawProfile.policy.dohCustomURL }
          : {}),
      }
    : preset.policy;

  const synthesized: Record<string, unknown> = {
    ...preset,
    ...rawProfile,
    id: safeId,
    name: safeName,
    fingerprint: preset.fingerprint,
    policy: normalizedPolicy,
  };
  if (normalizedProxy !== undefined) {
    synthesized.proxy = normalizedProxy;
  } else {
    delete synthesized.proxy;
  }
  return synthesized;
}

function toPlaintextBytes(input: Uint8Array | string | NyxPackPayload): Buffer {
  if (typeof input === "string") {
    return Buffer.from(input, "utf8");
  }
  if (input instanceof Uint8Array) {
    return Buffer.from(input);
  }
  return Buffer.from(JSON.stringify(input), "utf8");
}

function parseEnvelopeInput(input: NyxPackEnvelope | string | Uint8Array): NyxPackEnvelope {
  let obj: unknown = input;
  if (input instanceof Uint8Array) {
    obj = JSON.parse(Buffer.from(input).toString("utf8"));
  } else if (typeof input === "string") {
    obj = JSON.parse(input);
  }
  if (!isPlainRecord(obj)) {
    throw new Error("Invalid .nyxpack envelope: expected JSON object");
  }
  if (obj.v !== 1 || obj.alg !== "AES-256-GCM") {
    throw new Error("Unsupported .nyxpack version or algorithm");
  }
  if (obj.kdf !== "raw" && obj.kdf !== "pbkdf2-sha256") {
    throw new Error(`Unsupported .nyxpack kdf: ${String(obj.kdf)}`);
  }
  if (
    typeof obj.iv !== "string" ||
    typeof obj.tag !== "string" ||
    typeof obj.ct !== "string"
  ) {
    throw new Error("Invalid .nyxpack envelope fields");
  }
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: obj.kdf,
    ...(typeof obj.iter === "number" ? { iter: obj.iter } : {}),
    ...(typeof obj.salt === "string" ? { salt: obj.salt } : {}),
    iv: obj.iv,
    tag: obj.tag,
    ct: obj.ct,
  };
}

function assertKeyAndIv(key: Uint8Array, iv: Uint8Array): void {
  if (key.length !== KEY_LEN_BYTES) {
    throw new Error(`AES-256-GCM key must be exactly ${KEY_LEN_BYTES} bytes`);
  }
  if (iv.length !== IV_LEN_BYTES) {
    throw new Error(`AES-256-GCM IV must be exactly ${IV_LEN_BYTES} bytes`);
  }
}

export function encryptNyxPackWithKey(
  plaintextOrPayload: Uint8Array | string | NyxPackPayload,
  key: Uint8Array,
  opts: { iv?: Uint8Array | undefined } = {}
): NyxPackEnvelope {
  const iv = opts.iv ? Buffer.from(opts.iv) : crypto.randomBytes(IV_LEN_BYTES);
  assertKeyAndIv(key, iv);
  const plain = toPlaintextBytes(plaintextOrPayload);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "raw",
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ct.toString("base64"),
  };
}

export function decryptNyxPackWithKey(
  envelopeOrJson: NyxPackEnvelope | string | Uint8Array,
  key: Uint8Array
): Buffer {
  const env = parseEnvelopeInput(envelopeOrJson);
  if (env.kdf !== "raw") {
    throw new Error(`Expected kdf="raw", got "${env.kdf}"`);
  }
  const iv = Buffer.from(env.iv, "base64");
  const tag = Buffer.from(env.tag, "base64");
  const ct = Buffer.from(env.ct, "base64");
  assertKeyAndIv(key, iv);
  if (tag.length !== TAG_LEN_BYTES) {
    throw new Error("Invalid AES-256-GCM tag length");
  }
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: TAG_LEN_BYTES,
    });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch {
    throw new Error("NyxPack authentication failed: invalid key or tampered ciphertext");
  }
}

export function encryptNyxPackWithPassphrase(
  plaintextOrPayload: Uint8Array | string | NyxPackPayload,
  passphrase: string,
  opts: { iv?: Uint8Array | undefined; salt?: Uint8Array | undefined } = {}
): NyxPackEnvelope {
  if (typeof passphrase !== "string" || passphrase.length === 0) {
    throw new Error("Passphrase must not be empty");
  }
  const salt = opts.salt ? Buffer.from(opts.salt) : crypto.randomBytes(SALT_LEN_BYTES);
  const iv = opts.iv ? Buffer.from(opts.iv) : crypto.randomBytes(IV_LEN_BYTES);
  if (salt.length !== SALT_LEN_BYTES) {
    throw new Error(`PBKDF2 salt must be exactly ${SALT_LEN_BYTES} bytes`);
  }
  if (iv.length !== IV_LEN_BYTES) {
    throw new Error(`AES-256-GCM IV must be exactly ${IV_LEN_BYTES} bytes`);
  }
  const derivedKey = crypto.pbkdf2Sync(
    Buffer.from(passphrase, "utf8"),
    salt,
    NYXPACK_PBKDF2_ITERATIONS,
    KEY_LEN_BYTES,
    "sha256"
  );
  const plain = toPlaintextBytes(plaintextOrPayload);
  const cipher = crypto.createCipheriv("aes-256-gcm", derivedKey, iv);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: "AES-256-GCM",
    kdf: "pbkdf2-sha256",
    iter: NYXPACK_PBKDF2_ITERATIONS,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ct.toString("base64"),
  };
}

export function decryptNyxPackWithPassphrase(
  envelopeOrJson: NyxPackEnvelope | string | Uint8Array,
  passphrase: string
): Buffer {
  if (typeof passphrase !== "string" || passphrase.length === 0) {
    throw new Error("Passphrase must not be empty");
  }
  const env = parseEnvelopeInput(envelopeOrJson);
  if (env.kdf !== "pbkdf2-sha256") {
    throw new Error(`Expected kdf="pbkdf2-sha256", got "${env.kdf}"`);
  }
  const iter = env.iter ?? 0;
  if (!Number.isInteger(iter) || iter < 100_000 || iter > 1_000_000) {
    throw new Error(`Invalid PBKDF2 iteration count: ${String(env.iter)}`);
  }
  const salt = Buffer.from(env.salt ?? "", "base64");
  const iv = Buffer.from(env.iv, "base64");
  const tag = Buffer.from(env.tag, "base64");
  const ct = Buffer.from(env.ct, "base64");
  if (salt.length !== SALT_LEN_BYTES || iv.length !== IV_LEN_BYTES || tag.length !== TAG_LEN_BYTES) {
    throw new Error("Invalid .nyxpack salt, IV, or tag length");
  }
  const derivedKey = crypto.pbkdf2Sync(
    Buffer.from(passphrase, "utf8"),
    salt,
    iter,
    KEY_LEN_BYTES,
    "sha256"
  );
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", derivedKey, iv, {
      authTagLength: TAG_LEN_BYTES,
    });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch {
    throw new Error("NyxPack authentication failed: wrong passphrase or tampered ciphertext");
  }
}

export function parseNyxPackPayload(
  rawInput: Uint8Array | string,
  opts: { allowPrivateProxyForTesting?: boolean | undefined } = {}
): NyxPackPayload {
  const text = rawInput instanceof Uint8Array ? Buffer.from(rawInput).toString("utf8") : rawInput;
  const parsed: unknown = JSON.parse(text);
  if (!isPlainRecord(parsed)) {
    throw new Error("Invalid .nyxpack payload");
  }
  if (parsed.version !== 1) {
    throw new Error(`Unsupported .nyxpack payload version: ${String(parsed.version)}`);
  }
  const profileInput = synthesizeIosProfileIfMissingFingerprint(parsed.profile);
  const profile = parseProfilePayload(profileInput, {
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
  });
  const proxyPassword =
    typeof parsed.proxyPassword === "string" && parsed.proxyPassword.length > 0
      ? parsed.proxyPassword
      : undefined;

  if (parsed.cookies !== undefined && !Array.isArray(parsed.cookies)) {
    throw new Error("Invalid .nyxpack cookies: expected array");
  }
  const cookies = parsed.cookies !== undefined ? parsed.cookies.map(normalizeCookieRecord) : undefined;

  if (parsed.bookmarks !== undefined && !Array.isArray(parsed.bookmarks)) {
    throw new Error("Invalid .nyxpack bookmarks: expected array");
  }
  if (parsed.bookmarks !== undefined && parsed.bookmarks.length > 100) {
    throw new Error("Invalid .nyxpack bookmarks: exceeds maximum of 100 entries");
  }
  const bookmarks =
    parsed.bookmarks !== undefined && parsed.bookmarks.length > 0
      ? parsed.bookmarks.map(normalizeBookmark)
      : profile.bookmarks;

  if (parsed.userScripts !== undefined && !Array.isArray(parsed.userScripts)) {
    throw new Error("Invalid .nyxpack userScripts: expected array");
  }
  const userScripts =
    parsed.userScripts !== undefined ? parsed.userScripts.map(normalizeUserScriptItem) : undefined;

  if (parsed.zapperRules !== undefined && !Array.isArray(parsed.zapperRules)) {
    throw new Error("Invalid .nyxpack zapperRules: expected array");
  }
  const zapperRules =
    parsed.zapperRules !== undefined ? parsed.zapperRules.map(normalizeZapperRuleItem) : undefined;

  return {
    version: 1,
    exportedAt:
      typeof parsed.exportedAt === "string" ? parsed.exportedAt : new Date().toISOString(),
    profile,
    ...(proxyPassword !== undefined ? { proxyPassword } : {}),
    ...(cookies !== undefined ? { cookies } : {}),
    ...(bookmarks !== undefined ? { bookmarks } : {}),
    ...(userScripts !== undefined ? { userScripts } : {}),
    ...(zapperRules !== undefined ? { zapperRules } : {}),
  };
}
