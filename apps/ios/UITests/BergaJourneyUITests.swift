import UIKit
import XCTest

/// The native client uses its isolated preview transport, including when answering.
final class BergaJourneyUITests: XCTestCase {
    private let app = XCUIApplication()
    private let sent = URL.temporaryDirectory.appending(path: "answers-\(UUID()).jsonl")
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private typealias Object = [String: Any]
    private var all: Object = [:]

    override func setUpWithError() throws {
        continueAfterFailure = false
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "Compact bar")
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? Object)
        let listing = "GET /agent/conversations"
        let teams = "GET /teams/\(team)"
        let projects = "\(teams)/mexerica-projects"
        func body(_ key: String) throws -> Object {
            try XCTUnwrap((all[key] as? Object)?["body"] as? Object)
        }
        func respond(_ key: String, _ value: Object) {
            all[key] = ["status": 200, "body": value]
        }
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
        let fileURL = URL.temporaryDirectory.appending(path: "report-\(UUID()).pdf")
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
        for id in ["t1", "t2", "t3"] {
            respond("GET /agent-sessions/\(id)/teams/\(team)/file-transfers/downloads", ["groups": id == "t3" ? [delivery] : []])
        }
        respond("POST /agent/conversations/t1/decisions/q1/answer", ["ok": true])
        respond("POST /agent/conversations/financeiro/decisions/q2/answer", ["ok": true])
    }

    private func start(_ extra: [String] = []) throws {
        let live = URL.temporaryDirectory.appending(path: "journey-\(UUID()).json")
        try JSONSerialization.data(withJSONObject: all).write(to: live, options: .atomic)
        addTeardownBlock { [sent] in
            for file in [live, sent] { try? FileManager.default.removeItem(at: file) }
        }
        app.launchArguments = ["-AppleLanguages", "(pt-BR)", "-AppleLocale", "pt_BR", "-preview-home",
            "-preview-no-push", "-page", "berga", "-mexerica.home.bar.order", "berga,bots,inbox,projects,areas,you"] + extra
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        app.launch()
    }

    private func tap(_ id: String) {
        let item = app.buttons[id]
        XCTAssertTrue(item.waitForExistence(timeout: 20), id)
        item.tap()
    }

    func testBusyTeam() throws {
        try start()
        tap("home.dock.berga")
        XCTAssertTrue(app.buttons["berga.home.tower"].waitForExistence(timeout: 15))
        tap("home.dock.bots")
        XCTAssertTrue(app.textFields["bots.search"].waitForExistence(timeout: 10))
        tap("home.dock.inbox")
        XCTAssertTrue(app.textFields["inbox.search"].waitForExistence(timeout: 10))
        tap("home.dock.areas")
        tap("home.dock.projects")
        let search = app.textFields["projects.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        let project = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Loja virtual")).firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 10))
        XCTAssertGreaterThan(search.frame.minY, project.frame.maxY)
        project.tap()
        tap("projects.tab.tasks")
        XCTAssertTrue(app.buttons["projects.job.t1"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["projects.job.t4"].exists)
        tap("projects.tab.agents")
        XCTAssertTrue(app.buttons["projects.bot.financeiro"].waitForExistence(timeout: 10))
        tap("projects.tab.files")
        let group = app.descendants(matching: .any)["projects.files.t3"].firstMatch
        XCTAssertTrue(group.waitForExistence(timeout: 8))
        group.tap()
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Vendas.pdf"))
            .firstMatch.waitForExistence(timeout: 10))
        tap("projects.tab.conversations")
        tap("projects.chat.t3")
        XCTAssertTrue(app.collectionViews["chat.transcript"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Vendas.pdf"))
            .firstMatch.waitForExistence(timeout: 15))
        app.navigationBars.buttons["BackButton"].tap()
        XCTAssertTrue(app.buttons["projects.chat.t3"].waitForExistence(timeout: 10))
    }

    func testReviewStaysOnBerga() throws {
        try start()
        tap("home.dock.berga")
        tap("berga.home.review")
        XCTAssertTrue(app.staticTexts["inbox.title"].waitForExistence(timeout: 8))
        // Either pending source can arrive first. Only the question shown gets an answer.
        let order = app.staticTexts["inbox.title"].label.contains("4821")
        let choice = order ? "Manter os dois" : "Agendar para sexta"
        let answer = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", choice)).firstMatch
        XCTAssertTrue(answer.waitForExistence(timeout: 5))
        answer.tap()
        XCTAssertTrue(app.staticTexts["inbox.title"].waitForNonExistence(timeout: 10))
        XCTAssertTrue(app.buttons["berga.home.chat"].wait(for: \.isHittable, toEqual: true, timeout: 10))
        let replies = try String(contentsOf: sent, encoding: .utf8).split(separator: "\n").filter { $0.contains("answeredIn") }
        XCTAssertEqual(replies.count, 1)
        XCTAssertTrue(replies.first?.contains(order ? "q1" : "q2") == true)
    }

    func testARefusedAnswerSaysWhyAndStaysOnBerga() throws {
        for question in ["t1/decisions/q1", "financeiro/decisions/q2"] {
            all["POST /agent/conversations/\(question)/answer"] = ["status": 500, "body": ["error": ["message": "Fora do ar"]]] as Object
        }
        try start()
        tap("home.dock.berga")
        tap("berga.home.review")
        XCTAssertTrue(app.staticTexts["inbox.title"].waitForExistence(timeout: 8))
        let order = app.staticTexts["inbox.title"].label.contains("4821")
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", order ? "Manter os dois" : "Agendar para sexta")).firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any)["inbox.failure"].firstMatch.waitForExistence(timeout: 10))
        app.navigationBars.buttons["Fechar"].firstMatch.tap()
        XCTAssertTrue(app.buttons["berga.home.chat"].wait(for: \.isHittable, toEqual: true, timeout: 10), "The refused answer left Berga")
    }

    func testOpeningTheConversationClosesTheReview() throws {
        try start()
        tap("home.dock.berga")
        tap("berga.home.review")
        tap("inbox.source")
        XCTAssertTrue(app.staticTexts["inbox.title"].waitForNonExistence(timeout: 10), "The review still covers the conversation")
        XCTAssertTrue(app.collectionViews["chat.transcript"].waitForExistence(timeout: 15))
    }

    func testALinkOpensOverAProjectButNotOverItsForm() throws {
        // Each address the app has no screen for only waits two seconds.
        func link(after pauses: Int) -> [String] {
            ["-open-links"] + Array(repeating: "https://example.com/wait", count: pauses) + ["https://web.mexerica.app/teams/\(team)/agent/t3"]
        }
        func openProject() {
            tap("home.dock.projects")
            let project = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Loja virtual")).firstMatch
            XCTAssertTrue(project.waitForExistence(timeout: 10))
            project.tap()
            XCTAssertTrue(app.buttons["projects.edit"].waitForExistence(timeout: 10))
        }
        try start(link(after: 15))
        openProject()
        XCTAssertTrue(app.collectionViews["chat.transcript"].waitForExistence(timeout: 50), "The project still covers the conversation")
        try start(link(after: 15))
        openProject()
        tap("projects.edit")
        let name = app.textFields["projects.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 10))
        XCTAssertFalse(name.waitForNonExistence(timeout: 40), "The link closed a form being edited")
    }
}
