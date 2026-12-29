// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

// The languages Desktop ships; every string needs all of them unless it is marked not to be translated.
let languages: Set = [
    "zh-Hant", "zh-Hans", "ja", "ko", "th", "id", "es", "es-AR", "pt-BR", "pt-PT", "fr",
    "de", "it", "pl", "ru", "uk", "hi", "bn", "ur", "gn",
]
let file = URL(filePath: CommandLine.arguments[1])
let catalog = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
let strings = catalog["strings"] as! [String: [String: Any]]
if file.lastPathComponent == "Localizable.xcstrings" {
    let deviceKeys = [
        "This iPhone", "Use this iPhone", "Stop using this iPhone",
        "Works only while Mexerica is open on this iPhone.",
        "Mexerica signed this iPhone out. Turn it on again to reconnect.",
        "Close and reopen Mexerica to use this iPhone with this account.",
        "This iPhone's runtime could not start."
    ]
    for key in deviceKeys {
        let locales = strings[key]?["localizations"] as? [String: Any]
        for language in languages.union(["en"]) {
            let locale = locales?[language] as? [String: Any]
            let variations = locale?["variations"] as? [String: Any]
            let devices = variations?["device"] as? [String: Any]
            for (variant, name) in [("ipad", "iPad"), ("other", "iPhone")] {
                let entry = devices?[variant] as? [String: Any]
                let unit = entry?["stringUnit"] as? [String: String]
                precondition(unit?["value"]?.contains(name) == true, "\(key) needs \(name) wording in \(language)")
            }
        }
    }
}

var translated = 0
// Every machine is a computer; there is no "cloud computer" (or cloud machine) beside it.
let cloudComputer = try NSRegularExpression(
    pattern: "cloud[ -]?(computer|machine)|(computer|machine)s? in the cloud|雲端電腦|雲電腦|云电脑|云端电脑|クラウドコンピュータ|클라우드 컴퓨터|(computadoras?|ordenador(es)?|máquinas?)( Linux)? en la nube|(ordinateurs?|machines?)( \\p{L}+)? (cloud|dans le cloud)|komputer cloud|คอมพิวเตอร์คลาวด์",
    options: [.caseInsensitive])
// Mexerica's assistants are Agents on every screen (AGENTS.md); "Bot" stays in the keys only.
let bot = try NSRegularExpression(pattern: "\\bbots?\\b", options: [.caseInsensitive])
func shown(_ node: Any?) -> [String] {
    guard let node = node as? [String: Any] else { return [] }
    return [node["value"] as? String].compactMap { $0 } + node.values.flatMap { shown($0) }
}
for (key, entry) in strings {
    let text = key + (String(data: try JSONSerialization.data(withJSONObject: entry), encoding: .utf8) ?? "")
    precondition(
        cloudComputer.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) == nil,
        "\"\(key)\" calls a computer a cloud computer; every machine in Nuphos is a computer")
    if file.lastPathComponent == "Localizable.xcstrings" {
        let english = shown((entry["localizations"] as? [String: Any])?["en"])
        for value in english.isEmpty ? [key] : english {
            precondition(
                bot.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)) == nil,
                "\"\(key)\" says Bot; the app says Agent")
        }
    }
    let present = languages.intersection((entry["localizations"] as? [String: Any] ?? [:]).keys)
    if entry["shouldTranslate"] as? Bool == false { continue }
    precondition(present == languages, "\"\(key)\" is missing \(languages.subtracting(present).sorted())")
    translated += 1
}
precondition(!strings.isEmpty, "No strings in \(file.path)")
print("String catalog passed: \(translated) of \(strings.count) strings translated")
