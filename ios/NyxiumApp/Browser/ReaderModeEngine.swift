import Foundation
import WebKit

/// Extracted clean article payload presented by Nyxium Reader Mode.
public struct ReaderArticle: Identifiable, Sendable, Equatable {
    public let id: UUID
    public let title: String
    public let byline: String?
    public let siteName: String?
    public let url: String
    public let paragraphs: [String]
    public let wordCount: Int
    public let estimatedReadMinutes: Int

    public var textContent: String {
        paragraphs.joined(separator: "\n\n")
    }

    public init(
        id: UUID = UUID(),
        title: String,
        byline: String? = nil,
        siteName: String? = nil,
        url: String,
        paragraphs: [String]
    ) {
        self.id = id
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        self.title = cleanTitle.isEmpty ? "Bài viết" : cleanTitle
        let cleanByline = byline?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.byline = (cleanByline?.isEmpty == false) ? cleanByline : nil
        let cleanSite = siteName?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.siteName = (cleanSite?.isEmpty == false) ? cleanSite : nil
        self.url = url
        self.paragraphs = paragraphs.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        let words = self.paragraphs.reduce(0) { acc, item in
            acc + item.split(whereSeparator: \.isWhitespace).count
        }
        self.wordCount = words
        self.estimatedReadMinutes = max(1, (words + 199) / 200)
    }
}

/// Self-contained DOM article extractor for distraction-free Reader Mode in WKWebView.
public enum ReaderModeEngine: Sendable {
    public static let extractArticleScript: String = #"""
    (() => {
      "use strict";
      const normalize = (s) => (s || "").replace(/\s+/g, " ").trim();
      const unwantedSelector = "nav, header, footer, aside, script, style, noscript, iframe, form, [role='navigation'], [role='banner'], [role='complementary'], .ad, .ads, .advertisement";

      const scoreElement = (el) => {
        if (!el || !el.querySelectorAll) return -1;
        const text = normalize(el.innerText);
        if (text.length < 180) return -1;
        const pCount = el.querySelectorAll("p").length;
        const linkTextLen = Array.from(el.querySelectorAll("a")).reduce((sum, a) => sum + normalize(a.innerText).length, 0);
        const linkDensity = text.length > 0 ? (linkTextLen / text.length) : 1;
        if (linkDensity > 0.65) return -1;
        let score = text.length * (1 - linkDensity) + (pCount * 80);
        const tag = el.tagName ? el.tagName.toLowerCase() : "";
        if (tag === "article") score += 600;
        else if (tag === "main" || el.getAttribute("role") === "main") score += 350;
        return score;
      };

      const candidates = [];
      const primary = document.querySelectorAll("article, main, [role='main'], section, div");
      const maxInspect = Math.min(primary.length, 250);
      for (let i = 0; i < maxInspect; i++) {
        const el = primary[i];
        const s = scoreElement(el);
        if (s > 0) candidates.push({ el, s });
      }
      candidates.sort((a, b) => b.s - a.s);
      const bestRoot = candidates.length > 0 ? candidates[0].el : (document.body || document.documentElement);
      if (!bestRoot) {
        return JSON.stringify({ ok: false, reason: "empty_document" });
      }

      const clone = bestRoot.cloneNode(true);
      clone.querySelectorAll(unwantedSelector).forEach((node) => node.remove());

      const paragraphs = [];
      const seen = new Set();
      const blocks = clone.querySelectorAll("p, h2, h3, h4, blockquote, pre, li");
      for (let i = 0; i < blocks.length; i++) {
        const line = normalize(blocks[i].innerText);
        if (line.length < 20 && !/^h[2-4]$/i.test(blocks[i].tagName)) continue;
        if (!line || seen.has(line)) continue;
        seen.add(line);
        paragraphs.push(line);
      }

      if (paragraphs.length === 0) {
        const fallbackText = normalize(clone.innerText);
        if (fallbackText.length >= 60) {
          fallbackText.split(/(?<=[.!?])\s+(?=[A-ZÀ-ỹ0-9])/).forEach((chunk) => {
            const c = normalize(chunk);
            if (c.length > 0) paragraphs.push(c);
          });
        }
      }

      if (paragraphs.length === 0) {
        return JSON.stringify({ ok: false, reason: "no_article_content" });
      }

      const h1 = bestRoot.querySelector("h1") || document.querySelector("h1");
      const ogTitle = document.querySelector("meta[property='og:title']");
      const title = normalize((h1 && h1.innerText) || (ogTitle && ogTitle.content) || document.title);
      const authorMeta = document.querySelector("meta[name='author']") || document.querySelector("[rel='author']") || document.querySelector(".byline");
      const byline = normalize(authorMeta ? (authorMeta.content || authorMeta.innerText) : "");
      const siteMeta = document.querySelector("meta[property='og:site_name']");
      const siteName = normalize((siteMeta && siteMeta.content) || (window.location && window.location.hostname) || "");

      return JSON.stringify({
        ok: true,
        title: title,
        byline: byline || null,
        siteName: siteName || null,
        url: window.location ? window.location.href : "",
        paragraphs: paragraphs
      });
    })();
    """#

    public static func parseExtractionResult(_ raw: Any?) -> ReaderArticle? {
        let dict: [String: Any]?
        if let direct = raw as? [String: Any] {
            dict = direct
        } else if let jsonStr = raw as? String,
                  let data = jsonStr.data(using: .utf8),
                  let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            dict = parsed
        } else {
            dict = nil
        }

        guard let payload = dict,
              (payload["ok"] as? Bool) == true,
              let paragraphs = payload["paragraphs"] as? [String] else {
            return nil
        }

        let article = ReaderArticle(
            title: (payload["title"] as? String) ?? "",
            byline: payload["byline"] as? String,
            siteName: payload["siteName"] as? String,
            url: (payload["url"] as? String) ?? "",
            paragraphs: paragraphs
        )
        return article.paragraphs.isEmpty ? nil : article
    }

    @MainActor
    public static func extract(from webView: WKWebView) async -> ReaderArticle? {
        let result = try? await webView.evaluateJavaScript(extractArticleScript)
        return parseExtractionResult(result)
    }
}
