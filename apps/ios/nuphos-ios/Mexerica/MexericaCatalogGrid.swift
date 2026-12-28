import Foundation

/// The Mexerica Plugins catalog inside the Connectors list (MEP-280), by the rules Desktop and Android apply:
/// each service sits in its category next to the native connectors, a service with a native card is listed
/// once, and the catalog's own English text is never shown. Nothing here draws, so it is tested without UIKit.
enum MexericaCatalogGrid {
    typealias Catalog = MexericaCatalog

    /// A part of the list: a native category, one of ours that follows a native one, or "More services".
    enum Place: Hashable, Sendable {
        case native(Connector.Category)
        case meetings, sales, research, social, media, maps, finance, ai, more
    }

    /// Categories the native list has no place for, each shown right after a native one.
    private static let extraAfter: [Connector.Category: [Place]] = [
        .email: [.social], .projectManagement: [.meetings], .document: [.sales, .finance],
        .design: [.research, .media, .maps, .ai],
    ]

    /// Where the server files a service, by the id it sends; nil for one this app has no place for.
    /// Databases have no native category on iOS, so they sit with the search and data services.
    static func place(serverCategory id: String?) -> Place? {
        switch id {
        case "messaging": .native(.email)
        case "project-management": .native(.projectManagement)
        case "document": .native(.document)
        case "design": .native(.design)
        case "source-control": .native(.sourceControl)
        case "infrastructure": .native(.infrastructure)
        case "observability": .native(.observability)
        case "meetings": .meetings
        case "sales": .sales
        case "research", "databases": .research
        case "social": .social
        case "media": .media
        case "maps": .maps
        case "finance": .finance
        case "ai": .ai
        default: nil
        }
    }

    private static let placeOf: [String: Place] = [
        "outlook": .native(.email), "microsoft_teams": .native(.email), "whatsapp": .native(.email),
        "telegram": .native(.email), "intercom": .native(.email), "zendesk": .native(.email),
        "clickup": .native(.projectManagement), "monday": .native(.projectManagement), "todoist": .native(.projectManagement),
        "basecamp": .native(.projectManagement), "wrike": .native(.projectManagement),
        "googlesheets": .native(.document), "googledocs": .native(.document), "googleslides": .native(.document),
        "dropbox": .native(.document), "one_drive": .native(.document), "box": .native(.document),
        "airtable": .native(.document), "confluence": .native(.document), "evernote": .native(.document), "coda": .native(.document),
        "canva": .native(.design), "miro": .native(.design),
        "zoom": .meetings, "calendly": .meetings, "googlemeet": .meetings, "cal": .meetings,
        "hubspot": .sales, "salesforce": .sales, "pipedrive": .sales, "stripe": .sales, "shopify": .sales, "mailchimp": .sales,
        "brave_search": .research, "context7": .research, "firecrawl": .research, "exa": .research,
        "bitbucket": .native(.sourceControl),
        "datadog": .native(.observability), "posthog": .native(.observability),
        // The Connectors list on iOS has no direct Google card, so these are catalog cards here.
        "gmail": .native(.email), "googlecalendar": .meetings, "googledrive": .native(.document),
    ]

    /// Catalog services the native list already has a card for (Desktop's dedupe map, on iOS's native keys).
    private static let nativeKeys: [String: String] = [
        "asana": "asana", "cloudflare": "cloudflare", "figma": "figma", "github": "github", "gitlab": "gitlab",
        "jira": "jira", "linear": "linear", "notion": "notion", "resend": "resend", "supabase": "supabase",
        "trello": "trello", "vercel": "vercel", "sentry": "sentry",
    ]

    static func nativeKey(_ slug: String) -> String? { nativeKeys[slug] }

    /// Catalog services an official connector of the same product replaces while the server offers it.
    private static let overPlugins: Set<String> = ["trello", "confluence", "googlesheets"]

    static func replacedByOfficial(_ official: [MexericaOfficialMcp.Provider]) -> Set<String> {
        Set(official.filter { $0.available && overPlugins.contains($0.id) }.map(\.id))
    }

