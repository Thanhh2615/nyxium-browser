#include "nyxium_core/base/crypto_codec.h"

#include <algorithm>
#include <array>
#include <cctype>
#include <cstring>

namespace nyxium::base {
namespace {

uint32_t Rotl32(uint32_t v, unsigned bits) {
  return (v << bits) | (v >> (32U - bits));
}

int HexDigitValue(char ch) {
  if (ch >= '0' && ch <= '9') return ch - '0';
  if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
  if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
  return -1;
}

std::string HexEncode(std::string_view raw) {
  static constexpr char kHex[] = "0123456789abcdef";
  std::string out;
  out.reserve(raw.size() * 2U);
  for (unsigned char b : raw) {
    out.push_back(kHex[(b >> 4U) & 0x0FU]);
    out.push_back(kHex[b & 0x0FU]);
  }
  return out;
}

std::optional<std::string> HexDecode(std::string_view hex) {
  if ((hex.size() & 1U) != 0U) {
    return std::nullopt;
  }
  std::string out;
  out.reserve(hex.size() / 2U);
  for (size_t i = 0; i < hex.size(); i += 2U) {
    const int hi = HexDigitValue(hex[i]);
    const int lo = HexDigitValue(hex[i + 1U]);
    if (hi < 0 || lo < 0) {
      return std::nullopt;
    }
    out.push_back(static_cast<char>((hi << 4) | lo));
  }
  return out;
}

bool WildcardMatchImpl(std::string_view pat, std::string_view str) {
  size_t p = 0;
  size_t s = 0;
  size_t star = std::string_view::npos;
  size_t match = 0;
  while (s < str.size()) {
    if (p < pat.size() && (pat[p] == '?' || pat[p] == str[s])) {
      ++p;
      ++s;
    } else if (p < pat.size() && pat[p] == '*') {
      star = p++;
      match = s;
    } else if (star != std::string_view::npos) {
      p = star + 1U;
      s = ++match;
    } else {
      return false;
    }
  }
  while (p < pat.size() && pat[p] == '*') {
    ++p;
  }
  return p == pat.size();
}

void SkipWs(std::string_view s, size_t& i) {
  while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) {
    ++i;
  }
}

std::optional<std::string> ParseJsonStringToken(std::string_view s, size_t& i) {
  if (i >= s.size() || s[i] != '"') {
    return std::nullopt;
  }
  ++i;
  std::string out;
  while (i < s.size()) {
    const char ch = s[i++];
    if (ch == '"') {
      return out;
    }
    if (ch == '\\') {
      if (i >= s.size()) return std::nullopt;
      const char esc = s[i++];
      switch (esc) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'b': out.push_back('\b'); break;
        case 'f': out.push_back('\f'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        default: out.push_back(esc); break;
      }
    } else {
      out.push_back(ch);
    }
  }
  return std::nullopt;
}

bool SkipJsonValueToken(std::string_view s, size_t& i) {
  SkipWs(s, i);
  if (i >= s.size()) return false;
  if (s[i] == '"') {
    return ParseJsonStringToken(s, i).has_value();
  }
  if (s[i] == '{' || s[i] == '[') {
    int depth = 0;
    bool in_str = false;
    bool esc = false;
    while (i < s.size()) {
      const char ch = s[i++];
      if (esc) {
        esc = false;
      } else if (in_str) {
        if (ch == '\\') esc = true;
        else if (ch == '"') in_str = false;
      } else {
        if (ch == '"') in_str = true;
        else if (ch == '{' || ch == '[') ++depth;
        else if (ch == '}' || ch == ']') {
          if (--depth <= 0) {
            return depth == 0;
          }
        }
      }
    }
    return false;
  }
  const size_t start = i;
  while (i < s.size() && s[i] != ',' && s[i] != '}' && s[i] != ']' &&
         s[i] != ' ' && s[i] != '\t' && s[i] != '\r' && s[i] != '\n') {
    ++i;
  }
  return i > start;
}

}  // namespace

std::string ToLowerAscii(std::string_view s) {
  std::string out(s);
  std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
    return static_cast<char>(std::tolower(c));
  });
  return out;
}

std::string TrimAscii(std::string_view s) {
  size_t b = 0;
  size_t e = s.size();
  while (b < e && std::isspace(static_cast<unsigned char>(s[b]))) {
    ++b;
  }
  while (e > b && std::isspace(static_cast<unsigned char>(s[e - 1U]))) {
    --e;
  }
  return std::string(s.substr(b, e - b));
}

uint32_t Fnv1a32(std::string_view input) {
  uint32_t h = 0x811C9DC5U;
  for (unsigned char c : input) {
    h ^= c;
    h *= 0x01000193U;
  }
  return h;
}

