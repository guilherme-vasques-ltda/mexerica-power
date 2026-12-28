#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// Makes an automation or changes one: when it starts, where, which Bot does it and what to do. The place is
/// kept on this iPhone only; the server learns whether it starts on arriving or on leaving.
struct AutomationEditor: View {
    let token: String
    let teamId: String
    let places: Bool
    let bots: [AutomationBot]
    var editing: MexericaAutomation?
    /// The name of the Bot of the automation being changed, which stays the same.
    var bot: String?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    private let monitor = PlaceMonitor.shared
    @State private var draft: AutomationDraft
    @State private var before: AutomationDraft
    @State private var addingPlace = false
    @State private var saving = false
    @State private var failure: String?
    /// Saved, and only the permission is missing.
    @State private var asksPermission = false
    /// One key for each content: sending the same form again after a lost answer finds the automation already made.
    @State private var sent: (draft: AutomationDraft, key: String)?

    init(token: String, teamId: String, places: Bool, bots: [AutomationBot], editing: MexericaAutomation? = nil, bot: String? = nil) {
        self.token = token
        self.teamId = teamId
        self.places = places
        self.bots = bots
        self.editing = editing
        self.bot = bot
        var draft = editing.map { AutomationDraft(editing: $0, placeId: PlaceMonitor.shared.book.place(of: $0.id)?.id) } ?? AutomationDraft()
        if editing == nil { draft.botId = bots.count == 1 ? bots[0].id : "" }
        _draft = State(initialValue: draft)
        _before = State(initialValue: draft)
    }

    private var kind: MexericaAutomation.Kind { editing?.kind ?? (draft.event == nil ? .time : .place) }

    var body: some View {
        NavigationStack {
            Group { if asksPermission { permission } else { form } }
                .scrollContentBackground(.hidden)
                .background(Theme.canvas)
                .navigationBarTitleDisplayMode(.inline)
        }
        .interactiveDismissDisabled(saving)
        .sheet(isPresented: $addingPlace) { PlaceEditor(place: nil) { draft.placeId = $0.id } }
        .onChange(of: monitor.access) { _, access in if asksPermission, access == .ready { dismiss() } }
    }

