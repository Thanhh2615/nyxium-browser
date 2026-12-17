import type { CpuArch, OsType, ScreenSpec, TextVariationBucket } from "../config/profile_schema";

export const CORE_COUNTS = [8, 8, 8, 12, 12, 12, 16, 16, 20, 24] as const;

export const TEXT_BUCKETS: Record<OsType, readonly TextVariationBucket[]> = {
  linux: [
    { id: "linux-slight-gray", weight: 16, fontHinting: "hintslight", subpixelRendering: "none" },
    { id: "linux-slight-rgb", weight: 14, fontHinting: "hintslight", subpixelRendering: "rgb" },
    { id: "linux-full-gray", weight: 13, fontHinting: "hintfull", subpixelRendering: "none" },
    { id: "linux-full-rgb", weight: 13, fontHinting: "hintfull", subpixelRendering: "rgb" },
    { id: "linux-none-gray", weight: 14, fontHinting: "hintnone", subpixelRendering: "none" },
    { id: "linux-none-rgb", weight: 12, fontHinting: "hintnone", subpixelRendering: "rgb" },
    { id: "linux-medium-gray", weight: 18, fontHinting: "hintmedium", subpixelRendering: "none" },
  ],
  windows: [
    { id: "windows-system", weight: 25, fontHinting: "system", subpixelRendering: "rgb" },
    {
      id: "windows-g18-c0",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 1.8,
      clearTypeContrast: 0,
    },
    {
      id: "windows-g18-c50",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 1.8,
      clearTypeContrast: 0.5,
    },
    {
      id: "windows-g18-c100",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 1.8,
      clearTypeContrast: 1,
    },
    {
      id: "windows-g22-c0",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 2.2,
      clearTypeContrast: 0,
    },
    {
      id: "windows-g22-c50",
      weight: 13,
      fontHinting: "cleartype",
      subpixelRendering: "rgb",
      clearTypeGamma: 2.2,
      clearTypeContrast: 0.5,
    },
  ],
  macos: [],
};

export interface ChromiumGpuAnchor {
  key: string;
  anchorId: string;
  os: OsType | "host";
  cpuArch: CpuArch | "any";
  webglVendor: string;
  webglRenderer: string;
}

const ANCHOR_WIN_INTEL: ChromiumGpuAnchor = {
  key: "windows-intel",
  anchorId: "windows-d3d11-intel-79dfeb5b4f99",
  os: "windows",
  cpuArch: "x64",
  webglVendor: "Google Inc. (Intel)",
  webglRenderer:
    "ANGLE (Intel, Intel(R) UHD Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
};
const ANCHOR_WIN_NVIDIA: ChromiumGpuAnchor = {
  key: "windows-nvidia",
  anchorId: "windows-d3d11-nvidia-0947761dfbe9",
  os: "windows",
  cpuArch: "x64",
  webglVendor: "Google Inc. (NVIDIA)",
  webglRenderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
};
const ANCHOR_WIN_QUALCOMM: ChromiumGpuAnchor = {
  key: "windows-qualcomm",
  anchorId: "windows-d3d11-qualcomm-6388f9914f3f",
  os: "windows",
  cpuArch: "arm64",
  webglVendor: "Google Inc. (Qualcomm)",
  webglRenderer:
    "ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)",
};
const ANCHOR_MAC_APPLE: ChromiumGpuAnchor = {
  key: "macos-apple",
  anchorId: "macos-metal-apple-850a91233555",
  os: "macos",
  cpuArch: "arm64",
  webglVendor: "Google Inc. (Apple)",
  webglRenderer: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
};
const ANCHOR_LIN_NVIDIA: ChromiumGpuAnchor = {
  key: "linux-nvidia",
  anchorId: "linux-vulkan-nvidia-adf287b8f0ee",
  os: "linux",
  cpuArch: "x64",
  webglVendor: "Google Inc. (NVIDIA)",
  webglRenderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Vulkan 1.3.280, Vulkan)",
};
const ANCHOR_HOST: ChromiumGpuAnchor = {
  key: "host",
  anchorId: "host",
  os: "host",
  cpuArch: "any",
  webglVendor: "Google Inc. (Host)",
  webglRenderer: "ANGLE (Host, Host GPU Adapter, Native)",
};

