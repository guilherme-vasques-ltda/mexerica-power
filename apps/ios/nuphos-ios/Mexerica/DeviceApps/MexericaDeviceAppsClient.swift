#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI
import UIKit

/// Keeps this iPhone answering device app calls while the app is open (MEP-194). Once signed in and
/// in the foreground, it asks whether the server takes iPhones, registers this install under an
/// id and a secret kept in the Keychain for that server and account only, and waits for one call
/// at a time; the secret never goes to another server. In the background, or
/// for another account, it stops, a reading under way included, and nothing is answered; the
/// bot hears that Mexerica may need to be open. An older server, or one with the feature off,
/// never gets a request past the capabilities.
@MainActor
final class MexericaDeviceAppsClient {
    static let shared = MexericaDeviceAppsClient()

    struct Running: Equatable {
        let userId: String
        let token: String
    }

    private typealias Wire = MexericaDeviceAppsWire
    private var running: Running?
    /// This iPhone's id on the server once registered: the device the screen's grants name.
    private(set) var installationId: String?
    private var installedFor: String?
    let runner = MexericaDeviceAppsRunner()
    private var task: Task<Void, Never>?

    /// Starts for a signed-in person in the foreground; stops for anything else.
    func update(_ next: Running?) {
        guard next != running else { return }
        task?.cancel()
        task = nil
        running = next
        guard let next else { return }
        if next.userId != installedFor { installationId = nil }
        task = Task { await self.serve(next) }
    }

    private struct Install {
        let server: URL
        let id: String
        let credential: String
    }

    private struct Refused: Error {
        let status: Int
    }

    private func serve(_ person: Running) async {
        guard await supported(person.token), !Task.isCancelled, var install = await register(person) else { return }
        installationId = install.id
        installedFor = person.userId
        var pause: Duration = .seconds(2)
        var renewed = false
        while !Task.isCancelled {
            do {
                let (data, status) = try await send(
                    "GET", "\(Wire.installationsPath)/\(install.id)/next",
                    query: [URLQueryItem(name: "wait", value: String(Wire.waitSeconds))],
                    token: person.token, install: install, timeout: Wire.requestTimeout)
                // The secret is past its deadline: registering again starts a new install, with no
                // grants. Once per lapse, so a refusal never loops.
                if Wire.credentialExpired(status: status, data), !renewed {
                    renewed = true
                    guard let again = await register(person) else { return }
                    install = again
                    installationId = again.id
                    continue
                }
                // Removed, the feature went off, the session ended or the secret is no longer this
                // install's: the next time the app opens it asks and registers again.
                if [401, 403, 404].contains(status) { return }
                guard (200..<300).contains(status) else { throw Refused(status: status) }
                pause = .seconds(2)
                renewed = false
                guard let call = Wire.call(data) else { continue }
                _ = try await Wire.serve(
                    call, run: { await self.runner.run(app: $0.app, op: $0.op, args: $0.args) },
                    seal: { MexericaDeviceAppsSeal.seal($0, key: $1, call: $2) }
                ) {
                    try await self.answer(person.token, install, call.id, $0)
                }
            } catch {
                if Task.isCancelled { return }
                try? await Task.sleep(for: pause)
                pause = min(pause * 2, .seconds(60))
            }
        }
    }

    private func supported(_ token: String) async -> Bool {
        guard let data = try? await AgentChatAPI.send(
            "GET", Wire.capabilitiesPath, token: token, body: Optional<Int>.none, timeout: 15)
        else { return false }
        return Wire.supportsInstallations(data)
    }

