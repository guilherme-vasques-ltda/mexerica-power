import Foundation
import Observation

/// The server's `official-mcp` routes, as the model uses them; a refusal throws `MexericaOfficialMcp.Failure`.
protocol MexericaOfficialMcpServer: Sendable {
    /// Nil on a server without the routes (404).
    func list(teamId: String) async throws -> [MexericaOfficialMcp.Provider]?
    /// The provider's sign-in page.
    func start(teamId: String, provider: String, initiator: String, acceptBroad: Bool) async throws -> URL
    func complete(teamId: String, provider: String, state: String, code: String, initiator: String) async throws
    /// False when the provider could not revoke the access.
    func disconnect(teamId: String, provider: String) async throws -> Bool
}

extension MexericaOfficialMcp {
    /// The server's refusal, by its code.
    struct Failure: Error, Equatable {
        let code: String?
        let status: Int
    }

    /// How the system's sign-in sheet ended.
    enum SheetResult: Equatable, Sendable {
        case returned(URL)
        case cancelled
        case failed
    }
}

/// The person's official MCP cards for one team (MEP-1032). `providers` stays nil (no card drawn) until the
/// server lists them and goes back to nil on a 404, as an older server answers. A sign-in's proof lives only in
/// `connect`, so only the sheet this instance opened can complete it.
@MainActor @Observable
final class MexericaOfficialMcpModel {
    struct Notice: Equatable {
        let text: String
        let warning: Bool
    }

    private(set) var providers: [MexericaOfficialMcp.Provider]?
    private(set) var busy: String?
    var notice: Notice?
    /// The provider whose sheet is open.
    var opened: String?
    /// The provider asked about before disconnecting.
    var disconnecting: String?

    @ObservationIgnored private var server: (any MexericaOfficialMcpServer)?
    @ObservationIgnored private var teamId = ""
    @ObservationIgnored private let sheet: @MainActor (URL) async -> MexericaOfficialMcp.SheetResult

    init(sheet: @escaping @MainActor (URL) async -> MexericaOfficialMcp.SheetResult) {
        self.sheet = sheet
    }

    func provider(_ id: String?) -> MexericaOfficialMcp.Provider? { providers?.first { $0.id == id } }

    /// Providers placed under the catalog category with this server id.
    func providers(in category: String) -> [MexericaOfficialMcp.Provider] {
        (providers ?? []).filter { $0.known.category == category }
    }

    /// A failure other than a missing route keeps what the list showed.
    func load(server: any MexericaOfficialMcpServer, teamId: String) async {
        if self.teamId != teamId {
            providers = nil
            opened = nil
            disconnecting = nil
            notice = nil
        }
        self.server = server
        self.teamId = teamId
        await reload()
    }

    func reload() async {
        guard let server else { return }
        let team = teamId
        do {
            let listed = try await server.list(teamId: team)
            if teamId == team { providers = listed }
        } catch {}
    }

    /// Opens the provider's sign-in and completes its return; a broad-only provider needs `acceptBroad`.
    func connect(_ provider: MexericaOfficialMcp.Provider, acceptBroad: Bool) async {
        guard let server, busy == nil, MexericaOfficialMcp.canStart(provider, acceptedBroad: acceptBroad) else { return }
        let team = teamId
        busy = provider.id
        defer { busy = nil }
        notice = nil
        let initiator = MexericaOfficialMcp.newInitiator()
        do {
            let url = try await server.start(teamId: team, provider: provider.id, initiator: initiator, acceptBroad: provider.broadOnly && acceptBroad)
            guard MexericaOfficialMcp.isAuthorizeLink(provider.id, url) else { return fail(nil) }
            switch await sheet(url) {
            case .cancelled: return
            case .failed: return fail(nil)
            case .returned(let callback):
                guard let returned = MexericaOfficialMcp.parseReturn(callback, provider: provider.id) else { return fail(nil) }
                guard returned.error == nil, let state = returned.state, let code = returned.code else { return fail(returned.error ?? "missing_code") }
                try await server.complete(teamId: team, provider: provider.id, state: state, code: code, initiator: initiator)
                guard teamId == team else { return }
                notice = Notice(text: MexericaOfficialMcp.connected(provider.known.name), warning: false)
                opened = nil
            }
        } catch {
            fail((error as? MexericaOfficialMcp.Failure)?.code)
        }
        await reload()
    }

    /// Disconnects; a provider that kept the access is told in a warning.
    func disconnect(_ id: String) async {
        guard let server, busy == nil, let name = MexericaOfficialMcp.known(id)?.name else { return }
        busy = id
        defer { busy = nil }
        notice = nil
        do {
            let revoked = try await server.disconnect(teamId: teamId, provider: id)
            notice = Notice(text: MexericaOfficialMcp.disconnected(name, revoked: revoked), warning: !revoked)
            opened = nil
        } catch {
            fail((error as? MexericaOfficialMcp.Failure)?.code)
        }
        await reload()
    }

    private func fail(_ code: String?) {
        notice = Notice(text: MexericaOfficialMcp.errorText(code), warning: true)
    }
}
