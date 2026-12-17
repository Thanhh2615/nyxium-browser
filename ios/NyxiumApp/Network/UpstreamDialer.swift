import Darwin
import Foundation
import Network
import Security
import os

/// Mutable per-profile runtime configuration consumed by the active loopback relay.
public struct RelayRuntimeConfig: Sendable, Equatable {
    public var upstream: ProfileProxyConfig?
    public var upstreamPassword: String?
    public var dohMode: DohMode
    public var dohCustomURL: String?
    public var tlsFragmentEnabled: Bool
    public var tlsFragmentSize: Int
    public var stripTrackingParams: Bool
    public var cnameUncloakEnabled: Bool

    public static let defaultDirect = RelayRuntimeConfig()

    public init(
        upstream: ProfileProxyConfig? = nil,
        upstreamPassword: String? = nil,
        dohMode: DohMode = .off,
        dohCustomURL: String? = nil,
        tlsFragmentEnabled: Bool = false,
        tlsFragmentSize: Int = 2,
        stripTrackingParams: Bool = true,
        cnameUncloakEnabled: Bool = true
    ) {
        self.upstream = upstream
        self.upstreamPassword = upstreamPassword
        self.dohMode = dohMode
        self.dohCustomURL = dohCustomURL
        self.tlsFragmentEnabled = tlsFragmentEnabled
        self.tlsFragmentSize = max(1, min(64, tlsFragmentSize))
        self.stripTrackingParams = stripTrackingParams
        self.cnameUncloakEnabled = cnameUncloakEnabled
    }
}

/// Typed dialer errors produced during SSRF validation, DNS/DoH lookup, or proxy handshakes.
public enum UpstreamDialerError: LocalizedError, Equatable, Sendable {
    case ssrfBlocked(String)
    case dnsResolutionFailed(String)
    case handshakeTimeout
    case handshakeBufferExceeded
    case upstreamClosed
    case upstreamConnectRejected(String)
    case socks5AuthMethodRejected(UInt8)
    case socks5AuthFailed
    case socks5ConnectFailed(UInt8)
    case invalidCredentials(String)
    case invalidTargetHost(String)
    case networkFailure(String)
    case cnameCloaked(String)

    public var errorDescription: String? {
        switch self {
        case .ssrfBlocked(let reason):
            return "Kết nối bị chặn bởi chính sách bảo mật SSRF (\(reason))."
        case .dnsResolutionFailed(let detail):
            return "Không thể phân giải tên miền: \(detail)"
        case .handshakeTimeout:
            return "Hết thời gian chờ bắt tay kết nối (15s)."
        case .handshakeBufferExceeded:
            return "Kích thước phản hồi bắt tay vượt quá giới hạn 16 KiB."
        case .upstreamClosed:
            return "Kết nối đích hoặc proxy đã đóng đột ngột."
        case .upstreamConnectRejected(let statusLine):
            return "Proxy từ chối yêu cầu CONNECT: \(statusLine)"
        case .socks5AuthMethodRejected(let method):
            return "Máy chủ SOCKS5 từ chối phương thức xác thực (\(method))."
        case .socks5AuthFailed:
            return "Xác thực SOCKS5 RFC 1929 thất bại."
        case .socks5ConnectFailed(let reply):
            return "Yêu cầu SOCKS5 CONNECT thất bại (mã \(reply))."
        case .invalidCredentials(let msg):
            return "Thông tin xác thực proxy không hợp lệ: \(msg)"
        case .invalidTargetHost(let host):
            return "Tên miền hoặc địa chỉ đích không hợp lệ: \(host)"
        case .networkFailure(let detail):
            return "Lỗi mạng: \(detail)"
        case .cnameCloaked(let cname):
            return "Bị chặn bởi Nyxium Shield do CNAME trỏ về tracker (\(cname))."
        }
    }

    public var isSsrfBlocked: Bool {
        if case .ssrfBlocked = self { return true }
        return false
    }

    public var shouldAbortMultiIpFallback: Bool {
        switch self {
        case .ssrfBlocked,
             .cnameCloaked,
             .invalidCredentials,
             .invalidTargetHost,
             .socks5AuthMethodRejected,
             .socks5AuthFailed,
             .socks5ConnectFailed,
             .upstreamConnectRejected:
            return true
        case .dnsResolutionFailed,
             .handshakeTimeout,
             .handshakeBufferExceeded,
             .upstreamClosed,
             .networkFailure:
            return false
        }
    }
}

/// Thread-safe async wrapper around an `NWConnection` supporting buffered remainder bytes,
/// half-close EOF tracking, and activity timestamps for idle tunnel enforcement.
public final class RelayStreamConnection: @unchecked Sendable {
    private struct State: Sendable {
        var buffered: Data
        var eofReached = false
        var cancelled = false
        var isReady = false
        var terminalError: (any Error)?
        var readyContinuation: CheckedContinuation<Void, Error>?
        var lastActivityUptimeNanos: UInt64
    }

    public let rawConnection: NWConnection
    private let queue: DispatchQueue
    private let lock: OSAllocatedUnfairLock<State>

