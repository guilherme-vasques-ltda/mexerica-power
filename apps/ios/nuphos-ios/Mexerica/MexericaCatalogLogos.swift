import Foundation
import Observation

/// The Mexerica Plugins logo of each service, by slug, so every row of a catalog connection shows what the
/// service's card shows. A stored connection keeps no logo: what a services page brings is kept here, and a
/// service still unknown is looked up once, one query per distinct service. A service that also has a native
/// connector keeps the native logo and is never looked up; the initial is only the fallback.
@MainActor @Observable
final class MexericaCatalogLogos {
    enum Source: Equatable, Sendable {
        case native(String)
        case remote(URL)
        case initial
    }

    static let shared = MexericaCatalogLogos()

    private(set) var urls: [String: URL] = [:]
    @ObservationIgnored private var asked: Set<String> = []

    /// What a row of `slug` draws: the native logo first, then the catalog's (`known` when the caller has it).
    func source(_ slug: String, known: URL? = nil) -> Source {
        if let native = MexericaCatalogGrid.nativeKey(slug) { return .native(native) }
        return (known ?? urls[slug]).map(Source.remote) ?? .initial
    }

    /// Keeps the logos a services page brought; a service listed there needs no query of its own.
    func remember(_ entries: [MexericaCatalog.Entry]) {
        for entry in entries {
            asked.insert(entry.slug)
            if urls[entry.slug] == nil, let url = entry.logoURL { urls[entry.slug] = url }
        }
    }

    /// The services of `slugs` still to look up, each once and never a native one; from here they count as asked.
    func pending(_ slugs: [String]) -> [String] {
        var out: [String] = []
        for slug in slugs where !slug.isEmpty && MexericaCatalogGrid.nativeKey(slug) == nil && asked.insert(slug).inserted {
            out.append(slug)
        }
        return out
    }

    /// Looks each pending service up; one that failed is asked again next time, one the catalog has no logo for is not.
    func resolve(_ slugs: [String], lookup: (String) async throws -> URL?) async {
        for slug in pending(slugs) {
            do {
                if let url = try await lookup(slug) { urls[slug] = url }
            } catch {
                asked.remove(slug)
            }
        }
    }

    /// The catalog's logo of one service, from the services search the catalog already has.
    static func lookup(_ server: some MexericaCatalog.Server) -> (String) async throws -> URL? {
        { slug in try await server.services(query: slug, cursor: nil)?.items.first { $0.slug == slug }?.logoURL }
    }
}
