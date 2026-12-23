import CryptoKit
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
        try openWithHealthReady(style: style)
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
        let chosen = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "You chose in iOS what to share")).firstMatch
        if !chosen.waitForExistence(timeout: 5) { try answerIOS(style) }
        XCTAssertTrue(chosen.waitForExistence(timeout: 60), "The row does not say the person chose in iOS")
        shot("health-allowed-\(style.lowercased())")
        try readsTheWeek()
    }

    /// iOS's own sheet, where the person picks steps, sleep and workouts.
    private func answerIOS(_ style: String) throws {
        let all = app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier == 'UIA.Health.AuthSheet.AllCategoryButton' OR label BEGINSWITH[c] 'Turn On All'")).firstMatch
        var shown = all.waitForExistence(timeout: 60)
        for attempt in 1...3 where !shown {
            let again = app.alerts["Open Mexerica and try again"]
            print("health: no sheet yet, attempt \(attempt), said so: \(again.exists)")
            if again.exists { again.buttons["OK"].tap() }
            let row = app.buttons.matching(NSPredicate(format: "label == 'Allow in iOS'"))
            if row.count > 0 { row.element(boundBy: row.count - 1).tap() }
            shown = all.waitForExistence(timeout: 60)
        }
        shot("health-ios-sheet-\(style.lowercased())")
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = "health-ios-sheet-tree"
        tree.lifetime = .keepAlways
        add(tree)
        XCTAssertTrue(shown, "iOS never asked")
        all.tap()
        let allow = app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier == 'UIA.Health.Allow.Button' OR label == 'Allow'")).firstMatch
        for _ in 0..<4 where !(allow.exists && allow.isHittable) { app.swipeUp() }
        XCTAssertTrue(allow.waitForExistence(timeout: 10), "iOS's sheet has no Allow")
        allow.tap()
        let everything = app.staticTexts["All Recorded Data and Future Data"].firstMatch
        guard everything.waitForExistence(timeout: 15) else { return }
        everything.tap()
        let done = app.buttons.matching(NSPredicate(format: "label == 'Allow'")).firstMatch
        wait(for: [expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: done)], timeout: 10)
        done.tap()
    }

    /// A Simulator that has just started may leave the first questions about Health unanswered.
    private func openWithHealthReady(style: String) throws {
        for _ in 0..<5 {
            try openDeviceApps(style: style)
            let checking = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Checking…")).firstMatch
            if checking.waitForNonExistence(timeout: 60) { return }
            app.terminate()
        }
        XCTFail("Health never answered on this Simulator")
    }

    /// The server asks for the week: the iPhone reads Health and answers only this call's key.
    private func readsTheWeek() throws {
        let key = Curve25519.KeyAgreement.PrivateKey()
        let call: [String: Any] = [
            "t": "call", "v": 1, "id": "call-week", "app": "health", "op": "daily_summary",
            "args": ["kinds": ["steps", "sleep", "workouts"]], "seal": key.publicKey.rawRepresentation.base64EncodedString()]
        responses["GET \(Self.root)/installations/ios_preview/next"] = ["status": 200, "body": ["call": call], "delayMs": 3_000]
        responses["POST \(Self.root)/installations/ios_preview/results/call-week"] = ["status": 200, "body": ["ok": true]]
        try serve(granted: true)
        let answered = expectation(for: NSPredicate { [self] _, _ in answer() != nil }, evaluatedWith: nil)
        wait(for: [answered], timeout: 60)
        let frame = try XCTUnwrap(answer())
        let sealed = try XCTUnwrap((frame["data"] as? [String: Any])?["sealed"] as? [String: String], "Not sealed: \(frame)")
        let theirs = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: XCTUnwrap(Data(base64Encoded: sealed["key"] ?? "")))
        let symmetric = try key.sharedSecretFromKeyAgreement(with: theirs).hkdfDerivedSymmetricKey(
            using: SHA256.self, salt: Data("call-week".utf8), sharedInfo: Data("mexerica-device-apps-seal-v1".utf8), outputByteCount: 32)
        let box = try AES.GCM.SealedBox(combined: XCTUnwrap(Data(base64Encoded: sealed["box"] ?? "")))
        let week = try XCTUnwrap(JSONSerialization.jsonObject(with: AES.GCM.open(box, using: symmetric)) as? [String: Any])
        XCTAssertEqual((week["days"] as? [[String: Any]])?.count, 7, "\(week)")
        XCTAssertEqual(week["notFoundOrNoAccess"] as? [String], ["steps", "sleep", "workouts"], "An empty Health is said as such: \(week)")
    }

    private func answer() -> [String: Any]? {
        let line = ((try? String(contentsOf: requests, encoding: .utf8)) ?? "")
            .split(separator: "\n").first { $0.contains("call-week") }
        let sent = line.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
        return sent?["body"] as? [String: Any]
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

    /// Home → Areas → Mexerica Plugins → Add connector, where Device apps is the first section.
    private func openDeviceApps(style: String) throws {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push",
                               "-page", "agent", "-AppleInterfaceStyle", style]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.launch()
        let account = app.accountEntry
        XCTAssertTrue(account.waitForExistence(timeout: 15), "The home screen has no Areas")
        account.tap()
        let plugins = app.buttons["Mexerica Plugins"].firstMatch
        XCTAssertTrue(plugins.waitForExistence(timeout: 10), "Areas offers no Mexerica Plugins")
        plugins.tap()
        let add = app.buttons["Add connector"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 15), "No Add connector")
        for _ in 0..<4 where !add.isHittable { app.swipeUp() }
        add.tap()
        XCTAssertTrue(app.staticTexts["This iPhone"].firstMatch.waitForExistence(timeout: 15), "No Device apps")
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
