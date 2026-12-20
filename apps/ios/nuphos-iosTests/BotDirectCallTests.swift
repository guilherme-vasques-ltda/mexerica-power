import XCTest
@testable import nuphos_ios

final class BotDirectCallTests: XCTestCase {
    func testOnlyTheDirectBotSessionIsEligible() {
        XCTAssertTrue(allows())
        XCTAssertFalse(allows(directBotID: nil))
        XCTAssertFalse(allows(sessionID: "channel"))
        XCTAssertFalse(allows(sessionID: "another-bot"))
        XCTAssertFalse(allows(directBotID: "channel", sessionID: "channel"))
        XCTAssertFalse(allows(directBotID: "", sessionID: ""))
    }

    func testChannelDetailIdentifiesTheSameBotOnlyInADirectChat() throws {
        let detail: [String: Any] = ["kind": "channel", "faces": [
            ["id": "bot", "name": "Bot de exemplo", "agent": ["avatar": "02-leonardo"]],
        ]]
        func decode(group: Bool) throws -> AgentConversationDetail {
            let body = detail.merging(["group": group]) { _, new in new }
            return try JSONDecoder().decode(AgentConversationDetail.self, from: JSONSerialization.data(withJSONObject: body))
        }
        XCTAssertEqual(try decode(group: false).botId, "bot")
        XCTAssertNil(try decode(group: true).botId)
    }

    func testOnlyTheActiveTeamAndSignInAreEligible() {
        XCTAssertFalse(allows(activeTeamID: nil))
        XCTAssertFalse(allows(activeTeamID: "other-team"))
        XCTAssertFalse(allows(sessionTeamID: "other-team"))
        XCTAssertFalse(allows(channelTeamID: "", sessionTeamID: "", activeTeamID: ""))
        XCTAssertFalse(allows(currentSignIn: false))
        XCTAssertFalse(allows(consent: false))
    }

    func testTheViewerOwnsTheBotAndBothConversationsAreWritable() {
        XCTAssertFalse(allows(ownsBot: false))
        XCTAssertFalse(allows(channelWritable: false))
        XCTAssertFalse(allows(botWritable: false))
    }

    #if os(iOS)
    @MainActor
    func testPreviouslyRenderedButtonUsesTheLatestActionAndRechecksItsTarget() throws {
        let host = BotDirectCallControl()
        let bot = ChatSession(token: "fixture", teamId: "team", sessionId: "sample-direct-call-bot", title: "Bot de exemplo")
        let other = ChatSession(token: "fixture", teamId: "team", sessionId: "sample-other-bot", title: "Outro Bot")
        var target: ChatSession? = bot
        var calls: [String] = []
        host.receive(LiveCallEntry(blocker: nil) { calls.append("first") }, from: bot)
        let button = try XCTUnwrap(host.entry { target })
        host.receive(LiveCallEntry(blocker: nil) { calls.append("latest") }, from: bot)
        button.start()
        XCTAssertEqual(calls, ["latest"])

        target = other
        button.start()
        XCTAssertNil(host.entry { target })
        target = nil
        button.start()
        XCTAssertEqual(calls, ["latest"])

        target = bot
        host.receive(LiveCallEntry(blocker: .key) { calls.append("blocked") }, from: bot)
        button.start()
        XCTAssertEqual(calls, ["latest"])
        host.remove(bot)
        XCTAssertNil(host.entry { target })
    }
    #endif

    private func allows(directBotID: String? = "bot", sessionID: String = "bot",
                        channelTeamID: String = "team", sessionTeamID: String = "team", activeTeamID: String? = "team",
                        currentSignIn: Bool = true, consent: Bool = true, ownsBot: Bool = true,
                        channelWritable: Bool = true, botWritable: Bool = true) -> Bool {
        BotDirectCall.allows(channelID: "channel", directBotID: directBotID, sessionID: sessionID, channelTeamID: channelTeamID,
                             sessionTeamID: sessionTeamID, activeTeamID: activeTeamID, currentSignIn: currentSignIn,
                             consent: consent, ownsChannelBot: ownsBot, channelWritable: channelWritable, botWritable: botWritable)
    }
}
