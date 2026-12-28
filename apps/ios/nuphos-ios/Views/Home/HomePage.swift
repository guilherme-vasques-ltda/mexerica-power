// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Compact screens can open directly on Berga when the team offers it.
enum HomePage: String, CaseIterable, Identifiable {
    /// `areas` is a tab of the iPhone's bottom bar only: everything that is not Bots, Inbox or Tasks.
    case berga, chats, agent, inbox, areas, runtimes, connectors

    var id: String { rawValue }

    var title: LocalizedStringKey {
        switch self {
        case .berga: "Berga"
        case .chats: "Bots"
        case .agent: "Tasks"
        case .inbox: "Inbox"
        case .areas: "Areas"
        case .runtimes: "Runtimes"
        case .connectors: "Connectors"
        }
    }
}

extension HomePage {
    /// Chats and Agents: the two tabs of the home list.
    var isHomeList: Bool { self == .chats || self == .agent }
}
