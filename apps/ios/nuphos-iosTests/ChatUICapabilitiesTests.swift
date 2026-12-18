import XCTest
@testable import nuphos_ios

final class ChatUICapabilitiesTests: XCTestCase {
    func testSupportedCatalogStartsEmptyUntilNativeRenderersLand() {
        XCTAssertTrue(MexericaChatUICapabilities.supportedCatalog.isEmpty)
    }

    func testServerCapabilityDetectionHandlesLegacyAndCurrentServers() {
        XCTAssertFalse(MexericaChatUICapabilities.serverSupportsRenderUI(nil))
        XCTAssertFalse(MexericaChatUICapabilities.serverSupportsRenderUI([:]))
        XCTAssertTrue(MexericaChatUICapabilities.serverSupportsRenderUI(["chatUiRender": .bool(true)]))
    }

    func testRenderUiToolNeverDisplaysRawToolName() {
        let bare = MexericaToolLabels.label("render_ui")
        let prefixed = MexericaToolLabels.label("mcp__nuphos-tools__render_ui")
        XCTAssertFalse(bare.contains("render_ui"))
        XCTAssertFalse(prefixed.contains("render_ui"))
        XCTAssertFalse(prefixed.contains("mcp__"))
    }
}
