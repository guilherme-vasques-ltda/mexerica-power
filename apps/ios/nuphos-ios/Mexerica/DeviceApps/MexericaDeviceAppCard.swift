import SwiftUI

/// The card a Bot's change on a device waits on (MEP-194): which Bot, which app, which device and
/// what it would do, with Approve once and Decline. The call's own arguments are never shown, so
/// nothing of the person's data lands in the transcript but a removal's title and date, which name
/// the one item it deletes. Location asks here every time.
struct MexericaDeviceAppCard: View {
    let part: ChatPart.ToolPart
    let card: MexericaDeviceAppsModel.Card
    let bot: String
    let token: String?

    @State private var sent: Bool?
    @State private var sending = false
    @State private var failed = false

    static func card(_ part: ChatPart.ToolPart) -> MexericaDeviceAppsModel.Card? {
        guard part.toolName == "device_app", let input = part.input else { return nil }
        return MexericaDeviceAppsModel.card(toolName: part.toolName, input: try? JSONEncoder().encode(input))
    }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 15)) { context in
            let state = sent.map { $0 ? MexericaDeviceAppsModel.CardState.approved : .declined }
                ?? MexericaDeviceAppsModel.cardState(
                    state: part.state.rawValue, approved: part.output?["approved"]?.boolValue, card: card, now: context.date)
            VStack(alignment: .leading, spacing: 10) {
                Label("Use an app on your device", systemImage: "iphone.and.arrow.forward")
                    .font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.muted)
                Text(MexericaDeviceAppsLabels.summary(card, bot: bot))
                    .font(Theme.Text.body).foregroundStyle(Theme.heading)
                if let item = card.item.map(MexericaDeviceAppsLabels.item), !item.isEmpty {
                    Text(verbatim: item).font(Theme.Text.body).foregroundStyle(Theme.heading)
                }
                if state == .open {
                    HStack(spacing: 10) {
                        Button("Decline") { decide(false) }
                            .font(.callout.weight(.medium))
                            .padding(.horizontal, 16)
                            .frame(minHeight: 44)
                            .foregroundStyle(Theme.heading)
                            .background(Theme.sunken, in: RoundedRectangle(cornerRadius: Theme.Radius.button))
                            .buttonStyle(.plain)
                        Button("Approve once") { decide(true) }.prominentButton()
                        if sending { ProgressView().controlSize(.small) }
                    }
                    .disabled(sending || token == nil)
                    if failed {
                        Text("Could not answer this request").font(Theme.Text.caption).foregroundStyle(.red)
                    }
                } else {
                    Text(MexericaDeviceAppsLabels.cardState(state)).font(Theme.Text.caption).foregroundStyle(Theme.muted)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            .accessibilityElement(children: .contain)
        }
    }

    private func decide(_ approve: Bool) {
        guard let token else { return }
        sending = true
        failed = false
        Task {
            defer { sending = false }
            struct Decision: Encodable { let decision: String }
            do {
                _ = try await AgentChatAPI.send(
                    "POST", MexericaDeviceAppsModel.decisionPath(card.cardId), token: token,
                    body: Decision(decision: approve ? "approve" : "reject"), timeout: 15)
                sent = approve
            } catch {
                failed = true
            }
        }
    }
}
