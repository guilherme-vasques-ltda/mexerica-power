import SwiftUI

/// Expanding changes only the panel width, retaining the loaded pages, actions and scroll position.
struct BergaTowerPanel: View {
    let token: String
    let teamId: String
    let openSession: (String) -> Void
    let close: () -> Void
    @State private var expanded = false

    var body: some View {
        QuickPanel(edge: .trailing, expanded: expanded, close: close) {
            MexericaTowerView(token: token, teamId: teamId, openSession: openSession,
                              onClose: close, expansion: $expanded)
        }
    }
}

/// Dedicated native Control Tower screen reachable from the Atalhos drawer ("Torre") and Berga.
/// Reuses `MexericaBergaStore`, `BergaRequestCard` (with Stop/Resume confirmations), and
/// `.mexericaBerga` overlays (specialist creation confirmation, failures and notices).
struct MexericaTowerView: View {
    let token: String
    let teamId: String
    let openSession: (String) -> Void
    let onClose: () -> Void
    var expansion: Binding<Bool>? = nil
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var berga = MexericaBergaStore()
    @State private var notices = BergaNoticesModel()
    @State private var loaded = false
    @State private var refreshing = false

    var body: some View {
        NavigationStack {
            Group {
                if !loaded {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Loading Control Tower…")
                            .font(.subheadline)
                            .foregroundStyle(Theme.muted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)
                } else if !berga.enabled && berga.lastReadFailed {
                    loadError
                } else if !berga.enabled {
                    VStack(spacing: 14) {
                        MexericaIcon("tower", size: 36)
                            .foregroundStyle(Theme.muted)
                        Text("Control Tower not available yet")
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("This workspace doesn't have Berga's Control Tower turned on yet.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Theme.canvas)
                } else {
                    towerBody
                }
            }
            .navigationTitle("Control Tower")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(action: onClose) {
                        MexericaIcon("x", size: 17)
                            .foregroundStyle(Theme.heading)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Close")
                    .accessibilityIdentifier("tower.close")
                }
                if let expansion, !expansion.wrappedValue {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            withAnimation(reduceMotion ? nil : .snappy(duration: 0.22)) { expansion.wrappedValue = true }
                        } label: {
                            Image(systemName: "arrow.up.left.and.arrow.down.right")
                                .font(.body.weight(.medium))
                                .foregroundStyle(Theme.heading)
                                .frame(minWidth: 44, minHeight: 44)
                        }
                        .accessibilityLabel("Open full screen")
                        .accessibilityIdentifier("tower.expand")
                    }
                } else if loaded && berga.enabled {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button {
                            Task {
                                refreshing = true
                                await refresh()
                                refreshing = false
                            }
                        } label: {
                            if refreshing {
                                ProgressView().controlSize(.small).frame(width: 44, height: 44)
                            } else {
                                Image(systemName: "arrow.clockwise")
                                    .font(.system(size: 15, weight: .medium))
                                    .foregroundStyle(Theme.heading)
                                    .frame(width: 44, height: 44)
                            }
                        }
                        .disabled(refreshing)
                        .accessibilityLabel("Refresh")
                        .accessibilityIdentifier("tower.refresh")
                    }
                }
            }
            .task(id: teamId) {
                loaded = false
                berga.use(MexericaBergaAPI(token: token, teamId: teamId), scope: "\(teamId)\u{0}\(token)")
                await berga.refresh()
                notices.use(scope: "\(teamId)\u{0}\(token)", BergaNoticesAPI.send(token: token, teamId: teamId))
                if berga.enabled { await notices.refresh() }
                loaded = true
            }
            .mexericaBerga(berga) { sessionId in
                onClose()
                openSession(sessionId)
            }
        }
    }

    private var towerBody: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                bergaSummary

                if berga.lastReadFailed && berga.waiting.hasContent {
                    HStack(spacing: 10) {
                        Text("Couldn't refresh Control Tower. Showing the last loaded items.")
                            .font(.footnote)
                            .foregroundStyle(Theme.attention)
                        Spacer(minLength: 4)
                        Button("Try again") { Task { await berga.refresh() } }
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Theme.link)
                    }
                    .padding(12)
                    .raisedCard(cornerRadius: 12)
                }

                if !berga.waiting.proposals.isEmpty {
                    sectionTitle("Proposals", count: berga.waiting.proposals.count)
                    ForEach(berga.waiting.proposals) { proposal in
                        proposalCard(proposal)
                    }
                }

                if !berga.waiting.attention.isEmpty {
                    sectionTitle("Needs you", count: berga.waiting.attention.count)
                    ForEach(berga.waiting.attention) { item in
                        Button {
                            onClose()
                            openSession(item.sessionId)
                        } label: {
                            HStack(spacing: 12) {
                                Circle()
                                    .fill(Theme.attention)
                                    .frame(width: 8, height: 8)
                                Text(item.title.isEmpty ? String(localized: "Untitled") : item.title)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Theme.heading)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                                Spacer(minLength: 8)
                                Text("Open")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(Theme.link)
                            }
                            .padding(14)
                            .frame(minHeight: 54)
                            .raisedCard(cornerRadius: 14)
                        }
                        .buttonStyle(.plain)
                    }
                }

                BergaNoticesSection(model: notices, followUps: BergaFollowUps(token: token, teamId: teamId), openSession: { sessionId in
                    onClose()
                    openSession(sessionId)
                }) { title, count in sectionTitle(title, count: count) }

                if !berga.waiting.requests.isEmpty {
                    sectionTitle("Delegated requests", count: berga.waiting.requests.count)
                    ForEach(berga.waiting.requests) { request in
                        let work = berga.waiting.activity?.work.first { $0.id == request.id }
                        BergaRequestCard(request: request, berga: berga, work: work) { id in
                            onClose()
                            openSession(id)
                        }
                        .padding(14)
                        .raisedCard(cornerRadius: 14)
                    }
                }

                if berga.waiting.hasMore {
                    Button("Load more") {
                        Task {
                            refreshing = true
                            await berga.loadMore()
                            refreshing = false
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .disabled(refreshing || berga.changing)
                }

                if berga.lastReadFailed && !berga.waiting.hasContent {
                    loadError
                } else if !berga.waiting.hasContent && !berga.waiting.hasMore && notices.notices?.items.isEmpty != false {
                    VStack(spacing: 10) {
                        MexericaIcon("tower", size: 32)
                            .foregroundStyle(Theme.muted)
                        Text("All clear")
                            .font(.headline)
                            .foregroundStyle(Theme.heading)
                        Text("No delegated requests or approvals waiting for you right now.")
                            .font(.subheadline)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                    }
                    .padding(28)
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(expansion?.wrappedValue == false ? 12 : 16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(expansion == nil ? Theme.canvas : Theme.surface)
        .refreshable { await refresh() }
    }

    private var bergaSummary: some View {
        Button {
            Task {
                let locale = Locale.current.identifier.replacingOccurrences(of: "_", with: "-")
                if let sessionId = await berga.open(locale: locale) {
                    onClose()
                    openSession(sessionId)
                }
            }
        } label: {
            HStack(spacing: 10) {
                Image("mexeriquinha-berga")
                    .resizable().scaledToFit().frame(width: 34, height: 34)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: bergaName).font(.body.weight(.semibold)).foregroundStyle(Theme.heading)
                    Text(summaryLine).font(.footnote)
                        .foregroundStyle(berga.waiting.count > 0 ? Theme.attention : Theme.muted)
                }
                Spacer(minLength: 0)
                if berga.opening { ProgressView().controlSize(.small) }
                else { MexericaIcon("chat", size: 18).foregroundStyle(Theme.brandAccent) }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Chat with Berga")
        .accessibilityValue(Text(verbatim: summaryLine))
        .disabled(berga.opening)
    }

    private func refresh() async {
        async let tower: Void = berga.refresh()
        async let mine: Void = notices.refresh()
        _ = await (tower, mine)
    }

    private var loadError: some View {
        VStack(spacing: 12) {
            MexericaIcon("tower", size: 32)
                .foregroundStyle(Theme.muted)
            Text("Couldn't load Control Tower.")
                .font(.headline)
                .foregroundStyle(Theme.heading)
            Button("Try again") { Task { await berga.refresh() } }
                .prominentButton()
        }
        .padding(28)
        .frame(maxWidth: .infinity)
    }

    private var summaryLine: String {
        var parts: [String] = []
        if berga.waiting.count > 0 {
            parts.append(String(localized: "\(berga.waiting.count) waiting for you"))
        }
        if !berga.waiting.requests.isEmpty {
            parts.append(String(localized: "\(berga.waiting.requests.count) active"))
        }
        return parts.isEmpty ? String(localized: "Delegates work to your Bots") : parts.joined(separator: " · ")
    }

    private func sectionTitle(_ title: LocalizedStringKey, count: Int) -> some View {
        HStack(spacing: 6) {
            Text(title)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.muted)
            Text(count, format: .number)
                .font(.caption2.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.muted)
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(Theme.sunken, in: Capsule())
        }
        .padding(.horizontal, 4)
    }

    private func proposalCard(_ proposal: BergaProposal) -> some View {
        let busy = berga.answering != nil
        return VStack(alignment: .leading, spacing: 6) {
            Text(proposal.handoff ? LocalizedStringKey("Handoff between Bots") : LocalizedStringKey("New specialist"))
                .font(.caption.weight(.medium))
                .foregroundStyle(Theme.muted)
            Text(proposal.handoff ? String(localized: "Pass to \(proposal.name)") : proposal.name)
                .font(.headline)
                .foregroundStyle(Theme.heading)
            if !proposal.role.isEmpty {
                Text(proposal.role)
                    .font(.subheadline)
                    .foregroundStyle(Theme.body)
            }
            HStack(spacing: 10) {
                Button {
                    Task { await berga.answer(proposal, accept: false) }
                } label: {
                    Text("Not now")
                        .font(.callout.weight(.medium))
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .foregroundStyle(Theme.heading)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .buttonStyle(.plain)
                Button {
                    if proposal.handoff {
                        Task { await berga.answer(proposal, accept: true) }
                    } else {
                        berga.confirming = proposal
                    }
                } label: {
                    Text(proposal.handoff ? String(localized: "Approve handoff") : String(localized: "Create without connections"))
                        .frame(maxWidth: .infinity)
                }
                .prominentButton()
            }
            .disabled(busy)
            .padding(.top, 4)
            if let origin = proposal.originSessionId {
                Button("Open origin conversation") {
                    onClose()
                    openSession(origin)
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(Theme.link)
                .padding(.top, 2)
            }
        }
        .padding(14)
        .raisedCard(cornerRadius: 14)
    }
}
