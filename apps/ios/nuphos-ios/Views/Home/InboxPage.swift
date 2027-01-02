// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// The desktop's Inbox ("Needs your input"): every open question across the
/// viewer's Bots and Tasks, grouped by the one that asked, one line each.
/// Picking one opens it in `InboxQuestionView`: beside the list when wide,
/// pushed over it on iPhone. Snoozed questions wait in a section of their own below.
struct InboxPage: View {
    @Environment(AgentStore.self) private var store
    let inbox: OpenQuestions?
    /// The question opens beside the list. The window's size class, not this column's: a split
    /// view's sidebar reports compact.
    let wide: Bool
    let userId: String
    let openVault: () -> Void
    @Environment(MexericaHome.self) private var home
    @State private var showWorkspaceSetup = false
    /// A new specialist asks first, as on Desktop.
    @State private var confirming: BergaProposal?
    /// Just after an answer in the list, whose place the next question or proposal takes: a second tap answers nothing.
    @State private var settling = false
    @State private var query = ""

    /// Wide, the field is not shown, so nothing typed before may keep filtering.
    private var search: String { wide ? "" : HomeSearch.normalized(query) }
    private func matches(_ question: BotQuestion) -> Bool {
        search.isEmpty || HomeSearch.matches(search, [question.title, question.bot?.displayTitle, question.request.question])
    }
    private var proposalsShown: [BergaProposal] {
        home.berga.waiting.proposals.filter { search.isEmpty || HomeSearch.matches(search, [$0.name]) }
    }
    private var devicesShown: [VaultAPI.Device] {
        home.vaultPending.filter { search.isEmpty || HomeSearch.matches(search, [$0.name]) }
    }

    /// Between a group and the screen's edge.
    fileprivate static let margin: CGFloat = 16

    var body: some View {
        content
            .padding(.top, 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.canvas)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if !wide, let inbox, inbox.loaded, !inbox.list.isEmpty || home.inboxExtras > 0 {
                    BotListSearch(query: $query, scope: .inbox, id: "inbox.search")
                        .padding(.horizontal, 16).padding(.vertical, 6)
                        .background(Theme.canvas)
                }
            }
            .onChange(of: store.selectedTeam?.id) { query = "" }
            .sheet(isPresented: $showWorkspaceSetup) { WorkspaceSetupSheet() }
            .task(id: store.selectedTeam?.id) {
                await home.refreshVault(token: store.token, userId: userId)
            }
            .alert(confirming.map { String(localized: "Create \($0.name)?") } ?? "", isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }), presenting: confirming) { proposal in
                Button("Cancel", role: .cancel) {}
                Button("Create Bot") { Task { await home.berga.answer(proposal, accept: true) } }
            } message: { _ in
                Text("The Bot is created with no connections. You choose what it may reach later, in its settings.")
            }
    }

    /// One tap answers it here: a single choice of a few options, with nothing more to read first.
    private func quickOptions(_ question: BotQuestion) -> [String] {
        guard !wide, question.id == inbox?.groups.first?.first?.id, question.form == nil, question.ownBody == nil,
              question.request.planId == nil, question.request.desktop == nil, question.request.files?.isEmpty != false,
              let options = question.options, (1...3).contains(options.count) else { return [] }
        return options
    }

    @ViewBuilder
    private var content: some View {
        if store.phase == .loaded, store.selectedTeam == nil {
            SetupEmptyState(title: "No team yet", message: "Your Inbox will show requests from your team once you join one.", actionTitle: "Set up a team") { showWorkspaceSetup = true }
        } else if let inbox, inbox.loaded {
            if inbox.list.isEmpty, home.inboxExtras == 0 {
                PageEmptyState(image: "lucide-inbox", title: "You're all caught up",
                               message: "When a Bot or task needs you to decide something, it shows up here. Answer it and it leaves the Inbox.",
                               identifier: "inbox.empty")
            } else {
                // On iPhone the list's selection pushes the question. Wide, a tap opens it beside the
                // list, and its fill marks it: the system's selection would ring it on iPad.
                List(selection: wide ? nil : Bindable(inbox).selected) {
                    let groups = inbox.groups.map { $0.filter(matches) }.filter { !$0.isEmpty }
                    if search.isEmpty {
                        Section {} header: { summary(inbox.waiting.count + home.inboxExtras) }
                    } else if groups.isEmpty, proposalsShown.isEmpty, devicesShown.isEmpty, !inbox.snoozed.contains(where: matches) {
                        Text("No matches").foregroundStyle(Theme.muted)
                            .listRowInsets(EdgeInsets(top: 8, leading: Self.margin + 4, bottom: 8, trailing: Self.margin))
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                    }
                    ForEach(groups, id: \.[0].sourceId) { group in
                        Section {
                            ForEach(group) { question in
                                let quick = quickOptions(question)
                                questionRow(question)
                                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 14, bottom: 0, trailing: Self.margin + 14))
                                .listRowBackground(InboxRowBackground(
                                    first: question.id == group.first?.id, last: question.id == group.last?.id && quick.isEmpty, ruled: quick.isEmpty,
                                    // Wide, the open question stays marked.
                                    selected: wide && inbox.selected == question.id))
                                .listRowSeparator(.hidden)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(Rectangle())
                                // Wide only: on iPhone even an idle tap gesture keeps the list's selection from pushing.
                                .simultaneousGesture(TapGesture().onEnded { inbox.selected = question.id },
                                                     including: wide ? .all : .subviews)
                                .accessibilityIdentifier("inbox.row")
                                // Wide, VoiceOver says the tap opens it; on iPhone the list's selection does.
                                .accessibilityAddTraits(wide ? .isButton : [])
                                if !quick.isEmpty {
                                    options(quick, for: question, inbox)
                                        .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 14, bottom: 0, trailing: Self.margin + 14))
                                        .listRowBackground(InboxRowBackground(first: false, last: question.id == group.last?.id, selected: false))
                                        .listRowSeparator(.hidden)
                                        .selectionDisabled()
                                }
                            }
                        } header: {
                            InboxSource(question: group[0])
                                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 4, bottom: 6, trailing: Self.margin))
                        }
                    }
                    if !proposalsShown.isEmpty { proposals }
                    if !devicesShown.isEmpty { security }
                    if inbox.snoozed.contains(where: matches) { snoozed(inbox) }
                }
                // Grouped, not inset: the groups' corners and margins are drawn by InboxRowBackground.
                .listStyle(.grouped)
                .listSectionSpacing(wide ? 16 : 18)
                .environment(\.defaultMinListRowHeight, wide ? 44 : 46)
                .scrollContentBackground(.hidden)
                // Wide, a question is always open beside the list.
                .onChange(of: wide ? inbox.selected == nil : false, initial: true) { _, empty in
                    if empty { inbox.selected = inbox.groups.first?.first?.id }
                }
            }
        } else {
            ProgressView().tint(Theme.muted)
        }
    }
}

