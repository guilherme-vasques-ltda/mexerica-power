import Foundation
import Testing
@testable import nuphos_ios

@Suite struct MexericaToolLabelsTests {
    @Test func anInternalToolLosesItsServerPrefix() {
        #expect(MexericaToolLabels.tools("select:mcp__nuphos-tools__rename_conversation") == ["rename_conversation"])
        #expect(MexericaToolLabels.tools("select:mcp__x__a,mcp__y__b") == ["a", "b"])
    }

    @Test func aNameThatIsNotAnInternalToolIsLeftAlone() {
        #expect(MexericaToolLabels.tools("bash") == nil)
        #expect(MexericaToolLabels.text("select:something") == "select:something")
    }

    @Test func anUnknownToolIsShownWithoutTheProductWord() {
        #expect(MexericaToolLabels.plain("nuphos_do_thing") == "Do thing")
    }
}
