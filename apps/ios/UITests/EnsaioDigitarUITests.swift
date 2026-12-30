import XCTest

final class EnsaioDigitarUITests: XCTestCase {
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let session = "agent-ops"
    private let app = XCUIApplication()
    private var live: URL!
    private var worst = 0

    override func setUp() { continueAfterFailure = true }
    override func tearDown() { if let live { try? FileManager.default.removeItem(at: live) } }

    func testDitado() throws {
        let app = app
        addUIInterruptionMonitor(withDescription: "Microphone") { alert in
            let allow = alert.buttons["Allow"].firstMatch
            guard allow.exists else { return false }
            allow.tap(); return true
        }
        for (words, tap) in [("check the release", true), ("check the release", false), ("confira a versão", true), ("confira a versão", false)] {
            try launch(["POST /teams/\(team)/voice-transcriptions": (200, ["text": words, "language": "portuguese"])])
            let field = focus("ensaio.conversa")
            type("Hi team,", 8)
            app.buttons["Voice input"].firstMatch.tap()
            let stop = app.buttons["Finish voice input"].firstMatch
            if !stop.waitForExistence(timeout: 4) { app.tap(); if !stop.waitForExistence(timeout: 4) { app.buttons["Voice input"].firstMatch.tap() } }
            guard stop.waitForExistence(timeout: 10) else { XCTFail("sem ditado"); return }
            Thread.sleep(forTimeInterval: 1.5)
            stop.tap()
            Thread.sleep(forTimeInterval: 4)
            let keyboard = app.keyboards.firstMatch.exists
            if tap || !keyboard { field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.9)).tap() }
            Thread.sleep(forTimeInterval: 1); attach("ditado-\(words)-\(tap)")
            type(" and tell me later", 8)
            Thread.sleep(forTimeInterval: 1)
            note("ditado [\(words)] toque=\(tap) teclado=\(keyboard)", "Hi team, \(words) and tell me later", field)
            app.terminate()
        }
    }

    /// The same tap after typed words, in a plain editor and in the chat, with nothing of the app's dictation.
    func testToqueNoFim() throws {
        for (id, flags) in [("ensaio.puro", ["-ensaio-puro"]), ("ensaio.conversa", [])] {
            for words in ["Hi team, check the release", "Hi team, confira a versão"] {
                try launch([:], flags)
                let field = focus(id)
                type(words, 8); Thread.sleep(forTimeInterval: 3)
                field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: id == "ensaio.puro" ? 0.3 : 0.9)).tap()
                Thread.sleep(forTimeInterval: 1); attach("toque-\(id)-\(words)")
                type(" and tell me later", 8); Thread.sleep(forTimeInterval: 1)
                note("toque \(id) [\(words)]", words + " and tell me later", field)
                app.terminate()
            }
        }
    }

    private func cases(_ name: String, _ flags: [String], chat: Bool, id: String = "ensaio.conversa") throws {
        let typos = "i dont think teh relase is redy yet becuase of teh pakage and we cant wiat "
        for speed in [6, 9] as [Double] {
            for n in 1...3 {
                try launch([:], flags, chat: chat)
                let field = focus(id)
                keys(typos, speed)
                Thread.sleep(forTimeInterval: 1)
                note("\(name) teclas-corretor v=\(Int(speed)).\(n)", "", field)
                app.terminate()
            }
        }
        for n in 1...3 {
            try launch([:], flags, chat: chat)
            let field = focus(id)
            let whole = "Please check the release notes now"
            type(whole, 10)
            Thread.sleep(forTimeInterval: 0.5)
            field.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5)).tap()
            Thread.sleep(forTimeInterval: 1)
            keys("<<<", 6)
            type("ção ", 10)
            Thread.sleep(forTimeInterval: 1)
            let got = Array(field.value as? String ?? ""), full = Array(whole), added = Array("ção ")
            let fits = (3...full.count).contains { cut in Array(full[0..<(cut - 3)]) + added + Array(full[cut...]) == got }
            XCTContext.runActivity(named: "ENSAIO \(name) meio.\(n) certo=\(fits) veio=[\(String(got))]") { _ in }
            app.terminate()
        }
    }

    /// Taps on the on-screen keyboard, so the system's own correction runs. "<" is the delete key.
    private func keys(_ text: String, _ speed: Double) {
        let board = app.keyboards.firstMatch
        XCTAssertTrue(board.waitForExistence(timeout: 5), "sem teclado")
        var places: [Character: CGPoint] = [:]
        for c in Set(text) {
            let label = c == " " ? "space" : c == "<" ? "delete" : String(c)
            var key = c == "<" ? board.keys["delete"] : board.keys[label]
            if !key.exists { key = board.buttons[label] }
            if !key.exists { key = board.keys[label.uppercased()] }
            guard key.exists else { XCTFail("sem tecla \(label)"); return }
            places[c] = CGPoint(x: key.frame.midX, y: key.frame.midY)
        }
        guard let pathClass = NSClassFromString("XCPointerEventPath") as? NSObject.Type,
              let recordClass = NSClassFromString("XCSynthesizedEventRecord") as? NSObject.Type,
              let rawRecord = (recordClass as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue() as? NSObject,
              let record = rawRecord.perform(NSSelectorFromString("initWithName:"), with: "teclas")?.takeUnretainedValue() as? NSObject
        else { XCTFail("sem eventos"); return }
        let start = NSSelectorFromString("initForTouchAtPoint:offset:"), lift = NSSelectorFromString("liftUpAtOffset:")
        typealias Start = @convention(c) (NSObject, Selector, CGPoint, Double) -> Unmanaged<NSObject>
        typealias Lift = @convention(c) (NSObject, Selector, Double) -> Void
        for (i, c) in text.enumerated() {
            guard let raw = (pathClass as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue() as? NSObject else { return }
            let at = Double(i) / speed
            let path = unsafeBitCast(raw.method(for: start), to: Start.self)(raw, start, places[c]!, at).takeUnretainedValue()
            unsafeBitCast(path.method(for: lift), to: Lift.self)(path, lift, at + 0.05)
            _ = record.perform(NSSelectorFromString("addPointerEventPath:"), with: path)
        }
        let send = NSSelectorFromString("synthesizeWithError:")
        typealias Send = @convention(c) (NSObject, Selector, UnsafeMutableRawPointer?) -> Bool
        let began = Date()
        if !unsafeBitCast(record.method(for: send), to: Send.self)(record, send, nil) { XCTFail("teclas recusadas") }
        let left = Double(text.count) / speed - Date().timeIntervalSince(began)
        if left > 0 { Thread.sleep(forTimeInterval: left + 0.5) }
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
