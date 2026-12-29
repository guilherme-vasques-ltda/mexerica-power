// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import XCTest

final class BotLiveRelayUITests: XCTestCase {
    private struct Bot {
        let id: String
        let name: String
        let message: String
        let capture: String
    }

    private struct RelayState: Decodable {
        struct Call: Decodable {
            let sessionId: String
            let upgraded: Bool
            let ready: Bool
            let closed: Bool
        }

        struct Reads: Decodable {
            let channel: Int?
            let members: Int?
            let bot: Int?
        }

        let calls: [Call]
        let rejects: [String]
        let reads: [String: Reads]
        let voiceOffer: Int
        let voiceKeys: Int
    }

    private let bots = [
        Bot(id: "relay-fixture-iris", name: "Bot Íris", message: "Este é o chat da Íris.", capture: "iris"),
        Bot(id: "relay-fixture-jasmim", name: "Bot Jasmim", message: "Este é o chat do Jasmim.", capture: "jasmim"),
    ]

    @MainActor
    func testTwoBotsInLightAppearance() async throws { try await checkCalls(dark: false) }

    @MainActor
    func testTwoBotsInDarkAppearance() async throws { try await checkCalls(dark: true) }

    @MainActor
    private func checkCalls(dark: Bool) async throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("The relay fixture is available only on the simulator.")
        #else
        continueAfterFailure = false
        guard let setting = ProcessInfo.processInfo.environment["NUPHOS_BOT_CALL_ORIGIN"] else {
            throw XCTSkip("Start the loopback bot-live-relay fixture and pass NUPHOS_BOT_CALL_ORIGIN to the runner.")
        }
        let origin = try XCTUnwrap(URL(string: setting))
        let valid = origin.scheme == "http" && origin.host == "127.0.0.1"
            && origin.port != nil && (origin.path.isEmpty || origin.path == "/")
            && origin.query == nil && origin.fragment == nil && origin.user == nil && origin.password == nil
        guard valid else {
            return XCTFail("The relay fixture must be a dynamic IPv4 loopback origin.")
        }
        let reverse = ProcessInfo.processInfo.environment["NUPHOS_BOT_CALL_ORDER"] == "jasmim-first"
        let runBots = reverse ? Array(bots.reversed()) : bots
        let oracle = origin.appending(path: "__bot_call")
        let reset = reverse ? oracle.appending(path: "jasmim-first") : oracle
        _ = try await response(reset, method: "POST")

        let device = XCUIDevice.shared
        let previous = device.appearance
        device.appearance = dark ? .dark : .light
        defer { device.appearance = previous }
        let appearance = dark ? "escuro" : "claro"
        let preview = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/berga-responses.json")
        let app = XCUIApplication()
        app.launchArguments = ["-preview-home", "-preview-no-push", "-page", "chats",
                               "-apiBaseURL", origin.absoluteString, "-AppleLanguages", "(pt-BR)",
                               "-AppleLocale", "pt_BR", "-AppleInterfaceStyle", dark ? "Dark" : "Light"]
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": preview.path]
        app.launch()
        defer { app.terminate() }

