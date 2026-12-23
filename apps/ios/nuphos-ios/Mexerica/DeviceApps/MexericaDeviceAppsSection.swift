#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI
import UIKit

/// "Device apps" → "This iPhone" in the connector catalog (MEP-194): what each of the person's Bots
/// may do with this iPhone's apps. Three things stay apart on every row: what iOS allows, what this
/// Bot may do, and whether it works now. iOS's own prompt comes only from the row's button, with
/// the app in front; a Bot's call never raises it. Nothing shows when the server does not offer
/// device apps for iPhones, and Notes never shows here.
@MainActor
@Observable
final class MexericaDeviceAppsScreen {
    typealias Model = MexericaDeviceAppsModel

    private(set) var offers: [Model.Offer] = []
    private(set) var bots: [AgentConversation] = []
    var botId = ""
    private(set) var grants: [Model.Grant] = []
    private(set) var system: [String: String] = [:]
    /// This iPhone's writable calendars and lists by app, read without asking; none without access.
    private(set) var destinations: [String: [MexericaDeviceAppsWire.DestinationItem]] = [:]
    private(set) var deviceId: String?
    private(set) var busy: String?
    var failure: String?
    /// The person's other devices, read only when they ask; nil when the server has no such list.
    private(set) var devices: Devices?

    enum Devices: Equatable {
        case idle, loading, failed
        case loaded([Model.AccountDevice])
    }

    private var token: String?
    private var teamId = ""

    /// Reads what the server offers, on opening and each time the app comes back to the front. When
    /// the server stops offering device apps, the rows, their state and iOS's button all go away.
    func load(token: String?, teamId: String) async {
        if self.token != token || self.teamId != teamId { devices = nil }
        self.token = token
        self.teamId = teamId
        let data: Data?
        if let token, !teamId.isEmpty {
            data = try? await AgentChatAPI.send(
                "GET", MexericaDeviceAppsWire.capabilitiesPath, token: token, body: Optional<Int>.none, timeout: 15)
        } else {
            data = nil
        }
        guard self.token == token, self.teamId == teamId else { return }
        offers = data.map(Model.offers) ?? []
        devices = data.map(Model.listsAccountDevices) == true ? devices ?? .idle : nil
        guard let token, !offers.isEmpty else {
            bots = []
            grants = []
            system = [:]
            destinations = [:]
            busy = nil
            return
        }
        let page = try? await NuphosAPI.conversations(token: token, teamId: teamId, limit: 100, bots: true)
        bots = (page?.conversations ?? []).filter { $0.isBot && $0.isOwner != false }
        if !bots.contains(where: { $0.sessionId == botId }) { botId = bots.first?.sessionId ?? "" }
        await revalidate()
    }

    /// What iOS allows and this Bot's grants, read again whenever the app comes back to the front.
    func revalidate() async {
        let runner = MexericaDeviceAppsClient.shared.runner
        let health = system["health"]
        system = runner.systemStatus()
        if offers.contains(where: { $0.app == "health" }) {
            system["health"] = health ?? "checking"
            Task { system["health"] = await runner.healthStatus() }
        }
        readDestinations()
        deviceId = MexericaDeviceAppsClient.shared.installationId
        guard let token, !offers.isEmpty, !botId.isEmpty else { grants = []; return }
        let data = try? await AgentChatAPI.send(
            "GET", Model.grantsPath, query: [URLQueryItem(name: "botId", value: botId)], token: token,
            body: Optional<Int>.none, timeout: 15)
        grants = data.map(Model.grants) ?? []
    }

    /// Reads the list again; an answer for another account or team is dropped, and a failure keeps no old list.
    func loadDevices() async {
        guard let token, let devices, devices != .loading else { return }
        let team = teamId
        self.devices = .loading
        let data = try? await AgentChatAPI.send(
            "GET", Model.accountDevicesPath, query: [URLQueryItem(name: "teamId", value: team)], token: token,
            body: Optional<Int>.none, timeout: 15)
        guard self.token == token, teamId == team, self.devices == .loading else { return }
        let own = MexericaDeviceAppsClient.shared.installationId
        self.devices = data.flatMap { Model.accountDevices($0, without: own) }.map(Devices.loaded) ?? .failed
    }

    var rows: [Model.Row] {
        offers.map { Model.row($0, system: system, grants: grants, botId: botId, deviceId: deviceId) }
    }

    func set(_ app: String, _ access: Model.Access) async {
        guard let token, let deviceId, !botId.isEmpty else {
            failure = String(localized: "Could not change this access")
            return
        }
        busy = app
        defer { busy = nil }
        struct Raw: Encodable {
            let botId, deviceId, app, access: String
        }
        do {
            _ = try await AgentChatAPI.send(
                "PUT", Model.grantsPath, token: token,
                body: Raw(botId: botId, deviceId: deviceId, app: app, access: access.rawValue), timeout: 15)
        } catch {
            failure = String(localized: "Could not change this access")
        }
        await revalidate()
    }

