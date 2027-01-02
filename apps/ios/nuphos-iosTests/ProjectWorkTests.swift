import Foundation
import Testing
@testable import nuphos_ios

@MainActor
enum ProjectWorkTests {
    private static func job(_ id: String, parent: String? = nil, project: String? = nil, at: TimeInterval = 0) -> AgentConversation {
        var row = AgentConversation(sessionId: id, title: id, messageCount: 1, createdAt: .distantPast,
                                    lastActiveAt: Date(timeIntervalSince1970: at), parentSessionId: parent)
        row.mexericaProjectId = project
        return row
    }

    @Test static func compactBarCombinesConcurrentStatesWithoutClaimingCompletion() {
        var status = BarActivity()
        status.include(.finished)
        #expect(status.symbol == nil)
        #expect(status.description.isEmpty)
        status.include(.paused)
        #expect(status.symbol == "pause.circle.fill")
        status.include(.unavailable)
        #expect(status.unknown)
        #expect(status.symbol == "questionmark.diamond.fill")
        status.include(.running)
        status.include(.waiting)
        #expect(status.running == 1)
        #expect(status.waiting == 1)
        #expect(status.symbol == "exclamationmark.circle.fill")
        #expect(!status.description.isEmpty)
    }

    @Test static func inheritedSubtasksAndTheirBotAreCountedOnce() {
        var bot = job("bot", project: "shop")
        bot.avatar = "01-davinci"
        var chat = job("chat", project: "shop")
        chat.kind = "channel"
        let root = job("root", parent: "bot", project: "shop")
        let child = job("child", parent: "root")
        let leaf = job("leaf", parent: "child")
        let work = ProjectWork([leaf, child, root, chat, bot, child, job("older", parent: "bot")]) { row in
            switch row.sessionId {
            case "leaf": .waiting
            case "child": .running
            default: .finished
            }
        }
        #expect(work.counts["shop"] == [.running: 1, .waiting: 1, .finished: 1])
        #expect(work.rows(in: "shop").map(\.id) == ["root", "child", "leaf"])
        #expect(work.rows(in: "shop").map(\.depth) == [0, 1, 2])
        #expect(work.jobs.first { $0.sessionId == "older" }?.mexericaProjectId == nil)
    }

    @Test static func explicitProjectsWinAndMalformedParentsDoNotHideWork() {
        let work = ProjectWork([
            job("a", parent: "b", project: "shop"), job("b", parent: "a", project: "shop"),
            job("other", parent: "a", project: "blog"), job("loose"), job("moved", parent: "loose", project: "blog")
        ]) { $0.sessionId == "a" ? .paused : .unavailable }
        #expect(work.counts["shop"] == [.paused: 1, .unavailable: 1])
        #expect(work.rows(in: "shop").map(\.id) == ["a", "b"])
        let grouped = ConversationNesting.withProjects(work.jobs, projects: [("shop", "Shop"), ("blog", "Blog")])
        #expect(grouped.first { $0.sessionId == "other" }?.parentSessionId == "project:blog")
        #expect(grouped.first { $0.sessionId == "moved" }?.parentSessionId == "project:blog")
    }

    @Test static func foldingAndPreviewDoNotChangeTotalsOrSplitAnOngoingFamily() {
        let history = (1...5).map { job("done\($0)", project: "shop", at: TimeInterval($0)) }
        let work = ProjectWork(history + [
            job("root", parent: "bot", project: "shop"), job("live", parent: "root"),
            job("asking", project: "shop"), job("loose"), job("delegated", parent: "bot", project: "shop")
        ]) { row in
            switch row.sessionId {
            case "live": .running
            case "asking": .waiting
            default: .finished
            }
        }
        let preview = work.preview(projects: ["shop"], owners: ["root": "bot", "delegated": "bot"]) { $0.sessionId == "done1" }
        #expect(preview.map(\.sessionId) == ["done5", "done4", "done3", "done1", "root", "live", "asking", "loose"])
        #expect(work.rows(in: "shop").prefix(3).map(\.id) == ["asking", "root", "live"])
        let grouped = ConversationNesting.withProjects(preview, projects: [("shop", "Shop")])
        let folded = ConversationNesting.nest(grouped, folded: ["project:shop", ConversationNesting.noProject])
        #expect(folded.count == 2)
        #expect(work.totals(for: [folded[0]]) == [.finished: 7, .running: 1, .waiting: 1])
        #expect(work.totals(for: [folded[1]]) == [.finished: 1])
    }
}
