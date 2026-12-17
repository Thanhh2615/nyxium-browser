#include "nyxium_core/fingerprint/audio_clientrects_preset.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cmath>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/fingerprint/canvas_gpu_variation.h"

namespace nyxium::fp {
namespace {

constexpr std::array<int, 7> kAudioNoiseFactors = {30, 84, 193, 500, 720, 839, 1100};
constexpr double kAudioUnitScale = 1.1920928955078125e-07;

}  // namespace

AudioContextPreset ResolveAudioPreset(const base::ScopedProfileStorage& storage,
                                      const base::ContextScope& ctx,
                                      std::string_view os,
                                      std::string_view seed) {
  AudioContextPreset preset;
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  if (low_os == "macos" || low_os == "darwin") {
    preset.sample_rate = 48000U;
    preset.base_latency = 0.005333;
    preset.output_latency = 0.010667;
    preset.max_channel_count = 2U;
  } else if (low_os == "linux") {
    preset.sample_rate = 48000U;
    preset.base_latency = 0.01;
    preset.output_latency = 0.025;
    preset.max_channel_count = 2U;
  } else if (low_os == "android") {
    preset.sample_rate = 48000U;
    preset.base_latency = 0.02;
    preset.output_latency = 0.04;
    preset.max_channel_count = 2U;
  } else {
    preset.sample_rate = 48000U;
    preset.base_latency = 0.01;
    preset.output_latency = 0.02;
    preset.max_channel_count = 2U;
  }

  if (ResolveNoiseStrategy(storage, ctx) == NoiseStrategy::kZeroPixelNoise) {
    preset.f32_channel_delta = 0.0;
    return preset;
  }

  std::string eff_seed = std::string(seed);
  if (eff_seed.empty()) {
    eff_seed = storage.GetString(ctx, "nyx.audio.seed", "");
  }
  const size_t idx = eff_seed.empty() ? 2U : (base::Fnv1a32(eff_seed) % kAudioNoiseFactors.size());
  preset.f32_channel_delta = static_cast<double>(kAudioNoiseFactors[idx]) * kAudioUnitScale;
  return preset;
}

void ApplyAudioBufferPostProcess(const AudioContextPreset& preset, std::vector<float>& samples) {
  if (preset.f32_channel_delta == 0.0) {
    return;
  }
  for (float& s : samples) {
    if (!std::isfinite(s)) continue;
    const double shifted = static_cast<double>(s) + preset.f32_channel_delta;
    s = static_cast<float>(std::clamp(shifted, -1.0, 1.0));
  }
}

DomRect NormalizeClientRect(const base::ScopedProfileStorage& storage,
                            const base::ContextScope& ctx,
                            double x,
                            double y,
                            double w,
                            double h,
                            double device_pixel_ratio,
                            std::string_view seed) {
  DomRect r;
  if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(w) || !std::isfinite(h)) {
    return r;
  }
  if (ResolveNoiseStrategy(storage, ctx) == NoiseStrategy::kZeroPixelNoise) {
    // NaturalVariation invariant: preserve exact stock geometry without synthetic distortion.
    r.left = x;
    r.top = y;
    r.width = std::max(0.0, w);
    r.height = std::max(0.0, h);
    r.right = r.left + r.width;
    r.bottom = r.top + r.height;
    return r;
  }

  const double dpr = std::clamp(
      (std::isfinite(device_pixel_ratio) && device_pixel_ratio > 0.0) ? device_pixel_ratio : 1.0,
      0.25, 8.0);
  const double step = 1.0 / (64.0 * dpr);

  std::string eff_seed = std::string(seed);
  if (eff_seed.empty()) {
    eff_seed = storage.GetString(ctx, "nyx.clientrects.seed", ctx.profile_id);
  }
  uint64_t z = (static_cast<uint64_t>(base::Fnv1a32(eff_seed)) << 32U) ^
               (std::bit_cast<uint64_t>(w) ^ (std::bit_cast<uint64_t>(h) << 1U));
  z ^= z >> 29U;
  z *= 0xBF58476D1CE4E5B9ULL;
  const uint64_t mix_x = ((z >> 32U) ^ z) & 7ULL;
  z ^= z >> 29U;
  z *= 0xBF58476D1CE4E5B9ULL;
  const uint64_t mix_y = ((z >> 32U) ^ z) & 7ULL;

  const int step_x = (mix_x < 4ULL) ? (static_cast<int>(mix_x) - 4) : (static_cast<int>(mix_x) - 3);
  const int step_y = (mix_y < 4ULL) ? (static_cast<int>(mix_y) - 4) : (static_cast<int>(mix_y) - 3);
  const auto snap = [step](double val) -> double { return std::round(val / step) * step; };
  const double dx = static_cast<double>(step_x) * step;
  const double dy = static_cast<double>(step_y) * step;
  r.left = snap(x) + dx;
  r.top = snap(y) + dy;
  r.width = std::max(0.0, snap(w) + dx);
  r.height = std::max(0.0, snap(h) + dy);
  r.right = r.left + r.width;
  r.bottom = r.top + r.height;
  return r;
}

}  // namespace nyxium::fp