    private func readDestinations() {
        let runner = MexericaDeviceAppsClient.shared.runner
        destinations = Dictionary(
            uniqueKeysWithValues: MexericaDeviceAppsWire.destinationApps(offers).map { ($0, runner.destinations($0)) })
    }

    /// Which calendars or lists Bots may write to; only ids and the `default` marker are kept.
    func release(_ app: String, _ item: MexericaDeviceAppsWire.DestinationItem, on: Bool) {
        if !MexericaDeviceAppsClient.shared.runner.release(app, item, on: on) {
            failure = String(localized: "Could not change this access")
        }
        readDestinations()
    }

    /// iOS's prompt, only from the button and only with the app active.
    func ask(_ app: String, active: Bool) async {
        guard offers.contains(where: { $0.app == app }) else { return }
        guard active, UIApplication.shared.applicationState == .active else {
            failure = String(localized: "Open Mexerica and try again")
            return
        }
        // Health may take long to answer, and taking it back from the Bot cannot wait for that.
        if app != "health" { busy = app }
        defer { if busy == app { busy = nil } }
        let now = await MexericaDeviceAppsClient.shared.runner.requestAccess(app)
        // Either answer on iOS's sheet settles it: still not asked means the sheet never came up.
        if app == "health", now == "not_determined" { failure = String(localized: "Open Mexerica and try again") }
        await revalidate()
    }
}

struct MexericaDeviceAppsSection: View {
    let screen: MexericaDeviceAppsScreen

    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @State private var confirmingHealth = false

