import SwiftUI

struct MarkdownTaskItem: Equatable, Sendable {
    let checked: Bool
    let text: String
    let depth: Int
}

/// Detects GFM task list blocks (`- [ ]` / `- [x]`) outside fenced code blocks
/// so iOS renders them as clean read-only checklists with a count header.
enum MarkdownTaskLists {
    enum Segment: Equatable, Sendable {
        case markdown(String)
        case taskList([MarkdownTaskItem])
    }

    static func parseItemLine(_ line: Substring) -> MarkdownTaskItem? {
        let indent = line.prefix(while: { $0 == " " || $0 == "\t" })
        let spaces = indent.reduce(0) { $0 + ($1 == "\t" ? 2 : 1) }
        let rest = line.dropFirst(indent.count)
        guard rest.count >= 6 else { return nil }
        let bullet = rest.first
        guard bullet == "-" || bullet == "*" || bullet == "+" else { return nil }
        let afterBullet = rest.dropFirst()
        guard afterBullet.hasPrefix(" [") else { return nil }
        let box = afterBullet.dropFirst(2)
        guard let mark = box.first, mark == " " || mark == "x" || mark == "X" else { return nil }
        let afterMark = box.dropFirst()
        guard afterMark.hasPrefix("] ") else { return nil }
        let label = String(afterMark.dropFirst(2)).trimmingCharacters(in: .whitespaces)
        guard !label.isEmpty else { return nil }
        return MarkdownTaskItem(checked: mark == "x" || mark == "X", text: label, depth: spaces / 2)
    }

    static func segments(of text: String) -> [Segment] {
        guard text.contains(" ["), text.contains("[ ]") || text.contains("[x]") || text.contains("[X]") else {
            return [.markdown(text)]
        }
        let lines = text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline)
        var result: [Segment] = []
        var buffer: [Substring] = []
        var items: [MarkdownTaskItem] = []
        var fence: Substring?

        func flushMarkdown() {
            let joined = buffer.joined(separator: "\n")
            if !joined.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                result.append(.markdown(joined))
            }
            buffer = []
        }

        func flushTasks() {
            if !items.isEmpty {
                result.append(.taskList(items))
                items = []
            }
        }

        for line in lines {
            if MarkdownFence.consume(line, open: &fence) {
                flushTasks()
                buffer.append(line)
                continue
            }
            if let item = parseItemLine(line), item.depth < 2 || !items.isEmpty {
                flushMarkdown()
                items.append(item)
            } else {
                flushTasks()
                buffer.append(line)
            }
        }
        flushTasks()
        flushMarkdown()
        return result.isEmpty ? [.markdown(text)] : result
    }
}

/// A checklist belongs to the reply. Each label uses the same formatting, links and
/// text selection as a paragraph. The count only appears after the stream settles.
struct ReadOnlyTaskListView<Label: View>: View {
    let items: [MarkdownTaskItem]
    let showProgress: Bool
    @ViewBuilder let label: (Int, MarkdownTaskItem) -> Label

    var body: some View {
        VStack(alignment: .leading, spacing: Theme.Space.small) {
            if showProgress, items.count >= 3 {
                let done = items.count { $0.checked }
                HStack(spacing: Theme.Space.small) {
                    Text(String(localized: "\(done) of \(items.count)"))
                        .font(Theme.Text.label.weight(.medium).monospacedDigit())
                        .foregroundStyle(Theme.muted)
                        .layoutPriority(1)
                    ProgressView(value: Double(done), total: Double(items.count))
                        .tint(Theme.success)
                        .accessibilityHidden(true)
                }
            }
            ForEach(Array(items.enumerated()), id: \.offset) { offset, item in
                HStack(alignment: .top, spacing: Theme.Space.small) {
                    LucideIcon(item.checked ? "circle-check" : "circle")
                        .foregroundStyle(item.checked ? Theme.success : Theme.muted)
                        .padding(.top, 2)
                    label(offset, item)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.leading, CGFloat(min(item.depth, 3)) * Theme.Space.large)
                .accessibilityElement(children: .combine)
                .accessibilityValue(item.checked ? String(localized: "Done") : String(localized: "Pending"))
            }
        }
        .accessibilityIdentifier("chat.taskList")
    }
}
