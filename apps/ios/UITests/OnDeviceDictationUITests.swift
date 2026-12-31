import XCTest

/// Dictation on a server with voice off and no dictation of its own: this iPhone turns the recording into text, the
/// person reads it before sending, and nothing offers a microphone that cannot work. Offline, with made-up data;
/// `-preview-device-speech` stands in for the recognizer, which the Simulator does not have.
final class OnDeviceDictationUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var live: URL!
    private var sent: URL!
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        live = FileManager.default.temporaryDirectory.appending(path: "device-dictation-\(UUID().uuidString).json")
        sent = live.deletingPathExtension().appendingPathExtension("jsonl")
    }

    override func tearDown() {
        for file in [live, sent].compactMap(\.self) { try? FileManager.default.removeItem(at: file) }
    }

    func testAMessageIsReadBeforeItIsSent() throws {
        try launch("channel-responses.json", hears: "Ship it")
        tap(app.staticTexts["release-planning"])
        record()
        XCTAssertFalse(app.buttons["Send voice input"].exists, "Words nobody read can be sent")
        shot("device-dictation-recording")
        app.buttons["Finish voice input"].tap()
        let draft = app.descendants(matching: .any).matching(NSPredicate(format: "value == 'Ship it'")).firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 10), "The words did not join the draft")
        XCTAssertFalse(requests().contains("voice-transcriptions"), "The recording left the iPhone")
        XCTAssertFalse(requests().contains("channel-messages"), "The words were sent by themselves")
        shot("device-dictation-draft")
    }

    func testAnInboxAnswerIsReadBeforeItIsSent() throws {
        try launch("mexerica-home-responses.json", hears: "Pomar in spring", ["-page", "chats"])
        tap(app.homeTab("inbox"))
        tap(app.descendants(matching: .any).matching(identifier: "inbox.row").firstMatch)
        tap(app.buttons["Other…"])
        let words = app.textFields["Your answer"].firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 10))
        record()
        app.buttons["Finish voice input"].tap()
        let heard = expectation(for: NSPredicate(format: "value == 'Pomar in spring'"), evaluatedWith: words)
        let reached = XCTWaiter.wait(for: [heard], timeout: 10)
        shot("device-dictation-inbox")
        XCTAssertEqual(reached, .completed, "The words did not reach the answer: \(app.debugDescription.replacingOccurrences(of: "\n", with: " "))")
        XCTAssertFalse(requests().contains("voice-transcriptions"), "The recording left the iPhone")
        XCTAssertFalse(requests().contains("/answer"), "The answer was sent by itself")
    }

    func testSettingsPromiseOnlyWhatThisIPhoneDoes() throws {
        try launch("channel-responses.json", hears: "Ship it")
        app.openSettings("voice")
        XCTAssertTrue(text("This iPhone turns your voice into text by itself").waitForExistence(timeout: 10))
        XCTAssertFalse(text("subscription").exists, "Settings promise dictation the server does not have")
        shot("device-dictation-settings")
    }

    func testNoMicrophoneInALanguageThisIPhoneDoesNotKnow() throws {
        try launch("channel-responses.json", hears: "")
        tap(app.staticTexts["release-planning"])
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 10), "No composer")
        XCTAssertTrue(app.buttons["Voice input"].waitForNonExistence(timeout: 10), "A microphone that cannot work is offered")
        shot("device-dictation-no-microphone")
    }

    /// The page also holds the transcription of audio and video, which needs no recognizer on this iPhone.
    func testSettingsKeepTranscriptionWithoutAMicrophone() throws {
        try launch("mexerica-home-responses.json", hears: "", ["-page", "chats"])
        app.openSettings("voice")
        shot("device-dictation-transcription-only")
    }

    /// The offer could not be read when the app opened: it is read before the recording goes anywhere.
    func testAnOfferThatFailedAtFirstStillKeepsTheTakeHere() throws {
        try launch("channel-responses.json", hears: "Ship it", status: 500)
        tap(app.staticTexts["release-planning"])
        record()
        try respond("channel-responses.json", says: "0", status: 200)
        app.buttons["Finish voice input"].tap()
        let draft = app.descendants(matching: .any).matching(NSPredicate(format: "value == 'Ship it'")).firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 10), "The words did not join the draft")
        XCTAssertFalse(requests().contains("voice-transcriptions"), "The recording left the iPhone")
    }

    /// The arrow was still there while the offer was unknown: the words wait in the draft all the same.
    func testTheArrowNeverSendsWordsThisIPhoneHeard() throws {
        try launch("channel-responses.json", hears: "Ship it", status: 500)
        tap(app.staticTexts["release-planning"])
        record()
        try respond("channel-responses.json", says: "0", status: 200)
        app.buttons["Send voice input"].tap()
        let draft = app.descendants(matching: .any).matching(NSPredicate(format: "value == 'Ship it'")).firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 10), "The words did not join the draft")
        XCTAssertFalse(requests().contains("channel-messages"), "Words nobody read were sent")
    }

    /// A server from before the header keeps the standard dictation, with its own refusal.
    func testAnOlderServerKeepsItsDictation() throws {
        try launch("channel-responses.json", hears: "Ship it", says: nil)
        tap(app.staticTexts["release-planning"])
        record()
        XCTAssertTrue(app.buttons["Send voice input"].exists)
        app.buttons["Cancel voice input"].tap()
    }

    private func respond(_ name: String, says standard: String?, status: Int) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/\(name)")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var headers = ["Content-Type": "application/json"]
        headers["x-mexerica-standard-dictation"] = standard
        responses["GET /mexerica-voice/capabilities"] = ["status": status, "headers": headers, "body": [String: Any]()] as [String: Any]
        if name.hasPrefix("mexerica-home") {
            responses["GET /mexerica-voice/keys"] = ["status": 200, "body": ["keys": [Any]()]] as [String: Any]
            responses["GET /agent/conversations?pendingDecision=true"] = ["status": 200, "body": ["conversations": [[
                "sessionId": "task-guide", "teamId": team, "title": "Prepare the guide", "firstMessage": "Prepare the guide",
                "messageCount": 2, "createdAt": "2026-11-03T08:00:00Z", "lastActiveAt": "2026-11-03T09:40:00Z",
                "isOwner": true, "readOnly": false, "agentRuntime": "codex",
                "inputRequests": [["id": "ask-title", "question": "Which title?", "options": ["Fair", "Market"], "category": "preference",
                                   "askedAt": "2026-11-03T09:30:00Z", "status": "open"]],
            ] as [String: Any]], "parents": [Any](), "nextCursor": NSNull(), "hasMore": false] as [String: Any]]
        }
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
    }

    private func launch(_ name: String, hears words: String, says standard: String? = "0", status: Int = 200, _ arguments: [String] = []) throws {
        try respond(name, says: standard, status: status)
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push",
                               "-mexerica.home.bar.order", "berga,bots,tasks,inbox,areas", "-preview-device-speech", words] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.resetAuthorizationStatus(for: .microphone)
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
        app.launch()
    }

    /// Taps the microphone and waits for the take; touching the app answers the first microphone prompt.
    private func record() {
        tap(app.buttons["Voice input"])
        let ready = app.buttons["Finish voice input"]
        let enabled = NSPredicate(format: "exists == true AND isEnabled == true")
        for _ in 0..<5 where XCTWaiter.wait(for: [expectation(for: enabled, evaluatedWith: ready)], timeout: 3) != .completed {
            app.swipeUp()
        }
        XCTAssertTrue(ready.exists && ready.isEnabled, "Voice input never started recording")
    }

    private func requests() -> String { (try? String(contentsOf: sent, encoding: .utf8)) ?? "" }

    private func text(_ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    private func tap(_ element: XCUIElement) {
        XCTAssertTrue(element.firstMatch.waitForExistence(timeout: 30), "\(element) is not on screen")
        element.firstMatch.tap()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
