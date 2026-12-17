import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { startProxyRelay } from "../../control_plane/src/network/proxy_relay";
import { buildNyxiumLaunchSpec } from "../../control_plane/src/runtime/launcher";
import { NyxiumProcessOrchestrator } from "../../control_plane/src/runtime/process_orchestrator";
import { ProfileStore } from "../../control_plane/src/runtime/profile_store";
import {
  buildRuntimeConfigMap,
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
});
