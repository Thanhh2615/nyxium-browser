#ifndef NYXIUM_CORE_FINGERPRINT_STOCK_COST_PARITY_H_
#define NYXIUM_CORE_FINGERPRINT_STOCK_COST_PARITY_H_

#include <any>
#include <cstdint>
#include <mutex>
#include <string>
#include <string_view>
#include <unordered_map>

#include "nyxium_core/base/scoped_storage.h"

namespace nyxium::fp {

enum class CpuMathArch {
  kIntel,
  kAmd,
  kArm64,
};

struct ExecutionContext {
  base::ContextScope scope;
  bool has_widget = true;
  bool is_outer_attached = true;
};

class ParityMemoTable {
 public:
  void Clear();

  template <typename T>
  bool TryGet(const base::ContextScope& scope,
              std::string_view key,
              uint64_t generation,
              T& out) const {
    const std::string map_key = MakeMemoKey(scope, key);
    std::lock_guard<std::mutex> lock(mu_);
    const auto it = entries_.find(map_key);
    if (it == entries_.end() || it->second.generation != generation) {
      return false;
    }
    if (const T* ptr = std::any_cast<T>(&it->second.value)) {
      out = *ptr;
      return true;
    }
    return false;
  }

  template <typename T>
  void Put(const base::ContextScope& scope,
           std::string_view key,
           uint64_t generation,
           const T& value) {
    const std::string map_key = MakeMemoKey(scope, key);
    std::lock_guard<std::mutex> lock(mu_);
    entries_[map_key] = MemoEntry{generation, std::any(value)};
  }

 private:
  struct MemoEntry {
    uint64_t generation = 0;
    std::any value;
  };

  static std::string MakeMemoKey(const base::ContextScope& scope, std::string_view key);

  mutable std::mutex mu_;
  std::unordered_map<std::string, MemoEntry> entries_;
};

// Executes stock_fn() FIRST to preserve timing/cost parity with unspoofed builds,
// returns stock immediately if detached (widget/outer frame gone), and otherwise
// memoizes spoofed values keyed by (profile_id, user_context_id, generation, key).
template <typename T, typename StockFn, typename SpoofFn>
T ResolveWithStockCostParity(const ExecutionContext& exec,
                             const base::ScopedProfileStorage& storage,
                             ParityMemoTable& memo,
                             std::string_view key,
                             StockFn&& stock_fn,
                             SpoofFn&& spoof_fn) {
  T stock_value = stock_fn();
  if (!exec.has_widget || !exec.is_outer_attached) {
    return stock_value;
  }

  const uint64_t gen = storage.Generation();
  T cached{};
  if (memo.TryGet(exec.scope, key, gen, cached)) {
    return cached;
  }

  T spoofed = spoof_fn(stock_value);
  memo.Put(exec.scope, key, gen, spoofed);
  return spoofed;
}

CpuMathArch ParseCpuMathArch(std::string_view arch_name);

// Deterministic cross-architecture transcendental math parity helper.
double ComputeParityMath(CpuMathArch arch, std::string_view op, double x);

}  // namespace nyxium::fp

#endif  // NYXIUM_CORE_FINGERPRINT_STOCK_COST_PARITY_H_
