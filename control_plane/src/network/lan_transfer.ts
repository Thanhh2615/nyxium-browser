import crypto from "node:crypto";
import http from "node:http";
import os from "node:os";

import { renderQrSvg } from "../ui/qr_svg";
import { encryptNyxPackWithKey } from "./nyxpack_crypto";

const DEFAULT_SHARE_TTL_MS = 120_000;
const MAX_SHARE_PAYLOAD_BYTES = 2_097_152;

export interface CreateLanShareOptions {
  bindHost?: string | undefined;
  advertiseHost?: string | undefined;
  ttlMs?: number | undefined;
  qrSizePx?: number | undefined;
}

export interface LanShareTicket {
  id: string;
  url: string;
  shareUri: string;
  qrSvg: string;
  keyBase64Url: string;
  sha256Hex: string;
  expiresAt: string;
}

interface StoredShareEntry {
  id: string;
  envelopeBytes: Buffer;
  sha256Hex: string;
  expiresAtMs: number;
  timer: ReturnType<typeof setTimeout>;
}

function detectLocalLanIpv4(): string {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      const fam = typeof info.family === "number" ? String(info.family) : info.family;
      if ((fam === "IPv4" || fam === "4") && !info.internal && info.address) {
        if (!info.address.startsWith("169.254.")) {
          return info.address;
        }
      }
    }
  }
  return "127.0.0.1";
}

export class LanTransferServer {
  private server: http.Server | null = null;
  private boundPort = 0;
  private activeBindHost = "0.0.0.0";
  private readonly shares = new Map<string, StoredShareEntry>();

  private async ensureListening(bindHost = "0.0.0.0"): Promise<number> {
    if (this.server && this.boundPort > 0) {
      return this.boundPort;
    }
    this.activeBindHost = bindHost;
    const srv = http.createServer((req, res) => {
      const method = req.method ?? "GET";
      const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
      if (method !== "GET" || !urlPath.startsWith("/transfer/")) {
        res.writeHead(404, {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end("Not Found");
        return;
      }

      const id = urlPath.slice("/transfer/".length);
      if (!/^[a-f0-9]{24}$/i.test(id)) {
        res.writeHead(404, { "Cache-Control": "no-store" });
        res.end("Not Found");
        return;
      }

      const entry = this.shares.get(id);
      if (!entry) {
        res.writeHead(404, { "Cache-Control": "no-store" });
        res.end("Not Found");
        return;
      }

      // Single-use & TTL enforcement: delete BEFORE writing bytes
      this.shares.delete(id);
      clearTimeout(entry.timer);

      if (Date.now() > entry.expiresAtMs) {
        res.writeHead(404, { "Cache-Control": "no-store" });
        res.end("Expired");
        return;
      }

      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": entry.envelopeBytes.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Nyxium-Sha256": entry.sha256Hex,
      });
      res.end(entry.envelopeBytes);
    });

    await new Promise<void>((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(0, bindHost, () => resolve());
    });
    const addr = srv.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind LAN transfer HTTP server");
    }
    this.server = srv;
    this.boundPort = addr.port;
    return this.boundPort;
  }

  async createShare(
    payloadBytes: Uint8Array,
    opts: CreateLanShareOptions = {}
  ): Promise<LanShareTicket> {
    if (payloadBytes.length === 0 || payloadBytes.length > MAX_SHARE_PAYLOAD_BYTES) {
      throw new Error(`LAN share payload size out of bounds (1..${MAX_SHARE_PAYLOAD_BYTES} bytes)`);
    }

    const bindHost = opts.bindHost ?? "0.0.0.0";
    const port = await this.ensureListening(bindHost);

    const key = crypto.randomBytes(32);
    const envelope = encryptNyxPackWithKey(payloadBytes, key);
    const envelopeBytes = Buffer.from(JSON.stringify(envelope), "utf8");
    const sha256Hex = crypto.createHash("sha256").update(envelopeBytes).digest("hex");

    const ttlMs =
      typeof opts.ttlMs === "number" && Number.isFinite(opts.ttlMs)
        ? Math.max(20, Math.min(300_000, Math.trunc(opts.ttlMs)))
        : DEFAULT_SHARE_TTL_MS;

    const id = crypto.randomBytes(12).toString("hex");
    const expiresAtMs = Date.now() + ttlMs;
    const timer = setTimeout(() => {
      this.shares.delete(id);
    }, ttlMs);

    this.shares.set(id, {
      id,
      envelopeBytes,
      sha256Hex,
      expiresAtMs,
      timer,
    });

    const host =
      opts.advertiseHost && opts.advertiseHost.trim().length > 0
        ? opts.advertiseHost.trim()
        : this.activeBindHost === "127.0.0.1"
          ? "127.0.0.1"
          : detectLocalLanIpv4();
    const hostFmt = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    const transferUrl = `http://${hostFmt}:${port}/transfer/${id}`;
    const keyBase64Url = key.toString("base64url");
    const shareUri = `nyxium://import?u=${encodeURIComponent(transferUrl)}&k=${keyBase64Url}&h=${sha256Hex}`;
    const qrSvg = renderQrSvg(shareUri, opts.qrSizePx ?? 220);

    return {
      id,
      url: transferUrl,
      shareUri,
      qrSvg,
      keyBase64Url,
      sha256Hex,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  revokeShare(id: string): boolean {
    const entry = this.shares.get(id);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.shares.delete(id);
    return true;
  }

  async stop(): Promise<void> {
    for (const entry of this.shares.values()) {
      clearTimeout(entry.timer);
    }
    this.shares.clear();
    if (this.server) {
      const srv = this.server;
      this.server = null;
      this.boundPort = 0;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
}
