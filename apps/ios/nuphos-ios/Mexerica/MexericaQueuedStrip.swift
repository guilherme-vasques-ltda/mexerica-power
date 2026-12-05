import SwiftUI

extension View {
    /// The queued strip as a Mexerica server runs the queue; the inherited strip otherwise.
    func mexericaQueue(_ session: ChatSession, draft: Binding<String>, takeBack: @escaping (String) async -> String?) -> some View {
        modifier(MexericaQueueStripSwap(session: session, draft: draft, takeBack: takeBack))
    }
}

private struct MexericaQueueStripSwap: ViewModifier {
    let session: ChatSession
    @Binding var draft: String
    let takeBack: (String) async -> String?

    func body(content: Content) -> some View {
        if session.mexericaQueue.ownsStrip && session.queued.isEmpty {
            MexericaQueuedStrip(session: session, draft: $draft, takeBack: takeBack)
        } else {
            content
        }
    }
}

/// Drag a waiting message onto another to take its place; VoiceOver moves it one place at a time.
private struct QueuedReorder: ViewModifier {
    let session: ChatSession
    let id: String
    let first: Bool
    let last: Bool

    func body(content: Content) -> some View {
        if session.canReorderQueue {
            content
                .draggable(id)
                .dropDestination(for: String.self) { dropped, _ in
                    guard let moved = dropped.first, moved != id else { return false }
                    Task { await session.moveQueued(moved, to: id) }
                    return true
                }
                .accessibilityAction(named: Text("Move up")) {
                    if !first { Task { await session.moveQueued(id, by: -1) } }
                }
                .accessibilityAction(named: Text("Move down")) {
                    if !last { Task { await session.moveQueued(id, by: 1) } }
                }
        } else {
            content
        }
    }
}

/// This person's waiting messages, in the order they run, one per turn.
/// "Send now" steers one into the running turn, after a warning that it may
/// interrupt the tool that is running.
struct MexericaQueuedStrip: View {
    let session: ChatSession
    @Binding var draft: String
    let takeBack: (String) async -> String?
    @State private var confirmingSendNow: String?

    private var items: [AgentChatAPI.QueuedMessage] { session.queuedInOrder }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Group {
                if let hold = session.queueHold { Text(hold.notice()) } else { Text("Queued messages · run after the turn ahead") }
            }
            .font(Theme.Text.micro)
            .foregroundStyle(Theme.muted)
            .padding(.horizontal, 4)
            if let notice = session.mexericaQueue.notice {
                Text(notice)
                    .font(Theme.Text.micro)
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 4)
            }
            ScrollView {
                VStack(spacing: 6) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        row(item, number: index + 1)
                            .modifier(QueuedReorder(session: session, id: item.id, first: index == 0, last: index == items.count - 1))
                    }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: 136)
            .fixedSize(horizontal: false, vertical: items.count <= 3)
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
        .confirmationDialog(
            "Send now",
            isPresented: Binding(get: { confirmingSendNow != nil }, set: { if !$0 { confirmingSendNow = nil } }),
            titleVisibility: .visible,
            presenting: confirmingSendNow
        ) { id in
            Button("Send now") { Task { await session.sendNow(id) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Goes into the turn in progress and may interrupt the tool that is running.")
        }
    }

    private func summary(_ item: AgentChatAPI.QueuedMessage, number: Int) -> some View {
        HStack(spacing: 8) {
            Text("\(number)").font(Theme.Text.micro).monospacedDigit().foregroundStyle(Theme.muted)
            Text(item.text).lineLimit(1).font(Theme.Text.label)
            Spacer(minLength: 0)
        }
    }

    private func row(_ item: AgentChatAPI.QueuedMessage, number: Int) -> some View {
        let steering = session.steeringQueued.contains(item.id)
        return HStack(spacing: 8) {
            if session.mexericaQueue.canEdit(item) {
                Button {
                    Task {
                        guard session.mexericaQueue.canEdit(item), let text = await takeBack(item.id) else { return }
                        draft = [draft, text].filter { !$0.isEmpty }.joined(separator: "\n\n")
                    }
                } label: {
                    HStack(spacing: 8) {
                        LucideIcon("text-cursor-input").font(Theme.Text.micro)
                        summary(item, number: number)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Queued message \(number): \(item.text)")
                .accessibilityHint("Edit in the composer")
            } else {
                summary(item, number: number)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Queued message \(number): \(item.text)")
            }
            if session.mexericaQueue.canSendNow(item) {
                Button {
                    if session.mexericaQueue.queueFirst { confirmingSendNow = item.id } else { Task { await session.sendNow(item.id) } }
                } label: {
                    Group {
                        if steering { ProgressView().controlSize(.mini) }
                        else { LucideIcon("corner-down-right").font(Theme.Text.micro.weight(.bold)) }
                    }
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!session.canSteer || steering)
                .opacity(session.canSteer ? 1 : 0.35)
                .accessibilityLabel("Send now")
                .accessibilityHint(session.mexericaQueue.queueFirst ? Text("Goes into the turn in progress and may interrupt the tool that is running.") : Text(verbatim: ""))
            }
            Button { Task { _ = await takeBack(item.id) } } label: {
                LucideIcon("x").font(Theme.Text.micro.weight(.bold))
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Take back")
        }
        .foregroundStyle(Theme.body)
        .padding(.leading, 12)
        .padding(.trailing, 4)
        .padding(.vertical, 4)
        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
