import Foundation

/// The document an email's HTML is shown as, with Desktop's rules (`message-frame.ts`). It comes from anyone, so
/// it never runs code, never shares the app's sign-in and reaches no address until the person asks for images.
enum MailFrame {
    static func csp(images: Bool) -> String {
        ["default-src 'none'", images ? "img-src data: https:" : "img-src data:", "style-src 'unsafe-inline'", "base-uri 'none'", "form-action 'none'"]
            .joined(separator: "; ")
    }

    /// Email is written for a white page, so it keeps one in both themes.
    private static let style = "html{color-scheme:light;background:#fff;-webkit-text-size-adjust:100%}"
        + "body{margin:16px;font:16px/1.5 -apple-system,sans-serif;color:#242424;overflow-wrap:anywhere}"
        + "img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}"

    static func document(_ html: String, images: Bool) -> String {
        "<!doctype html><html><head>"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"\(csp(images: images))\">"
            + "<meta name=\"referrer\" content=\"no-referrer\">"
            + "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
            + "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            + "<style>\(style)</style></head><body>" + Visualize.stripResourceHints(html) + "</body></html>"
    }

    /// Past this size, mostly images inside the message, only the text is shown.
    static let maxBytes = 8_000_000

    static func fits(_ html: String) -> Bool { html.utf8.count <= maxBytes }

    /// The same rule a second time, below the page: WebKit itself drops every request but the images asked for.
    static func blockList(images: Bool) -> String {
        let all = #"{"trigger":{"url-filter":".*"},"action":{"type":"block"}}"#
        let https = #"{"trigger":{"url-filter":"^https:","resource-type":["image"]},"action":{"type":"ignore-previous-rules"}}"#
        let marker = #"{"trigger":{"url-filter":"^https://([^/]*\\.)?nuphos\\.ai[.:/]"},"action":{"type":"block"}}"#
        // WebKit refuses a whole list for one "|".
        let own = ["about", "data"].map { #"{"trigger":{"url-filter":"^\#($0):"},"action":{"type":"ignore-previous-rules"}}"# }
        return "[" + ([all] + own + (images ? [https, marker] : [])).joined(separator: ",") + "]"
    }

    /// A link opens outside the app, and only from the person's own tap.
    static func link(_ url: String?, tapped: Bool) -> URL? { tapped ? Visualize.acceptLink(url) : nil }
}

#if canImport(UIKit) && canImport(WebKit)
import SwiftUI
import WebKit

/// An email's HTML, drawn and never run. Nothing is loaded before the block list is in force.
struct MailMessageFrame: UIViewRepresentable {
    let html: String
    let images: Bool
    let open: (URL) -> Void
    let failed: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    static func configuration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.dataDetectorTypes = []
        return configuration
    }

    func makeUIView(context: Context) -> WKWebView {
        let view = WKWebView(frame: .zero, configuration: Self.configuration())
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.allowsBackForwardNavigationGestures = false
        view.backgroundColor = .white
        view.scrollView.backgroundColor = .white
        view.accessibilityIdentifier = "mail-frame"
        context.coordinator.load(html, images: images, in: view)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) { context.coordinator.parent = self }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.parent = nil
        view.stopLoading()
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate {
        var parent: MailMessageFrame?
        private var loaded = false

        init(_ parent: MailMessageFrame) { self.parent = parent }

        func load(_ html: String, images: Bool, in view: WKWebView) {
            Task { [weak self, weak view] in
                let list = try? await WKContentRuleListStore.default().compileContentRuleList(
                    forIdentifier: images ? "mexerica-mail-images" : "mexerica-mail", encodedContentRuleList: MailFrame.blockList(images: images))
                guard let self, let view, parent != nil else { return }
                guard let list else { parent?.failed(); return }
                view.configuration.userContentController.add(list)
                view.loadHTMLString(MailFrame.document(html, images: images), baseURL: nil)
            }
        }

        // Nothing replaces the message: a tapped link opens outside, anything else goes nowhere.
        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            if action.navigationType == .linkActivated {
                if let url = MailFrame.link(action.request.url?.absoluteString, tapped: true) { parent?.open(url) }
                return .cancel
            }
            guard !loaded, action.targetFrame?.isMainFrame == true, action.request.url?.absoluteString == "about:blank" else { return .cancel }
            loaded = true
            return .allow
        }

        func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { parent?.failed() }
        func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { parent?.failed() }
        func webViewWebContentProcessDidTerminate(_ view: WKWebView) { parent?.failed() }
    }
}
#endif