    private static let doubleCRLF = Data([0x0D, 0x0A, 0x0D, 0x0A])

    public init(
        connection: NWConnection,
        queue: DispatchQueue,
        initialBuffer: Data = Data()
    ) {
        self.rawConnection = connection
        self.queue = queue
        self.lock = OSAllocatedUnfairLock(
            initialState: State(
                buffered: initialBuffer,
                lastActivityUptimeNanos: DispatchTime.now().uptimeNanoseconds
            )
        )
    }

    public var lastActivityNanoseconds: UInt64 {
        lock.withLock { $0.lastActivityUptimeNanos }
    }

    public var isCancelled: Bool {
        lock.withLock { $0.cancelled }
    }

    public func touchActivity() {
        lock.withLock { state in
            state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
        }
    }

    public func prependBufferedData(_ data: Data) {
        guard !data.isEmpty else { return }
        lock.withLock { state in
            if state.buffered.isEmpty {
                state.buffered = data
            } else {
                var merged = data
                merged.append(state.buffered)
                state.buffered = merged
            }
        }
    }

    public func startAndWaitUntilReady(timeoutSeconds: TimeInterval) async throws {
        let timeoutNanos = UInt64(max(0.05, timeoutSeconds) * 1_000_000_000)
        let timeoutTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: timeoutNanos)
            guard !Task.isCancelled, let self else { return }
            self.abortPendingReadyWait(with: UpstreamDialerError.handshakeTimeout)
        }
        defer { timeoutTask.cancel() }

        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                let immediateResult: Result<Void, Error>? = lock.withLock { state in
                    if state.isReady {
                        return .success(())
                    }
                    if let err = state.terminalError {
                        return .failure(err)
                    }
                    if state.cancelled {
                        return .failure(UpstreamDialerError.upstreamClosed)
                    }
                    state.readyContinuation = continuation
                    return nil
                }

                if let immediateResult {
                    switch immediateResult {
                    case .success:
                        continuation.resume()
                    case .failure(let err):
                        continuation.resume(throwing: err)
                    }
                    return
                }

                rawConnection.stateUpdateHandler = { [weak self] newState in
                    guard let self else { return }
                    switch newState {
                    case .ready:
                        let cont = self.lock.withLock { state -> CheckedContinuation<Void, Error>? in
                            state.isReady = true
                            state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
                            let pending = state.readyContinuation
                            state.readyContinuation = nil
                            return pending
                        }
                        cont?.resume()
                    case .waiting(let nwError):
                        if UpstreamDialer.isDefinitiveWaitingFailure(nwError) {
                            self.abortPendingReadyWait(with: UpstreamDialerError.networkFailure(nwError.localizedDescription))
                        }
                    case .failed(let nwError):
                        self.abortPendingReadyWait(with: UpstreamDialerError.networkFailure(nwError.localizedDescription))
                    case .cancelled:
                        let cont = self.lock.withLock { state -> CheckedContinuation<Void, Error>? in
                            state.cancelled = true
                            state.eofReached = true
                            if state.terminalError == nil {
                                state.terminalError = UpstreamDialerError.upstreamClosed
                            }
                            let pending = state.readyContinuation
                            state.readyContinuation = nil
                            return pending
                        }
                        cont?.resume(throwing: UpstreamDialerError.upstreamClosed)
                    default:
                        break
                    }
                }

                rawConnection.start(queue: queue)
            }
        } onCancel: { [weak self] in
            self?.abortPendingReadyWait(with: UpstreamDialerError.upstreamClosed)
        }
    }

    private func abortPendingReadyWait(with error: Error) {
        let cont = lock.withLock { state -> CheckedContinuation<Void, Error>? in
            guard !state.isReady else { return nil }
            state.cancelled = true
            state.eofReached = true
            if state.terminalError == nil {
                state.terminalError = error
            }
            let pending = state.readyContinuation
            state.readyContinuation = nil
            return pending
        }
        rawConnection.stateUpdateHandler = nil
        rawConnection.cancel()
        cont?.resume(throwing: error)
    }

    /// Configures steady-state handlers for an already-accepted server-side `NWConnection`.
    public func startAcceptedConnection() {
        rawConnection.stateUpdateHandler = { [weak self] newState in
            guard let self else { return }
            switch newState {
            case .ready:
                self.lock.withLock { state in
                    state.isReady = true
                    state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
                }
            case .failed, .cancelled:
                self.lock.withLock { state in
                    state.eofReached = true
                    state.cancelled = true
                }
            default:
                break
            }
        }
        rawConnection.start(queue: queue)
    }

    public func readNextChunk() async throws -> Data? {
        let preRead = lock.withLock { state -> (data: Data?, finished: Bool, error: Error?) in
            if !state.buffered.isEmpty {
                let chunk = state.buffered
                state.buffered.removeAll(keepingCapacity: false)
                state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
                return (chunk, false, nil)
            }
            if state.eofReached || state.cancelled {
                return (nil, true, state.terminalError)
            }
            return (nil, false, nil)
        }

        if let data = preRead.data {
            return data
        }
        if preRead.finished {
            if let err = preRead.error {
                throw err
            }
            return nil
        }

        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data?, Error>) in
                let isAlreadyClosed = lock.withLock { $0.eofReached || $0.cancelled }
                if isAlreadyClosed {
                    continuation.resume(returning: nil)
                    return
                }
                rawConnection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] content, _, isComplete, error in
                    guard let self else {
                        continuation.resume(returning: nil)
                        return
                    }
                    self.lock.withLock { state in
                        state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
                    }

                    if let data = content, !data.isEmpty {
                        if isComplete || error != nil {
                            self.lock.withLock { state in
                                state.eofReached = true
                            }
                        }
                        continuation.resume(returning: data)
                        return
                    }

                    if isComplete {
                        self.lock.withLock { state in
                            state.eofReached = true
                        }
                        continuation.resume(returning: nil)
                        return
                    }

                    if let error {
                        let wasCancelled = self.lock.withLock { state -> Bool in
                            state.eofReached = true
                            return state.cancelled
                        }
                        if wasCancelled {
                            continuation.resume(returning: nil)
                        } else if case .posix(let code) = error, code == .ECANCELED || code == .ECONNRESET {
                            continuation.resume(returning: nil)
                        } else {
                            continuation.resume(throwing: UpstreamDialerError.networkFailure(error.localizedDescription))
                        }
                        return
                    }

                    self.lock.withLock { state in
                        state.eofReached = true
                    }
                    continuation.resume(returning: nil)
                }
            }
        } onCancel: { [weak self] in
            self?.cancel()
        }
    }

    public func readAtLeast(_ minBytes: Int, maxBufferBytes: Int = 16_384) async throws -> Data {
        var accumulated = Data()
        while accumulated.count < minBytes {
            guard let chunk = try await readNextChunk() else {
                throw UpstreamDialerError.upstreamClosed
            }
            if accumulated.count + chunk.count > maxBufferBytes {
                throw UpstreamDialerError.handshakeBufferExceeded
            }
            accumulated.append(chunk)
        }

        if accumulated.count > minBytes {
            let remainder = Data(accumulated.dropFirst(minBytes))
            prependBufferedData(remainder)
        }
        return Data(accumulated.prefix(minBytes))
    }

    public func readUntilDoubleCRLF(maxHeaderBytes: Int = 16_384) async throws -> (head: Data, remainder: Data) {
        var accumulated = Data()
        while true {
            if let range = accumulated.range(of: Self.doubleCRLF) {
                let head = Data(accumulated[..<range.lowerBound])
                let remainder = Data(accumulated[range.upperBound...])
                return (head, remainder)
            }
            if accumulated.count >= maxHeaderBytes {
                throw UpstreamDialerError.handshakeBufferExceeded
            }
            guard let chunk = try await readNextChunk() else {
                throw UpstreamDialerError.upstreamClosed
            }
            if accumulated.count + chunk.count > maxHeaderBytes {
                // Allow finding `\r\n\r\n` inside this chunk if the header portion itself fits within `maxHeaderBytes`.
                var combined = accumulated
                combined.append(chunk)
                if let range = combined.range(of: Self.doubleCRLF), range.upperBound <= maxHeaderBytes {
                    let head = Data(combined[..<range.lowerBound])
                    let remainder = Data(combined[range.upperBound...])
                    return (head, remainder)
                }
                throw UpstreamDialerError.handshakeBufferExceeded
            }
            accumulated.append(chunk)
        }
    }

    public func send(_ data: Data) async throws {
        guard !data.isEmpty else { return }
        let cancelled = lock.withLock { state -> Bool in
            state.lastActivityUptimeNanos = DispatchTime.now().uptimeNanoseconds
            return state.cancelled
        }
        guard !cancelled else {
            throw UpstreamDialerError.upstreamClosed
        }

        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                if lock.withLock({ $0.cancelled }) {
                    continuation.resume(throwing: UpstreamDialerError.upstreamClosed)
                    return
                }
                rawConnection.send(
                    content: data,
                    contentContext: .defaultMessage,
                    isComplete: false,
                    completion: .contentProcessed { [weak self] error in
                        self?.touchActivity()
                        if let error {
                            continuation.resume(throwing: UpstreamDialerError.networkFailure(error.localizedDescription))
                        } else {
                            continuation.resume()
                        }
                    }
                )
            }
        } onCancel: { [weak self] in
            self?.cancel()
        }
    }

    public func sendEndOfStream() {
        let alreadyCancelled = lock.withLock { $0.cancelled }
        guard !alreadyCancelled else { return }
        rawConnection.send(
            content: nil,
            contentContext: .defaultMessage,
            isComplete: true,
            completion: .contentProcessed { _ in }
        )
    }

    public func sendEndOfStreamAndWait() async {
        let alreadyCancelled = lock.withLock { $0.cancelled }
        guard !alreadyCancelled else { return }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let gate = OSAllocatedUnfairLock<CheckedContinuation<Void, Never>?>(initialState: continuation)
            rawConnection.send(
                content: nil,
                contentContext: .defaultMessage,
                isComplete: true,
                completion: .contentProcessed { _ in
                    let pending = gate.withLock { slot -> CheckedContinuation<Void, Never>? in
                        let c = slot
                        slot = nil
                        return c
                    }
                    pending?.resume()
                }
            )
        }
    }

    public func cancel() {
        let shouldCancel = lock.withLock { state -> Bool in
            if state.cancelled { return false }
            state.cancelled = true
            state.eofReached = true
            return true
        }
        if shouldCancel {
            rawConnection.stateUpdateHandler = nil
            rawConnection.cancel()
        }
    }
}

