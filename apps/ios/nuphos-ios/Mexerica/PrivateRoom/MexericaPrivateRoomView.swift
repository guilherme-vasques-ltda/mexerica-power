// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// "Nova conversa privada" (MEP-396, fase 1 piloto): só texto, 1 pessoa + 1 bot.
/// A chave da sala é gerada aqui, embrulhada para este iPhone e para o
/// dispositivo-computador do bot, e os pacotes vão selados. O texto aberto
/// vive só em memória e na tela — nada em log, telemetria ou UserDefaults.
struct MexericaPrivateRoomView: View {
    let token: String
    let bots: [AgentConversation]
    @Environment(\.dismiss) private var dismiss

    @State private var pickedBotId: String?
    /// Client-minted room id (canonical v2). It is also the exact vault AAD
    /// name binding the wrapped key and every sealed packet — nothing else.
    @State private var roomId: String?
    @State private var roomKey: Data?
    @State private var myDeviceId: String?
    @State private var messages: [Line] = []
    @State private var draft = ""
    @State private var after = 0
    @State private var busy = false
    @State private var failure: String?
    @State private var acknowledged = false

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
                .buttonStyle(.borderedProminent)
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
            .buttonStyle(.borderedProminent)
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
        .task { await poll() }
    }

    // MARK: - Flow

    private func create() async {
        guard let botId = pickedBotId else { return }
        busy = true
        failure = nil
        defer { busy = false }
        do {
            // 1) This device's vault key (Keychain) and its registration.
            let privateKey = try MexericaPrivateRoomDeviceKey.privateKey(token: token)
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
                return
            }

            // 2) The bot computer's vault device: prefer an enrolled device
            // linked to a computer; otherwise the first enrolled device that
            // is not this iPhone. With none, the bot cannot open the room —
            // reported, never invented silently.
            let others = devices.filter { $0.state == "enrolled" && $0.id != myDevice.id }
            let hostDevice = others.first { $0.computerDeviceId != nil || $0.desktop == true } ?? others.first
            guard let hostDevice else {
                failure = String(localized: "The bot's computer is not in your vault yet. Link it in Desktop first, then try again.")
                return
            }

            // 3) Client-minted roomId (uuid). It is exactly the vault name:
            // the room key is wrapped for this iPhone and the host under it,
            // and every packet seals/opens under it, so a packet from another
            // room is rejected by its AAD.
            let newRoomId = UUID().uuidString.lowercased()
            let key = MexericaPrivateRoomCrypto.newRoomKey()
            let wraps = try [myDevice, hostDevice].map { device -> MexericaPrivateRoomAPI.KeyWrap in
                let raw = Data(base64Encoded: device.publicKey) ?? Data()
                return .init(deviceId: device.id, wrapped: try MexericaPrivateRoomCrypto.wrap(itemKey: key, name: newRoomId, toPublicKey: raw))
            }
            let room = try await MexericaPrivateRoomAPI.createRoom(
                token: token, roomId: newRoomId, botSessionId: botId,
                hostVaultDeviceId: hostDevice.id, keys: wraps)
            roomId = room.roomId
            roomKey = key
            myDeviceId = myDevice.id
            after = 0
            await poll()
        } catch {
            failure = String(localized: "Could not create the private conversation.")
        }
    }

    private func send() async {
        guard let roomId, let roomKey, let myDeviceId else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            let sealed = try MexericaPrivateRoomCrypto.seal(itemKey: roomKey, name: roomId, value: Data(text.utf8))
            try await MexericaPrivateRoomAPI.sendPacket(token: token, roomId: roomId, senderDeviceId: myDeviceId, packet: sealed, kind: "user")
            draft = ""
            await poll()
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
                    // Canonical v2: our packets are kind "user" sent as this
                    // device; the bot host's replies are kind "host".
                    let mine = packet.kind == "user" || (myDeviceId != nil && packet.senderDeviceId == myDeviceId)
                    messages.append(Line(seq: packet.seq, text: text, mine: mine))
                }
            }
        } catch {
            // Leave the screen as it is; the next poll retries.
        }
    }
}
#endif
