import Foundation
import Testing
@testable import nuphos_ios

@Suite struct MexericaToolLabelsTests {
    @Test func anInternalToolLosesItsServerPrefix() {
        #expect(MexericaToolLabels.tools("select:mcp__nuphos-tools__rename_conversation") == ["rename_conversation"])
        #expect(MexericaToolLabels.tools("select:mcp__x__a,mcp__y__b") == ["a", "b"])
    }

    @Test func aServerTitleLosesItsServerName() {
        #expect(MexericaToolLabels.tools("nuphos-credentials: list_credentials") == ["list_credentials"])
        #expect(MexericaToolLabels.isInternal("select:mcp__nuphos-tools__rename_conversation"))
        #expect(!MexericaToolLabels.isInternal("mcp__github__create_issue"))
    }

    @Test func aNameThatIsNotAnInternalToolIsLeftAlone() {
        #expect(MexericaToolLabels.tools("bash") == nil)
        #expect(MexericaToolLabels.text("select:Read,mcp__nuphos-tools__rename_conversation") == "Read, Rename conversation")
        #expect(MexericaToolLabels.text("select:something") == "select:something")
        #expect(MexericaToolLabels.text("select:mcp__nuphos-tools__transcribe_media,mcp__nuphos-tools__translate_text") == "Transcribe audio or video, Translate text")
    }

    @Test func renderUiIsShownByItsLabel() {
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__render_ui") == "Show a visual block")
    }

    @Test func anUnknownToolIsShownWithoutTheProductWord() {
        #expect(MexericaToolLabels.plain("nuphos_do_thing") == "Do thing")
    }

    @Test func nativeLinearReadToolsAreShownByTheirLabels() {
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_accounts") == "See Linear accounts")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_search_issues") == "Search Linear issues")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_get_issue") == "Read a Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_list_projects") == "List Linear projects")
    }
}
