import SwiftUI

extension ChatPart.ToolPart {
    /// A card asking for one secret that the server marks for the Vault (MEP-529).
    var savesSecretToVault: Bool {
        guard let request = secretRequest, request.fields == nil else { return false }
        return MexericaVaultCard.savesToVault(input: input, output: output)
    }
}

/// The Desktop's "Save a secret to the Vault" card on iPhone: the value is sealed on this phone
/// with the Vault's format for the computer the agent runs on, which opens it by name. It never
/// enters the chat or reaches the model; only its name goes back as the reply. The value lives in
/// plain view state and is never kept, logged or restored.
struct MexericaVaultSecretCard: View {
    @Environment(AgentStore.self) private var store
    @Environment(AuthSession.self) private var auth
    let part: ChatPart.ToolPart
    /// The first reply after the question, once there is one.
    var reply: String?
    let session: ChatSession
    var onSaved: (() -> Void)?

    private enum Phase: Equatable { case idle, saving, saved, cancelling, dismissed, failed(String) }
    private enum Lookup: Equatable { case loading, found(MexericaVaultCard.Target), missing, unconfirmed(String), failed(String) }

    @State private var value = ""
    @State private var revealed = false
    @State private var phase = Phase.idle
    @State private var lookup = Lookup.loading

    private var name: String { part.secretRequest?.name ?? "" }
    private var reason: String { part.secretRequest?.reason ?? "" }
    private var target: MexericaVaultCard.Target? { if case .found(let target) = lookup { target } else { nil } }
    private var replaces: Bool { target?.replaces == true }
    private var saved: Bool { phase == .saved || reply?.hasPrefix(ChatPart.ToolPart.secretSavedReply(name)) == true }
    private var busy: Bool { phase == .saving || phase == .cancelling }

    /// Why the value can't be saved right now; nil when it can.
    private var blocked: String? {
        if !session.ownsChat { return String(localized: "Only the owner of this task can provide this secret.") }
        if session.isStreaming { return String(localized: "Still working. You can send this when the turn ends.") }
        return nil
    }

    /// The reply to the agent is a send, so the value is saved only when a send can follow.
    private var ready: Bool { !value.isEmpty && !busy && blocked == nil && target != nil && session.canSubmit }

    var body: some View {
        if saved {
            line("lock.fill") { Text(verbatim: name).font(Theme.Text.mono(.caption)) + Text(verbatim: " ") + Text("Saved to the Vault.") }
        } else if phase == .dismissed {
            line("xmark.circle") { Text("Dismissed. It carries on without an answer.") }
        } else if reply != nil {
            line("lock.slash") { Text("This request is closed. Ask for the secret again in the chat.") }
        } else {
            card.task { await find() }
        }
    }

