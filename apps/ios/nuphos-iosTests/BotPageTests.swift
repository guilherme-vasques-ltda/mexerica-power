import Foundation
import Testing
@testable import nuphos_ios

/// Which card of the chat stands for a page the server kept.
enum BotPageTests {
    private static func call(_ id: String, artifact: String = "loja", kind: String = "html", output: String? = #"{"drive":{"botId":"bot"}}"#, failed: Bool = false) -> ChatPart {
        .tool(ChatPart.ToolPart(
            toolCallId: id, toolName: "render_artifact", isDynamic: false, state: failed ? .outputError : .outputAvailable,
            input: .object(["artifactId": .string(artifact), "title": .string("Loja"), "kind": .string(kind), "content": .string("<h1>")]),
            output: output.flatMap(JSONValue.parse)))
    }

    private static func page(_ id: String, _ parts: ChatPart...) -> BotPage? {
        BotPage(id, in: [ChatMessage(id: "m", role: .assistant, parts: parts)], teamId: "team")
    }

    @Test static func onlyTheLatestVersionTheServerKeptIsAPage() {
        let kept = BotPage(teamId: "team", botId: "bot", artifactId: "loja", content: "<h1>")
        #expect(page("a", call("a")) == kept)
        #expect(page("a", call("a", output: #"{"content":[{"type":"text","text":"{\"drive\":{\"botId\":\"bot\"}}"}]}"#)) == kept)
        #expect(page("a", call("a"), call("b")) == nil)
        #expect(page("b", call("a"), call("b")) == kept)
        #expect(page("a", call("a"), call("b", failed: true), call("c", artifact: "outra")) == kept)
        #expect(page("a", call("a", kind: "markdown")) == nil)
        #expect(page("a", call("a", output: "{}")) == nil)
        #expect(page("a", call("a", output: nil)) == nil)
    }
}
