import SwiftUI

/// The "Mexerica Native" tag the Desktop puts on a built-in connector; the same words in every language.
struct MexericaNativeTag: View {
    var body: some View {
        Text(verbatim: "Mexerica Native")
            .font(.system(size: 10, weight: .medium))
            .padding(.horizontal, 4)
            .padding(.vertical, 1)
            .background(Theme.brandText.opacity(0.18), in: RoundedRectangle(cornerRadius: 4))
    }
}

/// An official MCP server as a row of its category: its logo, the tag, its line or state, and what a tap does.
struct MexericaOfficialMcpRow: View {
    let model: MexericaOfficialMcpModel
    let provider: MexericaOfficialMcp.Provider
    /// The accounts of the Mexerica Plugins card or team row this one stands for: its tap leads to them first.
    var older: MexericaCatalogGrid.Card? = nil
    var openOlder: (MexericaCatalogGrid.Card) -> Void = { _ in }

    var body: some View {
        let action = MexericaOfficialMcp.action(provider)
        let state = older.map { MexericaCatalogGrid.state($0.accounts) }
        let summary = action == .connect ? older.flatMap(MexericaCatalogGrid.olderSummary) : nil
        HStack(spacing: 12) {
            officialMcpLogo(provider.known, size: 20)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(verbatim: provider.known.name)
                        .font(.system(size: 15))
                        .foregroundStyle(Theme.heading)
                        .lineLimit(1)
                    MexericaNativeTag()
                }
                if let summary, let state {
                    (Text(verbatim: "● ").foregroundStyle(state.needing > 0 ? Color.red : Color.green) + Text(verbatim: summary))
                        .font(.system(size: 12))
                        .foregroundStyle(state.needing > 0 ? Color.red : Theme.muted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .accessibilityIdentifier("mexericaCatalog.cardState.\(provider.id)")
                } else {
                    Text(verbatim: MexericaOfficialMcp.status(provider))
                        .font(.system(size: 12))
                        .foregroundStyle(action == .reconnect ? Color.red : Theme.muted)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 0)
            if model.busy == provider.id {
                ProgressView().controlSize(.small)
            } else if let label = summary == nil ? label(action) : "Manage" {
                Button(label, action: open)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(model.busy != nil)
                    .accessibilityIdentifier("mexericaOfficialMcp.action.\(provider.id)")
            }
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
        .onTapGesture(perform: open)
        .accessibilityIdentifier("mexericaOfficialMcp.card.\(provider.id)")
    }

    private func open() {
        if let older { openOlder(older) } else { model.opened = provider.id }
    }

    private func label(_ action: MexericaOfficialMcp.Action) -> LocalizedStringKey? {
        switch action {
        case .connect: "Connect"
        case .reconnect: "Sign in again"
        case .manage: "Manage"
        case .unavailable, .computer, .closing: nil
        }
    }
}

/// What the last sign-in or disconnection came to, under the list's search.
struct MexericaOfficialMcpNoticeRow: View {
    let model: MexericaOfficialMcpModel

    var body: some View {
        if let notice = model.notice {
            Text(verbatim: notice.text)
                .font(Theme.Text.caption)
                .foregroundStyle(notice.warning ? Color.red : Theme.muted)
                .accessibilityIdentifier("mexericaOfficialMcp.notice")
        }
    }
}

/// A provider's sheet: its line, the broad permission's explicit acceptance, and Connect, Sign in again or Disconnect.
struct MexericaOfficialMcpSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Bindable var model: MexericaOfficialMcpModel
    @State private var accepted = false
    @State private var copied = false

