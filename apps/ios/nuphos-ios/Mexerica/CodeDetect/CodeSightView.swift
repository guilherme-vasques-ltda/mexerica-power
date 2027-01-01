import MarkdownView
import SwiftUI
import UIKit

/// "Code" and "Visualize", over the bar of a block.
struct CodeSwitch: View {
    @Binding var visual: Bool

    var body: some View {
        HStack(spacing: 0) {
            option("Code", false)
            option("Visualize", true)
        }
        .fixedSize()
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("chat.codeSwitch")
    }

    private func option(_ title: LocalizedStringKey, _ value: Bool) -> some View {
        Button { visual = value } label: {
            Text(title)
                .font(Theme.Text.label.weight(visual == value ? .medium : .regular))
                .foregroundStyle(visual == value ? AnyShapeStyle(.primary) : AnyShapeStyle(Theme.muted))
                .lineLimit(1)
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(visual == value ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(visual == value ? .isSelected : [])
    }
}

/// A block seen as its data, table or text, in the shade of the chat's code block. Copy still takes the code.
struct CodeSightBlock: View {
    let sight: CodeSight
    let code: String
    let language: String
    let theme: MarkdownTheme
    @Binding var visual: Bool

    @State private var copied = 0
    @State private var showsCopied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Text(verbatim: language).font(Font(theme.fonts.code)).lineLimit(1)
                Spacer(minLength: 4)
                CodeSwitch(visual: $visual)
                Button {
                    UIPasteboard.general.string = code
                    copied += 1
                } label: {
                    Image(systemName: showsCopied ? "checkmark" : "square.on.square").imageScale(.small).frame(width: 44, height: 44)
                }
                .foregroundStyle(.primary)
                .accessibilityLabel("Copy")
            }
            .frame(height: theme.fonts.code.lineHeight + 16)
            .padding(.leading, 8)
            content
                .font(Theme.Text.label)
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("chat.codeSight")
        }
        .background(Color(theme.colors.codeBlockBackground), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .task(id: copied) {
            guard copied > 0 else { return }
            showsCopied = true
            try? await Task.sleep(for: .seconds(1.5))
            showsCopied = false
        }
    }

    @ViewBuilder private var content: some View {
        switch sight {
        case .data(let node): DataTree(node: node)
        case .table(let rows):
            CellTable(columns: rows[0], count: rows.count - 1) { row, column in
                column < rows[row + 1].count ? .value(rows[row + 1][column], bare: true) : nil
            }
        case .text: AssistantMarkdown(text: code, theme: theme, isInert: true)
        }
    }
}

/// Shows a list a part at a time.
private struct ShowMore: View {
    let action: () -> Void
    var body: some View {
        Button("Show more", action: action)
            .font(Theme.Text.label.weight(.medium))
            .foregroundStyle(Theme.muted)
            .frame(minHeight: 44)
            .accessibilityIdentifier("chat.codeSightMore")
    }
}

private let part = 50

private struct ValueText: View {
    let text: String
    let bare: Bool
    @State private var whole = false
    private static let long = 1000

    var body: some View {
        let cut = !whole && text.utf16.count > Self.long * 3 / 2
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: text.isEmpty && !bare ? "\"\"" : cut ? text.prefix(Self.long) + "…" : text)
                .foregroundStyle(text.isEmpty ? AnyShapeStyle(Theme.muted) : AnyShapeStyle(.primary))
                .monospacedDigit()
                .textSelection(.enabled)
            if cut { ShowMore { whole = true } }
        }
    }
}

/// A name with a value beside it, or with a group under it that opens and closes.
private struct DataEntry: View {
    let name: String
    let node: DataNode
    let depth: Int
    @State private var open: Bool

    init(name: String, node: DataNode, depth: Int) {
        (self.name, self.node, self.depth) = (name, node, depth)
        _open = State(initialValue: depth < 2 && node.count <= 20)
    }

