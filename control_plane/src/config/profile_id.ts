import crypto from "node:crypto";
import path from "node:path";

const SAFE_PROFILE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const ID_FIRST_ALPHABET = "abcdefghijklmnopqrstuvwxyz";
const ID_TAIL_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
const CUSTOM_NO_RE = /^\d{1,12}$/;

export function isSafeProfileId(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  if (raw.length === 0 || raw.length > 128) return false;
  if (raw.endsWith(".")) return false;
  if (raw.includes("\0") || raw.includes("/") || raw.includes("\\") || raw.includes("..")) {
    return false;
  }
  if (!SAFE_PROFILE_ID_RE.test(raw)) return false;
  if (WINDOWS_RESERVED_RE.test(raw)) return false;
  return true;
}

export function assertSafeProfileId(raw: unknown): string {
  if (!isSafeProfileId(raw)) {
    throw new Error(`Unsafe or invalid profile identifier: ${String(raw)}`);
  }
  return raw;
}

export function resolveSafeProfileDir(baseRoot: string, profileId: string): string {
  const safeId = assertSafeProfileId(profileId);
  const rootResolved = path.resolve(baseRoot);
  const targetResolved = path.resolve(rootResolved, safeId);
  const rel = path.relative(rootResolved, targetResolved);
  if (
    rel.length === 0 ||
    rel === "." ||
    rel.startsWith("..") ||
    path.isAbsolute(rel)
  ) {
    throw new Error(`Profile directory escapes root boundary: ${profileId}`);
  }
  return targetResolved;
}

export function normalizeProfileIdKey(raw: string): string {
  return assertSafeProfileId(raw).toLowerCase();
}

function drawUnbiasedChars(alphabet: string, count: number): string {
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = "";
  while (out.length < count) {
    const buf = crypto.randomBytes(Math.max(8, count * 2));
    for (let i = 0; i < buf.length && out.length < count; i += 1) {
      const b = buf[i];
      if (b !== undefined && b < limit) {
        out += alphabet.charAt(b % alphabet.length);
      }
    }
  }
  return out;
}

export function generateSafeProfileId(exists?: (id: string) => boolean): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = `${drawUnbiasedChars(ID_FIRST_ALPHABET, 1)}${drawUnbiasedChars(ID_TAIL_ALPHABET, 9)}`;
    if (!isSafeProfileId(candidate)) continue;
    if (exists && exists(candidate)) continue;
    return candidate;
  }
  throw new Error("Unable to generate a unique safe profile ID after 100 attempts");
}

export function validateCustomNo(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0 || raw > 999_999_999_999) {
      throw new Error(`Invalid numeric customNo: ${String(raw)}`);
    }
    return String(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return undefined;
    if (!CUSTOM_NO_RE.test(trimmed)) {
      throw new Error(`Invalid customNo "${trimmed}": expected 1 to 12 digits`);
    }
    return trimmed;
  }
  throw new Error("customNo must be a digit string or non-negative integer");
}
