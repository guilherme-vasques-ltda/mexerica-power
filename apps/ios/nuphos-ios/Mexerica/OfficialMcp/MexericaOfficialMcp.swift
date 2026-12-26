import Foundation

/// The person's own sign-ins to the official MCP servers (MEP-1032), with no drawing in it: the providers,
/// what the server's `GET /teams/:id/official-mcp` list means, the page a sign-in may open and the return it
/// brings. Desktop's and Android's rules are the same; tested without UIKit.
enum MexericaOfficialMcp {
    static let returnHost = "official-mcp-callback"

    /// A provider this app draws: its name, its catalog category's server id, its logo and its sign-in host.
    struct Known: Equatable, Sendable {
        let id: String
        let name: String
        let category: String
        let logo: String
        let authorizeHost: String
    }

    static let known: [Known] = [
        Known(id: "titanos", name: "Titanos", category: "sales", logo: "logo-official-titanos", authorizeHost: "www.titanos.com.br"),
        Known(id: "otto", name: "Otto Doti", category: "social", logo: "logo-official-otto", authorizeHost: "otto.doti.gg"),
        Known(id: "visor", name: "Visor Finance", category: "finance", logo: "logo-official-visor", authorizeHost: "dashboard.visorfinance.app"),
        Known(id: "higgsfield", name: "Higgsfield", category: "media", logo: "logo-official-higgsfield", authorizeHost: "higgsfield.ai"),
        Known(id: "helium10", name: "Helium 10", category: "sales", logo: "logo-official-helium10", authorizeHost: "members.helium10.com"),
        Known(id: "junglescout", name: "Jungle Scout", category: "sales", logo: "logo-official-junglescout", authorizeHost: "ai.junglescout.com"),
        Known(id: "conty", name: "Conty", category: "social", logo: "logo-official-conty", authorizeHost: "mcp.appconty.com"),
        Known(id: "himetrica", name: "Himetrica", category: "research", logo: "logo-official-himetrica", authorizeHost: "app.himetrica.com"),
        Known(id: "dinzo", name: "Dinzo", category: "finance", logo: "logo-official-dinzo", authorizeHost: "api.dinzo.com.br"),
        Known(id: "confluence", name: "Confluence", category: "document", logo: "logo-official-confluence", authorizeHost: "auth.atlassian.com"),
        Known(id: "rankagents", name: "Rank Agents", category: "research", logo: "logo-official-rankagents", authorizeHost: "rankagents.app"),
        Known(id: "bling", name: "Bling", category: "sales", logo: "logo-official-bling", authorizeHost: "mcp.bling.com.br"),
        Known(id: "monid", name: "Monid", category: "research", logo: "logo-official-monid", authorizeHost: "clerk.app.monid.ai"),
        Known(id: "clerk", name: "Clerk", category: "infrastructure", logo: "logo-official-clerk", authorizeHost: "clerk.clerk.com"),
        Known(id: "neon", name: "Neon", category: "infrastructure", logo: "logo-official-neon", authorizeHost: "mcp.neon.tech"),
        Known(id: "trello", name: "Trello", category: "project-management", logo: "logo-official-trello", authorizeHost: "auth.atlassian.com"),
        Known(id: "treg", name: "Treg", category: "research", logo: "logo-official-treg", authorizeHost: "treg.to"),
        Known(id: "basecamp", name: "Basecamp", category: "project-management", logo: "logo-official-basecamp", authorizeHost: "app.basecamp.com"),
        Known(id: "bitbucket", name: "Bitbucket Cloud", category: "source-control", logo: "logo-official-bitbucket", authorizeHost: "auth.atlassian.com"),
        Known(id: "mailchimp", name: "Mailchimp", category: "sales", logo: "logo-official-mailchimp", authorizeHost: "oauth.mailchimp.com"),
        Known(id: "monday", name: "monday.com", category: "project-management", logo: "logo-official-monday", authorizeHost: "auth.monday.com"),
        Known(id: "granola", name: "Granola", category: "meetings", logo: "logo-official-granola", authorizeHost: "mcp-auth.granola.ai"),
        Known(id: "cal", name: "Cal.com", category: "meetings", logo: "logo-official-cal", authorizeHost: "mcp.cal.com"),
        Known(id: "tally", name: "Tally", category: "document", logo: "logo-official-tally", authorizeHost: "api.tally.so"),
        Known(id: "beehiiv", name: "beehiiv", category: "sales", logo: "logo-official-beehiiv", authorizeHost: "mcp.beehiiv.com"),
        Known(id: "googlesheets", name: "Google Sheets", category: "document", logo: "logo-official-googlesheets", authorizeHost: "accounts.google.com"),
    ]

