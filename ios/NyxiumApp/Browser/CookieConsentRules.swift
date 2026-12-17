import Foundation

/// Generates WebKit Content Blocker JSON (`css-display-none`) to hide cookie/consent banners cleanly.
public enum CookieConsentRules: Sendable {
    public static let selectors: [String] = [
        "#onetrust-banner-sdk",
        "#onetrust-consent-sdk",
        ".onetrust-pc-dark-filter",
        "#CybotCookiebotDialog",
        "#CybotCookiebotDialogBodyUnderlay",
        ".cc-window",
        ".cc-banner",
        "#cookie-law-info-bar",
        ".cli-modal-backdrop",
        "#qc-cmp2-container",
        ".fc-consent-root",
        "#usercentrics-root",
        ".osano-cm-window",
        "#didomi-host",
        ".didomi-popup-container",
        "[id^=\"sp_message_container_\"]",
        ".evidon-banner",
        "#truste-consent-track",
        ".cookie-consent-banner",
        "#cookie-consent",
        ".cookie-notice",
        "#cookie-notice",
        ".cookie-banner",
        "#cookie-banner",
        "[data-testid=\"cookie-policy-dialog\"]",
        "[aria-describedby*=\"cookie\"]",
    ]

    public static func compileRuleListJSON(enabled: Bool) -> String {
        guard enabled else {
            return "[]"
        }

        let rules: [[String: Any]] = [
            [
                "trigger": [
                    "url-filter": ".*",
                ],
                "action": [
                    "type": "css-display-none",
                    "selector": selectors.joined(separator: ", "),
                ],
            ]
        ]

        guard let data = try? JSONSerialization.data(withJSONObject: rules, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return json
    }
}
