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

        let catalogs = ["nuphos-ios/Assets.xcassets", "BotAvatars/BotAvatars.xcassets", "NuphosWidgets/Assets.xcassets"]
        let images = catalogs.flatMap { catalog in
            (FileManager.default.enumerator(atPath: catalog)?.allObjects as? [String] ?? []).filter { $0.hasSuffix(".imageset") }
                .map { ($0 as NSString).lastPathComponent }
        }
        check(images.count > 100, "the catalogs are read")
        for name in runtimes + cards + services {
            check(images.contains(ServiceMarks.brandAsset(name) + ".imageset") == !ServiceMarks.needsPermission(name),
                  "\(name) has its brand's icon only where the brand allows it")
        }
        for id in ServiceMarks.askFirst {
            for prefix in ["brand-", "logo-", "logo-official-", "connect-ai-", "connect-storage-"] {
                check(!images.contains(prefix + id + ".imageset"), "\(prefix)\(id) is not in the app")
            }
            check(ServiceMarks.known(id) != nil, "\(id) shows an icon of ours")
        }
        for slug in ["slackbot", "discordbot", "cloudflare_api_key", "azure_devops", "amazon_connect", "notion_mcp", "canva", "connect-storage-r2",
                     "microsoft_teams", "microsoft_word", "one_drive", "sharepoint_graph", "hubspot", "zoom", "salesforce_agentforce", "zoho_survey"] {
            check(ServiceMarks.needsPermission(slug), "\(slug) goes by its brand")
        }
        for slug in ["canvas", "google-calendar", "stripe", "zoominfo", "zoho_mail", "metabase", "alpha_vantage", "vantage_mcp"] {
            check(!ServiceMarks.needsPermission(slug), "\(slug) is another brand")
        }
        check(ServiceMarks.known("outlook") == .mail && ServiceMarks.known("microsoft_teams") == .chat && ServiceMarks.known("excel") == .table
              && ServiceMarks.known("microsoft_powerpoint") == .slides, "a Microsoft service shows what it is for")
        for slug in ["harvest", "google_maps"] { check(images.contains(ServiceMarks.brandAsset(slug) + ".imageset"), "\(slug) has its current icon") }
        check(BotAvatars.runtimeMark("claude-code") == "mx-kind-ai" && BotAvatars.runtimeMark("codex") == "logo-openai"
              && BotAvatars.runtimeMark("future") == nil, "the mark on a face")
        check(ServiceMarks.brandAsset("logo-official-trello") == ServiceMarks.brandAsset("logo-trello"), "one icon per brand")
        check(ServiceMarks.brandAsset("connect-storage-r2") == "brand-cloudflare", "R2 is Cloudflare's")
        for kind in ServiceMarks.Kind.allCases { check(images.contains(kind.asset + ".imageset"), "\(kind.asset) is in the app") }
        print("ServiceMarksTests passed")
    }
}
