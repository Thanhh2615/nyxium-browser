import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { parseProfilePayload } from "../../control_plane/src/config/profile_schema";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { AdBlockFilterState } from "../../control_plane/src/network/adblock_filter";
import {
  IspBypassState,
  buildDnsWireQuery,
  decodeDnsName,
  parseDnsJsonResponse,
  parseDnsWireResponse,
  resolveHostViaDohDetailed,
} from "../../control_plane/src/network/isp_bypass";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import {
  TRACKING_QUERY_PARAMS,
  sanitizeNavigationUrl,
  validateSafeStartUrl,
} from "../../control_plane/src/network/url_sanitizer";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function encodeDnsLabels(domain: string): Buffer {
  const parts = domain.split(".").filter(Boolean);
  const chunks: Buffer[] = [];
  for (const label of parts) {
    const b = Buffer.from(label, "utf8");
    chunks.push(Buffer.from([b.length]), b);
  }
  chunks.push(Buffer.from([0x00]));
  return Buffer.concat(chunks);
}

function buildMockCnameAndAResponse(
  queryHost: string,
  cnameTarget: string,
  ipOctets: [number, number, number, number]
): Buffer {
  const queryPacket = buildDnsWireQuery(queryHost, 1);
  const question = queryPacket.subarray(12);
  const header = Buffer.from([
    0x00, 0x00,
    0x81, 0x80,
    0x00, 0x01, // QDCOUNT = 1
    0x00, 0x02, // ANCOUNT = 2
    0x00, 0x00,
    0x00, 0x00,
  ]);
  const cnameWire = encodeDnsLabels(cnameTarget);
  const cnameHeader = Buffer.alloc(12);
  cnameHeader.writeUInt16BE(0xc00c, 0); // Name pointer to QNAME at offset 12
  cnameHeader.writeUInt16BE(5, 2); // TYPE CNAME
  cnameHeader.writeUInt16BE(1, 4); // CLASS IN
  cnameHeader.writeUInt32BE(60, 6);
  cnameHeader.writeUInt16BE(cnameWire.length, 10);

  const aNameOffset = 12 + question.length + 12; // Points directly to cnameWire start
  const aRecord = Buffer.from([
    0xc0 | ((aNameOffset >> 8) & 0x3f),
    aNameOffset & 0xff,
    0x00, 0x01, // TYPE A
    0x00, 0x01, // CLASS IN
    0x00, 0x00, 0x00, 0x3c,
    0x00, 0x04,
    ipOctets[0],
    ipOctets[1],
    ipOctets[2],
    ipOctets[3],
  ]);
  return Buffer.concat([header, question, cnameHeader, cnameWire, aRecord]);
}

function buildLoopingCnamePacket(queryHost: string, forwardJump: boolean): Buffer {
  const queryPacket = buildDnsWireQuery(queryHost, 1);
  const question = queryPacket.subarray(12);
  const header = Buffer.from([
    0x00, 0x00,
    0x81, 0x80,
    0x00, 0x01,
    0x00, 0x01,
    0x00, 0x00,
    0x00, 0x00,
  ]);
  const rdataStart = 12 + question.length + 12;
  const badTarget = forwardJump ? rdataStart + 4 : rdataStart; // forward or self-loop pointer
  const cnameRr = Buffer.alloc(14);
  cnameRr.writeUInt16BE(0xc00c, 0);
  cnameRr.writeUInt16BE(5, 2);
  cnameRr.writeUInt16BE(1, 4);
  cnameRr.writeUInt32BE(60, 6);
  cnameRr.writeUInt16BE(2, 10); // RDLENGTH = 2
  cnameRr.writeUInt16BE(0xc000 | (badTarget & 0x3fff), 12);
  return Buffer.concat([header, question, cnameRr]);
}

