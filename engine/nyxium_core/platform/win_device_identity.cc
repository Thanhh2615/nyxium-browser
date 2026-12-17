#include "nyxium_core/platform/win_device_identity.h"

#include <array>
#include <cctype>
#include <cstdio>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"

namespace nyxium::plat {
namespace {

std::string FormatSyntheticGuid(uint32_t h1, uint32_t h2, uint32_t h3, uint32_t h4) {
  std::array<char, 64> buf{};
  const uint16_t mid1 = static_cast<uint16_t>(h2 & 0xFFFFU);
  const uint16_t ver4 = static_cast<uint16_t>(((h2 >> 16U) & 0x0FFFU) | 0x4000U);
  const uint16_t var1 = static_cast<uint16_t>((h3 & 0x3FFFU) | 0x8000U);
  const uint16_t tail1 = static_cast<uint16_t>((h3 >> 16U) & 0xFFFFU);
  std::snprintf(buf.data(), buf.size(), "%08x-%04x-%04x-%04x-%04x%08x",
                h1, mid1, ver4, var1, tail1, h4);
  return std::string(buf.data());
}

std::string FormatLocalUnicastMac(uint32_t h1, uint32_t h2) {
  std::array<char, 32> buf{};
  // Set U/L locally-administered bit (0x02) and clear multicast bit (0x01).
  const uint8_t b0 = static_cast<uint8_t>(((h1 & 0xFFU) & 0xFCU) | 0x02U);
  const uint8_t b1 = static_cast<uint8_t>((h1 >> 8U) & 0xFFU);
  const uint8_t b2 = static_cast<uint8_t>((h1 >> 16U) & 0xFFU);
  const uint8_t b3 = static_cast<uint8_t>((h2) & 0xFFU);
  const uint8_t b4 = static_cast<uint8_t>((h2 >> 8U) & 0xFFU);
  const uint8_t b5 = static_cast<uint8_t>((h2 >> 16U) & 0xFFU);
  std::snprintf(buf.data(), buf.size(), "%02x:%02x:%02x:%02x:%02x:%02x",
                b0, b1, b2, b3, b4, b5);
  return std::string(buf.data());
}

std::string FormatDesktopHostname(uint32_t h1) {
  std::array<char, 32> buf{};
  std::snprintf(buf.data(), buf.size(), "DESKTOP-%07X", h1 & 0x0FFFFFFFU);
  return std::string(buf.data());
}

bool ValidateLocalUnicastMac(std::string_view mac) {
  if (mac.size() != 17U) return false;
  for (size_t i = 0; i < 17U; ++i) {
    if (i % 3U == 2U) {
      if (mac[i] != ':') return false;
    } else if (!std::isxdigit(static_cast<unsigned char>(mac[i]))) {
      return false;
    }
  }
  const int low_nibble = static_cast<int>(std::tolower(static_cast<unsigned char>(mac[1])));
  return low_nibble == '2' || low_nibble == '6' || low_nibble == 'a' || low_nibble == 'e';
}

}  // namespace

DeviceIdentityState ResolveDeviceIdentity(const base::ScopedProfileStorage& storage,
                                          const base::ContextScope& ctx) {
  DeviceIdentityState state;
  state.machine_id_disabled =
      storage.IsSwitchTrueOrPresent(base::kSwitchDisableMachineId) ||
      storage.GetBool(ctx, "nyx.device.disable_machine_id").value_or(false);
  state.mobile_mode = storage.IsSwitchTrueOrPresent(base::kSwitchMobile) ||
                      storage.GetBool(ctx, "nyx.mobile").value_or(false);

  const uint32_t s1 = base::Fnv1a32(ctx.profile_id + "|guid1");
  const uint32_t s2 = base::Fnv1a32(ctx.profile_id + "|guid2");
  const uint32_t s3 = base::Fnv1a32(ctx.profile_id + "|guid3");
  const uint32_t s4 = base::Fnv1a32(ctx.profile_id + "|guid4");

  state.effective_machine_guid = storage.GetString(ctx, "nyx.device.machine_guid", "");
  if (state.effective_machine_guid.empty()) {
    state.effective_machine_guid = FormatSyntheticGuid(s1, s2, s3, s4);
  }

  state.effective_hostname = storage.GetString(ctx, "nyx.device.hostname", "");
  if (state.effective_hostname.empty()) {
    state.effective_hostname = FormatDesktopHostname(s1);
  }

  state.effective_mac_address = storage.GetString(ctx, "nyx.device.mac_address", "");
  if (!ValidateLocalUnicastMac(state.effective_mac_address)) {
    state.effective_mac_address = FormatLocalUnicastMac(s2, s3);
  }
  return state;
}

}  // namespace nyxium::plat
