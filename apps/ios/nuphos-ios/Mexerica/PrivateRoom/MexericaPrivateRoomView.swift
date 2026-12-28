// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// "Nova conversa privada" (MEP-396, fase 1 piloto): só texto, 1 pessoa + 1 bot.
/// A chave da sala é gerada aqui, embrulhada para este iPhone e para o
/// dispositivo-computador do bot, e os pacotes vão selados. O texto aberto
/// vive só em memória e na tela — nada em log, telemetria ou UserDefaults.
struct MexericaPrivateRoomView: View {
    let token: String
    /// The signed-in owner, for the true vault link: a host vault device whose
    /// `computer` is `{userId: ownerId, deviceId: bot runtime device}`.
    let ownerId: String?
    let bots: [AgentConversation]
    @Environment(\.dismiss) private var dismiss

    @State private var pickedBotId: String?
    /// Client-minted room id (canonical v3). It binds the room key wrap
    /// through the HPKE info and every sealed packet through its AAD.
    @State private var roomId: String?
    @State private var roomKey: Data?
    @State private var myDeviceId: String?
    @State private var messages: [Line] = []
    @State private var draft = ""
    @State private var after = 0
    /// Messages sent; each one restarts the poll, so only one ever runs.
    @State private var sent = 0
    @State private var busy = false
    @State private var failure: String?
    @State private var acknowledged = false
    @State private var hostConfirmation: HostConfirmation?

    /// A host vault device awaiting the person's visible first confirmation.
    struct HostConfirmation: Identifiable {
        let myDevice: MexericaPrivateRoomAPI.VaultDevice
        let host: MexericaPrivateRoomAPI.VaultDevice
        let fingerprint: String
        let botId: String
        var id: String { host.id }
    }

    struct Line: Identifiable {
        let seq: Int
        let text: String
        let mine: Bool
        var id: Int { seq }
    }

