// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// Device observations only. A replay has no known send time. A text delta
/// is model output, but only the transcript can confirm presentation.
@MainActor
final class TurnLatency {
    @TaskLocal static var current: TurnLatency?

    enum Action: String { case send, retry, decision, follow }
    enum End: String { case completed, cancelled, failed, replaced, detached, queued, offline }
    enum Mark: String {
        case transport, activity, reasoning, plan, tool, decision, resume, denied, text, visible
    }

    let action: Action
    let chain: UUID
    let streamId: String?
    let started: UInt64
    private let clock: () -> UInt64
    private let write: (String) -> Void
    private(set) var first: [Mark: UInt64] = [:]
    private(set) var end: End?
    private(set) var reconnects = 0
    private(set) var resends = 0
    private var requests = 0
    private var replies = Set<String>()
    private var running = Set<String>()
    private var waiting = Set<String>()
    private var answered = Set<String>()
    private var runtimeWaiting = false
    private var missingResume = false
    private var last: UInt64
    private(set) var toolTime: UInt64 = 0
    private(set) var decisionTime: UInt64 = 0
    private(set) var overlapTime: UInt64 = 0

    init(action: Action, streamId: String? = nil, continuing previous: TurnLatency? = nil,
         clock: @escaping () -> UInt64 = { DispatchTime.now().uptimeNanoseconds },
         write: @escaping (String) -> Void) {
        self.action = action
        self.streamId = streamId
        chain = previous?.chain ?? UUID()
        if let previous {
            running = previous.running
            waiting = previous.waiting
            answered = previous.answered
            runtimeWaiting = previous.runtimeWaiting
        }
        self.clock = clock
        self.write = write
        started = clock()
        last = started
        emit("start", at: started)
    }

    private func emit(_ event: String, at now: UInt64) {
        let send = action == .follow ? "unknown" : String(started)
        write("event=\(event) action=\(action.rawValue) start_ns=\(started) send_ns=\(send) at_ns=\(now) chain=\(chain.uuidString)")
    }

    private func mark(_ mark: Mark, at now: UInt64) {
        guard first[mark] == nil else { return }
        first[mark] = now
        emit(mark.rawValue, at: now)
    }

    func request(resume: Bool) {
        guard end == nil else { return }
        if requests == 0 { emit("request", at: clock()) }
        if requests > 0 {
            if resume { reconnects += 1 } else { resends += 1 }
            emit(resume ? "reconnect" : "resend", at: clock())
        }
        requests += 1
    }

    // Integrate each occupied interval once, even when several calls overlap.
    private func advance(to now: UInt64) {
        if !running.isEmpty { toolTime += now - last }
        if runtimeWaiting || !waiting.isEmpty {
            decisionTime += now - last
            if !running.isEmpty { overlapTime += now - last }
        }
        last = now
    }

    func awaitsAnswer(_ id: String) -> Bool { waiting.contains(id) }

    func answer(_ id: String, approved: Bool) {
        guard end == nil else { return }
        let now = clock()
        advance(to: now)
        resolve(id, approved: approved, at: now)
    }

    private func resolve(_ id: String, approved: Bool, at now: UInt64) {
        guard answered.insert(id).inserted else { return }
        waiting.remove(id)
        runtimeWaiting = false
        if approved { running.insert(id) } else { running.remove(id) }
        mark(approved ? .resume : .denied, at: now)
    }

    func runtime(awaitsPerson: Bool, hasPlan: Bool, modelEvent: Bool = true) {
        guard end == nil else { return }
        let now = clock()
        advance(to: now)
        runtimeWaiting = awaitsPerson
        if modelEvent && (awaitsPerson || hasPlan) { mark(.activity, at: now) }
        if awaitsPerson { mark(.decision, at: now) }
        if hasPlan { mark(.plan, at: now) }
    }

    func receive(_ frame: JSONValue, type: String) {
        guard end == nil else { return }
        let now = clock()
        mark(.transport, at: now)
        switch type {
        case "text-delta", "reasoning-delta":
            guard let delta = frame["delta"]?.stringValue, delta.contains(where: { !$0.isWhitespace }) else { return }
            mark(.activity, at: now)
            mark(type == "text-delta" ? .text : .reasoning, at: now)
        case "tool-input-start", "tool-input-available", "tool-approval-request",
             "authorization-decision", "tool-output-available", "tool-output-denied",
             "tool-output-error", "tool-input-error":
            guard let id = frame["toolCallId"]?.stringValue, !id.isEmpty else { return }
            // The backend presents reported checklists as synthetic tool parts.
            if id.hasPrefix("acp-plan-") {
                mark(.activity, at: now)
                mark(.plan, at: now)
                return
            }
            advance(to: now)
            switch type {
            case "tool-input-start", "tool-input-available":
                mark(.activity, at: now)
                mark(.tool, at: now)
                if !waiting.contains(id), !answered.contains(id) { running.insert(id) }
            case "tool-approval-request":
                guard !answered.contains(id) else { return }
                mark(.activity, at: now)
                mark(.decision, at: now)
                running.remove(id)
                waiting.insert(id)
            case "authorization-decision":
                guard waiting.contains(id), let decision = frame["decision"]?.stringValue,
                      decision == "allow" || decision == "deny" else { return }
                resolve(id, approved: decision == "allow", at: now)
            default:
                running.remove(id)
                if waiting.remove(id) != nil {
                    runtimeWaiting = false
                    if type == "tool-output-denied" {
                        mark(.denied, at: now)
                    } else {
                        missingResume = true
                    }
                }
            }
        default: break
        }
    }

    func bindText(messageId: String) {
        if end == nil, first[.text] != nil { replies.insert(messageId) }
    }

    // A short stream can end before SwiftUI presents its first row.
    func displayed(messageId: String) {
        guard replies.contains(messageId), first[.visible] == nil else { return }
        mark(.visible, at: clock())
    }

    func finish(_ outcome: End) {
        guard end == nil else { return }
        end = outcome
        let now = clock()
        advance(to: now)
        let tool = missingResume || (first[.tool] == nil && toolTime == 0) ? "unknown" : String(toolTime)
        let decision = missingResume || (first[.decision] == nil && decisionTime == 0) ? "unknown" : String(decisionTime)
        let overlap = missingResume ? "unknown" : String(overlapTime)
        let unknown = [Mark.activity, .plan, .tool, .text, .visible, .decision]
            .filter { first[$0] == nil }.map(\.rawValue).joined(separator: ",")
        emit("end unknown=\(unknown.isEmpty ? "none" : unknown) outcome=\(outcome.rawValue) tool_ns=\(tool) decision_ns=\(decision) overlap_ns=\(overlap) pending=\(runtimeWaiting || !waiting.isEmpty)", at: now)
    }
}
