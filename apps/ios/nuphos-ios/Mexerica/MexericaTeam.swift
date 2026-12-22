import Foundation

/// Team connections and the requests to share a member's own (MEP-96), as Desktop reads them. An
/// administrator connects for the team, chooses who may use each connection and reviews the requests; a
/// member sees the ones that list them and asks to share their own. Nothing appears, and no team route is
/// called, on a server that does not announce them (MEP-52). Nothing here draws anything, so it builds and
/// is tested without UIKit.
enum MexericaTeam {
    typealias Connect = MexericaChatConnect
    typealias Catalog = MexericaCatalog

    // MARK: - Server

    /// The calls these screens make; the app's is `MexericaChatConnectAPI`.
    protocol Server {
        /// Nil when the server has no team connections or lists them in a version this app does not read.
        func teamConnections(teamId: String) async throws -> [Connection]?
        func startTeam(teamId: String, toolkit: String, reconnect: String?) async throws -> (state: String, url: URL)
        func completeTeam(teamId: String, state: String, code: String, asNew: Bool) async throws -> Connect.Connection
        func setMembers(teamId: String, id: String, members: [String], revision: Int) async throws
        func removeTeam(teamId: String, id: String) async throws
        func teamNames(teamId: String, service: String) async throws -> [Connect.NamedConnection]?
        func setTeamName(teamId: String, service: String, id: String, name: String?, revision: Int) async throws
        /// Nil when the server has no share requests.
        func shareRequests(teamId: String) async throws -> [ShareRequest]?
        /// The people who are in the team now.
        func teamPeople(teamId: String) async throws -> [Person]
        func requestShare(teamId: String, id: String) async throws
        func approveShare(teamId: String, connectionId: String, revision: Int, name: String?) async throws
        func declineShare(teamId: String, connectionId: String) async throws
        func unshare(teamId: String, connectionId: String) async throws
        /// The server's error code for a refused call; nil for anything else.
        func errorCode(_ error: Error) -> String?
    }

    /// Someone in the team, as these screens name them.
    struct Person: Equatable, Identifiable, Sendable {
        let id: String
        let name: String
    }

    // MARK: - What the server announced

    struct Screens: Equatable, Sendable {
        var team = false
        var shares = false
        /// The server says who owns a shared connection, so only that owner sees "Make private".
        var ownership = false
        /// A stopped connection reconnects as the same one instead of a new one.
        var reconnect = false
    }

    static func screens(_ capabilities: Connect.Capabilities) -> Screens {
        let team = capabilities.connections && capabilities.teamConnections
        return Screens(team: team, shares: team && capabilities.shareRequests,
                       ownership: team && capabilities.teamOwnership, reconnect: team && capabilities.teamReconnect)
    }

    // MARK: - Contract

    struct Admin: Equatable, Sendable {
        let memberAllowList: [String]
        let listRevision: Int
        let authorizedBy: String?
    }

    struct Connection: Equatable, Identifiable, Sendable {
        let connection: Connect.Connection
        /// Whoever connected it left the team: it needs reconnecting.
        let stopped: Bool
        /// Only an administrator reads who may use it.
        let admin: Admin?
        /// Nil on a server that does not say (an older one).
        let viewerIsOwner: Bool?
        let fromShare: Bool?

        var id: String { connection.id }
    }

    private static func count(_ value: JSONValue?) -> Int? {
        guard let number = value?.numberValue, number >= 0, number <= 9_007_199_254_740_991, number.rounded() == number
        else { return nil }
        return Int(number)
    }

    static func parseConnection(_ row: JSONValue?) -> Connection? {
        guard let row, let base = Connect.parseConnection(row) else { return nil }
        var admin: Admin?
        if let list = row["memberAllowList"]?.arrayValue, let revision = count(row["listRevision"]) {
            admin = Admin(memberAllowList: list.compactMap(\.stringValue), listRevision: revision,
                          authorizedBy: row["authorizedBy"]?.stringValue)
        }
        return Connection(connection: base, stopped: row["orphanedAt"]?.stringValue != nil, admin: admin,
                          viewerIsOwner: row["viewerIsOwner"]?.boolValue, fromShare: row["fromShare"]?.boolValue)
    }

