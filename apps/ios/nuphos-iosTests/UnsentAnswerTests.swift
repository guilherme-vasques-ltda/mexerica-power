import Foundation
import Testing
@testable import nuphos_ios

/// An answer that could not be sent is on its question when it comes back, until it is answered or
/// dismissed, or the Bot changes it.
@Suite(.serialized) enum UnsentAnswerTests {
    /// Answers every reply with `status` and `body`, or no answer at all.
    nonisolated private final class Backend: URLProtocol, @unchecked Sendable {
        nonisolated(unsafe) static var reply: (status: Int, body: String)?
        override class func canInit(with request: URLRequest) -> Bool { request.url?.query?.contains("unsent-answer") == true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            guard let reply = Self.reply else {
                client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
                return
            }
            let response = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    private static let ok = (200, #"{"ok":true,"resolved":true}"#)
    private static let changed = (409, #"{"error":{"code":"decision_changed","message":"This question changed."}}"#)

    private static func question(revision: Int? = nil, options: String = #"["Square","Stalls"]"#) -> BotQuestion {
        let json = #"""
            {"id":"r","category":"preference","question":"The guide","revision":\#(revision.map(String.init) ?? "null"),
             "questions":[{"question":"Which cover?","options":\#(options),"multiSelect":true},
                          {"question":"Which title?","options":["Fair","Market"]}]}
            """#
        return BotQuestion(sessionId: "s", title: "Bot", request: try! JSONDecoder().decode(
            AgentConversation.InputRequest.self, from: Data(json.utf8)))
    }

    /// The form a card opens with.
    @MainActor private static func form(_ question: BotQuestion, _ questions: OpenQuestions) -> QuestionForm {
        QuestionForm(question.choices ?? [], typed: question.typed, unsent: questions.unsentAnswer(to: question))
    }

    @MainActor private static func filled(_ question: BotQuestion) -> QuestionForm {
        var form = QuestionForm(question.choices ?? [], typed: true)
        form.pick("Stalls", at: 0)
        form.pickOther(at: 1)
        form.words[1] = "Pomar in spring"
        return form
    }

    @MainActor private static func run(_ body: @MainActor (OpenQuestions) async -> Void) async {
        URLProtocol.registerClass(Backend.self)
        defer { URLProtocol.unregisterClass(Backend.self) }
        Backend.reply = nil
        await body(OpenQuestions(token: "test", teamId: "unsent-answer"))
    }

    @Test @MainActor static func comesBackAsAnswered() async {
        await run { questions in
            let asked = question(revision: 1)
            let answer = filled(asked).answer
            await questions.answer(asked, with: answer)
            #expect(questions.failures[asked.id] != nil)
            let back = form(asked, questions)
            #expect(back.answer == answer)
            #expect(back.left == 0, "it can be sent again as it is")
            #expect(back.back, "its words come back without the keyboard")

            Backend.reply = ok
            await questions.answer(asked, with: back.answer)
            #expect(questions.failures[asked.id] == nil)
            #expect(questions.unsentAnswer(to: asked) == nil)
        }
    }

    @Test @MainActor static func aChangedQuestionOpensBlank() async {
        await run { questions in
            let asked = question(revision: 1)
            await questions.answer(asked, with: filled(asked).answer)
            let now = question(revision: 2)
            #expect(form(now, questions) == QuestionForm(now.choices!, typed: true))

            Backend.reply = changed
            await questions.answer(asked, with: filled(asked).answer)
            #expect(questions.unsentAnswer(to: asked) == nil)
        }
    }

    @Test @MainActor static func dismissedLetsItGo() async {
        await run { questions in
            let asked = question()
            await questions.answer(asked, with: filled(asked).answer)
            // A dismissal that fails too keeps it.
            await questions.dismiss(asked)
            #expect(questions.unsentAnswer(to: asked) != nil)
            Backend.reply = ok
            await questions.dismiss(asked)
            #expect(questions.unsentAnswer(to: asked) == nil)
        }
    }

    /// Anything but a plain preference comes back as it was asked, and nothing is kept of its answer.
    @Test @MainActor static func onlyAPlainPreferenceIsKept() async {
        await run { questions in
            for (fields, kept) in [
                (#""category":"preference""#, true), (#""category":"risk_tradeoff""#, false),
                (#""category":"approval""#, false), (#""category":"preference","planId":"p1""#, false),
                (#""category":"credential""#, false), (#""category":"credential","secretName":"API_KEY""#, false),
                (#""category":"preference","secretName":"API_KEY""#, false), (#""category":"new""#, false), (#""status":"open""#, false),
                (#""category":"integration""#, false), (#""category":"computer""#, false),
                (#""category":"preference","mexericaConnect":{}"#, false), (#""category":"preference","mexericaSettings":{}"#, false),
            ] {
                let json = #"{"id":"\#(UUID().uuidString)","question":"Which one?","options":["A","B"],\#(fields)}"#
                let asked = BotQuestion(sessionId: "s", title: "Bot", request: try! JSONDecoder().decode(
                    AgentConversation.InputRequest.self, from: Data(json.utf8)))
                for answer in [DecisionAnswer(text: "sk-words"), DecisionAnswer(choices: ["A"])] {
                    await questions.answer(asked, with: answer)
                    #expect(questions.failures[asked.id] != nil)
                    #expect(questions.unsentAnswer(to: asked) == (kept ? answer : nil), "\(fields)")
                }
                if !kept { #expect(form(asked, questions) == QuestionForm(asked.choices ?? [], typed: asked.typed)) }
            }
        }
    }

    @Test static func onlyOptionsStillOfferedComeBack() {
        let one = question(options: #"["Square"]"#)
        let answer = DecisionAnswer(questions: [DecisionAnswer(choices: ["Square", "Stalls"]), DecisionAnswer(choices: ["Fair"])])
        #expect(QuestionForm(one.choices!, typed: true, unsent: answer).picked == [["Square"], ["Fair"]])
        // Another shape of question takes nothing.
        #expect(QuestionForm([one.choices![0]], typed: true, unsent: answer) == QuestionForm([one.choices![0]], typed: true))
        // A plan is never answered in words.
        #expect(QuestionForm([one.choices![0]], typed: false, unsent: DecisionAnswer(text: "Yes")).words == [""])
    }
}
