// Lists the texts a language lacks on Desktop, iOS and Android and writes filled ones back.
// Usage: node scripts/i18n-check.mjs [--export <file> | --apply <file>] (README, Localization).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { ANDROID_QUALIFIER, catalogJSON, IOS_LANGUAGE } from './fill-mobile-locales.mjs'

const root = new URL('../', import.meta.url)
const desktopDir = new URL('apps/desktop/src/i18n/locales/', root)
const iosCatalogs = [
  'apps/ios/Shared/Localizable.xcstrings',
  'apps/ios/nuphos-ios/InfoPlist.xcstrings',
]
const androidRoots = ['apps/android/app/src/main/res/', 'apps/android/mexerica/res/']

/** Every language besides English, as Desktop names them. */
export const desktopLocales = (dir = desktopDir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/\.json$/, ''))
    .sort()

const read = (url) => readFileSync(url, 'utf8')
const english = (key) => key.replace(/\|\w+$/, '')

/** Desktop keys some locale lacks: every key any locale has must be in all of them. */
export function missingDesktop(messages) {
  const all = new Set(Object.values(messages).flatMap((m) => Object.keys(m)))
  const out = {}

  for (const [locale, m] of Object.entries(messages)) {
    const lacks = [...all].filter((key) => !(key in m)).sort()

    if (lacks.length) out[locale] = Object.fromEntries(lacks.map((key) => [key, english(key)]))
  }

  return out
}

/** A name for a text and not the text itself, like `home.bar.inbox`. */
const KEY_NAME = /^[a-z][A-Za-z0-9]*(?:[._-][A-Za-z0-9_-]+)*[._][A-Za-z0-9_-]+$/

/**
 * iOS keys without a translation in some language. English counts as one for a key that is only a
 * name: without it the app shows the name.
 */
export function missingCatalog(catalog, languages) {
  const out = {}

  for (const [key, entry] of Object.entries(catalog.strings)) {
    if (!key || entry.shouldTranslate === false) continue
    const plural = entry.localizations?.en?.variations
    const source = plural ? `<plural>${key}` : (entry.localizations?.en?.stringUnit?.value ?? key)

    for (const language of KEY_NAME.test(key) ? ['en', ...languages] : languages) {
      const text = entry.localizations?.[language]
      if (text && !(language === 'en' && text.stringUnit?.value === key)) continue
      out[language] ??= {}
      out[language][key] = source
    }
  }

  return out
}

const ANDROID_ENTRY = /<(string|plurals|string-array) name="(\w+)"([^>]*)>([\s\S]*?)<\/\1>/g

/** Legal Android texts stay English outside the reviewed languages (LegalTextTest). */
const ANDROID_REVIEWED_ONLY = new Set([
  'shell_terms_agreement',
  'shell_terms_of_service',
  'shell_privacy_policy',
  'profile_consent_intro',
  'profile_consent_recipients_body',
  'profile_consent_choice_body',
  'profile_deletion_body',
  'profile_deletion_request_note',
  'profile_deletion_saved',
  'profile_withdraw_body',
  'shell_voice_prompt_help',
])

const androidEntries = (xml) =>
  [...xml.matchAll(ANDROID_ENTRY)].filter((m) => !m[3].includes('translatable="false"'))

/** Android entries of `values/` some `values-<qualifier>/` lacks, keyed `file#name`. */
export function missingAndroid(files, qualifiers) {
  const out = {}

  for (const [name, { source, localized }] of Object.entries(files)) {
    for (const qualifier of qualifiers) {
      const have = new Set(androidEntries(localized[qualifier] ?? '').map((m) => m[2]))

      for (const [, kind, entry, , body] of androidEntries(source)) {
        if (have.has(entry) || ANDROID_REVIEWED_ONLY.has(entry)) continue
        out[qualifier] ??= {}
        out[qualifier][`${name}#${entry}`] = kind === 'string' ? body : `<${kind}>${body}`
      }
    }
  }

  return out
}

const androidQualifiers = () =>
  desktopLocales().map((locale) => ANDROID_QUALIFIER[locale] ?? locale)

function androidFiles(base) {
  const files = {}
  const values = new URL('values/', base)

  for (const name of readdirSync(values).filter((f) => f.endsWith('.xml'))) {
    const source = read(new URL(name, values))

    if (!androidEntries(source).length) continue
    const localized = {}

    for (const qualifier of androidQualifiers()) {
      const file = new URL(`values-${qualifier}/${name}`, base)

      localized[qualifier] = existsSync(file) ? read(file) : ''
    }
    files[name] = { source, localized }
  }

  return files
}

export function collect() {
  const messages = Object.fromEntries(
    desktopLocales().map((l) => [l, JSON.parse(read(new URL(`${l}.json`, desktopDir)))]),
  )
  const iosLanguages = desktopLocales().map((l) => IOS_LANGUAGE[l] ?? l)
  const report = { desktop: missingDesktop(messages) }

  for (const path of iosCatalogs) {
    const found = missingCatalog(JSON.parse(read(new URL(path, root))), iosLanguages)

    if (Object.keys(found).length) report[path] = found
  }
  for (const path of androidRoots) {
    const found = missingAndroid(androidFiles(new URL(path, root)), androidQualifiers())

    if (Object.keys(found).length) report[path] = found
  }
  if (!Object.keys(report.desktop).length) delete report.desktop

  return report
}

