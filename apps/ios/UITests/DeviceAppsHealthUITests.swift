import XCTest

/// Health in Device apps (MEP-1785): the person is told where the numbers go before a Bot gets them, a No
/// gives nothing, and a Yes gives reading only. The Bot and the server's answers here are made up.
final class DeviceAppsHealthUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let root = "/agent/mexerica-device-apps"
    private var live: URL!
    private var requests: URL!
    private var responses: [String: Any] = [:]
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        let folder = FileManager.default.temporaryDirectory
        live = folder.appending(path: "health-\(UUID().uuidString).json")
        requests = folder.appending(path: "health-\(UUID().uuidString).log")
        responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let conversations = try XCTUnwrap(responses["GET /agent/conversations"] as? [String: Any])
        let body = try XCTUnwrap(conversations["body"] as? [String: Any])
        var bot = try XCTUnwrap((body["conversations"] as? [[String: Any]])?.first)
        bot["sessionId"] = "bot-bananafit"
        bot["title"] = "Bananafit"
        bot["avatar"] = "bananafit"
        bot["kind"] = "bot"
        responses["GET /agent/conversations?bots=true"] = [
            "status": 200, "body": ["conversations": [bot], "nextCursor": NSNull(), "hasMore": false] as [String: Any]]
        responses["GET /teams/\(Self.team)/connectors"] = ["status": 200, "body": [String: Any]()]
        responses["GET \(Self.root)/capabilities"] = ["status": 200, "body": ["deviceApps": [
            "version": 1, "installations": 1, "apps": [
                ["app": "calendar", "platforms": ["macos", "ios"], "write": true],
                ["app": "health", "platforms": ["ios"], "write": false],
            ]] as [String: Any]]]
        responses["POST \(Self.root)/installations"] = ["status": 200, "body": ["installationId": "ios_preview", "credential": "idc_preview"]]
        responses["GET \(Self.root)/installations/ios_preview/next"] = ["status": 204, "body": "", "delayMs": 25_000]
        responses["PUT \(Self.root)/grants"] = ["status": 200, "body": [String: Any]()]
        try serve(granted: false)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: requests)
    }

    func testHealthSaysWhereTheNumbersGoBeforeABotGetsItLight() throws { try confirm(style: "Light") }
    func testHealthSaysWhereTheNumbersGoBeforeABotGetsItDark() throws { try confirm(style: "Dark") }

    private func confirm(style: String) throws {
        try openDeviceApps(style: style)
        chooseReadOnly()
        let question = app.alerts["Let this Bot read Health?"]
        XCTAssertTrue(question.waitForExistence(timeout: 5), "Health was given without asking")
        let words = question.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " ")
        for said in ["go to the AI you connected", "stay in the conversation", "does not replace a health professional"] {
            XCTAssertTrue(words.contains(said), "The question does not say: \(said)")
        }
        shot("health-question-\(style.lowercased())")
        question.buttons["Cancel"].tap()
        XCTAssertTrue(question.waitForNonExistence(timeout: 5))
        XCTAssertFalse(sent().contains("\"health\""), "A No gave the Bot access")

        chooseReadOnly()
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        try serve(granted: true)
        question.buttons["Allow"].tap()
        let given = expectation(for: NSPredicate { [self] _, _ in sent().contains("\"health\"") }, evaluatedWith: nil)
        wait(for: [given], timeout: 10)
        XCTAssertTrue(sent().contains("\"read\"") && !sent().contains("readWrite"), "Health is read only: \(sent())")
        sleep(4)
        shot("health-allowed-\(style.lowercased())")
    }

    private func serve(granted: Bool) throws {
        let grants = granted ? [["botId": "bot-bananafit", "deviceId": "ios_preview", "app": "health", "access": "read"]] : []
        responses["GET \(Self.root)/grants"] = ["status": 200, "body": ["grants": grants]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func sent() -> String {
        ((try? String(contentsOf: requests, encoding: .utf8)) ?? "")
            .split(separator: "\n").filter { $0.contains("grants") }.joined(separator: "\n")
    }

    private func chooseReadOnly() {
        let picker = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "What this Bot can do in Health")).firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 10), "Health is not listed")
        for _ in 0..<4 where !picker.isHittable { app.swipeUp() }
        picker.tap()
        let choice = app.buttons["Read only"].firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 5))
        choice.tap()
    }

    /// Home → Account → Mexerica Plugins → Add connector, where Device apps is the first section.
    private func openDeviceApps(style: String) throws {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push",
                               "-page", "agent", "-AppleInterfaceStyle", style]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.launch()
        let account = app.buttons["Account"].firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 15), "The home screen has no Account")
        account.tap()
        let plugins = app.buttons["Mexerica Plugins"].firstMatch
        XCTAssertTrue(plugins.waitForExistence(timeout: 10), "Account offers no Mexerica Plugins")
        plugins.tap()
        let add = app.buttons["Add connector"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 15), "No Add connector")
        for _ in 0..<4 where !add.isHittable { app.swipeUp() }
        add.tap()
        XCTAssertTrue(app.staticTexts["This iPhone"].firstMatch.waitForExistence(timeout: 15), "No Device apps")
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
