#include "nyxium_core/base/scoped_storage.h"

#include <array>
#include <charconv>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <locale>
#include <mutex>
#include <sstream>
#include <system_error>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#endif

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"

namespace nyxium::base {
namespace {

std::atomic<uint64_t> gNextInstanceId{1};

struct MemoSlot {
  uint64_t instance_id = 0;
  uint64_t generation = 0;
  std::string scope_key;
  std::string key;
  bool found = false;
  std::string value;
  bool occupied = false;
};

constexpr size_t kMemoBuckets = 64;
constexpr size_t kMemoWays = 4;

std::array<std::array<MemoSlot, kMemoWays>, kMemoBuckets>& ThreadMemo() {
  thread_local std::array<std::array<MemoSlot, kMemoWays>, kMemoBuckets> memo{};
  return memo;
}

size_t MemoBucketIndex(std::string_view scope_key, std::string_view key) {
  const uint32_t h = Fnv1a32(scope_key) ^ (Fnv1a32(key) * 2654435761U);
  return static_cast<size_t>(h % kMemoBuckets);
}

std::optional<std::string> ReadTextFileIfPresent(const std::filesystem::path& path) {
  std::error_code ec;
  if (!std::filesystem::exists(path, ec)) {
    return std::nullopt;
  }
  std::ifstream in(path, std::ios::binary);
  if (!in.is_open()) {
    return std::nullopt;
  }
  std::ostringstream oss;
  oss << in.rdbuf();
  return oss.str();
}

std::optional<std::string> DefaultWin32LoopbackExchange(int port,
                                                       std::string_view request_json,
                                                       int timeout_ms) {
#ifdef _WIN32
  WSADATA wsa{};
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
    return std::nullopt;
  }
  SOCKET sock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  if (sock == INVALID_SOCKET) {
    WSACleanup();
    return std::nullopt;
  }
  const DWORD tv = static_cast<DWORD>(timeout_ms > 0 ? timeout_ms : 5000);
  setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&tv), sizeof(tv));
  setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&tv), sizeof(tv));

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_port = htons(static_cast<uint16_t>(port));
  inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr);

  std::optional<std::string> out;
  if (connect(sock, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == 0) {
    std::string payload(request_json);
    if (payload.empty() || payload.back() != '\n') {
      payload.push_back('\n');
    }
    const int sent = send(sock, payload.data(), static_cast<int>(payload.size()), 0);
    if (sent == static_cast<int>(payload.size())) {
      constexpr size_t kMaxIpcReplyBytes = 4U * 1024U * 1024U;
      std::string resp;
      std::array<char, 2048> buf{};
      bool saw_eof_or_newline = false;
      bool overflow = false;
      for (;;) {
        const int n = recv(sock, buf.data(), static_cast<int>(buf.size()), 0);
        if (n > 0) {
          if (resp.size() + static_cast<size_t>(n) > kMaxIpcReplyBytes) {
            overflow = true;
            break;
          }
          resp.append(buf.data(), static_cast<size_t>(n));
          if (resp.find('\n') != std::string::npos) {
            saw_eof_or_newline = true;
            break;
          }
        } else if (n == 0) {
          saw_eof_or_newline = !resp.empty();
          break;
        } else {
          break;
        }
      }
      if (saw_eof_or_newline && !overflow) {
        out = resp;
      }
    }
  }
  closesocket(sock);
  WSACleanup();
  return out;
#else
  (void)port;
  (void)request_json;
  (void)timeout_ms;
  return std::nullopt;
#endif
}

std::optional<int> ParseValidPort(std::string_view raw) {
  const std::string s = TrimAscii(raw);
  if (s.empty()) return std::nullopt;
  int p = 0;
  const auto [ptr, ec] = std::from_chars(s.data(), s.data() + s.size(), p);
  if (ec != std::errc{} || ptr != s.data() + s.size() || p <= 0 || p > 65535) {
    return std::nullopt;
  }
  return p;
}