const PLACEHOLDER = /\{\w+\}|%(?:\d+\$)?(?:@|l{0,2}[du]|l?f|s|d)/g
const slots = (text) => (text.match(PLACEHOLDER) ?? []).map((s) => s.replace(/^%\d+\$/, '%')).sort()

const hasWords = (text) => /\p{L}/u.test(text.replaceAll(PLACEHOLDER, ''))

/** A translation keeps every placeholder of the English, no more and no less. */
export function samePlaceholders(source, translation) {
  return JSON.stringify(slots(source)) === JSON.stringify(slots(translation))
}

const escapeAndroid = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll("'", "\\'")
    .replaceAll('"', '\\"')

/** Puts an Android entry into a locale file, creating the file when needed. */
export function addAndroidEntry(xml, name, text) {
  const line = `    <string name="${name}">${escapeAndroid(text)}</string>\n`

  if (!xml.trim())
    return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${line}</resources>\n`

  return xml.replace(/<\/resources>\s*$/, `${line}</resources>\n`)
}

export function apply(filled) {
  const report = collect()
  const problems = []
  let written = 0

  for (const [surface, byLocale] of Object.entries(filled)) {
    for (const [locale, entries] of Object.entries(byLocale)) {
      for (const [key, translation] of Object.entries(entries)) {
        const source = report[surface]?.[locale]?.[key]

        if (source === undefined) continue
        if (
          typeof translation !== 'string' ||
          !translation.trim() ||
          (translation === source && hasWords(source))
        )
          problems.push(`${surface} ${locale} ${key}: empty or still English`)
        else if (!source.startsWith('<') && !samePlaceholders(source, translation))
          problems.push(`${surface} ${locale} ${key}: placeholders differ from the English`)
      }
    }
  }
  if (problems.length) return { written, problems }

  for (const [surface, byLocale] of Object.entries(filled)) {
    if (surface === 'desktop') {
      for (const [locale, entries] of Object.entries(byLocale)) {
        const file = new URL(`${locale}.json`, desktopDir)
        const messages = JSON.parse(read(file))

        for (const [key, value] of Object.entries(entries)) {
          if (report.desktop?.[locale]?.[key] === undefined) continue
          messages[key] = value
          written++
        }
        const ordered = Object.fromEntries(
          Object.entries(messages).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )

        writeFileSync(file, `${JSON.stringify(ordered, null, 2)}\n`)
      }
    } else if (iosCatalogs.includes(surface)) {
      const url = new URL(surface, root)
      const catalog = JSON.parse(read(url))

      for (const [language, entries] of Object.entries(byLocale)) {
        for (const [key, value] of Object.entries(entries)) {
          if (report[surface]?.[language]?.[key] === undefined) continue
          const entry = catalog.strings[key]

          entry.localizations = Object.fromEntries(
            Object.entries({
              ...entry.localizations,
              [language]: { stringUnit: { state: 'translated', value } },
            }).sort(([a], [b]) => (a < b ? -1 : 1)),
          )
          written++
        }
      }
      writeFileSync(url, `${catalogJSON(catalog)}\n`)
    } else if (androidRoots.includes(surface)) {
      for (const [qualifier, entries] of Object.entries(byLocale)) {
        for (const [id, value] of Object.entries(entries)) {
          const source = report[surface]?.[qualifier]?.[id]

          if (source === undefined || source.startsWith('<')) continue
          const [name, entry] = id.split('#')
          const file = new URL(`${surface}values-${qualifier}/${name}`, root)

          writeFileSync(file, addAndroidEntry(existsSync(file) ? read(file) : '', entry, value))
          written++
        }
      }
    }
  }

  return { written, problems }
}

function count(report) {
  return Object.values(report).reduce(
    (sum, byLocale) => sum + Object.values(byLocale).reduce((n, e) => n + Object.keys(e).length, 0),
    0,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, file] = process.argv.slice(2)

  if (flag === '--apply') {
    const { written, problems } = apply(JSON.parse(readFileSync(file, 'utf8')))

    for (const problem of problems) console.error(problem)
    console.log(
      problems.length ? 'Nothing written: fix the lines above.' : `Wrote ${written} translations.`,
    )
    process.exit(problems.length ? 1 : 0)
  }
  const report = collect()

  if (flag === '--export') {
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`)
    console.log(
      `Wrote ${count(report)} missing texts to ${file}. Translate each value, then run --apply.`,
    )
  } else {
    for (const [surface, byLocale] of Object.entries(report)) {
      for (const [locale, entries] of Object.entries(byLocale))
        console.log(`${surface} ${locale}: ${Object.keys(entries).length} missing`)
    }
    console.log(
      count(report)
        ? `${count(report)} texts missing. Run with --export <file> to fill them.`
        : 'Every language has every text.',
    )
  }
  process.exit(count(report) && flag !== '--export' ? 1 : 0)
}
