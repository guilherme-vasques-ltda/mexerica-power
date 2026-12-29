import SwiftUI

/// Keep the conversation mounted under either drawer, including its draft and scroll position.
struct QuickPanel<Content: View>: View {
    let edge: HorizontalEdge
    var expanded = false
    let close: () -> Void
    let content: Content
    @Environment(\.layoutDirection) private var direction

    init(edge: HorizontalEdge, expanded: Bool = false, close: @escaping () -> Void, @ViewBuilder content: () -> Content) {
        self.edge = edge
        self.expanded = expanded
        self.close = close
        self.content = content()
    }

    var body: some View {
        GeometryReader { space in
            let width = space.size.width
            let partial = min(352, max(width * 0.76, min(276, width - 44)))
            ZStack(alignment: edge == .leading ? .leading : .trailing) {
                Color.black.opacity(0.24).ignoresSafeArea()
                    .onTapGesture(perform: close)
                    .accessibilityHidden(true)
                content
                    .frame(width: expanded ? width : partial)
                    .frame(maxHeight: .infinity, alignment: .top)
                    .background(Theme.surface.ignoresSafeArea())
                    .simultaneousGesture(DragGesture(minimumDistance: 20).onEnded { swipe in
                        let right = (edge == .trailing) == (direction == .leftToRight)
                        let distance = swipe.translation.width * (right ? 1 : -1)
                        if !expanded && distance > 52 && distance > abs(swipe.translation.height) * 1.5 { close() }
                    })
                    .accessibilityElement(children: .contain)
                    .accessibilityAddTraits(.isModal)
                    .accessibilityAction(.escape) { close() }
            }
        }
    }
}
