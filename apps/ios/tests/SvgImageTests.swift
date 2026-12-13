import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
struct SvgImageTests {
    static func main() {
        let svg = Data("<svg width=\"128\" height=\"128\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M0 0h1\"/></svg>".utf8)
        let prolog = Data("<?xml version=\"1.0\"?>\n<!-- logo -->\n<SVG viewBox=\"0 0 1 1\"></SVG>".utf8)
        check(SvgImage.isSvg(svg), "a plain svg is an svg")
        check(SvgImage.isSvg(prolog), "an svg after an xml prolog, in capitals, is an svg")
        check(!SvgImage.isSvg(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])), "a png is not an svg")
        check(!SvgImage.isSvg(Data("<html><body>nope</body></html>".utf8)), "a page is not an svg")
        check(!SvgImage.isSvg(Data()), "nothing is not an svg")

        let page = SvgImage.page(for: svg, side: 256)
        check(page.contains("data:image/svg+xml;base64,\(svg.base64EncodedString())"), "the page holds the bytes inline")
        check(!page.contains("<script"), "the page runs no script")
        check(!page.contains("http"), "the page names no address")
        print("ok")
    }
}
