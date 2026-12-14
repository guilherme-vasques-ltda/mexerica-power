import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private typealias Connect = MexericaChatConnect

private struct Failed: Error {}

/// A server that records what the card did, and fails where a test asks it to.
private final class FakeServer: MexericaChatConnect.Server {
    var policies: [String: [Connect.PolicyEntry]] = [:]
    var names: [Connect.NamedConnection]? = []
    var failWriteAfter: Int?
    var failAnswer = false
    var renamed: [(String, String, Int)] = []
    var written: [(String, [String], Int)] = []
    var answers: [Connect.Answer] = []
    var servers: [Connect.McpServer] = []
    var added: [Connect.McpServerInput] = []
    var connections: [String] = []
    /// Every call, with all it sends, as the wire would carry it.
    var requests: [(call: String, sent: String)] = []
    var asked = 0

    private func record(_ call: String, _ sent: some Encodable) {
        let body = (try? JSONEncoder().encode(sent)).flatMap { String(data: $0, encoding: .utf8) } ?? ""
        requests.append((call, body))
    }

    func policies(teamId: String, botId: String) async throws -> [Connect.PolicyEntry]? {
        record("GET policies", [teamId, botId])
        asked += 1
        return policies[botId]
    }
    func names(service: String) async throws -> [Connect.NamedConnection]? {
        record("GET names", [service])
        return names
    }
    func rename(service: String, id: String, name: String, revision: Int) async throws {
        record("PATCH names", [service, id, name, String(revision)])
        renamed.append((id, name, revision))
    }
    var policyWrites: [Connect.PolicyWrite] = []

    func writePolicy(teamId: String, botId: String, connection: String, _ write: Connect.PolicyWrite) async throws {
        record("PUT policy \(teamId) \(botId) \(connection)", write)
        if let limit = failWriteAfter, written.count >= limit { throw Failed() }
        switch write {
        case .selected(let effects, let revision): written.append((botId, effects, revision))
        case .all(let revision): written.append((botId, ["all"], revision))
        }
        policyWrites.append(write)
        connections.append(connection)
    }
    func answer(teamId: String, _ answer: Connect.Answer) async throws -> Connect.Answered {
        record("POST chat-answer", answer)
        if failAnswer { throw Failed() }
        answers.append(answer)
        return Connect.Answered(connection: answer.connection, bots: answer.botIds, forThisBot: answer.botIds.contains("bot-a"))
    }
    func mcpServers(teamId: String) async throws -> [Connect.McpServer] {
        record("GET mcp-servers", [teamId])
        return servers
    }
    func addMcpServer(teamId: String, _ input: Connect.McpServerInput) async throws -> Connect.McpServer {
        record("POST mcp-servers", input)
        added.append(input)
        return Connect.McpServer(id: "abcdef0123456789abcdef01", name: input.name, url: input.url, headers: input.headers.map(\.name))
    }
}

