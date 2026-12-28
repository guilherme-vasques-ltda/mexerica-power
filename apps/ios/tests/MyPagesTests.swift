import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// The published pages: what the app reads of the server, the links it takes, what it sends and the refusals.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

nonisolated final class PagesServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answer = (200, "{}")
    nonisolated(unsafe) static var seen: [(line: String, body: [String: Any]?)] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read)
        let query = request.url?.query.map { "?\($0)" } ?? ""
        Self.seen.append(("\(request.httpMethod ?? "") \(request.url?.path ?? "")\(query)", BotStorageJSON.object(body)))
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.answer.0, httpVersion: "HTTP/1.1", headerFields: [:])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(Self.answer.1.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            guard count > 0 else { return data }
            data.append(buffer, count: count)
        }
    }
}

@main struct MyPagesTests {
    static let origin = #"{"teamId":"t","botId":"b","artifactId":"a","latest":3,"fileId":"f"}"#

    static func page(id: String = "p1", slug: String = "loja", url: String = "https://loja.mexerica.page/", title: String = "Loja",
                     visibility: String = "private", shows: String = "2", origin: String = origin) -> String {
        #"{"id":"\#(id)","slug":"\#(slug)","url":"\#(url)","title":"\#(title)","visibility":"\#(visibility)","version":4,"shows":\#(shows),"updatedAt":"2026-12-20T10:00:00.000Z","origin":\#(origin)}"#
    }

