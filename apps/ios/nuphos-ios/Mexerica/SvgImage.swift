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
/// Proof only.
@MainActor func provaTrace(_ line: String) {
    guard let path = ProcessInfo.processInfo.environment["PROVA_SVG_TRACE"] else { return }
    let data = Data("\(String(format: "%.3f", Date().timeIntervalSince1970)) \(line)\n".utf8)
    if let file = FileHandle(forWritingAtPath: path) { file.seekToEndOfFile(); file.write(data); try? file.close() }
    else { try? data.write(to: URL(fileURLWithPath: path)) }
}

extension SvgImage {
    struct Failure: Error {}

    /// How long WebKit has in one try. A new page also starts WebKit, which a slow device takes many seconds to do,
    /// and giving up on it early only starts it again. Once it runs, it answers in milliseconds.
    struct Limit {
        var start: Duration = .seconds(20)
        var answer: Duration = .seconds(5)
    }

    static let limits = [Limit(), Limit(), Limit()]

    /// `data` drawn as an image, one at a time.
    @MainActor static func render(_ data: Data, side: Int = 256, limits: [Limit] = limits) async throws -> UIImage {
        try await Renderer.shared.render(data, side: side, limits: limits)
    }

    private struct Stalled: Error {}

    /// Resumes its wait once, with whichever answer comes first.
    @MainActor private final class Answer<T> {
        private var waiting: CheckedContinuation<T, Error>?

        init(_ waiting: CheckedContinuation<T, Error>) { self.waiting = waiting }

        func give(_ result: Result<T, Error>) {
            waiting?.resume(with: result)
            waiting = nil
        }
    }

    @MainActor private final class Renderer: NSObject, WKNavigationDelegate {
        static let shared = Renderer()
        private var web: WKWebView?
        private var loaded: Answer<Void>?
        private var busy = false
        private var waiting: [CheckedContinuation<Void, Never>] = []

        /// WebKit now and then never answers. The logo it left waiting gives its turn to the others, which go on
        /// with a new page, and tries again after them.
        func render(_ data: Data, side: Int, limits: [Limit]) async throws -> UIImage {
            let id = String(UUID().uuidString.prefix(4))
            provaTrace("\(id) asked")
            for limit in limits {
                await takeTurn()
                defer { passTurn() }
                do {
                    provaTrace("\(id) try \(limit)")
                    let image = try await draw(data, side: side, limit: limit)
                    provaTrace("\(id) drawn")
                    return image
                } catch is Stalled {
                    provaTrace("\(id) STALLED \(limit)")
                    web?.navigationDelegate = nil
                    web = nil
                }
            }
            throw Failure()
        }

        private func takeTurn() async {
            if busy { await withCheckedContinuation { waiting.append($0) } } else { busy = true }
        }

        /// The turn goes straight to the next in line, so nobody else takes the page in between.
        private func passTurn() {
            if waiting.isEmpty { busy = false } else { waiting.removeFirst().resume() }
        }

        private func draw(_ data: Data, side: Int, limit: Limit) async throws -> UIImage {
            let running = web != nil
            let web = web ?? makeWeb(side: side)
            self.web = web
            try await answer(within: running ? limit.answer : limit.start) { (loaded: Answer<Void>) in
                self.loaded = loaded
                web.loadHTMLString(SvgImage.page(for: data, side: side), baseURL: nil)
            }
            provaTrace("loaded")
            let config = WKSnapshotConfiguration()
            config.rect = CGRect(x: 0, y: 0, width: side, height: side)
            config.afterScreenUpdates = true
            return try await answer(within: limit.answer) { (drawn: Answer<UIImage>) in
                web.takeSnapshot(with: config) { image, error in
                    if let image { drawn.give(.success(image)) } else { drawn.give(.failure(error ?? Failure())) }
                }
            }
        }

        private func answer<T>(within limit: Duration, _ ask: (Answer<T>) -> Void) async throws -> T {
            try await withCheckedThrowingContinuation { continuation in
                let answer = Answer(continuation)
                ask(answer)
                Task {
                    try? await Task.sleep(for: limit)
                    answer.give(.failure(Stalled()))
                }
            }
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

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loaded?.give(.success(()))
            loaded = nil
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            loaded?.give(.failure(error))
            loaded = nil
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            loaded?.give(.failure(error))
            loaded = nil
        }
    }
}
#endif
