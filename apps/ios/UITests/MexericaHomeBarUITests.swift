import XCTest
import UIKit

final class MexericaHomeBarUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The bar is on iPhone")
        continueAfterFailure = false
    }

    private func launch(fixture: String = "mexerica-home-responses", order: String? = nil) {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/\(fixture).json")
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US",
                               "-preview-home", "-preview-no-push", "-page", "chats"]
        if let order { app.launchArguments += ["-mexerica.home.bar.order", order] }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()
        XCTAssertTrue(tab("bots").waitForExistence(timeout: 20))
        if fixture == "mexerica-home-responses" { XCTAssertTrue(tab("berga").waitForExistence(timeout: 20)) }
    }

    private func tab(_ id: String) -> XCUIElement { app.buttons["home.dock.\(id)"] }

    private func order() -> [String] {
        let ids = ["berga", "bots", "areas", "you", "tasks", "inbox", "projects", "automations"]
        return ids.filter { tab($0).exists }.map { ($0, tab($0).frame.midX) }.sorted { $0.1 < $1.1 }.map { $0.0 }
    }

    func testReorderingKeepsTheCurrentPageAndPersists() throws {
        launch()
        func drag(_ id: String, to destination: String) {
            tab(id).press(forDuration: 0.8, thenDragTo: tab(destination), withVelocity: .slow, thenHoldForDuration: 0.4)
        }

        let before = order()
        let index = try XCTUnwrap(before.firstIndex(of: "bots"))
        let destination = index == 0 ? before.count - 1 : 0
        var after = before
        after.remove(at: index)
        after.insert("bots", at: destination)
        drag("bots", to: before[destination])
        XCTAssertEqual(order(), after)
        XCTAssertTrue(tab("bots").isSelected)
        launch()
        XCTAssertEqual(order(), after)
        drag("bots", to: after[index])
        XCTAssertEqual(order(), before)
    }

    func testPinTwoShortcutsAndRemoveThem() {
        launch()
        XCTAssertEqual(order(), ["berga", "bots", "areas", "you"])
        XCTAssertFalse(tab("search").exists)
        edit()
        tap("pin.tasks")
        tap("pin.inbox")
        XCTAssertTrue(tab("pin.automations").waitForExistence(timeout: 5))
        XCTAssertFalse(tab("pin.automations").isEnabled)
        tap("done")
        XCTAssertEqual(order(), ["berga", "bots", "tasks", "inbox", "areas", "you"])
        tap("inbox")
        XCTAssertTrue(tab("inbox").wait(for: \.isSelected, toEqual: true, timeout: 5))
        edit()
        tap("unpin.tasks")
        tap("unpin.inbox")
        tap("done")
        XCTAssertEqual(order(), ["berga", "bots", "areas", "you"])
    }

    func testTheBarKeepsItsTouchAreaAndStaysClearOfBergasField() {
        launch()
        tap("berga")
        let field = app.buttons["berga.home.chat"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        for id in order() {
            XCTAssertGreaterThanOrEqual(tab(id).frame.height, 44, id)
            XCTAssertGreaterThanOrEqual(tab(id).frame.width, 44, id)
        }
        XCTAssertGreaterThanOrEqual(tab("berga").frame.minY - field.frame.maxY, 20)
    }

    func testTheBarGivesItsPlaceToTheKeyboard() {
        launch()
        let search = app.textFields["bots.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        search.tap()
        XCTAssertTrue(tab("bots").waitForNonExistence(timeout: 5), "The bar covers the list while the keyboard is up")
        search.typeText("zznomatch")
        XCTAssertTrue(app.staticTexts["bots.empty"].waitForExistence(timeout: 5))
        XCTAssertFalse(tab("bots").exists)
        app.buttons["bots.search.clear"].tap()
        XCTAssertTrue(app.staticTexts["bots.empty"].waitForNonExistence(timeout: 5))
        search.typeText("\n")
        XCTAssertTrue(tab("bots").waitForExistence(timeout: 5), "The bar did not come back")
    }

    func testNoBergaAndMalformedPreferenceLeaveTheBaseTabs() {
        launch(fixture: "channel-responses", order: "bots,bots,areas")
        XCTAssertEqual(order(), ["bots", "areas", "you"])
    }

    func testPreviousOrderAddsYouAfterExistingPins() {
        launch(order: "inbox,bots,berga,areas,tasks")
        XCTAssertEqual(order(), ["inbox", "bots", "berga", "areas", "tasks", "you"])
    }

    func testThePreviousOrderKeepsItsOptionalButtonsAndDropsSearch() {
        launch(order: "inbox,bots,search,areas,tasks")
        XCTAssertEqual(order(), ["berga", "inbox", "bots", "areas", "tasks", "you"])
        XCTAssertFalse(tab("search").exists)
    }

    private func tap(_ id: String) {
        XCTAssertTrue(tab(id).waitForExistence(timeout: 5))
        tab(id).tap()
    }

    private func edit() {
        tap("you")
        tap("settings")
    }
}
