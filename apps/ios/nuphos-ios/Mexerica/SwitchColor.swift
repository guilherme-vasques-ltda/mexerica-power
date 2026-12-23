import SwiftUI

/// A switch that is on takes the action color (DESIGN.md §5), whatever tint its screen sets: the screens
/// tint with `heading`, which in dark is nearly white and hides the knob.
struct ActionColorSwitch: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Toggle(configuration).tint(Theme.actionPrimary)
    }
}
