import Foundation

enum RuntimeEngine {
    static let enabled = false

    static func offered(_ data: Data?) -> Bool {
        struct Offer: Decodable { let mexericaEngine: Int }
        guard let data else { return false }
        return (try? JSONDecoder().decode(Offer.self, from: data).mexericaEngine) == 1
    }
}

extension RuntimeInstance {
    func catalogEntry(offered: Bool) -> Self? {
        guard offered || provider != .mexericaEngine else { return nil }
        var entry = self
        if !offered {
            entry.local?.engine = nil
        } else if provider == .opencode && local?.engine == nil {
            entry.local?.engine = .init(origin: "legacy", version: nil)
        }
        return entry
    }

    /// The last report identifies an installation even when its computer is offline.
    var engineDescription: String? {
        guard let local else { return nil }
        let name: String
        switch (provider, local.engine?.origin) {
        case (.mexericaEngine, "embedded"): name = String(localized: "Mexerica Engine — included and tested")
        case (.opencode, "external"): name = String(localized: "OpenCode — installed on this computer")
        case (.pi, "external"): name = String(localized: "Pi — installed on this computer")
        case (.opencode, "legacy"): return String(localized: "OpenCode — previous configuration")
        default: return nil
        }
        guard let version = local.engine?.version, version.utf8.count <= 64,
              version.range(of: #"\Av?[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9_.+-]+)?\z"#, options: .regularExpression) != nil
        else { return name }
        return "\(name) · \(version)"
    }
}
