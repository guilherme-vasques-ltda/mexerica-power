import XCTest

/// Unsent text after the app is closed and opened again (MEP-2816), on offline fixtures.
final class MexericaKeptDraftUITests: XCTestCase {
    private var app: XCUIApplication!
    private var responses: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        func read(_ name: String) throws -> [String: Any] {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixtures.appending(path: name))) as? [String: Any])
        }
        let merged = try read("tool-card-responses.json").merging(read("turn-pause-responses.json")) { $1 }
        responses = FileManager.default.temporaryDirectory.appending(path: "kept-draft-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: merged).write(to: responses, options: .atomic)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: responses)
    }

    func testTheTextComesBackTwentyTimesAndOnlyInItsConversation() {
        open("chat-bot-trip")
        erase()
        var expected = ""
        for round in 1...20 {
            let field = open("chat-bot-trip")
            if !expected.isEmpty {
                XCTAssertEqual(field.value as? String, expected, "round \(round)")
            }
            type(round == 1 ? "kept " : "x", into: field)
            expected += round == 1 ? "kept " : "x"
            close()
        }
        XCTAssertEqual(open("chat-bot-trip").value as? String, expected)
        keep("restored")
        close()
        XCTAssertNotEqual(open("chat-hike").value as? String, expected, "Another conversation shows this one's text")
        close()
        open("chat-bot-trip")
        erase()
        close()
        XCTAssertNotEqual(open("chat-bot-trip").value as? String, expected, "Erased text came back")
    }

    func testOnlyTheTextComesBackAfterFilesWereAttached() {
        open("chat-bot-trip")
        erase()
        close()
        type("see the files", into: open("chat-bot-trip", ["-preview-attachments"]))
        close()
        let field = open("chat-bot-trip")
        XCTAssertEqual(field.value as? String, "see the files")
        XCTAssertTrue(app.staticTexts["Only your text came back. Add your attachments again."].waitForExistence(timeout: 5), app.debugDescription)
        keep("only-text")
        erase()
        close()
    }

    @discardableResult
    private func open(_ session: String, _ extra: [String] = []) -> XCUIElement {
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-open-links",
                               "https://web.mexerica.app/teams/64b5f1c2e4b0a1d2c3e4f5a6/agent/\(session)",
                               "-AppleLanguages", "(en)", "-AppleLocale", "en_US"] + extra
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": responses.path]
        app.launch()
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 20), "The chat did not load")
        let text = app.textViews.firstMatch
        return text.waitForExistence(timeout: 5) ? text : app.textFields.firstMatch
    }

    /// Typing goes to the end: a tap past the last letter leaves the cursor there.
    private func type(_ text: String, into field: XCUIElement) {
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.8)).tap()
        field.typeText(text)
    }

    private func erase() {
        let text = app.textViews.firstMatch
        let field = text.exists ? text : app.textFields.firstMatch
        guard let value = field.value as? String, !value.isEmpty, value != field.placeholderValue else { return }
        type(String(repeating: XCUIKeyboardKey.delete.rawValue, count: value.count), into: field)
    }

    /// Off the screen first, then killed, as the system does.
    private func close() {
        XCUIDevice.shared.press(.home)
        _ = app.wait(for: .runningBackground, timeout: 5)
        app.terminate()
    }

    private func keep(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "kept-draft-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
