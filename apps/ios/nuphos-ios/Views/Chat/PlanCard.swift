// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// A plan the agent proposed: title, status, overview, steps, cost/risk,
/// and approve / reject / request-changes while it is still `proposed`.
/// Polls while the plan is active, like the desktop.
struct PlanCard: View {
    let planId: String
    let session: ChatSession

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var plan: Plan?
    @State private var error: String?
    @State private var busy = false
    @State private var showRevise = false
    @State private var reviseReason = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let plan {
                header(plan)
                if !plan.overview.isEmpty {
                    Text(plan.overview).font(Theme.Text.secondary).lineSpacing(Theme.Text.leading).foregroundStyle(Theme.body).textSelection(.enabled)
                }
                if !plan.steps.isEmpty { steps(plan) }
                facts(plan)
                if let e = plan.executionError { HintRow(text: e, isError: true) }
                actions(plan)
            } else if let error {
                HintRow(text: error, isError: true)
            } else {
                HStack(spacing: 8) { ProgressView().controlSize(.small); Text("Loading plan…").font(Theme.Text.label).foregroundStyle(Theme.muted) }
            }
        }
        .padding(14)
        .raisedCard()
        .task(id: scenePhase == .active ? planId : nil) {
            if scenePhase == .active { await poll() }
        }
        .alert("Request changes", isPresented: $showRevise) {
            TextField("What should change?", text: $reviseReason)
            Button("Send") { session.requestPlanChanges(reviseReason); reviseReason = "" }
                .disabled(reviseReason.trimmingCharacters(in: .whitespaces).isEmpty)
            Button("Cancel", role: .cancel) {}
        }
    }

    private func header(_ plan: Plan) -> some View {
        HStack(alignment: .top, spacing: 8) {
            LucideIcon("clipboard-list").font(Theme.Text.secondary.weight(.semibold)).foregroundStyle(Theme.body)
            VStack(alignment: .leading, spacing: 2) {
                Text(plan.number.map { String(localized: "Plan #\($0)") } ?? String(localized: "Plan #\(plan.id)")).font(Theme.Text.micro.weight(.semibold)).foregroundStyle(Theme.muted)
                Text(plan.title).font(Theme.Text.body.weight(.semibold)).foregroundStyle(Theme.heading)
            }
            Spacer(minLength: 8)
            StatusBadge(status: plan.status)
        }
    }

    private func steps(_ plan: Plan) -> some View {
        // Like the full plan, only the last running step can still be active.
        let statuses = plan.steps.map(\.rollupStatus)
        let active = plan.isActive ? statuses.lastIndex(of: "running") : nil
        let progress = plan.progress
        return VStack(alignment: .leading, spacing: 4) {
            if plan.totalCommands > 0 {
                HStack(spacing: 12) {
                    ProgressView(value: progress.fraction)
                        .tint(progress.failed > 0 ? Theme.danger : progress.done == progress.total ? Theme.success : Theme.link)
                        .accessibilityHidden(true)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: progress.done)
                    Text(String(localized: "\(progress.done) of \(progress.total)"))
                        .font(Theme.Text.label.monospacedDigit()).foregroundStyle(Theme.muted).fixedSize()
                }
            }
            ForEach(Array(plan.steps.enumerated()), id: \.offset) { index, step in
                let status = statuses[index] == "running" && index != active ? "partial" : statuses[index]
                DisclosureGroup {
                    VStack(alignment: .leading, spacing: 8) {
                        if let d = step.description, !d.isEmpty {
                            Text(d).font(Theme.Text.label).foregroundStyle(Theme.body)
                        }
                        ForEach(Array(step.jobs.enumerated()), id: \.offset) { _, job in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(job.title).font(Theme.Text.label.weight(.medium)).foregroundStyle(Theme.heading)
                                ForEach(Array(job.commands.enumerated()), id: \.offset) { _, cmd in
                                    HStack(alignment: .top, spacing: 6) {
                                        commandStatus(cmd.status == "running" && index != active ? "partial" : cmd.status)
                                        Text(cmd.command).font(Theme.Text.mono(.caption)).foregroundStyle(Theme.body).textSelection(.enabled)
                                    }
                                }
                            }
                        }
                    }
                    .padding(.top, 4)
                } label: {
                    HStack(spacing: 8) {
                        if let status, status != "pending" {
                            commandStatus(status).frame(width: 20)
                        } else {
                            Text("\(index + 1)").font(.caption.monospacedDigit()).foregroundStyle(Theme.muted)
                                .frame(minWidth: 20)
                        }
                        Text(step.title).font(Theme.Text.secondary.weight(index == active ? .semibold : .medium))
                            .foregroundStyle(Theme.heading).multilineTextAlignment(.leading)
                    }
                }
                .disclosureGroupStyle(PlanStepDisclosureStyle())
            }
        }
    }

    @ViewBuilder
    private func commandStatus(_ status: String?) -> some View {
        switch status {
        case "running": BotJobMark(state: .running)
        case "done": LucideIcon("circle-check", size: 16).foregroundStyle(Theme.success).accessibilityLabel("Done")
        case "failed": LucideIcon("circle-x", size: 16).foregroundStyle(Theme.danger).accessibilityLabel("Failed")
        case "partial": Image(systemName: "circle.lefthalf.filled").foregroundStyle(Theme.warning).accessibilityLabel("Partial")
        default: LucideIcon("circle", size: 16).foregroundStyle(Theme.muted).accessibilityLabel("Pending")
        }
    }

    private func facts(_ plan: Plan) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if let c = plan.costSummary, !c.isEmpty { fact(String(localized: "Cost"), c) }
            if let r = plan.riskWorstCase, !r.isEmpty { fact(String(localized: "Worst case"), r) }
            if !plan.riskMitigations.isEmpty { fact(String(localized: "Mitigations"), plan.riskMitigations.joined(separator: " · ")) }
            if let p = plan.approvalProgress, !p.satisfied, plan.status == "proposed" {
                let remaining = max(0, p.minimumOtherApprovals - p.otherApprovals)
                if remaining > 0 { fact(String(localized: "Approvals"), String(localized: "waiting for \(remaining) more")) }
            }
        }
    }

    private func fact(_ label: String, _ value: String) -> some View {
        HStack(alignment: .top, spacing: 6) {
            Text(label + ":").font(Theme.Text.caption.weight(.semibold)).foregroundStyle(Theme.muted)
            Text(value).font(Theme.Text.caption).foregroundStyle(Theme.body)
        }
    }

    @ViewBuilder
    private func actions(_ plan: Plan) -> some View {
        if plan.status == "proposed", !session.readOnly {
            HStack(spacing: 8) {
                Button { Task { await run { try await session.approvePlan(plan.id) } } } label: {
                    Text("Approve")
                }
                .prominentButton()
                Button("Request changes") { showRevise = true }
                    .buttonStyle(.bordered)
                Button("Reject", role: .destructive) { Task { await run { try await session.rejectPlan(plan.id) } } }
                    .buttonStyle(.bordered)
            }
            .controlSize(.small)
            .font(Theme.Text.label.weight(.medium))
            .disabled(busy || session.isStreaming)
        }
    }

    private func run(_ op: () async throws -> Plan) async {
        busy = true
        defer { busy = false }
        do { plan = try await op() } catch { self.error = error.localizedDescription }
    }

    private func poll() async {
        while !Task.isCancelled {
            do {
                let p = try await session.plan(planId)
                guard !Task.isCancelled else { return }
                if plan != p { plan = p }
                error = nil
                guard p.isActive else { return }
            } catch {
                guard !Task.isCancelled else { return }
                plan = nil
                self.error = error.localizedDescription
            }
            try? await Task.sleep(for: .milliseconds(1500))
        }
    }
}

