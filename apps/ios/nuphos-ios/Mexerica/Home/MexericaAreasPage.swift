import SwiftUI

/// The iPhone's Areas tab keeps each destination reachable even when it is not pinned.
struct MexericaAreasPage: View {
    let user: NuphosUser
    let go: (MexericaAccountSheet.Destination) -> Void
    var select: (HomePage) -> Void
    var inboxCount: Int

    var body: some View {
        MexericaAccountSheet(user: user, go: go, select: select, inboxCount: inboxCount)
            .accessibilityIdentifier("home.areas")
    }
}
