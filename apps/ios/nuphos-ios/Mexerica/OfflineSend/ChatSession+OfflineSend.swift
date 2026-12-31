import Foundation

extension MexericaOfflineSend {
    func serves(_ session: ChatSession) -> Bool { servedToken.map(session.matchesSignIn) ?? false }
}

/// The chat's side of messages kept on this device (MEP-725).
extension ChatSession {
    static let clientCapabilities: [String: JSONValue] = [
        "localTools": .bool(false),
        "serverQueue": .bool(true),
        "secretCard": .bool(true),
        "actionUndo": .bool(true),
        "taskUndo": .bool(true),
        "chartTypes": .array(["area", "bar", "line", "pie", "donut"].map(JSONValue.string)),
        "uiCatalog": .array(MexericaUICatalog.announced.map(JSONValue.string)),
        "turnPause": .bool(true),
    ]

    private var offline: OfflineSender { MexericaOfflineSend.shared.sender }

    private var canKeep: Bool {
        MexericaOfflineSend.shared.serves(self) && Self.keepableId(sessionId)
    }

    /// The ids the server takes a message once for.
    private static func keepableId(_ id: String) -> Bool {
        (1...128).contains(id.utf8.count) && id.utf8.allSatisfy { byte in
            UInt8(ascii: "a")...UInt8(ascii: "z") ~= byte || UInt8(ascii: "A")...UInt8(ascii: "Z") ~= byte
                || UInt8(ascii: "0")...UInt8(ascii: "9") ~= byte || byte == UInt8(ascii: "-") || byte == UInt8(ascii: "_")
        }
    }

    /// A send now waits on this device: there is no connection, or others still wait ahead of it.
    var keepsOffline: Bool {
        loaded && loadError == nil && !readOnly && !submitting && failedSubmission == nil && canKeep
            && (!MexericaOfflineSend.shared.online || (fromDevice && readFailed) || offline.waits(in: sessionId))
    }

    /// Copies the message to disk before it goes; false when this server or device cannot keep it.
    @discardableResult
    func keepCopy(_ message: ChatMessage, _ submission: ComposerSubmission) -> Bool {
        guard canKeep else { return false }
        var text = message
        text.parts = message.parts.filter { if case .text = $0 { true } else { false } }
        let request = AgentChatAPI.ChatRequest(
            id: sessionId, teamId: teamId, messages: [text.forWire], streamId: KeptSend.turnId(message.id),
            credentialAccess: credentialAccess?.json, clientCapabilities: Self.clientCapabilities)
        var creation: [String: JSONValue]?
        if isNew {
            var fields: [String: JSONValue] = [:]
            // Full Access still to be confirmed is not what a copy left behind may start in.
            let mode: PermissionMode = permissionMode == .bypass && confirmFirstMode != nil ? .auto : permissionMode
            fields["permissionMode"] = .string(mode.rawValue)
            fields["agentRuntime"] = (runtime?.provider.rawValue).map(JSONValue.string)
            fields["runtimeId"] = (runtime?.id).map(JSONValue.string)
            fields["initialSessionConfig"] = initialSessionConfig.map { .object($0.mapValues(JSONValue.string)) }
            fields["mexericaProjectId"] = mexericaProjectId.map(JSONValue.string)
            creation = fields
        }
        do {
            let body = try JSONDecoder().decode(JSONValue.self, from: AgentChatAPI.encoder.encode(request))
            try offline.keep(
                KeptSend(id: message.id, teamId: teamId, sessionId: sessionId, keptAt: .now, text: submission.text,
                         request: body, creation: creation, native: isNativeRuntime),
                files: submission.attachments.map { attachment in
                    switch attachment.kind {
                    case .image(let data): (name: attachment.uploadName, source: .data(data))
                    case .file(let url): (name: attachment.uploadName, source: .file(url))
                    }
                })
            return true
        } catch {
            return false
        }
    }

    /// Leaves the message on this device, to go by itself when it can.
    func keepForLater(_ submission: ComposerSubmission) {
        let text = submission.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let message = text.isEmpty ? ChatMessage(role: .user, parts: []) : .user(text)
        guard keepCopy(message, submission) else {
            failedSubmission = submission
            return
        }
        Analytics.shared.track("agent_message_queued", teamID: teamId)
        guard isNew, permissionMode == .bypass, let confirmFirstMode else { return offline.release(message.id) }
        Task {
            confirmedOffline(message.id, await confirmFirstMode())
            offline.release(message.id)
        }
    }

    func confirmedOffline(_ id: String, _ mode: PermissionMode) {
        offline.outbox.update(id) { $0.creation?["permissionMode"] = .string(mode.rawValue) }
    }

    /// A message the chat was sending when the connection failed, before the server took it.
    func handOver(_ id: String) {
        offline.release(id, state: .unconfirmed)
    }

    func isKept(_ id: String?) -> Bool { id.map(offline.live.contains) ?? false }

    /// Whether a send the chat could not make is left to go by itself.
    func keepsAfter(_ error: Error) -> Bool { canKeep && AgentChatAPI.deliveryFailure(error).passing }

    /// The server took a message this device kept: show it. The idle poll then follows its reply.
    func showDelivered() async {
        for _ in 0..<5 {
            await reloadFromServer()
            await refreshQueue()
            if !isNew { return }
            try? await Task.sleep(for: .seconds(2))
        }
    }
}
