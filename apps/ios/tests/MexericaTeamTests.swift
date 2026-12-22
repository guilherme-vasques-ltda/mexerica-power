import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { JSONValue.parse(text) }

private typealias Connect = MexericaChatConnect
private typealias Team = MexericaTeam

private struct Coded: Error { let code: String }

/// A server whose answers a test sets, that records every call the screens made.
private final class FakeServer: Team.Server {
    var connections: [Team.Connection]? = []
    var fresh: [Team.Connection]?
    var requests: [Team.ShareRequest]? = []
    var requestsFail = false
    var people: [Team.Person]? = []
    var names: [String: [Connect.NamedConnection]] = [:]
    var membersFails: String?
    var calls: [String] = []
    var started: [(toolkit: String, reconnect: String?)] = []
    var members: [(id: String, members: [String], revision: Int)] = []
    var approved: [(id: String, revision: Int, name: String?)] = []
    var renamed: [(service: String, id: String, name: String?, revision: Int)] = []

    func teamConnections(teamId: String) async throws -> [Team.Connection]? {
        calls.append("team \(teamId)")
        if let fresh, calls.filter({ $0.hasPrefix("team ") }).count > 1 { return fresh }
        return connections
    }
    func startTeam(teamId: String, toolkit: String, reconnect: String?) async throws -> (state: String, url: URL) {
        started.append((toolkit, reconnect))
        return ("state-1", URL(string: "https://connect.composio.dev/link/x")!)
    }
    func completeTeam(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection {
        calls.append("complete \(state) \(code) \(asNew)")
        return Connect.Connection(id: "new", toolkit: "notion", serviceName: "Notion", status: "active", displayName: "Notion", name: nil)
    }
    func setMembers(teamId: String, id: String, members list: [String], revision: Int) async throws {
        members.append((id, list, revision))
        if let code = membersFails { throw Coded(code: code) }
    }
    func removeTeam(teamId: String, id: String) async throws { calls.append("remove \(id)") }
    func teamNames(teamId: String, service: String) async throws -> [Connect.NamedConnection]? {
        calls.append("names \(service)")
        return names[service]
    }
    func setTeamName(teamId: String, service: String, id: String, name: String?, revision: Int) async throws {
        renamed.append((service, id, name, revision))
    }
    func shareRequests(teamId: String) async throws -> [Team.ShareRequest]? {
        calls.append("requests")
        if requestsFail { throw Coded(code: "x") }
        return requests
    }
    func teamPeople(teamId: String) async throws -> [Team.Person] {
        calls.append("people")
        guard let people else { throw Coded(code: "x") }
        return people
    }
    func requestShare(teamId: String, id: String) async throws { calls.append("ask \(id)") }
    func approveShare(teamId: String, connectionId: String, revision: Int, name: String?) async throws {
        approved.append((connectionId, revision, name))
    }
    func declineShare(teamId: String, connectionId: String) async throws { calls.append("decline \(connectionId)") }
    func unshare(teamId: String, connectionId: String) async throws { calls.append("unshare \(connectionId)") }
    func errorCode(_ error: Error) -> String? { (error as? Coded)?.code }
}

private let oldServer = #"{"composioCatalog":true,"composioConnections":true}"#
private let teamServer = #"{"composioCatalog":true,"composioConnections":true,"composioTeamConnections":1,"composioShareRequests":1}"#
private let newServer = #"{"composioCatalog":true,"composioConnections":true,"composioTeamConnections":1,"composioShareRequests":1,"composioTeamOwnership":1,"composioTeamReconnect":1}"#

private func caps(_ text: String) -> Connect.Capabilities { Connect.parseCapabilities(json(text)) }

private func row(_ text: String) -> Team.Connection { Team.parseConnection(json(text))! }

private let base = #""toolkit":"notion","serviceName":"Notion","status":"active","displayName":"Notion""#
private let adminView = #""memberAllowList":["m1","m2"],"listRevision":4,"authorizedBy":"a1""#

private let requestText = #"{"version":1,"requests":[{"connectionId":"c9","requestedBy":"m1","createdAt":"2026-12-01T00:00:00Z","toolkit":"notion","serviceName":"Composio Notion","identity":"me@example.com","preview":{"name":"Docs","number":2,"displayName":"Docs","nameAvailable":false,"revision":7}}]}"#

@main
enum MexericaTeamTests {
    static func main() async {
        // Announcements: an older server, or one that sends something else than 1, shows none of it (MEP-52).
        for text in [oldServer, #"{"composioCatalog":true,"composioConnections":true,"composioTeamConnections":true}"#,
                     #"{"composioCatalog":true,"composioTeamConnections":1}"#, "{}"] {
            check(Team.screens(caps(text)) == Team.Screens(), "no team screens without the announcement: \(text)")
        }
        check(Team.screens(caps(#"{"composioCatalog":true,"composioConnections":true,"composioShareRequests":1,"composioTeamOwnership":1,"composioTeamReconnect":1}"#)) == Team.Screens(),
              "the newer announcements mean nothing without team connections")
        check(Team.screens(caps(teamServer)) == Team.Screens(team: true, shares: true), "the #218 server")
        check(Team.screens(caps(newServer)) == Team.Screens(team: true, shares: true, ownership: true, reconnect: true), "the newest server")

        // An older server: nothing is called, not even the list.
        let silent = FakeServer()
        let none = try? await Team.load(server: silent, teamId: "t1", capabilities: caps(oldServer), isAdmin: true)
        check(none == nil && silent.calls.isEmpty, "a server without team connections gets no team call")

        // Contract: a row with and without the administrator's view, and without the newer fields.
        let member = row("{\"id\":\"c1\",\(base)}")
        check(member.admin == nil && !member.stopped && member.viewerIsOwner == nil && member.fromShare == nil,
              "an older server's row reads with no owner fields")
        let admin = row("{\"id\":\"c2\",\(base),\(adminView),\"orphanedAt\":\"2026-12-01T00:00:00Z\",\"viewerIsOwner\":true,\"fromShare\":false}")
        check(admin.admin == Team.Admin(memberAllowList: ["m1", "m2"], listRevision: 4, authorizedBy: "a1") && admin.stopped
              && admin.viewerIsOwner == true && admin.fromShare == false, "the administrator's view and the owner fields")
        check(row("{\"id\":\"c3\",\(base),\"memberAllowList\":[],\"listRevision\":-1}").admin == nil, "a bad revision is no admin view")
        check(Team.parseConnections(json(#"{"version":2,"connections":[]}"#)) == nil && Team.parseConnections(json("[]")) == nil,
              "another version reads as none")
        check(Team.parseConnections(json("{\"version\":1,\"connections\":[{\"id\":\"c1\",\(base)},{\"id\":\"bad\"}]}"))?.map(\.id) == ["c1"],
              "a row this app cannot read is left out")

        // Share requests: the provider's word never shows, and a bad row is left out.
        let requests = Team.parseShareRequests(json(requestText))
        check(requests?.count == 1 && requests?[0].serviceName == "Mexerica Plugins Notion" && requests?[0].identity == "me@example.com"
              && requests?[0].preview == Team.Preview(name: "Docs", number: 2, displayName: "Docs", nameAvailable: false, revision: 7),
              "a request reads with its account, who asked and the name it takes")
        check(Team.parseShareRequests(json(#"{"version":1,"requests":[{"connectionId":"c9"}]}"#)) == [], "a partial request is left out")
        check(Team.parseShareRequests(json(#"{"version":3,"requests":[]}"#)) == nil, "another version reads as none")
        let request = requests![0]

        // Approving: a taken name blocks Approve until another one is chosen.
        check(Team.approval(request, text: "").blocked && Team.approval(request, text: " Docs ").blocked, "the taken name blocks")
        let other = Team.approval(request, text: " Team docs ")
        check(!other.blocked && other.name == "Team docs" && other.shown == "Team docs", "another name unblocks it")
        check(Team.approval(request, text: String(repeating: "x", count: 65)).blocked, "a name that is too long blocks")
        let free = Team.ShareRequest(connectionId: "c8", requestedBy: "m1", createdAt: "", toolkit: "notion", serviceName: "Notion", identity: nil,
                                     preview: Team.Preview(name: nil, number: 3, displayName: "Notion 3", nameAvailable: true, revision: 1))
        check(Team.approval(free, text: "").name == nil && !Team.approval(free, text: "").blocked && Team.approval(free, text: "").shown == "Notion 3",
              "a free automatic name approves as it is")
        let named = Team.ShareRequest(connectionId: "c7", requestedBy: "m1", createdAt: "", toolkit: "notion", serviceName: "Notion", identity: nil,
                                      preview: Team.Preview(name: "Docs", number: 2, displayName: "Docs", nameAvailable: true, revision: 1))
        check(Team.approval(named, text: "Docs").shown == "Docs · number 2" && Team.approval(named, text: "Docs").name == nil,
              "the previewed name shows with its number")
        let approving = FakeServer()
        check((try? await Team.approve(server: approving, teamId: "t1", request, text: "")) == false && approving.approved.isEmpty,
              "a blocked approval sends nothing")
        check((try? await Team.approve(server: approving, teamId: "t1", request, text: "Team docs")) == true
              && approving.approved.count == 1 && approving.approved[0].revision == 7 && approving.approved[0].name == "Team docs",
              "an approval goes on the request's revision with the new name")

        // Loading as an administrator: the list, its team names and the requests.
        let server = FakeServer()
        server.connections = [admin, row("{\"id\":\"c4\",\(base),\(adminView)}")]
        server.names = ["composio-notion": [Connect.NamedConnection(id: "c4", displayName: "Docs 2", revision: 5, editable: true)]]
        server.requests = requests
        guard let loaded = try? await Team.load(server: server, teamId: "t1", capabilities: caps(teamServer), isAdmin: true) else {
            return check(false, "the administrator's screens load")
        }
        check(server.calls == ["team t1", "names composio-notion", "requests", "people"], "the reads: \(server.calls)")
        check(loaded.requests.count == 1 && loaded.visible && loaded.rows.map(\.label) == ["Notion", "Docs 2"], "rows take their team names")
        let stopped = loaded.rows[0], live = loaded.rows[1]
        check(stopped.canReconnect && stopped.canRemove && !stopped.canEditMembers && !stopped.canRename && !stopped.canMakePrivate,
              "a stopped connection offers Reconnect and Remove only")
        check(Team.status(stopped) == "Notion · Stopped, needs reconnecting" && Team.status(live) == "Notion · Members who can use it: 2",
              "the line under the name")
        check(live.canEditMembers && live.canRename && live.canRemove && !live.canReconnect, "a live connection for an administrator")

        // A member reads no requests and is shown nothing without a connection.
        let memberServer = FakeServer()
        let memberView = try? await Team.load(server: memberServer, teamId: "t1", capabilities: caps(teamServer), isAdmin: false)
        check(memberServer.calls == ["team t1"] && memberView?.visible == false, "a member with no team connection sees nothing")
        let memberRows = Team.rows([member], names: [:], isAdmin: false, capabilities: caps(teamServer))
        check(!memberRows[0].canRemove && !memberRows[0].canEditMembers && !memberRows[0].canReconnect && Team.status(memberRows[0]) == "Notion · Shared by the team",
              "a member only uses it")

        // Make private: the #218 behaviour without the ownership announcement, the owner only with it.
        check(memberRows[0].canMakePrivate, "an older server keeps Make private for everyone; it refuses who may not")
        check(Team.makePrivateMessage(.gone)?.contains("by that member or an administrator") == true, "and the refusal reads clearly")
        let owned = row("{\"id\":\"c5\",\(base),\"viewerIsOwner\":true,\"fromShare\":true}")
        let notMine = row("{\"id\":\"c6\",\(base),\"viewerIsOwner\":false,\"fromShare\":true}")
        let connected = row("{\"id\":\"c7\",\(base),\"viewerIsOwner\":true,\"fromShare\":false}")
        let newest = Team.rows([owned, notMine, connected, member], names: [:], isAdmin: true, capabilities: caps(newServer))
        check(newest.map(\.canMakePrivate) == [true, false, false, false], "with ownership, only the owner of a shared connection")
        check(!Team.rows([owned], names: [:], isAdmin: false, capabilities: caps(oldServer))[0].canMakePrivate, "nothing without share requests")

        // Reconnect: the same connection only on a server that announces it; a new one otherwise, as in #218.
        let reconnecting = FakeServer()
        let oldRow = Team.rows([admin], names: [:], isAdmin: true, capabilities: caps(teamServer))[0]
        let newRow = Team.rows([admin], names: [:], isAdmin: true, capabilities: caps(newServer))[0]
        check(oldRow.reconnectId == nil && newRow.reconnectId == "c2", "the reconnect target")
        for target in [oldRow, newRow] {
            let outcome = await Team.connect(server: reconnecting, teamId: "t1", toolkit: target.connection.toolkit, reconnect: target.reconnectId,
                                             open: { _ in .returned(URL(string: "mexerica://composio-connection?state=state-1&code=abc")!) })
            if case .connected = outcome {} else { check(false, "a team sign-in finishes: \(outcome)") }
        }
        check(reconnecting.started.map(\.reconnect) == [nil, "c2"] && reconnecting.calls == ["complete state-1 abc false", "complete state-1 abc false"],
              "the team routes, with the reconnect only when announced")
        let sentry = row(#"{"id":"c8","toolkit":"sentry","serviceName":"Sentry","status":"needs_reconnect","displayName":"Sentry","memberAllowList":[],"listRevision":0}"#)
        check(!Team.rows([sentry], names: [:], isAdmin: true, capabilities: caps(newServer))[0].canReconnect,
              "a service with steps of its own does not reconnect here")

        // Who can use it: saved on the revision read; a list changed meanwhile is read again.
        let saving = FakeServer()
        let editable = row("{\"id\":\"c4\",\(base),\(adminView)}")
        check(await Team.saveMembers(server: saving, teamId: "t1", editable, members: ["m3", "m1"]) == .saved
              && saving.members[0].members == ["m1", "m3"] && saving.members[0].revision == 4, "saved on the list's revision")
        saving.membersFails = "composio_team_list_changed"
        let changed = row("{\"id\":\"c4\",\(base),\"memberAllowList\":[\"m9\"],\"listRevision\":5}")
        saving.connections = [changed]
        let conflict = await Team.saveMembers(server: saving, teamId: "t1", editable, members: ["m1"])
        check(conflict == .listChanged(changed), "a 409 reads the list again: \(conflict)")
        saving.membersFails = "composio_team_member_unknown"
        check(await Team.saveMembers(server: saving, teamId: "t1", editable, members: ["x"]) == .failed(.memberUnknown), "an unknown member")
        check(await Team.saveMembers(server: saving, teamId: "t1", member, members: []) == .failed(.forbidden), "no admin view, nothing sent")

        // Renaming in the team space, on the revision read.
        let renaming = FakeServer()
        check((try? await Team.rename(server: renaming, teamId: "t1", row: loaded.rows[1], to: "  ")) == true
              && renaming.renamed.first?.name == nil && renaming.renamed.first?.revision == 5 && renaming.renamed.first?.service == "composio-notion",
              "an empty name brings back the automatic one")
        check((try? await Team.rename(server: renaming, teamId: "t1", row: stopped, to: "x")) == false, "a stopped connection is not renamed")

        // Errors: every documented code has words, the rest fall back to the server's.
        for (code, reason) in [("composio_team_list_changed", Team.Failure.listChanged), ("connection_name_unavailable", .nameUnavailable),
                               ("composio_connection_not_found", .gone), ("composio_share_requests_disabled", .unavailable), ("x", .failed)] {
            check(Team.failure(code) == reason, "error \(code)")
        }
        check(Team.message(.failed) == nil && Team.message(.listChanged) != nil, "messages")
        check(Team.shareMessage(.gone) == "Could not share this connection." && Team.failure("connection_not_found") == .gone,
              "a connection gone when asked to share says it could not be shared")
        check(Team.message(.gone) == "This connection or request no longer exists." && Team.shareMessage(.limit) == Team.message(.limit),
              "approving or declining keeps the no-longer-exists message")

        // Reading the same team again (MEP-242): a failed read of the requests keeps them and says so; only an
        // answered empty list clears them.
        func read(_ server: FakeServer, _ kept: Team.Overview?, isAdmin: Bool = true) async -> Team.Overview {
            (try? await Team.load(server: server, teamId: "t1", capabilities: caps(teamServer), isAdmin: isAdmin, kept: kept))!
        }
        let again = FakeServer()
        again.requests = requests
        let ana = Team.Person(id: "m1", name: "Ana"), bia = Team.Person(id: "m2", name: "Bia")
        again.people = [ana]
        let first = await read(again, nil)
        check(first.requests.count == 1 && !first.requestsFailed && first.people == [ana], "the first read")
        again.requestsFail = true
        again.people = nil
        let failed = await read(again, first)
        check(failed.requests == first.requests && failed.requestsFailed && failed.people == [ana],
              "a failed read keeps the requests and the people, and says the requests are old")
        let never = await read(again, nil)
        check(never.requests.isEmpty && never.requestsFailed, "a first read that fails says so instead of showing none")
        again.requestsFail = false
        again.requests = []
        // The people are read on every load (MEP-243): someone joins, then someone leaves.
        again.people = [ana, bia]
        let joined = await read(again, failed)
        check(joined.requests.isEmpty && !joined.requestsFailed && joined.people == [ana, bia], "an empty answer clears; a join shows")
        again.people = [bia]
        let left = await read(again, joined)
        check(left.people == [bia], "a removal shows")
        let plain = await read(again, left, isAdmin: false)
        check(plain.people.isEmpty && plain.requests.isEmpty, "a member keeps nothing an administrator read")

        print("MexericaTeamTests passed")
    }
}
