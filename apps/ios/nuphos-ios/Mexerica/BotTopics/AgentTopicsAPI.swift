import Foundation

struct AgentTopic: Identifiable, Equatable, Sendable {
    let sessionId: String
    let title: String
    let needsAnswer: Bool

    var id: String { sessionId }
}

/// The owner’s private topics. The route takes the Agent's session, never its 1:1 channel.
enum AgentTopicsAPI {
    /// A supported Agent with no topics returns an empty array. Older servers and
    /// ineligible Agents have no list. Authentication and transport failures still throw.
    static func list(token: String, teamId: String, botId: String) async throws -> [AgentTopic]? {
        do {
            let data = try await AgentChatAPI.send(
                "GET", "agent/conversations/\(botId)/topics",
                query: [URLQueryItem(name: "teamId", value: teamId)],
                token: token, body: JSONValue?.none, timeout: 12)
            return listed(data, botId: botId)
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 || status == 405 {
            return nil
        }
    }

    /// Start empty with the Agent's model. No message, history or draft travels.
    static func create(token: String, teamId: String, botId: String) async throws -> AgentTopic {
        let data = try await AgentChatAPI.send(
            "POST", "agent/conversations/\(botId)/topics",
            token: token, body: ["teamId": teamId],
            headers: ["x-atlas-locale": Locale.current.identifier.replacingOccurrences(of: "_", with: "-")])
        let json = try JSONDecoder().decode(JSONValue.self, from: data)
        guard let topic = topic(json, botId: botId) else { throw NuphosAPI.Failure.invalidResponse }
        return topic
    }

    static func listed(_ data: Data, botId: String) -> [AgentTopic]? {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data),
              let rows = json["topics"]?.arrayValue else { return nil }
        var seen = Set<String>()
        var result: [AgentTopic] = []
        for row in rows {
            guard let value = topic(row, botId: botId), seen.insert(value.id).inserted else { return nil }
            result.append(value)
        }
        return result
    }

    static func topic(_ row: JSONValue, botId: String) -> AgentTopic? {
        guard let id = row["sessionId"]?.stringValue, id != botId,
              !id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              id != ".", id != "..", !id.contains("/"),
              let title = row["title"]?.stringValue else { return nil }
        let waiting = row["decisions"]?.arrayValue?.contains { decision in
            guard let category = decision["category"]?.stringValue,
                  ["preference", "approval", "risk_tradeoff"].contains(category),
                  let request = decision["id"]?.stringValue,
                  let question = decision["question"]?.stringValue else { return false }
            return !request.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && !question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        } ?? false
        return AgentTopic(sessionId: id, title: title, needsAnswer: waiting)
    }
}
