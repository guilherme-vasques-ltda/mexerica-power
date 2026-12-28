import Foundation
import SwiftUI
import Testing
import UIKit
@testable import nuphos_ios

/// The card of the car's call, drawn as CarPlay sizes it. With `NUPHOS_SHOTS` its pictures are kept.
@MainActor
struct CallCardTests {
    private func draw(_ name: String, _ state: CallActivityAttributes.ContentState, small: Bool) throws {
        let call = CallActivityAttributes(name: "Finance Bot", icon: nil)
        let card = CallCard(call: call, state: state, small: small).frame(width: small ? 170 : 360).background(.black)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        let image = try #require(renderer.uiImage)
        // The Dashboard's card is short: name, what waits and the time still fit.
        if small { #expect(image.size.height <= 80, "\(name): \(image.size.height)") }
        guard let folder = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] else { return }
        try image.pngData()?.write(to: URL(fileURLWithPath: folder).appendingPathComponent("call-card-\(name).png"))
    }

    @Test func fitsEveryState() throws {
        let since = Date.now.addingTimeInterval(-42)
        try draw("connecting", .init(), small: true)
        try draw("live", .init(since: since), small: true)
        try draw("waiting", .init(since: since, waiting: 1), small: true)
        try draw("lock-screen", .init(since: since, waiting: 1), small: false)
    }
}
