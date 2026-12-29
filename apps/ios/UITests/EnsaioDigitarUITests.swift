import XCTest

final class EnsaioDigitarUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let session = "agent-ops"
    private let app = XCUIApplication()
    private var live: URL!
    private var worst = 0

    override func setUp() { continueAfterFailure = true }
    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testConversaNovo() throws { try cases("conversa-novo", [], chat: true) }
    func testConversaAntigo() throws { try cases("conversa-antigo", ["-ensaio-antigo"], chat: true) }
    func testGrupoNovo() throws { try cases("grupo-novo", [], chat: false) }
    func testGrupoAntigo() throws { try cases("grupo-antigo", ["-ensaio-antigo"], chat: false) }
    func testPuro() throws { try cases("puro", ["-ensaio-puro"], chat: true, id: "ensaio.puro") }

    func testDitadoNaConversa() throws {
        let app = app
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap(); return true
        }
        for flags in [[String](), ["-ensaio-antigo"]] {
            try launch(["POST /teams/\(team)/voice-transcriptions": (200, ["text": "confira a versão", "language": "portuguese"])], flags)
            let field = focus("ensaio.conversa")
            type("Oi equipe,", 8)
            app.buttons["Voice input"].firstMatch.tap()
            let stop = app.buttons["Finish voice input"].firstMatch
            if !stop.waitForExistence(timeout: 4) { app.tap(); if !stop.waitForExistence(timeout: 4) { app.buttons["Voice input"].firstMatch.tap() } }
            guard stop.waitForExistence(timeout: 10) else { XCTFail("sem ditado"); return }
            Thread.sleep(forTimeInterval: 1.5)
            stop.tap()
            Thread.sleep(forTimeInterval: 4)
            let middle = field.value as? String ?? ""
            field.tap()
            type(" e depois me avise", 8)
            Thread.sleep(forTimeInterval: 1)
            note("ditado\(flags)", "Oi equipe, confira a versão e depois me avise", field, " no meio=[\(middle)]")
            app.terminate()
        }
    }

    private func cases(_ name: String, _ flags: [String], chat: Bool, id: String = "ensaio.conversa") throws {
        let plain = "Please check the release notes, then the signed package, and tell me what is still missing today"
        let accents = "Você já conferiu a versão? Não esqueça a ação de amanhã às três, é só avisar o João"
        for speed in [6, 10, 20] as [UInt64] {
            for n in 1...2 {
                try launch([:], flags, chat: chat)
                let field = focus(id)
                let start = Date(); type(plain, speed)
                let real = Double(plain.count) / Date().timeIntervalSince(start)
                Thread.sleep(forTimeInterval: 1)
                note("\(name) simples v=\(speed) real=\(String(format: "%.1f", real)).\(n)", plain, field)
                app.terminate()
                try launch([:], flags, chat: chat)
                let other = focus(id)
                type(accents, speed); Thread.sleep(forTimeInterval: 1)
                note("\(name) acento v=\(speed).\(n)", accents, other)
                app.terminate()
            }
        }
        for n in 1...2 {
            try launch([:], flags, chat: chat)
            let field = focus(id)
            type("Please check the release notes today", 10)
            type(String(repeating: XCUIKeyboardKey.leftArrow.rawValue, count: 12), 10)
            type(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 7), 10)
            type("final version", 10)
            type(String(repeating: XCUIKeyboardKey.rightArrow.rawValue, count: 12), 10)
            type(" please", 10)
            Thread.sleep(forTimeInterval: 1)
            note("\(name) meio.\(n)", "Please check the final version notes today please", field)
            app.terminate()
            try launch([:], flags, chat: chat)
            let fix = focus(id)
            type("i dont think teh relase is redy yet becuase of the pakage ", 8)
            Thread.sleep(forTimeInterval: 1)
            note("\(name) corretor.\(n)", "", fix)
            app.terminate()
        }
    }

    private func focus(_ id: String) -> XCUIElement {
        let field = app.textViews[id].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15), "sem campo")
        field.tap()
        if app.buttons["Continue"].waitForExistence(timeout: 2) { app.buttons["Continue"].tap() }
        Thread.sleep(forTimeInterval: 1.5)
        return field
    }

    private func note(_ name: String, _ want: String, _ field: XCUIElement, _ extra: String = "") {
        let got = field.value as? String ?? ""
        XCTContext.runActivity(named: "ENSAIO \(name) igual=\(got == want) \(got == want ? "" : "veio=[\(got)]")\(extra)") { _ in }
    }

    /// `typeText` always types about 50 characters a second; the event path takes the speed.
    private func type(_ text: String, _ speed: UInt64) {
        guard let pathClass = NSClassFromString("XCPointerEventPath") as? NSObject.Type,
              let recordClass = NSClassFromString("XCSynthesizedEventRecord") as? NSObject.Type else { return slow(text, "classes") }
        let make = NSSelectorFromString("alloc")
        guard let rawPath = (pathClass as AnyObject).perform(make)?.takeUnretainedValue() as? NSObject,
              let path = rawPath.perform(NSSelectorFromString("initForTextInput"))?.takeUnretainedValue() as? NSObject,
              let rawRecord = (recordClass as AnyObject).perform(make)?.takeUnretainedValue() as? NSObject,
              let record = rawRecord.perform(NSSelectorFromString("initWithName:"), with: "digitar")?.takeUnretainedValue() as? NSObject
        else { return slow(text, "init") }
        let typing = NSSelectorFromString("typeText:atOffset:typingSpeed:shouldRedact:")
        let send = NSSelectorFromString("synthesizeWithError:")
        guard path.responds(to: typing), record.responds(to: send) else { return slow(text, "seletores") }
        typealias Typing = @convention(c) (NSObject, Selector, NSString, Double, UInt64, Bool) -> Void
        unsafeBitCast(path.method(for: typing), to: Typing.self)(path, typing, text as NSString, 0, speed, false)
        _ = record.perform(NSSelectorFromString("addPointerEventPath:"), with: path)
        typealias Send = @convention(c) (NSObject, Selector, UnsafeMutableRawPointer?) -> Bool
        let start = Date()
        if !unsafeBitCast(record.method(for: send), to: Send.self)(record, send, nil) { XCTFail("evento recusado") }
        let left = Double(text.count) / Double(speed) - Date().timeIntervalSince(start)
        if left > 0 { Thread.sleep(forTimeInterval: left + 0.5) }
    }

    private func slow(_ text: String, _ why: String) {
        XCTContext.runActivity(named: "ENSAIO sem velocidade: \(why)") { _ in }
        app.typeText(text)
    }

    private func attach(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func launch(_ offers: [String: (Int, Any)], _ flags: [String] = [], chat: Bool = true) throws {
        let fixtures = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: fixtures.appending(path: "channel-responses.json"))) as? [String: Any])
        responses["GET /agent/conversations/\(session)"] = ["status": 200, "body": [
            "sessionId": session, "title": "Release ops",
            "messages": [
                ["id": "m0", "role": "user", "parts": [["type": "text", "text": "Is the release ready?"]], "createdAt": "2026-11-03T09:00:00.000Z"],
                ["id": "m1", "role": "assistant", "parts": [["type": "text", "text": "Signing is done. The upload is next."]], "createdAt": "2026-11-03T09:01:00.000Z"],
            ],
            "messagesFirstIndex": 0, "messageCount": 2, "transcriptUpdatedAt": "2026-11-03T09:01:00.000Z",
            "isOwner": true, "canManage": true, "readOnly": false, "agentRuntime": "claude-code",
            "runtimeState": ["schemaVersion": 2, "epoch": "test", "revision": 3, "state": "idle", "phase": "idle", "label": "Ready",
                             "actions": ["send": true, "cancel": false, "reply": false, "steer": false]],
        ] as [String: Any]]
        for (route, answer) in offers { responses[route] = ["status": answer.0, "body": answer.1] }
        live = URL.temporaryDirectory.appending(path: "queue-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        app.launchArguments = !chat ? ["-preview-home", "-preview-no-push", "-no-animations"] + flags : ["-preview-home", "-preview-no-push", "-no-animations", "-open-links", "https://web.mexerica.app/teams/\(team)/agent/\(session)"] + flags
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        app.launch()
        if !chat {
            let row = app.staticTexts["release-planning"].firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 20)); row.tap()
        }
        XCTAssertTrue(app.collectionViews["chat.transcript"].cells.firstMatch.waitForExistence(timeout: 25), "The chat did not load")
    }
}
