import Foundation
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// Remote images never reach the origin's host (`nuphos.ai`), directly or through a redirect.
/// Agents cite sent files as `![caption](https://nuphos.ai/_reply-images/<id>)`: a format shared
/// with the server, not an address.
enum OriginHostGuard {
    struct Blocked: Error { let host: String }

    static func blocks(_ host: String?) -> Bool {
        guard var h = host?.lowercased() else { return false }
        while h.hasSuffix(".") { h.removeLast() }
        return h == "nuphos.ai" || h.hasSuffix(".nuphos.ai")
    }

    static func blocks(_ url: URL?) -> Bool { blocks(url?.host) }

    /// A reply-image marker on EITHER host is a server reference, never a fetch
    /// target. The brand host itself stays reachable: transfer downloads are
    /// signed URLs on our own backend (api.mexerica.app), unlike the marker.
    static func blocksMarker(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", let host = url.host?.lowercased() else { return false }
        let bare = host.hasSuffix(".") ? String(host.dropLast()) : host
        return (bare == "nuphos.ai" || bare.hasSuffix(".nuphos.ai") || bare == "mexerica.app" || bare.hasSuffix(".mexerica.app"))
            && url.pathComponents.count >= 2 && url.pathComponents[1] == "_reply-images"
    }

    /// Follows a redirect only when its destination is allowed: not the origin's host and, when the load
    /// names a rule, one the rule accepts.
    final class RedirectCheck: NSObject, URLSessionTaskDelegate {
        private let allowing: (@Sendable (URL) -> Bool)?

        init(allowing: (@Sendable (URL) -> Bool)? = nil) { self.allowing = allowing }

        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(OriginHostGuard.refuses(request.url, allowing: allowing) ? nil : request)
        }
    }

    /// Whether a redirect (or an address) to `url` is refused: the origin's host, or a destination `allowing` turns down.
    static func refuses(_ url: URL?, allowing: (@Sendable (URL) -> Bool)?) -> Bool {
        guard let url else { return false }
        return blocks(url) || allowing?(url) == false
    }

    /// Why `response` ends a load: `Blocked` when it is a redirect the guard did not follow because
    /// it points to the origin, `URLError(.badServerResponse)` for any other non-2xx, nil for a 2xx.
    static func failure(of response: URLResponse, allowing: (@Sendable (URL) -> Bool)? = nil) -> Error? {
        guard let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) else { return nil }
        if (300..<400).contains(http.statusCode), let location = http.value(forHTTPHeaderField: "Location"),
           let destination = URL(string: location, relativeTo: http.url), refuses(destination.absoluteURL, allowing: allowing) {
            return Blocked(host: destination.absoluteURL.host ?? "")
        }
        return URLError(.badServerResponse)
    }

    /// What tapping a failed image may open: nothing when the failure is this policy (the address
    /// names the origin, or a redirect toward it was refused), the address otherwise.
    static func failureLink(for url: URL, error: Error) -> URL? {
        blocks(url) || error is Blocked ? nil : url
    }

    static let redirectCheck = RedirectCheck()
    static let session = URLSession(configuration: .default, delegate: redirectCheck, delegateQueue: nil)

    /// The bytes at `url`, refused before any connection when it names the origin's host, and
    /// left at the redirect response when a redirect points there.
    static func data(from url: URL, allowing: (@Sendable (URL) -> Bool)? = nil) async throws -> Data {
        if blocks(url) { throw Blocked(host: url.host ?? "") }
        let (data, response) = try await session.data(from: url, delegate: allowing == nil ? nil : RedirectCheck(allowing: allowing))
        if let refusal = failure(of: response, allowing: allowing) { throw refusal }
        return data
    }

    /// A local copy of `url` for players that cannot be held to this policy (AVFoundation follows
    /// redirects on its own): a file URL as is, anything else downloaded through `session` first.
    static func localFile(from url: URL) async throws -> URL {
        if url.isFileURL { return url }
        if blocks(url) { throw Blocked(host: url.host ?? "") }
        let (temp, response) = try await session.download(from: url)
        if let refusal = failure(of: response) { throw refusal }
        let local = FileManager.default.temporaryDirectory.appending(path: "remote-media")
            .appending(path: UUID().uuidString).appendingPathExtension(url.pathExtension)
        try FileManager.default.createDirectory(at: local.deletingLastPathComponent(), withIntermediateDirectories: true)
        try FileManager.default.moveItem(at: temp, to: local)
        return local
    }
}

#if canImport(UIKit)
/// `AsyncImage` through `OriginHostGuard`.
struct RemoteImage<Content: View>: View {
    let url: URL?
    /// A rule for redirects beyond the origin's host; absent, any other destination is followed.
    let redirects: (@Sendable (URL) -> Bool)?
    let content: (AsyncImagePhase) -> Content
    @State private var phase: AsyncImagePhase = .empty

    init(url: URL?, redirects: (@Sendable (URL) -> Bool)? = nil, @ViewBuilder content: @escaping (AsyncImagePhase) -> Content) {
        self.url = url
        self.redirects = redirects
        self.content = content
    }

    init<I: View, P: View>(url: URL?, @ViewBuilder content: @escaping (Image) -> I, @ViewBuilder placeholder: @escaping () -> P)
        where Content == _ConditionalContent<I, P> {
        self.init(url: url) { phase in
            if let image = phase.image { content(image) } else { placeholder() }
        }
    }

    var body: some View {
        content(phase).task(id: url) {
            guard let url else { phase = .empty; return }
            if let cached = RemoteImageCache.shared.object(forKey: url as NSURL) {
                phase = .success(Image(uiImage: cached))
                return
            }
            phase = .empty
            do {
                provaTrace("fetch \(url.lastPathComponent)")
                let data = try await OriginHostGuard.data(from: url, allowing: redirects)
                provaTrace("fetched \(url.lastPathComponent) \(data.count) svg=\(SvgImage.isSvg(data))")
                // Decode off the main actor so scrolling long lists does not hitch on each cell.
                let image: UIImage
                if SvgImage.isSvg(data) {
                    image = try await SvgImage.render(data)
                } else {
                    image = try await Task.detached(priority: .userInitiated) {
                        guard let decoded = UIImage(data: data) else { throw URLError(.cannotDecodeContentData) }
                        return try await decoded.byPreparingThumbnail(ofSize: CGSize(width: 512, height: 512)) ?? decoded
                    }.value
                }
                RemoteImageCache.shared.setObject(image, forKey: url as NSURL)
                provaTrace("drawn \(url.lastPathComponent) cancelled=\(Task.isCancelled)")
                if !Task.isCancelled { phase = .success(Image(uiImage: image)) }
            } catch {
                provaTrace("failed \(url.lastPathComponent) cancelled=\(Task.isCancelled) \((error as NSError).domain) \((error as NSError).code)")
                if !Task.isCancelled { phase = .failure(error) }
            }
        }
    }

}

/// Decoded images by address, so a cell that leaves and returns does not download and decode again.
private enum RemoteImageCache {
    static let shared: NSCache<NSURL, UIImage> = {
        let cache = NSCache<NSURL, UIImage>()
        cache.countLimit = 200
        cache.totalCostLimit = 50 * 1024 * 1024
        return cache
    }()
}
#endif
