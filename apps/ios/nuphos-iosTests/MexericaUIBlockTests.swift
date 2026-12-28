import Foundation
import Testing
@testable import nuphos_ios

enum MexericaUIBlockTests {
    private static let fixtureURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appending(path: "../../../packages/chat-ui/fixtures/info-card-contract.json")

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
            let expected = entry["infoCard"] == .bool(true)
            #expect((UIBlock.infoCard(entry["block"]) != nil) == expected, "\(name)")
        }
    }

    @Test static func aFullCardKeepsEveryField() throws {
        let card = try #require(UIBlock.infoCard(try block("full card")))
        #expect(card.title == "Pedidos da semana")
        #expect(card.subtitle == "Loja Exemplo")
        #expect(card.stats.count == 4)
        #expect(card.stats[2].unit == "dias")
        #expect(card.asOf == "2026-12-01")
        #expect(card.stats.map { $0.delta?.tone } == [.good, .bad, .good, .neutral])
    }

    @Test static func aBlockThisAppDoesNotDrawShowsItsFallback() throws {
        let callout = JSONValue.parse(#"{"v":1,"type":"callout","props":{"tone":"tip","body":"Dica"},"fallback":"> [!TIP]\n> Dica"}"#)
        #expect(UIBlock.resolve(callout) == .fallback("> [!TIP]\n> Dica"))
        let invalid = JSONValue.parse(#"{"v":1,"type":"info-card","props":{"title":"x","stats":[]},"fallback":"Sem pedidos"}"#)
        #expect(UIBlock.resolve(invalid) == .fallback("Sem pedidos"))
        #expect(UIBlock.resolve(try block("no stats")) == nil)
        #expect(UIBlock.fromFence("{not json") == nil)
    }

    @Test static func onlyAFinishedRenderUiCallIsABlock() throws {
        guard case .object(var output) = try block("minimal card") else { Issue.record("not an object"); return }
        output["label"] = .string("Mostrar")
        func part(_ name: String, _ state: ChatPart.ToolPart.State) -> ChatPart.ToolPart {
            ChatPart.ToolPart(toolCallId: "c1", toolName: name, isDynamic: false, state: state, output: .object(output))
        }
        #expect(UIBlock(tool: part("render_ui", .outputAvailable)) != nil)
        #expect(UIBlock(tool: part("mcp__tools__render_ui", .outputAvailable)) != nil)
        #expect(UIBlock(tool: part("render_ui", .outputError)) == nil)
        #expect(UIBlock(tool: part("render_ui", .inputAvailable)) == nil)
        #expect(UIBlock(tool: part("render_chart", .outputAvailable)) == nil)
    }

    @Test static func aReplySplitsAtItsBlocks() throws {
        let card = #"{"v":1,"type":"info-card","props":{"title":"x","stats":[{"label":"a","value":1}]}}"#
        let segments = MexericaUIBlocks.segments(of: "Resumo:\n\n```mexerica-ui\n\(card)\n```\n\nFim.")
        #expect(segments.count == 3)
        #expect(segments.first == .markdown("Resumo:\n"))
        if case .block(.card(let parsed)) = segments[1] { #expect(parsed.title == "x") } else { Issue.record("no card") }
        #expect(segments.last == .markdown("\nFim."))
        let broken = "A\n```mexerica-ui\n{not json\n```"
        #expect(MexericaUIBlocks.segments(of: broken) == [.markdown("A"), .unavailable])
        let code = "```json\n```mexerica-ui\n```"
        #expect(MexericaUIBlocks.segments(of: code) == [.markdown(code)])
        #expect(MexericaUIBlocks.segments(of: "Sem bloco") == [.markdown("Sem bloco")])
    }

    @Test static func aDraftWaitsForItsActualClosingFence() {
        let body = #"{"v":1,"type":"message-draft","props":{"body":"Obrigada!"}}"#
        for fence in ["```", "~~~~"] {
            let start = "Para enviar\n\(fence)mexerica-ui\n"
            let waiting: [MexericaUIBlocks.Segment] = [.markdown("Para enviar"), .incomplete]
            #expect(MexericaUIBlocks.segments(of: start + "{") == waiting)
            #expect(MexericaUIBlocks.segments(of: start + body) == waiting)
            #expect(MexericaUIBlocks.segments(of: start + body + "\n" + String(fence.dropLast())) == waiting)
            let parts = MexericaUIBlocks.segments(of: start + body + "\n" + fence)
            #expect(MexericaUIBlocks.segments(of: "Para enviar\r\n\(fence)mexerica-ui\r\n\(body)\r\n\(fence)") == parts)
            guard case .block(.draft(let draft)) = parts.last else { Issue.record("no draft"); return }
            #expect(draft.body == "Obrigada!")
        }
    }

    @Test static func textIsTrimmedAsTheCatalogDoes() throws {
        #expect(UIBlock.infoCard(try block("padded title is trimmed"))?.title == "Pedidos da semana")
        #expect(UIBlock.infoCard(try block("asOf timestamp with offset"))?.asOf == "2026-12-01T09:30:00-03:00")
    }

    @Test static func aFenceOverTheBlockLimitIsNotABlock() {
        let card = #"{"v":1,"type":"info-card","props":{"title":"x","stats":[{"label":"a","value":1}]}}"#
        let room = UIBlock.maxBlockBytes - card.utf8.count
        #expect(UIBlock.fromFence(String(repeating: " ", count: room) + card) != nil)
        #expect(UIBlock.fromFence(String(repeating: " ", count: room + 1) + card) == nil)
    }

    @Test static func pastTenCardsAMessageShowsFallbacks() throws {
        func card(_ n: Int) -> String {
            #"{"v":1,"type":"info-card","props":{"title":"Card \#(n)","stats":[{"label":"a","value":\#(n)}]},"fallback":"Card \#(n)"}"#
        }
        func tool(_ n: Int) throws -> ChatPart {
            .tool(ChatPart.ToolPart(toolCallId: "c\(n)", toolName: "render_ui", isDynamic: false, state: .outputAvailable,
                                    output: try #require(JSONValue.parse(card(n)))))
        }
        let fences = (1...9).map { "```mexerica-ui\n\(card($0))\n```" }.joined(separator: "\n\n")
        let parts: [ChatPart] = [
            .text(.init(text: fences)), try tool(10), .text(.init(text: "```mexerica-ui\n\(card(11))\n```")), try tool(12),
        ]
        let capped = UIBlock.capped(parts)
        #expect(Array(capped.prefix(2)) == Array(parts.prefix(2)))
        #expect(capped[2] == .text(.init(text: "Card 11")))
        guard case .tool(let last) = capped[3] else { Issue.record("not a tool"); return }
        #expect(UIBlock(tool: last) == .fallback("Card 12"))
    }

    @Test static func numbersAndDatesFollowTheAppLanguage() {
        let brazil = Locale(identifier: "pt_BR")
        let us = Locale(identifier: "en_US")
        #expect(InfoCardFormat.value(.number(1240), locale: brazil) == "1.240")
        #expect(InfoCardFormat.value(.number(1240.5), locale: us) == "1,240.5")
        #expect(InfoCardFormat.value(.string("R$ 3,2 mi"), locale: us) == "R$ 3,2 mi")
        #expect(InfoCardFormat.asOf("2026-12-01", locale: us) == "Dec 1, 2026")
        #expect(InfoCardFormat.asOf("not a date", locale: us) == "not a date")
    }

    @Test static func theAppAnnouncesTheBlocksItDraws() {
        #expect(MexericaUICatalog.announced == ["info-card@1", "message-draft@1", "status-list@1"])
    }
}
