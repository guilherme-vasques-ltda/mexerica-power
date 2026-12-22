import SwiftUI

extension View {
    /// Shows and delivers what this account kept in the team that is open (MEP-725).
    func mexericaOfflineSend(_ store: AgentStore?, active: Bool) -> some View {
        modifier(MexericaOfflineActivation(store: store, active: active))
    }

    /// Over the new chat composer: the first messages of conversations the server does not know yet.
    func mexericaOfflineStrip(teamId: String) -> some View {
        VStack(spacing: 0) {
            MexericaOfflineStrip(teamId: teamId, session: nil)
            self
        }
    }
}

private struct MexericaOfflineActivation: ViewModifier {
    private struct Key: Equatable { let token: String; let userId: String; let team: String? }

    let store: AgentStore?
    let active: Bool

    private var key: Key? {
        guard active, let store, let userId = store.userId, !store.token.isEmpty else { return nil }
        return Key(token: store.token, userId: userId, team: store.selectedTeam?.id)
    }

    func body(content: Content) -> some View {
        content.onChange(of: key, initial: true) { _, key in
            guard let key else { return }
            MexericaOfflineSend.shared.activate(token: key.token, userId: key.userId, teamId: key.team)
        }
    }
}

/// Messages kept on this device until the server takes them, just above the composer.
struct MexericaOfflineStrip: View {
    let teamId: String
    /// Nil over the new chat composer.
    let session: ChatSession?

    private var sender: OfflineSender { MexericaOfflineSend.shared.sender }
    private var items: [KeptSend] { sender.shown(team: teamId, session: session?.sessionId) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !items.isEmpty {
                Text("Queued on this device")
                    .font(Theme.Text.micro)
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 4)
                    .accessibilityAddTraits(.isHeader)
                ScrollView {
                    VStack(spacing: 6) {
                        ForEach(items) { item in
                            MexericaOfflineRow(item: item, sender: sender, canTry: canTry(item))
                        }
                    }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(maxHeight: 220)
                .fixedSize(horizontal: false, vertical: items.count <= 2)
            }
        }
        .padding(.horizontal, items.isEmpty ? 0 : 16)
        .padding(.bottom, items.isEmpty ? 0 : 6)
        .onChange(of: session.map { MexericaOfflineSend.shared.deliveries[$0.sessionId] ?? 0 }) { _, _ in
            guard let session else { return }
            Task { await session.showDelivered() }
        }
    }

    /// One its person has to send again, or the first of the conversation still waiting: the others go behind it.
    private func canTry(_ item: KeptSend) -> Bool {
        sender.needsPerson(item) || items.first { $0.sessionId == item.sessionId && !sender.needsPerson($0) }?.id == item.id
    }
}

private struct MexericaOfflineRow: View {
    let item: KeptSend
    let sender: OfflineSender
    let canTry: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if !item.text.isEmpty {
                Text(verbatim: item.text).lineLimit(2).font(Theme.Text.label).foregroundStyle(Theme.body)
            }
            if !item.files.isEmpty {
                Label {
                    Text(verbatim: item.files.map(\.name).formatted(.list(type: .and, width: .narrow))).lineLimit(2)
                } icon: {
                    LucideIcon("file").accessibilityHidden(true)
                }
                .font(Theme.Text.micro)
                .foregroundStyle(Theme.muted)
            }
            HStack(spacing: 16) {
                status.font(Theme.Text.micro).foregroundStyle(Theme.muted)
                Spacer(minLength: 0)
                if canTry {
                    Button { sender.tryNow(item.id) } label: {
                        Text("Try now").frame(minHeight: 44).contentShape(Rectangle())
                    }
                }
                Button { sender.cancel(item.id) } label: {
                    Text("Cancel").frame(minHeight: 44).contentShape(Rectangle())
                }
            }
            .font(Theme.Text.label)
            .buttonStyle(.plain)
            .foregroundStyle(Theme.body)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.top, 8)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    @ViewBuilder
    private var status: some View {
        if sender.needsPerson(item) {
            Text("Message not sent")
        } else if let progress = sender.progress[item.id] {
            TimelineView(.periodic(from: .now, by: 0.5)) { _ in
                if let sent = progress.uploadedFraction { Text("\(Int(sent * 100))%") } else { Text("Sending…") }
            }
        } else if item.state == .unconfirmed {
            Text("Delivery unconfirmed")
        } else {
            Text("Waiting for connection")
        }
    }
}
