import SwiftUI

/// The first-computer invitation as the first row of Conversations: it scrolls away with the list.
struct ConnectComputerCard: View {
    /// A Box still coming up, which is awaited rather than asked for.
    let startingBox: String?
    let connect: () -> Void
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                if startingBox == nil {
                    Image("NuphosMark").resizable().scaledToFit().frame(width: 28, height: 28).accessibilityHidden(true)
                } else {
                    ProgressView().tint(Theme.muted).frame(width: 28, height: 28)
                }
                title.font(.callout.weight(.semibold)).foregroundStyle(Theme.heading)
            }
            message.font(.footnote).foregroundStyle(Theme.muted)
            if startingBox == nil {
                Button("Set up a computer", action: connect).prominentButton().controlSize(.small)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.outline, lineWidth: 1 / displayScale))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("bots.connect-computer")
    }

    private var title: Text {
        if let startingBox { return Text("\(startingBox) is getting ready") }
        return Text("Connect your first runtime")
    }

    private var message: Text {
        startingBox == nil
            ? Text("Connect a computer so your Bots and tasks have a place to work.")
            : Text("It will show up here as soon as it is online. This can take a minute or two.")
    }
}
