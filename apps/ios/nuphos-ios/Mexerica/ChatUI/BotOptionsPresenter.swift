import SwiftUI

/// The button and the left swipe open the same menu. Wait for dismissal before
/// presenting the next sheet, and discard a stale choice on a chat change.
@Observable @MainActor
final class BotOptionsPresenter {
    var showing = false
    private var source: String?
    private var choice: String?

    func open(_ id: String) {
        guard !showing else { return }
        source = id
        choice = nil
        showing = true
    }

    func pick(_ option: BotOption) {
        choice = option.id
        showing = false
    }

    func take(for id: String) -> String? {
        defer { source = nil; choice = nil }
        return id == source ? choice : nil
    }
}

struct BotOptionsButton: View {
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            Group {
                if #available(iOS 26, *) {
                    plus.glassEffect(.regular.interactive(), in: Circle())
                } else {
                    plus.background(.regularMaterial, in: Circle())
                        .overlay(Circle().strokeBorder(Theme.outline, lineWidth: 0.5))
                }
            }
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("More")
        .accessibilityIdentifier("bot.options")
    }

    private var plus: some View {
        Image(systemName: "plus")
            .font(.system(size: 15, weight: .medium))
            .foregroundStyle(Theme.brandAccent)
            .frame(width: 30, height: 30)
            .overlay(alignment: .topTrailing) {
                Image(systemName: "leaf.fill").font(.system(size: 7)).foregroundStyle(Theme.success)
                    .accessibilityHidden(true)
            }
    }
}

extension View {
    @MainActor func botOptions(_ menu: BotOptionsPresenter, source: String, title: String, items: [BotOption],
                    perform: @escaping (String) -> Void) -> some View {
        sheet(isPresented: Bindable(menu).showing, onDismiss: {
            if let id = menu.take(for: source), items.contains(where: { $0.id == id }) {
                perform(id)
            }
        }) {
            BotOptionsSheet(title: title, items: items, pick: menu.pick, close: { menu.showing = false })
        }
        .onChange(of: source) { menu.showing = false }
    }
}
