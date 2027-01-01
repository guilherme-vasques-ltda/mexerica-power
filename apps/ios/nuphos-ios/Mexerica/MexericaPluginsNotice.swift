import SwiftUI

/// Who runs a Mexerica Plugins connection and what it receives, shown before one is made.
struct MexericaPluginsNotice: View {
    /// The personal accounts the server may connect through Mexerica Plugins; GitHub and Linear sign in directly.
    static func covers(_ provider: String) -> Bool {
        ["gmail", "google-drive", "google-calendar", "outlook", "outlook-calendar", "onedrive", "microsoft-teams"].contains(provider)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Connections made through Mexerica Plugins are run by Composio, which stores the connection and receives the data of the requests made through it.", comment: "Legal text")
            Link(destination: URL(string: "https://www.mexerica.app/subprocessors")!) { Text("See the list of providers", comment: "Legal text") }
                .foregroundStyle(Theme.link)
                .accessibilityIdentifier("mexericaPlugins.providers")
        }
    }
}