/// Outbound connection dialer for Nyxium's loopback relay supporting:
/// - Direct mode (RFC 8484 DoH + C++20 SSRF verification + pinned IP connection)
/// - HTTP CONNECT upstream proxy
/// - HTTPS CONNECT upstream proxy (TLS + SNI + system trust)
/// - RFC 1929 SOCKS5 upstream proxy (`[5, 1, 2]` with Keychain auth or `[5, 1, 0]` anonymous)
public struct UpstreamDialer: Sendable {
    public typealias SystemDnsResolver = @Sendable (_ host: String) async throws -> [String]

    public static let maxHandshakeBufferBytes = 16_384

    private let dohResolver: DohWireResolver
    private let shield: ShieldFilterEngine?
    private let allowPrivateTargetsForTesting: Bool
    private let handshakeTimeoutSeconds: TimeInterval
    private let tlsRejectUnauthorized: Bool
    private let systemDnsResolver: SystemDnsResolver
    private let hasCustomSystemDnsResolver: Bool

    public init(
        dohResolver: DohWireResolver,
        allowPrivateTargetsForTesting: Bool = false,
        handshakeTimeoutSeconds: TimeInterval = 15.0,
        tlsRejectUnauthorized: Bool = true,
        systemDnsResolver: SystemDnsResolver? = nil,
        shield: ShieldFilterEngine? = nil
    ) {
        self.dohResolver = dohResolver
        self.shield = shield
        self.allowPrivateTargetsForTesting = allowPrivateTargetsForTesting
        self.handshakeTimeoutSeconds = max(0.1, handshakeTimeoutSeconds)
        self.tlsRejectUnauthorized = tlsRejectUnauthorized
        self.hasCustomSystemDnsResolver = (systemDnsResolver != nil)
        self.systemDnsResolver = systemDnsResolver ?? Self.defaultSystemDnsResolve
    }