    /// What gave its place to an official connector, by service: the person's catalog accounts and the team's
    /// bindings, which its card now leads to.
    static func older(rows: [Catalog.Row], replaced: Set<String>, bound: [String: [ConnectorBinding]] = [:]) -> [String: Card] {
        let theirs = cards(services: [], rows: rows.filter { replaced.contains($0.connection.toolkit) }, query: "")
        var older = Dictionary(uniqueKeysWithValues: theirs.map { ($0.slug, $0) })
        for slug in replaced {
            guard let team = bound[slug], !team.isEmpty else { continue }
            var card = older[slug] ?? Card(slug: slug, name: Connector.named(slug)?.title ?? slug, logoURL: nil,
                                           place: place(slug) ?? .more, nativeKey: nativeKey(slug), accounts: [])
            card.bound = team
            older[slug] = card
        }
        return older
    }

    /// The line of an official card for what it took over; a single team binding reads as its own name.
    static func olderSummary(_ card: Card) -> String? {
        if card.accounts.isEmpty, card.bound.count == 1 { return card.bound[0].label }
        let own = state(card.accounts)
        return summary(CardState(accounts: own.accounts + card.bound.count, needing: own.needing, label: own.label))
    }

    /// Where a service sits; nil sends it to "More services".
    static func place(_ slug: String) -> Place? {
        placeOf[slug] ?? nativeKey(slug).flatMap(Connector.named).map { .native($0.category) }
    }

    /// The list's parts in order, each of ours right after the native category it follows; the native ones
    /// alone when the catalog is off. "More services" is drawn last, apart.
    static func order(enabled: Bool) -> [Place] {
        Connector.Category.allCases.flatMap { category -> [Place] in
            guard enabled, let extra = extraAfter[category] else { return [.native(category)] }
            return [.native(category)] + extra
        }
    }

    // MARK: - Search

    /// Every word of `query` appears in one of `fields`.
    static func matches(_ query: String, _ fields: String?...) -> Bool {
        let words = query.lowercased().split(whereSeparator: \.isWhitespace)
        let text = fields.compactMap { $0 }.joined(separator: " ").lowercased()
        return words.allSatisfy { text.contains($0) }
    }

    // MARK: - Cards

    /// A catalog service as a card of the list, with the person's accounts on it.
    struct Card: Equatable, Identifiable, Sendable {
        let slug: String
        let name: String
        let logoURL: URL?
        let place: Place
        /// The native connector the service is, when it is one: its logo and name are the native card's.
        let nativeKey: String?
        let accounts: [Catalog.Row]
        /// The team's bindings of the service, on the card an official connector took over.
        var bound: [ConnectorBinding] = []

        var id: String { slug }
    }

    /// The cards: the services the catalog lists that the native list has no card for and a plain sign-in
    /// connects, then any service the person has accounts on (a native or own-step one included, so they
    /// stay manageable), each listed once and sorted by name.
    static func cards(services: [Catalog.Entry], rows: [Catalog.Row], query: String,
                      replaced: Set<String> = []) -> [Card] {
        var accounts: [String: [Catalog.Row]] = [:]
        for row in rows { accounts[row.connection.toolkit, default: []].append(row) }
        var logos: [String: URL] = [:]
        for entry in services where logos[entry.slug] == nil { logos[entry.slug] = entry.logoURL }
        var filed: [String: Place] = [:]
        for entry in services where filed[entry.slug] == nil {
            if let place = place(serverCategory: entry.category) { filed[entry.slug] = place }
        }
        func card(_ slug: String, _ name: String) -> Card {
            let native = nativeKey(slug)
            return Card(slug: slug, name: native.flatMap(Connector.named)?.title ?? name, logoURL: logos[slug],
                        place: filed[slug] ?? place(slug) ?? .more, nativeKey: native, accounts: accounts[slug] ?? [])
        }
        var shown = Set<String>()
        let listed = services
            .filter { Catalog.isListed($0) && nativeKey($0.slug) == nil && Catalog.canConnect($0) && shown.insert($0.slug).inserted }
            .map { card($0.slug, $0.name) }
        let connectedOnly = rows.compactMap { row -> Card? in
            guard shown.insert(row.connection.toolkit).inserted else { return nil }
            return card(row.connection.toolkit, row.connection.serviceName)
        }
        return (listed + connectedOnly)
            .filter { !replaced.contains($0.slug) && matches(query, $0.name, $0.slug) }
            .sorted { $0.name.lowercased() < $1.name.lowercased() }
    }

