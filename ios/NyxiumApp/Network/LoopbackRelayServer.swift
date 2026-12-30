import Darwin
import Foundation
import Network
import os

/// Errors emitted while binding or operating `LoopbackRelayServer`.
public enum LoopbackRelayError: LocalizedError, Equatable, Sendable {
    case bindFailed(String)
    case portUnavailable

    public var errorDescription: String? {
        switch self {
        case .bindFailed(let reason):
            return "Không thể khởi chạy bộ chuyển tiếp loopback: \(reason)"
        case .portUnavailable:
            return "Không thể cấp phát cổng TCP loopback cục bộ."
        }
    }
}

/// Active-profile local HTTP/CONNECT loopback proxy (`127.0.0.1`) wired to `WKWebsiteDataStore.proxyConfigurations`.
/// Supports live hot-toggling of Shield rules, DoH/SNI ISP bypass, and upstream proxy settings without restarting.
public final class LoopbackRelayServer: @unchecked Sendable {
    public static let maxHeaderBytes = 16_384
    public static let defaultHandshakeTimeoutSeconds: TimeInterval = 15.0
    public static let defaultIdleTimeoutSeconds: TimeInterval = 300.0
    public static let defaultHalfCloseDrainSeconds: TimeInterval = 2.0

    public let handshakeTimeoutSeconds: TimeInterval
    public let idleTimeoutSeconds: TimeInterval
    public let halfCloseDrainSeconds: TimeInterval

    private let shield: ShieldFilterEngine
    private let dohResolver: DohWireResolver
    private let dialer: UpstreamDialer
    private let allowPrivateTargetsForTesting: Bool
    private let onBlockedCountChanged: (@Sendable (Int) -> Void)?
    private let listenerQueue = DispatchQueue(label: "com.nyxium.browser.loopback.listener", qos: .userInitiated)

    private final class SendableListenerBox: @unchecked Sendable {
        let listener: NWListener
        private let readyGate = OSAllocatedUnfairLock<CheckedContinuation<UInt16, Error>?>(initialState: nil)

        init(_ listener: NWListener) {
            self.listener = listener
        }

        func setReadyContinuation(_ continuation: CheckedContinuation<UInt16, Error>) {
            readyGate.withLock { $0 = continuation }
        }

        func takeReadyContinuation() -> CheckedContinuation<UInt16, Error>? {
            readyGate.withLock { slot in
                let cont = slot
                slot = nil
                return cont
            }
        }

        func teardown(failError: Error? = nil) {
            listener.stateUpdateHandler = nil
            listener.newConnectionHandler = nil
            listener.cancel()
            if let failError, let pending = takeReadyContinuation() {
                pending.resume(throwing: failError)
            }
        }
    }

    private struct ActivePair: Sendable {
        let client: RelayStreamConnection
        var upstream: RelayStreamConnection?
        var task: Task<Void, Never>?
    }

    private struct ServerState: Sendable {
        var config: RelayRuntimeConfig
        var listenerBox: SendableListenerBox?
        var currentPort: UInt16?
        var isRunning = false
        var activePairs: [UUID: ActivePair] = [:]
    }

    private let lock: OSAllocatedUnfairLock<ServerState>

    private static let plainHttpMethods: Set<String> = [
        "GET",
        "HEAD",
        "POST",
        "PUT",
        "DELETE",
        "OPTIONS",
        "PATCH",
    ]

    public init(
        shield: ShieldFilterEngine,
        dohResolver: DohWireResolver,
        config: RelayRuntimeConfig = RelayRuntimeConfig(),
        allowPrivateTargetsForTesting: Bool = false,
        handshakeTimeoutSeconds: TimeInterval = LoopbackRelayServer.defaultHandshakeTimeoutSeconds,
        idleTimeoutSeconds: TimeInterval = LoopbackRelayServer.defaultIdleTimeoutSeconds,
        halfCloseDrainSeconds: TimeInterval = LoopbackRelayServer.defaultHalfCloseDrainSeconds,
        tlsRejectUnauthorized: Bool = true,
        systemDnsResolver: UpstreamDialer.SystemDnsResolver? = nil,
        onBlockedCountChanged: (@Sendable (Int) -> Void)? = nil
    ) {
        self.shield = shield
        self.dohResolver = dohResolver
        self.allowPrivateTargetsForTesting = allowPrivateTargetsForTesting
        self.handshakeTimeoutSeconds = max(0.05, handshakeTimeoutSeconds)
        self.idleTimeoutSeconds = max(0.05, idleTimeoutSeconds)
        self.halfCloseDrainSeconds = max(0.05, halfCloseDrainSeconds)
        self.onBlockedCountChanged = onBlockedCountChanged
        self.dialer = UpstreamDialer(
            dohResolver: dohResolver,
            allowPrivateTargetsForTesting: allowPrivateTargetsForTesting,
            handshakeTimeoutSeconds: self.handshakeTimeoutSeconds,
            tlsRejectUnauthorized: tlsRejectUnauthorized,
            systemDnsResolver: systemDnsResolver,
            shield: shield
        )
        self.lock = OSAllocatedUnfairLock(initialState: ServerState(config: config))
    }

    deinit {
        stop()
    }

    public var currentPort: UInt16? {
        lock.withLock { $0.currentPort }
    }

