import Foundation

/// `GET /mexerica-search/messages`, which only looks where the person can read.
enum MessageSearchAPI {
    static func search(token: String, teamId: String, text: String, cursor: String?) async throws -> MessageHits {
        var query = [
            URLQueryItem(name: "teamId", value: teamId),
            URLQueryItem(name: "q", value: String(text.prefix(MessageSearchContract.maxQuery))),
            URLQueryItem(name: "limit", value: String(MessageSearchContract.page)),
        ]
        if let cursor { query.append(URLQueryItem(name: "cursor", value: cursor)) }
        do {
            return try MessageSearchContract.parse(try await AgentChatAPI.send(
                "GET", "mexerica-search/messages", query: query, token: token, body: JSONValue?.none, timeout: 20))
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
            throw MessageSearchContract.Missing()
        }
    }
}