std::string Base64Encode(std::string_view raw_bytes) {
  static constexpr char kAlphabet[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((raw_bytes.size() + 2U) / 3U) * 4U);
  uint32_t val = 0;
  int valb = -6;
  for (unsigned char c : raw_bytes) {
    val = (val << 8U) + c;
    valb += 8;
    while (valb >= 0) {
      out.push_back(kAlphabet[(val >> static_cast<unsigned>(valb)) & 0x3FU]);
      valb -= 6;
    }
  }
  if (valb > -6) {
    out.push_back(kAlphabet[((val << 8U) >> static_cast<unsigned>(valb + 8)) & 0x3FU]);
  }
  while ((out.size() % 4U) != 0U) {
    out.push_back('=');
  }
  return out;
}

std::string Sha1Base64(std::string_view input) {
  uint32_t h0 = 0x67452301U;
  uint32_t h1 = 0xEFCDAB89U;
  uint32_t h2 = 0x98BADCFEU;
  uint32_t h3 = 0x10325476U;
  uint32_t h4 = 0xC3D2E1F0U;

  std::string msg(input);
  const uint64_t bit_len = static_cast<uint64_t>(msg.size()) * 8ULL;
  msg.push_back(static_cast<char>(0x80U));
  while ((msg.size() % 64U) != 56U) {
    msg.push_back('\0');
  }
  for (int i = 7; i >= 0; --i) {
    msg.push_back(static_cast<char>((bit_len >> (i * 8)) & 0xFFU));
  }

  for (size_t offset = 0; offset < msg.size(); offset += 64U) {
    std::array<uint32_t, 80> w{};
    for (size_t i = 0; i < 16U; ++i) {
      const size_t idx = offset + i * 4U;
      w[i] = (static_cast<uint32_t>(static_cast<unsigned char>(msg[idx])) << 24U) |
             (static_cast<uint32_t>(static_cast<unsigned char>(msg[idx + 1U])) << 16U) |
             (static_cast<uint32_t>(static_cast<unsigned char>(msg[idx + 2U])) << 8U) |
             static_cast<uint32_t>(static_cast<unsigned char>(msg[idx + 3U]));
    }
    for (size_t i = 16; i < 80U; ++i) {
      w[i] = Rotl32(w[i - 3U] ^ w[i - 8U] ^ w[i - 14U] ^ w[i - 16U], 1U);
    }

    uint32_t a = h0;
    uint32_t b = h1;
    uint32_t c = h2;
    uint32_t d = h3;
    uint32_t e = h4;
    for (size_t i = 0; i < 80U; ++i) {
      uint32_t f = 0;
      uint32_t k = 0;
      if (i < 20U) {
        f = (b & c) | ((~b) & d);
        k = 0x5A827999U;
      } else if (i < 40U) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1U;
      } else if (i < 60U) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDCU;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6U;
      }
      const uint32_t temp = Rotl32(a, 5U) + f + e + k + w[i];
      e = d;
      d = c;
      c = Rotl32(b, 30U);
      b = a;
      a = temp;
    }
    h0 += a;
    h1 += b;
    h2 += c;
    h3 += d;
    h4 += e;
  }

  std::array<uint8_t, 20> digest{};
  const std::array<uint32_t, 5> words = {h0, h1, h2, h3, h4};
  for (size_t i = 0; i < 5U; ++i) {
    digest[i * 4U] = static_cast<uint8_t>((words[i] >> 24U) & 0xFFU);
    digest[i * 4U + 1U] = static_cast<uint8_t>((words[i] >> 16U) & 0xFFU);
    digest[i * 4U + 2U] = static_cast<uint8_t>((words[i] >> 8U) & 0xFFU);
    digest[i * 4U + 3U] = static_cast<uint8_t>(words[i] & 0xFFU);
  }
  return Base64Encode(std::string_view(reinterpret_cast<const char*>(digest.data()), digest.size()));
}

int ClampInt64ToInt(int64_t val, int min_val, int max_val) {
  return static_cast<int>(
      std::clamp<int64_t>(val, static_cast<int64_t>(min_val), static_cast<int64_t>(max_val)));
}

bool ConstantTimeEquals(std::string_view a, std::string_view b) {
  volatile uint32_t diff = static_cast<uint32_t>(a.size() ^ b.size());
  const size_t max_len = std::max(a.size(), b.size());
  for (size_t i = 0; i < max_len; ++i) {
    const unsigned char ca = (i < a.size()) ? static_cast<unsigned char>(a[i]) : 0U;
    const unsigned char cb = (i < b.size()) ? static_cast<unsigned char>(b[i]) : 0U;
    diff = diff | static_cast<uint32_t>(ca ^ cb);
  }
  return diff == 0U;
}

std::string RotateHexChunk7ForDecode(std::string_view s) {
  if (s.size() <= 7U) {
    return std::string(s);
  }
  std::string tail(s.substr(0, 7U));
  std::reverse(tail.begin(), tail.end());
  return std::string(s.substr(7U)) + tail;
}

