import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// MEP-1981: what counts as `/compact`, what it asks and what each answer says.
@main
enum CompactTests {
    @MainActor static func main() async throws {
        for text in ["/compact", "  /COMPACT \n"] { check(CompactCommand.read(text) == .alone, "\(text) is not the command") }
        for text in ["/compact now", "/compact\nkeep the plan"] { check(CompactCommand.read(text) == .mixed, "\(text) would lose text") }
        check(CompactCommand.read("/compact", files: 1) == .mixed, "A file would be lost")
        for text in ["", "/compactar", "/comp", "use /compact", "compact"] { check(CompactCommand.read(text) == nil, "\(text) is taken for the command") }

        // The blanks the server writes while it works come before the answer.
        let group = try CompactOutcome.decode(Data(#"   {"results":[{"sessionId":"a","title":"Nina","result":"compacted"},{"sessionId":"b","title":"Ada","result":"busy"}]}"#.utf8))
        check(group.map(\.result) == ["compacted", "busy"], "The answer does not decode")
        check((try? CompactOutcome.decode(Data("{}".utf8))) == nil, "An answer without results passes")

        // Nothing is asked for extra text or a chat still to start.
        let compactor = Compactor()
        check(!compactor.run(.mixed, chat: "c", ask: { _ in fatalError("asked") }), "The text with the command is dropped")
        check(compactor.notices["c"]?.lines == ["Send /compact alone, without text or files."], "No reason for the refusal")
        check(compactor.run(.alone, chat: nil, ask: { _ in fatalError("asked") }), "A new chat keeps the command")
        check(compactor.notices[Compactor.newChat]?.lines == ["There is nothing to compact yet."], "A new chat does not say so")

        // Running until the server answers, asked once, and done only then.
        var asked = 0
        var release: CheckedContinuation<Void, Never>?
        let ask: ([String]) async throws -> [CompactOutcome] = { _ in
            asked += 1
            await withCheckedContinuation { release = $0 }
            return [CompactOutcome(title: "Nina", result: "compacted")]
        }
        check(compactor.run(.alone, chat: "c", ask: ask), "The command stays in the composer")
        check(compactor.notices["c"]?.running == true, "It does not show as running")
        check(compactor.run(.alone, chat: "c", ask: ask), "A repeat stays in the composer")
        while release == nil { await Task.yield() }
        compactor.dismiss(compactor.notices["c"]!.id, chat: "c")
        check(compactor.notices["c"]?.running == true && asked == 1, "Asked twice, or put away while running")
        release?.resume()
        let done = await settled(compactor)
        check(done.lines == ["Conversation compacted. Your messages are unchanged."] && !done.isError, "Success is not told")
        compactor.dismiss(done.id, chat: "c")
        check(compactor.notices["c"] == nil, "A finished notice cannot be put away")

        // A group names each Bot, and one that did not compact is no success.
        compactor.run(.alone, chat: "c") { _ in group }
        let both = await settled(compactor)
        check(both.isError && both.lines == ["Nina: Conversation compacted. Your messages are unchanged.",
                                             "Ada: The AI is busy or waiting for you. Try again when it finishes."], "The Bots are not told apart")

        // Every other ending has its own words, and only the first two are no error.
        var seen: Set<String> = []
        for result in ["renewed", "nothing", "busy", "offline", "unconfirmed", "failed"] {
            compactor.run(.alone, chat: "c") { _ in [CompactOutcome(title: nil, result: result)] }
            let notice = await settled(compactor)
            check(seen.insert(notice.lines[0]).inserted && !notice.lines[0].contains("Conversation compacted"), "\(result) reads as another ending")
            check(notice.isError == !["renewed", "nothing"].contains(result), "\(result) has the wrong tone")
        }
        for (error, text) in [
            (CompactRefused(code: "conversation_not_found") as any Error, "There is nothing to compact yet."),
            (CompactRefused(code: "compaction_no_session"), "No AI answers in this chat."),
            (CompactRefused(code: "compaction_not_owner"), "Only the owner can compact this conversation."),
            (CompactRefused(code: "route_not_found"), "Update the server to compact conversations."),
            (CompactRefused(code: "other"), "Could not compact the conversation. Try again."),
            (URLError(.notConnectedToInternet), "Check your connection and try again."),
        ] {
            compactor.run(.alone, chat: "c") { _ in throw error }
            let notice = await settled(compactor)
            check(notice.lines == [text], "\(error) says \(notice.lines)")
        }
        compactor.run(.alone, chat: "c") { _ in [] }
        let empty = await settled(compactor)
        check(empty.isError, "An answer with no session reads as success")

        // A new session waits for a yes, sent back with the server's proof; a no changes nothing.
        let mixed = try CompactOutcome.decode(Data(#"{"results":[{"title":"Nina","result":"compacted"},{"title":"Ada","result":"confirm","renewal":"signed"}]}"#.utf8))
        for yes in [false, true] {
            var sent: [[String]] = []
            compactor.run(.alone, chat: "c") { renew in
                sent.append(renew)
                return renew.isEmpty ? mixed : [CompactOutcome(title: "Ada", result: "renewed")]
            }
            while compactor.questions["c"] == nil { await Task.yield() }
            check(compactor.questions["c"]?.names == ["Ada"] && sent == [[]], "It restarted before the answer")
            compactor.answer(yes, chat: "c")
            let notice = await settled(compactor)
            check(sent == (yes ? [[], ["signed"]] : [[]]) && compactor.questions.isEmpty, "The answer was not what was sent")
            check(notice.lines == ["Nina: Conversation compacted. Your messages are unchanged.", yes
                ? "Ada: The AI started a new session with the recent messages. Older details left its memory."
                : "Nothing changed. The conversation was not compacted."], "The answer reads wrong: \(notice.lines)")
        }
        print("Compact tests passed")
    }

    @MainActor private static func settled(_ compactor: Compactor) async -> Compactor.Notice {
        while compactor.notices["c"]?.running == true { await Task.yield() }
        return compactor.notices["c"]!
    }
}
