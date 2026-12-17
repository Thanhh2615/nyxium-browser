import SwiftUI
import UIKit
import WebKit

/// Native UIKit WKWebView wrapper with edge-swipe navigation, pull-to-refresh,
/// default-deny media capture, popup policy, Desktop Safari mode, context menus,
/// and seamless fallback WKWebView recreation when the loopback relay rebinds ports.
struct NyxiumWebViewContainer: UIViewRepresentable {
    let tab: BrowserTabModel
    let profile: NyxiumProfileRecord
    let coordinator: ProfileSessionCoordinator
    let activeWebViewID: ObjectIdentifier?
    let desktopMode: Bool
    var onScrollChromeCollapse: ((Bool) -> Void)?

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> UIView {
        let hostView = UIView(frame: .zero)
        hostView.clipsToBounds = true
        hostView.backgroundColor = UIColor(NyxiumTheme.bg)
        syncWebView(in: hostView, context: context)
        return hostView
    }

    func updateUIView(_ hostView: UIView, context: Context) {
        syncWebView(in: hostView, context: context)
    }

    private func syncWebView(in hostView: UIView, context: Context) {
        let uiCoordinator = context.coordinator
        uiCoordinator.updateContext(
            tab: tab,
            profile: profile,
            sessionCoordinator: coordinator,
            onScrollChromeCollapse: onScrollChromeCollapse
        )

        let currentTabWebView = tab.webView
        let boundWebViewID = uiCoordinator.boundWebView.map(ObjectIdentifier.init)
        let targetWebViewID = activeWebViewID ?? currentTabWebView.map(ObjectIdentifier.init)
        let needsRebind = uiCoordinator.boundTabId != tab.id
            || uiCoordinator.boundProfileId != profile.id
            || boundWebViewID != targetWebViewID
            || uiCoordinator.boundWebView !== currentTabWebView

        if let existing = currentTabWebView {
            if needsRebind {
                uiCoordinator.attach(webView: existing, to: hostView, tab: tab, profile: profile)
            } else if uiCoordinator.lastDesktopMode != desktopMode {
                uiCoordinator.applyDesktopMode(desktopMode, on: existing)
            }
            return
        }

        if needsRebind || !uiCoordinator.isProvisioning(tabId: tab.id) {
            uiCoordinator.detachCurrentWebView(from: hostView)
            uiCoordinator.provisionWebViewIfNeeded(
                in: hostView,
                tab: tab,
                profile: profile,
                sessionCoordinator: coordinator
            )
        }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, UIScrollViewDelegate {
        private(set) var boundTabId: UUID?
        private(set) var boundProfileId: String?
        private(set) weak var boundWebView: WKWebView?
        private(set) var lastDesktopMode: Bool = false

        private weak var tab: BrowserTabModel?
        private var profile: NyxiumProfileRecord?
        private weak var sessionCoordinator: ProfileSessionCoordinator?
        private var onScrollChromeCollapse: ((Bool) -> Void)?

        private var observations: [NSKeyValueObservation] = []
        private var activeProvisionToken: UUID?
        private var provisioningTabId: UUID?
        private var lastScrollOffsetY: CGFloat = 0
        private var recentHttpsUpgrades: [String: Date] = [:]

        func updateContext(
            tab: BrowserTabModel,
            profile: NyxiumProfileRecord,
            sessionCoordinator: ProfileSessionCoordinator,
            onScrollChromeCollapse: ((Bool) -> Void)?
        ) {
            self.tab = tab
            self.profile = profile
            self.sessionCoordinator = sessionCoordinator
            self.onScrollChromeCollapse = onScrollChromeCollapse
        }

        func isProvisioning(tabId: UUID) -> Bool {
            provisioningTabId == tabId && activeProvisionToken != nil
        }

        func detachCurrentWebView(from hostView: UIView) {
            clearObservations()
            for subview in hostView.subviews where subview is WKWebView {
                subview.removeFromSuperview()
            }
            boundWebView = nil
        }

        func attach(
            webView: WKWebView,
            to hostView: UIView,
            tab: BrowserTabModel,
            profile: NyxiumProfileRecord
        ) {
            activeProvisionToken = nil
            provisioningTabId = nil
            clearObservations()

            for subview in hostView.subviews where subview is WKWebView && subview !== webView {
                subview.removeFromSuperview()
            }

            if webView.superview !== hostView {
                webView.frame = hostView.bounds
                webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
                hostView.addSubview(webView)
            }

            boundTabId = tab.id
            boundProfileId = profile.id
            boundWebView = webView
            lastDesktopMode = tab.desktopMode

            webView.allowsBackForwardNavigationGestures = true
            webView.allowsLinkPreview = true
            webView.backgroundColor = UIColor(NyxiumTheme.bg)
            webView.navigationDelegate = self
            webView.uiDelegate = self
            webView.scrollView.delegate = self
            webView.configuration.defaultWebpagePreferences.preferredContentMode = tab.desktopMode ? .desktop : .recommended

            configureRefreshControl(on: webView)
            installObservers(on: webView)
            if tab.needsDeferredReloadAfterRebind {
                tab.needsDeferredReloadAfterRebind = false
                Self.loadTabFallbackURLIfNeeded(tab: tab, into: webView)
            }
            syncTabState(from: webView)
        }

        func applyDesktopMode(_ enabled: Bool, on webView: WKWebView) {
            lastDesktopMode = enabled
            webView.configuration.defaultWebpagePreferences.preferredContentMode = enabled ? .desktop : .recommended
        }

        func provisionWebViewIfNeeded(
            in hostView: UIView,
            tab: BrowserTabModel,
            profile: NyxiumProfileRecord,
            sessionCoordinator: ProfileSessionCoordinator
        ) {
            let token = UUID()
            activeProvisionToken = token
            provisioningTabId = tab.id
            boundTabId = tab.id
            boundProfileId = profile.id

            Task { @MainActor [weak self, weak hostView, weak sessionCoordinator] in
                guard let sessionCoordinator,
                      sessionCoordinator.activeRelayPort != nil,
                      sessionCoordinator.relayBlockedErrorMessage == nil else {
                    return
                }
                let config = await sessionCoordinator.webConfiguration(for: profile)
                guard let self,
                      let hostView,
                      !Task.isCancelled,
                      self.activeProvisionToken == token,
                      self.boundTabId == tab.id,
                      sessionCoordinator.activeRelayPort != nil,
                      sessionCoordinator.relayBlockedErrorMessage == nil else {
                    return
                }

                if let existing = tab.webView {
                    self.attach(webView: existing, to: hostView, tab: tab, profile: profile)
                    return
                }

                config.defaultWebpagePreferences.preferredContentMode = tab.desktopMode ? .desktop : .recommended
                let newWebView = WKWebView(frame: hostView.bounds, configuration: config)
                newWebView.isOpaque = true
                newWebView.backgroundColor = UIColor(NyxiumTheme.bg)

                self.attach(webView: newWebView, to: hostView, tab: tab, profile: profile)
                sessionCoordinator.registerWebView(newWebView, for: tab.id)

                if !ProfileSessionCoordinator.restoreInteractionState(tab.interactionStateData, into: newWebView) {
                    Self.loadTabFallbackURLIfNeeded(tab: tab, into: newWebView)
                }
            }
        }

        private static func loadTabFallbackURLIfNeeded(tab: BrowserTabModel, into webView: WKWebView) {
            if let targetURL = URL(string: tab.urlString),
               let scheme = targetURL.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                webView.load(URLRequest(url: targetURL))
            }
        }

        private func configureRefreshControl(on webView: WKWebView) {
            let refresh: UIRefreshControl
            if let existing = webView.scrollView.refreshControl {
                refresh = existing
            } else {
                refresh = UIRefreshControl()
                webView.scrollView.refreshControl = refresh
            }
            refresh.tintColor = UIColor(NyxiumTheme.accent)
            refresh.removeTarget(nil, action: nil, for: .valueChanged)
            refresh.addTarget(self, action: #selector(handlePullToRefresh(_:)), for: .valueChanged)
        }

        @objc private func handlePullToRefresh(_ sender: UIRefreshControl) {
            NyxiumHaptics.impact(.light)
            if let webView = boundWebView {
                if webView.url != nil {
                    webView.reload()
                } else if let urlString = tab?.urlString,
                          let url = URL(string: urlString),
                          let scheme = url.scheme?.lowercased(),
                          scheme == "http" || scheme == "https" {
                    webView.load(URLRequest(url: url))
                } else {
                    sender.endRefreshing()
                }
            } else {
                sender.endRefreshing()
            }
        }

        private func clearObservations() {
            observations.forEach { $0.invalidate() }
            observations.removeAll()
        }

        private func installObservers(on webView: WKWebView) {
            observations = [
                webView.observe(\.title, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.syncTabState(from: webView)
                    }
                },
                webView.observe(\.url, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.syncTabState(from: webView)
                    }
                },
                webView.observe(\.estimatedProgress, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.tab?.estimatedProgress = webView.estimatedProgress
                    }
                },
                webView.observe(\.isLoading, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.tab?.isLoading = webView.isLoading
                        if !webView.isLoading {
                            webView.scrollView.refreshControl?.endRefreshing()
                        }
                    }
                },
                webView.observe(\.canGoBack, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.tab?.canGoBack = webView.canGoBack
                    }
                },
                webView.observe(\.canGoForward, options: [.new]) { [weak self, weak webView] _, _ in
                    Task { @MainActor [weak self, weak webView] in
                        guard let self, let webView, self.boundWebView === webView else { return }
                        self.tab?.canGoForward = webView.canGoForward
                    }
                },
            ]
        }

        private func syncTabState(from webView: WKWebView) {
            guard let tab else { return }
            if let currentURL = webView.url?.absoluteString, !currentURL.isEmpty {
                tab.urlString = currentURL
            }
            let rawTitle = webView.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !rawTitle.isEmpty {
                tab.title = rawTitle
            } else if let host = webView.url?.host, !host.isEmpty {
                tab.title = host
            }
            tab.isLoading = webView.isLoading
            tab.estimatedProgress = webView.estimatedProgress
            tab.canGoBack = webView.canGoBack
            tab.canGoForward = webView.canGoForward
        }

        // MARK: - WKNavigationDelegate

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            preferences: WKWebpagePreferences,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
        ) {
            let desktop = tab?.desktopMode ?? profile?.desktopMode ?? false
            preferences.preferredContentMode = desktop ? .desktop : .recommended

            guard let url = navigationAction.request.url,
                  let scheme = url.scheme?.lowercased() else {
                decisionHandler(.allow, preferences)
                return
            }

            switch scheme {
            case "http", "https":
                let policy = sessionCoordinator?.activeProfile?.policy ?? profile?.policy ?? .defaultDirect
                let shouldStrip = policy.stripTrackingParams
                let shouldUpgrade = policy.httpsOnlyMode && !shouldSkipHttpsUpgrade(for: url)
                if (shouldStrip || shouldUpgrade),
                   navigationAction.targetFrame?.isMainFrame != false,
                   (navigationAction.request.httpMethod?.uppercased() ?? "GET") == "GET" {
                    let sanitized = UrlSanitizer.sanitize(
                        url,
                        upgradeHttps: shouldUpgrade,
                        stripTracking: shouldStrip
                    )
                    if sanitized.url != url {
                        if sanitized.upgradedHttps {
                            recordHttpsUpgrade(for: url)
                        }
                        tab?.urlString = sanitized.url.absoluteString
                        decisionHandler(.cancel, preferences)
                        var rewrittenRequest = navigationAction.request
                        rewrittenRequest.url = sanitized.url
                        webView.load(rewrittenRequest)
                        return
                    }
                }
                decisionHandler(.allow, preferences)
            case "about", "blob", "data":
                decisionHandler(.allow, preferences)
            default:
                decisionHandler(.cancel, preferences)
            }
        }

        private func shouldSkipHttpsUpgrade(for url: URL) -> Bool {
            let key = upgradeKey(for: url)
            guard let previous = recentHttpsUpgrades[key] else { return false }
            if Date().timeIntervalSince(previous) < 5.0 {
                return true
            }
            recentHttpsUpgrades.removeValue(forKey: key)
            return false
        }

        private func recordHttpsUpgrade(for url: URL) {
            let key = upgradeKey(for: url)
            recentHttpsUpgrades[key] = Date()
            if recentHttpsUpgrades.count > 32 {
                let cutoff = Date().addingTimeInterval(-10.0)
                recentHttpsUpgrades = recentHttpsUpgrades.filter { $0.value > cutoff }
            }
        }

        private func upgradeKey(for url: URL) -> String {
            let host = (url.host ?? "").lowercased()
            let path = url.path.isEmpty ? "/" : url.path
            return "\(host)\(path)"
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            syncTabState(from: webView)
            onScrollChromeCollapse?(false)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.scrollView.refreshControl?.endRefreshing()
            syncTabState(from: webView)
            if let tab, let sessionCoordinator {
                Task { @MainActor in
                    await sessionCoordinator.updateTabSnapshot(tab)
                }
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleNavigationError(error, webView: webView)
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            handleNavigationError(error, webView: webView)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.scrollView.refreshControl?.endRefreshing()
            sessionCoordinator?.showToast("Tiến trình trang web vừa khởi động lại.", isError: true)
            webView.reload()
        }

        private func handleNavigationError(_ error: Error, webView: WKWebView) {
            webView.scrollView.refreshControl?.endRefreshing()
            syncTabState(from: webView)
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled {
                return
            }
            if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 {
                return
            }
            sessionCoordinator?.showToast("Không tải được trang: \(error.localizedDescription)", isError: true)
        }

        // MARK: - WKUIDelegate

        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void
        ) {
            decisionHandler(.deny)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            let popupMode = sessionCoordinator?.activeProfile?.policy.popupMode ?? profile?.policy.popupMode ?? .block
            guard let url = navigationAction.request.url else {
                return nil
            }

            if popupMode == .allow {
                NyxiumHaptics.impact(.light)
                sessionCoordinator?.openNewTab(urlString: url.absoluteString)
                return nil
            }

            if navigationAction.navigationType == .linkActivated {
                webView.load(navigationAction.request)
            } else {
                sessionCoordinator?.showToast("Nyxium đã chặn cửa sổ bật lên (Popup)", isError: false)
            }
            return nil
        }

        func webView(
            _ webView: WKWebView,
            contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
            completionHandler: @escaping @MainActor @Sendable (UIContextMenuConfiguration?) -> Void
        ) {
            guard let linkURL = elementInfo.linkURL else {
                completionHandler(nil)
                return
            }

            let config = UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
                let openNewTab = UIAction(
                    title: "Mở trong tab mới",
                    image: UIImage(systemName: "plus.square.on.square")
                ) { [weak self] _ in
                    Task { @MainActor [weak self] in
                        NyxiumHaptics.impact(.light)
                        self?.sessionCoordinator?.openNewTab(urlString: linkURL.absoluteString)
                    }
                }

                let copyLink = UIAction(
                    title: "Sao chép liên kết",
                    image: UIImage(systemName: "doc.on.doc")
                ) { [weak self] _ in
                    Task { @MainActor [weak self] in
                        UIPasteboard.general.string = linkURL.absoluteString
                        NyxiumHaptics.impact(.light)
                        self?.sessionCoordinator?.showToast("Đã sao chép liên kết", isError: false)
                    }
                }

                let cleanLink = UrlSanitizer.sanitize(linkURL, upgradeHttps: false)
                if cleanLink.strippedCount > 0 {
                    let copyCleanLink = UIAction(
                        title: "Sao chép liên kết sạch",
                        image: UIImage(systemName: "sparkles")
                    ) { [weak self] _ in
                        Task { @MainActor [weak self] in
                            UIPasteboard.general.string = cleanLink.url.absoluteString
                            NyxiumHaptics.impact(.light)
                            self?.sessionCoordinator?.showToast("Đã sao chép liên kết sạch (-\(cleanLink.strippedCount) tham số)", isError: false)
                        }
                    }
                    return UIMenu(title: linkURL.host ?? linkURL.absoluteString, children: [openNewTab, copyCleanLink, copyLink])
                }

                return UIMenu(title: linkURL.host ?? linkURL.absoluteString, children: [openNewTab, copyLink])
            }
            completionHandler(config)
        }

        // MARK: - UIScrollViewDelegate

        func scrollViewDidScroll(_ scrollView: UIScrollView) {
            let y = scrollView.contentOffset.y
            let delta = y - lastScrollOffsetY
            if y <= 8 {
                onScrollChromeCollapse?(false)
            } else if delta > 24 {
                onScrollChromeCollapse?(true)
                lastScrollOffsetY = y
            } else if delta < -20 {
                onScrollChromeCollapse?(false)
                lastScrollOffsetY = y
            }
        }
    }
}
