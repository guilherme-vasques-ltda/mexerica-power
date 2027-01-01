import Foundation

/// The rule every app shares, by the examples in packages/code-detect.
@main struct CodeDetectTests {
    struct Cases: Decodable {
        struct Part: Decodable { let text: String?, language: String?, shown: String? }
        struct Code: Decodable { let name: String, text: String, parts: [Part] }
        let code: [Code], plain: [String], table: [Code], plainTable: [String]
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
        for example in cases.code + cases.table {
            let parts = CodeDetect.parts(of: example.text)
            let shown = parts.map { part in part.language.map { CodeDetect.formatted(part.text, $0) } ?? part.text }
            check(parts.map(\.language) == example.parts.map(\.language)
                && zip(shown, example.parts).allSatisfy { same($0, $1.shown ?? $1.text ?? "") }, "\(example.name): \(parts) \(shown)")
        }
        for text in cases.plain + cases.plainTable { check(CodeDetect.parts(of: text) == [MessagePart(text: text)], "found code in: \(text)") }

        func squeezed(_ text: String) -> [UInt16] { text.utf16.filter { !CodeUnits.isSpace($0) } }
        for text in (cases.code + cases.table).map(\.text) + cases.plain + cases.plainTable {
            let parts = CodeDetect.parts(of: text)
            check(same(parts.map(\.text).joined(), text), "the parts are not the message: \(text)")
            for part in parts { if let language = part.language {
                check(squeezed(CodeDetect.formatted(part.text, language)) == squeezed(part.text), "formatting moved more than space: \(part.text)")
            } }
        }

        let reply = (cases.code + cases.table).map(\.text).joined(separator: "\n\nE também:\n\n")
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
        let pieces = ["[", "{\"a\":", "[[] ", "` {", "<div>\n", "<!--\n", "npm run\n", "npm i \"a\\", "a:\n  b\n", "select a\n", "x = 1\n", "const a\n\n", "a,b,c\n", "a\t"]
        for text in ["/editar " + rows, String(rows.dropLast())] + pieces.map({ String(repeating: $0, count: size / $0.count) }) {
            let start = Date()
            check(same(CodeDetect.parts(of: text).map(\.text).joined(), text), "the parts are not the message")
            let took = Date().timeIntervalSince(start)
            check(took < 3, "\(text.prefix(20)) took \(took) s")
        }
        let huge = "{\"a\":1,\"b\":\"" + String(repeating: "x", count: size) + "\"}"
        check(CodeDetect.parts(of: huge) == [MessagePart(text: huge)], "a huge message stays text")
        sights()
        print("Code detection tests passed")
    }

    private static func bare(_ text: String) -> DataNode { .value(text, bare: true) }
    private static func quoted(_ text: String) -> DataNode { .value(text, bare: false) }
    private static func group(_ entries: (String, DataNode)...) -> DataNode { .group(entries.map { .init(name: $0.0, node: $0.1) }) }
    private static func same(_ found: DataNode?, _ expected: DataNode?, _ name: String) { check(found == expected, "\(name): \(String(describing: found))") }

    /// What a block shows besides its code keeps every value as written.
    static func sights() {
        same(DataReader.json(#"{"id":12345678901234567890,"a":1.50,"a":"x\n\u00e9\"","v":[],"n":null}"#),
             group(("id", bare("12345678901234567890")), ("a", bare("1.50")), ("a", quoted("x\né\"")), ("v", .items([], of: nil)), ("n", bare("null"))), "json")
        same(DataReader.json("{\"a\":1}\n{\"a\":2}"), .items([group(("a", bare("1"))), group(("a", bare("2")))], of: nil), "json lines")
        same(DataReader.json("{\"a\":1} e mais"), nil, "json and words")

        same(DataReader.yaml("versao: 1.10 # nota\nligado: yes\nitens:\n- 012\n- \"b: c\"\nportas: [80, 443]\nservicos:\n  - nome: web\n    url: http://a.b\n  - nome: 'api'\nvazio:\n"),
             group(("versao", bare("1.10")), ("ligado", bare("yes")), ("itens", .items([bare("012"), quoted("b: c")], of: nil)),
                   ("portas", .items([bare("80"), bare("443")], of: nil)),
                   ("servicos", .items([group(("nome", bare("web")), ("url", bare("http://a.b"))), group(("nome", quoted("api")))], of: nil)), ("vazio", bare(""))), "yaml")
        for source in ["a: &x 1\nb: *x", "a: [1", "só texto", "a: |\n  b", "a: 1\n  b: 2", "a: b\n  c", "a: \"x\\n\"", "a: {b: 1}", "a: 1\n---\nb: 2", "a:\n\tb: 1", String(repeating: "- ", count: 20_000)] {
            same(DataReader.yaml(source), nil, "yaml stays code: \(source.prefix(20))")
        }

        same(DataReader.xml("<?xml version=\"1.0\"?>\n<pedido id=\"7\"><itens><item>Café</item><item>Pão &amp; leite</item></itens></pedido>"),
             group(("pedido", group(("id", quoted("7")), ("itens", .items([quoted("Café"), quoted("Pão & leite")], of: "item"))))), "xml")
        for source in ["<!DOCTYPE a [<!ENTITY b \"c\">]><a>&b;</a>", "<a><b></a>", "<a>", String(repeating: "<a>", count: 200) + String(repeating: "</a>", count: 200)] {
            same(DataReader.xml(source), nil, "xml stays code: \(source.prefix(20))")
        }

        check(DataReader.table("nome,cidade\r\nBia,\"Rio, RJ\"\r\n\"Zé \"\"Z\"\"\",\n") == [["nome", "cidade"], ["Bia", "Rio, RJ"], ["Zé \"Z\"", ""]], "csv")
        check(DataReader.table("a;b\n1,5;2") == [["a", "b"], ["1,5", "2"]], "semicolons")
        guard case .items(let items, _) = DataReader.json(#"[{"a":1,"b":2},{"b":3,"a":4}]"#), let table = DataTable(items) else { return check(false, "table") }
        check(table.columns == ["a", "b"] && table.rows == [[bare("1"), bare("2")], [bare("4"), bare("3")]], "table of items")

        let code = "{\"a\": 1,\n \"b\": 2}"
        let text = "Veja:\n\n~~~json\n\(code)\n~~~\n\n~~~sql\nselect 1\n~~~\n\n- a\n  ~~~json\n  {}\n  ~~~\nfim"
        let parts = CodeDetect.fences(in: text)
        check(parts.count == 3 && parts[1] == MessagePart(text: code, language: "json", isFence: true) && parts[0].text == "Veja:", "fences: \(parts)")
        check(parts[2].text.hasPrefix("~~~sql") && parts[2].text.hasSuffix("fim"), "other fences stay")
        let open = "~~~json\n{\"a\":1}"
        check(CodeDetect.fences(in: open) == [MessagePart(text: open)], "an open fence stays")
        for language in ["html", "svg", "sql"] { check(CodeSight.of("<svg></svg>", language) == nil, language) }
        check(CodeSight.of("# Oi", "markdown") == .text && CodeSight.of("uma coluna", "csv") == nil, "sights")
    }
}
