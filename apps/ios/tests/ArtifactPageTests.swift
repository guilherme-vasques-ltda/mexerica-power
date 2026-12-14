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
        let doc = ArtifactPage.document(page)
        let policy = doc.range(of: "Content-Security-Policy")!.lowerBound
        let theirs = doc.range(of: "evil.example")!.lowerBound
        check(doc.hasPrefix("<!doctype html><html><head>"), "our head opens the document")
        check(policy < theirs, "the policy comes before anything the page writes")
        check(doc.range(of: "RTCPeerConnection")!.lowerBound < theirs, "WebRTC is gone before the page runs")
        check(doc.contains(Visualize.csp), "the same policy as the inline visualization")
        check(doc.range(of: "createPolicy('default'")!.lowerBound < theirs, "the Trusted Types default policy comes first")
        check(doc.contains("return /^Location/.test(String(sink))?null:s"), "a javascript: URL is refused")
        check(ArtifactPage.noWebRTC.contains("RTCPeerConnection"), "the per-frame script takes WebRTC away")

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

        check(ArtifactPage.document("<p>x</p>").contains("width=device-width,initial-scale=1"), "a viewport when the page has none")
        check(!ArtifactPage.document("<meta name=\"viewport\" content=\"width=600\">").contains("initial-scale=1"), "the page's own viewport wins")

        check(ArtifactPage.linkToOpen("https://example.com/a", tapped: true)?.absoluteString == "https://example.com/a", "a tapped web link opens")
        check(ArtifactPage.linkToOpen("mailto:a@example.com", tapped: true) != nil, "a tapped mail link opens")
        check(ArtifactPage.linkToOpen("https://example.com/?d=secret", tapped: false) == nil, "no tap, no browser")
        check(ArtifactPage.linkToOpen("file:///etc/hosts", tapped: true) == nil, "only web and mail links")
        check(ArtifactPage.linkToOpen(nil, tapped: true) == nil, "nothing to open")
        print("ok")
    }
}
