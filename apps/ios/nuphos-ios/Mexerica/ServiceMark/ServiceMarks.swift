import Foundation

/// What stands for another company's AI or service on the iPhone and iPad: an icon of ours for the kind of
/// service, or its name's first letter. No company's logo ships in the app; the name is written beside it.
enum ServiceMarks {
    enum Kind: String, CaseIterable, Sendable {
        case ai, mail, chat, social, calendar, tasks, code, notes, files, design, cloud, monitor, network, shield
        case sales, finance, media, research, maps, computer, plugin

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
        .mail: ["gmail", "resend"],
        .chat: ["slack", "discord"],
        .social: ["instagram", "otto", "conty"],
        .calendar: ["google-calendar", "granola", "cal"],
        .tasks: ["linear", "jira", "trello", "asana", "basecamp", "monday"],
        .code: ["github", "gitlab", "bitbucket", "sonarqube"],
        .notes: ["notion", "confluence", "tally", "googlesheets", "plaud"],
        .files: ["google-drive", "googledrive", "dropbox", "one_drive", "box"],
        .design: ["figma", "canva"],
        .cloud: ["aws", "gcp", "azure", "cloudflare", "linode", "hetzner", "tencent", "aliyun", "volcengine", "huawei", "zeabur",
                 "supabase", "vercel", "kubernetes", "upstash", "clerk", "neon", "r2", "b2", "bunny", "mamute"],
        .monitor: ["betterstack", "uptime-kuma", "sentry", "posthog", "grafana"],
        .network: ["tailscale"],
        .shield: ["vanta", "secureframe"],
        .sales: ["titanos", "helium10", "junglescout", "bling", "mailchimp", "beehiiv"],
        .finance: ["visor", "dinzo"],
        .media: ["higgsfield"],
        .research: ["himetrica", "rankagents", "monid", "treg"],
    ]
    private static let kinds = Dictionary(uniqueKeysWithValues: services.flatMap { kind, ids in ids.map { ($0, kind) } })

    /// Services known by another name than the one their id starts with.
    private static let initials = ["openai": "C", "kubernetes": "C", "r2": "C"]

    /// The service's id in the `logo` and `asset` names the models carry, such as `logo-official-trello`.
    static func id(_ name: String) -> String {
        for prefix in ["logo-official-", "logo-", "connect-ai-", "connect-storage-"] where name.hasPrefix(prefix) {
            return String(name.dropFirst(prefix.count))
        }
        return name
    }

    /// Nil for a service with no kind of its own, which shows the plugin icon.
    static func known(_ name: String) -> Kind? { kinds[id(name)] }

    static func initial(_ name: String) -> String {
        let id = id(name)
        return initials[id] ?? id.prefix(1).uppercased()
    }

    /// One of `count` tints, the same for a service everywhere.
    static func tint(_ name: String, of count: Int) -> Int {
        id(name).unicodeScalars.reduce(7) { ($0 &* 31 &+ Int($1.value)) & 0xFFFF } % count
    }
}
