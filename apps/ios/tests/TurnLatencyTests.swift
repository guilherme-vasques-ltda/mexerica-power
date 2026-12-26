// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

@main
enum TurnLatencyTests {
    @MainActor
    static func main() async {
        var now: UInt64 = 0
        var lines: [String] = []
        func start(_ action: TurnLatency.Action = .send) -> TurnLatency {
            TurnLatency(action: action, clock: { now }) { lines.append($0) }
        }
        func frame(_ type: String, _ id: String = "private-call", delta: String = "private-text") {
            TurnLatency.current?.receive(.object([
                "delta": .string(delta), "toolCallId": .string(id), "input": .string("private-input"),
                "output": .string("private-output"), "emittedAt": .number(999999999),
            ]), type: type)
        }

        let first = start()
        await TurnLatency.$current.withValue(first) {
            first.request(resume: false)
            frame("phase")
            frame("start")
            frame("text-start")
            frame("text-delta", delta: " \n")
            precondition(first.first == [.transport: 0])
            frame("tool-input-start")
            now = 3_000_000_000
            first.request(resume: true)
            await Task { frame("tool-input-available", "private-second") }.value
            now = 8_000_000_000
            frame("tool-output-available")
            now = 10_000_000_000
            frame("tool-output-error", "private-second")
            frame("text-delta")
            first.bindText(messageId: "private-id")
            first.displayed(messageId: "old")
            precondition(first.first[.visible] == nil && first.first[.text] == now)
            first.finish(.completed)
            now += 1
            first.displayed(messageId: "private-id")
            precondition(first.first[.visible] == now)
            now += 1
            first.displayed(messageId: "private-id")
            precondition(first.first[.visible] == now - 1)
        }
        precondition(TurnLatency.current == nil && first.first[.activity] == 0 && first.first[.tool] == 0)
        precondition(first.toolTime == 10_000_000_000 && first.reconnects == 1 && first.resends == 0)

        let next = start(.retry)
        TurnLatency.$current.withValue(next) {
            next.request(resume: false)
            next.request(resume: false)
            frame("tool-input-available", "acp-plan-private")
            precondition(next.first[.plan] == now && next.first[.tool] == nil)
            now += 1
            frame("tool-input-available")
            now += 2
            frame("tool-approval-request")
            next.runtime(awaitsPerson: true, hasPlan: false)
            now += 5
            frame("tool-output-denied")
            next.runtime(awaitsPerson: false, hasPlan: false)
            next.finish(.cancelled)
            frame("text-delta")
            next.finish(.failed)
        }
        precondition(next.first[.visible] == nil && next.first[.text] == nil && next.end == .cancelled)
        precondition(next.toolTime == 2 && next.decisionTime == 5 && next.resends == 1)
        let replay = start(.follow)
        replay.finish(.failed)
        precondition(lines.last!.contains("send_ns=unknown") && lines.last!.contains("outcome=failed"))
        precondition(!lines.joined().contains("private"))
        print("TurnLatencyTests passed")
    }
}
