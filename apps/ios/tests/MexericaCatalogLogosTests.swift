import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private typealias Connect = MexericaChatConnect
private typealias Catalog = MexericaCatalog

private func entry(_ slug: String, logo: Bool = true) -> Catalog.Entry {
    Catalog.Entry(slug: slug, name: slug, description: "", authState: "composio_managed",
                  logoURL: logo ? URL(string: "https://logos.example/\(slug).svg") : nil)
}

/// A catalog that answers each search with `pages`, counting the searches.
private final class Searches: Catalog.Server {
    var pages: [String: Catalog.Page] = [:]
    var failing: Set<String> = []
    var queries: [String] = []

    func capabilities() async -> Connect.Capabilities { Connect.parseCapabilities(nil) }
    func services(query: String, cursor: String?) async throws -> Catalog.Page? {
        queries.append(query)
        if failing.contains(query) { throw URLError(.timedOut) }
        return pages[query]
    }
    func catalogConnections(teamId: String) async throws -> [Connect.Connection]? { [] }
    func start(teamId: String, toolkit: String, route: String, reconnect: String?) async throws -> (state: String, url: URL) { throw URLError(.badURL) }
    func complete(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection { throw URLError(.badURL) }
    func remove(teamId: String, id: String) async throws {}
    func names(service: String) async throws -> [Connect.NamedConnection]? { nil }
    func setName(service: String, id: String, name: String?, revision: Int) async throws {}
    func errorCode(_ error: Error) -> String? { nil }
}

@main
struct MexericaCatalogLogosTests {
    static func main() async {
        let server = Searches()
        // A search for "dropbox" also lists "dropbox_sign": only the exact service's logo counts.
        server.pages["dropbox"] = Catalog.Page(items: [entry("dropbox_sign"), entry("dropbox")], nextCursor: nil)
        server.pages["zoom"] = Catalog.Page(items: [entry("zoom")], nextCursor: nil)
        server.pages["obscure"] = Catalog.Page(items: [entry("obscure", logo: false)], nextCursor: nil)
        server.failing = ["calendly"]

        let logos = MexericaCatalogLogos()
        logos.remember([entry("hubspot"), entry("plain", logo: false)])
        check(logos.source("hubspot") == .remote(URL(string: "https://logos.example/hubspot.svg")!), "a page's logo is kept by slug")

        await logos.resolve(["dropbox", "zoom", "dropbox", "github", "hubspot", "plain", "obscure", "calendly", "", "zoom"],
                            lookup: MexericaCatalogLogos.lookup(server))
        check(server.queries.sorted() == ["calendly", "dropbox", "obscure", "zoom"],
              "one query per distinct service, none for a native one or one a page brought: \(server.queries)")
        check(logos.source("dropbox") == .remote(URL(string: "https://logos.example/dropbox.svg")!), "the exact service's logo, not a near match")
        check(logos.source("zoom") == .remote(URL(string: "https://logos.example/zoom.svg")!), "a looked-up logo is kept")
        check(logos.source("github") == .native("github"), "a service with a native card keeps the native logo")
        check(logos.source("sentry", known: URL(string: "https://logos.example/sentry.svg")) == .native("sentry"),
              "the native logo wins over the catalog's")
        check(logos.source("obscure") == .initial, "no logo in the catalog falls back to the initial")
        check(logos.source("calendly") == .initial, "a failed lookup falls back to the initial")
        check(logos.source("asana_like", known: URL(string: "https://logos.example/a.svg")) == .remote(URL(string: "https://logos.example/a.svg")!),
              "a card's own logo is used as it is")

        server.queries = []
        server.failing = []
        server.pages["calendly"] = Catalog.Page(items: [entry("calendly")], nextCursor: nil)
        await logos.resolve(["dropbox", "zoom", "obscure", "calendly"], lookup: MexericaCatalogLogos.lookup(server))
        check(server.queries.isEmpty, "a failed lookup waits before it is asked again: \(server.queries)")
        await logos.resolve(["dropbox", "zoom", "obscure", "calendly"], now: Date().addingTimeInterval(MexericaCatalogLogos.retryDelay + 1),
                            lookup: MexericaCatalogLogos.lookup(server))
        check(server.queries == ["calendly"], "only the failed lookup is asked again, after the wait: \(server.queries)")
        check(logos.source("calendly") == .remote(URL(string: "https://logos.example/calendly.svg")!), "the retry keeps its logo")

        let at = "https://api.example.test/composio-catalog/logos/intercom"
        for dark in [true, false] {
            check(MexericaCatalog.logoDisappears(URL(string: "\(at)?v=1&tone=dark")!, dark: dark) == dark, "a dark logo gets its background on the dark theme only")
            check(MexericaCatalog.logoDisappears(URL(string: "\(at)?v=1&tone=light")!, dark: dark) == !dark, "a light logo gets its background on the light theme only")
            check([at, "\(at)?v=1", "\(at)?v=tone%3Ddark"].allSatisfy { !MexericaCatalog.logoDisappears(URL(string: $0)!, dark: dark) }, "an older server's logo is drawn as it is")
        }

        print("MexericaCatalogLogosTests passed")
    }
}
