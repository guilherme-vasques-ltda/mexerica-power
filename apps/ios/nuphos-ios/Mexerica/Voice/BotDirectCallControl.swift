#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import Combine
import Dispatch
import Observation
import SwiftUI

@MainActor @Observable
final class BotDirectCallControl {
    private struct Availability: Equatable {
        let bot: ObjectIdentifier
        let blocker: LiveCallBlocker?
    }

    private var availability: Availability?
    @ObservationIgnored private var offer: LiveCallEntry?

    func receive(_ offer: LiveCallEntry?, from bot: ChatSession) {
        self.offer = offer
        let next = offer.map { Availability(bot: ObjectIdentifier(bot), blocker: $0.blocker) }
        if availability != next { availability = next }
    }

    func remove(_ bot: ChatSession) {
        if availability?.bot == ObjectIdentifier(bot) { receive(nil, from: bot) }
    }

    func entry(_ target: @escaping () -> ChatSession?) -> LiveCallEntry? {
        guard let availability, let bot = target(), availability.bot == ObjectIdentifier(bot) else { return nil }
        return LiveCallEntry(blocker: availability.blocker) {
            guard target() === bot, self.availability?.bot == ObjectIdentifier(bot),
                  let offer = self.offer, offer.blocker == nil else { return }
            offer.start()
        }
    }
}

struct BotDirectCallSource: View {
    @Environment(\.mexericaLiveCall) private var offer
    let receive: (LiveCallEntry?) -> Void

    var body: some View {
        Color.clear
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .onAppear { receive(offer) }
            .onReceive(Just(offer).receive(on: DispatchQueue.main), perform: receive)
    }
}
#endif