    static func known(_ id: String) -> Known? { known.first { $0.id == id } }

    struct Connection: Equatable, Sendable {
        let status: String
        let scopes: [String]
        let botIds: [String]
    }

    struct Provider: Equatable, Identifiable, Sendable {
        let id: String
        let available: Bool
        let broadOnly: Bool
        let connection: Connection?
        /// The provider returns only to the person's computer: the account is connected in the Desktop app.
        var desktopOnly = false

        /// Only providers of `known` are ever built (`parseList`).
        var known: Known { MexericaOfficialMcp.known(id)! }
    }

    /// What a provider's card offers now.
    enum Action: Equatable, Sendable { case unavailable, connect, reconnect, computer, manage, closing }

    /// The server's list, the known providers only and in its order; nil for an answer outside the contract,
    /// which hides the cards as an older server does.
    static func parseList(_ json: JSONValue?) -> [Provider]? {
        guard json?["version"]?.numberValue == 1, let rows = json?["providers"]?.arrayValue else { return nil }
        var seen = Set<String>()
        return rows.compactMap { row in
            guard let id = row["id"]?.stringValue, known(id) != nil, seen.insert(id).inserted else { return nil }
            return Provider(id: id, available: row["available"]?.boolValue == true, broadOnly: row["broadOnly"]?.boolValue == true,
                            connection: parseConnection(row["connection"]), desktopOnly: row["desktopOnly"]?.boolValue == true)
        }
    }

    static func parseConnection(_ json: JSONValue?) -> Connection? {
        guard let json, let status = json["status"]?.stringValue else { return nil }
        func strings(_ key: String) -> [String] { (json[key]?.arrayValue ?? []).compactMap(\.stringValue) }
        return Connection(status: status, scopes: strings("scopes"), botIds: strings("botIds"))
    }

    static func action(_ provider: Provider) -> Action {
        switch provider.connection?.status {
        case "active": .manage
        case "reconnect": provider.desktopOnly ? .computer : .reconnect
        case "closing": .closing
        default: !provider.available ? .unavailable : provider.desktopOnly ? .computer : .connect
        }
    }

    /// The server still has to turn it on, and the person has no account to manage.
    static func waiting(_ provider: Provider) -> Bool { action(provider) == .unavailable }

    /// The providers in their order, the ones the server still has to turn on after the rest.
    static func workingFirst(_ providers: [Provider]) -> [Provider] {
        providers.filter { !waiting($0) } + providers.filter(waiting)
    }

    /// A sign-in may start: the server offers it, and a broad-only provider's acceptance was given.
    static func canStart(_ provider: Provider, acceptedBroad: Bool) -> Bool {
        provider.available && !provider.desktopOnly && provider.connection?.status != "closing" && (!provider.broadOnly || acceptedBroad)
    }

    /// A fresh proof for one sign-in: 32 random bytes, base64url, held in memory only until it is completed.
    static func newInitiator() -> String {
        var generator = SystemRandomNumberGenerator()
        let bytes = (0..<32).map { _ in UInt8.random(in: .min ... .max, using: &generator) }
        return Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// The page a sign-in opens: https on the provider's own host only.
    static func isAuthorizeLink(_ id: String, _ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false), let host = known(id)?.authorizeHost else { return false }
        return parts.scheme?.lowercased() == "https" && parts.host?.lowercased() == host
            && parts.user == nil && parts.password == nil && parts.port == nil
    }

    /// `mexerica://official-mcp-callback?state=…&code=…&provider=…` or `?error=…`: our one-time code, never the provider's.
    struct Return: Equatable, Sendable {
        let state: String?
        let code: String?
        let provider: String?
        let error: String?
    }