    public func dial(
        targetHost: String,
        targetPort: UInt16,
        isConnect: Bool,
        config: RelayRuntimeConfig
    ) async throws -> RelayStreamConnection {
        let cleanTarget = Self.stripBrackets(targetHost.trimmingCharacters(in: .whitespacesAndNewlines))
        guard !cleanTarget.isEmpty, targetPort > 0 else {
            throw UpstreamDialerError.invalidTargetHost(targetHost)
        }

        let formattedTarget = cleanTarget.contains(":") ? "[\(cleanTarget)]" : cleanTarget
        let targetScheme = isConnect ? "https" : "http"
        let targetCheck = NyxiumCoreBridge.validateDestinationURL(
            "\(targetScheme)://\(formattedTarget):\(targetPort)/",
            allowPrivate: allowPrivateTargetsForTesting
        )
        guard targetCheck.allowed else {
            throw UpstreamDialerError.ssrfBlocked(targetCheck.reason)
        }

        if let upstream = config.upstream {
            return try await dialViaUpstreamProxy(
                upstream: upstream,
                password: config.upstreamPassword,
                targetHost: cleanTarget,
                targetPort: targetPort
            )
        }

        return try await dialDirect(
            targetHost: cleanTarget,
            targetPort: targetPort,
            config: config
        )
    }

    // MARK: - Direct Dial (with DoH & SSRF Pinning)

