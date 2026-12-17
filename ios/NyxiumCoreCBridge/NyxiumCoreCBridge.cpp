#include "NyxiumCoreCBridge.h"

#include <algorithm>
#include <cstring>
#include <string>
#include <string_view>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/net/ssrf_guard.h"

namespace {

void CopyCStringBounded(std::string_view src, char* dst, size_t cap) {
  if (dst == nullptr || cap == 0U) {
    return;
  }
  const size_t copy_len = std::min(src.size(), cap - 1U);
  if (copy_len > 0U) {
    std::memcpy(dst, src.data(), copy_len);
  }
  dst[copy_len] = '\0';
}

}  // namespace

extern "C" {

bool nyxium_is_forbidden_ip(const char* ip_utf8) {
  if (ip_utf8 == nullptr) {
    return false;
  }
  return nyxium::net::IsForbiddenIp(std::string_view(ip_utf8));
}

bool nyxium_is_localhost_domain(const char* host_utf8) {
  if (host_utf8 == nullptr) {
    return false;
  }
  return nyxium::net::IsLocalhostDomain(std::string_view(host_utf8));
}

bool nyxium_validate_destination_url(const char* url_utf8,
                                     bool allow_private,
                                     char* reason_buf,
                                     size_t reason_cap,
                                     char* host_buf,
                                     size_t host_cap,
                                     uint16_t* out_port) {
  CopyCStringBounded({}, reason_buf, reason_cap);
  CopyCStringBounded({}, host_buf, host_cap);
  if (out_port != nullptr) {
    *out_port = 0U;
  }
  if (url_utf8 == nullptr) {
    CopyCStringBounded("invalid_url", reason_buf, reason_cap);
    return false;
  }

  nyxium::net::UrlPolicyOptions opts;
  opts.allow_private_network = allow_private;
  const nyxium::net::SsrfDecision decision =
      nyxium::net::ValidateDestinationUrl(std::string_view(url_utf8), opts);
  CopyCStringBounded(decision.reason, reason_buf, reason_cap);
  CopyCStringBounded(decision.normalized_host, host_buf, host_cap);
  if (out_port != nullptr) {
    *out_port = decision.port;
  }
  return decision.allowed;
}

uint32_t nyxium_fnv1a32_nonzero(const char* input_utf8) {
  const std::string_view sv =
      (input_utf8 != nullptr) ? std::string_view(input_utf8) : std::string_view{};
  const uint32_t h = nyxium::base::Fnv1a32(sv);
  return h == 0U ? 0x811C9DC5U : h;
}

bool nyxium_constant_time_equals(const char* a_utf8, const char* b_utf8) {
  if (a_utf8 == nullptr || b_utf8 == nullptr) {
    return false;
  }
  return nyxium::base::ConstantTimeEquals(std::string_view(a_utf8), std::string_view(b_utf8));
}

size_t nyxium_encode_config_line(const char* plain_utf8, char* out_buf, size_t out_cap) {
  CopyCStringBounded({}, out_buf, out_cap);
  if (plain_utf8 == nullptr) {
    return 0U;
  }
  const std::string encoded = nyxium::base::EncodeConfigLine(std::string_view(plain_utf8));
  CopyCStringBounded(encoded, out_buf, out_cap);
  return encoded.size();
}

size_t nyxium_decode_config_line(const char* encoded_utf8, char* out_buf, size_t out_cap) {
  CopyCStringBounded({}, out_buf, out_cap);
  if (encoded_utf8 == nullptr) {
    return 0U;
  }
  const auto decoded = nyxium::base::DecodeConfigLine(std::string_view(encoded_utf8));
  if (!decoded.has_value()) {
    return 0U;
  }
  CopyCStringBounded(*decoded, out_buf, out_cap);
  return decoded->size();
}

}  // extern "C"
