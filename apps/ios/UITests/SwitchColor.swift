import XCTest

extension XCUIElement {
    /// A switch that is on is green: with the text's color, in dark, its white knob cannot be told apart.
    func assertSwitchIsGreen(dark: Bool, file: StaticString = #filePath, line: UInt = #line) throws {
        let green = dark ? [0x8C, 0xC5, 0x6E] : [0x3A, 0x70, 0x23]
        let image = try XCTUnwrap(screenshot().image.cgImage)
        let context = try XCTUnwrap(CGContext(
            data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4,
            space: XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let bytes = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
        let painted = (0..<image.width * image.height).filter { pixel in
            (0..<3).allSatisfy { abs(Int(bytes[pixel * 4 + $0]) - green[$0]) <= 16 }
        }.count
        XCTAssertGreaterThan(painted, 400, "The switch that is on is not green", file: file, line: line)
    }
}