    private func dialDirect(
        targetHost: String,
        targetPort: UInt16,
        config: RelayRuntimeConfig
    ) async throws -> RelayStreamConnection {
        let connectCandidates: [String]
        if Self.isIPAddressLiteral(targetHost) {
            if !allowPrivateTargetsForTesting && (NyxiumCoreBridge.isForbiddenIP(targetHost) || NyxiumCoreBridge.isLocalhostDomain(targetHost)) {
                throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_host")
            }
            connectCandidates = [targetHost]
        } else if config.dohMode != .off {
            let dohResult: DohResolutionResult
            do {
                dohResult = try await dohResolver.resolveDetailed(
                    host: targetHost,
                    mode: config.dohMode,
                    customURL: config.dohCustomURL
                )
            } catch let dohErr as DohResolverError {
                if case .ssrfBlockedIP(let ip) = dohErr {
                    throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_dns_ip:\(ip)")
                }
                throw UpstreamDialerError.dnsResolutionFailed(dohErr.localizedDescription)
            }

            if config.cnameUncloakEnabled, let shield {
                for cname in dohResult.cnames {
                    if shield.shouldBlock(host: cname) {
                        throw UpstreamDialerError.cnameCloaked(cname)
                    }
                }
            }

            let resolvedIPs = dohResult.ips
            guard !resolvedIPs.isEmpty else {
                throw UpstreamDialerError.dnsResolutionFailed(
                    DohResolverError.noRecordsFound(targetHost).localizedDescription
                )
            }
            if !allowPrivateTargetsForTesting {
                for ip in resolvedIPs {
                    if ip.isEmpty || NyxiumCoreBridge.isForbiddenIP(ip) || NyxiumCoreBridge.isLocalhostDomain(ip) {
                        throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_dns_ip")
                    }
                }
            }
            connectCandidates = resolvedIPs
        } else if !allowPrivateTargetsForTesting || hasCustomSystemDnsResolver {
            connectCandidates = try await Self.resolveAndValidateHostIPs(
                targetHost,
                allowPrivate: allowPrivateTargetsForTesting,
                resolver: systemDnsResolver
            )
        } else {
            connectCandidates = [targetHost]
        }

        var lastError: Error = UpstreamDialerError.dnsResolutionFailed(targetHost)
        for candidateHost in connectCandidates {
            try Task.checkCancellation()
            do {
                let conn = try await connectTCP(host: candidateHost, port: targetPort)
                if !allowPrivateTargetsForTesting,
                   let remoteIP = Self.extractRemoteIP(from: conn.rawConnection.currentPath?.remoteEndpoint),
                   NyxiumCoreBridge.isForbiddenIP(remoteIP) || NyxiumCoreBridge.isLocalhostDomain(remoteIP) {
                    conn.cancel()
                    throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_remote_ip")
                }
                return conn
            } catch let err as UpstreamDialerError where err.shouldAbortMultiIpFallback {
                throw err
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                lastError = error
            }
        }
        throw lastError
    }

    // MARK: - Upstream Proxy Dial

    private func dialViaUpstreamProxy(
        upstream: ProfileProxyConfig,
        password: String?,
        targetHost: String,
        targetPort: UInt16
    ) async throws -> RelayStreamConnection {
        let cleanUpHost = Self.stripBrackets(upstream.host.trimmingCharacters(in: .whitespacesAndNewlines))
        guard !cleanUpHost.isEmpty, upstream.port > 0 else {
            throw UpstreamDialerError.invalidTargetHost(upstream.host)
        }

        let formattedUpHost = cleanUpHost.contains(":") ? "[\(cleanUpHost)]" : cleanUpHost
        let upCheck = NyxiumCoreBridge.validateDestinationURL(
            "https://\(formattedUpHost):\(upstream.port)/",
            allowPrivate: allowPrivateTargetsForTesting
        )
        guard upCheck.allowed else {
            throw UpstreamDialerError.ssrfBlocked(upCheck.reason)
        }

        let connectUpCandidates: [String]
        if Self.isIPAddressLiteral(cleanUpHost) {
            if !allowPrivateTargetsForTesting && (NyxiumCoreBridge.isForbiddenIP(cleanUpHost) || NyxiumCoreBridge.isLocalhostDomain(cleanUpHost)) {
                throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_upstream_host")
            }
            connectUpCandidates = [cleanUpHost]
        } else if !allowPrivateTargetsForTesting || hasCustomSystemDnsResolver {
            connectUpCandidates = try await Self.resolveAndValidateHostIPs(
                cleanUpHost,
                allowPrivate: allowPrivateTargetsForTesting,
                resolver: systemDnsResolver
            )
        } else {
            connectUpCandidates = [cleanUpHost]
        }

        var lastError: Error = UpstreamDialerError.dnsResolutionFailed(cleanUpHost)
        for connectUpHost in connectUpCandidates {
            try Task.checkCancellation()
            do {
                switch upstream.proxyProtocol {
                case .socks5:
                    return try await dialSocks5(
                        connectHost: connectUpHost,
                        upstreamPort: upstream.port,
                        username: upstream.username,
                        password: password,
                        targetHost: targetHost,
                        targetPort: targetPort
                    )
                case .http:
                    return try await dialHttpConnect(
                        connectHost: connectUpHost,
                        sniHost: cleanUpHost,
                        upstreamPort: upstream.port,
                        useTLS: false,
                        username: upstream.username,
                        password: password,
                        targetHost: targetHost,
                        targetPort: targetPort
                    )
                case .https:
                    return try await dialHttpConnect(
                        connectHost: connectUpHost,
                        sniHost: cleanUpHost,
                        upstreamPort: upstream.port,
                        useTLS: true,
                        username: upstream.username,
                        password: password,
                        targetHost: targetHost,
                        targetPort: targetPort
                    )
                }
            } catch let err as UpstreamDialerError where err.shouldAbortMultiIpFallback {
                throw err
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                lastError = error
            }
        }
        throw lastError
    }

