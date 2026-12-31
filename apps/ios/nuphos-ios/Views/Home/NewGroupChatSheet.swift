// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// "+" → New Group Chat, as Desktop's dialog: a name and who is in it, and nothing
/// exists until Create. Picking nobody is fine; people and Bots join later from Members.
/// It stays open, with the name and picks, when the chat could not be made.
struct NewGroupChatSheet: View {
    let created: (ChannelSession) -> Void
    @Environment(AgentStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var members: [TeamMember]?
    @State private var picked: Set<String> = []
    @State private var search = ""
    @State private var creating = false
    @State private var failure: String?
    @State private var membersFailed = false
    @State private var chat: ChannelSession?
    @State private var missing: Set<String>?
    @State private var showSummary = false
    @State private var chosenBots = Set<String>()
    @State private var labels: [String: String] = [:]

    @State private var directory: [TeamDirectoryMember] = []
    @State private var guest: TeammateBot?
    @State private var confirmedGuests = Set<String>()
    private var guests: [TeammateBot] { directory.teammateBots(viewerId: store.userId, notIn: []) }

    private var incompatible: Bool {
        let chosen = store.bots.filter { picked.contains($0.sessionId) }
        let reserved = guests.contains { confirmedGuests.contains($0.id) && $0.reserved }
        return chosen.count + confirmedGuests.count > 1 && (reserved || chosen.contains { $0.reservedFromBots == true })
    }

    private var loadError: String {
        let name = String(localized: "Team members")
        return String(localized: "Couldn't load \(name)")
    }

    private var summary: String {
        guard let missing else { return loadError }
        let names = missing.compactMap { labels[$0] }.sorted()
        return ([String(localized: "Joined") + " · \(picked.count - missing.count)/\(picked.count)",
                 String(localized: "Missing members")] + names).joined(separator: "\n")
    }

    /// The viewer's own Bots: guests appear separately.
    private var bots: [AgentConversation] {
        let query = search.trimmingCharacters(in: .whitespaces)
        return store.bots.addable(to: []).filter { query.isEmpty || $0.displayTitle.localizedCaseInsensitiveContains(query) }
    }
    private var nobody: Bool {
        guests.isEmpty && store.bots.addable(to: []).isEmpty && members?.contains { $0.id != store.userId && !$0.isRemoved } == false
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Name (optional)", text: $name)
                        // Counted in UTF-16, as the server and Desktop count; whole characters go.
                        .onChange(of: name) { while name.utf16.count > 200 { name.removeLast() } }
                } footer: {
                    Text("Without a name, the chat is called by the people in it.")
                }
                if incompatible { Text("A reserved Bot cannot share a group with other Bots.").foregroundStyle(Theme.attention) }
                if nobody {
                    ContentUnavailableView {
                        Label { Text("It’s just you for now") } icon: { Image("lucide-users").renderingMode(.template) }
                    } description: {
                        Text("No one else is in \(store.selectedTeam?.name ?? "") and you have no Bots yet. Create the chat now and add people or Bots later from Members.")
                    }
                    .listRowBackground(Color.clear)
                } else {
                    if !bots.isEmpty {
                        Section {
                            ForEach(bots) { bot in
                                Button { toggle(bot.sessionId) } label: {
                                    HStack(spacing: 12) {
                                        AgentAvatar(agentId: bot.sessionId, runtime: bot.agentRuntime, size: 28)
                                        Text(bot.displayTitle).foregroundStyle(Theme.heading).lineLimit(1)
                                        Spacer(minLength: 8)
                                        PickMark(on: picked.contains(bot.sessionId))
                                    }
                                }
                                .accessibilityAddTraits(picked.contains(bot.sessionId) ? .isSelected : [])
                            }
                        } header: {
                            Text("Your Bots")
                        } footer: {
                            Text("Adding your Bot lets everyone here talk to it. Anything that needs approval still waits for you in its own chat.")
                        }
                    }
                    let matches = guests.filter { $0.matches(search) }
                    if !matches.isEmpty {
                        Section {
                            ForEach(matches) { bot in
                                Button {
                                    if confirmedGuests.remove(bot.id) != nil { picked.remove(bot.id) }
                                    else { guest = bot }
                                } label: {
                                    HStack {
                                        AgentAvatar(agentId: bot.id, runtime: nil, size: 28)
                                        Text(bot.name).foregroundStyle(Theme.heading)
                                        Spacer()
                                        PickMark(on: confirmedGuests.contains(bot.id))
                                    }
                                }
                                .accessibilityAddTraits(confirmedGuests.contains(bot.id) ? .isSelected : [])
                            }
                        }
                    }
                    Section {
                        if membersFailed {
                            Text(loadError)
                            Button("Try again") { Task { await loadMembers() } }
                        } else if let members {
                            InviteRows(members: members, joined: Set([store.userId].compactMap { $0 }), search: search, pending: nil, picked: picked) {
                                toggle($0.id)
                            }
                        } else {
                            ProgressView().frame(maxWidth: .infinity)
                        }
                    } header: {
                        if let team = store.selectedTeam { Text(team.name) }
                    }
                }
            }
            .disabled(creating)
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search teammates and Bots")
            .navigationTitle("New Group Chat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(creating) }
                ToolbarItem(placement: .confirmationAction) {
                    if creating { ProgressView() } else { Button("Create", action: create).disabled(incompatible) }
                }
            }
            .alert("Couldn’t create the group chat", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("\(failure ?? "") Nothing was created; your name and picks are kept, so you can try again.")
            }
            .alert("Members", isPresented: $showSummary) {
                Button("Try again", action: create)
                Button("Open") { if let chat { finish(chat) } }
            } message: { Text(summary) }
            .guestAlert($guest) { bot in
                guard !creating, guests.contains(bot) else { return }
                confirmedGuests.insert(bot.id)
                picked.insert(bot.id)
            }
            .task(id: store.selectedTeam?.id) {
                guard let team = store.selectedTeam?.id else { return }
                let rows = try? await AgentChatAPI.teamDirectory(token: store.token, teamId: team)
                guard team == store.selectedTeam?.id, !Task.isCancelled else { return }
                directory = rows ?? []
            }
            .task(id: store.selectedTeam?.id) { await loadMembers() }
            .onChange(of: store.selectedTeam?.id) { dismiss() }
        }
        // Gone mid-create, the chat it makes would open after some later sheet instead.
        .interactiveDismissDisabled(creating)
        .presentationDetents([.large])
        .presentationSizing(.form)
    }

    private func toggle(_ id: String) {
        if picked.remove(id) == nil { picked.insert(id) }
    }

    private func loadMembers() async {
        guard let team = store.selectedTeam?.id else { return }
        membersFailed = false
        do {
            let rows = try await NuphosAPI.teamMembers(token: store.token, teamId: team, includeRemoved: false)
            guard team == store.selectedTeam?.id, !Task.isCancelled else { return }
            members = rows
        } catch {
            if team == store.selectedTeam?.id && !Task.isCancelled { membersFailed = true }
        }
    }

    private func finish(_ chat: ChannelSession) {
        guard store.selectedTeam?.id == chat.teamId else { dismiss(); return }
        created(chat)
        dismiss()
    }

    private func create() {
        guard !creating, chat != nil || !incompatible else { return }
        creating = true
        Task {
            defer { creating = false }
            let retry = chat != nil
            do {
                if chat == nil {
                    let bots = store.bots.filter { picked.contains($0.sessionId) }
                    chosenBots = Set(bots.map(\.sessionId))
                    chosenBots.formUnion(confirmedGuests)
                    for guest in guests where confirmedGuests.contains(guest.id) { labels[guest.id] = guest.name }
                    for bot in bots { labels[bot.sessionId] = bot.displayTitle }
                    for member in members ?? [] { labels[member.id] = member.displayName }
                    chat = try await store.createGroupChat(title: name.trimmingCharacters(in: .whitespacesAndNewlines))
                }
                guard let chat, store.selectedTeam?.id == chat.teamId else { dismiss(); return }
                missing = try? await chat.addGroupSelection(people: picked.subtracting(chosenBots), bots: chosenBots, confirmedGuests: confirmedGuests, retry: retry)
                await store.loadChannels()
                guard store.selectedTeam?.id == chat.teamId else { dismiss(); return }
                if missing?.isEmpty == true { finish(chat) } else { showSummary = true }
            } catch {
                failure = error.localizedDescription
            }
        }
    }
}

extension View {
    func guestAlert(_ guest: Binding<TeammateBot?>, confirm: @escaping (TeammateBot) -> Void) -> some View {
        alert(guest.wrappedValue?.name ?? "", isPresented: Binding(
            get: { guest.wrappedValue != nil }, set: { if !$0 { guest.wrappedValue = nil } }
        ), presenting: guest.wrappedValue) { bot in
            Button("Add Bot") { confirm(bot) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("The Agent’s owner can read what is posted in this chat while the Agent is in it. Here it only replies and reacts, without its owner’s accounts, files or tools.")
        }
    }
}
