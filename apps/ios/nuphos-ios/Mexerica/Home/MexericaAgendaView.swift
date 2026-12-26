import SwiftUI

/// The Agenda of automations (MEP-413): a month with a dot per scheduled run, or one day by the hour.
/// It reads the visible month with a week on each side, in the device's time zone. A time that went
/// by reads "Passed", never "Ran": the server keeps no history of each run.
struct MexericaAgendaView: View {
    let openConversation: (String) -> Bool
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @State private var mode: Mode = .month
    @State private var month = AutomationCalendar.startOfMonth(.now, calendar: .current)
    @State private var day = Calendar.current.startOfDay(for: .now)
    @State private var runsPage = AutomationRunsPage.empty
    @State private var phase: Phase = .loading
    @State private var shown: CalendarAutomation?

    enum Mode: Hashable { case month, day }
    enum Phase: Equatable { case loading, loaded, failed }

    private let calendar = Calendar.current

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    MexericaChip(title: Text("Month"), selected: mode == .month) { mode = .month }
                    MexericaChip(title: Text("Day"), selected: mode == .day) { mode = .day }
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                if mode == .month { monthView } else { dayView }
            }
            .padding(.bottom, 110)
        }
        .background(Theme.canvas)
        .task(id: "\(store.selectedTeam?.id ?? "")|\(month.timeIntervalSince1970)") { await load() }
        .sheet(item: $shown) { automation in
            AutomationSheet(automation: automation, runs: runsPage.runs, openConversation: openConversation) { enabled in
                if let i = runsPage.automations.firstIndex(where: { $0.id == automation.id }) {
                    runsPage.automations[i].enabled = enabled
                }
            }
        }
    }

    private func load() async {
        guard let team = store.selectedTeam?.id else { return }
        phase = .loading
        let window = AutomationCalendar.window(for: month, calendar: calendar)
        do {
            let read = try await MexericaHomeAPI.automationRuns(token: store.token, teamId: team, window: window)
            guard !Task.isCancelled else { return }
            runsPage = read
            phase = .loaded
        } catch {
            guard !Task.isCancelled else { return }
            phase = .failed
        }
    }

    private var byDay: [Date: [CalendarRun]] { AutomationCalendar.runsByDay(runsPage.runs, calendar: calendar) }

    // MARK: Month

    private var monthView: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text(month.formatted(.dateTime.month(.wide).year()))
                    .font(.title3.weight(.medium))
                    .foregroundStyle(Theme.heading)
                Spacer()
                Button("Today") { goTo(.now) }
                    .font(.body)
                    .foregroundStyle(Theme.heading)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 36)
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline))
                    .buttonStyle(.plain)
                stepButton("chev-l", label: Text("Previous month")) { shift(months: -1) }
                stepButton("chev-r", label: Text("Next month")) { shift(months: 1) }
            }
            .padding(.horizontal, 16)
            .padding(.top, 18)
            grid.padding(.horizontal, 8).padding(.top, 14)
            dayList(for: day)
        }
    }

    private var grid: some View {
        let days = AutomationCalendar.monthDays(of: month, calendar: calendar)
        let runs = byDay
        let columns = Array(repeating: GridItem(.flexible(), spacing: 0), count: 7)
        return LazyVGrid(columns: columns, spacing: 6) {
            ForEach(Array(AutomationCalendar.weekdaySymbols(calendar: calendar).enumerated()), id: \.offset) { _, symbol in
                Text(symbol).font(.footnote).foregroundStyle(Theme.muted).frame(maxWidth: .infinity).accessibilityHidden(true)
            }
            ForEach(days, id: \.self) { date in
                dayCell(date, runs: runs[date] ?? [])
            }
        }
    }

    private func dayCell(_ date: Date, runs: [CalendarRun]) -> some View {
        let inMonth = calendar.isDate(date, equalTo: month, toGranularity: .month)
        let selected = calendar.isDate(date, inSameDayAs: day)
        let today = calendar.isDateInToday(date)
        return Button { day = date } label: {
            VStack(spacing: 4) {
                Text(date.formatted(.dateTime.day()))
                    .font(.title3.monospacedDigit())
                    .foregroundStyle(selected ? Theme.canvas : (inMonth ? Theme.heading : Theme.muted.opacity(0.7)))
                    .frame(width: 44, height: 44)
                    .background { if selected { Circle().fill(Theme.heading) } else if today { Circle().strokeBorder(Theme.heading, lineWidth: 1) } }
                HStack(spacing: 3) {
                    ForEach(0..<AutomationCalendar.dots(runs.count), id: \.self) { i in
                        let state = runs[i].state
                        Circle()
                            .strokeBorder(Theme.heading, lineWidth: state == .missed ? 1 : 0)
                            .background(Circle().fill(state == .missed ? Color.clear : Theme.heading.opacity(state == .upcoming ? 0.45 : 0.85)))
                            .frame(width: 5, height: 5)
                    }
                }
                .frame(height: 6)
            }
            .frame(maxWidth: .infinity, minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(date.formatted(date: .complete, time: .omitted)))
        .accessibilityValue(runs.isEmpty ? Text("") : Text("\(runs.count) runs"))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder
    private func dayList(for date: Date) -> some View {
        let rows = AutomationCalendar.rows(byDay[date] ?? [], automations: runsPage.automations)
        HStack {
            Group {
                if calendar.isDateInToday(date) {
                    Text("Today, \(date.formatted(.dateTime.weekday(.wide).day().month(.wide)))")
                } else {
                    Text(date.formatted(.dateTime.weekday(.wide).day().month(.wide)))
                }
            }
            Spacer()
            if !rows.isEmpty { Text("\(rows.count) runs") }
        }
        .font(.subheadline)
        .foregroundStyle(Theme.muted)
        .padding(.horizontal, 16)
        .padding(.top, 18)
        .padding(.bottom, 6)
        states(empty: rows.isEmpty)
        ForEach(rows, id: \.run.id) { row in runRow(row.run, row.automation) }
    }

    @ViewBuilder
    private func states(empty: Bool) -> some View {
        switch phase {
        case .loading where empty:
            ProgressView().tint(Theme.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
        case .failed:
            VStack(spacing: 10) {
                Text("Couldn't load the Agenda").font(.headline).foregroundStyle(Theme.heading)
                Button("Try again") { Task { await load() } }.buttonStyle(.plain).foregroundStyle(Theme.heading)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 24)
        default:
            if empty {
                Text(runsPage.automations.isEmpty ? "No automations yet. Ask a Bot to do something on a schedule." : "Nothing scheduled this day")
                    .font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity).padding(.horizontal, 24).padding(.vertical, 24)
            }
            if runsPage.truncated {
                Text("Some runs are not shown. Pick a day to see it.")
                    .font(.footnote).foregroundStyle(Theme.muted).padding(.horizontal, 16)
            }
        }
    }

    private func runRow(_ run: CalendarRun, _ automation: CalendarAutomation) -> some View {
        let bot = botRow(automation)
        return Button { shown = automation } label: {
            HStack(spacing: 14) {
                Text(run.at.formatted(date: .omitted, time: .shortened))
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(Theme.muted)
                    .frame(minWidth: 52, alignment: .leading)
                if let bot {
                    MexericaBotFace(row: bot, title: store.title(of: bot), size: 40)
                } else {
                    MexericaIcon("repeat", size: 20)
                        .foregroundStyle(Theme.heading)
                        .frame(width: 40, height: 40)
                        .background(Theme.sunken, in: Circle())
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(automation.name).font(.headline.weight(.regular)).foregroundStyle(Theme.heading).lineLimit(1)
                    GeneratedBadge(source: automation.source)
                    Text(detail(automation, bot: bot)).font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                RunState(state: run.state)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(automation.enabled ? 1 : 0.55)
    }

    private func detail(_ automation: CalendarAutomation, bot: AgentConversation?) -> String {
        [bot.map { store.title(of: $0) }, automation.repeats].compactMap { $0 }.joined(separator: " · ")
    }

    /// The Bot the automation posts to, only when it is one this app already lists.
    private func botRow(_ automation: CalendarAutomation) -> AgentConversation? {
        guard let id = automation.targetSessionId else { return nil }
        return store.botsList.first { $0.sessionId == id }
    }

    // MARK: Day

    @ScaledMetric(relativeTo: .body) private var hourHeight: CGFloat = 48

    private var dayView: some View {
        let rows = AutomationCalendar.rows(byDay[day] ?? [], automations: runsPage.automations)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                (calendar.isDateInToday(day) ? Text("Today, \(day.formatted(.dateTime.weekday(.wide).day().month(.wide)))") : Text(day.formatted(.dateTime.weekday(.wide).day().month(.wide))))
                    .font(.title3.weight(.medium))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(2)
                Spacer()
                stepButton("chev-l", label: Text("Previous day")) { step(days: -1) }
                stepButton("chev-r", label: Text("Next day")) { step(days: 1) }
            }
            .padding(.horizontal, 16)
            .padding(.top, 18)
            .padding(.bottom, 8)
            states(empty: rows.isEmpty)
            ScrollViewReader { proxy in
                ZStack(alignment: .topLeading) {
                    VStack(spacing: 0) {
                        ForEach(0..<24, id: \.self) { hour in
                            VStack(alignment: .leading, spacing: 0) {
                                Theme.separator.frame(height: 1)
                                Text(String(format: "%02d:00", hour))
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(Theme.muted.opacity(0.8))
                                    .padding(.top, 6)
                                Spacer(minLength: 0)
                            }
                            .frame(height: hourHeight)
                            .id(hour)
                        }
                    }
                    ForEach(rows, id: \.run.id) { row in
                        Button { shown = row.automation } label: {
                            HStack(spacing: 8) {
                                RunState(state: row.run.state, iconOnly: true)
                                GeneratedBadge(source: row.automation.source)
                                Text("\(row.run.at.formatted(date: .omitted, time: .shortened)) · \(row.automation.name)")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.heading)
                                    .lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 12)
                            .frame(height: hourHeight - 10)
                            .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Theme.outline))
                        }
                        .buttonStyle(.plain)
                        .padding(.leading, 56)
                        .offset(y: AutomationCalendar.hours(of: row.run.at, calendar: calendar) * hourHeight + 5)
                    }
                    if calendar.isDateInToday(day) {
                        TimelineView(.everyMinute) { context in
                            HStack(spacing: 0) {
                                Circle().fill(Theme.heading).frame(width: 8, height: 8)
                                Theme.heading.frame(height: 1.5)
                            }
                            .padding(.leading, 52)
                            .offset(y: AutomationCalendar.hours(of: context.date, calendar: calendar) * hourHeight - 4)
                            .accessibilityHidden(true)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .onAppear {
                    let first = rows.first.map { calendar.component(.hour, from: $0.run.at) } ?? 8
                    proxy.scrollTo(max(0, first - 1), anchor: .top)
                }
            }
        }
    }

    private func stepButton(_ icon: String, label: Text, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            MexericaIcon(icon, size: 22).foregroundStyle(Theme.heading).frame(width: 44, height: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func goTo(_ date: Date) {
        day = calendar.startOfDay(for: date)
        month = AutomationCalendar.startOfMonth(date, calendar: calendar)
    }

    private func shift(months: Int) {
        guard let next = calendar.date(byAdding: .month, value: months, to: month) else { return }
        month = AutomationCalendar.startOfMonth(next, calendar: calendar)
        day = calendar.isDate(.now, equalTo: month, toGranularity: .month) ? calendar.startOfDay(for: .now) : month
    }

    private func step(days: Int) {
        guard let next = calendar.date(byAdding: .day, value: days, to: day) else { return }
        goTo(next)
    }
}

/// How a scheduled time went: "Passed" (never "Ran"), "Didn't run", "Failed" or "Scheduled".
struct RunState: View {
    let state: CalendarRun.State
    var iconOnly = false

    var body: some View {
        HStack(spacing: 6) {
            MexericaIcon(icon, size: 18)
            if !iconOnly { label }
        }
        .font(.subheadline)
        .foregroundStyle(state == .upcoming ? Theme.muted : Theme.heading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private var icon: String {
        switch state {
        case .upcoming: "clock"
        case .past: "check"
        case .missed: "x"
        case .failed: "alert"
        }
    }

    private var label: Text {
        switch state {
        case .upcoming: Text("Scheduled", comment: "An automation's run that is still ahead")
        case .past: Text("Passed", comment: "An automation's run whose time went by; never says it ran")
        case .missed: Text("Didn't run", comment: "An automation's run that was skipped")
        case .failed: Text("Failed", comment: "An automation's run that failed")
        }
    }
}

/// One automation: how it repeats, its next times, the switch to pause it (only for whoever can
/// manage it) and its conversation.
private struct AutomationSheet: View {
    let automation: CalendarAutomation
    let runs: [CalendarRun]
    let openConversation: (String) -> Bool
    let changed: (Bool) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var enabled = false
    @State private var saving = false
    @State private var failed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text(automation.name).font(.title2.weight(.semibold)).foregroundStyle(Theme.heading)
                GeneratedBadge(source: automation.source)
                if let bot {
                    Text("Automation of \(store.title(of: bot))").font(.body).foregroundStyle(Theme.muted)
                } else {
                    Text("Automation").font(.body).foregroundStyle(Theme.muted)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 28)
            .padding(.bottom, 16)
            line
            if let repeats = automation.repeats {
                field(Text("Repeats")) { Text(repeats) }
                line
            }
            let next = AutomationCalendar.next(3, of: automation.id, in: runs, after: .now)
            if !next.isEmpty {
                field(Text("Next")) {
                    VStack(alignment: .trailing, spacing: 4) {
                        ForEach(next, id: \.self) { date in
                            Text(date.formatted(.dateTime.weekday(.wide).day().month(.twoDigits).hour().minute()))
                        }
                    }
                }
                line
            }
            Toggle(isOn: Binding(get: { enabled }, set: setEnabled)) {
                Text("Active").font(.body).foregroundStyle(Theme.muted)
            }
            .tint(Theme.success)
            .disabled(!automation.canManage || saving)
            .padding(.horizontal, 20)
            .frame(minHeight: 60)
            if !automation.canManage {
                Text("Only who made it can pause it").font(.footnote).foregroundStyle(Theme.muted).padding(.horizontal, 20)
            }
            if failed {
                Text("Couldn't change it. Try again.").font(.footnote).foregroundStyle(Theme.heading).padding(.horizontal, 20)
            }
            Spacer(minLength: 12)
            if let target = automation.targetSessionId, opens(target) {
                Button {
                    dismiss()
                    _ = openConversation(target)
                } label: {
                    Text("Open conversation")
                        .font(.body.weight(.medium))
                        .foregroundStyle(Theme.heading)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.outline))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .padding(.horizontal, 20)
                .padding(.bottom, 12)
            }
        }
        .background(Theme.raised)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.raised)
        .onAppear { enabled = automation.enabled }
    }

    private var bot: AgentConversation? {
        automation.targetSessionId.flatMap { id in store.botsList.first { $0.sessionId == id } }
    }

    /// Opens only a conversation this app already lists.
    private func opens(_ id: String) -> Bool {
        store.channels.contains { $0.sessionId == id } || store.conversations.contains { $0.sessionId == id }
            || store.botsList.contains { $0.sessionId == id }
    }

    private var line: some View { Theme.separator.frame(height: 1) }

    private func field<Value: View>(_ title: Text, @ViewBuilder value: () -> Value) -> some View {
        HStack(alignment: .firstTextBaseline) {
            title.foregroundStyle(Theme.muted)
            Spacer(minLength: 16)
            value().foregroundStyle(Theme.heading).multilineTextAlignment(.trailing)
        }
        .font(.body)
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
    }

    private func setEnabled(_ value: Bool) {
        guard automation.canManage, let team = store.selectedTeam?.id else { return }
        let before = enabled
        enabled = value
        saving = true
        failed = false
        Task {
            do {
                try await MexericaHomeAPI.setEnabled(value, automationId: automation.id, token: store.token, teamId: team)
                changed(value)
            } catch {
                enabled = before
                failed = true
            }
            saving = false
        }
    }
}

private extension CalendarAutomation {
    /// The repeat rule in the app's language, or the server's words for a cron the app doesn't read.
    var repeats: String? {
        AutomationRule.parse(cron: cronExpression, timeZone: timeZone, device: .current, today: .now)?
            .text(.app, locale: HistoryTime.appLanguage, device: .current) ?? scheduleDescription
    }
}

extension AutomationRule.Words {
    /// Raw format strings, filled in by AutomationRule.
    static var app: Self {
        Self(
            daily: NSLocalizedString("Every day at %@", comment: ""),
            weekdays: NSLocalizedString("Weekdays at %@", comment: ""),
            onDays: NSLocalizedString("%1$@ at %2$@", comment: ""),
            monthly: NSLocalizedString("Day %1$lld of every month at %2$@", comment: ""),
            everyHour: NSLocalizedString("Every hour", comment: ""),
            everyHours: NSLocalizedString("Every %lld hours", comment: ""),
            join: NSLocalizedString("%1$@, %2$@", comment: ""),
            joinLast: NSLocalizedString("%1$@ and %2$@", comment: "")
        )
    }
}
