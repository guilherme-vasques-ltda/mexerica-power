import Foundation
import Network
import Observation

/// Messages sent without a connection leave by themselves once there is one, and files go on from
/// where they stopped (MEP-725). Only with a server that announces both; otherwise nothing changes.
@Observable
final class MexericaOfflineSend {
    static let shared = MexericaOfflineSend()

    private struct Account: Equatable { let id: String; let token: String }

    /// How many kept messages each conversation had taken, so an open one reads itself again.
    private(set) var deliveries: [String: Int] = [:]
    /// False while the device itself says it has no network; the server's answer decides the rest.
    private(set) var online = true
    private(set) var capable = false

    @ObservationIgnored private let outbox = OfflineOutbox()
    @ObservationIgnored private(set) lazy var sender = OfflineSender(outbox: outbox, ports: ports)
    @ObservationIgnored private var account: Account?
    @ObservationIgnored private var askedAt: Date?
    @ObservationIgnored private var monitor: NWPathMonitor?

    // MARK: - Account

    /// The account and team on screen: the only ones whose messages show and leave.
    func activate(token: String, userId: String, teamId: String?) {
        let next = Account(id: "\(NuphosAPI.baseURL(for: token).absoluteString)|\(userId)", token: token)
        if account != next {
            deactivate()
            account = next
            outbox.open(next.id)
            capable = UserDefaults.standard.bool(forKey: Self.capabilityKey(next.id))
            sender.available = capable
        }
        sender.team = teamId
        watchNetwork()
        guard teamId != nil else { return }
        Task {
            _ = await refresh()
            sender.kick()
        }
    }

    func deactivate() {
        sender.halt()
        outbox.open(nil)
        account = nil
        askedAt = nil
        capable = false
    }

    /// `id` is `SavedAccount.id`, the same as an account's here.
    static func signedOut(_ id: String) {
        OfflineOutbox.erase(id)
        UserDefaults.standard.removeObject(forKey: capabilityKey(id))
    }

    static func deactivate() { shared.deactivate() }

    static func eraseUnclaimed(signedIn: [String]) { OfflineOutbox.eraseUnclaimed(signedIn: signedIn) }

    private static func capabilityKey(_ id: String) -> String { "mexerica.offline-send.\(id)" }

    private func watchNetwork() {
        guard monitor == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { path in
            let online = path.status != .unsatisfied
            Task { @MainActor in MexericaOfflineSend.shared.networkChanged(online) }
        }
        monitor.start(queue: .global(qos: .utility))
        self.monitor = monitor
    }

    private func networkChanged(_ now: Bool) {
        online = now
        if now { sender.kick() }
    }

    // MARK: - Capability

    /// The last answer stands while the server cannot be asked.
    private func refresh() async -> Bool {
        guard let account, let team = sender.team else { return capable }
        if capable, let askedAt, Date.now.timeIntervalSince(askedAt) < AgentChatAPI.mexericaQueueCapabilityLifetime { return true }
        guard let answer = await AgentChatAPI.offlineSendOffered(token: account.token, teamId: team), self.account == account else { return capable }
        askedAt = .now
        announce(answer)
        return answer
    }

    private func announce(_ offered: Bool) {
        capable = offered
        sender.available = offered
        if let account { UserDefaults.standard.set(offered, forKey: Self.capabilityKey(account.id)) }
    }

    /// The sign-in whose server takes kept messages and files in parts.
    var servedToken: String? { capable ? account?.token : nil }

    // MARK: - Delivery

    private var ports: OfflineSender.Ports {
        .init(
            available: { [weak self] in await self?.refresh() ?? false },
            upload: { [weak self] send, progress in
                guard let self, let account else { throw CancellationError() }
                let files = send.files.compactMap { file in
                    self.outbox.url(of: file, in: send).map { ComposerAttachment(name: file.name, kind: .file($0)) }
                }
                let upload = try await WorkspaceAPI.upload(
                    token: account.token, team: send.teamId, attachments: files, progress: progress, kept: send.id)
                return upload.message(native: send.native).json
            },
            post: { [weak self] send, body in
                guard let token = self?.account?.token else { throw CancellationError() }
                try await AgentChatAPI.sendOnce(token: token, send: send, body: body)
            },
            online: { [weak self] in self?.online ?? false },
            failure: AgentChatAPI.deliveryFailure,
            delivered: { [weak self] send in self?.deliveries[send.sessionId, default: 0] += 1 }
        )
    }

