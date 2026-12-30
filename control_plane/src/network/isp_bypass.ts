import dns from "node:dns/promises";
import net from "node:net";

import type { DohMode } from "../config/profile_schema";

export const DOH_PROVIDER_URLS: Readonly<Record<Exclude<DohMode, "off" | "custom">, string>> = {
  cloudflare: "https://1.1.1.1/dns-query",
  google: "https://8.8.8.8/dns-query",
  quad9: "https://9.9.9.9/dns-query",
};

const MAX_DNS_CACHE_ENTRIES = 512;
const DNS_CACHE_TTL_MS = 60_000;
const MIN_DNS_CACHE_TTL_MS = 30_000;
const MAX_DNS_CACHE_TTL_MS = 300_000;
const MAX_DNS_COMPRESSION_JUMPS = 64;
const MAX_DNS_LABELS = 128;

/**
 * Major non-censored global origins where synthetic 2-byte TLS ClientHello
 * fragmentation or local HTTP/1.1 proxy downgrade degrades HTTP/3 QUIC and
 * elevates anti-bot risk scores. Never bypassed when an upstream proxy is set.
 */
export const TLS_FRAGMENT_BYPASS_DOMAINS: readonly string[] = [
  "google.com",
  "gstatic.com",
  "googleapis.com",
  "googleusercontent.com",
  "googlevideo.com",
  "youtube.com",
  "ytimg.com",
  "cloudflare.com",
  "recaptcha.net",
  "apple.com",
  "icloud.com",
  "microsoft.com",
  "live.com",
  "github.com",
  "githubusercontent.com",
];

export const DIRECT_RELAY_TRUSTED_BYPASS_PATTERNS: readonly string[] =
  TLS_FRAGMENT_BYPASS_DOMAINS.flatMap((domain) => [domain, `*.${domain}`]);

export function shouldBypassTlsFragment(host: string): boolean {
  const clean = host.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (clean.length === 0 || net.isIP(clean) !== 0) return false;
  for (const domain of TLS_FRAGMENT_BYPASS_DOMAINS) {
    if (clean === domain || clean.endsWith(`.${domain}`)) {
      return true;
    }
  }
  return false;
}

export interface DnsResolutionResult {
  ips: string[];
  cnames: string[];
}

export interface DnsResolutionResultWithTtl extends DnsResolutionResult {
  minTtlSeconds?: number | undefined;
}

export interface IspBypassConfig {
  dohMode: DohMode;
  dohCustomUrl?: string | undefined;
  tlsFragmentEnabled: boolean;
  tlsFragmentSize?: number | undefined;
}

export interface IspBypassSnapshot {
  dohMode: DohMode;
  dohEndpoint: string | null;
  dohCustomUrl?: string | undefined;
  tlsFragmentEnabled: boolean;
  tlsFragmentSize: number;
  dohQueries: number;
  dohCacheHits: number;
  fragmentedHandshakes: number;
}

export interface DohResolveOptions {
  fetchImpl?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
}

export function resolveDohEndpointUrl(
  mode: DohMode,
  customUrl?: string | undefined
): string | null {
  if (mode === "off") return null;
  if (mode === "custom") {
    const trimmed = typeof customUrl === "string" ? customUrl.trim() : "";
    return trimmed.length > 0 ? trimmed : null;
  }
  return DOH_PROVIDER_URLS[mode];
}

export function buildDnsWireQuery(hostname: string, qtype: 1 | 28): Buffer {
  const clean = hostname.trim().replace(/\.+$/, "");
  if (clean.length === 0 || clean.length > 253) {
    throw new Error(`Invalid hostname for DNS wire query: ${hostname}`);
  }
  const labels = clean.split(".");
  const labelBuffers: Buffer[] = [];
  for (const label of labels) {
    const b = Buffer.from(label, "utf8");
    if (b.length === 0 || b.length > 63) {
      throw new Error(`Invalid DNS label length in hostname: ${hostname}`);
    }
    const lenPrefix = Buffer.alloc(1);
    lenPrefix.writeUInt8(b.length, 0);
    labelBuffers.push(lenPrefix, b);
  }

  const header = Buffer.from([
    0x00, 0x00, // Transaction ID = 0 (RFC 8484 HTTP cacheable)
    0x01, 0x00, // Standard query with Recursion Desired
    0x00, 0x01, // QDCOUNT = 1
    0x00, 0x00, // ANCOUNT = 0
    0x00, 0x00, // NSCOUNT = 0
    0x00, 0x00, // ARCOUNT = 0
  ]);
  const qtypeClass = Buffer.alloc(5);
  qtypeClass.writeUInt8(0x00, 0); // Root terminating label
  qtypeClass.writeUInt16BE(qtype, 1);
  qtypeClass.writeUInt16BE(1, 3); // QCLASS = IN
  return Buffer.concat([header, ...labelBuffers, qtypeClass]);
}

