import Foundation

/// The optional backup of read aloud and dictation (MEP-1449). Off until the person turns it on, after a notice
/// that names who else gets the data. Only where the server offers `voice.reserve` version 1; without it nothing here
/// is asked or sent. The server alone decides, once, whether a request goes to the backup; this app never asks again,
/// elsewhere or by itself. Kept free of UI so it is tested alone.
enum VoiceReserveArea: String, CaseIterable, Sendable {
    case readAloud, dictation
}

/// One saved backup: the main provider it backs and where the data may go instead.
protocol VoiceReserveValue: Equatable, Sendable {
    var primaryProvider: String { get }
    var destination: String { get }
    var fields: [String: Any] { get }
    static func parse(_ fields: [String: Any]) -> Self?
}

/// `ReadReserve`: a provider voice from the same catalog, controls and ranges as a Bot's voice.
nonisolated struct ReadReserve: VoiceReserveValue {
    let primaryProvider: String
    let choice: BotReadChoice

    var destination: String { choice.provider }
    var fields: [String: Any] { ["primaryProvider": primaryProvider, "choice": choice.json] }

    static func parse(_ fields: [String: Any]) -> ReadReserve? {
        guard let primary = fields["primaryProvider"] as? String, VoiceReserveOffer.readProviders.contains(primary),
              case .some(.some(let choice)) = BotReadChoice.parse(fields["choice"]), case .cloud = choice,
              choice.provider != primary else { return nil }
        return ReadReserve(primaryProvider: primary, choice: choice)
    }
}

/// `DictationReserve`: only the provider; its model, format and adapter are the ones it already dictates with.
nonisolated struct DictationReserve: VoiceReserveValue {
    let primaryProvider: String
    let provider: String

    var destination: String { provider }
    var fields: [String: Any] { ["primaryProvider": primaryProvider, "choice": ["provider": provider]] }

    static func parse(_ fields: [String: Any]) -> DictationReserve? {
        guard let primary = fields["primaryProvider"] as? String, VoiceReserveOffer.dictationProviders.contains(primary),
              let provider = (fields["choice"] as? [String: Any])?["provider"] as? String,
              VoiceReserveOffer.dictationProviders.contains(provider), provider != primary else { return nil }
        return DictationReserve(primaryProvider: primary, provider: provider)
    }
}

/// `ReserveView<R>`: the saved backup, the notice it was accepted under and whether that consent is in force.
/// `active` never says the provider is reachable now.
struct VoiceReserveView<R: VoiceReserveValue>: Equatable, Sendable {
    let reserve: R
    let noticeVersion: Int
    let active: Bool

    /// `null` is no backup (`.some(nil)`); anything this app cannot read fails (nil).
    static func parse(_ raw: Any?) -> VoiceReserveView?? {
        if raw is NSNull { return .some(nil) }
        guard let fields = raw as? [String: Any], let reserve = R.parse(fields), let notice = VoiceReserve.whole(fields["noticeVersion"]),
              let active = VoiceReserve.flag(fields["active"]) else { return nil }
        return .some(VoiceReserveView(reserve: reserve, noticeVersion: notice, active: active))
    }

    /// In force for this main provider: accepted under the notice offered now, for the same pair, and both still offered.
    func inForce(primary: String?, offer: VoiceReserveOffer?, area: VoiceReserveArea) -> Bool {
        guard active, let offer, let pair = offer.pair(area), noticeVersion == offer.noticeVersion, let primary,
              reserve.primaryProvider == primary else { return false }
        return pair.primary.contains(primary) && pair.secondary.contains(reserve.destination)
    }
}

/// `AccountReserve<R>`: the account's backup of one operation and the revision any change must name.
struct AccountReserve<R: VoiceReserveValue>: Equatable, Sendable {
    let value: VoiceReserveView<R>?
    let revision: String

    static func parse(_ data: Data) -> AccountReserve? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let revision = root["revision"] as? String, !revision.isEmpty,
              case .some(let value) = VoiceReserveView<R>.parse(root["value"] ?? NSNull()) else { return nil }
        return AccountReserve(value: value, revision: revision)
    }
}

/// A Bot backup an undo left off, offered back only after a new, explicit consent: one destination and the Bots it was on.
struct VoiceReserveRestore: Equatable, Sendable {
    let reserve: ReadReserve
    let bots: [String]

