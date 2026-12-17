import net from "node:net";
import tls from "node:tls";
import { resolveLocaleForCountry, validateIanaTimezone, type CountryLocaleSpec } from "../config/locale_tzdata";
import {
  isForbiddenIp,
  isLocalhostName,
  validateDestinationUrl,
  type SsrfValidationOptions,
} from "./ssrf_policy";

export type GeoIpFetchFn = (url: string) => Promise<string | null>;

export interface GeoIpPollOutcome {
  status: "updated" | "unchanged" | "probe_failed" | "geo_failed";
  ip: string;
  countryCode: string;
  timezoneId: string;
  locale?: CountryLocaleSpec | undefined;
}

export interface TwoStageGeoIpOptions {
  ssrfOpts?: SsrfValidationOptions | undefined;
  isProxied?: boolean | undefined;
}

export interface ProxyRoutedGeoIpFetchOptions {
  allowPrivateForTesting?: boolean | undefined;
  tlsRejectUnauthorized?: boolean | undefined;
  timeoutMs?: number | undefined;
}

function decodeChunkedBody(raw: Buffer): string {
  const parts: Buffer[] = [];
  let offset = 0;
  while (offset < raw.length) {
    const crlf = raw.indexOf("\r\n", offset);
    if (crlf === -1) break;
    const sizeHex = raw.subarray(offset, crlf).toString("utf8").split(";")[0]?.trim() ?? "";
    const chunkSize = Number.parseInt(sizeHex, 16);
    if (!Number.isFinite(chunkSize) || chunkSize < 0) break;
    if (chunkSize === 0) break;
    const start = crlf + 2;
    const end = start + chunkSize;
    if (end > raw.length) {
      parts.push(raw.subarray(start));
      break;
    }
    parts.push(raw.subarray(start, end));
    offset = end + 2;
  }
  return Buffer.concat(parts).toString("utf8");
}

