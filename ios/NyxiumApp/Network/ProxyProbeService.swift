import Darwin
import Foundation
import Network
import os

/// Result of an async TCP reachability probe against a proxy endpoint.
public struct ProxyProbeResult: Sendable, Equatable {
    public let reachable: Bool
    public let latencyMs: Int?
    public let error: String?

    public init(reachable: Bool, latencyMs: Int?, error: String?) {
        self.reachable = reachable
        self.latencyMs = latencyMs
        self.error = error
    }
}

/// Errors emitted during HTTPS proxy IP rotation.
public enum ProxyProbeError: LocalizedError, Equatable, Sendable {
    case invalidRotationURL(String)
    case ssrfBlocked(String)
    case redirectBlocked(Int)
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .invalidRotationURL(let msg):
            return "URL xoay IP không hợp lệ: \(msg)"
        case .ssrfBlocked(let host):
            return "URL xoay IP '\(host)' bị chặn bởi SSRF guard."
        case .redirectBlocked(let status):
            return "Đã chặn chuyển hướng HTTP (\(status)) khi gọi URL xoay IP."
        case .invalidResponse:
            return "Máy chủ xoay IP không trả về phản hồi HTTP hợp lệ."
        }
    }
}

/// Async proxy TCP probe and HTTPS-only IP rotation trigger.
public enum ProxyProbeService {
    public typealias RotationFetcher = @Sendable (_ request: URLRequest) async throws -> HTTPURLResponse

    public static func checkTCPReachability(
        host: String,
        port: UInt16,
        timeoutSeconds: Double = 5.0,
        allowPrivateForTesting: Bool = false
    ) async -> ProxyProbeResult {
        await checkTCPReachability(
            host: host,
            port: port,
            timeoutSeconds: timeoutSeconds,
            allowPrivateForTesting: allowPrivateForTesting,
            systemDnsResolver: UpstreamDialer.defaultSystemDnsResolve
        )
    }

    internal static func checkTCPReachability(
        host: String,
        port: UInt16,
        timeoutSeconds: Double = 5.0,
        allowPrivateForTesting: Bool = false,
        systemDnsResolver: @escaping UpstreamDialer.SystemDnsResolver
    ) async -> ProxyProbeResult {
        let bareHost = UpstreamDialer.cleanHost(host)
        guard !bareHost.isEmpty, let nwPort = NWEndpoint.Port(rawValue: port), port > 0 else {
            return ProxyProbeResult(reachable: false, latencyMs: nil, error: "Host hoặc cổng proxy không hợp lệ.")
        }

        let finiteTimeout = timeoutSeconds.isFinite ? timeoutSeconds : 5.0
        let safeTimeout = min(60.0, max(1.0, finiteTimeout))

        let connectCandidates: [String]
        if !allowPrivateForTesting {
            do {
                connectCandidates = try await UpstreamDialer.resolveAndValidateHostIPs(
                    bareHost,
                    allowPrivate: false,
                    resolver: systemDnsResolver
                )
            } catch UpstreamDialerError.ssrfBlocked {
                return ProxyProbeResult(
                    reachable: false,
                    latencyMs: nil,
                    error: "Địa chỉ proxy '\(bareHost)' bị chặn bởi SSRF guard."
                )
            } catch {
                return ProxyProbeResult(
                    reachable: false,
                    latencyMs: nil,
                    error: error.localizedDescription
                )
            }
        } else {
            connectCandidates = [bareHost]
        }

        var lastResult = ProxyProbeResult(reachable: false, latencyMs: nil, error: "Không thể kết nối tới proxy.")
        for candidate in connectCandidates {
            let result = await probeSingleCandidate(
                host: candidate,
                port: nwPort,
                safeTimeout: safeTimeout,
                allowPrivateForTesting: allowPrivateForTesting
            )
            if result.reachable {
                return result
            }
            lastResult = result
        }
        return lastResult
    }

    private static func probeSingleCandidate(
        host: String,
        port: NWEndpoint.Port,
        safeTimeout: Double,
        allowPrivateForTesting: Bool
    ) async -> ProxyProbeResult {
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        tcpOptions.connectionTimeout = Int(ceil(safeTimeout))
        let params = NWParameters(tls: nil, tcp: tcpOptions)

        let endpointHost = UpstreamDialer.makeNWHost(host)
        let connection = NWConnection(host: endpointHost, port: port, using: params)
        let queue = DispatchQueue(label: "com.nyxium.browser.proxy-probe")
        let startedAt = ContinuousClock.now
        let connBox = SendableConnectionBox(connection)
        let gate = ProbeCompletionGate(connectionBox: connBox)

        return await withCheckedContinuation { continuation in
            gate.arm(continuation: continuation)

            let timeoutTask = Task {
                try? await Task.sleep(nanoseconds: UInt64(safeTimeout * 1_000_000_000))
                gate.finish(
                    ProxyProbeResult(
                        reachable: false,
                        latencyMs: nil,
                        error: "Hết thời gian chờ kết nối TCP (\(Int(ceil(safeTimeout)))s)."
                    )
                )
            }
            gate.setTimeoutTask(timeoutTask)

            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    if !allowPrivateForTesting,
                       let remoteIP = UpstreamDialer.extractRemoteIP(from: connBox.currentRemoteEndpoint()),
                       NyxiumCoreBridge.isForbiddenIP(remoteIP) || NyxiumCoreBridge.isLocalhostDomain(remoteIP) {
                        gate.finish(
                            ProxyProbeResult(
                                reachable: false,
                                latencyMs: nil,
                                error: "IP phân giải '\(remoteIP)' bị chặn bởi SSRF guard."
                            )
                        )
                        return
                    }
                    let elapsed = startedAt.duration(to: .now)
                    let ms = max(1, Int((elapsed.components.seconds * 1000) + (elapsed.components.attoseconds / 1_000_000_000_000_000)))
                    gate.finish(ProxyProbeResult(reachable: true, latencyMs: ms, error: nil))
                case .waiting(let error):
                    if UpstreamDialer.isDefinitiveWaitingFailure(error) {
                        gate.finish(
                            ProxyProbeResult(reachable: false, latencyMs: nil, error: error.localizedDescription)
                        )
                    }
                case .failed(let error):
                    gate.finish(
                        ProxyProbeResult(reachable: false, latencyMs: nil, error: error.localizedDescription)
                    )
                case .cancelled:
                    gate.finish(
                        ProxyProbeResult(reachable: false, latencyMs: nil, error: "Kết nối kiểm tra đã bị hủy.")
                    )
                default:
                    break
                }
            }

