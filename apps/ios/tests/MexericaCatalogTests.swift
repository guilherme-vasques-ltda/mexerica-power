import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private typealias Connect = MexericaChatConnect
private typealias Catalog = MexericaCatalog

private struct Failed: Error {}

/// A server whose answers a test sets, that records what the page sent.
private final class FakeServer: Catalog.Server {
    var caps = Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true}"#))
    var connections: [Connect.Connection]? = []
    var names: [String: [Connect.NamedConnection]?] = [:]
    var started: [(toolkit: String, route: String, reconnect: String?)] = []
    var completed: [(state: String, code: String, asNew: Bool)] = []
    var removed: [String] = []
    var renamed: [(service: String, id: String, name: String?, revision: Int)] = []
    var startState = "state-1"
    var startFails: String?
    var completeFails: String?
    var listFails = false
    var calls: [String] = []

    func capabilities() async -> Connect.Capabilities { calls.append("capabilities"); return caps }
    func services(query: String, cursor: String?) async throws -> Catalog.Page? { nil }
    func catalogConnections(teamId: String) async throws -> [Connect.Connection]? {
        calls.append("connections \(teamId)")
        if listFails { throw Failed() }
        return connections
    }
    func start(teamId: String, toolkit: String, route: String, reconnect: String?) async throws -> (state: String, url: URL) {
        started.append((toolkit, route, reconnect))
        if let code = startFails { throw Coded(code: code) }
        return (startState, URL(string: "https://connect.composio.dev/link/x")!)
    }
    func complete(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection {
        completed.append((state, code, asNew))
        if let code = completeFails, !asNew { throw Coded(code: code) }
        return connection("new", toolkit: "notion")
    }
    func remove(teamId: String, id: String) async throws { removed.append(id) }
    func names(service: String) async throws -> [Connect.NamedConnection]? {
        calls.append("names \(service)")
        return names[service] ?? nil
    }
    func setName(service: String, id: String, name: String?, revision: Int) async throws {
        renamed.append((service, id, name, revision))
    }
    func errorCode(_ error: Error) -> String? { (error as? Coded)?.code }
}

private struct Coded: Error { let code: String }

private func connection(_ id: String, toolkit: String, status: String = "active", name: String? = nil, display: String? = nil) -> Connect.Connection {
    Connect.Connection(id: id, toolkit: toolkit, serviceName: toolkit.capitalized, status: status, displayName: display ?? toolkit.capitalized, name: name)
}

private func named(_ id: String, _ displayName: String, revision: Int = 3, editable: Bool = true) -> Connect.NamedConnection {
    Connect.NamedConnection(id: id, displayName: displayName, revision: revision, editable: editable)
}

private func entry(_ slug: String, auth: String = "composio_managed") -> Catalog.Entry {
    Catalog.Entry(slug: slug, name: slug.capitalized, description: "", authState: auth)
}

