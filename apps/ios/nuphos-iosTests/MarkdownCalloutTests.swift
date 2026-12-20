import Foundation
import Testing
@testable import nuphos_ios

enum MarkdownCalloutTests {
    @Test static func parsesAllFiveTypesAndCustomTitle() {
        for kind in MarkdownCalloutKind.allCases {
            let parsed = MarkdownCallouts.parseMarker("[!\(kind.rawValue.uppercased())]")
            #expect(parsed?.kind == kind)
            #expect(parsed?.title == nil)

            let titled = MarkdownCallouts.parseMarker("[!\(kind.rawValue)] Custom title")
            #expect(titled?.kind == kind)
            #expect(titled?.title == "Custom title")
        }
    }

    @Test static func leavesUnknownIncompleteAndFencedMarkersAsMarkdown() {
        #expect(MarkdownCallouts.parseMarker("[!FOO]") == nil)
        #expect(MarkdownCallouts.parseMarker("[!WARN") == nil)
        #expect(MarkdownCallouts.parseMarker("Plain quote") == nil)

        let unknown = "> [!FOO]\n> Body"
        #expect(MarkdownCallouts.segments(of: unknown) == [.markdown(unknown)])

        let fenced = "```md\n> [!NOTE]\n> Inside code\n```"
        #expect(MarkdownCallouts.segments(of: fenced) == [.markdown(fenced)])
    }

    @Test static func splitsCalloutsAroundProse() {
        let text = "Intro\n\n> [!TIP] Shortcut\n> Press Cmd+K\n> - Item 1\n\nOutro"
        let segments = MarkdownCallouts.segments(of: text)
        #expect(segments == [
            .markdown("Intro\n"),
            .callout(MarkdownCallout(kind: .tip, title: "Shortcut", body: "Press Cmd+K\n- Item 1")),
            .markdown("\nOutro"),
        ])
    }
}
