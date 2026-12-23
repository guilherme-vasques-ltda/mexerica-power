import Foundation
import Testing
import UIKit
@testable import nuphos_ios

@MainActor
enum SvgImageRenderTests {
    private static let enough = SvgImage.Limit(start: .seconds(60), answer: .seconds(30))
    private static let noAnswer = SvgImage.Limit(start: .seconds(60), answer: .zero)
    private static let noTime = SvgImage.Limit(start: .zero, answer: .zero)

    /// A catalog logo is SVG; drawn on the device it must come out with pixels in it, not blank.
    @Test static func drawsAnSvgLogo() async throws {
        let svg = Data("<svg width=\"128\" height=\"128\" viewBox=\"0 0 128 128\" xmlns=\"http://www.w3.org/2000/svg\"><rect x=\"16\" y=\"16\" width=\"96\" height=\"96\" fill=\"#d33\"/></svg>".utf8)
        let image = try await SvgImage.render(svg, side: 64)
        #expect(image.size.width > 0)
        let cg = try #require(image.cgImage)
        let data = try #require(cg.dataProvider?.data as Data?)
        #expect(data.contains { $0 != 0 })
        let center = try #require(pixel(cg, x: cg.width / 2, y: cg.height / 2))
        #expect(center.r > 150 && center.g < 100)
    }

    /// WebKit now and then never answers: past the limit the logo is tried again, and the others are still drawn,
    /// each with its own colours. The first try here has no time to answer, so every logo stalls once.
    @Test static func aStalledLogoIsDrawnAgainAndHoldsNoOther() async throws {
        async let red = SvgImage.render(square("#d33"), side: 64, limits: [noAnswer, enough])
        async let blue = SvgImage.render(square("#33d"), side: 64, limits: [noAnswer, enough])
        async let green = SvgImage.render(square("#3d3"), side: 64, limits: [noAnswer, enough])
        let centers = try await [red, blue, green].map { image in
            let cg = try #require(image.cgImage)
            return try #require(pixel(cg, x: cg.width / 2, y: cg.height / 2))
        }
        #expect(centers[0].r > 150 && centers[0].b < 100)
        #expect(centers[1].b > 150 && centers[1].r < 100)
        #expect(centers[2].g > 150 && centers[2].r < 100)
    }

    /// With every try spent, the logo fails instead of waiting for ever, and the next one is drawn.
    @Test static func aLogoThatNeverComesFailsAndTheNextIsDrawn() async throws {
        await #expect(throws: SvgImage.Failure.self) { try await SvgImage.render(square("#d33"), side: 64, limits: [noTime, noTime]) }
        let next = try await SvgImage.render(square("#33d"), side: 64, limits: [enough])
        #expect(next.size.width > 0)
    }

    private static func square(_ colour: String) -> Data {
        Data("<svg width=\"128\" height=\"128\" viewBox=\"0 0 128 128\" xmlns=\"http://www.w3.org/2000/svg\"><rect x=\"16\" y=\"16\" width=\"96\" height=\"96\" fill=\"\(colour)\"/></svg>".utf8)
    }

    private static func pixel(_ cg: CGImage, x: Int, y: Int) -> (r: Int, g: Int, b: Int)? {
        var bytes = [UInt8](repeating: 0, count: 4)
        guard let context = CGContext(data: &bytes, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        context.draw(cg, in: CGRect(x: -x, y: -(cg.height - 1 - y), width: cg.width, height: cg.height))
        return (Int(bytes[0]), Int(bytes[1]), Int(bytes[2]))
    }
}
