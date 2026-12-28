import Foundation

// Projects' pure rules (MEP-500): what the server announces, a project read back, the names it
// accepts, the bodies sent, and a project's rows among the lists the app holds.
@main
struct MexericaProjectsTests {
    static func check(_ ok: Bool, _ what: String) {
        if !ok { print("FAIL: \(what)"); exit(1) }
        print("ok: \(what)")
    }

    static func main() {
        capabilities()
        decoding()
        branches()
        repos()
        drafts()
        bodies()
        rows()
        print("MexericaProjectsTests passed")
    }

    static func caps(_ json: String) -> MexericaProjectsCapabilities { MexericaProjectsCapabilities(data: Data(json.utf8)) }

    static func capabilities() {
        check(caps(#"{"projects":1,"botProjects":1}"#) == .init(projects: true, botProjects: true), "a server with projects shows them and moves Bots")
        check(caps("") == .none && caps("<html>404</html>") == .none, "an older server without the route shows nothing")
        check(caps("{}") == .none, "an empty answer shows nothing")
        check(caps(#"{"projects":2,"botProjects":1}"#) == .none, "a version this app does not read is off, and Bots follow projects")
        check(caps(#"{"projects":1}"#) == .init(projects: true, botProjects: false), "projects without Bot moves")
        check(caps(#"{"projects":"1","botProjects":1}"#) == .none, "a value of another type is off")
    }

    static let wire = #"""
    {"id":"6f1c2a4e-0000-4000-8000-000000000001","name":"Loja","folder":"Mexerica/loja",
     "repos":[{"fullName":"acme/loja","branch":"main"},{"fullName":"acme/api"},{"fullName":"acme/site","branch":"release/2"}],
     "instructions":"Use pnpm","visibility":"members","memberIds":["u2"],"createdBy":"u1","canEdit":true,"revision":3,
     "createdAt":"2026-12-10T10:00:00.000Z","updatedAt":"2026-12-10T10:00:00.000Z","extra":{"x":1}}
    """#

    static func decoding() {
        let project = try? JSONDecoder().decode(MexericaProject.self, from: Data(wire.utf8))
        check(project?.name == "Loja" && project?.folder == "Mexerica/loja" && project?.revision == 3, "a project reads back with its folder and revision")
        check(project?.repos == [.init(fullName: "acme/loja", branch: "main"), .init(fullName: "acme/site", branch: "release/2")], "a repository without a branch is left out, the rest kept in order")
        check(project?.visibility == .members && project?.memberIds == ["u2"] && project?.canEdit == true, "who sees it and whether the person may edit")
        let bare = try? JSONDecoder().decode(MexericaProject.self, from: Data(#"{"id":"p","name":"X","revision":1,"visibility":"everyone"}"#.utf8))
        check(bare?.visibility == .team && bare?.canEdit == false && bare?.repos == [] && bare?.instructions == "", "missing or unknown fields fall back to the safe default")
        check((try? JSONDecoder().decode(MexericaProject.self, from: Data(#"{"id":"p","name":"X"}"#.utf8))) == nil, "a project without a revision is not one")
        let list = #"{"projects":[\#(wire)]}"#
        struct Envelope: Decodable { let projects: [MexericaProject] }
        check((try? JSONDecoder().decode(Envelope.self, from: Data(list.utf8)))?.projects.count == 1, "the list reads as the server sends it")
    }

    static func branches() {
        for ok in ["main", "release/2.0", "feat/mep-500_ios", "v1.2.3", String(repeating: "a", count: 200)] {
            check(MexericaProjectRules.isBranchName(ok), "branch accepted: \(ok.prefix(20))")
        }
        for bad in ["", "-main", "/main", "main/", "main.", "main.lock", "a..b", "a//b", "has space", "ção", "a~b", "a:b",
                    String(repeating: "a", count: 201)] {
            check(!MexericaProjectRules.isBranchName(bad), "branch refused: \(bad.prefix(20))")
        }
    }

    static func repos() {
        check(MexericaProjectRules.isRepoName("acme/loja") && MexericaProjectRules.isRepoName("a-b/c.d_e"), "owner/name accepted")
        for bad in ["acme", "acme/.hidden", "acme/loja/x", "/loja", "acme/", "-acme/loja", "ac me/loja"] {
            check(!MexericaProjectRules.isRepoName(bad), "repository refused: \(bad)")
        }
        let listed = MexericaGitHubRepo.pickable([
            .init(fullName: "acme/zeta", defaultBranch: "main", archived: false),
            .init(fullName: "acme/old", defaultBranch: "main", archived: true),
            .init(fullName: "acme/Alpha", defaultBranch: "dev", archived: nil),
            .init(fullName: "ACME/zeta", defaultBranch: "main", archived: false),
        ])
        check(listed.map(\.fullName) == ["acme/Alpha", "acme/zeta"], "repositories to pick: once each, unarchived, by name")
    }

    static func drafts() {
        var draft = MexericaProjectDraft(name: "  Loja  ", repos: [.init(fullName: "acme/loja", branch: " main ")],
                                         instructions: "", visibility: .team, memberIds: ["u2"])
        check(draft.problem == nil, "a good draft passes")
        check(draft.cleaned.name == "Loja" && draft.cleaned.repos[0].branch == "main" && draft.cleaned.memberIds.isEmpty,
              "the name and branch are trimmed, and people are sent only when they are the ones who see it")
        draft.name = "   "
        check(draft.problem == .noName, "a project needs a name")
        draft.name = String(repeating: "x", count: 81)
        check(draft.problem == .nameTooLong, "a name has 80 characters at most")
        draft.name = "Loja"
        draft.repos.append(.init(fullName: "acme/api", branch: "feat..x"))
        check(draft.problem == .badBranch("acme/api"), "a bad branch is named by its repository")
        draft.repos[1] = .init(fullName: "Acme/Loja", branch: "dev")
        check(draft.problem == .duplicateRepo("Acme/Loja"), "the same repository twice is refused")
        draft.repos.removeLast()
        draft.visibility = .members
        draft.memberIds = []
        check(draft.problem == .noMembers, "people I choose needs someone")
        draft.memberIds = ["u2"]
        check(draft.problem == nil && draft.cleaned.memberIds == ["u2"], "the chosen people are sent")
        var undone = draft
        undone.name = "Loja "
        undone.repos[0].branch = " main"
        undone.memberIds = []
        check(undone.differs(from: draft), "a person taken out is a change")
        undone.memberIds = ["u3", "u2"]
        draft.memberIds = ["u2", "u3"]
        check(!undone.differs(from: draft), "spaces around and people put back in another order are not a change")
        undone.instructions = " "
        check(undone.differs(from: draft), "the instructions are compared exactly")
        undone.instructions = draft.instructions
        undone.visibility = .team
        check(undone.differs(from: draft), "who sees it is a change")
        check(!MexericaProjectDraft().differs(from: MexericaProjectDraft()), "an empty new project is not a change")
        draft.instructions = String(repeating: "x", count: 8_001)
        check(draft.problem == .instructionsTooLong, "instructions have 8,000 characters at most")
    }

    static func json(_ value: some Encodable) -> [String: Any] {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        let data = try! encoder.encode(value)
        return try! JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as! [String: Any]
    }

    static func bodies() {
        let draft = MexericaProjectDraft(name: "Loja", repos: [.init(fullName: "acme/loja", branch: "main")],
                                         instructions: "Use pnpm", visibility: .private, memberIds: [])
        let post = json(draft)
        check(Set(post.keys) == ["name", "repos", "instructions", "visibility", "memberIds"], "POST sends exactly the five keys the server takes")
        check(post["visibility"] as? String == "private", "visibility goes as the server's word")
        let repo = (post["repos"] as? [[String: Any]])?.first
        check(repo?["fullName"] as? String == "acme/loja" && repo?["branch"] as? String == "main" && repo?.count == 2, "a repository is its name and branch")
        let patch = json(MexericaProjectUpdate(expectedRevision: 4, draft: draft))
        check(Set(patch.keys) == ["expectedRevision", "name", "repos", "instructions", "visibility", "memberIds"] && patch["expectedRevision"] as? Int == 4,
              "PATCH adds only the revision it was read at")
        let out = json(MexericaBotLink(projectId: nil))
        check(out.keys.contains("projectId") && out["projectId"] is NSNull, "No project sends projectId null")
        check(json(MexericaBotLink(projectId: "p1"))["projectId"] as? String == "p1", "a project sends its id")
    }

    struct Row { let id: String; let project: String?; let date: Date; let channel: Bool }

    static func rows() {
        let tasks = [Row(id: "t1", project: "p", date: Date(timeIntervalSince1970: 10), channel: false),
                     Row(id: "t2", project: "q", date: Date(timeIntervalSince1970: 30), channel: false),
                     Row(id: "c1", project: "p", date: Date(timeIntervalSince1970: 50), channel: true)]
        let bots = [Row(id: "b1", project: "p", date: Date(timeIntervalSince1970: 20), channel: false),
                    Row(id: "t1", project: "p", date: Date(timeIntervalSince1970: 10), channel: false),
                    Row(id: "b2", project: nil, date: Date(timeIntervalSince1970: 40), channel: false)]
        let mine = MexericaProjectRows.rows(in: "p", from: [tasks, bots], id: \.id, project: { $0.channel ? nil : $0.project }, date: \.date)
        check(mine.map(\.id) == ["b1", "t1"], "a project lists its tasks and Bots once each, newest first, never a group chat")
        check(MexericaProjectRows.rows(in: "none", from: [tasks, bots], id: \.id, project: \.project, date: \.date).isEmpty, "a project with nothing lists nothing")
    }
}
