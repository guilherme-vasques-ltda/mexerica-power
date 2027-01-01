import Foundation
import Testing
@testable import nuphos_ios

@MainActor enum InboxDictationTests {
    private static let team = DictationScope(token: "test", userID: "member", teamId: "team")

    @Test static func onlyPlainAnswersOfferTheMicrophone() {
        func allows(_ category: String?, secret: String? = nil, plan: String? = nil) -> Bool {
            var request = AgentConversation.InputRequest(id: "q", category: category, question: "Which?",
                                                         options: ["Blue"], askedAt: nil)
            request.secretName = secret
            request.planId = plan
            return InboxDictation.allows(BotQuestion(sessionId: "s", title: "Agent", request: request))
        }
        #expect(allows("preference"))
        #expect(allows(nil))
        for category in ["credential", "approval", "risk", "integration", "unknown"] {
            #expect(!allows(category))
        }
        #expect(!allows("preference", secret: "key"))
        #expect(!allows("preference", plan: "plan"))
    }

    @Test static func onlyOneFieldAtATimeAndOnlyOneResult() throws {
        let voice = InboxDictation()
        let audio = try #require(voice.begin(1, scope: team))
        #expect(voice.busy)
        #expect(voice.begin(0, scope: team) == nil)
        #expect(voice.field == 1)
        #expect(voice.draft(" mais ", after: "algo", audio: audio, current: team) == "algo mais")
        #expect(!voice.busy)
        #expect(voice.draft("again", after: "", audio: audio, current: team) == nil)
    }

    @Test static func dismissalSilenceAndLateWordsKeepTheDraft() throws {
        let voice = InboxDictation()
        let first = try #require(voice.begin(0, scope: team))
        try Data("test".utf8).write(to: first.file)
        voice.cancel()
        #expect(!FileManager.default.fileExists(atPath: first.file.path))
        let second = try #require(voice.begin(1, scope: team))
        #expect(voice.draft("late", after: "kept", audio: first, current: team) == nil)
        #expect(voice.field == 1)
        #expect(voice.draft("  ", after: "kept", audio: second, current: team) == nil)
        #expect(!voice.busy)
    }

    @Test static func signOutTeamOrAccountChangeDiscardsTheTake() throws {
        let voice = InboxDictation()
        #expect(voice.begin(0, scope: nil) == nil)
        let changes: [DictationScope?] = [
            nil, .init(token: "test", userID: "other", teamId: "team"),
            .init(token: "test", userID: "member", teamId: "other"),
            .init(token: "new", userID: "member", teamId: "team"),
        ]
        for change in changes {
            let audio = try #require(voice.begin(0, scope: team))
            #expect(voice.draft("private", after: "", audio: audio, current: change) == nil)
            #expect(!voice.busy)
        }
    }
}
