import SwiftUI

enum MarkdownCalloutKind: String, Equatable, CaseIterable, Sendable {
    case note
    case tip
    case important
    case warning
    case caution

    var defaultTitle: String {
        switch self {
        case .note: String(localized: "Note")
        case .tip: String(localized: "Tip")
        case .important: String(localized: "Important")
        case .warning: String(localized: "Warning")
        case .caution: String(localized: "Caution")
        }
    }

    var systemImage: String {
        switch self {
        case .note: "info.circle.fill"
        case .tip: "lightbulb.fill"
        case .important: "exclamationmark.bubble.fill"
        case .warning: "exclamationmark.triangle.fill"
        case .caution: "exclamationmark.octagon.fill"
        }
    }

    var accentColor: Color {
        switch self {
        case .note: .blue
        case .tip: .green
        case .important: .purple
        case .warning: .orange
        case .caution: .red
        }
    }
}

struct MarkdownCallout: Equatable, Sendable {
    let kind: MarkdownCalloutKind
    let title: String?
    let body: String
}

/// Splits top-level GitHub callout blockquotes (`> [!NOTE]` etc.) out of Markdown
/// so iOS can render them as native tinted cards while preserving fenced code blocks
/// and ordinary blockquotes.
enum MarkdownCallouts {
    enum Segment: Equatable, Sendable {
        case markdown(String)
        case callout(MarkdownCallout)
    }

    static func parseMarker(_ line: String) -> (kind: MarkdownCalloutKind, title: String?)? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("[!"), let close = trimmed.firstIndex(of: "]") else { return nil }
        let nameStart = trimmed.index(trimmed.startIndex, offsetBy: 2)
        let rawKind = String(trimmed[nameStart..<close]).lowercased()
        guard let kind = MarkdownCalloutKind(rawValue: rawKind) else { return nil }
        let after = trimmed[trimmed.index(after: close)...]
        if after.isEmpty { return (kind, nil) }
        guard let first = after.first, first == " " || first == "\t" else { return nil }
        let title = after.trimmingCharacters(in: .whitespaces)
        return (kind, title.isEmpty ? nil : title)
    }

    private static func stripQuotePrefix(_ line: Substring) -> String? {
        let leading = line.drop(while: { $0 == " " })
        guard line.count - leading.count < 4, leading.hasPrefix(">") else { return nil }
        let after = leading.dropFirst()
        if after.hasPrefix(" ") { return String(after.dropFirst()) }
        return String(after)
    }

    static func segments(of text: String) -> [Segment] {
        guard text.contains("[!") else { return [.markdown(text)] }
        let allLines = text.split(separator: "\n", omittingEmptySubsequences: false)
        var segments: [Segment] = []
        var buffer: [Substring] = []
        var fence: Substring?
        var i = 0

        func flushMarkdown() {
            let joined = buffer.joined(separator: "\n")
            if !joined.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                segments.append(.markdown(joined))
            }
            buffer = []
        }

        while i < allLines.count {
            let line = allLines[i]
            let trimmed = line.drop(while: { $0 == " " })
            if let open = fence {
                buffer.append(line)
                if trimmed.hasPrefix(open) { fence = nil }
                i += 1
                continue
            }
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                fence = trimmed.prefix(3)
                buffer.append(line)
                i += 1
                continue
            }
            if let firstContent = stripQuotePrefix(line), let marker = parseMarker(firstContent) {
                var bodyLines: [String] = []
                i += 1
                while i < allLines.count, let content = stripQuotePrefix(allLines[i]) {
                    bodyLines.append(content)
                    i += 1
                }
                flushMarkdown()
                let body = bodyLines.joined(separator: "\n").trimmingCharacters(in: .newlines)
                segments.append(.callout(MarkdownCallout(kind: marker.kind, title: marker.title, body: body)))
                continue
            }
            buffer.append(line)
            i += 1
        }
        flushMarkdown()
        return segments.isEmpty ? [.markdown(text)] : segments
    }
}

struct CalloutCard<Body: View>: View {
    let callout: MarkdownCallout
    @ViewBuilder let bodyContent: () -> Body

    var body: some View {
        let heading = callout.title ?? callout.kind.defaultTitle
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: callout.kind.systemImage)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(callout.kind.accentColor)
                    .accessibilityHidden(true)
                Text(heading)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(callout.kind.accentColor)
            }
            if !callout.body.isEmpty {
                bodyContent()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
        .padding(.horizontal, 12)
        .background(callout.kind.accentColor.opacity(0.10))
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(callout.kind.accentColor)
                .frame(width: 3)
        }
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(heading)
    }
}
