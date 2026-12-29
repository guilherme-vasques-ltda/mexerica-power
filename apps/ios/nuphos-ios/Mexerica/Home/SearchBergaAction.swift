import SwiftUI

/// Carries the search query to the private Berga composer for review.
struct SearchBergaAction: View {
    @Binding var query: String
    @Binding var filter: HomeSearch.Filter
    let openBerga: (String, String) -> Void
    @Environment(AuthSession.self) private var auth
    @Environment(AgentStore.self) private var store
    @Environment(MexericaHome.self) private var home
    @State private var bergaRequest: BergaRequest?
    @State private var bergaConfirmation: BergaConfirmation?
    @State private var confirmAppend = false

    private struct BergaRequest: Equatable {
        let id = UUID()
        let query: String
        let team: String
        let workspace: Int
        let account: String
        let login: Int
    }

    private struct BergaConfirmation {
        let request: BergaRequest
        let session: String
    }

    var body: some View {
        button
            .task(id: bergaRequest) {
                if let request = bergaRequest { await prepareBerga(request) }
            }
            .onChange(of: query) { _, _ in cancelBerga() }
            .onChange(of: filter) { _, _ in cancelBerga() }
            .onChange(of: store.workspaceScope) { _, _ in cancelBerga() }
            .onChange(of: auth.generation) { _, _ in cancelBerga() }
            .alert("Add search to your draft?", isPresented: $confirmAppend, presenting: bergaConfirmation) { confirmation in
                Button("Cancel", role: .cancel) { cancelBerga() }
                Button("Add to draft") { finishBerga(confirmation) }
            }
    }

    @ViewBuilder
    private var button: some View {
        let text = HomeSearch.normalized(query)
        if filter == .all, text.count >= 2, home.berga.enabled {
            Button {
                guard bergaRequest == nil, !home.berga.opening, let team = store.selectedTeam?.id,
                      let account = auth.user?.id else { return }
                bergaRequest = BergaRequest(query: text, team: team, workspace: store.workspaceScope,
                                            account: account, login: auth.generation)
            } label: {
                HStack(spacing: 8) {
                    if bergaRequest != nil { ProgressView().controlSize(.small) }
                    Text("Ask Berga")
                }
                .frame(minHeight: 44)
            }
            .buttonStyle(.plain)
            .foregroundStyle(Theme.link)
            .disabled(bergaRequest != nil || home.berga.opening)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20)
            .accessibilityIdentifier("search.berga")
        }
    }

    private func isCurrent(_ request: BergaRequest) -> Bool {
        bergaRequest == request && home.searchOpen && filter == .all &&
            request.query == HomeSearch.normalized(query) &&
            store.selectedTeam?.id == request.team && store.workspaceScope == request.workspace &&
            auth.user?.id == request.account && auth.generation == request.login &&
            auth.token == store.token && auth.aiConsentAccepted
    }

    private func prepareBerga(_ request: BergaRequest) async {
        defer {
            if bergaRequest == request, !confirmAppend { cancelBerga() }
        }
        guard !Task.isCancelled, isCurrent(request) else { return }
        home.berga.follow(token: store.token, teamId: request.team)
        guard home.berga.enabled,
              let session = await home.berga.open(locale: Locale.current.identifier(.bcp47)),
              !Task.isCancelled, isCurrent(request), home.berga.enabled else { return }

        let confirmation = BergaConfirmation(request: request, session: session)
        let draft = bergaDraft(confirmation)
        let question = bergaQuestion(request)
        if !draft.isEmpty, HomeSearch.addingBergaQuestion(question, to: draft) != draft {
            bergaConfirmation = confirmation
            confirmAppend = true
        } else {
            finishBerga(confirmation)
        }
    }

    private func finishBerga(_ confirmation: BergaConfirmation) {
        let request = confirmation.request
        guard isCurrent(request), home.berga.enabled else { cancelBerga(); return }
        let draft = bergaDraft(confirmation)
        let next = HomeSearch.addingBergaQuestion(bergaQuestion(request), to: draft)
        if next != draft {
            ComposerDrafts.set(next, team: request.team, session: confirmation.session, identity: store.token)
        }
        cancelBerga()
        openBerga(confirmation.session, request.query)
    }

    private func bergaQuestion(_ request: BergaRequest) -> String {
        String(localized: "Find this for me: \(request.query)")
    }

    private func bergaDraft(_ confirmation: BergaConfirmation) -> String {
        ComposerDrafts.text(team: confirmation.request.team, session: confirmation.session, identity: store.token)
    }

    private func cancelBerga() {
        bergaRequest = nil
        bergaConfirmation = nil
        confirmAppend = false
    }
}
