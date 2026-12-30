import SwiftUI

/// Connecting an account. The password is only ever in this field and in the one request that carries it.
struct MailConnectView: View {
    let store: MailStore
    let first: Bool
    let openConnectors: () -> Void
    let connected: (MailAccount) -> Void

    private static let gmail = "gmail"
    private static let other = "other"

    @State private var provider: String
    @State private var address = ""
    @State private var name = ""
    @State private var password = ""
    @State private var username = ""
    @State private var imap = ""
    @State private var imapPort = 993
    @State private var smtp = ""
    @State private var smtpPort = 465
    @State private var busy = false
    @State private var problem: String?

    private let gmailOffered: Bool

    init(store: MailStore, first: Bool, openConnectors: @escaping () -> Void, connected: @escaping (MailAccount) -> Void) {
        self.store = store
        self.first = first
        self.openConnectors = openConnectors
        self.connected = connected
        gmailOffered = store.state?.mail.providers.contains(Self.gmail) == true
        _provider = State(initialValue: gmailOffered ? Self.gmail : MailPreset.all[0].id)
    }

    private var isGmail: Bool { provider == Self.gmail }
    private var preset: MailPreset? { MailPreset.all.first { $0.id == provider } }

    var body: some View {
        Form {
            Section {
                // Gmail is the Mexerica Plugins connection: its access is not kept here, and Agents allowed there use it.
                VStack(alignment: .leading, spacing: 8) {
                    Text(verbatim: "\(MailText.s("connect_intro")) \(MailText.s(isGmail ? "connect_gmail" : "connect_privacy"))")
                        .accessibilityIdentifier("mail-connect-notice")
                    if isGmail { MexericaPluginsNotice() }
                }
                .font(.subheadline).foregroundStyle(Theme.body).listRowBackground(Color.clear)
            }
            Section {
                Picker(MailText.s("provider"), selection: $provider) {
                    if gmailOffered { Text(verbatim: "Gmail").tag(Self.gmail) }
                    ForEach(MailPreset.all) { Text(verbatim: $0.label).tag($0.id) }
                    Text(verbatim: MailText.s("other_provider")).tag(Self.other)
                }
                .accessibilityIdentifier("mail-provider")
                if isGmail {
                    MailGmailChoice(api: store.api, address: $address, openConnectors: openConnectors)
                } else {
                    field(MailText.s("address"), $address, "mail-address", .emailAddress, 254)
                }
                field(MailText.s("display_name"), $name, "mail-name", .default, 80)
            }
            .listRowBackground(Theme.raised)
            if !isGmail {
                Section {
                    SecureField(MailText.s("app_password"), text: $password).accessibilityIdentifier("mail-password")
                } footer: { Text(verbatim: MailText.s("app_password_help")) }
                    .listRowBackground(Theme.raised)
            }
            if provider == Self.other {
                Section {
                    field(MailText.s("incoming"), $imap, "mail-imap", .URL, 253)
                    port(MailText.s("port_of", MailText.s("incoming")), $imapPort, [(993, "993 · TLS"), (143, "143 · STARTTLS")])
                    field(MailText.s("outgoing"), $smtp, "mail-smtp", .URL, 253)
                    port(MailText.s("port_of", MailText.s("outgoing")), $smtpPort, [(465, "465 · TLS"), (587, "587 · STARTTLS")])
                    field(MailText.s("username"), $username, "mail-username", .emailAddress, 254)
                }
                .listRowBackground(Theme.raised)
            }
            Section {
                if let problem { MailNote(text: problem, attention: true, identifier: "mail-problem").listRowInsets(EdgeInsets()) }
                Button(busy ? MailText.s("connecting") : MailText.s("connect_account"), action: connect)
                    .prominentButton()
                    .disabled(busy || (isGmail && address.isEmpty))
                    .accessibilityIdentifier("mail-connect")
            }
            .listRowBackground(Color.clear)
            if first { MailTurnOff(store: store) }
        }
        .disabled(busy)
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(first ? MailText.s("connect_title") : MailText.s("add_account"))
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: provider) { _, _ in address = ""; problem = nil }
        .onDisappear { password = "" }
    }

    private func field(_ label: String, _ value: Binding<String>, _ identifier: String, _ keyboard: UIKeyboardType, _ limit: Int) -> some View {
        TextField(label, text: Binding(get: { value.wrappedValue }, set: { value.wrappedValue = MailRules.cut(MailRules.oneLine($0), limit) }))
            .keyboardType(keyboard)
            .textInputAutocapitalization(keyboard == .default ? .words : .never)
            .autocorrectionDisabled()
            .accessibilityIdentifier(identifier)
    }

    private func port(_ label: String, _ value: Binding<Int>, _ options: [(Int, String)]) -> some View {
        Picker(label, selection: value) { ForEach(options, id: \.0) { Text(verbatim: $0.1).tag($0.0) } }
    }

    private func connect() {
        let email = address.trimmingCharacters(in: .whitespaces)
        let shown = name.trimmingCharacters(in: .whitespaces)
        let host = { (value: String) in value.trimmingCharacters(in: .whitespaces).lowercased() }
        let incoming = preset?.imap ?? MailEndpoint(host: host(imap), port: imapPort, security: imapPort == 143 ? "starttls" : "tls")
        let outgoing = preset?.smtp ?? MailEndpoint(host: host(smtp), port: smtpPort, security: smtpPort == 587 ? "starttls" : "tls")
        problem = nil
        if !isGmail {
            if !MailRules.isAddress(email) { problem = MailText.s("enter_address") }
            else if password.isEmpty { problem = MailText.s("enter_password") }
            else if !MailRules.isHost(incoming.host) || !MailRules.isHost(outgoing.host) { problem = MailText.s("enter_servers") }
            if problem != nil { return }
        }
        let user = username.trimmingCharacters(in: .whitespaces)
        let secret = password
        busy = true
        Task {
            do {
                connected(isGmail ? try await store.api.connectGmail(address: email, displayName: shown) : try await store.api.connect(MailConnect(
                    address: email, displayName: shown, username: preset == nil && !user.isEmpty ? user : nil, password: secret, imap: incoming, smtp: outgoing)))
            } catch { problem = MailText.failed(MailText.s("connect_failed"), error) }
            password = ""
            busy = false
        }
    }
}

