#include "nyxium_core/fingerprint/fonts_navigator_coherent.h"

#include <algorithm>
#include <array>
#include <charconv>

#include "nyxium_core/base/crypto_codec.h"

namespace nyxium::fp {
namespace {

struct RawBucket {
  const char* id;
  int weight;
  const char* hinting;
  const char* subpixel;
  bool has_gamma;
  double gamma;
  double contrast;
};

constexpr std::array<RawBucket, 7> kLinuxBuckets = {{
    {"linux-slight-gray", 16, "hintslight", "none", false, 0.0, 0.0},
    {"linux-slight-rgb", 14, "hintslight", "rgb", false, 0.0, 0.0},
    {"linux-full-gray", 13, "hintfull", "none", false, 0.0, 0.0},
    {"linux-full-rgb", 13, "hintfull", "rgb", false, 0.0, 0.0},
    {"linux-none-gray", 14, "hintnone", "none", false, 0.0, 0.0},
    {"linux-none-rgb", 12, "hintnone", "rgb", false, 0.0, 0.0},
    {"linux-medium-gray", 18, "hintmedium", "none", false, 0.0, 0.0},
}};

// Deliberately excludes g2.2/c1.0 (`windows-g22-c100`) to preserve ClearType distribution parity.
constexpr std::array<RawBucket, 6> kWindowsBuckets = {{
    {"windows-system", 25, "system", "rgb", false, 0.0, 0.0},
    {"windows-g18-c0", 13, "cleartype", "rgb", true, 1.8, 0.0},
    {"windows-g18-c50", 13, "cleartype", "rgb", true, 1.8, 0.5},
    {"windows-g18-c100", 13, "cleartype", "rgb", true, 1.8, 1.0},
    {"windows-g22-c0", 13, "cleartype", "rgb", true, 2.2, 0.0},
    {"windows-g22-c50", 13, "cleartype", "rgb", true, 2.2, 0.5},
}};

constexpr std::array<int, 10> kCoreCounts = {8, 8, 8, 12, 12, 12, 16, 16, 20, 24};

double Mulberry32Unit(uint32_t seed) {
  uint32_t t = (seed == 0U ? 1U : seed) + 0x6D2B79F5U;
  uint32_t z = t;
  z = (z ^ (z >> 15U)) * (z | 1U);
  z ^= z + (z ^ (z >> 7U)) * (z | 61U);
  z ^= z >> 14U;
  return static_cast<double>(z) / 4294967296.0;
}

template <size_t N>
std::optional<TextVariationBucket> PickWeightedBucket(const std::array<RawBucket, N>& buckets,
                                                      uint32_t seed_u32) {
  int total_weight = 0;
  for (const auto& b : buckets) total_weight += b.weight;
  double cursor = Mulberry32Unit(seed_u32) * static_cast<double>(total_weight);
  for (const auto& b : buckets) {
    cursor -= static_cast<double>(b.weight);
    if (cursor < 0.0 || &b == &buckets.back()) {
      TextVariationBucket out;
      out.id = b.id;
      out.weight = b.weight;
      out.font_hinting = b.hinting;
      out.subpixel_rendering = b.subpixel;
      if (b.has_gamma) {
        out.clear_type_gamma = b.gamma;
        out.clear_type_contrast = b.contrast;
      }
      return out;
    }
  }
  return std::nullopt;
}

std::vector<std::string> SplitDelimitedList(std::string_view raw) {
  std::vector<std::string> out;
  size_t pos = 0;
  while (pos <= raw.size()) {
    const size_t comma = raw.find(',', pos);
    const size_t pipe = raw.find('|', pos);
    const size_t sep = std::min(comma, pipe);
    const size_t end = (sep == std::string_view::npos) ? raw.size() : sep;
    const std::string tok = base::TrimAscii(raw.substr(pos, end - pos));
    if (!tok.empty()) {
      out.push_back(tok);
    }
    if (sep == std::string_view::npos) break;
    pos = sep + 1U;
  }
  return out;
}

}  // namespace

bool ShouldStripClientHintsHeader(std::string_view user_agent, std::string_view os) {
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  if (low_os == "ios" || low_os == "iphone" || low_os == "ipad") {
    return true;
  }
  if (user_agent.find("Firefox/") != std::string_view::npos) {
    return true;
  }
  const bool has_safari = user_agent.find("Safari/") != std::string_view::npos &&
                          user_agent.find("Version/") != std::string_view::npos;
  const bool has_chromium = user_agent.find("Chrome/") != std::string_view::npos ||
                            user_agent.find("Chromium/") != std::string_view::npos ||
                            user_agent.find("CriOS/") != std::string_view::npos ||
                            user_agent.find("Edg/") != std::string_view::npos ||
                            user_agent.find("OPR/") != std::string_view::npos ||
                            user_agent.find("YaBrowser/") != std::string_view::npos;
  return has_safari && !has_chromium;
}

std::vector<std::string> FilterFontsPerContext(const std::vector<std::string>& requested_fonts,
                                               std::string_view os) {
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  std::vector<std::string_view> allow;
  if (low_os == "macos" || low_os == "darwin") {
    allow = {"SF Pro Text", "Helvetica Neue", "Arial", "Menlo", "Times New Roman", "Apple Color Emoji"};
  } else if (low_os == "linux") {
    allow = {"DejaVu Sans", "Liberation Sans", "Noto Sans", "Ubuntu", "FreeSans", "Noto Color Emoji"};
  } else {
    allow = {"Segoe UI", "Calibri", "Arial", "Consolas", "Times New Roman", "Segoe UI Emoji"};
  }
  std::vector<std::string> out;
  for (const auto& f : requested_fonts) {
    for (const auto& ok : allow) {
      if (base::ToLowerAscii(f) == base::ToLowerAscii(ok)) {
        out.push_back(f);
        break;
      }
    }
  }
  return out;
}

std::optional<TextVariationBucket> SelectTextVariationBucket(std::string_view os, uint32_t seed_u32) {
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  if (low_os == "windows" || low_os == "win32") {
    return PickWeightedBucket(kWindowsBuckets, seed_u32);
  }
  if (low_os == "linux") {
    return PickWeightedBucket(kLinuxBuckets, seed_u32);
  }
  return std::nullopt;
}

NavigatorCoherentProfile ResolveNavigatorCoherentProfile(const base::ScopedProfileStorage& storage,
                                                         const base::ContextScope& ctx,
                                                         std::string_view os,
                                                         std::string_view ua_override) {
  NavigatorCoherentProfile p;
  const std::string low_os = base::ToLowerAscii(base::TrimAscii(os));
  uint32_t seed = base::Fnv1a32(ctx.profile_id);
  if (seed == 0U) seed = 1U;

  if (low_os == "macos" || low_os == "darwin") {
    p.platform = "MacIntel";
    p.oscpu = "Intel Mac OS X 10_15_7";
    p.ch_platform = "macOS";
    p.user_agent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    p.allowed_fonts = {"SF Pro Text", "Helvetica Neue", "Arial", "Menlo", "Times New Roman"};
    p.speech_voices = {"Samantha", "Alex", "Daniel", "Kyoko"};
  } else if (low_os == "linux") {
    p.platform = "Linux x86_64";
    p.oscpu = "Linux x86_64";
    p.ch_platform = "Linux";
    p.user_agent =
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    p.allowed_fonts = {"DejaVu Sans", "Liberation Sans", "Noto Sans", "Ubuntu", "FreeSans"};
    p.speech_voices = {"English (America)", "German", "French"};
  } else {
    p.platform = "Win32";
    p.oscpu = "Windows NT 10.0; Win64; x64";
    p.ch_platform = "Windows";
    p.user_agent =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    p.allowed_fonts = {"Segoe UI", "Calibri", "Arial", "Consolas", "Times New Roman"};
    p.speech_voices = {"Microsoft David", "Microsoft Zira", "Microsoft Mark"};
  }

  if (const std::string stored_platform = storage.GetString(ctx, "nyx.navigator.platform", "");
      !stored_platform.empty()) {
    p.platform = stored_platform;
  }
  if (const std::string stored_oscpu = storage.GetString(ctx, "nyx.navigator.oscpu", "");
      !stored_oscpu.empty()) {
    p.oscpu = stored_oscpu;
  }
  if (const std::string stored_fonts = storage.GetString(ctx, "nyx.fonts.list", "");
      !stored_fonts.empty()) {
    const auto parsed_fonts = SplitDelimitedList(stored_fonts);
    if (!parsed_fonts.empty()) {
      p.allowed_fonts = parsed_fonts;
    }
  }
  if (const std::string stored_voices = storage.GetString(ctx, "nyx.speech.voices", "");
      !stored_voices.empty()) {
    const auto parsed_voices = SplitDelimitedList(stored_voices);
    if (!parsed_voices.empty()) {
      p.speech_voices = parsed_voices;
    }
  }

  if (!ua_override.empty()) {
    p.user_agent = std::string(ua_override);
  } else if (const std::string stored_ua = storage.GetString(ctx, "nyx.navigator.user_agent", "");
             !stored_ua.empty()) {
    p.user_agent = stored_ua;
  } else if (const std::string legacy_ua =
                 storage.GetString(ctx, "nyx.navigator.useragent.useragent", "");
             !legacy_ua.empty()) {
    p.user_agent = legacy_ua;
  }

  if (const std::string stored_app_ver = storage.GetString(ctx, "nyx.navigator.app_version", "");
      !stored_app_ver.empty()) {
    p.app_version = stored_app_ver;
  } else {
    const size_t moz_len = 8U;  // "Mozilla/"
    p.app_version = p.user_agent.starts_with("Mozilla/") ? p.user_agent.substr(moz_len) : p.user_agent;
  }

  const auto explicit_hwc = storage.GetInt64(ctx, "nyx.navigator.hardware_concurrency");
  if (explicit_hwc.has_value() && *explicit_hwc >= 2 && *explicit_hwc <= 64) {
    p.hardware_concurrency = static_cast<int>(*explicit_hwc);
  } else {
    const size_t core_idx = static_cast<size_t>(
        Mulberry32Unit(seed ^ 0x9E3779B9U) * static_cast<double>(kCoreCounts.size()));
    p.hardware_concurrency = kCoreCounts[std::min(core_idx, kCoreCounts.size() - 1U)];
  }

  p.device_memory = (p.hardware_concurrency >= 16) ? 16 : 8;
  p.languages = {"en-US", "en"};
  p.webdriver = false;
  p.expose_client_hints = !ShouldStripClientHintsHeader(p.user_agent, low_os);
  p.text_bucket = SelectTextVariationBucket(os, seed);

  // Check OS/UA/Platform cross-coherence (e.g., Windows profile advertising macOS/Linux UA or platform).
  const bool ua_says_win = p.user_agent.find("Windows NT") != std::string::npos;
  const bool ua_says_mac = p.user_agent.find("Macintosh") != std::string::npos;
  const bool ua_says_lin = p.user_agent.find("Linux") != std::string::npos;
  if ((p.ch_platform == "Windows" && (ua_says_mac || ua_says_lin)) ||
      (p.ch_platform == "macOS" && (ua_says_win || ua_says_lin)) ||
      (p.ch_platform == "Linux" && (ua_says_win || ua_says_mac))) {
    p.coherent = false;
    p.coherence_issue = "ua_platform_mismatch";
  } else if ((p.ch_platform == "Windows" && p.platform != "Win32") ||
             (p.ch_platform == "macOS" && p.platform != "MacIntel") ||
             (p.ch_platform == "Linux" && !p.platform.starts_with("Linux"))) {
    p.coherent = false;
    p.coherence_issue = "navigator_platform_mismatch";
  }

  return p;
}

}  // namespace nyxium::fp
