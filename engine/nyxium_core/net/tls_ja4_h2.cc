#include "nyxium_core/net/tls_ja4_h2.h"

#include "nyxium_core/base/crypto_codec.h"

namespace nyxium::net {
namespace {

std::string NormalizeTransportPreset(std::string_view os,
                                     std::string_view family,
                                     std::string_view override_prof) {
  const std::string ov = base::ToLowerAscii(base::TrimAscii(override_prof));
  if (ov == "safari" || ov == "firefox" || ov == "chrome" || ov == "chrome_154") {
    return (ov == "chrome") ? "chrome_154" : ov;
  }
  const std::string low_fam = base::ToLowerAscii(family);
  const std::string low_os = base::ToLowerAscii(os);
  if (low_fam == "safari" || low_os == "ios" || low_os == "ipad" || low_os == "iphone") {
    return "safari";
  }
  if (low_fam == "firefox") {
    return "firefox";
  }
  return "chrome_154";
}

}  // namespace

TransportProfile ResolveCoherentTransportProfile(const base::ScopedProfileStorage& storage,
                                                 const base::ContextScope& ctx,
                                                 std::string_view os,
                                                 std::string_view browser_family) {
  TransportProfile tp;
  const std::string ov = storage.GetString(ctx, "nyx.ssl.ja4_profile", "");
  const std::string preset = NormalizeTransportPreset(os, browser_family, ov);
  tp.tls.profile_name = preset;
  tp.h2.profile_name = preset;
  tp.tls.ja4_spec = storage.GetString(ctx, "nyx.ssl.ja4", "");

  const auto rnd = storage.GetInt64(ctx, "nyx.ssl.random_number");
  if (rnd.has_value() && *rnd > 0) {
    tp.tls.randomize_key_share_or_random = true;
    tp.tls.ssl_random_seed = static_cast<uint64_t>(*rnd);
  }

  tp.tls.cipher_suites = {0x1301, 0x1302, 0x1303, 0xC02B, 0xC02F, 0xC02C, 0xC030, 0xCCA9, 0xCCA8};
  tp.tls.extension_ids = {0, 23, 65281, 10, 11, 35, 16, 5, 13, 18, 51, 45, 43, 27, 17513, 65037};
  tp.tls.alpn_protocols = {"h2", "http/1.1"};

  if (preset == "safari") {
    tp.tls.enable_grease = true;
    tp.tls.permute_extensions = false;
    tp.tls.extension_ids = {0, 23, 65281, 10, 11, 16, 5, 13, 18, 51, 45, 43, 27};
    tp.h2.header_table_size = 4096;
    tp.h2.max_concurrent_streams = 100;
    tp.h2.initial_window_size = 2097152;
    tp.h2.connection_window_update = 10485760;
    tp.h2.pseudo_header_order = {{":method", ":scheme", ":path", ":authority"}};
  } else if (preset == "firefox") {
    tp.tls.enable_grease = false;
    tp.tls.permute_extensions = false;
    tp.tls.cipher_suites = {0x1301, 0x1303, 0x1302, 0xC02B, 0xC02F, 0xCCA9, 0xCCA8, 0xC02C, 0xC030};
    tp.tls.extension_ids = {0, 23, 65281, 10, 11, 35, 16, 5, 13, 28, 51, 45, 43, 27};
    tp.h2.header_table_size = 65536;
    tp.h2.max_concurrent_streams = 100;
    tp.h2.initial_window_size = 131072;
    tp.h2.connection_window_update = 12517377;
    tp.h2.pseudo_header_order = {{":method", ":path", ":authority", ":scheme"}};
  }
  return tp;
}

}  // namespace nyxium::net
