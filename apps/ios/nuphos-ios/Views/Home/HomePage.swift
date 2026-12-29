// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Compact screens can open directly on Berga when the team offers it.
enum HomePage: String, CaseIterable, Identifiable {
    case berga, chats, agent, inbox, areas, you, runtimes, connectors

    var id: String { rawValue }

    var title: LocalizedStringKey {
        switch self {
        case .berga: "Berga"
        case .chats: "Conversations"
        case .agent: "Tasks"
        case .inbox: "Inbox"
        case .areas: "Areas"
        case .you: "You"
        case .runtimes: "Runtimes"
        case .connectors: "Connectors"
        }
    }
}

extension HomePage {
    /// Chats and Agents: the two tabs of the home list.
    var isHomeList: Bool { self == .chats || self == .agent }
}
