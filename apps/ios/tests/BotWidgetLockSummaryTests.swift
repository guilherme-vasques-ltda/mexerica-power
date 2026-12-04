import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition {
        print("FAIL: \(message)")
        exit(1)
    }
}

@main
enum BotWidgetLockSummaryTests {
    static func main() {
        let summary = BotWidgetLockSummary(states: ["waiting", "running", "unread", "unread", "read", "waiting"])
        check(summary == BotWidgetLockSummary(waiting: 2, running: 1, unread: 2), "Each Bot counts once, by its state")
        check(summary.headline == .needsYou(2), "A question that waits on the viewer leads")
        check(summary.badge == 2, "The round widget counts what waits on the viewer")
        check(BotWidgetLockSummary(states: ["running", "unread"]).headline == .working(1), "Then a turn that runs")
        check(BotWidgetLockSummary(states: ["unread", "read"]).headline == .unread(1), "Then an unread post")
        check(BotWidgetLockSummary(states: ["unread", "read"]).badge == 1, "Without a question, the round widget counts unread posts")
        check(BotWidgetLockSummary(states: ["read"]).headline == .caughtUp, "Nothing new is all caught up")
        check(BotWidgetLockSummary(states: []).badge == 0, "No Bots shows no number")
        check(BotWidgetLockSummary(states: ["something-new"]) == BotWidgetLockSummary(), "A state it does not know counts nowhere")
        let fields = Mirror(reflecting: summary).children.compactMap(\.label).sorted()
        check(fields == ["running", "unread", "waiting"], "The Lock Screen holds counts only: no name, face or post")
        print("BotWidgetLockSummaryTests: all passed")
    }
}
