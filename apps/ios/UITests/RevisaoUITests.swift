import UIKit
import XCTest

/// Ensaio da revisao do PR 4028. Nunca vai a main.
final class RevisaoUITests: XCTestCase {
    private typealias Object = [String: Any]
    private let app = XCUIApplication()
    private let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private let other = "64b5f1c2e4b0a1d2c3e4f5a7"
    private var all: Object = [:]
    private let live = URL.temporaryDirectory.appending(path: "rev-\(UUID()).json")
    private let sent = URL.temporaryDirectory.appending(path: "rev-\(UUID()).jsonl")
    private var env: [String: String] { ProcessInfo.processInfo.environment }
    private var style: String { env["REV_TEMA"] ?? env["NUPHOS_SHOTS_STYLE"] ?? "claro" }
    private var pad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
    private var idioma: String { env["REV_IDIOMA"] ?? "pt-BR" }

    override func setUpWithError() throws {
        continueAfterFailure = true
        try build()
        addTeardownBlock { [live, sent] in for f in [live, sent] { try? FileManager.default.removeItem(at: f) } }
    }

    // MARK: fixture

    private func body(_ key: String) throws -> Object { try XCTUnwrap((all[key] as? Object)?["body"] as? Object, key) }
    private func respond(_ key: String, _ value: Object, _ extra: Object = [:]) {
        let base: Object = ["status": 200, "body": value]
        all[key] = base.merging(extra) { _, b in b }
    }
    private func save() throws { try JSONSerialization.data(withJSONObject: all).write(to: live, options: .atomic) }

