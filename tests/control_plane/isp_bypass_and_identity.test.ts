import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import {
  generateSafeProfileId,
  isSafeProfileId,
  normalizeProfileIdKey,
  validateCustomNo,
} from "../../control_plane/src/config/profile_id";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import {
  DIRECT_RELAY_TRUSTED_BYPASS_PATTERNS,
  IspBypassState,
  buildDnsWireQuery,
  parseDnsWireResponseWithTtl,
  parseDnsWireResponseIps,
  resolveHostViaDoh,
  shouldBypassTlsFragment,
  splitTlsClientHello,
} from "../../control_plane/src/network/isp_bypass";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import { buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import { startNyxiumUiServer } from "../../control_plane/src/ui/server";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

function buildMockDnsAResponse(queryPacket: Buffer, ipOctets: [number, number, number, number]): Buffer {
  const question = queryPacket.subarray(12);
  const header = Buffer.from([
    0x00, 0x00, // ID
    0x81, 0x80, // Standard response, no error
    0x00, 0x01, // QDCOUNT = 1
    0x00, 0x01, // ANCOUNT = 1
    0x00, 0x00,
    0x00, 0x00,
  ]);
  const answer = Buffer.from([
    0xc0, 0x0c, // Pointer to offset 12 (QNAME)
    0x00, 0x01, // TYPE A
    0x00, 0x01, // CLASS IN
    0x00, 0x00, 0x00, 0x3c, // TTL 60s
    0x00, 0x04, // RDLENGTH 4
    ipOctets[0],
    ipOctets[1],
    ipOctets[2],
    ipOctets[3],
  ]);
  return Buffer.concat([header, question, answer]);
}

function buildSampleTlsClientHello(sniHost: string): Buffer {
  const hostBuf = Buffer.from(sniHost, "utf8");
  const bodyPrefix = Buffer.from([
    0x03, 0x03, // TLS 1.2 legacy record version
    ...new Array<number>(32).fill(0xab), // 32-byte random
    0x00, // session id len
    0x00, 0x02, 0x13, 0x01, // cipher suites
    0x01, 0x00, // compression
  ]);
  const payload = Buffer.concat([bodyPrefix, Buffer.from([0x00, hostBuf.length + 5]), hostBuf]);
  const hsLen = payload.length;
  const hsHeader = Buffer.from([0x01, 0x00, (hsLen >> 8) & 0xff, hsLen & 0xff]);
  const recordLen = hsHeader.length + payload.length;
  const recHeader = Buffer.from([0x16, 0x03, 0x01, (recordLen >> 8) & 0xff, recordLen & 0xff]);
  return Buffer.concat([recHeader, hsHeader, payload]);
}

describe("Nyxium Task 10: Profile ID Optimization, New Identity & Live ISP Bypass", () => {
  test("generateSafeProfileId creates NTFS/URL-safe lowercase IDs and retries collisions", () => {
    const generated = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      const id = generateSafeProfileId((cand) => generated.has(cand));
      expect(id).toMatch(/^[a-z][0-9a-z]{9}$/);
      expect(isSafeProfileId(id)).toBe(true);
      generated.add(id);
    }
    expect(generated.size).toBe(60);

    let checks = 0;
    const retried = generateSafeProfileId(() => {
      checks += 1;
      return checks < 3;
    });
    expect(checks).toBe(3);
    expect(isSafeProfileId(retried)).toBe(true);
    expect(normalizeProfileIdKey("Prof_Alpha_01")).toBe("prof_alpha_01");
    expect(validateCustomNo(" 42 ")).toBe("42");
    expect(validateCustomNo("")).toBeUndefined();
    expect(() => validateCustomNo("abc")).toThrow();
  });

  test("ProfileStore blocks Windows case-insensitive ID collisions and tracks customNo & seeds", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-id-store-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const store = new ProfileStore(path.join(tmpDir, "ids.sqlite"));
    cleanups.push(() => store.close());

    const p1 = createNyxiumProfilePreset({
      id: "ProfAlpha",
      customNo: "1",
      group: "Work",
      name: "Alpha",
      os: "windows",
      fingerprintSeed: 100200300,
    });
    store.upsertProfile(p1, "create");

    expect(store.hasProfileCaseInsensitive("profalpha")).toBe(true);
    expect(store.nextCustomNo()).toBe("2");
    expect(store.getAllFingerprintSeeds().has(100200300)).toBe(true);

    const collide = createNyxiumProfilePreset({
      id: "profalpha",
      name: "Alpha Collision",
      os: "windows",
    });
    expect(() => store.upsertProfile(collide, "create")).toThrow();
  });

  test("RFC 8484 DoH resolver parses wire packets and proxy_relay still blocks private/SSRF DoH answers", async () => {
    const queryPkt = buildDnsWireQuery("example.org", 1);
    const respPkt = buildMockDnsAResponse(queryPkt, [93, 184, 216, 34]);
    expect(parseDnsWireResponseIps(respPkt)).toEqual(["93.184.216.34"]);

    const dohIps = await resolveHostViaDoh("example.org", "https://1.1.1.1/dns-query", {
      fetchImpl: (async () =>
        new Response(respPkt, {
          status: 200,
          headers: { "Content-Type": "application/dns-message" },
        })) as unknown as typeof fetch,
    });
    expect(dohIps).toEqual(["93.184.216.34"]);

    const maliciousRespPkt = buildMockDnsAResponse(buildDnsWireQuery("evil-rebind.example", 1), [127, 0, 0, 1]);
    const bypass = new IspBypassState({
      dohMode: "cloudflare",
      tlsFragmentEnabled: false,
      fetchImpl: (async () =>
        new Response(maliciousRespPkt, {
          status: 200,
          headers: { "Content-Type": "application/dns-message" },
        })) as unknown as typeof fetch,
    });
    const relay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: false,
      ispBypass: bypass,
    });
    cleanups.push(() => relay.stop());

    const ssrfBlockedResp = await new Promise<string>((resolve) => {
      const c = net.connect(relay.port, "127.0.0.1", () => {
        c.write("CONNECT evil-rebind.example:443 HTTP/1.1\r\nHost: evil-rebind.example:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => resolve(acc));
    });
    expect(ssrfBlockedResp.startsWith("HTTP/1.1 403 Forbidden")).toBe(true);
    expect(relay.getStats().ispBypass?.dohQueries).toBe(1);
  });

  test("splitTlsClientHello fragments TLS ClientHello losslessly and relay preserves exact bytes", async () => {
    const plainHttp = Buffer.from("GET / HTTP/1.1\r\nHost: example.com\r\n\r\n", "utf8");
    expect(splitTlsClientHello(plainHttp, 2).length).toBe(1);

    const clientHello = buildSampleTlsClientHello("blocked-site.example");
    const fragments = splitTlsClientHello(clientHello, 2);
    expect(fragments.length).toBe(3);
    expect(fragments[0]?.length).toBe(2);
    expect(Buffer.concat(fragments).equals(clientHello)).toBe(true);

    const receivedChunks: Buffer[] = [];
    let echoDone!: () => void;
    const targetReceived = new Promise<void>((resolve) => {
      echoDone = resolve;
    });
    const targetServer = net.createServer((sock) => {
      sock.on("data", (chunk) => {
        receivedChunks.push(Buffer.from(chunk));
        const totalLen = receivedChunks.reduce((acc, b) => acc + b.length, 0);
        if (totalLen >= clientHello.length) {
          sock.write(Buffer.from("SERVER-ACK"));
          echoDone();
        }
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, "127.0.0.1", () => resolve()));
    const targetPort = (targetServer.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));

    const bypass = new IspBypassState({
      dohMode: "off",
      tlsFragmentEnabled: true,
      tlsFragmentSize: 2,
    });
    const relay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      ispBypass: bypass,
    });
    cleanups.push(() => relay.stop());

    const serverAck = await new Promise<string>((resolve, reject) => {
      const c = net.connect(relay.port, "127.0.0.1", () => {
        c.write(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`);
      });
      let handshakeDone = false;
      let acc = "";
      c.on("data", (d) => {
        const text = d.toString("utf8");
        acc += text;
        if (!handshakeDone && acc.includes("\r\n\r\n")) {
          handshakeDone = true;
          c.write(clientHello);
          return;
        }
        if (handshakeDone && acc.includes("SERVER-ACK")) {
          c.end();
          resolve(acc);
        }
      });
      c.on("error", reject);
    });

    await targetReceived;
    expect(serverAck).toContain("SERVER-ACK");
    expect(Buffer.concat(receivedChunks).equals(clientHello)).toBe(true);
    expect(relay.getStats().ispBypass?.fragmentedHandshakes).toBe(1);
  });

  test("launcher emits DoH CLI flags only when dohMode is enabled", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-launch-doh-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const offPreset = createNyxiumProfilePreset({
      id: "doh_off_prof",
      name: "DoH Off",
      os: "windows",
      dohMode: "off",
    });
    const offSpec = buildNyxiumLaunchSpec(offPreset, {
      userDataRoot: tmpDir,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
    });
    expect(offSpec.args.some((a) => a.startsWith("--dns-over-https"))).toBe(false);

    const cfPreset = createNyxiumProfilePreset({
      id: "doh_cf_prof",
      name: "DoH CF",
      os: "windows",
      dohMode: "cloudflare",
    });
    const cfSpec = buildNyxiumLaunchSpec(cfPreset, {
      userDataRoot: tmpDir,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
    });
    expect(cfSpec.args).toContain("--dns-over-https-mode=secure");
    expect(cfSpec.args).toContain("--dns-over-https-templates=https://1.1.1.1/dns-query");
  });

  test("Control Center & Orchestrator handle /health, generate-id, hot isp-bypass toggle, and newIdentity userData wipe + reopen", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-identity-ui-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const spawned: Array<{ args: readonly string[]; stopped: boolean }> = [];
    const ui = await startNyxiumUiServer({
      port: 0,
      dbPath: path.join(tmpDir, "ui.sqlite"),
      userDataRoot: path.join(tmpDir, "profiles"),
      allowPrivateProxyForTesting: true,
      spawnBrowser: async (_exe, args) => {
        const rec = { args: [...args], stopped: false };
        spawned.push(rec);
        return {
          pid: 9200 + spawned.length,
          stop: async () => {
            rec.stopped = true;
          },
        };
      },
    });
    cleanups.push(() => ui.stop());

    // 1. /health works unauthenticated for desktop app probing
    const healthRes = await fetch(`${ui.url}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; runningCount: number };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.runningCount).toBe(0);

    const authHeaders = {
      "X-Nyxium-Token": ui.sessionToken,
      Origin: ui.url,
      "Content-Type": "application/json",
    };

    // 2. Generate-id & create profile with omitted ID (server auto-assigns id + #1 + uint32 seed)
    const genRes = await fetch(`${ui.url}/api/profiles/generate-id`, { headers: authHeaders });
    expect(genRes.status).toBe(200);
    const genJson = (await genRes.json()) as { id: string; suggestedCustomNo: string };
    expect(isSafeProfileId(genJson.id)).toBe(true);
    expect(genJson.suggestedCustomNo).toBe("1");

    const createRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Auto ID Identity Profile",
        group: "Vietnam",
        os: "windows",
        countryCode: "VN",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      id: string;
      customNo: string;
      group: string;
      fingerprintSeed: number;
    };
    expect(isSafeProfileId(created.id)).toBe(true);
    expect(created.customNo).toBe("1");
    expect(created.group).toBe("Vietnam");
    expect(created.fingerprintSeed).toBeGreaterThan(0);

    // Uppercase duplicate of created.id must return 409 CONFLICT
    const dupRes = await fetch(`${ui.url}/api/profiles`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        id: created.id.toUpperCase(),
        name: "Dup Case",
        os: "windows",
      }),
    });
    expect(dupRes.status).toBe(409);

    // 3. Launch profile and plant cookie marker inside userDataDir
    const launchRes = await fetch(`${ui.url}/api/profiles/${created.id}/launch`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(launchRes.status).toBe(200);
    const snap = (await launchRes.json()) as { userDataDir: string; pid: number };
    fs.mkdirSync(snap.userDataDir, { recursive: true });
    const markerFile = path.join(snap.userDataDir, "OldCookieMarker.dat");
    fs.writeFileSync(markerFile, "stale-session-data", "utf8");

    // 4. Hot-toggle ISP Bypass without restarting browser
    const ispRes = await fetch(`${ui.url}/api/profiles/${created.id}/isp-bypass`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        dohMode: "quad9",
        tlsFragmentEnabled: true,
        tlsFragmentSize: 4,
      }),
    });
    expect(ispRes.status).toBe(200);
    const ispJson = (await ispRes.json()) as {
      hotApplied: boolean;
      ispBypass: { dohMode: string; tlsFragmentEnabled: boolean; tlsFragmentSize: number };
    };
    expect(ispJson.hotApplied).toBe(false);
    expect(ispJson.ispBypass.dohMode).toBe("quad9");
    expect(ispJson.ispBypass.tlsFragmentEnabled).toBe(true);
    expect(ispJson.ispBypass.tlsFragmentSize).toBe(4);

    // 5. New Identity: stops running instance, wipes userDataDir FIRST, rotates fingerprintSeed, and reopens!
    const idRes = await fetch(`${ui.url}/api/profiles/${created.id}/new-identity`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(idRes.status).toBe(200);
    const idJson = (await idRes.json()) as {
      wipedUserDataDir: boolean;
      reopened: boolean;
      profile: {
        id: string;
        customNo: string;
        group: string;
        fingerprintSeed: number;
        policy: { dohMode: string; tlsFragmentEnabled: boolean };
      };
    };
    expect(idJson.wipedUserDataDir).toBe(true);
    expect(idJson.reopened).toBe(true);
    expect(fs.existsSync(markerFile)).toBe(false);
    expect(spawned.length).toBe(2);
    expect(spawned[0]?.stopped).toBe(true);
    expect(idJson.profile.id).toBe(created.id);
    expect(idJson.profile.customNo).toBe("1");
    expect(idJson.profile.group).toBe("Vietnam");
    expect(idJson.profile.fingerprintSeed).not.toBe(created.fingerprintSeed);
    expect(idJson.profile.policy.dohMode).toBe("quad9");
    expect(idJson.profile.policy.tlsFragmentEnabled).toBe(true);
  });

  test("TLS fragmentation and direct relay bypass trusted anti-bot origins while proxied profiles keep strict isolation", async () => {
    expect(shouldBypassTlsFragment("www.google.com")).toBe(true);
    expect(shouldBypassTlsFragment("accounts.google.com")).toBe(true);
    expect(shouldBypassTlsFragment("challenges.cloudflare.com")).toBe(true);
    expect(shouldBypassTlsFragment("blocked-site.example")).toBe(false);
    expect(DIRECT_RELAY_TRUSTED_BYPASS_PATTERNS).toContain("*.google.com");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-bypass-spec-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const directProfile = createNyxiumProfilePreset({
      id: "direct_bypass_01",
      name: "Direct Bypass",
      os: "windows",
      tlsFragmentEnabled: true,
    });
    const directSpec = buildNyxiumLaunchSpec(directProfile, {
      userDataRoot: tmpDir,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
      proxyRelayUrl: "http://127.0.0.1:44444",
    });
    const directBypassArg = directSpec.args.find((a) => a.startsWith("--proxy-bypass-list=")) ?? "";
    expect(directBypassArg).toContain("127.0.0.1;localhost;[::1]");
    expect(directBypassArg).toContain("*.google.com");
    expect(directBypassArg).toContain("*.cloudflare.com");

    const proxiedProfile = createNyxiumProfilePreset({
      id: "proxied_bypass_01",
      name: "Proxied Strict",
      os: "windows",
      proxy: { protocol: "http", host: "93.184.216.34", port: 8080 },
    });
    const proxiedSpec = buildNyxiumLaunchSpec(proxiedProfile, {
      userDataRoot: tmpDir,
      ipcPort: 41234,
      ipcToken: "nyx-ipc-bearer-token-32-bytes-ok",
      proxyRelayUrl: "http://127.0.0.1:44445",
    });
    expect(proxiedSpec.args).toContain("--proxy-bypass-list=127.0.0.1;localhost;[::1]");

    // DoH wire parser extracts min RR TTL and IspBypassState deduplicates concurrent in-flight queries
    let fetchCalls = 0;
    const queryBuf = buildDnsWireQuery("dedup.example", 1);
    const respBuf = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x81, 0x80, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00]),
      queryBuf.subarray(12),
      Buffer.from([0xc0, 0x0c, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x78, 0x00, 0x04, 93, 184, 216, 34]),
    ]);
    const parsed = parseDnsWireResponseWithTtl(respBuf);
    expect(parsed.minTtlSeconds).toBe(120);

    const state = new IspBypassState({
      dohMode: "cloudflare",
      tlsFragmentEnabled: false,
      fetchImpl: (async () => {
        fetchCalls += 1;
        await Bun.sleep(20);
        return new Response(respBuf, {
          status: 200,
          headers: { "content-type": "application/dns-message" },
        });
      }) as typeof fetch,
    });
    const [r1, r2, r3] = await Promise.all([
      state.resolveHostDetailed("dedup.example"),
      state.resolveHostDetailed("dedup.example"),
      state.resolveHostDetailed("dedup.example"),
    ]);
    expect(fetchCalls).toBe(1);
    expect(r1.ips).toEqual(["93.184.216.34"]);
    expect(r2.ips).toEqual(["93.184.216.34"]);
    expect(r3.ips).toEqual(["93.184.216.34"]);

    // ProfileStore.nextCustomNo ignores malformed non-digit customNo prefixes (e.g. "99abc")
    const malformedDbPath = path.join(tmpDir, "malformed_custom_no.sqlite");
    const malformedStore = new ProfileStore(malformedDbPath);
    cleanups.push(() => malformedStore.close());
    const validP = createNyxiumProfilePreset({
      id: "valid_no_01",
      name: "Valid No",
      os: "windows",
      customNo: "7",
    });
    malformedStore.upsertProfile(validP, "create");
    const { Database } = await import("bun:sqlite");
    const rawDb = new Database(malformedDbPath);
    rawDb
      .query(
        "INSERT INTO profiles (id, name, engine_version, json_payload, updated_at, version) VALUES (?1, ?2, ?3, ?4, ?5, 1)"
      )
      .run(
        "bad_no_01",
        "Bad No",
        validP.engineVersion,
        JSON.stringify({ ...validP, id: "bad_no_01", customNo: "99abc" }),
        new Date().toISOString()
      );
    rawDb.close();
    expect(malformedStore.nextCustomNo()).toBe("8");
  });
});

// Explicit static import reference check for NyxiumProcessOrchestrator typing
export type _EnsureOrchestratorType = NyxiumProcessOrchestrator;
