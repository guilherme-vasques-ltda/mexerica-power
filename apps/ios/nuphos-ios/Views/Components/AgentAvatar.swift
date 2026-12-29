// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// A Bot wears its face; a Task (no face) shows its runtime mark (#1691).
struct AgentAvatar: View {
    let agentId: String
    let runtime: String?
    var size: CGFloat = 24
    var showBadge = true
    var avatarBackground: String?
    @Environment(\.layoutDirection) private var layoutDirection
    @AppStorage(BotAvatars.enabledKey, store: BotAvatars.defaults) private var enabled = true

    var body: some View {
        Group {
            if enabled, let face = BotFaces.shared.face(for: agentId) {
                let photoURL = BotAvatars.uploadedURL(face, apiBase: NuphosAPI.baseURL)
                let artworkSize = size / 1.18
                let badgeSize: CGFloat = (size <= 24 ? 9 : max(12, (size / 3).rounded())) + 2
                // A face this build doesn't ship falls back to the one the id derives, as on Desktop.
                Group {
                    if let url = photoURL {
                        RemoteImage(url: url) { phase in
                            if let image = phase.image {
                                image.resizable().scaledToFill()
                                    .frame(width: size, height: size)
                                    .clipShape(Circle())
                            } else {
                                Image(BotAvatars.asset(for: agentId)).resizable().scaledToFit().frame(width: artworkSize, height: artworkSize)
                            }
                        }
                    } else {
                        Image(BotAvatars.asset(named: face) ?? BotAvatars.asset(for: agentId)).resizable().scaledToFit().frame(width: artworkSize, height: artworkSize)
                    }
                }
                    .frame(width: size, height: size)
                    // Only a picked tint draws a disc, as on Desktop; no disc when none was chosen.
                    .background {
                        let chosen = avatarBackground ?? BotFaces.shared.background(for: agentId)
                        if let chosen, BotAvatars.backgrounds[chosen] != nil {
                            Circle().fill(Theme.avatarBackground(chosen))
                        }
                    }
                    .overlay(alignment: .bottomTrailing) {
                        if showBadge, runtime != nil {
                            AgentRuntimeBadge(runtime: runtime, size: badgeSize)
                                .offset(x: layoutDirection == .rightToLeft ? -badgeOffset(badgeSize) : badgeOffset(badgeSize),
                                        y: badgeOffset(badgeSize))
                        }
                    }
                    .compositingGroup()
            } else {
                RuntimeMark(runtime: runtime, size: min(size, 16))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private func badgeOffset(_ badgeSize: CGFloat) -> CGFloat {
        badgeSize / 2 - size / 2 + size / sqrt(8)
    }
}

/// Decorative mark shared with the group avatar's topmost badge layer.
struct AgentRuntimeBadge: View {
    let runtime: String?
    let size: CGFloat
    var body: some View {
        mark(size: max(1, size - 2))
            .foregroundStyle(Theme.muted)
            .padding(1)
            .background(Theme.surface, in: Circle())
            .accessibilityHidden(true)
    }

    /// One colour, drawn for this size; the lists show the brand's own icon.
    @ViewBuilder private func mark(size: CGFloat) -> some View {
        if let logo = BotAvatars.runtimeMark(runtime) {
            Image(logo).resizable().scaledToFit().frame(width: size, height: size)
        } else {
            RuntimeMark(runtime: runtime, size: size)
        }
    }
}
