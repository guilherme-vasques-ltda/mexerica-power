import SwiftUI

/// The name people see for Berga, never translated.
let bergaName = "Berga"
private let bergaFace = "mexeriquinha-berga"

private func waitingText(_ count: Int) -> String {
    count == 1
        ? String(localized: "1 request waiting for your decision")
        : String(localized: "\(count) requests waiting for your decision")
}

/// Berga over the Bots: the brand's orange in light, graphite in dark. Open, it greets and offers to
/// be asked; closed, it is one line. Tapping opens the person's conversation; the count opens what
/// waits on their decision.
struct MexericaBergaRow: View {
    let berga: MexericaBergaStore
    let open: () -> Void
    @AppStorage("mexerica.berga.expanded") private var expanded = true
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var support: String {
        if berga.waiting.count > 0 { return waitingText(berga.waiting.count) }
        return berga.needsComputer ? String(localized: "Needs a computer to chat") : String(localized: "Delegates work to your Bots")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                if expanded { greeting } else { ask }
                requests
                Button {
                    withAnimation(reduceMotion ? nil : .snappy(duration: 0.22)) { expanded.toggle() }
                } label: {
                    MexericaIcon("chev-d", size: 18)
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(expanded ? "Collapse Berga" : "Expand Berga")
                .accessibilityIdentifier("berga.toggle")
            }
            if expanded { ask }
        }
        .foregroundStyle(Theme.bergaInk)
        .padding(.leading, 12)
        .padding(.trailing, expanded ? 12 : 4)
        .padding(.vertical, expanded ? 12 : 6)
        .background(Theme.bergaCard, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Theme.hairline, lineWidth: 0.75))
    }

    private var face: some View {
        Image(bergaFace).resizable().scaledToFit().frame(width: expanded ? 56 : 36, height: expanded ? 56 : 36)
    }

    private var greeting: some View {
        HStack(spacing: 12) {
            face
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: bergaName).font(.subheadline.weight(.medium))
                Text("What do you need today?")
                    .font(.headline)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }

    /// Reads as a field, and opens the conversation where the message is written.
    private var ask: some View {
        Button(action: open) {
            HStack(spacing: 10) {
                if !expanded { face }
                Text("Ask Berga").font(.body)
                Spacer(minLength: 0)
                if berga.opening { ProgressView().controlSize(.small).tint(expanded ? Theme.muted : Theme.bergaInk) }
            }
            .foregroundStyle(expanded ? Theme.muted : Theme.bergaInk)
            .padding(.horizontal, expanded ? 14 : 0)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background {
                if expanded { RoundedRectangle(cornerRadius: 12).fill(Theme.surface) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(berga.opening)
        .accessibilityLabel(Text("Chat with Berga"))
        .accessibilityValue(Text(support))
        .accessibilityIdentifier("berga.row")
    }

    @ViewBuilder
    private var requests: some View {
        let pending = berga.waiting.count
        if pending > 0 {
            Button { berga.requestsOpen = true } label: {
                Text(pending > 99 ? "99+" : "\(pending)")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.bergaCard)
                    .padding(.horizontal, 7)
                    .frame(minWidth: 24, minHeight: 24)
                    .background(Capsule().fill(Theme.bergaInk))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(support))
            .accessibilityIdentifier("berga.count")
        } else if !berga.waiting.requests.isEmpty {
            Button("Requests") { berga.requestsOpen = true }
                .buttonStyle(.plain)
                .font(.subheadline.weight(.medium))
                .frame(minHeight: 44)
                .accessibilityIdentifier("berga.orders")
        }
    }
}

/// The proposals to approve or decline, then the work that needs the person, each opening its conversation.
struct MexericaBergaRequests: View {
    let berga: MexericaBergaStore
    let openSession: (String) -> Void

    var body: some View {
        NavigationStack {
            List {
                if !berga.waiting.proposals.isEmpty {
                    Section("Proposals") {
                        ForEach(berga.waiting.proposals) { proposal in proposalCard(proposal) }
                    }
                }
                if !berga.waiting.attention.isEmpty {
                    Section("Needs you") {
                        ForEach(berga.waiting.attention) { item in
                            Button { openSession(item.sessionId) } label: {
                                HStack {
                                    Text(item.title.isEmpty ? String(localized: "Untitled") : item.title)
                                        .foregroundStyle(Theme.heading)
                                        .lineLimit(2)
                                    Spacer()
                                    Text("Open").fontWeight(.semibold).foregroundStyle(Theme.link)
                                }
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("berga.attention.\(item.id)")
                        }
                    }
                }
                if !berga.waiting.requests.isEmpty {
                    Section("Delegated requests") {
                        ForEach(berga.waiting.requests) { request in
                            BergaRequestCard(request: request, berga: berga)
                        }
                    }
                }
            }
            .navigationTitle(Text(verbatim: bergaName))
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .top) {
                if berga.waiting.count > 0 {
                    Text(waitingText(berga.waiting.count))
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 4)
                }
            }
        }
    }

    @ViewBuilder
    private func proposalCard(_ proposal: BergaProposal) -> some View {
        let busy = berga.answering != nil
        VStack(alignment: .leading, spacing: 4) {
            Text(proposal.handoff ? LocalizedStringKey("Handoff between Bots") : LocalizedStringKey("New specialist"))
                .font(.caption)
                .foregroundStyle(Theme.muted)
            Text(proposal.handoff ? String(localized: "Pass to \(proposal.name)") : proposal.name)
                .font(.headline)
                .foregroundStyle(Theme.heading)
            if !proposal.role.isEmpty {
                Text(proposal.role).font(.subheadline).foregroundStyle(Theme.body)
            }
            HStack(spacing: 8) {
                Button(proposal.handoff ? String(localized: "Approve handoff") : String(localized: "Create without connections")) {
                    if proposal.handoff { Task { await berga.answer(proposal, accept: true) } } else { berga.confirming = proposal }
                }
                .prominentButton()
                .accessibilityIdentifier("berga.approve.\(proposal.id)")
                Button { Task { await berga.answer(proposal, accept: false) } } label: {
                    Text("Not now")
                        .font(.callout.weight(.medium))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 48)
                        .foregroundStyle(Theme.heading)
                        .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("berga.decline.\(proposal.id)")
            }
            .disabled(busy)
            .padding(.top, 6)
            if let origin = proposal.originSessionId {
                Button("Open origin conversation") { openSession(origin) }
                    .buttonStyle(.borderless)
                    .font(.subheadline)
            }
        }
        .padding(.vertical, 6)
    }
}

