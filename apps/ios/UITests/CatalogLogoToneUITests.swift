import XCTest

/// A catalog logo that disappears on one theme gets a background on that theme only: white on dark, black on
/// light. The server names the theme in the logo's address; the services and logos here are fictional.
final class CatalogLogoToneUITests: XCTestCase {
    private static let team = "64b5f1c2e4b0a1d2c3e4f5a6"
    private static let logos = [("Sample Ink", "sample_ink", "&tone=dark", "#000000"),
                                ("Sample Paper", "sample_paper", "&tone=light", "#ffffff"),
                                ("Sample Blue", "sample_blue", "", "#1877f2")]
    private var live: URL!
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = URL(filePath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appending(path: "tests/fixtures/channel-responses.json")
        live = FileManager.default.temporaryDirectory.appending(path: "logo-tone-\(UUID().uuidString).json")
        var responses = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        responses["GET /teams/\(Self.team)/connectors"] = ["status": 200, "body": [String: Any]()]
        responses["GET /composio-catalog/capabilities"] = ["status": 200, "body": ["composioCatalog": true, "composioConnections": true]]
        responses["GET /teams/\(Self.team)/composio-connections"] = ["status": 200, "body": ["version": 1, "connections": [Any]()]]
        responses["GET /composio-catalog/services"] = ["status": 200, "body": ["nextCursor": NSNull(), "items": Self.logos.map { name, slug, tone, _ in
            ["slug": slug, "name": name, "description": "", "authState": "composio_managed",
             "logoUrl": "https://api.preview.invalid/composio-catalog/logos/\(slug)?v=1\(tone)"]
        }]]
        for (_, slug, _, colour) in Self.logos {
            let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"8\" fill=\"\(colour)\"/></svg>"
            responses["GET /composio-catalog/logos/\(slug)"] = ["status": 200, "headers": ["Content-Type": "image/svg+xml"],
                                                                "bodyBase64": Data(svg.utf8).base64EncodedString()]
        }
        try JSONSerialization.data(withJSONObject: responses).write(to: live)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: live) }

    func testADarkLogoHasAWhiteBackgroundOnDarkOnly() throws {
        try openConnectors(style: "Dark")
        XCTAssertTrue(waitForLogo("Sample Blue") { $0.blue > 20 }, "The logos did not load")
        XCTAssertTrue(waitForLogo("Sample Ink") { $0.white > 20 && $0.black > 20 }, "The dark logo has no white background")
        XCTAssertTrue(waitForLogo("Sample Paper") { $0.white > 20 }, "The light logo is not drawn")
        XCTAssertEqual(try colours("Sample Blue").white, 0, "A logo that is seen got a background")
        shot("logo-tone-dark")
    }

    func testALightLogoHasABlackBackgroundOnLightOnly() throws {
        try openConnectors(style: "Light")
        XCTAssertTrue(waitForLogo("Sample Blue") { $0.blue > 20 }, "The logos did not load")
        XCTAssertTrue(waitForLogo("Sample Paper") { $0.black > 20 && $0.white > 20 }, "The light logo has no black background")
        XCTAssertTrue(waitForLogo("Sample Ink") { $0.black > 20 }, "The dark logo is not drawn")
        XCTAssertEqual(try colours("Sample Blue").black, 0, "A logo that is seen got a background")
        shot("logo-tone-light")
    }

    func testLight01() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight02() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight03() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight04() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight05() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight06() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight07() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight08() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight09() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight10() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight11() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight12() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight13() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight14() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight15() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }
    func testLight16() throws { try testALightLogoHasABlackBackgroundOnLightOnly() }

    /// Home → Account → Mexerica Plugins, with only the sample services left by the search.
    private func openConnectors(style: String) throws {
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-preview-home", "-preview-no-push",
                               "-page", "agent", "-AppleInterfaceStyle", style]
        let trace = live.path + ".trace"
        app.launchEnvironment = ["NUPHOS_PREVIEW_RESPONSES": live.path, "PROVA_SVG_TRACE": trace]
        addTeardownBlock { @MainActor in
            let kept = XCTAttachment(string: (try? String(contentsOfFile: trace, encoding: .utf8)) ?? "no trace")
            kept.name = "svg-trace"
            kept.lifetime = .keepAlways
            self.add(kept)
        }
        app.launch()
        let account = app.buttons["Account"].firstMatch
        XCTAssertTrue(account.waitForExistence(timeout: 15), "The home screen has no Account")
        account.tap()
        let plugins = app.buttons["Mexerica Plugins"].firstMatch
        XCTAssertTrue(plugins.waitForExistence(timeout: 10), "Account offers no Mexerica Plugins")
        plugins.tap()
        let search = app.textFields["mexericaCatalog.search"]
        XCTAssertTrue(search.waitForExistence(timeout: 15), "Connectors shows no catalog")
        search.tap()
        search.typeText("Sample\n")
        for (name, _, _, _) in Self.logos {
            XCTAssertTrue(app.staticTexts[name].waitForExistence(timeout: 10), "\(name) is not listed")
        }
    }

    private struct Colours { var white = 0, black = 0, blue = 0 }

    private func waitForLogo(_ name: String, _ matches: (Colours) -> Bool) -> Bool {
        for _ in 0..<20 {
            if let seen = try? colours(name), matches(seen) { return true }
            usleep(500_000)
        }
        return false
    }

    /// The pure white, pure black and blue pixels where the row draws its logo: the 20 points that end 12 points
    /// before the service's name.
    private func colours(_ name: String) throws -> Colours {
        let label = app.staticTexts[name].firstMatch.frame
        let whole = try XCTUnwrap(app.screenshot().image.cgImage)
        let scale = CGFloat(whole.width) / app.frame.width
        let logo = CGRect(x: label.minX - 32, y: label.minY, width: 20, height: 32)
        let crop = try XCTUnwrap(whole.cropping(to: logo.applying(CGAffineTransform(scaleX: scale, y: scale)).integral))
        var pixels = [UInt8](repeating: 0, count: crop.width * crop.height * 4)
        let context = try XCTUnwrap(CGContext(data: &pixels, width: crop.width, height: crop.height, bitsPerComponent: 8,
                                              bytesPerRow: crop.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(crop, in: CGRect(x: 0, y: 0, width: crop.width, height: crop.height))
        var seen = Colours()
        for at in stride(from: 0, to: pixels.count, by: 4) {
            let (red, green, blue) = (pixels[at], pixels[at + 1], pixels[at + 2])
            if min(red, green, blue) > 250 { seen.white += 1 }
            if max(red, green, blue) < 5 { seen.black += 1 }
            if blue > 200, red < 100 { seen.blue += 1 }
        }
        return seen
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
