import SwiftUI

/// Above the composer: a card for each turn that stopped by itself and waits for someone, then
/// what the last answer led to when its card is gone. Nothing at all without either.
struct TurnPauseSlot: View {
    let pauses: TurnPauses
    /// A group names the Bot that stopped; a Bot's own chat has only the one.
    var namesBot = false
    /// The pause whose new Bot is being picked.
    @State private var choosing: String?
    @State private var contentHeight: CGFloat = 170
    /// Taller than this, the cards scroll, so the transcript stays in sight.
    private static let tallest: CGFloat = 340

    var body: some View {
        if !pauses.items.isEmpty || pauses.note != nil {
            ScrollView {
                VStack(spacing: 8) {
                    ForEach(pauses.items) { pause in
                        if pause.code == .away {
                            awayLine(pause)
                        } else {
                            TurnPauseCard(pause: pause, pauses: pauses, namesBot: namesBot, choosing: Binding(
                                get: { choosing == pause.id }, set: { choosing = $0 ? pause.id : nil }
                            ))
                        }
                    }
                    if let note = pauses.note { noteLine(note) }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 4)
                .onGeometryChange(for: CGFloat.self) { ceil($0.size.height) } action: { contentHeight = $0 }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: min(contentHeight, Self.tallest))
            .padding(.bottom, 4)
        }
    }

    /// A Bot that waits on a pause of another chat: its name and that it is paused, nothing else.
    private func awayLine(_ pause: TurnPause) -> some View {
        Text(verbatim: [pause.botName, pause.headline].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " · "))
            .font(Theme.Text.secondary)
            .foregroundStyle(Theme.muted)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
            .accessibilityIdentifier("turnPause.away")
    }

    private func noteLine(_ note: TurnPauses.Outcome) -> some View {
        TurnPauseOutcomeText(outcome: note)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .raisedCard(cornerRadius: 12)
            .accessibilityIdentifier("turnPause.note")
            .task(id: note.pauseId + note.text) {
                try? await Task.sleep(for: .seconds(6))
                if !Task.isCancelled { pauses.dismiss(note) }
            }
    }
}

private struct TurnPauseCard: View {
    let pause: TurnPause
    let pauses: TurnPauses
    let namesBot: Bool
    @Binding var choosing: Bool

    private var working: TurnPauseAction? { pauses.working[pause.id] }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if namesBot, let name = pause.botName, !name.isEmpty {
                Text(verbatim: name)
                    .font(Theme.Text.caption.weight(.semibold))
                    .foregroundStyle(Theme.muted)
                    .accessibilityIdentifier("turnPause.bot")
            }
            Text(verbatim: pause.headline)
                .font(Theme.Text.body.weight(.medium))
                .foregroundStyle(Theme.heading)
                .accessibilityIdentifier("turnPause.headline")
            Text(verbatim: pause.hint)
                .font(Theme.Text.secondary)
                .foregroundStyle(Theme.body)
                .accessibilityIdentifier("turnPause.hint")
            if pause.canDecide {
                Group {
                    if choosing, pauses.canReassign(pause) { candidates } else { actions }
                }
                .font(Theme.Text.label.weight(.medium))
                .disabled(working != nil)
            }
            if let outcome = pauses.outcome, outcome.pauseId == pause.id {
                TurnPauseOutcomeText(outcome: outcome)
                    .accessibilityIdentifier("turnPause.failure")
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .raisedCard(cornerRadius: 12)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("The bot stopped and needs you"))
        .accessibilityIdentifier("turnPause.card")
    }

    private var actions: some View {
        FlowLayout(spacing: 8) {
            Button { answer(.continue) } label: { label(.continue) }
                .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 44))
                .accessibilityIdentifier("turnPause.continue")
            if pauses.canReassign(pause) {
                Button { choosing = true } label: { label(.reassign).frame(minHeight: 30) }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("turnPause.reassign")
            }
            Button { answer(.cancel) } label: { quiet(label(.cancel)) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("turnPause.cancel")
        }
    }

    private var candidates: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Pick the Bot that takes this task").foregroundStyle(Theme.heading)
            FlowLayout(spacing: 8) {
                ForEach(pause.candidates, id: \.sessionId) { candidate in
                    Button {
                        choosing = false
                        answer(.reassign, to: candidate)
                    } label: {
                        Text(verbatim: candidate.title).lineLimit(1).frame(minHeight: 30)
                    }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("turnPause.candidate")
                }
                Button { choosing = false } label: { quiet(Text("Back")) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("turnPause.back")
            }
        }
    }

    private func label(_ action: TurnPauseAction) -> Text {
        Text(verbatim: action.label(working: working == action))
    }

    private func quiet(_ text: Text) -> some View {
        text
            .foregroundStyle(working == nil ? Theme.heading : Theme.muted)
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
    }

    private func answer(_ action: TurnPauseAction, to target: TurnPause.Candidate? = nil) {
        Task { await pauses.answer(pause, action, to: target) }
    }
}

/// Said out loud too: it shows after a tap, away from where VoiceOver is.
private struct TurnPauseOutcomeText: View {
    let outcome: TurnPauses.Outcome

    var body: some View {
        Text(verbatim: outcome.text)
            .font(Theme.Text.secondary)
            .foregroundStyle(outcome.failed ? Theme.danger : Theme.heading)
            .onChange(of: outcome, initial: true) { AccessibilityNotification.Announcement(outcome.text).post() }
    }
}
