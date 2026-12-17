import Foundation
import WebKit

/// Weak proxy preventing retain cycles between `WKUserContentController` and `ElementZapperController`.
@MainActor
private final class WeakZapperMessageProxy: NSObject, WKScriptMessageHandler {
    private weak var target: ElementZapperController?

    init(target: ElementZapperController) {
        self.target = target
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Interactive DOM Element Zapper controller bridging JS element picking to persistent `ZapperRule` storage.
@MainActor
public final class ElementZapperController: NSObject, WKScriptMessageHandler {
    public static let messageHandlerName = "nyxiumZapper"

    public private(set) var isPickerActive: Bool = false
    public var onSelectorPicked: (@MainActor (_ host: String, _ selector: String) -> Void)?

    public override init() {
        super.init()
    }

    public func makeMessageProxy() -> any WKScriptMessageHandler {
        WeakZapperMessageProxy(target: self)
    }

    public func setPickerActive(_ active: Bool, on webView: WKWebView?) async {
        isPickerActive = active
        guard let webView else { return }
        _ = try? await webView.evaluateJavaScript(Self.pickerOverlayScript(active: active))
    }

    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.messageHandlerName,
              let body = message.body as? [String: Any],
              let rawSelector = body["selector"] as? String,
              let selector = Self.sanitizeSelector(rawSelector) else {
            return
        }

        let rawHost = (body["host"] as? String) ?? "*"
        let cleanedHost = UpstreamDialer.cleanHost(rawHost).lowercased()
        let hostPattern = cleanedHost.isEmpty ? "*" : String(cleanedHost.prefix(253))

        isPickerActive = false
        onSelectorPicked?(hostPattern, selector)
    }

    public static func sanitizeSelector(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              trimmed.count <= 1024,
              !trimmed.contains("{"),
              !trimmed.contains("}"),
              !trimmed.contains(";"),
              trimmed.unicodeScalars.allSatisfy({ $0.value >= 0x20 && $0.value != 0x7F }) else {
            return nil
        }
        return String(trimmed)
    }

    public static func applyRulesUserScript(rules: [ZapperRule]) -> WKUserScript? {
        let sanitizedPairs: [[String]] = rules.compactMap { rule in
            guard let cleanSelector = sanitizeSelector(rule.selector) else { return nil }
            let host = rule.hostPattern.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            return [host.isEmpty ? "*" : host, cleanSelector]
        }
        guard !sanitizedPairs.isEmpty,
              let jsonData = try? JSONSerialization.data(withJSONObject: sanitizedPairs, options: [.sortedKeys]),
              let jsonText = String(data: jsonData, encoding: .utf8) else {
            return nil
        }

        let source = """
        (() => {
          "use strict";
          const rules = \(jsonText);
          if (!Array.isArray(rules) || rules.length === 0) return;
          const host = (window.location && window.location.hostname ? window.location.hostname : "").toLowerCase();
          const matchedSelectors = [];
          for (let i = 0; i < rules.length; i++) {
            const pair = rules[i];
            if (!Array.isArray(pair) || pair.length < 2) continue;
            const pattern = String(pair[0] || "*").toLowerCase();
            const selector = String(pair[1] || "");
            if (!selector) continue;
            if (pattern === "*" || host === pattern || (host && host.endsWith("." + pattern))) {
              matchedSelectors.push(selector);
            }
          }
          if (matchedSelectors.length === 0) return;
          const styleId = "__nyxium_zapper_style";
          const cssText = matchedSelectors.map((sel) => sel + " { display: none !important; visibility: hidden !important; }").join("\\n");
          const injectStyle = () => {
            const parent = document.head || document.documentElement;
            if (!parent) return;
            let style = document.getElementById(styleId);
            if (!style) {
              style = document.createElement("style");
              style.id = styleId;
              parent.appendChild(style);
            }
            if (style.textContent !== cssText) {
              style.textContent = cssText;
            }
          };
          injectStyle();
        })();
        """
        return WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
    }

    public static func pickerOverlayScript(active: Bool) -> String {
        if !active {
            return """
            (() => {
              if (typeof window.__nyxiumTeardownZapper === "function") {
                window.__nyxiumTeardownZapper();
              }
            })();
            """
        }

        return """
        (() => {
          "use strict";
          if (typeof window.__nyxiumTeardownZapper === "function") {
            window.__nyxiumTeardownZapper();
          }

          const overlay = document.createElement("div");
          overlay.id = "__nyxium_zapper_overlay";
          overlay.style.cssText = "position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #5B85D6;background:rgba(91,133,214,0.16);border-radius:4px;display:none;box-sizing:border-box;";
          (document.body || document.documentElement).appendChild(overlay);

          const escapeIdent = (val) => {
            if (window.CSS && typeof window.CSS.escape === "function") {
              return window.CSS.escape(val);
            }
            return String(val).replace(/[^a-zA-Z0-9_-]/g, "\\\\$&");
          };

          const buildSelector = (el) => {
            if (!el || el.nodeType !== 1) return "";
            if (el.id) {
              const byId = "#" + escapeIdent(el.id);
              try {
                if (document.querySelectorAll(byId).length === 1) return byId;
              } catch (_) {}
            }
            const parts = [];
            let cur = el;
            while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement && parts.length < 4) {
              let part = cur.tagName.toLowerCase();
              const cls = typeof cur.className === "string"
                ? cur.className.trim().split(/\\s+/).filter((c) => c && !c.startsWith("__nyxium")).slice(0, 2)
                : [];
              if (cls.length > 0) {
                part += "." + cls.map(escapeIdent).join(".");
              }
              const parent = cur.parentElement;
              if (parent) {
                const siblings = Array.from(parent.children).filter((s) => s.tagName === cur.tagName);
                if (siblings.length > 1) {
                  part += ":nth-of-type(" + (siblings.indexOf(cur) + 1) + ")";
                }
              }
              parts.unshift(part);
              const joined = parts.join(" > ");
              try {
                if (document.querySelectorAll(joined).length === 1) return joined;
              } catch (_) {}
              cur = parent;
            }
            return parts.join(" > ");
          };

          const updateHighlight = (target) => {
            if (!target || target === overlay || target === document.documentElement || target === document.body) {
              overlay.style.display = "none";
              return;
            }
            const rect = target.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
              overlay.style.display = "none";
              return;
            }
            overlay.style.display = "block";
            overlay.style.left = rect.left + "px";
            overlay.style.top = rect.top + "px";
            overlay.style.width = rect.width + "px";
            overlay.style.height = rect.height + "px";
          };

          const onPointerMove = (e) => {
            updateHighlight(e.target);
          };

          const onSelect = (e) => {
            const target = e.target;
            if (!target || target === overlay || target === document.documentElement || target === document.body) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();

            const selector = buildSelector(target);
            teardown();
            if (!selector) return;

            target.style.setProperty("display", "none", "important");
            target.style.setProperty("visibility", "hidden", "important");
            const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(Self.messageHandlerName);
            if (handler && typeof handler.postMessage === "function") {
              handler.postMessage({
                host: window.location && window.location.hostname ? window.location.hostname : "*",
                selector: selector
              });
            }
          };

          const teardown = () => {
            document.removeEventListener("mousemove", onPointerMove, true);
            document.removeEventListener("touchstart", onPointerMove, true);
            document.removeEventListener("click", onSelect, true);
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            delete window.__nyxiumTeardownZapper;
          };

          window.__nyxiumTeardownZapper = teardown;
          document.addEventListener("mousemove", onPointerMove, true);
          document.addEventListener("touchstart", onPointerMove, true);
          document.addEventListener("click", onSelect, true);
        })();
        """
    }
}
