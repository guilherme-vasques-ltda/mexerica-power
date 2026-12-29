import XCTest

/// The App Store screenshots (MEP-1179): the screens of a made-up shop, "Loja da Ana", in Brazilian
/// Portuguese, on the offline fixture `mexerica-home-responses.json`. Nothing here reaches a server.
/// Skipped unless `NUPHOS_SHOTS` names the folder that receives them; `mexerica/loja/capturas.sh` runs it.
final class MexericaLojaCapturasUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    /// Where it is a little past ten now, so what happened "this morning" is neither ahead nor long ago.
    private static let zone: TimeZone = {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = .gmt
        let ahead = 10 - utc.component(.hour, from: .now)
        let hours = ahead < -11 ? ahead + 24 : ahead
        return TimeZone(identifier: "Etc/GMT\(hours > 0 ? "-" : "+")\(abs(hours))") ?? .gmt
    }()
    /// The English set: every made-up text by its Portuguese one; nil takes the Portuguese set.
    private static let english: [String: String]? = {
        guard ProcessInfo.processInfo.environment["NUPHOS_SHOTS_LANG"] == "en" else { return nil }
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "tests/fixtures/loja-en.json")
        return try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: file))
    }()
    private var app: XCUIApplication!
    private var folder: URL!

    override func setUpWithError() throws {
        continueAfterFailure = true
        guard let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else {
            throw XCTSkip("Set NUPHOS_SHOTS to the folder that receives the screenshots")
        }
        folder = URL(filePath: shots)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if pad { XCUIDevice.shared.orientation = .landscapeLeft }
    }

    private var pad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    func test01Berga() throws {
        try XCTSkipIf(pad, "The Berga page is a tab of the iPhone's bar")
        try launch(["-page", "chats"])
        let berga = app.buttons["home.dock.berga"]
        XCTAssertTrue(berga.waitForExistence(timeout: 25), "No Berga tab")
        berga.tap()
        shot("01-berga", after: app.buttons["berga.row"])
    }

    func test02Conversations() throws {
        try XCTSkipIf(pad, "On the iPad the list sits beside the chat, as in the next one")
        try launch(["-page", "chats"])
        shot("02-conversas", after: text("Pedidos"))
    }

    func test03Conversation() throws {
        try launch(["-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/chat-financeiro"])
        shot("03-conversa", after: text("O saldo do dia"))
    }

    func test04BergaChat() throws {
        try launch(["-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/berga-chat"])
        shot("04-conversa-berga", after: text("O resumo de hoje"))
    }

    func test05Inbox() throws {
        try launch(["-page", "inbox"])
        shot("05-caixa-de-entrada", after: text("Posso cancelar o pedido 4821?"))
    }

    func test06Jobs() throws {
        try launch(["-page", "agent", "-nuphos.agent.foldedThreads", "{}"])
        let job = text("Relatório de vendas")
        XCTAssertTrue(job.waitForExistence(timeout: 25), "The jobs did not show")
        if pad, job.exists { job.tap() }
        shot("06-trabalhos", after: pad ? text("Novembro fechou com 412 pedidos") : text("Atualizar preços da loja"))
    }

    func test07Areas() throws {
        throw XCTSkip("Areas shows other companies' logos")
        try launch(["-page", "areas"])
        shot("07-areas", after: app.buttons["areas.tower"])
    }

    func test08Tower() throws {
        try launch(["-page", pad ? "chats" : "areas"])
        let area = app.buttons["areas.tower"]
        if area.waitForExistence(timeout: 15) {
            area.tap()
        } else {
            let shortcuts = app.buttons["home.shortcuts.button"].firstMatch
            if shortcuts.waitForExistence(timeout: 15) { shortcuts.tap() }
            let tower = app.buttons.matching(NSPredicate(format: "identifier == 'home.shortcut.tower' OR label BEGINSWITH 'Torre' OR label BEGINSWITH 'Control Tower'")).firstMatch
            if tower.waitForExistence(timeout: 10) { tower.tap() }
        }
        shot("08-torre", after: text("Repassar para Estoque"))
    }

    func test09Report() throws {
        try launch(["-open-links", "https://web.mexerica.app/teams/\(Self.team)/agent/t3"])
        shot("09-relatorio", after: text("Novembro fechou com 412 pedidos"))
    }

    private func launch(_ arguments: [String]) throws {
        let fixture = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        let live = URL.temporaryDirectory.appending(path: "loja-\(UUID()).json")
        try shop(from: fixture).write(to: live)
        addTeardownBlock { try? FileManager.default.removeItem(at: live) }
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", Self.english == nil ? "(pt-BR)" : "(en)", "-AppleLocale", Self.english == nil ? "pt_BR" : "en_US", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-no-animations", "-mexerica.home.sectionsHintDismissed", "YES"] + arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "TZ": Self.zone.identifier]
        app.launch()
    }

    /// The fixture as a shop at work this morning: neutral names, a function on each Bot, two pins,
    /// two projects, and every job's state known.
    private func shop(from fixture: URL) throws -> Data {
        var source = try String(contentsOf: fixture, encoding: .utf8)
        for (old, new) in ["Bling Pedidos": "Pedidos", "Titatinos": "Agenda", "Suporte Clientes": "Atendimento", "agenda 2026": "agenda de mesa",
                           "\"agentRuntime\": \"claude-code\"": "\"agentRuntime\": \"nuphos\""] {
            source = source.replacingOccurrences(of: old, with: new)
        }
        for (old, new) in ["02-vermeer": "feirinha", "05-rembrandt": "agendrica", "03-monet": "feirante", "04-cezanne": "lancafruta",
                           "06-degas": "tesourango", "01-davinci": "gentileza"] {
            source = source.replacingOccurrences(of: "\"\(old)\"", with: "\"\(new)\"")
        }
        source = try today(source)
        var all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(source.utf8)) as? [String: Any])
        let jobs: [String: (project: String?, parent: String?)] = ["t1": ("loja", "financeiro"), "t2": ("loja", nil), "t3": ("loja", nil), "t4": ("blog", nil), "t5": ("blog", nil)]
        func edit(_ key: String, _ change: (inout [String: Any]) -> Void) throws {
            var response = try XCTUnwrap(all[key] as? [String: Any])
            var body = try XCTUnwrap(response["body"] as? [String: Any])
            var rows = try XCTUnwrap(body["conversations"] as? [[String: Any]])
            for i in rows.indices { change(&rows[i]) }
            body["conversations"] = rows
            response["body"] = body
            all[key] = response
        }
        try edit("GET /agent/conversations") { row in
            guard let id = row["sessionId"] as? String else { return }
            var state: [String: Any] = ["schemaVersion": 2, "epoch": "loja", "revision": 1, "state": "idle", "phase": "idle"]
            if ["t2", "estoque"].contains(id) {
                state["state"] = "active"
                state["phase"] = "working"
                state["label"] = "Trabalhando"
            }
            if id == "estoque" { state["channelIds"] = ["chat-estoque"] }
            row["runtimeState"] = state
            if let job = jobs[id] {
                row["mexericaProjectId"] = job.project
                row["parentSessionId"] = job.parent
            }
        }
        try edit("GET /agent/conversations?kind=channel") { row in
            if row["sessionId"] as? String == "chat-suporte" { row["readSeq"] = 9 }
        }
        let path = "/teams/\(Self.team)"
        all["GET \(path)/favorites"] = ["status": 200, "body": ["revision": 1, "entries": [
            ["label": "Pedidos", "href": "\(path)/agent/chat-bling"], ["label": "Estoque", "href": "\(path)/agent/chat-estoque"]]]]
        let projects: [[String: Any]] = [("blog", "Blog da loja"), ("loja", "Loja virtual")].map { id, name in
            ["id": id, "name": name, "folder": "Mexerica/\(id)", "repos": [[String: String]](), "instructions": "", "visibility": "team",
             "memberIds": [String](), "createdBy": "ana", "canEdit": true, "revision": 1]
        }
        all["GET \(path)/mexerica-projects/capabilities"] = ["status": 200, "body": ["projects": 1, "botProjects": 1]]
        all["GET \(path)/mexerica-projects"] = ["status": 200, "body": ["projects": projects]]
        return try JSONSerialization.data(withJSONObject: translated(all))
    }

    private func translated(_ value: Any) -> Any {
        guard let english = Self.english else { return value }
        if let text = value as? String { return english[text] ?? text }
        if let list = value as? [Any] { return list.map(translated) }
        if let object = value as? [String: Any] { return object.mapValues(translated) }
        return value
    }

    /// Moves every moment of the fixture by whole days and to before 9:41, so its last day is today.
    private func today(_ source: String) throws -> String {
        let format = ISO8601DateFormatter()
        let last = try XCTUnwrap(format.date(from: "2026-12-11T13:00:00Z"))
        var here = Calendar(identifier: .gregorian)
        here.timeZone = Self.zone
        let end = try XCTUnwrap(here.date(bySettingHour: 9, minute: 32, second: 0, of: .now))
        let shift = end.timeIntervalSince(last)
        let moment = try NSRegularExpression(pattern: #"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z"#)
        var result = source
        for match in moment.matches(in: source, range: NSRange(source.startIndex..., in: source)).reversed() {
            guard let range = Range(match.range, in: result), let date = format.date(from: String(result[range].prefix(19)) + "Z") else { continue }
            // The last day's moments sit close to the end, so the whole morning fits the shown 9:41.
            let before = last.timeIntervalSince(date)
            let near = (0...43_200).contains(before) ? end.addingTimeInterval(-before * 0.25) : date.addingTimeInterval(shift)
            result.replaceSubrange(range, with: format.string(from: near))
        }
        return result
    }

    private func text(_ portuguese: String) -> XCUIElement {
        let part = Self.english?[portuguese] ?? portuguese
        return app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    /// Saves the screen once `element` shows. Without it the screen is saved all the same, beside what
    /// was on it, so a run tells what went wrong.
    private func shot(_ name: String, after element: XCUIElement) {
        let shown = element.waitForExistence(timeout: 25)
        XCTAssertTrue(shown, "\(name): the screen did not show what it should")
        // The jobs list keeps the iPad's keyboard focus ring until the focus goes elsewhere.
        if pad, name == "06-trabalhos" {
            RunLoop.current.run(until: Date().addingTimeInterval(1.5))
            save("\(name)-antes")
            let composer = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields.element(boundBy: max(app.textFields.count - 1, 0))
            if composer.exists, composer.isHittable { composer.tap() }
            let hide = app.keyboards.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'teclado' OR label CONTAINS[c] 'keyboard' OR label CONTAINS[c] 'dismiss'")).firstMatch
            if hide.waitForExistence(timeout: 5) { hide.tap() }
            else if app.keyboards.firstMatch.exists {
                app.keyboards.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.92)).tap()
            }
        }
        RunLoop.current.run(until: Date().addingTimeInterval(2.5))
        save(name)
        if !shown { try? app.debugDescription.write(to: folder.appending(path: "\(name).txt"), atomically: true, encoding: .utf8) }
    }

    /// On the iPad on its side the test's own screenshot comes out squeezed, so `run.sh` takes it from
    /// the simulator when it sees the request, and removes the request once done.
    private func save(_ name: String) {
        guard pad else {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(name).png"))
            return
        }
        let request = folder.appending(path: "\(name).pede")
        try? Data().write(to: request)
        let limit = Date().addingTimeInterval(45)
        while FileManager.default.fileExists(atPath: request.path()), Date() < limit {
            RunLoop.current.run(until: Date().addingTimeInterval(0.3))
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: request.path()), "\(name): no screenshot from the simulator")
    }
}
