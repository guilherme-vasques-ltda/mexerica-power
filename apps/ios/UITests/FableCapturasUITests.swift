import UIKit
import XCTest

/// Review-only screenshots for MEP-1897, on the offline preview transport with made-up data.
/// Lives on a throwaway branch and is never merged.
final class FableCapturasUITests: XCTestCase {
    private let app = XCUIApplication()
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private typealias Object = [String: Any]
    private let live = URL.temporaryDirectory.appending(path: "fable-\(UUID()).json")
    private let sent = URL.temporaryDirectory.appending(path: "fable-sent-\(UUID()).jsonl")
    private let style = ProcessInfo.processInfo.environment["NUPHOS_SHOTS_STYLE"] ?? "claro"
    private var all: Object = [:]
    private var folder: URL?
    private var prefix = ""
    private let pending = "GET /agent/conversations?pendingDecision=true"
    private let answers = ["POST /agent/conversations/t1/decisions/q1/answer",
                           "POST /agent/conversations/financeiro/decisions/q2/answer"]

    override func setUpWithError() throws {
        continueAfterFailure = true
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "Compact bar")
        if let shots = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] {
            let url = URL(filePath: shots)
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            folder = url
        }
        try prepare()
        addTeardownBlock { [live, sent] in
            for file in [live, sent] { try? FileManager.default.removeItem(at: file) }
        }
    }

    // MARK: - Fixture, as BergaJourneyUITests builds it

    private func body(_ key: String) throws -> Object {
        try XCTUnwrap((all[key] as? Object)?["body"] as? Object)
    }

    private func respond(_ key: String, _ value: Any, status: Int = 200, delay: Int? = nil) {
        var entry: Object = ["status": status, "body": value]
        if let delay { entry["delayMs"] = delay }
        all[key] = entry
    }

    private func write() throws {
        try JSONSerialization.data(withJSONObject: all).write(to: live, options: .atomic)
    }

    private func prepare() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? Object)
        let listing = "GET /agent/conversations"
        let teams = "GET /teams/\(team)"
        let projects = "\(teams)/mexerica-projects"
        var tower = try body("\(teams)/berga/tower")
        tower["proposals"] = [Object]()
        respond("\(teams)/berga/tower", tower)
        var list = try body(listing)
        var rows = try XCTUnwrap(list["conversations"] as? [Object])
        let running: Object = ["schemaVersion": 2, "epoch": "test", "revision": 1, "state": "active", "phase": "working"]
        for i in rows.indices {
            let id = try XCTUnwrap(rows[i]["sessionId"] as? String)
            switch id {
            case "t2":
                rows[i]["parentSessionId"] = "financeiro"
                rows[i]["mexericaProjectId"] = "p0"
                rows[i]["runtimeState"] = running
            case "t1", "t3":
                rows[i]["parentSessionId"] = "t2"
                rows[i]["runtimeState"] = try body("\(listing)/\(id)")["runtimeState"]
            default: break
            }
        }
        let names = ["Loja virtual", "Curso novo", "Site", "Catálogo", "Atendimento", "Conteúdo", "Logística", "Fornecedores"]
        let folders: [Object] = names.enumerated().map { i, name in
            ["id": "p\(i)", "name": name, "folder": "Mexerica/p\(i)", "repos": [String](), "instructions": "",
             "visibility": "team", "memberIds": [String](), "createdBy": "ana", "canEdit": true, "revision": 1]
        }
        let owners = ["bling", "redatora", "estoque", "suporte"]
        let actions = ["Planejar a semana", "Comparar os prazos", "Revisar o orçamento", "Preparar o resumo"]
        let idle = try XCTUnwrap(body("\(listing)/t3")["runtimeState"] as? Object)
        let sample = try XCTUnwrap(rows.first { $0["sessionId"] as? String == "t5" })
        for i in 1..<names.count {
            for j in 0..<12 {
                var row = sample
                row["sessionId"] = "work-\(i)-\(j)"
                row["title"] = "\(actions[j % actions.count]) · \(names[i]) \(j / 4 + 1)"
                row["parentSessionId"] = j % 4 == 0 ? owners[i % 4] : "work-\(i)-\(j - j % 4)"
                if j % 4 == 0 { row["mexericaProjectId"] = "p\(i)" }
                row["runtimeState"] = j % 4 == 1 ? running : idle
                rows.append(row)
            }
        }
        list["conversations"] = rows
        respond(listing, list)
        respond("\(projects)/capabilities", ["projects": 1, "botProjects": 1])
        respond(projects, ["projects": folders])
        let fileURL = URL.temporaryDirectory.appending(path: "fable-report-\(UUID()).pdf")
        try UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 380, height: 240)).writePDF(to: fileURL) { page in
            page.beginPage()
            ("Loja virtual · Novembro\n\n412 pedidos\n9% acima de outubro\n\nDados de demonstração" as NSString)
                .draw(at: CGPoint(x: 24, y: 36), withAttributes: [.font: UIFont.systemFont(ofSize: 18)])
        }
        addTeardownBlock { try? FileManager.default.removeItem(at: fileURL) }
        let delivery: Object = ["groupId": "report", "createdAt": "2026-11-10T09:00:00.000Z",
            "expiresAt": "2099-11-12T09:00:00.000Z",
            "files": [["id": "result", "fileName": "Vendas.pdf", "status": "ready", "contentType": "application/pdf",
                       "downloadUrl": fileURL.absoluteString]]]
        respond("GET /teams/\(team)/file-transfers/report/download", delivery)
        let downloads = { (id: String) in "GET /agent-sessions/\(id)/teams/\(self.team)/file-transfers/downloads" }
        // One group fails, one is slow and empty, one has a file.
        respond(downloads("t1"), ["error": ["message": "Servidor fora do ar"]], status: 500)
        respond(downloads("t2"), ["groups": [Object]()], delay: 6000)
        respond(downloads("t3"), ["groups": [delivery]])
        for key in answers { respond(key, ["ok": true]) }
    }

    private func launch(language: String = "pt-BR", locale: String = "pt_BR", size: String? = nil) throws {
        try write()
        var arguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale, "-preview-home", "-preview-no-push",
                         "-page", "berga", "-mexerica.home.bar.order", "berga,bots,inbox,projects,areas,you",
                         "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"]
        if let size { arguments += ["-UIPreferredContentSizeCategoryName", size] }
        app.launchArguments = arguments
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    // MARK: - Helpers that never stop the walk

    private func note(_ text: String) {
        print("FABLE-OBS \(name) [\(style)] \(text)")
        guard let folder else { return }
        let file = folder.appending(path: "observacoes-\(style).txt")
        let line = Data("\(name) \(text)\n".utf8)
        if let handle = try? FileHandle(forWritingTo: file) {
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: line)
            try? handle.close()
        } else {
            try? line.write(to: file)
        }
    }

    private func shot(_ name: String, wait: TimeInterval = 1.2) {
        RunLoop.current.run(until: Date().addingTimeInterval(wait))
        guard let folder else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: folder.appending(path: "\(prefix)\(name)-\(style).png"))
    }

    private func pause(_ seconds: TimeInterval) {
        RunLoop.current.run(until: Date().addingTimeInterval(seconds))
    }

    private func any(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func visible(_ element: XCUIElement) -> Bool { element.exists && element.isHittable }

    @discardableResult
    private func tap(_ id: String, wait: TimeInterval = 15) -> Bool {
        let item = app.buttons[id]
        guard item.waitForExistence(timeout: wait) else {
            note("missing button \(id)")
            return false
        }
        item.tap()
        return true
    }

    private func closeSheet() {
        for label in ["Fechar", "Close", "بند"] {
            let buttons = app.buttons.matching(NSPredicate(format: "label == %@", label))
            for index in 0..<buttons.count {
                let button = buttons.element(boundBy: index)
                if visible(button) {
                    button.tap()
                    return
                }
            }
        }
        note("no close button found, dragging the sheet down")
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15))
        from.press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)))
    }

    private func search(_ id: String, _ shots: String) {
        let field = app.textFields[id]
        guard field.waitForExistence(timeout: 10) else {
            note("missing search field \(id)")
            return
        }
        shot(shots)
        field.tap()
        shot("\(shots)-busca-foco")
        note("\(id) focused: dock berga exists \(app.buttons["home.dock.berga"].exists)")
        field.typeText("zznada")
        shot("\(shots)-sem-resultado")
        if tap("\(id).clear", wait: 3) { shot("\(shots)-busca-limpa") }
        field.typeText("\n")
        pause(0.8)
        note("\(id) submitted: dock berga hittable \(visible(app.buttons["home.dock.berga"]))")
    }

    private func openReview() -> Bool {
        tap("home.dock.berga", wait: 25)
        guard tap("berga.home.review", wait: 20) else { return false }
        let title = app.staticTexts["inbox.title"]
        guard title.waitForExistence(timeout: 8) else {
            note("review sheet did not show a question")
            return false
        }
        return true
    }

    private func answer(double: Bool = false) {
        let title = app.staticTexts["inbox.title"]
        let choice = title.label.contains("4821") ? "Manter os dois" : "Agendar para sexta"
        let button = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", choice)).firstMatch
        guard button.waitForExistence(timeout: 5) else {
            note("no answer button \(choice)")
            return
        }
        if double {
            let point = button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            point.tap()
            point.tap()
        } else {
            button.tap()
        }
    }

    private func replies() -> Int {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").filter { $0.contains("answeredIn") }.count
    }

    private func state() -> String {
        let back = app.navigationBars.buttons["BackButton"]
        let sheet = app.staticTexts["inbox.title"].exists
        let failure = any("inbox.failure").exists
        let review = visible(app.buttons["berga.home.review"])
        let field = visible(app.buttons["berga.home.chat"])
        let dock = visible(app.buttons["home.dock.berga"])
        let parts: [String] = ["sheet question \(sheet)", "failure text \(failure)", "review hittable \(review)",
                               "berga field hittable \(field)", "dock hittable \(dock)", "back button \(back.exists)",
                               "answers sent \(replies())"]
        return parts.joined(separator: ", ")
    }

    // MARK: - The screens

    private func walk() {
        tap("home.dock.berga", wait: 25)
        _ = app.buttons["berga.home.tower"].waitForExistence(timeout: 20)
        shot("01-berga")
        if tap("berga.home.activity", wait: 5) {
            shot("02-berga-atividade")
            tap("berga.home.activity", wait: 5)
        }
        if tap("berga.home.review", wait: 8) {
            _ = app.staticTexts["inbox.title"].waitForExistence(timeout: 8)
            shot("03-berga-revisar")
            closeSheet()
            _ = app.staticTexts["inbox.title"].waitForNonExistence(timeout: 6)
        }
        tap("home.dock.bots")
        search("bots.search", "04-conversas")
        tap("home.dock.inbox")
        search("inbox.search", "05-caixa")
        tap("home.dock.areas")
        shot("06-areas")
        tap("home.dock.you")
        shot("07-voce")
        tap("home.dock.projects")
        search("projects.search", "08-projetos")
        let project = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Loja virtual")).firstMatch
        guard project.waitForExistence(timeout: 10) else {
            note("no project row")
            return
        }
        project.tap()
        _ = app.buttons["projects.tab.tasks"].waitForExistence(timeout: 10)
        shot("09-projeto-tudo")
        for tab in ["conversations", "tasks", "agents", "files"] {
            if tap("projects.tab.\(tab)", wait: 5) { shot("10-projeto-\(tab)") }
        }
        let slow = any("projects.files.t2")
        if slow.waitForExistence(timeout: 8) {
            slow.tap()
            shot("11-arquivos-carregando", wait: 0.8)
        } else {
            note("missing projects.files.t2")
        }
        let failing = any("projects.files.t1")
        if failing.exists {
            failing.tap()
            shot("12-arquivos-erro", wait: 2)
        }
        let group = any("projects.files.t3")
        if group.exists {
            group.tap()
            let file = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Vendas.pdf")).firstMatch
            note("file listed after expanding: \(file.waitForExistence(timeout: 10))")
            shot("13-arquivos-abertos", wait: 5)
        }
        search("projects.detail.search", "14-projeto-arquivos")
        if tap("projects.tab.conversations", wait: 5), tap("projects.chat.t3", wait: 8) {
            _ = app.collectionViews["chat.transcript"].waitForExistence(timeout: 10)
            shot("15-projeto-conversa", wait: 3)
            let back = app.navigationBars.buttons["BackButton"]
            if back.exists { back.tap() }
            note("back returns to the project conversations: \(app.buttons["projects.chat.t3"].waitForExistence(timeout: 10))")
            shot("16-projeto-depois-de-voltar")
        }
        search("projects.detail.search", "17-projeto-conversas")
    }

    func testTelas() throws {
        try launch()
        walk()
    }

    func testTelasLetraGrande() throws {
        prefix = "grande-"
        try launch(size: "UICTContentSizeCategoryAccessibilityL")
        walk()
    }

    func testTelasUrdu() throws {
        prefix = "ur-"
        try launch(language: "ur", locale: "ur_PK", size: "UICTContentSizeCategoryXXXL")
        walk()
    }

    // MARK: - One answer to a pending question

    func testRespostaRecusada() throws {
        prefix = "falha-"
        for key in answers { respond(key, ["error": ["message": "Servidor fora do ar"]], status: 500) }
        try launch()
        guard openReview() else { return }
        answer()
        shot("1-depois-de-responder", wait: 3)
        note("after a refused answer: \(state())")
        closeSheet()
        shot("2-folha-fechada", wait: 2)
        note("after closing the sheet: \(state())")
    }

    func testRespostaLentaComFolhaFechada() throws {
        prefix = "lenta-"
        for key in answers { respond(key, ["error": ["message": "Servidor fora do ar"]], status: 500, delay: 7000) }
        try launch()
        guard openReview() else { return }
        answer()
        shot("1-enviando", wait: 1)
        note("while sending: \(state())")
        closeSheet()
        shot("2-fechada-enviando", wait: 1.5)
        note("closed while sending: \(state())")
        pause(8)
        shot("3-depois-da-recusa")
        note("after the late refusal: \(state())")
    }

    func testToqueDuploComRespostaLenta() throws {
        prefix = "duplo-"
        for key in answers { respond(key, ["ok": true], delay: 3000) }
        try launch()
        guard openReview() else { return }
        answer(double: true)
        shot("1-enviando", wait: 1)
        note("sheet closed after the answer landed: \(app.staticTexts["inbox.title"].waitForNonExistence(timeout: 12))")
        shot("2-depois")
        note("after a double tap: \(state())")
    }

    func testRespondidaEmOutroAparelho() throws {
        prefix = "outro-"
        try launch()
        guard openReview() else { return }
        let title = app.staticTexts["inbox.title"]
        let asked = title.label
        var list = try body(pending)
        var rows = list["conversations"] as? [Object] ?? []
        rows.removeAll { row in
            ((row["inputRequests"] as? [Object])?.first?["question"] as? String) == asked
        }
        list["conversations"] = rows
        respond(pending, list)
        try write()
        shot("1-aberta")
        note("sheet closed by itself once answered elsewhere: \(title.waitForNonExistence(timeout: 30))")
        shot("2-depois")
        note("after answered elsewhere: \(state())")
    }

    func testAbrirAConversaPelaFolha() throws {
        prefix = "abrir-"
        try launch()
        guard openReview() else { return }
        let open = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Abrir ")).firstMatch
        guard open.waitForExistence(timeout: 5) else {
            note("no open-conversation button in the sheet")
            return
        }
        open.tap()
        shot("1-depois-de-abrir", wait: 4)
        note("after opening the conversation from the sheet: transcript \(app.collectionViews["chat.transcript"].exists), \(state())")
    }

    func testSemRede() throws {
        prefix = "semrede-"
        for key in ["GET /agent/conversations", "GET /agent/conversations?kind=channel", pending,
                    "GET /teams/\(team)/berga/tower", "GET /teams/\(team)/mexerica-projects"] {
            all[key] = ["offline": true]
        }
        try launch()
        tap("home.dock.berga", wait: 25)
        shot("1-berga", wait: 4)
        tap("home.dock.bots")
        shot("2-conversas", wait: 3)
        tap("home.dock.inbox")
        shot("3-caixa", wait: 3)
        tap("home.dock.projects")
        shot("4-projetos", wait: 3)
        note("offline: \(state())")
    }
}
