import dns from "node:dns/promises";
import net from "node:net";

export interface SsrfValidationOptions {
  allowPrivate?: boolean | undefined;
  allowFile?: boolean | undefined;
  skipDnsResolution?: boolean | undefined;
  dnsLookup?: ((host: string) => Promise<string[]>) | undefined;
}

export interface SsrfValidationResult {
  allowed: boolean;
  reason: string;
  host: string;
  port: number;
  resolvedIps?: string[] | undefined;
}

function parseFlexiblePart(tok: string): number | null {
  if (tok.length === 0) return null;
  let val = 0;
  if (/^0x[0-9a-f]+$/i.test(tok)) {
    val = Number.parseInt(tok.slice(2), 16);
  } else if (/^0[0-7]+$/.test(tok)) {
    val = Number.parseInt(tok, 8);
  } else if (/^\d+$/.test(tok)) {
    val = Number.parseInt(tok, 10);
  } else {
    return null;
  }
  return Number.isSafeInteger(val) && val >= 0 ? val : null;
}

export function parseFlexibleIpv4U32(raw: string): number | null {
  const s = raw.trim().replace(/^\[|\]$/g, "");
  if (s.length === 0 || s.includes(":")) return null;
  const parts = s.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    const parsed = parseFlexiblePart(part);
    if (parsed === null) return null;
    nums.push(parsed);
  }
  if (nums.length === 1) {
    const v = nums[0];
    return v !== undefined && v <= 0xffffffff ? v >>> 0 : null;
  }
  for (let i = 0; i < nums.length - 1; i += 1) {
    const n = nums[i];
    if (n === undefined || n > 255) return null;
  }
  const n0 = nums[0];
  const last = nums[nums.length - 1];
  if (n0 === undefined || last === undefined) return null;
  if (nums.length === 2) {
    if (last > 0xffffff) return null;
    return (((n0 & 0xff) << 24) | (last & 0xffffff)) >>> 0;
  }
  const n1 = nums[1];
  if (n1 === undefined) return null;
  if (nums.length === 3) {
    if (last > 0xffff) return null;
    return (((n0 & 0xff) << 24) | ((n1 & 0xff) << 16) | (last & 0xffff)) >>> 0;
  }
  const n2 = nums[2];
  if (n2 === undefined || last > 255) return null;
  return (
    (((n0 & 0xff) << 24) |
      ((n1 & 0xff) << 16) |
      ((n2 & 0xff) << 8) |
      (last & 0xff)) >>>
    0
  );
}

export function isForbiddenIpv4U32(ip: number): boolean {
  const b0 = (ip >>> 24) & 0xff;
  const b1 = (ip >>> 16) & 0xff;
  const b2 = (ip >>> 8) & 0xff;
  const b3 = ip & 0xff;

  if (b0 === 0 || b0 === 127 || b0 === 10) return true;
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true; // CGNAT 100.64.0.0/10
  if (b0 === 169 && b1 === 254) return true; // Link-local
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // RFC1918
  if (b0 === 192 && b1 === 168) return true; // RFC1918
  if (b0 === 192 && b1 === 88 && b2 === 99) return true; // 6to4 relay
  if (b0 === 192 && b1 === 0 && b2 === 0 && b3 !== 9 && b3 !== 10) return true;
  if (b0 === 192 && b1 === 0 && b2 === 2) return true; // TEST-NET-1
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true; // Benchmarking
  if (b0 === 198 && b1 === 51 && b2 === 100) return true; // TEST-NET-2
  if (b0 === 203 && b1 === 0 && b2 === 113) return true; // TEST-NET-3
  if (b0 >= 224) return true; // Multicast & Reserved
  return false;
}

