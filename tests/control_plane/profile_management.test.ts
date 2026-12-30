import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { NyxiumMcpGateway } from "../../control_plane/src/runtime/mcp_gateway";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";

type UiOptions = NonNullable<Parameters<typeof startNyxiumUiServer>[0]>;

async function withProfileUi(
  run: (fixture: {
    request: (route: string, method?: string, body?: unknown) => Promise<Response>;
    root: string;
    ui: Awaited<ReturnType<typeof startNyxiumUiServer>>;
  }) => Promise<void>,
  options: Partial<UiOptions> = {},
): Promise<void> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-profile-management-"));
  try {
    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(root, "test.sqlite"),
      userDataRoot: path.join(root, "profiles"),
      engineStateDir: path.join(root, "engine"),
      ...options,
    });
    const request = (route: string, method = "GET", body?: unknown) => fetch(`${ui.url}${route}`, {
      method,
      headers: { "X-Nyxium-Token": ui.sessionToken, Origin: ui.url, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    try { await run({ request, root, ui }); }
    finally { await ui.stop(); }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("trash hides profiles without losing persistent data, and restores the same profile", async () => {
  await withProfileUi(async ({ request, root, ui }) => {
    const profile = { id: "work_a", name: "Work profile", group: "Work", notes: "Retain me" };
    const created = await request("/api/profiles", "POST", profile);
    expect(created.status).toBe(201);
    const original = await created.json();
    const exported = await request("/api/profiles/work_a/export-pack", "POST", { passphrase: "fixture-only" });
    expect(exported.status).toBe(200);
    const { envelope } = await exported.json();
    const shared = await request("/api/profiles/work_a/lan-share", "POST", { advertiseHost: "127.0.0.1", ttlMs: 30000 });
    expect(shared.status).toBe(200);
    const { url: shareUrl } = await shared.json();
    ui.templateStore.addZapperRule(profile.id, { id: "rule_a", hostPattern: "example.test", cssSelector: ".notice" });
    const userScriptSeed = await request("/api/profiles/work_a/userscripts", "POST", {
      id: "us_a",
      name: "Fixture",
      matchPattern: "*://example.test/*",
      code: "console.log(1);",
    });
    expect(userScriptSeed.status).toBe(201);
    const cookieSeed = await request("/api/profiles/work_a/cookies", "POST", {
      format: "json",
      data: JSON.stringify([{ domain: "example.test", name: "sid", value: "1", path: "/", secure: true, httpOnly: true }]),
    });
    expect(cookieSeed.status).toBe(200);
    const userDir = path.join(root, "profiles", profile.id);
    fs.mkdirSync(userDir, { recursive: true });
    const sentinel = path.join(userDir, "sentinel");
    fs.writeFileSync(sentinel, "retained");
    const move = () => request("/api/profiles/work_a/trash", "POST");
    const trashed = await move();
    expect(trashed.status).toBe(200);
    expect(await trashed.json()).toEqual({ id: profile.id, changed: true });
    expect(await (await move()).json()).toEqual({ id: profile.id, changed: false });
    expect((await (await request("/api/profiles")).json()).items).toEqual([]);
    const trashPage = await (await request("/api/profile-trash")).json();
    expect(typeof trashPage.items[0]?.trashedAt).toBe("string");
    expect(trashPage).toEqual({ limit: 20, offset: 0, total: 1, items: [
      { id: profile.id, name: profile.name, group: profile.group, trashedAt: trashPage.items[0]?.trashedAt },
    ] });
    expect((await request("/api/profiles/work_a/launch", "POST", {})).status).toBe(404);
    expect((await request("/api/profiles/work_a/export-pack", "POST", {})).status).toBe(404);
    expect((await request("/api/profiles/work_a/lan-share", "POST", { advertiseHost: "127.0.0.1" })).status).toBe(404);
    expect((await fetch(shareUrl)).status).toBe(200);
    expect((await request("/api/profiles/work_a/warmup")).status).toBe(404);
    expect((await request("/api/profiles/work_a/warmup/start", "POST", {})).status).toBe(404);
    expect((await request("/api/profiles/work_a/cookies")).status).toBe(404);
    expect((await request("/api/profiles/work_a/cookies", "POST", {
      format: "json",
      data: JSON.stringify([{ domain: "example.test", name: "extra", value: "2", path: "/", secure: true, httpOnly: true }]),
    })).status).toBe(404);
    expect((await request("/api/profiles/work_a/adblock", "POST", { enabled: false })).status).toBe(404);
    expect((await request("/api/profiles/work_a/isp-bypass", "POST", { dohMode: "off" })).status).toBe(404);
    expect((await request("/api/profiles/work_a/new-identity", "POST", {})).status).toBe(404);
    expect((await request("/api/profiles/work_a/userscripts", "POST", { name: "u", matchPattern: "*://example.test/*", code: "console.log(1);" })).status).toBe(404);
    expect((await request("/api/profiles/work_a/zapper-rules", "POST", { hostPattern: "example.test", cssSelector: ".ad" })).status).toBe(404);
    expect((await request("/api/profiles/work_a", "PUT", { name: "Overwritten" })).status).toBe(404);
    expect((await request("/api/profiles/work_a", "DELETE")).status).toBe(404);
    expect((await request("/api/profiles", "POST", { ...profile, id: "WORK_A" })).status).toBe(409);
    expect((await request("/api/profiles/import-pack", "POST", { envelope, passphrase: "fixture-only", newProfileId: profile.id })).status).toBe(409);
    expect(ui.store.dbHandle().query("SELECT COUNT(*) AS cnt FROM profile_cookies WHERE profile_id = ?").get(profile.id)).toEqual({ cnt: 1 });
    const trashedRow = ui.store.dbHandle().query("SELECT name, trashed_at FROM profiles WHERE id = ?").get(profile.id) as { name: string; trashed_at: string | null };
    expect(trashedRow.name).toBe(profile.name);
    expect(trashedRow.trashed_at).not.toBeNull();
    expect(fs.readFileSync(sentinel, "utf8")).toBe("retained");
    const restore = () => request("/api/profiles/work_a/restore", "POST");
    expect(await (await restore()).json()).toEqual({ id: profile.id, changed: true });
    expect(await (await restore()).json()).toEqual({ id: profile.id, changed: false });
    expect((await (await request("/api/profiles")).json()).items).toEqual([original]);
    expect((await request("/api/profiles/work_a/cookies")).status).toBe(200);
    expect(ui.store.dbHandle().query("SELECT id FROM zapper_rules WHERE profile_id = ?").all(profile.id)).toEqual([{ id: "rule_a" }]);
    expect(ui.store.dbHandle().query("SELECT id FROM profile_userscripts WHERE profile_id = ?").all(profile.id)).toEqual([{ id: "us_a" }]);
    const events = ui.store.dbHandle().query("SELECT event_type FROM profile_events WHERE profile_id = ? ORDER BY seq").all(profile.id);
    expect(events).toEqual([{ event_type: "ui_create" }, { event_type: "trash" }, { event_type: "restore" }]);
  });
});

test("tags normalize and survive partial edits; group transfers are atomic and retry safe", async () => {
  await withProfileUi(async ({ request, ui }) => {
    const route = "/api/profiles";
    const bulk = (ids: string[], group: string | null) => request(`${route}/bulk/group`, "POST", { ids, group });
    const create = await request(route, "POST", { id: "work_a", name: "A", group: "Old", tags: ["  Khách hàng  ", "Khách hàng"] });
    expect(create.status).toBe(201);
    expect((await create.json()).tags).toEqual(["Khách hàng"]);
    expect((await (await request(`${route}/work_a`, "PUT", { name: "A revised" })).json()).tags).toEqual(["Khách hàng"]);
    expect((await request(route, "POST", { id: "work_b", name: "B", group: "Old" })).status).toBe(201);
    const before = ui.store.getProfile("work_a");
    expect((await bulk(["work_a", "missing"], "New")).status).toBe(404);
    expect(ui.store.getProfile("work_a")).toEqual(before);
    expect((await bulk(["work_a", "work_a"], "New")).status).toBe(400);
    expect((await bulk(Array.from({ length: 51 }, (_, index) => `p_${index}`), "New")).status).toBe(400);
    expect((await bulk(["work_a"], "x".repeat(65))).status).toBe(400);
    expect(await (await bulk(["work_a", "work_b"], "  New  ")).json()).toEqual({ updated: 2, unchanged: 0 });
    const after = ui.store.getProfile("work_a");
    if (!before || !after) throw new Error("Missing active test profile");
    expect(after).toEqual({ ...before, group: "New", updatedAt: after.updatedAt });
    expect(await (await bulk(["work_a", "work_b"], "New")).json()).toEqual({ updated: 0, unchanged: 2 });
    expect(ui.store.getProfile("work_a")).toEqual(after);
    expect((await request(`${route}/work_b/trash`, "POST")).status).toBe(200);
    expect((await bulk(["work_a", "work_b"], "Other")).status).toBe(404);
    expect(ui.store.getProfile("work_a")?.group).toBe("New");
    expect(await (await bulk(["work_a"], null)).json()).toEqual({ updated: 1, unchanged: 0 });
    expect(ui.store.getProfile("work_a")?.group).toBeUndefined();
    const pack = await request(`${route}/work_a/export-pack`, "POST", { passphrase: "fixture-only" });
    expect(pack.status).toBe(200);
    const { envelope } = await pack.json();
    const imported = await request(`${route}/import-pack`, "POST", { envelope, passphrase: "fixture-only", newProfileId: "tag_copy" });
    expect(imported.status).toBe(201);
    expect((await imported.json()).tags).toEqual(["Khách hàng"]);
    expect((await (await request(`${route}/work_a`, "PUT", { tags: ["e\u0301", "\u00e9"] })).json()).tags).toEqual(["é"]);
    expect((await request(`${route}/work_a`, "PUT", { tags: Array.from({ length: 21 }, (_, index) => `t_${index}`) })).status).toBe(400);
    expect((await (await request(`${route}/work_a`, "PUT", { tags: null })).json()).tags).toBeUndefined();
    expect((await (await request(`${route}/work_a`, "PUT", { tags: ["A", "B"] })).json()).tags).toEqual(["A", "B"]);
    expect((await (await request(`${route}/work_a`, "PUT", { tags: [] })).json()).tags).toEqual([]);
    expect((await request(`${route}/work_a`, "PUT", { tags: ["x".repeat(33)] })).status).toBe(400);
    expect((await request(`${route}/work_a`, "PUT", { tags: ["x\u0085y"] })).status).toBe(400);
  });
});

test("dashboard exposes the trash view, tag editor and bulk group controls", async () => {
  await withProfileUi(async ({ ui }) => {
    const html = await (await fetch(ui.url)).text();
    expect(html.includes('data-nav="trash"')).toBe(true);
    expect(html.includes('id="view-trash"')).toBe(true);
    expect(html.includes('id="f-profile-tags"')).toBe(true);
    expect(html.includes('id="btn-bulk-group"')).toBe(true);
  });
});

function deferredSignal(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {};
  const promise = new Promise<void>((complete) => { resolve = complete; });
  return { promise, resolve };
}

test("a launch admitted first protects its profile and trash admitted first blocks launch", async () => {
  const spawnerEntered = deferredSignal();
  const finishSpawn = deferredSignal();
  const lifecycle = { stopped: false, spawnCount: 0 };
  await withProfileUi(async ({ request, ui }) => {
    try {
      expect((await request("/api/profiles", "POST", { id: "active_a", name: "A" })).status).toBe(201);
      const launch = ui.orchestrator.launchProfile("active_a");
      await spawnerEntered.promise;
      const move = ui.orchestrator.trashProfile("active_a", () => false);
      finishSpawn.resolve();
      await launch;
      expect(await move).toBe("running");
      const activeMove = await request("/api/profiles/active_a/trash", "POST");
      expect(activeMove.status).toBe(409);
      expect((await activeMove.json()).error.code).toBe("PROFILE_RUNNING");
      expect(lifecycle.stopped).toBe(false);
      await ui.orchestrator.stopProfile("active_a");
      const trashFirst = ui.orchestrator.trashProfile("active_a", () => false);
      const launchAfter = ui.orchestrator.launchProfile("active_a").catch((error: unknown) => error);
      expect(await trashFirst).toBe("changed");
      const error = await launchAfter;
      expect(error instanceof Error && error.message.includes("not found")).toBe(true);
      expect(lifecycle.spawnCount).toBe(1);
    } finally {
      finishSpawn.resolve();
    }
  }, {
    spawnBrowser: async () => {
      lifecycle.spawnCount += 1;
      spawnerEntered.resolve();
      await finishSpawn.promise;
      return { pid: 9134, stop: async () => { lifecycle.stopped = true; } };
    },
  });
});

test("active warmup blocks trash and synchronizer cannot start from a trashed profile", async () => {
  const warmupStarted = deferredSignal();
  const releaseNav = deferredSignal();
  await withProfileUi(async ({ request, ui }) => {
    try {
      expect((await request("/api/profiles", "POST", { id: "warm_a", name: "Warm A" })).status).toBe(201);
      expect((await request("/api/profiles", "POST", { id: "warm_b", name: "Warm B" })).status).toBe(201);
      expect((await request("/api/profiles/warm_a/launch", "POST", {})).status).toBe(200);
      expect((await request("/api/profiles/warm_b/launch", "POST", {})).status).toBe(200);
      const warmup = await request("/api/profiles/warm_a/warmup/start", "POST", {
        urls: ["https://example.test/"],
        maxSites: 1,
        dwellMs: 20,
      });
      expect(warmup.status).toBe(200);
      await warmupStarted.promise;
      const blocked = await request("/api/profiles/warm_a/trash", "POST");
      expect(blocked.status).toBe(409);
      expect((await blocked.json()).error.code).toBe("PROFILE_RUNNING");
      releaseNav.resolve();
      await ui.warmupRunner.waitForCompletion("warm_a");
      expect((await request("/api/profiles/warm_a/stop", "POST", {})).status).toBe(200);
      expect((await request("/api/profiles/warm_a/trash", "POST")).status).toBe(200);
      const syncFromTrashed = await request("/api/synchronizer/start", "POST", {
        leaderProfileId: "warm_a",
        followerProfileIds: ["warm_b"],
      });
      expect(syncFromTrashed.status).toBe(400);
      expect(ui.orchestrator.listSessions().map((session) => session.profileId)).toEqual(["warm_b"]);
      expect((await request("/api/profiles/warm_a/warmup/start", "POST", {})).status).toBe(404);
    } finally {
      releaseNav.resolve();
    }
  }, {
    dnsLookup: async () => ["93.184.216.34"],
    spawnBrowser: async () => ({ pid: 9200, stop: async () => {} }),
    cdpDriverFactory: () => ({
      sendCommand: async <T,>(method: string): Promise<T> => {
        if (method === "Page.navigate") {
          warmupStarted.resolve();
          await releaseNav.promise;
        }
        const mockCommandResult: unknown = undefined;
        return mockCommandResult as T;
      },
      close: async () => {},
    }),
  });
});

test("MCP gateway and duplicate proxy checks ignore trashed profiles while preserving stored rows", async () => {
  await withProfileUi(async ({ request, root, ui }) => {
    const proxy = { protocol: "http", host: "93.184.216.55", port: 8080 };
    expect((await request("/api/profiles", "POST", { id: "mcp_a", name: "MCP A", proxy })).status).toBe(201);
    expect((await request("/api/profiles", "POST", { id: "mcp_b", name: "MCP B", proxy })).status).toBe(201);
    const before = await (await request("/api/proxy-pool/duplicates")).json();
    expect(before.conflicts.length).toBe(1);
    expect((await request("/api/profiles/mcp_b/trash", "POST")).status).toBe(200);
    const after = await (await request("/api/proxy-pool/duplicates")).json();
    expect(after.conflicts).toEqual([]);

    const token = "m".repeat(32);
    const mcp = new NyxiumMcpGateway(ui.store, token);
    const auth = `Bearer ${token}`;
    const list = await mcp.handleRpc(auth, { id: 1, method: "nyxium.profile.list" });
    expect(list.status).toBe(200);
    expect((list.result as { total: number }).total).toBe(1);
    expect((await mcp.handleRpc(auth, { id: 2, method: "nyxium.profile.get", params: { id: "mcp_b" } })).status).toBe(404);
    expect((await mcp.handleRpc(auth, {
      id: 3,
      method: "nyxium.profile.launch_plan",
      params: { id: "mcp_b", userDataRoot: path.join(root, "profiles"), ipcToken: "t".repeat(32) },
    })).status).toBe(404);
    expect((await mcp.handleRpc(auth, { id: 4, method: "nyxium.profile.delete", params: { id: "mcp_b" } })).status).toBe(404);
    const templateProfile = ui.store.getProfile("mcp_a");
    if (!templateProfile) throw new Error("Missing mcp_a fixture");
    const createConflict = await mcp.handleRpc(auth, {
      id: 5,
      method: "nyxium.profile.create",
      params: { ...templateProfile, id: "mcp_b", name: "Conflict" },
    });
    expect(createConflict.status).toBe(409);
    expect(createConflict.error?.code).toBe("CONFLICT");
    expect(ui.store.listTrashedProfiles().total).toBe(1);
    expect((await request("/api/profiles/mcp_b/restore", "POST")).status).toBe(200);
    expect((await mcp.handleRpc(auth, { id: 6, method: "nyxium.profile.get", params: { id: "mcp_b" } })).status).toBe(200);
  }, { allowPrivateProxyForTesting: true });
});

test("trash is paginated and survives reopening the database", async () => {
  await withProfileUi(async ({ request, root }) => {
    const list = await request("/api/profile-trash?limit=51");
    expect(list.status).toBe(200);
    expect((await list.json()).limit).toBe(50);
    expect((await request("/api/profile-trash?limit=1.5")).status).toBe(400);
    const dbPath = path.join(root, "migration.sqlite");
    const legacy = new Database(dbPath);
    const seed = createNyxiumProfilePreset({ id: "legacy_v2", name: "V2 profile", os: "windows" });
    try {
      legacy.exec(`CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, engine_version TEXT NOT NULL, json_payload TEXT NOT NULL, updated_at TEXT NOT NULL); PRAGMA user_version = 2;`);
      legacy.query("INSERT INTO profiles VALUES (?1, ?2, ?3, ?4, ?5)").run(seed.id, seed.name, seed.engineVersion, JSON.stringify(seed), seed.updatedAt);
    } finally { legacy.close(); }
    const store = new ProfileStore(dbPath);
    try {
      expect(store.userVersion()).toBe(5);
      expect(store.getProfile(seed.id)?.name).toBe(seed.name);
      store.trashProfile(seed.id);
      for (const index of Array.from({ length: 50 }, (_, i) => i)) {
        const id = `p_${index}`;
        store.upsertProfile(createNyxiumProfilePreset({ id, name: id, os: "windows" }));
        store.trashProfile(id);
      }
    } finally { store.close(); }
    const reopened = new ProfileStore(dbPath);
    try {
      expect(reopened.hasStoredProfiles()).toBe(true);
      expect(reopened.listProfiles().total).toBe(0);
      const first = reopened.listTrashedProfiles({ limit: 50 });
      const last = reopened.listTrashedProfiles({ limit: 50, offset: 50 });
      expect(first.total).toBe(51);
      expect(first.items.length).toBe(50);
      expect(last.items.length).toBe(1);
      expect(new Set([...first.items, ...last.items].map(({ id }) => id)).size).toBe(51);
      expect(reopened.restoreProfile(seed.id)).toBe("changed");
    } finally { reopened.close(); }
    const restored = new ProfileStore(dbPath);
    try {
      expect(restored.userVersion()).toBe(5);
      expect(restored.getProfile(seed.id)?.name).toBe(seed.name);
      expect(restored.listTrashedProfiles().total).toBe(50);
    } finally { restored.close(); }
  });
});
