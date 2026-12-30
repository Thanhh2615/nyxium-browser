import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import type { UpstreamProxy } from "../config/profile_schema";
import type { AdBlockFilterState, BlockedDomainEvent } from "./adblock_filter";
import {
  shouldBypassTlsFragment,
  splitTlsClientHello,
  writeFragmentedChunks,
  type IspBypassSnapshot,
  type IspBypassState,
} from "./isp_bypass";
import { validateDestinationUrl, type SsrfValidationOptions } from "./ssrf_policy";
import { sanitizeNavigationUrl } from "./url_sanitizer";

const MAX_HEADER_BYTES = 16384;
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 15_000;
const DEFAULT_TUNNEL_IDLE_TIMEOUT_MS = 300_000;

export interface ProxyRelayOptions {
  upstream: UpstreamProxy | "direct";
  loopbackHost?: string | undefined;
  allowPrivateTargetForTesting?: boolean | undefined;
  tlsRejectUnauthorized?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  cnameLookup?: ((host: string) => Promise<string[]>) | undefined;
  localAuth?: { username: string; password: string } | undefined;
  adBlock?: AdBlockFilterState | undefined;
  ispBypass?: IspBypassState | undefined;
  cnameUncloakEnabled?: boolean | undefined;
  stripTrackingParams?: boolean | undefined;
  handshakeTimeoutMs?: number | undefined;
  tunnelIdleTimeoutMs?: number | undefined;
}

export interface ProxyRelayHandle {
  port: number;
  localProxyUrl: string;
  stop: () => Promise<void>;
  updatePrivacyPolicy?: (cfg: {
    cnameUncloakEnabled?: boolean | undefined;
    stripTrackingParams?: boolean | undefined;
  }) => void;
  getStats: () => {
    blockedCount: number;
    cnameBlockedCount: number;
    strippedUrlsCount: number;
    recentBlocked: BlockedDomainEvent[];
    ispBypass: IspBypassSnapshot | null;
  };
}

function createPinnedLookup(resolvedIps: readonly string[]): net.LookupFunction | undefined {
  const validIps = resolvedIps.filter((ip) => net.isIP(ip) !== 0);
  const firstIp = validIps[0];
  if (!firstIp) return undefined;
  const firstFamily = net.isIP(firstIp);
  return (_hostname, options, callback) => {
    const wantsAll = typeof options === "object" && options !== null && Boolean(options.all);
    if (wantsAll) {
      const entries = validIps.map((ip) => ({ address: ip, family: net.isIP(ip) }));
      callback(null, entries);
      return;
    }
    callback(null, firstIp, firstFamily);
  };
}

function isAuthorizedLocalClient(
  headerLines: readonly string[],
  expected: { username: string; password: string }
): boolean {
  let rawAuth = "";
  for (const line of headerLines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const name = line.slice(0, colonIdx).trim().toLowerCase();
    if (name === "proxy-authorization") {
      rawAuth = line.slice(colonIdx + 1).trim();
      break;
    }
  }
  if (!rawAuth.toLowerCase().startsWith("basic ")) {
    return false;
  }
  const b64 = rawAuth.slice(6).trim();
  if (!b64) return false;
  const decoded = Buffer.from(b64, "base64").toString("utf8");
  const expectedToken = `${expected.username}:${expected.password}`;
  const a = crypto.createHash("sha256").update(decoded, "utf8").digest();
  const b = crypto.createHash("sha256").update(expectedToken, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

function parseIpv6To16Bytes(bare: string): Buffer {
  const pieces = bare.split("::");
  const parseWords = (part: string): number[] => {
    if (!part) return [];
    const words: number[] = [];
    for (const tok of part.split(":")) {
      words.push(Number.parseInt(tok, 16) & 0xffff);
    }
    return words;
  };
  const left = parseWords(pieces[0] ?? "");
  const right = pieces.length === 2 ? parseWords(pieces[1] ?? "") : [];
  const zeros = pieces.length === 2 ? Math.max(0, 8 - left.length - right.length) : 0;
  const full = [...left, ...new Array<number>(zeros).fill(0), ...right];
  const out = Buffer.alloc(16);
  for (let i = 0; i < 8; i += 1) {
    out.writeUInt16BE(full[i] ?? 0, i * 2);
  }
  return out;
}

function buildSocks5ConnectRequest(host: string, port: number): Buffer {
  const bare = host.replace(/^\[|\]$/g, "");
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port, 0);

  if (net.isIPv4(bare)) {
    const octets = bare.split(".").map((x) => Number.parseInt(x, 10) & 0xff);
    return Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x01]), Buffer.from(octets), portBuf]);
  }
  if (net.isIPv6(bare) && !bare.includes(".")) {
    return Buffer.concat([
      Buffer.from([0x05, 0x01, 0x00, 0x04]),
      parseIpv6To16Bytes(bare),
      portBuf,
    ]);
  }
  const domainBuf = Buffer.from(bare, "utf8");
  if (domainBuf.length > 255) {
    throw new Error("SOCKS5 domain exceeds 255 bytes");
  }
  return Buffer.concat([
    Buffer.from([0x05, 0x01, 0x00, 0x03, domainBuf.length]),
    domainBuf,
    portBuf,
  ]);
}

