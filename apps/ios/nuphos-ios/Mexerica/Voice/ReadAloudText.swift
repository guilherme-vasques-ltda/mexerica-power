import Foundation

/// What a reply sounds like when read aloud, and who reads it. Kept free of UI so it is tested alone.
enum ReadAloudText {
    /// One request carries at most this much; the server refuses more.
    static let chunkSize = 3800
    static let device = "device"

    /// A provider only while the server reads with it and the person's key for it works. Otherwise the
    /// phone's own voice, never a paid provider nobody picked.
    static func voice(chosen: String, offered: VoiceCapabilities?, keys: [VoiceKey]) -> String {
        guard chosen != device, let offered, offered.tts.contains(chosen),
              keys.contains(where: { $0.provider == chosen && $0.working }) else { return device }
        return chosen
    }

    /// Markdown reduced to what is worth hearing: no code blocks, links read by their text.
    static func speakable(_ markdown: String) -> String {
        var text = markdown
        let rules: [(String, String)] = [
            ("```[\\s\\S]*?```", " "),
            ("`([^`]*)`", "$1"),
            ("!\\[[^\\]]*\\]\\([^)]*\\)", " "),
            ("\\[([^\\]]*)\\]\\([^)]*\\)", "$1"),
            ("(?m)^\\s{0,3}(#{1,6}|>|[-*+]|\\d+\\.)\\s+", ""),
            ("[*_~]{1,3}([^*_~]+)[*_~]{1,3}", "$1"),
            ("\\|", " "),
            ("[ \\t]+", " "),
            ("\\n{2,}", "\n"),
        ]
        for (pattern, template) in rules {
            text = text.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Splits text at sentence ends so each part fits one request.
    static func chunks(_ text: String, size: Int = chunkSize) -> [String] {
        var parts: [String] = []
        var rest = Substring(text)
        while rest.count > size {
            let window = rest.prefix(size)
            let marks = [". ", "\n", "? ", "! "].compactMap { window.range(of: $0, options: .backwards)?.lowerBound }
            let cut = marks.max().map { window.distance(from: window.startIndex, to: $0) } ?? 0
            let end = rest.index(rest.startIndex, offsetBy: cut > size / 2 ? cut + 1 : size)
            parts.append(rest[..<end].trimmingCharacters(in: .whitespacesAndNewlines))
            rest = rest[end...]
        }
        let last = rest.trimmingCharacters(in: .whitespacesAndNewlines)
        if !last.isEmpty { parts.append(last) }
        return parts
    }
}
