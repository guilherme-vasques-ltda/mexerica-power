package ai.nuphos.android.mexerica.about

internal enum class AboutLinkId {
    documentation,
    website,
    support,
    terms,
    privacy,
    security,
    subprocessors,
    license,
    notices,
    artLicense,
    desktopDownload,
    iosBeta,
    chromeStore,
}

internal enum class AboutLinkGroup { help, legal, downloads }

internal data class AboutLink(val id: AboutLinkId, val group: AboutLinkGroup, val href: String)

internal object AboutLinks {
    private val docsLanguages = setOf("bn", "de", "en", "es-ar", "fr", "gn", "hi", "it", "pl", "pt-br", "pt-pt", "ru", "uk", "ur")

    fun forLocale(locale: String): List<AboutLink> {
        val parts = locale.lowercase().replace('_', '-').split('-')
        val language = parts[0]
        val preferredDocs = when (language) {
            "pt" -> if (parts.getOrNull(1) == "pt") "pt-pt" else "pt-br"
            "es" -> "es-ar"
            else -> language
        }
        val docsLanguage = if (preferredDocs in docsLanguages) preferredDocs else "en"
        return listOf(
            AboutLink(AboutLinkId.documentation, AboutLinkGroup.help, "https://docs.mexerica.app/$docsLanguage/introduction"),
            AboutLink(AboutLinkId.website, AboutLinkGroup.help, localized(language,
                "https://mexerica.app/",
                "https://mexerica.app/pt/",
                "https://mexerica.app/es/")),
            AboutLink(AboutLinkId.support, AboutLinkGroup.help, localized(language,
                "https://mexerica.app/support/",
                "https://mexerica.app/suporte/",
                "https://mexerica.app/es/support/")),
            AboutLink(AboutLinkId.terms, AboutLinkGroup.legal, localized(language,
                "https://mexerica.app/terms/",
                "https://mexerica.app/termos/",
                "https://mexerica.app/es/terms/")),
            AboutLink(AboutLinkId.privacy, AboutLinkGroup.legal, localized(language,
                "https://mexerica.app/privacy/",
                "https://mexerica.app/privacidade/",
                "https://mexerica.app/es/privacy/")),
            AboutLink(AboutLinkId.security, AboutLinkGroup.legal, localized(language,
                "https://mexerica.app/security/",
                "https://mexerica.app/seguranca/",
                "https://mexerica.app/es/security/")),
            AboutLink(AboutLinkId.subprocessors, AboutLinkGroup.legal, localized(language,
                "https://mexerica.app/subprocessors/",
                "https://mexerica.app/subprocessadores/",
                "https://mexerica.app/es/subprocessors/")),
            AboutLink(AboutLinkId.license, AboutLinkGroup.legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/LICENSE"),
            AboutLink(AboutLinkId.notices, AboutLinkGroup.legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/NOTICE"),
            AboutLink(AboutLinkId.artLicense, AboutLinkGroup.legal, "https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main/brand/LICENCA-DA-ARTE.md"),
            AboutLink(AboutLinkId.desktopDownload, AboutLinkGroup.downloads, localized(language,
                "https://mexerica.app/download/",
                "https://mexerica.app/pt/download/",
                "https://mexerica.app/es/download/")),
            AboutLink(AboutLinkId.iosBeta, AboutLinkGroup.downloads, localized(language,
                "https://mexerica.app/download/#iphone",
                "https://mexerica.app/pt/download/#iphone",
                "https://mexerica.app/es/download/#iphone")),
            AboutLink(AboutLinkId.chromeStore, AboutLinkGroup.downloads, "https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf"),
        )
    }

    private fun localized(language: String, en: String, pt: String, es: String): String =
        when (language) {
            "pt" -> pt
            "es" -> es
            else -> en
        }
}
