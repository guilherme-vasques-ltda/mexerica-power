import Foundation

/// The `/teams/:teamId/mexerica-projects` routes (MEP-500), over the app's own transport.
enum MexericaProjectsAPI {
    private static func path(_ teamId: String, _ route: String = "") -> String {
        route.isEmpty ? "teams/\(teamId)/mexerica-projects" : "teams/\(teamId)/mexerica-projects/\(route)"
    }

    /// What the server announces: nothing when it refuses, or has no route (404), as an older one. Throws only when it did
    /// not answer, which says nothing about the person's projects.
    static func capabilities(token: String, teamId: String) async throws -> MexericaProjectsCapabilities {
        do {
            return MexericaProjectsCapabilities(data: try await AgentChatAPI.send(
                "GET", path(teamId, "capabilities"), token: token, body: JSONValue?.none, timeout: 10))
        } catch let error where unanswered(error) {
            throw error
        } catch {
            return .none
        }
    }

    private static func unanswered(_ error: Error) -> Bool {
        if case AgentChatAPI.Conflict.other(_, _, let status) = error { return status >= 500 || status == 408 || status == 429 }
        return error is URLError || error is CancellationError
    }

    static func list(token: String, teamId: String) async throws -> [MexericaProject] {
        struct Envelope: Decodable { let projects: [MexericaProject] }
        let data = try await AgentChatAPI.send("GET", path(teamId), token: token, body: JSONValue?.none, timeout: 20)
        return try JSONDecoder().decode(Envelope.self, from: data).projects
    }

    static func create(_ draft: MexericaProjectDraft, token: String, teamId: String) async throws -> MexericaProject {
        let data = try await AgentChatAPI.send("POST", path(teamId), token: token, body: draft.cleaned, timeout: 20)
        return try JSONDecoder().decode(MexericaProject.self, from: data)
    }

    /// Throws `AgentChatAPI.Conflict.other` with `project_changed` when another change came first.
    static func update(_ project: MexericaProject, to draft: MexericaProjectDraft, token: String, teamId: String) async throws -> MexericaProject {
        let data = try await AgentChatAPI.send(
            "PATCH", path(teamId, project.id), token: token,
            body: MexericaProjectUpdate(expectedRevision: project.revision, draft: draft.cleaned), timeout: 20)
        return try JSONDecoder().decode(MexericaProject.self, from: data)
    }

    static func delete(_ projectId: String, token: String, teamId: String) async throws {
        try await AgentChatAPI.send("DELETE", path(teamId, projectId), token: token, body: JSONValue?.none, timeout: 20)
    }

    static func moveBot(_ sessionId: String, to projectId: String?, token: String, teamId: String) async throws {
        let id = sessionId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? sessionId
        try await AgentChatAPI.send("PUT", path(teamId, "bots/\(id)"), token: token, body: MexericaBotLink(projectId: projectId), timeout: 20)
    }

    /// The repositories the team's GitHub installations reach, archived ones left out.
    static func repositories(token: String, teamId: String) async throws -> [MexericaGitHubRepo] {
        struct Installations: Decodable {
            struct Installation: Decodable { let installationId: JSONValue }
            let installations: [Installation]
        }
        struct Repositories: Decodable { let repositories: [MexericaGitHubRepo] }
        let data = try await AgentChatAPI.send("GET", "teams/\(teamId)/github-installations", token: token, body: JSONValue?.none, timeout: 20)
        let installations = try JSONDecoder().decode(Installations.self, from: data).installations
        var found: [MexericaGitHubRepo] = []
        for installation in installations {
            let id: String
            switch installation.installationId {
            case .string(let value): id = value
            case .number(let value): id = String(Int(value))
            default: continue
            }
            let page = try await AgentChatAPI.send(
                "GET", "teams/\(teamId)/github-installations/\(id)/repositories", token: token, body: JSONValue?.none, timeout: 20)
            found += try JSONDecoder().decode(Repositories.self, from: page).repositories
        }
        return MexericaGitHubRepo.pickable(found)
    }
}
