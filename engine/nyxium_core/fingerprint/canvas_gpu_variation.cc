#include "nyxium_core/fingerprint/canvas_gpu_variation.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <unordered_set>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"

namespace nyxium::fp {
namespace {

uint64_t SplitMix64(uint64_t x) {
  x += 0x9E3779B97F4A7C15ULL;
  x = (x ^ (x >> 30U)) * 0xBF58476D1CE4E5B9ULL;
  x = (x ^ (x >> 27U)) * 0x94D049BB133111EBULL;
  return x ^ (x >> 31U);
}

uint64_t StepLfsr64(uint64_t s) {
  if (s == 0ULL) s = 0x85EBCA6B12345679ULL;
  return (s >> 1U) | (((s << 62U) ^ (s << 61U)) & 0xC000000000000000ULL);
}

uint8_t PerturbByte(uint8_t val, int delta, bool positive) {
  const int signed_delta = positive ? delta : -delta;
  const int next = static_cast<int>(val) + signed_delta;
  if (next >= 0 && next <= 255 && next != static_cast<int>(val)) {
    return static_cast<uint8_t>(next);
  }
  const int flip = static_cast<int>(val) - signed_delta;
  return static_cast<uint8_t>(std::clamp(flip, 0, 255));
}

struct AnchorPreset {
  std::string_view key;
  std::string_view anchor_id;
  std::string_view os_prefix;
  std::string_view vendor;
  std::string_view renderer;
  std::string_view architecture;
};

constexpr std::array<AnchorPreset, 6> kGpuAnchors = {{
    {"windows-intel", "windows-d3d11-intel-79dfeb5b4f99", "windows",
     "Google Inc. (Intel)",
     "ANGLE (Intel, Intel(R) UHD Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
     "gen-12lp"},
    {"windows-nvidia", "windows-d3d11-nvidia-0947761dfbe9", "windows",
     "Google Inc. (NVIDIA)",
     "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
     "ampere"},
    {"windows-qualcomm", "windows-d3d11-qualcomm-6388f9914f3f", "windows",
     "Google Inc. (Qualcomm)",
     "ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)",
     "adreno-x1"},
    {"macos-apple", "macos-metal-apple-850a91233555", "macos",
     "Google Inc. (Apple)",
     "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
     "apple-m2"},
    {"linux-nvidia", "linux-vulkan-nvidia-adf287b8f0ee", "linux",
     "Google Inc. (NVIDIA)",
     "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Vulkan 1.3.280, Vulkan)",
     "ampere"},
    {"host", "host", "any",
     "Google Inc. (Host)",
     "ANGLE (Host, Host GPU Adapter, Native)",
     "host"},
}};

constexpr std::array<const char*, 62> kWebGlBaseParamKeys = {
    "webgl_param.MAX_TEXTURE_SIZE",
    "webgl_param.MAX_CUBE_MAP_TEXTURE_SIZE",
    "webgl_param.MAX_RENDERBUFFER_SIZE",
    "webgl_param.MAX_VIEWPORT_DIMS",
    "webgl_param.MAX_VERTEX_ATTRIBS",
    "webgl_param.MAX_VERTEX_UNIFORM_VECTORS",
    "webgl_param.MAX_VARYING_VECTORS",
    "webgl_param.MAX_VERTEX_TEXTURE_IMAGE_UNITS",
    "webgl_param.MAX_TEXTURE_IMAGE_UNITS",
    "webgl_param.MAX_COMBINED_TEXTURE_IMAGE_UNITS",
    "webgl_param.MAX_FRAGMENT_UNIFORM_VECTORS",
    "webgl_param.ALIASED_LINE_WIDTH_RANGE",
    "webgl_param.ALIASED_POINT_SIZE_RANGE",
    "webgl_param.MAX_TEXTURE_MAX_ANISOTROPY_EXT",
    "webgl_param.MAX_3D_TEXTURE_SIZE",
    "webgl_param.MAX_ARRAY_TEXTURE_LAYERS",
    "webgl_param.MAX_COLOR_ATTACHMENTS",
    "webgl_param.MAX_DRAW_BUFFERS",
    "webgl_param.MAX_ELEMENTS_INDICES",
    "webgl_param.MAX_ELEMENTS_VERTICES",
    "webgl_param.MAX_FRAGMENT_INPUT_COMPONENTS",
    "webgl_param.MAX_FRAGMENT_UNIFORM_BLOCKS",
    "webgl_param.MAX_FRAGMENT_UNIFORM_COMPONENTS",
    "webgl_param.MAX_PROGRAM_TEXEL_OFFSET",
    "webgl_param.MIN_PROGRAM_TEXEL_OFFSET",
    "webgl_param.MAX_SAMPLES",
    "webgl_param.MAX_SERVER_WAIT_TIMEOUT",
    "webgl_param.MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS",
    "webgl_param.MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS",
    "webgl_param.MAX_TRANSFORM_FEEDBACK_SEPARATE_COMPONENTS",
    "webgl_param.MAX_UNIFORM_BLOCK_SIZE",
    "webgl_param.MAX_UNIFORM_BUFFER_BINDINGS",
    "webgl_param.MAX_VARYING_COMPONENTS",
    "webgl_param.MAX_VERTEX_OUTPUT_COMPONENTS",
    "webgl_param.MAX_VERTEX_UNIFORM_BLOCKS",
    "webgl_param.MAX_VERTEX_UNIFORM_COMPONENTS",
    "webgl_param.MAX_COMBINED_FRAGMENT_UNIFORM_COMPONENTS",
    "webgl_param.MAX_COMBINED_UNIFORM_BLOCKS",
    "webgl_param.MAX_COMBINED_VERTEX_UNIFORM_COMPONENTS",
    "webgl_param.MAX_ELEMENT_INDEX",
    "webgl_param.UNIFORM_BUFFER_OFFSET_ALIGNMENT",
    "webgl_param.RED_BITS",
    "webgl_param.GREEN_BITS",
    "webgl_param.BLUE_BITS",
    "webgl_param.ALPHA_BITS",
    "webgl_param.DEPTH_BITS",
    "webgl_param.STENCIL_BITS",
    "webgl_param.SUBPIXEL_BITS",
    "webgl_param.SAMPLE_BUFFERS",
    "webgl_param.SAMPLES",
    "webgl_param.MAX_VIEWPORT_WIDTH",
    "webgl_param.MAX_VIEWPORT_HEIGHT",
    "webgl_param.MAX_CLIENT_WAIT_TIMEOUT_WEBGL",
    "webgl_param.MAX_VERTEX_UNIFORM_BLOCKS_W2",
    "webgl_param.MAX_SHADER_STORAGE_BUFFER_BINDINGS",
    "webgl_param.MAX_COMPUTE_WORK_GROUP_INVOCATIONS",
    "webgl_param.MAX_DEBUG_MESSAGE_LENGTH",
    "webgl_param.MAX_LABEL_LENGTH",
    "webgl_param.MAX_CLIP_DISTANCES",
    "webgl_param.MAX_CULL_DISTANCES",
    "webgl_param.VENDOR",
    "webgl_param.RENDERER",
};

constexpr std::array<const char*, 12> kWebGlShaderPrecKeys = {
    "webgl_param.VERTEX_SHADER.LOW_FLOAT",
    "webgl_param.VERTEX_SHADER.MEDIUM_FLOAT",
    "webgl_param.VERTEX_SHADER.HIGH_FLOAT",
    "webgl_param.VERTEX_SHADER.LOW_INT",
    "webgl_param.VERTEX_SHADER.MEDIUM_INT",
    "webgl_param.VERTEX_SHADER.HIGH_INT",
    "webgl_param.FRAGMENT_SHADER.LOW_FLOAT",
    "webgl_param.FRAGMENT_SHADER.MEDIUM_FLOAT",
    "webgl_param.FRAGMENT_SHADER.HIGH_FLOAT",
    "webgl_param.FRAGMENT_SHADER.LOW_INT",
    "webgl_param.FRAGMENT_SHADER.MEDIUM_INT",
    "webgl_param.FRAGMENT_SHADER.HIGH_INT",
};

constexpr std::array<std::pair<const char*, uint64_t>, 36> kDefaultWebGpuLimits = {{
    {"maxTextureDimension1D", 8192ULL},
    {"maxTextureDimension2D", 8192ULL},
    {"maxTextureDimension3D", 2048ULL},
    {"maxTextureArrayLayers", 256ULL},
    {"maxBindGroups", 4ULL},
    {"maxBindGroupsPlusVertexBuffers", 24ULL},
    {"maxBindingsPerBindGroup", 1000ULL},
    {"maxDynamicUniformBuffersPerPipelineLayout", 8ULL},
    {"maxDynamicStorageBuffersPerPipelineLayout", 4ULL},
    {"maxSampledTexturesPerShaderStage", 16ULL},
    {"maxSamplersPerShaderStage", 16ULL},
    {"maxStorageBuffersPerShaderStage", 8ULL},
    {"maxStorageTexturesPerShaderStage", 4ULL},
    {"maxUniformBuffersPerShaderStage", 12ULL},
    {"maxUniformBufferBindingSize", 65536ULL},
    {"maxStorageBufferBindingSize", 134217728ULL},
    {"minUniformBufferOffsetAlignment", 256ULL},
    {"minStorageBufferOffsetAlignment", 256ULL},
    {"maxVertexBuffers", 8ULL},
    {"maxBufferSize", 268435456ULL},
    {"maxVertexAttributes", 16ULL},
    {"maxVertexBufferArrayStride", 2048ULL},
    {"maxInterStageShaderComponents", 60ULL},
    {"maxInterStageShaderVariables", 16ULL},
    {"maxColorAttachments", 8ULL},
    {"maxColorAttachmentBytesPerSample", 32ULL},
    {"maxComputeWorkgroupStorageSize", 16384ULL},
    {"maxComputeInvocationsPerWorkgroup", 256ULL},
    {"maxComputeWorkgroupSizeX", 256ULL},
    {"maxComputeWorkgroupSizeY", 256ULL},
    {"maxComputeWorkgroupSizeZ", 64ULL},
    {"maxComputeWorkgroupsPerDimension", 65535ULL},
    {"maxImmediateSize", 0ULL},
    {"maxStorageBuffersInVertexStage", 8ULL},
    {"maxStorageTexturesInVertexStage", 4ULL},
    {"maxStorageBuffersInFragmentStage", 8ULL},
}};

}  // namespace

NoiseStrategy ResolveNoiseStrategy(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx) {
  const std::string raw = storage.GetString(ctx, "nyx.canvas.noise_strategy", "");
  const std::string low = base::ToLowerAscii(base::TrimAscii(raw));
  if (low == "noise-pro" || low == "noise_pro") {
    return NoiseStrategy::kNoisePro;
  }
  if (low == "noise-brave" || low == "noise_brave") {
    return NoiseStrategy::kNoiseBrave;
  }
  return NoiseStrategy::kZeroPixelNoise;
}

CanvasBufferResult ProcessCanvasReadback(const base::ScopedProfileStorage& storage,
                                         const base::ContextScope& ctx,
                                         int width,
                                         int height,
                                         const std::vector<uint8_t>& input_rgba,
                                         std::string_view seed_override) {
  CanvasBufferResult res;
  res.rgba = input_rgba;
  const NoiseStrategy strategy = ResolveNoiseStrategy(storage, ctx);
  if (strategy == NoiseStrategy::kZeroPixelNoise || width <= 0 || height <= 0) {
    return res;
  }

  const size_t expected_bytes = static_cast<size_t>(width) * static_cast<size_t>(height) * 4U;
  if (res.rgba.size() < expected_bytes) {
    return res;
  }

  std::string seed_str = std::string(seed_override);
  if (seed_str.empty()) {
    seed_str = storage.GetString(ctx, "nyx.canvas.seed", ctx.profile_id);
  }
  const uint64_t seed_hash = base::Fnv1a32(seed_str);
  // Mix width/height asymmetrically `(uint64_t(w) << 32) ^ uint64_t(h)` so
  // `(W, H)` and `(H, W)` never collapse to identical `W + H` pixel coordinates.
  const uint64_t dim_mix =
      (static_cast<uint64_t>(static_cast<uint32_t>(width)) << 32U) ^
      static_cast<uint64_t>(static_cast<uint32_t>(height));

  if (strategy == NoiseStrategy::kNoisePro) {
    const double area = static_cast<double>(width) * static_cast<double>(height);
    const double factor =
        std::clamp(storage.GetDouble(ctx, "nyx.canvas.factor").value_or(1.0), 0.1, 2.0);
    const double scale = std::clamp(std::sqrt(area) * 0.00390625, 0.1, 0.5);
    const long long raw_count = std::llround(area * 0.001 * scale * factor);
    const size_t total_pixels = static_cast<size_t>(width) * static_cast<size_t>(height);
    const size_t target_count =
        std::min(total_pixels, static_cast<size_t>(std::clamp(raw_count, 5LL, 50LL)));
    const int rgb_delta = static_cast<int>(std::max(2LL, std::llround(3.0 * factor)));

    std::unordered_set<uint64_t> used;
    used.reserve(target_count * 2U);
    uint64_t state = SplitMix64(seed_hash ^ dim_mix);
    size_t attempts = 0;
    const size_t max_attempts = target_count * 16U + 32U;

    while (used.size() < target_count && attempts < max_attempts) {
      ++attempts;
      state = SplitMix64(state);
      const int x = static_cast<int>(state % static_cast<uint64_t>(width));
      const int y = static_cast<int>((state >> 21U) % static_cast<uint64_t>(height));
      const uint64_t coord_key = (static_cast<uint64_t>(static_cast<uint32_t>(y)) << 32U) |
                                 static_cast<uint64_t>(static_cast<uint32_t>(x));
      if (!used.insert(coord_key).second) {
        continue;
      }
      const size_t base_idx =
          (static_cast<size_t>(y) * static_cast<size_t>(width) + static_cast<size_t>(x)) * 4U;
      const size_t ch = static_cast<size_t>((state >> 48U) % 3U);
      const bool pos = ((state >> 51U) & 1ULL) == 0ULL;
      res.rgba[base_idx + ch] = PerturbByte(res.rgba[base_idx + ch], rgb_delta, pos);
    }

    res.modified_pixels = used.size();
    res.noise_applied = res.modified_pixels > 0U;
    return res;
  }

  // NoiseStrategy::kNoiseBrave — 64-bit LFSR generator
  uint64_t lfsr = seed_hash ^ dim_mix;
  if (lfsr == 0ULL) lfsr = 0x123456789ABCDEF1ULL;
  const size_t total_pixels = static_cast<size_t>(width) * static_cast<size_t>(height);
  const size_t target_count = std::min<size_t>(total_pixels, 16U);
  std::unordered_set<uint64_t> used;
  size_t attempts = 0;
  while (used.size() < target_count && attempts < target_count * 16U + 32U) {
    ++attempts;
    lfsr = StepLfsr64(lfsr);
    const int x = static_cast<int>(lfsr % static_cast<uint64_t>(width));
    const int y = static_cast<int>((lfsr >> 17U) % static_cast<uint64_t>(height));
    const uint64_t coord_key = (static_cast<uint64_t>(static_cast<uint32_t>(y)) << 32U) |
                               static_cast<uint64_t>(static_cast<uint32_t>(x));
    if (!used.insert(coord_key).second) {
      continue;
    }
    const size_t base_idx =
        (static_cast<size_t>(y) * static_cast<size_t>(width) + static_cast<size_t>(x)) * 4U;
    const size_t channel = static_cast<size_t>(lfsr % 3ULL);
    res.rgba[base_idx + channel] = PerturbByte(res.rgba[base_idx + channel], 1, (lfsr & 8ULL) == 0ULL);
  }
  res.modified_pixels = used.size();
  res.noise_applied = res.modified_pixels > 0U;
  return res;
}

GpuProfileSpec ResolveGpuProfile(const base::ScopedProfileStorage& storage,
                                 const base::ContextScope& ctx,
                                 std::string_view os) {
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  std::string requested = storage.GetString(ctx, "nyx.gpu.anchor", "");
  if (requested.empty()) {
    if (const auto sw = storage.GetSwitchValue(base::kSwitchGpuAnchor)) {
      requested = *sw;
    }
  }
  if (requested.empty() && storage.IsSwitchTrueOrPresent(base::kSwitchGpuHost)) {
    requested = "host";
  }

  const AnchorPreset* chosen = &kGpuAnchors[0];
  if (low_os == "macos" || low_os == "darwin") {
    chosen = &kGpuAnchors[3];
  } else if (low_os == "linux") {
    chosen = &kGpuAnchors[4];
  }

  const std::string low_req = base::ToLowerAscii(base::TrimAscii(requested));
  if (!low_req.empty()) {
    for (const auto& anchor : kGpuAnchors) {
      if (low_req == anchor.key || low_req == anchor.anchor_id) {
        if (anchor.os_prefix == "any" || low_os.empty() || anchor.os_prefix == low_os) {
          chosen = &anchor;
        }
        break;
      }
    }
  }

  GpuProfileSpec spec;
  spec.anchor_id = std::string(chosen->anchor_id);
  spec.vendor = storage.GetString(ctx, "nyx.webgl.vendor", chosen->vendor);
  spec.renderer = storage.GetString(ctx, "nyx.webgl.renderer", chosen->renderer);
  spec.architecture = std::string(chosen->architecture);
  spec.shader_int_prec = {23, 24};
  spec.shader_float_prec = {127, 127};

  spec.webgl_params.reserve(74U);
  for (const char* k : kWebGlBaseParamKeys) {
    const std::string_view kv(k);
    std::string val = "16384";
    if (kv == "webgl_param.VENDOR") val = spec.vendor;
    else if (kv == "webgl_param.RENDERER") val = spec.renderer;
    else if (kv == "webgl_param.MAX_VERTEX_ATTRIBS") val = "16";
    else if (kv == "webgl_param.MAX_VARYING_VECTORS") val = "30";
    else if (kv == "webgl_param.MAX_VERTEX_TEXTURE_IMAGE_UNITS" ||
             kv == "webgl_param.MAX_TEXTURE_IMAGE_UNITS") val = "16";
    else if (kv == "webgl_param.MAX_COMBINED_TEXTURE_IMAGE_UNITS") val = "32";
    else if (kv == "webgl_param.MAX_VIEWPORT_DIMS") val = "32767,32767";
    else if (kv == "webgl_param.ALIASED_LINE_WIDTH_RANGE") val = "1,1";
    else if (kv == "webgl_param.ALIASED_POINT_SIZE_RANGE") val = "1,1024";
    else if (kv == "webgl_param.MAX_TEXTURE_MAX_ANISOTROPY_EXT") val = "16";
    else if (kv == "webgl_param.MAX_3D_TEXTURE_SIZE") val = "2048";
    else if (kv == "webgl_param.MAX_ARRAY_TEXTURE_LAYERS") val = "2048";
    else if (kv == "webgl_param.MAX_COLOR_ATTACHMENTS" || kv == "webgl_param.MAX_DRAW_BUFFERS" ||
             kv == "webgl_param.MAX_SAMPLES") val = "8";
    else if (kv == "webgl_param.RED_BITS" || kv == "webgl_param.GREEN_BITS" ||
             kv == "webgl_param.BLUE_BITS" || kv == "webgl_param.ALPHA_BITS" ||
             kv == "webgl_param.STENCIL_BITS") val = "8";
    else if (kv == "webgl_param.DEPTH_BITS") val = "24";
    else if (kv == "webgl_param.SUBPIXEL_BITS" || kv == "webgl_param.SAMPLES") val = "4";
    else if (kv == "webgl_param.SAMPLE_BUFFERS") val = "1";
    else if (kv == "webgl_param.MIN_PROGRAM_TEXEL_OFFSET") val = "-8";
    else if (kv == "webgl_param.MAX_PROGRAM_TEXEL_OFFSET") val = "7";
    else if (kv == "webgl_param.UNIFORM_BUFFER_OFFSET_ALIGNMENT") val = "256";
    else if (kv == "webgl_param.MAX_ELEMENT_INDEX") val = "4294967294";
    spec.webgl_params.emplace_back(k, val);
  }
  for (const char* k : kWebGlShaderPrecKeys) {
    const bool is_int = std::string_view(k).find("_INT") != std::string_view::npos;
    spec.webgl_params.emplace_back(k, is_int ? "30,31,0" : "127,127,23");
  }

  spec.webgpu_limits.reserve(36U);
  for (const auto& [name, limit] : kDefaultWebGpuLimits) {
    spec.webgpu_limits.emplace_back(name, limit);
  }
  return spec;
}

}  // namespace nyxium::fp