export function parseConnectAuthority(authority: string): { host: string; port: number } | null {
  if (/[\r\n\t\0@\/\\]/.test(authority)) return null;
  const trimmed = authority.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx === -1 || closeIdx <= 1) return null;
    const host = trimmed.slice(1, closeIdx);
    if (!host.includes(":") || !net.isIPv6(host)) return null;
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length === 0) return { host, port: 443 };
    if (!rest.startsWith(":")) return null;
    const portStr = rest.slice(1);
    if (!/^\d+$/.test(portStr)) return null;
    const port = Number(portStr);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port };
  }
  if (trimmed.includes("[") || trimmed.includes("]")) return null;
  const firstColon = trimmed.indexOf(":");
  const lastColon = trimmed.lastIndexOf(":");
  if (firstColon !== -1 && firstColon !== lastColon) {
    return null; // Unbracketed IPv6 without explicit brackets is invalid in CONNECT authority
  }
  if (lastColon === -1) return { host: trimmed, port: 443 };
  const host = trimmed.slice(0, lastColon);
  const portStr = trimmed.slice(lastColon + 1);
  if (!host || !/^\d+$/.test(portStr)) return null;
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

function readExactOrBuffered(
  sock: net.Socket,
  minBytes: number,
  initialBuf: Buffer
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let acc = initialBuf;
    if (acc.length >= minBytes) {
      resolve(acc);
      return;
    }
    const onData = (chunk: Buffer) => {
      if (acc.length + chunk.length > MAX_HEADER_BYTES) {
        cleanup();
        reject(new Error("Upstream handshake buffer exceeded 16 KiB limit"));
        return;
      }
      acc = Buffer.concat([acc, chunk]);
      if (acc.length >= minBytes) {
        cleanup();
        resolve(acc);
      }
    };
    const onErr = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error("Upstream closed during handshake"));
    };
    const cleanup = () => {
      sock.off("data", onData);
      sock.off("error", onErr);
      sock.off("close", onClose);
    };
    sock.on("data", onData);
    sock.on("error", onErr);
    sock.on("close", onClose);
  });
}