extension InboxPage {
    private func summary(_ waiting: Int) -> some View {
        Group {
            if waiting == 0 { Text("Nothing needs you now") } else { Text("Needs you: \(waiting)") }
        }
        .font(.subheadline)
        .foregroundStyle(Theme.muted)
        .textCase(nil)
        .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 4, bottom: 0, trailing: Self.margin))
        .accessibilityIdentifier("inbox.summary")
    }

    private func questionRow(_ question: BotQuestion) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(question.request.question)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(3)
                // A Bot's group names the Task that asked under the question, as on Desktop.
                if question.bot != nil || question.asked != nil {
                    Text([question.bot == nil ? nil : question.title, question.asked].compactMap(\.self).joined(separator: " · "))
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            LucideIcon("circle-help", size: 19).foregroundStyle(Theme.attention).accessibilityHidden(true)
        }
        .padding(.vertical, 10)
    }

    /// The answers of the first question, in the list; "Other…", Snooze and Dismiss are on its page.
    private func options(_ options: [String], for question: BotQuestion, _ inbox: OpenQuestions) -> some View {
        VStack(spacing: 8) {
            ForEach(options, id: \.self) { option in
                Button { answer(question, option, inbox) } label: {
                    Text(option)
                        .font(.body.weight(.medium))
                        .foregroundStyle(Theme.heading)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .padding(.horizontal, 12)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("inbox.quick")
            }
            if let failure = inbox.failures[question.id] {
                Text("Couldn't send the answer · \(failure)").font(Theme.Text.caption).foregroundStyle(Theme.danger)
            }
        }
        .padding(.bottom, 14)
    }

    private func answer(_ question: BotQuestion, _ option: String, _ inbox: OpenQuestions) {
        once { Task { await inbox.answer(question, with: DecisionAnswer(choices: [option]), inInbox: true) } }
    }

    private func once(_ run: () -> Void) {
        guard !settling else { return }
        settling = true
        Task {
            try? await Task.sleep(for: .milliseconds(700))
            settling = false
        }
        run()
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Theme.body)
            .textCase(nil)
            .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 4, bottom: 6, trailing: Self.margin))
    }

    /// What Berga proposes: a handoff or a new Bot, answered here.
    fileprivate var proposals: some View {
        let list = proposalsShown
        return Section {
            ForEach(list) { proposal in
                VStack(alignment: .leading, spacing: 4) {
                    Text(proposal.handoff ? LocalizedStringKey("Handoff between Bots") : LocalizedStringKey("New specialist"))
                        .font(.footnote).foregroundStyle(Theme.muted)
                    Text(proposal.handoff ? String(localized: "Pass to \(proposal.name)") : proposal.name)
                        .font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                    if !proposal.role.isEmpty { Text(proposal.role).font(.subheadline).foregroundStyle(Theme.body) }
                    HStack(spacing: 8) {
                        action("Not now", id: "inbox.decline.\(proposal.id)") { Task { await home.berga.answer(proposal, accept: false) } }
                        action(proposal.handoff ? "Approve handoff" : "Create Bot", id: "inbox.approve.\(proposal.id)") {
                            if proposal.handoff { Task { await home.berga.answer(proposal, accept: true) } } else { confirming = proposal }
                        }
                    }
                    .disabled(home.berga.answering != nil)
                    .padding(.top, 8)
                }
                .padding(.vertical, 12)
                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 14, bottom: 0, trailing: Self.margin + 14))
                .listRowBackground(InboxRowBackground(first: proposal.id == list.first?.id, last: proposal.id == list.last?.id, selected: false))
                .listRowSeparator(.hidden)
                .selectionDisabled()
            }
        } header: {
            title("From Berga")
        }
    }

    private func action(_ text: LocalizedStringKey, id: String, _ run: @escaping () -> Void) -> some View {
        Button { once(run) } label: {
            Text(text)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.heading)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 8)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 12))
                .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityIdentifier(id)
    }

    /// A device asking into the Vault is compared and approved in the Vault itself.
    fileprivate var security: some View {
        Section {
            ForEach(devicesShown) { device in
                Button(action: openVault) {
                    HStack(spacing: 12) {
                        MexericaIcon("vault", size: 20).foregroundStyle(Theme.heading)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("A device wants to open your Vault").font(.body.weight(.medium)).foregroundStyle(Theme.heading)
                            Text(device.name).font(.footnote).foregroundStyle(Theme.muted).lineLimit(1)
                        }
                        Spacer(minLength: 0)
                        LucideIcon("chevron-right", size: 13).foregroundStyle(Theme.faint)
                    }
                    .padding(.vertical, 12)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 14, bottom: 0, trailing: Self.margin + 14))
                .listRowBackground(InboxRowBackground(first: device.id == devicesShown.first?.id, last: device.id == devicesShown.last?.id, selected: false))
                .listRowSeparator(.hidden)
                .selectionDisabled()
                .accessibilityIdentifier("inbox.vault")
            }
        } header: {
            title("Security")
        }
    }

    /// The snoozed questions, each with when it comes back and Unsnooze to bring it back now.
    /// They open nothing: a snoozed question is answered from its chat, or once it is back.
    fileprivate func snoozed(_ inbox: OpenQuestions) -> some View {
        Section {
            ForEach(inbox.snoozed.filter(matches)) { question in
                HStack(spacing: 8) {
                    Text(question.request.question)
                        .font(.system(size: 15))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let until = question.snoozedDate {
                        Text(Snooze.returnTime(until)).font(.system(size: 13)).foregroundStyle(Theme.faint)
                    }
                    Button("Unsnooze") { Task { await inbox.snooze(question, until: nil) } }
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Theme.heading)
                        .frame(minHeight: 44)
                        .buttonStyle(.borderless)
                }
                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 14, bottom: 0, trailing: Self.margin + 14))
                .listRowBackground(InboxRowBackground(
                    first: question.id == inbox.snoozed.filter(matches).first?.id, last: question.id == inbox.snoozed.filter(matches).last?.id, selected: false))
                .listRowSeparator(.hidden)
                .selectionDisabled()
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("inbox.snoozed")
            }
        } header: {
            Text("Snoozed")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.body)
                .textCase(nil)
                .listRowInsets(EdgeInsets(top: 0, leading: Self.margin + 4, bottom: 6, trailing: Self.margin))
        }
    }
}

