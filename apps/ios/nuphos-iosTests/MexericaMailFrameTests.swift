import Network
import SwiftUI
import Testing
import WebKit
@testable import nuphos_ios

/// An email's page, on the device's own web view: it draws, runs nothing and asks no address for anything (MEP-1722).
@MainActor
struct MexericaMailFrameTests {
    /// Counts the connections made to a port of this device.
    private final class Probe: @unchecked Sendable {
        private let listener: NWListener
        private let lock = NSLock()
        private var count = 0
        var hits: Int { lock.withLock { count } }
        var port: UInt16 { listener.port?.rawValue ?? 0 }

        init() async throws {
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
            listener = try NWListener(using: parameters)
            listener.newConnectionHandler = { [weak self] connection in
                self?.lock.withLock { self?.count += 1 }
                connection.cancel()
            }
            listener.start(queue: .global())
            for _ in 0..<50 where port == 0 { try await Task.sleep(for: .milliseconds(100)) }
        }

        func stop() { listener.cancel() }
    }

    private func webView(in view: UIView) -> WKWebView? {
        (view as? WKWebView) ?? view.subviews.lazy.compactMap { webView(in: $0) }.first
    }

    private func wait(_ seconds: Double, until done: () async -> Bool) async throws -> Bool {
        for _ in 0..<Int(seconds * 10) {
            if await done() { return true }
            try await Task.sleep(for: .milliseconds(100))
        }
        return false
    }

    @Test func drawsWithoutRunningOrAskingAnything() async throws {
        let probe = try await Probe()
        defer { probe.stop() }
        let address = "http://127.0.0.1:\(probe.port)"
        let html = "<p id=\"hello\">Hello</p><img src=\"\(address)/a.png\"><link rel=\"stylesheet\" href=\"\(address)/b.css\">"
            + "<iframe src=\"\(address)/c\"></iframe><script>document.title = 'ran'</script>"

        let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        let plain = WKWebView(frame: window.bounds)
        window.addSubview(plain)
        window.isHidden = false
        plain.loadHTMLString(html, baseURL: nil)
        // The first page starts the web processes, slow on a busy CI Mac.
        #expect(try await wait(60) { probe.hits > 0 }, "an unprotected page reaches the address, so the count below means something")
        plain.stopLoading()
        plain.removeFromSuperview()
        try await Task.sleep(for: .seconds(1))

        for images in [false, true] {
            let before = probe.hits
            var failed = false
            window.rootViewController = UIHostingController(rootView: MailMessageFrame(html: html, images: images, open: { _ in }, failed: { failed = true }))
            var page: WKWebView?
            var seen = ""
            let drawn = try await wait(15) {
                page = webView(in: window)
                do { seen = "\(try await page?.callAsyncJavaScript("return document.body.innerText", contentWorld: .defaultClient) ?? "nothing")" } catch { seen = "\(error)" }
                return seen.contains("Hello")
            }
            #expect(drawn && !failed, "the message is drawn: \(seen)")
            try await Task.sleep(for: .seconds(2))
            #expect(probe.hits == before, "nothing is asked for")
            #expect(page?.title != "ran", "no script runs")
            window.rootViewController = nil
        }
    }

    @Test func bothBlockListsCompile() async throws {
        for images in [false, true] {
            let list = try await WKContentRuleListStore.default().compileContentRuleList(
                forIdentifier: "mexerica-mail-test", encodedContentRuleList: MailFrame.blockList(images: images))
            #expect(list != nil)
        }
    }

    @Test func theAreaIsHiddenUntilTheServerOffersIt() {
        #expect(!MexericaHome().showsMail)
    }
}
