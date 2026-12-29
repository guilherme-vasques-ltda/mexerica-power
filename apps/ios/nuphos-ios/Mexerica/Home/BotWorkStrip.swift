import SwiftUI

/// In a direct chat the person can follow a delegation and get back to their draft.
struct BotWorkStrip: View {
    let botId: String
    let teamId: String
    @Binding var showJobs: Bool
    let openJob: (String, String) -> Void

    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home: MexericaHome?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var destination: Destination?

    private enum Destination {
        case job(String)
        case project(String)
    }

    private var bot: AgentConversation? { store.historyById[botId] ?? store.botsById[botId] }

    private func project(_ id: String?) -> MexericaProject? {
        guard let home, home.projects.teamId == teamId else { return nil }
        return home.projects.project(id)
    }

    var body: some View {
        let work = BotWorkSnapshot(botId: botId, store: store)
        let linked = project(bot?.mexericaProjectId)
        if teamId == store.selectedTeam?.id && (!work.jobs.isEmpty || linked != nil || showJobs) {
            HStack(spacing: 8) {
                if !work.jobs.isEmpty {
                    Button { showJobs = true } label: {
                        summary(work)
                    }
                    .accessibilityIdentifier("bot.work")
                }
                if let linked, work.firstActive == nil {
                    Button {
                        home?.projectsRoute = .project(linked.id)
                    } label: {
                        Label(linked.name, systemImage: "folder")
                            .lineLimit(typeSize.isAccessibilitySize ? 2 : 1)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("bot.project")
                }
            }
            .font(.subheadline)
            .foregroundStyle(Theme.body)
            .frame(maxWidth: .infinity, alignment: .leading)
            .buttonStyle(.plain)
            .padding(.horizontal, 16)
            .background(Theme.chatCanvas)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: work.firstActive?.sessionId)
            .sheet(isPresented: $showJobs, onDismiss: followSelection) {
                jobs(work, linked: linked)
                    .presentationDetents([.medium, .large])
                    .presentationDragIndicator(.visible)
            }
        }
    }

    private func summary(_ work: BotWorkSnapshot) -> some View {
        HStack(spacing: 8) {
            if let job = work.firstActive {
                let state = store.jobState(job)
                // The adjacent text already names the live state. Keep the spinner
                // out of the button's spoken label when the state changes.
                BotJobMark(state: state).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(work.activity ?? String(localized: "Status to confirm"))
                        .font(.caption.weight(.medium))
                        .foregroundStyle(state.color)
                    Text(job.displayTitle)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.heading)
                        .lineLimit(typeSize.isAccessibilitySize ? 3 : 1)
                }
            } else {
                Label("Tasks", systemImage: "checklist")
                Text(work.jobs.count, format: .number).monospacedDigit()
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.forward")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.muted)
                .accessibilityHidden(true)
        }
        .padding(.vertical, work.firstActive == nil ? 0 : 6)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }

    private func jobs(_ work: BotWorkSnapshot, linked: MexericaProject?) -> some View {
        let jobs = ProjectWork(work.jobs, state: store.jobState).jobs
        let groups = Dictionary(grouping: jobs) { store.jobState($0) }
        return NavigationStack {
            List {
                if let linked { projectButton(linked) }
                if store.jobStatusUnavailable {
                    Button("Try again") { Task { await store.reload() } }
                }
                if work.jobs.isEmpty {
                    Text("No tasks yet").foregroundStyle(Theme.muted)
                }
                ForEach(BotJobState.allCases, id: \.self) { state in
                    if let rows = groups[state] {
                        Section {
                            ForEach(rows) { row in
                                Button {
                                    destination = .job(row.sessionId)
                                    showJobs = false
                                } label: {
                                    HStack(spacing: 10) {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(row.displayTitle).foregroundStyle(Theme.heading)
                                            if let project = project(row.mexericaProjectId) {
                                                Label(project.name, systemImage: "folder")
                                                    .font(.caption).foregroundStyle(Theme.muted)
                                            }
                                        }
                                        Spacer()
                                        Image(systemName: "chevron.forward").font(.caption).foregroundStyle(Theme.muted)
                                    }
                                    .frame(minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("bot.work.job.\(row.sessionId)")
                            }
                        } header: {
                            HStack(spacing: 8) {
                                BotJobMark(state: state).accessibilityHidden(true)
                                Text(state.title)
                                Spacer()
                                Text(rows.count, format: .number).monospacedDigit()
                            }
                            .textCase(nil)
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
                ForEach(otherProjects(work.jobs, excluding: linked?.id), id: \.id) { projectButton($0) }
            }
            .navigationTitle("Tasks")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { showJobs = false }
                }
            }
        }
    }

    private func otherProjects(_ rows: [AgentConversation], excluding: String?) -> [MexericaProject] {
        var seen: Set<String> = []
        return rows.compactMap { row in
            guard let id = row.mexericaProjectId, id != excluding, seen.insert(id).inserted else { return nil }
            return project(id)
        }
    }

    private func projectButton(_ project: MexericaProject) -> some View {
        Button {
            destination = .project(project.id)
            showJobs = false
        } label: {
            Label(project.name, systemImage: "folder").frame(minHeight: 44)
        }
        .accessibilityIdentifier("bot.work.project.\(project.id)")
    }

    private func followSelection() {
        defer { destination = nil }
        guard teamId == store.selectedTeam?.id else { return }
        switch destination {
        case .job(let id):
            if let job = store.historyById[id], store.botOwners[id] == botId { openJob(id, job.displayTitle) }
        case .project(let id):
            if project(id) != nil { home?.projectsRoute = .project(id) }
        case nil: break
        }
    }
}