    var body: some View {
        if !screen.offers.isEmpty {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Label("This iPhone", systemImage: "iphone").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.heading)
                    Text("Let a Bot use apps on this iPhone, only in its private chat with you. iOS asks once, only when you tap.")
                        .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
                if screen.bots.isEmpty {
                    Text("Create a Bot first to let it use apps on this iPhone.")
                        .font(Theme.Text.secondary).foregroundStyle(Theme.muted)
                } else {
                    Picker("Bot", selection: Binding(get: { screen.botId }, set: { id in
                        screen.botId = id
                        Task { await screen.revalidate() }
                    })) {
                        ForEach(screen.bots, id: \.sessionId) { bot in Text(bot.displayTitle).tag(bot.sessionId) }
                    }
                    ForEach(screen.rows, id: \.app) { row in rowView(row) }
                }
                ForEach(MexericaDeviceAppsWire.destinationApps(screen.offers), id: \.self) { app in
                    destinationsView(app, screen.destinations[app] ?? [])
                }
            } header: {
                Text("Device apps")
            }
            .listRowBackground(Theme.surface)
        }
        if let devices = screen.devices {
            Section {
                devicesView(devices)
            } header: {
                Text("Devices")
            }
            .listRowBackground(Theme.surface)
        }
    }

    @ViewBuilder
    private func devicesView(_ devices: MexericaDeviceAppsScreen.Devices) -> some View {
        switch devices {
        case .idle:
            Button("Load") { Task { await screen.loadDevices() } }
        case .loading:
            ProgressView().frame(maxWidth: .infinity)
        case .failed:
            Text("Could not load devices.").font(Theme.Text.secondary).foregroundStyle(Theme.muted)
            Button("Retry") { Task { await screen.loadDevices() } }
        case .loaded(let list):
            if list.isEmpty {
                Text("No other devices.").font(Theme.Text.secondary).foregroundStyle(Theme.muted)
            }
            ForEach(list, id: \.id) { deviceView($0) }
            Button("Refresh") { Task { await screen.loadDevices() } }
        }
    }

    private func deviceView(_ device: MexericaDeviceAppsModel.AccountDevice) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Label(device.name, systemImage: device.isPhone ? "iphone" : "laptopcomputer")
                    .font(.system(size: 15)).foregroundStyle(Theme.heading)
                Spacer(minLength: 8)
                if let online = device.online {
                    Text(online ? "Online" : "Offline").font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
            }
            Text(MexericaDeviceAppsLabels.connects(device.apps)).font(Theme.Text.caption).foregroundStyle(Theme.muted)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    /// The calendars or lists a Bot may write to, switched by the person; none until iOS gave access.
    @ViewBuilder
    private func destinationsView(_ app: String, _ items: [MexericaDeviceAppsWire.DestinationItem]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text(MexericaDeviceAppsLabels.destinationsTitle(app)).font(.system(size: 15)).foregroundStyle(Theme.heading)
                ForEach(items, id: \.id) { item in
                    VStack(alignment: .leading, spacing: 2) {
                        Toggle(isOn: Binding(get: { item.released }, set: { screen.release(app, item, on: $0) })) {
                            HStack(spacing: 6) {
                                Text(item.title).font(.system(size: 14)).foregroundStyle(Theme.heading).lineLimit(1)
                                if item.isDefault { Text("Default").font(Theme.Text.caption).foregroundStyle(Theme.muted) }
                            }
                        }
                        if let line = MexericaDeviceAppsLabels.sharedLine(app, item) {
                            Text(line).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
            .padding(.vertical, 4)
        }
    }

    @ViewBuilder
    private func rowView(_ row: MexericaDeviceAppsModel.Row) -> some View {
        let name = MexericaDeviceAppsLabels.app(row.app)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(name).font(.system(size: 15)).foregroundStyle(Theme.heading)
                Spacer(minLength: 8)
                if screen.busy == row.app { ProgressView().controlSize(.small) }
                Picker(selection: Binding(get: { row.access }, set: { access in choose(row, access) })) {
                    ForEach(row.choices, id: \.self) { Text(MexericaDeviceAppsLabels.access($0)).tag($0) }
                } label: {
                    Text(name)
                }
                .labelsHidden()
                .disabled(screen.busy != nil || screen.deviceId == nil)
                .accessibilityLabel(String(localized: "What this Bot can do in \(name)"))
            }
            VStack(alignment: .leading, spacing: 2) {
                if row.app == "health" { Text(MexericaDeviceAppsLabels.healthLine) }
                Text(MexericaDeviceAppsLabels.system(row))
                if !row.stillChecking { Text(MexericaDeviceAppsLabels.available(row)) }
                if row.asksEveryTime { Text("Asks you every time") }
            }
            .font(Theme.Text.caption).foregroundStyle(Theme.muted)
            .accessibilityElement(children: .combine)
            HStack(spacing: 16) {
                if row.canAsk {
                    Button("Allow in iOS") { Task { await screen.ask(row.app, active: phase == .active) } }
                        .disabled(screen.busy != nil)
                }
                if row.needsSettings {
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                }
                if row.canRevoke {
                    Button("Revoke", role: .destructive) { Task { await screen.set(row.app, .none) } }
                        .disabled(screen.busy != nil)
                        .accessibilityLabel(String(localized: "Revoke \(name) for this Bot"))
                }
            }
            .buttonStyle(.borderless)
            .font(.system(size: 14, weight: .medium))
        }
        .padding(.vertical, 4)
        .alert("Let this Bot read Health?", isPresented: row.app == "health" ? $confirmingHealth : .constant(false)) {
            Button("Cancel", role: .cancel) {}
            Button("Allow") { Task { await allowHealth(row) } }
        } message: {
            Text(MexericaDeviceAppsLabels.healthConsent)
        }
    }

    private func choose(_ row: MexericaDeviceAppsModel.Row, _ access: MexericaDeviceAppsModel.Access) {
        if row.needsConfirmation(access) { confirmingHealth = true } else { Task { await screen.set(row.app, access) } }
    }

    /// The person said yes to this Bot; iOS then asks which of the three to share. It shows nothing when it
    /// has asked before, so this never waits for the row to know that.
    private func allowHealth(_ row: MexericaDeviceAppsModel.Row) async {
        await screen.set(row.app, .read)
        if screen.failure == nil { await screen.ask(row.app, active: phase == .active) }
    }
}

/// Loads the section, and reads it all again, what the server offers included, each time the app
/// comes back to the front.
private struct MexericaDeviceAppsScreenLink: ViewModifier {
    let screen: MexericaDeviceAppsScreen
    let teamId: String

    @Environment(AuthSession.self) private var auth
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content
            .task(id: teamId) { await screen.load(token: auth.token, teamId: teamId) }
            .onChange(of: phase) { _, now in
                if now == .active { Task { await screen.load(token: auth.token, teamId: teamId) } }
            }
            .alert(
                screen.failure ?? "",
                isPresented: Binding(get: { screen.failure != nil }, set: { if !$0 { screen.failure = nil } })
            ) {
                Button("OK") { screen.failure = nil }
            }
    }
}

extension View {
    func mexericaDeviceAppsScreen(_ screen: MexericaDeviceAppsScreen, teamId: String) -> some View {
        modifier(MexericaDeviceAppsScreenLink(screen: screen, teamId: teamId))
    }
}
#else
import SwiftUI

/// The share extension has no device apps screen: the catalog it shares code with shows nothing.
@MainActor
final class MexericaDeviceAppsScreen {}

struct MexericaDeviceAppsSection: View {
    let screen: MexericaDeviceAppsScreen
    var body: some View { EmptyView() }
}

extension View {
    func mexericaDeviceAppsScreen(_ screen: MexericaDeviceAppsScreen, teamId: String) -> some View { self }
}
#endif