async function openSocks5Tunnel(
  upstream: UpstreamProxy,
  targetHost: string,
  targetPort: number,
  sockets: Set<net.Socket>,
  handshakeTimeoutMs: number,
  pinnedLookup?: net.LookupFunction,
  abortSignal?: AbortSignal
): Promise<{ sock: net.Socket; remainder: Buffer }> {
  if (abortSignal?.aborted) {
    throw new Error("Client aborted before SOCKS5 connect");
  }
  const cleanHost = upstream.host.replace(/^\[|\]$/g, "");
  const sock = net.connect({
    host: cleanHost,
    port: upstream.port,
    ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
  });
  let handshakeDone = false;
  sock.setTimeout(handshakeTimeoutMs, () => {
    if (!handshakeDone) sock.destroy(new Error("Upstream SOCKS5 socket timeout"));
  });
  sockets.add(sock);
  sock.on("close", () => sockets.delete(sock));

  const onAbort = () => {
    sock.destroy(new Error("Client aborted mid-handshake"));
  };
  abortSignal?.addEventListener("abort", onAbort, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      sock.once("connect", () => resolve());
      sock.once("error", reject);
      sock.once("close", () => reject(new Error("Upstream SOCKS5 socket closed before connect")));
    });

    const user = upstream.username ?? "";
    const pass = upstream.password ?? "";
    const hasCreds = user.length > 0 || pass.length > 0;
    const uBuf = Buffer.from(user, "utf8");
    const pBuf = Buffer.from(pass, "utf8");
    if (uBuf.length > 255 || pBuf.length > 255) {
      throw new Error("SOCKS5 RFC 1929 username/password exceeds 255 bytes");
    }

    // RFC 1929 SOCKS5 discipline: ONLY offer method 2 when credentials are provided!
    const greeting = hasCreds ? Buffer.from([0x05, 0x01, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
    sock.write(greeting);

    let buf = await readExactOrBuffered(sock, 2, Buffer.alloc(0));
    if (buf[0] !== 0x05 || buf[1] !== (hasCreds ? 0x02 : 0x00)) {
      throw new Error(`SOCKS5 auth method rejected: ${buf[1]}`);
    }
    buf = buf.subarray(2);

    if (hasCreds) {
      sock.write(Buffer.concat([Buffer.from([0x01, uBuf.length]), uBuf, Buffer.from([pBuf.length]), pBuf]));
      buf = await readExactOrBuffered(sock, 2, buf);
      if (buf[0] !== 0x01 || buf[1] !== 0x00) {
        throw new Error("SOCKS5 RFC 1929 authentication failed");
      }
      buf = buf.subarray(2);
    }

    sock.write(buildSocks5ConnectRequest(targetHost, targetPort));
    buf = await readExactOrBuffered(sock, 5, buf);
    if (buf[0] !== 0x05 || buf[1] !== 0x00) {
      throw new Error(`SOCKS5 CONNECT failed with reply=${buf[1]}`);
    }

    const atyp = buf[3];
    let totalReplyLen = 10;
    if (atyp === 3) {
      const dLen = buf[4] ?? 0;
      totalReplyLen = 5 + dLen + 2;
    } else if (atyp === 4) {
      totalReplyLen = 4 + 16 + 2;
    }
    buf = await readExactOrBuffered(sock, totalReplyLen, buf);
    handshakeDone = true;
    return { sock, remainder: buf.subarray(totalReplyLen) };
  } catch (err) {
    sock.destroy();
    throw err;
  } finally {
    abortSignal?.removeEventListener("abort", onAbort);
  }
}