    /// The group that now holds the files, or nil when this server takes them only whole.
    func upload(
        token: String, team: String, files: [(relPath: String, name: String, size: Int, type: String)],
        attachments: [ComposerAttachment], progress: Progress, kept: String?
    ) async throws -> String? {
        guard servedToken == token else { return nil }
        let path = "teams/\(team)/file-transfers"
        let upload = ResumableUpload(
            call: { try await AgentChatAPI.send("POST", path + $0, token: token, body: $1, timeout: 60) },
            put: { url, data, type, offset in
                var request = URLRequest(url: url)
                request.httpMethod = "PUT"
                if let type { request.setValue(type, forHTTPHeaderField: "Content-Type") }
                let response = try await WorkspaceAPI.put(request, .image(data), progress: progress, offset: offset)
                return (response as? HTTPURLResponse)?.statusCode ?? 0
            },
            failure: AgentChatAPI.deliveryFailure
        )
        let parts = zip(files, attachments).map { file, attachment in
            ResumableUpload.File(name: file.name, relPath: file.relPath, size: file.size, type: file.type) { offset, size in
                switch attachment.kind {
                case .image(let data): return data.subdata(in: offset..<min(offset + size, data.count))
                case .file(let url): return try ResumableUpload.read(url, offset, size)
                }
            }
        }
        do {
            return try await upload.run(parts, from: kept.flatMap { outbox[$0]?.transfer }, progress: progress) { transfer in
                guard let kept else { return true }
                return self.outbox.update(kept) { $0.transfer = transfer } != nil
            }
        } catch where AgentChatAPI.deliveryFailure(error).unavailable {
            announce(false)
            // A kept message cannot be delivered to this server any more; any other goes as before.
            if let kept, !sender.live.contains(kept) { throw error }
            return nil
        }
    }
}

extension AgentChatAPI {
    /// Whether the server takes kept messages and files in parts; nil when it did not answer.
    static func offlineSendOffered(token: String, teamId: String) async -> Bool? {
        do {
            let data = try await send("GET", "agent/mexerica-queue/capabilities",
                query: [URLQueryItem(name: "teamId", value: teamId)], token: token, body: Optional<Int>.none)
            guard let offer = try? JSONDecoder().decode(JSONValue.self, from: data), case .object = offer else { return nil }
            return (offer["offlineSend"]?["version"]?.numberValue ?? 0) >= 1 && offer["offlineSend"]?["resumeUploads"]?.boolValue == true
        } catch Conflict.other(_, _, let status) where status == 404 {
            return false
        } catch {
            return nil
        }
    }

    /// `POST /agent/chat` for a kept message: returns only once the server says it took it.
    static func sendOnce(token: String, send: KeptSend, body: JSONValue) async throws {
        var request = try chatRequest(token: token, body: .init(id: send.sessionId, teamId: send.teamId, messages: [], streamId: KeptSend.turnId(send.id)))
        request.httpBody = try encoder.encode(body)
        request.timeoutInterval = 45
        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse else { throw DeliveryFailure.lost }
        if http.statusCode == 202 { return }
        // Anything else that is not an error did not come from a server that takes it once.
        guard http.statusCode >= 400 else { throw DeliveryFailure.lost }
        var answer = Data()
        for try await byte in bytes { answer.append(byte); if answer.count > 4000 { break } }
        NuphosAPI.noteLegalConsent(status: http.statusCode, data: answer, token: token)
        let json = try? JSONDecoder().decode(JSONValue.self, from: answer)
        throw DeliveryFailure(status: http.statusCode, code: (json?["error"] ?? json)?["code"]?.stringValue)
    }

    static func deliveryFailure(_ error: Error) -> DeliveryFailure {
        switch error {
        case NuphosAPI.Failure.unauthorized: .init(status: 401)
        case NuphosAPI.Failure.reauthRequired: .init(status: 403)
        case NuphosAPI.Failure.http(let status, _, let code): .init(status: status, code: code)
        case Conflict.other(let code, _, let status): .init(status: status, code: code)
        case is Conflict: .init(status: 409)
        default: .init(error)
        }
    }
}

extension TransferUpload {
    /// What the message says of its files: a part an agent's computer reads, or the built-in agent's instruction.
    func message(native: Bool) -> ChatPart { native ? part : .text(.init(text: instruction, state: .done)) }
}
