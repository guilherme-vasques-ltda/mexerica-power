import Foundation

/// What the "This iPhone" screen and the device app card read and send (MEP-194): the apps the server
/// offers for iOS, the person's own grants for each Bot, the three separate states of one app (what
/// iOS allows, what this Bot may do, whether it works now) and a card's own fields, never the call's
/// arguments. Plain data, so the contract test runs without a phone.
enum MexericaDeviceAppsModel {
    static let grantsPath = "agent/mexerica-device-apps/grants"
    static func decisionPath(_ cardId: String) -> String {
        let id = cardId.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_"))) ?? ""
        return "agent/mexerica-device-apps/cards/\(id)/decision"
    }

    /// Notes stays on the Mac: the iPhone has no public way into it (owner's decision).
    static let phoneApps = ["calendar", "reminders", "contacts", "location", "health"]
    static let knownApps: Set<String> = ["calendar", "reminders", "notes", "contacts", "location", "health"]
    static let systemStatuses: Set<String> = [
        "authorized", "write_only", "limited", "denied", "restricted", "not_determined", "unsupported", "checking",
    ]

    enum Access: String, CaseIterable, Sendable {
        case none, read, readWrite
    }

    struct Offer: Equatable, Sendable {
        let app: String
        let write: Bool
    }

    struct Grant: Equatable, Sendable {
        let botId: String
        let deviceId: String
        let app: String
        let access: Access
    }

    private static func object(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// The apps the server offers on iOS, in a fixed order; none from an older server, one with the
    /// feature off, or one that takes no iPhones.
    static func offers(_ capabilities: Data) -> [Offer] {
        guard MexericaDeviceAppsWire.supportsInstallations(capabilities),
              let apps = (object(capabilities)?["deviceApps"] as? [String: Any])?["apps"] as? [[String: Any]]
        else { return [] }
        let offered = apps.compactMap { offer -> Offer? in
            guard let app = offer["app"] as? String, phoneApps.contains(app),
                  (offer["platforms"] as? [Any])?.contains(where: { $0 as? String == "ios" }) == true
            else { return nil }
            return Offer(app: app, write: offer["write"] as? Bool == true)
        }
        return phoneApps.compactMap { app in offered.first { $0.app == app } }
    }

    static func grants(_ data: Data) -> [Grant] {
        guard let list = object(data)?["grants"] as? [[String: Any]] else { return [] }
        return list.compactMap { item in
            guard let botId = item["botId"] as? String, let deviceId = item["deviceId"] as? String,
                  let app = item["app"] as? String, knownApps.contains(app),
                  let access = (item["access"] as? String).flatMap(Access.init(rawValue:))
            else { return nil }
            return Grant(botId: botId, deviceId: deviceId, app: app, access: access)
        }
    }

    /// One app for one Bot on this iPhone. The system prompt is offered only while iOS has not been
    /// asked; after a refusal the way on is Settings, never a second prompt.
    struct Row: Equatable, Sendable {
        let app: String
        let access: Access
        let system: String
        let choices: [Access]
        var available: Bool { access != .none && Self.allows(system, access) }
        var canAsk: Bool { system == "not_determined" }
        /// Given to the Bot, with iOS's side not known yet: nothing is said about whether it works.
        var stillChecking: Bool { system == "checking" && access != .none }
        var needsSettings: Bool { ["denied", "restricted", "write_only", "limited"].contains(system) }
        var canRevoke: Bool { access != .none }
        /// Location never runs on a grant alone: each reading asks first.
        var asksEveryTime: Bool { app == "location" }
        /// Health goes to the person's AI, so giving it to a Bot is confirmed first, in words.
        func needsConfirmation(_ next: Access) -> Bool { app == "health" && access == .none && next != .none }

        static func allows(_ system: String, _ access: Access) -> Bool {
            system == "authorized" || (system == "limited" && access == .read)
        }
    }

    static func row(_ offer: Offer, system: [String: String], grants: [Grant], botId: String, deviceId: String?) -> Row {
        let access = deviceId.flatMap { id in
            grants.first { $0.botId == botId && $0.deviceId == id && $0.app == offer.app }?.access
        } ?? .none
        let status = system[offer.app].flatMap { systemStatuses.contains($0) ? $0 : nil } ?? "unsupported"
        return Row(app: offer.app, access: access, system: status, choices: offer.write ? Access.allCases : [.none, .read])
    }

    /// A card the server published; the Bot's own call under the same name is not one.
    struct Card: Equatable, Sendable {
        let cardId: String
        let expiresAt: Date?
        let app: String
        let operation: String
        let device: String
        /// For a removal: the title and start the device checks before it deletes.
        var item: Item? = nil
    }

    struct Item: Equatable, Sendable {
        let title: String
        let start: Date?
    }

    static func card(toolName: String, input: Data?) -> Card? {
        guard toolName == "device_app", let input,
              let body = object(input)?["mexericaDeviceApp"] as? [String: Any],
              let cardId = body["cardId"] as? String, !cardId.isEmpty,
              let app = body["app"] as? String, knownApps.contains(app),
              let operation = body["operation"] as? String, !operation.isEmpty,
              let device = body["device"] as? String
        else { return nil }
        let expires = (body["expiresAt"] as? String).flatMap(isoDate)
        let named = body["item"] as? [String: Any]
        let item = (named?["title"] as? String).map {
            Item(title: String($0.prefix(120)), start: (named?["start"] as? String).flatMap(isoDate))
        }
        return Card(cardId: cardId, expiresAt: expires, app: app, operation: operation, device: device, item: item)
    }

    private nonisolated static func isoDate(_ text: String) -> Date? {
        ISO8601DateFormatter().date(from: text)
            ?? { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f.date(from: text) }()
    }

    enum CardState: Equatable, Sendable {
        case open, approved, declined, expired
    }

    /// The same reading as Desktop's: a result says whether it was approved and ran; a failed call
    /// is a refusal until the card's time is up.
    static func cardState(state: String, approved: Bool?, card: Card, now: Date) -> CardState {
        let lapsed = card.expiresAt.map { now >= $0 } ?? false
        if state == "output-available" { return approved == true ? .approved : .declined }
        if state == "output-error" { return lapsed ? .expired : .declined }
        return lapsed ? .expired : .open
    }
}

/// The person's other computers and phones, read only (MEP-1615): what each can connect, as the
/// server confirmed it. Nothing here gives access.
extension MexericaDeviceAppsModel {
    static let accountDevicesPath = "agent/mexerica-device-apps/account-devices"
    static let accountDevicesVersion = 1