@main
enum MexericaChatConnectTests {
    static func main() async {
        // The card: only a preference question whose field holds nothing but a valid service.
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"notion"}"#)) == .init(service: "notion"), "a service card")
        check(Connect.parseCard(category: "preference", mexericaConnect: json("{}")) == .init(), "an empty card")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"a_b-9"}"#)) != nil, "slug with _ and -")
        check(Connect.parseCard(category: "integration", mexericaConnect: json(#"{"service":"notion"}"#)) == nil, "another category is plain")
        check(Connect.parseCard(category: nil, mexericaConnect: json("{}")) == nil, "no category is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: nil) == nil, "no field is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json("[]")) == nil, "an array is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#""notion""#)) == nil, "a string is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"notion","x":1}"#)) == nil, "another key is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"Notion"}"#)) == nil, "upper case is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":""}"#)) == nil, "an empty slug is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"a/b"}"#)) == nil, "a slash is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":3}"#)) == nil, "a number is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"\#(String(repeating: "a", count: 101))"}"#)) == nil, "101 chars is plain")
        check(Connect.parseCard(category: "preference", mexericaConnect: json(#"{"service":"\#(String(repeating: "a", count: 100))"}"#)) != nil, "100 chars is a card")

        // Capabilities: an old server (none, 404, version 1) keeps the plain question.
        let notion = [Connect.Service(slug: "notion", name: "Notion", authState: "composio_managed")]
        let card = Connect.Card(service: "notion")
        let current = Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":2}"#))
        check(Connect.ready(current), "version 2 draws the card")
        check(Connect.cardService(card, capabilities: current, services: notion, sameTeam: true) == notion[0], "the card draws for a catalog service")
        let old = [
            Connect.parseCapabilities(nil),
            Connect.parseCapabilities(json("{}")),
            Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true}"#)),
            Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":1}"#)),
            Connect.parseCapabilities(json(#"{"composioCatalog":true,"chatConnect":2}"#)),
            Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":"2"}"#)),
            Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":2.5}"#)),
        ]
        for (index, caps) in old.enumerated() {
            check(!Connect.ready(caps), "old capabilities \(index) are not ready")
            check(Connect.cardService(card, capabilities: caps, services: notion, sameTeam: true) == nil, "old capabilities \(index) keep the plain question")
        }
        check(Connect.cardService(card, capabilities: nil, services: notion, sameTeam: true) == nil, "unread capabilities keep the plain question")
        check(Connect.cardService(Connect.Card(), capabilities: current, services: notion, sameTeam: true) == nil, "no service keeps the plain question")
        check(Connect.cardService(card, capabilities: current, services: [], sameTeam: true) == nil, "a service not in the catalog keeps the plain question")
        check(Connect.cardService(card, capabilities: current, services: notion, sameTeam: false) == nil, "another team keeps the plain question")
        check(Connect.cardService(card, capabilities: current, services: [.init(slug: "notion", name: "Notion", authState: "needs_setup")], sameTeam: true) == nil,
              "needs_setup keeps the plain question")
        check(Connect.cardService(card, capabilities: current, services: [.init(slug: "notion", name: "Notion", authState: "personal_key")], sameTeam: true) != nil,
              "a key service still connects on the hosted page")
        for slug in ["sentry", "posthog", "brave_search", "context7"] {
            check(Connect.cardService(.init(service: slug), capabilities: current, services: [.init(slug: slug, name: slug, authState: "composio_managed")], sameTeam: true) == nil,
                  "\(slug) keeps its own steps")
        }

        // Catalog rows and the provider's word.
        check(Connect.pluginsText("Composio managed sign-in") == "Mexerica Plugins managed sign-in", "the provider is never named")
        check(Connect.pluginsText("connect.composio.dev") == "connect.composio.dev", "a host stays")
        let services = Connect.parseServices(json(#"{"items":[{"slug":"notion","name":"Notion","description":"d","authState":"composio_managed"},{"slug":"BAD","name":"x","description":"d","authState":"composio_managed"},{"slug":"x","name":"x","description":"d","authState":"other"}]}"#))
        check(services == notion, "only valid services are read")
        let connections = Connect.parseConnections(json(#"{"version":1,"connections":[{"id":"c1","toolkit":"notion","serviceName":"Notion","status":"active","displayName":"Work","name":"Work","number":null},{"id":"c2","toolkit":"notion","serviceName":"Notion","status":"weird","displayName":"x"}]}"#))
        check(connections?.map(\.id) == ["c1"], "only valid connections are read")
        check(Connect.parseConnections(json(#"{"version":2,"connections":[]}"#)) == nil, "another list version is none")

        // The sign-in link: https on the provider's page only.
        check(Connect.isConnectLink(URL(string: "https://connect.composio.dev/link/abc")!), "the provider's page opens")
        check(!Connect.isConnectLink(URL(string: "http://connect.composio.dev/link/abc")!), "http does not open")
        check(!Connect.isConnectLink(URL(string: "https://evil.example/link")!), "another host does not open")
        check(!Connect.isConnectLink(URL(string: "https://u:p@connect.composio.dev/x")!), "credentials in the link do not open")
        check(!Connect.isConnectLink(URL(string: "https://connect.composio.dev:8443/x")!), "a port does not open")
        check(!Connect.isConnectLink(URL(string: "mexerica://composio-connection?state=s")!), "an app link does not open")

        // The return: routed by state, so another flow's return never finishes this card.
        check(Connect.route(URL(string: "mexerica://composio-connection?state=s1&code=c1")!, state: "s1") == .code("c1"), "this flow's code")
        check(Connect.route(URL(string: "mexerica://composio-connection?state=s2&code=c2")!, state: "s1") == .foreign, "another flow's code is not this card's")
        check(Connect.route(URL(string: "mexerica://composio-connection?code=c1")!, state: "s1") == .foreign, "no state is not this card's")
        check(Connect.route(URL(string: "mexerica://composio-connection?error=composio_connection_not_found")!, state: "s1") == .foreign, "a stateless error is not this card's")
        check(Connect.route(URL(string: "mexerica://other-callback?state=s1&code=c1")!, state: "s1") == .foreign, "another host is not this card's")
        check(Connect.route(URL(string: "nuphos://composio-connection?state=s1&code=c1")!, state: "s1") == .foreign, "another scheme is not this card's")
        check(Connect.route(URL(string: "mexerica://composio-connection?state=s1&error=access_denied")!, state: "s1") == .error("access_denied"), "this flow's error")
        check(Connect.route(URL(string: "mexerica://composio-connection?state=s1")!, state: "s1") == .error("missing_code"), "no code is an error")
        check(Connect.route(URL(string: "mexerica://composio-connection?state=&code=c")!, state: "") == .foreign, "an empty state matches nothing")
        check(Connect.connectError("composio_identity_mismatch") == .otherAccount, "another account")
        check(Connect.connectError("access_denied") == .cancelled, "cancelled")
        check(Connect.connectError("anything") == .failed && Connect.connectError(nil) == .failed, "anything else failed")

        // Bots: only the person's own, the chat's Bot first and alone chosen.
        let rows = [
            Connect.BotRow(sessionId: "bot-b", title: "B"),
            Connect.BotRow(sessionId: "shared", title: "Shared", isOwner: false),
            Connect.BotRow(sessionId: "task", title: "Task", isBot: false),
            Connect.BotRow(sessionId: "sub", title: "Sub", parentSessionId: "bot-b"),
            Connect.BotRow(sessionId: "follows", title: "Follows", credentialSource: "bot-a"),
            Connect.BotRow(sessionId: "run", title: "Run", triggerRun: true),
            Connect.BotRow(sessionId: "bot-a", title: "A"),
        ]
        let chosen = Connect.bots(rows, sessionId: "bot-a")
        check(chosen.bots.map(\.id) == ["bot-a", "bot-b"], "only own Bots, this chat's first: \(chosen.bots.map(\.id))")
        check(chosen.thisBot == "bot-a", "this chat's Bot is chosen")
        check(Connect.bots(rows, sessionId: "follows").thisBot == "bot-a", "a Task under a Bot chooses that Bot")
        check(Connect.bots(rows, sessionId: "shared").thisBot == nil, "someone else's Bot is never chosen")
        check(Connect.bots(rows, sessionId: "shared").bots.map(\.id) == ["bot-b", "bot-a"], "the list stays without a chat Bot")

        // Policies and the answer read as the server writes them.
        check(Connect.parsePolicies(json(#"{"version":1,"connections":[{"connection":"composio:x","applicableEffects":["read","bogus"],"policy":{"revision":1}}]}"#)) == nil,
              "an unknown effect refuses the permissions")
        let answered = Connect.parseAnswered(json(#"{"connection":"composio:0123456789abcdef01234567","bots":["bot-a"],"forThisBot":true}"#))
        check(answered == .init(connection: "composio:0123456789abcdef01234567", bots: ["bot-a"], forThisBot: true), "the server's answer")
        check(Connect.parseAnswered(json(#"{"connection":"composio:xyz","bots":[],"forThisBot":true}"#)) == nil, "a bad key is refused")
        check(Connect.parseAnswered(json(#"{"connection":"composio:0123456789abcdef01234567","bots":[1],"forThisBot":true}"#)) == nil, "bad bots are refused")

        // Finishing.
        let connection = Connect.Connection(id: "0123456789abcdef01234567", toolkit: "notion", serviceName: "Notion", status: "active",
                                            displayName: "Notion 1", name: nil)
        let key = Connect.connectionKey(connection.id)
        func entry(_ effects: [String], _ revision: Int = 3) -> [Connect.PolicyEntry] {
            [.init(connection: key, applicableEffects: effects, revision: revision)]
        }
        func run(_ server: FakeServer, bots: [String], name: String = "Notion 1", effects: [String] = ["read", "create", "edit"]) async -> Connect.FinishResult? {
            try? await Connect.finish(server: server, teamId: "t", sessionId: "s", requestId: "r", connection: connection,
                                      name: name, botIds: bots, effects: effects)
        }

        var server = FakeServer()
        server.policies = ["bot-a": entry(["read", "create", "edit", "delete"]), "bot-b": []]
        check(await run(server, bots: ["bot-a", "bot-b"]) == .refused, "a Bot without the connection refuses")
        check(server.written.isEmpty && server.answers.isEmpty && server.renamed.isEmpty, "a refusal writes nothing")

        server = FakeServer()
        server.policies = ["bot-a": entry(["read", "create", "edit", "delete"]), "bot-b": entry(["delete"])]
        check(await run(server, bots: ["bot-a", "bot-b"]) == .refused, "a Bot that may do none of the chosen refuses")
        check(server.written.isEmpty, "nothing enabled")

        server = FakeServer()
        server.policies = ["bot-a": entry(["read", "create", "edit", "delete"], 3), "bot-b": entry(["read"], 7)]
        server.names = [.init(id: connection.id, displayName: "Notion 1", revision: 2, editable: true)]
        let result = await run(server, bots: ["bot-a", "bot-b"], name: "  Work  ")
        check(result == .answered(.init(connection: key, bots: ["bot-a", "bot-b"], forThisBot: true)), "it answers what the server confirmed")
        check(server.renamed.count == 1 && server.renamed[0] == (connection.id, "Work", 2), "renamed, trimmed, at its revision")
        check(server.written.count == 2 && server.written[0] == ("bot-a", ["read", "create", "edit"], 3)
              && server.written[1] == ("bot-b", ["read"], 7), "each Bot gets only what it can do, at its revision")
        check(server.answers == [.init(sessionId: "s", requestId: "r", connection: key, botIds: ["bot-a", "bot-b"])], "the answer names the request")

        server = FakeServer()
        server.policies = ["bot-a": entry(["read"])]
        server.names = [.init(id: connection.id, displayName: "Notion 1", revision: 2, editable: false)]
        _ = await run(server, bots: ["bot-a"], name: "Work")
        check(server.renamed.isEmpty, "a name that is not editable stays")
        server = FakeServer()
        server.policies = ["bot-a": entry(["read"])]
        server.names = [.init(id: connection.id, displayName: "Notion 1", revision: 2, editable: true)]
        _ = await run(server, bots: ["bot-a"], name: "Notion 1")
        check(server.renamed.isEmpty, "the suggested name is not renamed")

        server = FakeServer()
        server.policies = ["bot-a": entry(["read"]), "bot-b": entry(["read"])]
        server.failWriteAfter = 1
        check(await run(server, bots: ["bot-a", "bot-b"]) == .saved(1), "a failure after one Bot counts it")
        server = FakeServer()
        server.policies = ["bot-a": entry(["read"]), "bot-b": entry(["read"])]
        server.failAnswer = true
        check(await run(server, bots: ["bot-a", "bot-b"]) == .saved(2), "a failed answer counts both Bots")
        server = FakeServer()
        server.policies = ["bot-a": entry(["read"])]
        server.failWriteAfter = 0
        check(await run(server, bots: ["bot-a"]) == nil, "a failure before any Bot throws")

        server = FakeServer()
        check(await run(server, bots: []) == .answered(.init(connection: key, bots: [], forThisBot: false)), "no Bots still answers")

        // The own-MCP-server step: a card naming no service, once the server selects MCP servers (version 3).
        let ready = Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":3}"#))
        let cardOnly = Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":2}"#))
        check(!Connect.mcpReady(cardOnly) && Connect.mcpReady(ready), "the MCP step needs version 3")
        check(Connect.mode(Connect.Card(), capabilities: cardOnly, services: [], sameTeam: true) == nil,
              "with version 2, {} stays the plain question")
        let notionService = Connect.Service(slug: "notion", name: "Notion", authState: "composio_managed")
        check(Connect.mode(Connect.parseCard(category: "preference", mexericaConnect: json("{}")), capabilities: ready, services: [],
                           sameTeam: true) == .ownServer, "{} opens the own-server step")
        check(Connect.mode(Connect.Card(), capabilities: Connect.Capabilities.none, services: [], sameTeam: true) == nil, "an older server keeps the plain question")
        check(Connect.mode(Connect.Card(), capabilities: ready, services: [], sameTeam: false) == nil, "another team keeps the plain question")
        check(Connect.mode(nil, capabilities: ready, services: [], sameTeam: true) == nil, "no card, no step")
        check(Connect.mode(Connect.Card(service: "notion"), capabilities: ready, services: [notionService], sameTeam: true) == .service(notionService),
              "a catalog service keeps its card")
        check(Connect.mode(Connect.Card(service: "notion"), capabilities: ready, services: [], sameTeam: true) == nil,
              "a service missing from the catalog keeps the plain question")
        check(Connect.mode(Connect.Card(service: "notion"), capabilities: cardOnly, services: [notionService], sameTeam: true)
              == .service(notionService), "a service card still draws with version 2")
        check(Connect.mcpConnectionKey("abcdef0123456789abcdef01") == "mcp:abcdef0123456789abcdef01", "the MCP connection key")
        let mcpId = "abcdef0123456789abcdef01"
        let profile = String(repeating: "0a", count: 32)
        check(Connect.isMcpConnection(of: mcpId, "mcp:\(mcpId)") && Connect.isMcpConnection(of: mcpId, "mcp:\(mcpId):\(profile)"),
              "a server's row, by id or with its profile version")
        check(!Connect.isMcpConnection(of: mcpId, "mcp:\(mcpId)ff") && !Connect.isMcpConnection(of: mcpId, "composio:\(mcpId)"),
              "another row is not this server's")
        check(Connect.parseAnswered(json(#"{"connection":"mcp:abcdef0123456789abcdef01:\#(profile)","bots":[],"forThisBot":false}"#))?.connection
              == "mcp:\(mcpId):\(profile)", "an answer names the server with its profile version")
        check(Connect.parseAnswered(json(#"{"connection":"mcp:abcdef0123456789abcdef01:xyz","bots":[],"forThisBot":false}"#)) == nil,
              "a bad profile version is refused")
        check(Connect.parseAnswered(json(#"{"connection":"composio:abcdef0123456789abcdef01:\#(profile)","bots":[],"forThisBot":false}"#)) == nil,
              "only an MCP key has a profile version")
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        func body(_ write: Connect.PolicyWrite) -> String { String(data: try! encoder.encode(write), encoding: .utf8)! }
        check(body(.all(revision: 4)) == #"{"confirmAllActions":true,"mode":"all","revision":4}"#, "all actions, with consent")
        check(body(.selected(effects: ["read"], revision: 2)) == #"{"effects":["read"],"mode":"selected","revision":2}"#, "chosen effects")

        let listed = Connect.parseMcpServers(json(#"{"mcpServers":[{"id":"abcdef0123456789abcdef01","name":"Homelab","url":"https://mcp.example.com/mcp","headers":["Authorization"]},{"id":"bad","name":"X","url":"https://x"}]}"#))
        check(listed == [.init(id: "abcdef0123456789abcdef01", name: "Homelab", url: "https://mcp.example.com/mcp", headers: ["Authorization"])],
              "the list keeps the rows it can read")
        check(Connect.parseMcpServers(json(#"{"servers":[]}"#)) == nil, "an unknown shape is refused")

        check(Connect.mcpAccess(isAdministrator: true) == .admin && Connect.mcpAccess(isAdministrator: false) == .adminOnly
              && Connect.mcpAccess(isAdministrator: nil) == .unknown, "who may add a server")

        func draft(_ url: String = "https://mcp.example.com/mcp", headers: [(String, String)] = []) -> Connect.McpDraft {
            Connect.McpDraft(name: " Homelab ", url: url, headers: headers.map { Connect.McpHeader(name: $0.0, value: $0.1) })
        }
        check(draft().input?.name == "Homelab", "the name is trimmed")
        for name in ["Example Tools", "_start", "-start", "my.mcp", "á", "a\nb", "nuphos-tools",
                     "NUPHOS-CREDENTIALS_main", String(repeating: "a", count: 65)] {
            check(Connect.McpDraft(name: name, url: draft().url).input == nil, "invalid or reserved server name")
        }
        for name in ["example-tools", "3_my-tools", String(repeating: "a", count: 64)] {
            check(Connect.McpDraft(name: name, url: draft().url).input?.headers.isEmpty == true,
                  "valid server name without headers")
        }
        for url in ["http://mcp.example.com/mcp", "https://", "mcp.example.com", "https://u:p@mcp.example.com/mcp",
                    "https://mcp.example.com/mcp?token=x", "https://mcp.example.com/mcp#x", "ftp://mcp.example.com"] {
            check(draft(url).input == nil, "refuses \(url)")
        }
        check(Connect.McpDraft(name: "  ", url: "https://mcp.example.com").input == nil, "a name is needed")
        check(draft(headers: (1...11).map { ("X-\($0)", "v") }).input == nil, "at most 10 headers")
        check(draft(headers: (1...10).map { ("X-\($0)", "v") }).input?.headers.count == 10, "10 headers are fine")
        check(draft(headers: [("Content-Type", "v")]).input == nil, "a reserved header is refused")
        check(draft(headers: [("X-Key", "a\r\nb")]).input == nil, "a value with a newline is refused")
        check(draft(headers: [("X Key", "v")]).input == nil, "a bad header name is refused")
        check(draft(headers: [("X-Key", "")]).input == nil, "a header without a value is refused")
        check(draft(headers: [("X-Key", String(repeating: "🟠", count: 2049))]).input == nil, "header limit uses UTF-16")
        check(draft(headers: [("X-Key", "a"), ("x-key", "b")]).input == nil, "a duplicate header is refused")
        check(draft(headers: [("", ""), ("X-Key", "a")]).input?.headers.map(\.name) == ["X-Key"], "an empty row is left out")

        // A non-administrator lists and adds nothing.
        server = FakeServer()
        let input = Connect.McpServerInput(name: "Homelab", url: "https://mcp.example.com/mcp", headers: [])
        for access in [Connect.McpAccess.adminOnly, .unknown] {
            check((try? await Connect.mcpServers(server: server, teamId: "t", access: access)) == [], "no listing without the role")
            check((try? await Connect.addMcpServer(server: server, teamId: "t", access: access, input)) == .some(nil), "no add without the role")
        }
        check(server.requests.isEmpty && server.added.isEmpty, "a non-administrator sends nothing")

        // Picking a server reads how a Bot's permissions name it.
        let homelab = Connect.McpServer(id: mcpId, name: "Homelab", url: "https://mcp.example.com/mcp", headers: [])
        server = FakeServer()
        server.policies = ["bot-a": [.init(connection: "mcp:\(mcpId):\(profile)", applicableEffects: [], revision: 5),
                                     .init(connection: "composio:\(mcpId)", applicableEffects: ["read"], revision: 1)]]
        check((try? await Connect.chooseMcp(server: server, teamId: "t", homelab, reader: "bot-a"))
              == .some(.init(server: homelab, key: "mcp:\(mcpId):\(profile)", unclassified: true)), "the key with its profile version")
        server.policies = ["bot-a": [.init(connection: "mcp:ffffff0123456789abcdef01", applicableEffects: ["read"], revision: 1)]]
        check((try? await Connect.chooseMcp(server: server, teamId: "t", homelab, reader: "bot-a")) == .some(nil),
              "a server the permissions do not list cannot be enabled from the chat")
        server = FakeServer()
        check((try? await Connect.chooseMcp(server: server, teamId: "t", homelab, reader: nil)) == .some(nil) && server.requests.isEmpty,
              "with no Bot to read, the key is not guessed: it cannot be enabled from the chat")

        // A server whose actions are not classified: all of them, only with consent.
        let unclassifiedKey = "mcp:\(mcpId):\(profile)"
        func unclassifiedServer() -> FakeServer {
            let fake = FakeServer()
            fake.policies = ["bot-a": [.init(connection: unclassifiedKey, applicableEffects: [], revision: 5)],
                             "bot-b": [.init(connection: unclassifiedKey, applicableEffects: [], revision: 6)]]
            return fake
        }
        server = unclassifiedServer()
        check((try? await Connect.enableAndAnswer(server: server, teamId: "t", sessionId: "s", requestId: "r", key: unclassifiedKey,
                                                  botIds: ["bot-a", "bot-b"], effects: Connect.effects)) == .refused,
              "no consent, no permission")
        check(server.written.isEmpty && server.answers.isEmpty, "without consent nothing is written")
        server = unclassifiedServer()
        check((try? await Connect.enableAndAnswer(server: server, teamId: "t", sessionId: "s", requestId: "r", key: unclassifiedKey,
                                                  botIds: ["bot-a", "bot-b"], effects: [], allActions: true))
              == .answered(.init(connection: unclassifiedKey, bots: ["bot-a", "bot-b"], forThisBot: true)), "consent enables it")
        check(server.policyWrites == [.all(revision: 5), .all(revision: 6)] && server.connections == [unclassifiedKey, unclassifiedKey],
              "every action, at each Bot's revision, under the key the permissions name")
        check(server.answers.map(\.connection) == [unclassifiedKey], "the answer names the same key")
        server = FakeServer()
        server.policies = ["bot-a": [.init(connection: unclassifiedKey, applicableEffects: ["read", "create"], revision: 2)]]
        _ = try? await Connect.enableAndAnswer(server: server, teamId: "t", sessionId: "s", requestId: "r", key: unclassifiedKey,
                                               botIds: ["bot-a"], effects: ["read"], allActions: true)
        check(server.policyWrites == [.selected(effects: ["read"], revision: 2)], "classified actions keep the chosen effects")

        // An administrator adds a server; the header value goes only in its create call.
        let marker = "MARKER-7f3a9c-secret-value"
        server = FakeServer()
        let mcpKey = "mcp:\(mcpId):\(profile)"
        server.policies = ["bot-a": [.init(connection: mcpKey, applicableEffects: Connect.effects, revision: 4)]]
        var form = draft(headers: [("Authorization", "Bearer \(marker)")])
        let taken = form.take()
        check(form.headers.map(\.value) == [""] && form.headers.map(\.name) == ["Authorization"], "sending clears the value from the form")
        check(!String(describing: form).contains(marker), "nothing of the value stays in the form")
        let created = try? await Connect.addMcpServer(server: server, teamId: "t", access: .admin, taken!)
        let choice = try? await Connect.chooseMcp(server: server, teamId: "t", created!, reader: "bot-a")
        let finished = try? await Connect.enableAndAnswer(server: server, teamId: "t", sessionId: "s", requestId: "r",
                                                          key: choice!.key, botIds: ["bot-a"], effects: Connect.defaultEffects,
                                                          allActions: choice!.unclassified)
        check(finished == .answered(.init(connection: mcpKey, bots: ["bot-a"], forThisBot: true)), "the card answers with the server's key")
        check(server.connections == [mcpKey] && server.answers.map(\.connection) == [mcpKey], "the Bot is enabled under that key")
        let carrying = server.requests.filter { $0.sent.contains(marker) || $0.call.contains(marker) }
        check(carrying.count == 1 && carrying[0].call == "POST mcp-servers", "the value is only in the create call")
        check(server.requests.map { $0.call.components(separatedBy: " ").prefix(2).joined(separator: " ") }
              == ["POST mcp-servers", "GET policies", "GET policies", "PUT policy", "POST chat-answer"], "the calls, in order")
        check(!server.requests.contains { $0.sent.contains("mcpServerIds") || $0.call.contains("mcpServerIds") },
              "the app never writes a Bot's MCP server selection")
        check(!String(describing: created as Any).contains(marker) && !String(describing: choice as Any).contains(marker)
              && !String(describing: finished as Any).contains(marker) && !String(describing: form).contains(marker),
              "the card's final state holds no value")

        // More Bots than one answer names: refused before anything is read or enabled.
        let many = (1...21).map { "bot-\($0)" }
        server = FakeServer()
        server.policies = Dictionary(uniqueKeysWithValues: many.map { ($0, entry(["read"])) })
        check(await run(server, bots: many) == .tooManyBots, "21 Bots are refused")
        check(server.written.isEmpty && server.answers.isEmpty && server.asked == 0, "21 Bots enable nothing")
        server = FakeServer()
        server.policies = Dictionary(uniqueKeysWithValues: many.map { ($0, entry(["read"])) })
        check(await run(server, bots: Array(many.prefix(20)))
              == .answered(.init(connection: key, bots: Array(many.prefix(20)), forThisBot: false)), "20 Bots are fine")
        server = FakeServer()
        check((try? await Connect.enableAndAnswer(server: server, teamId: "t", sessionId: "s", requestId: "r",
                                                  key: Connect.mcpConnectionKey("abcdef0123456789abcdef01"), botIds: many,
                                                  effects: ["read"])) == .tooManyBots && server.requests.isEmpty,
              "21 Bots are refused for an MCP server too, before any call")
        check(Connect.toggle("bot-21", in: Array(many.prefix(20))).count == 20, "a 21st Bot stays unchecked")
        check(Connect.toggle("bot-1", in: Array(many.prefix(20))).count == 19, "a Bot still unchecks at the limit")
        check(Connect.toggle("bot-x", in: ["bot-a"]) == ["bot-a", "bot-x"], "a Bot checks under the limit")

        // A revision outside Int is refused, not a crash.
        check(Connect.parsePolicies(json(#"{"version":1,"connections":[{"connection":"composio:x","applicableEffects":["read"],"policy":{"revision":1e300}}]}"#)) == nil,
              "a huge policy revision is refused")
        check(Connect.parsePolicies(json(#"{"version":1,"connections":[{"connection":"composio:x","applicableEffects":["read"],"policy":{"revision":1.5}}]}"#)) == nil,
              "a fractional policy revision is refused")
        check(Connect.parseNames(json(#"{"version":1,"connections":[{"id":"a","displayName":"A","revision":1e300,"editable":true},{"id":"b","displayName":"B","revision":2,"editable":true}]}"#))
              == [.init(id: "b", displayName: "B", revision: 2, editable: true)], "a huge name revision drops its row")

        // While the app asks the server, a card it may draw waits; the plain answers never show first.
        let asks = Connect.Card(service: "notion")
        check(Connect.display(asks, sameTeam: true, decision: .pending) == .loading, "a card waits while the server is asked")
        check(Connect.display(asks, sameTeam: true, decision: .plain) == .plain, "a refused card is the plain question")
        check(Connect.display(asks, sameTeam: true, decision: .card(.service(notionService))) == .card(.service(notionService)), "the card")
        check(Connect.display(asks, sameTeam: false, decision: .pending) == .plain, "another team's question does not wait")
        check(Connect.display(nil, sameTeam: true, decision: .pending) == .plain, "a plain question does not wait")
        check(Connect.display(Connect.Card(), sameTeam: true, decision: .pending) == .loading, "a card naming nothing waits for its own-server step")
        check(Connect.display(Connect.Card(), sameTeam: true, decision: .card(.ownServer)) == .card(.ownServer), "the own-server step")

        // The Inbox draws the same question through its own view: it takes the same hook.
        let inboxView = (try? String(contentsOfFile: "nuphos-ios/Views/Home/InboxQuestionView.swift", encoding: .utf8)) ?? ""
        check(inboxView.contains(".mexericaChatConnect(inbox: inbox, question: question)"), "the Inbox question goes through the card")

        print("MexericaChatConnectTests passed")
    }
}
