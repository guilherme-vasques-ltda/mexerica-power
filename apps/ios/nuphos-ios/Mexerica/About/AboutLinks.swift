import Foundation

enum AboutLinkID: String {
    case documentation
    case website
    case support
    case terms
    case privacy
    case security
    case subprocessors
    case license
    case notices
    case artLicense
    case desktopDownload
    case iosBeta
    case chromeStore
}

enum AboutLinkGroup {
    case help, legal, downloads
}

struct AboutLink: Identifiable {
    let id: AboutLinkID
    let group: AboutLinkGroup
    let url: URL
}

enum AboutLinks {
    private static let docsLanguages: Set<String> = ["bn", "de", "en", "es-ar", "fr", "gn", "hi", "it", "pl", "pt-br", "pt-pt", "ru", "uk", "ur"]

    static func forLocale(_ locale: String) -> [AboutLink] {
        let parts = locale.lowercased().replacingOccurrences(of: "_", with: "-")
            .split(separator: "-", omittingEmptySubsequences: false)
        let language = parts.first.map(String.init) ?? ""
        let preferredDocs = switch language {
        case "pt": parts.dropFirst().first == "pt" ? "pt-pt" : "pt-br"
        case "es": "es-ar"
        default: language
        }
        let docsLanguage = docsLanguages.contains(preferredDocs) ? preferredDocs : "en"
        let rows: [(AboutLinkID, AboutLinkGroup, String)] = [
            (.documentation, .help, "https://docs.mexerica.app/\(docsLanguage)/introduction"),
            (.website, .help, localized(language,
                "https://mexerica.app/",
                "https://mexerica.app/pt/",
                "https://mexerica.app/es/")),
            (.support, .help, localized(language,
                "https://mexerica.app/support/",
                "https://mexerica.app/suporte/",
                "https://mexerica.app/es/support/")),
            (.terms, .legal, localized(language,
                "https://mexerica.app/terms/",
                "https://mexerica.app/termos/",
                "https://mexerica.app/es/terms/")),
            (.privacy, .legal, localized(language,
                "https://mexerica.app/privacy/",
                "https://mexerica.app/privacidade/",
                "https://mexerica.app/es/privacy/")),
            (.security, .legal, localized(language,
                "https://mexerica.app/security/",
                "https://mexerica.app/seguranca/",
                "https://mexerica.app/es/security/")),
            (.subprocessors, .legal, localized(language,
                "https://mexerica.app/subprocessors/",
                "https://mexerica.app/subprocessadores/",
                "https://mexerica.app/es/subprocessors/")),
            (.license, .legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/LICENSE"),
            (.notices, .legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/NOTICE"),
            (.artLicense, .legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/brand/LICENCA-DA-ARTE.md"),
            (.desktopDownload, .downloads, localized(language,
                "https://mexerica.app/download/",
                "https://mexerica.app/pt/download/",
                "https://mexerica.app/es/download/")),
            (.iosBeta, .downloads, localized(language,
                "https://mexerica.app/download/#iphone",
                "https://mexerica.app/pt/download/#iphone",
                "https://mexerica.app/es/download/#iphone")),
            (.chromeStore, .downloads, "https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf"),
        ]
        return rows.compactMap { id, group, href in
            URL(string: href).map { AboutLink(id: id, group: group, url: $0) }
        }
    }

    private static func localized(_ language: String, _ en: String, _ pt: String, _ es: String) -> String {
        switch language {
        case "pt": pt
        case "es": es
        default: en
        }
    }
}