struct BergaRequestCard: View {
    let request: BergaRequest
    let berga: MexericaBergaStore
    @State private var confirming: BergaAction?

    private var title: String { request.title.isEmpty ? String(localized: "Untitled") : request.title }

    private var status: String {
        switch request.state {
        case .running: String(localized: "In progress")
        case .pausing: String(localized: "Pausing")
        case .paused: String(localized: "Paused")
        }
    }

    var body: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 8) {
                count("Pending", request.pending)
                count("Starting", request.starting)
                count("Running", request.running)
                count("Waiting", request.waiting)
                count("Status to confirm", request.uncertain)
                switch request.state {
                case .pausing: Text("Next steps are on hold. Steps already dispatched may continue.")
                case .paused:
                    if request.pending > 0 { Text("Progress saved.") } else { Text("Resume to receive the result.") }
                case .running:
                    if request.pending == 0 { Text("All steps have already been dispatched.") }
                }
                if request.allows(.pause) {
                    Button("Pause next steps") { change(.pause) }.prominentButton()
                }
                if request.allows(.resume) {
                    Button("Resume request") { confirming = .resume }.prominentButton()
                }
                Button("Cancel request", role: .destructive) { confirming = .stop }.buttonStyle(.borderless)
            }
            .font(.subheadline)
            .disabled(berga.changing)
            .padding(.vertical, 6)
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: title).font(.headline)
                Text(verbatim: "\(status) · \(String(localized: "Steps")): \(request.done)/\(request.total)")
                    .font(.footnote).foregroundStyle(Theme.muted)
            }
            .frame(minHeight: 44)
        }
        .accessibilityIdentifier("berga.request.\(request.id)")
        .onChange(of: request) { _, _ in confirming = nil }
        .alert(title, isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }), presenting: confirming) { action in
            Button("Back", role: .cancel) { confirming = nil }
            if action == .stop {
                Button("Cancel request", role: .destructive) { change(.stop) }
            } else {
                Button("Resume request") { change(.resume) }
            }
        } message: { action in
            if action == .stop {
                Text("Cancellation is final. Completed work is kept.")
            } else {
                Text("Next steps use each Bot’s current permissions. Resuming does not approve any actions.")
            }
        }
    }

    @ViewBuilder private func count(_ label: LocalizedStringKey, _ number: Int) -> some View {
        if number > 0 {
            HStack { Text(label); Spacer(); Text(verbatim: String(number)).monospacedDigit() }
        }
    }

    private func change(_ action: BergaAction) {
        let target = request
        Task { await berga.change(target, action: action) }
    }
}

