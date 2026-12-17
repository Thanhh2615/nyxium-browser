import type http from "node:http";
import net from "node:net";

import { coerceFiniteNumber } from "../config/profile_schema";
import type { NyxPackEnvelope } from "../network/nyxpack_crypto";

export const MAX_JSON_BODY_BYTES = 65536;
export const MAX_SCRIPT_JSON_BODY_BYTES = 524_288;
export const MAX_BULK_JSON_BODY_BYTES = 2_097_152;

export class PayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadTooLargeError";
  }
}

export function asObj(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isNyxPackEnvelopeOrString(v: unknown): v is NyxPackEnvelope | string {
  if (typeof v === "string") {
    return v.trim().length > 0;
  }
  if (!isPlainObject(v)) {
    return false;
  }
  return (
    v.v === 1 &&
    v.alg === "AES-256-GCM" &&
    (v.kdf === "raw" || v.kdf === "pbkdf2-sha256") &&
    (v.iter === undefined || typeof v.iter === "number") &&
    (v.salt === undefined || typeof v.salt === "string") &&
    typeof v.iv === "string" &&
    typeof v.tag === "string" &&
    typeof v.ct === "string"
  );
}

export function parseOptionalCoercedNumber(
  value: unknown,
  field: string,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string" && value.trim().length === 0) return undefined;
  return coerceFiniteNumber(value, field, min, max);
}

export function parseBoundedQueryInt(
  raw: string | null,
  fieldName: string,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === null || raw.trim().length === 0) {
    return fallback;
  }
  const n = Number(raw.trim());
  if (!Number.isInteger(n)) {
    throw new Error(`Invalid integer query parameter: ${fieldName}`);
  }
  return Math.min(max, Math.max(min, n));
}

export function sendJson(
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  closeConn = false
): void {
  const raw = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(closeConn ? { Connection: "close" } : {}),
  });
  res.end(raw);
}

export async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes: number = MAX_JSON_BODY_BYTES
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on("data", (c) => {
      if (settled) {
        total += c.length;
        if (total > maxBytes * 4) {
          req.destroy();
        }
        return;
      }
      total += c.length;
      if (total > maxBytes) {
        settled = true;
        req.resume();
        reject(
          new PayloadTooLargeError(
            `Request JSON body exceeded ${Math.round(maxBytes / 1024)} KiB cap`
          )
        );
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export function extractRequestToken(req: http.IncomingMessage): string {
  const hdr = req.headers["x-nyxium-token"];
  if (typeof hdr === "string" && hdr.trim().length > 0) return hdr.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

export async function probeTcpHostPort(
  host: string,
  port: number,
  timeoutMs = 4000
): Promise<number> {
  const cleanHost = host.replace(/^\[|\]$/g, "");
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const sock = net.connect(port, cleanHost);
    sock.setTimeout(timeoutMs, () => {
      sock.destroy();
      reject(new Error(`TCP connect timeout after ${timeoutMs}ms`));
    });
    sock.once("connect", () => {
      const elapsed = Date.now() - start;
      sock.destroy();
      resolve(elapsed);
    });
    sock.once("error", (err) => {
      sock.destroy();
      reject(err);
    });
  });
}
