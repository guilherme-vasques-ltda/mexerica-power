import XCTest
import UIKit

/// Berga on its own tab or on the wide Bots list (MEP-657), against the offline chats fixture with the server's Berga
/// routes: the row and its count, the proposals answered from the list, and the conversation.
final class BergaRowUITests: XCTestCase {
    private var live: URL!
    private var sent: URL!
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/berga-responses.json")
        live = fixture.deletingLastPathComponent().appending(path: "berga-live-\(UUID().uuidString).json")
        sent = fixture.deletingLastPathComponent().appending(path: "berga-sent-\(UUID().uuidString).jsonl")
        try FileManager.default.copyItem(at: fixture, to: live)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: live)
        try? FileManager.default.removeItem(at: sent)
    }

    private func launch(language: [String] = [], bots: Bool = false) {
        app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push"] + language
        if bots { app.launchArguments += ["-page", "chats", "-mexerica.home.bar.order", "berga,bots,tasks,inbox,areas"] }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func requests() -> [[String: Any]] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").compactMap {
            try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]
        }
    }

    func testMobileShortcutsLight() throws { try mobileShortcuts(style: "Light") }
    func testMobileShortcutsDark() throws { try mobileShortcuts(style: "Dark") }

    private func mobileShortcuts(style: String) throws {
        let previous = XCUIDevice.shared.appearance
        defer { XCUIDevice.shared.appearance = previous }
        let wantsDark = style == "Dark"
        let save = "Save"
        let close = "Close"
        let retry = "Try again"
        let loadMore = "Load more"
        let allClear = "All clear"
        let noteTitle = "Market"
        let suffix = " day"
        let contact = "Example contact"
        let location = "Confirm location"
        let task = "Check the schedule"
        var mismatchedScreens = [String]()
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        let tower = try XCTUnwrap(responses.keys.first { $0.hasSuffix("/berga/tower") })
        let team = String(tower.dropFirst(4).dropLast("berga/tower".count))
        let notes = team + "personal-notes/v1/"
        let people = team + "personal-people/v1/"
        func response(_ key: String, _ body: [String: Any], status: Int = 200) {
            responses[key] = ["status": status, "body": body]
        }
        func update() throws { try JSONSerialization.data(withJSONObject: responses).write(to: live, options: .atomic) }
        func tap(_ element: XCUIElement) {
            XCTAssertTrue(element.waitForExistence(timeout: 10))
            element.tap()
        }
        func button(_ title: String) -> XCUIElement {
            app.buttons.matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
        }
        func checkTarget(_ id: String, label: String) {
            let target = app.buttons[id]
            XCTAssertTrue(target.waitForExistence(timeout: 10))
            XCTAssertEqual(target.label, label)
            XCTAssertTrue(target.isHittable)
            XCTAssertGreaterThanOrEqual(target.frame.width, 44)
            XCTAssertGreaterThanOrEqual(target.frame.height, 44)
        }
        func open(_ icon: String) {
            tap(app.buttons["home.shortcuts.button"])
            if icon == "notes" {
                XCTAssertTrue(app.buttons["home.shortcut.tower"].waitForExistence(timeout: 10))
                checkTarget("home.footer.computer", label: "Computers")
                checkTarget("home.footer.vault", label: "Vault")
                shot("shortcuts")
            }
            tap(app.buttons["home.shortcut.\(icon)"])
        }
        func shot(_ name: String) {
            let screenshot = XCUIScreen.main.screenshot()
            let image = XCTAttachment(screenshot: screenshot)
            image.name = "\(style)-\(name)"
            image.lifetime = .keepAlways
            add(image)
            guard let bitmap = screenshot.image.cgImage else { return XCTFail("No image for \(name)") }
            var samples = [UInt8](repeating: 0, count: 16 * 16)
            let rendered = samples.withUnsafeMutableBytes { bytes -> Bool in
                guard let context = CGContext(data: bytes.baseAddress, width: 16, height: 16, bitsPerComponent: 8,
                                              bytesPerRow: 16, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0) else { return false }
                context.draw(bitmap, in: CGRect(x: 0, y: 0, width: 16, height: 16))
                return true
            }
            let darkPixels = samples.filter { $0 < 128 }.count
            let device = XCUIDevice.shared.appearance
            let matches = wantsDark ? device == .dark : device == .light
            if !rendered || !matches || (darkPixels > samples.count / 2) != wantsDark {
                mismatchedScreens.append("\(name) (device \(device.rawValue), dark \(darkPixels)/256)")
            }
        }
        let note: [String: Any] = ["id": "n1", "rev": 1, "title": noteTitle, "body": "Fruit and flowers", "category": "Shopping"]
        let person: [String: Any] = ["id": "p1", "rev": 1, "name": contact, "notes": location, "relation": "Market team"]
        response("GET \(notes)capability", ["personalNotes": true, "version": 1, "noteExtras": 1])
        response("GET \(notes)notes", ["notes": [note]])
        response("GET \(notes)notes/n1", note)
        response("POST \(notes)apply", [:], status: 503)
        response("GET \(people)capability", [:], status: 503)
        response("GET \(people)snapshot", ["people": [person], "revision": 1])
        response("POST \(people)apply", ["revision": 2])
        response(tower, ["items": [], "nextCursor": "second"])
        response("\(tower)?cursor=second", ["items": [["sessionId": "berga-chat", "status": "attention", "title": task]]])
        try update()
        launch(language: ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-AppleInterfaceStyle", style], bots: true)
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        XCUIDevice.shared.appearance = wantsDark ? .dark : .light
        XCTAssertTrue(app.buttons["home.shortcuts.button"].waitForExistence(timeout: 10))
        checkTarget("home.dock.inbox", label: "Inbox")
        shot("home")
        open("notes")
        XCTAssertTrue(button(noteTitle).waitForExistence(timeout: 10))
        shot("notes")
        tap(button(noteTitle))
        let title = app.textFields["Title"]
        tap(title)
        title.typeText(suffix)
        tap(app.buttons[save])
        let noteError = "Couldn't save this note. Try again."
        XCTAssertTrue(app.staticTexts[noteError].waitForExistence(timeout: 10))
        XCTAssertEqual(title.value as? String, noteTitle + suffix)
        shot("note-error")
        response("POST \(notes)apply", ["revision": 2])
        response("GET \(notes)notes", ["notes": [note.merging(["title": noteTitle + suffix, "rev": 2]) { _, new in new }]])
        try update()
        tap(app.buttons[save])
        XCTAssertTrue(button(noteTitle + suffix).waitForExistence(timeout: 10))
        shot("note-saved")
        let edits = requests().filter { $0["request"] as? String == "POST \(notes)apply" }.compactMap { $0["body"] as? NSDictionary }
        XCTAssertGreaterThanOrEqual(edits.count, 2)
        // Each save is a request of its own, with the same text.
        func text(_ edit: NSDictionary?) -> NSDictionary? {
            guard let copy = edit?.mutableCopy() as? NSMutableDictionary else { return nil }
            copy.removeObject(forKey: "opId")
            return copy
        }
        XCTAssertEqual(text(edits.first), text(edits.last))
        XCTAssertNotEqual(edits.first?["opId"] as? String, edits.last?["opId"] as? String)
        tap(app.buttons[close].firstMatch)
        open("people")
        let peopleError = "Couldn't load your contacts. Try again."
        XCTAssertTrue(app.staticTexts[peopleError].waitForExistence(timeout: 10))
        shot("people-error")
        response("GET \(people)capability", ["personalPeople": true, "version": 1, "personExtras": 1, "personLog": 1])
        try update()
        tap(app.buttons[retry])
        XCTAssertTrue(button(contact).waitForExistence(timeout: 10))
        shot("people")
        tap(button(contact))
        XCTAssertTrue(app.staticTexts[location].waitForExistence(timeout: 10))
        shot("person")
        tap(app.buttons["Edit"])
        let name = app.textFields["Name"]
        tap(name)
        name.typeText(" A")
        shot("person-edit")
        response("GET \(people)snapshot", ["people": [person.merging(["name": contact + " A", "rev": 2]) { _, new in new }], "revision": 2])
        try update()
        tap(app.buttons[save])
        XCTAssertTrue(app.navigationBars[contact + " A"].waitForExistence(timeout: 10))
        XCTAssertTrue(requests().contains { $0["request"] as? String == "POST \(people)apply" })
        tap(app.navigationBars[contact + " A"].buttons.firstMatch)
        tap(app.buttons[close].firstMatch)
        response(tower, [:], status: 503)
        try update()
        open("tower")
        let towerError = "Couldn't load Control Tower."
        XCTAssertTrue(app.staticTexts[towerError].firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == %@", towerError)).count, 1)
        let retries = app.buttons.matching(NSPredicate(format: "label == %@", retry))
        XCTAssertEqual(retries.count, 1)
        XCTAssertFalse(app.staticTexts[allClear].exists)
        shot("tower-error")
        response(tower, ["items": [], "nextCursor": "second"])
        try update()
        tap(app.buttons[retry])
        XCTAssertTrue(app.buttons[loadMore].waitForExistence(timeout: 10))
        XCTAssertFalse(app.staticTexts[towerError].exists)
        XCTAssertFalse(app.staticTexts[allClear].exists)
        shot("tower-more")
        tap(app.buttons[loadMore])
        XCTAssertTrue(button(task).waitForExistence(timeout: 10))
        shot("tower")
        response(tower, [:], status: 503)
        try update()
        tap(app.buttons["Refresh"])
        let refreshError = "Couldn't refresh Control Tower. Showing the last loaded items."
        XCTAssertTrue(app.staticTexts[refreshError].waitForExistence(timeout: 10))
        XCTAssertEqual(retries.count, 1)
        XCTAssertFalse(app.staticTexts[towerError].exists)
        XCTAssertFalse(app.staticTexts[allClear].exists)
        shot("tower-refresh-error")
        tap(button(task))
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'separar os horários'")).firstMatch.waitForExistence(timeout: 10))
        shot("tower-task")
        XCTAssertEqual(mismatchedScreens, [], "Screens did not render in \(style) appearance")
    }

    func testTheRowCountsWhatWaitsAndAProposalIsAnsweredFromTheList() throws {
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10), "Berga did not open")
        XCTAssertEqual(row.label, "Chat with Berga")
        let counted = NSPredicate(format: "value == '3 requests waiting for your decision'")
        XCTAssertEqual(XCTWaiter().wait(for: [expectation(for: counted, evaluatedWith: row)], timeout: 10), .completed, "The count is not Desktop's")

        app.buttons["berga.count"].tap()
        XCTAssertTrue(app.staticTexts["Pass to Agenda"].waitForExistence(timeout: 5), "The handoff is not listed")
        XCTAssertTrue(app.staticTexts["Jurídico"].exists, "The new specialist is not listed")
        XCTAssertTrue(app.buttons["berga.approve.p-handoff"].isHittable)
        XCTAssertTrue(app.buttons["berga.approve.p-bot"].isHittable, "Decisions should appear before the work summary")
        app.buttons["berga.approve.p-handoff"].tap()

        let deadline = Date().addingTimeInterval(5)
        while Date() < deadline, !requests().contains(where: { $0["request"] as? String == "POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/proposals/p-handoff/answer" }) {
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        }
        let answer = requests().first { $0["request"] as? String == "POST /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/proposals/p-handoff/answer" }
        XCTAssertEqual((answer?["body"] as? [String: Any])?["accept"] as? Bool, true, "The approval did not reach the server")

        // A new specialist asks first, as on Desktop.
        let create = app.buttons["berga.approve.p-bot"]
        XCTAssertTrue(create.wait(for: \.isEnabled, toEqual: true, timeout: 5), "The other proposal stays locked after an answer")
        // The list reads again after an answer; the tap waits for its rows to rest.
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        create.tap()
        XCTAssertTrue(app.alerts["Create Jurídico?"].waitForExistence(timeout: 5), "Creating a Bot did not ask first")
        app.alerts.buttons["Cancel"].tap()
    }

    func testFilteringAndReturningToTheFullListKeepsBergaOneTapAway() {
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        let home = app.buttons["home.dock.berga"]
        if home.exists {
            XCTAssertTrue(home.isSelected)
            app.buttons["home.dock.bots"].tap()
        }
        XCTAssertFalse(app.buttons["berga.toggle"].exists)
        app.buttons["bots.filter.unread"].tap()
        XCTAssertTrue(row.waitForNonExistence(timeout: 5))
        app.buttons["bots.filter.all"].tap()
        if home.exists {
            XCTAssertFalse(row.exists)
            home.tap()
        }
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        XCTAssertFalse(requests().contains { ($0["request"] as? String)?.hasSuffix("/berga/chat") == true })
    }

    func testPrivateConversationOpensFromCreateWhenAvailable() throws {
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        responses["GET /mexerica-private/capabilities"] = ["status": 200, "body": ["privateRooms": true]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        launch()
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 10))
        if app.buttons["home.dock.berga"].exists { app.buttons["home.dock.bots"].tap() }
        let entry = app.buttons["home.new-private-chat"]
        XCTAssertFalse(entry.exists)
        app.buttons["Create"].tap()
        XCTAssertTrue(entry.waitForExistence(timeout: 5))
        entry.tap()
        XCTAssertTrue(app.navigationBars["New private conversation"].waitForExistence(timeout: 5))
    }

    func testActivityFollowsTheChatAndOpensTheAssignedJob() throws {
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        let tower = try XCTUnwrap(responses.keys.first { $0.hasSuffix("/berga/tower") })
        let steps: [[String: Any]] = [
            ["status": "done", "title": "Check the contract"],
            ["status": "running", "title": "Find two times", "botId": "calendar", "sessionId": "step-job"],
            ["status": "pending", "title": "Write the invitation"]
        ]
        let request: [String: Any] = ["id": "r1", "title": "Meeting", "status": "running", "steps": steps]
        let report: [String: Any] = ["chat": ["sessionId": "berga-chat", "responding": true], "items": [],
                                     "bots": [["botId": "calendar", "name": "Agenda"]], "requests": [request]]
        responses[tower] = ["status": 200, "body": report]
        let chat = try XCTUnwrap(responses["GET /agent/conversations/berga-chat"] as? [String: Any])
        var job = try XCTUnwrap(chat["body"] as? [String: Any])
        job["sessionId"] = "step-job"
        job["title"] = "Find two times"
        job["berga"] = false
        job["messages"] = [["id": "a1", "role": "assistant", "parts": [["type": "text", "text": "Checking calendars"]]]]
        job["messageCount"] = 1
        responses["GET /agent/conversations/step-job"] = ["status": 200, "body": job]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        let state = NSPredicate(format: "value CONTAINS 'Answering'")
        XCTAssertEqual(XCTWaiter().wait(for: [expectation(for: state, evaluatedWith: row)], timeout: 5), .completed)
        XCTAssertGreaterThanOrEqual(row.frame.height, 44)
        let onHome = app.buttons["home.dock.berga"].exists
        let orders = app.buttons[onHome ? "berga.home.activity" : "berga.orders"]
        XCTAssertTrue(orders.waitForExistence(timeout: 5))
        if onHome {
            XCTAssertTrue(app.buttons["home.dock.berga"].isSelected)
            XCTAssertTrue(app.buttons["berga.home.chat"].isHittable)
            XCTAssertEqual(orders.label, "1 active")
        } else {
            XCTAssertTrue(orders.label.contains("Find two times"), orders.label)
            XCTAssertTrue(orders.label.contains("Agenda"), orders.label)
            XCTAssertEqual(row.frame.midY, orders.frame.midY, accuracy: 3)
            XCTAssertEqual(orders.value as? String, "2 of 3")
        }
        XCTAssertGreaterThanOrEqual(orders.frame.height, 44)
        XCTAssertFalse(app.buttons["berga.count"].exists, "Delegation is not an approval")
        XCTAssertFalse(requests().contains { ($0["request"] as? String)?.hasSuffix("/berga/chat") == true })
        row.tap()
        let menu = app.buttons["bot.options"]
        XCTAssertTrue(menu.waitForExistence(timeout: 10))
        menu.tap()
        let delegated = app.buttons["bot.option.requests"]
        XCTAssertTrue(delegated.waitForExistence(timeout: 5))
        app.buttons["bot.options.close"].tap()
        XCTAssertTrue(delegated.waitForNonExistence(timeout: 5))
        app.buttons["berga.options.entry"].tap()
        XCTAssertTrue(delegated.waitForExistence(timeout: 5))
        app.buttons["bot.options.close"].tap()
        XCTAssertTrue(delegated.waitForNonExistence(timeout: 5))

        let activity = app.buttons["berga.activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 10))
        XCTAssertTrue(activity.label.contains("Find two times"))
        XCTAssertTrue(activity.label.contains("Agenda"))
        activity.tap()
        let card = app.buttons["berga.request.r1"]
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        XCTAssertTrue(card.isHittable)
        card.tap()
        let jobButton = app.buttons["berga.step.r1.1"]
        XCTAssertTrue(jobButton.waitForExistence(timeout: 5))
        XCTAssertTrue(jobButton.isHittable)
        XCTAssertTrue(jobButton.label.contains("Find two times"))
        XCTAssertTrue(jobButton.label.contains("Agenda"))
        XCTAssertFalse(app.buttons["berga.step.r1.2"].exists, "A queued step without a task cannot open one")
        jobButton.tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Checking calendars'")).firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["berga.activity"].exists, "A specialist's task must not show Berga's status")
    }

    func testHomeOpensWritingWithoutSendingAndKeepsTheDraft() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The home tab is on iPhone")
        launch()
        let home = app.buttons["home.dock.berga"]
        XCTAssertTrue(home.waitForExistence(timeout: 15))
        XCTAssertTrue(home.wait(for: \.isSelected, toEqual: true, timeout: 5))
        XCTAssertFalse(app.buttons["home.dock.tasks"].exists)
        XCTAssertFalse(app.buttons["home.dock.inbox"].exists)
        let write = app.buttons["berga.home.chat"]
        XCTAssertTrue(write.waitForExistence(timeout: 5))
        XCTAssertFalse(requests().contains { ($0["request"] as? String)?.hasSuffix("/berga/chat") == true })
        write.tap()
        let field = app.textViews["Ask Mexerica anything…"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 15))
        let draft = "Check the meeting schedule"
        field.tap()
        field.typeText(draft)
        XCTAssertEqual(field.value as? String, draft)
        app.navigationBars.buttons["BackButton"].tap()
        let avatar = app.buttons["berga.row"]
        XCTAssertTrue(avatar.waitForExistence(timeout: 10))
        avatar.tap()
        let reopened = app.textViews["Ask Mexerica anything…"].firstMatch
        XCTAssertTrue(reopened.waitForExistence(timeout: 10))
        XCTAssertEqual(reopened.value as? String, draft)
    }

    func testTheRowOpensThePersonsConversation() throws {
        launch()
        let row = app.buttons["berga.row"]
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'separar os horários'")).firstMatch.waitForExistence(timeout: 10),
                      "Berga's conversation did not open")
    }

    func testPausedWorkWithNoDecisionsRequiresConfirmation() throws {
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        let base = try XCTUnwrap(responses.keys.first { $0.hasSuffix("/berga/capabilities") }).dropLast("capabilities".count)
        let pause: [String: Any] = ["id": "r1", "state": "paused", "revision": 1, "pendingCount": 1,
                                    "runningCount": 0, "waitingCount": 0, "uncertainCount": 0, "startingCount": 0]
        let request: [String: Any] = ["id": "r1", "status": "running", "title": "Report", "pause": pause,
                                      "canStop": true, "steps": [["status": "done"], ["status": "pending"]]]
        responses["\(base)capabilities"] = ["status": 200, "body": ["berga": 1, "requestPause": 1]]
        responses["\(base)tower"] = ["status": 200, "body": ["items": [], "requestPause": 1, "requests": [request]]]
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        launch()
        XCTAssertTrue(app.buttons["berga.orders"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["berga.count"].exists)
        app.buttons["berga.orders"].tap()
        let card = app.buttons["berga.request.r1"]
        XCTAssertTrue(card.waitForExistence(timeout: 5))
        XCTAssertTrue(card.isHittable)
        card.tap()
        app.buttons["Resume request"].tap()
        XCTAssertTrue(app.alerts["Report"].waitForExistence(timeout: 5))
        app.alerts.buttons["Back"].tap()
        XCTAssertFalse(requests().contains { ($0["request"] as? String)?.contains("/requests/r1/") == true })
    }

    func testAServerWithoutBergaShowsNoRow() throws {
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: live)) as? [String: Any])
        responses.removeValue(forKey: "GET /teams/64b5f1c2e4b0a1d2c3e4f5a6/berga/capabilities")
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
        launch()
        XCTAssertTrue(app.staticTexts["release-planning"].firstMatch.waitForExistence(timeout: 10), "The Bots list did not load")
        XCTAssertFalse(app.buttons["berga.row"].exists, "Berga shows on a server that does not offer it")
    }

    /// Screens for review in Portuguese, written to `BERGA_SHOTS` (`TEST_RUNNER_BERGA_SHOTS` to xcodebuild); skipped otherwise.
    func testScreensInPortuguese() throws {
        let path = ProcessInfo.processInfo.environment["BERGA_SHOTS"]
        try XCTSkipUnless(path != nil, "Screens are taken only when BERGA_SHOTS names a folder")
        let folder = URL(filePath: path!)
        func shot(_ name: String) throws {
            RunLoop.current.run(until: Date().addingTimeInterval(1))
            try XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        }
        launch(language: ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR"])
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 10))
        try shot("ios-1-lista")
        app.buttons["berga.count"].tap()
        XCTAssertTrue(app.buttons["berga.approve.p-bot"].waitForExistence(timeout: 5))
        try shot("ios-2-pedidos")
        app.buttons["berga.approve.p-bot"].tap()
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 5))
        try shot("ios-3-confirmar")
        app.alerts.buttons.element(boundBy: 0).tap()
        app.swipeDown(velocity: .fast)
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 5))
        app.buttons["berga.row"].tap()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'separar os horários'")).firstMatch.waitForExistence(timeout: 10))
        try shot("ios-4-conversa")
    }
}
