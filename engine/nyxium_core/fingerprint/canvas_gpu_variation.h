#ifndef NYXIUM_CORE_FINGERPRINT_CANVAS_GPU_VARIATION_H_
#define NYXIUM_CORE_FINGERPRINT_CANVAS_GPU_VARIATION_H_

#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::fp {

enum class NoiseStrategy {
  kZeroPixelNoise,
  kNoisePro,
  kNoiseBrave,
};

struct CanvasBufferResult {
  std::vector<uint8_t> rgba;
  size_t modified_pixels = 0;
  bool noise_applied = false;
};

struct GpuProfileSpec {
  std::string anchor_id;
  std::string vendor;
  std::string renderer;
  std::string architecture;
  std::array<int, 2> shader_int_prec{0, 0};
  std::array<int, 2> shader_float_prec{0, 0};
  std::vector<std::pair<std::string, std::string>> webgl_params;
  std::vector<std::pair<std::string, uint64_t>> webgpu_limits;
};

NoiseStrategy ResolveNoiseStrategy(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx);

CanvasBufferResult ProcessCanvasReadback(const base::ScopedProfileStorage& storage,
                                         const base::ContextScope& ctx,
                                         int width,
                                         int height,
                                         const std::vector<uint8_t>& input_rgba,
                                         std::string_view seed_override = "");

GpuProfileSpec ResolveGpuProfile(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx,
                                 std::string_view os);

}  // namespace nyxium::fp

#endif  // NYXIUM_CORE_FINGERPRINT_CANVAS_GPU_VARIATION_H_
