import Foundation
import Observation

/// The Bot voice routes of a Mexerica server (MEP-1450), sent like the other voice calls: the person's session, the
/// AI sharing notice, the selected team, no redirects. A refusal is shown in plain words and never answered by
/// another provider, another voice or somebody else's key.
enum BotVoiceAPI {
    private static func team(_ teamId: String) -> [URLQueryItem] { [URLQueryItem(name: "teamId", value: teamId)] }

    /// The read aloud routes ask for the backup (MEP-1449) only where it is offered; the other areas never do.
    private static func query(_ area: BotVoiceArea, teamId: String, reserve: Bool) -> [URLQueryItem] {
        team(teamId) + (reserve && area == .readAloud ? [URLQueryItem(name: "reserveVersion", value: String(VoiceReserve.version))] : [])
    }

    /// The team's offer; nil where the server has no Bot voices (an older one, or voice off), so nothing new is asked.
    static func offer(teamId: String, token: String) async throws -> BotVoiceAreasOffer? {
        let (data, status) = try await VoiceAPI.send("GET", "mexerica-voice/capabilities", token: token, query: team(teamId))
        if status == 404 || status == 403 { return nil }
        guard (200..<300).contains(status) else { throw NuphosAPI.Failure.http(status, message: nil, serverCode: nil) }
        guard (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else { throw NuphosAPI.Failure.invalidResponse }
        return BotVoiceAreasOffer.parse(data)
    }

    /// One area of up to `maxBots` Bots; the server leaves out those the person cannot reach.
    static func views(_ area: BotVoiceArea, ids: [String], teamId: String, token: String, reserve: Bool = false) async throws
        -> (views: [String: BotVoiceView], unreadable: Set<String>) {
        let data = try await VoiceAPI.checked("GET", "mexerica-voice/bots/settings/\(area.rawValue)", token: token, expect: 200,
                                              query: query(area, teamId: teamId, reserve: reserve) + [URLQueryItem(name: "ids", value: ids.joined(separator: ","))])
        guard let list = BotVoiceView.parseList(area, data, asked: ids, reserve: reserve) else { throw NuphosAPI.Failure.invalidResponse }
        return list
    }

    static func view(_ area: BotVoiceArea, botId: String, teamId: String, token: String, reserve: Bool = false) async throws -> BotVoiceView {
        let data = try await VoiceAPI.checked("GET", "mexerica-voice/bots/\(botId)/settings/\(area.rawValue)", token: token, expect: 200,
                                              query: query(area, teamId: teamId, reserve: reserve))
        guard let view = BotVoiceView.parseOne(area, data, reserve: reserve) else { throw NuphosAPI.Failure.invalidResponse }
        return view
    }

    /// `keepValue` changes only the backup; `.keep` leaves the backup as saved.
    static func change(_ area: BotVoiceArea, botId: String, value: BotVoiceValue?, ifRevision: String, teamId: String,
                       token: String, reserve: Bool = false, keepValue: Bool = false,
                       backup: VoiceReserveEdit<ReadReserve> = .keep) async throws -> BotVoiceSaved {
        let body = try JSONSerialization.data(withJSONObject: BotVoiceChange.body(value: value, ifRevision: ifRevision, keepValue: keepValue,
                                                                                  reserve: backup))
        let data = try await VoiceAPI.checked("PATCH", "mexerica-voice/bots/\(botId)/settings/\(area.rawValue)", token: token, body: body,
                                              expect: 200, query: query(area, teamId: teamId, reserve: reserve))
        guard let saved = BotVoiceSaved.parseOne(area, data, reserve: reserve) else { throw NuphosAPI.Failure.invalidResponse }
        return saved
    }

    static func batch(_ area: BotVoiceArea, value: BotVoiceValue?, bots: [(botId: String, ifRevision: String)], teamId: String,
                      token: String, reserve: Bool = false, keepValue: Bool = false,
                      backup: VoiceReserveEdit<ReadReserve> = .keep) async throws -> [BotVoiceResult] {
        let body = try JSONSerialization.data(withJSONObject: BotVoiceChange.batchBody(value: value, bots: bots, keepValue: keepValue,
                                                                                       reserve: backup))
        let data = try await VoiceAPI.checked("POST", "mexerica-voice/bots/settings/\(area.rawValue)/batch", token: token, body: body,
                                              expect: 200, query: query(area, teamId: teamId, reserve: reserve))
        guard let results = BotVoiceResult.parseBatch(area, data, asked: bots.map(\.botId), reserve: reserve) else {
            throw NuphosAPI.Failure.invalidResponse
        }
        return results
    }

    /// The person's own Bot reading one part of a reply with the voice saved for it; the body carries no other choice.
    /// `reserveRevision`: the read aloud revision whose backup is in force, which lets the server use it once (MEP-1449).
    static func speech(botId: String, text: String, teamId: String, token: String, ifRevision: String, reserveRevision: String? = nil) async throws
        -> (audio: Data, reserveUsed: Bool) {
        let body = try JSONSerialization.data(withJSONObject: BotVoiceChange.speech(botId: botId, text: text, ifRevision: ifRevision,
                                                                                    reserveRevision: reserveRevision))
        let answer = try await VoiceAPI.checkedAnswer("POST", "mexerica-voice/speech", token: token, body: body, timeout: 90, audio: true,
                                                      query: team(teamId))
        return (answer.data, answer.reserveUsed)
    }

    /// A short fixed sentence in the app's language, read with a choice not saved yet, on the person's own key.
    static func preview(_ choice: BotReadChoice, language: String, token: String) async throws -> Data {
        let body = try JSONSerialization.data(withJSONObject: ["choice": choice.json, "language": language])
        return try await VoiceAPI.checked("POST", "mexerica-voice/speech/preview", token: token, body: body, timeout: 60, audio: true)
    }

    /// The sentence a person reads after a Bot voice failed: the server's code in plain words, never its raw text.
    static func message(for error: Error) -> String {
        switch error {
        case let refused as VoiceAPI.Refused:
            if BotVoiceResult.codes.contains(refused.code ?? "") { return BotVoiceWords.refusal(refused.code) }
            if refused.status == 404 { return BotVoiceWords.refusal("not_found") }
            if refused.status == 409 { return BotVoiceWords.refusal("bot_voice_conflict") }
            return refused.errorDescription ?? BotVoiceWords.refusal(nil)
        case let refusal as LiveCallRefusal:
            return refusal.errorDescription ?? BotVoiceWords.refusal(nil)
        case is URLError:
            return BotVoiceWords.refusal("unreachable")
        default:
            return BotVoiceWords.refusal(nil)
        }
    }

    static func isConflict(_ error: Error) -> Bool {
        guard let refused = error as? VoiceAPI.Refused else { return false }
        return refused.code == "bot_voice_conflict" || (refused.status == 409 && !VoiceReserve.codes.contains(refused.code ?? ""))
    }
}

/// Whether the selected team offers Bot voices, read once per sign-in and team. Only a definite answer is kept.
@MainActor @Observable
final class BotVoiceAreasStore {
    enum State: Equatable {
        /// The server does not announce it: the earlier behaviour, and nothing new is asked.
        case absent
        case offered(BotVoiceAreasOffer)
        /// Could not be read now; a Bot's own voice is then not guessed.
        case unknown
    }

    static let shared = BotVoiceAreasStore()
    private var read: [String: (state: State, at: Date)] = [:]

    func state(token: String?, teamId: String?) -> State? {
        guard let token, let teamId else { return nil }
        return read["\(token)|\(teamId)"]?.state
    }

    func offer(token: String?, teamId: String?) -> BotVoiceAreasOffer? {
        if case .offered(let offer) = state(token: token, teamId: teamId) { return offer }
        return nil
    }

    @discardableResult
    func load(token: String?, teamId: String?, consent: Bool, force: Bool = false) async -> State {
        guard let token, let teamId, !teamId.isEmpty, consent else { return .absent }
        let key = "\(token)|\(teamId)"
        if !force, let kept = read[key], kept.state != .unknown, Date().timeIntervalSince(kept.at) < 300 { return kept.state }
        let state: State
        do {
            state = try await BotVoiceAPI.offer(teamId: teamId, token: token).map(State.offered) ?? .absent
        } catch {
            state = .unknown
        }
        read = read.filter { $0.key.hasPrefix("\(token)|") }
        read[key] = (state, Date())
        return state
    }
}
