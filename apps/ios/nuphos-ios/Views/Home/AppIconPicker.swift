// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if os(iOS)
import SwiftUI
import UIKit

/// The Home Screen icon. The icons are rendered from brand/ by apps/ios/mexerica/render-app-icons.py;
/// B2 is the primary AppIcon, every other one (A is the app icon too) is the alternate
/// icon set `AppIcon-<id>`.
struct AppIconPicker: View {
    private static let characters = ["Mexerica 1", "Mexerica 2", "Mexerica 3", "Mexerica 4", "Mexerica 5"]
    private static let layouts = (1...3).map { String(localized: "variant \($0)") }
    static let icons: [(id: String, name: String)] = [("A", "Mexerica")]
        + zip("BCDEF", characters).flatMap { letter, character in
            layouts.enumerated().map { ("\(letter)\($0.offset + 1)", "\(character), \($0.element)") }
        }

    static var current: String {
        #if NUPHOS_SHARE_EXTENSION
        return "B2"
        #else
        return UIApplication.shared.alternateIconName.map { String($0.dropFirst("AppIcon-".count)) } ?? "B2"
        #endif
    }

    @State private var selected = Self.current

    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 64), spacing: 16)], spacing: 16) {
                ForEach(Self.icons, id: \.id) { icon in
                    Button {
                        selected = icon.id
                        #if !NUPHOS_SHARE_EXTENSION
                        UIApplication.shared.setAlternateIconName(icon.id == "B2" ? nil : "AppIcon-\(icon.id)") { error in
                            if error != nil { selected = Self.current }
                            PushNotifications.shared.appIconChanged()
                        }
                        #endif
                    } label: {
                        Image("AppIconPreview-\(icon.id)")
                            .resizable()
                            .scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .padding(3)
                            .overlay {
                                RoundedRectangle(cornerRadius: 17, style: .continuous)
                                    .stroke(selected == icon.id ? Color.accentColor : .clear, lineWidth: 2.5)
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(icon.name)
                    .accessibilityAddTraits(selected == icon.id ? .isSelected : [])
                }
            }
            .padding()
        }
        .background(Theme.canvas)
        .navigationTitle("App icon")
        .navigationBarTitleDisplayMode(.inline)
    }
}
#endif
