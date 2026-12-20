import Foundation

@main
struct MexericaAboutTests {
    static func main() {
        var copied: [String] = []
        let write: (String) -> Bool = {
            copied.append($0)
            return true
        }
        precondition(MexericaAbout.copyVersion("0.75.0", write: write) == .done)
        for invalid in [nil, "", "0.75.0\n", "0.75.0+build", "0.75.0 user", "1.2.3.4.5"] {
            precondition(MexericaAbout.copyVersion(invalid, write: write) == .unavailable)
        }
        precondition(copied == ["0.75.0"])
        precondition(MexericaAbout.copyVersion("0.75.0", write: { _ in false }) == .failed)
        precondition(MexericaAbout.version("0.75.0-rc.1") == "0.75.0-rc.1")
        precondition(MexericaAbout.version("1-" + String(repeating: "a", count: 63)) == nil)

        let spanish = AboutLinks.forLocale("es-AR")
        let docs = spanish.first { $0.id == .documentation }
        let beta = spanish.first { $0.id == MexericaAbout.updateLink }
        precondition(docs?.url.absoluteString == "https://docs.mexerica.app/es-ar/introduction")
        precondition(beta?.url.absoluteString == "https://mexerica.app/es/download/#iphone")
        precondition(spanish.filter { $0.group == .downloads }.map(\.id) == [.desktopDownload, .iosBeta, .chromeStore])
        let fallback = AboutLinks.forLocale("zh-Hant").first { $0.id == .documentation }
        precondition(fallback?.url.absoluteString == "https://docs.mexerica.app/en/introduction")
        let urdu = AboutLinks.forLocale("ur").first { $0.id == .documentation }
        precondition(urdu?.url.absoluteString == "https://docs.mexerica.app/ur/introduction")

        print("Mexerica About tests passed")
    }
}
