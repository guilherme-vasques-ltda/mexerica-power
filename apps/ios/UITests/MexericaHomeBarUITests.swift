import XCTest
import UIKit

final class MexericaHomeBarUITests: XCTestCase {
    func testReorderingKeepsTheCurrentPageAndPersists() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The bar is on iPhone")
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": fixture.path]
        app.launch()

        func tab(_ id: String) -> XCUIElement { app.buttons["home.dock.\(id)"] }
        func order() -> [String] {
            ["bots", "inbox", "tasks", "search", "areas"].sorted { tab($0).frame.midX < tab($1).frame.midX }
        }
        func drag(_ id: String, to destination: String) {
            tab(id).press(forDuration: 0.8, thenDragTo: tab(destination), withVelocity: .slow, thenHoldForDuration: 0.4)
        }

        XCTAssertTrue(tab("bots").waitForExistence(timeout: 20))
        let before = order()
        let index = try XCTUnwrap(before.firstIndex(of: "bots"))
        let destination = index < 2 ? 4 : 0
        var after = before
        after.remove(at: index)
        after.insert("bots", at: destination)
        drag("bots", to: before[destination])
        XCTAssertEqual(order(), after)
        XCTAssertTrue(tab("bots").isSelected)

        app.launch()
        XCTAssertTrue(tab("bots").waitForExistence(timeout: 20))
        XCTAssertEqual(order(), after)
        drag("bots", to: after[index])
        XCTAssertEqual(order(), before)
        tab("inbox").tap()
        XCTAssertTrue(tab("inbox").wait(for: \.isSelected, toEqual: true, timeout: 5))
    }
}
