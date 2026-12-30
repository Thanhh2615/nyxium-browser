import fs from "node:fs";
import type http from "node:http";
import path from "node:path";

import { assertSafeProfileId, generateSafeProfileId } from "../config/profile_id";
import { parseGroupName, type BrowserRuntimeId } from "../config/profile_schema";
import {
  handleAdsPowerRequest,
  isAdsPowerLocalApiPath,
  type AdsPowerApiDeps,
} from "../runtime/adspower_api";
import type { AgentSecretStore } from "../runtime/agent_secrets";
import {
  installPinnedRuntime,
  listRuntimeCatalog,
  type RuntimeDownloadProgress,
} from "../runtime/browser_runtimes";
import type { BrowserEngineService } from "../runtime/browser_engine";
import { dpapiKeysReadable, localStateDpapiKey } from "../runtime/dpapi";
import type { ExtensionStore } from "../runtime/extension_store";
import type { FolderStore } from "../runtime/folders";
import {
  applyImportedProfiles,
  decodePortableProfile,
  encodePortableProfile,
  exportAdsPowerJson,
  exportCookies,
  exportDeleteCachePack,
  exportProfilesJson,
  importCloakpit,
  listStoredCookies,
  parseCookiesPayload,
  parseDeleteCachePack,
  parseImportBytes,
  saveCookiesForProfile,
  type PortableProfilePayload,
} from "../runtime/import_export";
import {
  newLocalApiKey,
  readLocalApiKey,
  setLocalApiKeyRequired,
} from "../runtime/local_api_key";
import type { NyxiumMcpGateway } from "../runtime/mcp_gateway";
import type { McpHttpHandler } from "../runtime/mcp_http";
import type { NyxiumProcessOrchestrator } from "../runtime/process_orchestrator";
import { MAX_UI_PAGE_LIMIT, type ProfileStore } from "../runtime/profile_store";
import type { ProxyToolsService } from "../runtime/proxy_tools";
import type { SchedulerService } from "../runtime/scheduler";
import type { ScriptService } from "../runtime/scripts_runtime";
import { loadServices } from "../runtime/services_directory";
import type { ApiKeyStore, SettingsStore } from "../runtime/settings_store";
import type { TeamStore } from "../runtime/team_store";
import { generateTotp } from "../runtime/totp";
import {
  MAX_BULK_JSON_BODY_BYTES,
  MAX_SCRIPT_JSON_BODY_BYTES,
  asObj,
  readJsonBody,
  sendJson,
} from "./http_helpers";
import { serializeProfileView } from "./profile_serializer";

export interface ParityRouteDeps {
  store: ProfileStore;
  orchestrator: NyxiumProcessOrchestrator;
  engineService: BrowserEngineService;
  folders: FolderStore;
  extensions: ExtensionStore;
  agentSecrets: AgentSecretStore;
  proxyTools: ProxyToolsService;
  settings: SettingsStore;
  apiKeys: ApiKeyStore;
  team: TeamStore;
  scripts: ScriptService;
  scheduler: SchedulerService;
  mcpGateway: NyxiumMcpGateway;
  mcpHttp: McpHttpHandler;
  runtimeStateDir: string;
  userDataRoot: string;
  localApiKeyPath: string;
  allowPrivateProxyForTesting: boolean;
  runtimeProgress: Map<string, RuntimeDownloadProgress>;
  getServerBaseUrl: () => string;
  sessionToken: string;
  fetchImpl?: typeof fetch | undefined;
}

