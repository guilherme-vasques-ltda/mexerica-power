import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum ServiceMarksTests {
    static func main() {
        let runtimes = ["claude-code", "codex", "grok", "antigravity", "opencode", "dsh", "hermes", "pi", "cursor", "codebuddy",
                        "maritaca", "openrouter", "minimax"].compactMap(BotAvatars.runtimeLogo)
        let cards = ConnectAiCards.cards.compactMap(\.asset)
        for name in runtimes + cards { check(ServiceMarks.known(name) == .ai, "\(name) shows the AI icon") }
        let storage = ["aws", "b2", "bunny", "mamute", "r2"].map { "connect-storage-" + $0 }
        let services = Connector.all.map(\.logo) + MexericaOfficialMcp.known.map(\.logo) + storage
            + ["logo-gmail", "logo-instagram", "logo-linear", "logo-google-calendar", "logo-google-drive"]
        for name in services { check(ServiceMarks.known(name) != nil, "\(name) has a kind") }
        check(ServiceMarks.known("logo-future") == nil, "an unknown service has none")

        check(ServiceMarks.initial("logo-official-trello") == "T" && ServiceMarks.initial("connect-ai-kimi") == "K", "the name's first letter")
        check(ServiceMarks.initial("logo-openai") == "C", "Codex is read as Codex")
        check(ServiceMarks.initial("Zoom") == "Z", "a catalog service goes by its name")
        check(ServiceMarks.tint("logo-trello", of: 8) == ServiceMarks.tint("logo-official-trello", of: 8), "one tint per service")

        let catalogs = ["nuphos-ios/Assets.xcassets", "BotAvatars/BotAvatars.xcassets", "NuphosWidgets/Assets.xcassets"]
        let images = catalogs.flatMap { catalog in
            (FileManager.default.enumerator(atPath: catalog)?.allObjects as? [String] ?? []).filter { $0.hasSuffix(".imageset") }
                .map { ($0 as NSString).lastPathComponent }
        }
        check(images.count > 100, "the catalogs are read")
        for prefix in ["logo-", "connect-ai-", "connect-storage-", "InstaBox"] {
            check(!images.contains { $0.hasPrefix(prefix) }, "no logo of another company ships: \(prefix)")
        }
        for kind in ServiceMarks.Kind.allCases { check(images.contains(kind.asset + ".imageset"), "\(kind.asset) is in the app") }
        print("ServiceMarksTests passed")
    }
}
