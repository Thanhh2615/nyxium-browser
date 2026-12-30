import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

import { parseProfilePayload, parseProxyString } from "../../control_plane/src/config/profile_schema";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import {
  AD_COSMETIC_CSS_SELECTORS,
  AD_COSMETIC_STRICT_CSS_SELECTORS,
  AD_URL_FILTER_PATTERNS,
  AdBlockFilterState,
  POPUNDER_DOMAINS,
  STANDARD_AD_DOMAINS,
  STRICT_EXTRA_DOMAINS,
  buildAdCosmeticCss,
  isHostBlockedByDomainSet,
  normalizeDomainRule,
} from "../../control_plane/src/network/adblock_filter";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import { renderDashboardHtml } from "../../control_plane/src/ui/dashboard_html";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";
import { writeFirefoxUserPrefs } from "../../control_plane/src/runtime/browser_runtimes";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Nyxium Task 9: Ad-Block Shield, Direct Relay & Control Center UI Server", () => {
  test("AdBlockFilterState enforces dot-boundary domain matching and Standard vs Strict tiers", () => {
    expect(normalizeDomainRule("||Ads.DoubleClick.NET^")).toBe("ads.doubleclick.net");
    expect(normalizeDomainRule("*.tracker.example.com/path")).toBe("tracker.example.com");
    expect(normalizeDomainRule("localhost")).toBeNull();
    expect(normalizeDomainRule("not a domain")).toBeNull();

    const set = new Set(["doubleclick.net"]);
    expect(isHostBlockedByDomainSet("doubleclick.net", set)).toBe(true);
    expect(isHostBlockedByDomainSet("pagead.g.doubleclick.net", set)).toBe(true);
    expect(isHostBlockedByDomainSet("notdoubleclick.net", set)).toBe(false);

    const filter = new AdBlockFilterState({
      enabled: true,
      level: "standard",
      customDomains: ["custom-ad.example"],
    });
    expect(filter.shouldBlock("ad.doubleclick.net")).toBe(true);
    expect(filter.shouldBlock("sub.custom-ad.example")).toBe(true);
    expect(filter.shouldBlock("static.hotjar.com")).toBe(false);
    expect(filter.getSnapshot().blockedCount).toBe(2);

    filter.configure({ enabled: true, level: "strict", customDomains: [] });
    expect(filter.shouldBlock("static.hotjar.com")).toBe(true);
    expect(filter.shouldBlock("sub.custom-ad.example")).toBe(false);

    filter.configure({ enabled: false, level: "strict", customDomains: [] });
    expect(filter.shouldBlock("ad.doubleclick.net")).toBe(false);
  });

  test("expanded Shield catalog covers global, popunder, redirect, and VN ad networks without false positives", () => {
    const std = new AdBlockFilterState({ enabled: true, level: "standard" });
    const probed = [
      "pagead2.googlesyndication.com",
      "doubleclick.net",
      "popads.net",
      "onclickalgo.com",
      "onclkds.com",
      "monetag.com",
      "al5sm.com",
      "effectivegatecpm.com",
      "profitablecpmrate.com",
      "highperformanceformat.com",
      "clickadu.com",
      "adcash.com",
      "galaksion.com",
      "richads.com",
      "trafficstars.com",
      "tsyndicate.com",
      "trafficjunky.net",
      "trafficjunky.com",
      "static.trafficjunky.com",
      "a.magsrv.com",
      "syndication.realsrv.com",
      "ero-advertising.com",
      "popunder.net",
      "bidvertiser.com",
      "adsrvr.org",
      "pubfuture.com",
      "hilltopads.com",
      "eclick.vn",
      "admicro.vn",
      "imasdk.googleapis.com",
      "cdn.pubfuture-ad.com",
      "acscdn.com",
      "js.wpnsrv.com",
      "magsrv.com",
      "realsrv.com",
    ];
    for (const domain of probed) {
      expect(std.shouldBlock(domain)).toBe(true);
    }

    // Hygiene: valid normalized hostnames, zero duplicates, no loopback or major benign platforms
    const stdSet = new Set(STANDARD_AD_DOMAINS);
    expect(stdSet.size).toBe(STANDARD_AD_DOMAINS.length);
    const popSet = new Set(POPUNDER_DOMAINS);
    expect(popSet.size).toBe(POPUNDER_DOMAINS.length);
    const strictSet = new Set(STRICT_EXTRA_DOMAINS);
    expect(strictSet.size).toBe(STRICT_EXTRA_DOMAINS.length);
    for (const d of [...STANDARD_AD_DOMAINS, ...STRICT_EXTRA_DOMAINS, ...POPUNDER_DOMAINS]) {
      expect(normalizeDomainRule(d)).toBe(d);
    }
    for (const d of POPUNDER_DOMAINS) {
      expect(stdSet.has(d)).toBe(true);
    }
    for (const benign of [
      "localhost",
      "127.0.0.1",
      "google.com",
      "www.google.com",
      "accounts.google.com",
      "youtube.com",
      "facebook.com",
      "github.com",
      "microsoft.com",
      "cloudflare.com",
    ]) {
      expect(std.shouldBlock(benign)).toBe(false);
    }

    expect(AD_URL_FILTER_PATTERNS.length).toBeGreaterThan(4);
    expect(AD_URL_FILTER_PATTERNS.some((p) => p === "*/ads/*" || p === "/ads/")).toBe(false);
    expect(AD_COSMETIC_CSS_SELECTORS.length).toBeGreaterThan(14);

    const stdCss = buildAdCosmeticCss("standard");
    expect(stdCss).toContain(".adsbygoogle");
    expect(stdCss).toContain('[id^="div-gpt-ad"]');
    expect(stdCss).toContain('[id^="google_ads_iframe"]');
    expect(stdCss).not.toContain('[role="dialog"]');
    expect(stdCss).not.toContain(".mgbox");

    const strictCss = buildAdCosmeticCss("strict");
    expect(strictCss).toContain(".mgbox");
    expect(strictCss).not.toContain('[role="dialog"]');
  });

  test("updateAdBlock rebuilds nyxium_ext and reports honest hotScope, CNAME fallback skips proxied traffic, Firefox & CloakBrowser keep parity", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-t3-shield-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // 1. updateAdBlock rebuilds dnr_rules.json and returns hotScope + extensionReloadRequired
    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    const p = createNyxiumProfilePreset({
      id: "hot_sync_01",
      name: "Hot Sync",
      os: "windows",
      adBlockEnabled: true,
      adBlockLevel: "standard",
      tlsFragmentEnabled: true,
    });
    store.upsertProfile(p, "create");
    const userDataRoot = path.join(tmpDir, "profiles");
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot,
      spawnBrowser: async () => ({ pid: 9901, stop: async () => undefined }),
    });
    cleanups.push(() => orch.stopAll());

    await orch.launchProfile(p.id);
    const dnrPath = path.join(userDataRoot, p.id, "nyxium_ext", "dnr_rules.json");
    expect(fs.readFileSync(dnrPath, "utf8")).toContain("doubleclick.net");

    const toggled = orch.updateAdBlock(p.id, { enabled: false, level: "standard" }) as {
      hotApplied: boolean;
      hotScope?: string;
      extensionReloadRequired?: boolean;
      adBlock: { enabled: boolean };
    };
    expect(toggled.hotApplied).toBe(true);
    expect(toggled.hotScope).toBe("relay_only");
    expect(toggled.extensionReloadRequired).toBe(true);
    expect(fs.readFileSync(dnrPath, "utf8")).not.toContain("doubleclick.net");

    // 2. Direct-only CNAME fallback when dohMode === "off"
    let directCalls = 0;
    const directAdBlock = new AdBlockFilterState({ enabled: true, level: "standard", cnameUncloakEnabled: true });
    const directRelay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      adBlock: directAdBlock,
      cnameUncloakEnabled: true,
      dnsLookup: async () => ["93.184.216.34"],
      cnameLookup: async () => {
        directCalls += 1;
        return ["tracker.doubleclick.net"];
      },
    });
    cleanups.push(() => directRelay.stop());
    const directResp = await new Promise<string>((resolve) => {
      const c = net.connect(directRelay.port, "127.0.0.1", () => {
        c.write("CONNECT metrics.benign.example:443 HTTP/1.1\r\nHost: metrics.benign.example:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
    });
    expect(directCalls).toBe(1);
    expect(directResp).toContain("403 Forbidden");
    expect(directResp).toContain("X-Nyxium-Blocked: cname-cloaking");

    // Proxied relay MUST NEVER invoke host-side cnameLookup (DNS leak prevention)
    const mockUpstream = net.createServer((s) => s.destroy());
    await new Promise<void>((res) => mockUpstream.listen(0, "127.0.0.1", () => res()));
    const mockUpPort = (mockUpstream.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => mockUpstream.close(() => res())));
    let proxiedCalls = 0;
    const proxiedRelay = await startProxyRelay({
      upstream: { protocol: "socks5", host: "127.0.0.1", port: mockUpPort },
      allowPrivateTargetForTesting: true,
      handshakeTimeoutMs: 1000,
      adBlock: new AdBlockFilterState({ enabled: true, level: "standard", cnameUncloakEnabled: true }),
      cnameUncloakEnabled: true,
      cnameLookup: async () => {
        proxiedCalls += 1;
        return ["tracker.doubleclick.net"];
      },
    });
    cleanups.push(() => proxiedRelay.stop());
    await new Promise<void>((resolve) => {
      const c = net.connect(proxiedRelay.port, "127.0.0.1", () => {
        c.write("CONNECT metrics.benign.example:443 HTTP/1.1\r\nHost: metrics.benign.example:443\r\n\r\n");
      });
      c.on("data", () => c.destroy());
      c.on("close", () => resolve());
      c.on("error", () => resolve());
    });
    expect(proxiedCalls).toBe(0);

    // Direct relay with adBlock disabled MUST NOT invoke cnameLookup
    let disabledCalls = 0;
    const disabledRelay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      adBlock: new AdBlockFilterState({ enabled: false, level: "standard", cnameUncloakEnabled: true }),
      cnameUncloakEnabled: true,
      dnsLookup: async () => ["93.184.216.34"],
      cnameLookup: async () => {
        disabledCalls += 1;
        return ["tracker.doubleclick.net"];
      },
    });
    cleanups.push(() => disabledRelay.stop());
    await new Promise<void>((resolve) => {
      const c = net.connect(disabledRelay.port, "127.0.0.1", () => {
        c.write("CONNECT metrics.benign.example:443 HTTP/1.1\r\nHost: metrics.benign.example:443\r\n\r\n");
      });
      c.on("data", () => c.destroy());
      c.on("close", () => resolve());
      c.on("error", () => resolve());
    });
    expect(disabledCalls).toBe(0);

    // 3. Firefox user.js writes popup and tracking protection prefs, and resets when native
    const ffDir = path.join(tmpDir, "ff_profile");
    const ffProfile = createNyxiumProfilePreset({
      id: "ff_shield_01",
      name: "FF Shield",
      os: "windows",
      adBlockEnabled: true,
      adBlockLevel: "strict",
      stripTrackingParams: true,
      httpsOnlyMode: true,
    });
    ffProfile.policy.popupMode = "block";
    writeFirefoxUserPrefs(ffDir, ffProfile);
    const userJs = fs.readFileSync(path.join(ffDir, "user.js"), "utf8");
    expect(userJs).toContain('user_pref("dom.popup_maximum", 0);');
    expect(userJs).toContain('user_pref("dom.disable_open_during_load", true);');
    expect(userJs).toContain('user_pref("dom.popup_allowed_events", "");');
    expect(userJs).toContain('user_pref("privacy.trackingprotection.enabled", true);');
    expect(userJs).toContain('user_pref("privacy.trackingprotection.fingerprinting.enabled", true);');
    expect(userJs).toContain('user_pref("privacy.query_stripping.enabled", true);');
    expect(userJs).toContain('user_pref("dom.security.https_only_mode", true);');

    ffProfile.policy.popupMode = "native";
    writeFirefoxUserPrefs(ffDir, ffProfile);
    const userJsNative = fs.readFileSync(path.join(ffDir, "user.js"), "utf8");
    expect(userJsNative).toContain('user_pref("dom.popup_maximum", 20);');
    expect(userJsNative).toContain('user_pref("dom.popup_allowed_events", "change click dblclick');

    // 4. CloakBrowser loads nyxium_ext alongside any extra extensions
    const fakeStateDir = path.join(tmpDir, "rt_state");
    const fakeCloakDir = path.join(fakeStateDir, "Engine", "cloakbrowser-146.0.7680.177.5");
    fs.mkdirSync(fakeCloakDir, { recursive: true });
    fs.writeFileSync(path.join(fakeCloakDir, process.platform === "win32" ? "chrome.exe" : "chrome"), "", "utf8");
    if (process.platform !== "win32") fs.chmodSync(path.join(fakeCloakDir, "chrome"), 0o755);
    const cloakProfile = {
      ...createNyxiumProfilePreset({
        id: "cloak_shield_01",
        name: "Cloak Shield",
        os: "windows",
        adBlockEnabled: true,
      }),
      browserRuntime: "cloakbrowser" as const,
    };
    store.upsertProfile(cloakProfile, "create");
    let cloakArgs: string[] = [];
    const cloakOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot,
      runtimeStateDir: fakeStateDir,
      spawnBrowser: async (_exe, args) => {
        cloakArgs = [...args];
        return { pid: 9902, stop: async () => undefined };
      },
    });
    cleanups.push(() => cloakOrch.stopAll());
    await cloakOrch.launchProfile(cloakProfile.id);
    const expectedCloakExt = path.join(userDataRoot, cloakProfile.id, "nyxium_ext");
    expect(cloakArgs.find((a) => a.startsWith("--load-extension="))).toContain(expectedCloakExt);
    expect(fs.existsSync(path.join(expectedCloakExt, "dnr_rules.json"))).toBe(true);

    // Partial failure after spawnBrowser (e.g. cdpDriverFactory throws) must stop child & clean session
    let leakChildStopped = false;
    const leakOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot,
      spawnBrowser: async () => ({
        pid: 9903,
        stop: async () => {
          leakChildStopped = true;
        },
      }),
      cdpDriverFactory: async () => {
        throw new Error("simulated CDP attach failure");
      },
    });
    cleanups.push(() => leakOrch.stopAll());
    await expect(leakOrch.launchProfile(p.id)).rejects.toThrow("simulated CDP attach failure");
    expect(leakChildStopped).toBe(true);
    expect(leakOrch.getSession(p.id)).toBeNull();
  });

  test("iOS ShieldFilterEngine mirrors desktop Shield domain and cosmetic lists verbatim", () => {
    const swiftPath = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "ios",
      "NyxiumApp",
      "Network",
      "ShieldFilterEngine.swift"
    );
    const swiftSrc = fs.readFileSync(swiftPath, "utf8");
    const extractSwiftArray = (varName: string): string[] => {
      const re = new RegExp(`(?:public static let|var|let)\\s+${varName}(?:\\s*:\\s*\\[String\\])?\\s*=\\s*\\[([\\s\\S]*?)\\r?\\n\\s*\\]`);
      const m = swiftSrc.match(re);
      if (!m || !m[1]) throw new Error(`Could not locate Swift array ${varName}`);
      return Array.from(m[1].matchAll(/"((?:\\.|[^"\\])*)"/g)).map((hit) =>
        (hit[1] ?? "").replace(/\\"/g, '"')
      );
    };
    expect(extractSwiftArray("standardAdDomains")).toEqual([...STANDARD_AD_DOMAINS]);
    expect(extractSwiftArray("strictExtraDomains")).toEqual([...STRICT_EXTRA_DOMAINS]);
    expect(extractSwiftArray("selectors")).toEqual([...AD_COSMETIC_CSS_SELECTORS]);
    for (const sel of AD_COSMETIC_STRICT_CSS_SELECTORS) {
      expect(swiftSrc).toContain(sel.replace(/"/g, '\\"'));
    }
  });

  test("parseProxyString supports URL and colon formats and rejects invalid/SSRF hosts", () => {
    expect(parseProxyString("socks5://alice:p%40ss@93.184.216.10:1080")).toEqual({
      protocol: "socks5",
      host: "93.184.216.10",
      port: 1080,
      username: "alice",
      password: "p@ss",
    });
    expect(parseProxyString("93.184.216.11:8080:bob:secret")).toEqual({
      protocol: "http",
      host: "93.184.216.11",
      port: 8080,
      username: "bob",
      password: "secret",
    });
    expect(parseProxyString("93.184.216.12:3128")).toEqual({
      protocol: "http",
      host: "93.184.216.12",
      port: 3128,
    });
    expect(() => parseProxyString("http://127.0.0.1:8080")).toThrow();
    expect(() => parseProxyString("bad-proxy-string")).toThrow();

    const parsedProfile = parseProfilePayload({
      ...createNyxiumProfilePreset({
        id: "ad_schema_test",
        name: "Ad Schema",
        os: "windows",
        adBlockEnabled: true,
        adBlockLevel: "strict",
        adBlockCustomDomains: ["||track.example.com^"],
      }),
    });
    expect(parsedProfile.policy.adBlockEnabled).toBe(true);
    expect(parsedProfile.policy.adBlockLevel).toBe("strict");
    expect(parsedProfile.policy.adBlockCustomDomains).toEqual(["track.example.com"]);
  });

  test("startProxyRelay supports direct tunnels, plain HTTP requests, and hot Ad-Block toggles", async () => {
    const httpServer = net.createServer((sock) => {
      let buf = "";
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (buf.includes("\r\n\r\n")) {
          sock.end("HTTP/1.1 200 OK\r\nContent-Length: 7\r\nConnection: close\r\n\r\nNYX-OK!");
        }
      });
    });
    await new Promise<void>((res) => httpServer.listen(0, "127.0.0.1", () => res()));
    const httpPort = (httpServer.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => httpServer.close(() => res())));

    const adBlock = new AdBlockFilterState({
      enabled: true,
      level: "standard",
      customDomains: ["blocked-test.local"],
    });
    const relay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      adBlock,
    });
    cleanups.push(() => relay.stop());

    // 1. Blocked host returns HTTP 403 X-Nyxium-Blocked: adblock immediately
    const blockedResp = await new Promise<string>((resolve) => {
      const c = net.connect(relay.port, "127.0.0.1", () => {
        c.write("CONNECT ads.doubleclick.net:443 HTTP/1.1\r\nHost: ads.doubleclick.net:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
    });
    expect(blockedResp.startsWith("HTTP/1.1 403 Forbidden")).toBe(true);
    expect(blockedResp).toContain("X-Nyxium-Blocked: adblock");
    expect(relay.getStats().blockedCount).toBe(1);

    // 2. Hot-toggle AdBlock off -> allowed plain HTTP GET through direct relay
    adBlock.configure({ enabled: false, level: "standard", customDomains: [] });
    const plainResp = await new Promise<string>((resolve, reject) => {
      const c = net.connect(relay.port, "127.0.0.1", () => {
        c.write(
          `GET http://127.0.0.1:${httpPort}/probe HTTP/1.1\r\nHost: 127.0.0.1:${httpPort}\r\nProxy-Connection: keep-alive\r\n\r\n`
        );
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
      c.on("error", reject);
    });
    expect(plainResp).toContain("HTTP/1.1 200 OK");
    expect(plainResp).toContain("NYX-OK!");
  });

  test("Nyxium Control Center UI server enforces auth/origin, CRUD, secret masking, hot adblock, and launch/stop", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ui-test-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const spawned: Array<{ args: readonly string[]; env: Record<string, string>; stopped: boolean }> = [];
    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles"),
      allowPrivateProxyForTesting: true,
      spawnBrowser: async (_exe, args, env) => {
        const rec = { args: [...args], env: { ...env }, stopped: false };
        spawned.push(rec);
        return {
          pid: 9000 + spawned.length,
          stop: async () => {
            rec.stopped = true;
          },
        };
      },
    });
    cleanups.push(() => ui.stop());

    // 1. HTML landing page renders
    const htmlRes = await fetch(ui.url);
    expect(htmlRes.status).toBe(200);
    const htmlText = await htmlRes.text();
    expect(htmlText).toContain("Nyxium Control Center");

    // 2. Reject unauthenticated / mismatched Origin calls
    const unauth = await fetch(`${ui.url}/api/profiles`);
    expect(unauth.status).toBe(401);
    const badOrigin = await fetch(`${ui.url}/api/profiles`, {
      headers: { "X-Nyxium-Token": ui.sessionToken, Origin: "https://evil.example" },
    });
    expect(badOrigin.status).toBe(403);

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    // 3. Create profile with proxy secret and verify password redaction on GET
    const createRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "ui_test_01",
        name: "UI Test Profile",
        os: "windows",
        countryCode: "US",
        proxy: {
          protocol: "socks5",
          host: "127.0.0.1",
          port: 1080,
          username: "u_ui",
          password: "super-secret-ui-password",
        },
        policy: {
          adBlockEnabled: false,
          adBlockLevel: "standard",
        },
      }),
    });
    expect(createRes.status).toBe(201);
    expect(ui.store.getProfile("ui_test_01")?.fingerprint.webrtcPolicy).toBe("disable_non_proxied_udp");
    const directCreateRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "ui_direct_01",
        name: "UI Direct Profile",
        os: "windows",
      }),
    });
    expect(directCreateRes.status).toBe(201);
    expect(ui.store.getProfile("ui_direct_01")?.fingerprint.webrtcPolicy).toBe(
      "default_public_interface_only"
    );
    // Attaching a proxy to a direct profile via PUT without explicit webrtcPolicy must harden to disable_non_proxied_udp
    const attachProxyRes = await fetch(`${ui.url}/api/profiles/ui_direct_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        proxy: { protocol: "http", host: "127.0.0.1", port: 8080 },
      }),
    });
    expect(attachProxyRes.status).toBe(200);
    expect(ui.store.getProfile("ui_direct_01")?.fingerprint.webrtcPolicy).toBe(
      "disable_non_proxied_udp"
    );
    await fetch(`${ui.url}/api/profiles/ui_direct_01`, { method: "DELETE", headers: authHeaders });

    const listText = await (await fetch(`${ui.url}/api/profiles`, { headers: authHeaders })).text();
    expect(listText).not.toContain("super-secret-ui-password");
    const listData = JSON.parse(listText) as { items: Array<{ id: string; proxy: { hasPassword: boolean; redactedUrl: string } }> };
    expect(listData.items[0]?.proxy.hasPassword).toBe(true);
    expect(listData.items[0]?.proxy.redactedUrl).toBe("socks5://***:***@127.0.0.1:1080");

    // 4. Updating profile without sending password preserves stored password & bumps revision by exactly +1
    const revBeforePut = ui.store.getProfile("ui_test_01")?.revision ?? 0;
    const updateRes = await fetch(`${ui.url}/api/profiles/ui_test_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "UI Test Updated",
        proxy: { protocol: "socks5", host: "127.0.0.1", port: 1080, username: "u_ui" },
      }),
    });
    expect(updateRes.status).toBe(200);
    const updatedView = (await updateRes.json()) as { revision?: number };
    expect(updatedView.revision).toBe(revBeforePut + 1);
    expect(ui.store.getProfile("ui_test_01")?.revision).toBe(revBeforePut + 1);
    expect(ui.store.getProfile("ui_test_01")?.proxy?.password).toBe("super-secret-ui-password");
    expect(ui.store.countProfiles()).toBe(1);
    ui.store.moveActiveProfilesToGroup(["ui_test_01"], "OpsGroup");
    expect(ui.store.getProfile("ui_test_01")?.group).toBe("OpsGroup");

    // 5. Launch profile & confirm CLI proxy secret hygiene + bypass list
    const launchRes = await fetch(`${ui.url}/api/profiles/ui_test_01/launch`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(launchRes.status).toBe(200);
    const launchSnap = (await launchRes.json()) as { pid: number; localProxyUrl: string };
    expect(launchSnap.pid).toBe(9001);
    expect(spawned[0]?.args.join(" ")).not.toContain("super-secret-ui-password");
    expect(spawned[0]?.args).toContain(`--proxy-server=${launchSnap.localProxyUrl}`);
    expect(spawned[0]?.args).toContain("--proxy-bypass-list=127.0.0.1;localhost;[::1]");

    // 6. Hot-toggle AdBlock while running (no restart)
    const adRes = await fetch(`${ui.url}/api/profiles/ui_test_01/adblock`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        enabled: true,
        level: "strict",
        customDomains: ["promo.example"],
      }),
    });
    expect(adRes.status).toBe(200);
    const adOut = (await adRes.json()) as { hotApplied: boolean; adBlock: { enabled: boolean; level: string } };
    expect(adOut.hotApplied).toBe(true);
    expect(adOut.adBlock.enabled).toBe(true);
    expect(adOut.adBlock.level).toBe("strict");

    // 7. Stop and delete
    const delRes = await fetch(`${ui.url}/api/profiles/ui_test_01`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(delRes.status).toBe(200);
    expect(spawned[0]?.stopped).toBe(true);
    expect(ui.store.getProfile("ui_test_01")).toBeNull();

    // 8. Non-testing UI server blocks loopback SSRF on /api/proxy/check
    const strictUi = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "strict.sqlite"),
      userDataRoot: path.join(tmpDir, "strict-profiles"),
    });
    cleanups.push(() => strictUi.stop());
    const ssrfRes = await fetch(`${strictUi.url}/api/proxy/check`, {
      method: "POST",
      headers: { "X-Nyxium-Token": strictUi.sessionToken, Origin: strictUi.url, "Content-Type": "application/json" },
      body: JSON.stringify({ host: "127.0.0.1", port: 8080 }),
    });
    const ssrfJson = (await ssrfRes.json()) as { ssrfAllowed: boolean; ssrfReason: string };
    expect(ssrfJson.ssrfAllowed).toBe(false);
  });

  test("UI server guards /api/profiles/ prefix, malformed IDs, fingerprint-branch proxy passwords, and pagination", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ui-pg-test-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui-pg.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles-pg"),
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    const seedProfiles = [
      {
        id: "pg_01",
        name: "PG One",
        os: "windows",
        countryCode: "US",
        proxy: {
          protocol: "socks5",
          host: "127.0.0.1",
          port: 1080,
          username: "u1",
          password: "fp-secret-pass",
        },
      },
      { id: "pg_02", name: "PG Two", os: "windows", countryCode: "US" },
      { id: "pg_03", name: "PG Three", os: "windows", countryCode: "US" },
    ];
    for (const p of seedProfiles) {
      const res = await fetch(`${ui.url}/api/profiles`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(p),
      });
      expect(res.status).toBe(201);
    }

    const fakeDel = await fetch(`${ui.url}/api/something/pg_01`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(fakeDel.status).toBe(404);
    expect(ui.store.getProfile("pg_01")?.id).toBe("pg_01");

    const fakeLaunch = await fetch(`${ui.url}/api/12345678901234/launch`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(fakeLaunch.status).toBe(404);

    const badPct = await fetch(`${ui.url}/api/profiles/%E0%A4%A`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ name: "BadPct" }),
    });
    expect(badPct.status).toBe(400);
    const badPctJson = (await badPct.json()) as { error: { code: string } };
    expect(badPctJson.error.code).toBe("VALIDATION_ERROR");

    const existingPg01 = ui.store.getProfile("pg_01");
    expect(existingPg01).not.toBeNull();

    const fpKeepRes = await fetch(`${ui.url}/api/profiles/pg_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "PG One FP",
        fingerprint: existingPg01?.fingerprint,
        proxy: { protocol: "socks5", host: "127.0.0.1", port: 1080, username: "u1" },
      }),
    });
    expect(fpKeepRes.status).toBe(200);
    expect(ui.store.getProfile("pg_01")?.proxy?.password).toBe("fp-secret-pass");

    const fpClearRes = await fetch(`${ui.url}/api/profiles/pg_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "PG One Cleared",
        fingerprint: existingPg01?.fingerprint,
        proxy: { protocol: "socks5", host: "127.0.0.1", port: 1080, username: "u1" },
        clearPassword: true,
      }),
    });
    expect(fpClearRes.status).toBe(200);
    expect(ui.store.getProfile("pg_01")?.proxy?.password).toBeUndefined();

    const pageRes = await fetch(`${ui.url}/api/profiles?limit=2&offset=1`, { headers: authHeaders });
    expect(pageRes.status).toBe(200);
    const pageJson = (await pageRes.json()) as {
      total: number;
      limit: number;
      offset: number;
      items: Array<{ id: string }>;
    };
    expect(pageJson.total).toBe(3);
    expect(pageJson.limit).toBe(2);
    expect(pageJson.offset).toBe(1);
    expect(pageJson.items.length).toBe(2);

    const clampRes = await fetch(`${ui.url}/api/profiles?limit=999&offset=-5`, { headers: authHeaders });
    expect(clampRes.status).toBe(200);
    const clampJson = (await clampRes.json()) as { limit: number; offset: number };
    expect(clampJson.limit).toBe(50);
    expect(clampJson.offset).toBe(0);

    const nanRes = await fetch(`${ui.url}/api/profiles?limit=notanumber`, { headers: authHeaders });
    expect(nanRes.status).toBe(400);

    // Default pagination limit is 20 (MAX 50)
    const defaultPageRes = await fetch(`${ui.url}/api/profiles`, { headers: authHeaders });
    expect(defaultPageRes.status).toBe(200);
    const defaultPageJson = (await defaultPageRes.json()) as { limit: number; offset: number };
    expect(defaultPageJson.limit).toBe(20);
    expect(defaultPageJson.offset).toBe(0);

    // /api/proxy/check rejects boolean/non-numeric ports (Number(true) === 1 bug) and coerces valid string ports
    for (const badPort of [true, false, "abc", 80.5]) {
      const badPortRes = await fetch(`${ui.url}/api/proxy/check`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ host: "93.184.216.34", port: badPort }),
      });
      expect(badPortRes.status).toBe(400);
    }
    const coercedPortStrictRes = await fetch(`${ui.url}/api/proxy/check`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ host: "127.0.0.1", port: "8080" }),
    });
    expect(coercedPortStrictRes.status).toBe(200);
  });

  test("renderDashboardHtml escapes script-breakout characters and server sends strict security headers", async () => {
    const htmlWithMaliciousToken = renderDashboardHtml(
      "tok_0123456789abcdef</script><script>alert(1)</script>"
    );
    expect(htmlWithMaliciousToken).not.toContain("</script><script>alert(1)");
    expect(htmlWithMaliciousToken).toContain("\\u003c/script\\u003e");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ui-sec-test-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui-sec.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles-sec"),
    });
    cleanups.push(() => ui.stop());

    const htmlRes = await fetch(ui.url);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("x-frame-options")).toBe("DENY");
    expect(htmlRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(htmlRes.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    const csp = htmlRes.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).toContain("font-src 'self'");

    const healthRes = await fetch(`${ui.url}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");

    const htmlBody = await htmlRes.text();
    const logoMatch = htmlBody.match(/src="(\/assets\/logo\.png\?v=[0-9a-f]{8})"/);
    const icoMatch = htmlBody.match(/href="(\/favicon\.ico\?v=[0-9a-f]{8})"/);
    expect(logoMatch).not.toBeNull();
    expect(icoMatch).not.toBeNull();

    const logoRes = await fetch(`${ui.url}${logoMatch?.[1] ?? "/assets/logo.png"}`);
    expect(logoRes.status).toBe(200);
    expect(logoRes.headers.get("cache-control")).toBe("no-cache");
    const logoEtag = logoRes.headers.get("etag") ?? "";
    expect(logoEtag).toMatch(/^"[0-9a-f]{8}"$/);
    const logoBytes = new Uint8Array(await logoRes.arrayBuffer());
    const expectedLogoBytes = fs.readFileSync(
      path.resolve(import.meta.dir, "..", "..", "assets", "branding", "icons", "nyxium_256.png")
    );
    expect(Buffer.from(logoBytes).equals(expectedLogoBytes)).toBe(true);

    const logo304 = await fetch(`${ui.url}${logoMatch?.[1] ?? "/assets/logo.png"}`, {
      headers: { "If-None-Match": logoEtag },
    });
    expect(logo304.status).toBe(304);

    const icoRes = await fetch(`${ui.url}${icoMatch?.[1] ?? "/favicon.ico"}`);
    expect(icoRes.status).toBe(200);
    expect(icoRes.headers.get("cache-control")).toBe("no-cache");
    const icoEtag = icoRes.headers.get("etag") ?? "";
    expect(icoEtag).toMatch(/^"[0-9a-f]{8}"$/);
    const icoBytes = new Uint8Array(await icoRes.arrayBuffer());
    const expectedIcoBytes = fs.readFileSync(
      path.resolve(import.meta.dir, "..", "..", "assets", "branding", "nyxium.ico")
    );
    expect(Buffer.from(icoBytes).equals(expectedIcoBytes)).toBe(true);

    const ico304 = await fetch(`${ui.url}${icoMatch?.[1] ?? "/favicon.ico"}`, {
      headers: { "If-None-Match": icoEtag },
    });
    expect(ico304.status).toBe(304);
  });

  test("PUT /api/profiles/:id honors clearPassword when proxy is omitted and rejects empty proxy objects", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ui-proxy-edge-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui-proxy-edge.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles-proxy-edge"),
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    const createRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "px_edge_01",
        name: "Proxy Edge",
        os: "windows",
        countryCode: "US",
        proxy: {
          protocol: "socks5",
          host: "127.0.0.1",
          port: 1080,
          username: "u_edge",
          password: "omitted-secret-password",
        },
      }),
    });
    expect(createRes.status).toBe(201);

    const emptyProxyRes = await fetch(`${ui.url}/api/profiles/px_edge_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Proxy Empty Obj",
        proxy: {},
      }),
    });
    expect(emptyProxyRes.status).toBe(400);
    expect(ui.store.getProfile("px_edge_01")?.proxy?.password).toBe("omitted-secret-password");

    const clearOmittedRes = await fetch(`${ui.url}/api/profiles/px_edge_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Proxy Clear Omitted",
        clearPassword: true,
      }),
    });
    expect(clearOmittedRes.status).toBe(200);
    const afterClear = ui.store.getProfile("px_edge_01");
    expect(afterClear?.proxy?.host).toBe("127.0.0.1");
    expect(afterClear?.proxy?.password).toBeUndefined();

    const removeFpProxyRes = await fetch(`${ui.url}/api/profiles/px_edge_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Proxy Null FP",
        fingerprint: afterClear?.fingerprint,
        proxy: null,
      }),
    });
    expect(removeFpProxyRes.status).toBe(200);
    expect(ui.store.getProfile("px_edge_01")?.proxy).toBeUndefined();
  });

  test("PUT /api/profiles/:id updates locale/languages/timezone on same-OS countryCode edit while preserving hardware", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-ui-country-edit-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui-country.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles-country"),
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    const createRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "country_edit_01",
        name: "Country Edit",
        os: "windows",
        countryCode: "US",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      fingerprintSeed: number;
      fingerprint: {
        os: string;
        gpuAnchor: string;
        webglRenderer: string;
        locale: string;
        timezoneId: string;
      };
    };
    expect(created.fingerprint.locale).toBe("en-US");
    expect(created.fingerprint.timezoneId).toBe("America/New_York");

    const editCountryRes = await fetch(`${ui.url}/api/profiles/country_edit_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        os: "windows",
        countryCode: "JP",
      }),
    });
    expect(editCountryRes.status).toBe(200);
    const updatedJp = (await editCountryRes.json()) as {
      fingerprintSeed: number;
      fingerprint: {
        os: string;
        gpuAnchor: string;
        webglRenderer: string;
        locale: string;
        languages: string[];
        timezoneId: string;
      };
    };
    expect(updatedJp.fingerprint.locale).toBe("ja-JP");
    expect(updatedJp.fingerprint.languages).toEqual(["ja-JP", "ja", "en-US"]);
    expect(updatedJp.fingerprint.timezoneId).toBe("Asia/Tokyo");
    expect(updatedJp.fingerprint.gpuAnchor).toBe(created.fingerprint.gpuAnchor);
    expect(updatedJp.fingerprint.webglRenderer).toBe(created.fingerprint.webglRenderer);
    expect(updatedJp.fingerprintSeed).toBe(created.fingerprintSeed);

    // Omitting countryCode on subsequent same-OS edit keeps JP locale/timezone intact
    const renameOnlyRes = await fetch(`${ui.url}/api/profiles/country_edit_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ name: "Country Edit Renamed" }),
    });
    expect(renameOnlyRes.status).toBe(200);
    const renamed = (await renameOnlyRes.json()) as {
      name: string;
      fingerprint: { gpuAnchor: string; locale: string; timezoneId: string };
    };
    expect(renamed.name).toBe("Country Edit Renamed");
    expect(renamed.fingerprint.locale).toBe("ja-JP");
    expect(renamed.fingerprint.timezoneId).toBe("Asia/Tokyo");
    expect(renamed.fingerprint.gpuAnchor).toBe(created.fingerprint.gpuAnchor);

    // Changing OS when countryCode is omitted falls back to new OS preset
    const osChangeRes = await fetch(`${ui.url}/api/profiles/country_edit_01`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ os: "macos" }),
    });
    expect(osChangeRes.status).toBe(200);
    const macUpdated = (await osChangeRes.json()) as {
      fingerprint: { os: string; gpuAnchor: string; locale: string; timezoneId: string };
    };
    expect(macUpdated.fingerprint.os).toBe("macos");
    expect(macUpdated.fingerprint.gpuAnchor).not.toBe(created.fingerprint.gpuAnchor);
    expect(macUpdated.fingerprint.locale).toBe("en-US");
  });

  test("renderDashboardHtml upgrades Control Center with Command Palette, Proxy Pool, Privacy/Data tabs, Warmup, Sync, and QR LAN while passing vm.Script and zero-emoji checks", () => {
    const html = renderDashboardHtml("tok_ui_test_0123456789abcdef0123456789");

    // 1. Required Task 6 UI hooks & containers
    for (const marker of [
      "command-palette",
      "Ctrl+K",
      "btn-bulk-proxy",
      "btn-align-geoip",
      "tab-privacy",
      "tab-data",
      "btn-export-cookies-json",
      "btn-export-cookies-netscape",
      "btn-import-cookies",
      "btn-new-from-template",
      "btn-save-template",
      "btn-warmup-start",
      "btn-sync-start",
      "btn-sync-stop",
      "btn-import-pack",
      "btn-pack-download",
      "lan-qr-modal",
      "lan-qr-svg",
      "lan-ttl-countdown",
      "f-strip-params",
      "f-cname-uncloak",
      "f-cookie-banners",
      "f-https-only",
      "f-notes",
    ]) {
      expect(html).toContain(marker);
    }

    // 2. Fix openDrawer f-country derivation & explicit pagination limit=50 in refresh()
    expect(html).toContain("deriveCountryFromFingerprint(p.fingerprint)");
    expect(html).toContain('"/api/profiles?limit=50&offset=0"');

    // 3. Zero pictographic emojis & zero external CDN scripts
    expect(/\p{Extended_Pictographic}/u.test(html)).toBe(false);
    expect(html).not.toMatch(/https?:\/\/(?:cdn|unpkg|jsdelivr|fonts\.googleapis)/i);

    // 4. All inline <script> blocks compile cleanly under vm.Script
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    expect(scripts.length).toBeGreaterThan(1);
    for (const script of scripts) {
      expect(() => new vm.Script(script)).not.toThrow();
    }
  });

  test("dashboard styles eliminate left-pinned 900px workbench and fix all responsive breakpoints", () => {
    const html = renderDashboardHtml("tok_ui_css_test_0123456789abcdef0123456789");
    expect(html).not.toMatch(/\.wb-section\s*\{[^}]*max-width:\s*900px/);
    expect(html).not.toMatch(/\.headactions\s*\{\s*max-width:\s*780px;\s*\}/);
    expect(html).not.toContain(".sidebar:not(.user-expanded)");
    expect(html).toContain(".wb-container");
    expect(html).toContain(".wb-grid-2");
    expect(html).toContain(".wb-subtabs");
    expect(html).toContain(".roster-toolbar");
    expect(html).toContain(".sidebar.auto-collapsed");
    expect(html).toContain(".update-card");
    expect(html).toContain(".nav-section-label");
    expect(html).toMatch(/\.bulkbar\.open\s*\{[^}]*max-height:\s*160px/);
  });

  test("dashboard client script wires unified updater, engine removal, subtabs, mobile view, and responsive sidebar auto-collapse", () => {
    const html = renderDashboardHtml("tok_ui_ctrl_test_0123456789abcdef0123456789");
    for (const hook of [
      "/api/updates/status",
      "/api/updates/desktop/download",
      "/api/updates/desktop/apply",
      "/api/updates/desktop/git-pull",
      "/api/browser-engine/installed/",
      "restart-for-update",
      'matchMedia("(max-width: 1099px)")',
      "initSubtabs",
      "view-mobile",
      "view-updates",
    ]) {
      expect(html).toContain(hook);
    }
    expect(html).not.toContain('getElementById("roster-head-controls")');
    expect(html).not.toContain("desktopAppVersion");
    expect(html).toContain("setTimeout(() => URL.revokeObjectURL(");
    expect(html).toContain("(mở lại hồ sơ để áp dụng)");
    // Raw navigator.clipboard.writeText(...) call should only appear inside copyToClipboard()
    const rawClipboardMatches = html.match(/navigator\.clipboard\.writeText\(/g) ?? [];
    expect(rawClipboardMatches.length).toBe(1);
    expect(/\p{Extended_Pictographic}/u.test(html)).toBe(false);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    for (const script of scripts) {
      expect(() => new vm.Script(script)).not.toThrow();
    }
  });
});
