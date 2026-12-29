import Foundation
import Testing
@testable import nuphos_ios

enum ConversationChecklistTests {
    private static func list(_ json: String, channel: Bool = false, running: Bool = true, last: String? = "current") -> ConversationChecklist? {
        ConversationChecklist(Data(json.utf8), isChannel: channel, running: running, lastMessageId: last)
    }

    @Test static func botPlanReflectsOnlyTheCurrentReply() throws {
        let data = #"{"plan":{"state":"live","items":[{"content":"Compare","status":"completed"},{"content":"Discarded","status":"dropped"},{"content":"  Group   results ","status":"in_progress"},{"content":"Publish","status":"pending"}]}}"#
        let plan = try #require(list(data, channel: true))
        #expect(plan.current?.title == "Group results")
        #expect(plan.done == 1)
        #expect(plan.steps.count == 4)
        #expect(plan.steps[1].state == .skipped)
        #expect(plan.total == 3)
        #expect(!plan.partial && !plan.finished)
        #expect(list(data, channel: true, running: false) == nil)
        #expect(list(data) == nil)
        let ended = #"{"plan":{"state":"ended","after":"current","items":[{"content":"Review","status":"completed"}]}}"#
        #expect(list(ended, channel: true, running: false)?.finished == true)
        #expect(list(ended, channel: true, running: false, last: "new") == nil)
        #expect(list(ended, channel: true) == nil)
    }

    @Test static func workDoesNotReviveAStoppedOrPreviousStep() throws {
        let live = #"{"plan":{"running":true,"steps":[{"content":"Review","status":"in_progress"}]}}"#
        #expect(list(live)?.current?.title == "Review")
        #expect(list(live, channel: true) == nil)
        let earlier = #"{"plan":{"running":true,"earlier":true,"steps":[{"content":"Review","status":"completed"}]}}"#
        #expect(list(earlier) == nil)
        let ended = #"{"plan":{"running":false,"message":{"id":"current","index":42},"steps":[{"content":"Review","status":"in_progress"}]}}"#
        let plan = try #require(list(ended, running: false))
        #expect(plan.current == nil)
        #expect(plan.steps.first?.state == .pending)
        #expect(!plan.finished)
        #expect(list(ended, running: false, last: "next") == nil)
        #expect(list(ended, running: false, last: nil) == nil)
    }

    @Test static func partialOrUnsupportedDataCannotClaimSuccess() throws {
        let completed = #"{"content":"Test","status":"completed"}"#
        let many = Array(repeating: completed, count: 50).joined(separator: ",")
        let old = try #require(list(#"{"plan":{"running":true,"steps":[\#(many)]}}"#))
        #expect(old.partial && !old.finished)
        #expect(list(#"{"plan":{"partial":false,"running":true,"steps":[\#(many)]}}"#)?.finished == true)
        #expect(list(#"{"plan":{"partial":true,"running":true,"steps":[\#(completed)]}}"#)?.finished == false)
        #expect(list(#"{"plan":{"running":true,"steps":[{"content":"Step","status":"unknown"}]}}"#) == nil)
        #expect(list(#"{"plan":{"running":true,"steps":[{"content":" ","status":"completed"}]}}"#) == nil)
        #expect(list(#"{"plan":{"running":true,"steps":[{"content":"Step","status":"skipped"}]}}"#) == nil)
        #expect(list(#"{"plan":null}"#) == nil)
        #expect(list(#"{}"#) == nil)
    }
}
