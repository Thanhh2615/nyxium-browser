#ifndef NYXIUM_CORE_FINGERPRINT_FONTS_NAVIGATOR_COHERENT_H_
#define NYXIUM_CORE_FINGERPRINT_FONTS_NAVIGATOR_COHERENT_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::fp {

struct TextVariationBucket {
  std::string id;
  int weight = 0;
  std::string font_hinting;
  std::string subpixel_rendering;
  std::optional<double> clear_type_gamma;
  std::optional<double> clear_type_contrast;
};

struct NavigatorCoherentProfile {
  std::string platform;
  std::string oscpu;
  int hardware_concurrency = 8;
  int device_memory = 8;
  std::string user_agent;
  std::string app_version;
  std::vector<std::string> languages;
  bool webdriver = false;
  bool expose_client_hints = true;
  std::string ch_platform;
  std::vector<std::string> allowed_fonts;
  std::vector<std::string> speech_voices;
  std::optional<TextVariationBucket> text_bucket;
  bool coherent = true;
  std::string coherence_issue;
};

bool ShouldStripClientHintsHeader(std::string_view user_agent, std::string_view os);

std::vector<std::string> FilterFontsPerContext(const std::vector<std::string>& requested_fonts,
                                               std::string_view os);

std::optional<TextVariationBucket> SelectTextVariationBucket(std::string_view os, uint32_t seed_u32);

NavigatorCoherentProfile ResolveNavigatorCoherentProfile(const base::ScopedProfileStorage& storage,
                                                         const base::ContextScope& ctx,
                                                         std::string_view os,
                                                         std::string_view ua_override = "");

}  // namespace nyxium::fp

#endif  // NYXIUM_CORE_FINGERPRINT_FONTS_NAVIGATOR_COHERENT_H_