describe("Task 1: Core Privacy Engine (URL Stripper, CNAME Uncloaking, Schema & SQLite v2, startUrl Guard)", () => {
  test("sanitizeNavigationUrl strips tracking parameters and preserves functional query params", () => {
    expect(TRACKING_QUERY_PARAMS.has("fbclid")).toBe(true);
    expect(TRACKING_QUERY_PARAMS.has("gclid")).toBe(true);

    const res = sanitizeNavigationUrl(
      "https://example.com/p?fbclid=abc&utm_source=x&id=42&gclid=123"
    );
    expect(res).toEqual({
      url: "https://example.com/p?id=42",
      strippedCount: 3,
    });

    const allStripped = sanitizeNavigationUrl(
      "https://example.com/landing?UTM_MEDIUM=email&ttclid=999&_hsenc=abc"
    );
    expect(allStripped).toEqual({
      url: "https://example.com/landing",
      strippedCount: 3,
    });

    const clean = sanitizeNavigationUrl("https://example.com/search?q=nyxium&page=2&si=keep_me");
    expect(TRACKING_QUERY_PARAMS.has("si")).toBe(false);
    expect(clean).toEqual({
      url: "https://example.com/search?q=nyxium&page=2&si=keep_me",
      strippedCount: 0,
    });
  });

  test("validateSafeStartUrl and orchestrator reject CLI flags, dangerous schemes, and private IPs", async () => {
    await expect(validateSafeStartUrl("--proxy-server=evil")).rejects.toThrow();
    await expect(validateSafeStartUrl("-headless")).rejects.toThrow();
    await expect(validateSafeStartUrl("javascript:alert(1)")).rejects.toThrow();
    await expect(validateSafeStartUrl("file:///C:/Windows/win.ini")).rejects.toThrow();
    await expect(validateSafeStartUrl("chrome://settings")).rejects.toThrow();
    await expect(validateSafeStartUrl("http://127.0.0.1:8080/admin")).rejects.toThrow();

    const allowed = await validateSafeStartUrl("https://example.com/path?q=1", {
      dnsLookup: async () => ["93.184.216.34"],
    });
    expect(allowed).toBe("https://example.com/path?q=1");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-starturl-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "starturl.sqlite"));
    cleanups.push(() => store.close());
    const profile = createNyxiumProfilePreset({
      id: "start_url_guard_01",
      name: "Start URL Guard",
      os: "windows",
    });
    store.upsertProfile(profile, "create");

    const spawnedArgs: string[][] = [];
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(dir, "profiles"),
      dnsLookup: async () => ["93.184.216.34"],
      spawnBrowser: async (_exe, args) => {
        spawnedArgs.push([...args]);
        return { pid: 7777, stop: async () => undefined };
      },
    });
    cleanups.push(() => orch.stopAll());

    await expect(orch.launchProfile(profile.id, "--proxy-server=http://evil.example:8080")).rejects.toThrow();
    await expect(orch.launchProfile(profile.id, "javascript:alert(1)")).rejects.toThrow();
    await expect(orch.launchProfile(profile.id, "http://127.0.0.1:43180")).rejects.toThrow();
    expect(spawnedArgs.length).toBe(0);

    await orch.launchProfile(profile.id, "https://example.com/welcome");
    expect(spawnedArgs[0]).toContain("https://example.com/welcome");
  });

  test("DNS CNAME decompression rejects pointer loops/forward jumps and proxy_relay blocks CNAME-cloaked trackers in Direct+DoH mode only", async () => {
    const validPkt = buildMockCnameAndAResponse(
      "metrics.shop.com",
      "tracker.doubleclick.net",
      [93, 184, 216, 34]
    );
    expect(parseDnsWireResponse(validPkt)).toEqual({
      ips: ["93.184.216.34"],
      cnames: ["tracker.doubleclick.net"],
    });

    const selfLoopPkt = buildLoopingCnamePacket("loop.shop.com", false);
    const forwardPkt = buildLoopingCnamePacket("fwd.shop.com", true);
    expect(parseDnsWireResponse(selfLoopPkt)).toEqual({ ips: [], cnames: [] });
    expect(parseDnsWireResponse(forwardPkt)).toEqual({ ips: [], cnames: [] });

    const badOffset = decodeDnsName(selfLoopPkt, 12 + buildDnsWireQuery("loop.shop.com", 1).subarray(12).length + 12);
    expect(badOffset).toBeNull();

    expect(
      parseDnsJsonResponse({
        Answer: [
          { type: 5, data: "Tracker.DoubleClick.NET." },
          { type: 1, data: "93.184.216.34" },
        ],
      })
    ).toEqual({
      ips: ["93.184.216.34"],
      cnames: ["tracker.doubleclick.net"],
    });

    const detailed = await resolveHostViaDohDetailed("metrics.shop.com", "https://1.1.1.1/dns-query", {
      fetchImpl: (async () =>
        new Response(validPkt, {
          status: 200,
          headers: { "Content-Type": "application/dns-message" },
        })) as unknown as typeof fetch,
    });
    expect(detailed.cnames).toEqual(["tracker.doubleclick.net"]);
    expect(detailed.ips).toEqual(["93.184.216.34"]);

    // Live proxy_relay in Direct+DoH mode blocks CNAME cloaking with 403 X-Nyxium-Blocked: cname-cloaking
    const adBlock = new AdBlockFilterState({ enabled: true, level: "standard" });
    const ispBypass = new IspBypassState({
      dohMode: "cloudflare",
      tlsFragmentEnabled: false,
      fetchImpl: (async () =>
        new Response(validPkt, {
          status: 200,
          headers: { "Content-Type": "application/dns-message" },
        })) as unknown as typeof fetch,
    });
    const directRelay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: false,
      adBlock,
      ispBypass,
    });
    cleanups.push(() => directRelay.stop());

    const cnameBlockedResp = await new Promise<string>((resolve) => {
      const c = net.connect(directRelay.port, "127.0.0.1", () => {
        c.write("CONNECT metrics.shop.com:443 HTTP/1.1\r\nHost: metrics.shop.com:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
    });
    expect(cnameBlockedResp.startsWith("HTTP/1.1 403 Forbidden")).toBe(true);
    expect(cnameBlockedResp).toContain("X-Nyxium-Blocked: cname-cloaking");
    expect(directRelay.getStats().cnameBlockedCount).toBe(1);

    // Plain HTTP request strips tracking params and records strippedUrlsCount
    let observedTargetPath = "";
    const targetHttp = net.createServer((sock) => {
      let buf = "";
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (buf.includes("\r\n\r\n")) {
          const line = buf.split("\r\n")[0] ?? "";
          observedTargetPath = line.split(" ")[1] ?? "";
          sock.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK");
        }
      });
    });
    await new Promise<void>((res) => targetHttp.listen(0, "127.0.0.1", () => res()));
    const httpPort = (targetHttp.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => targetHttp.close(() => res())));

    const stripRelay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      stripTrackingParams: true,
    });
    cleanups.push(() => stripRelay.stop());

    const plainResp = await new Promise<string>((resolve) => {
      const c = net.connect(stripRelay.port, "127.0.0.1", () => {
        c.write(
          `GET http://127.0.0.1:${httpPort}/item?fbclid=xyz&utm_medium=social&sku=99 HTTP/1.1\r\nHost: 127.0.0.1:${httpPort}\r\n\r\n`
        );
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
    });
    expect(plainResp).toContain("HTTP/1.1 200 OK");
    expect(observedTargetPath).toBe("/item?sku=99");
    expect(stripRelay.getStats().strippedUrlsCount).toBe(1);

    // Upstream proxy mode must NEVER invoke local DoH even when ispBypass has DoH configured
    let dohCalledWhenProxied = false;
    const mockUpstream = net.createServer((sock) => {
      let buf = "";
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (buf.includes("\r\n\r\n")) {
          sock.end("HTTP/1.1 200 Connection Established\r\n\r\n");
        }
      });
    });
    await new Promise<void>((res) => mockUpstream.listen(0, "127.0.0.1", () => res()));
    const upPort = (mockUpstream.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => mockUpstream.close(() => res())));

    const proxiedRelay = await startProxyRelay({
      upstream: { protocol: "http", host: "127.0.0.1", port: upPort },
      allowPrivateTargetForTesting: true,
      adBlock: new AdBlockFilterState({ enabled: true, level: "standard" }),
      ispBypass: new IspBypassState({
        dohMode: "cloudflare",
        tlsFragmentEnabled: false,
        fetchImpl: (async () => {
          dohCalledWhenProxied = true;
          return new Response(validPkt, { status: 200 });
        }) as unknown as typeof fetch,
      }),
    });
    cleanups.push(() => proxiedRelay.stop());

    await new Promise<void>((resolve) => {
      const c = net.connect(proxiedRelay.port, "127.0.0.1", () => {
        c.write("CONNECT metrics.shop.com:443 HTTP/1.1\r\nHost: metrics.shop.com:443\r\n\r\n");
      });
      c.on("data", () => {
        c.destroy();
        resolve();
      });
      c.on("close", () => resolve());
    });
    expect(dohCalledWhenProxied).toBe(false);
  });

  test("parseProfilePayload applies privacy policy defaults and validates notes/bookmarks", () => {
    const base = createNyxiumProfilePreset({
      id: "legacy_v1_prof",
      name: "Legacy V1",
      os: "windows",
    });
    const legacyRaw = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    const legacyPolicy = legacyRaw.policy as Record<string, unknown>;
    delete legacyPolicy.stripTrackingParams;
    delete legacyPolicy.cnameUncloakEnabled;
    delete legacyPolicy.blockCookieBanners;
    delete legacyPolicy.httpsOnlyMode;

    const parsed = parseProfilePayload(legacyRaw);
    expect(parsed.policy.stripTrackingParams).toBe(true);
    expect(parsed.policy.cnameUncloakEnabled).toBe(true);
    expect(parsed.policy.blockCookieBanners).toBe(true);
    expect(parsed.policy.httpsOnlyMode).toBe(false);

    const withMeta = parseProfilePayload({
      ...legacyRaw,
      notes: "Account warmup notes",
      bookmarks: [{ title: "Dashboard", url: "https://example.com/app" }],
    });
    expect(withMeta.notes).toBe("Account warmup notes");
    expect(withMeta.bookmarks).toEqual([{ title: "Dashboard", url: "https://example.com/app" }]);

    expect(() =>
      parseProfilePayload({
        ...legacyRaw,
        notes: "x".repeat(2001),
      })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...legacyRaw,
        bookmarks: [{ title: "Bad", url: "javascript:alert(1)" }],
      })
    ).toThrow();
  });

  test("ProfileStore migrates v1 SQLite databases to PRAGMA user_version = 3 cleanly", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-migrate-v2-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const dbPath = path.join(dir, "legacy_v1.sqlite");

    const v1Profile = createNyxiumProfilePreset({
      id: "migrated_v1_01",
      name: "V1 Profile",
      os: "windows",
    });
    const rawDb = new Database(dbPath);
    rawDb.exec(`
      CREATE TABLE profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        json_payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE profile_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        profile_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    rawDb
      .query(
        "INSERT INTO profiles (id, name, engine_version, json_payload, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)"
      )
      .run(
        v1Profile.id,
        v1Profile.name,
        v1Profile.engineVersion,
        JSON.stringify(v1Profile),
        v1Profile.updatedAt
      );
    rawDb.close();

    const store = new ProfileStore(dbPath);
    cleanups.push(() => store.close());

    expect(store.userVersion()).toBe(5);
    const loaded = store.getProfile("migrated_v1_01");
    expect(loaded?.id).toBe("migrated_v1_01");
    expect(loaded?.policy.stripTrackingParams).toBe(true);

    const tables = store
      .dbHandle()
      .query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC")
      .all() as Array<{ name: string }>;
    const tableNames = tables.map((t) => t.name);
    for (const expectedTable of [
      "profiles",
      "profile_events",
      "proxy_pool",
      "profile_templates",
      "profile_cookies",
      "profile_userscripts",
      "zapper_rules",
    ]) {
      expect(tableNames).toContain(expectedTable);
    }
  });
});
