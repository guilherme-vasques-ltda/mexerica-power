import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

nonisolated enum ModerationTarget: Hashable, Sendable {
    case message(conversationId: String, messageId: String)
    case member(String)
    case page(String)

    var body: [String: String] {
        switch self {
        case .message(let conversationId, let messageId):
            ["kind": "message", "conversationId": conversationId, "messageId": messageId]
        case .member(let memberId):
            ["kind": "member", "memberId": memberId]
        case .page(let url):
            ["kind": "page", "url": url]
        }
    }

    static func publicPageLink(_ text: String) -> Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
            .wholeMatch(of: #/https://[a-z0-9][a-z0-9-]{0,62}\.mexerica\.page/?/#) != nil
    }
}

nonisolated struct ModerationFeatures: Sendable {
    var reports = false
    var pages = false
    var blocks = false
}

nonisolated struct DirectMemberBlock: Equatable, Sendable {
    let memberId: String
    let blocked: Bool
}

nonisolated struct ModerationAPI: Sendable {
    let token: String
    let base: URL
    var session: URLSession = MexericaNoRedirect.session
    private static let path = "agent/mexerica-moderation"

    func features() async -> ModerationFeatures {
        guard let json = try? await request("GET", "capabilities") else { return ModerationFeatures() }
        return ModerationFeatures(reports: json["reports"] as? Bool == true,
                                  pages: json["pages"] as? Bool == true,
                                  blocks: json["blocks"] as? Bool == true)
    }

    func report(_ target: ModerationTarget, reason: String, teamId: String?) async throws {
        let response = try await request("POST", "reports", teamId: teamId, body: ["target": target.body, "reason": reason])
        guard response["received"] as? Bool == true else { throw URLError(.cannotParseResponse) }
    }

    func direct(_ sessionId: String, teamId: String, blocked: Bool? = nil) async throws -> DirectMemberBlock {
        let path = "direct/\(try BotStoragePaths.safeId(sessionId))"
        let response = try await request(blocked == nil ? "GET" : "PUT", path, teamId: teamId, body: blocked.map { ["blocked": $0] })
        guard let memberId = response["memberId"] as? String, !memberId.isEmpty,
              let blocked = response["blocked"] as? Bool else { throw URLError(.cannotParseResponse) }
        return DirectMemberBlock(memberId: memberId, blocked: blocked)
    }

    private func request(_ method: String, _ path: String, teamId: String? = nil, body: [String: Any]? = nil) async throws -> [String: Any] {
        let query = teamId.map { [URLQueryItem(name: "teamId", value: $0)] } ?? []
        guard let url = BotStoragePaths.url(base, "\(Self.path)/\(path)", query) else { throw URLError(.badURL) }
        let request = BotStorageAPI.request(url, method: method, token: token, clientHeader: nil, consentVersion: nil)
        let data = try await BotStorageAPI.send(session, body.map { BotStorageAPI.json(request, $0) } ?? request)
        guard let json = BotStorageJSON.object(data) else { throw URLError(.cannotParseResponse) }
        return json
    }
}
