import SwiftUI

/// The place "I don't understand" keeps while it is away, on a question and on an approval (MEP-1899).
/// It takes the taps that land on it, as the button does; a plain gap would not.
struct ExplainPlace: View {
    var body: some View {
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: 44)
            .contentShape(Rectangle())
            .onTapGesture {}
            .accessibilityHidden(true)
    }
}
