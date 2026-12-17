#ifndef NYXIUM_CORE_PLATFORM_WIN_DEVICE_IDENTITY_H_
#define NYXIUM_CORE_PLATFORM_WIN_DEVICE_IDENTITY_H_

#include <string>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::plat {

struct DeviceIdentityState {
  bool machine_id_disabled = false;
  std::string effective_machine_guid;
  std::string effective_hostname;
  std::string effective_mac_address;
  bool mobile_mode = false;
};

DeviceIdentityState ResolveDeviceIdentity(const base::ScopedProfileStorage& storage,
                                          const base::ContextScope& ctx);

}  // namespace nyxium::plat

#endif  // NYXIUM_CORE_PLATFORM_WIN_DEVICE_IDENTITY_H_
