import Foundation

/// Only this call's visible words, in memory. The relay revises the whole current turn.
nonisolated struct LiveCallTranscript: Sendable {
    enum Speaker: String, Sendable { case user, assistant }

    struct Line: Identifiable, Equatable, Sendable {
        let id: Int
        let speaker: Speaker
        var text: String
        var complete: Bool
    }

    private(set) var lines: [Line] = []
    private var next = 0

    mutating func update(_ speaker: Speaker, text: String, complete: Bool) {
        if let last = lines.last, last.speaker == speaker, !last.complete {
            lines[lines.count - 1] = Line(id: last.id, speaker: speaker, text: text, complete: complete)
        } else {
            lines.append(Line(id: next, speaker: speaker, text: text, complete: complete))
            next += 1
            if lines.count > 256 { lines.removeFirst() }
        }
    }
}

/// What the server says on a live call's socket (protocol version 1). Audio comes as binary frames, each one
/// right after its `audio {seq}`. A message this app does not know reads as nil and is ignored.
nonisolated enum LiveCallServerMessage: Equatable, Sendable {
    static let maximumMessageBytes = 24_000 * 2 * 30
    static let maximumTextBytes = 64 * 1024

    /// `pace` comes only from a server that can change it on this call; without it the app never asks for one.
    case ready(maxCallSeconds: Int, silenceSeconds: Int?, pace: String? = nil, destination: String? = nil)
    /// What became of a pace the app asked for.
    case pace(String, applied: Bool)
    case phase(String)
    case transcript(LiveCallTranscript.Speaker, String, complete: Bool)
    case audio(seq: Int)
    case flush(seq: Int)
    case notice(String)
    case card(id: String, canAllowByVoice: Bool)
    /// What became of a card, only in a call opened to show what waits.
    case cardState(id: String, state: String)
    /// The server asks whether this iPhone knows a place the person named, only in a call opened with `places`.
    case place(id: String, name: String)
    /// The person said yes to the whole automation: this iPhone creates it.
    case placeCreate(id: String, leaving: Bool, task: String)
    case ending(reason: String, inSeconds: Int)
    case endingCancelled
    case ended(reason: String)
    case ping(n: Int)

    static func parse(_ text: String) -> LiveCallServerMessage? {
        guard text.utf8.count <= maximumTextBytes,
              let root = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
              let type = root["type"] as? String else { return nil }
        let text = { (key: String) in (root[key] as? String).flatMap { $0.isEmpty || $0.count > 64 ? nil : $0 } }
        switch type {
        case "ready":
            let limits = root["limits"] as? [String: Any]
            guard let max = count(limits?["maxCallSeconds"]) else { return nil }
            return .ready(maxCallSeconds: max, silenceSeconds: count(limits?["silenceSeconds"]), pace: text("pace").flatMap(LiveCallPace.known),
                          destination: words(root["destination"], max: 200))
        case "pace": return text("value").flatMap(LiveCallPace.known).map { .pace($0, applied: root["applied"] as? Bool == true) }
        case "phase": return text("name").map(LiveCallServerMessage.phase)
        case "transcript":
            guard let speaker = text("role").flatMap(LiveCallTranscript.Speaker.init(rawValue:)),
                  let line = words(root["text"], max: 16_384), !line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  let flag = root["final"] as? NSNumber, CFGetTypeID(flag) == CFBooleanGetTypeID() else { return nil }
            return .transcript(speaker, line, complete: flag.boolValue)
        case "audio": return count(root["seq"]).map { .audio(seq: $0) }
        case "flush": return count(root["seq"]).map { .flush(seq: $0) }
        case "notice": return text("code").map(LiveCallServerMessage.notice)
        case "card":
            guard let id = text("id") else { return nil }
            return .card(id: id, canAllowByVoice: root["canAllowByVoice"] as? Bool == true)
        case "card_state":
            guard let id = text("id"), let state = text("state") else { return nil }
            return .cardState(id: id, state: state)
        case "place":
            guard let id = text("id"), let name = words(root["place"], max: 80) else { return nil }
            return .place(id: id, name: name)
        case "place_create":
            guard let id = text("id"), let event = text("event"), ["arrive", "leave"].contains(event),
                  let task = words(root["task"], max: 1000) else { return nil }
            return .placeCreate(id: id, leaving: event == "leave", task: task)
        case "ending":
            guard let reason = text("reason"), let seconds = count(root["inSeconds"]) else { return nil }
            return .ending(reason: reason, inSeconds: seconds)
        case "ending_cancelled": return .endingCancelled
        case "ended": return text("reason").map { .ended(reason: $0) }
        case "ping": return count(root["n"]).map { .ping(n: $0) }
        default: return nil
        }
    }

    private static func words(_ value: Any?, max: Int) -> String? {
        (value as? String).flatMap { $0.isEmpty || $0.utf16.count > max ? nil : $0 }
    }

    private static func count(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let double = number.doubleValue
        guard double >= 0, double == double.rounded(), double <= Double(Int32.max) else { return nil }
        return Int(double)
    }
}

