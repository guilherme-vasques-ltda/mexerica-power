import SwiftUI
import UIKit

/// What the Vault screen keeps about starting the Vault again (MEP-731): the server's announcement,
/// the notice on a retired iPhone, and the flow while it is open.
@MainActor
@Observable
final class VaultRestartModel {
    private(set) var opened: VaultRestartNotice.Opened?
    var flow: VaultRestartFlow?

    func open(routes: VaultRestartRoutes) async {
        opened = await VaultRestartNotice.onOpen(routes: routes)
    }

    /// A start whose answer was lost, found again when the Vault screen opens; a failure leaves it for the next time.
    func reconcile(routes: VaultRestartRoutes, keys: RestartKeys) async -> Bool {
        guard opened?.announced == true else { return false }
        return (try? await VaultRestartFlow.reconcile(routes: routes, keys: keys)) == true
    }

    func start(routes: VaultRestartRoutes, keys: RestartKeys) {
        flow = VaultRestartFlow(routes: routes, keys: keys, deviceName: String("\(UIDevice.current.name) (iOS)".prefix(64)))
    }
}

/// The Vault screen's section: the notice when this iPhone was left out, and the way in when it is not in the Vault.
struct VaultRestartSection: View {
    let model: VaultRestartModel
    let store: VaultStore
    let token: String
    let userId: String

    var body: some View {
        if let notice = model.opened?.notice {
            Section { Text(notice).foregroundStyle(Theme.body) }.listRowBackground(Theme.surface)
        }
        if VaultRestartNotice.offered(announced: model.opened?.announced == true, thisDevice: store.thisDevice) {
            Section {
                VaultRestartEntry {
                    model.start(routes: VaultRestartAPI(token: token), keys: PhoneRestartKeys(userId: userId, trust: store.trust, server: NuphosAPI.baseURL(for: token).absoluteString))
                }
            }
            .listRowBackground(Theme.surface)
        }
    }
}

extension View {
    /// Asks the server once whether it offers starting the Vault again, finds a start whose answer was lost,
    /// and shows the flow while it is open.
    func vaultRestart(_ model: VaultRestartModel, store: VaultStore, token: String, userId: String) -> some View {
        task {
            let routes = VaultRestartAPI(token: token)
            await model.open(routes: routes)
            if await model.reconcile(routes: routes, keys: PhoneRestartKeys(userId: userId, trust: store.trust, server: NuphosAPI.baseURL(for: token).absoluteString)) {
                await store.load()
                await model.open(routes: routes)
            }
        }
            .sheet(isPresented: Binding { model.flow != nil } set: { if !$0 { model.flow = nil } }) {
                if let flow = model.flow {
                    VaultRestartView(flow: flow) { done in
                        model.flow = nil
                        guard done else { return }
                        Task {
                            await store.load()
                            await model.open(routes: VaultRestartAPI(token: token))
                        }
                    }
                }
            }
    }
}
