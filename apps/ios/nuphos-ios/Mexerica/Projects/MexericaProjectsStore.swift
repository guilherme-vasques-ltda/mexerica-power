import Foundation
import Observation

/// The selected team's projects (MEP-500), shared by the Tasks page, a project's page and a Bot's
/// menu. Read on each team change and each return to the app; on a server that does not announce
/// projects the list stays empty and nothing shows.
@MainActor @Observable
final class MexericaProjectsStore {
    private(set) var capabilities = MexericaProjectsCapabilities.none
    private(set) var projects: [MexericaProject] = []
    private(set) var loaded = false
    private(set) var token = ""
    private(set) var teamId = ""

    var available: Bool { capabilities.projects && loaded }
    var movesBots: Bool { capabilities.botProjects && loaded }

    func project(_ id: String?) -> MexericaProject? {
        guard let id, available else { return nil }
        return projects.first { $0.id == id }
    }

    func refresh(token: String, teamId: String) async {
        if teamId != self.teamId {
            projects = []
            loaded = false
            capabilities = .none
        }
        self.token = token
        self.teamId = teamId
        let capabilities = await MexericaProjectsAPI.capabilities(token: token, teamId: teamId)
        guard teamId == self.teamId else { return }
        self.capabilities = capabilities
        guard capabilities.projects else {
            projects = []
            loaded = false
            return
        }
        await reload()
    }

    func reload() async {
        let team = teamId
        guard capabilities.projects, let list = try? await MexericaProjectsAPI.list(token: token, teamId: team),
              team == teamId else { return }
        projects = list
        loaded = true
    }

    /// Creates a project, or saves one over the revision it was read at.
    func save(_ draft: MexericaProjectDraft, over project: MexericaProject?) async throws -> MexericaProject {
        let team = teamId
        let saved: MexericaProject
        if let project {
            saved = try await MexericaProjectsAPI.update(project, to: draft, token: token, teamId: team)
        } else {
            saved = try await MexericaProjectsAPI.create(draft, token: token, teamId: team)
        }
        guard team == teamId else { return saved }
        if let i = projects.firstIndex(where: { $0.id == saved.id }) { projects[i] = saved } else { projects.append(saved) }
        return saved
    }

    func delete(_ project: MexericaProject) async throws {
        try await MexericaProjectsAPI.delete(project.id, token: token, teamId: teamId)
        projects.removeAll { $0.id == project.id }
    }

    func moveBot(_ sessionId: String, to projectId: String?) async throws {
        try await MexericaProjectsAPI.moveBot(sessionId, to: projectId, token: token, teamId: teamId)
    }

    func repositories() async throws -> [MexericaGitHubRepo] {
        try await MexericaProjectsAPI.repositories(token: token, teamId: teamId)
    }

    /// Whether a failed save was another change arriving first: the list is read again.
    static func isChanged(_ error: Error) -> Bool {
        guard let conflict = error as? AgentChatAPI.Conflict, case .other(let code, _, let status) = conflict else { return false }
        return status == 409 && code == "project_changed"
    }
}
