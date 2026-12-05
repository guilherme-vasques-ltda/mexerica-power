import Foundation
import Observation

/// What a Mexerica server announces for emoji reactions. Each key is present
/// only when on. An older server answers 404; that, any other error, or an
/// answer that cannot be read leave reactions and their setting off.
struct MexericaReactionCapabilities: Equatable, Sendable {
    var reactions = false
    var botReactionsSetting = false

    static let off = MexericaReactionCapabilities()

    static func decode(_ data: Data) -> MexericaReactionCapabilities {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = json else { return .off }
        func on(_ key: String) -> Bool { json[key]?.boolValue == true }
        return MexericaReactionCapabilities(reactions: on("reactions"), botReactionsSetting: on("botReactionsSetting"))
    }
}

/// One emoji on a message and who put it there, in the order the server keeps.
struct MessageReaction: Equatable, Sendable {
    struct Reactor: Equatable, Sendable {
        var type: String
        var id: String
        var name: String
    }

    var emoji: String
    var by: [Reactor]

    func includes(userId: String?) -> Bool {
        guard let userId else { return false }
        return by.contains { $0.type == "user" && $0.id == userId }
    }
}

enum MessageReactions {
    /// The short row offered when adding a reaction.
    static let common = ["👍", "❤️", "😂", "🎉", "👀", "✅", "🙏", "😮"]

    /// The message's `reactions`, grouped by emoji. Absent, or anything that is
    /// not a list, is no reactions; an entry that does not read is skipped.
    static func decode(_ json: JSONValue?) -> [MessageReaction]? {
        guard let items = json?.arrayValue else { return nil }
        let groups: [MessageReaction] = items.compactMap { item in
            guard let emoji = item["emoji"]?.stringValue, !emoji.isEmpty else { return nil }
            let by: [MessageReaction.Reactor] = (item["by"]?.arrayValue ?? []).compactMap { who in
                guard let type = who["type"]?.stringValue, let id = who["id"]?.stringValue, !id.isEmpty else { return nil }
                return MessageReaction.Reactor(type: type, id: id, name: who["name"]?.stringValue ?? "")
            }
            return by.isEmpty ? nil : MessageReaction(emoji: emoji, by: by)
        }
        return groups.isEmpty ? nil : groups
    }

    /// `groups` with `me` added to or taken from `emoji`; an emoji no one keeps goes away.
    static func toggled(_ groups: [MessageReaction]?, emoji: String, me: MessageReaction.Reactor, adding: Bool) -> [MessageReaction]? {
        var result = groups ?? []
        if let index = result.firstIndex(where: { $0.emoji == emoji }) {
            result[index].by.removeAll { $0.type == me.type && $0.id == me.id }
            if adding { result[index].by.append(me) }
            if result[index].by.isEmpty { result.remove(at: index) }
        } else if adding {
            result.append(MessageReaction(emoji: emoji, by: [me]))
        }
        return result.isEmpty ? nil : result
    }

    /// One emoji exactly as the server takes it (see `ReactionEmoji`), or nil.
    static func single(_ text: String) -> String? { ReactionEmoji.normalize(text) }

    /// `…/messages/:id/reactions/:emoji`; the request percent-encodes the emoji as one path segment.
    static func path(sessionId: String, messageId: String, emoji: String) -> String {
        "agent/conversations/\(sessionId)/messages/\(messageId)/reactions/\(emoji)"
    }

    /// The person's bot reactions setting: on unless the server says `false`.
    static func botReactions(_ data: Data) -> Bool {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return true }
        return json["botReactions"]?.boolValue != false
    }
}

/// This device's own changes to a message's reactions, drawn over what the
/// server sends: one on its way, and one the server confirmed, until the session
/// takes in a read it started after that. A change's `confirmedAt` is the
/// session's count of reads started (`ReactionReads.begun`) when the server
/// confirmed it; once a later read is taken in, only the server counts.
struct PendingReactions: Equatable, Sendable {
    struct Change: Equatable, Sendable {
        var emoji: String
        var me: MessageReaction.Reactor
        var adding: Bool
        var id = 0
        var confirmedAt: Int?
    }

    private var changes: [String: [Change]] = [:]

    private func live(_ messageId: String, read: Int) -> [Change] {
        (changes[messageId] ?? []).filter { $0.confirmedAt.map { $0 >= read } ?? true }
    }

    /// The reactions to draw for `messageId`: the server's, read `read` times, with this device's changes.
    func reactions(_ messageId: String, server: [MessageReaction]?, read: Int) -> [MessageReaction]? {
        live(messageId, read: read).reduce(server) { MessageReactions.toggled($0, emoji: $1.emoji, me: $1.me, adding: $1.adding) }
    }

    /// Whether a change to this message is still on its way.
    func sending(_ messageId: String) -> Bool { (changes[messageId] ?? []).contains { $0.confirmedAt == nil } }

    mutating func show(_ change: Change, for messageId: String, read: Int) {
        put(messageId, live(messageId, read: read).filter { $0.emoji != change.emoji } + [change])
    }

