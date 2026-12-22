// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Settings -> "Swipe actions": local to this iPhone, for the Bots list.
struct ConversationSwipeSettingsSection: View {
    @AppStorage(ConversationSwipePreference.leadingKey) private var leadingRaw = ConversationSwipeChoice.pin.rawValue
    @AppStorage(ConversationSwipePreference.trailingKey) private var trailingRaw = ConversationSwipeChoice.archive.rawValue
    @AppStorage(ConversationSwipePreference.fullSwipeKey) private var fullSwipe = false
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        Section {
            Picker("Swipe right", selection: binding(for: .right)) {
                ForEach(ConversationSwipeChoice.allCases) { choice in
                    choiceLabel(choice).tag(choice)
                }
            }
            Picker("Swipe left", selection: binding(for: .left)) {
                ForEach(ConversationSwipeChoice.allCases) { choice in
                    choiceLabel(choice).tag(choice)
                }
            }
            Toggle("Full swipe", isOn: $fullSwipe)
        } header: {
            Text("Swipe actions")
        } footer: {
            Text("In the Bots list, swipe all the way to act without tapping the button. Archiving a Bot still asks first.")
        }
        .listRowBackground(Theme.surface)
    }

    private func binding(for side: ConversationSwipeSide) -> Binding<ConversationSwipeChoice> {
        let edge = ConversationSwipePreference.edge(for: side, rightToLeft: layoutDirection == .rightToLeft)
        return Binding(
            get: {
                ConversationSwipePreference
                    .settings(leading: leadingRaw, trailing: trailingRaw, fullSwipe: fullSwipe)
                    .choice(for: edge)
            },
            set: { choice in
                if edge == .leading { leadingRaw = choice.rawValue } else { trailingRaw = choice.rawValue }
            }
        )
    }

    @ViewBuilder
    private func choiceLabel(_ choice: ConversationSwipeChoice) -> some View {
        switch choice {
        case .pin: Text("Pin")
        case .archive: Text("Archive")
        case .none: Text("None")
        }
    }
}

extension View {
    /// Applies the person's local swipe actions to a Bots row. Archiving a Bot asks for confirmation.
    func conversationSwipeActions<Pin: View>(
        row: ConversationSwipeRowCapabilities,
        @ViewBuilder pin: @escaping () -> Pin,
        archive: @escaping (_ confirm: Bool) -> Void
    ) -> some View {
        modifier(ConversationSwipeActionsModifier(row: row, pin: pin, archive: archive))
    }
}

private struct ConversationSwipeActionsModifier<Pin: View>: ViewModifier {
    @AppStorage(ConversationSwipePreference.leadingKey) private var leadingRaw = ConversationSwipeChoice.pin.rawValue
    @AppStorage(ConversationSwipePreference.trailingKey) private var trailingRaw = ConversationSwipeChoice.archive.rawValue
    @AppStorage(ConversationSwipePreference.fullSwipeKey) private var fullSwipe = false
    let row: ConversationSwipeRowCapabilities
    let pin: () -> Pin
    let archive: (_ confirm: Bool) -> Void

    func body(content: Content) -> some View {
        let settings = ConversationSwipePreference
            .settings(leading: leadingRaw, trailing: trailingRaw, fullSwipe: fullSwipe)
        let leading = ConversationSwipePreference.resolve(settings.leading, row: row)
        let trailing = ConversationSwipePreference.resolve(settings.trailing, row: row)
        content
            .swipeActions(edge: .leading, allowsFullSwipe: settings.fullSwipe && leading != nil) {
                if let leading { action(leading) }
            }
            .swipeActions(edge: .trailing, allowsFullSwipe: settings.fullSwipe && trailing != nil) {
                if let trailing { action(trailing) }
            }
    }

    @ViewBuilder
    private func action(_ command: ConversationSwipeCommand) -> some View {
        switch command {
        case .pin:
            pin().tint(Theme.swipeAction)
        case .archive(let confirm):
            Button {
                archive(confirm)
            } label: {
                Label("Archive", image: "lucide-archive")
            }
            .tint(Theme.swipeAction)
        }
    }
}
