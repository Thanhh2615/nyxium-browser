import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import { assertSafeProfileId, generateSafeProfileId } from "../config/profile_id";
import {
  NYXIUM_ENGINE_VERSION,
  coerceFiniteNumber,
  parseGroupName,
  parseProxyString,
  type AdBlockLevel,
  type DohMode,
  type NyxiumProfile,
} from "../config/profile_schema";
import { attestFingerprintCoherence } from "../fingerprint/attestation";
import { createNyxiumProfilePreset } from "../fingerprint/presets";
import { type GeoIpFetchFn } from "../network/geoip_locale";
import { LanTransferServer } from "../network/lan_transfer";
import {
  decryptNyxPackWithKey,
  decryptNyxPackWithPassphrase,
  encryptNyxPackWithKey,
  encryptNyxPackWithPassphrase,
  normalizeBookmark,
  parseNyxPackPayload,
  type NyxPackPayload,
} from "../network/nyxpack_crypto";
import { ProxyPoolStore } from "../network/proxy_pool";
import { redactProxyUrl, triggerProxyRotation } from "../network/rotating_proxy";
import { validateDestinationUrl, type SsrfValidationOptions } from "../network/ssrf_policy";
import { constantTimeTokenMatch } from "../runtime/cdp_client";
import {
  exportProfileCookies,
  importProfileCookies,
  loadCookiesFromStore,
  saveCookiesToStore,
} from "../runtime/cookie_transfer";
import { buildMobileLinkStatus } from "../runtime/mobile_link";
import {
  AppUpdateService,
  UpdateConflictError,
  type DesktopUpdaterSpawner,
} from "../runtime/app_updater";
import {
  BrowserEngineService,
  EngineConflictError,
  defaultEngineStateDir,
} from "../runtime/browser_engine";
import { type RuntimeDownloadProgress } from "../runtime/browser_runtimes";
import {
  buildLocalApiOpenApiDocument,
  isAdsPowerLocalApiPath,
} from "../runtime/adspower_api";
import { AgentSecretStore } from "../runtime/agent_secrets";
import { CookieWarmupRunner } from "../runtime/cookie_warmup";
import { ExtensionStore } from "../runtime/extension_store";
import { FolderStore } from "../runtime/folders";
import { NyxiumMcpGateway } from "../runtime/mcp_gateway";
import { McpHttpHandler } from "../runtime/mcp_http";
import {
  NyxiumProcessOrchestrator,
  type BrowserSpawnerFn,
  type CdpDriverFactory,
} from "../runtime/process_orchestrator";
import {
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  MAX_UI_PAGE_LIMIT,
  ProfileInTrashError,
  ProfileStore,
} from "../runtime/profile_store";
import { ProxyToolsService } from "../runtime/proxy_tools";
import { SchedulerService } from "../runtime/scheduler";
import { ScriptService, type RunnerSpawner } from "../runtime/scripts_runtime";
import { ApiKeyStore, SettingsStore, readStorageConfig } from "../runtime/settings_store";
import { WindowSynchronizer, type SynchronizerAction } from "../runtime/synchronizer";
import { TeamStore } from "../runtime/team_store";
import {
  TemplateAndScriptStore,
  parseNoiseStrategy,
  parseOsType,
  parsePartialPolicy,
} from "../runtime/template_and_script_store";
import { renderDashboardHtml } from "./dashboard_html";
import {
  handleParityApiRoute,
  resolveRuntimeFilter,
  tryHandleAdsPowerHttp,
} from "./parity_routes";
import {
  MAX_BULK_JSON_BODY_BYTES,
  MAX_SCRIPT_JSON_BODY_BYTES,
  PayloadTooLargeError,
  asObj,
  extractRequestToken,
  isNyxPackEnvelopeOrString,
  parseBoundedQueryInt,
  parseOptionalCoercedNumber,
  probeTcpHostPort,
  readJsonBody,
  sendJson,
} from "./http_helpers";
import {
  buildPresetOrMergedProfile,
  serializeProfileView,
} from "./profile_serializer";

export interface UiServerOptions {
  port?: number | undefined;
  host?: string | undefined;
  dbPath?: string | undefined;
  userDataRoot?: string | undefined;
  browserExecutablePath?: string | undefined;
  engineStateDir?: string | undefined;
  engineFetchImpl?: typeof fetch | undefined;
  engineEnv?: NodeJS.ProcessEnv | undefined;
  spawnDesktopUpdater?: DesktopUpdaterSpawner | undefined;
  mobileRepoUrl?: string | undefined;
  sessionToken?: string | undefined;
  repoRoot?: string | undefined;
  allowPrivateProxyForTesting?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  dohFetchImpl?: typeof fetch | undefined;
  geoIpFetchImpl?: GeoIpFetchFn | undefined;
  spawnBrowser?: BrowserSpawnerFn | undefined;
  cdpDriverFactory?: CdpDriverFactory | undefined;
  scriptRunnerSpawner?: RunnerSpawner | undefined;
  disableSchedulerAutoStart?: boolean | undefined;
}

export interface UiServerHandle {
  port: number;
  url: string;
  sessionToken: string;
  store: ProfileStore;
  proxyPool: ProxyPoolStore;
  templateStore: TemplateAndScriptStore;
  warmupRunner: CookieWarmupRunner;
  synchronizer: WindowSynchronizer;
  orchestrator: NyxiumProcessOrchestrator;
  engineService: BrowserEngineService;
  appUpdater: AppUpdateService;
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
  stop: () => Promise<void>;
}