    /// `opened` as the list has it now; a service whose last account went keeps its card, with the accounts
    /// it has left, so its sheet still shows it and can add one again.
    static func current(_ opened: Card, in cards: [Card], rows: [Catalog.Row]) -> Card {
        cards.first { $0.slug == opened.slug }
            ?? Card(slug: opened.slug, name: opened.name, logoURL: opened.logoURL, place: opened.place, nativeKey: opened.nativeKey,
                    accounts: rows.filter { $0.connection.toolkit == opened.slug }, bound: opened.bound)
    }

    /// What a card says about its accounts, as Desktop's `catalogCardState`.
    struct CardState: Equatable, Sendable {
        enum Action: Equatable, Sendable { case connect, manage, reconnect }

        let accounts: Int
        let needing: Int
        /// The one account's name.
        let label: String?

        var action: Action {
            if accounts == 0 { return .connect }
            return needing > 0 ? .reconnect : .manage
        }
    }

    static func state(_ rows: [Catalog.Row]) -> CardState {
        CardState(accounts: rows.count, needing: rows.filter(\.needsReconnect).count, label: rows.count == 1 ? rows[0].label : nil)
    }

    /// "Only me · account" or "2 connections" once connected; nil before.
    static func summary(_ state: CardState) -> String? {
        switch state.accounts {
        case 0: return nil
        case 1:
            let who = state.needing > 0 ? String(localized: "Reconnect required") : String(localized: "Only me")
            return "\(who) · \(state.label ?? "")"
        default:
            return state.needing > 0
                ? String(localized: "\(state.needing) of \(state.accounts) connections need attention")
                : String(localized: "\(state.accounts) connections")
        }
    }

    /// Only a plain sign-in connects from the list; a service with its own steps keeps them in the chat.
    static func connectRoute(_ slug: String, _ capabilities: MexericaChatConnect.Capabilities?) -> String? {
        MexericaChatConnect.startRoute(slug, capabilities) == "start" ? "start" : nil
    }

    // MARK: - Mixed rows

    /// A row of a category: a native connector's binding or a catalog card, in one list.
    enum Item: Identifiable {
        case native(Connector, ConnectorBinding)
        case catalog(Card)
        /// An official MCP server the person signs in to on their own (MEP-1032).
        case official(MexericaOfficialMcp.Provider)

        var id: String {
            switch self {
            case .native(let connector, let binding): "native:\(connector.key):\(binding.id)"
            case .catalog(let card): "catalog:\(card.slug)"
            case .official(let provider): "official-mcp:\(provider.id)"
            }
        }

        var sortName: String {
            switch self {
            case .native(let connector, _): connector.title.lowercased()
            case .catalog(let card): card.name.lowercased()
            case .official(let provider): provider.known.name.lowercased()
            }
        }

        /// The server still has to turn it on: listed after the ones that work.
        var waiting: Bool {
            if case .official(let provider) = self { MexericaOfficialMcp.waiting(provider) } else { false }
        }
    }

    /// The bindings of `native` that match the search, and the cards placed here, mixed and sorted by name
    /// (a native connector's bindings stay in their order), the ones the server still has to turn on last.
    static func items(_ place: Place, native: [(Connector, [ConnectorBinding])], cards: [Card], query: String,
                      official: [MexericaOfficialMcp.Provider] = []) -> [Item] {
        // A team row whose service an offered official connector replaces is reached from that card.
        let replaced = replacedByOfficial(official)
        let bound = native.filter { !replaced.contains($0.0.key) }.flatMap { connector, bindings in
            bindings.filter { matches(query, $0.label, $0.detail, connector.title, connector.key) }.map { Item.native(connector, $0) }
        }
        let taken = native.filter { replaced.contains($0.0.key) }.flatMap { $0.1 }
        let placed = cards.filter { $0.place == place }.map(Item.catalog)
        let signIns = official
            .filter { provider in
                let theirs = taken.filter { $0.connectorKey == provider.id }.map { "\($0.label) \($0.detail ?? "")" }
                return self.place(serverCategory: provider.known.category) == place
                    && matches(query, provider.known.name, provider.id, theirs.joined(separator: " "))
            }
            .map(Item.official)
        let sorted = (bound + placed + signIns).enumerated()
            .sorted { $0.element.sortName == $1.element.sortName ? $0.offset < $1.offset : $0.element.sortName < $1.element.sortName }
            .map(\.element)
        return sorted.filter { !$0.waiting } + sorted.filter(\.waiting)
    }

