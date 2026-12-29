#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// A Bot of the person's own, the only kind an automation can be given to.
struct AutomationBot: Identifiable, Equatable {
    let id: String
    let name: String
}

/// Areas → Automations (MEP-1912): every automation of the team the person sees, by what starts it, with
/// its switch, and the way to make one.
struct AutomationsView: View {
    let token: String
    let teamId: String
    /// The server starts automations by place; without it nothing about places is offered.
    let places: Bool
    let bots: [AutomationBot]
    let title: (String) -> String?
    let openAgenda: () -> Void
    let openConversation: (String) -> Void
    let onClose: () -> Void

    private let monitor = PlaceMonitor.shared
    @State private var automations: [MexericaAutomation] = []
    @State private var phase = Phase.loading
    @State private var creating = false
    @State private var opened: String?
    @State private var saving: Set<String> = []
    @State private var failure: String?

    private enum Phase { case loading, ready, offline, failed }

    var body: some View {
        NavigationStack {
            content
                .background(Theme.canvas)
                .navigationTitle("Automations")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(action: onClose) { MexericaIcon("x", size: 17) }.accessibilityLabel("Close")
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { creating = true } label: { MexericaIcon("plus", size: 18) }
                            .accessibilityLabel("New automation")
                            .accessibilityIdentifier("automations.new")
                    }
                }
                .navigationDestination(item: $opened) { id in
                    if let automation = automations.first(where: { $0.id == id }) {
                        AutomationDetail(automation: automation, token: token, teamId: teamId, places: places, bots: bots,
                                         bot: automation.targetSessionId.flatMap(title), saving: saving.contains(id),
                                         toggle: { enabled in await toggle(automation, enabled) },
                                         openConversation: openConversation, changed: reload,
                                         deleted: { opened = nil; await reload() })
                    }
                }
        }
        .sheet(isPresented: $creating, onDismiss: { Task { await reload() } }) {
            AutomationEditor(token: token, teamId: teamId, places: places, bots: bots)
        }
        .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) { Button("OK") {} }
        .task { await reload() }
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .loading:
            ProgressView().tint(Theme.muted).frame(maxWidth: .infinity, maxHeight: .infinity)
        case .offline, .failed:
            VStack(spacing: 12) {
                Text(phase == .offline ? "No internet. Try again when you are connected." : "Couldn't load your automations")
                    .font(.subheadline).foregroundStyle(Theme.body).multilineTextAlignment(.center)
                Button("Try again") { phase = .loading; Task { await reload() } }.prominentButton()
            }
            .padding(24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready:
            list
        }
    }

    private var list: some View {
        List {
            if automations.isEmpty {
                Section {
                    PageEmptyState(image: "mx-repeat", title: "Automations",
                                   message: "No automations yet. Make one here, or ask a Bot in its conversation.") {
                        Button("New automation") { creating = true }.prominentButton()
                    }
                }
                .listRowBackground(Color.clear)
            }
            if waitsForPermission { Section { PlacePermission() }.listRowBackground(Theme.surface) }
            group(.place, Text("By place"))
            group(.time, Text("By time"))
            group(.notice, Text("By a notice from another service"))
            Section {
                Button(action: openAgenda) {
                    HStack {
                        Text("See the agenda").foregroundStyle(Theme.heading)
                        Spacer()
                        MexericaIcon("chev-r", size: 15).foregroundStyle(Theme.muted)
                    }
                    .contentShape(Rectangle())
                }
                .accessibilityIdentifier("automations.agenda")
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .refreshable { await reload() }
    }

    private var waitsForPermission: Bool {
        monitor.access != .ready && automations.contains { $0.enabled && $0.kind == .place && monitor.book.place(of: $0.id) != nil }
    }

    @ViewBuilder
    private func group(_ kind: MexericaAutomation.Kind, _ title: Text) -> some View {
        let rows = automations.filter { $0.kind == kind }
        if !rows.isEmpty {
            Section { ForEach(rows) { row($0) } } header: { title }.listRowBackground(Theme.surface)
        }
    }

    private func row(_ automation: MexericaAutomation) -> some View {
        let place = monitor.book.place(of: automation.id)
        return HStack(spacing: 12) {
            Button { opened = automation.id } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: automation.name).foregroundStyle(Theme.heading)
                    Text(verbatim: [automation.startText, place?.name].compactMap(\.self).joined(separator: " · "))
                        .font(.footnote).foregroundStyle(Theme.muted)
                    if automation.kind == .place, place == nil, automation.canManage == true {
                        Text("Choose the place on this iPhone").font(.footnote).foregroundStyle(Theme.warning)
                    } else {
                        Text(verbatim: state(automation)).font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("automation.\(automation.id)")
            Toggle(isOn: Binding(get: { automation.enabled }, set: { enabled in Task { await toggle(automation, enabled) } })) { EmptyView() }
                .labelsHidden()
                .disabled(automation.canManage != true || saving.contains(automation.id))
                .accessibilityLabel("Enable \(automation.name)")
        }
        .padding(.vertical, 4)
    }

    /// Who does it, and the next time or the last one.
    private func state(_ automation: MexericaAutomation) -> String {
        let bot = automation.targetSessionId.flatMap(title)
        let when: String? = if !automation.enabled {
            String(localized: "Paused")
        } else if let next = MexericaAutomation.date(automation.nextRunAt) {
            String(localized: "Next: \(AutomationMoment.text(next))")
        } else {
            AutomationTime.of(automation, starts: monitor.book.starts(of: automation.id)).first
                .map { "\($0.outcome.text), \(AutomationMoment.text($0.at))" }
        }
        return [bot, when].compactMap(\.self).joined(separator: " · ")
    }

    private func reload() async {
        do {
            let read = try await AutomationsAPI.list(token: token, teamId: teamId)
            automations = read
            monitor.follow(read, teamId: teamId)
            phase = .ready
        } catch {
            guard !Task.isCancelled, phase != .ready else { return }
            phase = AutomationsAPI.isOffline(error) ? .offline : .failed
        }
    }

    private func toggle(_ automation: MexericaAutomation, _ enabled: Bool) async {
        guard saving.insert(automation.id).inserted else { return }
        defer { saving.remove(automation.id) }
        do {
            try await AutomationsAPI.update(automation.id, ["enabled": enabled], token: token, teamId: teamId)
            await reload()
        } catch { failure = String(localized: "Couldn't change it. Try again.") }
    }
}

/// One automation: its switch, what it does, running it now, its last runs, and changing or deleting it.
private struct AutomationDetail: View {
    let automation: MexericaAutomation
    let token: String
    let teamId: String
    let places: Bool
    let bots: [AutomationBot]
    let bot: String?
    let saving: Bool
    let toggle: (Bool) async -> Void
    let openConversation: (String) -> Void
    let changed: () async -> Void
    let deleted: () async -> Void

    private let monitor = PlaceMonitor.shared
    @State private var editing = false
    @State private var asking = false
    @State private var deleting = false
    @State private var busy = false
    /// Kept until the server answers, so trying again after a lost answer never runs it twice.
    @State private var press: String?
    @State private var ran: (text: String, refused: Bool)?
    @State private var failure: String?

    var body: some View {
        ScrollViewReader { page in
            content
                // The answer is written under the button, which may be at the bottom edge.
                .onChange(of: ran?.text) { _, text in if text != nil { withAnimation { page.scrollTo("ran", anchor: .center) } } }
        }
    }

    @ViewBuilder
    private var content: some View {
        let place = monitor.book.place(of: automation.id)
        List {
            if automation.kind == .place, place != nil, automation.enabled, monitor.access != .ready {
                Section { PlacePermission() }.listRowBackground(Theme.surface)
            }
            Section {
                Toggle("Active", isOn: Binding(get: { automation.enabled }, set: { enabled in Task { await toggle(enabled) } }))
                    .disabled(automation.canManage != true || saving)
                if automation.kind == .place {
                    if let place {
                        LabeledContent(automation.startText) { Text(verbatim: place.name) }
                    } else {
                        LabeledContent(automation.startText) { Text("Choose the place on this iPhone").foregroundStyle(Theme.warning) }
                    }
                } else {
                    Text(verbatim: automation.startText)
                }
                if let bot { LabeledContent("Bot") { Text(verbatim: bot) } }
                if let next = MexericaAutomation.date(automation.nextRunAt) {
                    LabeledContent("Next") { Text(verbatim: AutomationMoment.clock(next)) }
                }
            } footer: {
                if automation.canManage != true { Text("Only who made it can pause it") }
            }
            .listRowBackground(Theme.surface)

            if let task = automation.messageTemplate {
                Section {
                    Text(verbatim: task).textSelection(.enabled).accessibilityIdentifier("automation.task")
                } header: { Text("What to do") } footer: {
                    if automation.kind == .place {
                        Text("It runs with only what you already allowed. Arriving or leaving approves nothing.")
                    }
                }
                .listRowBackground(Theme.surface)
            }

            Section {
                if automation.canRunNow == true {
                    Button("Run now") { asking = true }.disabled(busy).accessibilityIdentifier("automation.run")
                    if let ran {
                        Text(verbatim: ran.text).font(.footnote).foregroundStyle(ran.refused ? Theme.danger : Theme.body)
                            .accessibilityIdentifier("automation.run.result")
                            .id("ran")
                    }
                }
                if let target = automation.targetSessionId, bot != nil { Button("Open conversation") { openConversation(target) } }
            }
            .listRowBackground(Theme.surface)

            times
            if automation.canDelete == true {
                Section {
                    Button("Delete automation", role: .destructive) { deleting = true }.foregroundStyle(Theme.danger).disabled(busy)
                }
                .listRowBackground(Theme.surface)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(automation.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if automation.canManage == true {
                ToolbarItem(placement: .topBarTrailing) { Button("Edit") { editing = true }.accessibilityIdentifier("automation.edit") }
            }
        }
        .sheet(isPresented: $editing, onDismiss: { Task { await changed() } }) {
            AutomationEditor(token: token, teamId: teamId, places: places, bots: bots, editing: automation, bot: bot)
        }
        .alert(Text("Run “\(automation.name)” now?"), isPresented: $asking) {
            Button("Cancel", role: .cancel) {}
            Button("Run now") { Task { await run() } }
        } message: { Text(verbatim: warning) }
        .confirmationDialog(Text("Delete “\(automation.name)”?"), isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete automation", role: .destructive) { Task { await delete() } }
        } message: { Text("It stops running and leaves all your devices.") }
        .alert(failure ?? "", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) { Button("OK") {} }
    }

    private var times: some View {
        let times = AutomationTime.of(automation, starts: monitor.book.starts(of: automation.id))
        return Section("Last runs") {
            if times.isEmpty { Text("It has not run yet").foregroundStyle(Theme.muted) }
            ForEach(Array(times.enumerated()), id: \.offset) { _, time in
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: AutomationMoment.clock(time.at)).foregroundStyle(Theme.heading)
                    Text(verbatim: time.outcome.text).font(.footnote)
                        .foregroundStyle(time.outcome == .ran || time.outcome == .waiting ? Theme.muted : Theme.warning)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var warning: String {
        let what = switch automation.kind {
        case .notice: String(localized: "It runs for real, with the permissions of this automation, using a test event instead of a real one.")
        case .place: String(localized: "It runs for real, with the permissions of this automation.")
        case .time: String(localized: "It runs for real, with the permissions of this automation. The next scheduled time does not change.")
        }
        return automation.enabled ? what : what + "\n\n" + String(localized: "It is paused and stays paused after this run.")
    }

    private func run() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        let press = press ?? UUID().uuidString
        self.press = press
        ran = nil
        do {
            try await AutomationsAPI.run(automation.id, press: press, token: token, teamId: teamId)
            self.press = nil
            ran = (String(localized: "Automation started. If the Bot is busy, it runs as soon as the Bot is free."), false)
            await changed()
        } catch AgentChatAPI.Conflict.modelNotOnIOS {
            ran = (AgentChatAPI.Conflict.modelNotOnIOS.localizedDescription, true)
        } catch { ran = (String(localized: "Could not run the automation"), true) }
    }

    private func delete() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            try await AutomationsAPI.delete(automation.id, token: token, teamId: teamId)
            await deleted()
        } catch { failure = String(localized: "Couldn't delete the automation. Try again.") }
    }
}
#endif
