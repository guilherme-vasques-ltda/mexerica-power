import SwiftUI
import UIKit

/// `message-draft@1` (MEP-1742): recipient, subject and text, and a button that only copies.
struct MessageDraftView: View {
    let draft: MessageDraft
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var copies = 0
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    title
                    Spacer(minLength: 8)
                    copyButton
                }
                VStack(alignment: .leading, spacing: 8) {
                    title
                    copyButton
                }
            }
            if draft.to != nil || draft.subject != nil {
                VStack(alignment: .leading, spacing: 4) {
                    if let to = draft.to {
                        field(String(localized: "chat.draft.to", defaultValue: "To"), to)
                    }
                    if let subject = draft.subject {
                        field(String(localized: "chat.draft.subject", defaultValue: "Subject"), subject)
                    }
                }
            }
            Text(verbatim: draft.body).font(Theme.Text.body).foregroundStyle(Theme.heading)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
            Text("The button copies only the message. Nothing is sent.").font(.caption).foregroundStyle(Theme.muted)
        }
        .replyCard()
        .accessibilityIdentifier("chat.messageDraft")
        .task(id: copies) {
            guard copies > 0 else { return }
            copied = true
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { copied = false }
        }
    }

    private var title: some View {
        Text("Text ready to send").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
            .accessibilityAddTraits(.isHeader)
    }

    private var copyButton: some View {
        Button {
            UIPasteboard.general.string = draft.body
            copies += 1
            AccessibilityNotification.Announcement(String(localized: "Copied")).post()
        } label: {
            Label {
                Text(verbatim: copied ? String(localized: "Copied") : String(localized: "Copy"))
            } icon: {
                LucideIcon(copied ? "check" : "copy", size: 14)
            }
            .font(Theme.Text.label.weight(.medium))
            .foregroundStyle(Theme.heading)
            .padding(.horizontal, Theme.Space.medium)
            .frame(minWidth: 44, minHeight: 44)
            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
            .contentTransition(.opacity)
        }
        .buttonStyle(.plain)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: copied)
        .accessibilityIdentifier("chat.messageDraft.copy")
    }

    private func field(_ label: String, _ value: String) -> some View {
        let name = Text(verbatim: label).foregroundStyle(Theme.muted)
        let written = Text(verbatim: value).foregroundStyle(Theme.heading).textSelection(.enabled)
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                name
                written
            }
            VStack(alignment: .leading, spacing: 2) {
                name
                written
            }
        }
        .font(.footnote)
        .accessibilityElement(children: .combine)
    }
}

/// `status-list@1` (MEP-1742): each item with its situation in words, problems first.
struct StatusListView: View {
    let list: StatusList
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: list.title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.heading)
                Text(verbatim: list.counts.map { "\($0.status.word) \($0.count.formatted())" }.joined(separator: " · "))
                    .font(.caption.monospacedDigit()).foregroundStyle(Theme.muted)
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            let layout = textSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
                : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Theme.Space.small))
            ForEach(Array(list.items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    LucideIcon(item.status.icon, size: 14).foregroundStyle(item.status.color)
                        .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
                        .accessibilityHidden(true)
                    layout {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: item.label).font(.subheadline).foregroundStyle(Theme.heading)
                            if let detail = item.detail {
                                Text(verbatim: detail).font(.footnote).foregroundStyle(Theme.body)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Text(verbatim: item.status.word).font(.caption.weight(.medium)).foregroundStyle(item.status.color)
                            .layoutPriority(1)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .replyCard()
        .accessibilityIdentifier("chat.statusList")
    }
}

private extension StatusList.Status {
    var word: String {
        switch self {
        case .failed: String(localized: "chat.item.failed", defaultValue: "Failed")
        case .waiting: String(localized: "chat.item.waiting", defaultValue: "Waiting")
        case .done: String(localized: "chat.item.done", defaultValue: "Done")
        }
    }

    var icon: String {
        switch self {
        case .failed: "circle-x"
        case .waiting: "clock"
        case .done: "circle-check"
        }
    }

    var color: Color {
        switch self {
        case .failed: Theme.danger
        case .waiting: Theme.warning
        case .done: Theme.success
        }
    }
}

extension View {
    func replyCard() -> some View {
        let shape = RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous)
        return padding(Theme.Space.large)
            .frame(maxWidth: 520, alignment: .leading)
            .background(Theme.raised, in: shape)
            .overlay(shape.strokeBorder(Theme.outline))
    }
}
