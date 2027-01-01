import Foundation

/// How the iPhone and iPad show another company's AI or service: the brand's own icon, `brand-<id>` in
/// `Assets.xcassets/Brands`, else an icon of ours for the kind of service. Deleting a brand's image brings
/// ours back for that brand; `BotAvatars.brandLogos` does it for all of them.
enum ServiceMarks {
    enum Kind: String, CaseIterable, Sendable {
        case ai, mail, chat, social, calendar, tasks, code, notes, files, design, cloud, monitor, network, shield
        case sales, finance, media, research, maps, computer, plugin, table, slides, document

        /// The image in the asset catalog, always one of ours.
        var asset: String {
            switch self {
            case .mail: "mx-mail"
            case .chat: "mx-chat"
            case .calendar: "mx-calendar"
            case .tasks: "mx-tasks"
            case .notes: "mx-notes"
            case .files: "mx-drive"
            case .research: "mx-search"
            case .computer: "mx-computer"
            case .plugin: "mx-plugins"
            default: "mx-kind-\(rawValue)"
            }
        }
    }

    private static let services: [Kind: [String]] = [
        .ai: ["claude", "openai", "grok", "antigravity", "opencode", "deepseek", "hermes", "pi", "cursor", "codebuddy",
              "maritaca", "openrouter", "minimax", "fireworks", "kimi", "glm"],
        .mail: ["gmail", "resend", "outlook"],
        .chat: ["slack", "discord", "microsoft_teams"],
        .social: ["instagram", "otto", "conty", "metaads"],
        .calendar: ["google-calendar", "googlecalendar", "granola", "cal", "microsoft_bookings"],
        .tasks: ["linear", "jira", "trello", "asana", "basecamp", "monday", "harvest", "microsoft_todo", "microsoft_planner"],
        .code: ["github", "gitlab", "bitbucket", "sonarqube", "zoho_bugtracker"],
        .notes: ["notion", "confluence", "tally", "googlesheets", "plaud", "onenote", "zoho_survey"],
        .files: ["google-drive", "googledrive", "dropbox", "one_drive", "box", "share_point", "sharepoint"],
        .design: ["figma", "canva"],
        .cloud: ["aws", "gcp", "azure", "cloudflare", "linode", "hetzner", "tencent", "aliyun", "volcengine", "huawei", "zeabur",
                 "supabase", "vercel", "kubernetes", "upstash", "clerk", "neon", "r2", "b2", "bunny", "mamute", "microsoft_fabric"],
        .monitor: ["betterstack", "uptime-kuma", "sentry", "posthog", "grafana"],
        .network: ["tailscale"],
        .shield: ["vanta", "secureframe"],
        .sales: ["titanos", "helium10", "junglescout", "bling", "mailchimp", "beehiiv", "hubspot", "salesforce", "dynamics365"],
        .finance: ["visor", "dinzo", "blackbaud", "microsoft_power_bi"],
        .media: ["higgsfield", "zoom", "webex", "zoho_meeting"],
        .maps: ["google_maps"],
        .table: ["excel"],
        .slides: ["microsoft_powerpoint"],
        .document: ["microsoft", "microsoft_365", "microsoft_word"],
        .research: ["himetrica", "rankagents", "monid", "treg"],
    ]
    private static let kinds = Dictionary(uniqueKeysWithValues: services.flatMap { kind, ids in ids.map { ($0, kind) } })

    /// Services that show the icon of another id.
    private static let sameBrand = ["r2": "cloudflare", "googledrive": "google-drive", "googlecalendar": "google-calendar"]

    /// Brands whose rules ask for permission first, and the four last, whose current icon the catalog does not
    /// have. They show our icon: no image of theirs is in the app, and the catalog's is not drawn.
    static let askFirst: Set = ["asana", "aws", "azure", "canva", "claude", "cloudflare", "discord", "gitlab", "grafana",
                                "hubspot", "huawei", "linode", "metaads", "notion", "salesforce", "slack", "vanta", "webex", "zoom",
                                "microsoft", "outlook", "excel", "one_drive", "onenote", "share_point", "sharepoint", "dynamics365",
                                "blackbaud", "zoho_bugtracker", "zoho_meeting", "zoho_survey"]
    private static let otherNames = ["amazon": "aws", "amazonaws": "aws", "anthropic": "claude", "discordbot": "discord", "slackbot": "slack"]

    /// By the catalog's names too, such as `slackbot` and `cloudflare_api_key`.
    static func needsPermission(_ name: String) -> Bool {
        let id = id(name).lowercased()
        let first = id.split(whereSeparator: { "_-".contains($0) }).first.map(String.init) ?? id
        return askFirst.contains(id) || askFirst.contains(sameBrand[id] ?? otherNames[first] ?? first)
    }

    /// The service's id in the `logo` and `asset` names the models carry, such as `logo-official-trello`.
    static func id(_ name: String) -> String {
        for prefix in ["logo-official-", "logo-", "connect-ai-", "connect-storage-"] where name.hasPrefix(prefix) {
            return String(name.dropFirst(prefix.count))
        }
        return name
    }

    /// Nil for a service with no kind of its own, which shows the plugin icon.
    static func known(_ name: String) -> Kind? { kinds[id(name)] }

    /// The brand's image in the asset catalog, when the app has one.
    static func brandAsset(_ name: String) -> String {
        let id = id(name)
        return "brand-\(sameBrand[id] ?? id)"
    }
}
