import SwiftUI

@main
struct NyxiumApp: App {
    @State private var coordinator = ProfileSessionCoordinator()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ZStack {
                BrowserWorkspaceView(coordinator: coordinator)
                    .tint(NyxiumTheme.accent)

                PrivacyCurtainWindowPresenter(
                    isVisible: coordinator.isPrivacyCurtainVisible,
                    isLocked: coordinator.isAppLocked,
                    isAuthenticating: coordinator.isUnlockingApp,
                    errorMessage: coordinator.biometricErrorMessage,
                    colorScheme: coordinator.themeMode.colorScheme,
                    onUnlock: {
                        Task {
                            await coordinator.unlockApp()
                        }
                    }
                )
                .frame(width: 0, height: 0)
                .allowsHitTesting(false)

                if coordinator.isPrivacyCurtainVisible {
                    PrivacyCurtainView(
                        isLocked: coordinator.isAppLocked,
                        isAuthenticating: coordinator.isUnlockingApp,
                        errorMessage: coordinator.biometricErrorMessage,
                        onUnlock: {
                            Task {
                                await coordinator.unlockApp()
                            }
                        }
                    )
                    .zIndex(999)
                }
            }
            .preferredColorScheme(coordinator.themeMode.colorScheme)
            .task {
                await coordinator.bootstrap()
            }
            .onChange(of: scenePhase) { _, newPhase in
                coordinator.scheduleScenePhaseChange(newPhase)
            }
        }
    }
}
