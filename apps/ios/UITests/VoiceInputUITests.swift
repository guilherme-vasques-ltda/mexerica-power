import XCTest

/// Voice input in a chat: Stop puts what was said into the input, and Send
/// transcribes and posts it. A chat's composer once had no token to
/// transcribe with, so both buttons did nothing.
/// Uses a copy of the offline chats fixture with a canned transcription.
final class VoiceInputUITests: XCTestCase {
    func testStopAndSendInAChat() throws {
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        let live = fixture.deletingLastPathComponent().appending(path: "voice-input-live.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/voice-transcriptions"] = ["status": 200, "body": ["text": "Ship it", "language": "english"]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic)
        defer { try? FileManager.default.removeItem(at: live) }

        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.resetAuthorizationStatus(for: .microphone)
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
        app.launch()

        app.staticTexts["release-planning"].firstMatch.tap()
        let mic = app.buttons["Voice input"]
        let stop = app.buttons["Finish voice input"]
        let send = app.buttons["Send voice input"]

        startRecording(app, mic: mic, stop: stop)
        stop.tap()
        let input = app.descendants(matching: .any).matching(NSPredicate(format: "value == 'Ship it'")).firstMatch
        XCTAssertTrue(input.waitForExistence(timeout: 10), "Stop did not put the transcription into the input")

        startRecording(app, mic: mic, stop: send)
        send.tap()
        // Sent, the take ends and the draft it was added to is gone.
        XCTAssertTrue(mic.waitForExistence(timeout: 10), "Send did not end voice input")
        XCTAssertFalse(input.exists, "Send left the transcription in the input")
    }

    /// A take whose words did not arrive is kept while its notice is open. Another try joins the draft and never
    /// sends, even when the take was to be sent, and one that fails at once says so again.
    func testAFailedTakeIsTriedAgain() throws {
        let app = try launchFailing("First failure")
        app.staticTexts["release-planning"].firstMatch.tap()
        let draft = app.textViews.firstMatch
        XCTAssertTrue(draft.waitForExistence(timeout: 10), "No composer")
        draft.tap()
        // The keyboard's own introduction on a fresh Simulator.
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        draft.typeText("Note")

        let send = app.buttons["Send voice input"]
        startRecording(app, mic: app.buttons["Voice input"], stop: send)
        send.tap()
        expectNotice(app, "First failure", again: true)
        XCTAssertEqual(kept(1), 1, "The recording was not kept")
        shot("voice-try-again")

        try answer(503, ["error": ["code": "voice_provider_unreachable", "message": "Second failure"]])
        app.alerts.buttons["Try again"].tap()
        expectNotice(app, "Second failure", again: true)
        XCTAssertEqual(kept(1), 1, "The recording was not kept for a third try")
        shot("voice-second-failure")

        try answer(200, ["text": "Ship it", "language": "english"])
        app.alerts.buttons["Try again"].tap()
        let joined = app.descendants(matching: .any).matching(NSPredicate(format: "value == 'Note Ship it'")).firstMatch
        XCTAssertTrue(joined.waitForExistence(timeout: 10), "The words did not join the draft")
        XCTAssertEqual(kept(0), 0, "The recording outlived its words")
        XCTAssertFalse(app.alerts.firstMatch.waitForExistence(timeout: 2))
        XCTAssertTrue(joined.exists, "The draft was sent")
        let posted = (try? String(contentsOf: requests, encoding: .utf8)) ?? ""
        XCTAssertFalse(posted.contains("channel-messages"), "Another try sent a message")
        shot("voice-joined-draft")
    }

    /// Cancel deletes the recording; a refusal that would only repeat offers no other try; and what an interrupted
    /// app left is deleted when it next opens, with nothing else touched.
    func testTheRecordingIsNotLeftBehind() throws {
        let app = try launchFailing("Down")
        app.staticTexts["release-planning"].firstMatch.tap()
        let mic = app.buttons["Voice input"], stop = app.buttons["Finish voice input"]

        startRecording(app, mic: mic, stop: stop)
        stop.tap()
        expectNotice(app, "Down", again: true)
        XCTAssertEqual(kept(1), 1)
        app.alerts.buttons["Cancel"].tap()
        XCTAssertEqual(kept(0), 0, "Cancel kept the recording")

        for (status, code) in [(402, "subscription_required"), (413, "recording_too_large"), (503, "voice_unavailable")] {
            try answer(status, ["error": ["code": code, "message": "Refused \(code)"]])
            startRecording(app, mic: mic, stop: stop)
            stop.tap()
            expectNotice(app, "Refused \(code)", again: false)
            XCTAssertEqual(kept(0), 0, "\(code) kept the recording")
            app.alerts.buttons["OK"].tap()
        }

        try answer(503, ["error": ["code": "voice_provider_unreachable", "message": "Down"]])
        startRecording(app, mic: mic, stop: stop)
        stop.tap()
        expectNotice(app, "Down", again: true)
        let left = try XCTUnwrap(recordings().first)
        let other = left.deletingLastPathComponent().appending(path: "other-dictation-file.txt")
        try Data("x".utf8).write(to: other)
        app.terminate()
        XCTAssertEqual(kept(1), 1, "Nothing was left for the next launch to delete")
        app.launch()
        XCTAssertTrue(app.staticTexts["release-planning"].firstMatch.waitForExistence(timeout: 30))
        XCTAssertEqual(kept(0), 0, "The recording outlived the next launch")
        XCTAssertTrue(FileManager.default.fileExists(atPath: other.path), "The launch deleted another file")
        try? FileManager.default.removeItem(at: other)
    }

