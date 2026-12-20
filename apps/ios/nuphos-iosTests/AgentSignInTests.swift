import Testing
@testable import nuphos_ios

enum AgentSignInTests {
    /// iOS can suspend this iPhone's runtime mid sign-in: Nuphos ends the attempt, yet the runtime
    /// finishes signing in. Its own answer settles an ended attempt, and nothing else changes.
    @Test static func settlesAnEndedAttemptByTheRuntime() {
        let ended = attempt("failed")
        #expect(ended.settled(runtimeSignedIn: true).state == "connected")
        #expect(ended.settled(runtimeSignedIn: true).attemptId == "a1")
        #expect(ended.settled(runtimeSignedIn: false).state == "failed")
        #expect(ended.settled(runtimeSignedIn: nil).state == "failed")
        #expect(attempt("awaiting_authorization").settled(runtimeSignedIn: true).pending)
    }

    /// Pi asks for a model in fixed English words; the app shows its own translated question.
    @Test static func wordsTheModelQuestionItself() {
        let step = { (message: String) in
            WorkspaceAPI.Login.Step(kind: "choose", message: message, options: [], placeholder: nil, secret: nil,
                                    url: nil, instructions: nil, paste: nil)
        }
        #expect(step("Choose a model").title == String(localized: "Select model"))
        #expect(step("Choose a model provider").title == "Choose a model provider")
    }

    private static func attempt(_ state: String) -> WorkspaceAPI.Login {
        WorkspaceAPI.Login(attemptId: "a1", state: state, authorizationUrl: nil, verificationUri: "https://example.com/device",
                           userCode: "ABCD-1234", error: state == "failed" ? "Sign-in ended" : nil, codeSubmitted: nil)
    }
}
