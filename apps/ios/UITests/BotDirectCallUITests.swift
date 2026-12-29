// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest

final class BotDirectCallUITests: XCTestCase {
    private let teamID = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let ownerID = "507f1f77bcf86cd799439011"
    private let botName = "Bot de exemplo"
    private let groupName = "Canal de exemplo"
    private let callLabel = "Ligar para o Agente"

    func testVoiceEntryInLightAppearance() throws { try checkVoiceEntry(dark: false) }
    func testVoiceEntryInDarkAppearance() throws { try checkVoiceEntry(dark: true) }

    private func checkVoiceEntry(dark: Bool) throws {
        continueAfterFailure = false
        let file = try fixture()
        defer { try? FileManager.default.removeItem(at: file) }
        let device = XCUIDevice.shared
        let previous = device.appearance
        device.appearance = dark ? .dark : .light
        defer { device.appearance = previous }
        let appearance = dark ? "escuro" : "claro"
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats", "-AppleLanguages", "(pt-BR)",
                               "-AppleLocale", "pt_BR", "-AppleInterfaceStyle", dark ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()
        defer { app.terminate() }

        open(botName, in: app)
        let call = app.buttons[callLabel]
        XCTAssertTrue(message("Conversa direta fictícia", in: app).waitForExistence(timeout: 10))
        XCTAssertTrue(call.waitForExistence(timeout: 10), "The owned Bot's direct chat must have a live-call entry")
        XCTAssertTrue(call.isHittable)
        let mic = app.buttons["Entrada por voz"]
        let editor = app.textViews["Mensagem para \(botName)"].firstMatch
        XCTAssertTrue(mic.waitForExistence(timeout: 5))
        XCTAssertTrue(editor.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["composer.attach"].isHittable)
        XCTAssertGreaterThanOrEqual(call.frame.width, 44)
        XCTAssertGreaterThanOrEqual(call.frame.height, 44)
        XCTAssertGreaterThanOrEqual(call.frame.minX - mic.frame.maxX, 8)
        XCTAssertEqual(call.frame.midY, mic.frame.midY, accuracy: 2)
        try shot(app, "bot-direto-\(appearance)")
        editor.tap()
        let draft = "Verificar agenda"
        editor.typeText(draft)
        let send = app.buttons["Enviar"].firstMatch
        XCTAssertTrue(send.waitForExistence(timeout: 5))
        XCTAssertTrue(send.isEnabled && mic.isHittable && call.isHittable)
        XCTAssertGreaterThanOrEqual(call.frame.minX - send.frame.maxX, 8)
        call.tap()
        let noKey = app.alerts["Para falar ao vivo, salve uma chave OpenAI ou Google em Ajustes > Voz."]
        XCTAssertTrue(noKey.waitForExistence(timeout: 5), "The button must use the normal live-call host")
        noKey.buttons.firstMatch.tap()
        XCTAssertEqual(editor.value as? String, draft)
        app.navigationBars.buttons["BackButton"].tap()

        open(groupName, in: app)
        XCTAssertTrue(message("Canal fictício com o mesmo Bot", in: app).waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Entrada por voz"].waitForExistence(timeout: 5))
        XCTAssertFalse(call.exists, "A group chat with the same Bot must not offer the Bot's call")
        try shot(app, "canal-\(appearance)")
        app.navigationBars.buttons["BackButton"].tap()

        if app.buttons["home.dock.berga"].exists { app.buttons["home.dock.berga"].tap() }
        let berga = app.buttons["berga.row"]
        XCTAssertTrue(berga.waitForExistence(timeout: 10))
        berga.tap()
        XCTAssertTrue(message("separar os horários", in: app).waitForExistence(timeout: 10))
        XCTAssertTrue(call.waitForExistence(timeout: 10), "Berga must keep its existing live-call entry")
        try shot(app, "berga-\(appearance)")
    }

    private func open(_ name: String, in app: XCUIApplication) {
        let label = NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, name + ",")
        let button = app.buttons.matching(label).firstMatch
        let row = button.waitForExistence(timeout: 10) ? button : app.staticTexts.matching(label).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
    }

