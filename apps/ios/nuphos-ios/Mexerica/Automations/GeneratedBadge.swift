#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import SwiftUI

struct GeneratedBadge: View {
    let source: String?

    var body: some View {
        if source == "agent" || source == "automation" {
            Text("Auto Generated")
                .font(.caption2.weight(.medium))
                .foregroundStyle(Theme.heading)
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(Color.gray.opacity(0.15), in: Capsule())
        }
    }
}
#endif
