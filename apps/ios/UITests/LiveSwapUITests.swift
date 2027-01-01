import XCTest

/// The hands of scripts/e2e/run-live-swap-ios.ts: signs in to its server and then does what it asks,
/// one order at a time, while the server is swapped (MEP-2656). Skipped without that bench:
///
///     TEST_RUNNER_NUPHOS_SWAP_API=<its API> TEST_RUNNER_NUPHOS_SWAP_HANDS=<its orders>/<word>
///
/// Never point it at production.
final class LiveSwapUITests: XCTestCase {
    private struct Order: Decodable { let `do`: String; let text: String? }
    private struct Hello: Decodable { let email: String; let bot: String }

    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private var hands: URL!

    func testTheServerIsSwappedWhileAPersonWrites() throws {
        continueAfterFailure = false
        executionTimeAllowance = 1800
        let env = ProcessInfo.processInfo.environment
        guard let api = env["NUPHOS_SWAP_API"], let address = env["NUPHOS_SWAP_HANDS"].flatMap(URL.init(string:)) else {
            throw XCTSkip("Start run-live-swap-ios.ts and pass its two addresses")
        }
        try XCTSkipIf(api.contains("mexerica.app"), "Never against production")
        hands = address
        let hello = try JSONDecoder().decode(Hello.self, from: call("hello"))
        app.launchArguments = ["-apiBaseURL", api, "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        try signIn(hello.email)
        try open(hello.bot)
        try obey()
    }

    private func signIn(_ email: String) throws {
        let welcome = app.buttons["Sign in or create an account"]
        if welcome.waitForExistence(timeout: 20) { welcome.tap() }
        let field = app.textFields["login.email"]
        XCTAssertTrue(field.waitForExistence(timeout: 20), "No email field")
        field.tap()
        field.typeText(email)
        app.buttons["login.submit"].tap()
        let code = app.textFields["login.code"]
        XCTAssertTrue(code.waitForExistence(timeout: 20), "No code field")
        sleep(2)
        code.tap()
        code.typeText(String(decoding: try call("code"), as: UTF8.self))
    }

    private func open(_ bot: String) throws {
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", bot)).firstMatch
        let composer = app.textViews.firstMatch
        for _ in 0..<60 where !composer.exists {
            let alert = springboard.alerts.firstMatch
            if alert.exists {
                let no = alert.buttons["Don’t Allow"]
                (no.exists ? no : alert.buttons.firstMatch).tap()
            }
            for notice in ["OK", "Not now", "Got it", "Skip", "Maybe later", "Agree and continue"] where app.buttons[notice].exists {
                app.buttons[notice].firstMatch.tap()
            }
            let list = app.buttons["home.dock.bots"]
            if row.exists, row.isHittable {
                row.tap()
                _ = composer.waitForExistence(timeout: 10)
            } else if list.exists, list.isHittable { list.tap() }
            sleep(1)
        }
        // The name is also the header of the chat: a second tap on it opens the Agent's settings.
        let done = app.buttons["Done"].firstMatch
        if done.waitForExistence(timeout: 2) { done.tap() }
        try shoot("first")
        XCTAssertTrue(composer.exists, "The chat did not open: \(app.debugDescription)")
    }

    private func obey() throws {
        let composer = app.textViews.firstMatch
        let send = app.buttons["Send"].firstMatch
        var answer = ""
        while true {
            let order = try JSONDecoder().decode(Order.self, from: call("next", body: Data(answer.utf8)))
            let text = order.text ?? ""
            answer = "yes"
            switch order.do {
            case "wait": answer = ""
            case "type":
                for _ in 0..<10 where !app.keyboards.firstMatch.exists {
                    composer.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
                    _ = app.keyboards.firstMatch.waitForExistence(timeout: 2)
                }
                composer.typeText(text)
            case "send":
                // While the button does something else, such as Stop, the person waits for Send.
                if send.waitForExistence(timeout: 90), send.isEnabled { send.tap() }
            case "draft": answer = "draft " + (composer.value as? String ?? "")
            case "count":
                let shown = app.descendants(matching: .any)
                    .matching(NSPredicate(format: "elementType IN %@ AND (label CONTAINS %@ OR value CONTAINS %@)",
                                          [XCUIElement.ElementType.staticText.rawValue, XCUIElement.ElementType.textView.rawValue], text, text))
                // A text and the view around it are one message: counted by where they are.
                answer = String(Set(shown.allElementsBoundByIndex.map { Int($0.frame.midY / 8) }).count)
            case "approve":
                answer = approve() ? "yes" : "no"
            case "shot": try shoot(text)
            default: return
            }
        }
    }

    /// This app shows an Agent's approval on its Task, not in the conversation.
    private func approve() -> Bool {
        let yes = app.buttons["Approve once"].firstMatch
        let chat = app.buttons["bot-details-entry"]
        if !yes.exists, chat.exists {
            app.buttons["chat.more"].firstMatch.tap()
            let task = app.buttons.matching(NSPredicate(format: "label IN {'Job', 'Task'}")).firstMatch
            guard task.waitForExistence(timeout: 5) else { return false }
            task.tap()
        }
        let found = yes.waitForExistence(timeout: 12)
        if found {
            try? shoot("approval")
            yes.tap()
            sleep(1)
        } else { try? shoot("no-approval") }
        for _ in 0..<5 where !chat.exists {
            app.navigationBars.buttons.firstMatch.tap()
            _ = chat.waitForExistence(timeout: 3)
        }
        return found
    }

    private func shoot(_ name: String) throws {
        _ = try call("shot/\(name)", body: XCUIScreen.main.screenshot().pngRepresentation)
    }

    private func call(_ path: String, body: Data = Data()) throws -> Data {
        var request = URLRequest(url: hands.appending(path: path), timeoutInterval: 60)
        request.httpMethod = "POST"
        request.httpBody = body
        var result: Result<Data, Error> = .failure(URLError(.timedOut))
        let done = DispatchSemaphore(value: 0)
        URLSession.shared.dataTask(with: request) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if let data, status == 200 { result = .success(data) }
            else { result = .failure(error ?? NSError(domain: "bench", code: status)) }
            done.signal()
        }.resume()
        done.wait()
        return try result.get()
    }
}