export function decodeDnsName(
  packet: Buffer,
  startOffset: number
): { name: string; nextOffset: number } | null {
  if (startOffset < 12 || startOffset >= packet.length) {
    return null;
  }
  let pos = startOffset;
  let currentSegmentStart = startOffset;
  let nextOffset = -1;
  let jumped = false;
  let jumps = 0;
  const labels: string[] = [];
  let totalLen = 0;

  while (pos < packet.length) {
    const len = packet[pos];
    if (len === undefined) return null;

    if (len === 0) {
      if (!jumped) {
        nextOffset = pos + 1;
      }
      return {
        name: labels.join(".").toLowerCase(),
        nextOffset,
      };
    }

    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= packet.length) return null;
      const b1 = packet[pos + 1];
      if (b1 === undefined) return null;
      const target = ((len & 0x3f) << 8) | b1;
      if (target < 12 || target >= pos || target >= currentSegmentStart) {
        return null;
      }
      jumps += 1;
      if (jumps > MAX_DNS_COMPRESSION_JUMPS) {
        return null;
      }
      if (!jumped) {
        nextOffset = pos + 2;
        jumped = true;
      }
      pos = target;
      currentSegmentStart = target;
      continue;
    }

    if ((len & 0xc0) !== 0) {
      return null;
    }
    if (len > 63 || pos + 1 + len > packet.length) {
      return null;
    }
    labels.push(packet.subarray(pos + 1, pos + 1 + len).toString("utf8"));
    if (labels.length > MAX_DNS_LABELS) {
      return null;
    }
    totalLen += (labels.length > 1 ? 1 : 0) + len;
    if (totalLen > 253) {
      return null;
    }
    pos += 1 + len;
  }

  return null;
}

function formatIpv6Bytes(bytes: Buffer): string {
  const groups: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    groups.push(bytes.readUInt16BE(i * 2).toString(16));
  }
  return groups.join(":");
}

