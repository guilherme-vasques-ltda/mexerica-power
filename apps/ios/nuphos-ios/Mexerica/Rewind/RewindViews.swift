import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// "Rewind to here" in the menu of a reply's text.
struct RewindMenu {
    let busy: Bool
    let ask: () -> Void

    init?(_ rewinder: Rewinder, messageId: String) {
        guard rewinder.offers(messageId) else { return nil }
        busy = rewinder.busy
        ask = { rewinder.ask(messageId) }
    }

    #if canImport(UIKit)
    /// `short` where the bar also has "Add reaction": the three names fit its first page.
    func action(short: Bool, before: @escaping () -> Void) -> UIAction {
        UIAction(title: short ? String(localized: "Rewind") : String(localized: "Rewind to here"), subtitle: busy ? String(localized: "Wait for the reply to end to rewind.") : nil,
                 image: UIImage(named: "lucide-history"), attributes: busy ? .disabled : []) { _ in
            before()
            ask()
        }
    }
    #endif
}

extension EnvironmentValues {
    /// Set where a message's text belongs to a reply the viewer may rewind to.
    @Entry var rewindMenu: RewindMenu?
}

/// "Rewind to here" in the menu of each of the Bot's earlier posts.
struct RewindButton: View {
    let rewinder: Rewinder
    let messageId: String

    var body: some View {
        if rewinder.offers(messageId) {
            Button { rewinder.ask(messageId) } label: {
                Label { Text("Rewind to here") } icon: { Image("lucide-history") }
                if rewinder.busy { Text("Wait for the reply to end to rewind.") }
            }
            .disabled(rewinder.busy)
            .accessibilityIdentifier("rewind.\(messageId)")
        }
    }
}

/// Under the reply the conversation was rewound to: each part set aside after it, with Undo.
struct RewindNotice: View {
    let rewinder: Rewinder
    let messageId: String

    var body: some View {
        let cuts = rewinder.after(messageId)
        if !cuts.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(cuts) { cut in row(cut) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func row(_ cut: ConversationRewind) -> some View {
        HStack(spacing: 8) {
            LucideIcon("history", size: 14)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Messages set aside after this reply: \(cut.hidden)")
                if let date = cut.date { Text(ChatTime.label(for: date)) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                if let change = rewinder.undo(cut) { Task { await rewinder.run(change) } }
            } label: {
                Text("Undo")
                    .fontWeight(.medium)
                    .foregroundStyle(Theme.heading)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(rewinder.busy)
            .opacity(rewinder.busy ? 0.5 : 1)
            .accessibilityIdentifier("rewind.undo.\(cut.id)")
        }
        .font(Theme.Text.caption)
        .foregroundStyle(Theme.muted)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("rewound.\(cut.id)")
    }
}

extension View {
    /// Asks before a change and says why one was refused.
    func rewindDialogs(_ rewinder: Rewinder) -> some View { modifier(RewindDialogs(rewinder: rewinder)) }

    /// A reply's text in a Job: the action in its menu, and for VoiceOver.
    @ViewBuilder
    func rewindable(_ rewinder: Rewinder, messageId: String) -> some View {
        if let menu = RewindMenu(rewinder, messageId: messageId) {
            environment(\.rewindMenu, menu)
                .accessibilityAction(named: Text("Rewind to here")) { menu.ask() }
        } else {
            self
        }
    }
}

private struct RewindDialogs: ViewModifier {
    @Bindable var rewinder: Rewinder

    func body(content: Content) -> some View {
        content
            .alert(rewinder.asking?.isUndo == true ? "Undo the rewind?" : "Rewind to this reply?",
                   isPresented: Binding(get: { rewinder.asking != nil }, set: { if !$0 { rewinder.asking = nil } }),
                   presenting: rewinder.asking) { change in
                Button(change.isUndo ? "Undo" : "Rewind") { Task { await rewinder.run(change) } }
                Button("Cancel", role: .cancel) {}
            } message: { change in
                if change.isUndo {
                    Text("The messages set aside return. What comes after this reply now is set aside in their place, and you can return to it.")
                } else if rewinder.chat {
                    Text("The messages after this reply leave this chat, and the Bot no longer receives them. What was said in group chats, files, memories and Jobs stay as they are. You can undo this.")
                } else {
                    Text("The messages after this reply leave the conversation, and the Bot no longer receives them. Files, memories and Jobs stay as they are. You can undo this.")
                }
            }
            .alert(rewinder.refusal?.change.isUndo == true ? "Could not undo the rewind" : "Could not rewind the conversation",
                   isPresented: Binding(get: { rewinder.refusal != nil }, set: { if !$0 { rewinder.refusal = nil } }),
                   presenting: rewinder.refusal) { _ in
                Button("OK", role: .cancel) {}
            } message: { refusal in
                Text(refusal.reason)
            }
    }
}
