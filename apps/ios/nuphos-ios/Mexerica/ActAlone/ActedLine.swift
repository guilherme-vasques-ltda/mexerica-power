import SwiftUI

/// One line in the chat for what a Bot or Berga changed without asking, with its undo (MEP-1707).
struct ActedLine: View {
    let item: ActedItem
    let token: String
    var onUndone: () -> Void

    var body: some View {
        let undo = UndoModel.shared(token: token, teamId: item.teamId, id: item.id, kind: item.kind)
        ActedLineContent(item: item, undo: undo, onUndone: onUndone)
            .task(id: item.id) { await undo.load() }
    }
}

struct ActedLineContent: View {
    @Environment(\.layoutDirection) private var direction
    let item: ActedItem
    let undo: UndoModel
    var onUndone: () -> Void = {}

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            LucideIcon("circle-check").font(.footnote).foregroundStyle(Theme.success).padding(.top, 1).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text(AloneWords(direction).sentence(item))
                    .font(.footnote)
                    .foregroundStyle(Theme.body)
                    .strikethrough(undo.phase == .undone)
                    .fixedSize(horizontal: false, vertical: true)
                UndoActions(undo: undo, onUndone: onUndone)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("acted-line")
    }
}

/// The undo of one action and how it ended, in words.
struct UndoActions: View {
    let undo: UndoModel
    var onUndone: () -> Void

    var body: some View {
        switch undo.phase {
        case .loading:
            // Room for the button before it shows: a chat row that grows later can cover the next one.
            Color.clear.frame(height: 44).accessibilityHidden(true)
        case .gone:
            EmptyView()
        case .undone:
            FlowLayout(spacing: 12) {
                notice("Undone")
                if undo.asking == .saved {
                    notice("You will be asked first from now on")
                } else if undo.asking != nil {
                    action("Always ask first", id: "acted-ask-first", busy: undo.asking == .busy) { await undo.askFirst() }
                    if undo.asking == .failed { notice("Could not save. Try again.") }
                }
            }
        case .changed:
            notice("It changed after that, so nothing was undone")
        case .done, .busy, .failed:
            FlowLayout(spacing: 12) {
                action("Undo", icon: "undo-2", id: "acted-undo", busy: undo.phase == .busy) {
                    if await undo.undo() { onUndone() }
                }
                if undo.phase == .failed { notice("Could not undo. Try again.") }
            }
        }
    }

    private func notice(_ text: LocalizedStringKey) -> some View {
        Text(text).font(.footnote).foregroundStyle(Theme.muted).frame(minHeight: 44)
    }

    private func action(_ title: LocalizedStringKey, icon: String? = nil, id: String, busy: Bool, run: @escaping () async -> Void) -> some View {
        Button { Task { await run() } } label: {
            HStack(spacing: 6) {
                if let icon { LucideIcon(icon, size: 14) }
                Text(title)
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(Theme.link)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .opacity(busy ? 0.5 : 1)
        .accessibilityIdentifier(id)
    }
}

/// The words of a change. In a right-to-left sentence each value keeps its own order and the arrow turns.
struct AloneWords {
    private let rightToLeft: Bool

    init(_ direction: LayoutDirection) { rightToLeft = direction == .rightToLeft }

    func sentence(_ item: ActedItem) -> String {
        let title = isolated(item.title)
        let from = isolated(item.changes.first?.from ?? "")
        let to = isolated(item.changes.first?.to ?? "")
        let said = switch item.kind {
        case .rename: turned(String(localized: "Conversation renamed: \(from) → \(to)"))
        case .botFace: turned(String(localized: "New face for \(title): \(from) → \(to)"))
        case .person: item.created ? String(localized: "Contact added: \(title)") : String(localized: "Contact updated: \(title)")
        case .task: String(localized: "Task updated: \(title)")
        case .note: item.created ? String(localized: "Note saved: \(title)") : String(localized: "Note updated: \(title)")
        }
        guard item.kind != .rename && item.kind != .botFace else { return said }
        return ([said] + item.changes.map(change)).joined(separator: " · ")
    }

    func change(_ change: AloneChange) -> String {
        let from = isolated(clip(value(change.field, change.from)))
        let to = isolated(clip(value(change.field, change.to)))
        let values = turned("\(from) → \(to)")
        return field(change.field).map { "\($0): \(values)" } ?? values
    }

    private func field(_ name: String) -> String? {
        switch name {
        case "name": String(localized: "person.name")
        case "relation", "category": String(localized: "Category")
        case "contact": String(localized: "Contact")
        case "notes": String(localized: "Notes")
        case "title": String(localized: "Title")
        case "body": String(localized: "Text")
        case "face": String(localized: "Face")
        case "priority": String(localized: "Priority")
        case "due": String(localized: "Date")
        default: nil
        }
    }

    /// A task's priority and date travel as the server keeps them, and are said in the person's words.
    private func value(_ field: String, _ raw: String) -> String {
        switch (field, raw) {
        case ("priority", "none"): String(localized: "No priority")
        case ("priority", "low"): String(localized: "Low")
        case ("priority", "normal"): String(localized: "Normal")
        case ("priority", "high"): String(localized: "High")
        case ("due", _): Self.due(raw)
        default: raw
        }
    }

    private static func due(_ raw: String) -> String {
        let parts = raw.split(separator: " ", maxSplits: 1).map(String.init)
        guard let first = parts.first,
              let day = try? Date(first, strategy: Date.ISO8601FormatStyle().year().month().day()) else { return raw }
        let locale = Locale(identifier: Bundle.main.preferredLocalizations.first ?? "en")
        let shown = day.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted, locale: locale, timeZone: .gmt))
        return ([shown] + parts.dropFirst()).joined(separator: ", ")
    }

    private func isolated(_ text: String) -> String { rightToLeft ? "\u{2068}\(text)\u{2069}" : text }

    /// Only the arrow between the two values, never one inside them.
    private func turned(_ text: String) -> String {
        rightToLeft ? text.replacingOccurrences(of: "\u{2069} → \u{2068}", with: "\u{2069} ← \u{2068}") : text
    }

    private func clip(_ text: String) -> String {
        text.isEmpty ? "—" : text.count > 60 ? "\(text.prefix(59))…" : text
    }
}

extension AloneKind {
    var label: LocalizedStringKey {
        switch self {
        case .note: "Notes"
        case .person: "People"
        case .botFace: "Bot faces"
        case .rename: "Conversation names"
        case .task: "My tasks"
        }
    }
}