/// One row of a group: the group's rounded corners on its first and last row, and the
/// divider under every row but the last.
private struct InboxRowBackground: View {
    let first: Bool
    let last: Bool
    /// Whether a rule closes the row; not over a question's own answers.
    var ruled = true
    let selected: Bool

    var body: some View {
        UnevenRoundedRectangle(
            topLeadingRadius: first ? 14 : 0, bottomLeadingRadius: last ? 14 : 0,
            bottomTrailingRadius: last ? 14 : 0, topTrailingRadius: first ? 14 : 0, style: .continuous)
            .fill(selected ? Theme.selected : Theme.surface)
            .overlay(alignment: .bottom) {
                if !last, ruled { Theme.separator.frame(height: 0.5).padding(.leading, 14) }
            }
            .padding(.horizontal, InboxPage.margin)
    }
}

extension BotQuestion {
    /// When it was asked, in the list's short form.
    var asked: String? {
        request.askedAt.flatMap { AutomationCalendar.date($0) }.map { HistoryTime.stamp($0) }
    }
}

/// A group's header: the Bot's face or the Task's runtime mark, and its name.
struct InboxSource: View {
    let question: BotQuestion

    var body: some View {
        HStack(spacing: 8) {
            AgentAvatar(agentId: question.sourceId, runtime: question.bot?.agentRuntime ?? question.runtime, size: 18, showBadge: false)
            Text(question.bot?.displayTitle ?? question.title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Theme.body)
                .lineLimit(1)
        }
        .textCase(nil)
    }
}