    /// The earlier backups of the Bots an undo reached, alike ones together in the order met. Only a Bot whose main voice
    /// is again the provider that backup backed, and only a pair the server still offers; nothing is turned on here.
    static func groups(_ items: [(botId: String, before: VoiceReserveView<ReadReserve>?, primary: String?)],
                       offer: VoiceReserveOffer?) -> [VoiceReserveRestore] {
        guard let pair = offer?.readAloud else { return [] }
        var out: [VoiceReserveRestore] = []
        for item in items {
            guard let reserve = item.before?.reserve, item.primary == reserve.primaryProvider,
                  pair.primary.contains(reserve.primaryProvider), pair.secondary.contains(reserve.destination) else { continue }
            if let index = out.firstIndex(where: { $0.reserve == reserve }) {
                if !out[index].bots.contains(item.botId) { out[index] = VoiceReserveRestore(reserve: reserve, bots: out[index].bots + [item.botId]) }
            } else {
                out.append(VoiceReserveRestore(reserve: reserve, bots: [item.botId]))
            }
        }
        return out
    }
}

/// `ReserveChange<R>`: kept (left out), removed (`null`) or saved with the notice the person accepted.
enum VoiceReserveEdit<R: VoiceReserveValue>: Equatable, Sendable {
    case keep
    case clear
    case accept(R, notice: Int)

    /// Nil leaves the field out.
    var wire: Any? {
        switch self {
        case .keep: return nil
        case .clear: return NSNull()
        case .accept(let reserve, let notice):
            var fields = reserve.fields
            fields["acceptedNoticeVersion"] = notice
            return fields
        }
    }
}

enum VoiceReserve {
    static let version = 1
    static let header = "X-Mexerica-Voice-Reserve"
    static let codes = ["voice_reserve_invalid", "voice_reserve_notice_required"]

    /// `{value, ifRevision}` for the account's routes; `.keep` is never sent there.
    static func accountBody<R>(_ edit: VoiceReserveEdit<R>, ifRevision: String) -> [String: Any] {
        ["value": edit.wire ?? NSNull(), "ifRevision": ifRevision]
    }

    /// The two marks a read or dictation carries to let the server use the backup; none unless it is in force.
    static func marks(revision: String?, inForce: Bool) -> [String: String] {
        guard inForce, let revision, !revision.isEmpty else { return [:] }
        return ["reserveVersion": String(version), "reserveRevision": revision]
    }

    /// The same marks for a JSON body: the version as a number.
    static func jsonMarks(revision: String?, inForce: Bool) -> [String: Any] {
        guard let revision = marks(revision: revision, inForce: inForce)["reserveRevision"] else { return [:] }
        return ["reserveVersion": version, "reserveRevision": revision]
    }

    /// Only the server's `used` on a success says the backup answered.
    static func used(_ value: String?) -> Bool {
        value?.trimmingCharacters(in: .whitespaces).lowercased() == "used"
    }

    /// Where the backup may go for this main provider: offered as backup, used by the server for this operation,
    /// with a working key of the person's own, and never the main provider itself. Empty when the main one is not offered.
    static func destinations(primary: String?, pair: VoiceReserveOffer.Pair?, offered: [String], keys: [VoiceKey]) -> [String] {
        guard let primary, let pair, pair.primary.contains(primary) else { return [] }
        return pair.secondary.filter { provider in
            provider != primary && offered.contains(provider) && keys.contains { $0.provider == provider && $0.working }
        }
    }

    /// What the notice says before the backup is turned on or its destination changes, in the app's language.
    static func notice(_ area: VoiceReserveArea, primary: String, destination: String, bots: [String] = []) -> [String] {
        var lines: [String]
        switch area {
        case .readAloud:
            lines = [String(localized: "If \(primary) fails, \(destination) may receive the text of the reply to read it aloud.")]
        case .dictation:
            lines = [String(localized: "If \(primary) fails, \(destination) may receive the microphone recording, and any term hints, to turn it into text.")]
        }
        lines.append(String(localized: "The switch only happens when it is certain the first try sent nothing. Each provider keeps data under its own rules."))
        lines.append(String(localized: "Use may be billed to your \(destination) key."))
        if !bots.isEmpty { lines.append(String(localized: "Bots: \(bots.joined(separator: ", "))")) }
        return lines
    }

    static func message(_ code: String?) -> String {
        switch code {
        case "voice_reserve_notice_required": String(localized: "Confirm the backup notice again to keep it on.")
        default: String(localized: "This backup does not work with the main voice. Pick another.")
        }
    }

    static func flag(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }

    static func whole(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double == double.rounded(), abs(double) <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}

extension VoiceReserveOffer {
    func pair(_ area: VoiceReserveArea) -> Pair? {
        switch area {
        case .readAloud: readAloud
        case .dictation: dictation
        }
    }
}
