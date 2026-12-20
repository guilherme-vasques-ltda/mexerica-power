import XCTest

/// Settings -> Voice with Bot voices (MEP-1450): where the team's voice offer carries `botVoiceAreas` version 1, the
/// Voice screen itself shows one "Add a connection", the three areas, All and the person's own Bots, and the
/// person's own settings of each area; without it the screen stays as before. Made-up Bots, settings and revisions
/// on the offline fixtures.
final class BotVoicesUITests: XCTestCase {
    func testTheEarlierScreenWithoutTheOffer() throws {
        continueAfterFailure = false
        let app = try openVoice(offer: nil)
        XCTAssertTrue(text(app, "Dictation (microphone)").waitForExistence(timeout: 10), "The blocks as before")
        XCTAssertFalse(app.buttons["botVoices.addConnection"].exists, "No Bot voices without the offer")
        XCTAssertFalse(app.segmentedControls["botVoices.area"].exists)
        XCTAssertTrue(scrollTo(app, text(app, "Audio tools for Bots")), "The blocks as before")
    }

    func testTheEarlierScreenWithAnUnknownVersion() throws {
        continueAfterFailure = false
        let app = try openVoice(offer: ["version": 2, "maxBots": 50])
        XCTAssertTrue(text(app, "Dictation (microphone)").waitForExistence(timeout: 10), "An unknown version is no offer")
        XCTAssertFalse(app.buttons["botVoices.addConnection"].exists)
    }

