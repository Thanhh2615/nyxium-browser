import fs from "node:fs";
import path from "node:path";

import { validateProfileCoherence } from "../config/coherence_validator";
import { isSafeProfileId } from "../config/profile_id";
import { attestFingerprintCoherence } from "../fingerprint/attestation";
import { createNyxiumProfilePreset } from "../fingerprint/presets";
import { CHROMIUM_GPU_ANCHORS, CORE_COUNTS, TEXT_BUCKETS } from "../fingerprint/real_variation";
import { isForbiddenIp, validateDestinationUrl } from "../network/ssrf_policy";
import { HardenedCdpClient } from "../runtime/cdp_client";
import { HELPER_ENV_ALLOWLIST, buildHelperEnvironment, buildNyxiumLaunchSpec } from "../runtime/launcher";

export interface GateCheckItem {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ParityGateResult {
  gate: "P" | "A" | "B" | "C";
  title: string;
  passed: boolean;
  checks: GateCheckItem[];
}

export interface ParitySuiteReport {
  passed: boolean;
  gates: ParityGateResult[];
}

export async function runAllParityGates(repoRoot: string): Promise<ParitySuiteReport> {
  // Gate P — Performance & Stock-Cost-Parity + Env hygiene + Zero Pixel Noise fast path
  const pChecks: GateCheckItem[] = [];
  const winPreset = createNyxiumProfilePreset({ id: "gatep_win", name: "GateP Win", os: "windows" });
  const envOut = buildHelperEnvironment({
    PATH: "C:\\Windows",
    SECRET_TOKEN: "should_not_pass",
    AWS_SECRET_ACCESS_KEY: "should_not_pass",
  });
  pChecks.push(
    {
      name: "zero_pixel_noise_default",
      ok: winPreset.fingerprint.noiseStrategy === "zero-pixel-noise",
      detail: `default noiseStrategy=${winPreset.fingerprint.noiseStrategy}`,
    },
    {
      name: "helper_env_13_vars_strict",
      ok:
        HELPER_ENV_ALLOWLIST.length === 13 &&
        envOut.PATH === "C:\\Windows" &&
        envOut.SECRET_TOKEN === undefined &&
        envOut.AWS_SECRET_ACCESS_KEY === undefined,
      detail: `allowlist=${HELPER_ENV_ALLOWLIST.length}`,
    }
  );

  // Gate A — Anti-Detect Coherence across OS, GPU, ClearType, Locale, Credential Redaction
  const aChecks: GateCheckItem[] = [];
  const osPresets = [
    createNyxiumProfilePreset({ id: "gatea_win", name: "Win", os: "windows", countryCode: "US" }),
    createNyxiumProfilePreset({ id: "gatea_mac", name: "Mac", os: "macos", countryCode: "GB" }),
    createNyxiumProfilePreset({ id: "gatea_lin", name: "Lin", os: "linux", countryCode: "DE" }),
  ];
  const allOsValid = osPresets.every(
    (p) => validateProfileCoherence(p).valid && attestFingerprintCoherence(p).passed
  );
  const winBucketsOk =
    TEXT_BUCKETS.windows.length === 6 &&
    TEXT_BUCKETS.windows.reduce((s, b) => s + b.weight, 0) === 90 &&
    !TEXT_BUCKETS.windows.some((b) => b.id === "windows-g22-c100");
  const linBucketsOk =
    TEXT_BUCKETS.linux.length === 7 &&
    TEXT_BUCKETS.linux.reduce((s, b) => s + b.weight, 0) === 100;

  const proxiedPreset = createNyxiumProfilePreset({
    id: "gatea_proxy",
    name: "Proxied",
    os: "windows",
    proxy: { protocol: "socks5", host: "93.184.216.4", port: 1080, username: "u", password: "cli-secret-password" },
  });
  const launchSpec = buildNyxiumLaunchSpec(proxiedPreset, {
    userDataRoot: path.join(repoRoot, "build", "gate_tmp"),
    ipcPort: 41235,
    ipcToken: "gatea-ipc-bearer-token-32bytes!!",
    proxyRelayUrl: "http://127.0.0.1:41999",
  });
  const noCliLeak = !launchSpec.args.join(" ").includes("cli-secret-password");
  aChecks.push(
    { name: "os_presets_coherent", ok: allOsValid, detail: "windows/macos/linux valid" },
    { name: "cleartype_fontconfig_weights", ok: winBucketsOk && linBucketsOk, detail: "win=90(6), lin=100(7)" },
    { name: "no_proxy_secret_on_cli", ok: noCliLeak, detail: "relays through authenticated local loopback" }
  );

  // Gate B — Boundary & Isolation (Profile IDs, SSRF, CDP isolated_utility, 14 Sealed Setters)
  const bChecks: GateCheckItem[] = [];
  const safeIdsOk =
    !isSafeProfileId("../evil") &&
    !isSafeProfileId("CON") &&
    !isSafeProfileId("prof_ok.1") &&
    isSafeProfileId("prof_ok_1");
  const ssrfBlocked =
    isForbiddenIp("127.0.0.1") &&
    isForbiddenIp("::ffff:127.0.0.1") &&
    isForbiddenIp("0x7f000001") &&
    isForbiddenIp("127.0.0.1.") &&
    !(
      await validateDestinationUrl("https://rebinding.test/", {
        dnsLookup: async () => ["192.168.1.50"],
      })
    ).allowed;

  const cdp = new HardenedCdpClient("gateb-secret-token-32-bytes-ok!!");
  let blockedPageMain = false;
  try {
    cdp.dispatch("Bearer gateb-secret-token-32-bytes-ok!!", { method: "Runtime.evaluate", world: "page_main" });
  } catch {
    blockedPageMain = true;
  }
  const settersSrc = fs.readFileSync(
    path.join(repoRoot, "engine", "nyxium_core", "isolation", "one_shot_setter_registry.cc"),
    "utf8"
  );
  const setterMatches = settersSrc.match(/"set[A-Z][A-Za-z0-9]+"/g) ?? [];
  const uniqueSetters = new Set(setterMatches);

  bChecks.push(
    { name: "safe_profile_id_guard", ok: safeIdsOk, detail: "rejects traversal & Windows reserved names" },
    { name: "ssrf_ip_and_dns_rebind_guard", ok: ssrfBlocked, detail: "blocks v4/v6/hex/rebinding" },
    { name: "cdp_isolated_utility_only", ok: blockedPageMain, detail: "page_main escalation denied" },
    {
      name: "per_context_14_sealed_setters",
      ok: uniqueSetters.size === 14,
      detail: `found ${uniqueSetters.size}/14 unique sealed setter names`,
    }
  );

  // Gate C — Cross-Layer C++20 <-> TypeScript Constant & Switch Parity
  const cChecks: GateCheckItem[] = [];
  const switchesHeader = fs.readFileSync(
    path.join(repoRoot, "engine", "nyxium_core", "base", "nyxium_switches.h"),
    "utf8"
  );
  const switchMatches = switchesHeader.match(/"nyx-[a-z0-9-]+"/g) ?? [];
  const cppGpuSrc = fs.readFileSync(
    path.join(repoRoot, "engine", "nyxium_core", "fingerprint", "canvas_gpu_variation.cc"),
    "utf8"
  );
  const cppNavSrc = fs.readFileSync(
    path.join(repoRoot, "engine", "nyxium_core", "fingerprint", "fonts_navigator_coherent.cc"),
    "utf8"
  );
  const winAnchor = CHROMIUM_GPU_ANCHORS["windows-intel"]?.anchorId ?? "";
  const macAnchor = CHROMIUM_GPU_ANCHORS["macos-apple"]?.anchorId ?? "";
  const linAnchor = CHROMIUM_GPU_ANCHORS["linux-nvidia"]?.anchorId ?? "";
  const gpuParity =
    winAnchor.length > 0 &&
    macAnchor.length > 0 &&
    linAnchor.length > 0 &&
    cppGpuSrc.includes(winAnchor) &&
    cppGpuSrc.includes(macAnchor) &&
    cppGpuSrc.includes(linAnchor);
  const coreParity = cppNavSrc.includes(CORE_COUNTS.join(", "));
  const bucketParity =
    cppNavSrc.includes('"windows-g18-c100"') &&
    cppNavSrc.includes('"linux-medium-gray"') &&
    !cppNavSrc.includes('"windows-g22-c100"');

  cChecks.push(
    {
      name: "nyxium_40_switches_parity",
      ok: switchMatches.length === 40,
      detail: `found ${switchMatches.length} --nyx-* switches`,
    },
    { name: "gpu_anchor_cross_layer_parity", ok: gpuParity, detail: "C++ and TS anchors identical" },
    {
      name: "core_counts_and_buckets_cross_layer_parity",
      ok: coreParity && bucketParity,
      detail: "CORE_COUNTS + ClearType/fontconfig buckets identical",
    }
  );

  const gates: ParityGateResult[] = [
    { gate: "P", title: "Performance & Stock-Cost-Parity", passed: pChecks.every((c) => c.ok), checks: pChecks },
    { gate: "A", title: "Anti-Detect Coherence & Credential Hygiene", passed: aChecks.every((c) => c.ok), checks: aChecks },
    { gate: "B", title: "Boundary, SSRF & Execution Isolation", passed: bChecks.every((c) => c.ok), checks: bChecks },
    { gate: "C", title: "C++20 <-> TypeScript Cross-Layer Parity", passed: cChecks.every((c) => c.ok), checks: cChecks },
  ];

  return {
    passed: gates.every((g) => g.passed),
    gates,
  };
}
