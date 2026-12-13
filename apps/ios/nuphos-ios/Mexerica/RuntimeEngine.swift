import Foundation

extension RuntimeInstance {
    /// The last report identifies an installation even when its computer is offline.
    var engineDescription: String? {
        guard let local else { return nil }
        let name: String
        switch (provider, local.engine?.origin) {
        case (.mexericaEngine, "embedded"): name = String(localized: "Mexerica Engine — included and tested")
        case (.opencode, "external"): name = String(localized: "OpenCode — installed on this computer")
        case (.pi, "external"): name = String(localized: "Pi — installed on this computer")
        case (.opencode, _): return String(localized: "OpenCode — previous configuration")
        default: return nil
        }
        guard let version = local.engine?.version, version.utf8.count <= 64,
              version.range(of: #"\Av?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9_.+-]+)?\z"#, options: .regularExpression) != nil
        else { return name }
        return "\(name) · \(version)"
    }
}