async function readRawRequestBody(req: http.IncomingMessage, maxBytes = MAX_BULK_JSON_BODY_BYTES): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.destroy();
        reject(new Error(`Request payload exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export async function tryHandleAdsPowerHttp(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  rawUrl: string,
  baseUrl: string,
  deps: AdsPowerApiDeps
): Promise<boolean> {
  const pathname = new URL(rawUrl, baseUrl).pathname;
  if (!isAdsPowerLocalApiPath(pathname)) return false;

  const method = req.method ?? "GET";
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === "string") headers.set(k, v);
    else if (Array.isArray(v)) headers.set(k, v.join(", "));
  }
  const hasBody = method !== "GET" && method !== "HEAD";
  const bodyBuf = hasBody ? await readRawRequestBody(req, MAX_BULK_JSON_BODY_BYTES) : undefined;
  const webReq = new Request(new URL(rawUrl, baseUrl).toString(), {
    method,
    headers,
    ...(bodyBuf && bodyBuf.length > 0 ? { body: new Uint8Array(bodyBuf) } : {}),
  });
  const webRes = await handleAdsPowerRequest(webReq, deps);
  if (!webRes) return false;
  const outHeaders: Record<string, string> = {};
  webRes.headers.forEach((v, k) => {
    outHeaders[k] = v;
  });
  const buf = Buffer.from(new Uint8Array(await webRes.arrayBuffer()));
  res.writeHead(webRes.status, outHeaders);
  res.end(buf);
  return true;
}

export async function handleParityApiRoute(
  method: string,
  reqPath: string,
  parsedUrl: URL,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: ParityRouteDeps
): Promise<boolean> {
  const {
    store,
    orchestrator,
    engineService,
    folders,
    extensions,
    agentSecrets,
    proxyTools,
    settings,
    apiKeys,
    team,
    scripts,
    scheduler,
    mcpGateway,
    mcpHttp,
  } = deps;

  // --- Browser Runtimes Store (Nyxium 154, Chromium 159, Firefox 159, CloakBrowser) ---
  if (method === "GET" && reqPath === "/api/runtimes") {
    const engineStatus = engineService.getStatus();
    const runtimes = listRuntimeCatalog(deps.runtimeStateDir, {
      ...(engineStatus.activePath ? { activeNyxiumPath: engineStatus.activePath } : {}),
      activeNyxiumVersion: engineStatus.version,
    });
    const progress = Object.fromEntries(deps.runtimeProgress.entries());
    sendJson(res, 200, { runtimes, progress });
    return true;
  }

  if (method === "GET" && reqPath === "/api/runtimes/progress") {
    sendJson(res, 200, { progress: Object.fromEntries(deps.runtimeProgress.entries()) });
    return true;
  }

  if (method === "POST" && reqPath === "/api/runtimes/install") {
    const b = asObj(await readJsonBody(req));
    const runtimeId = typeof b.runtimeId === "string" ? b.runtimeId.trim() : "";
    if (runtimeId !== "chromium-159" && runtimeId !== "firefox-159" && runtimeId !== "cloakbrowser") {
      sendJson(res, 400, {
        error: { code: "VALIDATION_ERROR", message: "runtimeId must be chromium-159, firefox-159, or cloakbrowser" },
      });
      return true;
    }
    const existing = deps.runtimeProgress.get(runtimeId);
    if (existing?.inProgress) {
      sendJson(res, 409, { error: { code: "CONFLICT", message: `Runtime ${runtimeId} is already downloading` } });
      return true;
    }
    const archivePath = typeof b.archivePath === "string" && b.archivePath.trim() ? b.archivePath.trim() : undefined;
    const sync = b.sync === true;
    const installPromise = installPinnedRuntime({
      runtimeId,
      stateDir: deps.runtimeStateDir,
      ...(archivePath ? { archivePath } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      onProgress: (p) => deps.runtimeProgress.set(runtimeId, p),
    });
    if (sync) {
      const info = await installPromise;
      sendJson(res, 200, info);
      return true;
    }
    installPromise.catch((err) => {
      const latest = deps.runtimeProgress.get(runtimeId);
      deps.runtimeProgress.set(runtimeId, {
        runtimeId,
        inProgress: false,
        phase: "error",
        receivedBytes: latest?.receivedBytes ?? 0,
        totalBytes: latest?.totalBytes ?? null,
        error: err instanceof Error ? err.message : String(err),
        startedAt: latest?.startedAt ?? existing?.startedAt ?? new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
    });
    sendJson(res, 202, {
      accepted: true,
      runtimeId,
      progress: deps.runtimeProgress.get(runtimeId) ?? { runtimeId, inProgress: true, phase: "resolving" },
    });
    return true;
  }

function safeDecodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

  // --- Nested Folders ---
  if (method === "GET" && reqPath === "/api/folders") {
    sendJson(res, 200, {
      folders: folders.list(),
      tree: folders.tree(),
      groups: store.listGroups(),
    });
    return true;
  }

  if (method === "POST" && reqPath === "/api/folders") {
    const b = asObj(await readJsonBody(req));
    const created = folders.create({ name: b.name, parentId: b.parentId, color: b.color });
    sendJson(res, 201, created);
    return true;
  }

  if (reqPath.startsWith("/api/folders/")) {
    const folderId = safeDecodeSegment(reqPath.slice("/api/folders/".length));
    if (folderId === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in folder ID" } });
      return true;
    }
    if (method === "PUT" && folderId && !folderId.includes("/")) {
      const b = asObj(await readJsonBody(req));
      const updated = folders.update(folderId, { name: b.name, parentId: b.parentId, color: b.color });
      sendJson(res, 200, updated);
      return true;
    }
    if (method === "DELETE" && folderId && !folderId.includes("/")) {
      sendJson(res, 200, folders.delete(folderId));
      return true;
    }
  }

  // --- Bulk Profile Folder Transfer ---
  if (method === "POST" && reqPath === "/api/profiles/bulk/folder") {
    const b = asObj(await readJsonBody(req));
    if (!Array.isArray(b.ids) || b.ids.length < 1 || b.ids.length > MAX_UI_PAGE_LIMIT) {
      throw new Error(`Select between 1 and ${MAX_UI_PAGE_LIMIT} profiles`);
    }
    const ids = b.ids.map((id: unknown) => assertSafeProfileId(id));
    const folderId = typeof b.folderId === "string" && b.folderId.trim() ? b.folderId.trim() : null;
    if (folderId && !folders.get(folderId)) {
      sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Folder "${folderId}" not found` } });
      return true;
    }
    const groupName = b.group !== undefined ? parseGroupName(b.group) : undefined;
    const result = store.moveActiveProfilesToFolder(ids, folderId ?? undefined, groupName ?? undefined);
    if (result === null) {
      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "One or more profiles were not found" } });
      return true;
    }
    sendJson(res, 200, result);
    return true;
  }

  // --- Extensions (Chrome Web Store, Mozilla AMO, ZIP/CRX/XPI, Assignments) ---
  if (method === "GET" && reqPath === "/api/extensions") {
    const items = extensions.list();
    sendJson(res, 200, { items, total: items.length });
    return true;
  }

  if (method === "POST" && reqPath === "/api/extensions/upload") {
    const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
    const base64 = typeof b.archiveBase64 === "string" ? b.archiveBase64.trim() : "";
    if (!base64) throw new Error("archiveBase64 is required");
    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    const fallbackName = typeof b.name === "string" ? b.name : typeof b.filename === "string" ? b.filename : "Extension";
    const kind = b.kind === "firefox" ? "firefox" : b.kind === "chromium" ? "chromium" : undefined;
    const record = await extensions.installArchive(bytes, {
      fallbackName,
      ...(kind ? { kind } : {}),
      source: typeof b.filename === "string" && b.filename ? `upload:${b.filename}` : "upload",
    });
    sendJson(res, 201, record);
    return true;
  }

  if (method === "POST" && reqPath === "/api/extensions/webstore") {
    const b = asObj(await readJsonBody(req));
    const source = typeof b.source === "string" ? b.source : typeof b.url === "string" ? b.url : "";
    const record = await extensions.installWebStore(source, deps.fetchImpl);
    sendJson(res, 201, record);
    return true;
  }

  if (method === "POST" && reqPath === "/api/extensions/amo") {
    const b = asObj(await readJsonBody(req));
    const source = typeof b.source === "string" ? b.source : typeof b.url === "string" ? b.url : "";
    const record = await extensions.installAmo(source, deps.fetchImpl);
    sendJson(res, 201, record);
    return true;
  }

  if (reqPath.startsWith("/api/extensions/")) {
    const segs = reqPath.slice("/api/extensions/".length).split("/").filter(Boolean);
    const extId = segs[0] ? safeDecodeSegment(segs[0]) : "";
    if (extId === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in extension ID" } });
      return true;
    }
    if (segs.length === 1 && method === "PATCH" && extId) {
      const b = asObj(await readJsonBody(req));
      const updated = extensions.setEnabled(extId, Boolean(b.enabled));
      if (!updated) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Extension "${extId}" not found` } });
        return true;
      }
      sendJson(res, 200, updated);
      return true;
    }
    if (segs.length === 1 && method === "DELETE" && extId) {
      const deleted = extensions.remove(extId);
      if (!deleted) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Extension "${extId}" not found` } });
        return true;
      }
      sendJson(res, 200, { deleted: true, id: extId });
      return true;
    }
    if (segs.length === 2 && segs[1] === "assign" && method === "POST" && extId) {
      const b = asObj(await readJsonBody(req));
      if (typeof b.group === "string" && b.group.trim()) {
        sendJson(res, 200, extensions.assignByGroup(extId, b.group.trim()));
        return true;
      }
      if (typeof b.folderId === "string" && b.folderId.trim()) {
        const scope = folders.scopeIds(b.folderId.trim());
        sendJson(res, 200, extensions.assignByFolder(extId, scope.length > 0 ? scope : [b.folderId.trim()]));
        return true;
      }
      const profileIds = Array.isArray(b.profileIds)
        ? b.profileIds.filter((x): x is string => typeof x === "string")
        : [];
      const mode = b.mode === "append" ? "append" : "replace";
      sendJson(
        res,
        200,
        mode === "append" ? extensions.assignProfiles(extId, profileIds) : extensions.setAssignments(extId, profileIds)
      );
      return true;
    }
  }

  // --- Scripts & Scheduler ---
  if (method === "GET" && reqPath === "/api/scripts") {
    const scopeRaw = parsedUrl.searchParams.get("scope");
    const scope = scopeRaw === "mine" || scopeRaw === "public" ? scopeRaw : "all";
    sendJson(res, 200, {
      scripts: scripts.listScripts({ scope }),
      onOpen: scripts.listOnOpen(),
    });
    return true;
  }

  if (method === "POST" && reqPath === "/api/scripts") {
    const b = asObj(await readJsonBody(req, MAX_SCRIPT_JSON_BODY_BYTES));
    const saved = scripts.saveScript(b);
    sendJson(res, 201, saved);
    return true;
  }

  if (method === "POST" && reqPath === "/api/scripts/run") {
    const b = asObj(await readJsonBody(req, MAX_SCRIPT_JSON_BODY_BYTES));
    const run = scripts.runScript({ ...b, triggerType: "manual" });
    sendJson(res, 202, run);
    return true;
  }

  if (method === "GET" && reqPath === "/api/scripts/runs") {
    sendJson(res, 200, scripts.getStatus());
    return true;
  }

  if (method === "GET" && reqPath === "/api/scripts/on-open") {
    sendJson(res, 200, { onOpen: scripts.listOnOpen() });
    return true;
  }

  if (method === "POST" && reqPath === "/api/scripts/on-open") {
    const b = asObj(await readJsonBody(req));
    const profileId = typeof b.profileId === "string" ? assertSafeProfileId(b.profileId) : "";
    const scriptId = typeof b.scriptId === "string" && b.scriptId.trim() ? b.scriptId.trim() : null;
    sendJson(res, 200, scripts.setOnOpen(profileId, scriptId));
    return true;
  }

  if (reqPath.startsWith("/api/scripts/runs/")) {
    const segs = reqPath.slice("/api/scripts/runs/".length).split("/").filter(Boolean);
    const runId = segs[0] ? safeDecodeSegment(segs[0]) : "";
    if (runId === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in run ID" } });
      return true;
    }
    const sub = segs[1] ?? "";
    if (segs.length === 2 && sub === "log" && method === "GET" && runId) {
      const offsetRaw = Number(parsedUrl.searchParams.get("offset") ?? "0");
      sendJson(res, 200, scripts.getLog(runId, Number.isFinite(offsetRaw) ? offsetRaw : 0));
      return true;
    }
    if (segs.length === 2 && sub === "stop" && method === "POST" && runId) {
      const targetRunId = runId === "all" ? undefined : runId;
      const stopped = await scripts.stopRun(targetRunId);
      sendJson(res, 200, { ...stopped, stopped: stopped.stoppedRunIds.length });
      return true;
    }
  }

  if (reqPath.startsWith("/api/scripts/")) {
    const scriptId = safeDecodeSegment(reqPath.slice("/api/scripts/".length));
    if (scriptId === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in script ID" } });
      return true;
    }
    if (scriptId && !scriptId.includes("/")) {
      if (method === "GET") {
        sendJson(res, 200, scripts.getScript(scriptId));
        return true;
      }
      if (method === "DELETE") {
        const deleted = scripts.deleteScript(scriptId);
        if (!deleted) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Script "${scriptId}" not found` } });
          return true;
        }
        sendJson(res, 200, { deleted: true, id: scriptId });
        return true;
      }
    }
  }

  if (method === "GET" && reqPath === "/api/schedules") {
    sendJson(res, 200, scheduler.list());
    return true;
  }

  if (method === "POST" && reqPath === "/api/schedules") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 201, scheduler.save(b));
    return true;
  }

  if (method === "POST" && reqPath === "/api/schedules/tick") {
    const ran = scheduler.tick();
    sendJson(res, 200, { triggered: ran });
    return true;
  }

  if (reqPath.startsWith("/api/schedules/")) {
    const scheduleId = safeDecodeSegment(reqPath.slice("/api/schedules/".length));
    if (scheduleId === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in schedule ID" } });
      return true;
    }
    if (method === "DELETE" && scheduleId && !scheduleId.includes("/")) {
      const deleted = scheduler.delete(scheduleId);
      if (!deleted) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Schedule "${scheduleId}" not found` } });
        return true;
      }
      sendJson(res, 200, { deleted: true, id: scheduleId });
      return true;
    }
  }

  // --- AI Agent / MCP RPC & Secrets ---
  if (method === "POST" && reqPath === "/api/agent/rpc") {
    const b = asObj(await readJsonBody(req, MAX_SCRIPT_JSON_BODY_BYTES));
    const rpcMethod = typeof b.method === "string" ? b.method.trim() : "";
    if (!rpcMethod) throw new Error("method is required");
    const result = await mcpGateway.handleAgentMethod(rpcMethod, b.params ?? {});
    sendJson(res, 200, { ok: true, result });
    return true;
  }

  if (method === "GET" && reqPath === "/api/agent/mcp-info") {
    const summary = await mcpHttp.getSummary();
    const baseUrl = deps.getServerBaseUrl();
    const stdioScript = path.resolve(import.meta.dir, "..", "..", "..", "agent", "nyxium-mcp.mjs");
    sendJson(res, 200, {
      ...summary,
      httpUrl: `${baseUrl}/mcp`,
      stdioCommand: "node",
      stdioArgs: [stdioScript],
      clientConfigSnippet: {
        mcpServers: {
          nyxium: {
            command: "node",
            args: [stdioScript],
            env: { NYXIUM_CONTROL_URL: baseUrl },
          },
          "nyxium-http": {
            type: "http",
            url: `${baseUrl}/mcp`,
            headers: { Authorization: "Bearer <YOUR_NYXIUM_API_KEY>" },
          },
        },
      },
    });
    return true;
  }

  if (method === "GET" && reqPath === "/api/agent/secrets") {
    const items = agentSecrets.list();
    sendJson(res, 200, { items, total: items.length });
    return true;
  }

  if (method === "POST" && reqPath === "/api/agent/secrets") {
    const b = asObj(await readJsonBody(req));
    const name = typeof b.name === "string" ? b.name : "";
    const value = typeof b.value === "string" ? b.value : "";
    const description = typeof b.description === "string" ? b.description : undefined;
    sendJson(res, 201, agentSecrets.set(name, value, description));
    return true;
  }

  if (reqPath.startsWith("/api/agent/secrets/")) {
    const name = safeDecodeSegment(reqPath.slice("/api/agent/secrets/".length));
    if (name === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in secret name" } });
      return true;
    }
    if (method === "DELETE" && name && !name.includes("/")) {
      const deleted = agentSecrets.delete(name);
      if (!deleted) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Secret "${name}" not found` } });
        return true;
      }
      sendJson(res, 200, { deleted: true, name });
      return true;
    }
  }

  // --- Proxy Tools (Marks, Change-IP, Detailed Check, Bulk Replace) ---
  if (method === "GET" && reqPath === "/api/proxy-tools/list") {
    const mark = parsedUrl.searchParams.get("mark") ?? undefined;
    const query = parsedUrl.searchParams.get("q") ?? undefined;
    sendJson(res, 200, proxyTools.listEnriched({ mark, query }));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/mark") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, proxyTools.setMark(String(b.id ?? ""), String(b.mark ?? "")));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/change-ip-url") {
    const b = asObj(await readJsonBody(req));
    const rawUrl = b.url === null || b.url === "" ? null : String(b.url ?? "");
    sendJson(res, 200, await proxyTools.setChangeIpUrl(String(b.id ?? ""), rawUrl));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/change-ip") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, await proxyTools.triggerChangeIp(String(b.id ?? ""), deps.fetchImpl));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/dismiss-country") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, proxyTools.dismissCountryChange(String(b.id ?? "")));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/check-detail") {
    const b = asObj(await readJsonBody(req));
    const id = typeof b.id === "string" ? b.id.trim() : "";
    if (!id) throw new Error("Proxy pool id is required");
    sendJson(res, 200, await proxyTools.checkPoolEntryDetail(id));
    return true;
  }

  if (method === "POST" && reqPath === "/api/proxy-tools/replace") {
    const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
    const result = proxyTools.replaceProxies(b, {
      isProfileRunning: (profileId) => Boolean(orchestrator.getSession(profileId)),
    });
    sendJson(res, 200, result);
    return true;
  }

  // --- Import / Export / Portable / Cloakpit / Delete-Cache Pack ---
  if (method === "POST" && (reqPath === "/api/import/parse" || reqPath === "/api/import/apply")) {
    const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
    const filename = typeof b.filename === "string" && b.filename.trim() ? b.filename.trim() : "import.json";
    let bytes: Uint8Array;
    if (typeof b.base64 === "string" && b.base64.trim()) {
      bytes = new Uint8Array(Buffer.from(b.base64.trim(), "base64"));
    } else if (typeof b.content === "string") {
      bytes = new TextEncoder().encode(b.content);
    } else {
      throw new Error("content or base64 is required");
    }
    const parsed = await parseImportBytes(filename, bytes, store, {
      allowPrivateProxyForTesting: deps.allowPrivateProxyForTesting,
    });
    if (reqPath === "/api/import/parse") {
      sendJson(res, 200, {
        format: parsed.format,
        count: parsed.profiles.length,
        preview: parsed.profiles.slice(0, 50).map((p) => ({
          id: p.id,
          name: p.name,
          group: p.group,
          browserRuntime: p.browserRuntime ?? "nyxium",
          hasProxy: Boolean(p.proxy),
        })),
        warnings: parsed.warnings,
      });
      return true;
    }
    const applied = applyImportedProfiles(store, parsed.profiles, {
      allowPrivateProxyForTesting: deps.allowPrivateProxyForTesting,
    });
    let cookiesImported = 0;
    if (parsed.portableCookies) {
      for (const [pid, cookies] of Object.entries(parsed.portableCookies)) {
        if (store.getProfile(pid) && cookies.length > 0) {
          cookiesImported += saveCookiesForProfile(store, pid, cookies);
        }
      }
    }
    sendJson(res, 200, { format: parsed.format, ...applied, cookiesImported, warnings: parsed.warnings });
    return true;
  }

  if (method === "POST" && reqPath === "/api/import/cloakpit") {
    const b = asObj(await readJsonBody(req));
    const sourceDir = typeof b.sourceDir === "string" ? b.sourceDir.trim() : "";
    if (!sourceDir) throw new Error("sourceDir is required");
    const result = importCloakpit({
      sourceDir,
      profileRoot: typeof b.profileRoot === "string" ? b.profileRoot.trim() : undefined,
      dbPath: typeof b.dbPath === "string" ? b.dbPath.trim() : undefined,
      store,
      userDataRoot: deps.userDataRoot,
      allowPrivateProxyForTesting: deps.allowPrivateProxyForTesting,
    });
    if (!result.ok) {
      sendJson(res, 400, {
        ...result,
        error: { code: "CLOAKPIT_IMPORT_FAILED", message: result.message },
      });
      return true;
    }
    sendJson(res, 200, result);
    return true;
  }

  if (method === "GET" && reqPath === "/api/export/profiles") {
    const format = (parsedUrl.searchParams.get("format") ?? "json").toLowerCase();
    const idsParam = parsedUrl.searchParams.get("ids");
    const ids = idsParam ? idsParam.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    const payload = format === "adspower" ? exportAdsPowerJson(store, ids) : exportProfilesJson(store, ids);
    sendJson(res, 200, { format, data: JSON.parse(payload) });
    return true;
  }

  if (method === "POST" && reqPath === "/api/profiles/portable-import") {
    const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
    const payload = (b.portable ?? b) as PortableProfilePayload;
    const { profile, cookies } = decodePortableProfile(payload);
    const existingId = typeof profile.id === "string" ? profile.id.trim() : "";
    const targetId =
      existingId && !store.hasProfileCaseInsensitive(existingId)
        ? existingId
        : generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand));
    const saved = store.upsertProfile({ ...profile, id: targetId }, "portable_import");
    const savedCookies = cookies.length > 0 ? saveCookiesForProfile(store, saved.id, cookies) : 0;
    sendJson(res, 201, { profile: serializeProfileView(saved, orchestrator), cookiesImported: savedCookies });
    return true;
  }

  if (method === "POST" && reqPath === "/api/profiles/delete-cache-pack") {
    const b = asObj(await readJsonBody(req));
    if (b.action === "export") {
      const ids = Array.isArray(b.ids) ? b.ids.map((id: unknown) => assertSafeProfileId(id)) : [];
      sendJson(res, 200, { pack: exportDeleteCachePack(ids) });
      return true;
    }
    const rawPack = typeof b.pack === "string" ? b.pack : JSON.stringify(b);
    const ids = parseDeleteCachePack(rawPack);
    let cleared = 0;
    const skipped: string[] = [];
    for (const id of ids) {
      if (orchestrator.getSession(id)) {
        skipped.push(id);
        continue;
      }
      await orchestrator.clearCache(id);
      cleared += 1;
    }
    sendJson(res, 200, { cleared, skipped, profileIds: ids });
    return true;
  }

  // --- Services Directory ---
  if (method === "GET" && reqPath === "/api/services") {
    sendJson(res, 200, await loadServices(deps.fetchImpl));
    return true;
  }

  // --- Settings / Cloud / Storage Migration / DPAPI / API Keys / Team ---
  if (method === "GET" && reqPath === "/api/settings") {
    const localKey = readLocalApiKey(deps.localApiKeyPath);
    sendJson(res, 200, {
      settings: settings.getPublicSettings(),
      localApiKey: { required: localKey.required, hasKey: Boolean(localKey.key), preview: localKey.key ? `${localKey.key.slice(0, 6)}...` : null },
      apiKeys: apiKeys.list(),
      teamMembers: team.listMembers(),
      teamGrants: team.listGrants(),
    });
    return true;
  }

  if (method === "PUT" && reqPath === "/api/settings/general") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, settings.updateGeneral(b));
    return true;
  }

  if (method === "PUT" && reqPath === "/api/settings/account") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, settings.updateAccount(b));
    return true;
  }

  if (method === "PUT" && reqPath === "/api/settings/workspace") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, settings.updateWorkspace(b));
    return true;
  }

  if (method === "PUT" && reqPath === "/api/settings/developer") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, settings.updateDeveloper(b));
    return true;
  }

  if (method === "PUT" && reqPath === "/api/settings/mode") {
    const b = asObj(await readJsonBody(req));
    const mode = b.mode === "cloud" ? "cloud" : "local";
    settings.setMode(mode);
    sendJson(res, 200, settings.getPublicSettings());
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/cloud/login") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 200, settings.cloudLogin(b));
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/cloud/logout") {
    sendJson(res, 200, settings.cloudLogout());
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/storage/migrate") {
    const b = asObj(await readJsonBody(req));
    const newDir = typeof b.newDir === "string" ? b.newDir : "";
    sendJson(res, 200, settings.migrateStorage(newDir));
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/dpapi-check") {
    const profiles = store.listAllProfilesForExport();
    const candidates: Array<{ profileId: string; key: string }> = [];
    for (const profile of profiles) {
      const localState = path.join(deps.userDataRoot, profile.id, "Local State");
      if (!fs.existsSync(localState)) continue;
      const key = localStateDpapiKey(localState);
      if (key) candidates.push({ profileId: profile.id, key });
    }
    const readable = await dpapiKeysReadable(candidates.map((c) => c.key));
    const results = candidates.map((c, idx) => ({
      profileId: c.profileId,
      readable: readable ? readable[idx] ?? null : null,
    }));
    sendJson(res, 200, {
      supported: process.platform === "win32",
      checked: results.length,
      unreadableCount: results.filter((r) => r.readable === false).length,
      results,
    });
    return true;
  }

  if (method === "GET" && reqPath === "/api/settings/api-keys") {
    sendJson(res, 200, { items: apiKeys.list() });
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/api-keys") {
    const b = asObj(await readJsonBody(req));
    const name = typeof b.name === "string" ? b.name : "";
    const scopes = Array.isArray(b.scopes) ? b.scopes.filter((x): x is string => typeof x === "string") : ["local-api", "mcp"];
    sendJson(res, 201, apiKeys.create(name, scopes));
    return true;
  }

  if (reqPath.startsWith("/api/settings/api-keys/")) {
    const id = safeDecodeSegment(reqPath.slice("/api/settings/api-keys/".length));
    if (id === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in API key ID" } });
      return true;
    }
    if (method === "DELETE" && id && !id.includes("/")) {
      const revoked = apiKeys.revoke(id);
      if (!revoked) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: `API key "${id}" not found` } });
        return true;
      }
      sendJson(res, 200, { revoked: true, id });
      return true;
    }
  }

  if (method === "GET" && reqPath === "/api/settings/local-api-key") {
    sendJson(res, 200, readLocalApiKey(deps.localApiKeyPath));
    return true;
  }

  if (method === "POST" && reqPath === "/api/settings/local-api-key") {
    const b = asObj(await readJsonBody(req));
    if (b.rotate === true) {
      sendJson(res, 200, newLocalApiKey(deps.localApiKeyPath));
      return true;
    }
    sendJson(res, 200, setLocalApiKeyRequired(deps.localApiKeyPath, Boolean(b.required)));
    return true;
  }

  if (method === "GET" && reqPath === "/api/team/members") {
    sendJson(res, 200, { members: team.listMembers(), grants: team.listGrants() });
    return true;
  }

  if (method === "POST" && reqPath === "/api/team/members") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 201, team.addMember(b));
    return true;
  }

  if (reqPath.startsWith("/api/team/members/")) {
    const id = safeDecodeSegment(reqPath.slice("/api/team/members/".length));
    if (id === null) {
      sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in member ID" } });
      return true;
    }
    if (id && !id.includes("/")) {
      if (method === "PUT") {
        const b = asObj(await readJsonBody(req));
        sendJson(res, 200, team.updateMember(id, b));
        return true;
      }
      if (method === "DELETE") {
        const deleted = team.removeMember(id);
        if (!deleted) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Member "${id}" not found` } });
          return true;
        }
        sendJson(res, 200, { deleted: true, id });
        return true;
      }
    }
  }

  if (method === "GET" && reqPath === "/api/team/grants") {
    const memberId = parsedUrl.searchParams.get("memberId") ?? undefined;
    sendJson(res, 200, { grants: team.listGrants(memberId) });
    return true;
  }

  if (method === "POST" && reqPath === "/api/team/grants") {
    const b = asObj(await readJsonBody(req));
    sendJson(res, 201, team.setGrant({
      memberId: String(b.memberId ?? ""),
      folderId: typeof b.folderId === "string" ? b.folderId : null,
      profileId: typeof b.profileId === "string" ? b.profileId : null,
      permission: b.permission,
    }));
    return true;
  }

  if (method === "DELETE" && reqPath === "/api/team/grants") {
    const b = asObj(await readJsonBody(req));
    const removed = team.removeGrant(
      String(b.memberId ?? ""),
      typeof b.folderId === "string" ? b.folderId : null,
      typeof b.profileId === "string" ? b.profileId : null
    );
    sendJson(res, 200, { deleted: removed });
    return true;
  }

  // --- Profile Extra Actions (TOTP, Bring-to-front, Delete-cache, Purge, Egress, Portable, Cookies-raw) ---
  if (reqPath.startsWith("/api/profiles/")) {
    const segs = reqPath.slice("/api/profiles/".length).split("/").filter(Boolean);
    if (segs.length === 2 && segs[0]) {
      const profileId = safeDecodeSegment(segs[0]);
      if (profileId === null) {
        sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid URL encoding in profile ID" } });
        return true;
      }
      const action = segs[1];

      if (method === "GET" && action === "totp") {
        const safeId = assertSafeProfileId(profileId);
        const profile = store.getProfile(safeId);
        if (!profile) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${safeId}" not found` } });
          return true;
        }
        if (!profile.totpSecret) {
          sendJson(res, 404, { error: { code: "NO_TOTP", message: "Profile has no TOTP secret" } });
          return true;
        }
        const totp = generateTotp(profile.totpSecret);
        if (!totp) {
          sendJson(res, 400, { error: { code: "INVALID_TOTP", message: "Profile TOTP secret is invalid" } });
          return true;
        }
        sendJson(res, 200, totp);
        return true;
      }

      if (method === "POST" && action === "bring-to-front") {
        const safeId = assertSafeProfileId(profileId);
        const focusRes = await orchestrator.bringToFront(safeId);
        sendJson(res, 200, {
          profileId: safeId,
          focused: focusRes.broughtToFront,
          broughtToFront: focusRes.broughtToFront,
        });
        return true;
      }

      if (method === "POST" && action === "delete-cache") {
        const safeId = assertSafeProfileId(profileId);
        if (orchestrator.getSession(safeId)) {
          sendJson(res, 409, { error: { code: "PROFILE_RUNNING", message: "Close profile before clearing cache" } });
          return true;
        }
        const cleared = await orchestrator.clearCache(safeId);
        sendJson(res, 200, { ...cleared, profileId: safeId });
        return true;
      }

      if (method === "POST" && action === "purge") {
        const safeId = assertSafeProfileId(profileId);
        if (orchestrator.getSession(safeId)) {
          sendJson(res, 409, { error: { code: "PROFILE_RUNNING", message: "Close profile before permanently deleting" } });
          return true;
        }
        const purged = store.purgeProfile(safeId);
        if (!purged) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Trashed profile "${safeId}" not found` } });
          return true;
        }
        try {
          orchestrator.removeUserDataDir(safeId);
        } catch {
          // best-effort cleanup after DB purge succeeds
        }
        sendJson(res, 200, { purged: true, id: safeId });
        return true;
      }

      if (method === "GET" && action === "egress") {
        const safeId = assertSafeProfileId(profileId);
        sendJson(res, 200, await proxyTools.checkProfileEgress(safeId));
        return true;
      }

      if (method === "GET" && action === "portable") {
        const safeId = assertSafeProfileId(profileId);
        const profile = store.getProfile(safeId);
        if (!profile) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${safeId}" not found` } });
          return true;
        }
        const cookies = listStoredCookies(store, safeId);
        sendJson(res, 200, encodePortableProfile(profile, cookies));
        return true;
      }

      if (action === "cookies-raw") {
        const safeId = assertSafeProfileId(profileId);
        if (method === "GET") {
          const fmt = parsedUrl.searchParams.get("format") === "netscape" ? "netscape" : "json";
          sendJson(res, 200, { format: fmt, content: exportCookies(store, safeId, fmt) });
          return true;
        }
        if (method === "POST") {
          const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
          const content = typeof b.content === "string" ? b.content : JSON.stringify(b.cookies ?? []);
          const fmt = b.format === "netscape" || b.format === "json" ? b.format : undefined;
          const parsed = parseCookiesPayload(content, fmt);
          const saved = saveCookiesForProfile(store, safeId, parsed);
          sendJson(res, 200, { imported: saved });
          return true;
        }
      }
    }
  }

  return false;
}

export function resolveRuntimeFilter(raw: string | null): BrowserRuntimeId | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === "nyxium" || v === "chromium-159" || v === "firefox-159" || v === "cloakbrowser") return v;
  return undefined;
}
