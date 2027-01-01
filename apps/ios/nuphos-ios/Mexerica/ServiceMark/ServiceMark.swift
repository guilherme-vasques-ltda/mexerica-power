import SwiftUI
import UIKit

/// Our icon for a kind of AI or service, where there is no icon of the brand's own.
struct ServiceMark: View {
    let kind: ServiceMarks.Kind
    var size: CGFloat = 16

    var body: some View {
        Image(kind.asset).renderingMode(.template).resizable().scaledToFit().foregroundStyle(Theme.brandAccent)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

extension ServiceMarks {
    /// The image of the brand's own icon; nil when the app has none, or while `BotAvatars.brandLogos` is off.
    static func brandIcon(_ name: String) -> String? {
        let asset = brandAsset(name)
        return BotAvatars.brandLogos && UIImage(named: asset) != nil ? asset : nil
    }
}
