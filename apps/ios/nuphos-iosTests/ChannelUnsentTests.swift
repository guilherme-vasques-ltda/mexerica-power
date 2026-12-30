// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Testing
@testable import nuphos_ios

/// Posts that fail together, before the composer takes one back: each comes back with its words, its files
/// and its quote, none in place of another. One that fails alone comes back as it was, under its own id.
@Suite(.serialized) enum ChannelUnsentTests {
    /// Holds every post until the test drops its connection.
    nonisolated private final class Backend: URLProtocol, @unchecked Sendable {
        nonisolated(unsafe) private static var held: [(post: Backend, loop: CFRunLoop)] = []
        private static let lock = NSLock()
        static var count: Int { lock.withLock { held.count } }
        /// The failure lands on the thread that asked, which sleeps until it is woken.
        static func dropFirst() {
            let (post, loop) = lock.withLock { held.removeFirst() }
            CFRunLoopPerformBlock(loop, CFRunLoopMode.commonModes.rawValue) {
                post.client?.urlProtocol(post, didFailWithError: URLError(.networkConnectionLost))
            }
            CFRunLoopWakeUp(loop)
        }
        override class func canInit(with request: URLRequest) -> Bool { request.url?.path.contains("unsent-test") == true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            let loop: CFRunLoop = CFRunLoopGetCurrent()
            Self.lock.withLock { Self.held.append((self, loop)) }
        }
        override func stopLoading() {}
    }

    @MainActor private static func until(_ condition: () -> Bool) async {
        for _ in 0..<500 where !condition() { try? await Task.sleep(for: .milliseconds(10)) }
        #expect(condition())
    }

    /// Sends a post, which waits at the server until `drop`.
    @MainActor private static func send(_ text: String, quoting id: String? = nil, _ chat: ChannelSession) async {
        if let id { chat.replying = quote(id) }
        let held = Backend.count
        chat.send(ComposerSubmission(text: text, attachments: []))
        await until { Backend.count == held + 1 }
    }

    /// The oldest post on its way fails.
    @MainActor private static func drop(_ chat: ChannelSession) async {
        let sending = chat.sending.count
        Backend.dropFirst()
        await until { chat.sending.count == sending - 1 }
    }

    @MainActor private static func quote(_ id: String) -> ChannelReply { ChannelReply(id: id, authorName: "Ann", text: "Quoted") }

    @MainActor private static func withChat(_ body: @MainActor (ChannelSession) async -> Void) async {
        URLProtocol.registerClass(Backend.self)
        defer { URLProtocol.unregisterClass(Backend.self) }
        await body(ChannelSession(token: "test", teamId: "unsent-test-team", channelId: "unsent-test-chat", title: "Launch"))
    }

    @Test(.timeLimit(.minutes(1))) @MainActor static func restoresPeopleAndAgentActions() async {
        await withChat { chat in
            let ana = ComposerMention(id: "ana", name: "Ana")
            let ben = ComposerMention(id: "ben", name: "Ben")
            let call = ChannelAgent.Mention(id: "ops", mode: "wake")
            chat.send(ComposerSubmission(text: "@Ana @Ops", attachments: [], botMentions: ["@Ops": call], mentions: [ana]))
            await until { Backend.count == 1 }
            chat.send(ComposerSubmission(text: "@Ben", attachments: [], mentions: [ben]))
            await until { Backend.count == 2 }
            await drop(chat)
            await drop(chat)
            #expect(chat.unsent?.mentions == [ana, ben])
            #expect(chat.unsent?.botMentions["@Ops"] == call)
        }
    }

    @Test(.timeLimit(.minutes(1))) @MainActor static func failedTogether() async {
        await withChat { chat in
            await send("First", quoting: "p1", chat)
            await send("Second", chat)
            await drop(chat)
            await drop(chat)
            #expect(chat.unsent?.text == "First\n\nSecond", "one failed post took another's place")
            #expect(chat.replying?.id == "p1", "the second post dropped the first one's quote")
        }
    }

    /// An empty file is refused before it uploads, so its post fails first; the post with words keeps it.
    @Test(.timeLimit(.minutes(1))) @MainActor static func filesFailedTogether() async {
        await withChat { chat in
            await send("Words", chat)
            chat.send(ComposerSubmission(text: "", attachments: [ComposerAttachment(name: "Plan", kind: .image(Data()))]))
            await until { chat.sending.count == 1 }
            await drop(chat)
            #expect(chat.unsent?.text == "Words")
            #expect(chat.unsent?.attachments.map(\.name) == ["Plan"], "a failed post's file was lost")
        }
    }

    /// The quote picked for the next post stays when an earlier post, which had none, fails.
    @Test(.timeLimit(.minutes(1))) @MainActor static func quotePickedMeanwhile() async {
        await withChat { chat in
            await send("First", chat)
            chat.replying = quote("p2")
            await drop(chat)
            #expect(chat.unsent?.text == "First")
            #expect(chat.replying?.id == "p2", "the failed post cleared the quote picked since")
        }
    }

    /// Sent again unchanged, a post that failed alone keeps its id, so the server takes it once.
    @Test(.timeLimit(.minutes(1))) @MainActor static func failedAlone() async {
        await withChat { chat in
            await send("Only", quoting: "p3", chat)
            let id = chat.sending.first?.id
            await drop(chat)
            #expect(chat.unsent?.text == "Only")
            #expect(chat.replying?.id == "p3")
            chat.unsent = nil
            await send("Only", chat)
            #expect(id != nil && chat.sending.first?.id == id, "the same post went out under another id")
            await drop(chat)
        }
    }
}
