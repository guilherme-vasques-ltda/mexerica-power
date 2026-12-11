import Foundation

/// The `/teams/:teamId/mexerica-home` routes (MEP-413), over the app's own transport.
enum MexericaHomeAPI {
    private static func path(_ teamId: String, _ route: String) -> String {
        "teams/\(teamId)/mexerica-home/\(route)"
    }

    /// What the server announces; nothing on any failure, as an older server has no route.
    static func capabilities(token: String, teamId: String) async -> MexericaHomeCapabilities {
        guard let data = try? await AgentChatAPI.send(
            "GET", path(teamId, "capabilities"), token: token, body: JSONValue?.none, timeout: 10
        ) else { return .none }
        return MexericaHomeCapabilities(data: data)
    }

    static func sections(token: String, teamId: String) async throws -> BotSectionsSnapshot {
        let data = try await AgentChatAPI.send("GET", path(teamId, "sections"), token: token, body: JSONValue?.none, timeout: 20)
        return try JSONDecoder().decode(BotSectionsSnapshot.self, from: data)
    }

    /// Throws `BotSectionsSaver.Conflict` when another device saved first.
    static func saveSections(token: String, teamId: String, expectedRevision: Int, sections: [BotSection]) async throws -> BotSectionsSnapshot {
        struct Body: Encodable {
            let expectedRevision: Int
            let sections: [BotSection]
        }
        do {
            let data = try await AgentChatAPI.send(
                "PUT", path(teamId, "sections"), token: token,
                body: Body(expectedRevision: expectedRevision, sections: sections), timeout: 20
            )
            return try JSONDecoder().decode(BotSectionsSnapshot.self, from: data)
        } catch AgentChatAPI.Conflict.other(let code, _, let status) where status == 409 && code == "bot_sections_changed" {
            throw BotSectionsSaver.Conflict(current: nil)
        }
    }

    static func saver(token: String, teamId: String) -> BotSectionsSaver {
        BotSectionsSaver(
            put: { revision, sections in
                try await saveSections(token: token, teamId: teamId, expectedRevision: revision, sections: sections)
            },
            get: { try await MexericaHomeAPI.sections(token: token, teamId: teamId) }
        )
    }

    static func automationRuns(token: String, teamId: String, window: DateInterval) async throws -> AutomationRunsPage {
        let data = try await AgentChatAPI.send(
            "GET", path(teamId, "automation-runs"),
            query: [
                URLQueryItem(name: "from", value: AutomationCalendar.iso(window.start)),
                URLQueryItem(name: "to", value: AutomationCalendar.iso(window.end)),
            ],
            token: token, body: JSONValue?.none, timeout: 20
        )
        return try AutomationRunsPage.decode(data)
    }

    /// Pauses or resumes an automation through the route its conversation's own switch uses.
    static func setEnabled(_ enabled: Bool, automationId: String, token: String, teamId: String) async throws {
        let _: ConversationTrigger = try await WorkspaceAPI.request(
            "agent/triggers/\(automationId)", query: [URLQueryItem(name: "teamId", value: teamId)], token: token,
            method: "PATCH", body: .object(["enabled": .bool(enabled)]))
    }
}
