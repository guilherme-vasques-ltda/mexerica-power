import Foundation

/// An artifact's page under the same rules as the inline visualization and Desktop's artifact frame:
/// scripts, styles and fonts from a few CDNs, nothing else from the network, and no WebRTC, which no
/// policy covers. Our head always comes first, so nothing the page writes can precede the policy.
enum ArtifactPage {
    private static let noWebRTC = "(function(){['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel']"
        + ".forEach(function(k){try{delete window[k];window[k]=undefined}catch(e){}})})();"

    static func document(_ html: String) -> String {
        let viewport = html.range(of: #"<meta[^>]*name\s*=\s*["']?viewport"#, options: [.regularExpression, .caseInsensitive]) == nil
            ? "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" : ""
        return "<!doctype html><html><head>"
            + "<meta http-equiv=\"x-dns-prefetch-control\" content=\"off\">"
            + "<meta http-equiv=\"Content-Security-Policy\" content=\"\(Visualize.csp)\">"
            + "<meta charset=\"utf-8\">\(viewport)<script>\(noWebRTC)</script></head>"
            + html
    }

    /// The link to hand the browser: a web or mail link, and only right after a real tap on the page.
    static func linkToOpen(_ url: String?, tapped: Bool) -> URL? {
        tapped ? Visualize.acceptLink(url) : nil
    }
}