/// The speaking pace of an open call: `current` is the one the voice confirmed, never the one just asked for.
nonisolated struct LiveCallPace: Equatable, Sendable {
    static let values = ["slow", "normal", "fast"]
    static func known(_ value: String) -> String? { values.contains(value) ? value : nil }

    private(set) var current: String
    private(set) var asked: String?
    private(set) var refused = false

    init(_ current: String) { self.current = current }

    /// Whether the server is to be asked: one pace at a time, and never the one already in use.
    mutating func ask(_ value: String) -> Bool {
        guard asked == nil, value != current, Self.known(value) != nil else { return false }
        asked = value
        refused = false
        return true
    }

    mutating func answered(_ value: String, applied: Bool) {
        // A late answer to a pace asked for before: the one asked for now still waits for its own.
        if let asked, asked != value {
            if applied { current = value }
            return
        }
        asked = nil
        refused = !applied
        if applied { current = value }
    }
}

nonisolated struct LiveCallOpeningBuffer {
    enum Packet: Equatable {
        case control(LiveCallServerMessage)
        case audio(Data)

        var bypassesOpening: Bool {
            switch self {
            case .control(.ping), .control(.ended): true
            default: false
            }
        }

        var bytes: Int {
            switch self {
            case .audio(let pcm): pcm.count
            case .control(.phase(let text)), .control(.notice(let text)), .control(.card(let text, _)),
                 .control(.cardState(let text, _)), .control(.ending(let text, _)), .control(.ended(let text)): text.utf8.count
            case .control(.transcript(_, let text, _)), .control(.place(_, let text)), .control(.placeCreate(_, _, let text)): text.utf8.count
            default: 0
            }
        }
    }

    private var packets: [Packet] = []
    private var bytes = 0

    mutating func append(_ packet: Packet) -> Bool {
        guard packets.count < 1024, packet.bytes <= LiveCallServerMessage.maximumMessageBytes - bytes else { return false }
        packets.append(packet)
        bytes += packet.bytes
        return true
    }

    mutating func take() -> Packet? {
        guard !packets.isEmpty else { return nil }
        let packet = packets.removeFirst()
        bytes -= packet.bytes
        return packet
    }
}