    public var isRunning: Bool {
        lock.withLock { $0.isRunning }
    }

    public var currentConfig: RelayRuntimeConfig {
        lock.withLock { $0.config }
    }

    public func updateConfig(_ config: RelayRuntimeConfig) {
        lock.withLock { state in
            state.config = config
        }
    }

    /// Starts the loopback proxy on `127.0.0.1`, attempting `preferredPort` first and falling back
    /// to an OS-assigned ephemeral port if `preferredPort` is unavailable.
    public func start(preferredPort: UInt16? = nil) async throws -> UInt16 {
        let alreadyBound = lock.withLock { state -> UInt16? in
            guard state.isRunning, let port = state.currentPort else { return nil }
            if preferredPort == nil || preferredPort == port {
                return port
            }
            return nil
        }
        if let alreadyBound {
            return alreadyBound
        }

        let hasExistingListener = lock.withLock { $0.isRunning || $0.listenerBox != nil }
        if hasExistingListener {
            stop()
        }

        if let preferred = preferredPort, preferred > 0 {
            for attempt in 0..<4 {
                do {
                    let bound = try await bindAndStart(targetPort: preferred)
                    return bound
                } catch {
                    // Wait briefly for an immediately prior NWListener.cancel() to finish releasing the socket.
                    if attempt < 3 {
                        try? await Task.sleep(nanoseconds: 40_000_000)
                    }
                }
            }
        }

        do {
            let bound = try await bindAndStart(targetPort: nil)
            return bound
        } catch {
            // Fallback: probe an unused ephemeral loopback port cleanly if `.any` inside requiredLocalEndpoint fails.
            for _ in 0..<3 {
                if let candidate = Self.probeEphemeralLoopbackPort() {
                    if let bound = try? await bindAndStart(targetPort: candidate) {
                        return bound
                    }
                }
            }
            throw error
        }
    }

    public func stop() {
        let (listenerBox, pairs) = lock.withLock { state -> (SendableListenerBox?, [ActivePair]) in
            let existingListener = state.listenerBox
            let existingPairs = Array(state.activePairs.values)
            state.listenerBox = nil
            state.currentPort = nil
            state.isRunning = false
            state.activePairs.removeAll()
            return (existingListener, existingPairs)
        }

        listenerBox?.teardown(failError: LoopbackRelayError.bindFailed("Listener stopped"))

        for pair in pairs {
            pair.task?.cancel()
            pair.client.cancel()
            pair.upstream?.cancel()
        }
    }

    // MARK: - Authority & HTTP Parsing (Exposed for Testing)

    public static func parseConnectAuthority(_ authority: String) -> (host: String, port: UInt16)? {
        if authority.contains("\r")
            || authority.contains("\n")
            || authority.contains("\t")
            || authority.contains("\0")
            || authority.contains("@")
            || authority.contains("/")
            || authority.contains("\\") {
            return nil
        }
        let trimmed = authority.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else {
            return nil
        }

        if trimmed.hasPrefix("[") {
            guard let closeIdx = trimmed.firstIndex(of: "]"),
                  closeIdx > trimmed.index(after: trimmed.startIndex) else {
                return nil
            }
            let host = String(trimmed[trimmed.index(after: trimmed.startIndex)..<closeIdx])
            guard host.contains(":"), IPv6Address(host) != nil else {
                return nil
            }
            let rest = trimmed[trimmed.index(after: closeIdx)...]
            if rest.isEmpty {
                return (host, 443)
            }
            guard rest.hasPrefix(":") else { return nil }
            let portStr = String(rest.dropFirst())
            guard let port = parseStrictPort(portStr) else { return nil }
            return (host, port)
        }

        if trimmed.contains("[") || trimmed.contains("]") {
            return nil
        }

        let firstColon = trimmed.firstIndex(of: ":")
        let lastColon = trimmed.lastIndex(of: ":")
        if let f = firstColon, let l = lastColon, f != l {
            // Unbracketed IPv6 literal is invalid in CONNECT authority.
            return nil
        }

        guard let colon = lastColon else {
            return (trimmed, 443)
        }

        let host = String(trimmed[..<colon])
        let portStr = String(trimmed[trimmed.index(after: colon)...])
        guard !host.isEmpty, let port = parseStrictPort(portStr) else {
            return nil
        }
        return (host, port)
    }

    public static func rewritePlainHttpRequest(
        method: String,
        rawURL: String,
        httpVersion: String,
        headerLines: [String],
        stripTrackingParams: Bool = false
    ) -> Data {
        let effectiveURL: String
        if stripTrackingParams {
            effectiveURL = UrlSanitizer.sanitizeString(rawURL, upgradeHttps: false).urlString
        } else {
            effectiveURL = rawURL
        }
        let originTarget = extractOriginFormTarget(from: effectiveURL)
        let version = httpVersion.isEmpty ? "HTTP/1.1" : httpVersion
        var outLines = ["\(method) \(originTarget) \(version)"]
        var hasConnection = false

        for line in headerLines where !line.isEmpty {
            guard let colonIdx = line.firstIndex(of: ":"), colonIdx > line.startIndex else {
                continue
            }
            let name = String(line[..<colonIdx]).trimmingCharacters(in: .whitespaces).lowercased()
            if name == "proxy-connection" || name == "proxy-authorization" || name == "keep-alive" {
                continue
            }
            if name == "connection" {
                if !hasConnection {
                    outLines.append("Connection: close")
                    hasConnection = true
                }
                continue
            }
            outLines.append(line)
        }

        if !hasConnection {
            outLines.append("Connection: close")
        }
        outLines.append("")
        outLines.append("")
        let raw = outLines.joined(separator: "\r\n")
        return raw.data(using: .isoLatin1) ?? Data(raw.utf8)
    }

