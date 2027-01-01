import Foundation

/// Tells YAML and program code of several lines from ordinary writing.
enum SourceShape {
    private static let yamlStart = CodeShape(##"^(?:---\s*$|[a-z_][\w./-]*:(?:\s|$))"##)
    private static let yamlKey = CodeShape(##"^(\s*)((?:- )?)("[^"]+"|[A-Za-z_][\w./-]*):(?:\s+(\S.*))?$"##)
    private static let yamlTop = CodeShape(##"^[a-z_"]"##)
    private static let yamlOther = CodeShape(##"^\s*(?:- \S|#|---\s*$)"##)
    private static let indented = CodeShape(##"^(?: {2}|\t)"##)
    private static let list = CodeShape(##"^(?:[-*+]|\d+[.)])\s"##)
    private static let inside = CodeShape(##"[;{}()=:,]$|^[.<]"##)
    private static let maxLine = 2000
    private static let modifiers = ##"(?:(?:export|default|async|public|private|protected|static|final|abstract|pub)\s+)*"##
    private static let strong = [
        ##"^\##(modifiers)function\b\*?\s*[\w$]*\s*\("##,
        ##"^\##(modifiers)(?:class|interface|enum|struct|trait|impl|namespace)\s+[\w$].*[{:]$"##,
        ##"^\##(modifiers)(?:const|let|var|val)\s+[\w$[{][^=]*=\s*\S"##,
        ##"^\##(modifiers)type\s+\w+(?:<.+>)?\s*=\s*\S"##,
        ##"^import\s+(?:.+\s+from\s+)?['"][^'"]+['"];?$"##,
        ##"^from\s+[\w.]+\s+import\s+[\w*(]"##,
        ##"^(?:async\s+)?def\s+\w+\s*\(.*\).*:?$"##,
        ##"^(?:func|fn|fun|pub fn)\s+.*[({]"##,
        ##"^(?:if|for|while|switch|catch)\s*\(.*\)\s*\{$"##,
        ##"^(?:public|private|protected|static)\s+[\w<>[\], ]+\(.*\)\s*\{?$"##,
        ##"^#include\s*[<"]"##,
        ##"^<\?php\b"##,
        ##"^[.#@:\w][\w\s.#:>,()@*=[\]"-]*\{$"##,
    ].map { CodeShape($0) }
    private static let weak = [
        ##"^[\])}]+[;,)]*$"##,
        ##"^\}\s*(?:else|catch|finally|while)\b.*$"##,
        ##"^(?:return|throw|await|yield|raise)\b.*[;)\]}\w'"]$"##,
        ##"^(?:import|package|using|use)\s+[\w.:*{}, ]+(?:\s+as\s+\w+)?;?$"##,
        ##"^(?:if|for|while|with|try|elif|else|except|finally)\b.*:$"##,
        ##"^[\w$.[\]'"]+\s*[-+*/]?=\s*\S"##,
        ##"^[\w$.]+\(.*\)?[;,{]?$"##,
        ##"^(?:\/\/|\/\*|\*\/)"##,
        ##"^@\w+(?:\(.*\))?$"##,
    ].map { CodeShape($0) }
    private static let languages = [
        ("php", ##"^<\?php\b"##),
        ("c", ##"^#include\s*[<"]"##),
        ("python", ##"^\s*(?:(?:async\s+)?def\s+\w+\s*\(.*\).*:|from\s+[\w.]+\s+import\s|class\s+\w+.*:)\s*$"##),
        ("python", ##"^from\s+[\w.]+\s+import\s"##),
        ("go", ##"^(?:package\s+\w+$|func\s.*\{$)"##),
        ("rust", ##"^(?:pub\s+)?(?:fn\s|impl\s|use\s+\w+::)"##),
        ("java", ##"^\s*(?:public|private|protected)\s+(?:static\s+|final\s+)*[\w<>[\]]+\s+\w+.*[{;]$"##),
        ("typescript", ##"^\s*(?:export\s+|async\s+)*(?:function|const|let|var|import|interface|type|class)\b"##),
        ("css", ##"^\s+[\w-]+:\s*[^;{]+;$"##),
    ].map { ($0.0, CodeShape($0.1, .anchorsMatchLines)) }

    /// How many lines from `from` are one YAML document, if any. It needs a value nested under a key.
    static func yaml(_ lines: [String], _ from: Int) -> CodeLineScan {
        guard yamlStart.isIn(lines[from]) else { return CodeLineScan(count: 0, next: from + 1) }
        var keys = 0, filled = 0, nested = false, parent = -1, end = from
        for i in from..<lines.count {
            let line = lines[i]
            if isBlankLine(line) { continue }
            let indent = line.prefix(while: \.isWhitespace).utf16.count
            if let key = yamlKey.find(line) {
                let isItem = !(key[2] ?? "").isEmpty, hasValue = !(key[4] ?? "").isEmpty
                if indent == 0, !isItem, !yamlTop.isIn(key[3] ?? "") { break }
                keys += 1
                if parent >= 0, indent > parent || isItem, hasValue { nested = true }
                if !hasValue { parent = indent }
            } else {
                if !yamlOther.isIn(line), indent == 0 || parent < 0 { break }
                // A list or comment after a blank line is the message going on.
                if indent == 0, i > from, isBlankLine(lines[i - 1]) { break }
            }
            filled += 1
            end = i + 1
        }
        let sure = nested && keys >= 3 && filled >= 4
        return CodeLineScan(count: sure ? end - from : 0, next: max(end, from + 1))
    }

    static func language(_ source: String) -> String {
        languages.first { $0.1.isIn(source) }?.0 ?? "javascript"
    }

    /// How many lines from `from` are program code, if any.
    static func lines(_ lines: [String], _ from: Int) -> CodeLineScan {
        var strongs = 0, shaped = 0, end = from
        for i in from..<lines.count {
            let line = trimmedLine(lines[i])
            if line.isEmpty { continue }
            if line.utf16.count > maxLine { break }
            let isIndented = indented.isIn(lines[i])
            let isStrong = strong.contains { $0.isIn(line) }
            let isWeak = !isStrong && weak.contains { $0.isIn(line) }
            if i == from, isIndented || !(isStrong || isWeak) { break }
            if !isStrong, !isIndented, !isWeak { break }
            // An indented list or paragraph is Markdown, not code.
            if isIndented, !isStrong, list.isIn(line) { break }
            if isStrong { strongs += 1 }
            if isStrong || isWeak || (isIndented && inside.isIn(line)) { shaped += 1 }
            end = i + 1
        }
        let sure = strongs >= 1 && shaped >= 3 && lines[from..<end].count { !$0.isEmpty } >= 3
        return CodeLineScan(count: sure ? end - from : 0, next: max(end, from + 1))
    }
}
