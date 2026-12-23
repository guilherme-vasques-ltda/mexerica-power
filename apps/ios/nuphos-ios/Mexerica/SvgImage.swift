import Foundation
#if canImport(UIKit) && canImport(WebKit)
import UIKit
import WebKit
#endif

/// Catalog logos are SVG, which `UIImage` cannot decode. An SVG is drawn on the device, from the bytes the
/// guarded fetch already returned: the page holds only an `<img>` with those bytes inline, so the file runs
/// no script and reaches no address, and every navigation after the first load is refused.
enum SvgImage {
    /// Whether `data` is an SVG document: its first bytes hold an `<svg` tag.
    static func isSvg(_ data: Data) -> Bool {
        guard let head = String(data: data.prefix(2048), encoding: .utf8)?.lowercased() else { return false }
        return head.contains("<svg")
    }

    /// The page that draws `data` into a `side`-point square.
    static func page(for data: Data, side: Int) -> String {
        let source = "data:image/svg+xml;base64," + data.base64EncodedString()
        return "<!doctype html><meta name=\"viewport\" content=\"width=\(side)\"><body style=\"margin:0;background:transparent\">"
            + "<img src=\"\(source)\" width=\"\(side)\" height=\"\(side)\" style=\"object-fit:contain;display:block\">"
    }
}

#if canImport(UIKit) && canImport(WebKit)
/// Proof only: what the renderer did, one line per step, in the file the test names.
@MainActor func provaTrace(_ line: String) {
    guard let path = ProcessInfo.processInfo.environment["PROVA_SVG_TRACE"] else { return }
    let data = Data("\(String(format: "%.3f", Date().timeIntervalSince1970)) \(line)\n".utf8)
    if let file = FileHandle(forWritingAtPath: path) { file.seekToEndOfFile(); file.write(data); try? file.close() }
    else { try? data.write(to: URL(fileURLWithPath: path)) }
}

extension SvgImage {
    struct Failure: Error {}

    /// `data` drawn as an image, one at a time.
    @MainActor static func render(_ data: Data, side: Int = 256) async throws -> UIImage {
        try await Renderer.shared.render(data, side: side)
    }

    @MainActor private final class Renderer: NSObject, WKNavigationDelegate {
        static let shared = Renderer()
        private var web: WKWebView?
        private var loaded: CheckedContinuation<Void, Error>?
        private var busy = false
        private var waiting: [CheckedContinuation<Void, Never>] = []

        func render(_ data: Data, side: Int) async throws -> UIImage {
            let id = String(UUID().uuidString.prefix(4)) + " bytes=\(data.count)"
            provaTrace("\(id) enter busy=\(busy) waiting=\(waiting.count)")
            if busy { await withCheckedContinuation { waiting.append($0) } }
            provaTrace("\(id) start busyBefore=\(busy) loadedPending=\(loaded != nil) cancelled=\(Task.isCancelled)")
            busy = true
            defer {
                provaTrace("\(id) leave waiting=\(waiting.count)")
                busy = false
                if !waiting.isEmpty { waiting.removeFirst().resume() }
            }
            let web = web ?? makeWeb(side: side)
            self.web = web
            try await withCheckedThrowingContinuation { continuation in
                loaded = continuation
                web.loadHTMLString(SvgImage.page(for: data, side: side), baseURL: nil)
            }
            provaTrace("\(id) loaded")
            let config = WKSnapshotConfiguration()
            config.rect = CGRect(x: 0, y: 0, width: side, height: side)
            config.afterScreenUpdates = true
            return try await web.takeSnapshot(configuration: config)
        }

        private func makeWeb(side: Int) -> WKWebView {
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.defaultWebpagePreferences.allowsContentJavaScript = false
            let web = WKWebView(frame: CGRect(x: 0, y: 0, width: side, height: side), configuration: config)
            web.isOpaque = false
            web.backgroundColor = .clear
            web.scrollView.backgroundColor = .clear
            web.isUserInteractionEnabled = false
            web.navigationDelegate = self
            return web
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            action.targetFrame?.isMainFrame == false || action.navigationType != .other ? .cancel : .allow
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { provaTrace("PROCESS TERMINATED") }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            provaTrace("didFinish pending=\(loaded != nil)")
            loaded?.resume()
            loaded = nil
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            provaTrace("didFail \((error as NSError).domain) \((error as NSError).code)")
            loaded?.resume(throwing: error)
            loaded = nil
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            provaTrace("didFailProvisional \((error as NSError).domain) \((error as NSError).code)")
            loaded?.resume(throwing: error)
            loaded = nil
        }
    }
}
#endif
