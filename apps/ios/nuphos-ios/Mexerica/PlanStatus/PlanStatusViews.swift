import SwiftUI

/// The body of a plan-progress card (MEP-775): which plan, for how long, and the answer.
struct PlanStatusActions: View {
    let request: PlanStatus.Request
    let enabled: Bool
    let decide: (PlanStatus.Answer) -> Void
    @State private var picked = PlanStatus.Answer.once
    @State private var expired = false

    private var durable: Bool { !expired && Date.now < request.waitUntil }
    private var answer: PlanStatus.Answer { durable ? picked : .once }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("View progress for plan \(request.planRef)").font(.subheadline).foregroundStyle(Theme.heading)
            if let detail {
                Text(detail).font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            VStack(spacing: 0) {
                duration("Only this time", .once)
                if durable { duration("7 days", .sevenDays) }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Authorization duration")
            if answer == .sevenDays {
                Text("Expected expiry: \(Self.text(request.sevenDaysUntil))").font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
            HStack(spacing: 10) {
                Button(role: .destructive) { decide(.deny) } label: {
                    Text("Deny")
                        .font(.callout.weight(.medium))
                        .padding(.horizontal, 16)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(Theme.heading)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("plan-status-deny")
                Button { decide(answer) } label: { Text("Confirm").frame(maxWidth: .infinity) }
                    .prominentButton()
                    .accessibilityIdentifier("plan-status-confirm")
            }
        }
        .disabled(!enabled)
        .task(id: request) {
            expired = false
            let left = request.waitUntil.timeIntervalSinceNow
            if left > 0 { try? await Task.sleep(for: .seconds(left)) }
            if !Task.isCancelled { expired = true }
        }
    }

    private var detail: String? {
        let parts = [request.botName, durable ? String(localized: "This request expires at \(Self.text(request.waitUntil))") : nil].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    private func duration(_ title: LocalizedStringKey, _ value: PlanStatus.Answer) -> some View {
        Button { picked = value } label: {
            HStack(spacing: 10) {
                Image(systemName: answer == value ? "largecircle.fill.circle" : "circle").foregroundStyle(answer == value ? Theme.heading : Theme.muted)
                Text(title).font(.subheadline).foregroundStyle(Theme.heading)
                Spacer(minLength: 0)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(answer == value ? .isSelected : [])
        .accessibilityIdentifier(value == .once ? "plan-status-once" : "plan-status-seven-days")
    }

    static func text(_ date: Date) -> String { date.formatted(date: .abbreviated, time: .shortened) }
}

/// What the bot may read for a while, in its details, for its owner only. Hidden while nothing is allowed.
struct PlanStatusCard: View {
    let bot: ChatSession
    @Environment(AuthSession.self) private var session
    @State private var model: PlanStatusModel?
    @State private var revoking: PlanStatus.Rule?

    var body: some View {
        Group {
            if let model, !model.rules.isEmpty {
                SummaryCard("Plan progress authorizations") {
                    ForEach(model.rules) { rule in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Plan \(rule.planRef)").font(.subheadline)
                                Text("Valid until \(PlanStatusActions.text(rule.expiresAt))").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                            }
                            Spacer()
                            Button("Revoke") { revoking = rule }
                                .frame(minHeight: 44)
                                .accessibilityIdentifier("plan-status-revoke-\(rule.id)")
                        }
                    }
                    if model.failed {
                        Text("Could not revoke authorization").font(Theme.Text.caption).foregroundStyle(Theme.attention)
                    }
                }
                .padding(.top, 16)
                .disabled(model.busy)
                .alert("Revoke authorization?", isPresented: Binding(get: { revoking != nil }, set: { if !$0 { revoking = nil } }), presenting: revoking) { rule in
                    Button("Revoke", role: .destructive) { Task { await model.revoke(rule) } }
                    Button("Cancel", role: .cancel) {}
                } message: { _ in
                    Text("The bot will need your authorization to read this plan again.")
                }
            } else {
                // An empty view runs no task, so this stands in until the server answers.
                Color.clear.frame(height: 0)
            }
        }
        .task(id: "\(LaunchCache.accountKey(session.token ?? ""))|\(bot.teamId)|\(bot.sessionId)|\(bot.ownsChat)") {
            guard bot.ownsChat, let token = session.token else { model = nil; return }
            let fresh = PlanStatusModel(server: PlanStatusAPI(token: token, teamId: bot.teamId, botId: bot.sessionId))
            await fresh.load()
            guard !Task.isCancelled else { return }
            model = fresh
        }
    }
}
