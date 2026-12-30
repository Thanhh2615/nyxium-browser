import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const KEY_BYTES = 32;
const VERSION = "v1";

function loadOrCreateKey(keyPath: string): Buffer {
  const envKey = process.env.NYXIUM_SECRET_KEY;
  if (envKey && /^[a-fA-F0-9]{64}$/.test(envKey)) {
    return Buffer.from(envKey, "hex");
  }
  try {
    if (fs.existsSync(keyPath)) {
      const raw = fs.readFileSync(keyPath, "utf8").trim();
      const decoded = Buffer.from(raw, "base64");
      if (decoded.length === KEY_BYTES) return decoded;
    }
  } catch {
    // Fall through to key creation.
  }
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  const key = crypto.randomBytes(KEY_BYTES);
  fs.writeFileSync(keyPath, key.toString("base64"), { encoding: "utf8", mode: 0o600 });
  return key;
}

export function encryptSecretValue(plain: string, keyPath: string): string {
  const key = loadOrCreateKey(keyPath);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecretValue(encoded: string, keyPath: string): string {
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("Unsupported secret payload format");
  }
  const key = loadOrCreateKey(keyPath);
  const iv = Buffer.from(parts[1]!, "base64");
  const tag = Buffer.from(parts[2]!, "base64");
  const data = Buffer.from(parts[3]!, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
