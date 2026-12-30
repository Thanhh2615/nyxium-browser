import { assertSafeProfileId } from "../config/profile_id";
import type { NyxiumProfile } from "../config/profile_schema";
import { constantTimeTokenMatch, extractBearerHeader } from "./cdp_client";
import { readLocalApiKey } from "./local_api_key";
import type { NyxiumProcessOrchestrator } from "./process_orchestrator";
import type { ProfileStore } from "./profile_store";
import { buildPresetOrMergedProfile } from "../ui/profile_serializer";
import type { ApiKeyStore } from "./settings_store";

export interface AdsPowerApiDeps {
  store: ProfileStore;
  orchestrator: NyxiumProcessOrchestrator;
  allowPrivateProxyForTesting?: boolean | undefined;
  localApiKeyPath?: string | undefined;
  apiKeyStore?: ApiKeyStore | undefined;
  onProfileLaunched?: ((profileId: string) => void) | undefined;
}

function ok(data: Record<string, unknown> = {}, msg = "Success"): Response {
  return Response.json({ code: 0, msg, data });
}

function fail(msg: string, code = -1, httpStatus = 200): Response {
  return Response.json({ code, msg, data: {} }, { status: httpStatus });
}

function intParam(raw: string | null, fallback: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.trunc(parsed));
}

function normalizeGroupId(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  const text = String(raw).trim();
  return text === "0" ? "" : text;
}

function normalizeProfileIds(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function checkLocalApiOriginAndContentType(req: Request): Response | null {
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "[::1]") {
        return fail("non-local origin forbidden", -1, 403);
      }
    } catch {
      return fail("non-local origin forbidden", -1, 403);
    }
  }
  if (req.method === "POST") {
    const contentType = (req.headers.get("content-type") ?? "").split(";", 1)[0]!.trim().toLowerCase();
    if (contentType && contentType !== "application/json") {
      return fail("content-type must be application/json");
    }
  }
  return null;
}

function checkLocalApiAuth(req: Request, deps: AdsPowerApiDeps): Response | null {
  const url = new URL(req.url);
  const header = req.headers.get("authorization") ?? "";
  const headerKey = extractBearerHeader(header);
  const apiKeyHeader = req.headers.get("x-api-key") ?? "";
  const queryKey = url.searchParams.get("api_key") ?? "";
  const provided = headerKey || apiKeyHeader || queryKey;

  const fileConfig = deps.localApiKeyPath ? readLocalApiKey(deps.localApiKeyPath) : { required: false };
  const hasActiveLocalApiDbKeys = Boolean(deps.apiKeyStore?.hasActiveKeyForScope("local-api"));
  const required = Boolean(fileConfig.required || hasActiveLocalApiDbKeys);
  if (provided && deps.apiKeyStore?.verify(provided, "local-api")) return null;
  if (provided && fileConfig.key && constantTimeTokenMatch(provided, fileConfig.key)) {
    return null;
  }
  if (!required) return null;
  return fail("missing or wrong API key", -1, 401);
}

