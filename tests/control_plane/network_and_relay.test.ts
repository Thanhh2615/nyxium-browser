import { afterEach, describe, expect, test } from "bun:test";
import net from "node:net";

import { isForbiddenIp, validateDestinationUrl } from "../../control_plane/src/network/ssrf_policy";
import { parseConnectAuthority, startProxyRelay, type ProxyRelayHandle } from "../../control_plane/src/network/proxy_relay";
import { TwoStageGeoIpResolver } from "../../control_plane/src/network/geoip_locale";
import { formatUpstreamProxyUrl, redactProxyUrl, triggerProxyRotation } from "../../control_plane/src/network/rotating_proxy";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Nyxium Task 6: SSRF Policy, SOCKS5 Relay, Two-Stage GeoIP", () => {
  test("blocks obfuscated IPv4/IPv6 SSRF and DNS rebinding", async () => {
    expect(isForbiddenIp("127.0.0.1")).toBe(true);
    expect(isForbiddenIp("::ffff:127.0.0.1")).toBe(true);
    expect(isForbiddenIp("0x7f000001")).toBe(true);
    expect(isForbiddenIp("2130706433")).toBe(true);
    expect(isForbiddenIp("0177.0.0.1")).toBe(true);
    expect(isForbiddenIp("169.254.169.254")).toBe(true);
    expect(isForbiddenIp("fe80::1")).toBe(true);
    expect(isForbiddenIp("0100::1")).toBe(true);
    expect(isForbiddenIp("3fff::1")).toBe(true);
    expect(isForbiddenIp("127.0.0.1.")).toBe(true);
    expect(isForbiddenIp("64:ff9b::127.0.0.1")).toBe(true);
    expect(isForbiddenIp("64:ff9b:1::10.0.0.1")).toBe(true);
    expect(isForbiddenIp("64:ff9b:2::127.0.0.1")).toBe(false);
    expect(isForbiddenIp("198.51.100.42")).toBe(true);
    expect(isForbiddenIp("93.184.216.34")).toBe(false);

    const failDot = await validateDestinationUrl("http://localhost.:8080/x");
    expect(failDot.allowed).toBe(false);
    expect((await validateDestinationUrl("http://127.\t0.0.1/x")).allowed).toBe(false);
    expect((await validateDestinationUrl("https://example.com/\r\nx")).allowed).toBe(false);
    expect((await validateDestinationUrl("http://127.0.0.1\\@public.test/")).allowed).toBe(false);

    const dnsErr = await validateDestinationUrl("https://unreachable.example/x", {
      dnsLookup: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    expect(dnsErr.allowed).toBe(false);
    expect(dnsErr.reason).toBe("ssrf_dns_lookup_failed");

    const reb = await validateDestinationUrl("https://rebind.example/secret", {
      dnsLookup: async () => ["10.0.0.5"],
    });
    expect(reb.allowed).toBe(false);
    expect(reb.reason).toBe("ssrf_forbidden_dns_ip");

    const ok = await validateDestinationUrl("https://public.example/ok", {
      dnsLookup: async () => ["93.184.216.34"],
    });
    expect(ok.allowed).toBe(true);
    expect(ok.resolvedIps).toEqual(["93.184.216.34"]);

    // Reject private upstream proxy SSRF unless explicitly opted in for test harness
    await expect(
      startProxyRelay({
        upstream: { protocol: "http", host: "127.0.0.1", port: 8888 },
      })
    ).rejects.toThrow();
  });

  test("SOCKS5 relay enforces [5,1,2] RFC1929 auth strictly and tunnels TCP data", async () => {
    // 1. Start local TCP echo server pretending to be remote target
    const targetSockets = new Set<net.Socket>();
    const targetServer = net.createServer((sock) => {
      targetSockets.add(sock);
      sock.on("close", () => targetSockets.delete(sock));
      sock.on("data", (chunk) => sock.write(chunk));
    });
    await new Promise<void>((res) => targetServer.listen(0, "127.0.0.1", () => res()));
    const targetPort = (targetServer.address() as net.AddressInfo).port;
    cleanups.push(async () => {
      for (const s of targetSockets) s.destroy();
      await new Promise<void>((res) => targetServer.close(() => res()));
    });

    // 2. Start mock SOCKS5 server verifying exact greeting [5,1,2] + RFC1929 creds
    let observedGreeting: number[] = [];
    let observedUser = "";
    let observedPass = "";
    let observedAtyp = 0;
    const socksSockets = new Set<net.Socket>();
    const socksServer = net.createServer((client) => {
      socksSockets.add(client);
      client.on("close", () => socksSockets.delete(client));
      let stage = 0;
      let upstream: net.Socket | undefined;
      client.on("data", (buf) => {
        if (stage === 0) {
          observedGreeting = Array.from(buf);
          // Require method 2 (username/password)
          if (buf.length < 3 || buf[0] !== 5 || buf[1] !== 1 || buf[2] !== 2) {
            client.end(Buffer.from([5, 0xff]));
            return;
          }
          stage = 1;
          client.write(Buffer.from([5, 2]));
        } else if (stage === 1) {
          const uLen = buf[1] ?? 0;
          observedUser = buf.subarray(2, 2 + uLen).toString("utf8");
          const pLen = buf[2 + uLen] ?? 0;
          observedPass = buf.subarray(3 + uLen, 3 + uLen + pLen).toString("utf8");
          if (observedUser !== "nyx-user" || observedPass !== "nyx-pass") {
            client.end(Buffer.from([1, 1]));
            return;
          }
          stage = 2;
          client.write(Buffer.from([1, 0]));
        } else if (stage === 2) {
          observedAtyp = buf[3] ?? 0;
          let host = "127.0.0.1";
          let port = targetPort;
          if (observedAtyp === 3) {
            const dLen = buf[4] ?? 0;
            host = buf.subarray(5, 5 + dLen).toString("utf8");
            port = buf.readUInt16BE(5 + dLen);
          } else if (observedAtyp === 1) {
            port = buf.readUInt16BE(8);
          }
          stage = 3;
          const sock = net.connect(port, host, () => {
            client.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
            sock.pipe(client);
          });
          upstream = sock;
          sock.on("error", () => client.destroy());
        } else if (upstream) {
          upstream.write(buf);
        }
      });
    });
    await new Promise<void>((res) => socksServer.listen(0, "127.0.0.1", () => res()));
    const socksPort = (socksServer.address() as net.AddressInfo).port;
    cleanups.push(async () => {
      for (const s of socksSockets) s.destroy();
      await new Promise<void>((res) => socksServer.close(() => res()));
    });

    const relay: ProxyRelayHandle = await startProxyRelay({
      upstream: {
        protocol: "socks5",
        host: "127.0.0.1",
        port: socksPort,
        username: "nyx-user",
        password: "nyx-pass",
      },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => relay.stop());

    // 3. Connect via HTTP CONNECT through Nyxium ProxyRelay to our echo target
    const echoed = await new Promise<string>((resolve, reject) => {
      const sock = net.connect(relay.port, "127.0.0.1", () => {
        sock.write(`CONNECT 127.0.0.1:${targetPort} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\n\r\n`);
      });
      let handshakeDone = false;
      let acc = "";
      sock.on("data", (chunk) => {
        acc += chunk.toString("utf8");
        if (!handshakeDone && acc.includes("\r\n\r\n")) {
          handshakeDone = true;
          sock.write("PING-NYXIUM-154");
          acc = "";
        } else if (handshakeDone && acc.includes("PING-NYXIUM-154")) {
          sock.destroy();
          resolve(acc);
        }
      });
      sock.on("error", reject);
    });

    expect(echoed).toBe("PING-NYXIUM-154");
    expect(observedGreeting).toEqual([5, 1, 2]);
    expect(observedUser).toBe("nyx-user");
    expect(observedPass).toBe("nyx-pass");

    // Bracketed IPv6 CONNECT authority parser & strict hardening checks
    expect(parseConnectAuthority("[2606:4700:4700::1111]:443")).toEqual({
      host: "2606:4700:4700::1111",
      port: 443,
    });
    expect(parseConnectAuthority("127.0.0.1@public.test:443")).toBeNull();
    expect(parseConnectAuthority("example.com:443\r")).toBeNull();
    expect(parseConnectAuthority("example.com\n:443")).toBeNull();
    expect(parseConnectAuthority("[]:443")).toBeNull();
    expect(parseConnectAuthority("example.com:443foo")).toBeNull();
    expect(parseConnectAuthority("[::1]:443foo")).toBeNull();

    // Reject HTTP upstream fake 200 status line (e.g. 407 ... 200)
    const fake200Server = net.createServer((sock) => {
      sock.once("data", () => {
        sock.end("HTTP/1.1 407 Proxy Auth Required 200\r\n\r\n");
      });
    });
    await new Promise<void>((res) => fake200Server.listen(0, "127.0.0.1", () => res()));
    const fake200Port = (fake200Server.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => fake200Server.close(() => res())));
    const fake200Relay = await startProxyRelay({
      upstream: { protocol: "http", host: "127.0.0.1", port: fake200Port },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => fake200Relay.stop());
    const fake200Resp = await new Promise<string>((res) => {
      const c = net.connect(fake200Relay.port, "127.0.0.1", () => {
        c.write("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => {
        acc += d.toString("utf8");
        if (acc.includes("\r\n\r\n")) {
          c.destroy();
          res(acc);
        }
      });
      c.on("close", () => res(acc));
    });
    expect(fake200Resp.startsWith("HTTP/1.1 502")).toBe(true);

    // Reject RFC 1929 reply with wrong version byte (buf[0] !== 0x01)
    const badVerSocks = net.createServer((sock) => {
      let step = 0;
      sock.on("data", () => {
        if (step === 0) {
          step = 1;
          sock.write(Buffer.from([5, 2]));
        } else {
          sock.end(Buffer.from([0x02, 0x00]));
        }
      });
    });
    await new Promise<void>((res) => badVerSocks.listen(0, "127.0.0.1", () => res()));
    const badVerPort = (badVerSocks.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => badVerSocks.close(() => res())));
    const badVerRelay = await startProxyRelay({
      upstream: { protocol: "socks5", host: "127.0.0.1", port: badVerPort, username: "u", password: "p" },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => badVerRelay.stop());
    const badVerResp = await new Promise<string>((res) => {
      const c = net.connect(badVerRelay.port, "127.0.0.1", () => {
        c.write("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => {
        acc += d.toString("utf8");
        if (acc.includes("\r\n\r\n")) {
          c.destroy();
          res(acc);
        }
      });
      c.on("close", () => res(acc));
    });
    expect(badVerResp.startsWith("HTTP/1.1 502")).toBe(true);

    // Pinned DNS lookup + localAuth Proxy-Authorization Basic enforcement + mid-handshake client abort
    let pinnedUpstreamClosed = false;
    const pinnedEcho = net.createServer((sock) => {
      sock.once("data", () => {
        // Hold open until client aborts mid-handshake or closes
      });
      sock.on("close", () => {
        pinnedUpstreamClosed = true;
      });
    });
    await new Promise<void>((res) => pinnedEcho.listen(0, "127.0.0.1", () => res()));
    const pinnedPort = (pinnedEcho.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => pinnedEcho.close(() => res())));

    const authRelay = await startProxyRelay({
      upstream: { protocol: "http", host: "pinned-upstream.invalid", port: pinnedPort },
      allowPrivateTargetForTesting: true,
      dnsLookup: async () => ["127.0.0.1"],
      localAuth: { username: "local-u", password: "local-p" },
    });
    cleanups.push(() => authRelay.stop());

    const unauthRelayResp = await new Promise<string>((res) => {
      const c = net.connect(authRelay.port, "127.0.0.1", () => {
        c.write("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => {
        acc += d.toString("utf8");
        if (acc.includes("\r\n\r\n")) {
          c.destroy();
          res(acc);
        }
      });
      c.on("close", () => res(acc));
    });
    expect(unauthRelayResp.startsWith("HTTP/1.1 407")).toBe(true);

    const basicHeader = Buffer.from("local-u:local-p", "utf8").toString("base64");
    await new Promise<void>((res) => {
      const c = net.connect(authRelay.port, "127.0.0.1", () => {
        c.write(
          `CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\nProxy-Authorization: Basic ${basicHeader}\r\n\r\n`
        );
        setTimeout(() => {
          c.destroy();
          res();
        }, 30);
      });
    });
    await Bun.sleep(40);
    expect(pinnedUpstreamClosed).toBe(true);

    // Reject oversized client CONNECT headers > 16384 bytes
    const overResp = await new Promise<string>((res) => {
      const c = net.connect(authRelay.port, "127.0.0.1", () => {
        c.write(`CONNECT example.com:443 HTTP/1.1\r\nX-Pad: ${"A".repeat(17000)}\r\n\r\n`);
      });
      let acc = "";
      c.on("data", (d) => {
        acc += d.toString("utf8");
      });
      c.on("close", () => res(acc));
      c.on("error", () => res(acc));
    });
    expect(overResp.startsWith("HTTP/1.1 431")).toBe(true);

    let firstUpstreamByte = -1;
    const tlsProbeServer = net.createServer((sock) => {
      sock.once("data", (chunk) => {
        firstUpstreamByte = chunk[0] ?? -1;
        sock.destroy();
      });
    });
    await new Promise<void>((res) => tlsProbeServer.listen(0, "127.0.0.1", () => res()));
    const tlsPort = (tlsProbeServer.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => tlsProbeServer.close(() => res())));

    const httpsRelay = await startProxyRelay({
      upstream: { protocol: "https", host: "127.0.0.1", port: tlsPort, username: "u", password: "p" },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => httpsRelay.stop());
    await new Promise<void>((res) => {
      const c = net.connect(httpsRelay.port, "127.0.0.1", () => {
        c.write("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n");
      });
      c.on("data", () => {
        c.destroy();
        res();
      });
      c.on("close", () => res());
      c.on("error", () => res());
    });
    expect(firstUpstreamByte).toBe(0x16); // TLS Handshake ClientHello (NEVER plaintext 'C' from CONNECT!)

    // Bracketed IPv6 HTTPS upstream strips [...] before net.isIP() TLS servername check
    let firstV6Byte = -1;
    const v6TlsProbe = net.createServer((sock) => {
      sock.once("data", (chunk) => {
        firstV6Byte = chunk[0] ?? -1;
        sock.destroy();
      });
    });
    await new Promise<void>((res) => v6TlsProbe.listen(0, "::1", () => res()));
    const v6TlsPort = (v6TlsProbe.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => v6TlsProbe.close(() => res())));
    const v6Relay = await startProxyRelay({
      upstream: { protocol: "https", host: "[::1]", port: v6TlsPort },
      allowPrivateTargetForTesting: true,
    });
    cleanups.push(() => v6Relay.stop());
    await new Promise<void>((res) => {
      const c = net.connect(v6Relay.port, "127.0.0.1", () => {
        c.write("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n");
      });
      c.on("data", () => {
        c.destroy();
        res();
      });
      c.on("close", () => res());
      c.on("error", () => res());
    });
    expect(firstV6Byte).toBe(0x16);
  });

  test("TwoStageGeoIpResolver enforces backoff and rotating proxy redacts credentials & SSRF", async () => {
    let phase = 0;
    const requestedGeoUrls: string[] = [];
    const resolver = new TwoStageGeoIpResolver(async (url) => {
      if (phase === 0) return null;
      if (url.includes("ipify")) return "93.184.216.77";
      if (url.includes("icanhazip")) return null;
      requestedGeoUrls.push(url);
      if (phase === 1) return null;
      return JSON.stringify({ countryCode: "VN", timezone: "Asia/Ho_Chi_Minh" });
    });

    for (let i = 0; i < 4; i += 1) await resolver.pollOnce();
    expect(resolver.isCircuitOpen()).toBe(true);
    expect(resolver.currentIntervalSeconds()).toBe(60);

    phase = 1;
    for (let i = 0; i < 4; i += 1) await resolver.pollOnce();
    expect(resolver.isCircuitOpen()).toBe(false);
    expect(resolver.currentIntervalSeconds()).toBe(30);
    expect(requestedGeoUrls.length).toBeGreaterThan(0);
    for (const u of requestedGeoUrls) {
      expect(u.startsWith("https://")).toBe(true);
      expect(u.includes("ip-api.com")).toBe(false);
    }

    phase = 2;
    const res = await resolver.pollOnce();
    expect(res.status).toBe("updated");
    expect(res.ip).toBe("93.184.216.77");
    expect(res.locale?.primaryLocale).toBe("vi-VN");
    expect(res.timezoneId).toBe("Asia/Ho_Chi_Minh");

    expect(redactProxyUrl("socks5://alice:s3cr3t@1.2.3.4:1080")).toBe("socks5://***:***@1.2.3.4:1080");
    expect(redactProxyUrl("http://alice:pa/ss/w0rd@1.2.3.4:8080/path")).toBe("http://***:***@1.2.3.4:8080/path");
    expect(
      formatUpstreamProxyUrl({
        protocol: "http",
        host: "93.184.216.34",
        port: 8080,
        username: "u:1",
        password: "pa/ss@2",
      })
    ).toBe("http://u%3A1:pa%2Fss%402@93.184.216.34:8080");
    await expect(triggerProxyRotation("http://127.0.0.1:8080/rotate")).rejects.toThrow();
    await expect(
      triggerProxyRotation("https://rotator.example/step", {
        dnsLookup: async () => ["93.184.216.34"],
        fetchFn: async (_u, init) => {
          expect(init?.redirect).toBe("manual");
          return { ok: false, status: 302, location: "http://127.0.0.1/secret" };
        },
      })
    ).rejects.toThrow();
  });

  test("proxied CONNECT never leaks host DNS lookups while blocking literal loopback and returning 502 on direct DoH failure", async () => {
    let hostDnsCalls = 0;
    const proxiedRelay = await startProxyRelay({
      upstream: { protocol: "http", host: "93.184.216.34", port: 65530 },
      allowPrivateTargetForTesting: false,
      handshakeTimeoutMs: 120,
      dnsLookup: async () => {
        hostDnsCalls += 1;
        return ["93.184.216.34"];
      },
    });
    cleanups.push(() => proxiedRelay.stop());

    // 1. Public domain through upstream proxy MUST NOT invoke local host dnsLookup
    const pubResp = await new Promise<string>((res) => {
      const c = net.connect(proxiedRelay.port, "127.0.0.1", () => {
        c.write("CONNECT www.google.com:443 HTTP/1.1\r\nHost: www.google.com:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => res(acc));
      c.on("error", () => res(acc));
    });
    expect(pubResp).not.toContain("403 Forbidden");
    expect(hostDnsCalls).toBe(0);

    // 2. Literal loopback and localhost are STILL blocked with 403 Forbidden
    const loopResp = await new Promise<string>((res) => {
      const c = net.connect(proxiedRelay.port, "127.0.0.1", () => {
        c.write("CONNECT 127.0.0.1:443 HTTP/1.1\r\nHost: 127.0.0.1:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => res(acc));
    });
    expect(loopResp).toContain("403 Forbidden");

    // 3. Direct DoH failure when fallback DNS also fails returns 502 Bad Gateway (not 403 Forbidden)
    const { IspBypassState } = await import("../../control_plane/src/network/isp_bypass");
    const failingBypass = new IspBypassState({
      dohMode: "cloudflare",
      tlsFragmentEnabled: false,
      fetchImpl: (async () => {
        throw new Error("simulated DoH outage");
      }) as typeof fetch,
    });
    const directRelay = await startProxyRelay({
      upstream: "direct",
      ispBypass: failingBypass,
      dnsLookup: async () => {
        throw new Error("simulated local DNS failure");
      },
    });
    cleanups.push(() => directRelay.stop());
    const dohFailResp = await new Promise<string>((res) => {
      const c = net.connect(directRelay.port, "127.0.0.1", () => {
        c.write("CONNECT unreachable.example:443 HTTP/1.1\r\nHost: unreachable.example:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => res(acc));
    });
    expect(dohFailResp).toContain("502 Bad Gateway");

    // 4. Direct DoH outage falling back to a private/loopback IP must still return 403 Forbidden (not 502)
    const ssrfFallbackRelay = await startProxyRelay({
      upstream: "direct",
      ispBypass: failingBypass,
      dnsLookup: async () => ["127.0.0.1"],
    });
    cleanups.push(() => ssrfFallbackRelay.stop());
    const ssrfFallbackResp = await new Promise<string>((res) => {
      const c = net.connect(ssrfFallbackRelay.port, "127.0.0.1", () => {
        c.write("CONNECT rebind.example:443 HTTP/1.1\r\nHost: rebind.example:443\r\n\r\n");
      });
      let acc = "";
      c.on("data", (d) => (acc += d.toString("utf8")));
      c.on("close", () => res(acc));
    });
    expect(ssrfFallbackResp).toContain("403 Forbidden");
  });
});
