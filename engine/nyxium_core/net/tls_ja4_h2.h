#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::net {

struct TlsClientHelloProfile {
  std::string profile_name = "chrome_154";
  std::string ja4_spec;
  bool enable_grease = true;
  bool permute_extensions = true;
  bool randomize_key_share_or_random = false;
  uint64_t ssl_random_seed = 0;
  std::vector<uint16_t> cipher_suites;
  std::vector<uint16_t> extension_ids;
  std::vector<std::string> alpn_protocols;
};

struct Http2SettingsProfile {
  std::string profile_name = "chrome_154";
  uint32_t header_table_size = 65536;
  bool enable_push = false;
  uint32_t max_concurrent_streams = 1000;
  uint32_t initial_window_size = 6291456;
  uint32_t max_frame_size = 16384;
  uint32_t max_header_list_size = 262144;
  uint32_t connection_window_update = 15663105;
  std::array<std::string_view, 4> pseudo_header_order = {
      {":method", ":authority", ":scheme", ":path"}};
};

struct TransportProfile {
  TlsClientHelloProfile tls;
  Http2SettingsProfile h2;
};

TransportProfile ResolveCoherentTransportProfile(const base::ScopedProfileStorage& storage,
                                                 const base::ContextScope& ctx,
                                                 std::string_view os,
                                                 std::string_view browser_family);

}  // namespace nyxium::net
