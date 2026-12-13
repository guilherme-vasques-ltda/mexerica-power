import Foundation
import Testing
import UIKit
@testable import nuphos_ios

@MainActor
enum SvgImageRenderTests {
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

    private static func pixel(_ cg: CGImage, x: Int, y: Int) -> (r: Int, g: Int, b: Int)? {
        var bytes = [UInt8](repeating: 0, count: 4)
        guard let context = CGContext(data: &bytes, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        context.draw(cg, in: CGRect(x: -x, y: -(cg.height - 1 - y), width: cg.width, height: cg.height))
        return (Int(bytes[0]), Int(bytes[1]), Int(bytes[2]))
    }
}