    var body: some View {
        if node.count == 0 {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if !name.isEmpty { Text(verbatim: name).foregroundStyle(Theme.muted) }
                if case .value(let text, let bare) = node { ValueText(text: text, bare: bare) } else { Text("Empty").foregroundStyle(Theme.muted) }
            }
            .padding(.leading, 20)
            .padding(.vertical, 3)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                Button { open.toggle() } label: {
                    HStack(spacing: 6) {
                        Image(systemName: open ? "chevron.down" : "chevron.forward").imageScale(.small).frame(width: 14)
                        if !name.isEmpty { Text(verbatim: name).fontWeight(.medium).foregroundStyle(.primary) }
                        Text("\(node.count) items")
                    }
                    .foregroundStyle(Theme.muted)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(open ? Text("Expanded") : Text("Collapsed"))
                if open { AnyView(DataTree(node: node, depth: depth + 1)).padding(.leading, 12) }
            }
        }
    }
}

/// Data as names and values. A list of similar items is a table.
private struct DataTree: View {
    let node: DataNode
    var depth = 0
    @State private var shown = part

    private var entries: [DataNode.Entry] {
        switch node {
        case .value: []
        case .group(let entries): Array(entries.prefix(shown))
        case .items(let items, let name): items.prefix(shown).enumerated().map { .init(name: name ?? String($0 + 1), node: $1) }
        }
    }

    var body: some View {
        if case .items(let items, _) = node, let table = DataTable(items) {
            CellTable(columns: table.columns, count: table.rows.count) { table.rows[$0][$1] }
        } else {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(entries.enumerated()), id: \.offset) { DataEntry(name: $1.name, node: $1.node, depth: depth) }
                if shown < node.count { ShowMore { shown += 2 * part } }
            }
        }
    }
}

/// Rows and columns that scroll sideways when they do not fit.
private struct CellTable: View {
    let columns: [String]
    let count: Int
    let cell: (Int, Int) -> DataNode?
    @State private var shown = part

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                CellGrid(columns: columns.count) {
                    ForEach(columns.indices, id: \.self) { Text(verbatim: columns[$0]).fontWeight(.medium).foregroundStyle(Theme.muted).modifier(Cell()) }
                    ForEach(0..<min(shown, count) * columns.count, id: \.self) { i in
                        value(cell(i / columns.count, i % columns.count)).modifier(Cell())
                    }
                }
                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            if shown < count { ShowMore { shown += 2 * part } }
        }
    }

    @ViewBuilder private func value(_ node: DataNode?) -> some View {
        switch node {
        case nil: Text(verbatim: "")
        case .value(let text, let bare): ValueText(text: text, bare: bare)
        case .some(let node): DataEntry(name: "", node: node, depth: 2)
        }
    }

    private struct Cell: ViewModifier {
        func body(content: Content) -> some View { content.padding(.horizontal, 10).padding(.vertical, 8) }
    }
}

/// Columns as wide as their content, up to a limit where the text wraps.
private struct CellGrid: Layout {
    let columns: Int
    private static let widest: CGFloat = 240
    struct Sizes { var widths: [CGFloat] = [], heights: [CGFloat] = [] }

    func makeCache(subviews: Subviews) -> Sizes { sizes(subviews) }
    func updateCache(_ cache: inout Sizes, subviews: Subviews) { cache = sizes(subviews) }

    private func sizes(_ subviews: Subviews) -> Sizes {
        var out = Sizes(widths: Array(repeating: 0, count: columns), heights: Array(repeating: 0, count: subviews.count / max(columns, 1)))
        for i in subviews.indices {
            out.widths[i % columns] = max(out.widths[i % columns], min(Self.widest, ceil(subviews[i].sizeThatFits(.unspecified).width)))
        }
        for i in subviews.indices {
            out.heights[i / columns] = max(out.heights[i / columns], subviews[i].sizeThatFits(ProposedViewSize(width: out.widths[i % columns], height: nil)).height)
        }
        return out
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Sizes) -> CGSize {
        CGSize(width: cache.widths.reduce(0, +), height: cache.heights.reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Sizes) {
        var y = bounds.minY
        for row in cache.heights.indices {
            var x = bounds.minX
            for column in 0..<columns {
                subviews[row * columns + column].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: cache.widths[column], height: nil))
                x += cache.widths[column]
            }
            y += cache.heights[row]
        }
    }
}