bool IsValidAsciiDecimal(std::string_view s) {
  if (s.empty()) {
    return false;
  }
  size_t i = 0;
  if (s[i] == '-' || s[i] == '+') {
    ++i;
  }
  bool has_digits = false;
  while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
    has_digits = true;
    ++i;
  }
  if (i < s.size() && s[i] == '.') {
    ++i;
    while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
      has_digits = true;
      ++i;
    }
  }
  if (!has_digits) {
    return false;
  }
  if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
    ++i;
    if (i < s.size() && (s[i] == '-' || s[i] == '+')) {
      ++i;
    }
    bool has_exp_digits = false;
    while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
      has_exp_digits = true;
      ++i;
    }
    if (!has_exp_digits) {
      return false;
    }
  }
  return i == s.size();
}

}  // namespace

ScopedProfileStorage::ScopedProfileStorage()
    : instance_id_(gNextInstanceId.fetch_add(1U, std::memory_order_relaxed)) {}

bool ScopedProfileStorage::CanAccessContext(const ContextScope& target,
                                            std::string_view caller_profile,
                                            uint32_t caller_ucid) {
  if (target.profile_id.empty()) {
    return false;
  }
  if (caller_profile == "*" && caller_ucid == 0U) {
    return true;
  }
  return caller_profile == target.profile_id && caller_ucid == target.user_context_id;
}

std::string ScopedProfileStorage::MakeScopeKey(const ContextScope& ctx) {
  std::string k;
  k.reserve(ctx.profile_id.size() + 16U);
  k.append(ctx.profile_id);
  k.push_back('\x1F');
  k.append(std::to_string(ctx.user_context_id));
  return k;
}

bool ScopedProfileStorage::Set(const ContextScope& target,
                               std::string_view caller_profile,
                               uint32_t caller_ucid,
                               std::string_view key,
                               std::string_view value) {
  if (key.empty() || !CanAccessContext(target, caller_profile, caller_ucid)) {
    return false;
  }
  const std::string scope_key = MakeScopeKey(target);
  {
    std::unique_lock lock(mutex_);
    scoped_entries_[scope_key][std::string(key)] = std::string(value);
  }
  generation_.fetch_add(1U, std::memory_order_release);
  return true;
}

bool ScopedProfileStorage::SetBatch(const ContextScope& target,
                                    std::string_view caller_profile,
                                    uint32_t caller_ucid,
                                    const std::unordered_map<std::string, std::string>& entries) {
  if (!CanAccessContext(target, caller_profile, caller_ucid)) {
    return false;
  }
  const std::string scope_key = MakeScopeKey(target);
  {
    std::unique_lock lock(mutex_);
    auto& dst = scoped_entries_[scope_key];
    for (const auto& [k, v] : entries) {
      if (!k.empty()) {
        dst[k] = v;
      }
    }
  }
  generation_.fetch_add(1U, std::memory_order_release);
  return true;
}

void ScopedProfileStorage::SetSwitch(std::string_view switch_name, std::string_view value) {
  {
    std::unique_lock lock(mutex_);
    switches_[std::string(switch_name)] = std::string(value);
  }
  generation_.fetch_add(1U, std::memory_order_release);
}

std::optional<std::string> ScopedProfileStorage::GetSwitchValue(
    std::string_view switch_name) const {
  std::shared_lock lock(mutex_);
  const auto it = switches_.find(std::string(switch_name));
  if (it == switches_.end()) {
    return std::nullopt;
  }
  return it->second;
}

bool ScopedProfileStorage::HasSwitch(std::string_view switch_name) const {
  std::shared_lock lock(mutex_);
  return switches_.find(std::string(switch_name)) != switches_.end();
}

bool ScopedProfileStorage::IsSwitchTrueOrPresent(std::string_view switch_name) const {
  const auto val = GetSwitchValue(switch_name);
  if (!val.has_value()) {
    return false;
  }
  const std::string low = ToLowerAscii(TrimAscii(*val));
  if (low == "false" || low == "0" || low == "off" || low == "no") {
    return false;
  }
  return true;
}

void ScopedProfileStorage::EnsureMirrorInitialized() {
  mirror_initialized_.store(true, std::memory_order_release);
}

uint64_t ScopedProfileStorage::Generation() const {
  return generation_.load(std::memory_order_acquire);
}

