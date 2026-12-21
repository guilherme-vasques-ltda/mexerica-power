import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private typealias Platform = MexericaPlatformCatalog

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private func row(id: String = "acme.notes", name: String = "Notes", description: String = "Keeps notes.", state: String = "available",
                 origin: String = "installed", extra: String = "") -> String {
    #"{"id":"\#(id)","name":"\#(name)","description":"\#(description)","version":"1.0.0","origin":"\#(origin)","kind":["tool"],"state":"\#(state)"\#(extra)}"#
}

private func catalog(_ rows: String..., version: Int = 1) -> String { catalog(list: rows, version: version) }
private func catalog(list rows: [String], version: Int = 1) -> String { #"{"version":\#(version),"plugins":[\#(rows.joined(separator: ","))]}"# }

private let announced = #"{"platform":{"version":1,"apiVersion":1}}"#

private struct Refused: Error {}

private func plugins(_ rows: String...) -> [Platform.Plugin] { Platform.decodeCatalog(json(catalog(list: rows)))! }

@main
enum MexericaPlatformCatalogTests {
    static func main() async {
        // Capability: only the exact versions count, in both directions of the contract.
        check(Platform.announced(json(announced)), "the exact versions are announced")
        for body in ["{}", "[]", #"{"platform":{}}"#, #"{"platform":{"version":1}}"#, #"{"platform":{"version":2,"apiVersion":1}}"#,
                     #"{"platform":{"version":1,"apiVersion":2}}"#, #"{"platform":{"version":"1","apiVersion":"1"}}"#, #"{"platform":null}"#] {
            check(!Platform.announced(json(body)), "\(body) is not an announcement")
        }
        check(!Platform.announced(nil), "no body is not an announcement")

        // A server one version behind is asked only for its capabilities and the page stays as it was.
        for body in ["{}", "[]", #"{"composioCatalog":true}"#] {
            var paths: [String] = []
            let result = await Platform.read(teamId: "t1") { path in paths.append(path); return json(body)! }
            check(result == .notAvailable && paths == ["mexerica-plugins/v1/t1/capabilities"], "an older server answers nothing more: \(body)")
        }
        // Any refusal or failure is not available, never an error shown.
        let failing = await Platform.read(teamId: "t1") { _ in throw Refused() }
        check(failing == .notAvailable, "a refused capabilities read keeps the page")
        let failingCatalog = await Platform.read(teamId: "t1") { path in
            if path.hasSuffix("capabilities") { return json(announced)! }
            throw Refused()
        }
        check(failingCatalog == .notAvailable, "a refused catalog read keeps the page")

        // An announced server is read capabilities first, then the catalog, with GET paths only.
        var paths: [String] = []
        let read = await Platform.read(teamId: "t1") { path in
            paths.append(path)
            return path.hasSuffix("capabilities") ? json(announced)! : json(catalog(row()))!
        }
        check(paths == ["mexerica-plugins/v1/t1/capabilities", "mexerica-plugins/v1/t1/catalog"], "capabilities first, then the catalog")
        check(read == .available(plugins(row())), "the catalog is read")
        for id in ["", "a/b", "../x"] {
            var sent = 0
            let result = await Platform.read(teamId: id) { _ in sent += 1; return json(announced)! }
            check(result == .notAvailable && sent == 0, "a team id that could change the path is never sent: \(id)")
        }

        // All or nothing.
        let bad = [
            catalog(row(), row(id: "")), catalog(row(), #"{"id":"x","name":"X","description":"d","version":"1","origin":3,"kind":[],"state":"available"}"#), catalog(row(), version: 2),
            #"{"version":1}"#, #"{"version":1,"plugins":[{"id":"a"}]}"#, "[]",
            catalog(row(), #"{"id":"x","name":"X","description":"d","version":"1","origin":"installed","kind":[1],"state":"available"}"#),
        ]
        for body in bad { check(Platform.decodeCatalog(json(body)) == nil, "a malformed answer is unusable: \(body)") }
        check(Platform.decodeCatalog(json(catalog(list: (0..<201).map { row(id: "p\($0)") }))) == nil, "more than 200 is unusable")
        check(Platform.decodeCatalog(json(catalog(list: (0..<200).map { row(id: "p\($0)") })))?.count == 200, "200 is usable")
        check(plugins(row(extra: #","futureField":{"a":1}"#)).count == 1, "a field from a newer server is ignored")
        check(plugins().isEmpty, "an empty catalog is available and empty")

        // An origin or state this app cannot name leaves that item out; the catalog stays.
        check(plugins(row(id: "a", origin: "official"), row(id: "b", state: "broken"), row(id: "c")).map(\.id) == ["c"], "an item with an unknown origin or state is left out")
        check(plugins(row(id: "a", origin: "builtin"), row(id: "b", origin: "installed"), row(id: "c", origin: "remote")).map(\.origin) == [.builtin, .installed, .remote], "the origins the server sends decode")

        // Cards: one per identity, none for what has its own tile.
        let cards = Platform.cards(plugins(row(name: "First"), row(name: "Second"), row(id: "acme.other", name: "Other")))
        check(cards.map(\.key) == ["acme.notes", "acme.other"] && cards[0].name == "First", "one card per identity, the first kept")
        let own = ["mexerica.whatsapp", "mexerica.capy", "mexerica.devin", "mexerica.cursor", "mexerica.paradev", "mexerica.t3", "mexerica.cloudroom"]
        let rest = Platform.cards(plugins(row(id: "mexerica.gmail"), row(id: "mexerica.unknown")) + own.flatMap { plugins(row(id: $0)) })
        check(rest.map(\.key) == ["mexerica.gmail", "mexerica.unknown"], "what has its own tile is not repeated")

        // States and origins.
        let states = Platform.cards(plugins(row(id: "a", state: "available"), row(id: "b", state: "unavailable"), row(id: "c", state: "error")))
        check(states.map(\.status) == [.active, .off, .unavailable], "available, unavailable and error become three statuses")
        check(Set([Platform.Status.active, .off, .unavailable].map(\.text)).count == 3, "each status has its own words")
        check(Set([Platform.Status.active, .off, .unavailable].map(\.reason)).count == 3, "each status has its own reason")
        let origins = Platform.cards(plugins(row(id: "a", origin: "builtin"), row(id: "b", origin: "installed"), row(id: "c", origin: "remote")))
        check(Set(origins.map(\.originText)).count == 2, "a built-in and a third-party origin have their own words")

        // Nothing internal reaches a card, and the vendor name is ours.
        for leak in ["mexerica.notes", "nuphos-core", "mcp__tool", "Mexerica Engine", "runtime x", "the harness"] {
            let card = Platform.cards(plugins(row(name: leak, description: leak)))[0]
            check(card.name == nil && card.description.isEmpty, "an internal part is never shown: \(leak)")
        }
        let vendor = Platform.cards(plugins(row(name: "Composio", description: "Connect through Composio")))[0]
        check(vendor.name == "Mexerica Plugins" && vendor.description == "Connect through Mexerica Plugins", "the vendor name is written as ours")
        check(Platform.cards(plugins(row(id: "mexerica.gmail", name: "Gmail")))[0].isGmail, "Gmail has its own line")

        // Refusals: plain sentences, a new code reads as the generic one.
        let codes = ["plugin_suspended", "team_not_approved", "holder_not_granted", "bot_not_granted", "channel_not_granted", "server_denied",
                     "legacy_denied", "not_declared"]
        check(Set(codes.map { Platform.refusalText($0) }).count == codes.count, "each refusal has its own sentence")
        check(Platform.refusalText("overlay_denied") == Platform.refusalText("legacy_denied"), "overlay reads as legacy")
        check(Platform.refusalText("something_new") == Platform.refusalText(nil), "an unknown code is the generic sentence")
        check(codes.allSatisfy { !Platform.refusalText($0).contains("_") }, "no code reaches the person")
        print("Platform catalog contract passed")
    }
}
