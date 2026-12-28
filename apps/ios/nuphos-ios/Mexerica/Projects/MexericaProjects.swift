import Foundation

/// What `GET /teams/:teamId/mexerica-projects/capabilities` announces (MEP-500). A server without the
/// route (older, or self-hosted and not updated) announces nothing, and every part of Projects stays
/// hidden. A key that is absent, or a version this app does not read, is off.
struct MexericaProjectsCapabilities: Equatable, Sendable {
    var projects = false
    var botProjects = false

    static let none = MexericaProjectsCapabilities()

    init(projects: Bool = false, botProjects: Bool = false) {
        self.projects = projects
        self.botProjects = projects && botProjects
    }

    static let projectsVersion = 1
    static let botProjectsVersion = 1

    private struct Wire: Decodable {
        let projects: Int?
        let botProjects: Int?

        private enum CodingKeys: String, CodingKey { case projects, botProjects }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            projects = try? c.decodeIfPresent(Int.self, forKey: .projects)
            botProjects = try? c.decodeIfPresent(Int.self, forKey: .botProjects)
        }
    }

    init(data: Data) {
        guard let wire = try? JSONDecoder().decode(Wire.self, from: data) else { self.init(); return }
        self.init(projects: wire.projects == Self.projectsVersion, botProjects: wire.botProjects == Self.botProjectsVersion)
    }
}

/// A team's project: GitHub repositories, one branch each, with instructions and who sees it.
/// Tasks and Bots opened in it carry its id as `mexericaProjectId`.
struct MexericaProject: Identifiable, Equatable, Hashable, Sendable {
    enum Visibility: String, Codable, CaseIterable, Sendable {
        case team, `private`, members
    }

    struct Repo: Codable, Equatable, Hashable, Sendable {
        var fullName: String
        var branch: String
    }

    let id: String
    var name: String
    /// Under the home folder of the computer a task runs on, e.g. `Mexerica/loja`.
    var folder: String
    var repos: [Repo]
    var instructions: String
    var visibility: Visibility
    var memberIds: [String]
    var canEdit: Bool
    var revision: Int

    var draft: MexericaProjectDraft {
        MexericaProjectDraft(name: name, repos: repos, instructions: instructions, visibility: visibility, memberIds: memberIds)
    }
}

extension MexericaProject: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, name, folder, repos, instructions, visibility, memberIds, canEdit, revision
    }

    /// Lenient past the fields a row needs, as the desktop's `parseProject`: an odd value is a default.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        folder = (try? c.decodeIfPresent(String.self, forKey: .folder)) ?? ""
        let rawRepos = (try? c.decodeIfPresent([LenientRepo].self, forKey: .repos)) ?? []
        repos = rawRepos.compactMap(\.repo)
        instructions = (try? c.decodeIfPresent(String.self, forKey: .instructions)) ?? ""
        visibility = (try? c.decodeIfPresent(Visibility.self, forKey: .visibility)) ?? .team
        memberIds = (try? c.decodeIfPresent([String].self, forKey: .memberIds)) ?? []
        canEdit = (try? c.decodeIfPresent(Bool.self, forKey: .canEdit)) ?? false
        revision = try c.decode(Int.self, forKey: .revision)
    }

    private struct LenientRepo: Decodable {
        let repo: Repo?
        init(from decoder: Decoder) throws { repo = try? Repo(from: decoder) }
    }
}

/// What a person edits, and exactly what POST sends; PATCH adds `expectedRevision`. The server
/// answers 400 to any other key, so nothing else is ever encoded.
struct MexericaProjectDraft: Encodable, Equatable, Sendable {
    var name = ""
    var repos: [MexericaProject.Repo] = []
    var instructions = ""
    var visibility: MexericaProject.Visibility = .team
    var memberIds: [String] = []

    static let maxName = 80
    static let maxRepos = 20
    static let maxInstructions = 8_000
    static let maxMembers = 100

    enum Problem: Equatable, Sendable {
        case noName, nameTooLong, tooManyRepos, badRepo(String), badBranch(String), duplicateRepo(String)
        case instructionsTooLong, noMembers, tooManyMembers
    }

    /// The draft as it is sent: the name trimmed and the people only when they are the ones who see it.
    var cleaned: MexericaProjectDraft {
        var copy = self
        copy.name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        copy.repos = repos.map { .init(fullName: $0.fullName, branch: $0.branch.trimmingCharacters(in: .whitespaces)) }
        copy.memberIds = visibility == .members ? memberIds : []
        return copy
    }

    /// Whether saving this instead of `other` would change the project. The order of the people says nothing.
    func differs(from other: MexericaProjectDraft) -> Bool {
        var (mine, theirs) = (cleaned, other.cleaned)
        mine.memberIds.sort()
        theirs.memberIds.sort()
        return mine != theirs
    }

