import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import { buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import {
  NyxiumProcessOrchestrator,
  resolveDefaultBrowserExecutablePath,
} from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import {
  alignUserAgentToBuildVersion,
  buildRuntimeConfigMap,
  computeChromiumGreaseBrand,
  decodeRuntimeConfigLine,
  encodeRuntimeConfigLine,
} from "../../control_plane/src/runtime/profile_runtime_config";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("Nyxium Bot-Check Prevention & Runtime Fingerprint Bridge", () => {
  test("runtime codec round-trips and enforces Google Chrome 3-brand & <= 8 GB deviceMemory parity", () => {
    const sample = "nyx_core.navigator.product_name:Google Chrome";
    const encoded = encodeRuntimeConfigLine(sample);
    expect(encoded).not.toContain("Google Chrome");
    expect(decodeRuntimeConfigLine(encoded)).toBe(sample);

    const zeroProfile = createNyxiumProfilePreset({
      id: "bridge_zero_us",
      name: "Bridge US Zero",
      os: "windows",
      countryCode: "US",
      noiseStrategy: "zero-pixel-noise",
    });
    const highMemProfile = {
      ...zeroProfile,
      fingerprint: {
        ...zeroProfile.fingerprint,
        deviceMemoryGb: 32,
      },
    };
    const cfg = buildRuntimeConfigMap(highMemProfile);
    expect(cfg["nyx_core.navigator.product_name"]).toBe("Google Chrome");
    expect(cfg["nyx_core.navigator.useragent.version_useragent"]).toBe("154.0.8037.57");
    expect(cfg["nyx_core.navigator.useragent.fullversion"]).toBe("154.0.8037.57");
    expect(Number(cfg["nyx_core.navigator.device_memory"])).toBeLessThan(9);
    expect(cfg["nyx_core.navigator.device_memory"]).toBe("8");
    expect(cfg["nyx_core.navigator.hardware_concurrency"]).toBe(
      String(highMemProfile.fingerprint.cpuCores)
    );
    expect(cfg["nyx_core.webgl.vendor"]).toBe(highMemProfile.fingerprint.webglVendor);
    expect(cfg["nyx_core.webgl.renderer"]).toBe(highMemProfile.fingerprint.webglRenderer);
    expect(cfg["chrome.timezone"]).toBe(highMemProfile.fingerprint.timezoneId);
    expect(cfg["chrome.languages"]).toBe(highMemProfile.fingerprint.languages.join(","));
    expect(cfg["nyx_core.canvas.mode"]).toBe("off");
    expect(cfg["nyx_core.audio_context.mode"]).toBe("off");

    const noisyProfile = createNyxiumProfilePreset({
      id: "bridge_noise_us",
      name: "Bridge US Noise",
      os: "windows",
      countryCode: "US",
      noiseStrategy: "noise-pro",
    });
    const cfgNoisy = buildRuntimeConfigMap(noisyProfile);
    expect(cfgNoisy["nyx_core.canvas.mode"]).toBe("noise");
    expect(cfgNoisy["nyx_core.audio_context.mode"]).toBe("noise");

    // GREASE formula matches Chromium user_agent_utils.cc and active engine version syncs UA + fullversion
    expect(computeChromiumGreaseBrand(154)).toEqual({
      brand: "Not A(Brand",
      version: "99",
      fullVersion: "99.0.0.0",
    });
    expect(computeChromiumGreaseBrand(159)).toEqual({
      brand: "Not/A)Brand",
      version: "8",
      fullVersion: "8.0.0.0",
    });
    expect(alignUserAgentToBuildVersion(zeroProfile.fingerprint.userAgent, "159.0.8154.113")).toContain(
      "Chrome/159.0.0.0"
    );
    const synced159 = buildRuntimeConfigMap(zeroProfile, {
      activeEngineVersion: "159.0.8154.113",
      protectedPorts: [49222, 41234, 49222],
    });
    expect(synced159["nyx_core.chrome.version"]).toBe("159.0.8154.113");
    expect(synced159["nyx_core.navigator.useragent.version_useragent"]).toBe("159.0.8154.113");
    expect(synced159["nyx_core.navigator.useragent.fullversion"]).toBe("159.0.8154.113");
    expect(synced159["nyx_core.navigator.useragent.useragent"]).toContain("Chrome/159.0.0.0");
    expect(synced159["nyx_core.port_protect"]).toBe("41234,49222");
  });

  test("launcher & orchestrator write config.nyxium before spawn and emit Chromium + engine flags", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-bridge-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const profile = createNyxiumProfilePreset({
      id: "bridge_launch_01",
      name: "Bridge Launch",
      os: "windows",
      countryCode: "US",
    });
    const ipcTok = "nyx-bridge-ipc-token-32-characters-ok";
    const spec = buildNyxiumLaunchSpec(profile, {
      userDataRoot: path.join(tmpDir, "profiles"),
      ipcPort: 41234,
      ipcToken: ipcTok,
    });
    expect(spec.args).toContain("--nyx-gpu-anchor=" + profile.fingerprint.gpuAnchor);
    expect(spec.args).toContain(`--lang=${profile.fingerprint.locale}`);
    expect(spec.args).toContain(
      `--force-webrtc-ip-handling-policy=${profile.fingerprint.webrtcPolicy}`
    );
    expect(spec.args).toContain("--disable-blink-features=AutomationControlled");
    expect(spec.args).toContain(`--chrome-lang=${profile.fingerprint.locale}`);
    expect(spec.args).toContain(`--chrome-popup-mode=${profile.policy.popupMode}`);
    expect(spec.args).toContain(`--chrome-clipboard-mode=${profile.policy.clipboardMode}`);
    expect(spec.args).toContain("--chrome-disable-ai-mode");
    expect(spec.args).toContain("--chrome-disable-machine-id");
    expect(spec.args).toContain("--chrome-max-time-cookie");
    expect(spec.args).toContain("--chrome-port-protect=41234");

    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(profile, "create");

    let configPresentAtSpawn = false;
    let decodedLines: string[] = [];
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles"),
      ipcPort: 41234,
      ipcToken: ipcTok,
      spawnBrowser: async (_exe, _args, _env) => {
        const cfgFile = path.join(tmpDir, "profiles", profile.id, "config.nyxium");
        configPresentAtSpawn = fs.existsSync(cfgFile);
        if (configPresentAtSpawn) {
          decodedLines = fs
            .readFileSync(cfgFile, "utf8")
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => decodeRuntimeConfigLine(line) ?? "");
        }
        return { pid: 55123, stop: async () => undefined };
      },
    });
    cleanups.push(() => orch.stopAll());

    await orch.launchProfile(profile.id);
    expect(configPresentAtSpawn).toBe(true);
    expect(decodedLines).toContain("nyx_core.navigator.product_name:Google Chrome");
    expect(decodedLines).toContain("nyx_core.navigator.device_memory:8");
  });

  test("excludes loopback proxy relay port from --chrome-port-protect, --nyx-closed-loopback-ports, and config.nyxium", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-relay-port-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const profile = createNyxiumProfilePreset({
      id: "relay_port_01",
      name: "Relay Port Guard",
      os: "windows",
      countryCode: "US",
    });
    const ipcTok = "nyx-bridge-ipc-token-32-characters-ok";
    const autoTok = "nyx-bridge-auto-token-32-characters-ok";
    const spec = buildNyxiumLaunchSpec(profile, {
      userDataRoot: path.join(tmpDir, "profiles"),
      ipcPort: 41234,
      ipcToken: ipcTok,
      cdpPort: 42234,
      automationPort: 43234,
      automationToken: autoTok,
      proxyRelayUrl: "http://127.0.0.1:45555",
      closedLoopbackPorts: [42234, 41234, 45555],
    });
    const chromeProtect = spec.args.find((a) => a.startsWith("--chrome-port-protect=")) ?? "";
    const nyxClosed = spec.args.find((a) => a.startsWith("--nyx-closed-loopback-ports=")) ?? "";
    expect(chromeProtect).toBe("--chrome-port-protect=41234,42234,43234");
    expect(nyxClosed).toBe("--nyx-closed-loopback-ports=42234,41234");

    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(
      {
        ...profile,
        policy: {
          ...profile.policy,
          dohMode: "cloudflare",
          tlsFragmentEnabled: true,
          tlsFragmentSize: 2,
        },
      },
      "create"
    );

    let spawnedArgs: string[] = [];
    let decodedLines: string[] = [];
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles"),
      ipcPort: 41234,
      ipcToken: ipcTok,
      spawnBrowser: async (_exe, args, _env) => {
        spawnedArgs = [...args];
        const cfgFile = path.join(tmpDir, "profiles", profile.id, "config.nyxium");
        decodedLines = fs
          .readFileSync(cfgFile, "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => decodeRuntimeConfigLine(line) ?? "");
        return { pid: 55124, stop: async () => undefined };
      },
    });
    cleanups.push(() => orch.stopAll());

    const session = await orch.launchProfile(profile.id);
    expect(session.relayPort).toBeGreaterThan(0);
    const expectedProtected = [41234, session.cdpPort].sort((a, b) => a - b).join(",");
    expect(spawnedArgs.find((a) => a.startsWith("--chrome-port-protect="))).toBe(
      `--chrome-port-protect=${expectedProtected}`
    );
    expect(spawnedArgs.find((a) => a.startsWith("--nyx-closed-loopback-ports="))).not.toContain(
      String(session.relayPort)
    );
    expect(decodedLines.find((l) => l.startsWith("nyx_core.port_protect:"))).toBe(
      `nyx_core.port_protect:${expectedProtected}`
    );
  });

  test("startProxyRelay transitions CONNECT tunnels to longer tunnelIdleTimeoutMs after handshake", async () => {
    const echoServer = net.createServer((sock) => {
      sock.on("data", (chunk) => {
        sock.write(Buffer.concat([Buffer.from("ECHO:"), chunk]));
      });
    });
    await new Promise<void>((res) => echoServer.listen(0, "127.0.0.1", () => res()));
    const echoPort = (echoServer.address() as net.AddressInfo).port;
    cleanups.push(() => new Promise<void>((res) => echoServer.close(() => res())));

    const relay = await startProxyRelay({
      upstream: "direct",
      allowPrivateTargetForTesting: true,
      handshakeTimeoutMs: 120,
      tunnelIdleTimeoutMs: 1200,
    });
    cleanups.push(() => relay.stop());

    const reply = await new Promise<string>((resolve, reject) => {
      const sock = net.connect(relay.port, "127.0.0.1", () => {
        sock.write(`CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
      });
      let established = false;
      let buf = "";
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (!established && buf.includes("\r\n\r\n")) {
          established = true;
          setTimeout(() => {
            if (!sock.destroyed) sock.write("PING-ALIVE");
          }, 250);
          return;
        }
        if (established && buf.includes("ECHO:PING-ALIVE")) {
          sock.end();
          resolve(buf);
        }
      });
      sock.on("error", reject);
      sock.on("close", () => {
        if (!buf.includes("ECHO:PING-ALIVE")) {
          reject(new Error(`Tunnel closed early with buffer: ${JSON.stringify(buf)}`));
        }
      });
    });
    expect(reply).toContain("ECHO:PING-ALIVE");
  });

  test("resolveDefaultBrowserExecutablePath prioritizes NYXIUM_BROWSER_EXE, bundled nyxium binary, then installed Chromium-compatible fallbacks across OSes", () => {
    const winBundled = "C:\\NyxiumDesktop\\nyxium.exe";
    const winChrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    const winChromium = "C:\\Users\\Test\\AppData\\Local\\Chromium\\Application\\chrome.exe";
    const winBrave = "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";
    const winEdge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const winEnv = {
      ProgramFiles: "C:\\Program Files",
      "ProgramFiles(x86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\Test\\AppData\\Local",
    };

    // 1. Explicit NYXIUM_BROWSER_EXE always wins verbatim (fail-closed even when bundled/Chrome exist)
    expect(
      resolveDefaultBrowserExecutablePath({
        env: { ...winEnv, NYXIUM_BROWSER_EXE: "  D:\\Custom\\my-browser.exe  " },
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winBundled || p === winChrome,
      })
    ).toBe("D:\\Custom\\my-browser.exe");

    // 2. Bundled nyxium.exe wins over system Chrome when present
    expect(
      resolveDefaultBrowserExecutablePath({
        env: winEnv,
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winBundled || p === winChrome,
      })
    ).toBe(winBundled);

    // 3. Falls back to installed Google Chrome, Chromium, Brave, then Edge in priority order
    expect(
      resolveDefaultBrowserExecutablePath({
        env: { ...winEnv, NYXIUM_BROWSER_EXE: "   " },
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winChrome || p === winEdge,
      })
    ).toBe(winChrome);

    expect(
      resolveDefaultBrowserExecutablePath({
        env: winEnv,
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winChromium || p === winBrave || p === winEdge,
      })
    ).toBe(winChromium);

    expect(
      resolveDefaultBrowserExecutablePath({
        env: winEnv,
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winBrave || p === winEdge,
      })
    ).toBe(winBrave);

    expect(
      resolveDefaultBrowserExecutablePath({
        env: winEnv,
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p === winEdge,
      })
    ).toBe(winEdge);

    // 4. Ignores unsafe UNC/relative Windows env directories during fallback probing
    expect(
      resolveDefaultBrowserExecutablePath({
        env: {
          ProgramFiles: "\\\\attacker\\share",
          "ProgramFiles(x86)": "relative\\dir",
          LOCALAPPDATA: "\\\\evil\\local",
        },
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: (p) => p.startsWith("\\\\") || p.startsWith("relative"),
      })
    ).toBe(winBundled);

    // 5. macOS and Linux (including /snap/bin/chromium) fallbacks + case-sensitive POSIX env
    expect(
      resolveDefaultBrowserExecutablePath({
        env: { NYXIUM_BROWSER_EXE: "", nyxium_browser_exe: "/tmp/lowercase-ignored" },
        platform: "darwin",
        bundledExecutablePath: "/opt/nyxium-desktop/nyxium",
        isExecutableFile: (p) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      })
    ).toBe("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

    expect(
      resolveDefaultBrowserExecutablePath({
        env: {},
        platform: "linux",
        bundledExecutablePath: "/opt/nyxium-desktop/nyxium",
        isExecutableFile: (p) => p === "/snap/bin/chromium",
      })
    ).toBe("/snap/bin/chromium");

    // 6. Real filesystem check skips a directory placed at bundledExecutablePath
    if (process.platform === "win32") {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-dir-skip-"));
      cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
      const fakeExe = path.win32.join(tmpDir, "Google", "Chrome", "Application", "chrome.exe");
      fs.mkdirSync(path.dirname(fakeExe), { recursive: true });
      fs.writeFileSync(fakeExe, "stub", "utf8");
      expect(
        resolveDefaultBrowserExecutablePath({
          env: { ProgramFiles: tmpDir, "ProgramFiles(x86)": tmpDir, LOCALAPPDATA: tmpDir },
          platform: "win32",
          bundledExecutablePath: tmpDir,
        })
      ).toBe(fakeExe);
    }

    // 7. Returns canonical bundled path when no browser binary exists anywhere
    expect(
      resolveDefaultBrowserExecutablePath({
        env: winEnv,
        platform: "win32",
        bundledExecutablePath: winBundled,
        isExecutableFile: () => false,
      })
    ).toBe(winBundled);
  });

  test("NyxiumProcessOrchestrator enforces path hardening, fail-closed explicit overrides, and dynamic default resolution", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-exe-resolve-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const profile = createNyxiumProfilePreset({
      id: "exe_resolve_01",
      name: "Exe Resolve Test",
      os: "windows",
      countryCode: "US",
    });
    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(profile, "create");

    // Unsafe / blank / UNC / relative explicit browserExecutablePath must fail closed in constructor
    for (const badPath of ["", "   ", "relative/nyxium.exe", "\\\\attacker\\share\\nyxium.exe"]) {
      expect(
        () =>
          new NyxiumProcessOrchestrator({
            store,
            userDataRoot: path.join(tmpDir, "profiles-bad"),
            browserExecutablePath: badPath,
          })
      ).toThrow("Unsafe or non-absolute browser executable path");
    }

    // Directory path and missing explicit file must fail closed with actionable guidance
    const dirOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles-dir"),
      browserExecutablePath: tmpDir,
    });
    cleanups.push(() => dirOrch.stopAll());
    await expect(dirOrch.launchProfile(profile.id)).rejects.toThrow(
      `Browser executable not found at: ${tmpDir}. Set NYXIUM_BROWSER_EXE or install Google Chrome / Chromium / Edge.`
    );

    const missingExe = path.join(tmpDir, "does-not-exist.exe");
    const missingOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles-missing"),
      browserExecutablePath: missingExe,
    });
    cleanups.push(() => missingOrch.stopAll());
    await expect(missingOrch.launchProfile(profile.id)).rejects.toThrow(
      `Browser executable not found at: ${missingExe}. Set NYXIUM_BROWSER_EXE or install Google Chrome / Chromium / Edge.`
    );

    // Explicit browserExecutablePath beats NYXIUM_BROWSER_EXE, while omitted option resolves dynamically
    const prevEnvExe = process.env.NYXIUM_BROWSER_EXE;
    cleanups.push(() => {
      if (prevEnvExe === undefined) {
        delete process.env.NYXIUM_BROWSER_EXE;
      } else {
        process.env.NYXIUM_BROWSER_EXE = prevEnvExe;
      }
    });

    const explicitFile = path.join(tmpDir, "explicit-nyxium.exe");
    const envFile = path.join(tmpDir, "env-nyxium.exe");
    process.env.NYXIUM_BROWSER_EXE = envFile;

    const explicitSpawned: string[] = [];
    const explicitOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles-explicit"),
      browserExecutablePath: explicitFile,
      spawnBrowser: async (exe) => {
        explicitSpawned.push(exe);
        return { pid: 55998, stop: async () => undefined };
      },
    });
    cleanups.push(() => explicitOrch.stopAll());
    await explicitOrch.launchProfile(profile.id);
    expect(explicitSpawned).toEqual([explicitFile]);

    const dynSpawned: string[] = [];
    const dynOrch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles-dyn"),
      spawnBrowser: async (exe) => {
        dynSpawned.push(exe);
        return { pid: 55999, stop: async () => undefined };
      },
    });
    cleanups.push(() => dynOrch.stopAll());

    const dynamicFakeExe = path.join(tmpDir, "late-added-nyxium.exe");
    process.env.NYXIUM_BROWSER_EXE = dynamicFakeExe;
    await dynOrch.launchProfile(profile.id);
    expect(dynSpawned).toEqual([dynamicFakeExe]);
  });

  test("direct profiles without TLS fragmentation skip loopback CONNECT proxy to preserve native HTTP/3 (QUIC)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-direct-quic-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const directProfile = createNyxiumProfilePreset({
      id: "direct_quic_01",
      name: "Direct QUIC",
      os: "windows",
      countryCode: "VN",
      adBlockEnabled: true,
      adBlockLevel: "standard",
      dohMode: "cloudflare",
      tlsFragmentEnabled: false,
    });
    const fragProfile = createNyxiumProfilePreset({
      id: "direct_frag_01",
      name: "Direct TLS Fragment",
      os: "windows",
      countryCode: "VN",
      tlsFragmentEnabled: true,
    });
    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(directProfile, "create");
    store.upsertProfile(fragProfile, "create");

    const calls: Array<{ id: string; args: readonly string[] }> = [];
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles"),
      spawnBrowser: async (_exe, args) => {
        const idArg = args.find((a) => a.startsWith("--user-data-dir=")) ?? "";
        calls.push({ id: idArg, args });
        return { pid: 56000 + calls.length, stop: async () => undefined };
      },
    });
    cleanups.push(() => orch.stopAll());

    const directSnap = await orch.launchProfile(directProfile.id);
    expect(directSnap.relayPort).toBe(0);
    expect(directSnap.localProxyUrl).toBe("");
    const directArgs = calls[0]?.args ?? [];
    expect(directArgs.some((a) => a.startsWith("--proxy-server="))).toBe(false);
    expect(directArgs).toContain("--dns-over-https-mode=secure");
    expect(directArgs).toContain("--dns-over-https-templates=https://1.1.1.1/dns-query");
    const dnrRaw = fs.readFileSync(
      path.join(directSnap.userDataDir, "nyxium_ext", "dnr_rules.json"),
      "utf8"
    );
    const dnrRules = JSON.parse(dnrRaw) as Array<{ action?: { type?: string }; condition?: { requestDomains?: string[] } }>;
    const adRule = dnrRules.find((r) => r.action?.type === "block");
    expect(adRule?.condition?.requestDomains).toContain("doubleclick.net");

    const hotFrag = orch.updateIspBypass(directProfile.id, {
      dohMode: "cloudflare",
      tlsFragmentEnabled: true,
      tlsFragmentSize: 2,
    });
    expect(hotFrag.hotApplied).toBe(false);

    const fragSnap = await orch.launchProfile(fragProfile.id);
    expect(fragSnap.relayPort).toBeGreaterThan(0);
    expect(fragSnap.localProxyUrl.startsWith("http://127.0.0.1:")).toBe(true);
    expect(calls[1]?.args).toContain(`--proxy-server=${fragSnap.localProxyUrl}`);
  });

  test("launchProfile defaults to sibling welcome.html with profile query metadata while blocking external file:// startUrl", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nyx-welcome-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const engineDir = path.join(tmpDir, "engine");
    const bareDir = path.join(tmpDir, "bare");
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(bareDir, { recursive: true });
    const exeWithWelcome = path.join(engineDir, "nyxium.exe");
    const exeWithoutWelcome = path.join(bareDir, "nyxium.exe");
    const welcomeFile = path.join(engineDir, "welcome.html");
    fs.writeFileSync(exeWithWelcome, "stub", "utf8");
    fs.writeFileSync(exeWithoutWelcome, "stub", "utf8");
    fs.writeFileSync(welcomeFile, "<!doctype html><title>Nyxium</title>", "utf8");

    const profile = createNyxiumProfilePreset({
      id: "welcome_prof_01",
      name: "Welcome Profile",
      os: "windows",
      countryCode: "US",
    });
    const store = new ProfileStore(path.join(tmpDir, "store.sqlite"));
    cleanups.push(() => store.close());
    store.upsertProfile(profile, "create");

    const spawnedArgs: string[][] = [];
    const orch = new NyxiumProcessOrchestrator({
      store,
      userDataRoot: path.join(tmpDir, "profiles"),
      browserExecutablePath: exeWithWelcome,
      spawnBrowser: async (_exe, args) => {
        spawnedArgs.push([...args]);
        return { pid: 57000 + spawnedArgs.length, stop: async () => undefined };
      },
    });
    cleanups.push(() => orch.stopAll());

    await orch.launchProfile(profile.id);
    const firstUrl = spawnedArgs[0]?.[spawnedArgs[0].length - 1] ?? "";
    expect(firstUrl.startsWith("file:///")).toBe(true);
    expect(firstUrl).toContain("/welcome.html?profile=welcome_prof_01");
    expect(firstUrl).toContain("os=windows");
    expect(firstUrl).toContain(`gpu=${encodeURIComponent(profile.fingerprint.gpuAnchor)}`);
    expect(firstUrl).toContain(`noise=${encodeURIComponent(profile.fingerprint.noiseStrategy)}`);
    expect(firstUrl).toContain(`webrtc=${encodeURIComponent(profile.fingerprint.webrtcPolicy)}`);
    expect(firstUrl).toMatch(/switches=\d+/);
    await orch.stopProfile(profile.id);

    await expect(orch.launchProfile(profile.id, "file:///C:/Windows/win.ini")).rejects.toThrow(
      /Unsupported startUrl scheme/
    );

    orch.setBrowserExecutablePath(exeWithoutWelcome);
    await orch.launchProfile(profile.id);
    const fallbackUrl = spawnedArgs[1]?.[spawnedArgs[1].length - 1] ?? "";
    expect(fallbackUrl).toBe("chrome://newtab");
  });
});
