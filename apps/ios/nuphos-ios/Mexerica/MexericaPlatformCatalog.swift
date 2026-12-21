import Foundation

/// The Mexerica Plugins platform catalog on the Connectors page, as Desktop's `shared/mexerica/plugin-catalog.ts` and
/// `plugins/platform/model.ts` read it: the server announces it, this decoder trusts nothing else, and the
/// page only reads. Nothing here draws or calls, so it builds and is tested without UIKit.
enum MexericaPlatformCatalog {
    enum Origin: String, Sendable { case builtin, installed, remote }
    enum State: String, Sendable { case available, unavailable, error }

    struct Plugin: Equatable, Sendable {
        let id: String
        let name: String
        let description: String
        let version: String
        let origin: Origin
        let state: State
    }

    /// `notAvailable` means "keep the page as this app had it"; it never carries a reason.
    enum Result: Equatable, Sendable {
        case notAvailable
        case available([Plugin])
    }

    enum Status: Equatable, Sendable {
        case active, off, unavailable

        var text: String {
            switch self {
            case .active: String(localized: "Active")
            case .off: String(localized: "Turned off")
            case .unavailable: String(localized: "Unavailable")
            }
        }

        var reason: String {
            switch self {
            case .active: String(localized: "Ready to use.")
            case .off: String(localized: "Not turned on for your team, your account or this Bot, or not connected yet.")
            case .unavailable: String(localized: "Could not check this plugin right now. Try again in a moment.")
            }
        }
    }

    /// A nil `name` is drawn as "Mexerica Plugins"; a nil `gmail` line is `description`.
    struct Card: Equatable, Identifiable, Sendable {
        let key: String
        let name: String?
        let description: String
        let isGmail: Bool
        let version: String
        let origin: Origin
        let status: Status

        var id: String { key }

        var descriptionText: String {
            isGmail ? String(localized: "Bots read and send mail from the Gmail accounts you allow.") : description
        }

        var originText: String {
            switch origin {
            case .builtin: String(localized: "Comes with the app")
            case .installed, .remote: String(localized: "Third-party")
            }
        }
    }

    static let supportedPlatform = 1.0
    static let supportedAPI = 1.0
    static let maxPlugins = 200
    private static let prefix = "mexerica."
    private static let whatsapp = "\(prefix)whatsapp"
    private static let gmail = "\(prefix)gmail"
    private static let ownTile: Set<String> = ["capy", "devin", "cursor", "paradev", "t3", "cloudroom"]

    static func capabilitiesPath(_ teamId: String) -> String { "mexerica-plugins/v1/\(teamId)/capabilities" }
    static func catalogPath(_ teamId: String) -> String { "mexerica-plugins/v1/\(teamId)/catalog" }

    /// True only when the server announces the exact platform and API version this app speaks.
    static func announced(_ body: JSONValue?) -> Bool {
        let platform = body?["platform"]
        return platform?["version"]?.numberValue == supportedPlatform && platform?["apiVersion"]?.numberValue == supportedAPI
    }

    private static func text(_ value: JSONValue?, max: Int) -> String? {
        guard let text = value?.stringValue, !text.isEmpty, text.utf16.count <= max else { return nil }
        return text
    }

    /// A well-formed item whose origin or state this app cannot name is `.unknown`: left out, never the whole catalog.
    private enum Decoded {
        case plugin(Plugin)
        case unknown
    }

    private static func decode(_ row: JSONValue) -> Decoded? {
        guard let id = text(row["id"], max: 80), let name = text(row["name"], max: 120), let version = text(row["version"], max: 40),
              let description = row["description"]?.stringValue,
              let originText = row["origin"]?.stringValue, let stateText = row["state"]?.stringValue,
              let kinds = row["kind"]?.arrayValue, kinds.allSatisfy({ $0.stringValue != nil }) else { return nil }
        guard let origin = Origin(rawValue: originText), let state = State(rawValue: stateText) else { return .unknown }
        return .plugin(Plugin(id: id, name: name, description: String(description.prefix(500)), version: version, origin: origin, state: state))
    }

    /// The whole answer or nothing for a malformed item; an item this app cannot name is left out.
    static func decodeCatalog(_ body: JSONValue?) -> [Plugin]? {
        guard body?["version"]?.numberValue == supportedPlatform, let rows = body?["plugins"]?.arrayValue, rows.count <= maxPlugins else { return nil }
        let decoded = rows.compactMap(decode)
        guard decoded.count == rows.count else { return nil }
        return decoded.compactMap { item -> Plugin? in
            if case .plugin(let plugin) = item { return plugin }
            return nil
        }
    }

    private static func hasOwnTile(_ id: String) -> Bool {
        id == whatsapp || (id.hasPrefix(prefix) && ownTile.contains(String(id.dropFirst(prefix.count))))
    }

    /// A name or line the server wrote is shown only when it names no internal part.
    private static func safe(_ value: String) -> String {
        let internalParts = ["mexerica.", "nuphos", "mcp__", "engine", "runtime", "harness"]
        let lower = value.lowercased()
        if internalParts.contains(where: { lower.contains($0) }) { return "" }
        return PluginsCopy.errorMessage(value.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private static func status(_ state: State) -> Status {
        switch state {
        case .available: .active
        case .unavailable: .off
        case .error: .unavailable
        }
    }

    /// One card per identity (the server's id is the identity); the ones with an old tile are left out.
    static func cards(_ plugins: [Plugin]) -> [Card] {
        var seen = Set<String>()
        return plugins.compactMap { plugin in
            guard !hasOwnTile(plugin.id), seen.insert(plugin.id).inserted else { return nil }
            let name = safe(plugin.name)
            return Card(key: plugin.id, name: name.isEmpty ? nil : name, description: safe(plugin.description), isGmail: plugin.id == gmail,
                        version: plugin.version, origin: plugin.origin, status: status(plugin.state))
        }
    }

    /// The server's refusal codes (a suspended plugin, a denied action) as plain translated sentences.
    static func refusalText(_ code: String?) -> String {
        switch code {
        case "plugin_suspended": String(localized: "This plugin is paused. Your settings are kept.")
        case "team_not_approved": String(localized: "Your team has not turned this plugin on.")
        case "holder_not_granted": String(localized: "The account owner has not allowed this plugin.")
        case "bot_not_granted": String(localized: "This Bot is not allowed to use this plugin.")
        case "channel_not_granted": String(localized: "This connection is not allowed to use this plugin.")
        case "server_denied": String(localized: "This plugin is turned off on this server.")
        case "legacy_denied", "overlay_denied": String(localized: "This plugin is turned off in the settings of its service.")
        case "not_declared", "unavailable", "plugin_permission_denied": String(localized: "This plugin cannot do that.")
        default: String(localized: "This action was not allowed.")
        }
    }

    /// The two reads, capabilities first. Any failure (no route, no announcement, a refusal, a bad shape) is `notAvailable`.
    static func read(teamId: String, get: (String) async throws -> JSONValue) async -> Result {
        guard !teamId.isEmpty, !teamId.contains("/") else { return .notAvailable }
        do {
            guard announced(try await get(capabilitiesPath(teamId))) else { return .notAvailable }
            guard let plugins = decodeCatalog(try await get(catalogPath(teamId))) else { return .notAvailable }
            return .available(plugins)
        } catch {
            return .notAvailable
        }
    }
}
