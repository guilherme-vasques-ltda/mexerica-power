import Foundation

extension AgentChatAPI {
    /// The capabilities each server announced, read again after five minutes.
    private static var turnPauseCapabilityCache: [String: (at: Date, value: TurnPauseCapabilities)] = [:]
    static let turnPauseCapabilityLifetime: TimeInterval = 5 * 60

    /// `GET /agent/mexerica-turn-pause/capabilities`: everything off unless the server says otherwise.
    static func turnPauseCapabilities(token: String, teamId: String, now: Date = .now) async -> TurnPauseCapabilities {
        let key = NuphosAPI.baseURL(for: token).absoluteString
        if let cached = turnPauseCapabilityCache[key], now.timeIntervalSince(cached.at) < turnPauseCapabilityLifetime {
            return cached.value
        }
        do {
            let data = try await send("GET", "agent/mexerica-turn-pause/capabilities",
                query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none)
            let value = TurnPauseCapabilities.decode(data)
            turnPauseCapabilityCache[key] = (now, value)
            return value
        } catch Conflict.other(_, _, let status) where status == 404 {
            turnPauseCapabilityCache[key] = (now, .off)
            return .off
        } catch {
            return .off
        }
    }

    static func forgetTurnPauseCapabilities() { turnPauseCapabilityCache = [:] }
}

extension TurnPauseClient {
    /// The pause of a conversation: a Task, a Bot's subject, or Berga.
    static func session(token: String, teamId: String, sessionId: String) -> TurnPauseClient {
        live(token: token, teamId: teamId, path: "agent/conversations/\(sessionId)/mexerica-turn-pause") {
            TurnPause.decodeSession($0, sessionId: sessionId)
        }
    }

    /// The pauses of the Bots in a chat.
    static func chat(token: String, teamId: String, chatId: String) -> TurnPauseClient {
        live(token: token, teamId: teamId, path: "agent/conversations/\(chatId)/mexerica-turn-pauses", decode: TurnPause.decodeChat)
    }

    private static func live(token: String, teamId: String, path: String, decode: @escaping (Data) -> [TurnPause]) -> TurnPauseClient {
        let query = [URLQueryItem(name: "teamId", value: teamId)]
        return TurnPauseClient(
            capabilities: { await AgentChatAPI.turnPauseCapabilities(token: token, teamId: teamId) },
            read: {
                do {
                    return decode(try await AgentChatAPI.send("GET", path, query: query, token: token, body: Optional<Int>.none))
                } catch AgentChatAPI.Conflict.other(_, _, let status) where [403, 404, 410].contains(status) {
                    return []
                } catch {
                    return nil
                }
            },
            answer: { pause, action, target in
                do {
                    _ = try await AgentChatAPI.send(
                        "POST", "agent/conversations/\(pause.sessionId)/mexerica-turn-pause/\(pause.id)/\(action.rawValue)",
                        query: query, token: token, body: target.map { ["targetSessionId": $0] } ?? [:])
                    return .done
                } catch AgentChatAPI.Conflict.other(_, _, let status) {
                    return TurnPauseResult(refusedWith: status)
                } catch {
                    return .failed
                }
            })
    }
}
