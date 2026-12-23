import Foundation
import Testing
@testable import nuphos_ios

/// The text to copy and the list of situations (MEP-1742).
enum MexericaReplyCardTests {
    private static let fixtureURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../../packages/chat-ui/fixtures/reply-cards-contract.json")

    private static func cases() throws -> [JSONValue] {
        let fixture = try #require(JSONValue.parse(String(contentsOf: fixtureURL, encoding: .utf8)))
        return try #require(fixture["cases"]?.arrayValue)
    }

    private static func block(_ name: String) throws -> JSONValue {
        try #require(try cases().first { $0["name"]?.stringValue == name }?["block"])
    }

    @Test static func theSharedCasesDecodeAsTheCatalogDoes() throws {
        for entry in try cases() {
            let name = entry["name"]?.stringValue ?? "?"
            let drawn: String? = switch UIBlock.resolve(entry["block"]) {
            case .draft: "message-draft"
            case .statusList: "status-list"
            default: nil
            }
            #expect(drawn == entry["drawn"]?.stringValue, "\(name)")
        }
    }

    @Test static func aDraftKeepsItsTextAsWritten() throws {
        let draft = try #require(MessageDraft(try block("full draft")))
        #expect(draft.to == "ana@exemplo.com")
        #expect(draft.subject == "Reunião de quinta")
        #expect(draft.body == "Oi, Ana!\n\nPodemos conversar na quinta, às 10h?\n\nAbraço,\nBruno")
        #expect(MessageDraft(try block("draft text is trimmed"))?.body == "Oi!")
        #expect(MessageDraft(try block("markup stays text"))?.body.hasPrefix("[clique](https://exemplo.com)") == true)
    }

    @Test static func aListShowsProblemsFirst() throws {
        let mixed = try #require(try cases().first { $0["name"]?.stringValue == "mixed list" })
        let list = try #require(StatusList(mixed["block"]))
        #expect(list.items.map(\.label) == mixed["order"]?.arrayValue?.compactMap(\.stringValue))
        #expect(list.counts.map(\.status) == [.failed, .waiting, .done])
        #expect(list.counts.map(\.count) == [2, 1, 2])
    }

    @Test static func pastTenCardsAMessageShowsTheFallback() {
        func part(_ n: Int) -> ChatPart {
            .tool(.init(toolCallId: "c\(n)", toolName: "render_ui", isDynamic: false, state: .outputAvailable, output: .object([
                "v": .number(1), "type": .string("message-draft"), "props": .object(["body": .string("Texto \(n)")]),
                "fallback": .string("Texto \(n)"),
            ])))
        }
        let capped = UIBlock.capped((1...11).map(part))
        guard case .tool(let tenth) = capped[9], case .tool(let last) = capped[10] else {
            Issue.record("a tool part changed its kind")
            return
        }
        #expect(UIBlock(tool: tenth) != .fallback("Texto 10"))
        #expect(UIBlock(tool: last) == .fallback("Texto 11"))
    }
}