export function createProxyRoutedGeoIpFetch(
  relayUrl: string,
  optsOrAllowPrivate: ProxyRoutedGeoIpFetchOptions | boolean = false
): GeoIpFetchFn {
  const opts: ProxyRoutedGeoIpFetchOptions =
    typeof optsOrAllowPrivate === "boolean"
      ? { allowPrivateForTesting: optsOrAllowPrivate }
      : optsOrAllowPrivate;
  const allowPrivate = Boolean(opts.allowPrivateForTesting);
  const tlsRejectUnauthorized = opts.tlsRejectUnauthorized ?? true;
  const timeoutMs = opts.timeoutMs ?? 10_000;

  let parsedRelay: URL;
  try {
    parsedRelay = new URL(relayUrl.trim());
  } catch {
    throw new Error(`Invalid relayUrl for proxy-routed GeoIP: ${relayUrl}`);
  }
  if (parsedRelay.protocol.toLowerCase() !== "http:") {
    throw new Error(`relayUrl must use http:// loopback relay: ${parsedRelay.protocol}`);
  }
  const relayHost = parsedRelay.hostname.replace(/^\[|\]$/g, "");
  if (relayHost !== "127.0.0.1" && relayHost !== "::1") {
    throw new Error(`relayUrl must target loopback 127.0.0.1 or ::1: ${relayHost}`);
  }
  const relayPort = Number(parsedRelay.port);
  if (!Number.isInteger(relayPort) || relayPort < 1 || relayPort > 65535) {
    throw new Error(`Invalid relayUrl port: ${parsedRelay.port}`);
  }

  return async (targetUrl: string): Promise<string | null> => {
    let parsedTarget: URL;
    try {
      parsedTarget = new URL(targetUrl);
    } catch {
      return null;
    }
    const proto = parsedTarget.protocol.toLowerCase();
    if (proto !== "https:" && !(allowPrivate && proto === "http:")) {
      return null;
    }
    const targetHost = parsedTarget.hostname.replace(/^\[|\]$/g, "");
    if (!allowPrivate && (isLocalhostName(targetHost) || isForbiddenIp(targetHost))) {
      return null;
    }
    const defaultPort = proto === "https:" ? 443 : 80;
    const targetPort = parsedTarget.port.length > 0 ? Number(parsedTarget.port) : defaultPort;
    if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
      return null;
    }
    const hostHeader = targetHost.includes(":")
      ? `[${targetHost}]:${targetPort}`
      : `${targetHost}:${targetPort}`;
    const hostHdrLine =
      parsedTarget.port.length > 0 ? hostHeader : targetHost.includes(":") ? `[${targetHost}]` : targetHost;
    const reqTarget = `${parsedTarget.pathname || "/"}${parsedTarget.search}`;

    return new Promise<string | null>((resolve) => {
      let settled = false;
      const done = (val: string | null) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };

      const rawSock = net.connect({ host: relayHost, port: relayPort });
      let activeSock: net.Socket = rawSock;
      rawSock.setTimeout(timeoutMs, () => {
        activeSock.destroy();
        rawSock.destroy();
        done(null);
      });
      rawSock.once("error", () => done(null));

      rawSock.once("connect", () => {
        rawSock.write(`CONNECT ${hostHeader} HTTP/1.1\r\nHost: ${hostHeader}\r\n\r\n`);
        let hsAcc = Buffer.alloc(0);
        const onConnectResp = (chunk: Buffer) => {
          hsAcc = Buffer.concat([hsAcc, chunk]);
          if (hsAcc.length > 16384) {
            rawSock.destroy();
            done(null);
            return;
          }
          const hdrEnd = hsAcc.indexOf("\r\n\r\n");
          if (hdrEnd === -1) return;
          rawSock.off("data", onConnectResp);

          const statusLine = hsAcc.subarray(0, hdrEnd).toString("utf8").split("\r\n")[0] ?? "";
          if (!/^HTTP\/\d\.\d 200(?:\s|$)/.test(statusLine)) {
            rawSock.destroy();
            done(null);
            return;
          }
          const remainder = hsAcc.subarray(hdrEnd + 4);
          if (remainder.length > 0 && typeof rawSock.unshift === "function") {
            rawSock.unshift(remainder);
          }

          const sendHttpOverSock = (streamSock: net.Socket) => {
            activeSock = streamSock;
            streamSock.setTimeout(timeoutMs, () => {
              streamSock.destroy();
              done(null);
            });
            streamSock.once("error", () => done(null));
            const respChunks: Buffer[] = [];
            let totalBytes = 0;
            streamSock.on("data", (d) => {
              totalBytes += d.length;
              if (totalBytes > 262_144) {
                streamSock.destroy();
                done(null);
                return;
              }
              respChunks.push(d);
            });
            streamSock.once("close", () => {
              const full = Buffer.concat(respChunks);
              const splitIdx = full.indexOf("\r\n\r\n");
              if (splitIdx === -1) {
                done(null);
                return;
              }
              const headText = full.subarray(0, splitIdx).toString("utf8");
              const lines = headText.split("\r\n");
              const respStatus = lines[0] ?? "";
              const m = respStatus.match(/^HTTP\/\d\.\d\s+(\d{3})/);
              const code = m ? Number(m[1]) : 0;
              if (code < 200 || code >= 300) {
                done(null);
                return;
              }
              const isChunked = lines.some((l) =>
                l.toLowerCase().includes("transfer-encoding:") && l.toLowerCase().includes("chunked")
              );
              const rawBody = full.subarray(splitIdx + 4);
              const bodyText = isChunked ? decodeChunkedBody(rawBody) : rawBody.toString("utf8");
              done(bodyText.trim());
            });

            streamSock.write(
              `GET ${reqTarget} HTTP/1.1\r\nHost: ${hostHdrLine}\r\nAccept: application/json, text/plain\r\nConnection: close\r\n\r\n`
            );
          };

          if (proto === "https:") {
            const tlsSock = tls.connect(
              {
                socket: rawSock,
                servername: net.isIP(targetHost) === 0 ? targetHost : undefined,
                rejectUnauthorized: tlsRejectUnauthorized,
              },
              () => sendHttpOverSock(tlsSock)
            );
            tlsSock.once("error", () => {
              tlsSock.destroy();
              done(null);
            });
          } else {
            sendHttpOverSock(rawSock);
          }
        };
        rawSock.on("data", onConnectResp);
      });
    });
  };
}

