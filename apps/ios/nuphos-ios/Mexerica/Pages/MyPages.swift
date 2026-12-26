import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

nonisolated enum PageVisibility: String, CaseIterable, Sendable { case `private`, link }

/// A page the person has online at mexerica.page.
nonisolated struct OnlinePage: Equatable, Identifiable, Sendable {
    let id: String
    let slug: String
    let url: URL
    let title: String
    let visibility: PageVisibility
    let version: Int
    let updatedAt: Date?
    /// The Bot's page it came from still exists.
    let inDrive: Bool
    /// The Drive has a newer version than the one online.
    let outdated: Bool

    fileprivate init?(_ raw: Any) {
        guard let page = raw as? [String: Any], let id = page["id"] as? String, let slug = page["slug"] as? String,
              let address = page["url"] as? String,
              MyStorageForm.matches(address, #"^https://[a-z0-9][a-z0-9-]{0,62}\.mexerica\.page/$"#), let url = URL(string: address),
              let title = page["title"] as? String, let visibility = (page["visibility"] as? String).flatMap(PageVisibility.init(rawValue:)),
              let version = BotStorageJSON.count(page["version"]) else { return nil }
        self.id = id
        self.slug = slug
        self.url = url
        self.title = title
        self.visibility = visibility
        self.version = Int(version)
        updatedAt = pagesDate(page["updatedAt"])
        let origin = page["origin"] as? [String: Any]
        inDrive = origin != nil
        if let latest = BotStorageJSON.count(origin?["latest"]), let shows = BotStorageJSON.count(page["shows"]) {
            outdated = latest > shows
        } else {
            outdated = false
        }
    }
}

/// What the person has online and how many of the month's new pages are used.
nonisolated struct Publications: Equatable, Sendable {
    let used: Int
    let limit: Int
    let renewsAt: Date?
    let pages: [OnlinePage]

    static func parse(_ data: Data) -> Publications? {
        guard let root = BotStorageJSON.object(data), let used = BotStorageJSON.count(root["used"]),
              let limit = BotStorageJSON.count(root["limit"]), let pages = root["pages"] as? [Any] else { return nil }
        return Publications(used: Int(used), limit: Int(limit), renewsAt: pagesDate(root["renewsAt"]), pages: pages.compactMap(OnlinePage.init))
    }
}

private nonisolated func pagesDate(_ raw: Any?) -> Date? {
    (raw as? String).flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
}

/// The link that opens a private page once: only this `server`'s own opener is taken.
nonisolated func pageOpenerLink(_ data: Data, server: URL) -> URL? {
    guard let link = BotStorageJSON.object(data)?["url"] as? String else { return nil }
    let base = server.absoluteString.hasSuffix("/") ? String(server.absoluteString.dropLast()) : server.absoluteString
    guard link.hasPrefix(base),
          MyStorageForm.matches(String(link.dropFirst(base.count)), "^/mexerica-pages/open#[a-z0-9-]{1,63}\\.[A-Za-z0-9_-]{1,200}$")
    else { return nil }
    return URL(string: link)
}

/// The pages whose name or address has every word typed, accents aside.
func matchingPages(_ pages: [OnlinePage], _ query: String) -> [OnlinePage] {
    let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
    return pages.filter { page in words.allSatisfy { HomeSearch.matches($0, [page.title, page.slug]) } }
}

/// Why a page could not be changed, by the server's code; nil for a code that is not about pages.
nonisolated func pagesRefusal(_ code: String?) -> String? {
    switch code {
    case "pages_conflict", "pages_idempotency_conflict": String(localized: "This page changed in the meantime. Check it and try again.")
    case "pages_monthly_limit": String(localized: "You have used all your pages for this month.")
    case "pages_size": String(localized: "This page is too large to publish")
    case "pages_slow_down": String(localized: "Too many attempts; wait a few minutes")
    case "pages_storage_limit": String(localized: "Your published pages have used all their space.")
    case "pages_suspended": String(localized: "Publishing is suspended for your account.")
    case "pages_unavailable": String(localized: "This page is no longer online.")
    case "pages_unreachable": String(localized: "Published pages are not available right now. Try again.")
    default: nil
    }
}

/// The pages the signed-in person published; every change names the version it was made on.
nonisolated struct PagesAPI: Sendable {
    let token: String
    let base: URL
    var consentVersion: String?
    var session: URLSession = MexericaNoRedirect.session

    private static let path = "agent/mexerica-pages"

    func list() async throws -> Publications {
        guard let list = Publications.parse(try await call("GET", Self.path)) else { throw URLError(.cannotParseResponse) }
        return list
    }

    func rename(_ page: OnlinePage, to title: String) async throws {
        _ = try await call("PATCH", at(page), body: ["version": page.version, "title": title])
    }

    func share(_ page: OnlinePage, with visibility: PageVisibility) async throws {
        _ = try await call("PATCH", at(page), body: ["version": page.version, "visibility": visibility.rawValue])
    }

    func delete(_ page: OnlinePage) async throws {
        _ = try await call("DELETE", at(page), query: [URLQueryItem(name: "version", value: String(page.version))])
    }

    /// Where the browser shows `page`; a private one, through a link that works once.
    func link(_ page: OnlinePage) async throws -> URL {
        if page.visibility == .link { return page.url }
        let answer = try await call("POST", at(page) + "/open", body: ["slug": page.slug])
        guard let link = pageOpenerLink(answer, server: base) else { throw BotStorageAPI.RefusedLink() }
        return link
    }

    private func at(_ page: OnlinePage) throws -> String { "\(Self.path)/\(try BotStoragePaths.safeId(page.id))" }

    private func call(_ method: String, _ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil) async throws -> Data {
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        let request = BotStorageAPI.request(url, method: method, token: token, clientHeader: nil, consentVersion: consentVersion)
        return try await BotStorageAPI.send(session, body.map { BotStorageAPI.json(request, $0) } ?? request)
    }
}
