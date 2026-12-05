import SwiftUI

extension View {
    /// Draws a message's emoji reactions under it, once the server announces them.
    /// A reply drawn in several text rows shows them once, under its last (\`textRow\`).
    func mexericaReactions(session: ChatSession, messageId: String, textRow: String? = nil, trailing: Bool = false, shown: Bool = true) -> some View {
        VStack(alignment: trailing ? .trailing : .leading, spacing: 6) {
            self
            if shown { MexericaChatReactionBar(session: session, messageId: messageId, textRow: textRow, trailing: trailing) }
        }
    }

}

/// The bar under a message of a Task's or Bot's chat.
private struct MexericaChatReactionBar: View {
    let session: ChatSession
    let messageId: String
    var textRow: String?
    var trailing = false

    var body: some View {
        if let message = session.messages.first(where: { $0.id == messageId }), textRow.map(message.isLastTextRow) ?? true {
            MexericaReactionBar(sessionId: session.sessionId, teamId: session.teamId, messageId: messageId, server: message.reactions,
                                mayReply: session.loaded && !session.readOnly, trailing: trailing, reload: { await session.revalidate() })
        }
    }
}

/// The reactions under one message: one chip per emoji, and a way to add one
/// for anyone who may reply in the conversation.
struct MexericaReactionBar: View {
    @Environment(AuthSession.self) private var auth
    let sessionId: String
    let teamId: String
    let messageId: String
    let server: [MessageReaction]?
    let mayReply: Bool
    var trailing = false
    var reload: () async -> Void = {}
    @State private var picking = false
    private var reactions: MexericaReactions { .shared }

    var body: some View {
        Group {
            if reactions.capabilities(for: auth.token).reactions {
                let groups = reactions.shown(messageId, server: server, sessionId: sessionId) ?? []
                let canReact = mayReply && auth.user != nil
                if !groups.isEmpty || canReact {
                    HStack(spacing: 6) {
                        ForEach(groups, id: \.emoji) { group in
                            chip(group, canReact: canReact)
                        }
                        if canReact { addButton() }
                    }
                    .frame(maxWidth: .infinity, alignment: trailing ? .trailing : .leading)
                }
            }
        }
        .task(id: auth.token) { await reactions.refresh(token: auth.token, teamId: teamId) }
        .alert("Reactions", isPresented: Binding(get: { reactions.notice != nil }, set: { if !$0 { reactions.notice = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(reactions.notice ?? "")
        }
    }

    private func chip(_ group: MessageReaction, canReact: Bool) -> some View {
        let mine = group.includes(userId: auth.user?.id)
        let names = group.by.map(\.name).filter { !$0.isEmpty }.joined(separator: ", ")
        return Button {
            toggle(group.emoji)
        } label: {
            HStack(spacing: 4) {
                Text(group.emoji)
                Text(verbatim: "\(group.by.count)").font(Theme.Text.caption.monospacedDigit()).foregroundStyle(mine ? Theme.heading : Theme.muted)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(mine ? Theme.selected : Theme.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(mine ? Theme.link : Theme.outline, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(!canReact)
        .contextMenu {
            ForEach(Array(group.by.enumerated()), id: \.offset) { _, who in
                Text(who.name.isEmpty ? String(localized: "Someone") : who.name)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Reaction \(group.emoji): \(names)"))
        .accessibilityAddTraits(mine ? .isSelected : [])
        .accessibilityHint(canReact ? (mine ? Text("Removes your reaction.") : Text("Adds your reaction.")) : Text(verbatim: ""))
    }

    private func addButton() -> some View {
        Button { picking = true } label: {
            Image(systemName: "face.smiling")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(width: 28, height: 28)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Add reaction"))
        .accessibilityIdentifier("reactions.add")
        .popover(isPresented: $picking) {
            ReactionPicker { emoji in
                picking = false
                toggle(emoji, onlyAdd: true)
            }
            .presentationCompactAdaptation(.popover)
        }
    }

    private func toggle(_ emoji: String, onlyAdd: Bool = false) {
        guard let user = auth.user, let token = auth.token else { return }
        let me = MessageReaction.Reactor(type: "user", id: user.id, name: user.displayName)
        let shown = reactions.shown(messageId, server: server, sessionId: sessionId)
        if onlyAdd, shown?.first(where: { $0.emoji == emoji })?.includes(userId: user.id) == true { return }
        Task {
            await reactions.toggle(emoji, messageId: messageId, server: server, me: me,
                                   token: token, teamId: teamId, sessionId: sessionId, reload: reload)
        }
    }
}

/// The common emoji in one short row, and a field for any other.
struct ReactionPicker: View {
    let pick: (String) -> Void
    @State private var other = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                ForEach(MessageReactions.common, id: \.self) { emoji in
                    Button { pick(emoji) } label: {
                        Text(emoji).font(.title3).frame(width: 36, height: 36)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: emoji))
                }
            }
            HStack(spacing: 8) {
                TextField("Other emoji", text: $other)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 160)
                    .onSubmit(submit)
                Button("Add", action: submit)
                    .disabled(MessageReactions.single(other.trimmingCharacters(in: .whitespacesAndNewlines)) == nil)
            }
        }
        .padding(12)
    }

    private func submit() {
        guard let emoji = MessageReactions.single(other.trimmingCharacters(in: .whitespacesAndNewlines)) else { return }
        pick(emoji)
    }
}
