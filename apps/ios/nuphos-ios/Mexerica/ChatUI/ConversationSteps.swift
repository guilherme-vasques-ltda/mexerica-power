import SwiftUI

/// One line for the current turn in the chat. The full list stays up to date
/// while open, without taking space from the message field or keyboard.
struct ConversationSteps: View {
    let teamId: String
    let sessionId: String
    let isChannel: Bool
    let running: Bool
    let lastMessageId: String?
    @Environment(AgentStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showing = false
    @State private var response: (request: Request, plan: ConversationChecklist)?

    private struct Request: Equatable {
        let team: String
        let session: String
        let channel: Bool
        let running: Bool
        let message: String?
        let active: Bool
    }

    private var request: Request {
        Request(team: teamId, session: sessionId, channel: isChannel, running: running,
                message: lastMessageId, active: scenePhase == .active)
    }

    var body: some View {
        let key = request
        let checklist = response?.request == key ? response?.plan : nil
        VStack(spacing: 0) {
            if let checklist {
                Button { showing = true } label: {
                    HStack(spacing: 10) {
                        if checklist.current != nil {
                            BotJobMark(state: .running)
                        } else {
                            LucideIcon(checklist.finished ? "circle-check" : "clipboard-list", size: 18)
                                .foregroundStyle(checklist.finished ? Theme.success : Theme.muted)
                        }
                        Text(verbatim: checklist.current?.title ?? String(localized: "Steps"))
                            .font(Theme.Text.label.weight(.medium))
                            .foregroundStyle(Theme.heading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .lineLimit(1)
                        progressLabel(checklist)
                        Image(systemName: "chevron.forward")
                            .font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("chat.steps")
                if !checklist.partial {
                    ProgressView(value: Double(checklist.done), total: Double(checklist.total))
                        .tint(checklist.finished ? Theme.success : Theme.link)
                        .accessibilityHidden(true)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: checklist.done)
                }
            }
        }
        .background(Theme.surface)
        .task(id: key) { await follow(key) }
        .sheet(isPresented: $showing) {
            NavigationStack {
                Group {
                    if let checklist {
                        List {
                            Section {
                                ForEach(Array(checklist.steps.enumerated()), id: \.offset) { index, step in
                                    stepRow(index: index + 1, step: step)
                                }
                            } header: {
                                progressLabel(checklist)
                            }
                        }
                        .listStyle(.plain)
                    } else {
                        ProgressView("Loading…")
                    }
                }
                .navigationTitle("Steps")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { showing = false }.accessibilityIdentifier("chat.steps.close")
                    }
                }
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
        }
    }

    private func progressLabel(_ plan: ConversationChecklist) -> some View {
        Group {
            if plan.partial { Text("Partial") }
            else { Text(String(localized: "\(plan.done) of \(plan.total)")) }
        }
        .font(Theme.Text.label.monospacedDigit())
        .foregroundStyle(Theme.muted)
        .lineLimit(1)
        .layoutPriority(1)
    }

    private func stepRow(index: Int, step: ConversationChecklist.Step) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Group {
                switch step.state {
                case .active: BotJobMark(state: .running)
                case .completed: LucideIcon("circle-check", size: 18).foregroundStyle(Theme.success)
                case .pending: LucideIcon("circle", size: 18).foregroundStyle(Theme.muted)
                case .skipped: Image(systemName: "minus.circle").foregroundStyle(Theme.muted)
                }
            }
            .frame(minWidth: 22, minHeight: 22)
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: step.title)
                    .font(Theme.Text.body.weight(step.state == .active ? .semibold : .regular))
                    .foregroundStyle(Theme.heading)
                Group {
                    switch step.state {
                    case .active: Text("In progress")
                    case .completed: Text("Done")
                    case .pending: Text("Pending")
                    case .skipped: Text("Skipped")
                    }
                }
                .font(.caption)
                .foregroundStyle(Theme.muted)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("chat.steps.row.\(index)")
    }

    private func follow(_ key: Request) async {
        guard key.active else { return }
        var settle = !key.running && response?.request.running == true
        let path = "agent/conversations/\(key.session)/" + (key.channel ? "bot-plan" : "work-plan")
        while !Task.isCancelled {
            do {
                let data = try await AgentChatAPI.send("GET", path, query: [URLQueryItem(name: "teamId", value: key.team)],
                                                       token: store.token, body: JSONValue?.none, timeout: 10)
                guard !Task.isCancelled else { return }
                let plan = ConversationChecklist(data, isChannel: key.channel, running: key.running, lastMessageId: key.message)
                if response?.plan != plan || (plan != nil && response?.request != key) {
                    response = plan.map { (key, $0) }
                }
                if plan == nil { showing = false }
                if !key.running && (plan != nil || !settle) { return }
            } catch {
                guard !Task.isCancelled else { return }
                // Drop the previous snapshot immediately if the chat is no longer readable.
                response = nil
                showing = false
                if case AgentChatAPI.Conflict.other(_, _, let status) = error, (400..<500).contains(status) { return }
                if !key.running { return }
            }
            // The stored answer can arrive just after a turn ends.
            do { try await Task.sleep(for: .seconds(settle ? 2 : 3)) } catch { return }
            settle = false
        }
    }
}
