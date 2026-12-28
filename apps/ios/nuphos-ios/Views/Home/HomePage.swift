import SwiftUI

/// Home opens on Bots, even before the first Bot is created.
enum HomePage: String, CaseIterable, Identifiable {
    /// `areas` is a tab of the iPhone's bottom bar only: everything that is not Bots, Inbox or Tasks.
    case chats, agent, inbox, areas, runtimes, connectors

    var id: String { rawValue }

    var title: LocalizedStringKey {
        switch self {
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
