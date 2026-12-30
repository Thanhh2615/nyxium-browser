import Foundation
import WebKit

/// Compiles and glob-matches per-profile custom `ProfileUserScript` records into `WKUserScript`s.
public enum UserScriptEngine: Sendable {
    public static func matches(url: URL, pattern: String) -> Bool {
        let trimmed = pattern.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }

        let scheme = (url.scheme ?? "").lowercased()
        guard scheme == "http" || scheme == "https" else {
            return false
        }

        if trimmed == "*" || trimmed == "<all_urls>" || trimmed == "*://*/*" {
            return true
        }

        guard let schemeRange = trimmed.range(of: "://") else {
            guard let host = url.host?.lowercased(), !host.isEmpty else { return false }
            return hostMatches(host: host, pattern: trimmed.lowercased())
        }

        let schemePattern = String(trimmed[..<schemeRange.lowerBound]).lowercased()
        if schemePattern != "*" && schemePattern != scheme {
            return false
        }

        let rest = String(trimmed[schemeRange.upperBound...])
        let hostPattern: String
        let pathPattern: String
        if let slashIdx = rest.firstIndex(of: "/") {
            hostPattern = String(rest[..<slashIdx]).lowercased()
            pathPattern = String(rest[slashIdx...])
        } else {
            hostPattern = rest.lowercased()
            pathPattern = "/*"
        }

        guard let host = url.host?.lowercased(), !host.isEmpty else { return false }
        guard hostMatches(host: host, pattern: hostPattern) else {
            return false
        }

        if pathPattern == "/*" || pathPattern == "*" || pathPattern.isEmpty {
            return true
        }

        let pathAndQuery = (url.path.isEmpty ? "/" : url.path) + (url.query.map { "?\($0)" } ?? "")
        return globMatches(value: pathAndQuery, pattern: pathPattern)
    }

    @MainActor
    public static func userScripts(
        for url: URL,
        scripts: [ProfileUserScript]
    ) -> [WKUserScript] {
        scripts.compactMap { script in
            guard script.enabled else { return nil }
            let cleanSource = script.source.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanSource.isEmpty, cleanSource.utf8.count <= ProfileUserScript.maxSourceBytes else {
                return nil
            }
            guard matches(url: url, pattern: script.matchPattern) else {
                return nil
            }
            return compileUserScript(script, includeRuntimeUrlGuard: false)
        }
    }

    @MainActor
    public static func allEnabledUserScripts(from scripts: [ProfileUserScript]) -> [WKUserScript] {
        scripts.compactMap { script in
            guard script.enabled else { return nil }
            let cleanSource = script.source.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanSource.isEmpty, cleanSource.utf8.count <= ProfileUserScript.maxSourceBytes else {
                return nil
            }
            let trimmedPattern = script.matchPattern.trimmingCharacters(in: .whitespacesAndNewlines)
            let isGlobal = trimmedPattern == "*" || trimmedPattern == "<all_urls>" || trimmedPattern == "*://*/*"
            return compileUserScript(script, includeRuntimeUrlGuard: !isGlobal)
        }
    }

    @MainActor
    private static func compileUserScript(
        _ script: ProfileUserScript,
        includeRuntimeUrlGuard: Bool
    ) -> WKUserScript {
        let injectionTime: WKUserScriptInjectionTime = (script.runAt == .documentStart)
            ? .atDocumentStart
            : .atDocumentEnd

        let wrappedSource: String
        if includeRuntimeUrlGuard,
           let patternData = try? JSONSerialization.data(withJSONObject: [script.matchPattern]),
           let patternArrayJson = String(data: patternData, encoding: .utf8) {
            wrappedSource = """
            (() => {
              "use strict";
              const pattern = \(patternArrayJson)[0];
              const matchUrl = (rawHref, pat) => {
                if (!pat || pat === "*" || pat === "<all_urls>" || pat === "*://*/*") return true;
                try {
                  const u = new URL(rawHref);
                  const schemeIdx = pat.indexOf("://");
                  const esc = (s) => s.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&").replace(/\\\\\\*/g, ".*");
                  if (schemeIdx === -1) {
                    const hp = pat.toLowerCase();
                    if (hp.startsWith("*.")) {
                      const root = hp.slice(2);
                      return u.hostname === root || u.hostname.endsWith("." + root);
                    }
                    return new RegExp("^" + esc(hp) + "$", "i").test(u.hostname);
                  }
                  const sp = pat.slice(0, schemeIdx).toLowerCase();
                  if (sp !== "*" && (sp + ":") !== u.protocol.toLowerCase()) return false;
                  const rest = pat.slice(schemeIdx + 3);
                  const slashIdx = rest.indexOf("/");
                  const hp = (slashIdx === -1 ? rest : rest.slice(0, slashIdx)).toLowerCase();
                  const pp = slashIdx === -1 ? "/*" : rest.slice(slashIdx);
                  let hostOk = false;
                  if (hp === "*") hostOk = true;
                  else if (hp.startsWith("*.")) {
                    const root = hp.slice(2);
                    hostOk = (u.hostname === root || u.hostname.endsWith("." + root));
                  } else {
                    hostOk = new RegExp("^" + esc(hp) + "$", "i").test(u.hostname);
                  }
                  if (!hostOk) return false;
                  if (pp === "/*" || pp === "*") return true;
                  const pathQ = (u.pathname || "/") + (u.search || "");
                  return new RegExp("^" + esc(pp) + "$").test(pathQ);
                } catch (_) {
                  return false;
                }
              };
              if (!matchUrl(window.location.href, pattern)) return;
              try {
                \(script.source)
              } catch (err) {
                console.error("[NyxiumUserScript]", err);
              }
            })();
            """
        } else {
            wrappedSource = """
            (() => {
              "use strict";
              try {
                \(script.source)
              } catch (err) {
                console.error("[NyxiumUserScript]", err);
              }
            })();
            """
        }

        return WKUserScript(
            source: wrappedSource,
            injectionTime: injectionTime,
            forMainFrameOnly: true
        )
    }

    private static func hostMatches(host: String, pattern: String) -> Bool {
        if pattern == "*" {
            return true
        }
        if pattern.hasPrefix("*.") {
            let root = String(pattern.dropFirst(2))
            guard !root.isEmpty else { return false }
            return host == root || host.hasSuffix("." + root)
        }
        return globMatches(value: host, pattern: pattern)
    }

    private static func globMatches(value: String, pattern: String) -> Bool {
        let escaped = NSRegularExpression.escapedPattern(for: pattern)
        let regexPattern = "^" + escaped.replacingOccurrences(of: "\\*", with: ".*") + "$"
        guard let regex = try? NSRegularExpression(pattern: regexPattern, options: []) else {
            return false
        }
        let range = NSRange(value.startIndex..<value.endIndex, in: value)
        return regex.firstMatch(in: value, range: range) != nil
    }
}
