import Foundation
import Testing

/// Proof only: what the built app declares about location.
struct ProvaSemLugaresTests {
    @Test func theBuiltAppNeverAsksForAlways() throws {
        let app = Bundle.main
        let info = try #require(app.infoDictionary)
        #expect(app.bundleIdentifier?.isEmpty == false && app.bundlePath.hasSuffix(".app"))
        let keys = info.keys.filter { $0.hasPrefix("NSLocation") }.sorted()
        print("PROVA app \(app.bundlePath.split(separator: "/").last ?? "") location keys \(keys) background \(info["UIBackgroundModes"] ?? "none")")
        #expect(keys == ["NSLocationWhenInUseUsageDescription"])
        #expect(info["UIBackgroundModes"] as? [String] == ["audio"])
        var languages = 0
        for folder in app.localizations {
            guard let url = app.url(forResource: "InfoPlist", withExtension: "strings", subdirectory: nil, localization: folder),
                  let texts = NSDictionary(contentsOf: url) as? [String: String] else { continue }
            languages += 1
            #expect(!texts.keys.contains { $0.contains("Always") }, "\(folder)")
        }
        print("PROVA InfoPlist.strings read in \(languages) languages")
        #expect(languages >= 20)
        var binaries = 0
        for case let file as URL in FileManager.default.enumerator(at: app.bundleURL, includingPropertiesForKeys: nil)! {
            let name = file.lastPathComponent
            guard !file.path.contains(".xctest"), name == app.executableURL?.lastPathComponent || name.hasSuffix(".debug.dylib") else { continue }
            let data = try Data(contentsOf: file, options: .mappedIfSafe)
            binaries += 1
            print("PROVA \(name) \(data.count) bytes, requestAlways: \(data.range(of: Data("requestAlwaysAuthorization".utf8)) != nil), requestWhenInUse: \(data.range(of: Data("requestWhenInUseAuthorization".utf8)) != nil)")
            #expect(data.range(of: Data("requestAlwaysAuthorization".utf8)) == nil)
        }
        #expect(binaries > 0)
    }
}
