import Foundation
import Network

/// Direct-mode TLS ClientHello SNI 3-chunk fragmenter with 4ms paced NWConnection transmission.
public enum TlsSniFragmenter {
    /// Detects TLS Handshake record (`0x16`) with TLS major version (`0x03`) and ClientHello handshake type (`0x01`).
    public static func isTlsClientHello(_ data: Data) -> Bool {
        guard data.count >= 6 else { return false }
        let start = data.startIndex
        return data[start] == 0x16
            && data[data.index(start, offsetBy: 1)] == 0x03
            && data[data.index(start, offsetBy: 5)] == 0x01
    }

    /// Splits a TLS ClientHello into up to 3 chunks (`p1` in `[1..64]`, `p2 <= 40B`, `p3 = remainder`).
    /// Non-ClientHello payloads are returned untouched as `[data]`.
    public static func splitClientHello(_ data: Data, firstFragmentSize: Int = 2) -> [Data] {
        guard isTlsClientHello(data) else {
            return [data]
        }

        let safeFirst = max(1, min(64, firstFragmentSize, data.count - 1))
        let splitIdx = data.index(data.startIndex, offsetBy: safeFirst)
        let p1 = Data(data[data.startIndex..<splitIdx])
        let rest = data[splitIdx..<data.endIndex]

        if rest.count > 40 {
            let midCount = min(40, rest.count / 2)
            let midIdx = rest.index(rest.startIndex, offsetBy: midCount)
            let p2 = Data(rest[rest.startIndex..<midIdx])
            let p3 = Data(rest[midIdx..<rest.endIndex])
            return [p1, p2, p3]
        }
        return [p1, Data(rest)]
    }

    /// Sends fragmented chunks sequentially over `NWConnection`, awaiting `.contentProcessed` and pacing by 4ms.
    public static func sendFragmented(
        _ data: Data,
        firstFragmentSize: Int = 2,
        pacingNanoseconds: UInt64 = 4_000_000,
        on connection: NWConnection
    ) async throws {
        let chunks = splitClientHello(data, firstFragmentSize: firstFragmentSize)
        for (index, chunk) in chunks.enumerated() {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                connection.send(content: chunk, completion: .contentProcessed { error in
                    if let error {
                        continuation.resume(throwing: error)
                    } else {
                        continuation.resume()
                    }
                })
            }
            if index + 1 < chunks.count && pacingNanoseconds > 0 {
                try await Task.sleep(nanoseconds: pacingNanoseconds)
            }
        }
    }
}
