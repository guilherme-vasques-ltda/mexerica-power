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
    static func shown(_ text: String, finds: Bool, streaming: Bool = false) -> [MessagePart] {
        guard finds else { return [MessagePart(text: text)] }
        if !streaming, let entry = kept.object(forKey: text as NSString) { return entry.parts }
        let parts = CodeDetect.shown(CodeDetect.parts(of: text, streaming: streaming)).map { part in
            guard let language = part.language else { return part }
            return MessagePart(text: CodeDetect.formatted(part.text, language), language: language)
        }
        if streaming { return parts }
        kept.setObject(Entry(parts), forKey: text as NSString)
        return parts
    }
}

/// Code found in a message, in the chat's own code block. A long one starts at its first lines: the block is
/// whole and only its height is cut, so its Copy button always takes everything.
struct DetectedCodeBlock: View {
    let code: String
    let language: String
    var theme = AssistantMarkdown.theme

    private static let foldedLines = 10

    @State private var open = false
    @Environment(\.transcriptReadingInteraction) private var readingInteraction

    var body: some View {
        // Two more lines cost less room than the button.
        let long = code.utf8.count { $0 == 10 } + 1 > Self.foldedLines + 2
        let folded = long && !open
        VStack(alignment: .leading, spacing: 8) {
            AssistantMarkdown(text: CodeDetect.fenced(code, language), theme: theme)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(height: folded ? foldedHeight : nil, alignment: .top)
                .clipShape(RoundedRectangle(cornerRadius: folded ? 8 : 0, style: .continuous))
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
