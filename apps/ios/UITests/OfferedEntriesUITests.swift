import XCTest

/// What waits for the server's offer shows up once it answers: in a Bot's details, WhatsApp (MEP-174) and the
/// Bot's tools (MEP-191); in Settings, the hidden order check, the Bot reactions, and the read aloud's voices and
/// backup; in Mexerica Plugins, the skill packs. An older server shows no card. Offline, with a fictional number.
final class OfferedEntriesUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private var app: XCUIApplication!

    override func setUpWithError() throws { continueAfterFailure = false }

    func testBotDetailsShowWhatIsOffered() throws {
        try openDetails(offered: true)
        let whatsapp = app.buttons["bot-details-whatsapp"]
        XCTAssertTrue(whatsapp.waitForExistence(timeout: 15), "The server offers WhatsApp, yet its card is missing")
        XCTAssertTrue(app.switches["bot-tools-transcription"].waitForExistence(timeout: 10), "The server offers the Bot's tools, yet their card is missing")
        shot("offered-bot-details")
    }

    func testBotDetailsOnAnOlderServerShowNeither() throws {
        try openDetails(offered: false)
        XCTAssertFalse(app.buttons["bot-details-whatsapp"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.switches["bot-tools-transcription"].exists)
    }

    func testSettingsShowWhatIsOffered() throws {
        try openAccount("Settings", [
            "GET /mexerica-outside-check/capabilities": ["outsideCheck": ["readsPerDay": 50]],
            "GET /agent/mexerica-reactions/capabilities": ["reactions": true, "botReactionsSetting": true],
            "GET /agent/mexerica-reactions/preference": ["botReactions": true],
        ])
        XCTAssertTrue(app.descendants(matching: .any)["profile-vault"].firstMatch.waitForExistence(timeout: 10))
        let check = app.descendants(matching: .any)["profile-outside-check"].firstMatch
        let reactions = app.switches["reactions.botReactions"]
        continueAfterFailure = true
        // The list drops rows that leave the screen, so each one is looked for on the way down.
        XCTAssertTrue(reach(check), "The server offers the hidden order check, yet its row is missing")
        if check.exists { shot("offered-settings-check") }
        XCTAssertTrue(reach(reactions), "The server offers the Bot reactions setting, yet its switch is missing")
        shot("offered-settings-reactions")
    }

    func testReadAloudShowsItsVoicesAndItsBackup() throws {
        let entry: [String: Any] = ["models": ["model-a"], "voices": ["kore", "puck"], "chosen": ["model": "model-a", "voice": "kore"]]
        let voice: [String: Any] = [
            "version": 1, "call": ["speech"], "keys": ["openai", "google"], "realtime": [String](), "stt": ["openai"], "tts": ["openai", "google"],
            "speechVoices": ["openai", "google"], "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60],
            "reserve": ["version": 1, "noticeVersion": 1, "readAloud": ["primary": ["openai"], "secondary": ["google"]]],
        ]
        try openAccount("Settings", [
            "GET /mexerica-voice/capabilities": ["voice": voice],
            "GET /mexerica-voice/keys": ["keys": ["openai", "google"].map {
                ["provider": $0, "last4": "AB12", "status": "ok", "checkedAt": "2026-12-01T00:00:00.000Z"]
            }],
            "GET /mexerica-voice/speech/voices": ["voices": ["openai": entry, "google": entry]],
            "GET /mexerica-voice/reserve/readAloud": ["revision": "r1", "value": NSNull()],
        ], ["-mexerica.voice.readAloud.507f1f77bcf86cd799439011", "openai"])
        let link = app.buttons["Voice"].firstMatch
        XCTAssertTrue(reach(link), "Settings has no Voice")
        link.tap()
        XCTAssertTrue(app.navigationBars["Voice"].waitForExistence(timeout: 10))
        continueAfterFailure = true
        XCTAssertTrue(reach(app.buttons["Listen to a preview"].firstMatch), "The provider offers voices, yet they cannot be picked")
        shot("offered-voices")
        XCTAssertTrue(reach(app.descendants(matching: .any)["voiceReserve.provider.readAloud"].firstMatch), "The server offers a backup voice, yet its section is missing")
        shot("offered-voice-backup")
    }

    func testPluginsShowSkillPacksWhenOffered() throws {
        try openAccount("Mexerica Plugins", [
            "GET /teams/\(team)/connectors": [String: Any](),
            "GET /teams/\(team)/mexerica-skill-packs/capabilities": ["skillPacks": 1],
        ])
        XCTAssertTrue(app.staticTexts["Skill packs"].waitForExistence(timeout: 15), "The server offers skill packs, yet their row is missing")
        shot("offered-plugins")
    }

    /// Do not disturb (MEP-1773): its menu opens from anywhere on the row, not only from the words.
    func testPauseAlertsOpensFromTheWholeRow() throws {
        try openAccount("Settings", [
            "GET /mexerica-silence": ["silencedUntil": NSNull()],
            "PUT /mexerica-silence": ["silencedUntil": "manual"],
        ])
        let pause = app.buttons["notices.pause"].firstMatch
        _ = pause.waitForExistence(timeout: 5)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<10 where !(pause.exists && pause.frame.maxY < 700) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(pause.exists, "The server offers Do not disturb, yet its row is missing")
        shot("pause-alerts-off")
        pause.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.15)).tap()
        let manual = app.buttons["Until I turn it off"].firstMatch
        XCTAssertTrue(manual.waitForExistence(timeout: 5), "The end of the row does not open the menu")
        shot("pause-alerts-menu")
        manual.tap()
        XCTAssertTrue(app.staticTexts["notices.paused"].firstMatch.waitForExistence(timeout: 10))
        shot("pause-alerts-on")
    }

    /// A switch that is on shows the action color, not the text color, which in dark hides its white knob.
    func testASwitchThatIsOnShowsTheActionColorLight() throws { try switchColor("Light", red: 0xB4, green: 0x53, blue: 0x0A) }
    func testASwitchThatIsOnShowsTheActionColorDark() throws { try switchColor("Dark", red: 0xF5, green: 0x8A, blue: 0x1F) }

    private func switchColor(_ style: String, red: Int, green: Int, blue: Int) throws {
        try openAccount("Settings", [:], ["-AppleInterfaceStyle", style])
        let avatars = app.switches["Bot avatars"].firstMatch
        _ = avatars.waitForExistence(timeout: 5)
        // Clear of the home indicator, which takes the taps at the bottom edge.
        for _ in 0..<10 where !(avatars.exists && avatars.frame.maxY < 700) { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(avatars.exists)
        if avatars.value as? String != "1" {
            avatars.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        }
        XCTAssertEqual(avatars.value as? String, "1")
        sleep(1)
        shot("switch-on-\(style.lowercased())")
        let image = try XCTUnwrap(avatars.screenshot().image.cgImage)
        XCTAssertGreaterThan(try pixels(of: image, near: [red, green, blue]), 400, "The switch is not in the action color")
    }

    private func pixels(of image: CGImage, near color: [Int]) throws -> Int {
        let context = try XCTUnwrap(CGContext(
            data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4,
            space: XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let bytes = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
        return (0..<image.width * image.height).filter { pixel in
            (0..<3).allSatisfy { abs(Int(bytes[pixel * 4 + $0]) - color[$0]) <= 16 }
        }.count
    }

    private func reach(_ element: XCUIElement) -> Bool {
        _ = element.waitForExistence(timeout: 5)
        for _ in 0..<10 where !(element.exists && element.isHittable) { app.swipeUp(velocity: .slow) }
        return element.exists && element.isHittable
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func openAccount(_ entry: String, _ offers: [String: Any], _ arguments: [String] = []) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        for (route, body) in offers { responses[route] = ["status": 200, "body": body] }
        try launch(responses, page: "agent", arguments)
        let account = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 20))
        account.tap()
        let row = app.buttons[entry].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
    }

    private func openDetails(offered: Bool) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/bot-desktop-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        var chat = try XCTUnwrap(responses["GET /agent/conversations/chat-bot-plain"] as? [String: Any])
        var body = try XCTUnwrap(chat["body"] as? [String: Any])
        body["botId"] = "bot-plain"
        chat["body"] = body
        responses["GET /agent/conversations/chat-bot-plain"] = chat
        let listing = try XCTUnwrap((responses["GET /agent/conversations"] as? [String: Any])?["body"] as? [String: Any])
        var bot = try XCTUnwrap(listing["conversations"] as? [[String: Any]])[1]
        bot["messages"] = body["messages"]
        bot["messagesFirstIndex"] = 0
        responses["GET /agent/conversations/bot-plain"] = ["status": 200, "body": bot]
        responses["GET /agent/conversations/chat-bot-plain/agents"] = ["status": 200, "body": ["agents": [
            ["sessionId": "bot-plain", "title": "Release notes", "ownerId": "507f1f77bcf86cd799439011"],
        ]]]
        if offered {
            responses["GET /mexerica-whatsapp/capabilities"] = ["status": 200, "body": [
                "version": 1, "official": false, "riskNoticeVersion": 1, "pairing": ["qr"], "intervalMinutes": ["min": 15, "max": 1440],
            ]]
            responses["GET /mexerica-whatsapp/\(team)/bots/bot-plain"] = ["status": 200, "body": [
                "state": "connected", "maskedNumber": "+00 •• ••••-••00", "riskAccepted": true,
                "settings": ["wake": "on-demand", "intervalMinutes": 60, "power": "view", "sendMode": "ask"],
            ]]
            responses["GET /agent/mexerica-transcription/capabilities"] = ["status": 200, "body": ["transcription": ["version": 1, "botTools": 1]]]
            responses["GET /agent/mexerica-transcription/bots/bot-plain/tools"] = ["status": 200, "body": ["tools": ["transcription": true, "translation": false]]]
        }
        try launch(responses, page: "chats")
        let row = app.staticTexts["Release notes"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        let entry = app.buttons["bot-details-entry"]
        XCTAssertTrue(entry.waitForExistence(timeout: 15))
        entry.tap()
        XCTAssertTrue(app.descendants(matching: .any)["bot-details-runtime"].waitForExistence(timeout: 15))
    }

    private func launch(_ responses: [String: Any], page: String, _ arguments: [String] = []) throws {
        let live = FileManager.default.temporaryDirectory.appending(path: "offered-entries-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push", "-page", page] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
    }
}