std::optional<std::string> ScopedProfileStorage::GetRawValue(const ContextScope& ctx,
                                                             std::string_view key) const {
  if (ctx.profile_id.empty() || key.empty()) {
    return std::nullopt;
  }
  if (ctx.is_worker && !mirror_initialized_.load(std::memory_order_acquire)) {
    return std::nullopt;
  }

  const uint64_t gen_before = generation_.load(std::memory_order_acquire);
  const std::string scope_key = MakeScopeKey(ctx);
  auto& buckets = ThreadMemo();
  auto& ways = buckets[MemoBucketIndex(scope_key, key)];

  for (const auto& slot : ways) {
    if (slot.occupied && slot.instance_id == instance_id_ && slot.generation == gen_before &&
        slot.scope_key == scope_key && slot.key == key) {
      return slot.found ? std::optional<std::string>(slot.value) : std::nullopt;
    }
  }

  std::optional<std::string> result;
  {
    std::shared_lock lock(mutex_);
    const auto sit = scoped_entries_.find(scope_key);
    if (sit != scoped_entries_.end()) {
      const auto kit = sit->second.find(std::string(key));
      if (kit != sit->second.end()) {
        result = kit->second;
      }
    }
  }

  const uint64_t gen_after = generation_.load(std::memory_order_acquire);
  if (gen_after == gen_before) {
    MemoSlot* target_slot = &ways[Fnv1a32(key) % kMemoWays];
    for (auto& slot : ways) {
      if (!slot.occupied || slot.instance_id != instance_id_ || slot.generation != gen_before) {
        target_slot = &slot;
        break;
      }
    }
    target_slot->occupied = true;
    target_slot->instance_id = instance_id_;
    target_slot->generation = gen_before;
    target_slot->scope_key = scope_key;
    target_slot->key = std::string(key);
    target_slot->found = result.has_value();
    target_slot->value = result.value_or("");
  }

  return result;
}

std::string ScopedProfileStorage::GetString(const ContextScope& ctx,
                                            std::string_view key,
                                            std::string_view fallback) const {
  const auto raw = GetRawValue(ctx, key);
  if (!raw.has_value() || raw->empty() || *raw == kDefaultSentinel) {
    return std::string(fallback);
  }
  return *raw;
}

std::optional<int64_t> ScopedProfileStorage::GetInt64(const ContextScope& ctx,
                                                      std::string_view key) const {
  const auto raw = GetRawValue(ctx, key);
  if (!raw.has_value() || raw->empty() || *raw == kDefaultSentinel) {
    return std::nullopt;
  }
  const std::string s = TrimAscii(*raw);
  int64_t val = 0;
  const auto [ptr, ec] = std::from_chars(s.data(), s.data() + s.size(), val);
  if (ec == std::errc{} && ptr == s.data() + s.size()) {
    return val;
  }
  return std::nullopt;
}

std::optional<double> ScopedProfileStorage::GetDouble(const ContextScope& ctx,
                                                      std::string_view key) const {
  const auto raw = GetRawValue(ctx, key);
  if (!raw.has_value() || raw->empty() || *raw == kDefaultSentinel) {
    return std::nullopt;
  }
  const std::string s = TrimAscii(*raw);
  if (!IsValidAsciiDecimal(s)) {
    return std::nullopt;
  }
  std::istringstream iss(s);
  iss.imbue(std::locale::classic());
  double val = 0.0;
  char trailing = '\0';
  if (!(iss >> val) || (iss >> trailing) || !std::isfinite(val)) {
    return std::nullopt;
  }
  return val;
}

std::optional<bool> ScopedProfileStorage::GetBool(const ContextScope& ctx,
                                                  std::string_view key) const {
  const auto raw = GetRawValue(ctx, key);
  if (!raw.has_value() || raw->empty() || *raw == kDefaultSentinel) {
    return std::nullopt;
  }
  const std::string low = ToLowerAscii(TrimAscii(*raw));
  if (low == "true" || low == "1" || low == "on" || low == "yes") return true;
  if (low == "false" || low == "0" || low == "off" || low == "no") return false;
  return std::nullopt;
}