    private func build() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/mexerica-home-responses.json")
        all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? Object)
        let listing = "GET /agent/conversations", teams = "GET /teams/\(team)", projects = "\(teams)/mexerica-projects"
        var tower = try body("\(teams)/berga/tower")
        tower["proposals"] = [Object]()
        respond("\(teams)/berga/tower", tower)
        var list = try body(listing)
        var rows = try XCTUnwrap(list["conversations"] as? [Object])
        let running: Object = ["schemaVersion": 2, "epoch": "test", "revision": 1, "state": "active", "phase": "working"]
        let avatars = ["bling": "crachavel", "titatinos": "sabionildo", "estoque": "caixotilde", "redatora": "sabionildo",
                       "financeiro": "tesourango", "suporte": "crachavel"]
        for i in rows.indices {
            let id = rows[i]["sessionId"] as? String ?? ""
            if let a = avatars[id] { rows[i]["avatar"] = a }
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
        let idle = try XCTUnwrap(body("\(listing)/t3")["runtimeState"] as? Object)
        let sample = try XCTUnwrap(rows.first { $0["sessionId"] as? String == "t5" })
        let names = ["Loja virtual", "Curso novo", "Site", "Catálogo de produtos para revendedores do interior",
                     "Atendimento", "Conteúdo", "Logística", "Fornecedores"]
        let actions = ["Planejar a semana", "Comparar os prazos", "Revisar o orçamento", "Preparar o resumo"]
        let owners = ["bling", "redatora", "estoque", "suporte"]
        for i in 1..<names.count {
            for j in 0..<12 {
                var row = sample
                row["sessionId"] = "work-\(i)-\(j)"
                row["title"] = "\(actions[j % 4]) · \(names[i]) \(j / 4 + 1)"
                row["parentSessionId"] = j % 4 == 0 ? owners[i % 4] : "work-\(i)-\(j - j % 4)"
                if j % 4 == 0 { row["mexericaProjectId"] = "p\(i)" }
                row["runtimeState"] = j % 4 == 1 ? running : idle
                rows.append(row)
            }
        }
        list["conversations"] = rows
        respond(listing, list)
        func folder(_ id: String, _ name: String, repos: [Object] = [], text: String = "", sees: String = "team") -> Object {
            ["id": id, "name": name, "folder": "Mexerica/\(id)", "repos": repos, "instructions": text, "visibility": sees,
             "memberIds": [String](), "createdBy": "ana", "canEdit": true, "revision": 1]
        }
        var folders: [Object] = []
        for (i, name) in names.enumerated() {
            if i == 0 {
                folders.append(folder("p0", name, repos: [["fullName": "pomar/loja-virtual", "branch": "main"]],
                                      text: "Responda em português simples. Confira o estoque antes de prometer prazo."))
            } else {
                folders.append(folder("p\(i)", name, sees: i == 2 ? "private" : "team"))
            }
        }
        folders.append(folder("vazio", "Projeto vazio"))
        respond("\(projects)/capabilities", ["projects": 1, "botProjects": 1])
        respond(projects, ["projects": folders])
        // Um grupo do projeto, alem dos chats diretos.
        var channels = try body("\(listing)?kind=channel")
        var chats = try XCTUnwrap(channels["conversations"] as? [Object])
        var group = chats[0]
        group["sessionId"] = "grupo-loja"
        group["title"] = "Equipe da loja"
        group["mexericaProjectId"] = "p0"
        group["lastMessage"] = ["text": "Fechei a lista de Natal", "from": "Ana"]
        group["faces"] = (chats[0]["faces"] as? [Object] ?? []) + (chats[2]["faces"] as? [Object] ?? [])
        chats.append(group)
        channels["conversations"] = chats
        respond("\(listing)?kind=channel", channels)
        let pdf = URL.temporaryDirectory.appending(path: "rev-\(UUID()).pdf")
        try UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 380, height: 240)).writePDF(to: pdf) { page in
            page.beginPage()
            ("Loja virtual" as NSString).draw(at: CGPoint(x: 24, y: 36), withAttributes: [.font: UIFont.systemFont(ofSize: 18)])
        }
        let result: Object = ["id": "result", "fileName": "Vendas.pdf", "status": "ready", "contentType": "application/pdf",
                              "downloadUrl": pdf.absoluteString]
        let delivery: Object = ["groupId": "report", "createdAt": "2026-11-10T09:00:00.000Z",
                                "expiresAt": "2099-11-12T09:00:00.000Z", "files": [result]]
        respond("GET /teams/\(team)/file-transfers/report/download", delivery)
        for id in ["t1", "t2", "t3"] {
            respond("GET /agent-sessions/\(id)/teams/\(team)/file-transfers/downloads", ["groups": id == "t3" ? [delivery] : [Object]()])
        }
        // A outra equipe tem um trabalho so dela.
        var mine = sample
        mine["sessionId"] = "outra-1"
        mine["teamId"] = other
        mine["title"] = "Trabalho do Estúdio"
        mine["runtimeState"] = idle
        respond("\(listing)?teamId=\(other)", ["conversations": [mine], "parents": [Object](), "nextCursor": NSNull(), "hasMore": false])
    }

    private func launch(_ order: String = "berga,bots,inbox,projects,areas,you", page: String? = nil, extra: [String] = []) throws {
        try save()
        app.launchArguments = ["-AppleLanguages", "(\(idioma))", "-AppleLocale", idioma == "ur" ? "ur_PK" : "pt_BR",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light", "-previewUserName", "Ana Souza",
                               "-preview-home", "-preview-no-push", "-mexerica.projects.order", "", "-mexerica.home.bar.order", order]
        if let page { app.launchArguments += ["-page", page] }
        if let size = env["REV_LETRA"] { app.launchArguments += ["-UIPreferredContentSizeCategoryName", size] }
        app.launchArguments += extra
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "NUPHOS_PREVIEW_REQUESTS": sent.path]
        if pad { XCUIDevice.shared.orientation = env["REV_DEITADO"] == "1" ? .landscapeLeft : .portrait }
        app.launch()
    }

    // MARK: ajuda

    private func say(_ what: String, _ ok: Bool) { print("REV|\(what)|\(ok ? "ok" : "DEFEITO")") }
    private func wait(_ seconds: Double) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }
    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }
    private func text(_ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }
    private func tap(_ id: String, _ timeout: Double = 20) {
        let item = any(id)
        guard item.waitForExistence(timeout: timeout) else {
            XCTFail("sem \(id)")
            print("REV|sem \(id)|DEFEITO")
            return
        }
        if item.isHittable { item.tap() } else { item.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
    }
    private func shot(_ name: String) {
        wait(1.3)
        guard let folder = env["NUPHOS_SHOTS"] else { return }
        try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
        let file = URL(filePath: folder).appending(path: "\(env["REV_NOME"] ?? style)-\(name).png")
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: file)
    }
    private func answers() -> [String] {
        ((try? String(contentsOf: sent, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init).filter { $0.contains("answeredIn") }
    }
    private func phoneOnly() throws { try XCTSkipIf(pad, "so iPhone") }
    private func openProjects() {
        tap(pad ? "projects.entry" : "home.dock.projects", 25)
        _ = text("Loja virtual").waitForExistence(timeout: 15)
    }
    private func openProject(_ name: String = "Loja virtual") {
        openProjects()
        text(name).tap()
        _ = any("projects.tab.overview").waitForExistence(timeout: 10)
    }
    private func back() { app.navigationBars.buttons["BackButton"].firstMatch.tap() }
    private let noQuestions: [String: Any] = ["conversations": [Any](), "parents": [Any](), "nextCursor": NSNull(), "hasMore": false]
    /// Deixa so a pergunta de pedido, para a resposta ser sempre a mesma.
    private func onlyOrder() throws {
        var pending = try body("GET /agent/conversations?pendingDecision=true")
        pending["conversations"] = Array((pending["conversations"] as? [Object] ?? []).prefix(1))
        respond("GET /agent/conversations?pendingDecision=true", pending)
    }
    private func review() -> XCUIElement {
        tap("home.dock.berga", 25)
        tap("berga.home.review")
        XCTAssertTrue(app.staticTexts["inbox.title"].waitForExistence(timeout: 10))
        return app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Manter os dois")).firstMatch
    }
    private func onBerga(_ timeout: Double = 8) -> Bool {
        app.buttons["berga.home.chat"].wait(for: \.isHittable, toEqual: true, timeout: timeout)
    }

    // MARK: fotos

    func testFotoBerga() throws {
        try phoneOnly()
        try launch()
        tap("home.dock.berga", 25)
        _ = any("berga.home.review").waitForExistence(timeout: 10)
        shot("berga-inicio")
        tap("berga.home.activity"); shot("berga-atividade"); tap("berga.home.activity")
        tap("berga.home.review")
        _ = any("inbox.title").waitForExistence(timeout: 8)
        shot("berga-revisar-meia")
        app.swipeUp(); shot("berga-revisar-inteira")
        let close = app.navigationBars.buttons.firstMatch
        if close.exists { close.tap() }
        wait(1)
        tap("berga.home.tower")
        _ = any("tower.close").waitForExistence(timeout: 8)
        shot("torre")
        tap("tower.close")
    }

    func testFotoConversas() throws {
        try launch(page: "chats")
        if !pad { tap("home.dock.bots", 25) }
        _ = any("bots.search").waitForExistence(timeout: 20)
        shot("conversas")
        app.swipeUp(velocity: .slow); shot("conversas-rolada"); app.swipeDown()
        tap("bots.search"); shot("conversas-teclado")
        any("bots.search").typeText("est"); shot("conversas-busca")
        any("bots.search").typeText("zzz"); shot("conversas-nada")
    }

    func testFotoTrabalhos() throws {
        try launch("berga,bots,tasks,projects,areas,you", page: "agent")
        if !pad { tap("home.dock.tasks", 25) }
        _ = any("tasks.search").waitForExistence(timeout: 20)
        shot("trabalhos")
        app.swipeUp(velocity: .slow); shot("trabalhos-rolada"); app.swipeDown()
        tap("tasks.search")
        any("tasks.search").typeText("resumo"); shot("trabalhos-busca")
        any("tasks.search").typeText("zzz"); shot("trabalhos-nada")
    }

    func testFotoCaixa() throws {
        try launch(page: "inbox")
        if !pad { tap("home.dock.inbox", 25) }
        _ = any("inbox.summary").waitForExistence(timeout: 20)
        shot("caixa")
        guard !pad else { return }
        tap("inbox.search")
        any("inbox.search").typeText("boleto"); shot("caixa-busca")
        any("inbox.search").typeText("zzz"); shot("caixa-nada")
    }

    func testFotoAreasPesquisar() throws {
        try phoneOnly()
        try launch()
        tap("home.dock.areas", 25)
        _ = any("areas.tasks").waitForExistence(timeout: 8)
        shot("areas")
        tap("home.search")
        _ = any("search.field").waitForExistence(timeout: 8)
        shot("pesquisar")
        any("search.field").typeText("loja"); shot("pesquisar-resultado")
        app.swipeUp(); app.swipeDown(velocity: .fast); shot("pesquisar-sem-teclado")
        tap("search.close")
        tap("home.dock.you"); shot("voce")
    }

    func testFotoProjetos() throws {
        try launch(page: pad ? "agent" : nil)
        openProjects()
        shot("projetos")
        app.swipeUp(velocity: .slow); shot("projetos-rolada"); app.swipeDown()
        tap("projects.search")
        any("projects.search").typeText("lo"); shot("projetos-busca")
        any("projects.search").typeText("zzz"); shot("projetos-nada")
        tap("projects.search.clear")
        any("projects.search").typeText("\n")
        tap("projects.sort"); shot("projetos-ordenar")
    }

    func testFotoProjeto() throws {
        try launch(page: pad ? "agent" : nil)
        openProject()
        shot("projeto-tudo")
        app.swipeUp(); shot("projeto-tudo-rolada"); app.swipeDown()
        for tab in ["conversations", "tasks", "agents", "files"] { tap("projects.tab.\(tab)"); shot("projeto-\(tab)") }
        tap("projects.files.t3")
        _ = text("Vendas.pdf").waitForExistence(timeout: 8)
        shot("projeto-arquivo-aberto")
        tap("projects.files.t1"); shot("projeto-arquivo-vazio")
        tap("projects.detail.search")
        any("projects.detail.search").typeText("zzz"); shot("projeto-nada")
    }

    func testFotoProjetoCheioEVazio() throws {
        try launch(page: pad ? "agent" : nil)
        openProject("Curso novo")
        tap("projects.tab.tasks"); app.swipeUp(velocity: .slow); shot("projeto-longo-rolado")
        tap("projects.tab.conversations"); app.swipeUp(velocity: .slow); shot("projeto-conversas-rolado")
        back(); wait(1)
        app.swipeUp()
        text("Projeto vazio").tap(); wait(1); shot("projeto-vazio")
        tap("projects.tab.files"); shot("projeto-vazio-arquivos")
    }

    func testFotoSemRede() throws {
        for key in all.keys where key.contains("conversations") || key.contains("berga") || key.hasSuffix("mexerica-projects") {
            all[key] = ["offline": true]
        }
        try launch(page: pad ? "agent" : nil)
        wait(6); shot("semrede-inicio")
        guard !pad else { return }
        for tab in ["berga", "bots", "inbox", "projects"] where any("home.dock.\(tab)").exists {
            tap("home.dock.\(tab)"); wait(2); shot("semrede-\(tab)")
        }
    }

    func testFotoCarregando() throws {
        for key in all.keys where key.contains("conversations") || key.contains("berga/tower") || key.hasSuffix("mexerica-projects") {
            if var e = all[key] as? Object { e["delayMs"] = 25000; all[key] = e }
        }
        try launch(page: pad ? "agent" : nil)
        wait(5); shot("carregando-inicio")
        guard !pad else { return }
        for tab in ["bots", "inbox", "projects"] where any("home.dock.\(tab)").exists {
            tap("home.dock.\(tab)"); shot("carregando-\(tab)")
        }
    }

    func testFotoLogin() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/login-responses.json")
        app.launchArguments = ["-preview-login", "-preview-no-push", "-AppleLanguages", "(\(idioma))",
                               "-AppleLocale", idioma == "ur" ? "ur_PK" : "pt_BR",
                               "-AppleInterfaceStyle", style == "escuro" ? "Dark" : "Light"]
        if let size = env["REV_LETRA"] { app.launchArguments += ["-UIPreferredContentSizeCategoryName", size] }
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": file.path]
        app.launch()
        _ = app.buttons["login.apple"].waitForExistence(timeout: 15)
        shot("login")
    }

    // MARK: comportamento

    func testRespostaRecusadaFicaNoBerga() throws {
        try phoneOnly()
        try onlyOrder()
        let failure: Object = ["error": ["message": "Servidor fora do ar"]]
        all["POST /agent/conversations/t1/decisions/q1/answer"] = ["status": 500, "body": failure]
        try launch()
        review().tap()
        say("recusada: mostra o motivo no painel", any("inbox.failure").waitForExistence(timeout: 10))
        shot("recusada")
        app.navigationBars.buttons.matching(NSPredicate(format: "label == %@", "Fechar")).firstMatch.tap()
        say("recusada: fechar volta ao Berga", onBerga())
        shot("recusada-fechada")
    }

    func testAbrirConversaDaPendencia() throws {
        try phoneOnly()
        try onlyOrder()
        try launch()
        _ = review()
        tap("inbox.source")
        _ = app.collectionViews["chat.transcript"].waitForExistence(timeout: 12)
        wait(2)
        say("abrir a conversa fecha o painel", !app.staticTexts["inbox.title"].exists)
        shot("pendencia-abrir-conversa")
    }

    func testRespondidaEmOutroAparelho() throws {
        try phoneOnly()
        try onlyOrder()
        try launch()
        _ = review()
        respond("GET /agent/conversations?pendingDecision=true", noQuestions)
        try save()
        say("respondida fora: painel fecha", app.staticTexts["inbox.title"].waitForNonExistence(timeout: 25))
        say("respondida fora: fica no Berga", onBerga())
        say("respondida fora: nada enviado", answers().isEmpty)
        shot("respondida-fora")
    }

    func testToqueDuploERespostaLenta() throws {
        try phoneOnly()
        try onlyOrder()
        respond("POST /agent/conversations/t1/decisions/q1/answer", ["ok": true], ["delayMs": 6000])
        try launch()
        let point = review().coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        point.doubleTap()
        shot("enviando")
        point.tap()
        respond("GET /agent/conversations?pendingDecision=true", noQuestions)
        try save()
        say("lenta: painel fecha", app.staticTexts["inbox.title"].waitForNonExistence(timeout: 15))
        wait(2)
        say("toque duplo envia uma resposta (\(answers().count))", answers().count == 1)
        say("lenta: fica no Berga", onBerga())
    }

    private func lateLink(_ team: String, _ session: String) -> [String] {
        ["-open-links"] + Array(repeating: "https://example.com/x", count: 14) + ["https://web.mexerica.app/teams/\(team)/agent/\(session)"]
    }

    func testAvisoComProjetoAberto() throws {
        try phoneOnly()
        try launch(extra: lateLink(team, "t3"))
        openProject()
        shot("aviso-antes")
        let chat = app.collectionViews["chat.transcript"]
        say("aviso com projeto aberto mostra a conversa", chat.wait(for: \.isHittable, toEqual: true, timeout: 45))
        shot("aviso-depois")
    }

    func testBuscaDeTrabalhosTrocaDeEquipe() throws {
        try phoneOnly()
        try launch("berga,bots,tasks,projects,areas,you", extra: lateLink(other, "outra-1"))
        tap("home.dock.tasks", 25)
        tap("tasks.search")
        any("tasks.search").typeText("resumo\n")
        shot("equipe-antes")
        wait(34); shot("equipe-link")
        if app.navigationBars.buttons["BackButton"].firstMatch.exists { back() }
        tap("home.dock.tasks"); wait(3); shot("equipe-depois")
        let value = any("tasks.search").value as? String ?? "sem campo"
        say("busca limpa ao trocar de equipe (\(value))", value != "resumo")
        say("nada da outra equipe", !text("Preparar o resumo").exists)
    }

    func testBuscaAntesDoBerga() throws {
        try phoneOnly()
        let key = "GET /teams/\(team)/berga/capabilities"
        if var e = all[key] as? Object { e["delayMs"] = 9000; all[key] = e }
        try launch()
        tap("bots.search", 25)
        any("bots.search").typeText("est")
        wait(9)
        say("Berga atrasado nao tira da busca", (any("bots.search").value as? String) == "est" && app.keyboards.count > 0)
        shot("busca-berga-atrasado")
    }

    func testVoltarAoProjeto() throws {
        try phoneOnly()
        try launch()
        openProject()
        tap("projects.tab.conversations"); tap("projects.chat.t3")
        say("conversa do projeto abre", app.collectionViews["chat.transcript"].waitForExistence(timeout: 12))
        shot("projeto-conversa-aberta")
        back()
        say("voltar cai na mesma aba", app.buttons["projects.chat.t3"].waitForExistence(timeout: 8))
        wait(1); back(); wait(1)
        say("voltar cai na lista", any("projects.search").waitForExistence(timeout: 8))
        text("Loja virtual").tap()
        tap("projects.tab.conversations"); tap("projects.channel.grupo-loja"); wait(4)
        shot("projeto-grupo-aberto")
    }

    func testArquivosSoAoAbrirERepetir() throws {
        try phoneOnly()
        let key = "GET /agent-sessions/t3/teams/\(team)/file-transfers/downloads"
        let good = all[key]
        let failure: Object = ["error": ["message": "x"]]
        all[key] = ["status": 500, "body": failure]
        try launch()
        openProject()
        tap("projects.tab.files"); tap("projects.files.t3"); wait(2); shot("arquivo-erro")
        let retry = app.buttons["Tentar de novo"].firstMatch
        say("erro do arquivo oferece repetir", retry.exists)
        all[key] = good
        try save()
        if retry.exists { retry.tap() }
        say("repetir traz o arquivo", text("Vendas.pdf").waitForExistence(timeout: 8))
    }

    func testAberturaFria() throws {
        try phoneOnly()
        for i in 1...3 {
            let start = Date()
            try launch()
            say("abertura \(i)", app.buttons["home.dock.berga"].wait(for: \.isHittable, toEqual: true, timeout: 20))
            print("REV|abertura \(i) em \(String(format: "%.1f", Date().timeIntervalSince(start)))s|ok")
            app.terminate()
        }
    }
}
