import Foundation

typealias CodeUnits = [UInt16]

extension CodeUnits {
    init(of text: String) { self = Array(text.utf16) }
    func text(_ from: Int, _ to: Int) -> String { String(decoding: self[from..<Swift.max(from, to)], as: UTF16.self) }
    func at(_ index: Int) -> Character? {
        guard index >= 0, index < count, self[index] < 128 else { return nil }
        return Character(UnicodeScalar(UInt8(self[index])))
    }
    func starts(with word: String, at index: Int) -> Bool {
        let word = CodeUnits(of: word)
        return index + word.count <= count && self[index..<index + word.count].elementsEqual(word)
    }
    func first(_ word: String, from index: Int) -> Int? {
        let word = CodeUnits(of: word)
        guard let head = word.first, index <= count - word.count else { return nil }
        for i in index...(count - word.count) where self[i] == head && self[i..<i + word.count].elementsEqual(word) { return i }
        return nil
    }
    static func isSpace(_ unit: UInt16) -> Bool { UnicodeScalar(unit)?.properties.isWhitespace ?? false }
    func isBlank(_ from: Int, _ to: Int) -> Bool { self[from..<to].allSatisfy(Self.isSpace) }
}

/// A pattern of packages/code-detect that means the same here as on Desktop: word characters and digits
/// are ASCII only, and a bracket or brace is itself unless the pattern says otherwise.
struct CodeShape: Sendable {
    private let regex: NSRegularExpression

    init(_ pattern: String, _ options: NSRegularExpression.Options = []) {
        regex = try! NSRegularExpression(pattern: Self.translated(pattern), options: options)
    }

    func isIn(_ text: String) -> Bool { regex.firstMatch(in: text, range: Self.all(text)) != nil }

    /// The first match and its groups; nil for a group that took no part.
    func find(_ text: String) -> [String?]? {
        guard let match = regex.firstMatch(in: text, range: Self.all(text)) else { return nil }
        return (0..<match.numberOfRanges).map { Range(match.range(at: $0), in: text).map { String(text[$0]) } }
    }

    /// How long the match that starts exactly at `index` is.
    func length(in text: String, at index: Int) -> Int? {
        let range = NSRange(location: index, length: text.utf16.count - index)
        return regex.firstMatch(in: text, options: [.anchored, .withTransparentBounds, .withoutAnchoringBounds], range: range)?.range.length
    }

    func replacing(_ text: String, with other: String) -> String {
        regex.stringByReplacingMatches(in: text, range: Self.all(text), withTemplate: NSRegularExpression.escapedTemplate(for: other))
    }

    func ranges(in text: String) -> [NSRange] { regex.matches(in: text, range: Self.all(text)).map(\.range) }

    private static func all(_ text: String) -> NSRange { NSRange(location: 0, length: text.utf16.count) }

    private static func translated(_ pattern: String) -> String {
        let word = "A-Za-z0-9_"
        let chars = Array(pattern)
        var out = "", inClass = false, i = 0
        while i < chars.count {
            let char = chars[i], next = i + 1 < chars.count ? chars[i + 1] : nil
            if char == "\\", let next {
                switch next {
                case "w": out += inClass ? word : "[\(word)]"
                case "d": out += inClass ? "0-9" : "[0-9]"
                case "b": out += "(?:(?<![\(word)])(?=[\(word)])|(?<=[\(word)])(?![\(word)]))"
                default: out += "\\\(next)"
                }
                i += 1
            } else if inClass {
                if char == "]" { inClass = false }
                out += "[{}&".contains(char) ? "\\\(char)" : String(char)
            } else if char == "[" {
                inClass = true
                out += "["
                if next == "^" { out += "^"; i += 1 }
            } else if char == "{" {
                if let end = chars[i...].firstIndex(of: "}"), end > i + 1, chars[i + 1].isNumber,
                   chars[(i + 1)..<end].allSatisfy({ $0.isNumber || $0 == "," }) {
                    out += String(chars[i...end])
                    i = end
                } else { out += "\\{" }
            } else {
                out += char == "}" ? "\\}" : String(char)
            }
            i += 1
        }
        return out
    }
}

/// How many lines were recognized, and where to try again when none were.
struct CodeLineScan { let count: Int, next: Int }

func codeWords(_ list: String) -> Set<String> { Set(list.split(separator: " ").map(String.init)) }

func isBlankLine(_ line: String) -> Bool { line.allSatisfy(\.isWhitespace) }

func trimmedLine(_ line: String) -> String { line.trimmingCharacters(in: .whitespacesAndNewlines) }