export function parseDnsWireResponseWithTtl(packet: Buffer): DnsResolutionResultWithTtl {
  if (packet.length < 12) return { ips: [], cnames: [] };
  const qdcount = packet.readUInt16BE(4);
  const ancount = packet.readUInt16BE(6);
  let pos = 12;

  for (let q = 0; q < qdcount; q += 1) {
    const qName = decodeDnsName(packet, pos);
    if (!qName || qName.nextOffset + 4 > packet.length) return { ips: [], cnames: [] };
    pos = qName.nextOffset + 4;
  }

  const ips: string[] = [];
  const seenIps = new Set<string>();
  const cnames: string[] = [];
  const seenCnames = new Set<string>();
  let minTtlSeconds: number | undefined;

  for (let a = 0; a < ancount; a += 1) {
    const rrName = decodeDnsName(packet, pos);
    if (!rrName || rrName.nextOffset + 10 > packet.length) {
      return { ips: [], cnames: [] };
    }
    pos = rrName.nextOffset;
    const rrType = packet.readUInt16BE(pos);
    const rrClass = packet.readUInt16BE(pos + 2);
    const rrTtl = packet.readUInt32BE(pos + 4);
    const rdLength = packet.readUInt16BE(pos + 8);
    const rdataStart = pos + 10;
    const rdataEnd = rdataStart + rdLength;
    if (rdataEnd > packet.length) {
      return { ips: [], cnames: [] };
    }

    if (rrClass === 1 && rrType === 1 && rdLength === 4) {
      const b0 = packet[rdataStart];
      const b1 = packet[rdataStart + 1];
      const b2 = packet[rdataStart + 2];
      const b3 = packet[rdataStart + 3];
      if (b0 !== undefined && b1 !== undefined && b2 !== undefined && b3 !== undefined) {
        const ipv4 = `${b0}.${b1}.${b2}.${b3}`;
        if (net.isIPv4(ipv4) && !seenIps.has(ipv4)) {
          seenIps.add(ipv4);
          ips.push(ipv4);
        }
        if (rrTtl > 0) {
          minTtlSeconds = minTtlSeconds === undefined ? rrTtl : Math.min(minTtlSeconds, rrTtl);
        }
      }
    } else if (rrClass === 1 && rrType === 28 && rdLength === 16) {
      const ipv6 = formatIpv6Bytes(packet.subarray(rdataStart, rdataEnd));
      if (net.isIPv6(ipv6) && !seenIps.has(ipv6)) {
        seenIps.add(ipv6);
        ips.push(ipv6);
      }
      if (rrTtl > 0) {
        minTtlSeconds = minTtlSeconds === undefined ? rrTtl : Math.min(minTtlSeconds, rrTtl);
      }
    } else if (rrClass === 1 && rrType === 5) {
      const decodedCname = decodeDnsName(packet, rdataStart);
      if (!decodedCname || decodedCname.nextOffset > rdataEnd || decodedCname.name.length === 0) {
        return { ips: [], cnames: [] };
      }
      const normalized = decodedCname.name.replace(/\.+$/, "").toLowerCase();
      if (normalized.length > 0 && !seenCnames.has(normalized)) {
        seenCnames.add(normalized);
        cnames.push(normalized);
      }
      if (rrTtl > 0) {
        minTtlSeconds = minTtlSeconds === undefined ? rrTtl : Math.min(minTtlSeconds, rrTtl);
      }
    }
    pos = rdataEnd;
  }

  return {
    ips,
    cnames,
    ...(minTtlSeconds !== undefined ? { minTtlSeconds } : {}),
  };
}

export function parseDnsWireResponse(packet: Buffer): DnsResolutionResult {
  const { ips, cnames } = parseDnsWireResponseWithTtl(packet);
  return { ips, cnames };
}

export function parseDnsWireResponseIps(packet: Buffer): string[] {
  return parseDnsWireResponse(packet).ips;
}

export function parseDnsJsonResponseWithTtl(payload: unknown): DnsResolutionResultWithTtl {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ips: [], cnames: [] };
  }
  const answer = (payload as { Answer?: unknown }).Answer;
  if (!Array.isArray(answer)) return { ips: [], cnames: [] };
  const ips: string[] = [];
  const seenIps = new Set<string>();
  const cnames: string[] = [];
  const seenCnames = new Set<string>();
  let minTtlSeconds: number | undefined;

  for (const item of answer) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as { type?: unknown; data?: unknown; TTL?: unknown };
    if (typeof rec.data !== "string") continue;
    const recTtl = typeof rec.TTL === "number" && Number.isFinite(rec.TTL) && rec.TTL > 0 ? Math.trunc(rec.TTL) : undefined;
    if (rec.type === 1 || rec.type === 28) {
      const candidate = rec.data.trim();
      if (net.isIP(candidate) !== 0 && !seenIps.has(candidate)) {
        seenIps.add(candidate);
        ips.push(candidate);
      }
      if (recTtl !== undefined) {
        minTtlSeconds = minTtlSeconds === undefined ? recTtl : Math.min(minTtlSeconds, recTtl);
      }
    } else if (rec.type === 5) {
      const candidate = rec.data.trim().replace(/\.+$/, "").toLowerCase();
      if (candidate.length > 0 && !seenCnames.has(candidate)) {
        seenCnames.add(candidate);
        cnames.push(candidate);
      }
      if (recTtl !== undefined) {
        minTtlSeconds = minTtlSeconds === undefined ? recTtl : Math.min(minTtlSeconds, recTtl);
      }
    }
  }
  return {
    ips,
    cnames,
    ...(minTtlSeconds !== undefined ? { minTtlSeconds } : {}),
  };
}

export function parseDnsJsonResponse(payload: unknown): DnsResolutionResult {
  const { ips, cnames } = parseDnsJsonResponseWithTtl(payload);
  return { ips, cnames };
}