export async function startNyxiumUiServer(opts: UiServerOptions = {}): Promise<UiServerHandle> {
  const repoRoot = opts.repoRoot ?? path.resolve(import.meta.dir, "..", "..", "..");
  const defaultDataRoot =
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Nyxium")
      : path.join(repoRoot, "build", "nyxium_ui_data");
  const persistedStorage = !opts.dbPath && !opts.userDataRoot ? readStorageConfig(defaultDataRoot) : null;
  const dbPath = opts.dbPath ?? persistedStorage?.dbPath ?? path.join(defaultDataRoot, "nyxium_profiles.sqlite");
  const userDataRoot = opts.userDataRoot ?? persistedStorage?.profilesDir ?? path.join(defaultDataRoot, "Profiles");
  fs.mkdirSync(userDataRoot, { recursive: true });

  const sessionToken = opts.sessionToken ?? crypto.randomBytes(24).toString("hex");
  if (sessionToken.length < 32) {
    throw new Error("startNyxiumUiServer requires sessionToken >= 32 chars");
  }

  const store = new ProfileStore(dbPath, {
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
  });
  const proxyPool = new ProxyPoolStore(store, {
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
  });
  const templateStore = new TemplateAndScriptStore(store);
  const runtimeStateDir = opts.engineStateDir ?? defaultEngineStateDir(repoRoot);
  const dataRootForState = opts.dbPath ? path.dirname(opts.dbPath) : defaultDataRoot;
  fs.mkdirSync(dataRootForState, { recursive: true });
  const secretKeyPath = path.join(dataRootForState, "nyxium_secret.key");
  const localApiKeyPath = path.join(dataRootForState, "local-api-key.json");
  const extensionsRoot = path.join(dataRootForState, "Extensions");
  const agentRuntimeFile = path.join(dataRootForState, "agent-runtime.json");

  const folders = new FolderStore(store);
  const extensions = new ExtensionStore(store, extensionsRoot);
  const agentSecrets = new AgentSecretStore(store, secretKeyPath);
  const apiKeys = new ApiKeyStore(store);
  const settings = new SettingsStore(store, {
    defaultDataRoot: dataRootForState,
    secretKeyPath,
    initialStorage: { dbPath, profilesDir: userDataRoot },
  });
  const team = new TeamStore(store);
  const proxyTools = new ProxyToolsService(store, proxyPool, {
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
    dnsLookup: opts.dnsLookup,
    geoIpFetchImpl: opts.geoIpFetchImpl,
  });

  let orchestrator: NyxiumProcessOrchestrator | undefined;
  const engineService = new BrowserEngineService({
    repoRoot,
    stateDir: runtimeStateDir,
    explicitExecutablePath: opts.browserExecutablePath,
    env: opts.engineEnv,
    fetchImpl: opts.engineFetchImpl,
    onEngineChanged: (executablePath) => {
      orchestrator?.setBrowserExecutablePath(executablePath);
    },
  });
  orchestrator = new NyxiumProcessOrchestrator({
    store,
    templateStore,
    extensionStore: extensions,
    runtimeStateDir,
    userDataRoot,
    browserExecutablePath: engineService.getActiveExecutablePath(),
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
    dnsLookup: opts.dnsLookup,
    dohFetchImpl: opts.dohFetchImpl,
    spawnBrowser: opts.spawnBrowser,
    cdpDriverFactory: opts.cdpDriverFactory,
  });
  const warmupRunner = new CookieWarmupRunner(store, orchestrator);
  const synchronizer = new WindowSynchronizer(orchestrator);
  const lanTransfer = new LanTransferServer();
  const appUpdater = new AppUpdateService({
    repoRoot,
    stateDir: runtimeStateDir,
    engineService,
    env: opts.engineEnv,
    fetchImpl: opts.engineFetchImpl,
    getRunningProfilesCount: () => orchestrator?.listSessions().length ?? 0,
    spawnUpdater: opts.spawnDesktopUpdater,
  });
  const scripts = new ScriptService({
    store,
    orchestrator,
    agentSecrets,
    runnerSpawner: opts.scriptRunnerSpawner,
  });
  const scheduler = new SchedulerService(store, scripts, {
    autoStart: opts.disableSchedulerAutoStart ? false : true,
  });
  const agentServices = {
    store,
    orchestrator,
    proxyTools,
    scripts,
    scheduler,
    extensions,
    runtimeStateDir,
    getActiveNyxiumPath: () => engineService.getActiveExecutablePath(),
    getActiveNyxiumVersion: () => engineService.getStatus().version,
    allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
  };
  const mcpGateway = new NyxiumMcpGateway(store, sessionToken, [], agentServices);
  const mcpHttp = new McpHttpHandler(agentServices, sessionToken, apiKeys);
  const runtimeProgress = new Map<string, RuntimeDownloadProgress>();

  const listenHost = opts.host ?? "127.0.0.1";
  const requestedPort = opts.port ?? 43180;
  let boundPort = requestedPort;

  const logoPath = path.join(repoRoot, "assets", "branding", "icons", "nyxium_256.png");
  const icoPath = path.join(repoRoot, "assets", "branding", "nyxium.ico");
  const fontsDir = path.join(repoRoot, "assets", "fonts");
  const ALLOWED_FONT_FILES = new Set([
    "inter-latin.woff2",
    "inter-latin-ext.woff2",
    "inter-vietnamese.woff2",
  ]);

  interface CachedBrandingAsset {
    mtimeMs: number;
    size: number;
    bytes: Buffer;
    version: string;
    etag: string;
  }
  const logoCache: { current: CachedBrandingAsset | null } = { current: null };
  const icoCache: { current: CachedBrandingAsset | null } = { current: null };
  const fontCache = new Map<string, Buffer>();

  const readBrandingAsset = (
    filePath: string,
    cacheRef: { current: CachedBrandingAsset | null }
  ): CachedBrandingAsset | null => {
    if (!fs.existsSync(filePath)) {
      cacheRef.current = null;
      return null;
    }
    const stat = fs.statSync(filePath);
    if (
      cacheRef.current &&
      cacheRef.current.mtimeMs === stat.mtimeMs &&
      cacheRef.current.size === stat.size
    ) {
      return cacheRef.current;
    }
    const bytes = fs.readFileSync(filePath);
    const version = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 8);
    const entry: CachedBrandingAsset = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      bytes,
      version,
      etag: `"${version}"`,
    };
    cacheRef.current = entry;
    return entry;
  };

  const serveBrandingAsset = (
    reqHeaders: http.IncomingHttpHeaders,
    resObj: http.ServerResponse,
    asset: CachedBrandingAsset | null,
    contentType: string
  ): void => {
    if (!asset) {
      resObj.writeHead(404);
      resObj.end();
      return;
    }
    const ifNoneMatch = reqHeaders["if-none-match"];
    if (typeof ifNoneMatch === "string" && ifNoneMatch.trim() === asset.etag) {
      resObj.writeHead(304, {
        ETag: asset.etag,
        "Cache-Control": "no-cache",
      });
      resObj.end();
      return;
    }
    resObj.writeHead(200, {
      "Content-Type": contentType,
      ETag: asset.etag,
      "Cache-Control": "no-cache",
    });
    resObj.end(asset.bytes);
  };

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const rawUrl = req.url ?? "/";
    let parsedUrl: URL;
    let reqPath = "/";
    try {
      parsedUrl = new URL(rawUrl, "http://127.0.0.1");
      reqPath = parsedUrl.pathname;
    } catch {
      sendJson(res, 400, { error: { code: "BAD_URL", message: "Invalid request URL" } });
      return;
    }

    if (method === "GET" && (reqPath === "/" || reqPath === "/index.html")) {
      const logoAsset = readBrandingAsset(logoPath, logoCache);
      const icoAsset = readBrandingAsset(icoPath, icoCache);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      });
      res.end(
        renderDashboardHtml(sessionToken, {
          logoVersion: logoAsset?.version,
          icoVersion: icoAsset?.version,
        })
      );
      return;
    }

    if (method === "GET" && reqPath === "/assets/logo.png") {
      serveBrandingAsset(req.headers, res, readBrandingAsset(logoPath, logoCache), "image/png");
      return;
    }

    if (method === "GET" && reqPath === "/favicon.ico") {
      serveBrandingAsset(req.headers, res, readBrandingAsset(icoPath, icoCache), "image/x-icon");
      return;
    }

    if (method === "GET" && reqPath.startsWith("/assets/fonts/")) {
      const fontFile = reqPath.slice("/assets/fonts/".length);
      if (ALLOWED_FONT_FILES.has(fontFile)) {
        let fontBytes = fontCache.get(fontFile);
        if (!fontBytes) {
          const fontPath = path.join(fontsDir, fontFile);
          if (fs.existsSync(fontPath)) {
            fontBytes = fs.readFileSync(fontPath);
            fontCache.set(fontFile, fontBytes);
          }
        }
        if (fontBytes) {
          res.writeHead(200, {
            "Content-Type": "font/woff2",
            "Cache-Control": "public, max-age=86400",
          });
          res.end(fontBytes);
          return;
        }
      }
      res.writeHead(404);
      res.end();
      return;
    }

    if (method === "GET" && reqPath === "/health") {
      sendJson(res, 200, {
        ok: true,
        appVersion: appUpdater.getCurrentAppVersion(),
        engineVersion: NYXIUM_ENGINE_VERSION,
        activeEngineVersion: engineService.getStatus().version,
        runningCount: orchestrator.listSessions().length,
      });
      return;
    }

    if (method === "GET" && (reqPath === "/openapi.json" || reqPath === "/api/local-api/openapi.json")) {
      sendJson(res, 200, buildLocalApiOpenApiDocument(`http://${listenHost}:${boundPort}`));
      return;
    }

    if (reqPath === "/mcp") {
      try {
        if (!settings.getPublicSettings().developer.mcpEnabled) {
          sendJson(res, 403, { jsonrpc: "2.0", id: null, error: { code: -32003, message: "MCP server is disabled in Settings > Developer" } });
          return;
        }
        await mcpHttp.handleHttpRequest(req, res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "MCP request failed";
        const status = /too large/i.test(msg) ? 413 : 400;
        sendJson(res, status, { jsonrpc: "2.0", id: null, error: { code: -32000, message: msg } });
      }
      return;
    }

    try {
      if (isAdsPowerLocalApiPath(reqPath) && !settings.getPublicSettings().developer.localApiEnabled) {
        sendJson(res, 403, { code: -1, msg: "Local API is disabled in Settings > Developer", data: {} });
        return;
      }
      if (
        await tryHandleAdsPowerHttp(req, res, rawUrl, `http://${listenHost}:${boundPort}`, {
          store,
          orchestrator,
          allowPrivateProxyForTesting: opts.allowPrivateProxyForTesting,
          localApiKeyPath,
          apiKeyStore: apiKeys,
          onProfileLaunched: (profileId) => {
            void scripts.runOnOpen(profileId).catch(() => undefined);
          },
        })
      ) {
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Local API request failed";
      const status = /exceeds|too large/i.test(msg) ? 413 : 400;
      sendJson(res, status, { code: -1, msg, data: {} });
      return;
    }

    if (!reqPath.startsWith("/api/")) {
      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Unknown route" } });
      return;
    }

    const originHdr = req.headers.origin;
    const expectedOrigin = `http://${listenHost}:${boundPort}`;
    if (typeof originHdr === "string" && originHdr.length > 0 && originHdr !== expectedOrigin) {
      sendJson(res, 403, { error: { code: "FORBIDDEN_ORIGIN", message: "Invalid Origin header" } });
      return;
    }

    const providedTok = extractRequestToken(req);
    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const bearerTok = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const tokAuthorized =
      constantTimeTokenMatch(providedTok, sessionToken) ||
      (reqPath === "/api/agent/rpc" &&
        (constantTimeTokenMatch(bearerTok, sessionToken) || Boolean(bearerTok && apiKeys.verify(bearerTok, "mcp"))));
    if (!tokAuthorized) {
      sendJson(res, 401, { error: { code: "UNAUTHORIZED", message: "Missing or invalid X-Nyxium-Token" } });
      return;
    }

    try {
      if (method === "GET" && reqPath === "/api/status") {
        const totalProfiles = store.countProfiles();
        const sessions = orchestrator.listSessions();
        const engineStat = engineService.getStatus();
        sendJson(res, 200, {
          appVersion: appUpdater.getCurrentAppVersion(),
          engineVersion: NYXIUM_ENGINE_VERSION,
          activeEngineVersion: engineStat.version,
          activeEngineTag: engineStat.installedTag,
          totalProfiles,
          runningCount: sessions.length,
          sessions,
        });
        return;
      }

      if (method === "GET" && reqPath === "/api/updates/status") {
        const refreshFlag = parsedUrl.searchParams.get("refresh");
        const refresh = refreshFlag === "1" || refreshFlag === "true";
        sendJson(res, 200, await appUpdater.getStatus({ refresh }));
        return;
      }

      if (method === "POST" && reqPath === "/api/updates/desktop/download") {
        const progress = await appUpdater.startDesktopDownload();
        sendJson(res, 202, progress);
        return;
      }

      if (method === "POST" && reqPath === "/api/updates/desktop/apply") {
        const b = asObj(await readJsonBody(req));
        const force = b.force === true;
        const result = await appUpdater.applyStagedDesktopUpdate({ force });
        sendJson(res, 202, {
          scheduled: result.scheduled,
          targetExe: result.targetExe,
          stagedTag: result.stagedTag,
        });
        return;
      }

      if (method === "POST" && reqPath === "/api/updates/desktop/git-pull") {
        sendJson(res, 200, await appUpdater.syncGitWorkspace());
        return;
      }

      if (method === "GET" && reqPath === "/api/browser-engine/status") {
        sendJson(res, 200, engineService.getStatus());
        return;
      }

      if (method === "GET" && reqPath === "/api/browser-engine/release") {
        const refreshFlag = parsedUrl.searchParams.get("refresh");
        const refresh = refreshFlag === "1" || refreshFlag === "true";
        try {
          const release = await engineService.getLatestRelease({ refresh });
          sendJson(res, 200, release);
        } catch (err) {
          sendJson(res, 502, {
            error: {
              code: "ENGINE_RELEASE_UNAVAILABLE",
              message: err instanceof Error ? err.message : "Không thể kiểm tra bản phát hành trình duyệt",
            },
          });
        }
        return;
      }

      if (method === "GET" && reqPath === "/api/browser-engine/releases") {
        const refreshFlag = parsedUrl.searchParams.get("refresh");
        const refresh = refreshFlag === "1" || refreshFlag === "true";
        try {
          const catalog = await engineService.getAvailableReleases({ refresh });
          sendJson(res, 200, catalog);
        } catch (err) {
          sendJson(res, 502, {
            error: {
              code: "ENGINE_RELEASE_UNAVAILABLE",
              message: err instanceof Error ? err.message : "Không thể tải danh sách bản build trình duyệt",
            },
          });
        }
        return;
      }

      if (method === "POST" && reqPath === "/api/browser-engine/select") {
        const b = asObj(await readJsonBody(req));
        const candidateId = typeof b.candidateId === "string" ? b.candidateId.trim() : "";
        if (!candidateId) {
          sendJson(res, 400, {
            error: { code: "VALIDATION_ERROR", message: "Thiếu candidateId của trình duyệt" },
          });
          return;
        }
        sendJson(res, 200, engineService.selectCandidate(candidateId));
        return;
      }

      if (method === "POST" && reqPath === "/api/browser-engine/clear") {
        sendJson(res, 200, engineService.clearPreference());
        return;
      }

      if (method === "POST" && reqPath === "/api/browser-engine/download") {
        const b = asObj(await readJsonBody(req));
        const downloadReq: { url?: string; tag?: string; assetName?: string } = {};
        if (typeof b.url === "string") downloadReq.url = b.url;
        if (typeof b.tag === "string") downloadReq.tag = b.tag;
        if (typeof b.assetName === "string") downloadReq.assetName = b.assetName;
        const progress = await engineService.startDownload(downloadReq);
        sendJson(res, 202, progress);
        return;
      }

      if (method === "DELETE" && reqPath.startsWith("/api/browser-engine/installed/")) {
        const rawFolder = reqPath.slice("/api/browser-engine/installed/".length);
        let decodedFolder = "";
        try {
          decodedFolder = decodeURIComponent(rawFolder);
        } catch {
          sendJson(res, 400, {
            error: { code: "VALIDATION_ERROR", message: "Tên thư mục engine không hợp lệ" },
          });
          return;
        }
        sendJson(res, 200, engineService.removeInstalledEngine(decodedFolder));
        return;
      }

      if (method === "GET" && reqPath === "/api/mobile/links") {
        sendJson(
          res,
          200,
          buildMobileLinkStatus({ repoRoot, repoUrl: opts.mobileRepoUrl, env: opts.engineEnv })
        );
        return;
      }

      if (method === "GET" && reqPath === "/api/profile-trash") {
        const limit = parseBoundedQueryInt(parsedUrl.searchParams.get("limit"), "limit", DEFAULT_PAGE_LIMIT, 1, MAX_PAGE_LIMIT);
        const offset = parseBoundedQueryInt(parsedUrl.searchParams.get("offset"), "offset", 0, 0, Number.MAX_SAFE_INTEGER);
        const page = store.listTrashedProfiles({ limit, offset });
        sendJson(res, 200, { items: page.items, total: page.total, limit: page.appliedLimit, offset: page.offset });
        return;
      }

      if (method === "GET" && reqPath === "/api/profiles") {
        const isUiPage = parsedUrl.searchParams.get("ui") === "1";
        const maxLimit = isUiPage ? MAX_UI_PAGE_LIMIT : MAX_PAGE_LIMIT;
        const limit = parseBoundedQueryInt(
          parsedUrl.searchParams.get("limit"),
          "limit",
          DEFAULT_PAGE_LIMIT,
          1,
          maxLimit
        );
        const offset = parseBoundedQueryInt(
          parsedUrl.searchParams.get("offset"),
          "offset",
          0,
          0,
          Number.MAX_SAFE_INTEGER
        );
        const folderIdParam = parsedUrl.searchParams.get("folderId")?.trim() || undefined;
        const includeSubfolders = parsedUrl.searchParams.get("includeSubfolders") !== "0";
        const scopedFolderIds =
          folderIdParam && includeSubfolders
            ? folders.scopeIds(folderIdParam)
            : folderIdParam
              ? [folderIdParam]
              : undefined;
        const folderIds =
          folderIdParam !== undefined
            ? (scopedFolderIds && scopedFolderIds.length > 0 ? scopedFolderIds : [folderIdParam])
            : undefined;
        const groupParam = parsedUrl.searchParams.get("group")?.trim() || undefined;
        const tagParam = parsedUrl.searchParams.get("tag")?.trim() || undefined;
        const queryParam = parsedUrl.searchParams.get("q")?.trim() || undefined;
        const runtimeParam = resolveRuntimeFilter(parsedUrl.searchParams.get("browserRuntime"));
        const page = store.listProfiles({
          limit,
          offset,
          maxLimit,
          ...(folderIds && folderIds.length > 0 ? { folderIds } : {}),
          ...(groupParam ? { group: groupParam } : {}),
          ...(tagParam ? { tag: tagParam } : {}),
          ...(queryParam ? { query: queryParam } : {}),
          ...(runtimeParam ? { browserRuntime: runtimeParam } : {}),
        });
        sendJson(res, 200, {
          total: page.total,
          limit: page.appliedLimit,
          offset: page.offset,
          items: page.items.map((p) => serializeProfileView(p, orchestrator)),
        });
        return;
      }

      if (method === "GET" && reqPath === "/api/profiles/generate-id") {
        const id = generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand));
        const suggestedCustomNo = store.nextCustomNo();
        sendJson(res, 200, { id, suggestedCustomNo });
        return;
      }

      if (method === "POST" && reqPath === "/api/profiles") {
        const body = await readJsonBody(req);
        const profile = buildPresetOrMergedProfile(
          body,
          null,
          Boolean(opts.allowPrivateProxyForTesting),
          store
        );
        if (store.hasProfileCaseInsensitive(profile.id)) {
          sendJson(res, 409, {
            error: {
              code: "CONFLICT",
              message: `Profile "${profile.id}" already exists (or collides case-insensitively on NTFS)`,
            },
          });
          return;
        }
        const saved = store.upsertProfile(profile, "ui_create");
        sendJson(res, 201, serializeProfileView(saved, orchestrator));
        return;
      }

      if (method === "POST" && reqPath === "/api/proxy/parse") {
        const b = asObj(await readJsonBody(req));
        const raw = typeof b.raw === "string" ? b.raw : "";
        const parsed = parseProxyString(raw, {
          allowPrivateProxyForTesting: Boolean(opts.allowPrivateProxyForTesting),
        });
        sendJson(res, 200, parsed);
        return;
      }

      if (method === "POST" && reqPath === "/api/proxy/check") {
        const b = asObj(await readJsonBody(req));
        const host = typeof b.host === "string" ? b.host.trim() : "";
        if (!host) {
          sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid proxy host or port" } });
          return;
        }
        const port = coerceFiniteNumber(b.port, "port", 1, 65535);
        if (!Number.isInteger(port)) {
          sendJson(res, 400, { error: { code: "VALIDATION_ERROR", message: "Invalid proxy host or port" } });
          return;
        }
        const urlHost = host.includes(":") ? `[${host.replace(/^\[|\]$/g, "")}]` : host;
        const ssrf = await validateDestinationUrl(`https://${urlHost}:${port}/`, {
          allowPrivate: Boolean(opts.allowPrivateProxyForTesting),
          dnsLookup: opts.dnsLookup,
        });
        if (!ssrf.allowed) {
          sendJson(res, 200, {
            ssrfAllowed: false,
            ssrfReason: ssrf.reason,
            reachable: false,
          });
          return;
        }
        try {
          const targetIp = ssrf.resolvedIps?.[0] ?? host;
          const latencyMs = await probeTcpHostPort(targetIp, port);
          sendJson(res, 200, {
            ssrfAllowed: true,
            resolvedIps: ssrf.resolvedIps ?? [],
            reachable: true,
            latencyMs,
          });
        } catch (err) {
          sendJson(res, 200, {
            ssrfAllowed: true,
            resolvedIps: ssrf.resolvedIps ?? [],
            reachable: false,
            error: err instanceof Error ? err.message : "TCP connection failed",
          });
        }
        return;
      }

      if (method === "GET" && reqPath === "/api/proxy-pool") {
        const limit = parseBoundedQueryInt(
          parsedUrl.searchParams.get("limit"),
          "limit",
          20,
          1,
          50
        );
        const offset = parseBoundedQueryInt(
          parsedUrl.searchParams.get("offset"),
          "offset",
          0,
          0,
          Number.MAX_SAFE_INTEGER
        );
        const page = proxyPool.list({ limit, offset });
        sendJson(res, 200, {
          total: page.total,
          limit: page.appliedLimit,
          offset: page.offset,
          items: page.items,
        });
        return;
      }

      if (method === "POST" && reqPath === "/api/proxy-pool/import") {
        const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
        const linesRaw = b.lines;
        const label = typeof b.label === "string" ? b.label : undefined;
        if (typeof linesRaw !== "string" && !Array.isArray(linesRaw)) {
          sendJson(res, 400, {
            error: { code: "VALIDATION_ERROR", message: "lines must be a string or string array" },
          });
          return;
        }
        const linesInput =
          typeof linesRaw === "string"
            ? linesRaw
            : linesRaw.filter((x): x is string => typeof x === "string");
        sendJson(res, 200, proxyPool.bulkImport(linesInput, { label }));
        return;
      }

      if (method === "GET" && reqPath === "/api/proxy-pool/duplicates") {
        sendJson(res, 200, { conflicts: proxyPool.findDuplicateProfileAssignments() });
        return;
      }

      if (method === "POST" && reqPath === "/api/proxy-pool/check-batch") {
        const b = asObj(await readJsonBody(req));
        const ids = Array.isArray(b.ids)
          ? b.ids.filter((x): x is string => typeof x === "string")
          : [];
        const results = await proxyPool.checkBatch(ids, {
          allowPrivateTargetForTesting: Boolean(opts.allowPrivateProxyForTesting),
          dnsLookup: opts.dnsLookup,
          geoIpFetchImpl: opts.geoIpFetchImpl,
        });
        sendJson(res, 200, { results });
        return;
      }

      if (reqPath.startsWith("/api/proxy-pool/")) {
        const segs = reqPath.slice("/api/proxy-pool/".length).split("/").filter(Boolean);
        let poolId = "";
        if (segs[0]) {
          try {
            poolId = decodeURIComponent(segs[0]);
          } catch {
            sendJson(res, 400, {
              error: { code: "VALIDATION_ERROR", message: "Invalid URL-encoded proxy pool id" },
            });
            return;
          }
        }
        if (segs.length === 1 && method === "DELETE" && poolId) {
          const deleted = proxyPool.delete(poolId);
          if (!deleted) {
            sendJson(res, 404, {
              error: { code: "NOT_FOUND", message: `Proxy pool entry "${poolId}" not found` },
            });
            return;
          }
          sendJson(res, 200, { deleted: true, id: poolId });
          return;
        }
        if (segs.length === 2 && segs[1] === "check" && method === "POST" && poolId) {
          if (!proxyPool.get(poolId)) {
            sendJson(res, 404, {
              error: { code: "NOT_FOUND", message: `Proxy pool entry "${poolId}" not found` },
            });
            return;
          }
          const result = await proxyPool.checkEntryViaRelay(poolId, {
            allowPrivateTargetForTesting: Boolean(opts.allowPrivateProxyForTesting),
            dnsLookup: opts.dnsLookup,
            geoIpFetchImpl: opts.geoIpFetchImpl,
          });
          sendJson(res, 200, { id: poolId, result });
          return;
        }
      }

      if (method === "GET" && reqPath === "/api/templates") {
        const limit = parseBoundedQueryInt(parsedUrl.searchParams.get("limit"), "limit", 20, 1, 50);
        const offset = parseBoundedQueryInt(
          parsedUrl.searchParams.get("offset"),
          "offset",
          0,
          0,
          Number.MAX_SAFE_INTEGER
        );
        const page = templateStore.listTemplates({ limit, offset });
        sendJson(res, 200, {
          total: page.total,
          limit: page.appliedLimit,
          offset: page.offset,
          items: page.items,
        });
        return;
      }

      if (method === "POST" && reqPath === "/api/templates") {
        const b = asObj(await readJsonBody(req));
        const osParsed = parseOsType(b.os);
        const noiseParsed = parseNoiseStrategy(b.noiseStrategy);
        const policyParsed = parsePartialPolicy(
          b.policy,
          Boolean(opts.allowPrivateProxyForTesting)
        );
        const bookmarksParsed =
          b.bookmarks === undefined || b.bookmarks === null
            ? undefined
            : Array.isArray(b.bookmarks)
              ? b.bookmarks.map(normalizeBookmark)
              : (() => {
                  throw new Error("Template bookmarks must be an array");
                })();
        const saved = templateStore.saveTemplate({
          ...(typeof b.id === "string" && b.id.trim().length > 0 ? { id: b.id.trim() } : {}),
          name: typeof b.name === "string" ? b.name : "",
          ...(typeof b.description === "string" ? { description: b.description } : {}),
          ...(osParsed !== undefined ? { os: osParsed } : {}),
          ...(typeof b.countryCode === "string" ? { countryCode: b.countryCode } : {}),
          ...(noiseParsed !== undefined ? { noiseStrategy: noiseParsed } : {}),
          ...(typeof b.group === "string" ? { group: b.group } : {}),
          ...(typeof b.notes === "string" ? { notes: b.notes } : {}),
          ...(bookmarksParsed !== undefined ? { bookmarks: bookmarksParsed } : {}),
          ...(policyParsed !== undefined ? { policy: policyParsed } : {}),
        });
        sendJson(res, 201, saved);
        return;
      }

      if (reqPath.startsWith("/api/templates/")) {
        const segs = reqPath.slice("/api/templates/".length).split("/").filter(Boolean);
        let tplId = "";
        if (segs[0]) {
          try {
            tplId = decodeURIComponent(segs[0]);
          } catch {
            sendJson(res, 400, {
              error: { code: "VALIDATION_ERROR", message: "Invalid URL-encoded template id" },
            });
            return;
          }
        }
        if (segs.length === 1 && method === "DELETE" && tplId) {
          const deleted = templateStore.deleteTemplate(tplId);
          if (!deleted) {
            sendJson(res, 404, {
              error: { code: "NOT_FOUND", message: `Template "${tplId}" not found` },
            });
            return;
          }
          sendJson(res, 200, { deleted: true, id: tplId });
          return;
        }
        if (segs.length === 2 && segs[1] === "create-profile" && method === "POST" && tplId) {
          const b = asObj(await readJsonBody(req));
          const created = templateStore.createProfileFromTemplate(tplId, {
            ...(typeof b.id === "string" && b.id.trim().length > 0 ? { id: b.id.trim() } : {}),
            ...(typeof b.name === "string" && b.name.trim().length > 0 ? { name: b.name.trim() } : {}),
            ...(typeof b.customNo === "string" ? { customNo: b.customNo } : {}),
            ...(typeof b.group === "string" ? { group: b.group } : {}),
          });
          sendJson(res, 201, serializeProfileView(created, orchestrator));
          return;
        }
      }

      if (method === "GET" && reqPath === "/api/synchronizer/status") {
        sendJson(res, 200, synchronizer.getStatus());
        return;
      }

      if (method === "POST" && reqPath === "/api/synchronizer/start") {
        const b = asObj(await readJsonBody(req));
        const leaderProfileId = typeof b.leaderProfileId === "string" ? b.leaderProfileId : "";
        const followerProfileIds = Array.isArray(b.followerProfileIds)
          ? b.followerProfileIds.filter((x): x is string => typeof x === "string")
          : [];
        const jitterRaw = Array.isArray(b.jitterRangeMs) && b.jitterRangeMs.length >= 2
          ? ([Number(b.jitterRangeMs[0]), Number(b.jitterRangeMs[1])] as const)
          : undefined;
        const status = await synchronizer.start(leaderProfileId, followerProfileIds, jitterRaw);
        sendJson(res, 200, status);
        return;
      }

      if (method === "POST" && reqPath === "/api/synchronizer/stop") {
        sendJson(res, 200, synchronizer.stop());
        return;
      }

      if (method === "POST" && reqPath === "/api/synchronizer/dispatch") {
        const b = asObj(await readJsonBody(req));
        const actionType = typeof b.type === "string" ? b.type : "";
        let action: SynchronizerAction;
        if (actionType === "navigate") {
          action = { type: "navigate", url: typeof b.url === "string" ? b.url : "" };
        } else if (actionType === "click") {
          action = {
            type: "click",
            x: b.x === undefined ? 0 : coerceFiniteNumber(b.x, "x", -1_000_000, 1_000_000),
            y: b.y === undefined ? 0 : coerceFiniteNumber(b.y, "y", -1_000_000, 1_000_000),
          };
        } else if (actionType === "type") {
          action = { type: "type", text: typeof b.text === "string" ? b.text : "" };
        } else if (actionType === "scroll") {
          action = {
            type: "scroll",
            deltaX:
              b.deltaX === undefined
                ? 0
                : coerceFiniteNumber(b.deltaX, "deltaX", -1_000_000, 1_000_000),
            deltaY:
              b.deltaY === undefined
                ? 0
                : coerceFiniteNumber(b.deltaY, "deltaY", -1_000_000, 1_000_000),
          };
        } else {
          sendJson(res, 400, {
            error: { code: "VALIDATION_ERROR", message: `Unsupported synchronizer action: ${actionType}` },
          });
          return;
        }
        const out = await synchronizer.dispatchLeaderAction(action, {
          dnsLookup: opts.dnsLookup,
        });
        sendJson(res, 200, out);
        return;
      }

      if (method === "POST" && reqPath === "/api/profiles/import-pack") {
        const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
        const envelopeRaw = b.envelope;
        if (!isNyxPackEnvelopeOrString(envelopeRaw)) {
          sendJson(res, 400, {
            error: { code: "VALIDATION_ERROR", message: "envelope (.nyxpack JSON) is required" },
          });
          return;
        }
        const passphrase = typeof b.passphrase === "string" ? b.passphrase : "";
        const keyB64 = typeof b.keyBase64Url === "string" ? b.keyBase64Url.trim() : "";

        let plainBuf: Buffer;
        if (passphrase.length > 0) {
          plainBuf = decryptNyxPackWithPassphrase(envelopeRaw, passphrase);
        } else if (keyB64.length > 0) {
          plainBuf = decryptNyxPackWithKey(envelopeRaw, Buffer.from(keyB64, "base64url"));
        } else {
          sendJson(res, 400, {
            error: {
              code: "VALIDATION_ERROR",
              message: "Either passphrase or keyBase64Url is required to decrypt .nyxpack",
            },
          });
          return;
        }

        const payload = parseNyxPackPayload(plainBuf, {
          allowPrivateProxyForTesting: Boolean(opts.allowPrivateProxyForTesting),
        });

        const nextId =
          typeof b.newProfileId === "string" && b.newProfileId.trim().length > 0
            ? b.newProfileId.trim()
            : store.hasProfileCaseInsensitive(payload.profile.id)
              ? generateSafeProfileId((cand) => store.hasProfileCaseInsensitive(cand))
              : payload.profile.id;
        const nextName =
          typeof b.newProfileName === "string" && b.newProfileName.trim().length > 0
            ? b.newProfileName.trim()
            : payload.profile.name;

        const restoredProxy = payload.profile.proxy
          ? {
              ...payload.profile.proxy,
              ...(payload.proxyPassword ? { password: payload.proxyPassword } : {}),
            }
          : undefined;

        const importTx = store.dbHandle().transaction(() => {
          const savedProfile = store.upsertProfile(
            {
              ...payload.profile,
              id: nextId,
              name: nextName,
              ...(payload.bookmarks !== undefined ? { bookmarks: payload.bookmarks } : {}),
              ...(restoredProxy !== undefined ? { proxy: restoredProxy } : {}),
            },
            "nyxpack_import"
          );

          if (payload.cookies && payload.cookies.length > 0) {
            saveCookiesToStore(store, savedProfile.id, payload.cookies, true);
          }
          for (const us of payload.userScripts ?? []) {
            templateStore.upsertUserScript(savedProfile.id, {
              id: `${savedProfile.id}_${us.id}`.slice(0, 120),
              name: us.name,
              matchPattern: us.matchPattern,
              code: us.code,
              enabled: us.enabled,
              runAt: us.runAt,
            });
          }
          for (const zr of payload.zapperRules ?? []) {
            templateStore.addZapperRule(savedProfile.id, {
              hostPattern: zr.hostPattern,
              cssSelector: zr.cssSelector,
            });
          }
          return savedProfile;
        });
        const importedProfile = importTx();

        sendJson(res, 201, serializeProfileView(importedProfile, orchestrator));
        return;
      }

      if (reqPath.startsWith("/api/lan-share/")) {
        const shareId = reqPath.slice("/api/lan-share/".length);
        if (method === "DELETE" && shareId && !shareId.includes("/")) {
          const revoked = lanTransfer.revokeShare(shareId);
          if (!revoked) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: "LAN share ticket not found" } });
            return;
          }
          sendJson(res, 200, { deleted: true, id: shareId });
          return;
        }
      }

      if (
        await handleParityApiRoute(method, reqPath, parsedUrl, req, res, {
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
          runtimeStateDir,
          userDataRoot,
          localApiKeyPath,
          allowPrivateProxyForTesting: Boolean(opts.allowPrivateProxyForTesting),
          runtimeProgress,
          getServerBaseUrl: () => `http://${listenHost}:${boundPort}`,
          sessionToken,
          fetchImpl: opts.engineFetchImpl,
        })
      ) {
        return;
      }

      if (method === "POST" && reqPath === "/api/profiles/bulk/group") {
        const body = asObj(await readJsonBody(req));
        if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > MAX_PAGE_LIMIT) {
          throw new Error("Chọn từ 1 đến 50 hồ sơ để chuyển nhóm");
        }
        if (body.group !== null && typeof body.group !== "string") throw new Error("Tên nhóm không hợp lệ");
        const ids = body.ids.map((id: unknown) => assertSafeProfileId(id));
        if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) throw new Error("Danh sách có ID trùng lặp");
        const result = store.moveActiveProfilesToGroup(ids, parseGroupName(body.group));
        if (result === null) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Có hồ sơ đã bị xóa hoặc không tồn tại; chưa thay đổi nhóm nào" } });
        } else {
          sendJson(res, 200, result);
        }
        return;
      }

      if (reqPath.startsWith("/api/profiles/")) {
        const segs = reqPath.slice("/api/profiles/".length).split("/").filter(Boolean);
        let profileId = "";
        if (segs[0]) {
          try {
            profileId = decodeURIComponent(segs[0]);
          } catch {
            sendJson(res, 400, {
              error: { code: "VALIDATION_ERROR", message: "Invalid URL-encoded profile id" },
            });
            return;
          }
        }
        const action = segs[1] ?? "";

        if (segs.length === 2 && method === "POST" && (action === "trash" || action === "restore")) {
          const id = assertSafeProfileId(profileId);
          const result = action === "trash"
            ? await orchestrator.trashProfile(id, () => warmupRunner.getStatus(id).state === "running")
            : store.restoreProfile(id);
          if (result === "running") {
            sendJson(res, 409, { error: { code: "PROFILE_RUNNING", message: "Hãy đóng hồ sơ trước khi chuyển vào Thùng rác" } });
          } else if (result === "missing") {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Không tìm thấy hồ sơ" } });
          } else {
            sendJson(res, 200, { id, changed: result === "changed" });
          }
          return;
        }

        if (segs.length === 1 && profileId) {
        const existing = store.getProfile(profileId);
        if (method === "PUT") {
          if (!existing) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const body = await readJsonBody(req);
          const current = store.getProfile(profileId);
          if (!current) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const next = buildPresetOrMergedProfile(
            body,
            current,
            Boolean(opts.allowPrivateProxyForTesting),
            store
          );
          let saved: NyxiumProfile;
          try {
            saved = store.upsertProfile(next, "ui_update");
          } catch (error) {
            if (error instanceof ProfileInTrashError) {
              sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
              return;
            }
            throw error;
          }
          orchestrator.syncLiveSessionPolicy(saved);
          sendJson(res, 200, serializeProfileView(saved, orchestrator));
          return;
        }
        if (method === "DELETE") {
          await orchestrator.stopProfile(profileId);
          const deleted = store.deleteProfile(profileId);
          if (!deleted) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          try {
            orchestrator.removeUserDataDir(profileId);
          } catch {
            // Best-effort cleanup of deleted profile directory.
          }
          sendJson(res, 200, { deleted: true, id: profileId });
          return;
        }
      }

      if (segs.length === 2 && method === "POST" && profileId) {
        const profile = store.getProfile(profileId);
        if (!profile) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
          return;
        }

        if (action === "adblock") {
          const b = asObj(await readJsonBody(req));
          if (!store.getProfile(profileId)) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const enabled = Boolean(b.enabled);
          const level: AdBlockLevel = b.level === "strict" ? "strict" : "standard";
          const customDomains = Array.isArray(b.customDomains)
            ? b.customDomains.filter((d): d is string => typeof d === "string")
            : undefined;
          const cnameUncloakEnabled =
            b.cnameUncloakEnabled !== undefined ? Boolean(b.cnameUncloakEnabled) : undefined;
          const stripTrackingParams =
            b.stripTrackingParams !== undefined ? Boolean(b.stripTrackingParams) : undefined;
          const result = orchestrator.updateAdBlock(profileId, {
            enabled,
            level,
            customDomains,
            cnameUncloakEnabled,
            stripTrackingParams,
          });
          sendJson(res, 200, result);
          return;
        }

        if (action === "isp-bypass") {
          const b = asObj(await readJsonBody(req));
          const currentProfile = store.getProfile(profileId);
          if (!currentProfile) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const dohRaw =
            typeof b.dohMode === "string"
              ? b.dohMode.trim().toLowerCase()
              : currentProfile.policy.dohMode;
          let dohMode: DohMode;
          if (
            dohRaw === "off" ||
            dohRaw === "cloudflare" ||
            dohRaw === "google" ||
            dohRaw === "quad9" ||
            dohRaw === "custom"
          ) {
            dohMode = dohRaw;
          } else {
            throw new Error(`Unsupported dohMode: ${dohRaw}`);
          }
          const dohCustomUrl =
            typeof b.dohCustomUrl === "string" ? b.dohCustomUrl.trim() : undefined;
          const tlsFragmentEnabled =
            b.tlsFragmentEnabled !== undefined
              ? Boolean(b.tlsFragmentEnabled)
              : currentProfile.policy.tlsFragmentEnabled;
          const tlsFragmentSize =
            b.tlsFragmentSize !== undefined
              ? Math.trunc(coerceFiniteNumber(b.tlsFragmentSize, "tlsFragmentSize", 1, 64))
              : currentProfile.policy.tlsFragmentSize;

          const result = orchestrator.updateIspBypass(profileId, {
            dohMode,
            ...(dohCustomUrl !== undefined ? { dohCustomUrl } : {}),
            tlsFragmentEnabled,
            tlsFragmentSize,
          });
          sendJson(res, 200, result);
          return;
        }

        if (action === "new-identity") {
          const out = await orchestrator.newIdentity(profileId).catch((error: unknown) => {
            if (error instanceof Error && /not found/i.test(error.message) && !store.getProfile(profileId)) return null;
            throw error;
          });
          if (out === null) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          sendJson(res, 200, {
            profile: serializeProfileView(out.profile, orchestrator),
            reopened: out.reopened,
            wipedUserDataDir: out.wipedUserDataDir,
          });
          return;
        }

        if (action === "launch") {
          const b = asObj(await readJsonBody(req));
          const startUrl = typeof b.startUrl === "string" ? b.startUrl : undefined;
          const snap = await orchestrator.launchProfile(profileId, startUrl).catch((error: unknown) => {
            if (error instanceof Error && /not found/i.test(error.message) && !store.getProfile(profileId)) return null;
            throw error;
          });
          if (snap === null) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          void scripts.runOnOpen(profileId).catch(() => undefined);
          sendJson(res, 200, snap);
          return;
        }

        if (action === "stop") {
          const stopped = await orchestrator.stopProfile(profileId);
          sendJson(res, 200, { stopped, id: profileId });
          return;
        }

        if (action === "attest") {
          sendJson(res, 200, attestFingerprintCoherence(profile));
          return;
        }

        if (action === "rotate") {
          const rotUrl = profile.proxy?.rotationUrl;
          if (!rotUrl) {
            sendJson(res, 400, {
              error: { code: "NO_ROTATION_URL", message: "Profile has no proxy rotationUrl configured" },
            });
            return;
          }
          const out = await triggerProxyRotation(rotUrl, {
            allowPrivate: Boolean(opts.allowPrivateProxyForTesting),
            dnsLookup: opts.dnsLookup,
          });
          sendJson(res, 200, {
            ...out,
            redactedUrl: redactProxyUrl(rotUrl),
          });
          return;
        }

        if (action === "align-geoip") {
          const out = await proxyPool.alignProfileLocaleToGeoIp(profileId, {
            allowPrivateTargetForTesting: Boolean(opts.allowPrivateProxyForTesting),
            dnsLookup: opts.dnsLookup,
            geoIpFetchImpl: opts.geoIpFetchImpl,
          }).catch((error: unknown) => {
            if (error instanceof Error && /not found/i.test(error.message) && !store.getProfile(profileId)) return null;
            throw error;
          });
          if (out === null) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          sendJson(res, 200, {
            profile: serializeProfileView(out.profile, orchestrator),
            geo: out.geo,
          });
          return;
        }

        if (action === "export-pack" || action === "lan-share") {
          const b = asObj(await readJsonBody(req));
          const cookies = orchestrator.getSession(profileId)
            ? (await exportProfileCookies(store, orchestrator, profileId, "json").catch(() => null))?.cookies ??
              loadCookiesFromStore(store, profileId)
            : loadCookiesFromStore(store, profileId);
          const packProfile = store.getProfile(profileId);
          if (!packProfile) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const scripts = templateStore.listUserScripts(profileId, { limit: 50 }).items;
          const zappers = templateStore.listZapperRules(profileId, { limit: 50 }).items;
          const proxyWithoutPassword = packProfile.proxy
            ? (() => {
                const { password: _pw, ...rest } = packProfile.proxy;
                return rest;
              })()
            : undefined;
          const packPayload: NyxPackPayload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            profile: {
              ...packProfile,
              ...(proxyWithoutPassword !== undefined ? { proxy: proxyWithoutPassword } : {}),
            },
            ...(packProfile.proxy?.password ? { proxyPassword: packProfile.proxy.password } : {}),
            ...(cookies.length > 0 ? { cookies } : {}),
            ...(packProfile.bookmarks && packProfile.bookmarks.length > 0
              ? { bookmarks: packProfile.bookmarks }
              : {}),
            ...(scripts.length > 0
              ? {
                  userScripts: scripts.map((s) => ({
                    id: s.id,
                    name: s.name,
                    matchPattern: s.matchPattern,
                    code: s.code,
                    enabled: s.enabled,
                    runAt: s.runAt,
                  })),
                }
              : {}),
            ...(zappers.length > 0
              ? {
                  zapperRules: zappers.map((z) => ({
                    id: z.id,
                    hostPattern: z.hostPattern,
                    cssSelector: z.cssSelector,
                  })),
                }
              : {}),
          };

          if (action === "export-pack") {
            const passphrase = typeof b.passphrase === "string" ? b.passphrase : "";
            if (passphrase.length > 0) {
              const envelope = encryptNyxPackWithPassphrase(packPayload, passphrase);
              sendJson(res, 200, { kdf: "pbkdf2-sha256", envelope });
              return;
            }
            const rawKey = crypto.randomBytes(32);
            const envelope = encryptNyxPackWithKey(packPayload, rawKey);
            sendJson(res, 200, {
              kdf: "raw",
              keyBase64Url: rawKey.toString("base64url"),
              envelope,
            });
            return;
          }

          const ttlMs = parseOptionalCoercedNumber(b.ttlMs, "ttlMs", 1, Number.MAX_SAFE_INTEGER);
          const advertiseHost =
            typeof b.advertiseHost === "string" ? b.advertiseHost : undefined;
          const ticket = await orchestrator.withActiveProfile(profileId, () => lanTransfer.createShare(
            Buffer.from(JSON.stringify(packPayload), "utf8"),
            {
              ttlMs,
              advertiseHost,
              ...(advertiseHost === "127.0.0.1" ? { bindHost: "127.0.0.1" } : {}),
            }
          ));
          if (ticket === null) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          sendJson(res, 200, ticket);
          return;
        }
      }

      if (profileId && action === "cookies") {
        if (segs.length === 2 && method === "GET") {
          if (!store.getProfile(profileId)) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const fmtParam = (parsedUrl.searchParams.get("format") ?? "json").trim().toLowerCase();
          const format: "json" | "netscape" = fmtParam === "netscape" ? "netscape" : "json";
          const out = await exportProfileCookies(store, orchestrator, profileId, format);
          sendJson(res, 200, out);
          return;
        }
        if (segs.length === 2 && method === "POST") {
          const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
          if (!store.getProfile(profileId)) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const data = typeof b.data === "string" ? b.data : JSON.stringify(b.cookies ?? []);
          const fmtRaw = typeof b.format === "string" ? b.format.trim().toLowerCase() : "auto";
          const format: "json" | "netscape" | "auto" =
            fmtRaw === "json" || fmtRaw === "netscape" ? fmtRaw : "auto";
          const out = await importProfileCookies(store, orchestrator, profileId, data, format);
          sendJson(res, 200, out);
          return;
        }
      }

      if (profileId && action === "warmup") {
        const profile = store.getProfile(profileId);
        if (!profile) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
          return;
        }
        const subAction = segs[2] ?? "";
        if (segs.length === 2 && method === "GET") {
          sendJson(res, 200, warmupRunner.getStatus(profileId));
          return;
        }
        if (segs.length === 3 && subAction === "start" && method === "POST") {
          const b = asObj(await readJsonBody(req));
          if (!store.getProfile(profileId)) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const urls = Array.isArray(b.urls)
            ? b.urls.filter((x): x is string => typeof x === "string")
            : undefined;
          const maxSites = parseOptionalCoercedNumber(
            b.maxSites,
            "maxSites",
            1,
            Number.MAX_SAFE_INTEGER
          );
          const dwellMs = parseOptionalCoercedNumber(
            b.dwellMs,
            "dwellMs",
            0,
            Number.MAX_SAFE_INTEGER
          );
          const status = await warmupRunner.start(profileId, {
            urls,
            maxSites,
            dwellMs,
            ssrfOpts: { dnsLookup: opts.dnsLookup },
          });
          sendJson(res, 200, status);
          return;
        }
        if (segs.length === 3 && subAction === "stop" && method === "POST") {
          const stopped = warmupRunner.stop(profileId);
          sendJson(res, 200, { stopped, status: warmupRunner.getStatus(profileId) });
          return;
        }
      }

      if (profileId && (action === "userscripts" || action === "zapper-rules")) {
        const profile = store.getProfile(profileId);
        if (!profile) {
          sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
          return;
        }
        let subId = "";
        if (segs[2]) {
          try {
            subId = decodeURIComponent(segs[2]);
          } catch {
            sendJson(res, 400, {
              error: { code: "VALIDATION_ERROR", message: "Invalid URL-encoded item id" },
            });
            return;
          }
        }

        if (action === "userscripts") {
          if (segs.length === 2 && method === "GET") {
            const limit = parseBoundedQueryInt(
              parsedUrl.searchParams.get("limit"),
              "limit",
              DEFAULT_PAGE_LIMIT,
              1,
              50
            );
            const offset = parseBoundedQueryInt(
              parsedUrl.searchParams.get("offset"),
              "offset",
              0,
              0,
              Number.MAX_SAFE_INTEGER
            );
            const page = templateStore.listUserScripts(profileId, { limit, offset });
            sendJson(res, 200, {
              total: page.total,
              limit: page.appliedLimit,
              offset: page.offset,
              items: page.items,
            });
            return;
          }
          if (segs.length === 2 && method === "POST") {
            const b = asObj(await readJsonBody(req, MAX_SCRIPT_JSON_BODY_BYTES));
            if (!store.getProfile(profileId)) {
              sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
              return;
            }
            const saved = templateStore.upsertUserScript(profileId, {
              ...(typeof b.id === "string" && b.id.trim().length > 0 ? { id: b.id.trim() } : {}),
              name: typeof b.name === "string" ? b.name : "",
              matchPattern: typeof b.matchPattern === "string" ? b.matchPattern : "",
              code: typeof b.code === "string" ? b.code : "",
              ...(b.enabled !== undefined ? { enabled: Boolean(b.enabled) } : {}),
              ...(b.runAt === "document_start" || b.runAt === "document_idle"
                ? { runAt: b.runAt }
                : {}),
            });
            sendJson(res, 201, saved);
            return;
          }
          if (segs.length === 3 && method === "DELETE" && subId) {
            const deleted = templateStore.deleteUserScript(profileId, subId);
            if (!deleted) {
              sendJson(res, 404, { error: { code: "NOT_FOUND", message: `UserScript "${subId}" not found` } });
              return;
            }
            sendJson(res, 200, { deleted: true, id: subId });
            return;
          }
        }

        if (action === "zapper-rules") {
          if (segs.length === 2 && method === "GET") {
            const limit = parseBoundedQueryInt(
              parsedUrl.searchParams.get("limit"),
              "limit",
              DEFAULT_PAGE_LIMIT,
              1,
              50
            );
            const offset = parseBoundedQueryInt(
              parsedUrl.searchParams.get("offset"),
              "offset",
              0,
              0,
              Number.MAX_SAFE_INTEGER
            );
            const page = templateStore.listZapperRules(profileId, { limit, offset });
            sendJson(res, 200, {
              total: page.total,
              limit: page.appliedLimit,
              offset: page.offset,
              items: page.items,
            });
            return;
          }
          if (segs.length === 2 && method === "POST") {
            const b = asObj(await readJsonBody(req));
            if (!store.getProfile(profileId)) {
              sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
              return;
            }
            const saved = templateStore.addZapperRule(profileId, {
              ...(typeof b.id === "string" && b.id.trim().length > 0 ? { id: b.id.trim() } : {}),
              hostPattern: typeof b.hostPattern === "string" ? b.hostPattern : "*",
              cssSelector: typeof b.cssSelector === "string" ? b.cssSelector : "",
            });
            sendJson(res, 201, saved);
            return;
          }
          if (segs.length === 3 && method === "DELETE" && subId) {
            const deleted = templateStore.deleteZapperRule(profileId, subId);
            if (!deleted) {
              sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Zapper rule "${subId}" not found` } });
              return;
            }
            sendJson(res, 200, { deleted: true, id: subId });
            return;
          }
        }
      }
      }

      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Unknown API action" } });
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(
          res,
          413,
          {
            error: {
              code: "PAYLOAD_TOO_LARGE",
              message: err.message,
            },
          },
          true
        );
        return;
      }
      if (err instanceof ProfileInTrashError) {
        sendJson(res, 409, { error: { code: "CONFLICT", message: err.message } });
        return;
      }
      if (err instanceof UpdateConflictError || err instanceof EngineConflictError) {
        sendJson(res, 409, {
          error: {
            code: "CONFLICT",
            message: err.message,
          },
        });
        return;
      }
      sendJson(res, 400, {
        error: {
          code: "VALIDATION_ERROR",
          message: err instanceof Error ? err.message : "Bad request",
        },
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, listenHost, () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to resolve bound UI server port");
  }
  boundPort = addr.port;

  try {
    fs.writeFileSync(
      agentRuntimeFile,
      JSON.stringify({ port: boundPort, token: sessionToken, pid: process.pid }) + "\n",
      { encoding: "utf8", mode: 0o600 }
    );
  } catch {
    // Non-fatal in restricted sandboxes.
  }

  return {
    port: boundPort,
    url: `http://${listenHost}:${boundPort}`,
    sessionToken,
    store,
    proxyPool,
    templateStore,
    warmupRunner,
    synchronizer,
    orchestrator,
    engineService,
    appUpdater,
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
    stop: async () => {
      scheduler.stop();
      await scripts.stopRun().catch(() => undefined);
      await mcpHttp.close().catch(() => undefined);
      synchronizer.stop();
      warmupRunner.stopAll();
      await lanTransfer.stop();
      await orchestrator.stopAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
      try {
        if (fs.existsSync(agentRuntimeFile)) {
          const cur = JSON.parse(fs.readFileSync(agentRuntimeFile, "utf8")) as { port?: number };
          if (cur.port === boundPort) fs.rmSync(agentRuntimeFile, { force: true });
        }
      } catch {
        // ignore
      }
    },
  };
}

if (import.meta.main) {
  const portEnv = process.env.NYXIUM_UI_PORT ? Number(process.env.NYXIUM_UI_PORT) : 43180;
  const ui = await startNyxiumUiServer({ port: Number.isInteger(portEnv) ? portEnv : 43180 });
  if (!ui.store.hasStoredProfiles()) {
    ui.store.upsertProfile(
      createNyxiumProfilePreset({
        id: "nyx_default_us",
        customNo: "1",
        group: "Default",
        name: "Nyxium Default (US Windows)",
        os: "windows",
        countryCode: "US",
        adBlockEnabled: true,
        adBlockLevel: "standard",
      }),
      "seed_default"
    );
    ui.store.upsertProfile(
      createNyxiumProfilePreset({
        id: "nyx_work_vn",
        customNo: "2",
        group: "Default",
        name: "Workstation VN (AdBlock Off)",
        os: "windows",
        countryCode: "VN",
        adBlockEnabled: false,
        adBlockLevel: "standard",
        dohMode: "cloudflare",
        tlsFragmentEnabled: true,
      }),
      "seed_default"
    );
  }
  console.log(`Nyxium Control Center listening on ${ui.url}`);

  let signalStopping = false;
  const handleGracefulShutdown = () => {
    if (signalStopping) return;
    signalStopping = true;
    void ui.stop().finally(() => process.exit(0));
  };
  const procWithSignals = process as unknown as {
    once?: (event: string, listener: () => void) => void;
  };
  procWithSignals.once?.("SIGINT", handleGracefulShutdown);
  procWithSignals.once?.("SIGTERM", handleGracefulShutdown);

  // Auto-exit idle sidecar if the parent NyxiumManager.exe terminates abruptly (e.g. crash or rebuild),
  // while preserving running browser sessions until they are closed.
  const managerPidRaw = process.env.NYXIUM_MANAGER_PID ? Number(process.env.NYXIUM_MANAGER_PID) : 0;
  if (Number.isInteger(managerPidRaw) && managerPidRaw > 0) {
    let shuttingDown = false;
    const parentWatch: ReturnType<typeof setInterval> = setInterval(() => {
      if (shuttingDown) return;
      try {
        process.kill(managerPidRaw, 0);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | null)?.code;
        if (code === "EPERM") return;
        if (ui.orchestrator.listSessions().length > 0) return;
        shuttingDown = true;
        clearInterval(parentWatch);
        void ui.stop().finally(() => process.exit(0));
      }
    }, 2000);
    const timerHandle: unknown = parentWatch;
    if (typeof timerHandle === "object" && timerHandle !== null && "unref" in timerHandle && typeof (timerHandle as { unref?: unknown }).unref === "function") {
      (timerHandle as { unref: () => void }).unref();
    }
  }
}
