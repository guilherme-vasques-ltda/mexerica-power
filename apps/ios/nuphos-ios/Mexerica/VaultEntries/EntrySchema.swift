import Foundation

/// The typed Vault entry (MEP-561), the same rules as Desktop's
/// `apps/desktop/electron/mexerica/vault-entries/schema.ts`; VaultEntriesTests checks both against
/// its `vectors.json`. A field is `bot` (the site's origin, the login, the username: shown on the
/// person's devices and, once shared with a computer, to a Bot) or masked (never sent to the AI).
nonisolated enum EntrySchema {
    static let version = 2
    static let maxEntryBytes = 64 * 1024
    static let maxFileBytes = 10 * 1024 * 1024

    enum Kind { case text, secret, multiline, origin, date, phone }

    struct Field: Equatable {
        let id: String
        let bot: Bool
        let kind: Kind
        var required = false
    }

    static let types = ["site", "api_key", "login", "document", "identity", "note"]

    static let fields: [String: [Field]] = [
        "site": [Field(id: "site", bot: true, kind: .origin, required: true), Field(id: "login", bot: true, kind: .text, required: true),
                 Field(id: "password", bot: false, kind: .secret, required: true)],
        "api_key": [Field(id: "key", bot: false, kind: .secret, required: true)],
        "login": [Field(id: "username", bot: true, kind: .text, required: true), Field(id: "password", bot: false, kind: .secret, required: true)],
        "document": [Field(id: "category", bot: false, kind: .text), Field(id: "number", bot: false, kind: .text),
                     Field(id: "issuer", bot: false, kind: .text), Field(id: "issued", bot: false, kind: .date),
                     Field(id: "expires", bot: false, kind: .date)],
        "identity": [Field(id: "fullName", bot: false, kind: .text, required: true), Field(id: "gender", bot: false, kind: .text),
                     Field(id: "birthDate", bot: false, kind: .date), Field(id: "occupation", bot: false, kind: .text),
                     Field(id: "workAddress", bot: false, kind: .multiline), Field(id: "homeAddress", bot: false, kind: .multiline),
                     Field(id: "workPhone", bot: false, kind: .phone), Field(id: "mainPhone", bot: false, kind: .phone)],
        "note": [Field(id: "text", bot: false, kind: .multiline, required: true)],
    ]

    static let fileMimes = ["application/pdf", "image/jpeg", "image/png"]

    struct FileRef: Equatable {
        let object: String
        let name: String
        let mime: String
        let size: Int
        let key: String
    }

    struct Entry: Equatable {
        var type: String
        var title: String
        var alias: String?
        var fields: [String: String] = [:]
        var file: FileRef?
    }

    struct Failure: Equatable {
        let field: String
        let code: String
    }

    enum Checked: Equatable {
        case ok(Entry)
        case refused([Failure])
    }

    private static func regex(_ pattern: String, _ options: NSRegularExpression.Options = []) -> NSRegularExpression {
        try! NSRegularExpression(pattern: pattern, options: options)
    }

    private static func matches(_ re: NSRegularExpression, _ text: String) -> Bool {
        re.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }

    private static let control = regex("[\\x{0000}-\\x{0008}\\x{000B}\\x{000C}\\x{000E}-\\x{001F}\\x{007F}]")
    private static let controlOrNewline = regex("[\\x{0000}-\\x{001F}\\x{007F}]")
    private static let datePattern = regex("^\\d{4}-\\d{2}-\\d{2}$")
    private static let phone = regex("^\\+?[0-9\\s().-]{3,30}(?:\\s*(?:x|ext\\.?|ramal)\\s*\\d{1,6})?$", .caseInsensitive)
    private static let base64Key = regex("^[A-Za-z0-9+/]{43}=$")
    private static let objectPattern = regex("^[A-Za-z0-9_-]{16,64}$")
    private static let site = regex("^https://([\\p{L}\\p{N}\\p{M}.-]+)(?::(\\d{1,5}))?(?:[/?#][^\\s\\\\]*)?$", .caseInsensitive)
    private static let asciiPattern = regex("^[\\x{21}-\\x{7E}]*$")
    private static let numericLabel = regex("^(0x[0-9a-f]*|\\d+)$", .caseInsensitive)
    private static let quadPart = regex("^(0|[1-9]\\d{0,2})$")
    private static let entryKeys: Set<String> = ["v", "type", "title", "alias", "fields", "file"]
    private static let fileKeys: Set<String> = ["object", "name", "mime", "size", "key"]

    /// JavaScript's trim: whitespace and line terminators at both ends, the BOM included.
    static func jsTrim(_ text: String) -> String {
        let scalars = text.unicodeScalars
        let space: (Unicode.Scalar) -> Bool = { $0.properties.isWhitespace || $0 == "\u{FEFF}" }
        guard let start = scalars.firstIndex(where: { !space($0) }), let end = scalars.lastIndex(where: { !space($0) }) else { return "" }
        return String(scalars[start...end])
    }

    private static func codePoints(_ text: String) -> Int { text.unicodeScalars.count }

    private static func nfc(_ text: String) -> String { text.precomposedStringWithCanonicalMapping }

    private static func numericHostOK(_ host: String) -> Bool {
        let labels = host.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        guard let last = labels.last, matches(numericLabel, last) else { return true }
        return labels.count == 4 && labels.allSatisfy { matches(quadPart, $0) && (Int($0) ?? 256) <= 255 }
    }

    /// The site's origin only: https, no user or password; path, query and fragment are dropped.
    static func siteOrigin(_ input: String) -> String? {
        let text = jsTrim(input)
        let range = NSRange(text.startIndex..., in: text)
        guard let match = site.firstMatch(in: text, range: range), let hostRange = Range(match.range(at: 1), in: text) else { return nil }
        let host = String(text[hostRange])
        let port = Range(match.range(at: 2), in: text).map { String(text[$0]) }
        if host.hasPrefix(".") || host.hasSuffix(".") || host.contains("..") { return nil }
        if let port, port.hasPrefix("0") || !(1...65_535).contains(Int(port) ?? 0) { return nil }
        guard let ascii = Punycode.host(nfc(host.lowercased())), !ascii.isEmpty, numericHostOK(ascii) else { return nil }
        if matches(asciiPattern, host) && ascii != host.lowercased() { return nil }
        return "https://\(ascii)" + (port.map { $0 == "443" ? "" : ":\($0)" } ?? "")
    }

    private static func realDate(_ value: String) -> Bool {
        guard matches(datePattern, value) else { return false }
        let parts = value.split(separator: "-").compactMap { Int($0) }
        // As Desktop's Date.UTC, which reads a two-digit year as 19xx: years below 100 are no date.
        guard parts.first.map({ $0 >= 100 }) == true else { return false }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        guard parts.count == 3, let date = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return false }
        let back = calendar.dateComponents([.year, .month, .day], from: date)
        return back.year == parts[0] && back.month == parts[1] && back.day == parts[2]
    }

    private enum FieldResult { case value(String), fail(String) }

    private static func check(field spec: Field, raw: String, today: String) -> FieldResult {
        let value = jsTrim(raw)
        switch spec.kind {
        case .secret: return .value(raw)
        case .origin: return siteOrigin(raw).map { .value($0) } ?? .fail("invalid_site")
        case .date:
            if !realDate(value) { return .fail("invalid_date") }
            if spec.id == "birthDate" && value > today { return .fail("future_date") }
            return .value(value)
        case .phone: return matches(phone, value) ? .value(value) : .fail("invalid_phone")
        case .multiline: return matches(control, raw) ? .fail("control_character") : .value(nfc(raw))
        case .text: return matches(controlOrNewline, value) ? .fail("control_character") : .value(nfc(value))
        }
    }

    private static func label(_ field: String, _ input: Any?, max: Int, _ failures: inout [Failure]) -> String? {
        let value = jsTrim(nfc((input as? String) ?? ""))
        let code: String? = value.isEmpty ? "required"
            : codePoints(value) > max ? "too_long"
            : matches(controlOrNewline, value) ? "control_character" : nil
        if let code { failures.append(Failure(field: field, code: code)) }
        return code == nil ? value : nil
    }

    private static func isNumber(_ value: Any?) -> NSNumber? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        return number
    }

    private static func checkFile(_ input: Any?) -> FileRef? {
        guard let o = input as? [String: Any], Set(o.keys).isSubset(of: fileKeys),
              let object = o["object"] as? String, let name = o["name"] as? String, let mime = o["mime"] as? String,
              let sizeNumber = isNumber(o["size"]), let key = o["key"] as? String else { return nil }
        let size = sizeNumber.doubleValue
        guard size == size.rounded(), size >= 1, size <= Double(maxFileBytes), matches(objectPattern, object),
              !jsTrim(name).isEmpty, name.utf16.count <= 255, !matches(controlOrNewline, name),
              fileMimes.contains(mime), matches(base64Key, key) else { return nil }
        return FileRef(object: object, name: jsTrim(name), mime: mime, size: Int(size), key: key)
    }

    /// Checks and normalises an entry; unknown versions, types, keys and fields are refused, never guessed.
    static func check(_ input: Any?, today: String) -> Checked {
        guard let o = input as? [String: Any] else { return .refused([Failure(field: "", code: "not_an_entry")]) }
        guard let v = isNumber(o["v"]), v.doubleValue == Double(version) else { return .refused([Failure(field: "v", code: "unknown_version")]) }
        guard let type = o["type"] as? String, types.contains(type), let specs = fields[type] else {
            return .refused([Failure(field: "type", code: "unknown_type")])
        }
        var failures = o.keys.filter { !entryKeys.contains($0) }.sorted().map { Failure(field: $0, code: "unknown_field") }
        let title = label("title", o["title"], max: 80, &failures)
        var alias: String?
        if o["alias"] != nil {
            if type == "note" { failures.append(Failure(field: "alias", code: "not_allowed")) }
            else { alias = label("alias", o["alias"], max: 50, &failures) }
        }
        let given = o["fields"] as? [String: Any]
        if given == nil { failures.append(Failure(field: "fields", code: "not_an_object")) }
        for id in (given?.keys.sorted() ?? []) where !specs.contains(where: { $0.id == id }) {
            failures.append(Failure(field: id, code: "unknown_field"))
        }
        var values: [String: String] = [:]
        for spec in specs {
            guard let element = given?[spec.id] else {
                if spec.required { failures.append(Failure(field: spec.id, code: "required")) }
                continue
            }
            guard let raw = element as? String else {
                failures.append(Failure(field: spec.id, code: "not_a_string"))
                continue
            }
            if jsTrim(raw).isEmpty {
                if spec.required { failures.append(Failure(field: spec.id, code: "required")) }
                continue
            }
            switch check(field: spec, raw: raw, today: today) {
            case .fail(let code): failures.append(Failure(field: spec.id, code: code))
            case .value(let value):
                if jsTrim(value).isEmpty { if spec.required { failures.append(Failure(field: spec.id, code: "required")) } }
                else { values[spec.id] = value }
            }
        }
        if type == "document", let issued = values["issued"], let expires = values["expires"], expires < issued {
            failures.append(Failure(field: "expires", code: "before_issued"))
        }
        var file: FileRef?
        if type == "document" {
            file = checkFile(o["file"])
            if file == nil { failures.append(Failure(field: "file", code: o["file"] == nil ? "required" : "invalid_file")) }
        } else if o["file"] != nil {
            failures.append(Failure(field: "file", code: "not_allowed"))
        }
        guard failures.isEmpty, let title else { return .refused(failures) }
        let entry = Entry(type: type, title: title, alias: alias, fields: values, file: file)
        if canonicalJSON(entry).utf8.count > maxEntryBytes { return .refused([Failure(field: "", code: "too_large")]) }
        return .ok(entry)
    }

    private static func quote(_ text: String) -> String {
        var out = "\""
        for scalar in text.unicodeScalars {
            switch scalar {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\u{8}": out += "\\b"
            case "\u{C}": out += "\\f"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            default:
                if scalar.value < 0x20 { out += String(format: "\\u%04x", scalar.value) } else { out.unicodeScalars.append(scalar) }
            }
        }
        return out + "\""
    }

    /// The bytes an entry is measured and sealed by, as Desktop's JSON.stringify writes them.
    static func canonicalJSON(_ entry: Entry) -> String {
        var out = "{\"v\":\(version),\"type\":\(quote(entry.type)),\"title\":\(quote(entry.title))"
        if let alias = entry.alias { out += ",\"alias\":\(quote(alias))" }
        let pairs = (fields[entry.type] ?? []).compactMap { spec in entry.fields[spec.id].map { "\(quote(spec.id)):\(quote($0))" } }
        out += ",\"fields\":{\(pairs.joined(separator: ","))}"
        if let file = entry.file {
            out += ",\"file\":{\"object\":\(quote(file.object)),\"name\":\(quote(file.name)),\"mime\":\(quote(file.mime)),\"size\":\(file.size),\"key\":\(quote(file.key))}"
        }
        return out + "}"
    }

    static func parse(_ data: Data) -> Any? { try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) }
}