    static func read(_ pages: String...) -> Publications? {
        Publications.parse(Data(#"{"used":3,"limit":10,"renewsAt":"2027-01-01T03:00:00.000Z","pages":[\#(pages.joined(separator: ","))]}"#.utf8))
    }

    static func main() async {
        check(StorageCapabilities.parse(Data(#"{"botStorage":true,"botPages":true}"#.utf8)).pages, "a server that publishes pages shows them")
        for old in [#"{"botStorage":true}"#, #"{"botStorage":true,"botPages":"true"}"#, #"{"botStorage":true,"botPages":1}"#, #"{"botPages":true}"#, "{}", ""] {
            check(!StorageCapabilities.parse(Data(old.utf8)).pages, "nothing is shown for \(old)")
        }

        guard let list = read(page()), let shop = list.pages.first else { return check(false, "the list is read") }
        check(list.used == 3 && list.limit == 10 && list.renewsAt == Date(timeIntervalSince1970: 1_798_772_400), "the month is read")
        check(shop.id == "p1" && shop.slug == "loja" && shop.title == "Loja" && shop.visibility == .private && shop.version == 4, "the page is read")
        check(shop.updatedAt != nil && shop.inDrive && shop.outdated, "its date and its Drive are read")
        check(read(page(shows: "3"))?.pages.first?.outdated == false && read(page(shows: "null"))?.pages.first?.outdated == false, "only a newer version is told")
        check(read(page(origin: "null"))?.pages.first?.inDrive == false, "a page without its Bot is read")
        for bad in ["", "[]", "{}", #"{"used":1,"limit":10}"#, #"{"used":"1","limit":10,"pages":[]}"#] {
            check(Publications.parse(Data(bad.utf8)) == nil, "an unreadable list fails: \(bad)")
        }
        for bad in ["http://loja.mexerica.page/", "https://loja.mexerica.page", "https://loja.mexerica.page/x", "https://mexerica.page/",
                    "https://-loja.mexerica.page/", "https://loja.mexerica.page.evil.test/", "https://evil.test/#.mexerica.page/",
                    "https://a.b.mexerica.page/", #"https://loja.mexerica.page/\n"#, "javascript:alert(1)"] {
            check(read(page(url: bad))?.pages.isEmpty == true, "another address is left out: \(bad)")
        }

        let base = URL(string: "https://example.test/api")!
        func opener(_ link: String, _ server: URL = base) -> URL? { pageOpenerLink(Data(#"{"url":"\#(link)"}"#.utf8), server: server) }
        let good = "https://example.test/api/mexerica-pages/open#loja.Ab_9-z"
        check(opener(good)?.absoluteString == good && opener(good, URL(string: "https://example.test/api/")!)?.absoluteString == good, "the server's opener is taken")
        for bad in ["https://evil.test/api/mexerica-pages/open#loja.t", "http://example.test/api/mexerica-pages/open#loja.t",
                    "https://example.test/api.evil.test/mexerica-pages/open#loja.t", "https://example.test/mexerica-pages/open#loja.t",
                    "https://example.test/api/mexerica-pages/open?x=1#loja.t", "https://example.test/api/mexerica-pages/open#loja",
                    "https://example.test/api/mexerica-pages/open#loja.", "https://example.test/api/mexerica-pages/open#Loja.t",
                    "https://example.test/api/mexerica-pages/open#loja.t/x", "https://example.test/api/mexerica-pages/open#loja.é",
                    #"https://example.test/api/mexerica-pages/open#loja.t\n"#,
                    "https://example.test/api/mexerica-pages/open#loja." + String(repeating: "t", count: 201)] {
            check(opener(bad) == nil, "another link is refused: \(bad)")
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [PagesServer.self]
        let api = PagesAPI(token: "tok", base: base, session: URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil))
        do {
            try await api.rename(shop, to: "Nova")
            try await api.share(shop, with: .link)
            try await api.delete(shop)
        } catch { check(false, "the changes are sent: \(error)") }
        check(PagesServer.seen.map(\.line) == ["PATCH /api/agent/mexerica-pages/p1", "PATCH /api/agent/mexerica-pages/p1",
                                              "DELETE /api/agent/mexerica-pages/p1?version=4"], "the routes: \(PagesServer.seen)")
        check(PagesServer.seen[0].body?["version"] as? Int == 4 && PagesServer.seen[0].body?["title"] as? String == "Nova", "a rename names the version")
        check(PagesServer.seen[1].body?["version"] as? Int == 4 && PagesServer.seen[1].body?["visibility"] as? String == "link", "sharing names the version")

        let expired = String(page().dropLast()) + #","expiresAt":1}"#
        let modern = Publications.parse(Data(#"{"used":3,"limit":10,"erasesDrive":true,"pages":[\#(expired)]}"#.utf8))
        guard let modern, modern.erasesDrive, let old = modern.pages.first, old.offline else { return check(false, "expired pages stay on the list") }
        PagesServer.seen = []
        do {
            try await api.renew(old)
            try await api.delete(old, purge: true)
        } catch { check(false, "the lifecycle changes are sent: \(error)") }
        check(PagesServer.seen[0].body?["renew"] as? Int == 1, "renewing names the displayed deadline")
        check(PagesServer.seen[1].line == "DELETE /api/agent/mexerica-pages/p1?version=4&purge=1", "purge is explicit")

        PagesServer.seen = []
        PagesServer.answer = (200, #"{"url":"\#(good)"}"#)
        let opened = try? await api.link(shop)
        check(opened?.absoluteString == good && PagesServer.seen.map(\.line) == ["POST /api/agent/mexerica-pages/p1/open"]
              && PagesServer.seen[0].body?["slug"] as? String == "loja", "a private page asks for its link")
        if let open = read(page(visibility: "link"))?.pages.first {
            let link = try? await api.link(open)
            check(link == open.url && PagesServer.seen.count == 1, "a shared page opens at its address")
        }
        PagesServer.answer = (200, #"{"url":"https://evil.test/mexerica-pages/open#loja.t"}"#)
        do { _ = try await api.link(shop); check(false, "a link elsewhere fails") } catch { check(error is BotStorageAPI.RefusedLink, "a link elsewhere is refused") }
        if let unsafe = read(page(id: "../x"))?.pages.first {
            PagesServer.seen = []
            do { try await api.delete(unsafe); check(false, "an unsafe id fails") } catch {}
            check(PagesServer.seen.isEmpty, "an unsafe id never reaches the server")
        }

        // The card of a Bot's page: the version found by its content, what is online, the check and what a publish sends.
        for (root, publishes) in [(#"{"botStorage":true,"botPages":true,"botPagesAssemble":true}"#, true), (#"{"botStorage":true,"botPages":true}"#, false),
                                  (#"{"botStorage":true,"botPagesAssemble":true}"#, false), (#"{"botStorage":true,"botPages":true,"botPagesAssemble":1}"#, false)] {
            check(StorageCapabilities.parse(Data(root.utf8)).pagesPublish == publishes, "publishing is offered only where the server builds the file: \(root)")
        }
        let made = BotPage(teamId: "team", botId: "bot", artifactId: "loja", content: "abc")
        PagesServer.seen = []
        PagesServer.answer = (200, #"{"versions":[{"version":1,"sha256":"00"},{"version":2,"sha256":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}]}"#)
        let kept = try? await api.driveVersion(made)
        let changed = try? await api.driveVersion(BotPage(teamId: "team", botId: "bot", artifactId: "loja", content: "abd"))
        check(kept == .some(2) && changed == .some(nil), "the version is the one with the same content")
        PagesServer.answer = (200, #"{"used":3,"limit":10,"page":\#(page())}"#)
        let online = try? await api.publication(made)
        check(online?.used == 3 && online?.page?.shows == 2, "what is online is read")
        check(Publication.parse(Data(#"{"used":3,"limit":10,"page":null}"#.utf8))?.page == nil && Publication.parse(Data(#"{"used":3,"limit":10,"page":{}}"#.utf8)) == nil,
              "nothing online is not an unreadable page")
        PagesServer.answer = (200, #"{"missing":["https://a.test/x.png","live_data"],"tooLarge":false}"#)
        let checked = try? await api.check(made, version: 2)
        check(checked == PageCheck(missing: ["https://a.test/x.png", "live_data"], tooLarge: false), "the check is read")
        let again = ReadyPage(version: 2, missing: checked?.missing ?? [], replaces: online?.page)
        do {
            try await api.publish(made, ReadyPage(version: 2, missing: [], replaces: nil))
            try await api.publish(made, again)
            try await api.publish(made, again)
        } catch { check(false, "a publish is sent: \(error)") }
        let bot = "/api/agent/mexerica-pages/bots/bot/prototypes/loja"
        check(PagesServer.seen.map(\.line) == ["GET /api/agent/bots/bot/mexerica-storage/prototypes/loja?teamId=team", "GET /api/agent/bots/bot/mexerica-storage/prototypes/loja?teamId=team",
                                              "GET \(bot)?teamId=team", "GET \(bot)/versions/2/check?teamId=team"] + Array(repeating: "POST \(bot)?teamId=team", count: 3),
              "the card's routes: \(PagesServer.seen.map(\.line))")
        let sent = PagesServer.seen.suffix(3).compactMap(\.body)
        check(sent.count == 3 && Set(sent[0].keys) == ["version", "missing", "requestId"], "a new page replaces none and sends no file")
        check((sent[1]["replaces"] as? [String: Any])?["id"] as? String == "p1" && (sent[1]["replaces"] as? [String: Any])?["version"] as? Int == 4
              && sent[1]["missing"] as? [String] == ["https://a.test/x.png", "live_data"], "an update names the page it replaces")
        check(sent[1]["requestId"] as? String == sent[2]["requestId"] as? String && sent[0]["requestId"] as? String != sent[1]["requestId"] as? String,
              "a retry is the same request")
        check(missingWords(["https://a.test/x.png", "live_data", "module_imports:https://a.test/m.js", "b"])
              == "https://a.test/x.png, live data the page loads from the web, https://a.test/m.js (imports more modules from the web)…", "what is missing is in words")

        PagesServer.answer = (409, #"{"error":{"code":"pages_conflict","message":"Conflict"}}"#)
        do { try await api.rename(shop, to: "Nova"); check(false, "a conflict fails") } catch {
            check((error as? BotStorageAPI.Failed)?.code == "pages_conflict", "a conflict keeps its code")
        }

        let catalog = (try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: "Shared/Localizable.xcstrings")))) as? [String: Any]
        let strings = catalog?["strings"] as? [String: Any] ?? [:]
        for code in ["pages_conflict", "pages_idempotency_conflict", "pages_monthly_limit", "pages_size", "pages_slow_down", "pages_storage_limit",
                     "pages_suspended", "pages_unavailable", "pages_unreachable"] {
            let words = pagesRefusal(code) ?? ""
            check(((strings[words] as? [String: Any])?["localizations"] as? [String: Any])?["ur"] != nil, "\(code) has its translated words")
        }
        check(pagesRefusal("invalid_request") == nil && pagesRefusal(nil) == nil, "another refusal is not about pages")

        let pages = read(page(title: "Orçamento de março"), page(id: "p2", slug: "festa-ana", title: "Convite"))?.pages ?? []
        check(matchingPages(pages, "  ").count == 2, "no search shows all")
        check(matchingPages(pages, "MARCO orcamento").map(\.id) == ["p1"], "accents and case are aside")
        check(matchingPages(pages, "convite festa").map(\.id) == ["p2"], "the address is searched too")
        check(matchingPages(pages, "convite março").isEmpty, "every word counts")
        print("MyPagesTests passed")
    }
}
