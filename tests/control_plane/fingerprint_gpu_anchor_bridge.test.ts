import { describe, expect, test } from "bun:test";
import os from "node:os";
import path from "node:path";

import { detectCountryCodeForTimezone } from "../../control_plane/src/config/locale_tzdata";
import { CHROMIUM_GPU_ANCHORS } from "../../control_plane/src/fingerprint/real_variation";
import { GPU_ANCHOR_PROFILES } from "../../control_plane/src/fingerprint/gpu_anchor_profiles";
import { createNyxiumProfilePreset } from "../../control_plane/src/fingerprint/presets";
import { resolveOsFontFamilies } from "../../control_plane/src/fingerprint/os_font_lists";
import { deriveRuntimeTelemetry } from "../../control_plane/src/fingerprint/runtime_telemetry";
import { resolveScreenGeometry } from "../../control_plane/src/fingerprint/screen_geometry";
import { buildNyxiumLaunchSpec, resolveLaunchWindowBounds } from "../../control_plane/src/runtime/launcher";
import { buildRuntimeConfigMap } from "../../control_plane/src/runtime/profile_runtime_config";

describe("Measured GPU anchors and runtime fingerprint enrichment", () => {
  test("every measured anchor carries complete WebGL precision and WebGPU limit data", () => {
    const expectedAnchors = [
      ["windows-d3d11-intel-79dfeb5b4f99", "intel", "gen-12lp", 16384, 32],
      ["windows-d3d11-nvidia-0947761dfbe9", "nvidia", "ampere", 16384, 32],
      ["windows-d3d11-qualcomm-6388f9914f3f", "qualcomm", "adreno-8xx", 16384, 32],
      ["macos-metal-apple-850a91233555", "apple", "metal-3", 16384, 32],
      ["linux-vulkan-nvidia-adf287b8f0ee", "nvidia", "lovelace", 32768, 64],
    ] as const;

    for (const [anchorId, vendor, architecture, maxTexture, maxCombinedUnits] of expectedAnchors) {
      const anchor = GPU_ANCHOR_PROFILES[anchorId];
      expect(anchor).toBeDefined();
      if (!anchor) continue;
      expect(Object.keys(anchor.webgl.params).length).toBe(52);
      expect(Object.keys(anchor.webgl.precision).length).toBe(12);
      expect(anchor.webgl.params.max_texture_size).toBe(String(maxTexture));
      expect(anchor.webgl.params.max_combined_texture_image_units).toBe(String(maxCombinedUnits));
      expect(anchor.webgl.params.gl_sample).toBe("4");
      expect(anchor.webgl.params.sample_buffers).toBe("1");
      expect(anchor.webgl.params.max_texture_max_anisotropy_ext).toBe("16");
      expect(anchor.webgl.precision.fragment_shader_high_float).toBe("127,23,127");
      expect(anchor.webgl.precision.vertex_shader_low_int).toMatch(/^\d+,\d+,\d+$/);
      expect(anchor.webgl.extensions1.length).toBeGreaterThan(0);
      expect(anchor.webgl.extensions2.split(",")).toContain("EXT_texture_filter_anisotropic");
      expect(anchor.webgpu?.vendor).toBe(vendor);
      expect(anchor.webgpu?.architecture).toBe(architecture);
      expect(anchor.webgpu?.features.split(",").length).toBeGreaterThan(10);
      expect(Object.keys(anchor.webgpu?.limits ?? {}).length).toBe(36);
    }
  });

  test("runtime config bridges anchor WebGL/WebGPU data, OS fonts, geometry, and telemetry", () => {
    const intel = CHROMIUM_GPU_ANCHORS["windows-intel"];
    const intelProfileBase = createNyxiumProfilePreset({
      id: "anchor_win_intel",
      name: "Anchor Win Intel",
      os: "windows",
      countryCode: "US",
      seed: "anchor-win-intel-seed",
    });
    const intelProfile = {
      ...intelProfileBase,
      fingerprint: {
        ...intelProfileBase.fingerprint,
        gpuAnchor: intel?.anchorId ?? "",
        webglVendor: intel?.webglVendor ?? "",
        webglRenderer: intel?.webglRenderer ?? "",
        screen: { width: 1920, height: 1080, colorDepth: 24, deviceScaleFactor: 1 },
      },
    };
    const intelCfg = buildRuntimeConfigMap(intelProfile);
    const intelAnchor = GPU_ANCHOR_PROFILES[intelProfile.fingerprint.gpuAnchor];
    expect(intelAnchor).toBeDefined();
    expect(intelCfg["nyx_core.webgl.webgl_param.max_texture_size"]).toBe("16384");
    expect(intelCfg["nyx_core.webgl.webgl_param.fragment_shader_high_float"]).toBe("127,23,127");
    expect(intelCfg["nyx_core.webgl.webgl_param.sample_buffers"]).toBe("1");
    expect(intelCfg["nyx_core.webgl.webgl_param.webgl_extension"]).toBe(
      intelAnchor?.webgl.extensions1 ?? ""
    );
    expect(intelCfg["nyx_core.webgl.webgl_param.webgl_extension_2"]).toBe(
      intelAnchor?.webgl.extensions2 ?? ""
    );
    expect(intelCfg["nyx_core.webgpu.vendor"]).toBe("intel");
    expect(intelCfg["nyx_core.webgpu.architecture"]).toBe("gen-12lp");
    expect(intelCfg["nyx_core.webgpu.features"]).toBe(intelAnchor?.webgpu?.features ?? "");
    expect(intelCfg["nyx_core.webgpu.param.maxTextureDimension2D"]).toBe(
      intelAnchor?.webgpu?.limits.maxTextureDimension2D ?? ""
    );
    expect(intelCfg["nyx_core.fonts"]).toBeUndefined();
    expect(intelCfg["nyx_core.navigator.screen.avail_top"]).toBe("0");
    expect(intelCfg["nyx_core.navigator.screen.avail_height"]).toBe("1032");

    const macProfile = createNyxiumProfilePreset({
      id: "anchor_mac_apple",
      name: "Anchor Mac Apple",
      os: "macos",
      countryCode: "US",
      seed: "anchor-mac-apple-seed",
    });
    const macCfg = buildRuntimeConfigMap(macProfile);
    expect(macCfg["nyx_core.webgpu.vendor"]).toBe("apple");
    expect(macCfg["nyx_core.webgpu.architecture"]).toBe("metal-3");
    const macFonts = (macCfg["nyx_core.fonts"] ?? "").split(",");
    expect(macFonts).toContain("SF Pro Text");
    expect(macFonts).toContain("Helvetica Neue");
    expect(macFonts).not.toContain("Segoe UI");
    expect(macFonts).not.toContain("Arial Unicode MS");
    expect(macCfg["nyx_core.navigator.screen.avail_top"]).toBe("25");
    expect(macCfg["nyx_core.navigator.screen.avail_height"]).toBe(
      String(macProfile.fingerprint.screen.height - 89)
    );

    const linuxProfile = createNyxiumProfilePreset({
      id: "anchor_linux_nvidia",
      name: "Anchor Linux NVIDIA",
      os: "linux",
      countryCode: "US",
      seed: "anchor-linux-nvidia-seed",
    });
    const linuxCfg = buildRuntimeConfigMap(linuxProfile);
    expect(linuxCfg["nyx_core.webgpu.vendor"]).toBe("nvidia");
    expect(linuxCfg["nyx_core.webgpu.architecture"]).toBe("lovelace");
    const linuxFonts = (linuxCfg["nyx_core.fonts"] ?? "").split(",");
    expect(linuxFonts).toContain("Ubuntu");
    expect(linuxFonts).toContain("DejaVu Sans");
    expect(linuxFonts).toContain("Liberation Sans");
    expect(linuxCfg["nyx_core.navigator.screen.avail_top"]).toBe("27");
    expect(linuxCfg["nyx_core.navigator.screen.avail_height"]).toBe(
      String(linuxProfile.fingerprint.screen.height - 67)
    );

    const hostProfile = createNyxiumProfilePreset({
      id: "anchor_host_gpu",
      name: "Anchor Host GPU",
      os: "windows",
      countryCode: "US",
      seed: "anchor-host-gpu-seed",
      useHostGpu: true,
    });
    expect(hostProfile.fingerprint.gpuAnchor).toBe("host");
    const hostCfg = buildRuntimeConfigMap(hostProfile);
    expect(hostCfg["nyx_core.webgl.webgl_param.max_texture_size"]).toBeUndefined();
    expect(hostCfg["nyx_core.webgl.webgl_param.webgl_extension"]).toBeUndefined();
    expect(hostCfg["nyx_core.webgpu.features"]).toBeUndefined();
    expect(hostCfg["nyx_core.webgpu.vendor"]).toBeDefined();

    for (const cfg of [intelCfg, macCfg]) {
      expect(cfg["nyx_core.value.battery.charging"]).toBe("0");
      expect(cfg["nyx_core.value.battery.charging_time"]).toBe("Infinity");
      expect(Number(cfg["nyx_core.value.battery.level"]) >= 0.3).toBe(true);
      expect(Number(cfg["nyx_core.value.battery.level"]) <= 1).toBe(true);
      expect(Number(cfg["nyx_core.value.battery.discharging_time"])).toBeGreaterThan(0);
    }
    // Discrete desktop GPU anchors (NVIDIA RTX) report AC desktop power rather than draining battery
    expect(linuxCfg["nyx_core.value.battery.charging"]).toBe("1");
    expect(linuxCfg["nyx_core.value.battery.level"]).toBe("1");
    expect(linuxCfg["nyx_core.value.battery.charging_time"]).toBe("0");
    expect(linuxCfg["nyx_core.value.battery.discharging_time"]).toBe("Infinity");

    for (const cfg of [intelCfg, macCfg, linuxCfg]) {
      expect(cfg["nyx_core.network.effective_type"]).toBe("4g");
      expect(cfg["nyx_core.network.save_data"]).toBe("false");
      expect(Number(cfg["nyx_core.network.downlink"]) <= 10).toBe(true);
      expect(cfg["nyx_core.network.type"]).toBeUndefined();
      expect(cfg["nyx_core.network.downlinkmax"]).toBeUndefined();
      expect(cfg["nyx_core.ssl.ja4_profile"]).toBe("chrome");
      expect(cfg["nyx_core.h2.profile"]).toBe("chrome");
      expect(cfg["nyx_core.registry.machine_id"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(cfg["nyx_core.registry.mac_address"]).toMatch(/^[0-9a-f][26ae](:[0-9a-f]{2}){5}$/);
    }
  });

  test("telemetry derivation is deterministic, plausible, and seed-dependent", () => {
    const first = deriveRuntimeTelemetry("telemetry-seed-a", 424242);
    const second = deriveRuntimeTelemetry("telemetry-seed-a", 424242);
    expect(second).toEqual(first);
    expect(first.battery.charging).toBe(false);
    expect(first.battery.chargingTime).toBe(Infinity);
    expect(first.battery.level >= 0.3).toBe(true);
    expect(first.battery.level <= 1).toBe(true);
    expect(first.battery.dischargingTime >= 600).toBe(true);
    expect(first.battery.dischargingTime % 60).toBe(0);
    expect([50, 100, 150]).toContain(first.network.rtt);
    for (let i = 0; i < 50; i += 1) {
      const sample = deriveRuntimeTelemetry(`rtt-spec-seed-${i}`, 1000 + i);
      expect(sample.network.rtt % 50).toBe(0);
      expect(sample.network.rtt <= 150).toBe(true);
    }
    expect(detectCountryCodeForTimezone("Asia/Ho_Chi_Minh")).toBe("VN");
    expect(detectCountryCodeForTimezone("Asia/Saigon")).toBe("VN");
    expect(detectCountryCodeForTimezone("America/New_York")).toBe("US");
    expect(detectCountryCodeForTimezone("Unknown/Nowhere")).toBeUndefined();
    expect(first.network.downlink >= 1.5).toBe(true);
    expect(first.network.downlink <= 10).toBe(true);
    expect(Math.abs(Math.round(first.network.downlink * 20) - first.network.downlink * 20)).toBeLessThan(1e-9);
    expect(first.network.effectiveType).toBe("4g");
    expect(deriveRuntimeTelemetry("telemetry-seed-b", 777)).not.toEqual(first);
  });

  test("OS font lists are unique and resolve only for macOS and Linux spoof targets", () => {
    expect(resolveOsFontFamilies("windows")).toBeUndefined();
    const macFonts = resolveOsFontFamilies("macos");
    const linuxFonts = resolveOsFontFamilies("linux");
    expect(macFonts?.length).toBeGreaterThan(150);
    expect(linuxFonts?.length).toBeGreaterThan(60);
    for (const list of [macFonts, linuxFonts]) {
      if (!list) continue;
      expect(new Set(list).size).toBe(list.length);
      expect(list.every((name) => name.trim() === name && name.length > 0)).toBe(true);
    }
    expect(macFonts).toContain("SF Pro Text");
    expect(macFonts).toContain("Apple Color Emoji");
    expect(linuxFonts).toContain("Ubuntu");
    expect(linuxFonts).toContain("DejaVu Sans Mono");
    expect(linuxFonts).toContain("Noto Sans");
  });

  test("screen geometry and deterministic window bounds fit the spoofed work area", () => {
    expect(resolveScreenGeometry({ width: 1920, height: 1080, colorDepth: 24, deviceScaleFactor: 1 }, "windows")).toEqual({
      width: 1920,
      height: 1080,
      availLeft: 0,
      availTop: 0,
      availWidth: 1920,
      availHeight: 1032,
    });
    expect(resolveScreenGeometry({ width: 1470, height: 956, colorDepth: 24, deviceScaleFactor: 2 }, "macos")).toEqual({
      width: 1470,
      height: 956,
      availLeft: 0,
      availTop: 25,
      availWidth: 1470,
      availHeight: 867,
    });
    expect(resolveScreenGeometry({ width: 1920, height: 1080, colorDepth: 24, deviceScaleFactor: 1 }, "linux")).toEqual({
      width: 1920,
      height: 1080,
      availLeft: 0,
      availTop: 27,
      availWidth: 1920,
      availHeight: 1013,
    });
    expect(
      resolveScreenGeometry({ width: 320, height: 240, colorDepth: 24, deviceScaleFactor: 1 }, "macos")
        .availHeight >= 160
    ).toBe(true);

    const presetBase = createNyxiumProfilePreset({
      id: "window_bounds_mac",
      name: "Window Bounds Mac",
      os: "macos",
      countryCode: "US",
      seed: "window-bounds-seed-mac",
    });
    const macProfile = {
      ...presetBase,
      fingerprint: {
        ...presetBase.fingerprint,
        screen: { width: 1470, height: 956, colorDepth: 24, deviceScaleFactor: 2 },
      },
    };
    const bounds = resolveLaunchWindowBounds(macProfile);
    expect(resolveLaunchWindowBounds(macProfile)).toEqual(bounds);
    expect(bounds.width % 2).toBe(0);
    expect(bounds.height % 2).toBe(0);
    expect(bounds.width <= 1470 - 24).toBe(true);
    expect(bounds.height <= 867 - 24).toBe(true);
    expect(bounds.x >= 0).toBe(true);
    expect(bounds.x + bounds.width <= 1470).toBe(true);
    expect(bounds.y >= 25).toBe(true);
    expect(bounds.y + bounds.height <= 25 + 867).toBe(true);
    expect(bounds.width >= 820).toBe(true);
    expect(bounds.height >= 540).toBe(true);

    const otherProfile = createNyxiumProfilePreset({
      id: "window_bounds_win",
      name: "Window Bounds Win",
      os: "windows",
      countryCode: "US",
      seed: "window-bounds-seed-win",
    });
    expect(resolveLaunchWindowBounds(otherProfile)).not.toEqual(bounds);

    const spec = buildNyxiumLaunchSpec(macProfile, {
      userDataRoot: path.join(os.tmpdir(), "nyx-window-bounds-test"),
      ipcPort: 41234,
      ipcToken: "nyx-window-bounds-ipc-token-32chars",
    });
    expect(spec.args).toContain(`--window-size=${bounds.width},${bounds.height}`);
    expect(spec.args).toContain(`--window-position=${bounds.x},${bounds.y}`);
  });
});
