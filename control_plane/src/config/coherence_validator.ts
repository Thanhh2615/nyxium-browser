import { validateIanaTimezone } from "./locale_tzdata";
import { assertSafeProfileId } from "./profile_id";
import type { NyxiumProfile } from "./profile_schema";

export interface CoherenceFinding {
  code: string;
  severity: "error" | "warn";
  message: string;
}

export interface CoherenceReport {
  valid: boolean;
  findings: CoherenceFinding[];
}

export function validateProfileCoherence(profile: NyxiumProfile): CoherenceReport {
  const findings: CoherenceFinding[] = [];
  const fp = profile.fingerprint;

  try {
    assertSafeProfileId(profile.id);
  } catch (err) {
    findings.push({
      code: "UNSAFE_PROFILE_ID",
      severity: "error",
      message: err instanceof Error ? err.message : "Invalid profile ID",
    });
  }

  // 1. OS vs User-Agent & navigator.platform coherence
  const ua = fp.userAgent;
  const uaWin = ua.includes("Windows NT");
  const uaMac = ua.includes("Macintosh");
  const uaLin = ua.includes("Linux");

  const uaChromeMajor = ua.match(/\bChrome\/(\d+)\./)?.[1];
  const engineMajor = profile.engineVersion.match(/^(\d+)\./)?.[1];
  if (uaChromeMajor && engineMajor && uaChromeMajor !== engineMajor) {
    findings.push({
      code: "UA_ENGINE_VERSION_DRIFT",
      severity: "warn",
      message: `User-Agent Chrome/${uaChromeMajor} drifts from engineVersion ${profile.engineVersion}`,
    });
  }

  if (
    (fp.os === "windows" && (uaMac || uaLin || !uaWin)) ||
    (fp.os === "macos" && (uaWin || uaLin || !uaMac)) ||
    (fp.os === "linux" && (uaWin || uaMac || !uaLin))
  ) {
    findings.push({
      code: "UA_OS_MISMATCH",
      severity: "error",
      message: `OS "${fp.os}" contradicts userAgent "${ua}"`,
    });
  }

  if (
    (fp.os === "windows" && fp.platform !== "Win32") ||
    (fp.os === "macos" && fp.platform !== "MacIntel") ||
    (fp.os === "linux" && !fp.platform.startsWith("Linux"))
  ) {
    findings.push({
      code: "PLATFORM_OS_MISMATCH",
      severity: "error",
      message: `OS "${fp.os}" contradicts navigator.platform "${fp.platform}"`,
    });
  }

  // 2. OS vs GPU Anchor coherence
  if (fp.gpuAnchor !== "host") {
    const isWinGpu = fp.gpuAnchor.startsWith("windows-");
    const isMacGpu = fp.gpuAnchor.startsWith("macos-");
    const isLinGpu = fp.gpuAnchor.startsWith("linux-");
    if (
      (fp.os === "windows" && !isWinGpu) ||
      (fp.os === "macos" && !isMacGpu) ||
      (fp.os === "linux" && !isLinGpu)
    ) {
      findings.push({
        code: "GPU_OS_MISMATCH",
        severity: "error",
        message: `OS "${fp.os}" cannot pair with cross-OS GPU anchor "${fp.gpuAnchor}"`,
      });
    }
    if (fp.gpuAnchor.includes("qualcomm") && fp.cpuArch !== "arm64") {
      findings.push({
        code: "ARCH_GPU_MISMATCH",
        severity: "error",
        message: "Qualcomm Adreno GPU anchor requires arm64 cpuArch",
      });
    }
    if (fp.os === "macos" && fp.gpuAnchor.includes("apple") && fp.cpuArch !== "arm64") {
      findings.push({
        code: "MAC_APPLE_GPU_ARCH_WARN",
        severity: "warn",
        message: "Apple Metal M-series anchor typically pairs with arm64 architecture",
      });
    }
  }

  // 3. Windows ClearType invariant: g2.2/c1.0 excluded on Windows, and non-Windows must never carry ClearType/Windows buckets
  if (fp.textVariation !== undefined) {
    if (fp.os === "macos") {
      findings.push({
        code: "MACOS_TEXT_BUCKET_FORBIDDEN",
        severity: "error",
        message: "macOS uses native CoreText rendering and must omit synthetic textVariation",
      });
    }
    if (
      (fp.os !== "windows" &&
        (fp.textVariation.id.startsWith("windows-") ||
          fp.textVariation.fontHinting === "cleartype" ||
          fp.textVariation.clearTypeGamma !== undefined ||
          fp.textVariation.clearTypeContrast !== undefined)) ||
      (fp.os === "windows" && fp.textVariation.id.startsWith("linux-"))
    ) {
      findings.push({
        code: "CROSS_OS_TEXT_BUCKET",
        severity: "error",
        message: `OS "${fp.os}" cannot use cross-OS text rendering bucket "${fp.textVariation.id}"`,
      });
    }
    if (
      fp.textVariation.id === "windows-g22-c100" ||
      (fp.textVariation.clearTypeGamma === 2.2 && fp.textVariation.clearTypeContrast === 1.0)
    ) {
      findings.push({
        code: "FORBIDDEN_CLEARTYPE_COMBINATION",
        severity: "error",
        message: "Windows ClearType gamma=2.2 / contrast=1.0 is excluded by hardware parity checks",
      });
    }
  }

  // 3b. Cross-surface TLS JA4 / HTTP2 & font-pack checks
  if (fp.tlsProfile !== undefined) {
    const tlsLow = fp.tlsProfile.toLowerCase();
    if (tlsLow === "safari" && fp.os !== "macos") {
      findings.push({
        code: "TLS_OS_MISMATCH",
        severity: "error",
        message: `Non-Apple OS "${fp.os}" cannot pair with Safari JA4/HTTP2 TLS profile`,
      });
    }
  }
  if (fp.fontPack !== undefined) {
    const packLow = fp.fontPack.toLowerCase();
    if (
      (fp.os === "windows" && (packLow.includes("apple") || packLow.includes("linux"))) ||
      (fp.os === "macos" && (packLow.includes("windows") || packLow.includes("linux"))) ||
      (fp.os === "linux" && (packLow.includes("windows") || packLow.includes("apple")))
    ) {
      findings.push({
        code: "FONTPACK_OS_MISMATCH",
        severity: "error",
        message: `OS "${fp.os}" contradicts font pack "${fp.fontPack}"`,
      });
    }
  }

  // 4. IANA Timezone & Proxy port checks
  if (!validateIanaTimezone(fp.timezoneId)) {
    findings.push({
      code: "INVALID_TIMEZONE",
      severity: "error",
      message: `Invalid IANA timezone "${fp.timezoneId}"`,
    });
  }

  if (profile.proxy !== undefined && (profile.proxy.port < 1 || profile.proxy.port > 65535)) {
    findings.push({
      code: "INVALID_PROXY_PORT",
      severity: "error",
      message: `Invalid proxy port ${profile.proxy.port}`,
    });
  }

  // 5. Advisory warning when pixel noise is explicitly opted in (not zero-pixel-noise default)
  if (fp.noiseStrategy !== "zero-pixel-noise") {
    findings.push({
      code: "PIXEL_NOISE_OPT_IN",
      severity: "warn",
      message: `Profile explicitly opted into "${fp.noiseStrategy}" instead of Zero Pixel Noise default`,
    });
  }

  const hasError = findings.some((f) => f.severity === "error");
  return { valid: !hasError, findings };
}
