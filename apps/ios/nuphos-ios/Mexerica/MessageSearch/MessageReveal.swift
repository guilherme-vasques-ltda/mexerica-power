import SwiftUI

/// An open conversation on its way to a message a search found (MEP-1743).
@Observable
final class MessageReveal {
    fileprivate(set) var asked: MessageTarget?
    /// The row marked for a moment once on screen.
    fileprivate(set) var marked: String?
    fileprivate var searching = false
    fileprivate var problem: Reached?
}

/// Takes the conversation's pending message, loads back to it with `reach` and shows it with `show`,
/// which answers with its row, or nil when no row has it. `ready` once the server's read is on screen.
private struct MessageRevealModifier: ViewModifier {
    let reveal: MessageReveal
    let sessionId: String
    let ready: Bool
    let reach: (MessageTarget) async -> Reached?
    let show: (MessageTarget) -> String?

    private struct Step: Equatable {
        let asked: MessageTarget?
        let ready: Bool
    }

    func body(content: Content) -> some View {
        content
            .onChange(of: MessageTargets.shared.pending[sessionId], initial: true) { _, target in
                guard let target else { return }
                reveal.problem = nil
                reveal.asked = target
                MessageTargets.shared.pending[sessionId] = nil
            }
            .task(id: Step(asked: reveal.asked, ready: ready)) { await run() }
            .task(id: reveal.marked) {
                guard reveal.marked != nil else { return }
                try? await Task.sleep(for: .milliseconds(1_600))
                if !Task.isCancelled { reveal.marked = nil }
            }
            .task(id: reveal.problem) {
                guard reveal.problem != nil else { return }
                try? await Task.sleep(for: .seconds(6))
                if !Task.isCancelled { reveal.problem = nil }
            }
            .overlay(alignment: .top) { notice }
    }

    private func run() async {
        guard let asked = reveal.asked else { return }
        // A quick find says nothing.
        let saying = Task {
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled { reveal.searching = true }
        }
        defer {
            saying.cancel()
            reveal.searching = false
        }
        guard ready else {
            // Offline, the read never lands.
            try? await Task.sleep(for: .seconds(20))
            guard !Task.isCancelled else { return }
            reveal.asked = nil
            reveal.problem = .failed
            return
        }
        guard let reached = await reach(asked), !Task.isCancelled, reveal.asked == asked else { return }
        reveal.asked = nil
        if reached == .found, let row = show(asked) { reveal.marked = row }
        else { reveal.problem = reached == .failed ? .failed : .gone }
    }

    @ViewBuilder
    private var notice: some View {
        if let text {
            HStack(spacing: 10) {
                if reveal.searching { ProgressView().controlSize(.small).tint(Theme.muted) }
                text.font(.subheadline).foregroundStyle(Theme.heading).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 16).padding(.vertical, 10)
            .glass(in: Capsule())
            .padding(.horizontal, 16).padding(.top, 8)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("message-reveal")
        }
    }

    private var text: Text? {
        if reveal.searching { return Text("Finding the message…") }
        switch reveal.problem {
        case .gone: return Text("This message is no longer in the conversation.")
        case .failed: return Text("Couldn’t open this message. Check your connection and try again.")
        case .found, nil: return nil
        }
    }
}

/// Over the row a search opened, for a moment: in front, so the person's own bubble takes the colour too.
struct MessageRevealMark: View {
    let reveal: MessageReveal
    let row: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        RoundedRectangle(cornerRadius: 12)
            .fill(Theme.brand.opacity(reveal.marked == row ? 0.3 : 0))
            .padding(.horizontal, -8)
            .padding(.vertical, -4)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: reveal.marked == row)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

extension View {
    func mexericaMessageReveal(_ reveal: MessageReveal, sessionId: String, ready: Bool,
                               reach: @escaping (MessageTarget) async -> Reached?, show: @escaping (MessageTarget) -> String?) -> some View {
        modifier(MessageRevealModifier(reveal: reveal, sessionId: sessionId, ready: ready, reach: reach, show: show))
    }
}

extension [ChatRow] {
    /// The row that shows `target`: the piece of the message with the words, else its first row.
    func row(of target: MessageTarget) -> String? {
        let own = filter { $0.shows(target.messageId) }
        return (target.words.flatMap { words in own.first { $0.says(words, in: target.messageId) } } ?? own.first)?.id
    }
}

private extension ChatRow {
    func shows(_ message: String) -> Bool {
        switch self {
        case .user(_, let messageId, _, _, _, _), .assistantText(_, let messageId, _, _),
             .tool(_, let messageId, _, _), .toolRun(_, let messageId, _, _): messageId == message
        case .event(let id, _): id == "user.\(message)"
        case .answered(let id, _): id.hasPrefix("answered.\(message).")
        case .work(_, let rows, _): rows.contains { $0.shows(message) }
        case .channel(let id, _): id == "post.\(message)" || id == "record.\(message)"
        default: false
        }
    }

    func says(_ words: String, in message: String) -> Bool {
        switch self {
        case .user(_, _, let text, _, _, _), .assistantText(_, _, let text, _): text.localizedCaseInsensitiveContains(words)
        case .work(_, let rows, _): rows.contains { $0.shows(message) && $0.says(words, in: message) }
        default: false
        }
    }
}
