import Foundation

/// What the car may show of a Bot: its name and how it stands. Never a message, a title of a
/// conversation or anything a Bot said: the car's screen shows names, counts and state only.
nonisolated struct CarPlayBot: Equatable, Sendable {
    enum State: Equatable, Sendable { case waiting, working, idle }

    let teamId: String
    /// The Bot's own conversation, the one a call talks to.
    let botId: String
    let name: String
    let state: State
    /// Its Mexeriquinha and the tint it sits on, nil for the ones its id picks.
    var avatar: String? = nil
    var background: String? = nil

    var face: CarPlayFace { .bot(id: botId, avatar: avatar, background: background) }
}

/// Who a row calls.
nonisolated enum CarPlayTarget: Equatable, Sendable {
    case berga(teamId: String)
    case bot(teamId: String, botId: String)
    /// A conversation with something waiting: the call reads it out and takes the answer.
    case waiting(teamId: String, sessionId: String, kind: CarPlayAsk.Kind)
}

nonisolated struct CarPlayRow: Equatable, Sendable {
    let target: CarPlayTarget
    let title: String
    let detail: String?
    var face = CarPlayFace.app
    var mark: CarPlayMark? = nil
}

/// The root list: Berga first, as the main one, then the Bots, within what the car lists.
nonisolated struct CarPlayList: Equatable, Sendable {
    /// Some cars list twelve rows and no more (CarPlay Developer Guide); the template may allow more.
    static let floor = 12

    var main: [CarPlayRow] = []
    var bots: [CarPlayRow] = []

    /// The faces to tap at the top: Berga and the first Bots, as many as one row shows.
    var quick: [CarPlayRow] { Array((main + bots).prefix(4)) }

    /// Nothing to list: nobody is signed in.
    init() {}

    /// `berga` is how many things wait on the person there, nil where the server has no Berga.
    /// Bots that wait on the person come first, then the ones at work, each group as it was listed.
    init(teamId: String?, berga: Int?, bots: [CarPlayBot], limit: Int = CarPlayList.floor) {
        guard let teamId, limit > 0 else { return }
        if let berga {
            main = [CarPlayRow(target: .berga(teamId: teamId), title: CarPlayWords.berga, detail: CarPlayWords.berga(waiting: berga),
                               face: .berga, mark: berga > 0 ? .waiting : nil)]
        }
        let mine = bots.filter { $0.teamId == teamId && !$0.name.isEmpty }
        let ranked = [CarPlayBot.State.waiting, .working, .idle].flatMap { state in mine.filter { $0.state == state } }
        self.bots = ranked.prefix(max(0, limit - main.count)).map {
            CarPlayRow(target: .bot(teamId: $0.teamId, botId: $0.botId), title: $0.name, detail: CarPlayWords.state($0.state),
                       face: $0.face, mark: $0.state == .waiting ? .waiting : $0.state == .working ? .working : nil)
        }
    }
}

/// The sign-in a list was made for and a call was opened with: whose, on which sign-in, in which team.
nonisolated struct CarPlaySignIn: Equatable, Sendable {
    let token: String
    let userID: String
    let teamId: String?
}

/// What has to hold before the car calls, opens the microphone and goes on with a call.
nonisolated enum CarPlayGate {
    /// A row is called only for the sign-in its list was made for, while that is still the active one
    /// on the iPhone (same person, same sign-in, same team, AI sharing accepted), and in that team.
    static func mayCall(_ row: CarPlayRow, listed: CarPlaySignIn?, active: CarPlaySignIn?) -> Bool {
        guard let listed, listed == active, let team = listed.teamId else { return false }
        switch row.target {
        case .berga(let teamId), .bot(let teamId, _), .waiting(let teamId, _, _): return teamId == team
        }
    }

    /// What waits is opened only where the server reads it in a call (`cards`); elsewhere its row only tells it is there.
    static func opens(_ row: CarPlayRow, cards: Int?) -> Bool {
        if case .waiting = row.target { cards == 1 } else { true }
    }

    /// While a call goes on, only what waits opens, inside it, where the server reads it there (`reads`).
    static func opensInCall(_ row: CarPlayRow, reads: Bool) -> Bool {
        if case .waiting = row.target { reads } else { false }
    }

    /// A call goes on only while the sign-in it was opened with is the active one.
    static func holds(_ opened: CarPlaySignIn, active: CarPlaySignIn?) -> Bool { opened == active }

    /// The call starts only once the voice screen, the one with the button that ends it, is really
    /// shown, the car is still connected and this is still the call that screen was opened for.
    static func mayOpenAudio(presented: Bool?, connected: Bool, sameCall: Bool) -> Bool {
        presented == true && connected && sameCall
    }

    /// Berga is called only where the server offers it, in an offer read for this very call.
    static func bergaOffered(_ version: Int?, readAt: Date?, asked: Date) -> Bool {
        guard let readAt else { return false }
        return version == 1 && readAt >= asked
    }
}

