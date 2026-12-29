import Foundation

/// Only the server's projected checklist belongs here. A Bot's raw tool input can
/// include other conversations, nested workers and sensitive text.
struct ConversationChecklist: Equatable, Sendable {
    struct Step: Equatable, Sendable {
        enum State: String, Sendable {
            case pending, active = "in_progress", completed, skipped
        }
        let title: String
        let state: State
    }

    let steps: [Step]
    let partial: Bool
    var total: Int { steps.count { $0.state != .skipped } }
    var done: Int { steps.count { $0.state == .completed } }
    var current: Step? { steps.first { $0.state == .active } }
    var finished: Bool { !partial && done == total }

    private struct Response: Decodable {
        struct Plan: Decodable {
            struct Item: Decodable {
                let content: String
                let status: String
            }
            struct Message: Decodable { let id: String }

            // bot-plan proves which post this reply belongs to in a private chat.
            let state: String?
            let items: [Item]?
            let after: String?

            // work-plan can return an earlier list when the new turn has no steps.
            let running: Bool?
            let steps: [Item]?
            let message: Message?
            let earlier: Bool?
            let partial: Bool?
        }
        let plan: Plan?
    }

    init?(_ data: Data, isChannel: Bool, running: Bool, lastMessageId: String?) {
        guard let plan = try? JSONDecoder().decode(Response.self, from: data).plan else { return nil }
        let items: [Response.Plan.Item]
        if isChannel {
            guard plan.state == (running ? "live" : "ended"), let list = plan.items else { return nil }
            if !running {
                guard let after = plan.after, !after.isEmpty, after == lastMessageId else { return nil }
            }
            items = list
        } else {
            guard plan.running == running, plan.earlier != true, let list = plan.steps else { return nil }
            if !running {
                guard let id = plan.message?.id, !id.isEmpty, id == lastMessageId else { return nil }
            }
            items = list
        }

        // Earlier servers capped the list at 50 without indicating truncation.
        partial = plan.partial == true || items.count > 200 || (plan.partial == nil && items.count == 50)
        var result: [Step] = []
        for item in items.prefix(200) {
            let skipped = ["cancelled", "canceled", "dropped", "deleted"].contains(item.status)
            guard let state = Step.State(rawValue: skipped ? "skipped" : item.status) else { return nil }
            let title = item.content.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            guard !title.isEmpty else { return nil }
            // A stopped turn cannot still be on a step.
            result.append(Step(title: String(title.prefix(200)), state: !running && state == .active ? .pending : state))
        }
        guard result.contains(where: { $0.state != .skipped }) else { return nil }
        steps = result
    }
}
