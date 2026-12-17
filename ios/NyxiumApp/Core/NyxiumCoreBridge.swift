import Foundation

/// Safe Swift 6 wrapper over the portable C++20 `nyxium_core` C ABI (`NyxiumCoreCBridge`).
public enum NyxiumCoreBridge: Sendable {
  public static func isForbiddenIP(_ ip: String) -> Bool {
    guard !ip.utf8.contains(0) else { return false }
    return ip.withCString { nyxium_is_forbidden_ip($0) }
  }

  public static func isLocalhostDomain(_ host: String) -> Bool {
    guard !host.utf8.contains(0) else { return false }
    return host.withCString { nyxium_is_localhost_domain($0) }
  }

  public static func validateDestinationURL(
    _ url: String,
    allowPrivate: Bool = false
  ) -> (allowed: Bool, reason: String, normalizedHost: String, port: UInt16) {
    guard !url.utf8.contains(0) else {
      return (false, "invalid_url", "", 0)
    }

    var reasonBuf = ContiguousArray<CChar>(repeating: 0, count: 256)
    var hostBuf = ContiguousArray<CChar>(repeating: 0, count: 2048)
    var port: UInt16 = 0

    let allowed = url.withCString { cUrl in
      reasonBuf.withUnsafeMutableBufferPointer { rPtr in
        hostBuf.withUnsafeMutableBufferPointer { hPtr in
          nyxium_validate_destination_url(
            cUrl,
            allowPrivate,
            rPtr.baseAddress,
            rPtr.count,
            hPtr.baseAddress,
            hPtr.count,
            &port
          )
        }
      }
    }

    return (
      allowed: allowed,
      reason: decodeCString(reasonBuf),
      normalizedHost: decodeCString(hostBuf),
      port: port
    )
  }

  public static func fnv1a32NonZero(_ input: String) -> UInt32 {
    if input.utf8.contains(0) {
      var hash: UInt32 = 0x811C9DC5
      for byte in input.utf8 {
        hash ^= UInt32(byte)
        hash &*= 0x01000193
      }
      return hash == 0 ? 0x811C9DC5 : hash
    }
    return input.withCString { nyxium_fnv1a32_nonzero($0) }
  }

  public static func constantTimeEquals(_ lhs: String, _ rhs: String) -> Bool {
    if lhs.utf8.contains(0) || rhs.utf8.contains(0) {
      let a = Array(lhs.utf8)
      let b = Array(rhs.utf8)
      var diff: UInt32 = UInt32(a.count ^ b.count)
      let maxLen = max(a.count, b.count)
      for i in 0..<maxLen {
        let ca = i < a.count ? a[i] : 0
        let cb = i < b.count ? b[i] : 0
        diff |= UInt32(ca ^ cb)
      }
      return diff == 0
    }
    return lhs.withCString { cLhs in
      rhs.withCString { cRhs in
        nyxium_constant_time_equals(cLhs, cRhs)
      }
    }
  }

  public static func encodeConfigLine(_ plain: String) -> String {
    guard !plain.isEmpty, !plain.utf8.contains(0) else {
      return ""
    }
    return plain.withCString { cPlain in
      let initialCap = max(plain.utf8.count * 2 + 1, 64)
      var buf = ContiguousArray<CChar>(repeating: 0, count: initialCap)
      let needed = buf.withUnsafeMutableBufferPointer { ptr in
        nyxium_encode_config_line(cPlain, ptr.baseAddress, ptr.count)
      }
      if needed >= initialCap {
        buf = ContiguousArray<CChar>(repeating: 0, count: needed + 1)
        _ = buf.withUnsafeMutableBufferPointer { ptr in
          nyxium_encode_config_line(cPlain, ptr.baseAddress, ptr.count)
        }
      }
      return decodeCString(buf)
    }
  }

  public static func decodeConfigLine(_ encoded: String) -> String? {
    guard !encoded.utf8.contains(0) else {
      return nil
    }
    let trimmed = encoded.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
      return ""
    }
    return trimmed.withCString { cEncoded in
      let initialCap = max(trimmed.utf8.count / 2 + 16, 64)
      var buf = ContiguousArray<CChar>(repeating: 0, count: initialCap)
      let needed = buf.withUnsafeMutableBufferPointer { ptr in
        nyxium_decode_config_line(cEncoded, ptr.baseAddress, ptr.count)
      }
      if needed == 0 {
        return nil
      }
      if needed >= initialCap {
        buf = ContiguousArray<CChar>(repeating: 0, count: needed + 1)
        let second = buf.withUnsafeMutableBufferPointer { ptr in
          nyxium_decode_config_line(cEncoded, ptr.baseAddress, ptr.count)
        }
        if second == 0 {
          return nil
        }
      }
      return decodeCString(buf)
    }
  }

  private static func decodeCString(_ buffer: ContiguousArray<CChar>) -> String {
    buffer.withUnsafeBufferPointer { ptr in
      guard let base = ptr.baseAddress else { return "" }
      return String(cString: base)
    }
  }
}
