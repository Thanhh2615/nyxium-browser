import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import { generateSafeProfileId } from "../config/profile_id";
import {
  NYXIUM_ENGINE_VERSION,
  coerceFiniteNumber,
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
  BrowserEngineService,
  defaultEngineStateDir,
} from "../runtime/browser_engine";
import { CookieWarmupRunner } from "../runtime/cookie_warmup";
import {
  NyxiumProcessOrchestrator,
  type BrowserSpawnerFn,
  type CdpDriverFactory,
} from "../runtime/process_orchestrator";
import { DEFAULT_PAGE_LIMIT, ProfileStore } from "../runtime/profile_store";
import { WindowSynchronizer, type SynchronizerAction } from "../runtime/synchronizer";
import {
  TemplateAndScriptStore,
  parseNoiseStrategy,
  parseOsType,
  parsePartialPolicy,
} from "../runtime/template_and_script_store";
import { renderDashboardHtml } from "./dashboard_html";
import {
  MAX_BULK_JSON_BODY_BYTES,
  MAX_SCRIPT_JSON_BODY_BYTES,
  PayloadTooLargeError,
  asObj,
  extractRequestToken,
  isNyxPackEnvelopeOrString,
  isPlainObject,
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
  mobileRepoUrl?: string | undefined;
  sessionToken?: string | undefined;
  repoRoot?: string | undefined;
  allowPrivateProxyForTesting?: boolean | undefined;
  dnsLookup?: SsrfValidationOptions["dnsLookup"] | undefined;
  dohFetchImpl?: typeof fetch | undefined;
  geoIpFetchImpl?: GeoIpFetchFn | undefined;
  spawnBrowser?: BrowserSpawnerFn | undefined;
  cdpDriverFactory?: CdpDriverFactory | undefined;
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
  stop: () => Promise<void>;
}