    /// Version 1 of the team list; any other version reads as "none".
    static func parseConnections(_ body: JSONValue?) -> [Connection]? {
        guard body?["version"]?.numberValue == 1, let rows = body?["connections"]?.arrayValue else { return nil }
        return rows.compactMap(parseConnection)
    }

    struct Preview: Equatable, Sendable {
        let name: String?
        let number: Int
        let displayName: String
        let nameAvailable: Bool
        let revision: Int
    }

    /// A member's own connection offered to the team, with the name and number it will take there.
    struct ShareRequest: Equatable, Identifiable, Sendable {
        let connectionId: String
        let requestedBy: String
        let createdAt: String
        let toolkit: String
        let serviceName: String
        let identity: String?
        let preview: Preview

        var id: String { connectionId }
    }

    static func parseShareRequest(_ row: JSONValue?) -> ShareRequest? {
        guard let row, let preview = row["preview"], preview.objectValue != nil,
              let connectionId = row["connectionId"]?.stringValue, let requestedBy = row["requestedBy"]?.stringValue,
              let createdAt = row["createdAt"]?.stringValue, let toolkit = row["toolkit"]?.stringValue,
              let serviceName = row["serviceName"]?.stringValue,
              row["identity"] == nil || row["identity"]?.isNull == true || row["identity"]?.stringValue != nil,
              preview["name"]?.isNull == true || preview["name"]?.stringValue != nil,
              let number = count(preview["number"]), let displayName = preview["displayName"]?.stringValue,
              let nameAvailable = preview["nameAvailable"]?.boolValue, let revision = count(preview["revision"])
        else { return nil }
        let name = preview["name"]?.stringValue
        return ShareRequest(
            connectionId: connectionId, requestedBy: requestedBy, createdAt: createdAt, toolkit: toolkit,
            serviceName: Connect.pluginsText(serviceName), identity: row["identity"]?.stringValue,
            preview: Preview(name: name, number: number, displayName: name == nil ? Connect.pluginsText(displayName) : displayName,
                             nameAvailable: nameAvailable, revision: revision))
    }

    /// Version 1 of the pending requests; any other version reads as "none".
    static func parseShareRequests(_ body: JSONValue?) -> [ShareRequest]? {
        guard body?["version"]?.numberValue == 1, let rows = body?["requests"]?.arrayValue else { return nil }
        return rows.compactMap(parseShareRequest)
    }

    // MARK: - Rows

    struct Row: Equatable, Identifiable, Sendable {
        let team: Connection
        /// The connection's name and number in the team; its plain label while there is none.
        let label: String
        let named: Connect.NamedConnection?
        let isAdmin: Bool
        let screens: Screens
        /// Only a plain sign-in connects for the team.
        let startable: Bool

        var id: String { team.id }
        var connection: Connect.Connection { team.connection }
        var needsReconnect: Bool { team.stopped || connection.status == "needs_reconnect" }
        var canReconnect: Bool { isAdmin && needsReconnect && startable }
        var canEditMembers: Bool { isAdmin && team.admin != nil && !team.stopped }
        var canRename: Bool { canEditMembers && named?.editable == true }
        var canRemove: Bool { isAdmin }
        /// The owner who shared it takes it back, on a server that says who that is; an older server keeps
        /// the button for everyone and refuses whoever may not.
        var canMakePrivate: Bool {
            guard screens.shares, !team.stopped else { return false }
            return screens.ownership ? team.viewerIsOwner == true && team.fromShare == true : true
        }
        /// The connection a reconnect signs in again; nil makes a new one, as an older server always does.
        var reconnectId: String? { screens.reconnect ? id : nil }
    }

    static func rows(_ connections: [Connection], names: [String: Connect.NamedConnection], isAdmin: Bool,
                     capabilities: Connect.Capabilities) -> [Row] {
        let screens = screens(capabilities)
        return connections.map { team in
            let named = names[team.id]
            return Row(team: team, label: named?.displayName ?? team.connection.displayName, named: named, isAdmin: isAdmin,
                       screens: screens, startable: Connect.startRoute(team.connection.toolkit, capabilities) == "start")
        }
    }

