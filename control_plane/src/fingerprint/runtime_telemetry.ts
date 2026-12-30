import { createMulberry32 } from "./real_variation";

export interface RuntimeBatteryTelemetry {
  level: number;
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
}

export interface RuntimeNetworkTelemetry {
  rtt: number;
  downlink: number;
  effectiveType: "4g";
  saveData: boolean;
}

export interface RuntimeTelemetry {
  battery: RuntimeBatteryTelemetry;
  network: RuntimeNetworkTelemetry;
}

// Chromium NetworkQualityEstimator quantizes RTT to multiples of 50ms.
const RTT_BUCKETS = [50, 50, 50, 50, 100, 100, 150] as const;

function isDiscreteDesktopGpuAnchor(gpuAnchor?: string): boolean {
  if (!gpuAnchor) return false;
  const low = gpuAnchor.toLowerCase();
  return low.includes("nvidia") || low.includes("radeon");
}

export function deriveRuntimeTelemetry(
  seed: string,
  fingerprintSeed: number,
  gpuAnchor?: string
): RuntimeTelemetry {
  const rand = createMulberry32(`${seed}:${fingerprintSeed}:telemetry`);
  const level = Number((0.36 + rand() * 0.58).toFixed(2));
  const dischargeScale = 0.5 + rand() * 0.9;
  const dischargingTime = Math.max(
    600,
    Math.round((level * 28800 * dischargeScale) / 60) * 60
  );
  const rtt = RTT_BUCKETS[Math.min(Math.floor(rand() * RTT_BUCKETS.length), RTT_BUCKETS.length - 1)] ?? 50;
  // Chromium NetworkQualityEstimator caps downlink at 10 Mbps and quantizes to 0.05 Mbps buckets.
  const downlink = Math.min(10, Math.max(1.5, Math.round((1.5 + Math.pow(rand(), 1.35) * 8.5) * 20) / 20));
  const battery: RuntimeBatteryTelemetry = isDiscreteDesktopGpuAnchor(gpuAnchor)
    ? {
        level: 1,
        charging: true,
        chargingTime: 0,
        dischargingTime: Infinity,
      }
    : {
        level,
        charging: false,
        chargingTime: Infinity,
        dischargingTime,
      };
  return {
    battery,
    network: {
      rtt,
      downlink,
      effectiveType: "4g",
      saveData: false,
    },
  };
}
