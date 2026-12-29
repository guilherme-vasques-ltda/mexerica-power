// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import XCTest
import UIKit

/// Exercises the production parser/assets/bitmap renderer without delivering a notification.
final class NotificationAvatarUITests: XCTestCase {
    func testLegacyAndUnknownPayloadsNeverInventIdentity() {
        XCTAssertNil(BotAvatars.notificationPNG(avatar: "99-custom"))
        XCTAssertNil(BotAvatars.notificationPNG(avatar: nil))
    }

    func testATaskKeepsTheAppIcon() {
        XCTAssertNil(BotAvatars.notificationIdentity(["agentIdentity": ["isBot": false, "avatar": "berga", "provider": "codex"]]))
    }

    func testPickedBackgroundSitsBehindTheFace() throws {
        let plain = try XCTUnwrap(BotAvatars.notificationPNG(avatar: "berga"))
        let mint = try XCTUnwrap(BotAvatars.notificationPNG(avatar: "berga", background: "mint"))
        XCTAssertNotEqual(plain, mint)
        XCTAssertEqual(plain, BotAvatars.notificationPNG(avatar: "berga", background: "future-tint"))
        XCTAssertEqual(plain, BotAvatars.notificationPNG(avatar: "berga", background: "none"))
        for (png, name) in [(mint, "mint"), (plain, "none")] {
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = "notification-ada-\(name)"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }

    /// A Bot with no tint picked sits on an opaque white disc, never a see-through one.
    func testNoTintIsAWhiteDisc() throws {
        let png = try XCTUnwrap(BotAvatars.notificationPNG(avatar: "berga"))
        let image = try XCTUnwrap(UIImage(data: png)?.cgImage)
        var pixel = [UInt8](repeating: 0, count: 4)
        let context = try XCTUnwrap(CGContext(data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                              space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        // Just inside the disc's top-left edge, clear of the character: shift the image so that point lands on the 1x1 context.
        let x = image.width * 20 / 120, y = image.height * 20 / 120
        context.draw(image, in: CGRect(x: -x, y: -(image.height - 1 - y), width: image.width, height: image.height))
        XCTAssertEqual(pixel, [255, 255, 255, 255])
    }

    func testAFaceIsTheSameWhateverTheAI() throws {
        let plain = try XCTUnwrap(BotAvatars.notificationPNG(avatar: "berga"))
        for provider in ["claude-code", "codex", "grok", "antigravity", "opencode"] {
            let identity = try XCTUnwrap(BotAvatars.notificationIdentity(["agentIdentity": ["isBot": true, "avatar": "berga", "provider": provider]]))
            XCTAssertEqual(BotAvatars.notificationPNG(avatar: identity.avatar), plain, "\(provider) left a mark on the face")
        }
        XCTAssertNotEqual(plain, BotAvatars.notificationPNG(avatar: "codaba"))
        let attachment = XCTAttachment(data: plain, uniformTypeIdentifier: "public.png")
        attachment.name = "notification-face"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
