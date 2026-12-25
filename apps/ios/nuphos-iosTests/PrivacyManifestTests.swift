import Foundation
import Testing

/// The App Store does not accept an app that uses these APIs without saying why, in each bundle.
struct PrivacyManifestTests {
    @Test func everyBundleSaysWhyItUsesTheAPIsAppleAsksAbout() throws {
        let app = Bundle.main.bundleURL
        let plugIns = try #require(Bundle.main.builtInPlugInsURL)
        let extensions = try FileManager.default.contentsOfDirectory(at: plugIns, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "appex" }
        #expect(extensions.count == 3)
        for bundle in [app] + extensions {
            let file = bundle.appending(path: "PrivacyInfo.xcprivacy")
            let manifest = try #require(NSDictionary(contentsOf: file), "\(bundle.lastPathComponent)")
            #expect(manifest["NSPrivacyTracking"] as? Bool == false)
            let uses = try #require(manifest["NSPrivacyAccessedAPITypes"] as? [[String: Any]])
            let reasons = Dictionary(uniqueKeysWithValues: uses.compactMap { use -> (String, [String])? in
                guard let type = use["NSPrivacyAccessedAPIType"] as? String,
                      let reasons = use["NSPrivacyAccessedAPITypeReasons"] as? [String] else { return nil }
                return (type.replacingOccurrences(of: "NSPrivacyAccessedAPICategory", with: ""), reasons)
            })
            #expect(reasons == [
                "UserDefaults": ["CA92.1", "1C8F.1"],
                "SystemBootTime": ["35F9.1"],
                "FileTimestamp": ["C617.1"],
                "ActiveKeyboards": ["54BD.1"],
            ], "\(bundle.lastPathComponent)")
        }
    }
}
