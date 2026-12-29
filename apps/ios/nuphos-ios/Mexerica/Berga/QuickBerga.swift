import SwiftUI

/// Both entry points share Berga's transcript, including a turn sent just before closing the sheet.
@MainActor @Observable
final class QuickBerga {
    struct Request: Identifiable {
        let id = UUID()
        let owner: ObjectIdentifier
        let team: String
        let origin: String
    }

    var request: Request?
    @ObservationIgnored private weak var owner: AgentStore?
    @ObservationIgnored private var cached: ChatSession?

    func present(from origin: String, in store: AgentStore) {
        guard let team = store.selectedTeam?.id else { return }
        request = Request(owner: ObjectIdentifier(store), team: team, origin: origin)
    }

    func session(for id: String, in store: AgentStore) -> ChatSession {
        if owner === store, let cached, cached.teamId == store.selectedTeam?.id, cached.sessionId == id,
           !cached.isArchived, cached.loadError == nil {
            if cached.loaded { Task { await cached.revalidate() } }
            return cached
        }
        let session = store.session(sessionId: id, title: bergaName)
        owner = store
        cached = session
        return session
    }

    func reset() {
        request = nil
        cached = nil
        owner = nil
    }
}

extension View {
    func quickBerga(_ quick: QuickBerga, current: String?) -> some View {
        modifier(QuickBergaPresentation(quick: quick, current: current))
    }
}

private struct QuickBergaPresentation: ViewModifier {
    @Bindable var quick: QuickBerga
    let current: String?
    @Environment(AgentStore.self) private var store: AgentStore?
    @Environment(MexericaHome.self) private var home

    func body(content: Content) -> some View {
        content
            .sheet(item: $quick.request) { request in
                if let store, request.owner == ObjectIdentifier(store),
                   request.team == store.selectedTeam?.id, request.origin == current, home.berga.enabled {
                    QuickBergaChat(quick: quick, request: request)
                        .environment(store)
                        .environment(home)
                        .presentationDetents([.medium, .large])
                        .presentationDragIndicator(.visible)
                }
            }
            .onChange(of: store?.selectedTeam?.id) { _, _ in quick.reset() }
            .onChange(of: store.map(ObjectIdentifier.init)) { _, _ in quick.reset() }
            .onChange(of: home.berga.enabled) { _, enabled in if !enabled { quick.reset() } }
            .onChange(of: current) { _, _ in quick.request = nil }
            // Let Home present the destination selected in Berga's activity or options.
            .onChange(of: home.berga.requestsOpen) { _, opened in if opened { quick.request = nil } }
            .onChange(of: home.projectsRoute) { _, route in if route != nil { quick.request = nil } }
    }
}

private struct QuickBergaChat: View {
    let quick: QuickBerga
    let request: QuickBerga.Request
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dismiss) private var dismiss
    @State private var chat: ChatSession?
    @State private var reader = UUID()

    var body: some View {
        NavigationStack {
            Group {
                if let chat, chat.teamId == store.selectedTeam?.id, chat.sessionId == home.berga.chatId {
                    ConversationView(session: chat, onArchived: { dismiss() }, sourcePage: HomePage.berga.rawValue)
                        .task(id: scenePhase) {
                            guard scenePhase == .active else { return }
                            // This poll belongs to the sheet. AgentStore.follow stays with the underlying chat.
                            store.unread.setReading(true, reader: reader, team: chat.teamId, session: chat.sessionId)
                            defer {
                                store.unread.setReading(false, reader: reader, team: chat.teamId, session: chat.sessionId)
                                chat.leave()
                            }
                            await chat.pollWhileIdle()
                        }
                } else {
                    ProgressView("Loading…").tint(Theme.brandAccent)
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { LucideIcon("x") }
                        .accessibilityLabel("Close")
                        .accessibilityIdentifier("berga.quick.close")
                }
            }
        }
        .task {
            guard request.team == store.selectedTeam?.id, home.berga.enabled else { dismiss(); return }
            let id = await home.berga.open(locale: Locale.current.identifier(.bcp47))
            guard !Task.isCancelled, request.id == quick.request?.id else { return }
            guard let id, id != request.origin, request.team == store.selectedTeam?.id,
                  request.owner == ObjectIdentifier(store), home.berga.enabled else { dismiss(); return }
            chat = quick.session(for: id, in: store)
        }
    }
}
