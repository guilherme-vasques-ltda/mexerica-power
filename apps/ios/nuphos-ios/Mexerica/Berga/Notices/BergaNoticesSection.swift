import SwiftUI

/// The Tower's private notices: answer, dismiss, what waits for the summary and what Berga learned.
struct BergaNoticesSection<Header: View>: View {
    let model: BergaNoticesModel
    var followUps: BergaFollowUps? = nil
    let openSession: (String) -> Void
    @ViewBuilder let header: (LocalizedStringKey, Int) -> Header
    @State private var keptShown = false

    var body: some View {
        Group { content }
            .sheet(item: Binding(get: { model.agendaDraft }, set: { if $0 == nil { model.closeAgenda() } })) { draft in
                BergaMeetingAgendaEditor(model: model, initial: draft)
            }
    }

    @ViewBuilder
    private var content: some View {
        if model.loadFailed {
            message(Text("Could not load your notices."), action: "Try again") { await model.refresh() }
        }
        if let notices = model.notices {
            if !notices.items.isEmpty { header("For you", notices.items.count) }
            if let rule = model.created {
                message(Text("Berga learned from your answers") + Text(verbatim: "\n\(subject(rule)): \(effect(rule.answer))"),
                        action: "Undo") { await model.undo(rule) }
                    .disabled(model.saving)
            }
            if let failure = model.failure {
                Text(failure == .rulesFull ? "You reached the limit of rules. Undo one in What Berga learned." : "Could not save")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .padding(.horizontal, 4)
            }
            ForEach(notices.items) { row($0, answers: $0.answers) }
            followUps
            if !notices.later.isEmpty { kept(notices.later) }
            // The summary on screen already offers it.
            if let pace = notices.pace, !notices.items.contains(where: \.offersDaily) { dailySwitch(pace) }
            if let rules = notices.learned { learned(rules) }
        }
    }

