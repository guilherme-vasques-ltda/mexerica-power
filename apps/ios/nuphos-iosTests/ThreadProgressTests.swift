import Foundation
import Testing
@testable import nuphos_ios

enum ThreadProgressTests {
    @Test static func deliverySpinsOnlyForARealSend() {
        var part = ChatPart.ToolPart(toolCallId: "call", toolName: "create_thread", isDynamic: false, state: .inputStreaming)
        #expect(ThreadProgress.delivery(part, live: true) == .starting)
        part.toolName = "send_message_to_thread"
        part.state = .inputAvailable
        #expect(ThreadProgress.delivery(part, live: true) == .sending)
        #expect(ThreadProgress.delivery(part, live: false) == .stopped)
        part.state = .outputError
        #expect(ThreadProgress.delivery(part, live: true) == .failed)
        let failed = ChatMessage(role: .assistant, parts: [.tool(part)])
        #expect(ThreadProgress.target(.finished, last: failed) == .failed)
        part.state = .outputDenied
        #expect(ThreadProgress.delivery(part, live: true) == .stopped)
    }

    @Test static func targetOutlivesTheReceiptAndCanRestart() {
        let last = ChatMessage(role: .assistant, parts: [.turnInterrupted(.init(id: "i", reason: "timeout", message: "Timeout", createdAt: ""))])
        for state in [BotJobState.running, .waiting, .paused, .unavailable] {
            #expect(ThreadProgress.target(state, last: last) == .job(state))
        }
        #expect(ThreadProgress.target(.finished, last: last) == .failed)
        #expect(ThreadProgress.target(.finished, last: nil) == .job(.unavailable))
        #expect(ThreadProgress.target(.finished, last: .user("Question")) == .pending)
        var reply = ChatMessage(role: .assistant, parts: [.text(.init(text: "Ready"))])
        #expect(ThreadProgress.target(.finished, last: reply) == .job(.finished))
        reply.stoppedByUser = true
        #expect(ThreadProgress.target(.finished, last: reply) == .stopped)
    }
}
