import Foundation

/// Count each job once before folding the list or limiting its history. A subtask without
/// a project stays with its parent job. A Bot moving to another project never moves old jobs.
struct ProjectWork {
    let jobs: [AgentConversation]
    let states: [String: BotJobState]
    let counts: [String: [BotJobState: Int]]

    init(_ conversations: [AgentConversation], state: (AgentConversation) -> BotJobState) {
        let tasks = conversations.filter { !$0.isBot && !$0.isChannel && !$0.isProject }
        let byID = Dictionary(tasks.map { ($0.sessionId, $0) }, uniquingKeysWith: { first, _ in first })
        var states: [String: BotJobState] = [:]
        var counts: [String: [BotJobState: Int]] = [:]
        var rows: [AgentConversation] = []
        for var job in tasks where states[job.sessionId] == nil {
            let status = state(job)
            states[job.sessionId] = status
            var inherited: String?
            var next = job.parentSessionId
            var seen: Set<String> = [job.sessionId]
            while let id = next, let parent = byID[id] {
                // Break invalid cycles instead of dropping the whole family from the list.
                guard seen.insert(id).inserted else { job.parentSessionId = nil; break }
                inherited = inherited ?? parent.mexericaProjectId
                next = parent.parentSessionId
            }
            if let own = job.mexericaProjectId, own != inherited, seen.count > 1 {
                // Explicit membership wins even when the parent is outside any project.
                job.parentSessionId = nil
            }
            job.mexericaProjectId = job.mexericaProjectId ?? inherited
            if let project = job.mexericaProjectId {
                counts[project, default: [:]][status, default: 0] += 1
            }
            rows.append(job)
        }
        self.jobs = rows
        self.states = states
        self.counts = counts
    }

    /// A folder or No project has no saved membership. Count its rows, including folded children.
    func totals(for family: [NestedConversation]) -> [BotJobState: Int] {
        guard let head = family.first, head.conversation.isProject else { return [:] }
        let project = String(head.id.dropFirst(ConversationNesting.projectPrefix.count))
        if let totals = counts[project] { return totals }
        var totals: [BotJobState: Int] = [:]
        for row in family {
            for job in [row.conversation] + row.hidden {
                if let state = states[job.sessionId] { totals[state, default: 0] += 1 }
            }
        }
        return totals
    }

    /// Keep every ongoing family intact and only the most recent completed families per project.
    /// Loose tasks remain visible, since they have no project page for their older history.
    func preview(projects: Set<String>, owners: [String: String], unread: (AgentConversation) -> Bool) -> [AgentConversation] {
        var finished: [String: Int] = [:]
        return BotSections.families(ConversationNesting.nest(jobs, attention: { _ in false }), isTopLevel: { $0.depth == 0 })
            .flatMap { family -> [AgentConversation] in
                let rows = family.map(\.conversation)
                guard let root = rows.first else { return [] }
                let active = rows.contains { states[$0.sessionId] != .finished }
                // A Bot's finished work is counted, with the full history one tap away in its project.
                if owners[root.sessionId] != nil, !active { return [] }
                guard let project = root.mexericaProjectId, projects.contains(project) else { return rows }
                if active || rows.contains(where: unread) { return rows }
                finished[project, default: 0] += 1
                return finished[project, default: 0] <= 3 ? rows : []
            }
    }

    /// Keep parents together with their children, ordering whole families by what needs attention.
    func rows(in project: String) -> [NestedConversation] {
        let rows = jobs.filter { $0.mexericaProjectId == project }
        let families = BotSections.families(ConversationNesting.nest(rows, attention: { _ in false }), isTopLevel: { $0.depth == 0 })
        return families.map { family in
            (family, family.compactMap { states[$0.id]?.priority }.max() ?? 0)
        }.sorted { $0.1 > $1.1 }.flatMap(\.0)
    }
}