export class TwoStageGeoIpResolver {
  private currentIp = "";
  private currentCountry = "";
  private currentTimezone = "";
  private phase1Failures = 0;
  private phase2Failures = 0;
  private circuitOpen = false;

  constructor(
    private readonly fetchText: GeoIpFetchFn,
    private readonly options: TwoStageGeoIpOptions = {}
  ) {}

  private effectiveSsrfOpts(): SsrfValidationOptions {
    const base = this.options.ssrfOpts ?? {};
    if (this.options.isProxied && !base.dnsLookup) {
      return {
        ...base,
        dnsLookup: async () => ["93.184.216.34"],
      };
    }
    return base;
  }

  isCircuitOpen(): boolean {
    return this.circuitOpen;
  }

  phaseTwoFailures(): number {
    return this.phase2Failures;
  }

  currentIntervalSeconds(): number {
    if (this.circuitOpen || this.phase2Failures >= 8) return 60;
    if (this.phase2Failures >= 4) return 30;
    return 15;
  }

  private async probeIp(): Promise<string | null> {
    const endpoints = ["https://api.ipify.org", "https://icanhazip.com"];
    const ssrfOpts = this.effectiveSsrfOpts();
    for (const ep of endpoints) {
      const check = await validateDestinationUrl(ep, ssrfOpts);
      if (!check.allowed) continue;
      const body = await this.fetchText(ep);
      if (!body) continue;
      const candidate = body.trim();
      if (net.isIP(candidate) !== 0 && !isForbiddenIp(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private async resolveMetadata(): Promise<{ countryCode: string; timezoneId: string } | null> {
    const endpoints = [
      "https://get.geojs.io/v1/ip/geo.json",
      "https://ipinfo.io/json",
    ];
    const ssrfOpts = this.effectiveSsrfOpts();
    for (const ep of endpoints) {
      const check = await validateDestinationUrl(ep, ssrfOpts);
      if (!check.allowed) continue;
      const raw = await this.fetchText(ep);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
        const data = parsed as Record<string, unknown>;
        const ccRaw = data.countryCode ?? data.country_code ?? data.country;
        const tzRaw = data.timezone;
        const countryCode = typeof ccRaw === "string" ? ccRaw.trim().toUpperCase() : "";
        const timezoneId = typeof tzRaw === "string" ? tzRaw.trim() : "";
        if (/^[A-Z]{2}$/.test(countryCode) && validateIanaTimezone(timezoneId)) {
          return { countryCode, timezoneId };
        }
      } catch {
        // try fallback provider
      }
    }
    return null;
  }

  async pollOnce(): Promise<GeoIpPollOutcome> {
    const ip = await this.probeIp();
    if (!ip) {
      this.phase1Failures += 1;
      if (this.phase1Failures >= 4) this.circuitOpen = true;
      return {
        status: "probe_failed",
        ip: this.currentIp,
        countryCode: this.currentCountry,
        timezoneId: this.currentTimezone,
      };
    }

    this.phase1Failures = 0;
    this.circuitOpen = false;

    if (ip === this.currentIp && this.currentTimezone.length > 0) {
      return {
        status: "unchanged",
        ip: this.currentIp,
        countryCode: this.currentCountry,
        timezoneId: this.currentTimezone,
        locale: resolveLocaleForCountry(this.currentCountry),
      };
    }

    const meta = await this.resolveMetadata();
    if (!meta) {
      this.phase2Failures += 1;
      return {
        status: "geo_failed",
        ip,
        countryCode: this.currentCountry,
        timezoneId: this.currentTimezone,
      };
    }

    this.phase2Failures = 0;
    this.currentIp = ip;
    this.currentCountry = meta.countryCode;
    this.currentTimezone = meta.timezoneId;
    return {
      status: "updated",
      ip,
      countryCode: meta.countryCode,
      timezoneId: meta.timezoneId,
      locale: resolveLocaleForCountry(meta.countryCode),
    };
  }
}
