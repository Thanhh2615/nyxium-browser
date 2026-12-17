import SwiftUI
import UIKit

/// Root Privacy Curtain masking workspace content and modal sheets in `.inactive`/`.background` or locked state.
struct PrivacyCurtainView: View {
    let isLocked: Bool
    let isAuthenticating: Bool
    let errorMessage: String?
    let onUnlock: () -> Void

    var body: some View {
        ZStack {
            NyxiumTheme.bg
                .ignoresSafeArea()

            VStack(spacing: 16) {
                Image(systemName: isLocked ? "lock.fill" : "shield.lefthalf.filled")
                    .font(.system(size: 36, weight: .light))
                    .foregroundStyle(isLocked ? NyxiumTheme.accent : NyxiumTheme.inkSoft)
                    .padding(.bottom, 4)

                Text("Nyxium đang được bảo vệ")
                    .font(NyxiumType.screenTitle)
                    .foregroundStyle(NyxiumTheme.ink)

                Text(
                    isLocked
                        ? "Xác thực Face ID hoặc mật mã thiết bị để mở khóa phiên trình duyệt cô lập."
                        : "Nội dung phiên duyệt đã được che bảo mật."
                )
                .font(NyxiumType.body)
                .foregroundStyle(NyxiumTheme.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 300)

                if let errorMessage, !errorMessage.isEmpty {
                    Text(errorMessage)
                        .font(NyxiumType.subtitle)
                        .foregroundStyle(NyxiumTheme.dangerInk)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 300)
                }

                if isLocked {
                    Button {
                        NyxiumHaptics.impact(.medium)
                        onUnlock()
                    } label: {
                        HStack(spacing: 8) {
                            if isAuthenticating {
                                ProgressView()
                                    .controlSize(.small)
                                    .tint(Color.white)
                            } else {
                                Image(systemName: "faceid")
                                    .font(.system(size: 16, weight: .medium))
                            }
                            Text(isAuthenticating ? "Đang xác thực..." : "Mở khóa")
                                .font(.system(size: 16, weight: .semibold))
                        }
                        .frame(maxWidth: 240)
                        .frame(height: 48)
                        .background(
                            NyxiumTheme.accentFill,
                            in: RoundedRectangle(cornerRadius: NyxiumTheme.radiusMD, style: .continuous)
                        )
                        .foregroundStyle(Color.white)
                    }
                    .buttonStyle(.plain)
                    .disabled(isAuthenticating)
                    .padding(.top, 8)
                }
            }
            .padding(28)
        }
    }
}

/// Hosts an elevated `UIWindow` above `.sheet` and `.fullScreenCover` presentations whenever the Privacy Curtain is active.
@MainActor
struct PrivacyCurtainWindowPresenter: UIViewRepresentable {
    let isVisible: Bool
    let isLocked: Bool
    let isAuthenticating: Bool
    let errorMessage: String?
    let colorScheme: ColorScheme?
    let onUnlock: () -> Void

    func makeCoordinator() -> WindowCoordinator {
        WindowCoordinator()
    }

    func makeUIView(context: Context) -> CurtainAnchorView {
        let view = CurtainAnchorView()
        view.isHidden = true
        view.isUserInteractionEnabled = false
        view.onAttachedToWindow = { [weak coordinator = context.coordinator] hostWindow in
            coordinator?.sync(
                hostWindow: hostWindow,
                isVisible: isVisible,
                isLocked: isLocked,
                isAuthenticating: isAuthenticating,
                errorMessage: errorMessage,
                colorScheme: colorScheme,
                onUnlock: onUnlock
            )
        }
        return view
    }

    func updateUIView(_ uiView: CurtainAnchorView, context: Context) {
        uiView.onAttachedToWindow = { [weak coordinator = context.coordinator] hostWindow in
            coordinator?.sync(
                hostWindow: hostWindow,
                isVisible: isVisible,
                isLocked: isLocked,
                isAuthenticating: isAuthenticating,
                errorMessage: errorMessage,
                colorScheme: colorScheme,
                onUnlock: onUnlock
            )
        }
        context.coordinator.sync(
            hostWindow: uiView.window,
            isVisible: isVisible,
            isLocked: isLocked,
            isAuthenticating: isAuthenticating,
            errorMessage: errorMessage,
            colorScheme: colorScheme,
            onUnlock: onUnlock
        )
    }

    static func dismantleUIView(_ uiView: CurtainAnchorView, coordinator: WindowCoordinator) {
        coordinator.teardown()
    }

    @MainActor
    final class CurtainAnchorView: UIView {
        var onAttachedToWindow: ((UIWindow?) -> Void)?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            onAttachedToWindow?(window)
        }
    }

    @MainActor
    final class WindowCoordinator {
        private var overlayWindow: UIWindow?
        private var hostingController: UIHostingController<AnyView>?
        private weak var mainWindow: UIWindow?

        func sync(
            hostWindow: UIWindow?,
            isVisible: Bool,
            isLocked: Bool,
            isAuthenticating: Bool,
            errorMessage: String?,
            colorScheme: ColorScheme?,
            onUnlock: @escaping () -> Void
        ) {
            if let hostWindow {
                mainWindow = hostWindow
            }
            guard isVisible else {
                teardown()
                return
            }

            let rootContent = AnyView(
                PrivacyCurtainView(
                    isLocked: isLocked,
                    isAuthenticating: isAuthenticating,
                    errorMessage: errorMessage,
                    onUnlock: onUnlock
                )
                .preferredColorScheme(colorScheme)
            )

            if let overlayWindow, let hostingController {
                hostingController.rootView = rootContent
                overlayWindow.isHidden = false
                return
            }

            guard let scene = (hostWindow ?? mainWindow)?.windowScene else {
                return
            }

            let window = UIWindow(windowScene: scene)
            window.windowLevel = .alert + 100
            window.backgroundColor = .clear
            let host = UIHostingController(rootView: rootContent)
            host.view.backgroundColor = .clear
            window.rootViewController = host
            window.isHidden = false
            self.overlayWindow = window
            self.hostingController = host
        }

        func teardown() {
            overlayWindow?.isHidden = true
            overlayWindow?.rootViewController = nil
            overlayWindow = nil
            hostingController = nil
        }
    }
}
