import SwiftUI

/// The last tab of the iPhone's bar: the person and their team, then every area that is not
/// Bots, Inbox or Tasks, each opening its own screen.
struct MexericaAreasPage: View {
    let user: NuphosUser
    let go: (MexericaAccountSheet.Destination) -> Void

    var body: some View {
        MexericaAccountSheet(user: user, go: go)
            .accessibilityIdentifier("home.areas")
    }
}
