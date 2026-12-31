import Foundation

/// The rule every app shares, by the examples in packages/code-detect.
@main struct CodeDetectTests {
    struct Cases: Decodable {
        struct Part: Decodable { let text: String?, language: String?, shown: String? }
        struct Code: Decodable { let name: String, text: String, parts: [Part] }
        let code: [Code], plain: [String]
    }

    static func check(_ condition: Bool, _ message: @autoclosure () -> String) {
        guard !condition else { return }
        print("FAIL: \(message())")
        exit(1)
    }

    static func same(_ a: String, _ b: String) -> Bool { a.utf16.elementsEqual(b.utf16) }

    static func main() throws {
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
        check(cases.code.count > 20 && !cases.plain.isEmpty, "no examples")
        for example in cases.code {
            let parts = CodeDetect.parts(of: example.text)
            let shown = parts.map { part in part.language.map { CodeDetect.formatted(part.text, $0) } ?? part.text }
            check(parts.map(\.language) == example.parts.map(\.language)
                && zip(shown, example.parts).allSatisfy { same($0, $1.shown ?? $1.text ?? "") }, "\(example.name): \(parts) \(shown)")
        }
        for text in cases.plain { check(CodeDetect.parts(of: text) == [MessagePart(text: text)], "found code in: \(text)") }

        func squeezed(_ text: String) -> [UInt16] { text.utf16.filter { !CodeUnits.isSpace($0) } }
        for text in cases.code.map(\.text) + cases.plain {
            let parts = CodeDetect.parts(of: text)
            check(same(parts.map(\.text).joined(), text), "the parts are not the message: \(text)")
            for part in parts { if let language = part.language {
                check(squeezed(CodeDetect.formatted(part.text, language)) == squeezed(part.text), "formatting moved more than space: \(part.text)")
            } }
        }

        let reply = cases.code.map(\.text).joined(separator: "\n\nE também:\n\n")
        var before: [String] = []
        for end in reply.indices.dropFirst() {
            let text = String(reply[..<end])
            let parts = CodeDetect.parts(of: text, streaming: true)
            check(same(parts.map(\.text).joined(), text), "the parts are not the reply")
            let found = parts.filter { $0.language != nil }.map(\.text)
            check(found.count >= before.count && zip(before, found).allSatisfy { $1.hasPrefix($0) }, "code found went back to text")
            before = found
        }
        check(before.count > 20, "the reply showed no code")

        check(CodeDetect.shown(CodeDetect.parts(of: #"Veja {"a":1,"b":2}, e agora?"#)).map(\.text) == ["Veja", #"{"a":1,"b":2}"#, "e agora?"], "stray comma")
        check(CodeDetect.shown(CodeDetect.parts(of: #"{"a":1,"b":2}?"#)).map(\.text) == [#"{"a":1,"b":2}"#, "?"], "question mark")
        check(CodeDetect.fenced("a ``` b", "json") == "````json\na ``` b\n````", "fence")

        let size = CodeDetect.longest
        let rows = "{\"rows\":[" + (0..<1_200).map { "{\"id\":\($0),\"texto\":\"linha \($0)\"}" }.joined(separator: ",") + "]}"
        let pieces = ["[", "{\"a\":", "[[] ", "` {", "<div>\n", "<!--\n", "npm run\n", "npm i \"a\\", "a:\n  b\n", "select a\n", "x = 1\n", "const a\n\n"]
        for text in ["/editar " + rows, String(rows.dropLast())] + pieces.map({ String(repeating: $0, count: size / $0.count) }) {
            let start = Date()
            check(same(CodeDetect.parts(of: text).map(\.text).joined(), text), "the parts are not the message")
            let took = Date().timeIntervalSince(start)
            check(took < 3, "\(text.prefix(20)) took \(took) s")
        }
        let huge = "{\"a\":1,\"b\":\"" + String(repeating: "x", count: size) + "\"}"
        check(CodeDetect.parts(of: huge) == [MessagePart(text: huge)], "a huge message stays text")
        print("Code detection tests passed")
    }
}
