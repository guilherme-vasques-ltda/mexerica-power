// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// The pinned Bots and chats over the list, in the order of the favorites Desktop shares: each a
/// square with its face, its name under it, and a corner mark while it works or has something new.
/// They stay in the list below too.
struct PinShelf: View {
    let pins: [AgentConversation]
    let open: (AgentConversation) -> Void
    @Environment(AgentStore.self) private var store

    private static let square: CGFloat = 72

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("bots.pinned")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 16)
                .accessibilityAddTraits(.isHeader)
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(pins) { row in
                        PinContextTile(content: AnyView(tile(row, store.activity(of: row))),
                            preview: AnyView(BotConversationPreview(conversation: row, title: store.title(of: row))),
                            identifier: "PinnedBot-\(row.sessionId)",
                            accessibilityLabel: store.title(of: row), accessibilityValue: statusLabel(row),
                            unpinTitle: row.isBot || row.botId != nil ? String(localized: "Unpin Bot") : String(localized: "Unpin"),
                            open: { open(row) }, unpin: { Task { await store.setPinned(false, row) } })
                            .frame(width: Self.square, height: Self.square + 24)
                    }
                }
                .padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
            .accessibilityIdentifier("PinnedBotsShelf")
        }
    }

    private func tile(_ row: AgentConversation, _ activity: BotActivity) -> some View {
        let title = store.title(of: row)
        return VStack(spacing: 6) {
            Group {
                if row.isChannel {
                    ChatIcon(faces: row.faces ?? [], title: title, size: 52, groupPhoto: row.groupPhoto)
                } else {
                    AgentAvatar(agentId: row.sessionId, runtime: row.agentRuntime, size: 60, showBadge: false)
                }
            }
            .frame(width: Self.square, height: Self.square)
            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.hairline, lineWidth: 1))
            .overlay(alignment: .topTrailing) { mark(activity).padding(6) }
            Text(title)
                .font(.caption)
                .foregroundStyle(Theme.heading)
                .lineLimit(1)
        }
        .frame(width: Self.square, alignment: .top)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func mark(_ activity: BotActivity) -> some View {
        switch activity {
        case .waiting: Image(systemName: "questionmark.circle.fill").foregroundStyle(Theme.attention)
        case .working: TypingDots(size: 4, color: Theme.link)
        case .ready: Circle().fill(Theme.success).frame(width: 9, height: 9)
        case .quiet: EmptyView()
        }
    }

    private func statusLabel(_ row: AgentConversation) -> String {
        switch store.pinState(row) {
        case .waiting: String(localized: "Needs your input")
        case .running: String(localized: "Running")
        case .unread: String(localized: "Unread posts")
        case .read: ""
        }
    }
}

/// Each face owns its UIKit interaction, including when hosted in a List header.
private struct PinContextTile: UIViewRepresentable {
    let content: AnyView
    let preview: AnyView
    let identifier: String
    let accessibilityLabel: String
    let accessibilityValue: String
    let unpinTitle: String
    let open: () -> Void
    let unpin: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> UIView {
        let host = UIHostingController(rootView: content)
        context.coordinator.host = host
        let view = host.view!
        view.backgroundColor = .clear
        view.isAccessibilityElement = true
        view.accessibilityIdentifier = identifier
        view.accessibilityLabel = accessibilityLabel
        view.accessibilityValue = accessibilityValue
        view.accessibilityTraits = .button
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap)))
        view.addInteraction(UIContextMenuInteraction(delegate: context.coordinator))
        return view
    }
    func updateUIView(_ view: UIView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.host?.rootView = content
        view.accessibilityIdentifier = identifier
        view.accessibilityLabel = accessibilityLabel
        view.accessibilityValue = accessibilityValue
    }
    final class Coordinator: NSObject, UIContextMenuInteractionDelegate {
        var parent: PinContextTile
        var host: UIHostingController<AnyView>?
        init(_ parent: PinContextTile) { self.parent = parent }
        @objc func tap() { parent.open() }
        func contextMenuInteraction(_ interaction: UIContextMenuInteraction,
            configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
            UIContextMenuConfiguration(identifier: parent.identifier as NSString, previewProvider: {
                let controller = UIHostingController(rootView: self.parent.preview)
                controller.preferredContentSize = controller.sizeThatFits(in: CGSize(width: 320, height: 480))
                return controller
            }, actionProvider: { _ in
                UIMenu(children: [UIAction(title: self.parent.unpinTitle, image: UIImage(named: "lucide-pin-off")) { _ in
                    self.parent.unpin()
                }])
            })
        }
    }
}
