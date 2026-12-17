import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { HardenedCdpClient, type AutomationWorld } from "../../control_plane/src/runtime/cdp_client";
import {
  LoopbackCdpTransport,
  type CdpSessionDriver,
} from "../../control_plane/src/runtime/cdp_transport";
import {
  exportCookiesJson,
  exportCookiesNetscape,
  exportProfileCookies,
  importProfileCookies,
  parseCookiesJson,
  parseCookiesNetscape,
  type CookieRecord,
} from "../../control_plane/src/runtime/cookie_transfer";
import { CookieWarmupRunner } from "../../control_plane/src/runtime/cookie_warmup";
import { buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { WindowSynchronizer } from "../../control_plane/src/runtime/synchronizer";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function createMockDriver(
  initialCookies: CookieRecord[] = []
): CdpSessionDriver & {
  commands: Array<{ method: string; params: Record<string, unknown> | undefined; world: AutomationWorld | undefined }>;
  closed: boolean;
} {
  const commands: Array<{
    method: string;
    params: Record<string, unknown> | undefined;
    world: AutomationWorld | undefined;
  }> = [];
  let cookies = [...initialCookies];
  let closed = false;

  return {
    commands,
    get closed() {
      return closed;
    },
    async sendCommand<T = unknown>(
      method: string,
      params?: Record<string, unknown>,
      world?: AutomationWorld
    ): Promise<T> {
      commands.push({ method, params, world });
      if (method === "Network.getAllCookies") {
        return { cookies } as T;
      }
      if (method === "Network.setCookies" && params && Array.isArray(params.cookies)) {
        cookies = [...(params.cookies as CookieRecord[])];
        return { success: true } as T;
      }
      return { ok: true } as T;
    },
    async close(): Promise<void> {
      closed = true;
    },
  };
}

describe("Task 4: Hardened Loopback CDP Transport, Cookie Transfer, Warm-up & Synchronizer", () => {
  test("HardenedCdpClient inspects cmd.params.worldName/source/url and LoopbackCdpTransport enforces loopback /json discovery", async () => {
    const tok = "nyx-cdp-bearer-token-32-bytes-ok";
    const cdp = new HardenedCdpClient(tok, ["http://127.0.0.1:41234"]);
    const origin = "http://127.0.0.1:41234";

    expect(() =>
      cdp.dispatch(
        tok,
        {
          method: "Page.createIsolatedWorld",
          params: { frameId: "f1", worldName: "page_main" },
          world: "isolated_utility",
        },
        origin
      )
    ).toThrow();

    expect(() =>
      cdp.dispatch(
        tok,
        {
          method: "Page.addScriptToEvaluateOnNewDocument",
          params: { source: "alert(1)" },
          world: "browser_privileged",
        },
        origin
      )
    ).toThrow();

    expect(() =>
      cdp.dispatch(
        tok,
        {
          method: "Page.navigate",
          params: { url: "http://127.0.0.1:8080/secret" },
          world: "isolated_utility",
        },
        origin
      )
    ).toThrow();

    expect(() =>
      cdp.dispatch(
        tok,
        {
          method: "Page.navigate",
          params: { url: "file:///etc/passwd" },
          world: "isolated_utility",
        },
        origin
      )
    ).toThrow();

    expect(
      cdp.dispatch(
        tok,
        {
          method: "Page.navigate",
          params: { url: "https://example.com/ok" },
          world: "isolated_utility",
        },
        origin
      ).ok
    ).toBe(true);

    // Reject non-loopback webSocketDebuggerUrl from /json/list
    const badJsonServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify([
          { id: "p1", type: "page", webSocketDebuggerUrl: "ws://evil.example:9222/devtools/page/1" },
        ])
      );
    });
    await new Promise<void>((r) => badJsonServer.listen(0, "127.0.0.1", () => r()));
    const badPort = (badJsonServer.address() as { port: number }).port;
    cleanups.push(() => new Promise<void>((r) => badJsonServer.close(() => r())));

    await expect(
      LoopbackCdpTransport.connect({ cdpPort: badPort, expectedToken: tok })
    ).rejects.toThrow();
  });

  test("launcher emits loopback CDP flags and Cookie Transfer round-trips Netscape (#HttpOnly_) and JSON formats", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-cookies-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const profile = createNyxiumProfilePreset({
      id: "cookie_prof_01",
      name: "Cookie Prof",
      os: "windows",
      countryCode: "VN",
    });
    const spec = buildNyxiumLaunchSpec(profile, {
      userDataRoot: dir,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
      cdpPort: 49222,
    });
    expect(spec.args).toContain("--remote-debugging-port=49222");
    expect(spec.args).toContain("--remote-debugging-address=127.0.0.1");

    const sampleCookies: CookieRecord[] = [
      {
        domain: ".example.com",
        name: "sid",
        value: "abc_123",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Lax",
        expires: 1893456000,
      },
      {
        domain: "app.example.com",
        name: "prefs",
        value: "dark=1",
        path: "/app",
        secure: false,
        httpOnly: false,
      },
    ];

    const netscapeStr = exportCookiesNetscape(sampleCookies);
    expect(netscapeStr).toContain("#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1893456000\tsid\tabc_123");
    const parsedNetscape = parseCookiesNetscape(netscapeStr);
    expect(parsedNetscape.length).toBe(2);
    expect(parsedNetscape[0]?.domain).toBe(".example.com");
    expect(parsedNetscape[0]?.httpOnly).toBe(true);
    expect(parsedNetscape[0]?.secure).toBe(true);
    expect(parsedNetscape[1]?.httpOnly).toBe(false);

    const jsonStr = exportCookiesJson(sampleCookies);
    const parsedJson = parseCookiesJson(jsonStr);
    expect(parsedJson.length).toBe(2);
    expect(parsedJson[0]?.name).toBe("sid");

    // Offline SQLite staging + live CDP replay on import/launch
    const store = new ProfileStore(path.join(dir, "cookies.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(profile, "create");

    const mockDrivers = new Map<string, ReturnType<typeof createMockDriver>>();
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(dir, "profiles"),
      spawnBrowser: async () => ({ pid: 5001, stop: async () => undefined }),
      cdpDriverFactory: async (pid) => {
        const d = createMockDriver();
        mockDrivers.set(pid, d);
        return d;
      },
    });
    cleanups.push(() => orch.stopAll());

    const impOffline = await importProfileCookies(store, orch, profile.id, netscapeStr, "netscape");
    expect(impOffline.importedCount).toBe(2);
    expect(impOffline.appliedLive).toBe(false);

    const expOffline = await exportProfileCookies(store, orch, profile.id, "netscape");
    expect(expOffline.source).toBe("sqlite");
    expect(expOffline.count).toBe(2);

    // Launching replays staged SQLite cookies into CDP driver automatically
    await orch.launchProfile(profile.id);
    const liveDriver = mockDrivers.get(profile.id);
    expect(liveDriver?.commands.some((c) => c.method === "Network.setCookies")).toBe(true);

    // Live import pushes immediately to Network.setCookies
    const impLive = await importProfileCookies(store, orch, profile.id, jsonStr, "json");
    expect(impLive.appliedLive).toBe(true);
  });

  test("CookieWarmupRunner picks locale-matched URLs, filters private/blocked URLs, and supports stop", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-warmup-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "warmup.sqlite"));
    cleanups.push(() => store.close());

    const vnProfile = createNyxiumProfilePreset({
      id: "warmup_vn_01",
      name: "VN Warmup",
      os: "windows",
      countryCode: "VN",
    });
    store.upsertProfile(vnProfile, "create");

    const driver = createMockDriver();
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(dir, "profiles"),
      spawnBrowser: async () => ({ pid: 5002, stop: async () => undefined }),
      cdpDriverFactory: async () => driver,
    });
    cleanups.push(() => orch.stopAll());
    await orch.launchProfile(vnProfile.id);

    const warmup = new CookieWarmupRunner(store, orch);
    await warmup.start(vnProfile.id, {
      urls: [
        "http://127.0.0.1:8080/internal",
        "https://vnexpress.net/",
        "https://zingnews.vn/",
      ],
      dwellMs: 10,
      ssrfOpts: {
        dnsLookup: async () => ["93.184.216.34"],
      },
    });
    await warmup.waitForCompletion(vnProfile.id);

    const status = warmup.getStatus(vnProfile.id);
    expect(status.state).toBe("completed");
    expect(status.completed).toBe(2);
    expect(status.skipped).toBe(1);
    const navUrls = driver.commands
      .filter((c) => c.method === "Page.navigate")
      .map((c) => String(c.params?.url ?? ""));
    expect(navUrls).toEqual(["https://vnexpress.net/", "https://zingnews.vn/"]);

    // Default locale-based selection when urls omitted
    await warmup.start(vnProfile.id, {
      maxSites: 2,
      dwellMs: 5,
      ssrfOpts: { dnsLookup: async () => ["93.184.216.34"] },
    });
    await warmup.waitForCompletion(vnProfile.id);
    expect(warmup.getStatus(vnProfile.id).completed).toBe(2);
  });

  test("WindowSynchronizer rejects self-following, broadcasts actions to followers with jitter, and stops cleanly", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-sync-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "sync.sqlite"));
    cleanups.push(() => store.close());

    const pLeader = createNyxiumProfilePreset({ id: "sync_leader", name: "Leader", os: "windows" });
    const pF1 = createNyxiumProfilePreset({ id: "sync_f1", name: "Follower 1", os: "windows" });
    const pF2 = createNyxiumProfilePreset({ id: "sync_f2", name: "Follower 2", os: "windows" });
    store.upsertProfile(pLeader, "create");
    store.upsertProfile(pF1, "create");
    store.upsertProfile(pF2, "create");

    const drivers = new Map<string, ReturnType<typeof createMockDriver>>();
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(dir, "profiles"),
      spawnBrowser: async () => ({ pid: 5010 + drivers.size, stop: async () => undefined }),
      cdpDriverFactory: async (pid) => {
        const d = createMockDriver();
        drivers.set(pid, d);
        return d;
      },
    });
    cleanups.push(() => orch.stopAll());

    await orch.launchProfile(pLeader.id);
    await orch.launchProfile(pF1.id);
    await orch.launchProfile(pF2.id);

    const sync = new WindowSynchronizer(orch);
    await expect(sync.start(pLeader.id, [pLeader.id, pF1.id])).rejects.toThrow();

    await sync.start(pLeader.id, [pF1.id, pF2.id], [5, 15]);
    expect(sync.getStatus().active).toBe(true);

    const out = await sync.dispatchLeaderAction(
      { type: "click", x: 120, y: 240 },
      { dnsLookup: async () => ["93.184.216.34"] }
    );
    expect(out.dispatched).toBe(2);
    expect(drivers.get(pF1.id)?.commands.some((c) => c.method === "Input.dispatchMouseEvent")).toBe(true);
    expect(drivers.get(pF2.id)?.commands.some((c) => c.method === "Input.dispatchMouseEvent")).toBe(true);

    await sync.dispatchLeaderAction({ type: "type", text: "nyxium" });
    expect(drivers.get(pF1.id)?.commands.some((c) => c.method === "Input.insertText")).toBe(true);

    // Reject NaN and boolean coordinates/deltas
    await expect(
      sync.dispatchLeaderAction({ type: "click", x: Number.NaN, y: 10 })
    ).rejects.toThrow();
    await expect(
      sync.dispatchLeaderAction({ type: "click", x: true as unknown as number, y: 10 })
    ).rejects.toThrow();
    await expect(
      sync.dispatchLeaderAction({ type: "scroll", deltaX: false as unknown as number, deltaY: 100 })
    ).rejects.toThrow();

    sync.stop();
    expect(sync.getStatus().active).toBe(false);
    await expect(sync.dispatchLeaderAction({ type: "scroll", deltaY: 200 })).rejects.toThrow();
  });

  test("UI Server exposes authenticated cookies, warmup, and synchronizer routes with 2 MiB cookie import cap", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-t4-ui-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(dir, "t4.sqlite"),
      userDataRoot: path.join(dir, "profiles"),
      allowPrivateProxyForTesting: true,
      spawnBrowser: async () => ({ pid: 5055, stop: async () => undefined }),
      cdpDriverFactory: async () => createMockDriver(),
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ id: "t4_p1", name: "T4 One", os: "windows", countryCode: "US" }),
    });
    await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ id: "t4_p2", name: "T4 Two", os: "windows", countryCode: "US" }),
    });

    // Bulk cookie import > 64 KiB allowed on /api/profiles/:id/cookies
    const bigCookies = Array.from({ length: 1000 }, (_, i) => ({
      domain: ".example.com",
      name: `ck_${i}`,
      value: "v".repeat(80),
      path: "/",
      secure: true,
      httpOnly: false,
    }));
    const cookiePayload = JSON.stringify({ format: "json", data: JSON.stringify(bigCookies) });
    expect(Buffer.byteLength(cookiePayload, "utf8")).toBeGreaterThan(65_536);
    const impRes = await fetch(`${ui.url}/api/profiles/t4_p1/cookies`, {
      method: "POST",
      headers: authHeaders,
      body: cookiePayload,
    });
    expect(impRes.status).toBe(200);
    expect(((await impRes.json()) as { importedCount: number }).importedCount).toBe(1000);

    const expRes = await fetch(`${ui.url}/api/profiles/t4_p1/cookies?format=netscape`, {
      headers: authHeaders,
    });
    expect(expRes.status).toBe(200);
    expect(((await expRes.json()) as { count: number }).count).toBe(1000);

    // Launch both and test synchronizer HTTP routes
    await fetch(`${ui.url}/api/profiles/t4_p1/launch`, { method: "POST", headers: authHeaders, body: "{}" });
    await fetch(`${ui.url}/api/profiles/t4_p2/launch`, { method: "POST", headers: authHeaders, body: "{}" });

    const syncStart = await fetch(`${ui.url}/api/synchronizer/start`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ leaderProfileId: "t4_p1", followerProfileIds: ["t4_p2"], jitterRangeMs: [0, 10] }),
    });
    expect(syncStart.status).toBe(200);
    expect(((await syncStart.json()) as { active: boolean }).active).toBe(true);

    for (const badSyncBody of [
      { type: "click", x: "NaN", y: 10 },
      { type: "click", x: true, y: 10 },
      { type: "click", x: null, y: 10 },
      { type: "scroll", deltaX: false, deltaY: 100 },
      { type: "scroll", deltaY: "bad" },
    ]) {
      const badDispatch = await fetch(`${ui.url}/api/synchronizer/dispatch`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(badSyncBody),
      });
      expect(badDispatch.status).toBe(400);
    }

    const syncStop = await fetch(`${ui.url}/api/synchronizer/stop`, {
      method: "POST",
      headers: authHeaders,
      body: "{}",
    });
    expect(syncStop.status).toBe(200);
    expect(((await syncStop.json()) as { active: boolean }).active).toBe(false);

    // Warmup start coerces stringified maxSites & dwellMs and rejects invalid values
    const warmupCoerceRes = await fetch(`${ui.url}/api/profiles/t4_p1/warmup/start`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        urls: ["http://127.0.0.1:8080/blocked"],
        maxSites: "5",
        dwellMs: "5",
      }),
    });
    expect(warmupCoerceRes.status).toBe(200);
    await ui.warmupRunner.waitForCompletion("t4_p1");

    const warmupBadRes = await fetch(`${ui.url}/api/profiles/t4_p1/warmup/start`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ maxSites: true }),
    });
    expect(warmupBadRes.status).toBe(400);
  });
});
