import SwiftUI

enum BotListFilter: String, CaseIterable {
    case all, bots, groups, unread

    var title: LocalizedStringKey {
        switch self {
        case .all: "home.filter.all"
        case .bots: "Agents"
        case .groups: "Groups"
        case .unread: "Unread"
        }
    }

    /// Earlier servers may omit the explicit group flag. A group containing one Agent is still a group.
    func includes(_ row: AgentConversation) -> Bool {
        switch self {
        case .all, .unread: true
        case .bots: row.isBot || (row.botId != nil && row.group != true)
        case .groups: row.isChannel && (row.group ?? (row.botId == nil))
        }
    }
}

struct BotListFilters: View {
    @Binding var selection: BotListFilter
    let includeUnread: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: includeUnread ? 6 : 3) {
                ForEach(BotListFilter.allCases, id: \.self) { item in
                    if includeUnread || item != .unread {
                        filter(item)
                    }
                }
            }
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
    }

    private func filter(_ item: BotListFilter) -> some View {
        let active = selection == item
        return Button {
            withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.18)) { selection = item }
        } label: {
            Text(item.title)
                .font((includeUnread ? Font.footnote : Font.caption).weight(.semibold))
                .lineLimit(1)
                .foregroundStyle(active ? Theme.textInverse : Theme.body)
                .padding(.horizontal, includeUnread ? 12 : 7)
                .frame(minWidth: 44, minHeight: 32)
                .background(active ? Theme.brandAccent : Theme.sunken, in: Capsule())
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityIdentifier((includeUnread ? "bots.filter." : "bot.switch.filter.") + item.rawValue)
    }
}

extension FocusedValues {
    @Entry var mexericaListSearch: Bool?
}

struct BotListSearch: View {
    @Binding var query: String
    let scope: MexericaBarTab
    let id: String
    var compact = false
    var onFocus: ((Bool) -> Void)? = nil
    @FocusState private var focused: Bool
    private var placeholder: LocalizedStringKey {
        switch scope {
        case .projects: "Search projects"
        case .tasks: "Search tasks"
        case .areas, .inbox: "Search"
        default: "Search conversations"
        }
    }

    var body: some View {
        HStack(spacing: compact ? 4 : 8) {
            MexericaIcon("search", size: 16)
                .foregroundStyle(focused ? Theme.brandAccent : Theme.muted)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
                .onTapGesture { focused = true }
                .accessibilityHidden(true)
            TextField(placeholder, text: $query)
                .font(compact ? .footnote : .subheadline)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .submitLabel(.search)
                .focused($focused)
                .focusedValue(\.mexericaListSearch, true)
                .preference(key: ComposerOwnsKeyboard.self, value: focused)
                .onSubmit { focused = false }
                .onChange(of: focused) { _, now in onFocus?(now) }
                .frame(minHeight: 44)
                .accessibilityIdentifier(id)
            if !query.isEmpty {
                Button { query = "" } label: {
                    Image(systemName: "xmark.circle.fill").font(.body)
                        .foregroundStyle(Theme.muted)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
                .accessibilityIdentifier(id + ".clear")
            }
        }
        .padding(.leading, compact ? 10 : 14)
        .padding(.trailing, query.isEmpty ? (compact ? 8 : 14) : 0)
        .frame(minHeight: 44)
        .background(Theme.sunken, in: Capsule())
        .tint(Theme.brandAccent)
    }
}
