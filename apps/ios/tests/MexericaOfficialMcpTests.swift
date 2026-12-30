import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private typealias Mcp = MexericaOfficialMcp

/// A server with the `official-mcp` routes, or without them (`routes` false answers 404 as an older one does).
private final class FakeServer: MexericaOfficialMcpServer, @unchecked Sendable {
    var routes = true
    var listed: [Mcp.Provider] = []
    var authorize = "https://www.titanos.com.br/oauth"
    var startFailure: Mcp.Failure?
    var revoked = true
    var calls: [String] = []
    var started: (initiator: String, acceptBroad: Bool)?
    var completed: (state: String, code: String, initiator: String)?

    func list(teamId: String) async throws -> [Mcp.Provider]? {
        calls.append("list \(teamId)")
        return routes ? listed : nil
    }

    func start(teamId: String, provider: String, initiator: String, acceptBroad: Bool) async throws -> URL {
        calls.append("start \(provider)")
        if let startFailure { throw startFailure }
        started = (initiator, acceptBroad)
        return URL(string: authorize)!
    }

    func complete(teamId: String, provider: String, state: String, code: String, initiator: String) async throws {
        calls.append("complete \(provider)")
        completed = (state, code, initiator)
        listed = listed.map { $0.id == provider ? Mcp.Provider(id: $0.id, available: true, broadOnly: $0.broadOnly,
                                                                connection: Mcp.Connection(status: "active", scopes: [], botIds: [])) : $0 }
    }

    func disconnect(teamId: String, provider: String) async throws -> Bool {
        calls.append("disconnect \(provider)")
        return revoked
    }
}

private func provider(_ id: String, available: Bool = true, broadOnly: Bool = false, status: String? = nil) -> Mcp.Provider {
    Mcp.Provider(id: id, available: available, broadOnly: broadOnly, connection: status.map { Mcp.Connection(status: $0, scopes: [], botIds: []) })
}

