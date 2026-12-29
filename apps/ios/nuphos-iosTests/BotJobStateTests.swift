import Foundation
import Testing
@testable import nuphos_ios

@MainActor
enum BotJobStateTests {
    private static func state(_ state: String, _ phase: String, waiting: Bool = false, fresh: Bool = true) -> BotJobState {
        let observation = RuntimeObservation(snapshot: .object([
            "schemaVersion": .number(2), "state": .string(state), "phase": .string(phase)
        ]), observedAt: 1)
        return BotJobState(waiting: waiting, hasRun: true, native: true, observation: observation, fresh: fresh)
    }

    @Test static func liveWorkAndRequestsOverrideAnOldRun() {
        #expect(state("active", "running") == .running)
        #expect(state("idle", "background_tools") == .running)
        #expect(state("active", "running", waiting: true) == .waiting)
        #expect(state("active", "resume_disconnected") == .paused)
        #expect(state("idle", "idle") == .finished)
        #expect(BotJobState.waiting.priority > BotJobState.running.priority)
    }

    @Test static func missingAndStaleStatusNeverProveCompletion() {
        #expect(state("active", "running", fresh: false) == .unavailable)
        #expect(state("disconnected", "idle") == .unavailable)
        #expect(BotJobState(waiting: false, hasRun: false, native: true, observation: nil, fresh: true) == .unavailable)
        #expect(BotJobState(waiting: false, hasRun: true, native: false, observation: nil, fresh: true) == .running)
    }
}
