import SwiftUI

struct ModerationActions {
    let message: () -> Void
    var member: (() -> Void)?
}

extension EnvironmentValues {
    @Entry var moderationActions: ModerationActions?
}

enum ModerationPrompt: Hashable, Identifiable {
    case report(ModerationTarget)
    case block(Bool)

    var id: Self { self }

    var title: LocalizedStringKey {
        switch self {
        case .report(.message): "Report message"
        case .report(.member): "Report member"
        case .report(.page): "Report page"
        case .block(true): "Block member"
        case .block(false): "Unblock member"
        }
    }

    var disclosure: LocalizedStringKey {
        switch self {
        case .report(.message): "Support gets your reason, a text excerpt and account and chat references. No attachments or chat history."
        case .report(.member): "Support gets your reason and member, team and account references. No messages."
        case .report(.page): "Support gets your reason, the public link and your account reference."
        case .block(true): "Neither of you can send direct messages or direct chat invites to the other in this team, or get alerts for each other’s @mentions. History, groups and team roles stay the same. You can’t add people or Bots to a blocked direct chat."
        case .block(false): "Removes your block. Direct messages, invites and @mention alerts resume only if the other person hasn’t blocked you."
        }
    }
}

@Observable
final class ModerationState {
    private(set) var features = ModerationFeatures()
    var direct: DirectMemberBlock?
    var prompt: ModerationPrompt?

    @ObservationIgnored private var loading: Task<Void, Never>?

    /// SwiftUI can cancel a pushed chat's tasks while it stays on screen, and does not start them again.
    /// The read outlives that, and only a newer one replaces it.
    func load(_ api: ModerationAPI, teamId: String?, directId: String?) async {
        loading?.cancel()
        let read = Task { await self.read(api, teamId: teamId, directId: directId) }
        loading = read
        await read.value
    }

    private func read(_ api: ModerationAPI, teamId: String?, directId: String?) async {
        features = ModerationFeatures()
        direct = nil
        prompt = nil
        let found = await api.features()
        guard !Task.isCancelled else { return }
        features = found
        if found.blocks, let teamId, let directId {
            let block = try? await api.direct(directId, teamId: teamId)
            if !Task.isCancelled { direct = block }
        }
    }

    func report(_ target: ModerationTarget) {
        guard features.reports else { return }
        if case .page = target, !features.pages { return }
        prompt = .report(target)
    }

    func messages(_ conversationId: String, _ messageId: String, member: String? = nil) -> ModerationActions? {
        guard features.reports else { return nil }
        return ModerationActions(message: { self.report(.message(conversationId: conversationId, messageId: messageId)) },
                                 member: member.map { id in { self.report(.member(id)) } })
    }
}

private struct ModerationLocation: Equatable {
    let token: String
    let teamId: String?
    let directId: String?
}

extension View {
    func moderation(_ state: ModerationState, api: ModerationAPI, teamId: String? = nil, directId: String? = nil) -> some View {
        @Bindable var state = state
        return task(id: ModerationLocation(token: api.token, teamId: teamId, directId: directId)) {
            await state.load(api, teamId: teamId, directId: directId)
        }.sheet(item: $state.prompt) { prompt in
            ModerationSheet(prompt: prompt, state: state, api: api, teamId: teamId, directId: directId)
        }
    }

    func reportActions(_ actions: ModerationActions?) -> some View {
        environment(\.moderationActions, actions)
            .accessibilityActions {
                if let actions {
                    Button("Report message", action: actions.message)
                    if let member = actions.member { Button("Report member", action: member) }
                }
            }
    }
}

private struct ModerationSheet: View {
    let prompt: ModerationPrompt
    let state: ModerationState
    let api: ModerationAPI
    let teamId: String?
    let directId: String?
    @Environment(\.dismiss) private var dismiss
    @State private var reason = ""
    @State private var link = ""
    @State private var busy = false
    @State private var received = false
    @State private var failure: LocalizedStringKey?

    private var fixedLink: String? {
        guard case .report(.page(let url)) = prompt, !url.isEmpty else { return nil }
        return url
    }

    private var canSubmit: Bool {
        guard !busy else { return false }
        if case .block = prompt { return true }
        let validReason = !reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && reason.utf16.count <= 240
        if case .report(.page) = prompt { return validReason && ModerationTarget.publicPageLink(fixedLink ?? link) }
        return validReason
    }

    private var action: LocalizedStringKey {
        if case .report = prompt { return "Send report" }
        return prompt.title
    }

    var body: some View {
        NavigationStack {
            Form {
                if received {
                    Text("Report received").accessibilityIdentifier("moderation.received")
                } else {
                    Text(prompt.disclosure)
                        .foregroundStyle(Theme.muted)
                    if case .report(.page) = prompt {
                        if let fixedLink {
                            Text(verbatim: fixedLink).textSelection(.enabled)
                        } else {
                            TextField("Public page link", text: $link)
                                .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                                .accessibilityIdentifier("moderation.pageLink")
                        }
                    }
                    if case .report = prompt {
                        TextField("Reason", text: $reason, axis: .vertical)
                            .lineLimit(2...4)
                            .accessibilityIdentifier("moderation.reason")
                    }
                    if let failure { Text(failure).foregroundStyle(Theme.warning) }
                    Button(action, role: prompt == .block(true) ? .destructive : nil) {
                        busy = true
                        Task { await submit() }
                    }
                    .disabled(!canSubmit)
                    .accessibilityIdentifier("moderation.submit")
                }
            }
            .navigationTitle(prompt.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(received ? "Close" : "Cancel") { dismiss() }.disabled(busy)
                }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(busy)
    }

    private func submit() async {
        defer { busy = false }
        failure = nil
        do {
            switch prompt {
            case .report(let target):
                let resolved: ModerationTarget
                if case .page = target { resolved = .page((fixedLink ?? link).trimmingCharacters(in: .whitespacesAndNewlines)) }
                else { resolved = target }
                try await api.report(resolved, reason: reason.trimmingCharacters(in: .whitespacesAndNewlines), teamId: teamId)
                received = true
            case .block(let blocked):
                guard let teamId, let directId else { return }
                state.direct = try await api.direct(directId, teamId: teamId, blocked: blocked)
                dismiss()
            }
        } catch let refusal as BotStorageAPI.Failed {
            failure = switch refusal.status {
            case 404: "This item is no longer available."
            case 429: "Too many reports. Try again later."
            default: "Could not complete this action. Try again."
            }
        } catch {
            failure = "Could not complete this action. Try again."
        }
    }
}
