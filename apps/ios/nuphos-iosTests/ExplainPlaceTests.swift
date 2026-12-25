import SwiftUI
import Testing
import UIKit
@testable import nuphos_ios

/// The "I don't understand" button keeps its place while it is away, so the choices under it never move up (MEP-1899).
@MainActor
struct ExplainPlaceTests {
    private func height(_ view: some View) -> CGFloat {
        UIHostingController(rootView: view.dynamicTypeSize(.large))
            .sizeThatFits(in: CGSize(width: 320, height: CGFloat.greatestFiniteMagnitude)).height
    }

    @Test func aQuestionCardNeverGetsShorterThanWithItsButton() throws {
        func card(_ status: String) throws -> CGFloat {
            let json = #"{"id":"r","category":"approval","question":"Go?","options":["Yes","No"],"explain":{"status":"\#(status)"}}"#
            let request = try JSONDecoder().decode(AgentConversation.InputRequest.self, from: Data(json.utf8))
            return height(QuestionExplainView(question: BotQuestion(sessionId: "s", title: "Bot", request: request),
                                              questions: OpenQuestions(token: "", teamId: "")))
        }
        let button = try card("available")
        #expect(button >= 44)
        for status in ["pending", "used", "failed"] {
            #expect(try card(status) >= button, "\(status) is shorter than the button")
        }
    }

    @Test func anApprovalCardNeverGetsShorterThanWithItsButton() {
        let answer = ApprovalExplanation(text: "It deletes.", more: false)
        let button = height(ApprovalExplainView(onAsk: { answer }))
        #expect(button >= 44)
        #expect(height(ApprovalExplainView(onAsk: { answer }, pending: true)) >= button)
        #expect(height(ApprovalExplainView(onAsk: { answer }, noModel: true)) >= button)
    }
}
