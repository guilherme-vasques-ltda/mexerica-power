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
    /// Whether a reply goes on with the phone's voice after the server refused its provider, as it does
    /// from the day a provider stops reading aloud. A preview keeps its voice and shows the error instead.
    static func goesOnWithDevice(code: String?, preview: Bool) -> Bool { !preview && code == "not_found" }

    static func speakable(_ markdown: String) -> String {
        var text = markdown
        let rules: [(String, String)] = [
            ("(?m)^(?: {0,3}> ?)+", ""),
            ("(?m)^ {0,3}(`{3,}|~{3,})[^\\n]*\\n[\\s\\S]*?(?:^ {0,3}\\1[`~]*[ \\t]*$|(?![\\s\\S]))", ""),
            ("(^|\\n[ \\t]*\\n)(?:(?: {4}|\\t)[^\\n]*(?:\\n|$))+", "$1"),
            ("```[\\s\\S]*?```", " "),
            ("`([^`]*)`", "$1"),
            ("!\\[[^\\]]*\\]\\([^)]*\\)", " "),
            ("\\[([^\\]]*)\\]\\([^)]*\\)", "$1"),
            ("(?m)^\\s{0,3}(#{1,6}|>|[-*+]|\\d+\\.)\\s+", ""),
            ("(?:[*_]|~~){1,3}((?:[^*_~]|(?<!~)~(?!~))+)(?:[*_]|~~){1,3}", "$1"),
            ("\\|", " "),
            ("[ \\t]+", " "),
            ("\\n{2,}", "\n"),
        ]
        for (pattern, template) in rules {
            text = text.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Splits text at sentence ends so each part fits one request, measured in UTF-16 units as the server counts.
    static func chunks(_ text: String, size: Int = chunkSize) -> [String] {
        var parts: [String] = []
        var rest = Substring(text)
        while rest.utf16.count > size {
            var units = 0
            var fit = rest.startIndex
            for index in rest.indices {
                units += rest[index].utf16.count
                if units > size { break }
                fit = rest.index(after: index)
            }
            if fit == rest.startIndex {
                // One character longer than a whole part: cut it by its scalars instead.
                var piece = String.UnicodeScalarView()
                var used = 0
                for scalar in rest[rest.startIndex].unicodeScalars {
                    if used + scalar.utf16.count > size { parts.append(String(piece)); piece = .init(); used = 0 }
                    piece.append(scalar)
                    used += scalar.utf16.count
                }
                if !piece.isEmpty { parts.append(String(piece)) }
                rest = rest.dropFirst()
                continue
            }
            let window = rest[..<fit]
            let length = window.count
            let marks = [". ", "\n", "? ", "! "].compactMap { window.range(of: $0, options: .backwards)?.lowerBound }
            let cut = marks.max().map { window.distance(from: window.startIndex, to: $0) } ?? 0
            let end = rest.index(rest.startIndex, offsetBy: cut > length / 2 ? cut + 1 : length)
            parts.append(rest[..<end].trimmingCharacters(in: .whitespacesAndNewlines))
            rest = rest[end...]
        }
        let last = rest.trimmingCharacters(in: .whitespacesAndNewlines)
        if !last.isEmpty { parts.append(last) }
        return parts
    }
}
