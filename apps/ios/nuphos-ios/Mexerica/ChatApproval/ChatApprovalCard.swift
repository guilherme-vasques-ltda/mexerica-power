import SwiftUI

/// The card the Agent's Task shows for a waiting call, in the chat with it.
struct ChatApprovalCard: View {
    let approval: ChatApproval
    let session: ChatSession
    let approvals: ChatApprovals
    let onOpen: () -> Void

    private var part: ChatPart.ToolPart {
        ChatPart.ToolPart(
            toolCallId: approval.toolCallId, toolName: approval.toolName, isDynamic: true, state: .approvalRequested,
            input: approval.call["input"],
            approval: .init(id: approval.waitId, explainable: approval.explainable),
            title: approval.call["title"]?.stringValue)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ToolCallRow(part: part, canDecide: true, session: session, answer: .init(planStatus: approval.planStatus) { choice in
                Task { await approvals.decide(approval, choice, agent: session.sessionId) }
            }, onOpen: onOpen)
            .disabled(approvals.sending.contains(approval.id))
            if let failure = approvals.failures[approval.id] { HintRow(text: failure, isError: true) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("channel.approval")
    }
}

/// Answers a waiting call outside its own conversation, which has no turn open on this device.
struct ApprovalAnswer {
    let planStatus: PlanStatus.Request?
    let decide: (PlanStatus.Answer) -> Void
}
