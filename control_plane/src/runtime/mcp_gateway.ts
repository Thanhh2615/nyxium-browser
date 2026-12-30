import { coerceFiniteNumber, type NyxiumProfile, type UpstreamProxy } from "../config/profile_schema";
import { attestFingerprintCoherence } from "../fingerprint/attestation";
import { formatUpstreamProxyUrl, redactProxyUrl } from "../network/rotating_proxy";
import { validateDestinationUrl } from "../network/ssrf_policy";
import { buildPresetOrMergedProfile } from "../ui/profile_serializer";
import { listRuntimeCatalog } from "./browser_runtimes";
import { constantTimeTokenMatch, extractBearerHeader } from "./cdp_client";
import type { ExtensionStore } from "./extension_store";
import {
  buildNyxiumLaunchSpec,
  validateLoopbackRelayUrl,
  validateSafeUserDataRoot,
} from "./launcher";
import type { NyxiumProcessOrchestrator } from "./process_orchestrator";
import { ProfileInTrashError, type ProfileStore } from "./profile_store";
import type { ProxyToolsService } from "./proxy_tools";
import type { SchedulerService } from "./scheduler";
import type { ScriptService } from "./scripts_runtime";
import { generateTotp } from "./totp";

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

export interface RedactedMcpProfile
  extends Omit<NyxiumProfile, "proxy" | "password" | "emailPassword" | "totpSecret"> {
  proxy?: RedactedMcpProxy | undefined;
  hasPassword: boolean;
  hasEmailPassword: boolean;
  hasTotp: boolean;
}

/**
 * Strips raw proxy, account password, email password, and TOTP secrets before returning over MCP RPC.
 */
export function redactProfileForMcp(profile: NyxiumProfile): RedactedMcpProfile {
  const { proxy, password, emailPassword, totpSecret, ...rest } = profile;
  const base: RedactedMcpProfile = {
    ...rest,
    hasPassword: Boolean(password),
    hasEmailPassword: Boolean(emailPassword),
    hasTotp: Boolean(totpSecret),
  };
  if (!proxy) {
    return base;
  }
  const { protocol, host, port, username, password: proxyPassword, rotationUrl } = proxy;
  return {
    ...base,
    proxy: {
      protocol,
      host,
      port,
      ...(username ? { username } : {}),
      hasPassword: Boolean(proxyPassword),
      ...(rotationUrl ? { rotationUrl } : {}),
      redactedUrl: redactProxyUrl(formatUpstreamProxyUrl(proxy, true)),
    },
  };
}

export class NyxiumMcpGateway {
  constructor(
    private readonly store: ProfileStore,
    private readonly bearerToken: string,
    private readonly allowedOrigins: readonly string[] = [],
    private readonly services?: AgentMcpServices
  ) {
    if (bearerToken.length < 32) {
      throw new Error("NyxiumMcpGateway requires bearerToken >= 32 chars");
    }
  }

