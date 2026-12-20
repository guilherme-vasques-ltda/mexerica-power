import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { aboutDocsLanguages, getAboutLinks } from '../../packages/mexerica-about/src/catalog.ts'

const swiftPath = new URL(
  '../../apps/ios/nuphos-ios/Mexerica/About/AboutLinks.swift',
  import.meta.url,
)
const kotlinPath = new URL(
  '../../apps/android/app/src/main/java/ai/nuphos/android/mexerica/about/AboutLinks.kt',
  import.meta.url,
)
const rows = getAboutLinks('en')
const ptRows = getAboutLinks('pt-BR')
const esRows = getAboutLinks('es')
const quote = JSON.stringify
const docLanguageList = aboutDocsLanguages.map((code) => quote(code)).join(', ')

function localizedRows(docsVariable, makeRow) {
  return rows
    .map(({ id, group, href }, index) => {
      const pt = ptRows[index].href
      const es = esRows[index].href

      if (id === 'documentation') {
        return makeRow(id, group, quote(href).replace('/en/', `/${docsVariable}/`))
      }
      if (href === pt && href === es) return makeRow(id, group, quote(href))

      return makeRow(
        id,
        group,
        `localized(language,\n                ${quote(href)},\n                ${quote(pt)},\n                ${quote(es)})`,
      )
    })
    .join('\n')
}

const swift = `import Foundation

enum AboutLinkID: String {
${rows.map(({ id }) => `    case ${id}`).join('\n')}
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
    private static let docsLanguages: Set<String> = [${docLanguageList}]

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
${localizedRows(
  '\\(docsLanguage)',
  (id, group, expression) => `            (.${id}, .${group}, ${expression}),`,
)}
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
`

const kotlin = `package ai.nuphos.android.mexerica.about

internal enum class AboutLinkId {
${rows.map(({ id }) => `    ${id},`).join('\n')}
}

internal enum class AboutLinkGroup { help, legal, downloads }

internal data class AboutLink(val id: AboutLinkId, val group: AboutLinkGroup, val href: String)

internal object AboutLinks {
    private val docsLanguages = setOf(${docLanguageList})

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
${localizedRows(
  '$docsLanguage',
  (id, group, expression) =>
    `            AboutLink(AboutLinkId.${id}, AboutLinkGroup.${group}, ${expression}),`,
)}
        )
    }

    private fun localized(language: String, en: String, pt: String, es: String): String =
        when (language) {
            "pt" -> pt
            "es" -> es
            else -> en
        }
}
`

const check = process.argv.includes('--check')

for (const [path, expected] of [
  [swiftPath, swift],
  [kotlinPath, kotlin],
]) {
  if (check) {
    if (readFileSync(path, 'utf8') !== expected) {
      console.error(`About link catalog is out of sync: ${fileURLToPath(path)}`)
      process.exitCode = 1
    }
  } else {
    writeFileSync(path, expected)
  }
}
