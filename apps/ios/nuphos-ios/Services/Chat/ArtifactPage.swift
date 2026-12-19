// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// An artifact's page under the same rules as the inline visualization and Desktop's artifact frame:
/// scripts, styles and fonts from a few CDNs, nothing else from the network, and no WebRTC, which no
/// policy covers. Our head always comes first, so nothing the page writes can precede the policy.
enum ArtifactPage {
    /// Runs first in the page and, as a user script, in every frame the page creates.
    static let noWebRTC = Visualize.noWebRTC

    /// A link the page clicks by script would still make WebKit connect to its host before the
    /// navigation is refused; only a click the person made follows a link.
    private static let trustedLinksOnly = "document.addEventListener('click',function(e){var t=e.target;"
        + "if(!e.isTrusted&&t&&t.closest&&t.closest('a[href],area[href]'))e.preventDefault()},true);"

    static let csp = Visualize.csp

    static let sandbox = "allow-scripts allow-top-navigation-by-user-activation"

    /// The artifact's own document: our head first, then the page. It runs inside `document`'s sandboxed frame.
    static func page(_ html: String) -> String {
        let viewport = html.range(of: #"<meta[^>]*name\s*=\s*["']?viewport"#, options: [.regularExpression, .caseInsensitive]) == nil
            ? "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" : ""
        return "<!doctype html><html><head>"
            + "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"\(csp)\">"
            + "<meta charset=\"utf-8\">\(viewport)<base target=\"_top\">"
            + "<script>\(Visualize.trustedTypesDefault)\(noWebRTC)\(Visualize.sandboxFrameGuard)\(trustedLinksOnly)</script></head>"
            + Visualize.stripResourceHints(html)
    }

    /// What the web view loads: a shell with no script whose only content is `page` in a sandboxed frame,
    /// as on Desktop. The page gets an opaque origin, so a blank or `javascript:` frame it creates is
    /// another origin it cannot reach into before the user script runs there. A tapped link leaves
    /// through the top window, which the navigation delegate hands to the browser.
    static func document(_ html: String) -> String {
        let escaped = page(html).replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;")
        return "<!doctype html><html><head>"
            + "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"\(csp)\">"
            + "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
            + "<style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style></head>"
            + "<body><iframe sandbox=\"\(sandbox)\" srcdoc=\"\(escaped)\"></iframe></body></html>"
    }

    /// Navigations the page's web view lets through: its own load, in-page anchors, and the documents of
    /// its frames (each runs under the user script); everything else is refused.
    static func allows(url: URL, mainFrame: Bool, other: Bool) -> Bool {
        if url.scheme == "about", mainFrame { return other || url.fragment != nil }
        return !mainFrame && (url.absoluteString == "about:srcdoc" || url.absoluteString == "about:blank")
    }

    /// The link to hand the browser: a web or mail link, and only right after a real tap on the page.
    static func linkToOpen(_ url: String?, tapped: Bool) -> URL? {
        tapped ? Visualize.acceptLink(url) : nil
    }
}