            connection.start(queue: queue)
        }
    }

    public static func triggerRotation(
        urlString: String,
        allowPrivateForTesting: Bool = false
    ) async throws -> Int {
        try await triggerRotation(
            urlString: urlString,
            allowPrivateForTesting: allowPrivateForTesting,
            systemDnsResolver: UpstreamDialer.defaultSystemDnsResolve,
            fetcher: nil
        )
    }

    internal static func triggerRotation(
        urlString: String,
        allowPrivateForTesting: Bool = false,
        systemDnsResolver: UpstreamDialer.SystemDnsResolver? = nil,
        fetcher: RotationFetcher?
    ) async throws -> Int {
        let validatedURLString: String
        do {
            validatedURLString = try ProxyStringParser.validateRotationURL(
                urlString,
                allowPrivateForTesting: allowPrivateForTesting
            )
        } catch ProxyStringParserError.ssrfBlocked(let host) {
            throw ProxyProbeError.ssrfBlocked(host)
        } catch {
            throw ProxyProbeError.invalidRotationURL(error.localizedDescription)
        }

        guard let url = URL(string: validatedURLString) else {
            throw ProxyProbeError.invalidRotationURL(validatedURLString)
        }

        if !allowPrivateForTesting && (fetcher == nil || systemDnsResolver != nil),
           let host = url.host, !host.isEmpty {
            let resolver = systemDnsResolver ?? UpstreamDialer.defaultSystemDnsResolve
            do {
                _ = try await UpstreamDialer.resolveAndValidateHostIPs(
                    host,
                    allowPrivate: false,
                    resolver: resolver
                )
            } catch UpstreamDialerError.ssrfBlocked {
                throw ProxyProbeError.ssrfBlocked(UpstreamDialer.cleanHost(host))
            } catch {
                throw ProxyProbeError.invalidRotationURL(error.localizedDescription)
            }
        }

        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 15.0)
        request.httpMethod = "GET"

        let effectiveFetcher = fetcher ?? defaultRotationFetcher
        let response = try await effectiveFetcher(request)
        if (300..<400).contains(response.statusCode) {
            throw ProxyProbeError.redirectBlocked(response.statusCode)
        }
        return response.statusCode
    }

    private static let defaultRotationFetcher: RotationFetcher = { request in
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15.0
        config.timeoutIntervalForResource = 15.0
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        let delegate = RedirectBlockerDelegate()
        let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }

        let (_, response) = try await session.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw ProxyProbeError.invalidResponse
        }
        return httpResponse
    }
}

private final class SendableConnectionBox: @unchecked Sendable {
    private let connection: NWConnection

    init(_ connection: NWConnection) {
        self.connection = connection
    }

    func currentRemoteEndpoint() -> NWEndpoint? {
        connection.currentPath?.remoteEndpoint
    }

    func cancel() {
        connection.stateUpdateHandler = nil
        connection.cancel()
    }
}

private final class ProbeCompletionGate: @unchecked Sendable {
    private struct State: Sendable {
        var continuation: CheckedContinuation<ProxyProbeResult, Never>?
        var timeoutTask: Task<Void, Never>?
        var completed = false
    }

    private let connectionBox: SendableConnectionBox
    private let lock: OSAllocatedUnfairLock<State>

    init(connectionBox: SendableConnectionBox) {
        self.connectionBox = connectionBox
        self.lock = OSAllocatedUnfairLock(initialState: State())
    }

    func arm(continuation: CheckedContinuation<ProxyProbeResult, Never>) {
        let immediate: Bool = lock.withLock { state in
            if state.completed {
                return true
            }
            state.continuation = continuation
            return false
        }
        if immediate {
            continuation.resume(returning: ProxyProbeResult(reachable: false, latencyMs: nil, error: "Kết nối đã đóng."))
        }
    }

    func setTimeoutTask(_ task: Task<Void, Never>) {
        let shouldCancel = lock.withLock { state -> Bool in
            if state.completed {
                return true
            }
            state.timeoutTask = task
            return false
        }
        if shouldCancel {
            task.cancel()
        }
    }

    func finish(_ result: ProxyProbeResult) {
        let extracted = lock.withLock { state -> (CheckedContinuation<ProxyProbeResult, Never>?, Task<Void, Never>?) in
            guard !state.completed else {
                return (nil, nil)
            }
            state.completed = true
            let cont = state.continuation
            let task = state.timeoutTask
            state.continuation = nil
            state.timeoutTask = nil
            return (cont, task)
        }

        extracted.1?.cancel()
        connectionBox.cancel()
        extracted.0?.resume(returning: result)
    }
}
