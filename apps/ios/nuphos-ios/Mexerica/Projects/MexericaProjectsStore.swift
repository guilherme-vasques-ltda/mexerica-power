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
        if teamId != self.teamId || token != self.token {
            projects = []
            loaded = false
            capabilities = .none
        }
        self.token = token
        self.teamId = teamId
        // With no answer, what was read before stays, and so does a project being edited.
        guard let capabilities = try? await MexericaProjectsAPI.capabilities(token: token, teamId: teamId),
              teamId == self.teamId, token == self.token else { return }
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

    /// Another change to the project came first, and it changed what the draft changes.
    struct Clash: Error { let latest: MexericaProject }

    /// Creates a project, or saves one over the revision it was read at. A change that came first stays, except where the
    /// draft changes the same thing: then nothing is saved and `Clash` says what is there.
    func save(_ draft: MexericaProjectDraft, over project: MexericaProject?) async throws -> MexericaProject {
        let team = teamId
        let saved: MexericaProject
        if let project {
            saved = try await update(project, to: draft, team: team)
        } else {
            saved = try await MexericaProjectsAPI.create(draft, token: token, teamId: team)
        }
        guard team == teamId else { return saved }
        if let i = projects.firstIndex(where: { $0.id == saved.id }) { projects[i] = saved } else { projects.append(saved) }
        return saved
    }

    private func update(_ opened: MexericaProject, to draft: MexericaProjectDraft, team: String) async throws -> MexericaProject {
        let token = token
        var (base, sent) = (opened, draft)
        while true {
            do {
                return try await MexericaProjectsAPI.update(base, to: sent, token: token, teamId: team)
            } catch where Self.isChanged(error) {
                guard let list = try? await MexericaProjectsAPI.list(token: token, teamId: team), team == teamId, token == self.token,
                      let latest = list.first(where: { $0.id == base.id }), latest.revision > base.revision else { throw error }
                projects = list
                guard let next = sent.over(latest.draft, from: base.draft) else { throw Clash(latest: latest) }
                if !next.differs(from: latest.draft) { return latest }
                (base, sent) = (latest, next)
            }
        }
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

    private static func isChanged(_ error: Error) -> Bool {
        guard let conflict = error as? AgentChatAPI.Conflict, case .other(let code, _, let status) = conflict else { return false }
        return status == 409 && code == "project_changed"
    }
}
