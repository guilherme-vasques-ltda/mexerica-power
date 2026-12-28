import CryptoKit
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
    /// The version of the Bot's Drive that is online; nil when the server does not know.
    let shows: Int?
    let expiresAt: Int?
    let deleting: Bool
    let reviewsPublicChanges: Bool
    let reviewStatus: String?
    let reviewReason: String?
    var expired: Bool { expiresAt.map { TimeInterval($0) <= Date().timeIntervalSince1970 } ?? false }
    var offline: Bool { deleting || expired }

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
        expiresAt = BotStorageJSON.count(page["expiresAt"]).map { Int($0) }
        deleting = page["deleting"] as? Bool == true
        reviewsPublicChanges = page["reviewsPublicChanges"] as? Bool == true
        let review = page["review"] as? [String: Any]
        reviewStatus = review?["status"] as? String
        reviewReason = review?["reason"] as? String
        let origin = page["origin"] as? [String: Any]
        inDrive = origin != nil
        shows = BotStorageJSON.count(page["shows"]).map { Int($0) }
        if let latest = BotStorageJSON.count(origin?["latest"]), let shows {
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
    let erasesDrive: Bool

    static func parse(_ data: Data) -> Publications? {
        guard let root = BotStorageJSON.object(data), let used = BotStorageJSON.count(root["used"]),
              let limit = BotStorageJSON.count(root["limit"]), let pages = root["pages"] as? [Any] else { return nil }
        return Publications(used: Int(used), limit: Int(limit), renewsAt: pagesDate(root["renewsAt"]),
                            pages: pages.compactMap(OnlinePage.init), erasesDrive: root["erasesDrive"] as? Bool == true)
    }
}

/// A page a Bot made and the server kept in the Bot's Drive, as the chat's call carries it.
nonisolated struct BotPage: Equatable, Sendable {
    let teamId: String
    let botId: String
    let artifactId: String
    let content: String
}

/// The live page made from one page of a Bot, nil while there is none, and the month's usage.
nonisolated struct Publication: Equatable, Sendable {
    let used: Int
    let limit: Int
    let page: OnlinePage?

    static func parse(_ data: Data) -> Publication? {
        guard let root = BotStorageJSON.object(data), let used = BotStorageJSON.count(root["used"]),
              let limit = BotStorageJSON.count(root["limit"]) else { return nil }
        guard let raw = root["page"], !(raw is NSNull) else { return Publication(used: Int(used), limit: Int(limit), page: nil) }
        return OnlinePage(raw).map { Publication(used: Int(used), limit: Int(limit), page: $0) }
    }
}

/// What the server found before the person confirms: what may not work online, and whether it fits.
nonisolated struct PageCheck: Equatable, Sendable {
    let missing: [String]
    let tooLarge: Bool

    static func parse(_ data: Data) -> PageCheck? {
        guard let root = BotStorageJSON.object(data), let missing = root["missing"] as? [Any], let tooLarge = root["tooLarge"] as? Bool else { return nil }
        return PageCheck(missing: missing.compactMap { $0 as? String }, tooLarge: tooLarge)
    }
}

/// What the person is asked to confirm. `requestId` is the same for every try, so none is published twice.
nonisolated struct ReadyPage: Equatable, Sendable {
    let version: Int
    let missing: [String]
    let replaces: OnlinePage?
    var requestId = UUID().uuidString.lowercased()
}

/// The Drive's version with exactly this content: the chat numbers its calls another way.
nonisolated func pageDriveVersion(_ data: Data, of content: String) -> Int? {
    let sha256 = SHA256.hash(data: Data(content.utf8)).map { String(format: "%02x", $0) }.joined()
    let versions = (BotStorageJSON.object(data)?["versions"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
    return BotStorageJSON.count(versions.last { $0["sha256"] as? String == sha256 }?["version"]).map { Int($0) }
}

/// What may not work online, in words. The server names two cases by code; anything else is an address.
nonisolated func missingWords(_ missing: [String]) -> String {
    let imports = "module_imports:"
    let words = missing.prefix(3).map { item in
        if item == "live_data" { return String(localized: "live data the page loads from the web") }
        if item == "module_imports" { return String(localized: "a module script that imports from the web") }
        if item.hasPrefix(imports) { return String(localized: "\(String(item.dropFirst(imports.count))) (imports more modules from the web)") }
        return item
    }
    return words.joined(separator: ", ") + (missing.count > 3 ? "…" : "")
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

    func renew(_ page: OnlinePage) async throws {
        guard let expiresAt = page.expiresAt else { return }
        _ = try await call("PATCH", at(page), body: ["version": page.version, "renew": expiresAt])
    }

    func delete(_ page: OnlinePage, purge: Bool = false) async throws {
        var query = [URLQueryItem(name: "version", value: String(page.version))]
        if purge { query.append(URLQueryItem(name: "purge", value: "1")) }
        _ = try await call("DELETE", at(page), query: query)
    }

    /// Where the browser shows `page`; a private one, through a link that works once.
    func link(_ page: OnlinePage) async throws -> URL {
        if page.visibility == .link { return page.url }
        let answer = try await call("POST", at(page) + "/open", body: ["slug": page.slug])
        guard let link = pageOpenerLink(answer, server: base) else { throw BotStorageAPI.RefusedLink() }
        return link
    }

    /// The version of the Bot's Drive that holds this page; nil when it is not there.
    func driveVersion(_ page: BotPage) async throws -> Int? {
        let (path, query) = try BotStoragePaths.at(bot: page.botId, teamId: page.teamId, "prototypes/\(try BotStoragePaths.safeId(page.artifactId))")
        return pageDriveVersion(try await call("GET", path, query: query), of: page.content)
    }

    func publication(_ page: BotPage) async throws -> Publication {
        guard let publication = Publication.parse(try await call("GET", at(page), query: team(page))) else { throw URLError(.cannotParseResponse) }
        return publication
    }

    /// The server fetches what the page loads before it answers this one and `publish`.
    func check(_ page: BotPage, version: Int) async throws -> PageCheck {
        guard let check = PageCheck.parse(try await call("GET", at(page) + "/versions/\(version)/check", query: team(page), timeout: 90))
        else { throw URLError(.cannotParseResponse) }
        return check
    }

    func publish(_ page: BotPage, _ ready: ReadyPage) async throws {
        var body: [String: Any] = ["version": ready.version, "missing": ready.missing, "requestId": ready.requestId]
        if let online = ready.replaces { body["replaces"] = ["id": online.id, "version": online.version] as [String: Any] }
        _ = try await call("POST", at(page), query: team(page), body: body, timeout: 90)
    }

    private func at(_ page: BotPage) throws -> String {
        "\(Self.path)/bots/\(try BotStoragePaths.safeId(page.botId))/prototypes/\(try BotStoragePaths.safeId(page.artifactId))"
    }

    private func team(_ page: BotPage) -> [URLQueryItem] { [URLQueryItem(name: "teamId", value: page.teamId)] }

    private func at(_ page: OnlinePage) throws -> String { "\(Self.path)/\(try BotStoragePaths.safeId(page.id))" }

    private func call(_ method: String, _ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil,
                      timeout: TimeInterval = 30) async throws -> Data {
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        var request = BotStorageAPI.request(url, method: method, token: token, clientHeader: nil, consentVersion: consentVersion)
        request.timeoutInterval = timeout
        if let body { request = BotStorageAPI.json(request, body) }
        return try await BotStorageAPI.send(session, request)
    }
}