    mutating func confirm(_ messageId: String, id: Int, read: Int) {
        put(messageId, (changes[messageId] ?? []).map { var c = $0; if c.id == id { c.confirmedAt = read }; return c })
    }

    /// Takes back the change `id` alone.
    mutating func drop(_ messageId: String, id: Int) {
        put(messageId, (changes[messageId] ?? []).filter { $0.id != id })
    }

    private mutating func put(_ messageId: String, _ list: [Change]) {
        changes[messageId] = list.isEmpty ? nil : list
    }
}

/// The reads of each session's messages (by its id): `begin` numbers a read as
/// it starts, and `note` records that the session took in the one it numbered.
@Observable
final class ReactionReads {
    static let shared = ReactionReads()

    @ObservationIgnored private var started: [String: Int] = [:]
    private var taken: [String: Int] = [:]

    /// The newest read the session took in, by the number `begin` gave it.
    func of(_ sessionId: String) -> Int { taken[sessionId] ?? 0 }

    /// How many reads the session has started.
    func begun(_ sessionId: String) -> Int { started[sessionId] ?? 0 }

    func begin(_ sessionId: String) -> Int {
        started[sessionId, default: 0] += 1
        return begun(sessionId)
    }

    func note(_ sessionId: String, started read: Int) {
        if read > of(sessionId) { taken[sessionId] = read }
    }
}

/// One emoji the way the server's `normalizeReactionEmoji` takes it: a single
/// RGI emoji (basic, keycap, flag, tag, skin tone or ZWJ sequence) of at most 32
/// UTF-16 units. A bare text-style symbol such as ❤ or © gets its emoji
/// presentation selector. The flags are the RGI ones, and a ZWJ sequence must be
/// one of the RGI ones in `ReactionZWJ`.
enum ReactionEmoji {
    static func normalize(_ value: String) -> String? {
        guard !value.isEmpty, value.utf16.count <= 32 else { return nil }
        if isRGI(value) { return value }
        let presented = value + "\u{FE0F}"
        return isRGI(presented) ? presented : nil
    }

    private static let vs16: UInt32 = 0xFE0F
    private static let regional: ClosedRange<UInt32> = 0x1F1E6...0x1F1FF
    private static let modifier: ClosedRange<UInt32> = 0x1F3FB...0x1F3FF
    /// The RGI tag flags: England, Scotland and Wales.
    private static let tagFlags = Set(["gbeng", "gbsct", "gbwls"].map { code in
        let values: [UInt32] = [0x1F3F4] + code.unicodeScalars.map { 0xE0000 + $0.value } + [0xE007F]
        return String(String.UnicodeScalarView(values.compactMap { Unicode.Scalar($0) }))
    })

    /// The region codes whose regional indicator pair is an RGI flag.
    private static let flags = Set("""
        AC AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN
        BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CP CQ CR CU CV CW CX CY
        CZ DE DG DJ DK DM DO DZ EA EC EE EG EH ER ES ET EU FI FJ FK FM FO FR GA GB GD GE GF GG
        GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU IC ID IE IL IM IN IO IQ IR IS
        IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC
        MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO
        NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD
        SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TA TC TD TF TG TH TJ TK TL TM TN TO
        TR TT TV TW TZ UA UG UM UN US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW
        """.split(whereSeparator: \.isWhitespace).map(String.init))

    private static func isRGI(_ text: String) -> Bool {
        let scalars = text.unicodeScalars.map(\.value)
        if scalars.count == 2, scalars.allSatisfy(regional.contains) {
            let code = String(String.UnicodeScalarView(scalars.compactMap { Unicode.Scalar($0 - regional.lowerBound + 0x41) }))
            return flags.contains(code)
        }
        if scalars.contains(where: { (0xE0000...0xE007F).contains($0) }) { return tagFlags.contains(text) }
        if scalars.count == 3, isKeycapBase(scalars[0]), scalars[1] == vs16, scalars[2] == 0x20E3 { return true }
        if scalars.contains(0x200D) { return ReactionZWJ.sequences.contains(text) }
        return isElement(scalars)
    }

    private static func isElement(_ e: [UInt32]) -> Bool {
        guard let first = e.first, let scalar = Unicode.Scalar(first) else { return false }
        let p = scalar.properties
        switch e.count {
        case 1: return p.isEmojiPresentation && !regional.contains(first)
        case 2:
            if e[1] == vs16 { return p.isEmoji && !p.isEmojiPresentation && !isKeycapBase(first) }
            return modifier.contains(e[1]) && p.isEmojiModifierBase
        default: return false
        }
    }

    private static func isKeycapBase(_ value: UInt32) -> Bool {
        (0x30...0x39).contains(value) || value == 0x23 || value == 0x2A
    }
}

extension ChatMessage {
    /// Whether \`rowId\` is the transcript's row for this message's last text, where its reactions go.
    func isLastTextRow(_ rowId: String) -> Bool {
        guard let index = parts.lastIndex(where: {
            if case .text(let part) = $0 { return !part.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            return false
        }) else { return false }
        return rowId == "text.\(id).\(index)"
    }
}
