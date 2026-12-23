import Foundation

/// What a server announces for a turn that stopped by itself (MEP-1787). An older server answers
/// 404 and anything strange reads as off: then no card shows. `chats` is newer than the rest:
/// without it the card shows in a Bot's own conversation and not in a chat with it.
struct TurnPauseCapabilities: Equatable, Sendable {
    var continues = false
    var cancels = false
    var reassigns = false
    var chats = false

    static let off = TurnPauseCapabilities()

    /// The card needs both answers that every pause has.
    var offersCard: Bool { continues && cancels }

    static func decode(_ data: Data) -> TurnPauseCapabilities {
        guard let body = (try? JSONDecoder().decode(JSONValue.self, from: data))?["turnPause"],
              let version = body["version"]?.numberValue, version >= 1 else { return .off }
        func on(_ key: String) -> Bool { body[key]?.boolValue == true }
        return TurnPauseCapabilities(continues: on("continue"), cancels: on("cancel"), reassigns: on("reassign"), chats: on("chats"))
    }
}

/// An open pause, as the server tells it. The tool it names is never shown, so it is not read.
struct TurnPause: Identifiable, Equatable, Sendable {
    /// `away` is never the code of a pause: the Bot waits on one of another chat, and nothing more is said.
    enum Code: String, Sendable { case `repeat`, cycle, error, away }
    struct Candidate: Equatable, Sendable {
        let sessionId: String
        let title: String
    }

    let id: String
    /// The conversation that stopped: in a chat, the Bot's own session and not the chat's.
    let sessionId: String
    let code: Code
    let count: Int
    let candidates: [Candidate]
    /// The Bot that stopped, which only a chat's list names.
    let botName: String?
    let canDecide: Bool

    /// `GET …/mexerica-turn-pause`: the conversation's open pause, or none.
    static func decodeSession(_ data: Data, sessionId: String) -> [TurnPause] {
        guard let pause = (try? JSONDecoder().decode(JSONValue.self, from: data))?["pause"] else { return [] }
        return TurnPause(pause, sessionId: sessionId, canDecide: true).map { [$0] } ?? []
    }

    /// `GET …/mexerica-turn-pauses`: one per Bot of the chat. An item that does not say whose it is
    /// is dropped, and one that does not say this person decides gets no buttons.
    static func decodeChat(_ data: Data) -> [TurnPause] {
        let body = try? JSONDecoder().decode(JSONValue.self, from: data)
        let here: [TurnPause] = (body?["pauses"]?.arrayValue ?? []).compactMap { item in
            guard let sessionId = item["sessionId"]?.stringValue, !sessionId.isEmpty else { return nil }
            return TurnPause(item, sessionId: sessionId, canDecide: item["canDecide"]?.boolValue == true)
        }
        // An older server does not tell which Bots are away.
        return here + (body?["away"]?.arrayValue ?? []).compactMap(TurnPause.init(away:))
    }

    private init?(away json: JSONValue) {
        guard let sessionId = json["sessionId"]?.stringValue, !sessionId.isEmpty else { return nil }
        id = "away:" + sessionId
        self.sessionId = sessionId
        code = .away
        count = 0
        candidates = []
        botName = json["botName"]?.stringValue
        canDecide = false
    }

    private init?(_ json: JSONValue, sessionId: String, canDecide: Bool) {
        guard json["status"]?.stringValue == "paused", let id = json["id"]?.stringValue, !id.isEmpty,
              let code = json["code"]?.stringValue.flatMap(Code.init(rawValue:)), code != .away,
              let count = json["count"]?.numberValue.flatMap({ Int(exactly: $0.rounded()) }) else { return nil }
        self.id = id
        self.sessionId = sessionId
        self.code = code
        self.count = count
        self.canDecide = canDecide
        botName = json["botName"]?.stringValue
        candidates = (json["candidates"]?.arrayValue ?? []).compactMap {
            guard let sessionId = $0["sessionId"]?.stringValue, let title = $0["title"]?.stringValue else { return nil }
            return Candidate(sessionId: sessionId, title: title)
        }
    }

    var headline: String {
        switch code {
        case .repeat: String(localized: "The bot repeated the same action \(count) times and stopped.")
        case .cycle: String(localized: "The bot went back and forth between the same steps \(count) times and stopped.")
        case .error: String(localized: "The bot ran into the same problem \(count) times and stopped.")
        case .away: String(localized: "This Bot is paused. It will reply when it is back.")
        }
    }

    var hint: String {
        canDecide
            ? String(localized: "Nothing is lost. Choose what happens next.")
            : String(localized: "Whoever takes care of this Bot decides. A new message from you also gets it going.")
    }
}

enum TurnPauseAction: String, Sendable {
    case `continue`, reassign, cancel

    /// The button's word, or what it says while its answer is on its way.
    func label(working: Bool) -> String {
        switch self {
        case .continue: working ? String(localized: "Continuing…") : String(localized: "Continue")
        case .reassign: working ? String(localized: "Reassigning…") : String(localized: "Reassign")
        case .cancel: working ? String(localized: "Cancelling…") : String(localized: "Cancel")
        }
    }
}

/// What the server said of one answer.
enum TurnPauseResult: Equatable, Sendable {
    /// Taken now, or by an earlier tap: either way what was asked is done.
    case done
    case settled, expired, gone, refused, failed

    init(refusedWith status: Int?) {
        switch status {
        case 409: self = .settled
        case 410: self = .expired
        case 404: self = .gone
        case 403: self = .refused
        default: self = .failed
        }
    }

    /// The pause is over, whoever ended it.
    var closes: Bool { self != .refused && self != .failed }

    var failure: String? {
        switch self {
        case .done: nil
        case .settled: String(localized: "This was already handled somewhere else.")
        case .expired: String(localized: "This waited too long and was let go. Send a new message to continue.")
        case .gone: String(localized: "This pause is no longer here.")
        case .refused: String(localized: "You cannot do this here.")
        case .failed: String(localized: "Could not send your answer. Try again.")
        }
    }
}
