import Foundation

enum NextPromptAPI {
    private struct Change: Encodable {
        let generationEnabled: Bool
    }

    static func setGeneration(
        _ enabled: Bool, capability: NextPromptCapability?, token: String, teamId: String, sessionId: String
    ) async throws -> Bool {
        guard capability?.mayChangeGeneration == true else { return false }
        guard !sessionId.isEmpty, sessionId.utf8.allSatisfy({
            (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45 || $0 == 95
        }) else { throw NuphosAPI.Failure.invalidResponse }
        let data = try await AgentChatAPI.send(
            "PUT", "agent/conversations/\(sessionId)/next-prompt",
            query: [URLQueryItem(name: "teamId", value: teamId)],
            token: token, body: Change(generationEnabled: enabled), timeout: 12
        )
        guard let reply = try? JSONDecoder().decode(NextPromptGeneration.self, from: data),
              reply.version == 1, reply.generationEnabled == enabled else { throw NuphosAPI.Failure.invalidResponse }
        return true
    }
}