struct PlanStepDisclosureStyle: DisclosureGroupStyle {
    @Environment(\.transcriptReadingInteraction) private var readingInteraction

    func makeBody(configuration: Configuration) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                disclose(readingInteraction) { configuration.isExpanded.toggle() }
            } label: {
                HStack {
                    configuration.label
                    Spacer(minLength: 8)
                    LucideIcon(systemName: configuration.isExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Theme.muted)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(configuration.isExpanded ? "Expanded" : "Collapsed")
            if configuration.isExpanded {
                configuration.content
            }
        }
    }
}

private struct TranscriptReadingInteractionKey: EnvironmentKey {
    static let defaultValue: () -> Void = {}
}

extension EnvironmentValues {
    var transcriptReadingInteraction: () -> Void {
        get { self[TranscriptReadingInteractionKey.self] }
        set { self[TranscriptReadingInteractionKey.self] = newValue }
    }
}

/// A disclosure in the transcript is a reading interaction, not a request to
/// follow the bottom. Apply its new size atomically: SwiftUI's height
/// animation and a self-sizing collection cell otherwise animate the same
/// geometry twice, and the row's title jumps away and slides back.
@MainActor
func disclose(_ readingInteraction: () -> Void, _ change: () -> Void) {
    readingInteraction()
    var transaction = Transaction(animation: nil)
    transaction.disablesAnimations = true
    withTransaction(transaction, change)
}

/// The desktop `PlanStatusBadge`: one label + tone per lifecycle status,
/// shared by the chat card, the library row and the detail page.
struct StatusBadge: View {
    let status: String

    private var label: String {
        switch status {
        case "proposed": String(localized: "Proposed")
        case "approved": String(localized: "Approved")
        case "running": String(localized: "Running")
        case "completed", "done": String(localized: "Completed")
        case "partial": String(localized: "Partial")
        case "failed": String(localized: "Failed")
        case "cancelled": String(localized: "Unplanned")
        default: status.capitalized
        }
    }

    private var tint: Color {
        switch status {
        case "proposed", "approved", "executing": Theme.brandText
        case "completed": .green
        case "failed": .red
        case "rejected", "cancelled": Theme.muted
        default: .orange
        }
    }

    var body: some View {
        Text(label)
            .font(Theme.Text.micro.weight(.semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(tint.opacity(0.12), in: Capsule())
    }
}
