import XCTest

/// Settings -> Voice in blocks: shown only when the server's voice offer carries `settingsV2`, and the
/// earlier screen otherwise (MEP-940). Made-up offer, keys and usage on the offline fixtures.
final class VoiceSettingsBlocksUITests: XCTestCase {
    func testBlocksWhenTheServerAnnouncesThem() throws {
        continueAfterFailure = false
        let app = try openVoice(settingsV2: true)
        for title in ["Dictation (microphone)", "Bot voice (read aloud)", "Live conversation", "costs more"] {
            XCTAssertTrue(text(app, title).waitForExistence(timeout: 10), "Missing \(title)")
        }
        XCTAssertTrue(text(app, "Needs connecting").exists, "A provider without a working key needs connecting")
        XCTAssertTrue(text(app, "Paid to the provider, with your key").exists, "A working key pays for its provider")
        XCTAssertFalse(text(app, "Calls end after 30 min, or after 60 s of silence.").exists && text(app, "Live calls").exists,
                       "The earlier screen's call section is not shown")
        shot("voice-blocks-top")
        for title in ["Transcribe audio and video", "Audio tools for Bots", "Coming soon", "Connected accounts"] {
            XCTAssertTrue(scrollTo(app, text(app, title)), "Missing \(title)")
        }
        shot("voice-blocks-middle")
        XCTAssertTrue(scrollTo(app, text(app, "Used for: Dictation")), "The OpenAI key says what it serves")
        XCTAssertTrue(scrollTo(app, text(app, "Used for: Bot voice, Live conversation")), "The Google key says what it serves")
        XCTAssertTrue(scrollTo(app, text(app, "Used for: Transcribe audio and video")), "The Mamute key says what it serves")
        shot("voice-blocks-accounts")
    }

    func testEarlierScreenWithoutTheField() throws {
        continueAfterFailure = false
        let app = try openVoice(settingsV2: false)
        XCTAssertTrue(text(app, "Calls end after 30 min, or after 60 s of silence.").waitForExistence(timeout: 10))
        XCTAssertFalse(text(app, "Dictation (microphone)").exists, "No blocks without the field")
        XCTAssertFalse(text(app, "Connected accounts").exists, "No blocks without the field")
        shot("voice-earlier-screen")
    }

    private func openVoice(settingsV2: Bool) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var voice: [String: Any] = [
            "version": 1, "call": ["speech"], "keys": ["openai", "google"], "realtime": [], "stt": ["openai"], "tts": ["google"],
            "speechVoices": [], "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60],
            "relay": ["protocol": 1, "audio": ["pcm16-24k"], "maxCallSeconds": 1800, "providers": ["google"]],
        ]
        if settingsV2 { voice["settingsV2"] = true }
        responses["GET /mexerica-voice/capabilities"] = ["status": 200, "body": ["voice": voice]]
        responses["GET /mexerica-voice/keys"] = ["status": 200, "body": ["keys": [
            ["provider": "openai", "last4": "AB12", "status": "ok", "checkedAt": "2026-12-01T00:00:00.000Z"],
            ["provider": "google", "last4": "CD34", "status": "invalid", "checkedAt": "2026-12-01T00:00:00.000Z"],
        ]]]
        responses["GET /agent/mexerica-transcription/capabilities"] = ["status": 200, "body": ["transcription": ["version": 1, "personalKey": true, "managed": true]]]
        responses["GET /agent/mexerica-transcription/usage"] = ["status": 200, "body": ["usage": ["usedMinutes": 252, "limitMinutes": 600]]]
        responses["GET /agent/mexerica-transcription/keys"] = ["status": 200, "body": ["keys": []]]
        let live = URL.temporaryDirectory.appending(path: "voice-blocks-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        XCTAssertTrue(app.buttons["Account"].waitForExistence(timeout: 15))
        app.buttons["Account"].tap()
        let link = app.buttons["Voice"]
        XCTAssertTrue(scrollTo(app, link), "No Voice in the account settings")
        link.tap()
        XCTAssertTrue(app.navigationBars["Voice"].waitForExistence(timeout: 10))
        return app
    }

    private func text(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    private func scrollTo(_ app: XCUIApplication, _ element: XCUIElement) -> Bool {
        for _ in 0..<10 {
            if element.waitForExistence(timeout: 2), element.isHittable { return true }
            app.swipeUp()
        }
        return element.exists
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
