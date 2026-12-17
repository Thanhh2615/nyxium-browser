#ifndef NYXIUM_CORE_ISOLATION_ONE_SHOT_SETTER_REGISTRY_H_
#define NYXIUM_CORE_ISOLATION_ONE_SHOT_SETTER_REGISTRY_H_

#include <cstdint>
#include <mutex>
#include <optional>
#include <span>
#include <string_view>
#include <unordered_map>
#include <unordered_set>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::iso {

std::span<const std::string_view> GetAllSealedSetterNames();

// Per-userContextId 14 sealed one-shot configuration setters.
// Default state is sealed (`IsSealed == true`); setters are temporarily exposed ONLY
// within a privileged initialization turn and permanently deleted from global exposure
// once consumed or when the init turn finishes.
class OneShotSetterRegistry {
 public:
  bool IsSealed(const base::ContextScope& ctx) const;
  bool IsTurnActive(const base::ContextScope& ctx, uint64_t turn_token) const;

  uint64_t BeginPrivilegedInitTurn(const base::ContextScope& ctx);
  bool EndPrivilegedInitTurn(const base::ContextScope& ctx, uint64_t turn_token);

  bool IsExposedOnGlobal(const base::ContextScope& ctx, std::string_view setter_name) const;
  bool IsConsumed(const base::ContextScope& ctx, std::string_view setter_name) const;

  bool InvokeSetter(base::ScopedProfileStorage& storage,
                    const base::ContextScope& ctx,
                    std::string_view setter_name,
                    std::string_view value,
                    std::optional<uint64_t> turn_token = std::nullopt);

 private:
  static std::string CompositeScopeKey(const base::ContextScope& ctx);
  static std::string ConsumedMarkerKey(uint32_t user_context_id, std::string_view setter_name);

  mutable std::mutex mu_;
  uint64_t next_token_ = 0x9E3779B97F4A7C15ULL;
  std::unordered_map<std::string, uint64_t> active_turns_;
  std::unordered_set<std::string> consumed_;
};

}  // namespace nyxium::iso

#endif  // NYXIUM_CORE_ISOLATION_ONE_SHOT_SETTER_REGISTRY_H_