async function openHttpConnectTunnel(
  upstream: UpstreamProxy,
  targetHost: string,
  targetPort: number,
  sockets: Set<net.Socket>,
  handshakeTimeoutMs: number,
  tlsRejectUnauthorized = true,
  pinnedLookup?: net.LookupFunction,
  abortSignal?: AbortSignal
): Promise<{ sock: net.Socket; remainder: Buffer }> {
  if (abortSignal?.aborted) {
    throw new Error("Client aborted before HTTP CONNECT");
  }
  const cleanHost = upstream.host.replace(/^\[|\]$/g, "");
  const sock: net.Socket =
    upstream.protocol === "https"
      ? tls.connect({
          host: cleanHost,
          port: upstream.port,
          servername: net.isIP(cleanHost) === 0 ? cleanHost : undefined,
          rejectUnauthorized: tlsRejectUnauthorized,
          ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
        })
      : net.connect({
          host: cleanHost,
          port: upstream.port,
          ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
        });

  let handshakeDone = false;
  sock.setTimeout(handshakeTimeoutMs, () => {
    if (!handshakeDone) sock.destroy(new Error("Upstream HTTP/HTTPS CONNECT timeout"));
  });
  sockets.add(sock);
  sock.on("close", () => sockets.delete(sock));

  const onAbort = () => {
    sock.destroy(new Error("Client aborted mid-handshake"));
  };
  abortSignal?.addEventListener("abort", onAbort, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      const readyEvent = upstream.protocol === "https" ? "secureConnect" : "connect";
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Upstream HTTP/HTTPS proxy closed before connect"));
      };
      const cleanup = () => {
        sock.off(readyEvent, onReady);
        sock.off("error", onErr);
        sock.off("close", onClose);
      };
      sock.once(readyEvent, onReady);
      sock.once("error", onErr);
      sock.once("close", onClose);
    });

    const hostHeader = targetHost.includes(":") ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
    const headers = [`CONNECT ${hostHeader} HTTP/1.1`, `Host: ${hostHeader}`];
    if ((upstream.username ?? "").length > 0 || (upstream.password ?? "").length > 0) {
      const token = Buffer.from(`${upstream.username ?? ""}:${upstream.password ?? ""}`, "utf8").toString(
        "base64"
      );
      headers.push(`Proxy-Authorization: Basic ${token}`);
    }
    headers.push("", "");
    sock.write(headers.join("\r\n"));

    const acc = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let tailProbe = "";
      const onData = (c: Buffer) => {
        totalBytes += c.length;
        if (totalBytes > MAX_HEADER_BYTES) {
          cleanup();
          reject(new Error("Upstream CONNECT response exceeded 16 KiB limit"));
          return;
        }
        chunks.push(c);
        const searchWindow = tailProbe + c.toString("latin1");
        if (searchWindow.includes("\r\n\r\n")) {
          cleanup();
          resolve(chunks.length === 1 ? c : Buffer.concat(chunks));
          return;
        }
        tailProbe = searchWindow.slice(-3);
      };
      const onErr = (e: Error) => {
        cleanup();
        reject(e);
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Upstream closed before CONNECT response completed"));
      };
      const cleanup = () => {
        sock.off("data", onData);
        sock.off("error", onErr);
        sock.off("close", onClose);
      };
      sock.on("data", onData);
      sock.on("error", onErr);
      sock.on("close", onClose);
    });

    const headerEnd = acc.indexOf("\r\n\r\n");
    const statusLine = acc.subarray(0, headerEnd).toString("utf8").split("\r\n")[0] ?? "";
    if (!/^HTTP\/\d\.\d 200(?:\s|$)/.test(statusLine)) {
      throw new Error(`HTTP upstream CONNECT rejected: ${statusLine}`);
    }
    handshakeDone = true;
    return { sock, remainder: acc.subarray(headerEnd + 4) };
  } catch (err) {
    sock.destroy();
    throw err;
  } finally {
    abortSignal?.removeEventListener("abort", onAbort);
  }
}

async function openDirectTunnel(
  targetHost: string,
  targetPort: number,
  sockets: Set<net.Socket>,
  handshakeTimeoutMs: number,
  pinnedLookup?: net.LookupFunction,
  abortSignal?: AbortSignal
): Promise<{ sock: net.Socket; remainder: Buffer }> {
  if (abortSignal?.aborted) {
    throw new Error("Client aborted before direct connect");
  }
  const cleanHost = targetHost.replace(/^\[|\]$/g, "");
  const sock = net.connect({
    host: cleanHost,
    port: targetPort,
    ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
  });
  let handshakeDone = false;
  sock.setTimeout(handshakeTimeoutMs, () => {
    if (!handshakeDone) sock.destroy(new Error("Direct target socket timeout"));
  });
  sockets.add(sock);
  sock.on("close", () => sockets.delete(sock));

  const onAbort = () => {
    sock.destroy(new Error("Client aborted mid-connect"));
  };
  abortSignal?.addEventListener("abort", onAbort, { once: true });

  try {
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = (err: Error) => {
        cleanup();
        reject(err);
      };
      const onClose = () => {
        cleanup();
        reject(new Error("Direct target socket closed before connect"));
      };
      const cleanup = () => {
        sock.off("connect", onReady);
        sock.off("error", onErr);
        sock.off("close", onClose);
      };
      sock.once("connect", onReady);
      sock.once("error", onErr);
      sock.once("close", onClose);
    });
    handshakeDone = true;
    return { sock, remainder: Buffer.alloc(0) };
  } catch (err) {
    sock.destroy();
    throw err;
  } finally {
    abortSignal?.removeEventListener("abort", onAbort);
  }
}