function parseIpv6Bytes(raw: string): Uint8Array | null {
  let clean = raw.trim().replace(/^\[|\]$/g, "");
  const zoneIdx = clean.indexOf("%");
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx);
  if (!clean.includes(":")) return null;

  const pieces = clean.split("::");
  if (pieces.length > 2) return null;

  const parseHalf = (half: string): number[] | null => {
    if (half.length === 0) return [];
    const tokens = half.split(":");
    const words: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (tok === undefined || tok.length === 0) return null;
      if (i === tokens.length - 1 && tok.includes(".")) {
        const ip4 = parseFlexibleIpv4U32(tok);
        if (ip4 === null) return null;
        words.push((ip4 >>> 16) & 0xffff, ip4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(tok)) return null;
        words.push(Number.parseInt(tok, 16));
      }
    }
    return words;
  };

  const left = parseHalf(pieces[0] ?? "");
  const right = pieces.length === 2 ? parseHalf(pieces[1] ?? "") : [];
  if (left === null || right === null) return null;

  const fullWords = new Uint16Array(8);
  if (pieces.length === 1) {
    if (left.length !== 8) return null;
    for (let i = 0; i < 8; i += 1) {
      fullWords[i] = left[i] ?? 0;
    }
  } else {
    if (left.length + right.length >= 8) return null;
    const zeroCount = 8 - left.length - right.length;
    for (let i = 0; i < left.length; i += 1) {
      fullWords[i] = left[i] ?? 0;
    }
    for (let i = 0; i < right.length; i += 1) {
      fullWords[left.length + zeroCount + i] = right[i] ?? 0;
    }
  }

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    const word = fullWords[i] ?? 0;
    bytes[i * 2] = (word >>> 8) & 0xff;
    bytes[i * 2 + 1] = word & 0xff;
  }
  return bytes;
}

function readU32BE(b: Uint8Array, off: number): number {
  const b0 = b[off] ?? 0;
  const b1 = b[off + 1] ?? 0;
  const b2 = b[off + 2] ?? 0;
  const b3 = b[off + 3] ?? 0;
  return (((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0);
}

function isForbiddenIpv6Bytes(b: Uint8Array): boolean {
  let first15Zero = true;
  for (let i = 0; i < 15; i += 1) {
    if (b[i] !== 0) {
      first15Zero = false;
      break;
    }
  }
  if (first15Zero && (b[15] === 0 || b[15] === 1)) return true; // :: / ::1
  if (((b[0] ?? 0) & 0xfe) === 0xfc) return true; // ULA fc00::/7
  if (b[0] === 0xfe && ((b[1] ?? 0) & 0xc0) === 0x80) return true; // Link-local fe80::/10
  if (b[0] === 0xff) return true; // Multicast
  // Discard 0100::/64
  if (
    b[0] === 0x01 &&
    b[1] === 0 &&
    b[2] === 0 &&
    b[3] === 0 &&
    b[4] === 0 &&
    b[5] === 0 &&
    b[6] === 0 &&
    b[7] === 0
  ) {
    return true;
  }
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // RFC3849 2001:db8::/32
  if (b[0] === 0x3f && b[1] === 0xff && ((b[2] ?? 0) & 0xf0) === 0x00) return true; // 3fff::/20

  // ::ffff:0:0/96 or ::/96
  let first80Zero = true;
  for (let i = 0; i < 10; i += 1) {
    if (b[i] !== 0) {
      first80Zero = false;
      break;
    }
  }
  if (first80Zero && ((b[10] === 0xff && b[11] === 0xff) || (b[10] === 0 && b[11] === 0))) {
    return isForbiddenIpv4U32(readU32BE(b, 12));
  }
  // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) {
    const nat64WellKnown =
      b[4] === 0 &&
      b[5] === 0 &&
      b[6] === 0 &&
      b[7] === 0 &&
      b[8] === 0 &&
      b[9] === 0 &&
      b[10] === 0 &&
      b[11] === 0;
    const nat64Local = b[4] === 0 && b[5] === 1;
    if (nat64WellKnown || nat64Local) {
      return isForbiddenIpv4U32(readU32BE(b, 12));
    }
  }
  // 6to4 2002::/16
  if (b[0] === 0x20 && b[1] === 0x02) {
    return isForbiddenIpv4U32(readU32BE(b, 2));
  }
  // Teredo 2001:0000::/32
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) {
    const serverV4 = readU32BE(b, 4);
    const clientV4 = (~readU32BE(b, 12)) >>> 0;
    return isForbiddenIpv4U32(serverV4) || isForbiddenIpv4U32(clientV4);
  }
  return false;
}

