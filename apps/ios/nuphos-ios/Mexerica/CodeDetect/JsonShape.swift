import Foundation

struct JsonScan {
    enum Status { case ok, invalid, unfinished }
    let end: Int, status: Status, keys: Int
}

/// Reads and indents JSON without ever building it, so its values stay as written.
enum JsonShape {
    private static let scalarValue = CodeShape(#"^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?)$"#)
    private static let maxDepth = 500
    private static let shortList = 72
    private static let quote = UInt16(34), backslash = UInt16(92), comma = UInt16(44), colon = UInt16(58), newline = UInt16(10)
    private static let openObject = UInt16(123), closeObject = UInt16(125), openList = UInt16(91), closeList = UInt16(93)
    private static let escapes = Set(CodeUnits(of: "\"\\/bfnrtu"))
    private static let scalars = Set(CodeUnits(of: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-+._"))

    private static func isSpace(_ unit: UInt16) -> Bool { unit == 32 || unit == 9 || unit == 13 || unit == 10 }

    private static func skipSpace(_ text: CodeUnits, _ start: Int) -> Int {
        var at = start
        while at < text.count, isSpace(text[at]) { at += 1 }
        return at
    }

    /// The index after the closing quote, -1 when the text ends first, -2 when it is not a JSON string.
    private static func stringEnd(_ text: CodeUnits, _ start: Int) -> Int {
        var i = start + 1
        while i < text.count {
            let char = text[i]
            if char == quote { return i + 1 }
            if char < 32 { return -2 }
            if char == backslash {
                i += 1
                if i < text.count, !escapes.contains(text[i]) { return -2 }
            }
            i += 1
        }
        return -1
    }

    /// Reads one strict JSON object or array from `start`, in one pass.
    static func scan(_ text: CodeUnits, _ start: Int) -> JsonScan {
        enum Expect { case value, key, next }
        var open: [UInt16] = []
        var keys = 0, at = start
        var expect = Expect.value
        var fresh = false // right after an opening bracket, the matching close is allowed
        func stop(_ status: JsonScan.Status) -> JsonScan { JsonScan(end: at, status: status, keys: keys) }
        while true {
            at = skipSpace(text, at)
            guard at < text.count else { return stop(.unfinished) }
            let char = text[at]
            if char == closeObject || char == closeList, expect == .next || fresh {
                if open.popLast() != char { return stop(.invalid) }
                at += 1
                if open.isEmpty { return stop(.ok) }
                expect = .next
                fresh = false
            } else if expect == .next {
                if char != comma { return stop(.invalid) }
                at += 1
                expect = open.last == closeObject ? .key : .value
            } else if expect == .key {
                let end = char == quote ? stringEnd(text, at) : -2
                if end < 0 { return stop(end == -1 ? .unfinished : .invalid) }
                at = skipSpace(text, end)
                guard at < text.count else { return stop(.unfinished) }
                if text[at] != colon { return stop(.invalid) }
                at += 1
                keys += 1
                expect = .value
                fresh = false
            } else if char == openObject || char == openList {
                if open.count >= maxDepth { return stop(.invalid) }
                open.append(char == openObject ? closeObject : closeList)
                at += 1
                expect = char == openObject ? .key : .value
                fresh = true
            } else {
                var end = at
                if char == quote {
                    end = stringEnd(text, at)
                    if end < 0 { return stop(end == -1 ? .unfinished : .invalid) }
                } else {
                    while end < text.count, scalars.contains(text[end]) { end += 1 }
                    if end == text.count { return stop(.unfinished) }
                    if !scalarValue.isIn(text.text(at, end)) { return stop(.invalid) }
                }
                at = end
                expect = .next
                fresh = false
            }
        }
    }

    /// A list of plain values that fits on one line, with where it ends; nil otherwise.
    private static func shortList(_ text: CodeUnits, _ start: Int) -> (CodeUnits, Int)? {
        var shown = [openList], i = start + 1
        while i < text.count, shown.count < shortList {
            let char = text[i]
            if char == openObject || char == openList { return nil }
            if char == closeList { return (shown + [closeList], i + 1) }
            if char == quote {
                let end = stringEnd(text, i)
                if end < 0 { return nil }
                shown += text[i..<end]
                i = end
                continue
            }
            if char == comma { shown += [comma, 32] } else if !isSpace(char) { shown.append(char) }
            i += 1
        }
        return nil
    }

    /// Moves only the space between values: numbers, order, repeated keys and escapes stay.
    static func indented(_ source: String) -> String {
        let text = CodeUnits(of: source)
        var out: CodeUnits = [], depth = 0, i = 0
        func line() { out.append(newline); out += repeatElement(32, count: 2 * max(depth, 0)) }
        while i < text.count {
            let char = text[i]
            if char == quote {
                let end = stringEnd(text, i)
                if end < 0 { return source }
                out += text[i..<end]
                i = end
                continue
            }
            if char == openObject || char == openList {
                let after = skipSpace(text, i + 1), close = char == openObject ? closeObject : closeList
                if after < text.count, text[after] == close {
                    out += [char, close]
                    i = after + 1
                    continue
                }
                if char == openList, let (list, end) = shortList(text, i) {
                    out += list
                    i = end
                    continue
                }
                out.append(char)
                depth += 1
                line()
            } else if char == closeObject || char == closeList {
                depth -= 1
                line()
                out.append(char)
            } else if char == comma {
                out.append(char)
                line()
            } else if char == colon {
                out += [colon, 32]
            } else if !isSpace(char) || (depth == 0 && char == newline) {
                out.append(char)
            }
            i += 1
        }
        return out.text(0, out.count)
    }
}
