import SwiftUI

/// Light, dark or as the device is; kept on this device.
enum AppAppearance: String, CaseIterable {
    case system, light, dark
    static let key = "mexerica.appearance"

    var title: LocalizedStringKey {
        switch self {
        case .system: "Automatic"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    #if os(iOS) && !NUPHOS_SHARE_EXTENSION
    private var style: UIUserInterfaceStyle {
        switch self {
        case .system: .unspecified
        case .light: .light
        case .dark: .dark
        }
    }

    /// On the windows rather than the view tree, so sheets and system screens follow too.
    @MainActor func apply() {
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows where window.overrideUserInterfaceStyle != style { window.overrideUserInterfaceStyle = style }
        }
    }
    #endif
}

private struct AppAppearanceHost: ViewModifier {
    @AppStorage(AppAppearance.key) private var appearance = AppAppearance.system
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        content
            .onChange(of: appearance, initial: true) { _, chosen in chosen.apply() }
            // A window made since the last change, as a second one on iPad.
            .onChange(of: scenePhase) { _, _ in appearance.apply() }
        #else
        content
        #endif
    }
}

extension View {
    func mexericaAppearance() -> some View { modifier(AppAppearanceHost()) }
}
