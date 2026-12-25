import SwiftUI

/// A switch that is on is green (DESIGN.md §5), whatever tint its screen sets: the screens tint with
/// `heading`, which in dark is nearly white and hides the knob. A sheet opened from Home or from Jobs
/// does not inherit the style of the app's root, so each of those sets it again.
struct SwitchColor: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Toggle(configuration).tint(Theme.success)
    }
}
