#ifndef NYXIUM_CORE_FINGERPRINT_AUDIO_CLIENTRECTS_PRESET_H_
#define NYXIUM_CORE_FINGERPRINT_AUDIO_CLIENTRECTS_PRESET_H_

#include <cstdint>
#include <string_view>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::fp {

struct AudioContextPreset {
  uint32_t sample_rate = 48000;
  double base_latency = 0.01;
  double output_latency = 0.02;
  uint32_t max_channel_count = 2;
  double f32_channel_delta = 0.0;
};

struct DomRect {
  double left = 0.0;
  double top = 0.0;
  double width = 0.0;
  double height = 0.0;
  double right = 0.0;
  double bottom = 0.0;
};

AudioContextPreset ResolveAudioPreset(const base::ScopedProfileStorage& storage,
                                      const base::ContextScope& ctx,
                                      std::string_view os,
                                      std::string_view seed = "");

void ApplyAudioBufferPostProcess(const AudioContextPreset& preset, std::vector<float>& samples);

DomRect NormalizeClientRect(const base::ScopedProfileStorage& storage,
                            const base::ContextScope& ctx,
                            double x,
                            double y,
                            double w,
                            double h,
                            double device_pixel_ratio = 1.0,
                            std::string_view seed = "");

}  // namespace nyxium::fp

#endif  // NYXIUM_CORE_FINGERPRINT_AUDIO_CLIENTRECTS_PRESET_H_
