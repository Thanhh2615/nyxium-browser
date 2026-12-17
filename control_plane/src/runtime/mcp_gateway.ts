import { coerceFiniteNumber, type NyxiumProfile, type UpstreamProxy } from "../config/profile_schema";
import { attestFingerprintCoherence } from "../fingerprint/attestation";
import { formatUpstreamProxyUrl, redactProxyUrl } from "../network/rotating_proxy";
import { validateDestinationUrl } from "../network/ssrf_policy";
import { constantTimeTokenMatch, extractBearerHeader } from "./cdp_client";
import {
  buildNyxiumLaunchSpec,
  validateLoopbackRelayUrl,
  validateSafeUserDataRoot,
} from "./launcher";
import type { ProfileStore } from "./profile_store";

export interface RpcRequest {
  id: string | number;
  method: string;
  params?: unknown;
}

export interface RpcResponse {
  id: string | number;
  status: 200 | 400 | 401 | 403 | 404 | 409;
  result?: unknown;
  error?: { code: string; message: string };
}

function asObj(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function parseOptionalFiniteNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") {
    const trimmed = v.trim();
    if (trimmed.length === 0) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

export interface RedactedMcpProxy {
  protocol: UpstreamProxy["protocol"];
  host: string;
  port: number;
  username?: string | undefined;
  hasPassword: boolean;
  rotationUrl?: string | undefined;
  redactedUrl: string;
}

export interface RedactedMcpProfile extends Omit<NyxiumProfile, "proxy"> {
  proxy?: RedactedMcpProxy | undefined;
}

/**
 * Strips raw proxy secrets from a profile before returning it over MCP RPC.
 */
export function redactProfileForMcp(profile: NyxiumProfile): RedactedMcpProfile {
  const { proxy, ...rest } = profile;
  if (!proxy) {
    return { ...rest };
  }
  const { protocol, host, port, username, password, rotationUrl } = proxy;
  return {
    ...rest,
    proxy: {
      protocol,
      host,
      port,
      ...(username ? { username } : {}),
      hasPassword: Boolean(password),
      ...(rotationUrl ? { rotationUrl } : {}),
      redactedUrl: redactProxyUrl(formatUpstreamProxyUrl(proxy, true)),
    },
  };
}

export class NyxiumMcpGateway {
  constructor(
    private readonly store: ProfileStore,
    private readonly bearerToken: string,
    private readonly allowedOrigins: readonly string[] = []
  ) {
    if (bearerToken.length < 32) {
      throw new Error("NyxiumMcpGateway requires bearerToken >= 32 chars");
    }
  }

  async handleRpc(authHeader: string, req: RpcRequest, origin?: string): Promise<RpcResponse> {
    const provided = extractBearerHeader(authHeader);
    if (!constantTimeTokenMatch(provided, this.bearerToken)) {
      return {
        id: req.id,
        status: 401,
        error: { code: "UNAUTHORIZED", message: "Invalid or missing MCP bearer token" },
      };
    }
    const originOk =
      this.allowedOrigins.length > 0
        ? origin !== undefined && origin.length > 0 && this.allowedOrigins.includes(origin)
        : origin === undefined || origin.length === 0;
    if (!originOk) {
      return {
        id: req.id,
        status: 403,
        error: { code: "FORBIDDEN_ORIGIN", message: "Origin not permitted for MCP loopback access" },
      };
    }

    const params = asObj(req.params);
    try {
      switch (req.method) {
        case "nyxium.profile.list": {
          const rawLimit = parseOptionalFiniteNumber(params.limit);
          const rawOffset = parseOptionalFiniteNumber(params.offset);
          const page = this.store.listProfiles({
            limit: rawLimit,
            offset: rawOffset,
          });
          return {
            id: req.id,
            status: 200,
            result: {
              ...page,
              items: page.items.map(redactProfileForMcp),
            },
          };
        }
        case "nyxium.profile.create": {
          const saved = this.store.upsertProfile(req.params, "mcp_create");
          return { id: req.id, status: 200, result: redactProfileForMcp(saved) };
        }
        case "nyxium.profile.get": {
          const id = typeof params.id === "string" ? params.id : "";
          const found = this.store.getProfile(id);
          if (!found) {
            return {
              id: req.id,
              status: 404,
              error: { code: "NOT_FOUND", message: `Profile "${id}" not found` },
            };
          }
          return { id: req.id, status: 200, result: redactProfileForMcp(found) };
        }
        case "nyxium.profile.delete": {
          const id = typeof params.id === "string" ? params.id : "";
          const deleted = this.store.deleteProfile(id);
          return deleted
            ? { id: req.id, status: 200, result: { deleted: true, id } }
            : {
                id: req.id,
                status: 404,
                error: { code: "NOT_FOUND", message: `Profile "${id}" not found` },
              };
        }
        case "nyxium.profile.attest": {
          const id = typeof params.id === "string" ? params.id : "";
          const profile = this.store.getProfile(id);
          if (!profile) {
            return {
              id: req.id,
              status: 404,
              error: { code: "NOT_FOUND", message: `Profile "${id}" not found` },
            };
          }
          return { id: req.id, status: 200, result: attestFingerprintCoherence(profile) };
        }
        case "nyxium.profile.launch_plan": {
          const id = typeof params.id === "string" ? params.id : "";
          const rawRoot = typeof params.userDataRoot === "string" ? params.userDataRoot : "";
          const ipcToken = typeof params.ipcToken === "string" ? params.ipcToken.trim() : "";
          if (!rawRoot.trim() || !ipcToken) {
            return {
              id: req.id,
              status: 400,
              error: {
                code: "VALIDATION_ERROR",
                message: "launch_plan requires non-empty userDataRoot and ipcToken",
              },
            };
          }
          const userDataRoot = validateSafeUserDataRoot(rawRoot);
          const ipcPort =
            params.ipcPort === undefined
              ? 41234
              : coerceFiniteNumber(params.ipcPort, "ipcPort", 1, 65535);
          if (!Number.isInteger(ipcPort)) {
            throw new Error(`ipcPort must be an integer in [1, 65535]: ${String(ipcPort)}`);
          }
          let proxyRelayUrl: string | undefined;
          if (params.proxyRelayUrl !== undefined) {
            if (typeof params.proxyRelayUrl !== "string") {
              throw new Error("proxyRelayUrl must be a string");
            }
            proxyRelayUrl = validateLoopbackRelayUrl(params.proxyRelayUrl);
          }

          const profile = this.store.getProfile(id);
          if (!profile) {
            return {
              id: req.id,
              status: 404,
              error: { code: "NOT_FOUND", message: `Profile "${id}" not found` },
            };
          }
          const spec = buildNyxiumLaunchSpec(profile, {
            userDataRoot,
            ipcPort,
            ipcToken,
            proxyRelayUrl,
          });
          return { id: req.id, status: 200, result: spec };
        }
        case "nyxium.ssrf.check": {
          const url = typeof params.url === "string" ? params.url : "";
          const verdict = await validateDestinationUrl(url);
          return { id: req.id, status: 200, result: verdict };
        }
        case "nyxium.network.redact_proxy": {
          const url = typeof params.url === "string" ? params.url : "";
          return { id: req.id, status: 200, result: { redacted: redactProxyUrl(url) } };
        }
        default:
          return {
            id: req.id,
            status: 400,
            error: { code: "UNKNOWN_METHOD", message: `Unknown MCP method "${req.method}"` },
          };
      }
    } catch (err) {
      return {
        id: req.id,
        status: 400,
        error: {
          code: "VALIDATION_ERROR",
          message: err instanceof Error ? err.message : "Invalid RPC parameters",
        },
      };
    }
  }
}
