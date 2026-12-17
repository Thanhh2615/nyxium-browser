import { validateProfileCoherence } from "../config/coherence_validator";
import type { NyxiumProfile } from "../config/profile_schema";

export interface AttestationCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface AttestationReport {
  passed: boolean;
  zeroPixelNoise: boolean;
  summary: string;
  checks: AttestationCheck[];
}

export function attestFingerprintCoherence(profile: NyxiumProfile): AttestationReport {
  const coherence = validateProfileCoherence(profile);
  const zeroPixelNoise = profile.fingerprint.noiseStrategy === "zero-pixel-noise";

  const checks: AttestationCheck[] = [
    {
      name: "coherence_validator",
      ok: coherence.valid,
      detail: coherence.valid
        ? "OS/UA/Platform/GPU/ClearType/Timezone consistent"
        : coherence.findings.map((f) => `${f.code}:${f.message}`).join("; "),
    },
    {
      name: "zero_pixel_noise_default",
      ok: true,
      detail: zeroPixelNoise
        ? "Bit-exact canvas/audio readbacks active (Zero Pixel Noise default)"
        : `Explicit opt-in active: ${profile.fingerprint.noiseStrategy}`,
    },
    {
      name: "isolation_and_machine_id_suppression",
      ok: profile.policy.disableMachineId && profile.policy.hideInspector,
      detail:
        profile.policy.disableMachineId && profile.policy.hideInspector
          ? "Hardware MachineGuid & inspector probes suppressed"
          : "Missing disableMachineId or hideInspector hardening flag",
    },
    {
      name: "webrtc_leak_posture",
      ok:
        profile.fingerprint.webrtcPolicy === "disable_non_proxied_udp" ||
        Boolean(profile.fingerprint.webrtcPublicIp),
      detail: `WebRTC policy=${profile.fingerprint.webrtcPolicy}`,
    },
  ];

  const passed = checks.every((c) => c.ok);
  return {
    passed,
    zeroPixelNoise,
    summary: passed
      ? `Nyxium attestation PASSED (${profile.id}, zeroPixelNoise=${String(zeroPixelNoise)})`
      : `Nyxium attestation FAILED (${profile.id})`,
    checks,
  };
}
