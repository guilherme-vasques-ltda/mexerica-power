// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
#if canImport(UIKit)
import UIKit

private final class BotAvatarBundle: NSObject {}
#endif

/// A Bot's face is a Mexeriquinha (packages/mexeriquinhas); the hash matches Desktop's mexeriquinhas.ts.
enum BotAvatars {
    /// Uploaded Bot photos belong only to the backend currently in use.
    static func uploadedURL(_ raw: String, apiBase: URL) -> URL? {
        func port(_ url: URL) -> Int? {
            url.port ?? (url.scheme?.lowercased() == "https" ? 443 : url.scheme?.lowercased() == "http" ? 80 : nil)
        }
        guard raw.count <= 2048, let url = URL(string: raw),
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.scheme?.lowercased() == apiBase.scheme?.lowercased(), url.host?.lowercased() == apiBase.host?.lowercased(),
              url.host != nil, port(url) == port(apiBase),
              ["https", "http"].contains(url.scheme?.lowercased() ?? ""),
              (URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath ?? "").range(of: #"^/avatars/[0-9a-f]{24}/[0-9a-f]{64}\.webp$"#, options: .regularExpression) != nil
        else { return nil }
        return url
    }

    static let enabledKey = "nuphos.botAvatars"

    /// Shared with the notification extension, which shows the avatar on pushes.
    static let defaults: UserDefaults = {
        migratedDefaults(legacy: .standard, shared: UserDefaults(suiteName: "group.computer.mexerica.appios") ?? .standard)
    }()

    /// Migrate once; later shared-suite changes take precedence over the old value.
    static func migratedDefaults(legacy: UserDefaults, shared: UserDefaults) -> UserDefaults {
        if shared.object(forKey: enabledKey) == nil, let old = legacy.object(forKey: enabledKey) {
            shared.set(old, forKey: enabledKey)
        }
        return shared
    }

    static var enabled: Bool { defaults.object(forKey: enabledKey) as? Bool ?? true }
    static let base = "base"

    /// The faces offered when picking one.
    static let choices = MexeriquinhaCatalog.defaults

    /// How many defaults an id picks from: fixed, so appending a default changes nobody's face.
    static let derivedCount = 21

    /// The default role an id selects, as Desktop's `derivedMexeriquinha` and the server's `derivedAvatar`.
    static func derived(for id: String) -> String {
        var hash: UInt32 = 2166136261
        // JS for…of iterates code points, but charCodeAt(0) takes the first UTF-16 unit.
        for scalar in id.unicodeScalars {
            let unit = scalar.value > 0xFFFF ? 0xD800 + ((scalar.value - 0x10000) >> 10) : scalar.value
            hash = (hash ^ unit) &* 16777619
        }
        return MexeriquinhaCatalog.defaults[Int(hash % UInt32(derivedCount))]
    }

    /// The image for a picked face: a Mexeriquinha role or `base`. A face name from before the
    /// Mexeriquinhas has none, so it shows the face its id selects, as on Desktop.
    static func asset(named avatar: String) -> String? {
        (avatar == base ? base : MexeriquinhaCatalog.art[avatar]).map { "mexeriquinha-" + $0 }
    }

    static func asset(for id: String) -> String {
        asset(named: derived(for: id)) ?? "mexeriquinha-" + base
    }

    /// The faces before the Mexeriquinhas, which a server without them still pushes.
    static let legacyFaces = [
        "01-vermeer-girl",
        "02-leonardo",
        "03-mona-lisa",
        "04-venus",
        "05-rembrandt",
        "06-beethoven",
        "07-ada",
        "08-socrates",
        "09-frida",
        "10-van-gogh",
        "11-mozart",
        "12-newton",
        "13-shakespeare",
        "14-napoleon",
        "15-cleopatra",
        "16-athena",
        "17-the-scream",
        "18-american-gothic",
        "19-the-fifer",
        "20-son-of-man",
        "21-the-milkmaid",
        "22-lady-with-an-ermine",
        "23-girl-with-peaches",
        "24-the-blue-boy",
        "25-infanta",
        "26-the-swing",
        "27-the-astronomer",
        "28-the-sleeping-gypsy",
        "29-amelia-earhart",
    ]

    /// The Mexeriquinha a push carrying only a face from before them shows: one per old face,
    /// so a Bot keeps one face across its pushes without its id.
    static func legacyMexeriquinha(_ avatar: String) -> String? {
        legacyFaces.firstIndex(of: avatar).map { MexeriquinhaCatalog.defaults[$0 % derivedCount] }
    }

    /// A face's name as a person reads it.
    static func label(_ avatar: String) -> String {
        MexeriquinhaCatalog.names[avatar] ?? avatar
    }

    /// The one switch between the brands' own icons and ours, in the app, the widget and the notification.
    static let brandLogos = true

    /// The mark on a face, a widget and a notification: the brand's, else our AI icon. Claude's needs
    /// Anthropic's permission, so it is never in the app.
    static func runtimeMark(_ runtime: String?) -> String? {
        runtimeLogo(runtime).map { brandLogos && $0 != "logo-claude" ? $0 : "mx-kind-ai" }
    }

    /// Canonical runtime asset mapping shared by the app and notification extension.
    static func runtimeLogo(_ runtime: String?) -> String? {
        switch runtime {
        case "claude-code": "logo-claude"
        case "codex": "logo-openai"
        case "grok": "logo-grok"
        case "antigravity": "logo-antigravity"
        case "opencode": "logo-opencode"
        case "dsh": "logo-deepseek"
        case "hermes": "logo-hermes"
        case "pi": "logo-pi"
        case "cursor": "logo-cursor"
        case "codebuddy": "logo-codebuddy"
        case "maritaca": "logo-maritaca"
        case "openrouter": "logo-openrouter"
        case "minimax": "logo-minimax"
        default: nil
        }
    }

    /// The tints a Bot's character may sit on (`avatar.*` in packages/design-tokens).
    /// The characters are drawn for light discs, so the tints stay light in the dark.
    /// A Bot without one sits on white.
    static let backgrounds: [String: UInt32] = [
        "sand": 0xF2E7D3, "peach": 0xF8DCCB, "rose": 0xF6D5DE, "lilac": 0xE5DCF5,
        "sky": 0xD6E6F7, "mint": 0xD3EEDF, "sage": 0xE1E9D1, "slate": 0xE1E4EA,
    ]

    /// None, unset or a tint this build doesn't know is a white disc.
    static func backgroundHex(_ name: String?) -> UInt32 {
        name.flatMap { backgrounds[$0] } ?? 0xFFFFFF
    }

    /// A Bot shows its own face; a Task (no avatar) its runtime's mark. Old payloads,
    /// unknown faces and runtimes this build has no logo for keep the app icon.
    static func notificationIdentity(_ userInfo: [AnyHashable: Any]) -> (avatar: String?, provider: String?, background: String?)? {
        guard let identity = userInfo["agentIdentity"] as? [String: Any] else { return nil }
        let provider = identity["provider"] as? String
        guard identity["isBot"] as? Bool == true else { return runtimeMark(provider) == nil ? nil : (nil, provider, nil) }
        let legacy = (identity["avatar"] as? String).flatMap(legacyMexeriquinha)
        let face = [identity["mexeriquinha"] as? String, identity["avatar"] as? String, legacy].compactMap { $0 }.first { asset(named: $0) != nil }
        guard let face else { return nil }
        return (face, provider, identity["background"] as? String)
    }


    #if canImport(UIKit)
    /// Bitmap for INPerson, also exercised directly without delivering a notification.
    static func notificationPNG(avatar: String?, provider: String?, background: String? = nil) -> Data? {
        let bundle = Bundle(for: BotAvatarBundle.self)
        let logo = runtimeMark(provider).flatMap { UIImage(named: $0, in: bundle, compatibleWith: nil) }
        let mark = logo?.withTintColor(.label, renderingMode: .alwaysOriginal)
        let size = CGSize(width: 120, height: 120)
        guard let avatar else {
            guard let mark else { return nil }
            return UIGraphicsImageRenderer(size: size).pngData { context in
                UIColor.systemBackground.setFill()
                context.fill(CGRect(origin: .zero, size: size))
                mark.draw(in: CGRect(x: 30, y: 30, width: 60, height: 60))
            }
        }
        guard let asset = asset(named: avatar),
              let face = UIImage(named: asset, in: bundle, compatibleWith: nil) else { return nil }
        return UIGraphicsImageRenderer(size: size).pngData { context in
            let tint = backgroundHex(background)
            UIColor(red: CGFloat(tint >> 16 & 0xFF) / 255, green: CGFloat(tint >> 8 & 0xFF) / 255,
                    blue: CGFloat(tint & 0xFF) / 255, alpha: 1).setFill()
            context.cgContext.fillEllipse(in: CGRect(origin: .zero, size: size))
            face.draw(in: CGRect(origin: .zero, size: size))
            if let mark {
                let disc = CGRect(x: 74, y: 74, width: 32, height: 32)
                UIColor.systemBackground.setFill()
                context.cgContext.fillEllipse(in: disc)
                mark.draw(in: disc.insetBy(dx: 3, dy: 3))
            }
        }
    }
    #endif

}
