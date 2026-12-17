import Foundation
import LocalAuthentication
import os

/// Errors emitted when evaluating or running local biometric / device passcode authentication.
public enum BiometricAuthError: LocalizedError, Equatable, Sendable {
    case unavailable(String)
    case cancelled
    case failed(String)

    public var errorDescription: String? {
        switch self {
        case .unavailable(let detail):
            return "Xác thực sinh trắc học hoặc mật mã không khả dụng: \(detail)"
        case .cancelled:
            return "Người dùng đã hủy xác thực."
        case .failed(let detail):
            return "Xác thực thất bại: \(detail)"
        }
    }
}

/// Concurrency-safe abstraction over Face ID / Touch ID / device passcode authentication.
public protocol BiometricAuthenticating: Sendable {
    func canEvaluate() -> Bool
    func authenticate(reason: String) async throws -> Bool
}

/// Production `LAContext` implementation supporting Face ID / Touch ID with device passcode fallback.
public struct SystemBiometricAuthenticator: BiometricAuthenticating, Sendable {
    public init() {}

    public func canEvaluate() -> Bool {
        let context = LAContext()
        var error: NSError?
        return context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error)
    }

    public func authenticate(reason: String) async throws -> Bool {
        try await withCheckedThrowingContinuation { continuation in
            let context = LAContext()
            var authError: NSError?
            guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &authError) else {
                let message = authError?.localizedDescription ?? "Thiết bị chưa thiết lập Face ID hoặc mật mã."
                continuation.resume(throwing: BiometricAuthError.unavailable(message))
                return
            }

            context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, error in
                if let laError = error as? LAError {
                    switch laError.code {
                    case .userCancel, .systemCancel, .appCancel:
                        continuation.resume(throwing: BiometricAuthError.cancelled)
                    default:
                        continuation.resume(throwing: BiometricAuthError.failed(laError.localizedDescription))
                    }
                    return
                }
                if let error {
                    continuation.resume(throwing: BiometricAuthError.failed(error.localizedDescription))
                    return
                }
                continuation.resume(returning: success)
            }
        }
    }
}

/// Deterministic `Sendable` biometric test double for headless macOS Simulator XCTests.
public final class MockBiometricAuthenticator: BiometricAuthenticating, @unchecked Sendable {
    private struct State: Sendable {
        var canEvaluateResult: Bool
        var outcome: Result<Bool, Error>
        var calls: [String] = []
    }

    private let lock: OSAllocatedUnfairLock<State>

    public init(
        canEvaluateResult: Bool = true,
        outcome: Result<Bool, Error> = .success(true)
    ) {
        self.lock = OSAllocatedUnfairLock(
            initialState: State(canEvaluateResult: canEvaluateResult, outcome: outcome)
        )
    }

    public func setCanEvaluate(_ value: Bool) {
        lock.withLock { $0.canEvaluateResult = value }
    }

    public func setOutcome(_ outcome: Result<Bool, Error>) {
        lock.withLock { $0.outcome = outcome }
    }

    public var callCount: Int {
        lock.withLock { $0.calls.count }
    }

    public var lastReason: String? {
        lock.withLock { $0.calls.last }
    }

    public func canEvaluate() -> Bool {
        lock.withLock { $0.canEvaluateResult }
    }

    public func authenticate(reason: String) async throws -> Bool {
        let currentOutcome = lock.withLock { state -> Result<Bool, Error> in
            state.calls.append(reason)
            return state.outcome
        }
        return try currentOutcome.get()
    }
}
