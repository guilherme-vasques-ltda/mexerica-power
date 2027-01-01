import MarkdownView
import SwiftUI
import UIKit

/// Whether code written in a message shows in a block; on until the person turns it off on this device.
enum DetectCodePreference {
    static let key = "mexerica.detectCode"
}

/// Settings -> "Code in messages".
struct DetectCodeSection: View {
    @AppStorage(DetectCodePreference.key) private var on = true

    var body: some View {
        Section {
            Toggle("Code in messages", isOn: $on)
                .accessibilityIdentifier("appearance.detectCode")
        } footer: {
            Text("Finds code and data in messages and shows them indented, in a code block.")
        }
        .listRowBackground(Theme.surface)
    }
}

/// The parts of messages on screen, kept because a row asks for them each time it is drawn.
@MainActor
enum MessageParts {
    private final class Entry { let parts: [MessagePart]; init(_ parts: [MessagePart]) { self.parts = parts } }
    private static let kept: NSCache<NSString, Entry> = {
        let cache = NSCache<NSString, Entry>()
        cache.countLimit = 200
        return cache
    }()

    /// The parts as shown, or the whole text when code is not looked for.
    /// A finished Markdown message also has the code blocks its author wrote set apart when they have more to see.
    static func shown(_ text: String, finds: Bool, streaming: Bool = false, markdown: Bool = false) -> [MessagePart] {
        let fences = markdown && !streaming
        guard finds || fences else { return [MessagePart(text: text)] }
        let key = "\(finds)\(fences)\(text)" as NSString
        if !streaming, let entry = kept.object(forKey: key) { return entry.parts }
        let parts = !finds ? [MessagePart(text: text)] : CodeDetect.shown(CodeDetect.parts(of: text, streaming: streaming)).map { part in
            guard let language = part.language else { return part }
            return MessagePart(text: CodeDetect.formatted(part.text, language), language: language)
        }
        if streaming { return parts }
        let all = fences ? parts.flatMap { $0.language == nil ? CodeDetect.fences(in: $0.text) : [$0] } : parts
        kept.setObject(Entry(all), forKey: key)
        return all
    }
}

/// A block of code of a message, in the chat's own code block, with "Code" and "Visualize" when seeing it
/// helps: it opens in the code and the choice stays with it. A long one found by the app starts at its first lines: the block is
/// whole and only its height is cut, so its Copy button always takes everything.
struct DetectedCodeBlock: View {
    let code: String
    let language: String
    var theme = AssistantMarkdown.theme
    var isFence = false
    var isStreaming = false

    private static let foldedLines = 10

    @State private var open = false
    @State private var visual = false
    @State private var sight: CodeSight?
    @Environment(\.transcriptReadingInteraction) private var readingInteraction

    var body: some View {
        Group {
            if visual, let sight {
                CodeSightBlock(sight: sight, code: code, language: language, theme: theme, visual: change)
            } else {
                source
            }
        }
        .onChange(of: isStreaming ? "" : code, initial: true) { sight = isStreaming ? nil : CodeSight.of(code, language) }
    }

    private var change: Binding<Bool> {
        Binding { visual } set: { value in disclose(readingInteraction) { visual = value } }
    }

    @ViewBuilder private var source: some View {
        // Two more lines cost less room than the button.
        let long = !isFence && code.utf8.count { $0 == 10 } + 1 > Self.foldedLines + 2
        let folded = long && !open
        VStack(alignment: .leading, spacing: 8) {
            AssistantMarkdown(text: CodeDetect.fenced(code, language), theme: theme)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(height: folded ? foldedHeight : nil, alignment: .top)
                .clipShape(RoundedRectangle(cornerRadius: folded ? 8 : 0, style: .continuous))
                .overlay(alignment: .topTrailing) {
                    // Beside the bar's own two buttons.
                    if sight != nil { CodeSwitch(visual: change).frame(height: theme.fonts.code.lineHeight + 16).padding(.trailing, 70) }
                }
            if long {
                Button(open ? "Show less" : "Show all") {
                    disclose(readingInteraction) { open.toggle() }
                }
                .font(Theme.Text.label.weight(.medium))
                .foregroundStyle(Theme.muted)
                .accessibilityIdentifier("chat.codeToggle")
            }
        }
    }

    /// The bar, then the first lines with half of the next one, so the cut reads as more to come.
    private var foldedHeight: CGFloat {
        let line = theme.fonts.code.lineHeight
        return (line + 16) + 8 + CGFloat(Self.foldedLines) * (line + 4) + line / 2
    }
}