LoadConfigResult ScopedProfileStorage::LoadProfileFromDirectory(
    const ContextScope& target,
    std::string_view user_data_dir,
    std::string_view expected_ipc_token,
    const IpcExchangeFn& ipc_fn,
    std::optional<int> cli_ipc_port) {
  LoadConfigResult res;
  if (target.profile_id.empty()) {
    return res;
  }

  EnsureMirrorInitialized();
  std::unordered_map<std::string, std::string> loaded;

  std::optional<int> resolved_port = cli_ipc_port;
  if (!resolved_port.has_value()) {
    if (const auto sw = GetSwitchValue(kSwitchIpcPort)) {
      resolved_port = ParseValidPort(*sw);
    }
  }

  if (resolved_port.has_value() && *resolved_port > 0 && *resolved_port <= 65535 &&
      expected_ipc_token.size() >= 32U) {
    const auto json_esc = [](std::string_view sv) {
      static constexpr char kHex[] = "0123456789abcdef";
      std::string o;
      o.reserve(sv.size() + 8U);
      for (unsigned char uch : sv) {
        switch (uch) {
          case '\\': o.append("\\\\"); break;
          case '"': o.append("\\\""); break;
          case '\b': o.append("\\b"); break;
          case '\f': o.append("\\f"); break;
          case '\n': o.append("\\n"); break;
          case '\r': o.append("\\r"); break;
          case '\t': o.append("\\t"); break;
          default:
            if (uch < 0x20U) {
              o.append("\\u00");
              o.push_back(kHex[(uch >> 4U) & 0x0FU]);
              o.push_back(kHex[uch & 0x0FU]);
            } else {
              o.push_back(static_cast<char>(uch));
            }
            break;
        }
      }
      return o;
    };
    const IpcExchangeFn requester = ipc_fn ? ipc_fn : DefaultWin32LoopbackExchange;
    const std::string req = "{\"type\":\"getconfig\",\"profileId\":\"" + json_esc(target.profile_id) +
                            "\",\"token\":\"" + json_esc(expected_ipc_token) + "\"}\n";
    if (const auto reply = requester(*resolved_port, req, kDefaultSocketTimeoutMs)) {
      auto parsed = ParseFlatJsonObject(*reply);
      const auto ok_it = parsed.find("ok");
      const bool ok_rejected =
          ok_it != parsed.end() && ToLowerAscii(TrimAscii(ok_it->second)) != "true";
      if (!parsed.empty() && parsed.find("error") == parsed.end() && !ok_rejected) {
        loaded = std::move(parsed);
        res.loaded_from_ipc = true;
      }
    }
  }

  if (!res.loaded_from_ipc && !user_data_dir.empty()) {
    const std::filesystem::path dir(user_data_dir);
    for (const char* filename : {"config.nyx", "network.nyx"}) {
      if (const auto content = ReadTextFileIfPresent(dir / filename)) {
        for (const auto& [k, v] : ParseEncodedConfigPayload(*content)) {
          loaded[k] = v;
        }
      }
    }
    res.loaded_from_disk = loaded.size();
  }

  if (!loaded.empty()) {
    SetBatch(target, "*", 0U, loaded);
  }
  return res;
}

bool ScopedProfileStorage::WriteScopedNetworkSnapshot(
    const ContextScope& target,
    std::string_view user_data_dir,
    const std::unordered_map<std::string, std::string>& updates,
    std::string_view caller_profile,
    uint32_t caller_ucid) {
  if (!CanAccessContext(target, caller_profile, caller_ucid)) {
    return false;
  }
  if (!SetBatch(target, caller_profile, caller_ucid, updates)) {
    return false;
  }
  if (user_data_dir.empty()) {
    return true;
  }
  std::unordered_map<std::string, std::string> snapshot;
  {
    std::shared_lock lock(mutex_);
    if (const auto it = scoped_entries_.find(MakeScopeKey(target)); it != scoped_entries_.end()) {
      snapshot = it->second;
    }
  }
  const std::filesystem::path path = std::filesystem::path(user_data_dir) / "network.nyx";
  std::ofstream out(path, std::ios::binary | std::ios::trunc);
  if (!out.is_open()) {
    return false;
  }
  out << SerializeEncodedConfigMap(snapshot);
  out.flush();
  return out.good();
}

void ScopedProfileStorage::ClearAll() {
  {
    std::unique_lock lock(mutex_);
    scoped_entries_.clear();
    switches_.clear();
  }
  generation_.fetch_add(1U, std::memory_order_release);
}

}  // namespace nyxium::base