/// What Berga shows over the Bots list: what waits on the person, the confirmation, failures and notices.
struct MexericaBergaOverlays: ViewModifier {
    @Bindable var berga: MexericaBergaStore
    let openSession: (String) -> Void
    @Environment(MexericaHome.self) private var home

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $berga.requestsOpen) {
                MexericaBergaRequests(berga: berga) { sessionId in
                    berga.requestsOpen = false
                    openSession(sessionId)
                }
                .presentationDetents([.medium, .large])
                .modifier(failureAlert(inSheet: true))
                .modifier(confirmAlert(inSheet: true))
            }
            .modifier(failureAlert(inSheet: false))
            .modifier(confirmAlert(inSheet: false))
            .onChange(of: berga.notice) { _, notice in
                guard let notice else { return }
                berga.notice = nil
                home.toast = MexericaHome.Toast(text: notice == .handoffApproved
                    ? String(localized: "Handoff approved") : String(localized: "Bot created"), undo: nil)
            }
    }

    private var confirmTitle: String {
        berga.confirming.map { String(localized: "Create \($0.name)?") } ?? ""
    }

    private var confirming: Binding<Bool> {
        Binding(get: { berga.confirming != nil }, set: { if !$0 { berga.confirming = nil } })
    }

    private var failureTitle: String {
        switch berga.failure {
        case .change: String(localized: "Could not update request")
        case .noSlot: String(localized: "No slot available. Still paused. Try again later.")
        case .needsComputer: String(localized: "Berga needs a computer")
        case .answer: String(localized: "Could not answer the proposal")
        case .open, .none: String(localized: "Could not open Berga")
        }
    }

    private func confirmAlert(inSheet: Bool) -> ConfirmProposalAlert {
        ConfirmProposalAlert(berga: berga, title: confirmTitle, active: inSheet == berga.requestsOpen)
    }

    /// A failure while the list of requests is up shows over it; else over the Bots list.
    private func failureAlert(inSheet: Bool) -> FailureAlert {
        FailureAlert(berga: berga, title: failureTitle, active: inSheet == berga.requestsOpen)
    }
}

private struct ConfirmProposalAlert: ViewModifier {
    let berga: MexericaBergaStore
    let title: String
    let active: Bool

    func body(content: Content) -> some View {
        content.alert(
            title,
            isPresented: Binding(get: { active && berga.confirming != nil }, set: { if !$0 { berga.confirming = nil } }),
            presenting: berga.confirming
        ) { proposal in
            Button("Cancel", role: .cancel) { berga.confirming = nil }
            Button("Create Bot") { Task { await berga.answer(proposal, accept: true) } }
        } message: { _ in
            Text("The Bot is created with no connections. You choose what it may reach later, in its settings.")
        }
    }
}

private struct FailureAlert: ViewModifier {
    let berga: MexericaBergaStore
    let title: String
    let active: Bool

    func body(content: Content) -> some View {
        content.alert(title, isPresented: Binding(get: { active && berga.failure != nil }, set: { if !$0 { berga.failure = nil } }),
                      presenting: berga.failure) { _ in
            Button("OK", role: .cancel) { berga.failure = nil }
        } message: { failure in
            switch failure {
            case .change, .noSlot: EmptyView()
            case .needsComputer: Text("Needs a computer to chat")
            case .open(let message), .answer(let message): Text(message)
            }
        }
    }
}

extension View {
    func mexericaBerga(_ berga: MexericaBergaStore, openSession: @escaping (String) -> Void) -> some View {
        modifier(MexericaBergaOverlays(berga: berga, openSession: openSession))
    }
}