/// RFC 3492 punycode for host labels, the way a URL parser writes an international host.
nonisolated enum Punycode {
    static func host(_ host: String) -> String? {
        var labels: [String] = []
        for label in host.split(separator: ".", omittingEmptySubsequences: false) {
            let text = String(label)
            if text.unicodeScalars.allSatisfy({ $0.isASCII }) { labels.append(text) }
            else if let encoded = encode(text) { labels.append("xn--" + encoded) }
            else { return nil }
        }
        return labels.joined(separator: ".")
    }

    private static func digit(_ d: Int) -> Character { Character(Unicode.Scalar(UInt8(d < 26 ? d + 97 : d + 22))) }

    private static func adapt(_ delta: Int, _ points: Int, _ first: Bool) -> Int {
        var delta = first ? delta / 700 : delta / 2
        delta += delta / points
        var k = 0
        while delta > 455 { delta /= 35; k += 36 }
        return k + 36 * delta / (delta + 38)
    }

    static func encode(_ input: String) -> String? {
        let codes = input.unicodeScalars.map { Int($0.value) }
        var output = String(input.unicodeScalars.filter { $0.isASCII }.map(Character.init))
        let basic = output.count
        var handled = basic
        if basic > 0 { output += "-" }
        var n = 128, delta = 0, bias = 72
        while handled < codes.count {
            guard let m = codes.filter({ $0 >= n }).min() else { return nil }
            delta += (m - n) * (handled + 1)
            n = m
            for c in codes {
                if c < n { delta += 1 }
                if c == n {
                    var q = delta, k = 36
                    while true {
                        let t = k <= bias ? 1 : (k >= bias + 26 ? 26 : k - bias)
                        if q < t { break }
                        output.append(digit(t + (q - t) % (36 - t)))
                        q = (q - t) / (36 - t)
                        k += 36
                    }
                    output.append(digit(q))
                    bias = adapt(delta, handled + 1, handled == basic)
                    delta = 0
                    handled += 1
                }
            }
            delta += 1
            n += 1
        }
        return output
    }
}
