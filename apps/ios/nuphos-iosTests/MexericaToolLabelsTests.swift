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
    }

    @Test func anUnknownToolIsShownWithoutTheProductWord() {
        #expect(MexericaToolLabels.plain("nuphos_do_thing") == "Do thing")
    }
}