  async handleAgentMethod(method: string, params: unknown): Promise<unknown> {
    if (!this.services) throw new Error("Agent MCP services are not configured");
    return dispatchAgentMcpMethod(this.services, method, params);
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
          if (this.services && isAgentMcpMethod(req.method)) {
            try {
              const result = await dispatchAgentMcpMethod(this.services, req.method, params);
              return { id: req.id, status: 200, result };
            } catch (err) {
              return {
                id: req.id,
                status: 400,
                error: {
                  code: "OPERATION_FAILED",
                  message: err instanceof Error ? err.message : "Agent MCP operation failed",
                },
              };
            }
          }
          return {
            id: req.id,
            status: 400,
            error: { code: "UNKNOWN_METHOD", message: `Unknown MCP method "${req.method}"` },
          };
      }
    } catch (err) {
      if (err instanceof ProfileInTrashError) {
        return {
          id: req.id,
          status: 409,
          error: {
            code: "CONFLICT",
            message: err.message,
          },
        };
      }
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

export interface AgentMcpServices {
  store: ProfileStore;
  orchestrator: NyxiumProcessOrchestrator;
  proxyTools: ProxyToolsService;
  scripts: ScriptService;
  scheduler: SchedulerService;
  extensions: ExtensionStore;
  runtimeStateDir?: string | undefined;
  getActiveNyxiumPath?: (() => string | undefined) | undefined;
  getActiveNyxiumVersion?: (() => string | null) | undefined;
  allowPrivateProxyForTesting?: boolean | undefined;
  temporaryProfileIds?: Set<string> | undefined;
}

const AGENT_MCP_METHODS = new Set([
  "profiles.list",
  "profiles.replaceProxies",
  "profiles.create",
  "profiles.update",
  "profiles.delete",
  "profiles.newIdentity",
  "profiles.totp",
  "runtimes.list",
  "browser.open",
  "browser.status",
  "browser.close",
  "scripts.list",
  "scripts.get",
  "scripts.save",
  "scripts.run",
  "scripts.status",
  "scripts.log",
  "scripts.stop",
  "scripts.onOpen",
  "schedules.list",
  "schedules.save",
  "schedules.delete",
]);

export function isAgentMcpMethod(method: string): boolean {
  return AGENT_MCP_METHODS.has(method);
}

function parseMcpProxyInput(raw: unknown, proxyType?: unknown): UpstreamProxy | null | undefined {
  if (raw === null) return null;
  if (raw === undefined) return undefined;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^(https?|socks5):\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const protocol = parsed.protocol.replace(":", "").toLowerCase();
      if (protocol !== "http" && protocol !== "https" && protocol !== "socks5") {
        throw new Error(`Unsupported proxy protocol: ${protocol}`);
      }
      const port = Number(parsed.port || (protocol === "https" ? 443 : 80));
      if (!parsed.hostname || !Number.isFinite(port)) throw new Error("Invalid proxy URL");
      return {
        protocol,
        host: parsed.hostname.replace(/^\[|\]$/g, ""),
        port,
        ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
        ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      };
    }
    const parts = trimmed.split(":");
    if (parts.length < 2) throw new Error("Proxy must be host:port, host:port:user:pass, or protocol://...");
    const host = parts[0]!;
    const port = Number(parts[1]);
    if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
      throw new Error("Invalid proxy host or port");
    }
    const typeRaw = typeof proxyType === "string" && proxyType.trim() ? proxyType.trim().toLowerCase() : "http";
    const protocol = typeRaw.includes("socks5") ? "socks5" : typeRaw === "https" ? "https" : "http";
    const username = parts[2] ?? "";
    const password = parts.slice(3).join(":");
    return {
      protocol,
      host,
      port,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    };
  }
  if (typeof raw === "object") {
    const obj = asObj(raw);
    const typeRaw = String(obj.type ?? obj.protocol ?? proxyType ?? "http").trim().toLowerCase();
    const protocol = typeRaw.includes("socks5") ? "socks5" : typeRaw === "https" ? "https" : "http";
    const host = String(obj.host ?? "").trim();
    const port = Number(obj.port);
    if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
      throw new Error("Invalid proxy host or port");
    }
    const username = typeof obj.user === "string" ? obj.user : typeof obj.username === "string" ? obj.username : "";
    const password = typeof obj.pass === "string" ? obj.pass : typeof obj.password === "string" ? obj.password : "";
    return {
      protocol,
      host,
      port,
      ...(username ? { username } : {}),
      ...(password ? { password } : {}),
    };
  }
  return undefined;
}