    /// This draft, typed over `start`, on top of `latest`, the project as another change left it: what the person did not
    /// change is `latest`'s. Nil when both changed the same thing, unless `mine` says whose stays.
    func over(_ latest: MexericaProjectDraft, from start: MexericaProjectDraft, mine: Bool = false) -> MexericaProjectDraft? {
        let (start, latest) = (start.cleaned, latest.cleaned)
        var result = cleaned
        var clash = false
        func settle(_ same: (MexericaProjectDraft, MexericaProjectDraft) -> Bool, _ takeLatest: (inout MexericaProjectDraft) -> Void) {
            if same(result, start) { takeLatest(&result) } else if !same(latest, start), !same(latest, result) { clash = true }
        }
        settle({ $0.name == $1.name }) { $0.name = latest.name }
        settle({ $0.repos == $1.repos }) { $0.repos = latest.repos }
        settle({ $0.instructions == $1.instructions }) { $0.instructions = latest.instructions }
        settle({ $0.visibility == $1.visibility && Set($0.memberIds) == Set($1.memberIds) }) {
            ($0.visibility, $0.memberIds) = (latest.visibility, latest.memberIds)
        }
        return clash && !mine ? nil : result
    }

    /// The first thing the server would refuse, or nil.
    var problem: Problem? {
        let draft = cleaned
        if draft.name.isEmpty { return .noName }
        if draft.name.count > Self.maxName { return .nameTooLong }
        if draft.repos.count > Self.maxRepos { return .tooManyRepos }
        var seen = Set<String>()
        for repo in draft.repos {
            if !MexericaProjectRules.isRepoName(repo.fullName) { return .badRepo(repo.fullName) }
            if !MexericaProjectRules.isBranchName(repo.branch) { return .badBranch(repo.fullName) }
            if !seen.insert(repo.fullName.lowercased()).inserted { return .duplicateRepo(repo.fullName) }
        }
        if draft.instructions.count > Self.maxInstructions { return .instructionsTooLong }
        if draft.visibility == .members, draft.memberIds.isEmpty { return .noMembers }
        if draft.memberIds.count > Self.maxMembers { return .tooManyMembers }
        return nil
    }
}

/// The PATCH body: the draft's own keys and the revision it was read at.
struct MexericaProjectUpdate: Encodable, Equatable {
    let expectedRevision: Int
    let draft: MexericaProjectDraft

    func encode(to encoder: Encoder) throws {
        try draft.encode(to: encoder)
        var c = encoder.container(keyedBy: Key.self)
        try c.encode(expectedRevision, forKey: .expectedRevision)
    }

    private enum Key: String, CodingKey { case expectedRevision }
}

/// `PUT bots/:sessionId`: `projectId` nil takes the Bot out of every project, and the null is sent.
struct MexericaBotLink: Encodable, Equatable {
    let projectId: String?

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        try c.encode(projectId, forKey: .projectId)
    }

    private enum Key: String, CodingKey { case projectId }
}

/// The names the server accepts (MEP-500), the same checks the desktop makes before sending.
enum MexericaProjectRules {
    /// What git takes and a shell cannot misread.
    static func isBranchName(_ value: String) -> Bool {
        guard !value.isEmpty, value.count <= 200 else { return false }
        let allowed = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._/-")
        guard value.allSatisfy({ allowed.contains($0) }) else { return false }
        return !value.hasPrefix("-") && !value.hasPrefix("/") && !value.hasSuffix("/") && !value.hasSuffix(".")
            && !value.hasSuffix(".lock") && !value.contains("..") && !value.contains("//")
    }

    /// `owner/name`: an owner of letters, digits and dashes, and a name that does not start with a dot.
    static func isRepoName(_ value: String) -> Bool {
        let parts = value.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return false }
        let owner = parts[0], name = parts[1]
        let ownerChars = Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-")
        let nameChars = ownerChars.union("._")
        guard (1...39).contains(owner.count), owner.allSatisfy({ ownerChars.contains($0) }), owner.first != "-" else { return false }
        guard (1...100).contains(name.count), name.allSatisfy({ nameChars.contains($0) }), name.first != "." else { return false }
        return true
    }
}

/// A GitHub repository the team's installations reach, to pick from.
struct MexericaGitHubRepo: Decodable, Identifiable, Equatable, Hashable, Sendable {
    let fullName: String
    let defaultBranch: String?
    let archived: Bool?

    var id: String { fullName }

    /// Once each, unarchived, by name.
    static func pickable(_ repos: [MexericaGitHubRepo]) -> [MexericaGitHubRepo] {
        var seen = Set<String>()
        return repos.filter { $0.archived != true && MexericaProjectRules.isRepoName($0.fullName) && seen.insert($0.fullName.lowercased()).inserted }
            .sorted { $0.fullName.localizedCaseInsensitiveCompare($1.fullName) == .orderedAscending }
    }
}

/// The rows of one project among the lists the app already holds.
enum MexericaProjectRows {
    /// Rows carrying the project's id, once each, newest first; a group chat is never one.
    static func rows<Row>(
        in projectId: String, from lists: [[Row]],
        id: (Row) -> String, project: (Row) -> String?, date: (Row) -> Date
    ) -> [Row] {
        var seen = Set<String>()
        return lists.joined()
            .filter { project($0) == projectId && seen.insert(id($0)).inserted }
            .sorted { date($0) > date($1) }
    }
}
