import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { LifecycleAdmissionController } from "../../control_plane/src/runtime/lifecycle_admission";
import { HELPER_ENV_ALLOWLIST, buildHelperEnvironment, buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import { HardenedCdpClient } from "../../control_plane/src/runtime/cdp_client";
import { NyxiumMcpGateway, type RedactedMcpProxy } from "../../control_plane/src/runtime/mcp_gateway";

const tempDirs: string[] = [];
const stores: ProfileStore[] = [];

afterEach(() => {
  while (stores.length > 0) {
    stores.pop()?.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Nyxium Task 7: SQLite WAL Store, Admission Controller, Launcher, CDP & MCP", () => {
  test("ProfileStore enforces WAL, safe IDs, transactional events, and pagination <= 50", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-store-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "nyxium.db");
    const store = new ProfileStore(dbPath);
    stores.push(store);

    expect(store.journalMode().toLowerCase()).toBe("wal");

    for (let i = 0; i < 25; i += 1) {
      const p = createNyxiumProfilePreset({
        id: `prof_${String(i).padStart(2, "0")}`,
        name: `Profile ${i}`,
        os: i % 2 === 0 ? "windows" : "macos",
      });
      store.upsertProfile(p, "seed_create");
    }

    const pageDefault = store.listProfiles();
    expect(pageDefault.items.length).toBe(20);
    const pageNan = store.listProfiles({ limit: Number.NaN, offset: -5 });
    expect(pageNan.items.length).toBe(20);
    expect(pageNan.appliedLimit).toBe(20);
    expect(pageNan.offset).toBe(0);
    const pageCapped = store.listProfiles({ limit: 500, offset: 0 });
    expect(pageCapped.items.length).toBe(25);
    expect(pageCapped.appliedLimit).toBe(50);

    expect(() =>
      store.upsertProfile(
        { ...createNyxiumProfilePreset({ id: "bad_win", name: "Broken", os: "windows" }), fingerprint: { ...createNyxiumProfilePreset({ id: "bad_win", name: "Broken", os: "windows" }).fingerprint, gpuAnchor: "macos-metal-apple-850a91233555" } },
        "bad"
      )
    ).toThrow();
  });

  test("LifecycleAdmissionController reserves emergency slot for stop/cleanup and serializes same profile", async () => {
    const ctrl = new LifecycleAdmissionController(3);
    const events: string[] = [];

    let releaseStart1: () => void = () => {};
    let releaseStart2: () => void = () => {};
    const pStart1 = new Promise<void>((r) => {
      releaseStart1 = r;
    });
    const pStart2 = new Promise<void>((r) => {
      releaseStart2 = r;
    });

    const t1 = ctrl.run("profA", "start", async () => {
      events.push("startA:enter");
      await pStart1;
      events.push("startA:exit");
    });
    const t2 = ctrl.run("profB", "start", async () => {
      events.push("startB:enter");
      await pStart2;
      events.push("startB:exit");
    });
    // Third start must queue because 1 slot out of 3 is reserved for stop/cleanup!
    const t3 = ctrl.run("profC", "start", async () => {
      events.push("startC:enter");
    });

    await Bun.sleep(15);
    expect(events).toEqual(["startA:enter", "startB:enter"]);

    // Stop executes immediately on the reserved emergency slot!
    await ctrl.run("profD", "stop", async () => {
      events.push("stopD:emergency");
    });
    expect(events).toContain("stopD:emergency");

    // Same-profile update waits for profA start to finish (mutual exclusion across start/update/stop/delete)
    const tUpdateA = ctrl.run("profA", "update", async () => {
      events.push("updateA:after_startA");
    });

    releaseStart1();
    await Bun.sleep(15);
    releaseStart2();
    await Promise.all([t1, t2, t3, tUpdateA]);

    expect(events.indexOf("startA:exit")).toBeLessThan(events.indexOf("updateA:after_startA"));
    expect(events).toContain("startC:enter");
  });

  test("launcher allowlists 13 env vars and never leaks proxy secrets; CDP & MCP enforce auth & isolation", async () => {
    expect(HELPER_ENV_ALLOWLIST.length).toBe(13);
    const cleanEnv = buildHelperEnvironment({
      PATH: "C:\\Windows",
      TEMP: "C:\\Temp",
      AWS_SECRET_ACCESS_KEY: "TOP_SECRET",
      NYX_AUTOMATION_TOKEN: "DO_NOT_LEAK",
    });
    expect(cleanEnv.PATH).toBe("C:\\Windows");
    expect(cleanEnv.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(cleanEnv.NYX_AUTOMATION_TOKEN).toBeUndefined();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-rt-"));
    tempDirs.push(dir);
    const profile = createNyxiumProfilePreset({
      id: "rt_win",
      name: "Runtime Win",
      os: "windows",
      proxy: { protocol: "socks5", host: "93.184.216.5", port: 1080, username: "u", password: "secret-password" },
    });
    const ipcTok32 = "nyx-ipc-bearer-token-32-bytes-ok";
    const spec = buildNyxiumLaunchSpec(profile, {
      userDataRoot: dir,
      ipcPort: 41234,
      ipcToken: ipcTok32,
      proxyRelayUrl: "http://127.0.0.1:45555",
      closedLoopbackPorts: [41234],
    });
    expect(spec.args.join(" ")).not.toContain("secret-password");
    expect(spec.args).toContain("--proxy-server=http://127.0.0.1:45555");
    expect(spec.args).toContain("--nyx-disable-machine-id");
    expect(spec.args).toContain("--nyx-closed-loopback-ports=41234");

    // Launcher hardening: short tokens, invalid ports, creds/non-loopback proxyRelayUrl, missing relay when proxied
    expect(() =>
      buildNyxiumLaunchSpec(profile, {
        userDataRoot: dir,
        ipcPort: 41234,
        ipcToken: "ipc-tok",
        proxyRelayUrl: "http://127.0.0.1:45555",
      })
    ).toThrow();
    expect(() =>
      buildNyxiumLaunchSpec(profile, {
        userDataRoot: dir,
        ipcPort: 41234,
        ipcToken: ipcTok32,
        proxyRelayUrl: "http://127.0.0.1:45555",
        automationPort: 41235,
        automationToken: "short",
      })
    ).toThrow();
    expect(() =>
      buildNyxiumLaunchSpec(profile, {
        userDataRoot: dir,
        ipcPort: Number.NaN,
        ipcToken: ipcTok32,
        proxyRelayUrl: "http://127.0.0.1:45555",
      })
    ).toThrow();
    expect(() =>
      buildNyxiumLaunchSpec(profile, {
        userDataRoot: dir,
        ipcPort: 41234,
        ipcToken: ipcTok32,
        proxyRelayUrl: "http://user:pass@127.0.0.1:45555",
      })
    ).toThrow();
    expect(() =>
      buildNyxiumLaunchSpec(profile, {
        userDataRoot: dir,
        ipcPort: 41234,
        ipcToken: ipcTok32,
      })
    ).toThrow();

    const tok32 = "nyx-cdp-bearer-token-32-bytes-ok";
    const cdp = new HardenedCdpClient(tok32, ["http://127.0.0.1:41234"]);
    expect(() => cdp.dispatch("wrong", { method: "Runtime.evaluate", world: "isolated_utility" })).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Runtime.evaluate", world: "page_main" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Runtime.evaluate", world: "isolated_utility" }, "https://evil.example")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Runtime.evaluate", expression: "1+1", world: "browser_privileged" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Custom.op", expression: "alert(1)", world: "browser_privileged" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Page.navigate", url: "javascript:alert(1)", world: "isolated_utility" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Page.navigate", url: "data:text/html,hi", world: "isolated_utility" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(() =>
      cdp.dispatch(tok32, { method: "Page.navigate", url: "chrome://settings", world: "isolated_utility" }, "http://127.0.0.1:41234")
    ).toThrow();
    expect(cdp.setUserAgentOverride(tok32, "Mozilla/5.0 Test", "http://127.0.0.1:41234").world).toBe(
      "browser_privileged"
    );

    const cdpEmptyOrigins = new HardenedCdpClient(tok32, []);
    expect(() =>
      cdpEmptyOrigins.dispatch(tok32, { method: "Runtime.evaluate", world: "isolated_utility" }, "https://evil.example")
    ).toThrow();
    expect(cdpEmptyOrigins.dispatch(tok32, { method: "Runtime.evaluate", world: "isolated_utility" }).ok).toBe(true);
    await expect(
      cdp.dispatchWithUrlCheck(
        tok32,
        { method: "Page.navigate", url: "http://127.0.0.1:8080/admin", world: "isolated_utility" },
        "http://127.0.0.1:41234"
      )
    ).rejects.toThrow();
    const evalOk = await cdp.navigateAndEvaluate(tok32, "https://example.com", "document.title", {
      dnsLookup: async () => ["93.184.216.34"],
    }, "http://127.0.0.1:41234");
    expect(evalOk.world).toBe("isolated_utility");
    await expect(
      cdp.navigateAndEvaluate(tok32, "http://127.0.0.1:8080/internal", "1")
    ).rejects.toThrow();

    const store = new ProfileStore(path.join(dir, "mcp.db"));
    stores.push(store);
    const mcpTok32 = "nyx-mcp-bearer-token-32-bytes-ok";
    const gw = new NyxiumMcpGateway(store, mcpTok32);
    const unauth = await gw.handleRpc("", { id: 1, method: "nyxium.profile.list", params: {} });
    expect(unauth.status).toBe(401);
    const created = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 2,
      method: "nyxium.profile.create",
      params: profile,
    });
    expect(created.status).toBe(200);
    expect(JSON.stringify(created.result)).not.toContain("secret-password");
    const createdProxy = (created.result as { proxy?: RedactedMcpProxy }).proxy;
    expect(createdProxy).toEqual({
      protocol: "socks5",
      host: "93.184.216.5",
      port: 1080,
      username: "u",
      hasPassword: true,
      redactedUrl: "socks5://***:***@93.184.216.5:1080",
    });
    expect("password" in (createdProxy ?? {})).toBe(false);
    expect(store.getProfile("rt_win")?.proxy?.password).toBe("secret-password");

    const fetched = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 201,
      method: "nyxium.profile.get",
      params: { id: "rt_win" },
    });
    expect(fetched.status).toBe(200);
    expect(JSON.stringify(fetched.result)).not.toContain("secret-password");
    expect((fetched.result as { proxy?: RedactedMcpProxy }).proxy).toEqual({
      protocol: "socks5",
      host: "93.184.216.5",
      port: 1080,
      username: "u",
      hasPassword: true,
      redactedUrl: "socks5://***:***@93.184.216.5:1080",
    });

    const listed = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 202,
      method: "nyxium.profile.list",
      params: {},
    });
    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.result)).not.toContain("secret-password");
    const listedItems = (listed.result as { items: Array<{ proxy?: RedactedMcpProxy }> }).items;
    expect(listedItems[0]?.proxy?.hasPassword).toBe(true);
    expect("password" in (listedItems[0]?.proxy ?? {})).toBe(false);
    expect(listedItems[0]?.proxy?.redactedUrl).toBe("socks5://***:***@93.184.216.5:1080");
    const badLaunch = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 3,
      method: "nyxium.profile.launch_plan",
      params: { id: "rt_win" },
    });
    expect(badLaunch.status).toBe(400);
    const attested = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 4,
      method: "nyxium.profile.attest",
      params: { id: "rt_win" },
    });
    expect(attested.status).toBe(200);

    // MCP Gateway: fail-closed Origin when allowedOrigins is [], whitespace limit default 20, launch_plan path/port/relay guards
    const mcpBadOrigin = await gw.handleRpc(
      `Bearer ${mcpTok32}`,
      { id: 5, method: "nyxium.profile.list", params: {} },
      "https://evil.example"
    );
    expect(mcpBadOrigin.status).toBe(403);

    const mcpSpaceLimit = await gw.handleRpc(`Bearer ${mcpTok32}`, {
      id: 6,
      method: "nyxium.profile.list",
      params: { limit: " " },
    });
    expect(mcpSpaceLimit.status).toBe(200);
    expect((mcpSpaceLimit.result as { appliedLimit: number }).appliedLimit).toBe(20);

    expect(
      (
        await gw.handleRpc(`Bearer ${mcpTok32}`, {
          id: 7,
          method: "nyxium.profile.launch_plan",
          params: {
            id: "rt_win",
            userDataRoot: "relative/path",
            ipcToken: ipcTok32,
            proxyRelayUrl: "http://127.0.0.1:45555",
          },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await gw.handleRpc(`Bearer ${mcpTok32}`, {
          id: 8,
          method: "nyxium.profile.launch_plan",
          params: {
            id: "rt_win",
            userDataRoot: "\\\\attacker\\share",
            ipcToken: ipcTok32,
            proxyRelayUrl: "http://127.0.0.1:45555",
          },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await gw.handleRpc(`Bearer ${mcpTok32}`, {
          id: 9,
          method: "nyxium.profile.launch_plan",
          params: {
            id: "rt_win",
            userDataRoot: dir,
            ipcToken: ipcTok32,
            ipcPort: 70000,
            proxyRelayUrl: "http://127.0.0.1:45555",
          },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await gw.handleRpc(`Bearer ${mcpTok32}`, {
          id: 10,
          method: "nyxium.profile.launch_plan",
          params: {
            id: "rt_win",
            userDataRoot: dir,
            ipcToken: ipcTok32,
            proxyRelayUrl: "http://evil.example:45555",
          },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await gw.handleRpc(`Bearer ${mcpTok32}`, {
          id: 11,
          method: "nyxium.profile.launch_plan",
          params: {
            id: "rt_win",
            userDataRoot: dir,
            ipcToken: ipcTok32,
            proxyRelayUrl: "http://[::1]:45555",
          },
        })
      ).status
    ).toBe(200);
  });
});