export async function startNyxiumUiServer(opts: UiServerOptions = {}): Promise<UiServerHandle> {
  const repoRoot = opts.repoRoot ?? path.resolve(import.meta.dir, "..", "..", "..");
  const defaultDataRoot =
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Nyxium")
      : path.join(repoRoot, "build", "nyxium_ui_data");
  const dbPath = opts.dbPath ?? path.join(defaultDataRoot, "nyxium_profiles.sqlite");
  const userDataRoot = opts.userDataRoot ?? path.join(defaultDataRoot, "Profiles");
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
  let orchestrator: NyxiumProcessOrchestrator | undefined;
  const engineService = new BrowserEngineService({
    repoRoot,
    stateDir: opts.engineStateDir ?? defaultEngineStateDir(repoRoot),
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
      res.end(renderDashboardHtml(sessionToken));
      return;
    }

    if (method === "GET" && reqPath === "/assets/logo.png") {
      if (fs.existsSync(logoPath)) {
        res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" });
        res.end(fs.readFileSync(logoPath));
      } else {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (method === "GET" && reqPath === "/favicon.ico") {
      if (fs.existsSync(icoPath)) {
        res.writeHead(200, { "Content-Type": "image/x-icon", "Cache-Control": "public, max-age=3600" });
        res.end(fs.readFileSync(icoPath));
      } else {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (method === "GET" && reqPath.startsWith("/assets/fonts/")) {
      const fontFile = reqPath.slice("/assets/fonts/".length);
      if (ALLOWED_FONT_FILES.has(fontFile)) {
        const fontPath = path.join(fontsDir, fontFile);
        if (fs.existsSync(fontPath)) {
          res.writeHead(200, {
            "Content-Type": "font/woff2",
            "Cache-Control": "public, max-age=86400",
          });
          res.end(fs.readFileSync(fontPath));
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
        engineVersion: NYXIUM_ENGINE_VERSION,
        runningCount: orchestrator.listSessions().length,
      });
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
    if (!constantTimeTokenMatch(providedTok, sessionToken)) {
      sendJson(res, 401, { error: { code: "UNAUTHORIZED", message: "Missing or invalid X-Nyxium-Token" } });
      return;
    }

    try {
      if (method === "GET" && reqPath === "/api/status") {
        const page = store.listProfiles({ limit: 50, offset: 0 });
        const sessions = orchestrator.listSessions();
        sendJson(res, 200, {
          engineVersion: NYXIUM_ENGINE_VERSION,
          totalProfiles: page.total,
          runningCount: sessions.length,
          sessions,
        });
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
        const rawUrl = typeof b.url === "string" ? b.url : undefined;
        const progress = await engineService.startDownload(rawUrl !== undefined ? { url: rawUrl } : {});
        sendJson(res, 202, progress);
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

      if (method === "GET" && reqPath === "/api/profiles") {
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
        const page = store.listProfiles({ limit, offset });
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

        if (segs.length === 1 && profileId) {
        const existing = store.getProfile(profileId);
        if (method === "PUT") {
          if (!existing) {
            sendJson(res, 404, { error: { code: "NOT_FOUND", message: `Profile "${profileId}" not found` } });
            return;
          }
          const body = await readJsonBody(req);
          const next = buildPresetOrMergedProfile(
            body,
            existing,
            Boolean(opts.allowPrivateProxyForTesting),
            store
          );
          const saved = store.upsertProfile(next, "ui_update");
          orchestrator.updateAdBlock(profileId, {
            enabled: saved.policy.adBlockEnabled,
            level: saved.policy.adBlockLevel,
            customDomains: saved.policy.adBlockCustomDomains,
            cnameUncloakEnabled: saved.policy.cnameUncloakEnabled,
            stripTrackingParams: saved.policy.stripTrackingParams,
          });
          orchestrator.updateIspBypass(profileId, {
            dohMode: saved.policy.dohMode,
            dohCustomUrl: saved.policy.dohCustomUrl,
            tlsFragmentEnabled: saved.policy.tlsFragmentEnabled,
            tlsFragmentSize: saved.policy.tlsFragmentSize,
          });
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
          const dohRaw =
            typeof b.dohMode === "string"
              ? b.dohMode.trim().toLowerCase()
              : profile.policy.dohMode;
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
              : profile.policy.tlsFragmentEnabled;
          const tlsFragmentSize =
            b.tlsFragmentSize !== undefined
              ? Math.trunc(coerceFiniteNumber(b.tlsFragmentSize, "tlsFragmentSize", 1, 64))
              : profile.policy.tlsFragmentSize;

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
          const out = await orchestrator.newIdentity(profileId);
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
          const snap = await orchestrator.launchProfile(profileId, startUrl);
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
          });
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
          const scripts = templateStore.listUserScripts(profileId, { limit: 50 }).items;
          const zappers = templateStore.listZapperRules(profileId, { limit: 50 }).items;
          const proxyWithoutPassword = profile.proxy
            ? (() => {
                const { password: _pw, ...rest } = profile.proxy;
                return rest;
              })()
            : undefined;
          const packPayload: NyxPackPayload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            profile: {
              ...profile,
              ...(proxyWithoutPassword !== undefined ? { proxy: proxyWithoutPassword } : {}),
            },
            ...(profile.proxy?.password ? { proxyPassword: profile.proxy.password } : {}),
            ...(cookies.length > 0 ? { cookies } : {}),
            ...(profile.bookmarks && profile.bookmarks.length > 0
              ? { bookmarks: profile.bookmarks }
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
          const ticket = await lanTransfer.createShare(
            Buffer.from(JSON.stringify(packPayload), "utf8"),
            {
              ttlMs,
              advertiseHost,
              ...(advertiseHost === "127.0.0.1" ? { bindHost: "127.0.0.1" } : {}),
            }
          );
          sendJson(res, 200, ticket);
          return;
        }
      }

      if (profileId && action === "cookies") {
        if (segs.length === 2 && method === "GET") {
          const fmtParam = (parsedUrl.searchParams.get("format") ?? "json").trim().toLowerCase();
          const format: "json" | "netscape" = fmtParam === "netscape" ? "netscape" : "json";
          const out = await exportProfileCookies(store, orchestrator, profileId, format);
          sendJson(res, 200, out);
          return;
        }
        if (segs.length === 2 && method === "POST") {
          const b = asObj(await readJsonBody(req, MAX_BULK_JSON_BODY_BYTES));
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
    stop: async () => {
      synchronizer.stop();
      warmupRunner.stopAll();
      await lanTransfer.stop();
      await orchestrator.stopAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
    },
  };
}

if (import.meta.main) {
  const portEnv = process.env.NYXIUM_UI_PORT ? Number(process.env.NYXIUM_UI_PORT) : 43180;
  const ui = await startNyxiumUiServer({ port: Number.isInteger(portEnv) ? portEnv : 43180 });
  if (ui.store.listProfiles({ limit: 1 }).total === 0) {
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
}
