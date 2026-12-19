import Foundation

/// What the person lets Berga do by voice in one call, given before the drive: read from and sent to
/// `mexerica-voice/relay/berga-drive`. A voice in a call proves nobody, so this is only ever given
/// here, with the iPhone unlocked by its owner; nothing said in a call gives or renews it.
nonisolated struct BergaDrive: Equatable, Sendable {
    struct Active: Equatable, Sendable {
        let teamId: String
        let bots: [String]
        let actions: [String]
        let expiresAt: Date
        /// A call already took it: it ends with that call.
        let used: Bool
    }

    let version: Int
    /// The kinds of action the server lets a person allow, and for how many minutes.
    let actions: [String]
    let minutes: [Int]
    /// What is in force now, nil when nothing is.
    let active: Active?
}

nonisolated enum BergaDriveModel {
    /// The version of the choice this app shows and sends; the offer's `bergaActs` and the route's `version`.
    static let version = 1
    /// The kinds of action this app can name. One the server adds later is not shown, so never allowed from here.
    static let known = ["task", "event"]

    /// The server's answer, read strictly: a wrong type anywhere is no answer, never a guess.
    static func parse(_ data: Data) -> BergaDrive? {
        guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let version = whole(root["version"]), version > 0,
              let actions = root["actions"] as? [String], let rawMinutes = root["minutes"] as? [Any] else { return nil }
        let minutes = rawMinutes.compactMap(whole)
        guard minutes.count == rawMinutes.count, minutes.allSatisfy({ $0 > 0 && $0 <= 24 * 60 }) else { return nil }
        guard let raw = root["active"] else { return BergaDrive(version: version, actions: actions, minutes: minutes, active: nil) }
        guard let active = raw as? [String: Any], let teamId = active["teamId"] as? String, !teamId.isEmpty,
              let bots = active["bots"] as? [String], let allowed = active["actions"] as? [String],
              let text = active["expiresAt"] as? String, let expiresAt = date(text),
              let used = active["used"] as? NSNumber, CFGetTypeID(used) == CFBooleanGetTypeID() else { return nil }
        return BergaDrive(version: version, actions: actions, minutes: minutes,
                          active: .init(teamId: teamId, bots: bots, actions: allowed, expiresAt: expiresAt, used: used.boolValue))
    }

    /// What is in force for this team right now: the version this app shows, this team, not lapsed.
    static func live(_ drive: BergaDrive?, teamId: String?, now: Date) -> BergaDrive.Active? {
        guard let drive, drive.version == version, let active = drive.active, active.teamId == teamId, active.expiresAt > now else { return nil }
        return active
    }

    /// The kinds of action to offer: the ones the server takes that this app can name, in this app's order.
    static func offered(_ drive: BergaDrive?) -> [String] {
        guard let drive, drive.version == version else { return [] }
        return known.filter(drive.actions.contains)
    }

    /// Whether the choice is whole enough to send: an action, a time the server takes, and the person's
    /// own word that they know anyone heard in the car may confirm.
    static func canGive(_ drive: BergaDrive?, actions: Set<String>, minutes: Int?, understood: Bool) -> Bool {
        guard understood, let minutes, let drive, drive.minutes.contains(minutes) else { return false }
        return !actions.isEmpty && actions.isSubset(of: Set(offered(drive)))
    }

    static func body(bots: [String], actions: Set<String>, minutes: Int) -> [String: Any] {
        ["version": version, "bots": bots, "actions": known.filter(actions.contains), "minutes": minutes, "heard": true]
    }

    static func actionName(_ action: String) -> String {
        switch action {
        case "task": String(localized: "Private tasks")
        case "event": String(localized: "Simple events on your own calendar")
        default: action
        }
    }

    private static func whole(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double == double.rounded(), abs(double) <= Double(Int32.max) else { return nil }
        return Int(double)
    }

    private static func date(_ text: String) -> Date? {
        let withFraction = ISO8601DateFormatter()
        withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return withFraction.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }
}