        var expected: [String] = []
        let originalCall = app.buttons["Ligar para o Agente"]
        let hangUp = app.buttons["Desligar"]
        let close = app.buttons["Fechar"]
        let connecting = app.staticTexts["Conectando…"]
        let listening = app.staticTexts["Ouvindo"]
        let noAudio = app.staticTexts["Não foi possível abrir o microfone."]
        for bot in runBots {
            open(bot.name, in: app)
            let post = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", bot.message)).firstMatch
            XCTAssertTrue(post.waitForExistence(timeout: 12), "Wrong direct chat opened.")
            let appeared = originalCall.waitForExistence(timeout: 10)
            let call = app.buttons["Ligar para o Agente"]
            let freshExists = call.exists
            let originalExists = originalCall.exists
            guard appeared, freshExists, originalExists else {
                try? shot(app, "\(bot.capture)-botao-ausente-\(appearance)")
                let status = try? await ledger(oracle)
                let reads = status?.reads[bot.id]
                let mic = app.buttons["Entrada por voz"].firstMatch.exists
                let taskMenu = app.descendants(matching: .any)["chat.more"].firstMatch.exists
                let details = """
                Call button did not stabilize in \(bot.name), position \(expected.count + 1).
                Original query appeared in time: \(appeared); original now: \(originalExists); fresh by label now: \(freshExists).
                Composer microphone: \(mic); Bot Task menu: \(taskMenu).
                Fixture responses: chat=\(reads?.channel ?? 0), members=\(reads?.members ?? 0), Bot=\(reads?.bot ?? 0), \
                voice offer=\(status?.voiceOffer ?? 0), key metadata=\(status?.voiceKeys ?? 0).
                """
                let attachment = XCTAttachment(string: details)
                attachment.name = "\(bot.capture)-diagnostico-\(appearance)"
                attachment.lifetime = .keepAlways
                add(attachment)
                XCTAssertEqual(originalExists, freshExists, "The reused and fresh button queries disagree.")
                return XCTFail(details)
            }
            XCTAssertTrue(call.isHittable && call.isEnabled)
            let before = try await ledger(oracle)
            XCTAssertEqual(before.calls.map(\.sessionId), expected, "The app reserved a call before the tap.")
            XCTAssertTrue(before.rejects.isEmpty)
            try shot(app, "\(bot.capture)-1a1-ativo-\(appearance)")
            call.tap()
            XCTAssertTrue(hangUp.waitForExistence(timeout: 10), "Tap did not open the call. Grant the simulator app microphone access first.")
            XCTAssertTrue(connecting.waitForExistence(timeout: 5))
            XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label == %@", bot.name)).firstMatch.exists)
            if post.exists { XCTAssertFalse(post.isHittable) }

            expected.append(bot.id)
            let upgraded = try await waitForRelay(oracle, count: expected.count, ready: false)
            XCTAssertEqual(upgraded.calls.map(\.sessionId), expected, "Reservation targeted the wrong Bot session.")
            XCTAssertTrue(upgraded.calls.last?.upgraded == true, "The reserved call's socket did not open.")
            try shot(app, "\(bot.capture)-ligacao-\(appearance)")

            _ = try await response(oracle.appending(path: "ready"), method: "POST")
            let ready = try await waitForRelay(oracle, count: expected.count, ready: true)
            XCTAssertEqual(ready.calls.map(\.sessionId), expected, "Ready belonged to the wrong call.")
            XCTAssertTrue(ready.calls.last?.ready == true)
            let afterReady = app.staticTexts.matching(NSPredicate(
                format: "label == %@ OR label == %@", "Ouvindo", "Não foi possível abrir o microfone."
            )).firstMatch
            XCTAssertTrue(afterReady.waitForExistence(timeout: 10), "The client did not process ready.")
            if listening.exists {
                hangUp.tap()
            } else {
                XCTAssertTrue(noAudio.exists, "Only a simulator audio setup failure is accepted after ready.")
                XCTAssertTrue(close.exists)
                close.tap()
            }
            XCTAssertTrue(post.waitForExistence(timeout: 10), "The call did not return to the same direct chat.")
            XCTAssertTrue(call.waitForExistence(timeout: 5))
            XCTAssertTrue(call.isHittable)
            let closed = try await waitForRelay(oracle, count: expected.count, ready: true, closed: true)
            XCTAssertTrue(closed.calls.last?.closed == true, "The call's socket stayed open after closing the screen.")
            app.navigationBars.buttons["BackButton"].tap()
        }
        let final = try await ledger(oracle)
        XCTAssertEqual(final.calls.map(\.sessionId), runBots.map(\.id))
        XCTAssertTrue(final.calls.allSatisfy { $0.upgraded && $0.ready && $0.closed })
        XCTAssertTrue(final.rejects.isEmpty)
        #endif
    }

    @MainActor
    private func open(_ name: String, in app: XCUIApplication) {
        let label = NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, name + ",")
        let button = app.buttons.matching(label).firstMatch
        let row = button.waitForExistence(timeout: 4) ? button : app.staticTexts.matching(label).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        row.tap()
    }

    private func response(_ url: URL, method: String = "GET") async throws -> Data {
        var request = URLRequest(url: url, timeoutInterval: 3)
        request.httpMethod = method
        let (data, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200, "Relay fixture is not ready.")
        return data
    }

    private func ledger(_ url: URL) async throws -> RelayState {
        try await JSONDecoder().decode(RelayState.self, from: response(url))
    }

    private func waitForRelay(_ url: URL, count: Int, ready: Bool, closed: Bool = false) async throws -> RelayState {
        let deadline = ContinuousClock.now + .seconds(6)
        var status = try await ledger(url)
        while ContinuousClock.now < deadline, status.rejects.isEmpty {
            if status.calls.count >= count {
                let call = status.calls[count - 1]
                if call.upgraded && (!ready || call.ready) && (!closed || call.closed) { return status }
            }
            try await Task.sleep(for: .milliseconds(150))
            status = try await ledger(url)
        }
        XCTAssertTrue(status.rejects.isEmpty, "Relay refused the reservation or socket (\(status.rejects)).")
        return status
    }

    @MainActor
    private func shot(_ app: XCUIApplication, _ name: String) throws {
        let screenshot = app.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] {
            let folder = URL(filePath: dir)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try screenshot.pngRepresentation.write(to: folder.appending(path: "\(name).png"))
        }
    }
}
