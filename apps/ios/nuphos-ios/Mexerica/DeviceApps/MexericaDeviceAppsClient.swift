#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI
import UIKit

/// Keeps this iPhone answering device app calls while the app is open (MEP-194). Once signed in and
/// in the foreground, it asks whether the server takes iPhones, registers this install under an
/// id kept in the Keychain, and waits for one call at a time; in the background it stops, and the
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
    private var task: Task<Void, Never>?
    private let runner = MexericaDeviceAppsRunner()

    /// Starts for a signed-in person in the foreground; stops for anything else.
    func update(_ next: Running?) {
        guard next != running else { return }
        task?.cancel()
        task = nil
        running = next
        guard let next else { return }
        task = Task { await self.serve(next) }
    }

    private func keychainKey(_ userId: String) -> String { "mexerica.device-apps.installation.\(userId)" }

    private func serve(_ person: Running) async {
        guard await supported(person.token), let id = await register(person) else { return }
        var pause: Duration = .seconds(2)
        while !Task.isCancelled {
            do {
                let data = try await AgentChatAPI.send(
                    "GET", "\(Wire.installationsPath)/\(id)/next",
                    query: [URLQueryItem(name: "wait", value: String(Wire.waitSeconds))],
                    token: person.token, body: Optional<Int>.none, timeout: Wire.requestTimeout)
                pause = .seconds(2)
                guard let call = Wire.call(data) else { continue }
                let outcome = await runner.run(app: call.app, op: call.op, args: call.args)
                try await answer(person.token, id, call.id, Wire.result(call.id, outcome))
            } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 404 {
                // Removed, or the feature went off: the next time the app opens it asks again.
                return
            } catch NuphosAPI.Failure.unauthorized {
                return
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

    private func register(_ person: Running) async -> String? {
        let key = keychainKey(person.userId)
        let saved = Keychain.read(key)
        let body = Wire.Registration(installationId: saved, label: UIDevice.current.name)
        guard let data = try? await AgentChatAPI.send(
            "POST", Wire.installationsPath, token: person.token, body: body, timeout: 15),
            let id = Wire.installationId(data)
        else { return nil }
        if id != saved { try? Keychain.write(id, for: key) }
        return id
    }

    /// The frame goes as it was encoded: numbers stay numbers and nothing is read twice.
    private func answer(_ token: String, _ id: String, _ callId: String, _ frame: Data) async throws {
        let path = "\(Wire.installationsPath)/\(id)/results/\(callId)"
        var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: path))
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        request.timeoutInterval = 30
        request.httpBody = frame
        let (_, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw NuphosAPI.Failure.unauthorized }
        // 409: the call closed before this answer; the bot already heard it timed out.
        guard (200..<300).contains(status) || status == 409 else {
            throw AgentChatAPI.Conflict.other(code: nil, message: "", status: status)
        }
    }
}

/// Ties the client to the signed-in person and to the app being in the foreground.
private struct MexericaDeviceAppsLink: ViewModifier {
    @Environment(AuthSession.self) private var session
    @Environment(\.scenePhase) private var phase

    private var running: MexericaDeviceAppsClient.Running? {
        guard phase != .background, session.aiConsentAccepted, let token = session.token,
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