    var body: some View {
        let provider = model.provider(model.opened)
        NavigationStack {
            List {
                if let provider {
                    let action = MexericaOfficialMcp.action(provider)
                    let signIn = action == .connect || action == .reconnect
                    Section {
                        HStack(spacing: 12) {
                            officialMcpLogo(provider.known, size: 28)
                            MexericaNativeTag()
                        }
                        Text(verbatim: MexericaOfficialMcp.text(provider.id))
                        Text(verbatim: action == .connect
                             ? String(localized: "You sign in on the service's own page. Mexerica never sees your password, and the connection is yours only.")
                             : action == .unavailable ? MexericaOfficialMcp.turnOnHelp(provider.known.name) : MexericaOfficialMcp.status(provider))
                            .font(Theme.Text.caption)
                            .foregroundStyle(Theme.muted)
                            .accessibilityIdentifier("mexericaOfficialMcp.status")
                        if signIn, let step = MexericaOfficialMcp.step(provider.id) {
                            Text(verbatim: step)
                                .accessibilityIdentifier("mexericaOfficialMcp.step")
                        }
                        MexericaOfficialMcpNoticeRow(model: model)
                    }
                    .listRowBackground(Theme.surface)
                    if signIn && provider.broadOnly {
                        Section(String(localized: "Broad permission")) {
                            Text(verbatim: String(localized: "\(provider.known.name) only offers one broad permission. Mexerica limits it to reading on its own side."))
                                .font(Theme.Text.caption)
                            Toggle(String(localized: "I understand and want to continue"), isOn: $accepted)
                                .accessibilityIdentifier("mexericaOfficialMcp.broadAccept")
                        }
                        .listRowBackground(Theme.surface)
                    }
                    Section {
                        if action == .unavailable {
                            Button(copied ? LocalizedStringKey("Copied") : LocalizedStringKey("Copy request")) {
                                UIPasteboard.general.string = MexericaOfficialMcp.turnOnRequest(provider.known.name)
                                copied = true
                            }
                            .accessibilityIdentifier("mexericaOfficialMcp.copyRequest")
                        }
                        if signIn {
                            Button {
                                Task { await model.connect(provider, acceptBroad: accepted) }
                            } label: {
                                HStack {
                                    Text(action == .reconnect ? LocalizedStringKey("Sign in again") : LocalizedStringKey("Connect"))
                                    if model.busy == provider.id { ProgressView().controlSize(.small) }
                                }
                            }
                            .disabled(model.busy != nil || !MexericaOfficialMcp.canStart(provider, acceptedBroad: accepted))
                            .accessibilityIdentifier("mexericaOfficialMcp.connect")
                        }
                        if provider.connection != nil && action != .closing {
                            Button("Disconnect", role: .destructive) { model.disconnecting = provider.id }
                                .disabled(model.busy != nil)
                                .accessibilityIdentifier("mexericaOfficialMcp.disconnect")
                        }
                    }
                    .listRowBackground(Theme.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(Text(verbatim: provider?.known.name ?? ""))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .mexericaOfficialMcpDisconnect(model)
        }
        .interactiveDismissDisabled(model.busy != nil)
    }
}

private func officialMcpLogo(_ provider: MexericaOfficialMcp.Known, size: CGFloat) -> some View {
    BrandLogo(name: provider.logo, size: size)
}

extension View {
    /// The provider's sheet, for the page to attach once.
    func mexericaOfficialMcpPrompts(_ model: MexericaOfficialMcpModel) -> some View {
        sheet(isPresented: Binding(get: { model.opened != nil }, set: { if !$0 { model.opened = nil } })) {
            MexericaOfficialMcpSheet(model: model)
        }
    }

    fileprivate func mexericaOfficialMcpDisconnect(_ model: MexericaOfficialMcpModel) -> some View {
        let name = MexericaOfficialMcp.known(model.disconnecting ?? "")?.name ?? ""
        return alert(
            Text(verbatim: String(localized: "Disconnect \(name)?")),
            isPresented: Binding(get: { model.disconnecting != nil }, set: { if !$0 { model.disconnecting = nil } })
        ) {
            Button("Disconnect", role: .destructive) {
                if let id = model.disconnecting { Task { await model.disconnect(id) } }
                model.disconnecting = nil
            }
            Button("Cancel", role: .cancel) { model.disconnecting = nil }
        } message: {
            if model.disconnecting == "dinzo" {
                Text(verbatim: String(localized: "Bots lose access right away. To remove access there too, disconnect Mexerica in Dinzo settings."))
            } else if model.disconnecting == "tally" || model.disconnecting == "beehiiv" {
                Text(verbatim: String(localized: "Bots lose access here. Revoke access in \(name) too."))
            } else {
                Text(verbatim: String(localized: "Mexerica stops using your \(name) account right away and asks the service to revoke the access."))
            }
        }
    }
}
