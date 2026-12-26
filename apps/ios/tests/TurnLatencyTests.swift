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
        let interrupted = start()
        TurnLatency.$current.withValue(interrupted) {
            frame("tool-input-start")
            frame("tool-input-start", "private-second")
            now += 2
            frame("tool-approval-request")
            interrupted.runtime(awaitsPerson: true, hasPlan: false)
            now += 3
            interrupted.receive(.object(["toolCallId": .string("private-call"), "decision": .string("require_auth")]),
                                type: "authorization-decision")
            now += 2
            interrupted.finish(.completed)
        }
        precondition(interrupted.decisionTime == 5 && interrupted.toolTime == 7 && interrupted.overlapTime == 5)
        precondition(interrupted.first[.resume] == nil)
        now += 100
        let resumed = TurnLatency(action: .decision, continuing: interrupted, clock: { now }) { lines.append($0) }
        resumed.answer("private-call", approved: true)
        precondition(resumed.chain == interrupted.chain && resumed.first[.resume] == now)
        precondition(resumed.first[.activity] == nil && resumed.first[.transport] == nil)
        TurnLatency.$current.withValue(resumed) {
            frame("tool-approval-request")
            now += 4
            frame("tool-output-available", "private-second")
            now += 2
            frame("tool-output-available")
            frame("text-delta")
            resumed.finish(.completed)
        }
        precondition(resumed.toolTime == 6 && resumed.decisionTime == 0 && resumed.first[.visible] == nil)
        for allowed in [false, true] {
            let stream = start()
            TurnLatency.$current.withValue(stream) {
                frame("tool-input-available")
                frame("tool-approval-request")
                stream.runtime(awaitsPerson: true, hasPlan: false)
                now += 3
                stream.receive(.object(["toolCallId": .string("private-call"),
                                        "decision": .string(allowed ? "allow" : "deny")]), type: "authorization-decision")
                now += 5
                frame(allowed ? "tool-output-available" : "tool-output-denied")
                stream.finish(.completed)
            }
            precondition(stream.decisionTime == 3 && stream.toolTime == (allowed ? 5 : 0))
            precondition(stream.first[allowed ? .resume : .denied] != nil)
        }
        let uncertain = start()
        TurnLatency.$current.withValue(uncertain) {
            frame("tool-input-available")
            frame("tool-approval-request")
            now += 10
            frame("tool-output-available")
            uncertain.finish(.completed)
        }
        precondition(lines.last!.contains("tool_ns=unknown decision_ns=unknown overlap_ns=unknown"))
        let replay = start(.follow)
        replay.finish(.failed)
        precondition(lines.last!.contains("send_ns=unknown") && lines.last!.contains("outcome=failed"))
        precondition(!lines.joined().contains("private"))
        print("TurnLatencyTests passed")
    }
}