    private var ready: Bool { roomId != nil && roomKey != nil }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if !acknowledged {
                    warning
                }
                if !ready {
                    picker
                } else {
                    chat
                }
                if let failure {
                    Text(failure)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal)
                        .padding(.bottom, 4)
                }
            }
            .navigationTitle("Nova conversa privada")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .alert("Confirm the bot's computer", isPresented: Binding(
                get: { hostConfirmation != nil },
                set: { if !$0 { hostConfirmation = nil } }
            ), presenting: hostConfirmation) { confirmation in
                Button("Cancel", role: .cancel) {}
                Button("Trust this computer") {
                    hostConfirmation = nil
                    Task { await proceed(myDevice: confirmation.myDevice, host: confirmation.host, fingerprint: confirmation.fingerprint, botId: confirmation.botId) }
                }
            } message: { confirmation in
                Text("\(confirmation.host.name)\n\(confirmation.fingerprint)")
            }
        }
    }

    private var warning: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Antes da primeira mensagem")
                .font(.headline)
            Text("Se você perder todos os aparelhos e o computador do bot, o histórico desta conversa não volta. Não há frase de recuperação nem contato de confiança. O suporte não tem acesso ao conteúdo.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Button("Entendi") { acknowledged = true }
                .prominentButton()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
    }

    private var picker: some View {
        List {
            if bots.isEmpty {
                Text("Nenhum bot disponível.")
                    .foregroundStyle(.secondary)
            }
            ForEach(bots) { bot in
                Button {
                    pickedBotId = bot.sessionId
                } label: {
                    HStack(spacing: 12) {
                        AgentAvatar(agentId: bot.sessionId, runtime: bot.agentRuntime, size: 28)
                        Text(bot.displayTitle).foregroundStyle(.primary).lineLimit(1)
                        Spacer(minLength: 8)
                        if pickedBotId == bot.sessionId {
                            Image(systemName: "checkmark").foregroundStyle(Color.accentColor)
                        }
                    }
                }
                .accessibilityAddTraits(pickedBotId == bot.sessionId ? .isSelected : [])
            }
        }
        .disabled(busy || !acknowledged)
        .safeAreaInset(edge: .bottom) {
            Button {
                Task { await create() }
            } label: {
                Text("Criar conversa privada")
                    .frame(maxWidth: .infinity)
            }
            .prominentButton()
            .padding()
            .disabled(pickedBotId == nil || busy || !acknowledged)
        }
    }

    private var chat: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        ForEach(messages) { line in
                            HStack {
                                if line.mine { Spacer(minLength: 40) }
                                Text(line.text)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(line.mine ? Color.accentColor.opacity(0.2) : Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 16))
                                    .foregroundStyle(.primary)
                                if !line.mine { Spacer(minLength: 40) }
                            }
                            .id(line.seq)
                        }
                    }
                    .padding()
                }
                .onChange(of: messages.count) { _, _ in
                    if let last = messages.last {
                        withAnimation { proxy.scrollTo(last.seq, anchor: .bottom) }
                    }
                }
            }
            HStack(spacing: 8) {
                TextField("Mensagem", text: $draft, axis: .vertical)
                    .lineLimit(1...5)
                    .onSubmit { Task { await send() } }
                Button("Enviar") { Task { await send() } }
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy)
            }
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
        // The bot's answer is stored later: ask again every 3 s while the chat is up.
        .task(id: sent) {
            while !Task.isCancelled {
                await poll()
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    // MARK: - Flow

    private func create() async {
        guard let botId = pickedBotId else { return }
        busy = true
        failure = nil
        do {
            // 1) This device's vault key (Keychain seed) and its registration.
            _ = try MexericaPrivateRoomDeviceKey.privateKey(token: token)
            let publicKey = try MexericaPrivateRoomDeviceKey.publicKey(token: token)
            var devices = try await MexericaPrivateRoomAPI.vaultDevices(token: token)
            var mine = devices.first { $0.publicKey == publicKey.base64EncodedString() }
            if mine == nil {
                let registered = try await MexericaPrivateRoomAPI.registerDevice(
                    token: token,
                    name: "iPhone (privado)",
                    publicKeyBase64: publicKey.base64EncodedString()
                )
                try? MexericaPrivateRoomDeviceKey.saveDeviceId(registered.id, token: token)
                mine = registered
                devices = try await MexericaPrivateRoomAPI.vaultDevices(token: token)
            }
            guard let myDevice = mine, myDevice.state == "enrolled" else {
                failure = String(localized: "Approve this iPhone in Desktop's vault screen, then try again.")
                busy = false
                return
            }
            myDeviceId = myDevice.id

            // 2) The bot computer's vault device, by its true link when the
            // vault list carries it: enrolled, linked to this bot's runtime
            // device, owned by the signed-in person. Otherwise the CLI rule:
            // exactly one other enrolled device. Never a silent pick among
            // several, and never "the first that is not this iPhone".
            let host: MexericaPrivateRoomAPI.VaultDevice
            if let linked = linkedHost(devices: devices, botId: botId, myDeviceId: myDevice.id) {
                host = linked
            } else {
                let others = devices.filter { $0.state == "enrolled" && $0.id != myDevice.id }
                guard others.count == 1 else {
                    failure = String(localized: others.isEmpty
                        ? "The bot's computer is not in your vault yet. Link it in Desktop first, then try again."
                        : "Several vault devices could be the bot's computer. Link it in Desktop first, then try again.")
                    busy = false
                    return
                }
                host = others[0]
            }
            let hostFingerprint = MexericaPrivateRoomCrypto.fingerprint(
                publicKey: Data(base64Encoded: host.publicKey) ?? Data())

            // 3) Pin check (Safe R2 cheap notes): an existing pin must match
            // exactly — same device id AND same fingerprint — or creation
            // blocks before anything is wrapped. A different host device id
            // never re-asks for confirmation and never replaces the pin.
            // Only with no pin at all does the first-time trust alert apply.
            if let pin = MexericaPrivateRoomDeviceKey.pinnedHost(token: token) {
                guard pin.deviceId == host.id else {
                    failure = String(localized: "The bot's computer is a different device than the one you trusted. Nothing was sent.")
                    busy = false
                    return
                }
                guard pin.fingerprint == hostFingerprint else {
                    failure = String(localized: "The bot computer's key changed since you trusted it. Nothing was sent.")
                    busy = false
                    return
                }
                busy = false
                await proceed(myDevice: myDevice, host: host, fingerprint: hostFingerprint, botId: botId)
                return
            }
            busy = false
            hostConfirmation = HostConfirmation(myDevice: myDevice, host: host, fingerprint: hostFingerprint, botId: botId)
        } catch {
            busy = false
            failure = String(localized: "Could not create the private conversation.")
        }
    }

    /// The true link: exactly one enrolled vault device (not this iPhone)
    /// whose `computer` is this bot's runtime device, owned by the signed-in
    /// person. Nil when the vault list does not carry the link.
    private func linkedHost(devices: [MexericaPrivateRoomAPI.VaultDevice], botId: String, myDeviceId: String) -> MexericaPrivateRoomAPI.VaultDevice? {
        guard let ownerId, !ownerId.isEmpty,
              let bot = bots.first(where: { $0.sessionId == botId }),
              let ref = localRuntimeRef(bot.runtimeId) else { return nil }
        let linked = devices.filter {
            $0.state == "enrolled" && $0.id != myDeviceId
                && $0.computerDeviceId == ref.deviceId && $0.computerUserId == ownerId
        }
        return linked.count == 1 ? linked[0] : nil
    }

    /// `local_<userId>_<deviceId>[_provider[_instance]]` — the local runtime
    /// id format (`local-runtime/address.ts`): user and device name no `_`.
    private func localRuntimeRef(_ runtimeId: String?) -> (userId: String, deviceId: String)? {
        guard let runtimeId, runtimeId.hasPrefix("local_") else { return nil }
        let parts = runtimeId.dropFirst(6).split(separator: "_", omittingEmptySubsequences: false)
        guard parts.count >= 2 else { return nil }
        func segment(_ s: Substring) -> Bool {
            !s.isEmpty && s.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }
        }
        guard segment(parts[0]), segment(parts[1]) else { return nil }
        return (String(parts[0]), String(parts[1]))
    }

    /// Mints the room under the client-generated roomId (v3: it binds the
    /// wraps via HPKE info and every packet via its AAD). The returned
    /// roomId must be exactly the one generated here — a different id fails
    /// before the room is used or the host pair is pinned (Safe R2 note).
    private func proceed(myDevice: MexericaPrivateRoomAPI.VaultDevice, host: MexericaPrivateRoomAPI.VaultDevice, fingerprint: String, botId: String) async {
        busy = true
        failure = nil
        defer { busy = false }
        do {
            let newRoomId = UUID().uuidString.lowercased()
            let key = MexericaPrivateRoomCrypto.newRoomKey()
            let wraps = try [myDevice, host].map { device -> MexericaPrivateRoomAPI.KeyWrap in
                let raw = Data(base64Encoded: device.publicKey) ?? Data()
                return .init(deviceId: device.id, wrapped: try MexericaPrivateRoomCrypto.wrapRoom(itemKey: key, roomId: newRoomId, toPublicKey: raw))
            }
            let room = try await MexericaPrivateRoomAPI.createRoom(
                token: token, roomId: newRoomId, botSessionId: botId,
                hostVaultDeviceId: host.id, keys: wraps)
            guard room.roomId == newRoomId else {
                failure = String(localized: "The server returned a different room. Nothing was used.")
                return
            }
            try MexericaPrivateRoomDeviceKey.pinHost(token: token, deviceId: host.id, fingerprint: fingerprint)
            roomId = newRoomId
            roomKey = key
            myDeviceId = myDevice.id
            after = 0
        } catch {
            failure = String(localized: "Could not create the private conversation.")
        }
    }

    private func send() async {
        guard let roomId, let roomKey, let myDeviceId else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        // Each message here is an AI session of its own, so /compact is explained and never sent.
        guard CompactCommand.read(text) == nil else {
            failure = String(localized: "In incognito every message starts fresh, so there is nothing to compact.")
            return
        }
        failure = nil
        busy = true
        defer { busy = false }
        do {
            let sealed = try MexericaPrivateRoomCrypto.seal(itemKey: roomKey, name: roomId, value: Data(text.utf8))
            try await MexericaPrivateRoomAPI.sendPacket(token: token, roomId: roomId, senderDeviceId: myDeviceId, packet: sealed, kind: "user")
            draft = ""
            sent += 1
        } catch {
            failure = String(localized: "Could not send the message.")
        }
    }

    private func poll() async {
        guard let roomId, let roomKey else { return }
        do {
            let fresh = try await MexericaPrivateRoomAPI.packets(token: token, roomId: roomId, after: after)
            for packet in fresh where packet.seq > after {
                after = packet.seq
                if let plain = try? MexericaPrivateRoomCrypto.open(itemKey: roomKey, name: roomId, ciphertext: packet.packet),
                   let text = String(data: plain, encoding: .utf8) {
                    // "Mine" is senderDeviceId == my vault device id only;
                    // `kind` is server-controlled metadata, never proof.
                    // (Plaintext is raw UTF-8, the single v3 format.)
                    let mine = myDeviceId != nil && packet.senderDeviceId == myDeviceId
                    messages.append(Line(seq: packet.seq, text: text, mine: mine))
                }
            }
        } catch {
            // Leave the screen as it is; the next poll retries.
        }
    }
}
#else
import SwiftUI

/// The share extension compiles `AgentPage` too (synchronized folder), but
/// has no private-room screen: same stub shape as MexericaDeviceAppsSection.
struct MexericaPrivateRoomView: View {
    let token: String
    let ownerId: String?
    let bots: [AgentConversation]

    var body: some View { EmptyView() }
}
#endif