std::string EncodeConfigLine(std::string_view plaintext) {
  const std::string hex = HexEncode(plaintext);
  if (hex.size() <= 7U) {
    return hex;
  }
  const size_t tail_start = hex.size() - 7U;
  std::string head(hex.substr(tail_start));
  std::reverse(head.begin(), head.end());
  return head + hex.substr(0, tail_start);
}

std::optional<std::string> DecodeConfigLine(std::string_view hex_ciphertext) {
  const std::string rotated = RotateHexChunk7ForDecode(TrimAscii(hex_ciphertext));
  return HexDecode(rotated);
}

std::unordered_map<std::string, std::string> ParseEncodedConfigPayload(std::string_view payload) {
  std::unordered_map<std::string, std::string> out;
  size_t pos = 0;
  while (pos <= payload.size()) {
    size_t nl = payload.find('\n', pos);
    if (nl == std::string_view::npos) {
      nl = payload.size();
    }
    const std::string trimmed = TrimAscii(payload.substr(pos, nl - pos));
    pos = nl + 1U;
    if (trimmed.empty()) {
      continue;
    }
    std::string decoded;
    if (trimmed.find(':') != std::string::npos) {
      decoded = trimmed;
    } else {
      const auto maybe = DecodeConfigLine(trimmed);
      if (!maybe.has_value()) {
        continue;
      }
      decoded = *maybe;
    }
    const size_t colon = decoded.find(':');
    if (colon == std::string::npos) {
      continue;
    }
    const std::string key = TrimAscii(std::string_view(decoded).substr(0, colon));
    const std::string value = TrimAscii(std::string_view(decoded).substr(colon + 1U));
    if (!key.empty()) {
      out[key] = value;
    }
  }
  return out;
}

std::string SerializeEncodedConfigMap(const std::unordered_map<std::string, std::string>& entries) {
  std::string out;
  for (const auto& [k, v] : entries) {
    out.append(EncodeConfigLine(k + ":" + v));
    out.push_back('\n');
  }
  return out;
}

bool MatchesWildcardOrPipe(std::string_view pattern, std::string_view candidate) {
  if (pattern.empty()) {
    return false;
  }
  const std::string low_candidate = ToLowerAscii(candidate);
  size_t pos = 0;
  while (pos <= pattern.size()) {
    size_t bar = pattern.find('|', pos);
    if (bar == std::string_view::npos) bar = pattern.size();
    const std::string tok = ToLowerAscii(TrimAscii(pattern.substr(pos, bar - pos)));
    pos = bar + 1U;
    if (tok.empty()) continue;
    if (tok.find('*') != std::string::npos || tok.find('?') != std::string::npos) {
      if (WildcardMatchImpl(tok, low_candidate)) return true;
    } else if (low_candidate.find(tok) != std::string::npos) {
      return true;
    }
  }
  return false;
}

std::optional<std::string> ExtractSimpleJsonField(std::string_view json, std::string_view key) {
  const auto flat = ParseFlatJsonObject(json);
  const auto it = flat.find(std::string(key));
  if (it != flat.end()) {
    return it->second;
  }
  return std::nullopt;
}

std::unordered_map<std::string, std::string> ParseFlatJsonObject(std::string_view json) {
  std::unordered_map<std::string, std::string> out;
  size_t i = 0;
  SkipWs(json, i);
  if (i >= json.size() || json[i] != '{') {
    return out;
  }
  ++i;
  bool closed = false;
  bool expect_comma = false;
  while (i < json.size()) {
    SkipWs(json, i);
    if (i >= json.size()) {
      return {};
    }
    if (json[i] == '}') {
      ++i;
      closed = true;
      break;
    }
    if (expect_comma) {
      if (json[i] != ',') {
        return {};
      }
      ++i;
      SkipWs(json, i);
      if (i >= json.size() || json[i] == '}') {
        return {};
      }
    }
    const auto parsed_key = ParseJsonStringToken(json, i);
    if (!parsed_key.has_value()) {
      return {};
    }
    SkipWs(json, i);
    if (i >= json.size() || json[i] != ':') {
      return {};
    }
    ++i;
    SkipWs(json, i);
    if (i < json.size() && json[i] == '"') {
      const auto val = ParseJsonStringToken(json, i);
      if (!val.has_value()) return {};
      out.insert_or_assign(*parsed_key, *val);
    } else {
      const size_t val_start = i;
      if (!SkipJsonValueToken(json, i)) {
        return {};
      }
      const std::string raw = TrimAscii(json.substr(val_start, i - val_start));
      if (raw.empty()) {
        return {};
      }
      out.insert_or_assign(*parsed_key, raw);
    }
    expect_comma = true;
  }
  if (!closed) {
    return {};
  }
  SkipWs(json, i);
  if (i != json.size()) {
    return {};
  }
  return out;
}

}  // namespace nyxium::base