/// The keys `source` passes to `String(localized:)`, interpolations as Xcode writes them for text.
private func localizedKeys(_ source: String) -> [String] {
    let pattern = try! NSRegularExpression(pattern: #"String\(localized: "((?:[^"\\]|\\.)*)"\)"#)
    return pattern.matches(in: source, range: NSRange(source.startIndex..., in: source)).map { match in
        let raw = String(source[Range(match.range(at: 1), in: source)!])
        return raw.replacingOccurrences(of: #"\\\([^)]*\)"#, with: "%@", options: .regularExpression)
    }
}

@main
enum MexericaOfficialMcpTests {
    static func main() async {
        // The cards, by the contract.
        check(Mcp.known.map(\.id) == ["titanos", "otto", "visor", "higgsfield", "helium10", "junglescout", "conty", "himetrica", "dinzo", "confluence", "rankagents", "bling", "monid", "clerk", "neon", "trello", "treg", "basecamp", "bitbucket", "mailchimp", "monday", "granola", "cal", "tally", "beehiiv", "googlesheets"], "the providers in order")
        check(Mcp.known.map(\.name) == ["Titanos", "Otto Doti", "Visor Finance", "Higgsfield", "Helium 10", "Jungle Scout", "Conty", "Himetrica", "Dinzo", "Confluence", "Rank Agents", "Bling", "Monid", "Clerk", "Neon", "Trello", "Treg", "Basecamp", "Bitbucket Cloud", "Mailchimp", "monday.com", "Granola", "Cal.com", "Tally", "beehiiv", "Google Sheets"], "their names")
        check(Mcp.known.map(\.category) == ["sales", "social", "finance", "media", "sales", "sales", "social", "research", "finance", "document", "research", "sales", "research", "infrastructure", "infrastructure", "project-management", "research", "project-management", "source-control", "sales", "project-management", "meetings", "meetings", "document", "sales", "document"], "their categories")
        check(Mcp.known.allSatisfy { !Mcp.text($0.id).isEmpty }, "each has its line")
        check(Mcp.known.allSatisfy { FileManager.default.fileExists(atPath: "nuphos-ios/Assets.xcassets/Brands/brand-\($0.id).imageset/Contents.json") },
              "each has its own logo in the app")

        // The server's list.
        let body = #"{"version":1,"providers":[{"id":"titanos","available":true,"broadOnly":false,"connection":{"status":"active","scopes":["read"],"botIds":["b1"]}},{"id":"nope","available":true,"broadOnly":false},{"id":"helium10","available":true,"broadOnly":true},{"id":"visor","available":false,"broadOnly":false},{"id":"otto","available":true,"broadOnly":false,"connection":{"status":"reconnect","scopes":[],"botIds":[]}},{"id":"higgsfield","available":true,"broadOnly":true,"connection":{"status":"closing","scopes":[],"botIds":[]}}]}"#
        let parsed = Mcp.parseList(JSONValue.parse(body)) ?? []
        check(parsed.map(\.id) == ["titanos", "helium10", "visor", "otto", "higgsfield"], "only known providers, in the server's order")
        check(parsed.map(Mcp.action) == [.manage, .connect, .unavailable, .reconnect, .closing], "each card's action")
        check(parsed[0].connection?.botIds == ["b1"] && parsed[0].connection?.scopes == ["read"], "the connection's scopes and bots")
        check(Mcp.parseList(JSONValue.parse(#"{"version":2,"providers":[]}"#)) == nil, "another version hides the cards")
        check(Mcp.status(parsed[2]) == "Not turned on yet · \(Mcp.text("visor"))", "an unavailable card says so and what it is for")
        check(Mcp.turnOnHelp("Conty").contains("turn on Conty") && Mcp.turnOnRequest("Conty").contains("turn on Conty"), "it says what is missing and what to ask")
        check(Mcp.workingFirst(parsed).map(\.id) == ["titanos", "helium10", "otto", "higgsfield", "visor"], "the ones that work come first")

        // The broad permission.
        check(!Mcp.canStart(provider("helium10", broadOnly: true), acceptedBroad: false), "broad-only needs the acceptance")
        check(Mcp.canStart(provider("helium10", broadOnly: true), acceptedBroad: true), "accepted, it starts")
        check(!Mcp.canStart(provider("visor", available: false), acceptedBroad: true), "an unavailable one never starts")

        // An account that connects on the computer.
        let onComputer = [nil, "reconnect", "active"].map { status in
            Mcp.Provider(id: "titanos", available: true, broadOnly: false, connection: status.map { Mcp.Connection(status: $0, scopes: [], botIds: []) }, desktopOnly: true)
        }
        check(onComputer.map(Mcp.action) == [.computer, .computer, .manage], "it connects on the computer and is managed here")
        check(!Mcp.canStart(onComputer[0], acceptedBroad: true), "and never starts here")
        check(Mcp.status(onComputer[0]) == "Connect this account in Mexerica on your computer." && Mcp.errorText("official_mcp_desktop_only") == Mcp.status(onComputer[0]), "and says so")
        check(Mcp.step("neon") != nil && Mcp.step("titanos") == nil, "only Neon says what to choose on its page")
        check(Mcp.errorText("official_mcp_one_project") != Mcp.errorText(nil), "an access to every project has its own line")
        check(Mcp.parseList(JSONValue.parse(#"{"version":1,"providers":[{"id":"titanos","available":true,"broadOnly":false,"desktopOnly":true}]}"#))?.first?.desktopOnly == true, "the server's list tells it")

        // The proof and the pages.
        let initiator = Mcp.newInitiator()
        check(initiator.range(of: #"^[A-Za-z0-9_-]{32,128}$"#, options: .regularExpression) != nil, "the proof fits the server's schema")
        check(initiator != Mcp.newInitiator(), "each sign-in has its own proof")
        check(Mcp.isAuthorizeLink("titanos", URL(string: "https://www.titanos.com.br/oauth?x=1")!), "the provider's host opens")
        check(!Mcp.isAuthorizeLink("titanos", URL(string: "http://www.titanos.com.br/oauth")!), "http never opens")
        check(!Mcp.isAuthorizeLink("titanos", URL(string: "https://evil.example/oauth")!), "another host never opens")
        check(!Mcp.isAuthorizeLink("titanos", URL(string: "https://u@www.titanos.com.br/oauth")!), "a user part never opens")
        check(Mcp.isAuthorizeLink("conty", URL(string: "https://mcp.appconty.com/authorize")!), "Conty opens")
        check(Mcp.isAuthorizeLink("himetrica", URL(string: "https://app.himetrica.com/oauth/authorize")!), "Himetrica opens")
        check(Mcp.isAuthorizeLink("dinzo", URL(string: "https://api.dinzo.com.br/oauth/authorize")!), "Dinzo opens")
        check(Mcp.isAuthorizeLink("confluence", URL(string: "https://auth.atlassian.com/authorize")!), "Confluence opens")
        check(!Mcp.isAuthorizeLink("confluence", URL(string: "https://acme.atlassian.net/authorize")!), "only on the sign-in host of Atlassian")
        check(Mcp.isAuthorizeLink("basecamp", URL(string: "https://app.basecamp.com/oauth/authorizations/new")!), "Basecamp opens")
        check(Mcp.isAuthorizeLink("bitbucket", URL(string: "https://auth.atlassian.com/authorize")!), "Bitbucket Cloud opens")
        check(Mcp.isAuthorizeLink("mailchimp", URL(string: "https://oauth.mailchimp.com/oauth2/authorize")!), "Mailchimp opens")
        check(Mcp.isAuthorizeLink("monday", URL(string: "https://auth.monday.com/oauth2/authorize")!), "monday.com opens")
        check(Mcp.isAuthorizeLink("granola", URL(string: "https://mcp-auth.granola.ai/oauth2/authorize")!), "Granola opens")
        check(Mcp.isAuthorizeLink("cal", URL(string: "https://mcp.cal.com/oauth/authorize")!), "Cal.com opens")
        check(Mcp.isAuthorizeLink("tally", URL(string: "https://api.tally.so/oauth/authorize")!), "Tally opens")
        check(Mcp.isAuthorizeLink("beehiiv", URL(string: "https://mcp.beehiiv.com/authorize")!), "beehiiv opens")
        check(Mcp.isAuthorizeLink("rankagents", URL(string: "https://rankagents.app/oauth/authorize")!), "Rank Agents opens")
        check(Mcp.isAuthorizeLink("clerk", URL(string: "https://clerk.clerk.com/oauth/authorize")!), "Clerk opens")
        check(!Mcp.isAuthorizeLink("clerk", URL(string: "https://dashboard.clerk.com/oauth/authorize")!), "Clerk's dashboard is not its sign-in")
        check(Mcp.isAuthorizeLink("neon", URL(string: "https://mcp.neon.tech/api/authorize")!), "Neon opens")
        check(!Mcp.isAuthorizeLink("neon", URL(string: "https://neon.tech/api/authorize")!), "only on Neon's sign-in host")
        check(Mcp.isAuthorizeLink("trello", URL(string: "https://auth.atlassian.com/authorize")!), "Trello opens")
        check(!Mcp.isAuthorizeLink("trello", URL(string: "https://trello.com/authorize")!), "only on Atlassian's sign-in host")
        check(!Mcp.isAuthorizeLink("himetrica", URL(string: "https://api.dinzo.com.br/oauth/authorize")!), "providers cannot swap sign-in hosts")

        // The return.
        let good = URL(string: "mexerica://official-mcp-callback?state=s&code=c&provider=titanos")!
        check(Mcp.parseReturn(good, provider: "titanos") == Mcp.Return(state: "s", code: "c", provider: "titanos", error: nil), "our return")
        check(Mcp.parseReturn(good, provider: "otto") == nil, "another provider's return")
        check(Mcp.parseReturn(URL(string: "mexerica://composio-connection?state=s&code=c&provider=titanos")!, provider: "titanos") == nil, "another link")
        check(Mcp.parseReturn(URL(string: "mexerica://official-mcp-callback?state=s&state=t&code=c&provider=titanos")!, provider: "titanos") == nil, "a repeated key")
        check(Mcp.parseReturn(URL(string: "mexerica://official-mcp-callback?error=access_denied")!, provider: "titanos")?.error == "access_denied", "an error return")

        // Words: every key is in the catalog, in every language.
        if CommandLine.arguments.count > 2 {
            let strings = (try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any])["strings"] as! [String: Any]
            let keys = CommandLine.arguments.dropFirst(2).flatMap { localizedKeys(try! String(contentsOfFile: $0, encoding: .utf8)) }
            check(keys.count >= 25, "the words are read from the source")
            for key in keys {
                let languages = ((strings[key] as? [String: Any])?["localizations"] as? [String: Any])?.keys.filter { $0 != "en" } ?? []
                check(Set(languages).isSuperset(of: ["es", "fr", "id", "ja", "ko", "pt-BR", "th", "zh-Hans", "zh-Hant"]), "\(key) is translated")
            }
            let words = keys.joined(separator: " ").lowercased()
            check(!words.contains("composio") && !words.contains("nuphos") && !words.contains(" pi "), "no supplier names on screen")
        }

        // An older server: no card.
        let older = FakeServer()
        older.routes = false
        let hidden = MexericaOfficialMcpModel { _ in .cancelled }
        await hidden.load(server: older, teamId: "t1")
        check(hidden.providers == nil && older.calls == ["list t1"], "a 404 hides the cards")

        // The happy path: start, sheet, complete with this instance's proof.
        let server = FakeServer()
        server.listed = [provider("titanos"), provider("helium10", broadOnly: true)]
        var opened: [URL] = []
        let model = MexericaOfficialMcpModel { url in
            opened.append(url)
            return .returned(URL(string: "mexerica://official-mcp-callback?state=s1&code=c1&provider=titanos")!)
        }
        await model.load(server: server, teamId: "t1")
        await model.connect(provider("titanos"), acceptBroad: true)
        check(server.started?.acceptBroad == false, "a narrow provider never sends the acceptance")
        check(opened == [URL(string: server.authorize)!], "the provider's page opened")
        check(server.completed?.state == "s1" && server.completed?.code == "c1" && server.completed?.initiator == server.started?.initiator,
              "completed with the same proof that started")
        check(model.notice == .init(text: "Titanos connected.", warning: false), "the connection is told")
        check(model.provider("titanos").map(Mcp.action) == .manage, "the card is connected")

        // Broad-only without the acceptance asks nothing.
        server.calls = []
        await model.connect(provider("helium10", broadOnly: true), acceptBroad: false)
        check(server.calls.isEmpty, "no sign-in starts without the acceptance")
        server.authorize = "https://members.helium10.com/oauth"
        let broad = MexericaOfficialMcpModel { _ in .returned(URL(string: "mexerica://official-mcp-callback?state=s&code=c&provider=helium10")!) }
        await broad.load(server: server, teamId: "t1")
        await broad.connect(provider("helium10", broadOnly: true), acceptBroad: true)
        check(server.started?.acceptBroad == true, "the acceptance is sent")

        // A page off the provider's host, a refusal, another provider's return and a cancel.
        server.authorize = "https://evil.example/oauth"
        server.calls = []
        await model.connect(provider("titanos"), acceptBroad: false)
        check(opened.count == 1 && !server.calls.contains("complete titanos"), "another host is never opened")
        check(model.notice == .init(text: "Could not connect. Try again.", warning: true), "and the failure is told")
        server.startFailure = Mcp.Failure(code: "official_mcp_provider_changed", status: 502)
        await model.connect(provider("titanos"), acceptBroad: false)
        check(model.notice?.text == "The service changed its sign-in. Try again later.", "the server's refusal shows its line")
        server.startFailure = nil
        server.authorize = "https://otto.doti.gg/oauth"
        server.completed = nil
        let crossed = MexericaOfficialMcpModel { _ in .returned(URL(string: "mexerica://official-mcp-callback?state=s&code=c&provider=titanos")!) }
        await crossed.load(server: server, teamId: "t1")
        await crossed.connect(provider("otto"), acceptBroad: false)
        check(server.completed == nil && crossed.notice?.warning == true, "another provider's return completes nothing")
        let denied = MexericaOfficialMcpModel { _ in .returned(URL(string: "mexerica://official-mcp-callback?error=access_denied")!) }
        await denied.load(server: server, teamId: "t1")
        await denied.connect(provider("otto"), acceptBroad: false)
        check(server.completed == nil && denied.notice?.text == "The sign-in was cancelled.", "a refused sign-in is told")
        let cancelled = MexericaOfficialMcpModel { _ in .cancelled }
        await cancelled.load(server: server, teamId: "t1")
        await cancelled.connect(provider("otto"), acceptBroad: false)
        check(cancelled.notice == nil, "a closed sheet says nothing")

        // Disconnecting: a provider that kept the access is a warning.
        server.revoked = false
        await model.disconnect("titanos")
        check(model.notice?.warning == true && model.notice?.text.contains("Revoke it on the Titanos site too") == true, "revoked=false asks to revoke there too")
        server.revoked = true
        await model.disconnect("titanos")
        check(model.notice == .init(text: "Titanos disconnected.", warning: false), "a revoked access is told")
        print("MexericaOfficialMcpTests passed")
    }
}
