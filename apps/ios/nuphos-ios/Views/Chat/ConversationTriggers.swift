// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

struct ConversationTrigger: Decodable, Identifiable {
    let id: String
    var source: String? = nil
    let name: String
    let enabled: Bool
    let triggerType: String
    let scheduleDescription: String?
    let cronExpression: String?
    let nextRunAt: String?
    let canManage: Bool?
    /// This server runs one press of Run now once, paused or not; absent from older servers.
    let canRunNow: Bool?
    let messageTemplate: String?
    /// The message is the event's text alone, with nothing for the Bot to do; absent from older servers.
    let eventOnlyMessage: Bool?

    var schedule: String { scheduleDescription ?? (triggerType == "cron" ? String(localized: "Schedule: \(cronExpression ?? "") (UTC)") : String(localized: "When a webhook arrives")) }
    var nextRun: Date? {
        guard let nextRunAt else { return nil }
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return format.date(from: nextRunAt) ?? ISO8601DateFormatter().date(from: nextRunAt)
    }
}

struct ConversationTriggers: View {
    let teamId: String
    let sessionId: String
    let token: String
    /// Starts a message asking the agent to change a Trigger; without one, the details say to ask in the conversation.
    var onEdit: ((String) -> Void)? = nil
    /// The Trigger whose details open over the list once it loads: one a post named (#6602).
    var opening: String? = nil
    @State private var opened: String?
    @State private var triggers: [ConversationTrigger] = []
    @State private var loading = true
    @State private var pending: Set<String> = []
    @State private var failure: String?
    @State private var revision = 0
    @State private var asking: ConversationTrigger?
    @State private var running: Set<String> = []
    /// What the last press of each Trigger came to: its text, and whether it was refused.
    @State private var ran: [String: (text: String, refused: Bool)] = [:]
    /// A press keeps its id until the server answers, so trying again after a lost answer never runs it twice.
    @State private var presses: [String: String] = [:]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if let failure { Text(failure).foregroundStyle(.red).accessibilityAddTraits(.updatesFrequently) }
                if loading { ProgressView() }
                if !loading && triggers.isEmpty && failure == nil {
                    Text("Ask here to schedule recurring work.").foregroundStyle(Theme.body)
                }
                ForEach(triggers) { trigger in
                    // The row opens what the Trigger sends; the switch beside it stays a separate control.
                    HStack(alignment: .top) {
                        Button { opened = trigger.id } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                Text(trigger.name).foregroundStyle(Theme.heading)
                                GeneratedBadge(source: trigger.source)
                                Text(trigger.schedule).font(.caption).foregroundStyle(Theme.body)
                                if trigger.eventOnlyMessage == true { Text("Only the incoming text").font(.caption).foregroundStyle(Theme.warning) }
                                if let next = nextRunLabel(trigger) { Text(next).font(.caption).foregroundStyle(Theme.body) }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("trigger-row-\(trigger.id)")
                        Toggle(isOn: Binding(get: { trigger.enabled }, set: { enabled in
                            Task { await toggle(trigger, enabled: enabled) }
                        })) { EmptyView() }
                        .labelsHidden()
                        .disabled(trigger.canManage != true || pending.contains(trigger.id))
                        .accessibilityLabel("Enable \(trigger.name)")
                    }
                }
            }
            .navigationDestination(item: $opened) { id in
                if let trigger = triggers.first(where: { $0.id == id }) { details(trigger) }
            }
            .navigationTitle("Triggers")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .refreshable { await reload() }
            .task {
                await reload()
                opened = opening
                while !Task.isCancelled {
                    do { try await Task.sleep(for: .seconds(30)) } catch { return }
                    await reload()
                }
            }
        }
    }

    /// When the Trigger runs next; none for an email or calendar Trigger, whose schedule line already names the event it waits for.
    private func nextRunLabel(_ trigger: ConversationTrigger) -> String? {
        if !trigger.enabled { return String(localized: "Paused") }
        if let date = trigger.nextRun { return String(localized: "Next: \(ChatTime.exactLabel(for: date))") }
        if trigger.triggerType == "webhook" { return String(localized: "Waiting for webhook") }
        if trigger.triggerType == "composio" { return nil }
        return String(localized: "No upcoming runs")
    }

    private func details(_ trigger: ConversationTrigger) -> some View {
        List {
            Section {
                GeneratedBadge(source: trigger.source)
                Text(trigger.messageTemplate ?? "").foregroundStyle(Theme.body).textSelection(.enabled)
                    .accessibilityIdentifier("trigger-instruction")
                if trigger.eventOnlyMessage == true {
                    Text("This automation uses only the incoming text. For the Bot to act, write what it should do, for example: Do what the text below asks.")
                        .font(.footnote).foregroundStyle(Theme.warning)
                        .accessibilityIdentifier("trigger-event-only")
                }
            }
            Section {
                Text(trigger.schedule)
                if let next = nextRunLabel(trigger) { Text(next).foregroundStyle(Theme.muted) }
            }
            if trigger.canManage == true && trigger.canRunNow == true {
                Section {
                    Button("Run now") { asking = trigger }
                        .disabled(running.contains(trigger.id))
                        .accessibilityIdentifier("trigger-run")
                    if let result = ran[trigger.id] {
                        Text(result.text).font(.footnote).foregroundStyle(result.refused ? .red : Theme.body)
                            .accessibilityAddTraits(.updatesFrequently)
                            .accessibilityIdentifier("trigger-run-result")
                    }
                }
            }
            Section {
                if let onEdit {
                    Button("Edit") {
                        onEdit(String(localized: "Edit your trigger “\(trigger.name)”: "))
                        dismiss()
                    }
                    .accessibilityIdentifier("trigger-edit")
                } else {
                    Text("Ask here to change this trigger.").foregroundStyle(Theme.body)
                }
            }
        }
        .navigationTitle(trigger.name)
        .navigationBarTitleDisplayMode(.inline)
        .alert(Text("Run “\(trigger.name)” now?"), isPresented: Binding(get: { asking?.id == trigger.id }, set: { if !$0 { asking = nil } })) {
            Button("Cancel", role: .cancel) {}
            Button("Run now") { Task { await run(trigger) } }
        } message: {
            Text(runWarning(trigger))
        }
    }

    private func runWarning(_ trigger: ConversationTrigger) -> String {
        let what = trigger.triggerType == "cron"
            ? String(localized: "It runs for real, with the permissions of this automation. The next scheduled time does not change.")
            : String(localized: "It runs for real, with the permissions of this automation, using a test event instead of a real one.")
        return trigger.enabled ? what : what + "\n\n" + String(localized: "It is paused and stays paused after this run.")
    }

    private func run(_ trigger: ConversationTrigger) async {
        guard running.insert(trigger.id).inserted else { return }
        defer { running.remove(trigger.id) }
        ran[trigger.id] = nil
        let press = presses[trigger.id] ?? UUID().uuidString
        presses[trigger.id] = press
        do {
            struct Started: Decodable { let ok: Bool }
            let _: Started = try await WorkspaceAPI.request(
                "agent/triggers/\(trigger.id)/test-fire", query: [URLQueryItem(name: "teamId", value: teamId)], token: token,
                method: "POST", body: .object(["requestId": .string(press)]))
            presses[trigger.id] = nil
            ran[trigger.id] = (String(localized: "Automation started. If the Bot is busy, it runs as soon as the Bot is free."), false)
            revision += 1
            await reload()
        } catch { ran[trigger.id] = (String(localized: "Could not run the automation"), true) }
    }

    private func reload() async {
        let requested = revision
        do {
            let rows: [ConversationTrigger] = try await WorkspaceAPI.request(
                "agent/triggers", query: [URLQueryItem(name: "teamId", value: teamId), URLQueryItem(name: "targetSessionId", value: sessionId)], token: token)
            if Task.isCancelled || requested != revision { return }
            triggers = rows
            failure = nil
        } catch { if !Task.isCancelled { failure = error.localizedDescription } }
        loading = false
    }

    private func toggle(_ trigger: ConversationTrigger, enabled: Bool) async {
        guard pending.insert(trigger.id).inserted else { return }
        defer { pending.remove(trigger.id) }
        do {
            let _: ConversationTrigger = try await WorkspaceAPI.request(
                "agent/triggers/\(trigger.id)", query: [URLQueryItem(name: "teamId", value: teamId)], token: token,
                method: "PATCH", body: .object(["enabled": .bool(enabled)]))
            revision += 1
            await reload()
        } catch { failure = error.localizedDescription }
    }
}
