import SwiftUI

/// "I don't understand" above Deny and Approve, apart from them so it is never tapped for one, then
/// what it brings (MEP-1830). The card keeps both choices, whatever comes back.
struct ApprovalExplainView: View {
    let onAsk: () async throws -> ApprovalExplanation

    @State private var shown: ApprovalExplanation?
    @State var pending = false
    @State private var failed = false
    @State var noModel = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let shown {
                VStack(alignment: .leading, spacing: 4) {
                    Text("In other words")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(Theme.muted)
                    Text(verbatim: shown.text)
                        .font(.system(size: 15))
                        .foregroundStyle(Theme.heading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Written by AI to explain the request. It decides nothing: the choice is yours.")
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("approval.explanation")
            }
            if pending {
                note("Explaining it another way. The request stays open.")
            } else if noModel {
                note("No connected AI can explain this right now.")
            } else if failed {
                note("Could not ask for an explanation. Try again.")
            }
            if !pending, !noModel, shown?.more != false {
                Button(action: ask) {
                    HStack(spacing: 6) {
                        LucideIcon("circle-help")
                        Text("I don't understand").font(.system(size: 15))
                    }
                    .foregroundStyle(Theme.muted)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("approval.explain")
            } else {
                // The button's place is kept while it is away, so what stands below never moves up.
                Color.clear.frame(width: 1, height: 44).accessibilityHidden(true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func ask() {
        guard !pending else { return }
        pending = true
        failed = false
        Task {
            defer { pending = false }
            do {
                shown = try await onAsk()
            } catch is NoExplainModel {
                noModel = true
            } catch {
                failed = true
            }
        }
    }

    private func note(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .font(.system(size: 13))
            .foregroundStyle(Theme.muted)
            .padding(.vertical, 6)
            .accessibilityIdentifier("approval.explain.note")
    }
}
