// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import PhotosUI
import SwiftUI

/// Settings: the accounts signed in here, then one row for each subject, each with its own page, and a
/// search that finds a page by what it holds. Workspace switching stays in Areas or the toolbar.
struct ProfileSheet: View {
    @Environment(AuthSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    /// Absent when shown before sign-in finishes (the AI consent screen).
    @Environment(AgentStore.self) private var store: AgentStore?
    let user: NuphosUser
    /// Back to two-factor setup after the sign-in it asked for.
    var openTwoFactor = false
    /// The server starts automations by place.
    var places = false
    private var currentUser: NuphosUser { session.user ?? user }
    @AppStorage(BotAvatars.enabledKey, store: BotAvatars.defaults) private var botAvatars = true
    @AppStorage(Analytics.sendUsageDataKey, store: Analytics.defaults) private var sendUsageData = true

    @State private var editing = false
    @State private var showAppIcons = false
    @State private var showTwoFactor = false
    @State private var alone: AloneSettingsModel?
    @State private var privacyError: String?
    @State private var noticeSilence = NoticeSilenceModel()
    @State private var outsideCheckReads: Int?
    @State private var pagesOffered = StorageCapabilities.none
    @AppStorage(Whisper.promptKey) private var whisperPrompt = Whisper.defaultPrompt

    @State private var query = ""
    @AppStorage(AppAppearance.key) private var appearance = AppAppearance.system
    @AppStorage(OnboardingLanguage.preferenceKey) private var language = ""
    @AppStorage(SettingsMode.key) private var complete = false

    /// Each row of Settings, and the page it opens.
    enum Page: String, CaseIterable, Identifiable {
        case appearance, notifications, voice, conversation, connectors, vault, pages, computers, places, security, about, deletion
        var id: Self { self }

        var icon: String {
            switch self {
            case .appearance: "moon"
            case .notifications: "bell"
            case .voice: "mic"
            case .conversation: "message-circle"
            case .connectors: "blocks"
            case .vault: "key-round"
            case .pages: "globe"
            case .computers: "laptop"
            case .places: "map-pin"
            case .security: "shield"
            case .about: "circle-help"
            case .deletion: "trash-2"
            }
        }

        var title: String {
            switch self {
            case .appearance: String(localized: "Appearance and language")
            case .notifications: String(localized: "Notifications")
            case .voice: String(localized: "Voice and microphone")
            case .conversation: String(localized: "Conversations")
            case .connectors: String(localized: "Connectors")
            case .vault: String(localized: "Vault")
            case .pages: String(localized: "My pages")
            case .computers: String(localized: "Computers")
            case .places: String(localized: "Places")
            case .security: String(localized: "Privacy and security")
            case .about: String(localized: "About Mexerica")
            case .deletion: String(localized: "Delete account")
            }
        }

        /// What the page holds, so a search finds it by any of its settings.
        var holds: [String] {
            switch self {
            case .appearance: [String(localized: "Theme"), String(localized: "Language"), String(localized: "Bot avatars"), String(localized: "App icon")]
            case .notifications: [String(localized: "Notify when a reply is ready"), String(localized: "Computer notifications")]
            case .voice: [String(localized: "Voice"), String(localized: "Transcription prompt")]
            case .computers: [String(localized: "Computer access")]
            case .places: [String(localized: "Arrival and departure"), String(localized: "Location")]
            case .security: [String(localized: "Signed-in devices"), String(localized: "Authentication"), String(localized: "Send usage data"), String(localized: "Privacy policy")]
            case .conversation: [String(localized: "Suggested next message"), String(localized: "Suggested replies")]
            case .connectors, .vault, .pages, .about, .deletion: []
            }
        }
    }

    private var sendNoticeSilence: NoticeSilenceModel.Send {
        NoticeSilenceAPI.send(token: session.token, timeZone: ClockPreference.shared.zone)
    }

    /// The same headings as on the computer.
    private static let groups: [(title: LocalizedStringKey?, pages: [Page])] = [
        ("You", [.appearance, .notifications]),
        ("Your Bots", [.conversation, .voice, .connectors, .vault, .pages]),
        ("Team and devices", [.computers, .places, .security]),
        ("Help", [.about]),
        (nil, [.deletion]),
    ]

    private var searching: Bool { !HomeSearch.normalized(query).isEmpty }

    private func offers(_ page: Page) -> Bool {
        switch page {
        case .connectors: store != nil
        case .vault: session.token != nil && session.user != nil
        // A feature more than a setting: listed only in Complete, and always found by the search.
        case .pages: pagesOffered.pages && (complete || searching)
        case .computers: store?.selectedTeam != nil
        case .places:
            #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            // Places saved before stay in reach, to be deleted.
            session.user != nil && (places || !PlaceMonitor.shared.book.places.isEmpty)
            #else
            false
            #endif
        case .voice: !VoiceOffer.shared.cannotDictate(for: session.token) || VoiceSettingsLink.leadsSomewhere(session)
        default: true
        }
    }

    private func found(_ page: Page) -> Bool {
        let undo = page == .conversation && alone?.offered == true ? [String(localized: "Act without asking when it can be undone")] : []
        return !searching || HomeSearch.matches(query, [page.title] + page.holds + undo)
    }

    /// Show what matched while searching. At rest, only show values the app already knows.
    private func detail(_ page: Page) -> Text? {
        if searching,
           let match = page.holds.first(where: { HomeSearch.matches(query, [$0]) }) {
            return Text(verbatim: match)
        }
        switch page {
        case .appearance:
            return Text(appearance.title)
        case .notifications:
            guard let silence = noticeSilence.silence, silence.active(at: .now) != .off else { return nil }
            return Text("Do not disturb")
        case .computers:
            guard let store, store.agentDevicesLoaded, !store.agentDevicesError else { return nil }
            return Text(store.agentDevices.count, format: .number)
        case .about:
            return (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String).map { Text(verbatim: $0) }
        default:
            return nil
        }
    }

    private func row(_ page: Page) -> some View {
        let value = detail(page)
        return NavigationLink {
            destination(page).environment(\.settingsWhole, searching)
        } label: {
            HStack(spacing: 12) {
                LucideIcon(page.icon, size: 18)
                AccountRowText(title: Text(verbatim: page.title), value: value)
            }
            .foregroundStyle(page == .deletion ? Theme.danger : Theme.heading)
            .frame(minHeight: 44)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(page.title)
            .accessibilityValue(value ?? Text(verbatim: ""))
            .accessibilityHint(page.holds.joined(separator: ", "))
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
        .accessibilityIdentifier(page == .vault ? "profile-vault" : "settings.\(page.rawValue)")
    }

    private func settings<Content: View>(_ page: Page, @ViewBuilder content: () -> Content) -> some View {
        List { content() }
            .listRowSeparator(.hidden)
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(page.title)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
    }

    @ViewBuilder
    private func destination(_ page: Page) -> some View {
        switch page {
        case .appearance: settings(page) { appearanceSections }
        case .notifications:
            settings(page) {
                NoticeSilenceSection(model: noticeSilence, send: sendNoticeSilence)
                NotifyOnCompletionToggle {
                    NavigationLink("Computer notifications") { ComputerNotificationsView() }
                }
            }
        case .voice: settings(page) { voiceSections }
        case .conversation: settings(page) { conversationSections }
        case .connectors: ConnectorsPage().navigationTitle("Connectors")
        case .vault:
            if let token = session.token, let user = session.user { VaultView(token: token, userId: user.id) }
        case .pages:
            if let token = session.token { MyPagesView(api: PagesAPI(token: token, base: NuphosAPI.baseURL(for: token), consentVersion: session.aiConsentAccepted ? AccountAPI.aiConsentVersion : nil), publishes: pagesOffered.pagesPublish) }
        case .computers:
            settings(page) {
                Section {
                    NavigationLink("Computer access") { ComputerAccessView() }
                } footer: {
                    Text("What the bot may do on each computer you manage without asking. Off by default.")
                }
                .listRowBackground(Theme.surface)
            }
        case .places:
            #if os(iOS) && !NUPHOS_SHARE_EXTENSION
            PlacesView()
            #endif
        case .security:
            settings(page) {
                Section {
                    NavigationLink("Signed-in devices") {
                        SignedInDevicesView {
                            dismiss()
                            session.signOut()
                        }
                    }
                    NavigationLink("Authentication") { twoFactor }
                }
                .listRowBackground(Theme.surface)
                privacySections
                if outsideCheckReads != nil {
                    MoreSettings {
                        Section { OutsideCheckLink(readsPerDay: outsideCheckReads) }
                            .listRowBackground(Theme.surface)
                    }
                }
            }
        case .about: MexericaAboutView()
        case .deletion: AccountDeletionView(user: currentUser)
        }
    }

    @ViewBuilder
    private var appearanceSections: some View {
        Section("Theme") {
            Picker("Theme", selection: $appearance) {
                ForEach(AppAppearance.allCases, id: \.self) { option in Text(option.title).tag(option) }
            }
            .pickerStyle(.inline)
            .labelsHidden()
            .accessibilityIdentifier("settings.theme")
        }
        .listRowBackground(Theme.surface)

        Section {
            Picker("Language", selection: Binding(get: { OnboardingLanguage.effectiveCode(language) }, set: { code in
                language = code
                OnboardingLanguage.persist(picked: code)
                session.saveLanguage(code)
            })) {
                ForEach(OnboardingLanguage.options, id: \.0) { option in Text(verbatim: option.1).tag(option.0) }
            }
            .pickerStyle(.navigationLink)
            .accessibilityIdentifier("settings.language")
        } footer: {
            if session.languageSyncFailed {
                Text("Language saved on this device only.").foregroundStyle(Theme.attention)
                Button("Try again") { session.saveLanguage(language) }
            } else {
                Text("Close and open the app to see everything in the new language.")
            }
        }
        .listRowBackground(Theme.surface)

        Section {
            #if os(iOS)
            NavigationLink("App icon") { AppIconPicker() }
            #endif
        }
        .listRowBackground(Theme.surface)

        ClockFormatSection()
        MoreSettings {
            Section {
                Toggle("Bot avatars", isOn: $botAvatars)
            } footer: {
                Text("Give Bots a character avatar. Turn off to show Runtime icons.")
            }
            .listRowBackground(Theme.surface)
            DetectCodeSection()
        }
    }

    @ViewBuilder
    private var voiceSections: some View {
        Section { VoiceSettingsLink() }
            .listRowBackground(Theme.surface)
        #if os(iOS)
        if VoiceOffer.shared.onlyDevice(for: session.token) {
            if !VoiceOffer.shared.cannotDictate(for: session.token) {
                Section {} header: { Text("Voice input") } footer: {
                    Text("This iPhone turns your voice into text by itself. The recording never leaves it.")
                }
            }
        } else {
            Section {
                TextField("Transcription prompt", text: $whisperPrompt, axis: .vertical)
                    .lineLimit(2...6)
                    .accessibilityIdentifier("voice.prompt")
                if whisperPrompt != Whisper.defaultPrompt {
                    Button("Reset prompt") { whisperPrompt = Whisper.defaultPrompt }
                }
            } header: {
                Text("Voice input")
            } footer: {
                Text("The prompt sets the writing style and spells names Whisper doesn't know, such as products and services. Voice input is included with a Mexerica subscription; recordings are transcribed by OpenAI Whisper.", comment: "Legal text")
                DictationProviderNote()
            }
            .listRowBackground(Theme.surface)
        }
        #endif
    }

    @ViewBuilder
    private var conversationSections: some View {
        BotReactionsSection()
        NextPromptSetting(account: session.user?.id)
        ReplySuggestionsSetting(teamId: store?.selectedTeam?.id, teamName: store?.selectedTeam?.name)
        if let store { ActionApprovalSettingsSection(model: store.approvalDefault) }
        MoreSettings {
            ConversationSwipeSettingsSection()
            ComposerSendKeySettingsSection()
            if let store, let alone, let teamId = store.selectedTeam?.id {
                ActAloneSettingsSection(model: alone, token: store.token, teamId: teamId) { Task { await store.reload(afterChange: true) } }
            }
        }
    }

    @ViewBuilder
    private var privacySections: some View {
        #if !NUPHOS_SHARE_EXTENSION
        LegalConsentAccountSection()
        #endif
        Section {
            Toggle("Send usage data", isOn: $sendUsageData)
                .accessibilityIdentifier("privacy.usageData")
                .onChange(of: sendUsageData) { _, on in
                    Analytics.shared.setSendUsageData(on, user: session.user)
                }
            Link("Privacy policy", destination: URL(string: "https://www.mexerica.app/privacy")!)
            if session.aiConsentAccepted {
                Button("Withdraw AI data sharing permission") {
                    Task {
                        do { try await session.setAIConsent(accepted: false); dismiss() }
                        catch { privacyError = error.localizedDescription }
                    }
                }
            } else {
                Text("AI data sharing is off. Close Account to read the notice.")
            }
            if let privacyError { Text(privacyError).foregroundStyle(.red) }
        } footer: {
            Text("Usage data shows Mexerica which features are used, never what you write. It is sent only while you use Mexerica. This setting is saved on this device.")
        }
        .listRowBackground(Theme.surface)
    }

    private var twoFactor: some View {
        MexericaAuthenticationPage {
            TwoFactorView.resumeAfterSignIn()
            dismiss()
            session.signOut()
        }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 12) {
                        MexericaIcon("search", size: 18).foregroundStyle(Theme.muted)
                        TextField("Search settings", text: $query)
                            .font(Theme.Text.body)
                            .frame(minHeight: 44)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("settings.search")
                        if !query.isEmpty {
                            Button { query = "" } label: {
                                MexericaIcon("x", size: 16)
                                    .foregroundStyle(Theme.muted)
                                    .frame(width: 44, height: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("Clear search")
                        }
                    }
                    .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 8))
                }
                .listRowBackground(Theme.surface)

                if !searching {
                    Section("Signed-in accounts") {
                        SavedAccountsView(allowAdding: true, editProfile: { editing = true })
                            .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
                    }
                    .listRowBackground(Theme.surface)
                }

                ForEach(Self.groups, id: \.pages) { group in
                    let shown = group.pages.filter { offers($0) && found($0) }
                    if !shown.isEmpty {
                        Section {
                            ForEach(shown) { page in row(page) }
                        } header: {
                            if let title = group.title { Text(title) }
                        }
                        .listRowBackground(Theme.surface)
                    }
                }
                if !Page.allCases.contains(where: { offers($0) && found($0) }) {
                    Text("Nothing found").foregroundStyle(Theme.muted).listRowBackground(Color.clear)
                }
                if !searching { SettingsModePicker() }

                Section {
                    VStack(spacing: 6) {
                        Image("NuphosMark").resizable().scaledToFit()
                            .frame(width: 28, height: 28)
                            .accessibilityLabel("Mexerica logo")
                        Text("Mexerica").font(.subheadline.weight(.medium))
                        Text(verbatim: versionLabel)
                            .font(.caption)
                            .accessibilityIdentifier("account.version")
                    }
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                }
            }
            #if os(iOS)
            .listStyle(.insetGrouped)
            .listSectionSpacing(.compact)
            .scrollDismissesKeyboard(.interactively)
            #endif
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .task(id: noticeSilence.silence) {
                guard case .until(let end) = noticeSilence.silence else { return }
                try? await Task.sleep(for: .seconds(max(0, end.timeIntervalSinceNow) + 0.05))
                if !Task.isCancelled { noticeSilence.refresh() }
            }
            // Read as Settings opens, so the voice page is ready when it does.
            .mexericaVoiceOffer()
            #if os(iOS)
            .navigationDestination(isPresented: $showAppIcons) { AppIconPicker() }
            #endif
            #if DEBUG
            .onAppear { if ProcessInfo.processInfo.arguments.contains("-show-app-icons") { showAppIcons = true } }
            #endif
            .navigationDestination(isPresented: $showTwoFactor) { twoFactor }
            .task(id: session.token) { await noticeSilence.load(send: sendNoticeSilence) }
            .loadsReplySwitch(teamId: store?.selectedTeam?.id)
            .mexericaSettingsOffers(outsideCheckReads: $outsideCheckReads, pages: $pagesOffered, teamId: store?.selectedTeam?.id)
            .onAppear { if openTwoFactor { showTwoFactor = true } }
            .sheet(isPresented: $editing) { EditProfileSheet(user: currentUser) }
            // Once as the page appears: the plan and account details are read here, nowhere else.
            .task { await session.refreshUser() }
            .task(id: [session.token, store?.selectedTeam?.id]) {
                alone = nil
                guard session.aiConsentAccepted, let token = session.token, let teamId = store?.selectedTeam?.id else { return }
                let model = AloneSettingsModel(source: ActAloneAPI(token: token, teamId: teamId))
                await model.load()
                if !Task.isCancelled { alone = model }
            }
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { LucideIcon("x") }
                        .accessibilityLabel("Close account")
                }
            }

        }
        .tint(Theme.heading)
        .toggleStyle(SwitchColor())
    }

    private var versionLabel: String {
        let info = Bundle.main.infoDictionary ?? [:]
        let version = info["CFBundleShortVersionString"] as? String ?? "—"
        let build = info["CFBundleVersion"] as? String ?? "—"
        #if DEBUG
        return "\(version) (\(build)) · Local"
        #else
        return "\(version) (\(build))"
        #endif
    }

}

