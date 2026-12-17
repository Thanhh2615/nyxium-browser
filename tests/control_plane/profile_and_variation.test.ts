import { expect, test, describe } from "bun:test";
import path from "node:path";

import { assertSafeProfileId, isSafeProfileId, resolveSafeProfileDir } from "../../control_plane/src/config/profile_id";
import { parseProfilePayload } from "../../control_plane/src/config/profile_schema";
import { validateProfileCoherence } from "../../control_plane/src/config/coherence_validator";
import { isTimezonePlausibleForCountry, resolveLocaleForCountry, validateIanaTimezone } from "../../control_plane/src/config/locale_tzdata";
import { CHROMIUM_GPU_ANCHORS, CORE_COUNTS, TEXT_BUCKETS, deriveHardwareVariation, selectTextVariationBucket } from "../../control_plane/src/fingerprint/real_variation";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { attestFingerprintCoherence } from "../../control_plane/src/fingerprint/attestation";

describe("Nyxium Task 5: Config, Coherence, and RealVariation", () => {
  test("strictly rejects path-traversal and unsafe profile IDs", () => {
    expect(isSafeProfileId("prof_win-01_alpha")).toBe(true);
    expect(isSafeProfileId("prof_win-01.alpha")).toBe(false);
    expect(isSafeProfileId("a".repeat(128))).toBe(true);
    expect(isSafeProfileId("a".repeat(129))).toBe(false);
    expect(isSafeProfileId("../etc/passwd")).toBe(false);
    expect(isSafeProfileId("a/b")).toBe(false);
    expect(isSafeProfileId("CON")).toBe(false);
    expect(() => assertSafeProfileId("..")).toThrow();

    const safe = resolveSafeProfileDir("C:\\nyx_profiles", "prof_01");
    expect(safe).toBe(path.resolve("C:\\nyx_profiles", "prof_01"));
    expect(() => resolveSafeProfileDir("C:\\nyx_profiles", "..\\escape")).toThrow();
  });

  test("TEXT_BUCKETS and GPU anchors match empirical OS distributions", () => {
    expect(TEXT_BUCKETS.linux.length).toBe(7);
    expect(TEXT_BUCKETS.linux.reduce((s, b) => s + b.weight, 0)).toBe(100);
    expect(TEXT_BUCKETS.windows.length).toBe(6);
    expect(TEXT_BUCKETS.windows.reduce((s, b) => s + b.weight, 0)).toBe(90);
    expect(TEXT_BUCKETS.windows.some((b) => b.id === "windows-g22-c100")).toBe(false);
    expect(selectTextVariationBucket("macos", "seed-mac")).toBeUndefined();

    expect(CHROMIUM_GPU_ANCHORS["windows-intel"]?.anchorId).toBe("windows-d3d11-intel-79dfeb5b4f99");
    expect(CHROMIUM_GPU_ANCHORS["macos-apple"]?.anchorId).toBe("macos-metal-apple-850a91233555");
    expect(CHROMIUM_GPU_ANCHORS["linux-nvidia"]?.anchorId).toBe("linux-vulkan-nvidia-adf287b8f0ee");

    const hw = deriveHardwareVariation("seed-win-1", "windows");
    expect(CORE_COUNTS).toContain(hw.cpuCores);
    expect(hw.textVariation).toBeDefined();
    const hwRepro = deriveHardwareVariation("seed-win-1", "windows");
    expect(hwRepro).toEqual(hw);
  });

  test("parseProfilePayload enforces numeric coercion and Zero Pixel Noise default", () => {
    const parsed = parseProfilePayload({
      id: "prof_02",
      name: "Coherent Win",
      seed: "seed-02",
      fingerprint: {
        os: "windows",
        cpuArch: "x64",
        cpuCores: "12",
        deviceMemoryGb: "16",
        gpuAnchor: CHROMIUM_GPU_ANCHORS["windows-nvidia"]?.anchorId ?? "",
        webglVendor: "Google Inc. (NVIDIA)",
        webglRenderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
        platform: "Win32",
        locale: "en-US",
        languages: ["en-US", "en"],
        timezoneId: "America/New_York",
        screen: { width: "1920", height: "1080", colorDepth: "24", deviceScaleFactor: "5" },
        webrtcPolicy: "disable_non_proxied_udp",
      },
      policy: {
        hideInspector: "false",
        maxCookieAgeDays: " 35 ",
      },
      proxy: {
        protocol: "https",
        host: "93.184.216.34",
        port: "8443",
        rotationUrl: "https://rotator.example/step",
      },
    });
    expect(parsed.fingerprint.cpuCores).toBe(12);
    expect(parsed.fingerprint.screen.deviceScaleFactor).toBe(5);
    expect(parsed.fingerprint.noiseStrategy).toBe("zero-pixel-noise");
    expect(parsed.policy.hideInspector).toBe(false);
    expect(parsed.policy.maxCookieAgeDays).toBe(35);
    expect(typeof parsed.fingerprint.screen.width).toBe("number");

    const basePayload = {
      id: "prof_03",
      name: "Validation Check",
      fingerprint: {
        os: "windows",
        gpuAnchor: CHROMIUM_GPU_ANCHORS["windows-intel"]?.anchorId ?? "",
        webglVendor: "Google Inc. (Intel)",
        webglRenderer: "ANGLE (Intel, Intel(R) UHD Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
        platform: "Win32",
      },
    };
    expect(() =>
      parseProfilePayload({ ...basePayload, policy: { maxCookieAgeDays: " " } })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...basePayload,
        fingerprint: { ...basePayload.fingerprint, screen: { deviceScaleFactor: 0.5 } },
      })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...basePayload,
        fingerprint: { ...basePayload.fingerprint, screen: { deviceScaleFactor: 5.5 } },
      })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...basePayload,
        proxy: { protocol: "http", host: "127.0.0.1", port: 8080 },
      })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...basePayload,
        proxy: { protocol: "http", host: "93.184.216.34", port: 8080, rotationUrl: "file:///etc/passwd" },
      })
    ).toThrow();
    expect(() =>
      parseProfilePayload({
        ...basePayload,
        proxy: { protocol: "http", host: "93.184.216.34", port: 8080, rotationUrl: "http://127.0.0.1:8080/r" },
      })
    ).toThrow();
    expect(
      parseProfilePayload(
        {
          ...basePayload,
          proxy: { protocol: "http", host: "127.0.0.1", port: 8080, rotationUrl: "http://127.0.0.1:8080/r" },
        },
        { allowPrivateProxyForTesting: true }
      ).proxy?.host
    ).toBe("127.0.0.1");
  });

  test("coherence validator rejects OS/UA/GPU/ClearType/TLS contradictions and passes clean presets", () => {
    const preset = createNyxiumProfilePreset({
      id: "preset_jp",
      name: "Japan Win Preset",
      os: "windows",
      countryCode: "JP",
      seed: "jp-seed",
    });
    expect(preset.fingerprint.noiseStrategy).toBe("zero-pixel-noise");
    expect(validateIanaTimezone(preset.fingerprint.timezoneId)).toBe(true);
    expect(isTimezonePlausibleForCountry("Asia/Tokyo", "JP")).toBe(true);
    expect(resolveLocaleForCountry("VN").acceptLanguage).toContain("vi-VN");

    const okAttest = attestFingerprintCoherence(preset);
    expect(okAttest.passed).toBe(true);
    expect(okAttest.zeroPixelNoise).toBe(true);

    // Inject cross-OS contradiction (Windows profile + Apple Metal GPU + Mac UA)
    const broken = structuredClone(preset);
    broken.fingerprint.gpuAnchor = CHROMIUM_GPU_ANCHORS["macos-apple"]?.anchorId ?? "";
    broken.fingerprint.userAgent =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    const bad = validateProfileCoherence(broken);
    expect(bad.valid).toBe(false);
    expect(bad.findings.some((f) => f.code === "UA_OS_MISMATCH")).toBe(true);
    expect(bad.findings.some((f) => f.code === "GPU_OS_MISMATCH")).toBe(true);

    // Cross-OS ClearType on Linux & Linux + Safari TLS JA4 rejection
    const linBroken = createNyxiumProfilePreset({ id: "lin_bad", name: "Lin Bad", os: "linux" });
    linBroken.fingerprint.textVariation = {
      id: "windows-g18-c0",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 1.8,
      clearTypeContrast: 0,
    };
    linBroken.fingerprint.tlsProfile = "safari";
    const badLin = validateProfileCoherence(linBroken);
    expect(badLin.valid).toBe(false);
    expect(badLin.findings.some((f) => f.code === "CROSS_OS_TEXT_BUCKET")).toBe(true);
    expect(badLin.findings.some((f) => f.code === "TLS_OS_MISMATCH")).toBe(true);
  });
});
