import SwiftUI

/// Dedicated native Control Tower screen reachable from the Atalhos drawer ("Torre") and Berga.
/// Reuses `MexericaBergaStore` & `MexericaBergaAPI` over `/teams/:teamId/berga/tower`.
struct MexericaTowerView: View {
    let token: String
    let teamId: String
    let openSession: (String) -> Void
    let onClose: () -> Void

    @State private var berga = MexericaBergaStore()
    @State private var loaded = false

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
                }
            }
            .task(id: teamId) {
                berga.use(MexericaBergaAPI(token: token, teamId: teamId), scope: "\(teamId)\u{0}\(token)")
                await berga.refresh()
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
                // Hero header card for Berga + live summary counts
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 12) {
                        Image("mexeriquinha-berga")
                            .resizable()
                            .scaledToFit()
                            .frame(width: 44, height: 44)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: bergaName)
                                .font(.headline)
                                .foregroundStyle(Theme.heading)
                            Text(summaryLine)
                                .font(.footnote)
                                .foregroundStyle(berga.waiting.count > 0 ? Theme.attention : Theme.muted)
                        }
                        Spacer(minLength: 0)
                    }
                    Button {
                        Task {
                            let locale = Locale.current.identifier.replacingOccurrences(of: "_", with: "-")
                            if let sessionId = await berga.open(locale: locale) {
                                onClose()
                                openSession(sessionId)
                            }
                        }
                    } label: {
                        HStack(spacing: 8) {
                            if berga.opening { ProgressView().controlSize(.small) }
                            Text("Chat with Berga")
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .prominentButton()
                    .disabled(berga.opening)
                }
                .padding(16)
                .raisedCard(cornerRadius: 16)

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

                if !berga.waiting.requests.isEmpty {
                    sectionTitle("Delegated requests", count: berga.waiting.requests.count)
                    ForEach(berga.waiting.requests) { request in
                        requestCard(request)
                    }
                }

                if !berga.waiting.hasContent {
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
            .padding(16)
        }
        .background(Theme.canvas)
        .refreshable { await berga.refresh() }
    }

    private var summaryLine: String {
        var parts: [String] = []
        if berga.waiting.count > 0 {
            parts.append(String(localized: "\(berga.waiting.count) waiting for you"))
        }
        if !berga.waiting.requests.isEmpty {
            parts.append(String(localized: "\(berga.waiting.requests.count) active"))
        }
        return parts.isEmpty ? String(localized: "Delegates work to your agents") : parts.joined(separator: " · ")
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

    private func requestCard(_ request: BergaRequest) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(request.title.isEmpty ? String(localized: "Untitled") : request.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                    .lineLimit(2)
                Spacer(minLength: 8)
                Text("\(request.done)/\(request.total)")
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Theme.sunken, in: Capsule())
            }
            HStack(spacing: 8) {
                if request.allows(.pause) {
                    Button("Pause next steps") {
                        Task { await berga.change(request, action: .pause) }
                    }
                    .prominentButton()
                }
                if request.allows(.resume) {
                    Button("Resume request") {
                        Task { await berga.change(request, action: .resume) }
                    }
                    .prominentButton()
                }
                if request.allows(.stop) {
                    Button("Stop", role: .destructive) {
                        Task { await berga.change(request, action: .stop) }
                    }
                    .font(.callout.weight(.medium))
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .foregroundStyle(Theme.danger)
                    .background(Theme.sunken, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .buttonStyle(.plain)
                }
            }
            .disabled(berga.changing)
        }
        .padding(14)
        .raisedCard(cornerRadius: 14)
    }
}