#Preview {
    ProfileSheet(user: .preview).environment(AuthSession())
}


private struct EditProfileSheet: View {
    @Environment(AuthSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var username: String
    @State private var photo: PhotosPickerItem?
    @State private var saving = false
    @State private var error: String?
    private let user: NuphosUser
    private var currentUser: NuphosUser { session.user ?? user }

    private var cleanName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var cleanUsername: String { username.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var validName: Bool { NuphosUser.validDisplayName(name) }
    private var validUsername: Bool { NuphosUser.validUsername(username) }

    init(user: NuphosUser) {
        self.user = user
        _name = State(initialValue: user.name)
        _username = State(initialValue: user.username)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Profile") {
                    TextField("Name", text: $name).textContentType(.name)
                    if !validName {
                        Text("Enter a name of 1–100 characters.").font(.footnote).foregroundStyle(.red)
                    }
                    TextField("Username", text: $username).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Text(String(localized: "Use 1–40 letters, numbers, underscores or hyphens for your username.") + " · ana_silva")
                        .font(.footnote).foregroundStyle(validUsername ? Theme.muted : Color.red)
                }
                Section {
                    HStack(spacing: 14) {
                        AvatarView(user: currentUser, size: 56)
                        PhotosPicker(currentUser.avatarURL.isEmpty ? "Choose photo" : "Change photo", selection: $photo, matching: .images)
                    }
                    PublicationReviewNotice(status: currentUser.review?.status, reason: currentUser.review?.reason)
                    if !currentUser.avatarURL.isEmpty || currentUser.review?.status == "pending" {
                        Button("Remove photo", role: .destructive) { setAvatar(nil) }
                    }
                } footer: {
                    Text(verbatim: currentUser.reviewsProfilePhotos == true
                         ? String(localized: "Profile photos are reviewed before others can see them.")
                         : String(localized: "Photo changes are saved immediately."))
                }
                .onChange(of: photo) { _, item in
                    guard let item else { return }
                    photo = nil
                    Task {
                        guard let data = try? await item.loadTransferable(type: Data.self),
                              let image = ImageAttachment.avatar(from: data) else {
                            error = String(localized: "This image could not be read.")
                            return
                        }
                        setAvatar(image)
                    }
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .disabled(saving)
            .navigationTitle("Edit profile")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(saving) }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") {
                        saving = true
                        Task {
                            defer { saving = false }
                            do {
                                try await session.updateProfile(name: cleanName, username: cleanUsername, avatarURL: currentUser.avatarURL)
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    }.disabled(saving || !validName || !validUsername)
                }
            }
        }
    }

    private func setAvatar(_ image: Data?) {
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do { try await session.setAvatar(image) } catch { self.error = error.localizedDescription }
        }
    }
}
