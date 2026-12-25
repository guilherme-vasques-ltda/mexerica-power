import SwiftUI

extension View {
    /// An editor in a sheet with something to lose: the swipe down is held, and leaving asks first through `leaving`.
    func asksBeforeDiscarding(_ changed: Bool, busy: Bool, leaving: Binding<Bool>, discard: @escaping () -> Void) -> some View {
        interactiveDismissDisabled(busy || changed)
            .alert("Discard changes?", isPresented: leaving) {
                Button("Discard", role: .destructive, action: discard)
                Button("Keep editing", role: .cancel) {}
            }
    }
}

extension String {
    /// Whether a one-line field would be saved with another text: the spaces around it are not saved.
    func differsTrimmed(from saved: String?) -> Bool {
        trimmingCharacters(in: .whitespacesAndNewlines) != (saved ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
