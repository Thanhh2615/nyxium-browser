import Foundation
import WebKit

/// Provides a non-destructive WKUserScript guard for Proxied profiles that enforces
/// `iceTransportPolicy: "relay"` on RTCPeerConnection / webkitRTCPeerConnection without
/// deleting WebRTC APIs or breaking site compatibility.
public enum WebRtcGuardScript: Sendable {
    public static let scriptSource: String = #"""
    (() => {
      "use strict";
      if (window.__nyxiumWebRtcRelayGuardInstalled) {
        return;
      }
      try {
        Object.defineProperty(window, "__nyxiumWebRtcRelayGuardInstalled", {
          value: true,
          configurable: false,
          enumerable: false,
          writable: false
        });
      } catch (_) {
        window.__nyxiumWebRtcRelayGuardInstalled = true;
      }

      const enforceRelayConfig = (config) => {
        if (config == null || typeof config !== "object") {
          return { iceTransportPolicy: "relay" };
        }
        return Object.assign({}, config, { iceTransportPolicy: "relay" });
      };

      const wrappedFunctions = new WeakSet();
      const wrapSetConfiguration = (originalFn) => {
        if (typeof originalFn !== "function" || wrappedFunctions.has(originalFn)) {
          return originalFn;
        }
        const guardedFn = function setConfiguration(cfg) {
          return originalFn.call(this, enforceRelayConfig(cfg));
        };
        wrappedFunctions.add(guardedFn);
        return guardedFn;
      };

      const wrapPeerConnection = (globalName) => {
        const Original = window[globalName];
        if (typeof Original !== "function") {
          return;
        }

        if (Original.prototype && typeof Original.prototype.setConfiguration === "function") {
          const guardedProtoSetConfig = wrapSetConfiguration(Original.prototype.setConfiguration);
          try {
            Object.defineProperty(Original.prototype, "setConfiguration", {
              value: guardedProtoSetConfig,
              configurable: true,
              writable: true
            });
          } catch (_) {
            Original.prototype.setConfiguration = guardedProtoSetConfig;
          }
        }

        const GuardedPeerConnection = new Proxy(Original, {
          construct(target, args, newTarget) {
            const nextArgs = Array.isArray(args) ? args.slice() : [];
            nextArgs[0] = enforceRelayConfig(nextArgs[0]);
            const instance = Reflect.construct(target, nextArgs, newTarget);
            const originalSetConfiguration = instance && instance.setConfiguration;
            if (typeof originalSetConfiguration === "function" && !wrappedFunctions.has(originalSetConfiguration)) {
              try {
                Object.defineProperty(instance, "setConfiguration", {
                  value: wrapSetConfiguration(originalSetConfiguration),
                  configurable: true,
                  writable: true
                });
              } catch (_) {
                // Keep instance intact if non-configurable.
              }
            }
            return instance;
          }
        });

        try {
          Object.defineProperty(window, globalName, {
            value: GuardedPeerConnection,
            configurable: true,
            writable: true
          });
        } catch (_) {
          window[globalName] = GuardedPeerConnection;
        }
      };

      wrapPeerConnection("RTCPeerConnection");
      wrapPeerConnection("webkitRTCPeerConnection");
    })();
    """#

    @MainActor
    public static func relayOnlyUserScript() -> WKUserScript {
        WKUserScript(
            source: scriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
    }
}
