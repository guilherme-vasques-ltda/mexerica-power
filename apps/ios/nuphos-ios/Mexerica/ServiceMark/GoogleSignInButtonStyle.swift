import SwiftUI

/// Google's own button colours, which its rules ask for beside the coloured "G"
/// (developers.google.com/identity/branding-guidelines).
struct GoogleSignInButtonStyle: ButtonStyle {
    let dark: Bool

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 10)
        configuration.label
            .font(.callout.weight(.medium))
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .foregroundStyle(Color(hex: dark ? 0xE3E3E3 : 0x1F1F1F))
            .background(Color(hex: dark ? 0x131314 : 0xFFFFFF), in: shape)
            .overlay(shape.strokeBorder(Color(hex: dark ? 0x8E918F : 0x747775)))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
    }
}