export const CHROMIUM_GPU_ANCHORS: Record<string, ChromiumGpuAnchor> = {
  "windows-intel": ANCHOR_WIN_INTEL,
  "windows-nvidia": ANCHOR_WIN_NVIDIA,
  "windows-qualcomm": ANCHOR_WIN_QUALCOMM,
  "macos-apple": ANCHOR_MAC_APPLE,
  "linux-nvidia": ANCHOR_LIN_NVIDIA,
  host: ANCHOR_HOST,
};

export function fnv1a32NonZero(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash === 0 ? 1 : hash;
}

export function createMulberry32(seedStr: string): () => number {
  let state = fnv1a32NonZero(seedStr);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function selectTextVariationBucket(
  os: OsType,
  seed: string
): TextVariationBucket | undefined {
  const pool = TEXT_BUCKETS[os];
  if (pool.length === 0) return undefined;
  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
  const rand = createMulberry32(`${seed}:text:${os}`);
  let cursor = rand() * totalWeight;
  for (const item of pool) {
    cursor -= item.weight;
    if (cursor < 0) return { ...item };
  }
  const fallback = pool[pool.length - 1];
  return fallback !== undefined ? { ...fallback } : undefined;
}

const DEFAULT_SCREEN: ScreenSpec = { width: 1920, height: 1080, colorDepth: 24, deviceScaleFactor: 1 };

const SCREEN_POOL: readonly ScreenSpec[] = [
  DEFAULT_SCREEN,
  { width: 2560, height: 1440, colorDepth: 24, deviceScaleFactor: 1 },
  { width: 1536, height: 864, colorDepth: 24, deviceScaleFactor: 1.25 },
  { width: 1440, height: 900, colorDepth: 24, deviceScaleFactor: 2 },
];

export interface DerivedHardwareVariation {
  cpuCores: number;
  deviceMemoryGb: number;
  gpuAnchor: string;
  webglVendor: string;
  webglRenderer: string;
  textVariation?: TextVariationBucket | undefined;
  screen: ScreenSpec;
}

export function deriveHardwareVariation(
  seed: string,
  os: OsType,
  options?: { cpuArch?: CpuArch | undefined; useHostGpu?: boolean | undefined }
): DerivedHardwareVariation {
  const rand = createMulberry32(`${seed}:hw:${os}`);
  const coreIdx = Math.min(Math.floor(rand() * CORE_COUNTS.length), CORE_COUNTS.length - 1);
  const cpuCores = CORE_COUNTS[coreIdx] ?? 8;
  const deviceMemoryGb = cpuCores >= 16 ? 16 : 8;

  let anchor: ChromiumGpuAnchor = ANCHOR_WIN_INTEL;
  if (options?.useHostGpu) {
    anchor = ANCHOR_HOST;
  } else if (os === "macos") {
    anchor = ANCHOR_MAC_APPLE;
  } else if (os === "linux") {
    anchor = ANCHOR_LIN_NVIDIA;
  } else if (options?.cpuArch === "arm64") {
    anchor = ANCHOR_WIN_QUALCOMM;
  } else {
    anchor = rand() < 0.55 ? ANCHOR_WIN_INTEL : ANCHOR_WIN_NVIDIA;
  }

  const screenIdx =
    os === "macos"
      ? 3
      : Math.min(Math.floor(rand() * 3), SCREEN_POOL.length - 1);
  const screen = SCREEN_POOL[screenIdx] ?? DEFAULT_SCREEN;
  const textVariation = selectTextVariationBucket(os, seed);

  return {
    cpuCores,
    deviceMemoryGb,
    gpuAnchor: anchor.anchorId,
    webglVendor: anchor.webglVendor,
    webglRenderer: anchor.webglRenderer,
    ...(textVariation !== undefined ? { textVariation } : {}),
    screen: { ...screen },
  };
}