@main
enum MexericaCatalogTests {
    static func main() async {
        // Capabilities: the page is on only when the server announces the catalog and the connections.
        for body in [nil, json("{}"), json(#"{"composioCatalog":true}"#), json(#"{"composioConnections":true}"#), json("[]"),
                     json(#"{"composioCatalog":false,"composioConnections":true}"#)] {
            check(!Catalog.available(Connect.parseCapabilities(body)), "an older or partial server turns the page off")
        }
        check(Catalog.available(Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true}"#))),
              "a server that announces both turns it on")

        // An older server: nothing shows, and nothing is asked past the capabilities.
        let old = FakeServer()
        old.caps = .none
        check(await (try? Catalog.load(server: old, teamId: "t")) == .unavailable, "no capabilities hides the page")
        check(old.calls == ["capabilities"], "an older server is asked only for its capabilities")
        let noList = FakeServer()
        noList.connections = nil
        check(await (try? Catalog.load(server: noList, teamId: "t")) == .unavailable, "a list this app cannot read hides the page")
        let failing = FakeServer()
        failing.listFails = true
        check(await (try? Catalog.load(server: failing, teamId: "t")) == nil, "a failed list is an error, not a hidden page")

        // Names: the label is the name with its number, and the plain label while there is none.
        let server = FakeServer()
        server.connections = [
            connection("a", toolkit: "notion", display: "Notion"),
            connection("b", toolkit: "notion", display: "Notion"),
            connection("c", toolkit: "slack", status: "needs_reconnect"),
            connection("d", toolkit: "sentry", status: "needs_reconnect"),
        ]
        server.names = ["composio-notion": [named("a", "Notion 1"), named("b", "Work", editable: false)], "composio-slack": nil]
        guard case .ready(let overview)? = try? await Catalog.load(server: server, teamId: "t") else { check(false, "the page loads"); return }
        check(overview.rows.map(\.label) == ["Notion 1", "Work", "Slack", "Sentry"], "names and numbers label the rows, the plain label stands in without them")
        check(server.calls.filter { $0.hasPrefix("names") }.sorted() == ["names composio-notion", "names composio-sentry", "names composio-slack"],
              "names are read once per service, under the catalog's own type")
        check(overview.rows.map(\.canRename) == [true, false, false, false], "only an editable named connection renames")
        check(overview.rows.map(\.canReconnect) == [false, false, true, false], "reconnect shows for needs_reconnect, not for Sentry")
        check(overview.rows[2].reconnectRoute == "start", "a plain service reconnects through start")

        // The line under a connection.
        check(Catalog.status(overview.rows[2]).hasSuffix("Reconnect required"), "a connection to reconnect says so")
        check(Catalog.status(overview.rows[0]).hasSuffix("Only me"), "a personal connection says only me")
        var project = connection("p", toolkit: "posthog")
        project.project = "bound"
        check(Catalog.status(Catalog.rows([project], names: [:], capabilities: .none)[0]).hasSuffix("Project confirmed"), "a bound project says confirmed")

        // The connection list reads the number and the project, and drops what it cannot read.
        let parsed = Connect.parseConnections(json(#"{"version":1,"connections":[{"id":"a","toolkit":"notion","serviceName":"Composio Notion","status":"active","displayName":"Notion","number":2,"project":"pending"},{"id":"b","toolkit":"Bad Slug","serviceName":"X","status":"active","displayName":"X"}]}"#))
        check(parsed?.count == 1 && parsed?[0].number == 2 && parsed?[0].project == "pending", "the number and the project are read")
        check(parsed?[0].serviceName == "Mexerica Plugins Notion", "the vendor's name is shown as Mexerica Plugins")
        check(Connect.parseConnections(json(#"{"version":2,"connections":[]}"#)) == nil, "another list version is no catalog")

        // Whether a connection can go to the team, and the account in the service: read when the server sends them,
        // left out on an older server, and a value of another type is read as absent without dropping the row.
        let sent = Connect.parseConnections(json(#"""
        {"version":1,"connections":[
          {"id":"g1","toolkit":"gmail","serviceName":"Gmail","status":"active","displayName":"Gmail 1","name":null,"number":1,"shareable":false,"identity":"ana@example.test"},
          {"id":"g2","toolkit":"gmail","serviceName":"Gmail","status":"active","displayName":"Gmail 2","name":null,"number":2,"shareable":true,"identity":null},
          {"id":"g3","toolkit":"gmail","serviceName":"Gmail","status":"active","displayName":"Gmail 3","name":null,"number":3,"shareable":"no","identity":"  "},
          {"id":"g4","toolkit":"gmail","serviceName":"Gmail","status":"active","displayName":"Gmail 4","name":null,"number":4}]}
        """#)) ?? []
        check(sent.map(\.id) == ["g1", "g2", "g3", "g4"], "rows with or without the new fields are all read")
        check(sent.map(\.shareable) == [false, true, nil, nil], "shareable is read only as a boolean: \(sent.map(\.shareable))")
        check(sent.map(\.identity) == ["ana@example.test", nil, nil, nil], "identity is read only as a non-blank string")
        let privateRow = Catalog.Row(connection: sent[0], label: "Gmail 1", named: nil, reconnectRoute: "start")
        let sharedRow = Catalog.Row(connection: sent[1], label: "Gmail 2", named: nil, reconnectRoute: "start")
        let olderRow = Catalog.Row(connection: sent[3], label: "Gmail 4", named: nil, reconnectRoute: "start")
        check(!Catalog.canShare(privateRow, shares: true, hasTeam: true), "a private connection is not offered to the team")
        check(Catalog.privateNote(privateRow) == "Account brought over from the direct Google connection: it stays only with you.",
              "a private connection says why it stays with the person")
        check(Catalog.canShare(sharedRow, shares: true, hasTeam: true) && Catalog.canShare(olderRow, shares: true, hasTeam: true),
              "true, or an older server that says nothing, offers it as today")
        check(Catalog.privateNote(sharedRow) == nil && Catalog.privateNote(olderRow) == nil, "only a private connection has the note")
        check(!Catalog.canShare(sharedRow, shares: true, hasTeam: false), "with no team chosen there is no share")
        check(!Catalog.canShare(sharedRow, shares: false, hasTeam: true), "a server that does not share offers nothing")
        check(Catalog.status(privateRow) == "Gmail · ana@example.test · Only me", "the row shows the account in the service")
        check(Catalog.status(olderRow) == "Gmail · Only me", "no account, the line as today")
        let sameAsLabel = Catalog.Row(connection: sent[0], label: "ana@example.test", named: nil, reconnectRoute: "start")
        check(Catalog.status(sameAsLabel) == "Gmail · Only me", "an account already in the label is not repeated")
        check(Catalog.removeChanged("composio_connection_changed") && !Catalog.removeChanged("connection_not_found") && !Catalog.removeChanged(nil),
              "a connection that changed meanwhile has its own message on remove")

        // Services: only the right shapes, the vendor's name never shows, own-step services stay out.
        let page = Catalog.parsePage(json(#"""
        {"items":[{"slug":"notion","name":"Notion","description":"Pages by Composio","authState":"composio_managed","logoUrl":"https://x/y.png"},
                  {"slug":"sentry","name":"Sentry","description":"","authState":"composio_managed"},
                  {"slug":"gmail","name":"Gmail","description":"","authState":"personal_key"},
                  {"slug":"x","name":"X","description":"","authState":"needs_setup"},
                  {"slug":"bad","name":"Bad","description":"","authState":"unknown"},
                  {"slug":"Bad Slug","name":"Bad","description":"","authState":"needs_setup"},
                  {"slug":"nodesc","name":"N","authState":"needs_setup"}],"nextCursor":"c2"}
        """#))
        check(page.items.map(\.slug) == ["notion", "sentry", "gmail", "x"], "rows of a shape this app does not know are left out")
        check(page.nextCursor == "c2", "the next cursor is read")
        check(page.items[0].description == "Pages by Mexerica Plugins", "a description says Mexerica Plugins")
        check(page.items.filter(Catalog.isListed).map(\.slug) == ["notion", "gmail", "x"], "a service with its own steps is not listed")
        check(!Catalog.showSetupServices, "services that need setup start hidden")
        check(page.items.filter { Catalog.isShown($0) }.map(\.slug) == ["notion", "gmail"], "the search leaves out a service that needs setup")
        check(page.items.filter { Catalog.isShown($0, showSetup: true) }.map(\.slug) == ["notion", "gmail", "x"],
              "turned on, the service that needs setup is listed again")
        check(Catalog.parsePage(json(#"{"items":[]}"#)).nextCursor == nil, "no cursor ends the list")
        check(Catalog.parsePage(json(#"{"items":[],"nextCursor":null}"#)).nextCursor == nil, "a null cursor ends the list")
        check(Catalog.parsePage(nil) == Catalog.Page(items: [], nextCursor: nil), "no body is an empty page")

        // Which services connect: only the plain sign-in; the others are off, with their notice.
        check(page.items.map(Catalog.canConnect) == [true, true, false, false], "only composio_managed connects")
        check(Catalog.hasBlocked(page.items.filter(Catalog.isListed)), "a blocked service shows the notice")
        check(!Catalog.hasBlocked([entry("notion")]), "no blocked service, no notice")
        check(Catalog.authLabel(entry("a")) == "Connects with sign-in" && Catalog.authLabel(entry("a", auth: "personal_key")) == "Connects with your key"
              && Catalog.authLabel(entry("a", auth: "needs_setup")) == "Needs setup", "each state has its label")

        // Show more: the next page follows the first, without repeats.
        let more = Catalog.appending(Catalog.Page(items: [entry("b"), entry("c")], nextCursor: nil), to: [entry("a"), entry("b")])
        check(more.map(\.slug) == ["a", "b", "c"], "a service already shown is not shown again")
        let twice = Catalog.appending(Catalog.Page(items: [entry("a"), entry("a"), entry("b")], nextCursor: nil), to: [])
        check(twice.map(\.slug) == ["a", "b"], "a service repeated in one page is shown once")
        check(Catalog.trimmedQuery("  notion \n") == "notion" && Catalog.trimmedQuery(String(repeating: "a", count: 300)).count == 120, "the search is trimmed to 120")

        // Connecting: start with the route, open the page, finish with the code of the return.
        let connect = FakeServer()
        let returned = URL(string: "mexerica://composio-connection?state=state-1&code=abc")!
        let done = await Catalog.connect(server: connect, teamId: "t", toolkit: "notion", route: "start", open: { _ in .returned(returned) })
        check(done == .connected(connection("new", toolkit: "notion")), "a return with a code connects")
        check(connect.started.count == 1 && connect.started[0].toolkit == "notion" && connect.started[0].route == "start"
              && connect.started[0].reconnect == nil, "a new connection starts without reconnect")
        check(connect.completed.count == 1 && connect.completed[0].state == "state-1" && connect.completed[0].code == "abc"
              && !connect.completed[0].asNew, "the code finishes the flow of its own state")

        let reconnect = FakeServer()
        _ = await Catalog.connect(server: reconnect, teamId: "t", toolkit: "slack", route: "start", reconnect: "c", open: { _ in .returned(returned) })
        check(reconnect.started[0].reconnect == "c", "reconnecting names the connection")

        let foreign = FakeServer()
        let other = URL(string: "mexerica://composio-connection?state=other&code=abc")!
        check(await Catalog.connect(server: foreign, teamId: "t", toolkit: "notion", route: "start", open: { _ in .returned(other) }) == .failed(.failed),
              "another flow's return never finishes this one")
        check(foreign.completed.isEmpty, "nothing is finished for a return that is not this flow's")
        let refused = FakeServer()
        let denied = URL(string: "mexerica://composio-connection?state=state-1&error=access_denied")!
        check(await Catalog.connect(server: refused, teamId: "t", toolkit: "notion", route: "start", open: { _ in .returned(denied) }) == .cancelled,
              "a refused sign-in is a cancel, with no message")
        let closed = FakeServer()
        check(await Catalog.connect(server: closed, teamId: "t", toolkit: "notion", route: "start", open: { _ in .cancelled }) == .cancelled, "closing the sheet cancels")
        check(closed.completed.isEmpty, "a closed sheet finishes nothing")
        check(await Catalog.connect(server: closed, teamId: "t", toolkit: "notion", route: "start", open: { _ in .failed }) == .failed(.failed), "a sheet that fails is a failure")

        let limited = FakeServer()
        limited.startFails = "composio_connection_limit"
        check(await Catalog.connect(server: limited, teamId: "t", toolkit: "notion", route: "start", open: { _ in .cancelled }) == .failed(.limit),
              "a refused start says why")
        let mismatch = FakeServer()
        mismatch.completeFails = "composio_identity_mismatch"
        check(await Catalog.connect(server: mismatch, teamId: "t", toolkit: "slack", route: "start", reconnect: "c", open: { _ in .returned(returned) })
              == .otherAccount(state: "state-1", code: "abc"), "another account asks before it is kept")
        check(await Catalog.complete(server: mismatch, teamId: "t", state: "state-1", code: "abc", asNew: true) == .connected(connection("new", toolkit: "notion")),
              "Add as new keeps it as a new connection")
        check(mismatch.completed.last?.asNew == true, "Add as new sends asNew")

        // Words: Mexerica Plugins, never the vendor.
        let reasons: [Connect.ConnectError] = [.limit, .pendingLimit, .needsSetup, .notConfigured, .failed, .otherAccount]
        check(reasons.allSatisfy { !(Catalog.message($0) ?? "").lowercased().contains("composio") }, "no message names the vendor")
        check(Catalog.message(.cancelled) == nil, "a cancel says nothing")

        // Rename: the trimmed name on the revision read; an empty name brings back the automatic one.
        let rename = FakeServer()
        let row = overview.rows[0]
        check(await (try? Catalog.rename(server: rename, row: row, to: "  Team  ")) == true, "a name renames")
        check(rename.renamed.count == 1 && rename.renamed[0].service == "composio-notion" && rename.renamed[0].id == "a"
              && rename.renamed[0].name == "Team" && rename.renamed[0].revision == 3, "the rename names the type, the id, the name and the revision")
        check(await (try? Catalog.rename(server: rename, row: row, to: "   ")) == true && rename.renamed.last?.name == nil, "an empty name resets")
        check(await (try? Catalog.rename(server: rename, row: row, to: String(repeating: "a", count: 65))) == false && rename.renamed.count == 2,
              "a name over 64 characters sends nothing")
        check(await (try? Catalog.rename(server: rename, row: overview.rows[1], to: "X")) == false && rename.renamed.count == 2, "a locked name sends nothing")
        check(await (try? Catalog.rename(server: rename, row: overview.rows[2], to: "X")) == false && rename.renamed.count == 2,
              "a connection without a name entry sends nothing")
        check(Catalog.renameError("connection_name_unavailable") == .inUse && Catalog.renameError("invalid_connection_name") == .invalid
              && Catalog.renameError("connection_name_changed") == .stale && Catalog.renameError("connection_names_changed") == .stale
              && Catalog.renameError("connection_identity_changed") == .stale && Catalog.renameError(nil) == .other, "rename errors")
        check(Catalog.message(.other, fallback: "boom") == "boom", "another error shows the server's words")

        // Both ways: this app, before the catalog page, sent none of these calls, and the card's calls are unchanged.
        let body = Connect.parseCapabilities(json(#"{"composioCatalog":true,"composioConnections":true,"chatConnect":3,"composioProjectConnectors":true,"composioHostedPersonalKey":["posthog","brave_search"],"composioBraveQuery":true}"#))
        check(Catalog.reconnectRoute("notion", body) == "start" && Catalog.reconnectRoute("sentry", body) == nil
              && Catalog.reconnectRoute("posthog", body) == "start-personal-key" && Catalog.reconnectRoute("brave_search", body) == "start-personal-key"
              && Catalog.reconnectRoute("context7", body) == nil, "a reconnect uses the route the server prepared, or none")
        check(Catalog.reconnectRoute("posthog", .none) == nil && Catalog.reconnectRoute("notion", .none) == "start",
              "without the server's preparation, only a plain service reconnects")

        print("MexericaCatalogTests passed")
    }
}
