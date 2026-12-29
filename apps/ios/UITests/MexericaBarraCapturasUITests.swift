import XCTest

/// The iPhone's bottom bar and the Areas tab, in Brazilian Portuguese, on the offline fixture
/// `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives the screenshots.
final class MexericaBarraCapturasUITests: XCTestCase {
    private var app: XCUIApplication!
    private var folder: URL!
    private var style = "claro"

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "The bar is the iPhone's")
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations", "-preview-saved-account", "-page", "chats", "-preview-live-call", "-preview-live-words",
                               // No order or pins left by another run.
                               "-mexerica.projects.order", ""]
        let live = URL.temporaryDirectory.appending(path: "barra-\(UUID()).json")
        try team(from: fixture).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path]
        let baseBar = name.contains("testTheBotsPageGroupsPinsAndKeepsBergaSeparate")
            || name.contains("testSwitchBotsProjectsAndTasks") || name.contains("testBergaTowerPanel")
        app.launchArguments += ["-mexerica.home.bar.order", baseBar ? "berga,bots,areas" : "berga,bots,tasks,inbox,areas"]
        app.launch()
    }

    func testEveryItemOpensItsPage() {
        let items = [("bots", "Conversas"), ("inbox", "Caixa de entrada"), ("tasks", "Trabalhos"), ("areas", "Áreas")]
        XCTAssertTrue(item("bots").waitForExistence(timeout: 25), "The bar is not on screen")
        for (id, label) in items {
            let button = item(id)
            XCTAssertEqual(button.label, label)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            if id != "bots" { button.tap() }
            XCTAssertTrue(button.wait(for: \.isSelected, toEqual: true, timeout: 5), "\(id) is not selected after a tap")
            if id != "bots" {
                XCTAssertTrue(app.navigationBars[label].waitForExistence(timeout: 5), "The title is not \(label)")
            }
            shot("\(id)-\(style)")
        }
        app.buttons["home.search"].tap()
        XCTAssertTrue(app.textFields["search.field"].waitForExistence(timeout: 5))
        let close = app.buttons["search.close"]
        XCTAssertTrue(close.exists)
        shot("search-\(style)")
        close.tap()
        XCTAssertTrue(item("areas").wait(for: \.isSelected, toEqual: true, timeout: 5))
        let settings = app.buttons["home.settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings is not in Areas")
        XCTAssertLessThanOrEqual(settings.frame.maxY, item("areas").frame.minY, "The bar covers Settings")
        XCTAssertFalse(app.buttons["home.dock.settings"].exists)
        settings.tap()
        XCTAssertTrue(app.buttons["home.dock.settings"].waitForExistence(timeout: 5))
        XCTAssertTrue(item("you").isSelected)
        XCTAssertEqual(item("you").label, "Você")
        shot("areas-ajustes-\(style)")
        app.buttons["areas.settings.app"].tap()
        XCTAssertTrue(app.buttons["Fechar conta"].waitForExistence(timeout: 15), "Settings did not open")
        shot("ajustes-\(style)")
    }

    func testTheBotsPageGroupsPinsAndKeepsBergaSeparate() {
        let berga = item("berga")
        XCTAssertTrue(berga.waitForExistence(timeout: 25))
        XCTAssertFalse(app.buttons["berga.row"].exists, "Berga is duplicated in the Bots list")
        berga.tap()
        XCTAssertTrue(app.buttons["berga.row"].waitForExistence(timeout: 10))
        XCTAssertFalse(item("tasks").exists)
        XCTAssertFalse(item("inbox").exists)
        let activity = app.buttons["berga.home.activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 10))
        XCTAssertGreaterThanOrEqual(activity.frame.height, 44)
        // Resolve the handle again after each transition: expanding moves it above the details.
        func pullActivity(by distance: CGFloat) {
            XCTAssertTrue(activity.wait(for: \.isHittable, toEqual: true, timeout: 5))
            let start = activity.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.08, thenDragTo: start.withOffset(CGVector(dx: 0, dy: distance)))
        }
        XCTAssertFalse(app.buttons["berga.home.inbox"].exists)
        shot("berga-inicio-\(style)")
        activity.tap()
        let inbox = app.buttons["berga.home.inbox"]
        XCTAssertTrue(inbox.waitForExistence(timeout: 5))
        shot("berga-atividade-\(style)")
        pullActivity(by: 64)
        XCTAssertTrue(inbox.waitForNonExistence(timeout: 5))
        pullActivity(by: -64)
        XCTAssertTrue(inbox.waitForExistence(timeout: 5))
        activity.tap()
        XCTAssertTrue(inbox.waitForNonExistence(timeout: 5))
        item("areas").tap()
        XCTAssertTrue(app.buttons["areas.tasks"].waitForExistence(timeout: 8))
        let connectors = app.buttons["areas.connectors"]
        XCTAssertTrue(connectors.waitForExistence(timeout: 8))
        XCTAssertTrue(connectors.isHittable)
        let settings = app.buttons["home.settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5))
        XCTAssertLessThan(connectors.frame.minY - settings.frame.maxY, 54, "Unexpected extra navigation bar")
        XCTAssertLessThanOrEqual(connectors.frame.maxY, app.buttons["areas.tasks"].frame.minY)
        shot("areas-inicio-\(style)")
        item("bots").tap()
        XCTAssertTrue(app.buttons["bots.grouping"].waitForExistence(timeout: 10))
        shot("bots-lista-\(style)")
        group("bots.grouping", by: "Por status")
        for state in ["Trabalhando agora", "Prontos para ver", "Sem novidade"] {
            XCTAssertTrue(app.staticTexts[state].waitForExistence(timeout: 5), "No group for \(state)")
        }
        XCTAssertTrue(app.staticTexts["CFO"].exists || app.staticTexts["Compras e fornecedores"].exists, "No Bot shows its function")
        shot("bots-status-\(style)")
        group("bots.grouping", by: "Por seção")
        XCTAssertTrue(app.staticTexts["Loja"].firstMatch.waitForExistence(timeout: 5), "The sections did not come back")
    }

    func testBergaTowerPanel() {
        continueAfterFailure = false
        let tab = item("berga")
        XCTAssertTrue(tab.waitForExistence(timeout: 25))
        tab.tap()
        let avatar = app.buttons["berga.row"]
        XCTAssertTrue(avatar.waitForExistence(timeout: 10))
        let expand = app.buttons["tower.expand"]
        let close = app.buttons["tower.close"]
        app.swipeLeft()
        XCTAssertTrue(expand.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(close.frame.minX, app.frame.width * 0.15)
        app.swipeRight()
        XCTAssertTrue(expand.waitForNonExistence(timeout: 5))
        avatar.tap()
        let chat = app.collectionViews["chat.transcript"]
        let title = app.buttons["berga.options.entry"]
        func pullTower() {
            // The collection exists even while the detail column is still sliding on screen.
            XCTAssertTrue(title.wait(for: \.isHittable, toEqual: true, timeout: 15))
            XCTAssertTrue(chat.cells.firstMatch.waitForExistence(timeout: 10))
            let start = chat.coordinate(withNormalizedOffset: CGVector(dx: 0.86, dy: 0.47))
            let finish = chat.coordinate(withNormalizedOffset: CGVector(dx: 0.32, dy: 0.47))
            start.press(forDuration: 0.05, thenDragTo: finish, withVelocity: .fast, thenHoldForDuration: 0)
            XCTAssertTrue(expand.waitForExistence(timeout: 8))
        }
        pullTower()
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Estoque'")).firstMatch.waitForExistence(timeout: 10))
        shot("torre-parcial-\(style)")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.08, dy: 0.5)).tap()
        XCTAssertTrue(expand.waitForNonExistence(timeout: 5))
        pullTower()
        expand.tap()
        XCTAssertTrue(app.buttons["tower.refresh"].waitForExistence(timeout: 8))
        XCTAssertLessThan(close.frame.minX, app.frame.width * 0.15)
        XCTAssertFalse(expand.exists)
        shot("torre-completa-\(style)")
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
        XCTAssertTrue(title.wait(for: \.isHittable, toEqual: true, timeout: 8))
        // The full-height composer host can obscure the collection's accessibility hit point.
        // Confirm the user can actually interact with the transcript again.
        chat.swipeRight()
        XCTAssertTrue(app.buttons["bot.switch.berga"].wait(for: \.isHittable, toEqual: true, timeout: 8))
    }

    func testEnsaioTorreRepetida() {
        continueAfterFailure = false
        let tab = item("berga")
        XCTAssertTrue(tab.waitForExistence(timeout: 25))
        tab.tap()
        let avatar = app.buttons["berga.row"]
        XCTAssertTrue(avatar.waitForExistence(timeout: 10))
        let expand = app.buttons["tower.expand"]
        let close = app.buttons["tower.close"]
        app.swipeLeft()
        XCTAssertTrue(expand.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(close.frame.minX, app.frame.width * 0.15)
        app.swipeRight()
        XCTAssertTrue(expand.waitForNonExistence(timeout: 5))
        avatar.tap()
        let chat = app.collectionViews["chat.transcript"]
        let title = app.buttons["berga.options.entry"]
        func pullTower() {
            // The collection exists even while the detail column is still sliding on screen.
            XCTAssertTrue(title.wait(for: \.isHittable, toEqual: true, timeout: 15))
            XCTAssertTrue(chat.cells.firstMatch.waitForExistence(timeout: 10))
            let start = chat.coordinate(withNormalizedOffset: CGVector(dx: 0.86, dy: 0.47))
            let finish = chat.coordinate(withNormalizedOffset: CGVector(dx: 0.32, dy: 0.47))
            start.press(forDuration: 0.05, thenDragTo: finish, withVelocity: .fast, thenHoldForDuration: 0)
            XCTAssertTrue(expand.waitForExistence(timeout: 8))
        }
        let entry = app.buttons["bot.switch.berga"]
        func openSwitcher(_ tag: String) {
            var tries = 0
            repeat {
                tries += 1
                chat.swipeRight()
            } while !entry.wait(for: \.isHittable, toEqual: true, timeout: 5) && tries < 4
            let opened = entry.exists && entry.isHittable
            XCTContext.runActivity(named: "ENSAIO \(tag) tentativas=\(tries) abriu=\(opened)") { _ in }
            guard opened else { return }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5)).tap()
            XCTAssertTrue(entry.waitForNonExistence(timeout: 5))
        }
        XCTAssertTrue(title.wait(for: \.isHittable, toEqual: true, timeout: 15))
        XCTAssertTrue(chat.cells.firstMatch.waitForExistence(timeout: 10))
        for n in 1...8 { openSwitcher("sem-torre-\(n)") }
        for n in 1...8 {
            pullTower()
            expand.tap()
            XCTAssertTrue(app.buttons["tower.refresh"].waitForExistence(timeout: 8))
            close.tap()
            XCTAssertTrue(close.waitForNonExistence(timeout: 5))
            XCTAssertTrue(title.wait(for: \.isHittable, toEqual: true, timeout: 8))
            openSwitcher("com-torre-\(n)")
        }
    }

    func testSwitchBotsProjectsAndTasks() {
        continueAfterFailure = false
        func tap(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 10), "Missing button \(id)")
            XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 5), "Cannot tap \(id)")
            button.tap()
        }

        XCTAssertTrue(item("berga").waitForExistence(timeout: 25))
        item("berga").tap()
        tap("berga.row")
        let transcript = app.collectionViews["chat.transcript"]
        XCTAssertTrue(transcript.waitForExistence(timeout: 15))
        XCTAssertFalse(item("areas").exists && item("areas").isHittable)
        transcript.swipeRight()
        XCTAssertTrue(item("areas").waitForExistence(timeout: 8))
        XCTAssertTrue(item("areas").isHittable)
        let berga = app.buttons["bot.switch.berga"]
        XCTAssertTrue(berga.waitForExistence(timeout: 10))
        XCTAssertTrue(berga.isSelected)
        XCTAssertTrue(app.buttons["bot.switch.profile"].isHittable)
        let connectors = app.buttons["bot.switch.connectors"]
        XCTAssertTrue(connectors.waitForExistence(timeout: 5))
        XCTAssertTrue(connectors.isHittable)
        XCTAssertEqual(connectors.label, "Conectores")
        shot("trocar-bot-\(style)")

        tap("bot.switch.scope.projects")
        XCTAssertTrue(app.buttons["bot.switch.project.loja"].waitForExistence(timeout: 10))
        shot("trocar-projeto-\(style)")
        tap("bot.switch.scope.tasks")
        XCTAssertTrue(app.buttons["bot.switch.job.t3"].waitForExistence(timeout: 10))
        shot("trocar-trabalho-\(style)")

        tap("bot.switch.scope.bots")
        tap("bot.switch.filter.groups")
        XCTAssertTrue(berga.waitForNonExistence(timeout: 5))
        tap("bot.switch.filter.bots")
        XCTAssertTrue(berga.waitForExistence(timeout: 5))
        let field = app.textFields["bot.switch.search"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText("Finan")
        XCTAssertTrue(berga.waitForNonExistence(timeout: 5))
        tap("bot.switch.chat.chat-financeiro")
        let details = app.buttons["bot-details-entry"]
        XCTAssertTrue(details.waitForExistence(timeout: 15))
        XCTAssertTrue(details.label.contains("Financeiro"), details.label)
        tap("bot.switch")
        tap("bot.switch.berga")
        XCTAssertTrue(app.buttons["berga.options.entry"].waitForExistence(timeout: 15))
        XCTAssertFalse(details.exists)
    }

    func testTasksGroupByProjectAndAProjectIsPinned() {
        XCTAssertTrue(item("tasks").waitForExistence(timeout: 25))
        item("tasks").tap()
        let grouping = app.buttons["work.grouping"]
        XCTAssertTrue(grouping.waitForExistence(timeout: 10), "Tasks cannot be grouped")
        XCTAssertTrue(app.staticTexts["Trabalhando agora"].exists)
        shot("trabalhos-status-\(style)")
        grouping.tap()
        app.buttons["Por projeto"].tap()
        let store = app.buttons["work.project:loja"], blog = app.buttons["work.project:blog"]
        XCTAssertTrue(store.waitForExistence(timeout: 5), "The projects are not listed")
        XCTAssertLessThan(blog.frame.minY, store.frame.minY)
        app.buttons["work.options.loja"].tap()
        app.buttons["Fixar"].tap()
        XCTAssertTrue(NSPredicate { _, _ in store.frame.minY < blog.frame.minY }.evaluate(with: nil) || {
            RunLoop.current.run(until: Date().addingTimeInterval(1)); return store.frame.minY < blog.frame.minY
        }(), "A pinned project does not come first")
        shot("trabalhos-projeto-\(style)")
        let arrange = app.buttons["work.arrange"]
        for _ in 0..<5 where !arrange.exists || arrange.frame.maxY > item("tasks").frame.minY { app.swipeUp(velocity: .slow) }
        arrange.tap()
        XCTAssertTrue(app.buttons["projects.pin.loja"].firstMatch.waitForExistence(timeout: 5), "The projects cannot be arranged")
        shot("projetos-ordem-\(style)")
        app.buttons["projects.pin.loja"].firstMatch.tap()
        app.buttons["Fechar"].firstMatch.tap()
        for _ in 0..<5 where !grouping.isHittable { app.swipeDown(velocity: .slow) }
        grouping.tap()
        app.buttons["Por status"].tap()
    }

    func testInboxAndSearchFindWhatThePersonNeeds() {
        XCTAssertTrue(item("inbox").waitForExistence(timeout: 25))
        item("inbox").tap()
        XCTAssertTrue(app.staticTexts["Do Berga"].waitForExistence(timeout: 10), "Berga's proposals are not in the inbox")
        shot("caixa-\(style)")
        app.buttons["home.search"].tap()
        let field = app.textFields["search.field"].exists ? app.textFields["search.field"] : app.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "Search has no field")
        field.tap()
        field.typeText("loja")
        XCTAssertTrue(app.staticTexts["Loja virtual"].firstMatch.waitForExistence(timeout: 10), "Search does not find the project")
        shot("buscar-\(style)")
    }

    func testTopicsAndQuickBerga() {
        continueAfterFailure = false
        func tap(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 15), "Cannot tap \(id)")
            button.tap()
        }

        let agent = app.staticTexts["Financeiro"].firstMatch
        XCTAssertTrue(item("bots").waitForExistence(timeout: 25))
        for _ in 0..<4 where !agent.waitForExistence(timeout: 2) || agent.frame.maxY > item("bots").frame.minY {
            app.swipeUp(velocity: .slow)
        }
        agent.tap()
        tap("agent.topics")
        let field = app.textFields["agent.topics.search"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["agent.topic.assunto-pedidos"].waitForExistence(timeout: 5))
        shot("assuntos-\(style)")
        field.tap()
        field.typeText("notas")
        XCTAssertTrue(app.buttons["agent.topic.assunto-pedidos"].waitForNonExistence(timeout: 5))
        tap("agent.topic.assunto-notas")
        let details = app.buttons["bot-details-entry"]
        XCTAssertTrue(details.waitForNonExistence(timeout: 6))
        tap("agent.topics")
        XCTAssertTrue(app.buttons["agent.topic.assunto-notas"].wait(for: \.isSelected, toEqual: true, timeout: 6))
        tap("agent.topic.main")
        XCTAssertTrue(details.waitForExistence(timeout: 10))
        tap("bot.switch")
        tap("bot.switch.quickBerga")
        XCTAssertTrue(app.buttons["berga.options.entry"].waitForExistence(timeout: 15))
        shot("berga-rapido-\(style)")
        tap("berga.quick.close")
        XCTAssertTrue(details.wait(for: \.isHittable, toEqual: true, timeout: 8))
        XCTAssertTrue(details.label.contains("Financeiro"), details.label)
    }

    /// The call stays in the chat: its strip shows while the composer still takes text.
    func testALiveCallStaysInTheChat() {
        let bot = app.staticTexts["Financeiro"].firstMatch
        XCTAssertTrue(item("bots").waitForExistence(timeout: 25))
        for _ in 0..<4 where !bot.waitForExistence(timeout: 2) || bot.frame.maxY > item("bots").frame.minY { app.swipeUp(velocity: .slow) }
        bot.tap()
        let call = app.buttons["Ligar para o Agente"]
        XCTAssertTrue(call.waitForExistence(timeout: 15), "No live voice button")
        shot("conversa-\(style)")
        call.tap()
        let end = app.buttons["call.end"]
        XCTAssertTrue(end.waitForExistence(timeout: 10), "The call does not show in the chat")
        let composer = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields.firstMatch
        XCTAssertTrue(composer.isHittable, "The call covers the composer")
        shot("voz-\(style)")
        let expand = app.buttons["call.expand"]
        XCTAssertTrue(expand.wait(for: \.isHittable, toEqual: true, timeout: 5))
        expand.tap()
        let collapse = app.buttons["call.collapse"]
        XCTAssertTrue(collapse.waitForExistence(timeout: 8))
        let expected = [
            ("call.transcript.user.0", "Você", "Como estão os pedidos?"),
            ("call.transcript.assistant.1", "Financeiro", "Falta conferir um pedido da loja.")
        ]
        let elements = app.descendants(matching: .any)
        func transcriptReport() -> String {
            // Report only the offline fixture and known states, never arbitrary chat labels.
            let ids = expected.map { $0.0 } + ["call.transcript.waiting", "call.transcript.unavailable"]
            let present = ids.filter { elements.matching(identifier: $0).firstMatch.exists }
            let phrases = expected.map { $0.2 }.filter { phrase in
                elements.matching(NSPredicate(format: "label CONTAINS %@", phrase)).firstMatch.exists
            }
            return "Live IDs \(present), fixture phrases \(phrases)"
        }
        for (id, speaker, phrase) in expected {
            let line = elements.matching(identifier: id).firstMatch
            guard line.waitForExistence(timeout: 5) else {
                XCTFail("Missing \(id). \(transcriptReport())")
                continue
            }
            XCTAssertTrue(line.label == "\(speaker), \(phrase)", "Wrong speaker or words in \(id). \(transcriptReport())")
            XCTAssertTrue(line.frame.intersects(app.frame), "Offscreen Live line: \(id)")
        }
        shot("voz-conversa-\(style)")
        let mute = app.buttons["call.mute"].firstMatch
        let label = mute.label
        mute.tap()
        XCTAssertNotEqual(mute.label, label)
        collapse.tap()
        XCTAssertTrue(expand.wait(for: \.isHittable, toEqual: true, timeout: 5))
        XCTAssertTrue(composer.isHittable)
        end.tap()
        XCTAssertTrue(end.waitForNonExistence(timeout: 5), "Ending the call leaves its strip")
        XCTAssertTrue(call.waitForExistence(timeout: 5), "The live voice button did not come back")
    }

    func testSettingsFindAPageAndOpenIt() {
        app.openSettings()
        shot("ajustes-\(style)")
        app.buttons["settings.appearance"].tap()
        XCTAssertTrue(app.navigationBars["Aparência e idioma"].waitForExistence(timeout: 5))
        shot("aparencia-\(style)")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let search = app.textFields["settings.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        search.typeText("icone")
        XCTAssertTrue(app.buttons["settings.appearance"].waitForExistence(timeout: 5), "A setting is not found by its name")
        XCTAssertFalse(app.buttons["settings.connectors"].exists, "The search leaves unrelated pages")
        app.buttons["Limpar pesquisa"].firstMatch.tap()
        let connectors = app.buttons["settings.connectors"]
        XCTAssertTrue(connectors.waitForExistence(timeout: 5))
        for _ in 0..<4 where !connectors.isHittable { app.swipeUp(velocity: .slow) }
        connectors.tap()
        XCTAssertTrue(app.navigationBars["Conectores"].waitForExistence(timeout: 10))
        shot("conectores-\(style)")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let vault = app.buttons["profile-vault"]
        XCTAssertTrue(vault.waitForExistence(timeout: 5))
        for _ in 0..<4 where !vault.isHittable { app.swipeUp(velocity: .slow) }
        vault.tap()
        XCTAssertTrue(app.staticTexts["GITHUB_TOKEN"].waitForExistence(timeout: 10), "The Vault does not list its items")
        shot("cofre-\(style)")
    }

    /// Picks a grouping from the menu and waits for the header to say it, so a menu still moving is not missed.
    private func group(_ menu: String, by choice: String) {
        let header = app.buttons[menu]
        header.tap()
        let option = app.buttons[choice]
        XCTAssertTrue(option.wait(for: \.isHittable, toEqual: true, timeout: 5), "\(choice) is not in the menu")
        option.tap()
        let chosen = expectation(for: NSPredicate(format: "value == %@", choice), evaluatedWith: header)
        XCTAssertEqual(XCTWaiter.wait(for: [chosen], timeout: 5), .completed, "The list is not grouped \(choice): \(String(describing: header.value))")
    }

    /// The fixture with a function on each Bot's face, two pins, one Bot at work and one with news.
    private func team(from fixture: URL) throws -> Data {
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let roles = ["bling": "feirinha", "titatinos": "amazoja", "estoque": "feirante", "redatora": "lancafruta",
                     "financeiro": "tesourango", "suporte": "gentileza"]
        func edit(_ key: String, _ change: (inout [String: Any]) -> Void) throws {
            var response = try XCTUnwrap(all[key] as? [String: Any])
            var body = try XCTUnwrap(response["body"] as? [String: Any])
            var rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
            for i in rows.indices { change(&rows[i]) }
            body["conversations"] = rows
            response["body"] = body
            all[key] = response
        }
        // Two projects: one with work running, waiting and done, some of it started by a Bot.
        let jobs: [String: (project: String?, parent: String?)] = ["t1": ("loja", "financeiro"), "t2": ("loja", nil), "t3": ("loja", nil), "t4": ("blog", nil), "t5": (nil, nil)]
        try edit("GET /agent/conversations") { row in
            if let id = row["sessionId"] as? String, let job = jobs[id] {
                row["mexericaProjectId"] = job.project
                row["parentSessionId"] = job.parent
                if id == "t2" {
                    row["runtimeState"] = ["schemaVersion": 2, "epoch": "test", "revision": 1, "state": "active", "phase": "working"]
                }
            }
            guard let id = row["sessionId"] as? String, let role = roles[id] else { return }
            row["avatar"] = role
            if id == "estoque" {
                row["runtimeState"] = ["schemaVersion": 2, "epoch": "test", "revision": 1, "state": "active", "phase": "working",
                                       "channelIds": ["chat-estoque"]]
            }
        }
        try edit("GET /agent/conversations?kind=channel") { row in
            if row["sessionId"] as? String == "chat-suporte" { row["readSeq"] = 9 }
        }
        let favorites = try XCTUnwrap(all.keys.first { $0.hasPrefix("GET /teams/") && $0.hasSuffix("/favorites") })
        let path = favorites.dropFirst(4).dropLast("/favorites".count)
        let pinned: [String: Any] = ["status": 200, "body": ["revision": 1, "entries": [
            ["label": "Bling Pedidos", "href": "\(path)/agent/chat-bling"], ["label": "Estoque", "href": "\(path)/agent/chat-estoque"]]]]
        all[favorites] = pinned
        let projects: [[String: Any]] = [("blog", "Blog de receitas"), ("loja", "Loja virtual")].map { id, name in
            ["id": id, "name": name, "folder": "Mexerica/\(id)", "repos": [["fullName": "pomar/\(id)", "branch": "main"]],
             "instructions": "", "visibility": "team", "memberIds": [String](), "createdBy": "ana", "canEdit": true, "revision": 1]
        }
        all["GET \(path)/mexerica-projects/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        all["GET \(path)/mexerica-projects"] = ["status": 200, "body": ["projects": projects]]
        all["PUT" + favorites.dropFirst(3)] = pinned
        // The Financeiro chat as the Bot's own, so it can be called.
        var chat = try XCTUnwrap(all["GET /agent/conversations/chat-financeiro"] as? [String: Any])
        var chatBody = try XCTUnwrap(chat["body"] as? [String: Any])
        chatBody["botId"] = "financeiro"
        chat["body"] = chatBody
        all["GET /agent/conversations/chat-financeiro"] = chat
        var own = try XCTUnwrap(all["GET /agent/conversations/t3"] as? [String: Any])
        var bot = try XCTUnwrap(own["body"] as? [String: Any])
        bot["sessionId"] = "financeiro"; bot["title"] = "Financeiro"; bot["avatar"] = "tesourango"; bot["messages"] = [Any]()
        own["body"] = bot
        all["GET /agent/conversations/financeiro"] = own
        all["GET /agent/conversations/financeiro/topics"] = ["status": 200, "body": ["topics": [
            ["sessionId": "assunto-notas", "title": "Revisar notas"],
            ["sessionId": "assunto-pedidos", "title": "Pedidos"]
        ]]]
        var parallel = bot
        parallel.removeValue(forKey: "avatar")
        parallel["botTopicOf"] = "financeiro"
        parallel["sessionId"] = "assunto-notas"
        parallel["title"] = "Revisar notas"
        all["GET /agent/conversations/assunto-notas"] = ["status": 200, "body": parallel]
        all["GET \(path)/connectors"] = ["status": 200, "body": ["github": [["id": "gh-1", "installationId": 101, "accountLogin": "loja-da-ana", "accountType": "Organization"]]]]
        let key = "KfEKSDv4ory6uq1oyRHiabWkgKrj856gju07QfOcJEo="
        all["GET /vault/devices"] = ["status": 200, "body": ["devices": [
            ["id": "vault-mac", "name": "Mac da Ana", "publicKey": key, "state": "enrolled", "computer": false, "createdAt": "2026-12-01T12:00:00.000Z"],
            ["id": "vault-new", "name": "iPad da Ana", "publicKey": key, "state": "pending", "computer": false, "createdAt": "2026-12-20T12:00:00.000Z"]]]]
        all["GET /vault/items"] = ["status": 200, "body": ["items": ["BLING_API_KEY", "CORREIOS_SENHA", "GITHUB_TOKEN", "LOJA_WEBHOOK", "MARKETPLACE_ID", "NOTA_FISCAL_CERT"].map {
            ["name": $0, "updatedAt": "2026-12-02T12:00:00.000Z", "deviceIds": ["vault-mac"]] as [String: Any]
        }]]
        return try JSONSerialization.data(withJSONObject: all)
    }

    private func item(_ id: String) -> XCUIElement { app.buttons["home.dock.\(id)"] }

    private func shot(_ name: String) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
    }
}
