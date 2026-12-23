import SwiftUI

/// "I don't understand" under what the Bot wrote, apart from the answers so it is never tapped for
/// one, then what it brings (MEP-1740). Draws nothing when the server cannot explain the question.
struct QuestionExplainView: View {
    let question: BotQuestion
    let questions: OpenQuestions
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let explain = question.request.explain, question.choices != nil {
            VStack(alignment: .leading, spacing: 4) {
                if let text = explain.text {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("In other words")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Theme.muted)
                        AssistantMarkdown(text: text, theme: InboxQuestionView.bodyTheme, onLink: { openURL($0) },
                                          resolveTransfer: questions.transferGroup)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("question.explanation")
                }
                if explain.isPending {
                    note("Explaining it another way. The question stays open.")
                } else if explain.hasFailed {
                    note("Could not ask for an explanation. Try again.")
                }
                if explain.canAsk {
                    Button { Task { await questions.explain(question) } } label: {
                        HStack(spacing: 6) {
                            LucideIcon("circle-help")
                            Text("I don't understand").font(.system(size: 15))
                        }
                        .foregroundStyle(Theme.muted)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("question.explain")
                } else {
                    // The button's place is kept while it is away, so what stands below never moves up.
                    Color.clear.frame(width: 1, height: 44).accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // Not every card is under a list that reads itself again: while one is on its way, this one does.
            .task(id: explain.isPending) {
                while explain.isPending, !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(4))
                    if !Task.isCancelled { await questions.refresh() }
                }
            }
        }
    }

    private func note(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .font(.system(size: 13))
            .foregroundStyle(Theme.muted)
            .padding(.vertical, 6)
            .accessibilityIdentifier("question.explain.note")
    }
}
