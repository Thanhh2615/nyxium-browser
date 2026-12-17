#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <optional>
#include <shared_mutex>
#include <string>
#include <string_view>
#include <unordered_map>

namespace nyxium::base {

struct ContextScope {
  std::string profile_id;
  uint32_t user_context_id = 0;
  bool is_worker = false;
};

struct LoadConfigResult {
  bool loaded_from_ipc = false;
  size_t loaded_from_disk = 0;
};

using IpcExchangeFn = std::function<std::optional<std::string>(int port,
                                                             std::string_view request_json,
                                                             int timeout_ms)>;

class ScopedProfileStorage {
 public:
  ScopedProfileStorage();

  static constexpr int kDefaultSocketTimeoutMs = 5000;

  // Parent process ('*', ucid=0) or exact owning (profile_id, user_context_id) may write.
  bool Set(const ContextScope& target,
           std::string_view caller_profile,
           uint32_t caller_ucid,
           std::string_view key,
           std::string_view value);

  bool SetBatch(const ContextScope& target,
                std::string_view caller_profile,
                uint32_t caller_ucid,
                const std::unordered_map<std::string, std::string>& entries);

  void SetSwitch(std::string_view switch_name, std::string_view value);
  std::optional<std::string> GetSwitchValue(std::string_view switch_name) const;
  bool HasSwitch(std::string_view switch_name) const;
  bool IsSwitchTrueOrPresent(std::string_view switch_name) const;

  void EnsureMirrorInitialized();
  uint64_t Generation() const;

  std::optional<std::string> GetRawValue(const ContextScope& ctx, std::string_view key) const;
  std::string GetString(const ContextScope& ctx,
                        std::string_view key,
                        std::string_view fallback = "") const;
  std::optional<int64_t> GetInt64(const ContextScope& ctx, std::string_view key) const;
  std::optional<double> GetDouble(const ContextScope& ctx, std::string_view key) const;
  std::optional<bool> GetBool(const ContextScope& ctx, std::string_view key) const;

  LoadConfigResult LoadProfileFromDirectory(const ContextScope& target,
                                            std::string_view user_data_dir,
                                            std::string_view expected_ipc_token,
                                            const IpcExchangeFn& ipc_fn = nullptr,
                                            std::optional<int> cli_ipc_port = std::nullopt);

  bool WriteScopedNetworkSnapshot(const ContextScope& target,
                                  std::string_view user_data_dir,
                                  const std::unordered_map<std::string, std::string>& updates,
                                  std::string_view caller_profile = "*",
                                  uint32_t caller_ucid = 0);

  void ClearAll();

 private:
  static bool CanAccessContext(const ContextScope& target,
                               std::string_view caller_profile,
                               uint32_t caller_ucid);
  static std::string MakeScopeKey(const ContextScope& ctx);

  uint64_t instance_id_ = 0;
  std::atomic<uint64_t> generation_{1};
  std::atomic<bool> mirror_initialized_{false};
  mutable std::shared_mutex mutex_;
  std::unordered_map<std::string, std::unordered_map<std::string, std::string>> scoped_entries_;
  std::unordered_map<std::string, std::string> switches_;
};

}  // namespace nyxium::base