    // MARK: - Listener Binding

    private func bindAndStart(targetPort: UInt16?) async throws -> UInt16 {
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOptions)
        params.allowLocalEndpointReuse = true

        let endpointPort: NWEndpoint.Port
        if let targetPort, targetPort > 0, let nwPort = NWEndpoint.Port(rawValue: targetPort) {
            endpointPort = nwPort
        } else {
            endpointPort = .any
        }
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: endpointPort)

        let rawListener: NWListener
        do {
            rawListener = try NWListener(using: params)
        } catch {
            throw LoopbackRelayError.bindFailed(error.localizedDescription)
        }
        let listenerBox = SendableListenerBox(rawListener)

        // Register listenerBox BEFORE listener.start so stop() can always cancel an in-flight start
        // and .ready can set isRunning = true before resuming callers.
        let displacedListener = lock.withLock { state -> SendableListenerBox? in
            let prev = state.listenerBox
            state.listenerBox = listenerBox
            state.currentPort = nil
            state.isRunning = false
            return prev
        }
        displacedListener?.teardown(failError: LoopbackRelayError.bindFailed("Listener replaced"))

        listenerBox.listener.newConnectionHandler = { [weak self] nwConnection in
            self?.acceptConnection(nwConnection)
        }

        let boundPort: UInt16 = try await withCheckedThrowingContinuation { continuation in
            listenerBox.setReadyContinuation(continuation)

            listenerBox.listener.stateUpdateHandler = { [weak self, weak listenerBox] newState in
                guard let listenerBox else { return }
                switch newState {
                case .ready:
                    let actualPort = listenerBox.listener.port?.rawValue ?? targetPort ?? 0
                    let activated = self?.lock.withLock { state -> Bool in
                        guard state.listenerBox === listenerBox, actualPort > 0 else {
                            if state.listenerBox === listenerBox {
                                state.listenerBox = nil
                                state.currentPort = nil
                                state.isRunning = false
                            }
                            return false
                        }
                        state.currentPort = actualPort
                        state.isRunning = true
                        return true
                    } ?? false

                    if activated {
                        listenerBox.takeReadyContinuation()?.resume(returning: actualPort)
                    } else {
                        let err: Error = actualPort > 0
                            ? LoopbackRelayError.bindFailed("Listener stopped during startup")
                            : LoopbackRelayError.portUnavailable
                        listenerBox.teardown(failError: err)
                    }
                case .waiting(let nwError):
                    if let pending = listenerBox.takeReadyContinuation() {
                        self?.clearMatchingListener(listenerBox)
                        listenerBox.teardown()
                        pending.resume(throwing: LoopbackRelayError.bindFailed(nwError.localizedDescription))
                    }
                case .failed(let nwError):
                    self?.clearMatchingListener(listenerBox)
                    let pending = listenerBox.takeReadyContinuation()
                    listenerBox.teardown()
                    if let pending {
                        pending.resume(throwing: LoopbackRelayError.bindFailed(nwError.localizedDescription))
                    }
                case .cancelled:
                    self?.clearMatchingListener(listenerBox)
                    let pending = listenerBox.takeReadyContinuation()
                    listenerBox.teardown()
                    pending?.resume(throwing: LoopbackRelayError.bindFailed("Listener cancelled"))
                default:
                    break
                }
            }

            listenerBox.listener.start(queue: listenerQueue)
        }

        return boundPort
    }

    private func clearMatchingListener(_ box: SendableListenerBox) {
        lock.withLock { state in
            if state.listenerBox === box {
                state.listenerBox = nil
                state.currentPort = nil
                state.isRunning = false
            }
        }
    }

    // MARK: - Client Request Handling & Tunneling

    private func acceptConnection(_ nwConnection: NWConnection) {
        let pairId = UUID()
        let connQueue = DispatchQueue(label: "com.nyxium.browser.relay.client.\(pairId.uuidString)")
        let clientConn = RelayStreamConnection(connection: nwConnection, queue: connQueue)

        let accepted = lock.withLock { state -> Bool in
            guard state.isRunning else { return false }
            state.activePairs[pairId] = ActivePair(client: clientConn, upstream: nil, task: nil)
            return true
        }
        guard accepted else {
            nwConnection.cancel()
            return
        }

        clientConn.startAcceptedConnection()

        let task = Task { [weak self] in
            guard let self else {
                clientConn.cancel()
                return
            }
            await self.handleClientSession(pairId: pairId, clientConn: clientConn)
        }

        lock.withLock { state in
            if var pair = state.activePairs[pairId] {
                pair.task = task
                state.activePairs[pairId] = pair
            }
        }
    }

    private enum HttpBodyFraming: Sendable, Equatable {
        case fixed(Int)
        case chunked
        case untilEOF
        case invalid
    }

    private struct ParsedClientRequest: Sendable {
        let isConnect: Bool
        let method: String
        let targetHost: String
        let targetPort: UInt16
        let rewrittenPlainRequest: Data?
        let plainBodyFraming: HttpBodyFraming
        let tail: Data
    }

    private func handleClientSession(pairId: UUID, clientConn: RelayStreamConnection) async {
        let tunnelEstablishedLock = OSAllocatedUnfairLock<Bool>(initialState: false)
        let handshakeTimerTask = Task { [weak self] in
            guard let self else { return }
            let nanos = UInt64(self.handshakeTimeoutSeconds * 1_000_000_000)
            try? await Task.sleep(nanoseconds: nanos)
            guard !Task.isCancelled else { return }
            if !tunnelEstablishedLock.withLock({ $0 }) {
                self.cancelPair(pairId: pairId)
            }
        }

        defer {
            handshakeTimerTask.cancel()
            removeAndCancelPair(pairId: pairId)
        }

        let configSnapshot = currentConfig
        guard let request = await parseClientRequest(
            clientConn: clientConn,
            stripTrackingParams: configSnapshot.stripTrackingParams
        ) else {
            return
        }

        if shield.shouldBlock(host: request.targetHost) {
            shield.recordBlocked(host: request.targetHost)
            let newCount = shield.snapshot().blockedCount
            onBlockedCountChanged?(newCount)
            try? await clientConn.send(
                Data("HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: shield\r\nConnection: close\r\n\r\n".utf8)
            )
            await clientConn.sendEndOfStreamAndWait()
            return
        }

        let upstreamConn: RelayStreamConnection
        do {
            upstreamConn = try await dialer.dial(
                targetHost: request.targetHost,
                targetPort: request.targetPort,
                isConnect: request.isConnect,
                config: configSnapshot
            )
        } catch UpstreamDialerError.cnameCloaked(let cname) {
            shield.recordBlocked(host: cname)
            let newCount = shield.snapshot().blockedCount
            onBlockedCountChanged?(newCount)
            try? await clientConn.send(
                Data("HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: cname-cloaking\r\nConnection: close\r\n\r\n".utf8)
            )
            await clientConn.sendEndOfStreamAndWait()
            return
        } catch UpstreamDialerError.ssrfBlocked {
            try? await clientConn.send(
                Data("HTTP/1.1 403 Forbidden\r\nX-Nyxium-Blocked: ssrf\r\nConnection: close\r\n\r\n".utf8)
            )
            await clientConn.sendEndOfStreamAndWait()
            return
        } catch {
            try? await clientConn.send(Data("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return
        }

        let stillActive = lock.withLock { state -> Bool in
            guard state.isRunning, var pair = state.activePairs[pairId] else { return false }
            pair.upstream = upstreamConn
            state.activePairs[pairId] = pair
            return true
        }
        guard stillActive && !clientConn.isCancelled && !Task.isCancelled else {
            upstreamConn.cancel()
            return
        }

        tunnelEstablishedLock.withLock { $0 = true }
        handshakeTimerTask.cancel()

        do {
            if request.isConnect {
                try await clientConn.send(Data("HTTP/1.1 200 Connection Established\r\n\r\n".utf8))
                try await runConnectTunnel(
                    clientConn: clientConn,
                    upstreamConn: upstreamConn,
                    initialClientTail: request.tail,
                    shouldFragmentDirectTls: configSnapshot.upstream == nil && configSnapshot.tlsFragmentEnabled,
                    tlsFragmentSize: max(1, min(64, configSnapshot.tlsFragmentSize))
                )
            } else if let plainReq = request.rewrittenPlainRequest {
                try await upstreamConn.send(plainReq)
                try await runSinglePlainHttpTransaction(
                    clientConn: clientConn,
                    upstreamConn: upstreamConn,
                    initialClientTail: request.tail,
                    method: request.method,
                    requestBodyFraming: request.plainBodyFraming
                )
            }
        } catch {
            return
        }
    }

    private func parseClientRequest(
        clientConn: RelayStreamConnection,
        stripTrackingParams: Bool
    ) async -> ParsedClientRequest? {
        let head: Data
        let tail: Data
        do {
            (head, tail) = try await clientConn.readUntilDoubleCRLF(maxHeaderBytes: Self.maxHeaderBytes)
        } catch UpstreamDialerError.handshakeBufferExceeded {
            try? await clientConn.send(
                Data("HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n".utf8)
            )
            await clientConn.sendEndOfStreamAndWait()
            return nil
        } catch {
            return nil
        }

        guard let headString = String(data: head, encoding: .isoLatin1) else {
            try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let headerLines = headString.components(separatedBy: "\r\n")
        guard let firstLine = headerLines.first,
              !headerLines.contains(where: { $0.contains("\n") || $0.contains("\r") }) else {
            try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let lineParts = firstLine.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        guard lineParts.count >= 2 && lineParts.count <= 3 else {
            try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let method = lineParts[0].uppercased()
        let requestTarget = lineParts[1]
        let httpVersion = lineParts.count == 3 ? lineParts[2] : "HTTP/1.1"

        if method == "CONNECT" {
            guard let parsed = Self.parseConnectAuthority(requestTarget) else {
                try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
                await clientConn.sendEndOfStreamAndWait()
                return nil
            }
            return ParsedClientRequest(
                isConnect: true,
                method: method,
                targetHost: parsed.host,
                targetPort: parsed.port,
                rewrittenPlainRequest: nil,
                plainBodyFraming: .fixed(0),
                tail: tail
            )
        }

        guard Self.plainHttpMethods.contains(method),
              !requestTarget.contains("\\"),
              requestTarget.unicodeScalars.allSatisfy({ $0.value >= 0x20 && $0.value != 0x7F }),
              let url = URL(string: requestTarget),
              url.scheme?.lowercased() == "http",
              let rawHost = url.host,
              !rawHost.isEmpty else {
            try? await clientConn.send(Data("HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let portInt = url.port ?? 80
        guard portInt >= 1 && portInt <= 65535 else {
            try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let remainingHeaders = Array(headerLines.dropFirst())
        let framing = Self.parseRequestBodyFraming(headerLines: remainingHeaders)
        guard framing != .invalid else {
            try? await clientConn.send(Data("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".utf8))
            await clientConn.sendEndOfStreamAndWait()
            return nil
        }

        let rewritten = Self.rewritePlainHttpRequest(
            method: method,
            rawURL: requestTarget,
            httpVersion: httpVersion,
            headerLines: remainingHeaders,
            stripTrackingParams: stripTrackingParams
        )
        return ParsedClientRequest(
            isConnect: false,
            method: method,
            targetHost: UpstreamDialer.stripBrackets(rawHost),
            targetPort: UInt16(portInt),
            rewrittenPlainRequest: rewritten,
            plainBodyFraming: framing,
            tail: tail
        )
    }

    private func runConnectTunnel(
        clientConn: RelayStreamConnection,
        upstreamConn: RelayStreamConnection,
        initialClientTail: Data,
        shouldFragmentDirectTls: Bool,
        tlsFragmentSize: Int
    ) async throws {
        let idleTask = startIdleWatchdog(clientConn: clientConn, upstreamConn: upstreamConn)
        let drainState = OSAllocatedUnfairLock<(clientDone: Bool, closed: Bool, drainTask: Task<Void, Never>?)>(
            initialState: (false, false, nil)
        )
        defer {
            idleTask.cancel()
            let drainTask = drainState.withLock { state -> Task<Void, Never>? in
                state.closed = true
                let t = state.drainTask
                state.drainTask = nil
                return t
            }
            drainTask?.cancel()
        }

        let drainNanos = UInt64(halfCloseDrainSeconds * 1_000_000_000)

        await withTaskGroup(of: Void.self) { group in
            group.addTask {
                defer {
                    drainState.withLock { $0.clientDone = true }
                }
                do {
                    if shouldFragmentDirectTls {
                        let firstPayload: Data?
                        if !initialClientTail.isEmpty {
                            firstPayload = initialClientTail
                        } else {
                            firstPayload = try await clientConn.readNextChunk()
                        }

                        if let payload = firstPayload, !payload.isEmpty {
                            if TlsSniFragmenter.isTlsClientHello(payload) {
                                try await TlsSniFragmenter.sendFragmented(
                                    payload,
                                    firstFragmentSize: tlsFragmentSize,
                                    pacingNanoseconds: 4_000_000,
                                    on: upstreamConn.rawConnection
                                )
                                upstreamConn.touchActivity()
                            } else {
                                try await upstreamConn.send(payload)
                            }
                        } else {
                            await upstreamConn.sendEndOfStreamAndWait()
                            return
                        }
                    } else if !initialClientTail.isEmpty {
                        try await upstreamConn.send(initialClientTail)
                    }

                    while let chunk = try await clientConn.readNextChunk() {
                        try await upstreamConn.send(chunk)
                    }
                    await upstreamConn.sendEndOfStreamAndWait()
                } catch {
                    clientConn.cancel()
                    upstreamConn.cancel()
                }
            }

            group.addTask {
                do {
                    while let chunk = try await upstreamConn.readNextChunk() {
                        try await clientConn.send(chunk)
                    }
                    await clientConn.sendEndOfStreamAndWait()

                    let shouldArmDrain = drainState.withLock { !$0.clientDone && !$0.closed }
                    if shouldArmDrain {
                        let task = Task {
                            try? await Task.sleep(nanoseconds: drainNanos)
                            guard !Task.isCancelled else { return }
                            let shouldCancel = drainState.withLock { !$0.clientDone && !$0.closed }
                            if shouldCancel {
                                clientConn.cancel()
                                upstreamConn.cancel()
                            }
                        }
                        let alreadyClosed = drainState.withLock { state -> Bool in
                            if state.closed || state.clientDone {
                                return true
                            }
                            state.drainTask = task
                            return false
                        }
                        if alreadyClosed {
                            task.cancel()
                        }
                    }
                } catch {
                    clientConn.cancel()
                    upstreamConn.cancel()
                }
            }

            await group.waitForAll()
        }
    }

    private func runSinglePlainHttpTransaction(
        clientConn: RelayStreamConnection,
        upstreamConn: RelayStreamConnection,
        initialClientTail: Data,
        method: String,
        requestBodyFraming: HttpBodyFraming
    ) async throws {
        let idleTask = startIdleWatchdog(clientConn: clientConn, upstreamConn: upstreamConn)
        let drainState = OSAllocatedUnfairLock<(clientDone: Bool, closed: Bool, drainTask: Task<Void, Never>?)>(
            initialState: (false, false, nil)
        )
        defer {
            idleTask.cancel()
            let drainTask = drainState.withLock { state -> Task<Void, Never>? in
                state.closed = true
                let t = state.drainTask
                state.drainTask = nil
                return t
            }
            drainTask?.cancel()
        }

        let drainNanos = UInt64(halfCloseDrainSeconds * 1_000_000_000)

        await withTaskGroup(of: Void.self) { group in
            group.addTask {
                defer {
                    drainState.withLock { $0.clientDone = true }
                }
                do {
                    try await Self.forwardBoundedPlainRequestBody(
                        from: clientConn,
                        to: upstreamConn,
                        initialTail: initialClientTail,
                        framing: requestBodyFraming
                    )
                    // Consume any trailing/pipelined client bytes without forwarding to upstream
                    // so a 2nd HTTP request can never bypass Shield/SSRF/rewriting, while only
                    // sending upstream FIN if the client actually closed its write half.
                    while try await clientConn.readNextChunk() != nil {}
                    await upstreamConn.sendEndOfStreamAndWait()
                } catch {
                    clientConn.cancel()
                    upstreamConn.cancel()
                }
            }

            group.addTask {
                do {
                    try await Self.relaySinglePlainResponse(
                        from: upstreamConn,
                        to: clientConn,
                        requestMethod: method
                    )
                    await clientConn.sendEndOfStreamAndWait()
                    upstreamConn.cancel()

                    let shouldArmDrain = drainState.withLock { !$0.clientDone && !$0.closed }
                    if shouldArmDrain {
                        let task = Task {
                            try? await Task.sleep(nanoseconds: drainNanos)
                            guard !Task.isCancelled else { return }
                            let shouldCancel = drainState.withLock { !$0.clientDone && !$0.closed }
                            if shouldCancel {
                                clientConn.cancel()
                            }
                        }
                        let alreadyClosed = drainState.withLock { state -> Bool in
                            if state.closed || state.clientDone {
                                return true
                            }
                            state.drainTask = task
                            return false
                        }
                        if alreadyClosed {
                            task.cancel()
                        }
                    }
                } catch {
                    clientConn.cancel()
                    upstreamConn.cancel()
                }
            }

            await group.waitForAll()
        }
    }

    private func startIdleWatchdog(
        clientConn: RelayStreamConnection,
        upstreamConn: RelayStreamConnection
    ) -> Task<Void, Never> {
        let idleNanos = UInt64(idleTimeoutSeconds * 1_000_000_000)
        let pollNanos = UInt64(min(max(0.05, idleTimeoutSeconds / 4.0), 10.0) * 1_000_000_000)

        return Task {
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: pollNanos)
                guard !Task.isCancelled else { return }
                let now = DispatchTime.now().uptimeNanoseconds
                let lastActivity = max(clientConn.lastActivityNanoseconds, upstreamConn.lastActivityNanoseconds)
                if now >= lastActivity && (now - lastActivity) >= idleNanos {
                    clientConn.cancel()
                    upstreamConn.cancel()
                    return
                }
            }
        }
    }

    private static func forwardBoundedPlainRequestBody(
        from clientConn: RelayStreamConnection,
        to upstreamConn: RelayStreamConnection,
        initialTail: Data,
        framing: HttpBodyFraming
    ) async throws {
        switch framing {
        case .fixed(let expectedLength):
            guard expectedLength > 0 else {
                // Reject pipelined/smuggled 2nd HTTP request bytes on body-less requests.
                return
            }
            var remaining = expectedLength
            if !initialTail.isEmpty {
                let slice = Data(initialTail.prefix(remaining))
                try await upstreamConn.send(slice)
                remaining -= slice.count
            }
            while remaining > 0, let chunk = try await clientConn.readNextChunk() {
                let slice = Data(chunk.prefix(remaining))
                try await upstreamConn.send(slice)
                remaining -= slice.count
            }
        case .chunked:
            var tracker = ChunkedBodyTracker()
            if !initialTail.isEmpty {
                let res = tracker.consume(initialTail)
                if !res.forwardSlice.isEmpty {
                    try await upstreamConn.send(res.forwardSlice)
                }
                if res.completed || res.failed {
                    return
                }
            }
            while let chunk = try await clientConn.readNextChunk() {
                let res = tracker.consume(chunk)
                if !res.forwardSlice.isEmpty {
                    try await upstreamConn.send(res.forwardSlice)
                }
                if res.completed || res.failed {
                    return
                }
            }
        case .untilEOF, .invalid:
            return
        }
    }

    private static func relaySinglePlainResponse(
        from upstreamConn: RelayStreamConnection,
        to clientConn: RelayStreamConnection,
        requestMethod: String
    ) async throws {
        while true {
            let headData: Data
            let remainder: Data
            do {
                (headData, remainder) = try await upstreamConn.readUntilDoubleCRLF(maxHeaderBytes: maxHeaderBytes)
            } catch UpstreamDialerError.upstreamClosed {
                return
            }

            guard let headString = String(data: headData, encoding: .isoLatin1) else {
                throw UpstreamDialerError.upstreamClosed
            }
            let lines = headString.components(separatedBy: "\r\n")
            let statusCode = parseHttpStatusCode(from: lines.first ?? "")

            if (100..<200).contains(statusCode) {
                var interim = headData
                interim.append(contentsOf: [0x0D, 0x0A, 0x0D, 0x0A])
                try await clientConn.send(interim)
                upstreamConn.prependBufferedData(remainder)
                continue
            }

            let rewrittenHead = rewritePlainHttpResponseHead(lines)
            try await clientConn.send(rewrittenHead)

            let responseFraming = parseResponseBodyFraming(
                method: requestMethod,
                statusCode: statusCode,
                headerLines: Array(lines.dropFirst())
            )
            switch responseFraming {
            case .fixed(let expectedLength):
                guard expectedLength > 0 else { return }
                var remaining = expectedLength
                if !remainder.isEmpty {
                    let slice = Data(remainder.prefix(remaining))
                    try await clientConn.send(slice)
                    remaining -= slice.count
                }
                while remaining > 0, let chunk = try await upstreamConn.readNextChunk() {
                    let slice = Data(chunk.prefix(remaining))
                    try await clientConn.send(slice)
                    remaining -= slice.count
                }
            case .chunked:
                var tracker = ChunkedBodyTracker()
                if !remainder.isEmpty {
                    let res = tracker.consume(remainder)
                    if !res.forwardSlice.isEmpty {
                        try await clientConn.send(res.forwardSlice)
                    }
                    if res.completed || res.failed {
                        return
                    }
                }
                while let chunk = try await upstreamConn.readNextChunk() {
                    let res = tracker.consume(chunk)
                    if !res.forwardSlice.isEmpty {
                        try await clientConn.send(res.forwardSlice)
                    }
                    if res.completed || res.failed {
                        return
                    }
                }
            case .untilEOF, .invalid:
                if !remainder.isEmpty {
                    try await clientConn.send(remainder)
                }
                while let chunk = try await upstreamConn.readNextChunk() {
                    try await clientConn.send(chunk)
                }
            }
            return
        }
    }

    private func cancelPair(pairId: UUID) {
        let pair = lock.withLock { $0.activePairs[pairId] }
        pair?.client.cancel()
        pair?.upstream?.cancel()
    }

    private func removeAndCancelPair(pairId: UUID) {
        let pair = lock.withLock { $0.activePairs.removeValue(forKey: pairId) }
        pair?.client.cancel()
        pair?.upstream?.cancel()
    }

    // MARK: - Helpers

    private static func parseRequestBodyFraming(headerLines: [String]) -> HttpBodyFraming {
        var hasChunked = false
        var contentLengths: [Int] = []

        for line in headerLines where !line.isEmpty {
            guard let colonIdx = line.firstIndex(of: ":"), colonIdx > line.startIndex else { continue }
            let name = String(line[..<colonIdx]).trimmingCharacters(in: .whitespaces).lowercased()
            let value = String(line[line.index(after: colonIdx)...]).trimmingCharacters(in: .whitespaces)
            if name == "transfer-encoding" {
                if value.lowercased().contains("chunked") {
                    hasChunked = true
                }
            } else if name == "content-length" {
                guard !value.isEmpty,
                      value.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }),
                      let parsed = Int(value),
                      parsed >= 0 else {
                    return .invalid
                }
                contentLengths.append(parsed)
            }
        }

        if hasChunked {
            return .chunked
        }
        if let first = contentLengths.first {
            if contentLengths.contains(where: { $0 != first }) {
                return .invalid
            }
            return .fixed(first)
        }
        return .fixed(0)
    }

    private static func parseResponseBodyFraming(
        method: String,
        statusCode: Int,
        headerLines: [String]
    ) -> HttpBodyFraming {
        if method == "HEAD" || statusCode == 204 || statusCode == 304 || (100..<200).contains(statusCode) {
            return .fixed(0)
        }
        var hasChunked = false
        var contentLength: Int?
        for line in headerLines where !line.isEmpty {
            guard let colonIdx = line.firstIndex(of: ":"), colonIdx > line.startIndex else { continue }
            let name = String(line[..<colonIdx]).trimmingCharacters(in: .whitespaces).lowercased()
            let value = String(line[line.index(after: colonIdx)...]).trimmingCharacters(in: .whitespaces)
            if name == "transfer-encoding" && value.lowercased().contains("chunked") {
                hasChunked = true
            } else if name == "content-length" {
                if let parsed = Int(value), parsed >= 0 {
                    contentLength = parsed
                }
            }
        }
        if hasChunked { return .chunked }
        if let contentLength { return .fixed(contentLength) }
        return .untilEOF
    }

    private static func parseHttpStatusCode(from statusLine: String) -> Int {
        let parts = statusLine.split(separator: " ", maxSplits: 2, omittingEmptySubsequences: true)
        guard parts.count >= 2, let code = Int(parts[1]) else { return 200 }
        return code
    }

    private static func rewritePlainHttpResponseHead(_ lines: [String]) -> Data {
        guard let statusLine = lines.first else {
            return Data("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n".utf8)
        }
        var outLines = [statusLine]
        var hasConnection = false
        for line in lines.dropFirst() where !line.isEmpty {
            guard let colonIdx = line.firstIndex(of: ":"), colonIdx > line.startIndex else {
                continue
            }
            let name = String(line[..<colonIdx]).trimmingCharacters(in: .whitespaces).lowercased()
            if name == "keep-alive" || name == "proxy-connection" {
                continue
            }
            if name == "connection" {
                if !hasConnection {
                    outLines.append("Connection: close")
                    hasConnection = true
                }
                continue
            }
            outLines.append(line)
        }
        if !hasConnection {
            outLines.append("Connection: close")
        }
        outLines.append("")
        outLines.append("")
        let raw = outLines.joined(separator: "\r\n")
        return raw.data(using: .isoLatin1) ?? Data(raw.utf8)
    }

    private static func parseStrictPort(_ raw: String) -> UInt16? {
        guard !raw.isEmpty,
              raw.unicodeScalars.allSatisfy({ $0.value >= 48 && $0.value <= 57 }),
              let value = Int(raw),
              value >= 1 && value <= 65535 else {
            return nil
        }
        return UInt16(value)
    }

    private static func extractOriginFormTarget(from rawURL: String) -> String {
        let withoutFragment: Substring
        if let hashIdx = rawURL.firstIndex(of: "#") {
            withoutFragment = rawURL[..<hashIdx]
        } else {
            withoutFragment = rawURL[...]
        }
        guard let schemeEnd = withoutFragment.range(of: "://")?.upperBound else {
            return "/"
        }
        let afterScheme = withoutFragment[schemeEnd...]
        let slashIdx = afterScheme.firstIndex(of: "/")
        let queryIdx = afterScheme.firstIndex(of: "?")

        if let s = slashIdx, let q = queryIdx {
            if s < q {
                return String(afterScheme[s...])
            }
            return "/" + String(afterScheme[q...])
        }
        if let s = slashIdx {
            return String(afterScheme[s...])
        }
        if let q = queryIdx {
            return "/" + String(afterScheme[q...])
        }
        return "/"
    }

    private static func probeEphemeralLoopbackPort() -> UInt16? {
        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { Darwin.close(fd) }

        var reuse: Int32 = 1
        Darwin.setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")

        let bindRc = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { saPtr in
                Darwin.bind(fd, saPtr, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindRc == 0 else { return nil }

        var boundAddr = sockaddr_in()
        var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameRc = withUnsafeMutablePointer(to: &boundAddr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { saPtr in
                Darwin.getsockname(fd, saPtr, &addrLen)
            }
        }
        guard nameRc == 0 else { return nil }
        let port = UInt16(bigEndian: boundAddr.sin_port)
        return port > 0 ? port : nil
    }
}

private struct ChunkedBodyTracker: Sendable {
    private enum Phase: Equatable, Sendable {
        case readingSizeLine
        case readingChunkData(remaining: Int)
        case expectingChunkCR
        case expectingChunkLF
        case readingTrailers
        case finished
        case failed
    }

    private var phase: Phase = .readingSizeLine
    private var lineBuffer = Data()

    mutating func consume(_ input: Data) -> (forwardSlice: Data, completed: Bool, failed: Bool) {
        guard !input.isEmpty else {
            return (Data(), phase == .finished, phase == .failed)
        }
        var consumed = 0
        for byte in input {
            if phase == .finished || phase == .failed {
                break
            }
            consumed += 1
            step(byte: byte)
        }
        return (Data(input.prefix(consumed)), phase == .finished, phase == .failed)
    }

    private mutating func step(byte: UInt8) {
        switch phase {
        case .readingSizeLine:
            if lineBuffer.count >= 4096 {
                phase = .failed
                return
            }
            lineBuffer.append(byte)
            if byte == 0x0A {
                let rawLine = String(data: lineBuffer, encoding: .isoLatin1) ?? ""
                lineBuffer.removeAll(keepingCapacity: true)
                let trimmed = rawLine.trimmingCharacters(in: CharacterSet(charactersIn: "\r\n"))
                let sizeToken = trimmed.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false)
                    .first?
                    .trimmingCharacters(in: .whitespaces) ?? ""
                guard !sizeToken.isEmpty, let chunkSize = Int(sizeToken, radix: 16), chunkSize >= 0 else {
                    phase = .failed
                    return
                }
                phase = chunkSize == 0 ? .readingTrailers : .readingChunkData(remaining: chunkSize)
            }
        case .readingChunkData(let remaining):
            if remaining <= 1 {
                phase = .expectingChunkCR
            } else {
                phase = .readingChunkData(remaining: remaining - 1)
            }
        case .expectingChunkCR:
            if byte == 0x0D {
                phase = .expectingChunkLF
            } else if byte == 0x0A {
                phase = .readingSizeLine
            } else {
                phase = .failed
            }
        case .expectingChunkLF:
            if byte == 0x0A {
                phase = .readingSizeLine
            } else {
                phase = .failed
            }
        case .readingTrailers:
            if lineBuffer.count >= 16_384 {
                phase = .failed
                return
            }
            lineBuffer.append(byte)
            if byte == 0x0A {
                let rawLine = String(data: lineBuffer, encoding: .isoLatin1) ?? ""
                lineBuffer.removeAll(keepingCapacity: true)
                if rawLine == "\r\n" || rawLine == "\n" {
                    phase = .finished
                }
            }
        case .finished, .failed:
            break
        }
    }
}