    struct Overview: Equatable, Sendable {
        var capabilities: Connect.Capabilities
        var isAdmin: Bool
        var rows: [Row]
        var requests: [ShareRequest]
        /// The last read of the requests failed; `requests` are the ones from the read before.
        var requestsFailed = false
        /// Read for an administrator only, who chooses among them.
        var people: [Person] = []

        var screens: Screens { MexericaTeam.screens(capabilities) }
        /// A member who is on no team connection sees nothing of them.
        var visible: Bool { isAdmin || !rows.isEmpty }
    }

    /// Nil on a server without team connections: nothing is shown, and nothing is called. `kept` is what the
    /// same team showed before: the requests and the people stay when they cannot be read again, and only an
    /// answer replaces them.
    static func load(server: Server, teamId: String, capabilities: Connect.Capabilities, isAdmin: Bool,
                     kept: Overview? = nil) async throws -> Overview? {
        let screens = screens(capabilities)
        guard screens.team, let connections = try await server.teamConnections(teamId: teamId) else { return nil }
        let names = await names(server: server, teamId: teamId, connections)
        var overview = Overview(capabilities: capabilities, isAdmin: isAdmin,
                                rows: rows(connections, names: names, isAdmin: isAdmin, capabilities: capabilities), requests: [])
        if isAdmin && screens.shares {
            do {
                overview.requests = try await server.shareRequests(teamId: teamId) ?? []
            } catch {
                overview.requests = kept?.requests ?? []
                overview.requestsFailed = true
            }
        }
        if isAdmin { overview.people = (try? await server.teamPeople(teamId: teamId)) ?? kept?.people ?? [] }
        return overview
    }

    /// The team names of every service the connections belong to; one that cannot be read keeps the plain label.
    static func names(server: Server, teamId: String, _ connections: [Connection]) async -> [String: Connect.NamedConnection] {
        var found: [String: Connect.NamedConnection] = [:]
        for toolkit in Set(connections.map(\.connection.toolkit)).sorted() {
            guard let rows = try? await server.teamNames(teamId: teamId, service: Connect.nameService(toolkit)) else { continue }
            for row in rows { found[row.id] = row }
        }
        return found
    }

    // MARK: - Connecting

    static func connect(server: Server, teamId: String, toolkit: String, reconnect: String? = nil,
                        open: (URL) async -> Catalog.Sheet) async -> Catalog.Outcome {
        await Catalog.connect(
            start: { try await server.startTeam(teamId: teamId, toolkit: toolkit, reconnect: reconnect) },
            finish: { try await server.completeTeam(teamId: teamId, state: $0, code: $1, asNew: $2) },
            errorCode: server.errorCode, open: open)
    }

    static func complete(server: Server, teamId: String, state: String, code: String, asNew: Bool) async -> Catalog.Outcome {
        await Catalog.complete(state: state, code: code, asNew: asNew,
                               with: { try await server.completeTeam(teamId: teamId, state: $0, code: $1, asNew: $2) },
                               errorCode: server.errorCode)
    }

    // MARK: - Who can use it

    enum Failure: Equatable, Sendable {
        case listChanged, memberUnknown, namesChanged, nameUnavailable, limit, forbidden, gone, unavailable, failed
    }

    static func failure(_ code: String?) -> Failure {
        switch code {
        case "composio_team_list_changed": .listChanged
        case "composio_team_member_unknown": .memberUnknown
        case "connection_names_changed": .namesChanged
        case "connection_name_unavailable": .nameUnavailable
        case "composio_connection_limit": .limit
        case "forbidden": .forbidden
        case "connection_not_found", "composio_connection_not_found": .gone
        case "composio_team_connections_disabled", "composio_share_requests_disabled": .unavailable
        default: .failed
        }
    }

    enum Saved: Equatable, Sendable {
        case saved
        /// Someone changed the list meanwhile: the connection as it is now, read again, to choose on.
        case listChanged(Connection?)
        case failed(Failure)
    }