private struct MailGmailChoice: View {
    let api: MailAPI
    @Binding var address: String
    let openConnectors: () -> Void
    @State private var addresses: [String]?
    @State private var failure: MailFailure?
    @State private var attempt = 0

    var body: some View {
        Group {
            if let failure {
                MailNote(text: MailText.why(failure), attention: true, action: String(localized: "Try again")) { attempt += 1 }
            } else if let addresses {
                if addresses.isEmpty {
                    MailNote(text: MailText.s("gmail_first"), action: MailText.s("open_connectors"), run: openConnectors)
                } else {
                    Picker(MailText.s("address"), selection: $address) { ForEach(addresses, id: \.self) { Text(verbatim: $0).tag($0) } }
                    Text(verbatim: MailText.s("gmail_note")).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
            } else {
                Text(verbatim: MailText.s("loading")).foregroundStyle(Theme.muted)
            }
        }
        .task(id: attempt) {
            failure = nil
            do {
                let read = try await api.gmailChoices()
                if !read.contains(address) { address = read.first ?? "" }
                addresses = read
            } catch { failure = MailFailure(error) }
        }
    }
}

/// The connected accounts. The name others see and the color are changed on Desktop.
struct MailAccountsView: View {
    let store: MailStore
    let box: MailboxState
    let openConnectors: () -> Void
    let add: () -> Void

