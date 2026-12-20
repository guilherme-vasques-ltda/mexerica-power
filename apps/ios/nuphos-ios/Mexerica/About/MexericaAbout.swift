import Foundation

#if canImport(UIKit)
import UIKit
#endif

enum MexericaAbout {
    static let updateLink: AboutLinkID = .iosBeta

    static func installedVersion(in bundle: Bundle = .main) -> String? {
        version(bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String)
    }

    static func version(_ value: String?) -> String? {
        guard let value, value.utf8.count <= 64,
              let range = value.range(
                of: #"^[0-9]{1,9}(?:\.[0-9]{1,9}){0,3}(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?"#,
                options: .regularExpression
              ),
              range == value.startIndex..<value.endIndex else { return nil }
        return value
    }

    @discardableResult
    static func copyVersion(_ installed: String?, write: (String) -> Bool) -> AboutCopyResult {
        guard let version = version(installed) else { return .unavailable }
        return write(version) ? .done : .failed
    }

    #if canImport(UIKit)
    @MainActor
    static func copyInstalledVersion(_ installed: String?) -> AboutCopyResult {
        copyVersion(installed) {
            UIPasteboard.general.string = $0
            return true
        }
    }
    #endif
}

enum AboutCopyResult {
    case done, unavailable, failed
}
