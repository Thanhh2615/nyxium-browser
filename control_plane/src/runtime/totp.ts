/**
 * TOTP (RFC 6238) generator for per-profile 2FA authenticator codes.
 * The secret is kept server-side; the profile list only exposes `hasTotp`.
 */
import { createHmac } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function normalizeTotpSecret(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

function base32Decode(input: string): Uint8Array {
  const clean = normalizeTotpSecret(input).replace(/=+$/g, "");
  let bits = "";
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Uint8Array.from(bytes);
}

export interface TotpResult {
  code: string;
  secondsRemaining: number;
  period: number;
}

export function generateTotp(
  secret: string,
  nowMs = Date.now(),
  period = 30,
  digits = 6
): TotpResult | null {
  const key = base32Decode(secret ?? "");
  if (key.length === 0) return null;
  const seconds = Math.floor(nowMs / 1000);
  const counter = Math.floor(seconds / period);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", Buffer.from(key)).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const bin =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  const code = (bin % 10 ** digits).toString().padStart(digits, "0");
  return { code, secondsRemaining: period - (seconds % period), period };
}