    var body: some View {
        Form {
            ForEach(box.accounts ?? []) { MailAccountSection(api: store.api, box: box, account: $0, openConnectors: openConnectors) }
            MailTurnOff(store: store)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle(MailText.s("accounts"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if (box.accounts?.count ?? 0) < MailLimits.accounts {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(action: add) { MexericaIcon("plus", size: 18).foregroundStyle(Theme.heading).frame(width: 44, height: 44) }
                        .accessibilityLabel(MailText.s("add_account"))
                        .accessibilityIdentifier("mail-add-account")
                }
            }
        }
    }
}

private struct MailAccountSection: View {
    let api: MailAPI
    let box: MailboxState
    let account: MailAccount
    let openConnectors: () -> Void
    @State private var changing: Bool
    @State private var password = ""
    @State private var removing = false
    @State private var busy = false
    @State private var problem: String?

    init(api: MailAPI, box: MailboxState, account: MailAccount, openConnectors: @escaping () -> Void) {
        self.api = api
        self.box = box
        self.account = account
        self.openConnectors = openConnectors
        _changing = State(initialValue: account.needsReconnect)
    }

    var body: some View {
        Section {
            HStack(spacing: 8) {
                MailAccountDot(color: account.color)
                Text(verbatim: account.address).foregroundStyle(Theme.heading).lineLimit(1)
            }
            if account.needsReconnect {
                if account.isGmail {
                    MailNote(text: MailText.s("error_gmail_reconnect"), attention: true, action: MailText.s("open_connectors"), run: openConnectors)
                } else {
                    MailNote(text: MailText.s("password_refused"), attention: true)
                }
            }
            if !account.isGmail {
                if changing {
                    SecureField(MailText.s("new_password"), text: $password).accessibilityIdentifier("mail-password")
                    Button(MailText.s("save_password")) {
                        let typed = password
                        attempt(MailText.s("update_account_failed")) { box.put(try await api.changePassword(account.id, typed)); changing = false }
                    }
                    .disabled(password.isEmpty)
                    .foregroundStyle(password.isEmpty ? Theme.muted : Theme.link)
                    .accessibilityIdentifier("mail-save-password")
                } else {
                    Button(MailText.s("change_password")) { changing = true }.foregroundStyle(Theme.link)
                }
            }
            if let problem { MailNote(text: problem, attention: true, identifier: "mail-problem") }
            Button(MailText.s("remove_account"), role: .destructive) { removing = true }
                .foregroundStyle(Theme.danger)
                .accessibilityIdentifier("mail-remove")
        }
        .listRowBackground(Theme.raised)
        .disabled(busy)
        .onDisappear { password = "" }
        .alert(MailText.s("remove_account_title", account.address), isPresented: $removing) {
            Button(MailText.s("remove_account"), role: .destructive) {
                attempt(MailText.s("remove_account_failed")) { try await api.removeAccount(account.id); box.removed(account.id) }
            }
            Button("Cancel", role: .cancel) {}
        } message: { Text(verbatim: MailText.s("remove_account_body")) }
    }

    private func attempt(_ title: String, _ job: @escaping @MainActor () async throws -> Void) {
        busy = true
        problem = nil
        Task {
            do { try await job() } catch { problem = MailText.failed(title, error) }
            password = ""
            busy = false
        }
    }
}

private struct MailTurnOff: View {
    let store: MailStore
    @State private var asking = false
    @State private var problem: String?

    var body: some View {
        Section {
            if let problem { MailNote(text: problem, attention: true) }
            Button(MailText.s("turn_off")) { asking = true }.foregroundStyle(Theme.heading).accessibilityIdentifier("mail-turn-off")
        }
        .listRowBackground(Theme.raised)
        .alert(MailText.s("turn_off_title"), isPresented: $asking) {
            Button(MailText.s("turn_off"), role: .destructive) {
                Task { do { store.state = try await store.api.deactivate() } catch { problem = MailText.failed(MailText.s("turn_off_failed"), error) } }
            }
            Button("Cancel", role: .cancel) {}
        } message: { Text(verbatim: MailText.s("turn_off_body")) }
    }
}