    private func dialHttpConnect(
        connectHost: String,
        sniHost: String,
        upstreamPort: UInt16,
        useTLS: Bool,
        username: String?,
        password: String?,
        targetHost: String,
        targetPort: UInt16
    ) async throws -> RelayStreamConnection {
        guard !Self.containsCRLFOrNull(targetHost) else {
            throw UpstreamDialerError.invalidTargetHost(targetHost)
        }

        let conn: RelayStreamConnection
        if useTLS {
            conn = try await connectTLS(host: connectHost, sniServerName: sniHost, port: upstreamPort)
        } else {
            conn = try await connectTCP(host: connectHost, port: upstreamPort)
        }

        do {
            let hostHeader = targetHost.contains(":") ? "[\(targetHost)]:\(targetPort)" : "\(targetHost):\(targetPort)"
            var lines = [
                "CONNECT \(hostHeader) HTTP/1.1",
                "Host: \(hostHeader)",
            ]

            let user = username ?? ""
            let pass = password ?? ""
            if !user.isEmpty || !pass.isEmpty {
                guard !Self.containsCRLFOrNull(user), !Self.containsCRLFOrNull(pass) else {
                    throw UpstreamDialerError.invalidCredentials("Chứa ký tự điều khiển không hợp lệ.")
                }
                let token = Data("\(user):\(pass)".utf8).base64EncodedString()
                lines.append("Proxy-Authorization: Basic \(token)")
            }

            lines.append("")
            lines.append("")
            let requestPayload = Data(lines.joined(separator: "\r\n").utf8)
            try await conn.send(requestPayload)

            let (headData, remainder) = try await conn.readUntilDoubleCRLF(
                maxHeaderBytes: Self.maxHandshakeBufferBytes
            )
            guard let headString = String(data: headData, encoding: .isoLatin1) else {
                throw UpstreamDialerError.upstreamConnectRejected("Phản hồi HTTP CONNECT không hợp lệ")
            }
            let statusLine = headString.components(separatedBy: "\r\n").first ?? ""
            guard Self.isValidHttp200StatusLine(statusLine) else {
                throw UpstreamDialerError.upstreamConnectRejected(statusLine)
            }

            conn.prependBufferedData(remainder)
            return conn
        } catch {
            conn.cancel()
            throw error
        }
    }

    private func dialSocks5(
        connectHost: String,
        upstreamPort: UInt16,
        username: String?,
        password: String?,
        targetHost: String,
        targetPort: UInt16
    ) async throws -> RelayStreamConnection {
        let user = username ?? ""
        let pass = password ?? ""
        let hasCreds = !user.isEmpty || !pass.isEmpty
        let uData = Data(user.utf8)
        let pData = Data(pass.utf8)
        if uData.count > 255 || pData.count > 255 {
            throw UpstreamDialerError.invalidCredentials("Tên đăng nhập hoặc mật khẩu SOCKS5 vượt quá giới hạn 255 byte (RFC 1929).")
        }

        let conn = try await connectTCP(host: connectHost, port: upstreamPort)
        do {
            // RFC 1929 discipline: ONLY offer method 0x02 when credentials are provided; otherwise 0x00.
            let expectedMethod: UInt8 = hasCreds ? 0x02 : 0x00
            let greeting = Data([0x05, 0x01, expectedMethod])
            try await conn.send(greeting)

            let methodReply = try await conn.readAtLeast(2, maxBufferBytes: Self.maxHandshakeBufferBytes)
            guard methodReply[0] == 0x05, methodReply[1] == expectedMethod else {
                throw UpstreamDialerError.socks5AuthMethodRejected(methodReply[1])
            }

            if hasCreds {
                var authPacket = Data(capacity: 3 + uData.count + pData.count)
                authPacket.append(0x01)
                authPacket.append(UInt8(uData.count))
                authPacket.append(uData)
                authPacket.append(UInt8(pData.count))
                authPacket.append(pData)
                try await conn.send(authPacket)

                let authReply = try await conn.readAtLeast(2, maxBufferBytes: Self.maxHandshakeBufferBytes)
                guard authReply[0] == 0x01, authReply[1] == 0x00 else {
                    throw UpstreamDialerError.socks5AuthFailed
                }
            }

            let connectReq = try Self.buildSocks5ConnectRequest(host: targetHost, port: targetPort)
            try await conn.send(connectReq)

            let header = try await conn.readAtLeast(5, maxBufferBytes: Self.maxHandshakeBufferBytes)
            guard header[0] == 0x05, header[1] == 0x00 else {
                throw UpstreamDialerError.socks5ConnectFailed(header[1])
            }

            let atyp = header[3]
            let remainingBytes: Int
            switch atyp {
            case 0x01:
                // 4 (IPv4) + 2 (port) - 1 (already read 5th byte)
                remainingBytes = 5
            case 0x03:
                let domainLen = Int(header[4])
                remainingBytes = domainLen + 2
            case 0x04:
                // 16 (IPv6) + 2 (port) - 1 (already read 5th byte)
                remainingBytes = 17
            default:
                throw UpstreamDialerError.socks5ConnectFailed(0x08)
            }
            _ = try await conn.readAtLeast(remainingBytes, maxBufferBytes: Self.maxHandshakeBufferBytes)
            return conn
        } catch {
            conn.cancel()
            throw error
        }
    }

