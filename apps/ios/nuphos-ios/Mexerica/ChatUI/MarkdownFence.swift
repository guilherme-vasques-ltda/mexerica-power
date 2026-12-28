/// Recognize code before formatting prose. A shorter fence or one with a
/// language tag inside a longer example is literal, never its closing line.
enum MarkdownFence {
    @discardableResult
    static func consume(_ line: Substring, open: inout Substring?) -> Bool {
        let trimmed = line.drop(while: \.isWhitespace)
        if let marker = open {
            if trimmed.hasPrefix(marker), trimmed.drop(while: { $0 == marker.first }).allSatisfy(\.isWhitespace) {
                open = nil
            }
            return true
        }
        guard trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") else { return false }
        open = trimmed.prefix(while: { $0 == trimmed.first })
        return true
    }
}
