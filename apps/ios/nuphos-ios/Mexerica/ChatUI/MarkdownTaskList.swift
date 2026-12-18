import SwiftUI

struct MarkdownTaskItem: Equatable, Sendable {
    let checked: Bool
    let text: String
    let depth: Int
}

/// Detects GFM task list blocks (`- [ ]` / `- [x]`) outside fenced code blocks
/// so iOS renders them as clean read-only checklists with SF Symbols and a count header.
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
        return MarkdownTaskItem(checked: mark == "x" || mark == "X", text: label, depth: spaces / 2)
    }

    static func segments(of text: String) -> [Segment] {
        guard text.contains("[ ]") || text.contains("[x]") || text.contains("[X]") else {
            return [.markdown(text)]
        }
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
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
            let trimmed = line.drop(while: { $0 == " " })
            if let open = fence {
                buffer.append(line)
                if trimmed.hasPrefix(open) { fence = nil }
                continue
            }
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                flushTasks()
                fence = trimmed.prefix(3)
                buffer.append(line)
                continue
            }
            if let item = parseItemLine(line) {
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

struct ReadOnlyTaskListView: View {
    let items: [MarkdownTaskItem]

    private var doneCount: Int { items.filter(\.checked).count }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if items.count >= 3 {
                HStack(spacing: 8) {
                    Text(String(localized: "\(doneCount) of \(items.count)"))
                        .font(.caption.weight(.medium).monospacedDigit())
                        .foregroundStyle(.secondary)
                    ProgressView(value: Double(doneCount), total: Double(items.count))
                        .tint(.green)
                }
            }
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: item.checked ? "checkmark.circle.fill" : "circle")
                        .font(.subheadline)
                        .foregroundStyle(item.checked ? Color.green : Color.secondary)
                        .padding(.top, 2)
                        .accessibilityHidden(true)
                    Text(item.text)
                        .font(.body)
                        .strikethrough(item.checked, color: .secondary)
                        .foregroundStyle(item.checked ? .secondary : .primary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.leading, CGFloat(min(item.depth, 4)) * 20)
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(item.checked ? String(localized: "Done") : String(localized: "Pending")): \(item.text)")
            }
        }
        .padding(10)
        .background(Color.secondary.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}