    // MARK: - Words

    /// A part's title: Desktop's names for the native categories while the catalog is on, theirs as today when off.
    static func title(_ place: Place, enabled: Bool) -> String {
        switch place {
        case .native(let category):
            guard enabled else { return category.title }
            switch category {
            case .infrastructure: return String(localized: "Cloud")
            case .observability: return String(localized: "Monitoring")
            case .networking: return String(localized: "Network")
            case .compliance: return String(localized: "Security & compliance")
            case .sourceControl: return String(localized: "Code")
            case .projectManagement: return String(localized: "Projects & tasks")
            case .document: return String(localized: "Docs & knowledge")
            case .design: return String(localized: "Design")
            case .email: return String(localized: "Communication")
            }
        case .meetings: return String(localized: "Meetings & scheduling")
        case .sales: return String(localized: "Sales & CRM")
        case .research: return String(localized: "Search & data")
        case .social: return String(localized: "Social media")
        case .media: return String(localized: "Video & media")
        case .maps: return String(localized: "Maps & places")
        case .finance: return String(localized: "Finance")
        case .ai: return String(localized: "AI & tools")
        case .more: return String(localized: "More services")
        }
    }

    /// The line under a service's name: our words for it, else its category's; never the catalog's, and never empty.
    static func line(_ slug: String, _ place: Place) -> String {
        describe(slug) ?? placeLine(place)
    }

    private static func describe(_ slug: String) -> String? {
        switch slug {
        case "gmail": String(localized: "Read, draft and send your mail.")
        case "googlecalendar": String(localized: "Check your schedule and set up events.")
        case "googledrive": String(localized: "Find, read and save your own files.")
        case "googlesheets": String(localized: "Spreadsheets in the cloud.")
        case "googledocs": String(localized: "Documents in the cloud.")
        case "googleslides": String(localized: "Presentations in the cloud.")
        case "googlemeet", "zoom": String(localized: "Video meetings.")
        case "outlook": String(localized: "Email and calendar from Microsoft.")
        case "microsoft_teams": String(localized: "Chat and meetings from Microsoft.")
        case "dropbox", "one_drive", "box": String(localized: "Files and folders in the cloud.")
        case "hubspot": String(localized: "Contacts, deals and marketing.")
        case "salesforce", "pipedrive": String(localized: "Customers and sales pipeline.")
        case "airtable": String(localized: "Tables and simple databases.")
        case "clickup", "monday", "todoist": String(localized: "Tasks and projects.")
        case "calendly": String(localized: "Scheduling links and meetings.")
        case "youtube": String(localized: "Videos and channels.")
        case "shopify": String(localized: "Online store, orders and products.")
        case "stripe": String(localized: "Payments and customers.")
        case "whatsapp", "telegram": String(localized: "Messages with customers.")
        case "notion": String(localized: "Notes and documents.")
        case "canva": String(localized: "Designs and images.")
        default: nil
        }
    }

    private static func placeLine(_ place: Place) -> String {
        switch place {
        case .native(.email): String(localized: "Messages and email.")
        case .native(.projectManagement): String(localized: "Tasks and projects.")
        case .native(.document): String(localized: "Files and documents.")
        case .native(.design): String(localized: "Designs and images.")
        case .meetings: String(localized: "Meetings and calendar.")
        case .sales: String(localized: "Customers and sales.")
        case .research: String(localized: "Web search and data.")
        case .social: String(localized: "Social networks and posts.")
        case .media: String(localized: "Video, audio and music.")
        case .maps: String(localized: "Maps, places and weather.")
        case .finance: String(localized: "Payments and accounting.")
        case .ai: String(localized: "AI models and tools.")
        case .native(.sourceControl): String(localized: "Code and repositories.")
        case .native(.infrastructure): String(localized: "Cloud services.")
        case .native(.observability): String(localized: "Errors and metrics.")
        default: String(localized: "One more service your Bots can use.")
        }
    }

    /// A steady hue (0 to 1) per service name, so services without a logo still tell apart at a glance.
    static func initialHue(_ name: String) -> Double {
        Double(name.unicodeScalars.reduce(0) { ($0 * 31 + Int($1.value)) % 360 }) / 360
    }
}
