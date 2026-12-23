import Foundation

/// What the app and the server say to each other about a bot's WhatsApp number (MEP-174), as
/// `/mexerica-whatsapp` answers it. Pure parsing, so both directions of the contract are tested
/// without a device. Anything the app cannot read is nothing: no WhatsApp screen.
enum MexericaWhatsapp {
    /// The offer of `GET /mexerica-whatsapp/capabilities`. Absent (404, off, an older server) means
    /// the area does not exist and nothing about WhatsApp is shown.
    struct Capabilities: Equatable, Sendable {
        var riskNoticeVersion: Int
        var pairing: [String]
        var wake: [String]
        var power: [String]
        var sendModes: [String]
        var intervalMinutes: ClosedRange<Int>
        var retentionDays: [Int]
        var localDisconnect: Bool
        /// The bot's contacts list (`/contacts`) exists on this server.
        var inbox: Bool
        /// The bridge and the message content live on the bot's own computer.
        var host = false
    }

    /// Why the bot's last WhatsApp turn did not run; the reasons the app does not know read as `other`.
    struct TurnRefusal: Equatable, Sendable {
        var reason: String
        var at: Date?
    }

    struct Settings: Equatable, Sendable {
        var wake: String
        var intervalMinutes: Int
        var power: String
        var sendMode: String
        var retentionDays: Int?
        /// False only when the server says the owner picked none yet, so none is applied.
        var retentionChosen = true
    }

    /// `GET /:teamId/bots/:botId`: never the session, the QR history or the full number.
    struct Number: Equatable, Sendable {
        var state: String
        var maskedNumber: String?
        var pairedAt: Date?
        var settings: Settings
        var riskAccepted: Bool
        /// Nil on a server without the field and when the last turn ran.
        var turnRefusal: TurnRefusal?

        var linked: Bool { state == "connected" || state == "reconnecting" }
    }

    /// `GET /agent/mexerica-transcription/capabilities`: `{}` on a server without transcription.
    struct TranscriptionOffer: Equatable, Sendable {
        var media: [String]
        var contacts: [String]
    }

    /// `GET/PUT /:teamId/bots/:botId/transcription`; `pending` while the bridge has not confirmed a change.
    struct Transcription: Equatable, Sendable {
        var audio: Bool
        var video: Bool
        var contacts: String
        var ready: Bool
        var pending: Bool
    }

    enum PairingEvent: Equatable, Sendable {
        case qr(String)
        case state(String)
        case closed
    }

    /// A refusal from the server: its status and error code.
    struct Refused: Error, Equatable, Sendable {
        let status: Int
        let code: String?
    }

    /// How a disconnect ended when something kept on the bot's computer was not deleted.
    static let contentLeft = "content-left"

    static func disconnectResult(_ body: JSONValue?) -> String {
        body?["contentLeft"]?.boolValue == true ? contentLeft : body?["result"]?.stringValue ?? ""
    }

    /// The version of the risk notice whose text this app carries.
    static let riskNoticeVersion = 1
    static let states = ["off", "pairing", "connected", "reconnecting", "needs-reconnect"]

    static func capabilities(_ body: JSONValue?) -> Capabilities? {
        guard let body, int(body["version"]) == 1, body["official"]?.boolValue == false,
              let notice = int(body["riskNoticeVersion"]), notice > 0,
              let pairing = strings(body["pairing"]), !pairing.isEmpty,
              let min = int(body["intervalMinutes"]?["min"]), let max = int(body["intervalMinutes"]?["max"]), min <= max
        else { return nil }
        return Capabilities(
            riskNoticeVersion: notice, pairing: pairing, wake: strings(body["wake"]) ?? [], power: strings(body["power"]) ?? [],
            sendModes: strings(body["sendModes"]) ?? [], intervalMinutes: min...max,
            retentionDays: (body["inbox"]?["retentionDays"]?.arrayValue ?? []).compactMap(int),
            localDisconnect: body["disconnect"]?["local"]?.boolValue == true, inbox: body["inbox"]?.objectValue != nil,
            host: body["host"]?.boolValue == true)
    }

    static func number(_ body: JSONValue?) -> Number? {
        guard let body, let state = body["state"]?.stringValue, let risk = body["riskAccepted"]?.boolValue,
              let settings = body["settings"], let wake = settings["wake"]?.stringValue,
              let interval = int(settings["intervalMinutes"]), let power = settings["power"]?.stringValue,
              let sendMode = settings["sendMode"]?.stringValue
        else { return nil }
        return Number(
            state: state, maskedNumber: body["maskedNumber"]?.stringValue, pairedAt: date(body["pairedAt"]),
            settings: Settings(wake: wake, intervalMinutes: interval, power: power, sendMode: sendMode,
                               retentionDays: int(settings["retentionDays"]),
                               retentionChosen: settings["retentionChosen"]?.boolValue != false),
            riskAccepted: risk, turnRefusal: turnRefusal(body["turnRefusal"]))
    }

    static func turnRefusal(_ body: JSONValue?) -> TurnRefusal? {
        guard let reason = body?["reason"]?.stringValue, !reason.isEmpty else { return nil }
        return TurnRefusal(reason: reason, at: date(body?["at"]))
    }

    static func transcriptionOffer(_ body: JSONValue?) -> TranscriptionOffer? {
        guard let offer = body?["transcription"], int(offer["version"]) == 1,
              let media = strings(offer["media"]), !media.isEmpty else { return nil }
        return TranscriptionOffer(media: media, contacts: strings(offer["contacts"]) ?? [])
    }

    static func transcription(_ body: JSONValue?, pending: Bool = false) -> Transcription? {
        guard let settings = body?["transcription"], let audio = settings["audio"]?.boolValue,
              let video = settings["video"]?.boolValue else { return nil }
        return Transcription(audio: audio, video: video, contacts: settings["contacts"]?.stringValue ?? "marked",
                             ready: body?["ready"]?.boolValue == true, pending: pending || body?["pending"]?.boolValue == true)
    }

    /// One event of `GET .../pair/events`; pings and anything unknown are nothing.
    static func pairingEvent(name: String?, data: String) -> PairingEvent? {
        let body = JSONValue.parse(data)
        switch name {
        case "qr": return body?["qr"]?.stringValue.map(PairingEvent.qr)
        case "state": return body?["state"]?.stringValue.map(PairingEvent.state)
        case "closed": return .closed
        default: return nil
        }
    }

    /// The digits WhatsApp asks for a code: the full number with country code, 8 to 15 digits.
    static func phoneDigits(_ text: String) -> String? {
        let digits = text.filter(\.isASCII).filter(\.isNumber)
        return (8...15).contains(digits.count) ? digits : nil
    }

    /// Only the values both this app and the server know are offered.
    static func offered(_ server: [String], known: [String]) -> [String] { known.filter(server.contains) }

    private static func int(_ value: JSONValue?) -> Int? {
        guard let number = value?.numberValue, number == number.rounded(), abs(number) < 1e9 else { return nil }
        return Int(number)
    }

    private static func strings(_ value: JSONValue?) -> [String]? { value?.arrayValue?.compactMap(\.stringValue) }

    private static func date(_ value: JSONValue?) -> Date? {
        guard let text = value?.stringValue else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: text) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: text)
    }
}
