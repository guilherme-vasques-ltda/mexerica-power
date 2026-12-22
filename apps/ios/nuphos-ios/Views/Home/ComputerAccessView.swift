import SwiftUI

/// What the bot may do on each computer without asking (MEP-393). Off by
/// default; only who manages a computer sees its switches, and anything off
/// asks in the chat first. Changes go through the team route the Desktop uses.
struct ComputerAccessView: View {
    @Environment(AuthSession.self) private var session
    @Environment(AgentStore.self) private var store: AgentStore?
    @State private var devices: [AgentDevice] = []
    @State private var loading = true
    @State private var saving = false
    @State private var error: String?
    @State private var stopping: AgentDevice?

    private var managed: [AgentDevice] {
        devices.filter { $0.canManage && $0.box == nil }
            .sorted { $0.label.localizedStandardCompare($1.label) == .orderedAscending }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Theme.Space.large) {
                VStack(alignment: .leading, spacing: Theme.Space.small) {
                    Text("What the bot may do without asking")
                        .font(.system(size: 22, weight: .semibold)).foregroundStyle(Theme.heading)
                    Text("On by default on your own computer, off on a team computer. What you turn on here, the bot does by itself while you are away; anything off asks you in the chat first, and nothing runs without your answer. While you hold a computer's screen from your phone, the bot pauses.")
                        .font(.system(size: 15)).foregroundStyle(Theme.body)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.bottom, Theme.Space.small)

                if loading { ProgressView().frame(maxWidth: .infinity).padding() }
                ForEach(managed, id: \.deviceId) { device in
                    VStack(alignment: .leading, spacing: Theme.Space.medium) {
                        HStack(spacing: Theme.Space.medium) {
                            LucideIcon("laptop")
                                .font(.system(size: 20)).foregroundStyle(Theme.body)
                                .frame(width: 42, height: 42)
                                .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                            VStack(alignment: .leading, spacing: 6) {
                                Text(device.label)
                                    .font(.system(size: 16, weight: .medium)).foregroundStyle(Theme.heading)
                                HStack(spacing: 6) {
                                    Circle().fill(device.online == true ? Theme.success : Theme.muted.opacity(0.5))
                                        .frame(width: 6, height: 6)
                                    Text(device.online == true ? "Online" : "Offline")
                                        .font(.system(size: 13)).foregroundStyle(Theme.muted)
                                }
                            }
                        }
                        switchRow(device, kind: "screen", title: "See the screen",
                                  body: "The bot can look at what is on this screen and read windows. Screenshots can carry what is on screen back to the chat.")
                        switchRow(device, kind: "apps", title: "Open and use apps",
                                  body: "The bot can click and type in apps on this computer. It can act in your name in whatever is open.")
                        switchRow(device, kind: "terminal", title: "Use the terminal",
                                  body: "The bot can run commands in a terminal on this computer. A command can read, change or delete files.")
                        stopRow(device)
                    }
                    .padding(Theme.Space.large)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: Theme.Radius.card))
                    .overlay(RoundedRectangle(cornerRadius: Theme.Radius.card).stroke(Theme.outline, lineWidth: 0.5))
                }
                if !loading && managed.isEmpty {
                    Text("No computers you manage in this team.")
                        .foregroundStyle(Theme.muted)
                        .padding(Theme.Space.large)
                }
                if let error {
                    VStack(alignment: .leading, spacing: Theme.Space.small) {
                        Text(error).foregroundStyle(Theme.attention)
                        Button("Try again") { Task { await load() } }
                    }
                }
            }
            .padding(Theme.Space.page)
        }
        .background(Theme.canvas)
        .navigationTitle("Computer access")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .task { await load() }
        .confirmationDialog("Stop bots on \(stopping?.label ?? "")?", isPresented: Binding(get: { stopping != nil }, set: { if !$0 { stopping = nil } }),
                            titleVisibility: .visible, presenting: stopping) { device in
            Button("Stop bots", role: .destructive) { Task { await stop(deviceId: device.deviceId) } }
        } message: { _ in
            Text("Bots stop using the screen, apps and terminal of this computer. Only the computer itself can resume them.")
        }
    }

    /// MEP-1145: shown only when the computer says whether it is paused. Only the computer itself resumes.
    @ViewBuilder
    private func stopRow(_ device: AgentDevice) -> some View {
        if device.computerPaused == true {
            Label("Bots paused on this computer", systemImage: "pause.circle")
                .font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.attention)
                .accessibilityIdentifier("bots-paused.\(device.deviceId)")
        } else if device.computerPaused == false {
            Button("Stop bots") { stopping = device }
                .buttonStyle(.bordered).tint(Theme.heading)
                .disabled(loading || saving || device.online != true)
                .accessibilityIdentifier("stop-bots.\(device.deviceId)")
        }
    }

    private func stop(deviceId: String) async {
        guard let token = session.token, let teamId = store?.selectedTeam?.id else { return }
        saving = true
        defer { saving = false }
        do {
            struct Body: Encodable { let paused = true }
            _ = try await AgentChatAPI.send("PUT", "teams/\(teamId)/computers/\(deviceId)/computer-access", token: token, body: Body())
            // The computer says it is paused just after it answers.
            for _ in 1...3 {
                await load()
                if managed.first(where: { $0.deviceId == deviceId })?.computerPaused != false { break }
                try? await Task.sleep(for: .seconds(1))
            }
        } catch AgentChatAPI.Conflict.runtimeOffline {
            error = String(localized: "The computer is offline. Open it and try again.")
        } catch { self.error = String(localized: "Could not stop the bots on this computer") }
    }

    private func switchRow(_ device: AgentDevice, kind: String, title: String, body: String) -> some View {
        Toggle(isOn: Binding(
            get: { value(device, kind) },
            set: { enabled in Task { await save(deviceId: device.deviceId, kind: kind, enabled: enabled) } }
        )) {
            VStack(alignment: .leading, spacing: 6) {
                Text(title).font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.heading)
                Text(body).font(.system(size: 13)).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(Theme.heading)
        .disabled(loading || saving || device.online != true)
        .accessibilityIdentifier("computer-access.\(device.deviceId).\(kind)")
    }

    private func value(_ device: AgentDevice, _ kind: String) -> Bool {
        switch kind {
        case "screen": return device.computerAccess?.screen == true
        case "apps": return device.computerAccess?.apps == true
        default: return device.computerAccess?.terminal == true
        }
    }

    private func load() async {
        guard let token = session.token, let teamId = store?.selectedTeam?.id else { loading = false; return }
        loading = true
        defer { loading = false }
        do {
            struct Envelope: Decodable { let devices: [AgentDevice] }
            let data = try await AgentChatAPI.send(
                "GET", "agent/devices", query: [URLQueryItem(name: "teamId", value: teamId)],
                token: token, body: Optional<Int>.none)
            devices = try JSONDecoder().decode(Envelope.self, from: data).devices
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private func save(deviceId: String, kind: String, enabled: Bool) async {
        guard let token = session.token, let teamId = store?.selectedTeam?.id else { return }
        saving = true
        defer { saving = false }
        do {
            struct Body: Encodable { var screen: Bool?; var apps: Bool?; var terminal: Bool? }
            var body = Body()
            switch kind {
            case "screen": body.screen = enabled
            case "apps": body.apps = enabled
            default: body.terminal = enabled
            }
            struct Saved: Decodable { let screen: Bool?; let apps: Bool?; let terminal: Bool? }
            let data = try await AgentChatAPI.send(
                "PUT", "teams/\(teamId)/computers/\(deviceId)/computer-access",
                token: token, body: body)
            _ = try JSONDecoder().decode(Saved.self, from: data)
            await load()
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}