    /// Saves who may use `connection` against the list's revision it was read with.
    static func saveMembers(server: Server, teamId: String, _ connection: Connection, members: Set<String>) async -> Saved {
        guard let admin = connection.admin else { return .failed(.forbidden) }
        do {
            try await server.setMembers(teamId: teamId, id: connection.id, members: members.sorted(), revision: admin.listRevision)
            return .saved
        } catch {
            let reason = failure(server.errorCode(error))
            guard reason == .listChanged else { return .failed(reason) }
            let fresh = try? await server.teamConnections(teamId: teamId)
            return .listChanged(fresh?.first { $0.id == connection.id })
        }
    }

    // MARK: - Names

    /// Renames a team connection on the revision it was read with; false when nothing could be sent.
    static func rename(server: Server, teamId: String, row: Row, to text: String) async throws -> Bool {
        guard row.canRename, let named = row.named else { return false }
        let name: String?
        switch Catalog.nameChange(text) {
        case .invalid: return false
        case .reset: name = nil
        case .set(let text): name = text
        }
        try await server.setTeamName(teamId: teamId, service: Connect.nameService(row.connection.toolkit), id: named.id,
                                     name: name, revision: named.revision)
        return true
    }

    // MARK: - Approving

    struct Approval: Equatable, Sendable {
        /// The new name to send; nil keeps the one the request previews.
        let name: String?
        /// The previewed name is taken and no other was chosen, or the one typed is too long.
        let blocked: Bool
        let nameTaken: Bool
        /// How the connection will read in the team.
        let shown: String
    }

    static func approval(_ request: ShareRequest, text: String) -> Approval {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let changed = !trimmed.isEmpty && trimmed != (request.preview.name ?? "")
        let taken = !request.preview.nameAvailable && !changed
        let shown: String
        if changed {
            shown = trimmed
        } else if request.preview.name == nil {
            shown = request.preview.displayName
        } else {
            shown = String(localized: "\(request.preview.displayName) · number \(request.preview.number)")
        }
        return Approval(name: changed ? trimmed : nil, blocked: taken || trimmed.count > Catalog.maxNameLength,
                        nameTaken: taken, shown: shown)
    }

    /// Approves `request` against the revision it was read with; false when the name blocks it and nothing is sent.
    static func approve(server: Server, teamId: String, _ request: ShareRequest, text: String) async throws -> Bool {
        let approval = approval(request, text: text)
        guard !approval.blocked else { return false }
        try await server.approveShare(teamId: teamId, connectionId: request.connectionId, revision: request.preview.revision,
                                      name: approval.name)
        return true
    }

    // MARK: - Words

    static func status(_ row: Row) -> String {
        let line: String
        if row.team.stopped {
            line = String(localized: "Stopped, needs reconnecting")
        } else if row.connection.status == "needs_reconnect" {
            line = String(localized: "Reconnect required")
        } else if let admin = row.isAdmin ? row.team.admin : nil {
            let count = admin.memberAllowList.count
            line = count == 0 ? String(localized: "No member can use it yet") : String(localized: "Members who can use it: \(count)")
        } else {
            line = String(localized: "Shared by the team")
        }
        return "\(row.connection.serviceName) · \(line)"
    }

    static func message(_ reason: Failure) -> String? {
        switch reason {
        case .listChanged: String(localized: "Someone changed this list meanwhile. Review it again and save.")
        case .memberUnknown: String(localized: "Only people in the team can be allowed.")
        case .namesChanged: String(localized: "The names changed meanwhile. Review the request again.")
        case .nameUnavailable: String(localized: "This name is already used in the team. Choose another one.")
        case .limit: String(localized: "The limit of catalog connections was reached.")
        case .forbidden: String(localized: "You can no longer do this in this team.")
        case .gone: String(localized: "This connection or request no longer exists.")
        case .unavailable: String(localized: "Team connections are not available on this server.")
        case .failed: nil
        }
    }

    /// Asking to share a connection that is not there any more says it could not be shared.
    static func shareMessage(_ reason: Failure) -> String? {
        reason == .gone ? String(localized: "Could not share this connection.") : message(reason)
    }

    /// The owner-only refusal an older server gives a member who may not take a connection back.
    static func makePrivateMessage(_ reason: Failure) -> String? {
        reason == .gone
            ? String(localized: "Only a connection shared from a member’s own account goes back to private, by that member or an administrator.")
            : message(reason)
    }
}