/// The few controls the app may send; the server closes a call on anything else.
nonisolated enum LiveCallAppMessage {
    /// 40 ms of PCM16 LE mono at 24 kHz: the size of every microphone frame.
    static let frameBytes = 1920

    static func mute(_ on: Bool) -> String { #"{"type":"mute","on":\#(on)}"# }
    static func played(seq: Int, ms: Int) -> String { #"{"type":"played","seq":\#(seq),"ms":\#(ms)}"# }
    static func pace(_ value: String) -> String { #"{"type":"pace","value":"\#(value)"}"# }
    static func pong(_ n: Int) -> String { #"{"type":"pong","n":\#(n)}"# }
    /// The yes or no of a button, only in a call the server said takes it.
    static func answer(card: String, allow: Bool) -> String { #"{"type":"answer","card":"\#(card)","allow":\#(allow)}"# }
    /// The conversation whose waits the call reads now, nil for its own again, only in a call the server said may.
    static func waiting(session: String?) -> String {
        let id = session.flatMap { try? JSONEncoder().encode($0) }.map { String(decoding: $0, as: UTF8.self) }
        return #"{"type":"waiting","session":\#(id ?? "null")}"#
    }
    /// Whether an automation can start at the place asked about, and whether one was created; never which places there are.
    static func place(id: String, state: String) -> String { #"{"type":"place","id":"\#(id)","state":"\#(state)"}"# }
    static func placeCreated(id: String, ok: Bool) -> String { #"{"type":"place_created","id":"\#(id)","ok":\#(ok)}"# }
    static let hangup = #"{"type":"hangup"}"#
}

/// Which binary frame belongs to which `audio {seq}`, what a `flush` drops and when to say `played`.
/// The server ends a call that sends more than 10 `played` a second, so one goes out at most every 125 ms, a margin
/// for messages the network bunches up; one that comes too soon is owed and goes out by `due` once the time passed.
nonisolated struct LiveCallPlayback: Equatable, Sendable {
    /// While more is queued, `played` waits this long; when the voice stops, only the floor.
    static let playedEveryMs = 200
    static let playedFloorMs = 125

    private(set) var announced: Int?
    private(set) var flushed = 0
    private(set) var queued = 0
    private(set) var reported = 0
    private(set) var heardMs = 0
    /// The newest heard or flushed seq not yet said.
    private(set) var owed: Int?
    private var reportedAt = -Int.max / 2
    private var rejected = false
    private var lastAudible = 0
    private var lastHeard = 0

    mutating func announce(_ seq: Int) { announced = seq }

    /// The seq of a binary frame that should play, or nil for one without an `audio` or already flushed.
    mutating func frame(audible: @autoclosure () -> Bool = true) -> Int? {
        guard !rejected, let seq = announced else { return nil }
        announced = nil
        guard seq > flushed else { return nil }
        queued += 1
        if audible() { lastAudible = max(lastAudible, seq) }
        return seq
    }

    /// Drops what was not heard and owes a `played` saying the voice stopped at the flush.
    mutating func flush(_ seq: Int, nowMs: Int) -> String? {
        flushed = max(flushed, seq)
        queued = 0
        owe(seq)
        return due(nowMs: nowMs)
    }

    /// One frame finished playing; the `played` to send, if it is time.
    mutating func heard(seq: Int, ms: Int, nowMs: Int) -> String? {
        guard !rejected, seq > flushed else { return nil }
        queued = max(0, queued - 1)
        lastHeard = max(lastHeard, seq)
        heardMs += ms
        owe(seq)
        return due(nowMs: nowMs)
    }

    /// The owed `played`, once its wait passed: 200 ms while more is queued, the floor when the voice stopped.
    mutating func due(nowMs: Int) -> String? {
        guard let seq = owed, nowMs - reportedAt >= (queued == 0 ? Self.playedFloorMs : Self.playedEveryMs) else { return nil }
        owed = nil
        reported = seq
        reportedAt = nowMs
        return LiveCallAppMessage.played(seq: seq, ms: heardMs)
    }

    var playing: Bool { queued > 0 }
    var speaking: Bool { playing && lastAudible > max(flushed, lastHeard) }

    mutating func reject() {
        rejected = true
        announced = nil
        queued = 0
        owed = nil
    }

    private mutating func owe(_ seq: Int) {
        if seq > max(reported, owed ?? 0) { owed = seq }
    }
}

/// Translate the relay’s status codes in the app.
nonisolated enum LiveCallWords {
    static func ended(_ reason: String?) -> String? {
        switch reason {
        case nil, "hangup", "goodbye": nil
        case "silence": String(localized: "The call ended after a long silence.")
        case "limit": String(localized: "The call reached its time limit.")
        case "dropped": String(localized: "The call was cut off.")
        case "key": String(localized: "The provider did not accept this key.")
        case "busy": String(localized: "The voice provider is busy. Try again in a moment.")
        case "server": String(localized: "The server is restarting. Call again in a moment.")
        case "consent": String(localized: "Voice is off for this account now.")
        case "connection": String(localized: "The provider's connection reached its time limit. Call again.")
        case "lost": String(localized: "The connection to the voice service was lost and could not be restored. Call again.")
        case "audio": String(localized: "Could not open the microphone.")
        case "playback", "protocol": String(localized: "The call was cut off.")
        case "unreachable": String(localized: "Could not connect the call. Try again.")
        default: String(localized: "The voice provider ended the call.")
        }
    }

    static func ending(_ reason: String, inSeconds: Int) -> String {
        switch reason {
        case "silence": String(localized: "The call ends in \(inSeconds) s because of silence. Speak to keep going.")
        case "limit": String(localized: "The call reaches its time limit in \(inSeconds) s.")
        default: String(localized: "The call ends in \(inSeconds) s.")
        }
    }
}

/// A call's state as the server's messages move it, kept apart from audio, the socket and the screen.
nonisolated struct LiveCallState: Sendable {
    enum Phase: Equatable, Sendable {
        case connecting
        case live
        /// Why it ended, in words, or nil when the person or a goodbye ended it.
        case ended(String?)
    }

    enum Effect: Equatable, Sendable {
        case send(String)
        case interrupt
        /// Closes the socket, saying `hangup` first when the call ends from this side.
        case close(hangUp: Bool)
    }

    /// How long the server has to say `ready` once the socket is asked for.
    static let readySeconds = 15

    private(set) var phase = Phase.connecting
    /// The warning on screen while the call is about to end.
    private(set) var ending: String?
    /// The last card the server announced could be allowed out loud.
    private(set) var cardByVoice = false
    private(set) var maxCallSeconds = 0
    /// Nil when this call cannot change its pace: a Gemini call, or a server that does not offer it.
    private(set) var pace: LiveCallPace?
    var playback = LiveCallPlayback()

    var ended: Bool { if case .ended = phase { true } else { false } }

    mutating func audioStarted(maxCallSeconds: Int, pace: String? = nil) {
        guard phase == .connecting else { return }
        phase = .live
        self.pace = pace.map(LiveCallPace.init)
        self.maxCallSeconds = maxCallSeconds
    }

    /// Asks for a pace; it counts only once the server says the voice took it.
    mutating func askPace(_ value: String) -> [Effect] {
        guard phase == .live, pace?.ask(value) == true else { return [] }
        return [.send(LiveCallAppMessage.pace(value))]
    }

    mutating func receive(_ message: LiveCallServerMessage, nowMs: Int) -> [Effect] {
        guard !ended else { return [] }
        switch message {
        case .pace(let value, let applied):
            pace?.answered(value, applied: applied)
            return []
        case .ready, .phase, .notice, .cardState, .place, .placeCreate, .transcript:
            return []
        case .audio(let seq):
            playback.announce(seq)
            return []
        case .flush(let seq):
            return [.interrupt] + (playback.flush(seq, nowMs: nowMs).map { [.send($0)] } ?? [])
        case .card(_, let byVoice):
            cardByVoice = byVoice
            return []
        case .ending(let reason, let seconds):
            ending = LiveCallWords.ending(reason, inSeconds: seconds)
            return []
        case .endingCancelled:
            ending = nil
            return []
        case .ended(let reason):
            return end(LiveCallWords.ended(reason), hangUp: false)
        case .ping(let n):
            return [.send(LiveCallAppMessage.pong(n))]
        }
    }

    /// The person hangs up: the server hears it, then the socket closes.
    mutating func hangUp() -> [Effect] { end(nil, hangUp: true) }

    /// Ends the call from this side with the words to show, such as when the server never says `ready`
    /// or the audio fails.
    mutating func fail(_ why: String?) -> [Effect] { end(why, hangUp: true) }

    mutating func rejectPlayback() -> [Effect] {
        playback.reject()
        return fail(LiveCallWords.ended("playback"))
    }

    /// The socket closed without an `ended`: the call was cut off.
    mutating func dropped(_ why: String? = nil) -> [Effect] { end(why ?? LiveCallWords.ended("dropped"), hangUp: false) }

    private mutating func end(_ why: String?, hangUp: Bool) -> [Effect] {
        guard !ended else { return [] }
        phase = .ended(why)
        ending = nil
        return [.close(hangUp: hangUp)]
    }
}
