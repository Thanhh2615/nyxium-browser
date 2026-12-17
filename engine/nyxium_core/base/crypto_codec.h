#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>

namespace nyxium::base {

inline constexpr std::string_view kDefaultSentinel = "Default";

std::string ToLowerAscii(std::string_view s);
std::string TrimAscii(std::string_view s);
uint32_t Fnv1a32(std::string_view input);
std::string Base64Encode(std::string_view raw_bytes);
std::string Sha1Base64(std::string_view input);
int ClampInt64ToInt(int64_t val, int min_val, int max_val);
bool ConstantTimeEquals(std::string_view a, std::string_view b);

// Hex chunk-7 rotation + ':' (0x3A) scoped config serialization codec.
std::string RotateHexChunk7ForDecode(std::string_view s);
std::string EncodeConfigLine(std::string_view plaintext);
std::optional<std::string> DecodeConfigLine(std::string_view hex_ciphertext);
std::unordered_map<std::string, std::string> ParseEncodedConfigPayload(std::string_view payload);
std::string SerializeEncodedConfigMap(const std::unordered_map<std::string, std::string>& entries);

bool MatchesWildcardOrPipe(std::string_view pattern, std::string_view candidate);
std::optional<std::string> ExtractSimpleJsonField(std::string_view json, std::string_view key);
std::unordered_map<std::string, std::string> ParseFlatJsonObject(std::string_view json);

}  // namespace nyxium::base
