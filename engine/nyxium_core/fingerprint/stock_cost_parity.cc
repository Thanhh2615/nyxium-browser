#include "nyxium_core/fingerprint/stock_cost_parity.h"

#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>

#include "nyxium_core/base/crypto_codec.h"

namespace nyxium::fp {

void ParityMemoTable::Clear() {
  std::lock_guard<std::mutex> lock(mu_);
  entries_.clear();
}

std::string ParityMemoTable::MakeMemoKey(const base::ContextScope& scope, std::string_view key) {
  return scope.profile_id + "|" + std::to_string(scope.user_context_id) + "|" + std::string(key);
}

CpuMathArch ParseCpuMathArch(std::string_view arch_name) {
  const std::string low = base::ToLowerAscii(base::TrimAscii(arch_name));
  if (low == "arm64" || low == "aarch64" || low == "apple" || low == "qualcomm") {
    return CpuMathArch::kArm64;
  }
  if (low == "amd" || low == "ryzen" || low == "epyc") {
    return CpuMathArch::kAmd;
  }
  return CpuMathArch::kIntel;
}

double ComputeParityMath(CpuMathArch arch, std::string_view op, double x) {
  const std::string low_op = base::ToLowerAscii(op);
  double base_val = x;
  if (low_op == "sin") {
    base_val = std::sin(x);
  } else if (low_op == "cos") {
    base_val = std::cos(x);
  } else if (low_op == "exp") {
    base_val = std::exp(x);
  } else if (low_op == "sqrt") {
    base_val = (x < 0.0) ? std::numeric_limits<double>::quiet_NaN() : std::sqrt(x);
  } else if (low_op == "rsqrt") {
    base_val = (x <= 0.0) ? std::numeric_limits<double>::quiet_NaN() : (1.0 / std::sqrt(x));
  }

  if (!std::isfinite(base_val)) {
    return base_val;
  }

  uint64_t bits = std::bit_cast<uint64_t>(base_val);
  // Simulate repeatable 1-2 ULP vendor micro-differences between x86 fdlibm/RCPPS
  // paths and ARM64 FMA/IEEE rounding without shifting macroscopic values.
  if (arch == CpuMathArch::kIntel) {
    if ((bits & 0xFFFFFFFFFFFFULL) != 0ULL) {
      bits ^= 0x1ULL;
    }
  } else if (arch == CpuMathArch::kAmd) {
    if ((bits & 0xFFFFFFFFFFFFULL) > 2ULL) {
      bits ^= 0x2ULL;
    }
  }
  return std::bit_cast<double>(bits);
}

}  // namespace nyxium::fp
