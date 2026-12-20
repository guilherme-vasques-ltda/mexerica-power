import SwiftUI

/// A removed person's face: no photo, initials or color, a person glyph on the neutral surface.
struct MexericaRemovedAvatar: View {
    var size: CGFloat = 28

    var body: some View {
        LucideIcon("user-round", size: size * 0.55)
            .foregroundStyle(Theme.muted)
            .frame(width: size, height: size)
            .background(Theme.sunken, in: Circle())
            .overlay(Circle().strokeBorder(Theme.hairline, lineWidth: 1))
            .accessibilityElement()
            .accessibilityLabel(MexericaRemovedPerson.label)
    }
}