export async function dispatchAgentMcpMethod(
  services: AgentMcpServices,
  method: string,
  params: unknown
): Promise<unknown> {
  const p = asObj(params);
  const { store, orchestrator, proxyTools, scripts, scheduler, extensions } = services;
  const allowPrivate = Boolean(services.allowPrivateProxyForTesting);

  if (method === "profiles.list") {
    const profiles = store.listAllProfilesForExport();
    return profiles.map((profile) => {
      const session = orchestrator.getSession(profile.id);
      const redacted = redactProfileForMcp(profile);
      return {
        id: profile.id,
        name: profile.name,
        ...(profile.group ? { group: profile.group } : {}),
        ...(profile.folderId ? { folderId: profile.folderId } : {}),
        browserRuntime: profile.browserRuntime ?? "nyxium",
        ...(profile.platform ? { platform: profile.platform } : {}),
        ...(profile.username ? { username: profile.username } : {}),
        hasPassword: Boolean(profile.password),
        hasTotp: Boolean(profile.totpSecret),
        ...(profile.tags ? { tags: profile.tags } : {}),
        ...(profile.notes !== undefined ? { notes: profile.notes } : {}),
        revision: profile.revision ?? 1,
        expectedVersion: profile.revision ?? 1,
        running: Boolean(session),
        ...(session ? { port: session.cdpPort, engine: session.engine } : {}),
        proxy: redacted.proxy ?? null,
      };
    });
  }

  if (method === "profiles.replaceProxies") {
    return proxyTools.replaceProxies(p, {
      isProfileRunning: (profileId) => Boolean(orchestrator.getSession(profileId)),
    });
  }

  if (method === "profiles.create") {
    const input = asObj(p.input);
    const proxyFrom = typeof p.proxyFrom === "string" ? p.proxyFrom : undefined;
    let proxy: unknown;
    if (proxyFrom) {
      const source = store.getProfile(proxyFrom);
      if (!source) throw new Error(`Proxy source profile "${proxyFrom}" not found`);
      proxy = source.proxy ?? null;
    } else if (input.proxy !== undefined) {
      proxy = parseMcpProxyInput(input.proxy);
    }
    const engine = typeof input.engine === "string" ? input.engine.toLowerCase() : undefined;
    const chromiumRuntime = typeof input.chromiumRuntime === "string" ? input.chromiumRuntime.toLowerCase() : undefined;
    const explicitRuntime =
      typeof input.browserRuntime === "string"
        ? input.browserRuntime.toLowerCase()
        : typeof input.runtime === "string"
          ? input.runtime.toLowerCase()
          : undefined;
    const browserRuntime =
      explicitRuntime === "nyxium" ||
      explicitRuntime === "chromium-159" ||
      explicitRuntime === "firefox-159" ||
      explicitRuntime === "cloakbrowser"
        ? explicitRuntime
        : engine === "firefox"
          ? "firefox-159"
          : chromiumRuntime === "cloakbrowser"
            ? "cloakbrowser"
            : chromiumRuntime === "chromium-159"
              ? "chromium-159"
              : chromiumRuntime === "nyxium" || engine === "chromium"
                ? "nyxium"
                : undefined;
    const payload: Record<string, unknown> = {
      name: typeof input.name === "string" && input.name.trim() ? input.name.trim() : `Profile ${Date.now()}`,
      ...(typeof input.group === "string" && input.group.trim() ? { group: input.group.trim() } : {}),
      ...(typeof input.platform === "string" && input.platform.trim() ? { platform: input.platform.trim() } : {}),
      ...(browserRuntime ? { browserRuntime } : {}),
      ...(proxy !== undefined ? { proxy } : {}),
    };
    const profile = buildPresetOrMergedProfile(payload, null, allowPrivate, store);
    const saved = store.upsertProfile(profile, "mcp_create");
    if (Boolean(p.temporary)) {
      (services.temporaryProfileIds ??= new Set()).add(saved.id);
    }
    return {
      id: saved.id,
      name: saved.name,
      browserRuntime: saved.browserRuntime ?? "nyxium",
      revision: saved.revision ?? 1,
      expectedVersion: saved.revision ?? 1,
      temporary: Boolean(p.temporary),
    };
  }

  if (method === "profiles.update") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    const existing = store.getProfile(profileId);
    if (!existing) throw new Error(`Profile "${profileId}" not found`);
    if (orchestrator.getSession(profileId)) {
      throw new Error("Close the profile before editing it");
    }
    const expectedVersion = typeof p.expectedVersion === "number" ? p.expectedVersion : undefined;
    const currentRevision = existing.revision ?? 1;
    if (expectedVersion !== undefined && expectedVersion !== currentRevision) {
      throw new Error(`Profile revision conflict: expected ${expectedVersion}, current is ${currentRevision}`);
    }
    const set = asObj(p.set);
    const patch: Record<string, unknown> = {};
    const optStr = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
    if (set.name !== undefined && set.name !== null) patch.name = String(set.name);
    if (set.group !== undefined) patch.group = optStr(set.group);
    if (set.platform !== undefined) patch.platform = optStr(set.platform);
    if (set.username !== undefined) patch.username = optStr(set.username);
    if (set.password !== undefined) patch.password = optStr(set.password);
    if (set.email !== undefined) patch.email = optStr(set.email);
    if (set.emailPassword !== undefined) patch.emailPassword = optStr(set.emailPassword);
    if (set.twofa !== undefined) patch.totpSecret = optStr(set.twofa);
    if (set.tags !== undefined) {
      patch.tags = Array.isArray(set.tags)
        ? set.tags.filter((t) => t !== null && t !== undefined).map(String).filter(Boolean)
        : optStr(set.tags).split(",").map((t) => t.trim()).filter(Boolean);
    }
    if (set.notes !== undefined) patch.notes = optStr(set.notes);
    if (typeof p.proxyFrom === "string" && p.proxyFrom.trim()) {
      const source = store.getProfile(p.proxyFrom.trim());
      if (!source) throw new Error(`Proxy source profile "${p.proxyFrom}" not found`);
      patch.proxy = source.proxy ?? null;
    } else if (set.proxy !== undefined) {
      patch.proxy = parseMcpProxyInput(set.proxy, set.proxyType);
    }
    if (typeof set.resolution === "string" && set.resolution.trim()) {
      const match = /^(\d{2,5})\s*[*xX]\s*(\d{2,5})$/.exec(set.resolution.trim());
      if (!match) throw new Error("resolution must be WIDTH*HEIGHT");
      patch.fingerprint = {
        ...existing.fingerprint,
        screen: { ...existing.fingerprint.screen, width: Number(match[1]), height: Number(match[2]) },
      };
    }
    if (Object.keys(patch).length === 0 && !Array.isArray(set.extensions)) {
      throw new Error("Nothing to update");
    }
    const saved =
      Object.keys(patch).length > 0
        ? store.upsertProfile(buildPresetOrMergedProfile(patch, existing, allowPrivate, store), "mcp_update")
        : existing;
    if (Array.isArray(set.extensions)) {
      const extIds = set.extensions.map(String);
      const db = store.dbHandle();
      const nowIso = new Date().toISOString();
      const tx = db.transaction(() => {
        db.query("DELETE FROM profile_extensions WHERE profile_id = ?1").run(saved.id);
        for (const extId of extIds) {
          if (!extensions.get(extId)) continue;
          db.query("INSERT OR IGNORE INTO profile_extensions (extension_id, profile_id, created_at) VALUES (?1, ?2, ?3)").run(
            extId,
            saved.id,
            nowIso
          );
        }
      });
      tx();
    }
    return { profileId: saved.id, updated: true, revision: saved.revision ?? currentRevision };
  }

  if (method === "profiles.delete") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    if (orchestrator.getSession(profileId)) throw new Error("Close the profile before moving it to Trash");
    const mutation = store.trashProfile(profileId);
    if (mutation === "missing") throw new Error(`Profile "${profileId}" not found`);
    return { profileId, trashed: true, changed: mutation === "changed" };
  }

  if (method === "profiles.newIdentity") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    if (!store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
    const wasRunning = Boolean(orchestrator.getSession(profileId));
    if (wasRunning) await orchestrator.stopProfile(profileId);
    try {
      orchestrator.removeUserDataDir(profileId);
    } catch {
      // best-effort cleanup
    }
    await orchestrator.newIdentity(profileId);
    let reopened = false;
    if (wasRunning) {
      await orchestrator.launchProfile(profileId);
      reopened = true;
    }
    return { profileId, reopened };
  }

  if (method === "profiles.totp") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    const profile = store.getProfile(profileId);
    if (!profile) throw new Error(`Profile "${profileId}" not found`);
    if (!profile.totpSecret) throw new Error("Profile has no TOTP secret configured");
    const totp = generateTotp(profile.totpSecret);
    if (!totp) throw new Error("Profile TOTP secret is invalid");
    return { profileId, code: totp.code, secondsRemaining: totp.secondsRemaining, period: totp.period };
  }

  if (method === "runtimes.list") {
    const stateDir = services.runtimeStateDir ?? "";
    const activeNyxiumPath = services.getActiveNyxiumPath?.();
    const activeNyxiumVersion = services.getActiveNyxiumVersion?.() ?? null;
    return listRuntimeCatalog(stateDir, {
      ...(activeNyxiumPath !== undefined ? { activeNyxiumPath } : {}),
      activeNyxiumVersion,
    });
  }

  if (method === "browser.open") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    if (!store.getProfile(profileId)) throw new Error(`Profile "${profileId}" not found`);
    const alreadyOpen = Boolean(orchestrator.getSession(profileId));
    const snapshot = await orchestrator.launchProfile(profileId);
    return {
      profileId,
      running: true,
      engine: snapshot.engine ?? "nyxium",
      ...(snapshot.wsUrl ? { ws: snapshot.wsUrl } : {}),
      port: snapshot.cdpPort,
      headless: false,
      alreadyOpen,
      ownedByConnection: !alreadyOpen,
    };
  }

  if (method === "browser.status") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    const snapshot = orchestrator.getSession(profileId);
    const profile = store.getProfile(profileId);
    if (!snapshot && !profile) throw new Error(`Profile "${profileId}" not found`);
    return {
      profileId,
      running: Boolean(snapshot),
      engine: snapshot?.engine ?? profile?.browserRuntime ?? "nyxium",
      ...(snapshot?.wsUrl ? { ws: snapshot.wsUrl } : {}),
      port: snapshot?.cdpPort ?? 0,
      headless: false,
    };
  }

  if (method === "browser.close") {
    const profileId = typeof p.profileId === "string" ? p.profileId.trim() : "";
    if (!profileId) throw new Error("profileId is required");
    const stopped = await orchestrator.stopProfile(profileId);
    if (services.temporaryProfileIds?.delete(profileId)) {
      try {
        orchestrator.removeUserDataDir(profileId);
      } catch {
        // ignore
      }
      try {
        store.deleteProfile(profileId);
      } catch {
        // ignore
      }
    }
    return { profileId, closed: stopped, running: false };
  }

  if (method === "scripts.list") return scripts.listScripts();
  if (method === "scripts.get") return scripts.getScript(String(p.scriptId ?? ""));
  if (method === "scripts.save") return scripts.saveScript(p);
  if (method === "scripts.run") return scripts.runScript({ ...p, triggerType: "mcp" });
  if (method === "scripts.status") return scripts.getStatus();
  if (method === "scripts.log") {
    return scripts.getLog(String(p.runId ?? ""), typeof p.offset === "number" ? p.offset : 0);
  }
  if (method === "scripts.stop") {
    return scripts.stopRun(typeof p.runId === "string" ? p.runId : undefined);
  }
  if (method === "scripts.onOpen") {
    const profileId = typeof p.profileId === "string" ? p.profileId : "";
    if (!profileId) throw new Error("profileId is required");
    return scripts.setOnOpen(profileId, typeof p.scriptId === "string" ? p.scriptId : null);
  }
  if (method === "schedules.list") return scheduler.list();
  if (method === "schedules.save") return scheduler.save(p);
  if (method === "schedules.delete") return { deleted: scheduler.delete(String(p.scheduleId ?? "")) };

  throw new Error(`Unknown agent MCP method "${method}"`);
}