export function isForbiddenIp(ipOrHost: string): boolean {
  let clean = ipOrHost.trim();
  if (clean.startsWith("[")) {
    const closeIdx = clean.indexOf("]");
    if (closeIdx <= 1) return false;
    const rest = clean.slice(closeIdx + 1);
    if (rest.length > 0 && !/^:\d+$/.test(rest)) return false;
    clean = clean.slice(1, closeIdx);
  } else {
    if (clean.includes("[") || clean.includes("]")) return false;
    const firstColon = clean.indexOf(":");
    if (firstColon !== -1 && clean.indexOf(":", firstColon + 1) === -1) {
      clean = clean.slice(0, firstColon);
    }
    clean = clean.replace(/\.+$/, "");
  }
  if (clean.length === 0) return false;
  if (clean.includes(":")) {
    const ip6 = parseIpv6Bytes(clean);
    return ip6 !== null && isForbiddenIpv6Bytes(ip6);
  }
  const ip4 = parseFlexibleIpv4U32(clean);
  return ip4 !== null && isForbiddenIpv4U32(ip4);
}

export function isLocalhostName(host: string): boolean {
  const low = host.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  return low === "localhost" || low.endsWith(".localhost") || low === "localhost.localdomain";
}

export async function validateDestinationUrl(
  urlStr: string,
  opts: SsrfValidationOptions = {}
): Promise<SsrfValidationResult> {
  if (/[\x00-\x1f\x7f\\]/.test(urlStr)) {
    return { allowed: false, reason: "invalid_url", host: "", port: 0 };
  }
  const trimmed = urlStr.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: "invalid_url", host: "", port: 0 };
  }

  const proto = parsed.protocol.toLowerCase();
  if (proto === "file:") {
    return {
      allowed: Boolean(opts.allowFile),
      reason: opts.allowFile ? "" : "file_access_disabled",
      host: "",
      port: 0,
    };
  }
  if (proto !== "http:" && proto !== "https:" && proto !== "ws:" && proto !== "wss:") {
    return { allowed: false, reason: "unsupported_scheme", host: "", port: 0 };
  }

  const host = parsed.hostname;
  const bare = host.replace(/^\[|\]$/g, "");
  const defaultPort = proto === "https:" || proto === "wss:" ? 443 : 80;
  const port = parsed.port.length > 0 ? Number(parsed.port) : defaultPort;

  let resolvedIps: string[] | undefined;
  if (!opts.allowPrivate) {
    if (isLocalhostName(bare) || isForbiddenIp(bare)) {
      return { allowed: false, reason: "ssrf_forbidden_host", host: bare, port };
    }
    if (net.isIP(bare) !== 0) {
      resolvedIps = [bare];
    } else if (!opts.skipDnsResolution) {
      const lookupFn =
        opts.dnsLookup ??
        (async (h: string) => {
          const recs = await dns.lookup(h, { all: true });
          return recs.map((r) => r.address);
        });
      try {
        const ips = await lookupFn(bare);
        if (ips.length === 0) {
          return { allowed: false, reason: "ssrf_dns_lookup_empty", host: bare, port };
        }
        for (const ip of ips) {
          if (ip.length === 0 || isForbiddenIp(ip) || isLocalhostName(ip)) {
            return { allowed: false, reason: "ssrf_forbidden_dns_ip", host: bare, port };
          }
        }
        resolvedIps = [...ips];
      } catch {
        return { allowed: false, reason: "ssrf_dns_lookup_failed", host: bare, port };
      }
    }
  } else if (net.isIP(bare) !== 0) {
    resolvedIps = [bare];
  }

  return {
    allowed: true,
    reason: "",
    host: bare,
    port,
    ...(resolvedIps !== undefined ? { resolvedIps } : {}),
  };
}
