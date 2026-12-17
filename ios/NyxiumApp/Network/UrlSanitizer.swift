import Foundation

/// Strips known tracking query parameters and optionally upgrades HTTP navigations to HTTPS.
public enum UrlSanitizer: Sendable {
    public static let trackingQueryParams: Set<String> = [
        "fbclid",
        "gclid",
        "dclid",
        "gbraid",
        "wbraid",
        "msclkid",
        "mc_eid",
        "mc_cid",
        "igshid",
        "si",
        "yclid",
        "ttclid",
        "twclid",
        "s_kwcid",
        "_hsenc",
        "_hsmi",
        "_tok",
        "hubspot_tok",
        "vero_id",
        "oly_enc_id",
        "oly_anon_id",
    ]

    public static func isTrackingQueryParam(_ name: String) -> Bool {
        let lowered = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !lowered.isEmpty else { return false }
        if lowered.hasPrefix("utm_") {
            return true
        }
        return trackingQueryParams.contains(lowered)
    }

    public static func sanitize(
        _ url: URL,
        upgradeHttps: Bool,
        stripTracking: Bool = true
    ) -> (url: URL, strippedCount: Int, upgradedHttps: Bool) {
        guard let rawScheme = url.scheme?.lowercased(),
              rawScheme == "http" || rawScheme == "https" else {
            return (url, 0, false)
        }

        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return (url, 0, false)
        }

        var strippedCount = 0
        if stripTracking, let queryItems = components.queryItems, !queryItems.isEmpty {
            let filtered = queryItems.filter { item in
                if isTrackingQueryParam(item.name) {
                    strippedCount += 1
                    return false
                }
                return true
            }
            if strippedCount > 0 {
                components.queryItems = filtered.isEmpty ? nil : filtered
            }
        }

        var upgradedHttps = false
        if upgradeHttps && rawScheme == "http",
           let host = components.host,
           !host.isEmpty,
           !isLoopbackHost(host) {
            components.scheme = "https"
            if components.port == 80 {
                components.port = nil
            }
            upgradedHttps = true
        }

        guard strippedCount > 0 || upgradedHttps, let updatedURL = components.url else {
            return (url, 0, false)
        }
        return (updatedURL, strippedCount, upgradedHttps)
    }

    public static func sanitizeString(
        _ rawUrl: String,
        upgradeHttps: Bool = false
    ) -> (urlString: String, strippedCount: Int, upgradedHttps: Bool) {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parsed = URL(string: trimmed) else {
            return (rawUrl, 0, false)
        }
        let res = sanitize(parsed, upgradeHttps: upgradeHttps)
        return (res.url.absoluteString, res.strippedCount, res.upgradedHttps)
    }

    private static func isLoopbackHost(_ rawHost: String) -> Bool {
        let clean = UpstreamDialer.cleanHost(rawHost).lowercased()
        return clean == "localhost"
            || clean == "127.0.0.1"
            || clean == "::1"
            || clean == "0:0:0:0:0:0:0:1"
            || clean.hasSuffix(".localhost")
    }
}