    /// Keeps the id and secret in the Keychain, under this server and account; a new install's
    /// secret is given only this once, and a saved one goes back only to the server that gave it.
    /// A saved secret past its deadline is refused and its install removed: the saved pair is
    /// forgotten and the iPhone registers once more as a new install.
    private func register(_ person: Running, again: Bool = true) async -> Install? {
        let server = NuphosAPI.baseURL(for: person.token)
        guard let keys = Wire.keychainKeys(server: server, userId: person.userId) else { return nil }
        let saved = Keychain.read(keys.installation)
        let savedSecret = saved == nil ? nil : Keychain.read(keys.credential)
        let body = Wire.Registration(installationId: saved, credential: savedSecret, label: UIDevice.current.name)
        guard let payload = try? JSONEncoder().encode(body),
              let response = try? await send(
                  "POST", Wire.installationsPath, server: server, token: person.token, credential: nil,
                  body: payload, timeout: 15),
              !Task.isCancelled
        else { return nil }
        if saved != nil, again, Wire.credentialExpired(status: response.1, response.0) {
            Keychain.delete(keys.installation)
            Keychain.delete(keys.credential)
            return await register(person, again: false)
        }
        guard (200..<300).contains(response.1),
              let enrolled = Wire.enrolled(response.0)
        else { return nil }
        if let fresh = enrolled.credential {
            do {
                try Keychain.write(enrolled.id, for: keys.installation)
                try Keychain.write(fresh, for: keys.credential)
            } catch {
                return nil
            }
            return Install(server: server, id: enrolled.id, credential: fresh)
        }
        guard enrolled.id == saved, let savedSecret else { return nil }
        return Install(server: server, id: enrolled.id, credential: savedSecret)
    }

    /// The frame goes as it was encoded: numbers stay numbers and nothing is read twice.
    private func answer(_ token: String, _ install: Install, _ callId: String, _ frame: Data) async throws {
        let (_, status) = try await send(
            "POST", "\(Wire.installationsPath)/\(install.id)/results/\(callId)",
            token: token, install: install, body: frame, timeout: 30)
        if status == 401 { throw NuphosAPI.Failure.unauthorized }
        // 409: the call closed before this answer; the bot already heard it timed out or ended.
        guard (200..<300).contains(status) || status == 409 else { throw Refused(status: status) }
    }

    /// A request that carries the install's secret, only to the server that gave it.
    private func send(
        _ method: String, _ path: String, query: [URLQueryItem] = [], token: String, install: Install,
        body: Data? = nil, timeout: TimeInterval
    ) async throws -> (Data, Int) {
        try await send(
            method, path, query: query, server: install.server, token: token, credential: install.credential,
            body: body, timeout: timeout)
    }

    /// A request to one server that never follows a redirect, and never takes a secret elsewhere.
    private func send(
        _ method: String, _ path: String, query: [URLQueryItem] = [], server: URL, token: String,
        credential: String?, body: Data? = nil, timeout: TimeInterval
    ) async throws -> (Data, Int) {
        var components = URLComponents(url: server.appending(path: path), resolvingAgainstBaseURL: false)
        if !query.isEmpty { components?.queryItems = query }
        guard let url = components?.url else { throw URLError(.badURL) }
        if credential != nil, !Wire.mayCarrySecret(to: url, givenBy: server) { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        if let credential { request.setValue(credential, forHTTPHeaderField: Wire.credentialHeader) }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = body
        }
        let (data, response) = try await MexericaNoRedirect.data(for: request)
        return (data, response.statusCode)
    }
}

/// Ties the client to the signed-in person and to the app being in the foreground.
private struct MexericaDeviceAppsLink: ViewModifier {
    @Environment(AuthSession.self) private var session
    @Environment(\.scenePhase) private var phase

    private var running: MexericaDeviceAppsClient.Running? {
        guard phase != .background, AgeCheck.shared.opens, session.aiConsentAccepted, let token = session.token,
              case .signedIn(let user) = session.state
        else { return nil }
        return .init(userId: user.id, token: token)
    }

    func body(content: Content) -> some View {
        content.onChange(of: running, initial: true) { _, next in MexericaDeviceAppsClient.shared.update(next) }
    }
}

extension View {
    func mexericaDeviceApps() -> some View { modifier(MexericaDeviceAppsLink()) }
}
#endif