    func testTheVoiceScreenShowsTheAreasAtOnce() throws {
        continueAfterFailure = false
        let app = try openVoice(offer: ["version": 1, "maxBots": 50, "tools": ["translation": true]])
        let add = app.buttons["botVoices.addConnection"]
        XCTAssertTrue(add.waitForExistence(timeout: 10), "One Add a connection on the Voice screen itself")
        XCTAssertEqual(app.buttons.matching(identifier: "botVoices.addConnection").count, 1)
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'voice.addProvider'")).count, 0, "No Add a provider per area")
        XCTAssertFalse(app.buttons["voice.botVoices"].exists, "No other link to open")
        XCTAssertFalse(text(app, "Dictation (microphone)").exists, "The earlier blocks are not repeated")
        let areas = app.segmentedControls["botVoices.area"]
        XCTAssertTrue(areas.exists, "Three areas")
        XCTAssertEqual(areas.buttons.count, 3)
        XCTAssertTrue(text(app, "Read aloud and dictation").exists, "The area's full name is spelled out under the short tabs")
        XCTAssertTrue(scrollTo(app, app.buttons["botVoices.all"]), "All is listed")
        XCTAssertTrue(scrollTo(app, app.buttons["botVoices.bot.bot-mine-a"]), "The person's own Bot is listed")
        XCTAssertTrue(app.buttons["botVoices.bot.bot-mine-b"].exists, "Each own Bot is listed")
        XCTAssertFalse(app.buttons["botVoices.bot.bot-theirs"].exists, "A Bot of someone else is never listed")
        XCTAssertTrue(scrollTo(app, text(app, "Your account")), "The person's own settings follow the Bots")
        XCTAssertTrue(scrollTo(app, app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Voice to text")).firstMatch),
                      "Dictation is in the read aloud area")
        shot("bot-voices-read-aloud")

        scrollTo(app, areas, up: true)
        areas.buttons.element(boundBy: 1).tap()
        XCTAssertTrue(text(app, "Live conversation").waitForExistence(timeout: 5), "The area's full name is spelled out")
        XCTAssertTrue(scrollTo(app, app.buttons["botVoices.bot.bot-mine-a"]), "The Bots of the live area are listed")
        XCTAssertTrue(scrollTo(app, app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Calls end after")).firstMatch),
                      "The call limits stay in view")
        shot("bot-voices-live")

        scrollTo(app, areas, up: true)
        areas.buttons.element(boundBy: 2).tap()
        XCTAssertTrue(text(app, "Transcription and translation").waitForExistence(timeout: 5), "The area's full name is spelled out")
        XCTAssertTrue(scrollTo(app, app.buttons["botVoices.bot.bot-mine-a"]), "The Bots of the tools area are listed")
        XCTAssertTrue(scrollTo(app, text(app, "Your account")), "The person's own settings of the area follow its Bots")
        shot("bot-voices-tools")

        scrollTo(app, add, up: true)
        add.tap()
        XCTAssertTrue(app.navigationBars["Add a connection"].waitForExistence(timeout: 10), "Every account in one list")
        XCTAssertTrue(text(app, "Google").waitForExistence(timeout: 5), "The connected account is listed")
        shot("bot-voices-connections")
        app.navigationBars["Add a connection"].buttons["Done"].tap()
        XCTAssertTrue(add.waitForExistence(timeout: 5))
    }

    func testOwnBotsAreSavedAndUndone() throws {
        continueAfterFailure = false
        let requests = URL.temporaryDirectory.appending(path: "bot-voices-requests-\(UUID()).jsonl")
        addTeardownBlock { try? FileManager.default.removeItem(at: requests) }
        let app = try openVoice(offer: ["version": 1, "maxBots": 50, "tools": ["translation": true]], requests: requests)
        XCTAssertTrue(app.buttons["botVoices.addConnection"].waitForExistence(timeout: 10))
        let bot = app.buttons["botVoices.bot.bot-mine-a"]
        XCTAssertTrue(scrollTo(app, bot), "The person's own Bot is listed")
        bot.tap()
        let enabled = app.switches["botVoices.enabled"]
        XCTAssertTrue(enabled.waitForExistence(timeout: 10), "The Bot's read aloud switch")
        enabled.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
        let undo = app.buttons["botVoices.undo"]
        XCTAssertTrue(scrollTo(app, undo), "A saved change can be undone")
        shot("bot-voices-saved")
        let sent = patches(requests, count: 1)
        let change = try XCTUnwrap(sent.first?["body"] as? [String: Any], "The change went to the Bot's own route")
        XCTAssertEqual(change["ifRevision"] as? String, "rev-a1", "The change names the revision it was read at")
        XCTAssertEqual((change["value"] as? [String: Any])?["enabled"] as? Bool, false, "Off is sent as off")

        undo.tap()
        let undone = patches(requests, count: 2)
        XCTAssertEqual(undone.count, 2, "Undo is one more change")
        let back = try XCTUnwrap(undone.last?["body"] as? [String: Any])
        XCTAssertEqual(back["ifRevision"] as? String, "rev-a2", "Undo names the revision the save answered")
        XCTAssertTrue(back["value"] is NSNull, "The Bot had no setting of its own before, so undo removes it")
        XCTAssertFalse(app.buttons["botVoices.undo"].waitForExistence(timeout: 2), "Undo runs once")
    }

    private func openVoice(offer: [String: Any]?, requests: URL? = nil) throws -> XCUIApplication {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var voice: [String: Any] = [
            "version": 1, "call": ["speech"], "keys": ["openai", "google"], "realtime": [], "stt": ["openai"], "tts": ["google"],
            "speechVoices": [], "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60], "settingsV2": true,
            "relay": ["protocol": 1, "audio": ["pcm16-24k"], "maxCallSeconds": 1800, "providers": ["google"]],
        ]
        if let offer { voice["botVoiceAreas"] = offer }
        responses["GET /mexerica-voice/capabilities"] = ["status": 200, "body": ["voice": voice]]
        responses["GET /mexerica-voice/keys"] = ["status": 200, "body": ["keys": [
            ["provider": "google", "last4": "CD34", "status": "ok", "checkedAt": "2026-12-01T00:00:00.000Z"],
        ]]]
        let base = try XCTUnwrap(((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])?["conversations"] as? [[String: Any]])[0]
        func bot(_ id: String, _ title: String, owner: Bool) -> [String: Any] {
            var row = base
            row["sessionId"] = id
            row["title"] = title
            row["firstMessage"] = title
            row["isOwner"] = owner
            return row
        }
        responses["GET /agent/conversations?bots=true"] = ["status": 200, "body": ["conversations": [
            bot("bot-mine-a", "Ana", owner: true), bot("bot-mine-b", "Bruno", owner: true), bot("bot-theirs", "Carla", owner: false),
        ], "hasMore": false]]
        func view(_ enabled: Bool, _ revision: String, inherited: Bool) -> [String: Any] {
            ["value": ["enabled": enabled, "choice": NSNull()], "revision": revision, "inherited": inherited]
        }
        responses["GET /mexerica-voice/bots/settings/readAloud"] = ["status": 200, "body": ["bots": [
            "bot-mine-a": view(true, "rev-a1", inherited: true), "bot-mine-b": view(true, "rev-b1", inherited: true),
        ]]]
        responses["GET /mexerica-voice/bots/settings/live"] = ["status": 200, "body": ["bots": [
            "bot-mine-a": ["value": ["enabled": true, "choice": NSNull()], "revision": "rev-a3", "inherited": true],
            "bot-mine-b": ["value": ["enabled": true, "choice": NSNull()], "revision": "rev-b3", "inherited": true],
        ]]]
        responses["GET /mexerica-voice/bots/settings/tools"] = ["status": 200, "body": ["bots": [
            "bot-mine-a": ["value": ["transcription": true, "translation": true], "revision": "rev-a4", "inherited": true],
            "bot-mine-b": ["value": ["transcription": false, "translation": false], "revision": "rev-b4", "inherited": true],
        ]]]
        responses["GET /mexerica-voice/realtime/google/options"] = ["status": 200, "body": ["options": [
            "provider": "google", "models": ["gemini-live"], "defaultModel": "gemini-live", "voices": ["Kore", "Puck"], "defaultVoice": "Kore",
        ]]]
        responses["PATCH /mexerica-voice/bots/bot-mine-a/settings/readAloud"] = ["status": 200, "body": [
            "view": view(false, "rev-a2", inherited: false), "before": NSNull(),
        ]]
        let live = URL.temporaryDirectory.appending(path: "bot-voices-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        if let requests { app.launchEnvironment["NUPHOS_PREVIEW_REQUESTS"] = requests.path }
        app.launch()
        XCTAssertTrue(app.buttons["Account"].waitForExistence(timeout: 15))
        app.buttons["Account"].tap()
        let settings = app.buttons["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "No Settings in the account sheet")
        settings.tap()
        let link = app.buttons["Voice"]
        XCTAssertTrue(scrollTo(app, link), "No Voice in the account settings")
        link.tap()
        XCTAssertTrue(app.navigationBars["Voice"].waitForExistence(timeout: 10))
        return app
    }

    /// The changes sent to the first Bot's read aloud, waiting a little for `count` of them.
    private func patches(_ file: URL, count: Int) -> [[String: Any]] {
        var found: [[String: Any]] = []
        for _ in 0..<20 {
            let text = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
            found = text.split(separator: "\n").compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
                .filter { ($0["request"] as? String) == "PATCH /mexerica-voice/bots/bot-mine-a/settings/readAloud" }
            if found.count >= count { break }
            Thread.sleep(forTimeInterval: 0.25)
        }
        return found
    }

    private func text(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label ==[c] %@ OR label BEGINSWITH[c] %@", label, label + ",")).firstMatch
    }

    @discardableResult
    private func scrollTo(_ app: XCUIApplication, _ element: XCUIElement, up: Bool = false) -> Bool {
        for _ in 0..<10 {
            if element.waitForExistence(timeout: 2), element.isHittable { return true }
            if up { app.swipeDown() } else { app.swipeUp() }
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