nonisolated struct CarPlayAudioRoute<Port: Equatable & Sendable>: Equatable, Sendable {
    enum Readiness { case ready, wait, unavailable }
    enum Action { case keep, resume, route, format, configuration }

    let inputs: [Port]
    let outputs: [Port]

    func waitForOutputBeforeSelection(car: Port, inputOffered: Bool) -> Bool {
        !inputOffered && !outputs.contains(car)
    }

    func shouldPreferInput(car: Port, inputOffered: Bool) -> Bool {
        inputOffered && !inputs.contains(car)
    }

    func canStart(car: Port, requiresCarInput: Bool) -> Bool {
        outputs.contains(car) && (requiresCarInput ? inputs.contains(car) : !inputs.isEmpty)
    }

    static func readiness(matches: Bool, beforeDeadline: Bool) -> Readiness {
        if matches { return .ready }
        return beforeDeadline ? .wait : .unavailable
    }

    func action(on current: Self, engineRunning: Bool, sameInputFormat: Bool, mayResume: Bool, voiceQueued: Bool) -> Action {
        if current != self { return .route }
        if !sameInputFormat { return .format }
        if engineRunning { return .keep }
        return mayResume && !voiceQueued ? .resume : .configuration
    }
}

nonisolated struct CarPlayAudioValidity {
    private(set) var running = false
    private(set) var valid = true

    mutating func start() -> Bool {
        guard valid, !running else { return false }
        running = true
        return true
    }

    mutating func invalidate() -> Bool {
        guard valid else { return false }
        valid = false
        return true
    }

    mutating func stop() {
        running = false
        valid = false
    }
}

/// The five states of the car's voice screen. The phone's call has six: an approval that waits is
/// shown as the Bot at work, and the call's own voice says that something waits.
nonisolated enum CarPlayVoiceState: String, CaseIterable, Sendable {
    case connecting, listening, speaking, working, ended

    var title: String {
        switch self {
        case .connecting: String(localized: "Connecting…")
        case .listening: String(localized: "Listening")
        case .speaking: String(localized: "Speaking")
        case .working: String(localized: "The Bot is working")
        case .ended: String(localized: "Call ended")
        }
    }
}

/// Why a call could not start or went on, in the few words the car shows. None asks the driver to
/// pick up the iPhone, and none names a setting, a provider or a key.
nonisolated enum CarPlayFailure: Equatable, Sendable {
    case signedOut, offline, notSetUp, microphone, callActive, busy, unavailable, consent, noComputer, provider, nothingWaits

    /// From the code a call ended with: a refusal of the server, the reason it sent, or what failed
    /// on this side. nil for an end that is not a failure (a hang up, a goodbye, silence, the limit).
    init?(code: String?, status: Int? = nil) {
        if status == 401 { self = .signedOut; return }
        switch code {
        case nil, "hangup", "goodbye", "silence", "limit", "connection": return nil
        case "voice_key_missing", "voice_key_invalid", "key", "voice_no_realtime_model",
             "voice_model_unavailable", "voice_voice_unavailable": self = .notSetUp
        case "microphone", "audio": self = .microphone
        case "voice_call_active": self = .callActive
        case "voice_relay_busy", "busy", "server", "voice_calls_limited", "voice_provider_limited": self = .busy
        case "provider", "voice_provider_unreachable", "voice_provider_refused": self = .provider
        case "ai_consent_required", "consent", "account_deletion_pending", "voice_gemini_terms_required",
             "voice_gemini_terms_changed", "voice_gemini_terms_unknown": self = .consent
        case "unreachable", "dropped": self = .offline
        default: self = .unavailable
        }
    }

    var words: String {
        switch self {
        case .signedOut: String(localized: "Sign in to Mexerica to talk.")
        case .offline: String(localized: "No connection. Try again.")
        case .notSetUp: String(localized: "Voice is not set up.")
        case .microphone: String(localized: "Microphone unavailable.")
        case .callActive: String(localized: "A call is already open.")
        case .busy: String(localized: "Server busy. Try again.")
        case .unavailable: String(localized: "Live voice is not available.")
        case .consent: String(localized: "Your account is missing an agreement.")
        case .noComputer: String(localized: "Berga is not available now.")
        case .provider: String(localized: "The call was cut off.")
        case .nothingWaits: CarPlayWords.nothingWaits
        }
    }
}

nonisolated enum CarPlayWords {
    static let berga = "Berga"
    static var botsSection: String { String(localized: "Bots") }
    static var end: String { String(localized: "Hang up") }
    static var back: String { String(localized: "Back") }
    static var inCall: String { String(localized: "In a call. Tap to return") }
    static var ok: String { String(localized: "OK") }

    static func berga(waiting: Int) -> String? { waiting > 0 ? CarPlayWords.waiting(waiting) : nil }

    static func waiting(_ count: Int) -> String {
        count == 1 ? String(localized: "1 waiting for you") : String(localized: "\(count) waiting for you")
    }

    static func state(_ state: CarPlayBot.State) -> String? {
        switch state {
        case .waiting: String(localized: "Waiting for you")
        case .working: String(localized: "Working")
        case .idle: nil
        }
    }
}
