import XCTest

/// The team's notice on Home (MEP-1794): whole, closed for good on this iPhone, back when another one is published, and
/// absent on an older server. Offline, in Brazilian Portuguese, with a fictional team.
final class TeamNoticeUITests: XCTestCase {
    private let route = "GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/notice"
    private let text = "Sexta-feira a padaria fecha às 14h para a troca do forno. Os pedidos de <b>sábado</b> precisam entrar até quinta às 18h. Dúvidas com a Marina, no canal de entregas."
    private var app: XCUIApplication!
    private var live: URL!
    private var responses: [String: Any] = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "team-notice-\(UUID().uuidString).json")
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testNoticeLight() throws { try notice("Light") }
    func testNoticeDark() throws { try notice("Dark") }

    func testAnOlderServerShowsNothing() throws {
        responses[route] = ["status": 404, "body": ["error": ["code": "not_found", "message": "raw"]]]
        try launch("Light")
        XCTAssertFalse(dismiss.waitForExistence(timeout: 5))
    }

    private var dismiss: XCUIElement { app.buttons["team-notice-dismiss"] }

    private func notice(_ style: String) throws {
        publish(text, UUID().uuidString)
        try launch(style)
        XCTAssertTrue(dismiss.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(showing(text), "The notice is not shown whole, as plain text")
        shot("home", style)
        dismiss.tap()
        XCTAssertTrue(dismiss.waitForNonExistence(timeout: 5))

        app.terminate()
        try launch(style)
        XCTAssertFalse(dismiss.waitForExistence(timeout: 5), "A closed notice came back")

        XCUIDevice.shared.press(.home)
        publish("Segunda voltamos às 8h.", UUID().uuidString)
        try write()
        app.activate()
        XCTAssertTrue(dismiss.waitForExistence(timeout: 10), "Another notice does not show")
        XCTAssertTrue(showing("Segunda voltamos às 8h."))
    }

    private func showing(_ text: String) -> Bool {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists
    }

    private func publish(_ text: String, _ revision: String) {
        let until = Date.now.addingTimeInterval(86_400).formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        responses[route] = ["status": 200, "body": ["version": 1, "maxChars": 200,
                                                    "notice": ["text": text, "until": until, "revision": revision]] as [String: Any]]
    }

    private func launch(_ style: String) throws {
        try write()
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home", "-preview-no-push",
                               "-AppleInterfaceStyle", style, "-page", "chats"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        XCTAssertTrue(app.staticTexts["Release notes"].firstMatch.waitForExistence(timeout: 20))
    }

    private func write() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }

    private func shot(_ name: String, _ style: String) {
        sleep(1)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "team-notice-\(name)-pt-BR-\(style.lowercased())"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
