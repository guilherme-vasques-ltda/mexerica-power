import LocalAuthentication
import SwiftUI

/// Settings -> Voice -> Before you drive: what Berga may do by voice in the next call from the car.
/// Given here only, with the iPhone unlocked by its owner right before it is sent; shown only where
/// the server offers it. It lasts minutes, serves one call and can be taken back at any time.
struct BergaDriveSection: View {
    @Environment(AuthSession.self) private var session
    @State private var drive: BergaDrive?
    @State private var actions: Set<String> = []
    @State private var bots: Set<String> = []
    @State private var minutes: Int?
    @State private var understood = false
    @State private var saving = false
    @State private var failure: String?

    /// The team and the Bots the car lists: the ones the phone showed last.
    /// The share extension compiles this folder without the car's files and never shows this screen.
    #if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
    private var teamId: String? { CarPlayAccount.current()?.teamId }
    private var ownBots: [(botId: String, name: String)] {
        CarPlayAccount.bots().filter { $0.teamId == teamId && !$0.name.isEmpty }.map { ($0.botId, $0.name) }
    }
    #else
    private var teamId: String? { nil }
    private var ownBots: [(botId: String, name: String)] { [] }
    #endif

    var body: some View {
        if let teamId, let drive, drive.version == BergaDriveModel.version {
            Section {
                if let active = BergaDriveModel.live(drive, teamId: teamId, now: Date()) {
                    Text("Allowed until \(active.expiresAt.formatted(date: .omitted, time: .shortened)), for one call.")
                    ForEach(active.actions, id: \.self) { Text(BergaDriveModel.actionName($0)).foregroundStyle(.secondary) }
                    if active.used {
                        Text("A call is using it. It ends with that call.").font(.footnote).foregroundStyle(.secondary)
                    }
                    Button("Stop allowing", role: .destructive) { end(teamId) }.disabled(saving)
                } else {
                    ForEach(BergaDriveModel.offered(drive), id: \.self) { action in
                        Toggle(BergaDriveModel.actionName(action), isOn: member(action, of: $actions))
                    }
                    if !ownBots.isEmpty {
                        DisclosureGroup("Bots that may help") {
                            ForEach(ownBots, id: \.botId) { bot in
                                Toggle(bot.name, isOn: member(bot.botId, of: $bots))
                            }
                        }
                    }
                    Picker("For how long", selection: Binding(get: { minutes ?? drive.minutes.first ?? 0 }, set: { minutes = $0 })) {
                        ForEach(drive.minutes, id: \.self) { Text(LiveCallSettingsSection.silenceName($0 * 60)).tag($0) }
                    }
                    Toggle("Anyone heard in the car can confirm an action. I understand.", isOn: $understood)
                    Button("Allow for the next call") { give(teamId, drive) }
                        .disabled(saving || !BergaDriveModel.canGive(drive, actions: actions, minutes: minutes ?? drive.minutes.first, understood: understood))
                }
                if let failure { Text(failure).foregroundStyle(Theme.attention) }
            } header: {
                Text("Before you drive")
            } footer: {
                Text("Let Berga act by voice in your next call from the car, and ask you to confirm each action out loud. Without this, Berga only tells you how the work is going. Messages and anything sensitive are still confirmed in the app.")
            }
            .listRowBackground(Theme.surface)
        } else {
            // Nothing to show until the server's answer is read; a server without it shows nothing.
            Color.clear.frame(height: 0).listRowBackground(Color.clear).task(id: session.token) { await load() }
        }
    }

    private func member(_ value: String, of set: Binding<Set<String>>) -> Binding<Bool> {
        Binding(get: { set.wrappedValue.contains(value) }, set: { on in
            if on { set.wrappedValue.insert(value) } else { set.wrappedValue.remove(value) }
        })
    }

    private func load() async {
        guard let token = session.token, let teamId else { return }
        drive = try? await LiveCallAPI.bergaDrive(teamId: teamId, token: token)
    }

    private func give(_ teamId: String, _ drive: BergaDrive) {
        guard let token = session.token, !saving, let minutes = minutes ?? drive.minutes.first else { return }
        saving = true
        failure = nil
        let body = BergaDriveModel.body(bots: ownBots.map(\.botId).filter(bots.contains), actions: actions, minutes: minutes)
        Task {
            defer { saving = false }
            // The owner of the iPhone, now: Face ID, Touch ID or the passcode, asked for each time.
            guard await Self.ownerIsHere() else {
                failure = String(localized: "This iPhone could not confirm it is you.")
                return
            }
            do {
                self.drive = try await LiveCallAPI.giveBergaDrive(body, teamId: teamId, token: token)
                understood = false
            } catch NuphosAPI.Failure.signInRequired {
                // Nothing was saved and nothing changed: only say what to do, in plain words.
                failure = NuphosAPI.Failure.signInRequired.errorDescription
            } catch NuphosAPI.Failure.reauthRequired {
                failure = NuphosAPI.Failure.reauthRequired.errorDescription
            } catch {
                failure = String(localized: "Could not save your choice")
                await load()
            }
        }
    }

    private func end(_ teamId: String) {
        guard let token = session.token, !saving else { return }
        saving = true
        failure = nil
        Task {
            defer { saving = false }
            do { drive = try await LiveCallAPI.endBergaDrive(teamId: teamId, token: token) } catch {
                failure = String(localized: "Could not save your choice")
                await load()
            }
        }
    }

    /// An iPhone with no passcode cannot tell its owner from anyone holding it: the answer is no.
    private static func ownerIsHere() async -> Bool {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return false }
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication,
                                                  localizedReason: String(localized: "Unlock to let Berga act by voice in your next call"))) ?? false
    }
}