    // MARK: - Low-Level NWConnection Transport

    private func connectTCP(host: String, port: UInt16) async throws -> RelayStreamConnection {
        guard let nwPort = NWEndpoint.Port(rawValue: port) else {
            throw UpstreamDialerError.invalidTargetHost("\(host):\(port)")
        }
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOptions)
        let queue = DispatchQueue(label: "com.nyxium.browser.relay.dial.\(UUID().uuidString)")
        let connection = NWConnection(host: Self.makeNWHost(host), port: nwPort, using: params)
        let stream = RelayStreamConnection(connection: connection, queue: queue)
        try await stream.startAndWaitUntilReady(timeoutSeconds: handshakeTimeoutSeconds)
        return stream
    }

    private func connectTLS(
        host: String,
        sniServerName: String,
        port: UInt16
    ) async throws -> RelayStreamConnection {
        guard let nwPort = NWEndpoint.Port(rawValue: port) else {
            throw UpstreamDialerError.invalidTargetHost("\(host):\(port)")
        }
        let tlsOptions = NWProtocolTLS.Options()
        let cleanSni = Self.stripBrackets(sniServerName)
        if !cleanSni.isEmpty && !Self.isIPAddressLiteral(cleanSni) {
            sec_protocol_options_set_tls_server_name(tlsOptions.securityProtocolOptions, cleanSni)
        }
        let queue = DispatchQueue(label: "com.nyxium.browser.relay.tls.\(UUID().uuidString)")
        if !tlsRejectUnauthorized {
            sec_protocol_options_set_verify_block(
                tlsOptions.securityProtocolOptions,
                { _, _, completion in
                    completion(true)
                },
                queue
            )
        }
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: tlsOptions, tcp: tcpOptions)
        let connection = NWConnection(host: Self.makeNWHost(host), port: nwPort, using: params)
        let stream = RelayStreamConnection(connection: connection, queue: queue)
        try await stream.startAndWaitUntilReady(timeoutSeconds: handshakeTimeoutSeconds)
        return stream
    }

    // MARK: - Protocol & Parsing Helpers

    public static func buildSocks5ConnectRequest(host: String, port: UInt16) throws -> Data {
        let bare = stripBrackets(host)
        let portHi = UInt8((port >> 8) & 0xFF)
        let portLo = UInt8(port & 0xFF)

        if let ipv4 = IPv4Address(bare) {
            var data = Data([0x05, 0x01, 0x00, 0x01])
            data.append(ipv4.rawValue)
            data.append(contentsOf: [portHi, portLo])
            return data
        }

        if let ipv6 = IPv6Address(bare) {
            var data = Data([0x05, 0x01, 0x00, 0x04])
            data.append(ipv6.rawValue)
            data.append(contentsOf: [portHi, portLo])
            return data
        }

        let hostBytes = Data(bare.utf8)
        guard !hostBytes.isEmpty, hostBytes.count <= 255 else {
            throw UpstreamDialerError.invalidTargetHost(host)
        }
        var data = Data([0x05, 0x01, 0x00, 0x03, UInt8(hostBytes.count)])
        data.append(hostBytes)
        data.append(contentsOf: [portHi, portLo])
        return data
    }

    public static func isValidHttp200StatusLine(_ line: String) -> Bool {
        // Strict HTTP/1.x 200 matcher: rejects forged strings like "HTTP/1.1 407 Auth Required 200".
        guard let regex = try? NSRegularExpression(pattern: #"^HTTP/\d\.\d 200(?:\s|$)"#) else {
            return false
        }
        let range = NSRange(line.startIndex..<line.endIndex, in: line)
        return regex.firstMatch(in: line, range: range) != nil
    }

    public static func isIPAddressLiteral(_ host: String) -> Bool {
        let bare = stripBrackets(host.trimmingCharacters(in: .whitespacesAndNewlines))
        return IPv4Address(bare) != nil || IPv6Address(bare) != nil
    }

    public static func stripBrackets(_ host: String) -> String {
        if host.hasPrefix("[") && host.hasSuffix("]") && host.count >= 2 {
            return String(host.dropFirst().dropLast())
        }
        return host
    }

    public static func cleanHost(_ raw: String) -> String {
        var host = stripBrackets(raw.trimmingCharacters(in: .whitespacesAndNewlines))
        while host.hasSuffix(".") {
            host.removeLast()
        }
        return host
    }

    public static func makeNWHost(_ host: String) -> NWEndpoint.Host {
        let bare = stripBrackets(host.trimmingCharacters(in: .whitespacesAndNewlines))
        if let v4 = IPv4Address(bare) {
            return .ipv4(v4)
        }
        if let v6 = IPv6Address(bare) {
            return .ipv6(v6)
        }
        return NWEndpoint.Host(bare)
    }

    public static func resolveAndValidateHostIPs(
        _ host: String,
        allowPrivate: Bool = false,
        resolver: SystemDnsResolver = defaultSystemDnsResolve
    ) async throws -> [String] {
        let bare = cleanHost(host)
        guard !bare.isEmpty else {
            throw UpstreamDialerError.invalidTargetHost(host)
        }
        if isIPAddressLiteral(bare) {
            if !allowPrivate && (NyxiumCoreBridge.isForbiddenIP(bare) || NyxiumCoreBridge.isLocalhostDomain(bare)) {
                throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_host")
            }
            return [bare]
        }
        if !allowPrivate && NyxiumCoreBridge.isLocalhostDomain(bare) {
            throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_host")
        }

        let resolvedIPs = try await resolver(bare)
        guard !resolvedIPs.isEmpty else {
            throw UpstreamDialerError.ssrfBlocked("ssrf_dns_lookup_empty")
        }
        if !allowPrivate {
            for ip in resolvedIPs {
                if ip.isEmpty || NyxiumCoreBridge.isForbiddenIP(ip) || NyxiumCoreBridge.isLocalhostDomain(ip) {
                    throw UpstreamDialerError.ssrfBlocked("ssrf_forbidden_dns_ip")
                }
            }
        }
        return resolvedIPs
    }

    public static func isDefinitiveWaitingFailure(_ error: NWError) -> Bool {
        switch error {
        case .posix(let code):
            return code == .ECONNREFUSED
                || code == .ECONNRESET
                || code == .ENETUNREACH
                || code == .EHOSTUNREACH
                || code == .ETIMEDOUT
        case .tls, .dns:
            return true
        default:
            return false
        }
    }

    private static func containsCRLFOrNull(_ str: String) -> Bool {
        str.contains("\r") || str.contains("\n") || str.contains("\0")
    }

    public static let defaultSystemDnsResolve: SystemDnsResolver = { hostname in
        let clean = stripBrackets(hostname.trimmingCharacters(in: .whitespacesAndNewlines))
        if isIPAddressLiteral(clean) {
            return [clean]
        }
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                var hints = addrinfo()
                hints.ai_family = AF_UNSPEC
                hints.ai_socktype = SOCK_STREAM
                var resultList: UnsafeMutablePointer<addrinfo>?
                let status = getaddrinfo(clean, nil, &hints, &resultList)
                guard status == 0, let first = resultList else {
                    let message = String(cString: gai_strerror(status))
                    continuation.resume(throwing: UpstreamDialerError.dnsResolutionFailed(message))
                    return
                }
                defer { freeaddrinfo(first) }

                var ips: [String] = []
                var seen = Set<String>()
                var current: UnsafeMutablePointer<addrinfo>? = first
                while let node = current {
                    if let addr = node.pointee.ai_addr {
                        var hostBuf = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                        let rc = getnameinfo(
                            addr,
                            node.pointee.ai_addrlen,
                            &hostBuf,
                            socklen_t(hostBuf.count),
                            nil,
                            0,
                            NI_NUMERICHOST
                        )
                        if rc == 0 {
                            let ip = hostBuf.withUnsafeBufferPointer { ptr -> String in
                                guard let base = ptr.baseAddress else { return "" }
                                return String(cString: base)
                            }
                            if !ip.isEmpty && seen.insert(ip).inserted {
                                ips.append(ip)
                            }
                        }
                    }
                    current = node.pointee.ai_next
                }
                if ips.isEmpty {
                    continuation.resume(throwing: UpstreamDialerError.dnsResolutionFailed("Không có bản ghi IP trả về từ DNS"))
                } else {
                    continuation.resume(returning: ips)
                }
            }
        }
    }

    public static func extractRemoteIP(from endpoint: NWEndpoint?) -> String? {
        guard case .hostPort(let host, _) = endpoint else { return nil }
        switch host {
        case .ipv4(let addr):
            return formatIPv4(addr.rawValue)
        case .ipv6(let addr):
            return formatIPv6(addr.rawValue)
        default:
            return nil
        }
    }

    public static func formatIPv4(_ data: Data) -> String? {
        guard data.count == 4 else { return nil }
        var buffer = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
        return data.withUnsafeBytes { raw in
            guard let ptr = raw.baseAddress else { return nil }
            guard inet_ntop(AF_INET, ptr, &buffer, socklen_t(INET_ADDRSTRLEN)) != nil else {
                return nil
            }
            return String(cString: buffer)
        }
    }

    public static func formatIPv6(_ data: Data) -> String? {
        guard data.count == 16 else { return nil }
        var buffer = [CChar](repeating: 0, count: Int(INET6_ADDRSTRLEN))
        return data.withUnsafeBytes { raw in
            guard let ptr = raw.baseAddress else { return nil }
            guard inet_ntop(AF_INET6, ptr, &buffer, socklen_t(INET6_ADDRSTRLEN)) != nil else {
                return nil
            }
            return String(cString: buffer)
        }
    }
}

/// Shared URLSession redirect-blocking delegate used by DoH and proxy IP rotation requests.
public final class RedirectBlockerDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    public override init() {
        super.init()
    }

    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