async function queryDohRecordDetailed(
  hostname: string,
  qtype: 1 | 28,
  endpointUrl: string,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<DnsResolutionResultWithTtl> {
  const wire = buildDnsWireQuery(hostname, qtype);
  const b64Url = wire
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const sep = endpointUrl.includes("?") ? "&" : "?";
  const reqUrl = `${endpointUrl}${sep}dns=${b64Url}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(reqUrl, {
      method: "GET",
      headers: {
        Accept: "application/dns-message, application/dns-json",
      },
      redirect: "manual",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`DoH query HTTP ${res.status}`);
    }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("json")) {
      const jsonBody: unknown = await res.json();
      return parseDnsJsonResponseWithTtl(jsonBody);
    }
    const buf = Buffer.from(new Uint8Array(await res.arrayBuffer()));
    return parseDnsWireResponseWithTtl(buf);
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveHostViaDohDetailed(
  hostname: string,
  endpointUrl: string,
  opts: DohResolveOptions = {}
): Promise<DnsResolutionResultWithTtl> {
  const bare = hostname.trim().replace(/^\[|\]$/g, "");
  if (net.isIP(bare) !== 0) return { ips: [bare], cnames: [] };

  const fetchFn = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;

  const v4 = await queryDohRecordDetailed(bare, 1, endpointUrl, fetchFn, timeoutMs);
  if (v4.ips.length > 0) return v4;

  const v6 = await queryDohRecordDetailed(bare, 28, endpointUrl, fetchFn, timeoutMs);
  const cnames = Array.from(new Set([...v4.cnames, ...v6.cnames]));
  return { ips: v6.ips, cnames };
}

export async function resolveHostViaDoh(
  hostname: string,
  endpointUrl: string,
  opts: DohResolveOptions = {}
): Promise<string[]> {
  const res = await resolveHostViaDohDetailed(hostname, endpointUrl, opts);
  return res.ips;
}

export function splitTlsClientHello(chunk: Buffer, firstChunkBytes = 2): Buffer[] {
  // TLS Record Type 0x16 (Handshake) + Handshake Type 0x01 (ClientHello)
  if (chunk.length < 6 || chunk[0] !== 0x16 || chunk[5] !== 0x01) {
    return [chunk];
  }
  const safeFirst = Math.max(1, Math.min(64, Math.trunc(firstChunkBytes), chunk.length - 1));
  const p1 = chunk.subarray(0, safeFirst);
  const rest = chunk.subarray(safeFirst);
  if (rest.length > 40) {
    const mid = Math.min(40, Math.floor(rest.length / 2));
    const p2 = rest.subarray(0, mid);
    const p3 = rest.subarray(mid);
    return [p1, p2, p3];
  }
  return [p1, rest];
}

export async function writeFragmentedChunks(
  sock: net.Socket,
  chunks: readonly Buffer[],
  delayMs = 4
): Promise<void> {
  sock.setNoDelay(true);
  for (let i = 0; i < chunks.length; i += 1) {
    const part = chunks[i];
    if (!part || sock.destroyed) return;
    sock.write(part);
    if (i + 1 < chunks.length && delayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export class IspBypassState {
  private dohMode: DohMode;
  private dohCustomUrl: string | undefined;
  private tlsFragmentEnabled: boolean;
  private tlsFragmentSize: number;
  private readonly fetchImpl: typeof fetch | undefined;
  private dohQueries = 0;
  private dohCacheHits = 0;
  private fragmentedHandshakes = 0;
  private readonly dnsCache = new Map<
    string,
    { ips: string[]; cnames: string[]; expiresAt: number }
  >();
  private readonly inFlight = new Map<string, Promise<DnsResolutionResult>>();

  constructor(
    cfg: IspBypassConfig & { fetchImpl?: typeof fetch | undefined } = {
      dohMode: "off",
      tlsFragmentEnabled: false,
      tlsFragmentSize: 2,
    }
  ) {
    this.dohMode = cfg.dohMode;
    this.dohCustomUrl = cfg.dohCustomUrl;
    this.tlsFragmentEnabled = Boolean(cfg.tlsFragmentEnabled);
    this.tlsFragmentSize = IspBypassState.clampFragmentSize(cfg.tlsFragmentSize);
    this.fetchImpl = cfg.fetchImpl;
  }

  private static clampFragmentSize(size: number | undefined): number {
    if (typeof size !== "number" || !Number.isFinite(size)) return 2;
    return Math.max(1, Math.min(64, Math.trunc(size)));
  }

  configure(cfg: IspBypassConfig): void {
    const prevEndpoint = this.getDohEndpoint();
    this.dohMode = cfg.dohMode;
    this.dohCustomUrl = cfg.dohCustomUrl;
    this.tlsFragmentEnabled = Boolean(cfg.tlsFragmentEnabled);
    this.tlsFragmentSize = IspBypassState.clampFragmentSize(cfg.tlsFragmentSize);
    const nextEndpoint = this.getDohEndpoint();
    if (prevEndpoint !== nextEndpoint) {
      this.dnsCache.clear();
    }
  }

  getDohEndpoint(): string | null {
    return resolveDohEndpointUrl(this.dohMode, this.dohCustomUrl);
  }

  isDohEnabled(): boolean {
    return this.getDohEndpoint() !== null;
  }

  isTlsFragmentEnabled(): boolean {
    return this.tlsFragmentEnabled;
  }

  getFragmentSize(): number {
    return this.tlsFragmentSize;
  }

  recordFragmentedHandshake(): void {
    this.fragmentedHandshakes += 1;
  }

  async resolveHostDetailed(
    host: string,
    fallback?: (host: string) => Promise<string[]>
  ): Promise<DnsResolutionResult> {
    const bare = host.trim().replace(/^\[|\]$/g, "");
    if (net.isIP(bare) !== 0) return { ips: [bare], cnames: [] };

    const endpoint = this.getDohEndpoint();
    if (!endpoint) {
      if (fallback) {
        return { ips: await fallback(bare), cnames: [] };
      }
      const recs = await dns.lookup(bare, { all: true });
      return { ips: recs.map((r) => r.address), cnames: [] };
    }

    const cacheKey = `${endpoint}|${bare.toLowerCase()}`;
    const now = Date.now();
    const cached = this.dnsCache.get(cacheKey);
    if (cached) {
      if (cached.expiresAt > now) {
        this.dohCacheHits += 1;
        return { ips: [...cached.ips], cnames: [...cached.cnames] };
      }
      this.dnsCache.delete(cacheKey);
    }

    const pending = this.inFlight.get(cacheKey);
    if (pending) {
      const shared = await pending;
      return { ips: [...shared.ips], cnames: [...shared.cnames] };
    }

    const queryPromise = (async (): Promise<DnsResolutionResult> => {
      const detailed = await resolveHostViaDohDetailed(bare, endpoint, { fetchImpl: this.fetchImpl });
      this.dohQueries += 1;
      if (detailed.ips.length > 0 || detailed.cnames.length > 0) {
        if (this.dnsCache.size >= MAX_DNS_CACHE_ENTRIES) {
          const oldestKey = this.dnsCache.keys().next().value;
          if (typeof oldestKey === "string") {
            this.dnsCache.delete(oldestKey);
          }
        }
        const ttlMs =
          detailed.minTtlSeconds !== undefined
            ? Math.max(MIN_DNS_CACHE_TTL_MS, Math.min(MAX_DNS_CACHE_TTL_MS, detailed.minTtlSeconds * 1000))
            : DNS_CACHE_TTL_MS;
        this.dnsCache.set(cacheKey, {
          ips: [...detailed.ips],
          cnames: [...detailed.cnames],
          expiresAt: Date.now() + ttlMs,
        });
      }
      return { ips: detailed.ips, cnames: detailed.cnames };
    })();

    this.inFlight.set(cacheKey, queryPromise);
    try {
      const detailed = await queryPromise;
      return { ips: [...detailed.ips], cnames: [...detailed.cnames] };
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }

  getSnapshot(): IspBypassSnapshot {
    return {
      dohMode: this.dohMode,
      dohEndpoint: this.getDohEndpoint(),
      ...(this.dohCustomUrl !== undefined ? { dohCustomUrl: this.dohCustomUrl } : {}),
      tlsFragmentEnabled: this.tlsFragmentEnabled,
      tlsFragmentSize: this.tlsFragmentSize,
      dohQueries: this.dohQueries,
      dohCacheHits: this.dohCacheHits,
      fragmentedHandshakes: this.fragmentedHandshakes,
    };
  }
}
