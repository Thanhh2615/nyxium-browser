import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import {
  TwoStageGeoIpResolver,
  createProxyRoutedGeoIpFetch,
} from "../../control_plane/src/network/geoip_locale";
import { ProxyPoolStore } from "../../control_plane/src/network/proxy_pool";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Task 2: Proxy Pool, Duplicate IP Conflict Guard & Proxy-Routed GeoIP Coherence", () => {
  test("ProxyPoolStore bulkImport deduplicates (protocol, host, port), caps batch lines, and masks passwords", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-pool-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "pool.sqlite"));
    cleanups.push(() => store.close());

    const pool = new ProxyPoolStore(store);
    const res = pool.bulkImport([
      "# comment line",
      "",
      "socks5://alice:s3cr3tPass@93.184.216.55:1080",
      "socks5://alice:dupIgnored@93.184.216.55:1080",
      "93.184.216.11:8080:bob:topSecret99",
      "93.184.216.12:3128",
      "http://127.0.0.1:8888",
      "invalid-line",
    ]);

    expect(res.imported.length).toBe(3);
    expect(res.skipped).toBe(1);
    expect(res.errors.length).toBe(2);

    const listed = pool.list({ limit: 50, offset: 0 });
    expect(listed.total).toBe(3);
    expect(listed.items.length).toBe(3);
    const serialized = JSON.stringify(listed);
    expect(serialized).not.toContain("s3cr3tPass");
    expect(serialized).not.toContain("topSecret99");

    const socksEntry = listed.items.find((e) => e.port === 1080);
    expect(socksEntry?.hasPassword).toBe(true);
    expect(socksEntry?.redactedUrl).toBe("socks5://***:***@93.184.216.55:1080");

    // Batch cap enforcement (> 2000 lines rejected)
    const oversized = Array.from({ length: 2005 }, (_, i) => `93.184.216.${(i % 200) + 1}:${10000 + i}`);
    expect(() => pool.bulkImport(oversized)).toThrow();
  });

  test("ProxyPoolStore.findDuplicateProfileAssignments flags profiles sharing the same host:port", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-dup-proxy-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "dup.sqlite"), {
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => store.close());

    store.upsertProfile(
      createNyxiumProfilePreset({
        id: "dup_p1",
        name: "Profile One",
        os: "windows",
        proxy: { protocol: "socks5", host: "93.184.216.55", port: 1080 },
      }),
      "create"
    );
    store.upsertProfile(
      createNyxiumProfilePreset({
        id: "dup_p2",
        name: "Profile Two",
        os: "windows",
        proxy: { protocol: "http", host: "93.184.216.55", port: 1080 },
      }),
      "create"
    );
    store.upsertProfile(
      createNyxiumProfilePreset({
        id: "dup_p3",
        name: "Profile Three",
        os: "windows",
        proxy: { protocol: "http", host: "93.184.216.56", port: 8080 },
      }),
      "create"
    );

    const pool = new ProxyPoolStore(store, { allowPrivateProxyForTesting: true });
    const conflicts = pool.findDuplicateProfileAssignments();
    expect(conflicts.length).toBe(1);
    expect(conflicts[0]?.hostPort).toBe("93.184.216.55:1080");
    expect(conflicts[0]?.profileIds).toEqual(["dup_p1", "dup_p2"]);
    expect(conflicts[0]?.profileNames).toEqual(["Profile One", "Profile Two"]);
  });

  test("TwoStageGeoIpResolver rejects RFC1918/loopback exit IPs and createProxyRoutedGeoIpFetch tunnels via relay", async () => {
    for (const privateIp of ["127.0.0.1", "10.0.0.5", "192.168.1.10", "169.254.169.254"]) {
      const resolver = new TwoStageGeoIpResolver(
        async (url) => {
          if (url.includes("ipify") || url.includes("icanhazip")) return privateIp;
          return JSON.stringify({ countryCode: "US", timezone: "America/New_York" });
        },
        { isProxied: true }
      );
      const outcome = await resolver.pollOnce();
      expect(outcome.status).toBe("probe_failed");
    }

    // Tunnel plain HTTP through startProxyRelay -> mock HTTP upstream proxy -> target server
    const targetServer = net.createServer((sock) => {
      let buf = "";
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (buf.includes("\r\n\r\n")) {
          sock.end("HTTP/1.1 200 OK\r\nContent-Length: 14\r\nConnection: close\r\n\r\n93.184.216.120");
        }
      });
    });
    await new Promise<void>((res) => targetServer.listen(0, "127.0.0.1", () => res()));
    const targetPort = (targetServer.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => targetServer.close(() => res())));

    const upstreamHttpProxy = net.createServer((client) => {
      let buf = "";
      const onProxyHead = (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const idx = buf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        client.off("data", onProxyHead);
        const firstLine = buf.slice(0, idx).split("\r\n")[0] ?? "";
        const authority = firstLine.split(" ")[1] ?? "";
        const [, portStr] = authority.split(":");
        const up = net.connect(Number(portStr), "127.0.0.1", () => {
          client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          const leftover = buf.slice(idx + 4);
          if (leftover.length > 0) up.write(leftover);
          client.pipe(up);
          up.pipe(client);
        });
        up.on("error", () => client.destroy());
      };
      client.on("data", onProxyHead);
    });
    await new Promise<void>((res) => upstreamHttpProxy.listen(0, "127.0.0.1", () => res()));
    const upPort = (upstreamHttpProxy.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => upstreamHttpProxy.close(() => res())));

    const relay = await startProxyRelay({
      upstream: { protocol: "http", host: "127.0.0.1", port: upPort },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => relay.stop());

    const proxiedFetch = createProxyRoutedGeoIpFetch(relay.localProxyUrl, {
      allowPrivateForTesting: true,
    });
    const body = await proxiedFetch(`http://127.0.0.1:${targetPort}/ip`);
    expect(body).toBe("93.184.216.120");
  });

  test("checkEntryViaRelay and alignProfileLocaleToGeoIp update pool metadata and profile locale/timezone coherently", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-align-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(dir, "align.sqlite"), {
      allowPrivateProxyForTesting: true,
    });
    cleanups.push(() => store.close());

    const mockUpstream = net.createServer((sock) => {
      sock.on("data", (d) => {
        if (d.toString("utf8").includes("\r\n\r\n")) {
          sock.end("HTTP/1.1 200 Connection Established\r\n\r\n");
        }
      });
    });
    await new Promise<void>((res) => mockUpstream.listen(0, "127.0.0.1", () => res()));
    const upPort = (mockUpstream.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => mockUpstream.close(() => res())));

    const pool = new ProxyPoolStore(store, { allowPrivateProxyForTesting: true });
    const imported = pool.bulkImport([`http://127.0.0.1:${upPort}`]);
    const entryId = imported.imported[0]?.id ?? "";
    expect(entryId.length).toBeGreaterThan(0);

    const mockGeoFetch = async (url: string): Promise<string | null> => {
      if (url.includes("ipify")) return "93.184.216.88";
      if (url.includes("geojs")) {
        return JSON.stringify({ countryCode: "JP", timezone: "Asia/Tokyo" });
      }
      return null;
    };

    const checkOut = await pool.checkEntryViaRelay(entryId, {
      allowPrivateTargetForTesting: true,
      geoIpFetchImpl: mockGeoFetch,
    });
    expect(checkOut.ok).toBe(true);
    expect(checkOut.reachable).toBe(true);
    expect(checkOut.exitIp).toBe("93.184.216.88");
    expect(checkOut.countryCode).toBe("JP");
    expect(checkOut.timezoneId).toBe("Asia/Tokyo");

    const updatedEntry = pool.get(entryId);
    expect(updatedEntry?.lastCountry).toBe("JP");
    expect(updatedEntry?.lastTimezone).toBe("Asia/Tokyo");
    expect(updatedEntry?.lastIp).toBe("93.184.216.88");

    const profile = createNyxiumProfilePreset({
      id: "align_us_to_jp",
      name: "Align GeoIP",
      os: "windows",
      countryCode: "US",
      proxy: { protocol: "http", host: "127.0.0.1", port: upPort },
    });
    store.upsertProfile(profile, "create");

    const aligned = await pool.alignProfileLocaleToGeoIp(profile.id, {
      allowPrivateTargetForTesting: true,
      geoIpFetchImpl: mockGeoFetch,
    });
    expect(aligned.profile.fingerprint.locale).toBe("ja-JP");
    expect(aligned.profile.fingerprint.timezoneId).toBe("Asia/Tokyo");
    expect(aligned.profile.fingerprint.os).toBe("windows");
    expect(store.getProfile(profile.id)?.fingerprint.locale).toBe("ja-JP");
  });

  test("UI Server exposes authenticated /api/proxy-pool* and /api/profiles/:id/align-geoip with pagination and redaction", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-pool-ui-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));

    const mockUpstream = net.createServer((sock) => {
      sock.on("data", (d) => {
        if (d.toString("utf8").includes("\r\n\r\n")) {
          sock.end("HTTP/1.1 200 Connection Established\r\n\r\n");
        }
      });
    });
    await new Promise<void>((res) => mockUpstream.listen(0, "127.0.0.1", () => res()));
    const upPort = (mockUpstream.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => mockUpstream.close(() => res())));

    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(dir, "pool-ui.sqlite"),
      userDataRoot: path.join(dir, "profiles"),
      allowPrivateProxyForTesting: true,
      geoIpFetchImpl: async (url) => {
        if (url.includes("ipify")) return "93.184.216.99";
        return JSON.stringify({ countryCode: "VN", timezone: "Asia/Ho_Chi_Minh" });
      },
    });
    cleanups.push(() => ui.stop());

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    expect((await fetch(`${ui.url}/api/proxy-pool`)).status).toBe(401);

    const impRes = await fetch(`${ui.url}/api/proxy-pool/import`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        lines: [
          `socks5://poolu:poolSecretPW@127.0.0.1:${upPort}`,
          `http://93.184.216.70:8080`,
        ],
      }),
    });
    expect(impRes.status).toBe(200);
    const impText = await impRes.text();
    expect(impText).not.toContain("poolSecretPW");
    const impJson = JSON.parse(impText) as { imported: Array<{ id: string }> };
    expect(impJson.imported.length).toBe(2);

    const listRes = await fetch(`${ui.url}/api/proxy-pool?limit=99&offset=-1`, { headers: authHeaders });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { limit: number; offset: number; items: Array<{ id: string }> };
    expect(listJson.limit).toBe(50);
    expect(listJson.offset).toBe(0);
    expect(listJson.items.length).toBe(2);

    const firstId = impJson.imported[0]?.id ?? "";
    const batchRes = await fetch(`${ui.url}/api/proxy-pool/check-batch`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ ids: [firstId] }),
    });
    expect(batchRes.status).toBe(200);
    const batchJson = (await batchRes.json()) as {
      results: Array<{ id: string; result: { ok: boolean; countryCode?: string } }>;
    };
    expect(batchJson.results[0]?.result.ok).toBe(true);
    expect(batchJson.results[0]?.result.countryCode).toBe("VN");

    // Create two profiles sharing 127.0.0.1:upPort and check /api/proxy-pool/duplicates + /align-geoip
    await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "ui_dup_a",
        name: "Dup A",
        os: "windows",
        countryCode: "US",
        proxy: { protocol: "http", host: "127.0.0.1", port: upPort },
      }),
    });
    await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: "ui_dup_b",
        name: "Dup B",
        os: "windows",
        countryCode: "US",
        proxy: { protocol: "socks5", host: "127.0.0.1", port: upPort },
      }),
    });

    const dupRes = await fetch(`${ui.url}/api/proxy-pool/duplicates`, { headers: authHeaders });
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as {
      conflicts: Array<{ hostPort: string; profileIds: string[] }>;
    };
    expect(dupJson.conflicts.length).toBe(1);
    expect(dupJson.conflicts[0]?.profileIds).toEqual(["ui_dup_a", "ui_dup_b"]);

    const alignRes = await fetch(`${ui.url}/api/profiles/ui_dup_a/align-geoip`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(alignRes.status).toBe(200);
    const alignJson = (await alignRes.json()) as {
      profile: { fingerprint: { locale: string; timezoneId: string } };
      geo: { countryCode: string };
    };
    expect(alignJson.geo.countryCode).toBe("VN");
    expect(alignJson.profile.fingerprint.locale).toBe("vi-VN");
    expect(alignJson.profile.fingerprint.timezoneId).toBe("Asia/Ho_Chi_Minh");

    const delRes = await fetch(`${ui.url}/api/proxy-pool/${firstId}`, {
      method: "DELETE",
      headers: authHeaders,
    });
    expect(delRes.status).toBe(200);
  });
});
