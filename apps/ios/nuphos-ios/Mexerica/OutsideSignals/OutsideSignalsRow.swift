import SwiftUI

extension ChatRow {
    /// One line per reply, right after the activity that holds the first call that read something suspicious.
    static func withOutsideSignals(_ rows: [ChatRow], _ message: ChatMessage) -> [ChatRow] {
        let flagged = message.parts.compactMap { part -> ChatPart.ToolPart? in
            if case .tool(let tool) = part, !tool.outsideSignals.isEmpty { return tool }
            return nil
        }
        guard let first = flagged.first else { return rows }
        let after = rows.firstIndex { $0.holds(first.toolCallId) }.map { $0 + 1 } ?? 0
        return Array(rows[..<after]) + [.outsideSignals(id: "outside-signals.\(message.id)", parts: flagged)] + rows[after...]
    }

    private func holds(_ toolCallId: String) -> Bool {
        switch self {
        case .tool(_, _, let part, _): part.toolCallId == toolCallId
        case .toolRun(_, _, let items, _): items.contains { $0.tool?.toolCallId == toolCallId }
        case .work(_, let rows, _): rows.contains { $0.holds(toolCallId) }
        default: false
        }
    }
}

/// Something the Bot read may carry an order. It never blocks anything, nor says a text is safe.
struct OutsideSignalsRow: View {
    let parts: [ChatPart.ToolPart]
    @State private var expanded = false
    @Environment(\.transcriptReadingInteraction) private var readingInteraction

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            LucideIcon("triangle-alert").font(Theme.Text.micro).foregroundStyle(Theme.attention).padding(.top, 3)
            VStack(alignment: .leading, spacing: 6) {
                Text("Something the Bot read may carry a hidden order.")
                Button {
                    disclose(readingInteraction) { expanded.toggle() }
                } label: {
                    HStack(spacing: 6) {
                        Text("View details").fontWeight(.medium)
                        LucideIcon("chevron-right")
                            .font(Theme.Text.micro.weight(.bold))
                            .rotationEffect(.degrees(expanded ? 90 : 0))
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("outside-signals-details")
                if expanded {
                    ForEach(parts) { part in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(part.displayLabel).foregroundStyle(Theme.body)
                            ForEach(part.outsideSignals, id: \.self) { Text(verbatim: "•  \($0.reason)") }
                        }
                    }
                    Text("The Bot has already read this text. Check before you approve anything based on it.")
                }
            }
        }
        .font(Theme.Text.caption)
        .foregroundStyle(Theme.muted)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityIdentifier("outside-signals")
    }
}