    private var form: some View {
        Form {
            if editing == nil || kind == .place { start }
            if kind == .place { placeSection }
            if kind == .time { timeSection }
            Section {
                if editing != nil {
                    if let bot { Text(verbatim: bot) }
                } else if bots.isEmpty {
                    Text("You need a Bot of your own to make an automation.").foregroundStyle(Theme.body)
                } else {
                    Picker("Bot", selection: $draft.botId) {
                        if draft.botId.isEmpty { Text("Choose a Bot").tag("") }
                        ForEach(bots) { Text(verbatim: $0.name).tag($0.id) }
                    }
                    .accessibilityIdentifier("automation.bot")
                }
            } header: { Text("Who does it") }
            .listRowBackground(Theme.surface)
            Section {
                TextField("For example, give me the messages that came in since yesterday", text: $draft.task, axis: .vertical)
                    .lineLimit(3...10)
                    .accessibilityIdentifier("automation.task")
                TextField("Name (optional)", text: $draft.name).accessibilityIdentifier("automation.name")
            } header: { Text("What to do") } footer: {
                if kind == .place { Text("It runs with only what you already allowed. Arriving or leaving approves nothing.") }
            }
            .listRowBackground(Theme.surface)
            if let failure {
                Section { Text(verbatim: failure).foregroundStyle(Theme.danger).accessibilityAddTraits(.updatesFrequently) }
                    .listRowBackground(Theme.surface)
            }
        }
        .navigationTitle(editing == nil ? Text("New automation") : Text("Edit automation"))
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(saving) }
            ToolbarItem(placement: .confirmationAction) {
                if saving { ProgressView() } else {
                    Button { Task { await save() } } label: { editing == nil ? Text("Create") : Text("Save") }
                        .disabled(draft.problem != nil)
                        .accessibilityIdentifier("automation.save")
                }
            }
        }
        .disabled(saving)
    }

    private var start: some View {
        Section {
            if editing == nil { choice(.time, Text("At a time")) }
            if places || editing != nil {
                choice(.arrive, Text("When I arrive"))
                choice(.leave, Text("When I leave"))
            }
        } header: { Text("When it starts") }
        .listRowBackground(Theme.surface)
    }

    private func choice(_ start: AutomationDraft.Start, _ title: Text) -> some View {
        tick(title, on: draft.start == start) { draft.start = start }.accessibilityIdentifier("automation.start.\(start)")
    }

    private var placeSection: some View {
        Section {
            ForEach(monitor.book.places) { place in
                tick(Text(verbatim: place.name), on: draft.placeId == place.id) { draft.placeId = place.id }
                    .accessibilityIdentifier("automation.place.\(place.id)")
            }
            Button("Save another place") { addingPlace = true }
                .disabled(monitor.book.isFull)
                .accessibilityIdentifier("automation.place.new")
        } header: { Text("Place") } footer: {
            VStack(alignment: .leading, spacing: 6) {
                Text("The address stays only on this iPhone. Mexerica only learns that you arrived or left.")
                if monitor.book.isFull { Text("You can save up to 20 places.") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private func tick(_ title: Text, on: Bool, pick: @escaping () -> Void) -> some View {
        Button(action: pick) {
            HStack {
                title.foregroundStyle(Theme.heading)
                Spacer()
                if on { MexericaIcon("check", size: 18).foregroundStyle(Theme.actionPrimary) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder
    private var timeSection: some View {
        Section {
            if let schedule = draft.schedule {
                DatePicker("Time", selection: clock(schedule), displayedComponents: .hourAndMinute)
                    .environment(\.locale, AutomationMoment.locale)
                    .accessibilityIdentifier("automation.time")
                days(schedule)
            } else if let editing {
                Text(verbatim: editing.startText)
            }
        } footer: {
            if draft.schedule == nil {
                Text("This schedule can only be changed on the computer, or by asking the Bot in its conversation.")
            } else if draft.timeZone != TimeZone.current.identifier {
                Text("Time zone: \(TimeZone(identifier: draft.timeZone)?.localizedName(for: .generic, locale: HistoryTime.appLanguage) ?? draft.timeZone)")
            }
        }
        .listRowBackground(Theme.surface)
    }

    private func clock(_ schedule: AutomationSchedule) -> Binding<Date> {
        let calendar = Calendar.current
        return Binding {
            calendar.date(from: DateComponents(year: 2026, month: 1, day: 1, hour: schedule.hour, minute: schedule.minute)) ?? .now
        } set: { date in
            let parts = calendar.dateComponents([.hour, .minute], from: date)
            draft.schedule?.hour = parts.hour ?? schedule.hour
            draft.schedule?.minute = parts.minute ?? schedule.minute
        }
    }

    private func days(_ schedule: AutomationSchedule) -> some View {
        var calendar = Calendar.current
        calendar.locale = HistoryTime.appLanguage
        // Seven short names do not fit in the largest text sizes.
        let names = typeSize.isAccessibilitySize ? calendar.veryShortStandaloneWeekdaySymbols : calendar.shortStandaloneWeekdaySymbols
        let order = (0..<7).map { (calendar.firstWeekday - 1 + $0) % 7 + 1 }
        return HStack(spacing: 6) {
            ForEach(order, id: \.self) { day in
                let on = schedule.days.contains(day)
                Button { draft.schedule?.days.formSymmetricDifference([day]) } label: {
                    Text(verbatim: names[day - 1])
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .font(.subheadline.weight(.medium))
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(on ? Theme.textInverse : Theme.heading)
                        .background(on ? Theme.actionPrimary : Theme.raised, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                        .overlay(RoundedRectangle(cornerRadius: Theme.Radius.button).strokeBorder(on ? Color.clear : Theme.outline))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(calendar.standaloneWeekdaySymbols[day - 1])
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }

    private var permission: some View {
        List {
            Section { PlacePermission() }.listRowBackground(Theme.surface)
            Section {
                Button("Not now") { dismiss() }.accessibilityIdentifier("automation.permission.later")
            } footer: { Text("Without the permission, the automation is saved and waits. You can run it whenever you want.") }
            .listRowBackground(Theme.surface)
        }
        .navigationTitle("Location")
    }

    private func save() async {
        guard !saving, draft.problem == nil else { return }
        saving = true
        failure = nil
        defer { saving = false }
        do {
            let id: String
            if let editing {
                id = editing.id
                let changes = draft.changes(from: before)
                if !changes.isEmpty { try await AutomationsAPI.update(id, changes, token: token, teamId: teamId) }
            } else {
                if sent?.draft != draft { sent = (draft, "ios:\(UUID().uuidString)") }
                id = try await AutomationsAPI.create(draft, key: sent?.key ?? UUID().uuidString, token: token, teamId: teamId)
            }
            guard let event = draft.event, let placeId = draft.placeId else { return dismiss() }
            // When this cannot be written, the list asks for the place again.
            _ = monitor.use(PlaceAutomation(id: id, teamId: teamId, placeId: placeId, event: event, enabled: editing?.enabled ?? true))
            if monitor.access == .ready { dismiss() } else { asksPermission = true }
        } catch {
            failure = AutomationsAPI.isOffline(error) ? String(localized: "No internet. Try again when you are connected.")
                : String(localized: "Couldn't save the automation. Try again.")
        }
    }
}
#endif