    /// Left while another try is on its way, the chat keeps neither the recording nor the late words. The chat is the
    /// second one opened, where SwiftUI may end the view's appearance while it stays on screen.
    func testLeavingTheChatDuringAnotherTry() throws {
        let app = try launchFailing("Down")
        app.staticTexts["design-review"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Voice input"].waitForExistence(timeout: 10))
        app.navigationBars.buttons["BackButton"].tap()
        app.staticTexts["release-planning"].firstMatch.tap()
        let stop = app.buttons["Finish voice input"]
        startRecording(app, mic: app.buttons["Voice input"], stop: stop)
        stop.tap()
        expectNotice(app, "Down", again: true)

        try answer(200, ["text": "Ship it", "language": "english"], delay: 15_000)
        app.alerts.buttons["Try again"].tap()
        XCTAssertTrue(app.staticTexts["Transcribing…"].waitForExistence(timeout: 5), "No sign that it is trying")
        XCTAssertEqual(kept(1), 1)
        app.navigationBars.buttons["BackButton"].tap()
        XCTAssertEqual(kept(0, within: 8), 0, "Leaving the chat kept the recording")
        app.staticTexts["release-planning"].firstMatch.tap()
        let late = app.descendants(matching: .any).matching(NSPredicate(format: "value CONTAINS 'Ship it'")).firstMatch
        XCTAssertFalse(late.waitForExistence(timeout: 15), "Late words reached a chat that was left")
    }

    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let responses = FileManager.default.temporaryDirectory.appending(path: "voice-retry-\(UUID().uuidString).json")
    private let requests = FileManager.default.temporaryDirectory.appending(path: "voice-retry-\(UUID().uuidString).jsonl")

    override func tearDown() {
        try? FileManager.default.removeItem(at: responses)
        try? FileManager.default.removeItem(at: requests)
    }

    /// What the server's dictation answers from now on.
    private func answer(_ status: Int, _ body: [String: Any], delay: Int = 0) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        all["POST /teams/\(team)/voice-transcriptions"] = ["status": status, "body": body, "delayMs": delay] as [String: Any]
        try JSONSerialization.data(withJSONObject: all).write(to: responses, options: .atomic)
    }

    private func launchFailing(_ message: String) throws -> XCUIApplication {
        continueAfterFailure = false
        try answer(503, ["error": ["code": "voice_provider_unreachable", "message": message]])
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": responses.path, "NUPHOS_PREVIEW_REQUESTS": requests.path]
        app.resetAuthorizationStatus(for: .microphone)
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
        app.launch()
        return app
    }

    private func expectNotice(_ app: XCUIApplication, _ message: String, again: Bool) {
        let notice = app.alerts["Voice input failed"]
        XCTAssertTrue(notice.staticTexts[message].waitForExistence(timeout: 10), "No notice for: \(message)")
        XCTAssertEqual(notice.buttons["Try again"].exists, again)
        XCTAssertEqual(notice.buttons["Cancel"].exists, again)
        XCTAssertEqual(notice.buttons["OK"].exists, !again)
    }

    /// The dictation recordings on this Simulator, in the temporary folder of the app beside this test's own.
    private func recordings() -> [URL] {
        let apps = URL(filePath: NSHomeDirectory()).deletingLastPathComponent()
        let folders = (try? FileManager.default.contentsOfDirectory(at: apps, includingPropertiesForKeys: nil)) ?? []
        return folders.flatMap { app in
            ((try? FileManager.default.contentsOfDirectory(at: app.appending(path: "tmp"), includingPropertiesForKeys: nil)) ?? [])
                .filter { $0.lastPathComponent.hasPrefix("dictation-") }
        }
    }

    /// How many recordings are kept, once that is `expected` or the time is up.
    private func kept(_ expected: Int, within seconds: TimeInterval = 5) -> Int {
        let deadline = Date.now.addingTimeInterval(seconds)
        while recordings().count != expected, Date.now < deadline { usleep(200_000) }
        return recordings().count
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Taps the microphone and waits until `ready` takes taps; the first
    /// time, the microphone prompt comes up, and touching the app answers it.
    private func startRecording(_ app: XCUIApplication, mic: XCUIElement, stop ready: XCUIElement) {
        XCTAssertTrue(mic.waitForExistence(timeout: 10), "No microphone in the chat composer")
        mic.tap()
        let enabled = NSPredicate(format: "exists == true AND isEnabled == true")
        for _ in 0..<5 where XCTWaiter.wait(for: [expectation(for: enabled, evaluatedWith: ready)], timeout: 3) != .completed {
            app.swipeUp()
        }
        XCTAssertTrue(ready.isEnabled, "Voice input never started recording")
    }
}