    /// The return for `provider`, or nil when `url` is not one (another link, another provider, a repeated key).
    static func parseReturn(_ url: URL, provider: String) -> Return? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "mexerica", parts.host?.lowercased() == returnHost,
              parts.user == nil, parts.port == nil, parts.path.isEmpty, parts.fragment == nil
        else { return nil }
        let items = parts.queryItems ?? []
        guard Set(items.map(\.name)).count == items.count else { return nil }
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value.flatMap { $0.isEmpty ? nil : $0 } }
        let returned = Return(state: value("state"), code: value("code"), provider: value("provider"), error: value("error"))
        if let other = returned.provider, other != provider { return nil }
        if returned.provider == nil && returned.error == nil { return nil }
        return returned
    }

    // MARK: - Words

    static func text(_ id: String) -> String {
        switch id {
        case "titanos": String(localized: "Ads, product research, Amazon, Mercado Livre, Shopee and the Titanos ERP. Read only.")
        case "otto": String(localized: "Otto Doti content and drafts. Read only.")
        case "visor": String(localized: "Your accounts, cards, spending and budgets through Open Finance. Read only.")
        case "higgsfield": String(localized: "Your Higgsfield projects and image and video generations. Read only.")
        case "helium10": String(localized: "Amazon keywords, products, competitors and profits in Helium 10. Read only.")
        case "junglescout": String(localized: "Amazon categories, brands, sales and keywords in Jungle Scout. Read only.")
        case "conty": String(localized: "Creator campaigns. Needs a brand account with a subscription. Read only.")
        case "himetrica": String(localized: "Website traffic. Needs the Starter plan or higher. Read only.")
        case "dinzo": String(localized: "Spending and balances. Needs the Premium or Ultra plan. Read only.")
        case "confluence": String(localized: "Searches, reads, creates and edits pages and comments in Confluence. What a Bot reads can show up in the groups it is in.")
        case "rankagents": String(localized: "Reviews and rankings of AI tools. Read only.")
        case "bling": String(localized: "Products, stock, orders, invoices and bills in Bling. Read only.")
        case "monid": String(localized: "Tool catalog, prices and balance in Monid. Read only.")
        case "clerk": String(localized: "The applications in your Clerk workspace. Read only.")
        case "neon": String(localized: "Branches, databases and SQL in one Neon project. Bots can also make changes.")
        case "trello": String(localized: "Boards, lists and cards in the Trello workspaces you choose. Your Bots can create and change them.")
        case "treg": String(localized: "Paid tools by the use, in Treg. Bots check prices and ask you before each charge.")
        case "basecamp": String(localized: "View projects and update to-dos.")
        case "bitbucket": String(localized: "View pull requests and add review to-dos.")
        case "mailchimp": String(localized: "View reports and draft campaigns without sending them.")
        case "monday": String(localized: "View boards and create items.")
        case "granola": String(localized: "Find meeting notes. Editing requires a paid plan.")
        case "cal": String(localized: "Check availability and book meetings.")
        case "tally": String(localized: "View and edit forms.")
        case "beehiiv": String(localized: "View publications and draft posts without sending them.")
        case "googlesheets": String(localized: "Reads cells and adds rows to your Google Sheets after you approve. Automations stay in Mexerica Plugins.")
        default: ""
        }
    }

    /// The line under a card's name.
    static func status(_ provider: Provider) -> String {
        switch action(provider) {
        case .unavailable: "\(String(localized: "Not turned on yet")) · \(text(provider.id))"
        case .manage: String(localized: "Connected · only you")
        case .reconnect: String(localized: "Sign in again to keep using it")
        case .computer: String(localized: "Connect this account in Mexerica on your computer.")
        case .closing: String(localized: "Disconnecting…")
        case .connect: text(provider.id)
        }
    }

    /// What a provider the server has not turned on still needs, and the request to send to whoever runs the server.
    static func turnOnHelp(_ name: String) -> String {
        String(localized: "Whoever runs this server still has to turn on \(name). Copy the request and send it to them. Then you sign in here with your own account.")
    }

    static func turnOnRequest(_ name: String) -> String {
        String(localized: "Please turn on \(name) on our Mexerica server, so I can sign in with my account.")
    }

    /// What to choose on the provider's own page, for one that needs it.
    static func step(_ id: String) -> String? {
        id == "neon" ? String(localized: "On Neon's page, choose “One project” and keep Branches selected.") : nil
    }

    /// The line a failure shows, by the server's code; never the server's own words.
    static func errorText(_ code: String?) -> String {
        switch code {
        case "official_mcp_broad_consent": String(localized: "Accept the broad permission to continue.")
        case "official_mcp_one_project": String(localized: "Neon did not confirm access to one project only, so nothing was connected. Try again and choose “One project”.")
        case "official_mcp_unavailable": String(localized: "Not available on this server yet")
        case "official_mcp_desktop_only": String(localized: "Connect this account in Mexerica on your computer.")
        case "official_mcp_provider_changed": String(localized: "The service changed its sign-in. Try again later.")
        case "official_mcp_not_ready", "expired": String(localized: "The sign-in expired or was started elsewhere. Try again.")
        case "access_denied", "cancelled": String(localized: "The sign-in was cancelled.")
        default: String(localized: "Could not connect. Try again.")
        }
    }

    static func connected(_ name: String) -> String { String(localized: "\(name) connected.") }

    /// What a disconnection tells; `revoked` false asks the person to revoke the access on the provider's site too.
    static func disconnected(_ name: String, revoked: Bool) -> String {
        revoked ? String(localized: "\(name) disconnected.")
            : String(localized: "\(name) disconnected here, but the service did not confirm it revoked the access. Revoke it on the \(name) site too.")
    }
}
