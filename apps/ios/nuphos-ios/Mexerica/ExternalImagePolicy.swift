import Foundation

/// Which Markdown and HTML images the app may fetch on its own. Opening a chat must not contact a site
/// the person did not choose, so only the app's own server and signed attachment links load by themselves.
/// Any other https image waits behind a card the person taps; other schemes (http, file, data) never load.
enum ExternalImagePolicy {
    private static let r2Suffix = ".r2.cloudflarestorage.com"
    private static let signature = "X-Amz-Signature"

    /// Whether `url` loads without a tap: our own server, or a signed attachment link on R2.
    static func autoLoads(_ url: URL, serverOrigins: [URL]) -> Bool {
        guard let host = httpsHost(url) else { return false }
        if OriginHostGuard.blocks(url) || OriginHostGuard.blocksMarker(url) { return false }
        return serverOrigins.contains { sameOrigin(url, host: host, matching: $0) } || isSignedAttachment(url, host: host)
    }

    /// Whether a load of `original` may follow a redirect to `destination`: to our own server or a signed attachment
    /// link, or within the site the person chose. A redirect anywhere else would reach a site they were never shown.
    static func followsRedirect(from original: URL, to destination: URL, serverOrigins: [URL]) -> Bool {
        if autoLoads(destination, serverOrigins: serverOrigins) { return true }
        guard let host = httpsHost(destination), !OriginHostGuard.blocks(destination), !OriginHostGuard.blocksMarker(destination) else { return false }
        return host == httpsHost(original)
    }

    /// The domain a card names for `url`, or nil when the address can never be loaded, even on a tap.
    static func cardHost(_ url: URL) -> String? {
        guard let host = httpsHost(url), !OriginHostGuard.blocks(url), !OriginHostGuard.blocksMarker(url) else { return nil }
        return host
    }

    private static func httpsHost(_ url: URL) -> String? {
        guard url.scheme?.lowercased() == "https", url.user == nil, url.password == nil, var host = url.host?.lowercased() else { return nil }
        while host.hasSuffix(".") { host.removeLast() }
        return host.isEmpty ? nil : host
    }

    private static func sameOrigin(_ url: URL, host: String, matching origin: URL) -> Bool {
        guard let other = httpsHost(origin) else { return false }
        return host == other && (url.port ?? 443) == (origin.port ?? 443)
    }

    private static func isSignedAttachment(_ url: URL, host: String) -> Bool {
        host.hasSuffix(r2Suffix)
            && (URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains { $0.name == signature } ?? false)
    }
}

/// The external images the person tapped to load, for as long as the app runs.
final class ExternalImageApprovals: @unchecked Sendable {
    static let shared = ExternalImageApprovals()

    private let lock = NSLock()
    private var approved = Set<URL>()

    func approve(_ url: URL) { lock.withLock { _ = approved.insert(url) } }
    func contains(_ url: URL) -> Bool { lock.withLock { approved.contains(url) } }
}