    private func row(_ notice: BergaNotice, answers: [NoticeAnswer]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 10) {
                if notice.urgent {
                    Circle().fill(Theme.attention).frame(width: 8, height: 8).padding(.top, 18).accessibilityLabel("Urgent")
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: notice.title).font(.subheadline.weight(.medium)).foregroundStyle(Theme.heading)
                    if !notice.detail.isEmpty {
                        Text(verbatim: notice.detail).font(.footnote).foregroundStyle(Theme.body)
                    }
                    if let at = notice.at {
                        Text(verbatim: Snooze.returnTime(at)).font(.caption).foregroundStyle(Theme.muted)
                    }
                }
                .padding(.top, 12)
                Spacer(minLength: 4)
                Button { Task { await model.dismiss(notice) } } label: {
                    MexericaIcon("x", size: 15).foregroundStyle(Theme.muted).frame(width: 44, height: 44)
                }
                .accessibilityLabel("Dismiss")
                .disabled(model.saving)
            }
            // Side by side while they fit; one under the other in larger text sizes.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 18) { actions(notice, answers) }
                VStack(alignment: .leading, spacing: 0) { actions(notice, answers) }
            }
        }
        .buttonStyle(.plain)
        .padding(.leading, 14)
        .padding(.bottom, notice.sessionId == nil && notice.meetingAgenda == nil && answers.isEmpty && !notice.offersDaily ? 12 : 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard(cornerRadius: 14)
    }

    @ViewBuilder
    private func actions(_ notice: BergaNotice, _ answers: [NoticeAnswer]) -> some View {
        if let offer = notice.meetingAgenda {
            Button { Task { await model.openAgenda(offer) } } label: {
                Text(verbatim: offer.label).foregroundStyle(Theme.link).modifier(ActionLabel())
            }
            .disabled(model.saving)
            .accessibilityIdentifier("berga.meetingAgenda")
        }
        if let sessionId = notice.sessionId {
            Button {
                Task { await model.opened(notice) }
                openSession(sessionId)
            } label: { Text("Open").foregroundStyle(Theme.link).modifier(ActionLabel()) }
        }
        if notice.offersDaily {
            Button { Task { await model.keepDaily(true) } } label: {
                Text("Keep daily").foregroundStyle(Theme.link).modifier(ActionLabel())
            }
            .disabled(model.saving)
            .accessibilityIdentifier("berga.keepDaily")
        }
        ForEach(answers, id: \.self) { answer in
            Button { Task { await model.answer(notice, answer) } } label: {
                Text(verbatim: label(answer)).foregroundStyle(Theme.body).modifier(ActionLabel())
            }
            .disabled(model.saving)
            .accessibilityHint(Text("Twice in a row: \(effect(answer))"))
            .accessibilityIdentifier("berga.answer.\(answer.rawValue)")
        }
    }

    private func dailySwitch(_ pace: SummaryPace) -> some View {
        let help: LocalizedStringKey = pace.everyDays > 1
            ? "Daily summary every \(pace.everyDays) days while the last ones go unread."
            : "The summary comes every day, even unread."
        return Toggle(isOn: Binding(get: { pace.daily }, set: { on in Task { await model.keepDaily(on) } })) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Keep daily").font(.subheadline).foregroundStyle(Theme.heading)
                Text(help).font(.footnote).foregroundStyle(Theme.muted)
            }
        }
        .disabled(model.saving)
        .accessibilityIdentifier("berga.dailySwitch")
        .padding(14)
        .raisedCard(cornerRadius: 14)
    }

    @ViewBuilder
    private func kept(_ later: [BergaNotice]) -> some View {
        DisclosureGroup(isExpanded: $keptShown) {
            VStack(spacing: 12) {
                // Already kept for later: what is left to say is the opposite.
                ForEach(later) { row($0, answers: $0.answers.filter { $0 != .later }) }
            }
            .padding(.top, 8)
        } label: {
            HStack(spacing: 6) {
                Text("Kept for the daily summary")
                Text(later.count, format: .number).monospacedDigit().foregroundStyle(Theme.muted)
            }
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Theme.heading)
            .frame(minHeight: 44)
        }
        .padding(.horizontal, 4)
    }

    @ViewBuilder
    private func learned(_ rules: [LearnedRule]) -> some View {
        header("What Berga learned", rules.count)
        VStack(alignment: .leading, spacing: 10) {
            Text("Two equal answers in a row become a rule. You can undo it here.").font(.footnote).foregroundStyle(Theme.muted)
            if rules.isEmpty { Text("Nothing learned yet.").font(.footnote).foregroundStyle(Theme.muted) }
            ForEach(rules) { rule in
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: subject(rule)).font(.subheadline).foregroundStyle(Theme.heading)
                        Text(verbatim: effect(rule.answer)
                            + (rule.silenced > 0 ? " · " + String(localized: "Held back now: \(rule.silenced)") : ""))
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                    Spacer(minLength: 4)
                    Button { Task { await model.undo(rule) } } label: {
                        Text("Undo").foregroundStyle(Theme.link).modifier(ActionLabel())
                    }
                    .buttonStyle(.plain)
                    .disabled(model.saving)
                    .accessibilityLabel(Text(verbatim: "\(String(localized: "Undo")): \(subject(rule))"))
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .raisedCard(cornerRadius: 14)
    }

    private func message(_ text: Text, action: LocalizedStringKey, _ run: @escaping () async -> Void) -> some View {
        HStack(spacing: 10) {
            text.font(.footnote).foregroundStyle(Theme.body)
            Spacer(minLength: 4)
            Button { Task { await run() } } label: { Text(action).foregroundStyle(Theme.link).modifier(ActionLabel()) }
                .buttonStyle(.plain)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
        .raisedCard(cornerRadius: 14)
    }

    private func label(_ answer: NoticeAnswer) -> String {
        switch answer {
        case .earlier: String(localized: "Sooner")
        case .later: String(localized: "Later")
        case .never: String(localized: "Not needed")
        }
    }

    private func effect(_ answer: NoticeAnswer) -> String {
        switch answer {
        case .earlier: String(localized: "Shows when it happens")
        case .later: String(localized: "Goes to the daily summary")
        case .never: String(localized: "Does not show")
        }
    }

    private func subject(_ rule: LearnedRule) -> String {
        let kind = switch rule.kind {
        case .mail: String(localized: "Email")
        case .meeting: String(localized: "Meetings")
        case .pullUnblocked: String(localized: "Pull request unblocked")
        }
        guard rule.kind != .pullUnblocked, let name = rule.name else { return kind }
        return "\(kind) · \(name)"
    }
}

private struct ActionLabel: ViewModifier {
    func body(content: Content) -> some View {
        content.font(.footnote.weight(.semibold)).frame(minHeight: 44).contentShape(Rectangle())
    }
}