    private func line(_ symbol: String, _ text: () -> Text) -> some View {
        Label { text() } icon: { Image(systemName: symbol) }
            .font(Theme.Text.label)
            .foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("vaultSecret.line")
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Circle().fill(Theme.warning).frame(width: 8, height: 8).accessibilityHidden(true)
                Text("Save a secret to the Vault").font(Theme.Text.secondary.weight(.medium)).foregroundStyle(Theme.heading)
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            Divider()
            VStack(alignment: .leading, spacing: 4) {
                if !session.title.isEmpty { Text("Requested in \(session.title)") }
                Text("Saves to your Vault, encrypted on this phone.")
                who
                if !reason.isEmpty {
                    Text(verbatim: "# \(reason)").font(Theme.Text.mono(.caption)).foregroundStyle(Theme.muted).padding(.top, 4)
                }
                field.padding(.top, 8)
                if replaces {
                    Text("A secret with this name already exists; saving replaces its value on all of its devices.")
                        .foregroundStyle(Theme.warning)
                        .accessibilityIdentifier("vaultSecret.replaces")
                }
                if case .failed(let message) = phase {
                    Text(verbatim: message).foregroundStyle(.red).accessibilityIdentifier("vaultSecret.failure")
                }
            }
            .font(Theme.Text.label)
            .foregroundStyle(Theme.body)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 14).padding(.top, 10).padding(.bottom, 12)
            Divider()
            HStack(spacing: 8) {
                Text(verbatim: blocked ?? String(localized: "Never shown in the chat or to the AI."))
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(String(localized: "Cancel"), action: cancel)
                    .buttonStyle(.bordered)
                    .disabled(busy || blocked != nil)
                    .accessibilityIdentifier("vaultSecret.cancel")
                Button(action: save) {
                    phase == .saving ? Text("Saving…") : replaces ? Text("Replace") : Text("Save")
                }
                .prominentButton()
                .disabled(!ready)
                .accessibilityIdentifier("vaultSecret.save")
            }
            .controlSize(.small)
            .font(Theme.Text.label.weight(.medium))
            .padding(.horizontal, 14).padding(.vertical, 10)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard()
    }

    /// Who opens it: the computer the Bot runs on for a new item, the devices it already has for one it replaces.
    @ViewBuilder
    private var who: some View {
        switch lookup {
        case .loading:
            ProgressView().controlSize(.mini)
        case .found(let target) where target.replaces:
            Text("Who can use it: the devices it is already shared with.")
        case .found(let target):
            Text("Who can use it: you, and Bots on \(target.devices.first?.name ?? "").")
        case .missing:
            Text(verbatim: MexericaVaultCardVault.noComputer).foregroundStyle(Theme.warning)
                .accessibilityIdentifier("vaultSecret.noComputer")
        case .unconfirmed(let device):
            Text(verbatim: MexericaVaultCardVault.confirmFirst(device)).foregroundStyle(Theme.warning)
                .accessibilityIdentifier("vaultSecret.confirmFirst")
        case .failed(let message):
            Text(verbatim: message).foregroundStyle(.red)
        }
    }

    private var field: some View {
        HStack(spacing: 8) {
            Text(verbatim: "\(name) =").font(Theme.Text.mono(.footnote)).foregroundStyle(Theme.heading).lineLimit(1)
            HStack(spacing: 4) {
                Group {
                    if revealed {
                        TextField(String(localized: "Paste the value"), text: $value)
                    } else {
                        SecureField(String(localized: "Paste the value"), text: $value)
                    }
                }
                .font(Theme.Text.mono(.footnote))
                // Shown or masked, the keyboard neither suggests nor learns the value.
                .autocorrectionDisabled()
                #if canImport(UIKit)
                .textInputAutocapitalization(.never)
                .keyboardType(.asciiCapable)
                .textContentType(.password)
                #endif
                .privacySensitive()
                .submitLabel(.done)
                .onSubmit(save)
                .accessibilityLabel(Text(verbatim: name))
                .accessibilityIdentifier("vaultSecret.value")
                Button { revealed.toggle() } label: {
                    Image(systemName: revealed ? "eye.slash" : "eye").foregroundStyle(Theme.muted)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(revealed ? Text("Hide values") : Text("Reveal values"))
            }
            .padding(.horizontal, 10).padding(.vertical, 7)
            .background(Theme.chatCanvas, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
        }
        .disabled(busy || blocked != nil)
    }

    private func find() async {
        do {
            let found = try await MexericaVaultCardVault.target(token: store.token, userId: auth.user?.id, name: name, runtimeId: session.runtimeId)
            lookup = found.target.map(Lookup.found) ?? found.unconfirmed.map(Lookup.unconfirmed) ?? .missing
        } catch {
            guard !Task.isCancelled else { return }
            lookup = .failed(String(localized: "Could not save it to the Vault: \(error.localizedDescription)"))
        }
    }

    private func save() {
        guard ready else { return }
        let secret = value
        phase = .saving
        Task {
            do {
                try await MexericaVaultCardVault.save(token: store.token, userId: auth.user?.id, name: name, value: secret, runtimeId: session.runtimeId)
            } catch {
                phase = .failed(String(localized: "Could not save it to the Vault: \(error.localizedDescription)"))
                await find()
                return
            }
            value = ""
            try? await AgentChatAPI.resolveDecision(
                token: store.token, teamId: session.teamId, sessionId: session.sessionId, requestId: part.decisionRequestId)
            session.send(MexericaVaultCard.savedReply(name))
            phase = .saved
            onSaved?()
        }
    }

    private func cancel() {
        phase = .cancelling
        Task {
            do {
                try await AgentChatAPI.resolveDecision(
                    token: store.token, teamId: session.teamId, sessionId: session.sessionId,
                    requestId: part.decisionRequestId, resolution: "dismissed")
                value = ""
                phase = .dismissed
            } catch {
                phase = .failed(error.localizedDescription)
            }
        }
    }
}