async function resolvePuppeteerWsEndpoint(cdpPort: number, fallback: string): Promise<string> {
  if (cdpPort <= 0) return fallback;
  try {
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`, {
      signal: AbortSignal.timeout(500),
    });
    if (res.ok) {
      const json = (await res.json()) as { webSocketDebuggerUrl?: unknown };
      if (typeof json.webSocketDebuggerUrl === "string" && json.webSocketDebuggerUrl.startsWith("ws://")) {
        return json.webSocketDebuggerUrl;
      }
    }
  } catch {
    // Fall back to ws:// loopback URL when CDP HTTP isn't live (e.g. stubbed test drivers).
  }
  return `ws://127.0.0.1:${cdpPort}/devtools/browser`;
}

function parseProxyUrlString(raw: string): UpstreamProxyLike {
  const trimmed = raw.trim();
  if (/[\x00-\x1f\x7f]/.test(trimmed)) throw new Error("Invalid proxy URL");
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("Invalid proxy URL");
  }
  const protocol = parsed.protocol.replace(":", "").toLowerCase();
  if (protocol !== "http" && protocol !== "https" && protocol !== "socks5") {
    throw new Error(`Unsupported proxy protocol: ${protocol}`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const port = Number(parsed.port || (protocol === "https" ? 443 : 80));
  if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error("Invalid proxy URL host/port");
  }
  return {
    protocol,
    host,
    port,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
  } as UpstreamProxyLike;
}

function parseAdsPowerProxy(body: Record<string, unknown>): UpstreamProxyLike | null | undefined {
  const rawConfig = body.user_proxy_config ?? body.proxy_config;
  if (rawConfig === undefined && body.proxy_url === undefined) return undefined;
  if (rawConfig === null) return null;
  if (typeof rawConfig === "string") {
    const trimmed = rawConfig.trim();
    if (!trimmed || trimmed.toLowerCase() === "noproxy" || trimmed.toLowerCase() === "direct") return null;
    return parseProxyUrlString(trimmed);
  }
  const cfg =
    typeof rawConfig === "object" && rawConfig !== null
      ? (rawConfig as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  const soft = String(cfg.proxy_soft ?? "").trim().toLowerCase();
  const typeRaw = String(cfg.proxy_type ?? "http").trim().toLowerCase();
  if (soft === "noproxy" || typeRaw === "noproxy" || typeRaw === "direct" || typeRaw === "no_proxy") {
    return null;
  }
  const host = typeof cfg.proxy_host === "string" ? cfg.proxy_host.trim() : "";
  const portRaw = cfg.proxy_port;
  const hasProxyFields =
    host.length > 0 ||
    (typeof portRaw === "string" && portRaw.trim().length > 0) ||
    (typeof portRaw === "number" && Number.isFinite(portRaw));
  if (!hasProxyFields) {
    if (typeof body.proxy_url === "string" && body.proxy_url.trim()) {
      const topUrl = body.proxy_url.trim();
      if (/^(https?|socks5):\/\//i.test(topUrl)) return parseProxyUrlString(topUrl);
    }
    return undefined;
  }
  const port = Number(portRaw);
  if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error("Invalid proxy_host / proxy_port");
  }
  const protocol = typeRaw.includes("socks5")
    ? "socks5"
    : typeRaw === "https"
      ? "https"
      : "http";
  const username =
    typeof cfg.proxy_user === "string" && cfg.proxy_user
      ? cfg.proxy_user
      : typeof cfg.proxy_username === "string" && cfg.proxy_username
        ? cfg.proxy_username
        : undefined;
  const password =
    typeof cfg.proxy_password === "string" && cfg.proxy_password
      ? cfg.proxy_password
      : typeof cfg.proxy_pass === "string" && cfg.proxy_pass
        ? cfg.proxy_pass
        : undefined;
  const rotationUrl =
    typeof cfg.proxy_url === "string" && cfg.proxy_url.trim() ? cfg.proxy_url.trim() : undefined;
  return {
    protocol,
    host,
    port,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(rotationUrl ? { rotationUrl } : {}),
  } as UpstreamProxyLike;
}

type UpstreamProxyLike = NonNullable<NyxiumProfile["proxy"]>;

function resolveRuntimeFromAdsPowerBody(body: Record<string, unknown>): string | undefined {
  if (typeof body.browser_runtime === "string" && body.browser_runtime.trim()) {
    return body.browser_runtime.trim();
  }
  if (typeof body.engine === "string" && body.engine.trim()) {
    const engine = body.engine.trim().toLowerCase();
    if (engine === "firefox") return "firefox-159";
    if (engine === "chromium") return "chromium-159";
    if (engine === "cloakbrowser" || engine === "cloak") return "cloakbrowser";
    if (engine === "nyxium" || engine === "chromium-154") return "nyxium";
    return engine;
  }
  return undefined;
}

function userRecord(profile: NyxiumProfile, serial: number, orchestrator: NyxiumProcessOrchestrator): Record<string, unknown> {
  const session = orchestrator.getSession(profile.id);
  const created = Date.parse(profile.createdAt);
  const lastOpen = session ? Date.parse(session.startedAt) : NaN;
  return {
    user_id: profile.id,
    name: profile.name,
    group_id: profile.group ?? "",
    serial_number: String(serial),
    created_time: Number.isFinite(created) ? Math.floor(created / 1000) : 0,
    last_open_time: Number.isFinite(lastOpen) ? Math.floor(lastOpen / 1000) : 0,
    domain_name: "",
    username: profile.username ?? "",
    remark: profile.notes ?? "",
    browser_runtime: profile.browserRuntime ?? "nyxium",
    ip: profile.proxy?.host ?? "",
    ip_country: "",
    proxy_host: profile.proxy?.host ?? "",
    proxy_port: profile.proxy?.port ? String(profile.proxy.port) : "",
    proxy_type: profile.proxy?.protocol ?? "",
  };
}

function cookiesForUrls(cookies: Array<Record<string, unknown>>, urls: readonly string[]): Array<Record<string, unknown>> {
  if (urls.length === 0) return cookies;
  const hosts = urls.flatMap((raw) => {
    try {
      return [new URL(raw).hostname.toLowerCase()];
    } catch {
      return [];
    }
  });
  if (hosts.length === 0) return cookies;
  return cookies.filter((cookie) => {
    const domain = String(cookie.domain ?? "").replace(/^\./, "").toLowerCase();
    if (!domain) return false;
    return hosts.some((host) => host === domain || host.endsWith(`.${domain}`));
  });
}

async function handleNewIdentity(req: Request, deps: AdsPowerApiDeps): Promise<Response> {
  if (req.method !== "POST") return fail("method not allowed");
  const contentType = (req.headers.get("content-type") ?? "").split(";", 1)[0]!.trim().toLowerCase();
  if (contentType !== "application/json") return fail("content-type must be application/json");
  const body = (await req.json().catch(() => null)) as { profile_id?: unknown } | null;
  const profileId = typeof body?.profile_id === "string" ? body.profile_id.trim() : "";
  if (!profileId) return fail("missing profile_id");
  let safeId: string;
  try {
    safeId = assertSafeProfileId(profileId);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "invalid profile_id");
  }
  if (!deps.store.getProfile(safeId)) return fail(`no such profile: ${safeId}`);
  try {
    const wasRunning = Boolean(deps.orchestrator.getSession(safeId));
    if (wasRunning) await deps.orchestrator.stopProfile(safeId);
    await deps.orchestrator.newIdentity(safeId);
    let reopened = false;
    if (wasRunning) {
      await deps.orchestrator.launchProfile(safeId);
      reopened = true;
      deps.onProfileLaunched?.(safeId);
    }
    return ok({ profile_id: safeId, reopened });
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

export function isAdsPowerLocalApiPath(pathname: string): boolean {
  return (
    pathname === "/status" ||
    pathname === "/api/v1/status" ||
    /^\/api\/v1\/browser\/(start|stop|active|cookies)$/.test(pathname) ||
    /^\/api\/v1\/group\/(list|create)$/.test(pathname) ||
    /^\/api\/v1\/user\/(list|create|update|delete)$/.test(pathname) ||
    pathname === "/api/v2/browser-profile/delete-cache" ||
    pathname === "/api/v2/browser-profile/new-identity"
  );
}

export async function handleAdsPowerRequest(req: Request, deps: AdsPowerApiDeps): Promise<Response | null> {
  const url = new URL(req.url);
  const { pathname, searchParams } = url;
  if (!isAdsPowerLocalApiPath(pathname)) return null;

  const csrfFailure = checkLocalApiOriginAndContentType(req);
  if (csrfFailure) return csrfFailure;

  const authFailure = checkLocalApiAuth(req, deps);
  if (authFailure) return authFailure;

  if (pathname === "/status" || pathname === "/api/v1/status") {
    if (req.method !== "GET") return fail("method not allowed");
    return ok({ status: "ok", version: "1.0.0", service: "Nyxium Local API" });
  }

  if (pathname === "/api/v1/browser/start") {
    if (req.method !== "GET" && req.method !== "POST") return fail("method not allowed");
    let userId = searchParams.get("user_id") ?? "";
    if (!userId && req.method === "POST") {
      const body = (await req.json().catch(() => null)) as { user_id?: unknown } | null;
      userId = typeof body?.user_id === "string" ? body.user_id.trim() : "";
    }
    if (!userId) return fail("missing user_id");
    let safeId: string;
    try {
      safeId = assertSafeProfileId(userId);
    } catch {
      return fail(`no such profile: ${userId}`);
    }
    if (!deps.store.getProfile(safeId)) return fail(`no such profile: ${userId}`);
    try {
      const wasRunning = Boolean(deps.orchestrator.getSession(safeId));
      const snapshot = await deps.orchestrator.launchProfile(safeId);
      if (!wasRunning) deps.onProfileLaunched?.(safeId);
      if (snapshot.engine === "firefox-159" || !snapshot.wsUrl) {
        return ok({
          ws: { puppeteer: "", selenium: "" },
          debug_port: "",
          webdriver: "",
          browser_runtime: snapshot.engine ?? "nyxium",
          warning: "Firefox runtime does not expose CDP; connect via Firefox remote debugging is unavailable.",
        });
      }
      const wsEndpoint = await resolvePuppeteerWsEndpoint(snapshot.cdpPort, snapshot.wsUrl);
      return ok({
        ws: { puppeteer: wsEndpoint, selenium: "" },
        debug_port: String(snapshot.cdpPort),
        webdriver: "",
        browser_runtime: snapshot.engine ?? "nyxium",
      });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  if (pathname === "/api/v1/browser/stop") {
    if (req.method !== "GET" && req.method !== "POST") return fail("method not allowed");
    let userId = searchParams.get("user_id") ?? "";
    if (!userId && req.method === "POST") {
      const body = (await req.json().catch(() => null)) as { user_id?: unknown } | null;
      userId = typeof body?.user_id === "string" ? body.user_id.trim() : "";
    }
    if (!userId) return fail("missing user_id");
    try {
      const safeId = assertSafeProfileId(userId);
      const stopped = await deps.orchestrator.stopProfile(safeId);
      if (!stopped) return fail(`profile not running: ${userId}`);
      return ok({});
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  if (pathname === "/api/v1/browser/active") {
    if (req.method !== "GET") return fail("method not allowed");
    const userId = searchParams.get("user_id") ?? "";
    if (!userId) return fail("missing user_id");
    const snapshot = deps.orchestrator.getSession(userId);
    if (!snapshot) return ok({ status: "Inactive" });
    if (!snapshot.wsUrl) {
      return ok({ status: "Active", lifecycle: "running", browser_runtime: snapshot.engine ?? "nyxium" });
    }
    const wsEndpoint = await resolvePuppeteerWsEndpoint(snapshot.cdpPort, snapshot.wsUrl);
    return ok({
      status: "Active",
      lifecycle: "running",
      ws: { puppeteer: wsEndpoint, selenium: "" },
      debug_port: String(snapshot.cdpPort),
      browser_runtime: snapshot.engine ?? "nyxium",
    });
  }

  if (pathname === "/api/v1/browser/cookies") {
    if (req.method !== "GET") return fail("method not allowed");
    const userId = searchParams.get("user_id") ?? "";
    if (!userId) return fail("missing user_id");
    if (!deps.orchestrator.getSession(userId)) return fail(`profile not running: ${userId}`);
    const urls = (searchParams.get("urls") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    try {
      const driver = await deps.orchestrator.getCdpDriver(userId);
      const result = await driver.sendCommand<{ cookies?: Array<Record<string, unknown>> }>(
        "Network.getAllCookies",
        {},
        "isolated_utility"
      );
      const cookies = cookiesForUrls(result.cookies ?? [], urls).map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        httpOnly: Boolean(cookie.httpOnly),
        secure: Boolean(cookie.secure),
        expires: typeof cookie.expires === "number" ? cookie.expires : -1,
        sameSite: cookie.sameSite ?? "Lax",
      }));
      return ok({ cookies });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  if (pathname === "/api/v2/browser-profile/delete-cache") {
    if (req.method !== "POST") return fail("method not allowed");
    let ids: string[] = [];
    try {
      const body = (await req.json()) as { profile_id?: unknown };
      ids = normalizeProfileIds(body?.profile_id);
    } catch {
      ids = [];
    }
    let cleared = 0;
    for (const id of ids) {
      try {
        const safeId = assertSafeProfileId(id);
        if (!deps.store.getProfile(safeId)) continue;
        await deps.orchestrator.clearCache(safeId);
        cleared += 1;
      } catch {
        // AdsPower clients fire-and-forget; ignore unknown/invalid IDs.
      }
    }
    return ok({ cleared });
  }

  if (pathname === "/api/v2/browser-profile/new-identity") {
    return handleNewIdentity(req, deps);
  }

  if (pathname === "/api/v1/group/list") {
    if (req.method !== "GET") return fail("method not allowed");
    const page = intParam(searchParams.get("page"), 1);
    const pageSize = Math.min(200, intParam(searchParams.get("page_size"), 100));
    const names = deps.store.listGroups().sort();
    const list = names.slice((page - 1) * pageSize, page * pageSize).map((name) => ({
      group_id: name,
      group_name: name,
    }));
    return ok({ list, page, page_size: pageSize });
  }

  if (pathname === "/api/v1/group/create") {
    if (req.method !== "POST") return fail("method not allowed");
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return fail("invalid JSON body");
    }
    const name = typeof body?.group_name === "string" ? body.group_name.trim() : "";
    if (!name) return fail("missing group_name");
    try {
      deps.store.registerGroup(name);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
    return ok({ group_id: name });
  }

  if (pathname === "/api/v1/user/list") {
    if (req.method !== "GET") return fail("method not allowed");
    const page = intParam(searchParams.get("page"), 1);
    const pageSize = Math.min(200, intParam(searchParams.get("page_size"), 100));
    const all = deps.store.listAllProfilesForExport();
    const serialById = new Map(all.map((profile, index) => [profile.id, index + 1]));
    let rows = all.map((profile) => ({
      profile,
      serial: serialById.get(profile.id) ?? 1,
      createdAtMs: Date.parse(profile.createdAt) || 0,
      lastOpenMs: deps.orchestrator.getSession(profile.id)?.startedAt
        ? Date.parse(deps.orchestrator.getSession(profile.id)!.startedAt) || 0
        : 0,
    }));
    const groupParam = searchParams.get("group_id");
    if (groupParam !== null) {
      const want = normalizeGroupId(groupParam);
      rows = rows.filter((row) => normalizeGroupId(row.profile.group) === want);
    }
    const userId = searchParams.get("user_id");
    if (userId) rows = rows.filter((row) => row.profile.id === userId);
    const sortRaw = searchParams.get("user_sort");
    if (sortRaw) {
      try {
        const sort = JSON.parse(sortRaw) as Record<string, string>;
        if (sort.created_time) {
          const dir = sort.created_time === "asc" ? 1 : -1;
          rows.sort((a, b) => (a.createdAtMs - b.createdAtMs) * dir);
        } else if (sort.last_open_time) {
          const dir = sort.last_open_time === "asc" ? 1 : -1;
          rows.sort((a, b) => (a.lastOpenMs - b.lastOpenMs) * dir);
        }
      } catch {
        // ignore malformed sort
      }
    }
    const list = rows
      .slice((page - 1) * pageSize, page * pageSize)
      .map((row) => userRecord(row.profile, row.serial, deps.orchestrator));
    return ok({ list, page, page_size: pageSize });
  }

  if (pathname === "/api/v1/user/create") {
    if (req.method !== "POST") return fail("method not allowed");
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return fail("invalid JSON body");
    }
    try {
      const nameRaw = typeof body.name === "string" ? body.name.trim() : "";
      if (!nameRaw) return fail("missing name");
      if (nameRaw.length > 120) return fail("name too long");
      const group = normalizeGroupId(body.group_id);
      let proxy: unknown = parseAdsPowerProxy(body);
      if (proxy === null) proxy = undefined;
      const payload: Record<string, unknown> = {
        name: nameRaw,
        ...(group ? { group } : {}),
        ...(typeof body.folder_id === "string" && body.folder_id.trim() ? { folderId: body.folder_id.trim() } : {}),
        ...(Array.isArray(body.tags) ? { tags: body.tags } : {}),
        ...(body.username !== undefined ? { username: body.username } : {}),
        ...(body.password !== undefined ? { password: body.password } : {}),
        ...(body.fakey !== undefined ? { totpSecret: body.fakey } : {}),
        ...(body.remark !== undefined ? { notes: body.remark } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
        ...(body.email_password !== undefined ? { emailPassword: body.email_password } : {}),
        ...(body.platform !== undefined ? { platform: body.platform } : {}),
        ...(body.acc_id !== undefined || body.accId !== undefined ? { accId: body.acc_id ?? body.accId } : {}),
        ...(resolveRuntimeFromAdsPowerBody(body) ? { browserRuntime: resolveRuntimeFromAdsPowerBody(body) } : {}),
        ...(proxy !== undefined ? { proxy } : {}),
      };
      const profile = buildPresetOrMergedProfile(
        payload,
        null,
        Boolean(deps.allowPrivateProxyForTesting),
        deps.store
      );
      const saved = deps.store.upsertProfile(profile, "adspower_create");
      if (group) {
        try {
          deps.store.registerGroup(group);
        } catch {
          // ignore registry errors
        }
      }
      return ok({ id: saved.id });
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  if (pathname === "/api/v1/user/update") {
    if (req.method !== "POST") return fail("method not allowed");
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return fail("invalid JSON body");
    }
    const id = typeof body.user_id === "string" ? body.user_id.trim() : "";
    if (!id) return fail("missing user_id");
    let safeId: string;
    try {
      safeId = assertSafeProfileId(id);
    } catch {
      return fail(`no such profile: ${id}`);
    }
    const existing = deps.store.getProfile(safeId);
    if (!existing) return fail(`no such profile: ${id}`);
    try {
      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) {
        if (typeof body.name !== "string" || !body.name.trim()) return fail("name must be a non-empty string");
        patch.name = body.name.trim();
      }
      if (body.group_id !== undefined) {
        patch.group = normalizeGroupId(body.group_id) || "";
      }
      if (body.folder_id !== undefined) patch.folderId = body.folder_id;
      if (body.username !== undefined) patch.username = body.username;
      if (body.password !== undefined) patch.password = body.password;
      if (body.fakey !== undefined) patch.totpSecret = body.fakey;
      if (body.remark !== undefined) patch.notes = body.remark;
      if (body.email !== undefined) patch.email = body.email;
      if (body.email_password !== undefined) patch.emailPassword = body.email_password;
      if (body.platform !== undefined) patch.platform = body.platform;
      if (body.acc_id !== undefined || body.accId !== undefined) patch.accId = body.acc_id ?? body.accId;
      if (body.tags !== undefined) patch.tags = body.tags;
      const runtime = resolveRuntimeFromAdsPowerBody(body);
      if (runtime !== undefined) patch.browserRuntime = runtime;
      const proxy = parseAdsPowerProxy(body);
      if (proxy !== undefined) patch.proxy = proxy;
      if (Object.keys(patch).length === 0) {
        return fail("nothing to update: send name, account fields or user_proxy_config");
      }
      const merged = buildPresetOrMergedProfile(
        patch,
        existing,
        Boolean(deps.allowPrivateProxyForTesting),
        deps.store
      );
      deps.store.upsertProfile(merged, "adspower_update");
      if (typeof patch.group === "string" && patch.group.trim()) {
        try {
          deps.store.registerGroup(patch.group);
        } catch {
          // ignore
        }
      }
      return ok({});
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  }

  if (pathname === "/api/v1/user/delete") {
    if (req.method !== "POST") return fail("method not allowed");
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return fail("invalid JSON body");
    }
    const ids = normalizeProfileIds(body.user_ids ?? body.user_id);
    let deleted = 0;
    const locked: string[] = [];
    for (const id of ids) {
      let safeId: string;
      try {
        safeId = assertSafeProfileId(id);
      } catch {
        continue;
      }
      if (!deps.store.getProfile(safeId)) continue;
      try {
        if (deps.orchestrator.getSession(safeId)) {
          const stopped = await deps.orchestrator.stopProfile(safeId);
          if (!stopped) {
            locked.push(safeId);
            continue;
          }
        }
        const removed = deps.store.deleteProfile(safeId);
        if (!removed) continue;
        try {
          deps.orchestrator.removeUserDataDir(safeId);
        } catch {
          // Data dir cleanup is best-effort after DB delete succeeds.
        }
        deleted += 1;
      } catch {
        locked.push(safeId);
      }
    }
    return ok({ deleted, locked });
  }

  return null;
}

/** OpenAPI 3.1 document for the 14 AdsPower-compatible endpoints. */
export function buildLocalApiOpenApiDocument(serverUrl = "http://127.0.0.1:43123"): Record<string, unknown> {
  const okEnvelope = (dataSchema: Record<string, unknown>) => ({
    type: "object",
    required: ["code", "msg", "data"],
    properties: {
      code: { type: "integer", example: 0 },
      msg: { type: "string", example: "Success" },
      data: dataSchema,
    },
  });
  const errorEnvelope = {
    type: "object",
    properties: {
      code: { type: "integer", example: -1 },
      msg: { type: "string" },
      data: { type: "object" },
    },
  };
  return {
    openapi: "3.1.0",
    info: {
      title: "Nyxium Local API (AdsPower-compatible)",
      version: "1.0.0",
      description:
        "14 endpoint tương thích AdsPower Local API: /status, /api/v1/status, /api/v1/browser/{start,stop,active,cookies}, /api/v1/group/{list,create}, /api/v1/user/{list,create,update,delete}, /api/v2/browser-profile/{delete-cache,new-identity}.",
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
        apiKeyHeader: { type: "apiKey", in: "header", name: "x-api-key" },
      },
      schemas: {
        ErrorEnvelope: errorEnvelope,
        StatusData: { type: "object", properties: { status: { type: "string" }, version: { type: "string" }, service: { type: "string" } } },
        StartData: {
          type: "object",
          properties: {
            ws: { type: "object", properties: { puppeteer: { type: "string" }, selenium: { type: "string" } } },
            debug_port: { type: "string" },
            webdriver: { type: "string" },
            browser_runtime: { type: "string" },
            warning: { type: "string" },
          },
        },
        ActiveData: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["Active", "Inactive"] },
            lifecycle: { type: "string" },
            ws: { type: "object", properties: { puppeteer: { type: "string" }, selenium: { type: "string" } } },
          },
        },
        Cookie: {
          type: "object",
          properties: {
            name: { type: "string" },
            value: { type: "string" },
            domain: { type: "string" },
            path: { type: "string" },
            httpOnly: { type: "boolean" },
            secure: { type: "boolean" },
            expires: { type: "number" },
            sameSite: { type: "string" },
          },
        },
        Group: { type: "object", properties: { group_id: { type: "string" }, group_name: { type: "string" } } },
        User: {
          type: "object",
          properties: {
            user_id: { type: "string" },
            name: { type: "string" },
            group_id: { type: "string" },
            serial_number: { type: "string" },
            created_time: { type: "integer" },
            last_open_time: { type: "integer" },
            browser_runtime: { type: "string" },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
    paths: {
      "/status": { get: { summary: "Health check", responses: { "200": { description: "OK", content: { "application/json": { schema: okEnvelope({ $ref: "#/components/schemas/StatusData" }) } } } } } },
      "/api/v1/status": { get: { summary: "Health check (v1)", responses: { "200": { description: "OK" } } } },
      "/api/v1/browser/start": {
        get: {
          summary: "Start browser profile",
          parameters: [{ name: "user_id", in: "query", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Started", content: { "application/json": { schema: okEnvelope({ $ref: "#/components/schemas/StartData" }) } } } },
        },
      },
      "/api/v1/browser/stop": {
        get: {
          summary: "Stop browser profile",
          parameters: [{ name: "user_id", in: "query", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Stopped" } },
        },
      },
      "/api/v1/browser/active": {
        get: {
          summary: "Check profile active status",
          parameters: [{ name: "user_id", in: "query", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Status", content: { "application/json": { schema: okEnvelope({ $ref: "#/components/schemas/ActiveData" }) } } } },
        },
      },
      "/api/v1/browser/cookies": {
        get: {
          summary: "Read cookies from a running profile",
          parameters: [
            { name: "user_id", in: "query", required: true, schema: { type: "string" } },
            { name: "urls", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Cookies", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { cookies: { type: "array", items: { $ref: "#/components/schemas/Cookie" } } } }) } } } },
        },
      },
      "/api/v2/browser-profile/delete-cache": {
        post: {
          summary: "Clear profile cache",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { profile_id: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] } } } } } },
          responses: { "200": { description: "Cleared" } },
        },
      },
      "/api/v2/browser-profile/new-identity": {
        post: {
          summary: "Rotate profile fingerprint identity",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["profile_id"], properties: { profile_id: { type: "string" } } } } } },
          responses: { "200": { description: "New identity", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { profile_id: { type: "string" }, reopened: { type: "boolean" } } }) } } } },
        },
      },
      "/api/v1/group/list": {
        get: {
          summary: "List groups",
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "page_size", in: "query", schema: { type: "integer", default: 100 } },
          ],
          responses: { "200": { description: "Groups", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { list: { type: "array", items: { $ref: "#/components/schemas/Group" } }, page: { type: "integer" }, page_size: { type: "integer" } } }) } } } },
        },
      },
      "/api/v1/group/create": {
        post: {
          summary: "Create group",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["group_name"], properties: { group_name: { type: "string" } } } } } },
          responses: { "200": { description: "Created" } },
        },
      },
      "/api/v1/user/list": {
        get: {
          summary: "List profiles",
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "page_size", in: "query", schema: { type: "integer", default: 100 } },
            { name: "group_id", in: "query", schema: { type: "string" } },
            { name: "user_id", in: "query", schema: { type: "string" } },
            { name: "user_sort", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Profiles", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { list: { type: "array", items: { $ref: "#/components/schemas/User" } }, page: { type: "integer" }, page_size: { type: "integer" } } }) } } } },
        },
      },
      "/api/v1/user/create": {
        post: {
          summary: "Create profile",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["name"], properties: { name: { type: "string" }, group_id: { type: "string" }, browser_runtime: { type: "string" }, user_proxy_config: { type: "object" } } } } } },
          responses: { "200": { description: "Created", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { id: { type: "string" } } }) } } } },
        },
      },
      "/api/v1/user/update": {
        post: {
          summary: "Update profile",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["user_id"], properties: { user_id: { type: "string" }, name: { type: "string" }, user_proxy_config: { type: "object" } } } } } },
          responses: { "200": { description: "Updated" } },
        },
      },
      "/api/v1/user/delete": {
        post: {
          summary: "Delete profiles",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["user_ids"], properties: { user_ids: { type: "array", items: { type: "string" } } } } } } },
          responses: { "200": { description: "Deleted", content: { "application/json": { schema: okEnvelope({ type: "object", properties: { deleted: { type: "integer" }, locked: { type: "array", items: { type: "string" } } } }) } } } },
        },
      },
    },
  };
}
