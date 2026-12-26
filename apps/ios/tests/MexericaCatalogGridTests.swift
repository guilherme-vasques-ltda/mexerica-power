import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private typealias Connect = MexericaChatConnect
private typealias Catalog = MexericaCatalog
private typealias Grid = MexericaCatalogGrid

/// A server one version behind: it announces `body` and nothing else.
private final class OlderServer: Catalog.Server {
    let body: String
    var calls: [String] = []
    init(_ body: String) { self.body = body }

    func capabilities() async -> Connect.Capabilities { calls.append("capabilities"); return Connect.parseCapabilities(JSONValue.parse(body)) }
    func services(query: String, cursor: String?) async throws -> Catalog.Page? { calls.append("services"); return nil }
    func catalogConnections(teamId: String) async throws -> [Connect.Connection]? { calls.append("connections"); return [] }
    func start(teamId: String, toolkit: String, route: String, reconnect: String?) async throws -> (state: String, url: URL) { throw URLError(.badURL) }
    func complete(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection { throw URLError(.badURL) }
    func remove(teamId: String, id: String) async throws {}
    func names(service: String) async throws -> [Connect.NamedConnection]? { nil }
    func setName(service: String, id: String, name: String?, revision: Int) async throws {}
    func errorCode(_ error: Error) -> String? { nil }
}

private func entry(_ slug: String, _ name: String? = nil, auth: String = "composio_managed") -> Catalog.Entry {
    Catalog.Entry(slug: slug, name: name ?? slug.prefix(1).uppercased() + slug.dropFirst(), description: "An English description from the catalog.",
                  authState: auth, logoURL: URL(string: "https://logos.example/\(slug).svg"))
}

private func account(_ id: String, _ toolkit: String, status: String = "active") -> Catalog.Row {
    let connection = Connect.Connection(id: id, toolkit: toolkit, serviceName: toolkit.prefix(1).uppercased() + toolkit.dropFirst(),
                                        status: status, displayName: "\(toolkit) \(id)", name: nil)
    return Catalog.Row(connection: connection, label: "\(toolkit) \(id)", named: nil, reconnectRoute: "start")
}

/// The keys `source` passes to `String(localized:)` as plain text, interpolations as Xcode writes them.
private func localizedKeys(_ source: String) -> [String] {
    let pattern = try! NSRegularExpression(pattern: #"String\(localized: "((?:[^"\\]|\\.)*)"\)"#)
    return pattern.matches(in: source, range: NSRange(source.startIndex..., in: source)).map { match in
        let raw = String(source[Range(match.range(at: 1), in: source)!])
        return raw.replacingOccurrences(of: #"\\\([^)]*\)"#, with: "%lld", options: .regularExpression)
    }
}

@main
enum MexericaCatalogGridTests {
    static func main() async {
        let arguments = CommandLine.arguments

        // Services sit in their category, the rest in "More services".
        check(Grid.place("outlook") == .native(.email), "Outlook is with messages")
        check(Grid.place("clickup") == .native(.projectManagement), "ClickUp is with projects")
        check(Grid.place("dropbox") == .native(.document), "Dropbox is with documents")
        check(Grid.place("canva") == .native(.design), "Canva is with design")
        check(Grid.place("zoom") == .meetings, "Zoom is with meetings")
        check(Grid.place("hubspot") == .sales, "HubSpot is with sales")
        check(Grid.place("exa") == .research, "Exa is with search")
        check(Grid.place("bitbucket") == .native(.sourceControl), "Bitbucket is with code")
        check(Grid.place("datadog") == .native(.observability), "Datadog is with monitoring")
        check(Grid.place("gmail") == .native(.email), "Gmail is with messages, as no native card has it")
        check(Grid.place("sentry") == .native(.observability), "Sentry sits where its native card is")
        check(Grid.place("some_new_service") == nil, "an unknown service has no place")
        check(Grid.cards(services: [entry("twitter", auth: "needs_setup"), entry("snowflake", auth: "needs_setup")], rows: [], query: "").isEmpty
              && Grid.cards(services: [entry("twitter", auth: "needs_setup")], rows: [], query: "twit").isEmpty,
              "no card, in the list or the search, for a service that needs setup")
        let placed = Grid.cards(services: [entry("zoom"), entry("some_new_service")], rows: [], query: "")
        check(Dictionary(uniqueKeysWithValues: placed.map { ($0.slug, $0.place) }) == ["zoom": .meetings, "some_new_service": .more],
              "an unknown service goes to More services")

        // The server's filing wins; the table is for a server that sends none (MEP-534).
        func filed(_ slug: String, _ category: String?) -> Catalog.Entry {
            var e = entry(slug); e.category = category; return e
        }
        let byServer = Grid.cards(services: [filed("linkedin", "social"), filed("hubspot", "finance"), filed("zoom", nil), filed("quantum", "nonsense"),
                                             filed("postgres_x", "databases")], rows: [], query: "")
        check(Dictionary(uniqueKeysWithValues: byServer.map { ($0.slug, $0.place) })
              == ["linkedin": .social, "hubspot": .finance, "zoom": .meetings, "quantum": .more, "postgres_x": .research],
              "a service sits where the server files it, else by the table, else in More services")
        let categoryPage = Catalog.parsePage(JSONValue.parse(#"{"items":[{"slug":"reddit","name":"Reddit","description":"d","authState":"composio_managed","category":"social"}]}"#))
        check(categoryPage.items.first?.category == "social", "the page keeps the server's category")
        for id in ["messaging", "project-management", "document", "design", "source-control", "infrastructure", "observability", "databases",
                   "meetings", "sales", "research", "social", "media", "maps", "finance", "ai"] {
            check(Grid.place(serverCategory: id) != nil, "\(id) has a place")
        }
        check(Grid.place(serverCategory: "nonsense") == nil && Grid.place(serverCategory: nil) == nil, "an unknown id has no place")

        // Our categories follow the native ones, in order; off, the list is the native one.
        let native = Connector.Category.allCases.map(Grid.Place.native)
        check(Grid.order(enabled: false) == native, "the catalog off leaves the native order")
        let order = Grid.order(enabled: true)
        check(order.filter { if case .native = $0 { true } else { false } } == native, "the native categories keep their order")
        check(order.firstIndex(of: .native(.projectManagement))! + 1 == order.firstIndex(of: .meetings)!, "meetings follow projects")
        check(order.firstIndex(of: .native(.document))! + 1 == order.firstIndex(of: .sales)!, "sales follow documents")
        check(order.firstIndex(of: .native(.design))! + 1 == order.firstIndex(of: .research)!, "search follows design")
        check(order.firstIndex(of: .native(.email))! + 1 == order.firstIndex(of: .social)!, "social media follows messages")
        check(order.firstIndex(of: .sales)! + 1 == order.firstIndex(of: .finance)!, "finance follows sales")
        check(Array(order[(order.firstIndex(of: .native(.design))! + 1)...].prefix(4)) == [.research, .media, .maps, .ai], "search, media, maps and AI follow design")
        check(!order.contains(.more), "More services is drawn apart, last")
        check(Grid.title(.more, enabled: true) == "More services" && !Grid.title(.more, enabled: true).contains("Plugins"),
              "More services carries no catalog name")
        check(Grid.title(.native(.document), enabled: true) == "Docs & knowledge" && Grid.title(.native(.email), enabled: true) == "Communication"
              && Grid.title(.native(.infrastructure), enabled: true) == "Cloud" && Grid.title(.native(.observability), enabled: true) == "Monitoring",
              "the native categories take Desktop's names")
        for category in Connector.Category.allCases {
            check(Grid.title(.native(category), enabled: false) == category.title, "the catalog off keeps the native title of \(category)")
        }

        // A service with a native card is listed once; own-step and query services stay off the list.
        let services = ["github", "linear", "notion", "sentry", "posthog", "brave_search", "context7_mcp", "hubspot", "dropbox"].map { entry($0) }
            + [entry("airtable", auth: "needs_setup"), entry("hubspot")]
        check(Grid.cards(services: services, rows: [], query: "").map(\.slug) == ["dropbox", "hubspot"], "each service is listed once")

        // Sentry and PostHog accounts share one card each; a native service keeps its native name and category.
        let accounts = [account("a", "sentry"), account("b", "sentry"), account("c", "posthog"), account("d", "github"), account("e", "zoom")]
        let cards = Grid.cards(services: [entry("sentry"), entry("zoom")], rows: accounts, query: "")
        check(cards.map(\.slug).sorted() == ["github", "posthog", "sentry", "zoom"], "one card per service")
        let sentry = cards.first { $0.slug == "sentry" }!
        check(sentry.name == "Sentry" && sentry.nativeKey == "sentry" && sentry.place == .native(.observability) && sentry.accounts.count == 2,
              "both Sentry accounts are on the Sentry card")
        let posthog = cards.first { $0.slug == "posthog" }!
        check(posthog.accounts.count == 1 && posthog.place == .native(.observability), "PostHog has one card, with monitoring")
        let github = cards.first { $0.slug == "github" }!
        check(github.name == "GitHub" && github.place == .native(.sourceControl), "GitHub keeps its native name and category")
        check(cards.first { $0.slug == "zoom" }!.accounts.count == 1, "Zoom's account is on its card")

        // The catalog's https logo; anything else is no logo, and the initial is the fallback.
        check(Grid.cards(services: [entry("zoom")], rows: [account("a", "zoom")], query: "").first?.logoURL?.absoluteString
              == "https://logos.example/zoom.svg", "a card keeps the catalog's https logo")
        let parsed = Catalog.parsePage(JSONValue.parse(#"{"items":[{"slug":"zoom","name":"Zoom","description":"x","authState":"composio_managed","logoUrl":"http://insecure.example/z.png"},{"slug":"miro","name":"Miro","description":"x","authState":"composio_managed","logoUrl":"https://user:pw@logos.example/m.png"},{"slug":"canva","name":"Canva","description":"x","authState":"composio_managed","logoUrl":"https://logos.example/c.png"}]}"#))
        check(parsed.items.map(\.logoURL?.absoluteString) == [nil, nil, "https://logos.example/c.png"], "only a plain https logo is kept")
        check(Grid.initialHue("Zoom") == Grid.initialHue("Zoom") && (0..<1).contains(Grid.initialHue("Zoom")), "a steady hue per name")

        // The text is ours or the category's, never the catalog's.
        check(Grid.line("hubspot", .sales) == "Contacts, deals and marketing.", "our words for HubSpot")
        check(Grid.line("mailchimp", .sales) == "Customers and sales.", "the category's words for Mailchimp")
        check(Grid.line("exa", .research) == "Web search and data.", "the category's words for Exa")
        check(Grid.line("some_new_service", .more) == "One more service your Bots can use.", "an unknown service still has a line")
        for card in Grid.cards(services: services, rows: accounts, query: "") {
            check(!Grid.line(card.slug, card.place).contains("English description"), "\(card.slug) never shows the catalog's text")
        }

        // The card says who and how many, and which button it shows.
        check(Grid.state([]).action == .connect && Grid.summary(Grid.state([])) == nil, "no account: Connect")
        let one = Grid.state([account("a", "zoom")])
        check(one == Grid.CardState(accounts: 1, needing: 0, label: "zoom a") && one.action == .manage, "one account: Manage")
        check(Grid.summary(one) == "Only me · zoom a", "one account: Only me and its name")
        let broken = Grid.state([account("a", "zoom", status: "needs_reconnect")])
        check(broken.action == .reconnect && Grid.summary(broken) == "Reconnect required · zoom a", "one broken account: Reconnect")
        let two = Grid.state([account("a", "zoom"), account("b", "zoom")])
        check(two == Grid.CardState(accounts: 2, needing: 0, label: nil) && two.action == .manage && Grid.summary(two) == "2 connections",
              "two accounts: how many")
        let needing = Grid.state([account("a", "zoom", status: "needs_reconnect"), account("b", "zoom")])
        check(needing.needing == 1 && needing.action == .reconnect && Grid.summary(needing) == "1 of 2 connections need attention",
              "an account needing attention: Reconnect")
        let plain = Connect.parseCapabilities(JSONValue.parse(#"{"composioCatalog":true,"composioConnections":true,"composioProjectConnectors":true}"#))
        check(Grid.connectRoute("zoom", plain) == "start" && Grid.connectRoute("sentry", plain) == nil && Grid.connectRoute("context7", plain) == nil,
              "only a plain sign-in connects from the list")

        // One search filters native connectors and catalog services together.
        let searched = [entry("zoom"), entry("hubspot", "HubSpot"), entry("googlemeet", "Google Meet")]
        check(Grid.cards(services: searched, rows: [], query: "google meet").map(\.slug) == ["googlemeet"], "every word must match")
        check(Grid.cards(services: searched, rows: [], query: " HUB ").map(\.slug) == ["hubspot"], "the search ignores case and spaces")
        check(Grid.cards(services: [entry("confluence")], rows: [], query: "", replaced: ["confluence"]).isEmpty,
              "an offered official Confluence takes the catalog card")
        let older = [account("a", "confluence"), account("z", "zoom")]
        check(Grid.cards(services: [entry("confluence")], rows: older, query: "", replaced: ["confluence"]).map(\.slug) == ["zoom"],
              "a Confluence account leaves no second card")
        check(Grid.older(rows: older, replaced: ["confluence"])["confluence"]?.accounts.map(\.id) == ["a"],
              "the official card leads to the older account")
        check(Grid.cards(services: [], rows: older, query: "").map(\.slug) == ["confluence", "zoom"]
              && Grid.older(rows: older, replaced: []).isEmpty, "without the official one the Plugins card stays")
        let boards = ["trello": [ConnectorBinding(connectorKey: "trello", id: "t1", label: "Test board", detail: nil)]]
        let mine = [account("b", "trello")]
        check(Grid.cards(services: [entry("trello")], rows: mine, query: "", replaced: ["trello"]).isEmpty,
              "a Trello account leaves no second card")
        let trello = Grid.older(rows: mine, replaced: ["trello"], bound: boards)["trello"]
        check(trello?.accounts.map(\.id) == ["b"] && trello?.bound.map(\.id) == ["t1"],
              "the official Trello card leads to the account and the team binding")
        let teamOnly = Grid.older(rows: [], replaced: ["trello"], bound: boards)["trello"]
        check(teamOnly.flatMap(Grid.olderSummary) == "Test board" && teamOnly.map { Grid.current($0, in: [], rows: []).bound.count } == 1,
              "a team binding alone is named and stays on the open sheet")
        check(Grid.older(rows: mine, replaced: [], bound: boards).isEmpty, "without the official one nothing moves")
        check(Grid.matches("lin", "Fixture", nil, "Linear", "linear") && !Grid.matches("zoom", "Fixture", nil, "Linear", "linear")
              && Grid.matches("", "anything"), "a native row matches by its label, detail, title or key")
        let linear = Connector.named("linear")!, jira = Connector.named("jira")!
        let mixed = Grid.items(.native(.projectManagement), native: [(linear, [ConnectorBinding(connectorKey: "linear", id: "l1", label: "Design team", detail: nil)]),
                                                                    (jira, [ConnectorBinding(connectorKey: "jira", id: "j1", label: "Support", detail: nil)])],
                               cards: Grid.cards(services: [entry("todoist"), entry("clickup", "ClickUp"), entry("zoom")], rows: [], query: ""), query: "")
        check(mixed.map(\.id) == ["catalog:clickup", "native:jira:j1", "native:linear:l1", "catalog:todoist"],
              "native and catalog rows are one block, sorted by name")
        let found = Grid.items(.native(.projectManagement), native: [(linear, [ConnectorBinding(connectorKey: "linear", id: "l1", label: "Design team", detail: nil)]),
                                                                    (jira, [ConnectorBinding(connectorKey: "jira", id: "j1", label: "Support", detail: nil)])],
                               cards: Grid.cards(services: [entry("todoist")], rows: [], query: "jira"), query: "jira")
        check(found.map(\.id) == ["native:jira:j1"], "the search narrows the native rows too")
        // The official MCP cards sit in their contract's category, sorted with the rest (MEP-1032).
        let official = MexericaOfficialMcp.known.map { MexericaOfficialMcp.Provider(id: $0.id, available: true, broadOnly: false, connection: nil) }
        let replaced = Grid.replacedByOfficial(official)
        check(replaced == ["trello", "confluence", "googlesheets"], "other official services keep their Plugins cards")
        let sheets = [account("sheet-account", "googlesheets")]
        check(Grid.cards(services: [entry("googlesheets")], rows: sheets, query: "", replaced: replaced).isEmpty
              && Grid.older(rows: sheets, replaced: replaced)["googlesheets"]?.accounts.map(\.id) == ["sheet-account"],
              "the single Sheets card keeps the existing Plugins account")
        let unavailable = MexericaOfficialMcp.Provider(id: "googlesheets", available: false, broadOnly: false, connection: nil)
        check(Grid.replacedByOfficial([unavailable]).isEmpty, "unavailable Sheets leaves the Plugins card in place")
        let sales = Grid.items(.sales, native: [], cards: Grid.cards(services: [entry("hubspot", "HubSpot")], rows: [], query: ""), query: "", official: official)
        check(sales.map(\.id) == ["official-mcp:beehiiv", "official-mcp:bling", "official-mcp:helium10", "catalog:hubspot", "official-mcp:junglescout", "official-mcp:mailchimp", "official-mcp:titanos"],
              "Titanos, Helium 10, Jungle Scout and Bling are with sales")
        check(Grid.items(.social, native: [], cards: [], query: "", official: official).map(\.id) == ["official-mcp:conty", "official-mcp:otto"],
              "Conty and Otto Doti are with social media")
        check(Grid.items(.finance, native: [], cards: [], query: "", official: official).map(\.id) == ["official-mcp:dinzo", "official-mcp:visor"],
              "Dinzo and Visor Finance are with finance")
        check(Grid.items(.media, native: [], cards: [], query: "", official: official).map(\.id) == ["official-mcp:higgsfield"], "Higgsfield is with media")
        check(Grid.items(.native(.document), native: [], cards: [], query: "", official: official).map(\.id) == ["official-mcp:confluence", "official-mcp:googlesheets", "official-mcp:tally"], "Confluence and Tally are with documents")
        check(Grid.items(.sales, native: [], cards: [], query: "jungle", official: official).map(\.id) == ["official-mcp:junglescout"], "the search finds them")
        let conty = MexericaOfficialMcp.Provider(id: "conty", available: false, broadOnly: false, connection: nil)
        check(Grid.items(.social, native: [], cards: Grid.cards(services: [entry("reddit", "Reddit")], rows: [], query: ""), query: "",
                         official: [conty] + official.filter { $0.id == "otto" }).last?.id == "official-mcp:conty",
              "one the server has not turned on comes after the ones that work")

        // An open service keeps its card when its last account goes, and follows the list while it is there.
        let gone = Grid.current(sentry, in: Grid.cards(services: [], rows: [], query: ""), rows: [])
        check(gone.slug == "sentry" && gone.name == "Sentry" && gone.accounts.isEmpty && gone.place == .native(.observability),
              "the sheet keeps the service with no account left")
        let left = Grid.current(sentry, in: [], rows: [account("a", "sentry"), account("z", "zoom")])
        check(left.accounts.map(\.id) == ["a"], "the sheet shows the accounts the service has left")
        let fresh = Grid.current(sentry, in: cards, rows: accounts)
        check(fresh == cards.first { $0.slug == "sentry" }, "the sheet follows the list's card")

        // Cards are sorted by name.
        check(Grid.cards(services: [entry("zoom"), entry("calendly"), entry("cal", "Cal.com")], rows: [], query: "").map(\.name) == ["Cal.com", "Calendly", "Zoom"],
              "cards are sorted by name")

        // A server one version behind: no catalog announced, so the list keeps its native categories and nothing else.
        for body in ["{}", #"{"composioCatalog":true}"#] {
            let server = OlderServer(body)
            let loaded = try? await Catalog.load(server: server, teamId: "t1")
            check(loaded == .unavailable && server.calls == ["capabilities"], "an older server (\(body)) turns the catalog off without other calls")
        }

        // Every word is in the string catalog, in every language, never naming the vendor.
        if arguments.count > 2 {
            let source = try! String(contentsOfFile: arguments[1], encoding: .utf8)
            let catalog = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: arguments[2]))) as! [String: Any]
            let strings = catalog["strings"] as! [String: [String: Any]]
            let languages: Set = ["zh-Hant", "zh-Hans", "ja", "ko", "th", "id", "es", "pt-BR", "fr"]
            let keys = localizedKeys(source)
            check(keys.count > 40, "the grid's words were read")
            for key in keys {
                guard let entry = strings[key] else { check(false, "\"\(key)\" is not in the string catalog"); continue }
                let localizations = entry["localizations"] as? [String: [String: Any]] ?? [:]
                check(languages.isSubset(of: localizations.keys), "\"\(key)\" is missing a language")
                for (language, value) in localizations {
                    let text = ((value["stringUnit"] as? [String: Any])?["value"] as? String) ?? ""
                    check(!text.lowercased().contains("composio"), "\"\(key)\" in \(language) names the vendor")
                    check(text != key || ["Design", "Sales & CRM"].contains(key) || !["pt-BR", "es", "ja"].contains(language),
                          "\"\(key)\" in \(language) is still English")
                }
            }
        }

        print("MexericaCatalogGridTests passed")
    }
}