const PLAIN_HTTP_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "DELETE",
  "OPTIONS",
  "PATCH",
]);

function rewritePlainHttpRequest(
  method: string,
  parsedUrl: URL,
  httpVersion: string,
  headerLines: readonly string[]
): Buffer {
  const originTarget = `${parsedUrl.pathname || "/"}${parsedUrl.search}`;
  const outLines = [`${method} ${originTarget} ${httpVersion || "HTTP/1.1"}`];
  let hasConnection = false;
  for (const line of headerLines) {
    if (!line) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const name = line.slice(0, colonIdx).trim().toLowerCase();
    if (name === "proxy-connection" || name === "proxy-authorization") continue;
    if (name === "connection") {
      outLines.push("Connection: close");
      hasConnection = true;
      continue;
    }
    outLines.push(line);
  }
  if (!hasConnection) {
    outLines.push("Connection: close");
  }
  outLines.push("", "");
  return Buffer.from(outLines.join("\r\n"), "utf8");
}

export async function startProxyRelay(opts: ProxyRelayOptions): Promise<ProxyRelayHandle> {
  const upstreamCfg = opts.upstream;
  let upstreamPinnedLookup: net.LookupFunction | undefined;

  if (upstreamCfg !== "direct") {
    const cleanUpHost = upstreamCfg.host.replace(/^\[|\]$/g, "");
    let pinnedIps: string[] = [];

    // Validate upstream proxy destination against SSRF policy before accepting any tunnel
    if (!opts.allowPrivateTargetForTesting) {
      const upHostFormatted = cleanUpHost.includes(":") ? `[${cleanUpHost}]` : cleanUpHost;
      const upCheck = await validateDestinationUrl(
        `https://${upHostFormatted}:${upstreamCfg.port}/`,
        { allowPrivate: false, dnsLookup: opts.dnsLookup }
      );
      if (!upCheck.allowed) {
        throw new Error(`Blocked upstream proxy destination by SSRF guard: ${upCheck.reason}`);
      }
      pinnedIps = upCheck.resolvedIps ?? (net.isIP(cleanUpHost) !== 0 ? [cleanUpHost] : []);
    } else if (net.isIP(cleanUpHost) !== 0) {
      pinnedIps = [cleanUpHost];
    } else if (opts.dnsLookup) {
      pinnedIps = await opts.dnsLookup(cleanUpHost);
    }
    upstreamPinnedLookup = createPinnedLookup(pinnedIps);
  }

  const handshakeTimeoutMs =
    opts.handshakeTimeoutMs !== undefined &&
    Number.isFinite(opts.handshakeTimeoutMs) &&
    opts.handshakeTimeoutMs > 0
      ? Math.trunc(opts.handshakeTimeoutMs)
      : DEFAULT_HANDSHAKE_TIMEOUT_MS;
  const tunnelIdleTimeoutMs =
    opts.tunnelIdleTimeoutMs !== undefined &&
    Number.isFinite(opts.tunnelIdleTimeoutMs) &&
    opts.tunnelIdleTimeoutMs > 0
      ? Math.trunc(opts.tunnelIdleTimeoutMs)
      : DEFAULT_TUNNEL_IDLE_TIMEOUT_MS;

  const sockets = new Set<net.Socket>();
  const cnameCache = new Map<string, { cnames: string[]; expiresAt: number }>();
  const listenHost = opts.loopbackHost ?? "127.0.0.1";
  let cnameBlockedCount = 0;
  let strippedUrlsCount = 0;
  let cnameUncloakPolicy = opts.cnameUncloakEnabled;
  let stripTrackingPolicy = opts.stripTrackingParams ?? true;

  const server = net.createServer((client) => {
    let tunnelEstablished = false;
    client.setTimeout(handshakeTimeoutMs, () => {
      if (!tunnelEstablished) client.destroy();
    });
    sockets.add(client);

    const abortController = new AbortController();
    let upstreamSock: net.Socket | undefined;
    let clientClosed = false;

    const teardownClient = () => {
      clientClosed = true;
      abortController.abort();
      upstreamSock?.destroy();
      sockets.delete(client);
    };

    client.on("close", teardownClient);
    client.on("error", () => {
      teardownClient();
      client.destroy();
    });

    let headBuf = Buffer.alloc(0);
    const onHead = async (chunk: Buffer) => {
      try {
        if (headBuf.length + chunk.length > MAX_HEADER_BYTES) {
          client.off("data", onHead);
          client.end("HTTP/1.1 431 Request Header Fields Too Large\r\n\r\n");
          client.destroy();
          return;
        }
        headBuf = Buffer.concat([headBuf, chunk]);
        const idx = headBuf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        client.off("data", onHead);

        const reqHead = headBuf.subarray(0, idx).toString("utf8");
        const tail = headBuf.subarray(idx + 4);
        const headerLines = reqHead.split("\r\n");
        const firstLine = headerLines[0] ?? "";

        if (opts.localAuth && !isAuthorizedLocalClient(headerLines.slice(1), opts.localAuth)) {
          client.end(
            'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Nyxium"\r\nConnection: close\r\n\r\n'
          );
          return;
        }

        const [methodRaw, authorityOrUrl, httpVersion] = firstLine.split(" ");
        const method = methodRaw ?? "";

        let isConnect = false;
        let targetHost = "";
        let targetPort = 80;
        let rewrittenPlainReq: Buffer | undefined;

        if (method === "CONNECT") {
          const parsedAuth = authorityOrUrl ? parseConnectAuthority(authorityOrUrl) : null;
          if (!parsedAuth) {
            client.end("HTTP/1.1 400 Bad Request\r\n\r\n");
            return;
          }
          isConnect = true;
          targetHost = parsedAuth.host;
          targetPort = parsedAuth.port;
        } else if (PLAIN_HTTP_METHODS.has(method) && authorityOrUrl) {
          let parsedUrl: URL;
          try {
            parsedUrl = new URL(authorityOrUrl);
          } catch {
            client.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n");
            return;
          }
          if (parsedUrl.protocol.toLowerCase() !== "http:") {
            client.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n");
            return;
          }
          targetHost = parsedUrl.hostname.replace(/^\[|\]$/g, "");
          targetPort = parsedUrl.port.length > 0 ? Number(parsedUrl.port) : 80;
          let effectiveUrl = parsedUrl;
          if (stripTrackingPolicy) {
            const sanitized = sanitizeNavigationUrl(parsedUrl.toString());
            if (sanitized.strippedCount > 0) {
              strippedUrlsCount += 1;
              effectiveUrl = new URL(sanitized.url);
            }
          }
          rewrittenPlainReq = rewritePlainHttpRequest(
            method,
            effectiveUrl,
            httpVersion ?? "HTTP/1.1",
            headerLines.slice(1)
          );
        } else {
          client.end("HTTP/1.1 405 Method Not Allowed\r\n\r\n");
          return;
        }

        if (opts.adBlock?.shouldBlock(targetHost)) {
          client.end(
            "HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: adblock\r\nConnection: close\r\n\r\n"
          );
          return;
        }

        const useDoh = upstreamCfg === "direct" && Boolean(opts.ispBypass?.isDohEnabled());
        const cnameUncloakActive =
          cnameUncloakPolicy ?? opts.adBlock?.isCnameUncloakEnabled() ?? true;
        let dohDetailed: { ips: string[]; cnames: string[] } | undefined;
        let dohFailed = false;
        if (useDoh && opts.ispBypass && net.isIP(targetHost) === 0) {
          try {
            dohDetailed = await opts.ispBypass.resolveHostDetailed(targetHost, opts.dnsLookup);
          } catch {
            dohFailed = true;
          }
          if (clientClosed || client.destroyed) return;
          if (!dohFailed && dohDetailed && cnameUncloakActive && opts.adBlock) {
            for (const cname of dohDetailed.cnames) {
              if (opts.adBlock.shouldBlock(cname)) {
                cnameBlockedCount += 1;
                client.end(
                  "HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: cname-cloaking\r\nConnection: close\r\n\r\n"
                );
                return;
              }
            }
          }
          if (!dohFailed && (!dohDetailed || dohDetailed.ips.length === 0)) {
            dohFailed = true;
            dohDetailed = undefined;
          }
        } else if (
          upstreamCfg === "direct" &&
          cnameUncloakActive &&
          opts.adBlock?.getSnapshot().enabled &&
          net.isIP(targetHost) === 0
        ) {
          // Direct-only CNAME fallback when DoH is off; never run host DNS lookups when proxied.
          const cnameKey = targetHost.toLowerCase();
          const now = Date.now();
          const cachedCnames = cnameCache.get(cnameKey);
          let directCnames: string[];
          if (cachedCnames && cachedCnames.expiresAt > now) {
            directCnames = cachedCnames.cnames;
          } else {
            if (cachedCnames) cnameCache.delete(cnameKey);
            const resolveCnames = opts.cnameLookup ?? ((h: string) => dns.resolveCname(h));
            let cnameTimer: ReturnType<typeof setTimeout> | undefined;
            try {
              directCnames = await Promise.race([
                resolveCnames(targetHost),
                new Promise<string[]>((resolve) => {
                  cnameTimer = setTimeout(() => resolve([]), Math.min(handshakeTimeoutMs, 3000));
                }),
              ]);
            } catch {
              directCnames = [];
            } finally {
              if (cnameTimer !== undefined) clearTimeout(cnameTimer);
            }
            if (cnameCache.size >= 512) {
              const oldest = cnameCache.keys().next().value;
              if (typeof oldest === "string") cnameCache.delete(oldest);
            }
            cnameCache.set(cnameKey, { cnames: directCnames, expiresAt: Date.now() + 60_000 });
          }
          if (clientClosed || client.destroyed) {
            return;
          }
          for (const cname of directCnames) {
            if (opts.adBlock.shouldBlock(cname)) {
              cnameBlockedCount += 1;
              client.end(
                "HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: cname-cloaking\r\nConnection: close\r\n\r\n"
              );
              return;
            }
          }
        }

        const effectiveDnsLookup: SsrfValidationOptions["dnsLookup"] =
          useDoh && dohDetailed ? async () => dohDetailed.ips : opts.dnsLookup;

        const urlHost = targetHost.includes(":") ? `[${targetHost}]` : targetHost;
        const scheme = isConnect ? "https" : "http";
        // Upstream proxy resolves targetHost remotely; skip local host DNS to prevent ISP DNS leaks.
        const ssrf = await validateDestinationUrl(`${scheme}://${urlHost}:${targetPort}/`, {
          allowPrivate: Boolean(opts.allowPrivateTargetForTesting),
          skipDnsResolution: upstreamCfg !== "direct",
          dnsLookup: effectiveDnsLookup,
        });
        if (clientClosed || client.destroyed) return;
        if (!ssrf.allowed) {
          const isTransientDns =
            dohFailed ||
            ssrf.reason === "ssrf_dns_lookup_failed" ||
            ssrf.reason === "ssrf_dns_lookup_empty";
          client.end(
            isTransientDns
              ? "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"
              : "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"
          );
          return;
        }

        const directResolvedIps = ssrf.resolvedIps ?? dohDetailed?.ips;

        let tunnel: { sock: net.Socket; remainder: Buffer };
        if (upstreamCfg === "direct") {
          const directLookup = createPinnedLookup(directResolvedIps ?? []);
          tunnel = await openDirectTunnel(
            targetHost,
            targetPort,
            sockets,
            handshakeTimeoutMs,
            directLookup,
            abortController.signal
          );
        } else if (upstreamCfg.protocol === "socks5") {
          tunnel = await openSocks5Tunnel(
            upstreamCfg,
            targetHost,
            targetPort,
            sockets,
            handshakeTimeoutMs,
            upstreamPinnedLookup,
            abortController.signal
          );
        } else {
          tunnel = await openHttpConnectTunnel(
            upstreamCfg,
            targetHost,
            targetPort,
            sockets,
            handshakeTimeoutMs,
            opts.tlsRejectUnauthorized ?? true,
            upstreamPinnedLookup,
            abortController.signal
          );
        }

        if (clientClosed || client.destroyed) {
          tunnel.sock.destroy();
          return;
        }
        const activeUpstream = tunnel.sock;
        upstreamSock = activeUpstream;
        tunnelEstablished = true;
        client.setNoDelay(true);
        client.setKeepAlive(true, 30_000);
        activeUpstream.setNoDelay(true);
        activeUpstream.setKeepAlive(true, 30_000);
        client.setTimeout(tunnelIdleTimeoutMs, () => client.destroy());
        activeUpstream.setTimeout(tunnelIdleTimeoutMs, () => activeUpstream.destroy());
        activeUpstream.on("end", () => {
          if (!client.destroyed) client.end();
        });
        client.on("end", () => {
          if (!activeUpstream.destroyed) activeUpstream.end();
        });
        activeUpstream.on("close", (hadError) => {
          if (hadError) {
            client.destroy();
          } else if (!client.destroyed) {
            client.end();
          }
        });
        activeUpstream.on("error", () => client.destroy());

        if (isConnect) {
          client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (tunnel.remainder.length > 0) client.write(tunnel.remainder);
          const bypass = opts.ispBypass;
          if (
            upstreamCfg === "direct" &&
            bypass &&
            bypass.isTlsFragmentEnabled() &&
            !shouldBypassTlsFragment(targetHost)
          ) {
            const forwardFirstPayload = async (firstPayload: Buffer) => {
              const parts = splitTlsClientHello(firstPayload, bypass.getFragmentSize());
              if (parts.length > 1) {
                bypass.recordFragmentedHandshake();
                client.pause();
                await writeFragmentedChunks(activeUpstream, parts);
                if (!clientClosed && !client.destroyed && !activeUpstream.destroyed) {
                  client.pipe(activeUpstream);
                  client.resume();
                }
                return;
              }
              if (!activeUpstream.destroyed) {
                activeUpstream.write(firstPayload);
                client.pipe(activeUpstream);
              }
            };
            activeUpstream.pipe(client);
            if (tail.length > 0) {
              await forwardFirstPayload(tail);
            } else {
              client.once("data", (firstChunk) => {
                void forwardFirstPayload(firstChunk).catch(() => {
                  if (!client.destroyed) client.destroy();
                });
              });
            }
            return;
          }
          if (tail.length > 0) activeUpstream.write(tail);
        } else if (rewrittenPlainReq) {
          activeUpstream.write(rewrittenPlainReq);
          if (tail.length > 0) activeUpstream.write(tail);
        }

        client.pipe(activeUpstream);
        activeUpstream.pipe(client);
      } catch {
        if (!clientClosed && !client.destroyed) {
          client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
        }
      }
    };

    client.on("data", onHead);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, listenHost, () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to resolve bound proxy relay port");
  }
  return {
    port: addr.port,
    localProxyUrl: `http://${listenHost}:${addr.port}`,
    updatePrivacyPolicy: (cfg) => {
      if (cfg.cnameUncloakEnabled !== undefined) {
        cnameUncloakPolicy = cfg.cnameUncloakEnabled;
      }
      if (cfg.stripTrackingParams !== undefined) {
        stripTrackingPolicy = cfg.stripTrackingParams;
      }
    },
    getStats: () => {
      const snap = opts.adBlock?.getSnapshot();
      return {
        blockedCount: snap?.blockedCount ?? 0,
        cnameBlockedCount,
        strippedUrlsCount,
        recentBlocked: snap?.recentBlocked ?? [],
        ispBypass: opts.ispBypass?.getSnapshot() ?? null,
      };
    },
    stop: async () => {
      for (const s of sockets) s.destroy();
      sockets.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