    private func message(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    private func shot(_ app: XCUIApplication, _ name: String) throws {
        let screenshot = app.screenshot()
        let shot = XCTAttachment(screenshot: screenshot)
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
        if let dir = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] {
            let folder = URL(filePath: dir)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try screenshot.pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        }
    }

    private func fixture() throws -> URL {
        let source = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/berga-responses.json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: source)) as? [String: Any])
        let bot = "bot-voice-\(UUID().uuidString)"
        let direct = "direct-\(bot)"
        let group = "group-\(bot)"
        let avatar = "02-leonardo"
        let date = "2026-11-08T09:00:00Z"
        let faces: [[String: Any]] = [["id": bot, "name": botName, "agent": ["avatar": avatar, "provider": "claude-code"]]]
        let ownAgent: [[String: Any]] = [["sessionId": bot, "title": botName, "ownerId": ownerID, "avatar": avatar]]
        let owned: [String: Any] = ["teamId": teamID, "createdAt": date, "lastActiveAt": date, "firstMessage": "",
                                    "isOwner": true, "readOnly": false, "canManage": true, "timelineEvents": [],
                                    "activitySeq": 0, "readSeq": 0]
        let botRow = owned.merging(["sessionId": bot, "title": botName, "messageCount": 0, "avatar": avatar,
                                    "agentRuntime": "claude-code"]) { _, new in new }
        responses["GET /agent/conversations?bots=true"] = listing([botRow])
        responses["GET /agent/conversations/\(bot)"] = ok(botRow.merging(["messages": []]) { _, new in new })
        var rows: [[String: Any]] = []
        for (id, name, isGroup, message) in [(direct, botName, false, "Conversa direta fictícia"),
                                             (group, groupName, true, "Canal fictício com o mesmo Bot")] {
            let row = owned.merging(["sessionId": id, "title": name, "kind": "channel", "group": isGroup,
                                     "messageCount": 1, "faces": faces]) { _, new in new }
            let post: [String: Any] = ["id": "sample-post", "role": "user", "parts": [["type": "text", "text": message]],
                                       "createdAt": date, "metadata": ["version": 1, "sentAt": date,
                                           "sender": ["type": "user", "id": ownerID, "displayName": "Pessoa de exemplo"]]]
            rows.append(row)
            responses["GET /agent/conversations/\(id)"] = ok(row.merging(["messages": [post], "messagesFirstIndex": 0]) { _, new in new })
            responses["GET /agent/conversations/\(id)/agents"] = ok(["agents": ownAgent])
            responses["POST /agent/conversations/\(id)/read"] = ok(["activitySeq": 0, "readSeq": 0])
        }
        responses["GET /agent/conversations?kind=channel"] = listing(rows)
        responses["GET /mexerica-voice/capabilities"] = ok(["voice": [
            "version": 1, "call": ["speech"], "keys": ["openai"], "realtime": [], "stt": [], "tts": [], "speechVoices": [],
            "limits": ["maxCallSeconds": 1800, "silenceSeconds": 60],
            "relay": ["protocol": 1, "audio": ["pcm16-24k"], "maxCallSeconds": 1800, "providers": ["openai"]],
        ]])
        responses["GET /mexerica-voice/keys"] = ok(["keys": []])
        let file = URL.temporaryDirectory.appending(path: "bot-direct-call-\(UUID().uuidString).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: file)
        return file
    }

    private func ok(_ body: [String: Any]) -> [String: Any] { ["status": 200, "body": body] }

    private func listing(_ rows: [[String: Any]]) -> [String: Any] {
        ok(["conversations": rows, "nextCursor": NSNull(), "hasMore": false])
    }
}
