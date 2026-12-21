import Foundation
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
        #expect(step("Choose a model provider").title == String(localized: "Select model provider"))
        #expect(step("choose a model provider").title == "choose a model provider")
    }

    /// Pi asks for a key as `<provider> API key`; the app words it and keeps the provider's name.
    @Test static func wordsTheKeyQuestionItself() {
        let input = { (message: String, secret: Bool?) in
            WorkspaceAPI.Login.Step(kind: "input", message: message, options: nil, placeholder: nil, secret: secret,
                                    url: nil, instructions: nil, paste: nil)
        }
        #expect(input("Google Gemini API key", true).title == String(localized: "\("Google Gemini") API key"))
        #expect(input("Google Gemini API key", nil).title == "Google Gemini API key")
        #expect(input("API key", true).title == "API key")
        #expect(input("Z.AI API key", true).title == String(localized: "\("Z.AI") API key"))
        for sentence in ["Anthropic refused this key. Paste the API key again.", "Paste it here: API key", "gemini-2.5-pro"] {
            #expect(input(sentence, true).title == sentence)
        }
    }

    /// The server's fixed words for a failed Pi sign-in read in the app's language; anything else stays as sent.
    @Test static func wordsPiFailureItself() {
        let pi = "Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one."
        let failed = { (error: String) in
            WorkspaceAPI.Login(attemptId: "a1", state: "failed", authorizationUrl: nil, verificationUri: nil,
                               userCode: nil, error: error, codeSubmitted: nil)
        }
        #expect(failed(pi).errorText == String(localized: "Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one."))
        #expect(failed("Sign-in ended").errorText == "Sign-in ended")
    }

    @Test static func wordsOptionNotesItself() {
        let option = { (hint: String?) in WorkspaceAPI.Login.Step.Option(value: "google", label: "Google Gemini", hint: hint) }
        #expect(option("API key").hintText == String(localized: "API key"))
        #expect(option("Account").hintText == String(localized: "Account"))
        #expect(option("Free").hintText == "Free")
        #expect(option(nil).hintText == nil)
    }

    @Test static func decodesOptionalPiModelState() throws {
        let model = #"{"savedModel":"gemini-fixture","availability":"unavailable"}"#
        func decode(_ state: String, _ fields: String = "") throws -> WorkspaceAPI.Login {
            let data = Data("{\"attemptId\":\"a1\",\"state\":\"\(state)\"\(fields)}".utf8)
            return try JSONDecoder().decode(WorkspaceAPI.Login.self, from: data)
        }
        let connected = try decode("connected", ",\"modelState\":\(model)")
        #expect(connected.modelState?.savedModel == "gemini-fixture")
        #expect(connected.modelState?.availability == .unavailable)
        #expect(try decode("starting", ",\"modelState\":\(model)").modelState == nil)
        #expect(try decode("connected").modelState == nil)
        for invalid in ["null", "[]", model.replacingOccurrences(of: "unavailable", with: "future"), model.replacingOccurrences(of: "gemini-fixture", with: "bad id")] {
            #expect(try decode("connected", ",\"modelState\":\(invalid)").modelState == nil)
        }
    }

    /// Only a connected Pi sign-in whose list came back without the saved model names it.
    @Test static func namesAnUnavailableSavedModelOnlyWhenProven() throws {
        let decode = { (extra: String) in
            try JSONDecoder().decode(WorkspaceAPI.Login.self, from: Data(#"{"attemptId":"a1","state":"connected"\#(extra)}"#.utf8))
        }
        let missing = try decode(#","modelState":{"savedModel":"gemini-exemplo-pro","availability":"unavailable"}"#)
        #expect(missing.unavailableSavedModel(provider: .pi) == "gemini-exemplo-pro")
        for provider in ["opencode", "hermes", "claude-code", "codex"] {
            #expect(missing.unavailableSavedModel(provider: RuntimeInstance.Provider(rawValue: provider)) == nil)
        }
        for availability in ["available", "unknown"] {
            let login = try decode(#","modelState":{"savedModel":"gemini-exemplo-pro","availability":"\#(availability)"}"#)
            #expect(login.unavailableSavedModel(provider: .pi) == nil)
        }
        #expect(try decode("").unavailableSavedModel(provider: .pi) == nil)
    }

    /// A Pi conversation without a confirmed model says so, never the saved or first listed one.
    @Test static func aPiConversationNamesNoUnconfirmedModel() {
        let model = { (current: String) in
            SessionConfigState(status: .ready, options: [.init(id: "model", name: "Model", kind: .model, description: nil, currentValue: current,
                options: [.init(value: "gemini-exemplo-pro", name: "Gemini Exemplo Pro", description: nil)])])
        }
        #expect(model("").unconfirmedModelTitle(provider: .pi) == String(localized: "Model not confirmed"))
        #expect(model("gemini-exemplo-pro").unconfirmedModelTitle(provider: .pi) == nil)
        for provider in ["opencode", "hermes", "claude-code"] {
            #expect(model("").unconfirmedModelTitle(provider: RuntimeInstance.Provider(rawValue: provider)) == nil)
        }
        #expect(model("").unconfirmedModelTitle(provider: nil) == nil)
    }

    private static func attempt(_ state: String) -> WorkspaceAPI.Login {
        WorkspaceAPI.Login(attemptId: "a1", state: state, authorizationUrl: nil, verificationUri: "https://example.com/device",
                           userCode: "ABCD-1234", error: state == "failed" ? "Sign-in ended" : nil, codeSubmitted: nil)
    }
}
