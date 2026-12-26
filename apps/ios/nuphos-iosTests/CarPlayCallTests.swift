#if canImport(CarPlay)
import Foundation
import Testing
@testable import nuphos_ios

/// What each call asks of the server when it opens. No sign-in, no network and no microphone.
@MainActor
struct CarPlayCallTests {
    private let chat = ChatSession(token: "made-up", teamId: "t", sessionId: "s", title: "Bot")

    private func body(_ target: CarPlayTarget) -> [String: Any] {
        let account = CarPlayAccount(token: "made-up", userID: "u", teamId: "t")
        let attempt = LiveCallAttempt(origin: .carPlay) { _ in }
        let call = CarPlayCall(account: account, row: CarPlayRow(target: target, title: "Bot", detail: nil), attempt: attempt) { _, _ in }
        return call.place(chat, provider: "openai", silence: nil, readsBot: false).callBody(model: nil, voice: nil)
    }

    @Test func everyRowOfTheCarSaysItIsInTheCar() {
        let rows: [(CarPlayTarget, Bool)] = [
            (.bot(teamId: "t", botId: "s"), false),
            (.berga(teamId: "t"), false),
            (.waiting(teamId: "t", sessionId: "s", kind: .approval), true),
            (.waiting(teamId: "t", sessionId: "s", kind: .question), true),
        ]
        for (target, readsWaiting) in rows {
            let body = body(target)
            #expect(body["car"] as? Bool == true, "\(target)")
            #expect((body["cards"] as? Bool == true) == readsWaiting, "\(target)")
            #expect((body["opens"] as? Bool == true) == !readsWaiting, "\(target)")
        }
    }

    @Test func aCallOpenedOnThePhoneDoesNot() {
        for settings in [nil, BotLiveCall(model: nil, voice: nil)] {
            let call = LiveCall(chat: chat, token: "made-up", provider: "openai", userID: "u", silenceSeconds: nil, botSettings: settings)
            let body = call.callBody(model: nil, voice: nil)
            #expect(body["car"] == nil)
            #expect(body["cards"] == nil)
            #expect(body["opens"] == nil)
        }
    }
}
#endif
