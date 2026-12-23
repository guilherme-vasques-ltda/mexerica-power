import XCTest

/// Proof only, never merged: Settings → Do not disturb, in Brazilian Portuguese. Offline.
final class ProvaNaoPerturbeUITests: XCTestCase {
    private var app: XCUIApplication!
    private var live: URL!

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "prova-silencio-\(UUID().uuidString).json")
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testLight() throws { try silence("Light") }
    func testDark() throws { try silence("Dark") }

    private func silence(_ style: String) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        func answer(_ change: Any) throws {
            responses["PUT /mexerica-silence"] = ["status": 200, "body": ["silencedUntil": change]]
            try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        }
        responses["GET /mexerica-silence"] = ["status": 200, "body": ["silencedUntil": NSNull()]]
        try answer(ISO8601DateFormatter().string(from: Date(timeIntervalSinceNow: 3600)))
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-page", "agent", "-AppleInterfaceStyle", style]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        let account = app.buttons["Conta"].firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 20))
        account.tap()
        let settings = app.buttons["Ajustes"].firstMatch
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        settings.tap()

        let pause = app.descendants(matching: .any)["notices.pause"].firstMatch
        _ = pause.waitForExistence(timeout: 5)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<10 where !(pause.exists && pause.frame.maxY < 700) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(pause.exists && pause.isHittable, app.debugDescription)
        shot("nao-perturbe-desligado", style)
        let hour = app.buttons["1 hora"].firstMatch
        // The middle of the row, then its words: which part answers a tap?
        pause.tap()
        let middle = hour.waitForExistence(timeout: 4)
        XCTContext.runActivity(named: "PROVA meio da linha abre o menu: \(middle)") { _ in }
        if !middle { pause.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5)).tap() }
        XCTAssertTrue(hour.waitForExistence(timeout: 5), app.debugDescription)
        shot("nao-perturbe-opcoes", style)
        hour.tap()
        let paused = app.staticTexts["notices.paused"].firstMatch
        XCTAssertTrue(paused.waitForExistence(timeout: 10), "One hour did not pause")
        shot("nao-perturbe-1-hora", style)

        try answer(NSNull())
        app.buttons["notices.resume"].firstMatch.tap()
        XCTAssertTrue(pause.waitForExistence(timeout: 10), "The alerts did not come back")
        XCTAssertFalse(paused.exists)
    }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "\(name)-pt-BR-\(style == "Dark" ? "escuro" : "claro")"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
