import Foundation
import Testing
@testable import nuphos_ios

/// Which conversations reach the car's tabs, and under whose face. Made-up rows only.
enum CarPlayBoardSourceTests {
    private static let now = Date(timeIntervalSince1970: 1_800_000_000)

    private static func row(_ id: String, bot: Bool = false, parent: String? = nil, owner: Bool = true, asks: Bool = false,
                            holds: [String] = [], runs: Bool = false) throws -> AgentConversation {
        var json: [String: Any] = ["sessionId": id, "title": "Private title \(id)", "messageCount": 1, "createdAt": "2026-12-01T10:00:00Z",
                                   "lastActiveAt": "2026-12-01T10:00:00Z", "isOwner": owner]
        if bot { json["avatar"] = "16-athena"; json["avatarBackground"] = "lilac" }
        if let parent { json["parentSessionId"] = parent }
        if asks { json["inputRequests"] = [["id": "q", "category": "approval", "question": "Private question?", "askedAt": "2026-12-01T10:00:00Z"]] }
        if !holds.isEmpty { json["runtimeState"] = ["requests": holds.map { ["kind": $0, "createdAt": 1_799_999_000_000] as [String: Any] }] }
        if runs { json["activeRun"] = ["streamId": "s", "startedAt": "2026-12-01T10:00:00Z"] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(AgentConversation.self, from: JSONSerialization.data(withJSONObject: json))
    }

    @Test static func anApprovalAndAQuestionBearTheirBotsName() throws {
        let source = CarPlayBoardSource(bots: [try row("sales", bot: true), try row("support", bot: true)],
                                        others: [try row("a", parent: "sales", holds: ["agent-permission"]), try row("q", parent: "support", asks: true)],
                                        teamId: "t", now: now)
        #expect(source.waiting.map(\.sessionId) == ["a", "q"])
        #expect(source.waiting.map(\.kind) == [.approval, .question])
        #expect(source.waiting.map { $0.who?.name } == ["Private title sales", "Private title support"])
        #expect(source.waiting[0].since == Date(timeIntervalSince1970: 1_799_999_000))
        #expect(source.bots.map(\.state) == [.waiting, .waiting])
        #expect(source.bots[0].face == .bot(id: "sales", avatar: "16-athena", background: "lilac"))
    }

    @Test static func workNoBotStartedHasNoName() throws {
        let source = CarPlayBoardSource(bots: [], others: [try row("own", runs: true)], teamId: "t", now: now)
        #expect(source.jobs.count == 1 && source.jobs[0].who == nil && source.jobs[0].talksTo == "own")
    }

    @Test static func aBotAtWorkIsOneRowAndNeverAlsoWaits() throws {
        let source = CarPlayBoardSource(bots: [try row("sales", bot: true, runs: true)],
                                        others: [try row("one", parent: "sales", runs: true), try row("held", parent: "sales", holds: ["authorization-rule"], runs: true)],
                                        teamId: "t", now: now)
        #expect(source.jobs.map(\.talksTo) == ["sales"])
        #expect(source.waiting.map(\.sessionId) == ["held"])
        #expect(source.bots.map(\.state) == [.waiting])
    }

    @Test static func aTeammatesRowAndADeviceToolAreLeftOut() throws {
        let source = CarPlayBoardSource(bots: [], others: [try row("theirs", owner: false, asks: true, runs: true), try row("tool", holds: ["client-tool"])],
                                        teamId: "t", now: now)
        #expect(source.waiting.isEmpty && source.jobs.isEmpty)
    }
}