    struct AccountDevice: Equatable, Sendable {
        let id: String
        let label: String?
        let platform: String
        let online: Bool?
        /// Empty when it can connect none; nil when that is not verified.
        let apps: [String]?

        var isPhone: Bool { platform == "ios" || platform == "android" }
        /// Its own name, or its system's when it registered without one.
        var name: String {
            if let label, !label.isEmpty { return label }
            return ["macos": "Mac", "windows": "Windows", "linux": "Linux", "ios": "iPhone", "android": "Android"][platform] ?? platform
        }
    }

    /// False on an older server, one with the feature off, or another version of the list.
    static func listsAccountDevices(_ capabilities: Data) -> Bool {
        (object(capabilities)?["deviceApps"] as? [String: Any])?["accountDevices"] as? Int == accountDevicesVersion
    }

    /// The list without this iPhone, whole or not at all: nil is a failed read, never an empty list.
    static func accountDevices(_ data: Data, without deviceId: String?) -> [AccountDevice]? {
        guard let rows = object(data)?["devices"] as? [[String: Any]] else { return nil }
        var devices: [AccountDevice] = []
        for row in rows {
            guard let id = row["deviceId"] as? String, !id.isEmpty, let platform = row["platform"] as? String else { return nil }
            let named = row["apps"] as? [String]
            if row["apps"] != nil, named == nil { return nil }
            let apps = named?.filter(knownApps.contains)
            let onlyUnknown = apps?.isEmpty == true && named?.isEmpty == false
            devices.append(AccountDevice(
                id: id, label: row["label"] as? String, platform: platform, online: row["online"] as? Bool,
                apps: onlyUnknown ? nil : apps))
        }
        return devices.filter { $0.id != deviceId }
    }
}
