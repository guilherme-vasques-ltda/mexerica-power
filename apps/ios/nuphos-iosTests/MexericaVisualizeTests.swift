import Foundation
import Testing
@testable import nuphos_ios

@Suite struct MexericaVisualizeTests {
    @Test func theViewerIsOff() {
        #expect(!MexericaVisualize.enabled)
    }

    @Test func aFinishedVisualizeBlockStaysCode() {
        let text = "```nuphos-visualize\n<p>hi</p>\n```"
        let segments = MarkdownImages.segments(of: text, visualize: MexericaVisualize.enabled)
        #expect(segments.allSatisfy { if case .visualize = $0 { return false }; return true })
    }
}
