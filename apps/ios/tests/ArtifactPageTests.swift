// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func directives(_ doc: String) -> [String: [String]] {
    guard let start = doc.range(of: "Content-Security-Policy\" content=\""),
          let end = doc.range(of: "\"", range: start.upperBound..<doc.endIndex) else { return [:] }
    var out: [String: [String]] = [:]
    for part in doc[start.upperBound..<end.lowerBound].components(separatedBy: "; ") {
        let words = part.split(separator: " ").map(String.init)
        if let name = words.first { out[name] = Array(words.dropFirst()) }
    }
    return out
}

@main
struct ArtifactPageTests {
    static func main() {
        let page = "<!doctype html><html><head><script src=\"https://evil.example/x.js\"></script></head><body>x</body></html>"
        let doc = ArtifactPage.page(page)
        let policy = doc.range(of: "Content-Security-Policy")!.lowerBound
        let theirs = doc.range(of: "evil.example")!.lowerBound
        check(doc.hasPrefix("<!doctype html><html><head>"), "our head opens the document")
        check(policy < theirs, "the policy comes before anything the page writes")
        check(doc.range(of: "RTCPeerConnection")!.lowerBound < theirs, "WebRTC is gone before the page runs")
        check(doc.contains(Visualize.csp), "the same policy as the inline visualization")
        check(doc.range(of: "createPolicy('default'")!.lowerBound < theirs, "the Trusted Types default policy comes first")
        check(doc.contains("return /^Location/.test(String(sink))?null:s"), "a javascript: URL is refused")
        check(ArtifactPage.noWebRTC.contains("RTCPeerConnection") && ArtifactPage.noWebRTC.contains("configurable:false"), "the per-frame script takes WebRTC away for good")
        check(doc.contains("if(!e.isTrusted&&t&&t.closest&&t.closest('a[href],area[href]'))e.preventDefault()"), "a link clicked by script is not followed")
        let visualization = Visualize.document("<p>v</p>", dark: false)
        check(visualization.contains("require-trusted-types-for 'script'"), "a visualization requires Trusted Types too")
        check(visualization.range(of: "createPolicy('default'")!.lowerBound < visualization.range(of: "<p>v</p>")!.lowerBound, "its default policy comes first")
        let template = #"<template SHADOWROOTMODE="open"><p>Template sample</p></template>"#
        for preview in [ArtifactPage.page(template), Visualize.document(template, dark: false)] {
            let content = preview.range(of: "<template")!.lowerBound
            check(preview.range(of: "MutationObserver")!.lowerBound < content, "the frame guard comes before the template")
            check(preview[content...].hasPrefix(#"<template data-removed-shadowrootmode="open">"#), "the template stays inert")
        }

        let d = directives(doc)
        let cdns = ["https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com"]
        for name in ["script-src", "style-src", "font-src"] {
            check(d[name]?.filter { $0.hasPrefix("http") } == cdns, "\(name): libraries only from the listed CDNs")
        }
        check(d["default-src"] == ["'none'"], "nothing by default")
        check(d["connect-src"] == ["'none'"], "no fetch, XHR or socket")
        check(d["img-src"] == ["data:", "blob:"], "no remote images")
        check(d["media-src"] == ["data:", "blob:"], "no remote media")
        check(d["frame-src"] == ["'none'"], "no frames")
        check(d["form-action"] == ["'none'"], "no form posts")
        check(d["require-trusted-types-for"] == ["'script'"], "Trusted Types are required")

        check(ArtifactPage.page("<p>x</p>").contains("width=device-width,initial-scale=1"), "a viewport when the page has none")
        check(!ArtifactPage.page("<meta name=\"viewport\" content=\"width=600\">").contains("initial-scale=1"), "the page's own viewport wins")

        let stylesheet = #"<link title=" rel=preload" data-rel=preload rel=stylesheet href="/preload.css">"#
        let hints = #"<LINK rel='DNS-PREFETCH' href='//example.test'>"# + stylesheet
            + #"<link rel="stylesheet modulepreload" href="/script.js"><p>Visible</p>"#
        for preview in [ArtifactPage.page(hints), Visualize.document(hints, dark: false)] {
            check(preview.contains(stylesheet), "a stylesheet with misleading attribute values stays")
            check(!preview.contains("example.test") && !preview.contains("modulepreload"), "static resource hints do not reach the parser")
            check(preview.hasSuffix("<p>Visible</p>"), "the visible markup stays")
        }

        check(ArtifactPage.linkToOpen("https://example.com/a", tapped: true)?.absoluteString == "https://example.com/a", "a tapped web link opens")
        check(ArtifactPage.linkToOpen("mailto:a@example.com", tapped: true) != nil, "a tapped mail link opens")
        check(ArtifactPage.linkToOpen("https://example.com/?d=secret", tapped: false) == nil, "no tap, no browser")
        check(ArtifactPage.linkToOpen("file:///etc/hosts", tapped: true) == nil, "only web and mail links")
        check(ArtifactPage.linkToOpen(nil, tapped: true) == nil, "nothing to open")
        let shell = ArtifactPage.document("<p title=\"a&b\">x</p>")
        check(shell.contains("<iframe sandbox=\"allow-scripts allow-top-navigation-by-user-activation\" srcdoc=\""), "the page runs in a sandboxed frame")
        check(shell.contains(ArtifactPage.page("<p title=\"a&b\">x</p>").replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;")), "the page is escaped into srcdoc")
        check(!shell.components(separatedBy: "<iframe").first!.contains("<script"), "the shell runs no script")
        check(!ArtifactPage.sandbox.contains("allow-same-origin") && !ArtifactPage.sandbox.contains("allow-popups"), "no same origin, no popups")
        check(ArtifactPage.page("<p>x</p>").contains("<base target=\"_top\">"), "links leave through the top window")
        let about = URL(string: "about:blank")!, srcdoc = URL(string: "about:srcdoc")!, web = URL(string: "https://example.com/")!
        check(ArtifactPage.allows(url: about, mainFrame: true, other: true), "the shell loads")
        check(ArtifactPage.allows(url: srcdoc, mainFrame: false, other: true), "the sandboxed page loads")
        check(!ArtifactPage.allows(url: web, mainFrame: true, other: false), "the top window never leaves")
        check(!ArtifactPage.allows(url: web, mainFrame: false, other: true), "a frame never loads the web")
        check(!ArtifactPage.allows(url: URL(string: "data:text/html,x")!, mainFrame: false, other: true), "a frame never loads data:")
        print("ok")
    }
}
