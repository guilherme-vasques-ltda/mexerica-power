import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  addAndroidEntry,
  collect,
  missingAndroid,
  missingCatalog,
  missingDesktop,
  samePlaceholders,
} from './i18n-check.mjs'

test('missingDesktop lists every key some locale lacks, with its English', () => {
  const found = missingDesktop({
    de: { Save: 'Speichern', 'Open|menu': 'Öffnen' },
    ur: { Save: 'محفوظ کریں' },
  })

  assert.deepEqual(found, { ur: { 'Open|menu': 'Open' } })
})

test('missingCatalog skips texts marked not to translate and reports plurals', () => {
  const catalog = {
    strings: {
      '': {},
      Mexerica: { shouldTranslate: false },
      Save: { localizations: { en: { stringUnit: { value: 'Save' } }, de: {} } },
      '%lld items': { localizations: { en: { variations: { plural: {} } } } },
    },
  }

  assert.deepEqual(missingCatalog(catalog, ['de', 'ur']), {
    ur: { Save: 'Save', '%lld items': '<plural>%lld items' },
    de: { '%lld items': '<plural>%lld items' },
  })
})

test('missingCatalog asks for the English of a key that is only a name', () => {
  const de = { de: { stringUnit: { value: 'Eingang' } } }
  const catalog = {
    strings: {
      'home.bar.inbox': { extractionState: 'manual', localizations: de },
      'bots.pinned': {
        localizations: { ...de, en: { stringUnit: { value: 'bots.pinned' } } },
      },
      'mail.mark_read': { localizations: { ...de, en: { stringUnit: { value: 'Mark as read' } } } },
      'Loading...': { localizations: de },
      'Read-only': { localizations: de },
      'Save this. Then go on.': { localizations: de },
    },
  }

  assert.deepEqual(missingCatalog(catalog, ['de']), {
    en: { 'home.bar.inbox': 'home.bar.inbox', 'bots.pinned': 'bots.pinned' },
  })
})

test('missingAndroid ignores untranslatable entries and keys by file', () => {
  const source =
    '<resources><string name="a">A</string><string name="b" translatable="false">B</string><plurals name="c"><item quantity="other">C</item></plurals></resources>'
  const found = missingAndroid(
    {
      'strings.xml': {
        source,
        localized: { de: '<resources><string name="a">A2</string></resources>' },
      },
    },
    ['de', 'ur'],
  )

  assert.deepEqual(Object.keys(found.de), ['strings.xml#c'])
  assert.deepEqual(Object.keys(found.ur), ['strings.xml#a', 'strings.xml#c'])
})

test('missingAndroid leaves legal texts in English outside the reviewed languages', () => {
  const found = missingAndroid(
    {
      'strings_shell.xml': {
        source: '<resources><string name="shell_terms_of_service">Terms</string></resources>',
        localized: { de: '<resources></resources>' },
      },
    },
    ['de'],
  )

  assert.deepEqual(found, {})
})

test('samePlaceholders compares the placeholders of every platform', () => {
  assert.ok(samePlaceholders('{n} of {cap}', '{cap} में से {n}'))
  assert.ok(samePlaceholders('By continuing, you agree to %1$s and %2$s.', '%2$s و %1$s'))
  assert.ok(!samePlaceholders('{spent} of {cap}', '{spent}'))
  assert.ok(!samePlaceholders('%lld runtimes', '%@ IA'))
})

test('addAndroidEntry escapes the text and creates the file when needed', () => {
  assert.equal(
    addAndroidEntry('', 'a', "It's <b>"),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <string name="a">It\\\'s &lt;b></string>\n</resources>\n',
  )
  assert.equal(
    addAndroidEntry('<resources>\n    <string name="x">X</string>\n</resources>\n', 'a', 'A'),
    '<resources>\n    <string name="x">X</string>\n    <string name="a">A</string>\n</resources>\n',
  )
})

test('every language the apps ship has every text', () => {
  assert.deepEqual(
    collect(),
    {},
    'Run node scripts/i18n-check.mjs --export <file>, translate, then --apply <file>.',
  )
})

test('the phones name every Bot role in English as the shared catalog does', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const { roles } = JSON.parse(read('apps/backend/src/lib/agent/mexeriquinhas.json'))
  const ios = JSON.parse(read('apps/ios/Shared/Localizable.xcstrings')).strings
  const android = read('apps/android/app/src/main/res/values/strings_mexerica_roles.xml')

  assert.ok(roles.length > 100)

  for (const { id, en } of roles) {
    assert.equal(ios[`bot.role.${id}`]?.localizations?.en?.stringUnit?.value, en, `iOS ${id}`)
    const name = `mexerica_role_${id.replaceAll('-', '_')}`
    const text = android.match(new RegExp(`name="${name}">([^<]*)<`))?.[1]

    assert.equal(text?.replaceAll('&amp;', '&').replaceAll("\\'", "'"), en, `Android ${id}`)
  }
})

// The keys keep the upstream "Bot"; apps/ios/tests/StringCatalogTests.swift holds the same rule on a Mac.
test('the iPhone says Agent, never Bot, in English', () => {
  const url = new URL('../apps/ios/Shared/Localizable.xcstrings', import.meta.url)
  const { strings } = JSON.parse(readFileSync(url, 'utf8'))
  const shown = (node) =>
    Object.entries(node).flatMap(([name, value]) =>
      typeof value === 'string' ? (name === 'value' ? [value] : []) : shown(value),
    )
  const wrong = Object.entries(strings).filter(([key, { localizations }]) =>
    (localizations?.en ? shown(localizations.en) : [key]).some((text) => /\bbots?\b/i.test(text)),
  )

  assert.deepEqual(
    wrong.map(([key]) => key),
    [],
  )
})

// A bare "…" in a place that takes a String is shown in English in every language. Only places
// whose text always reaches a person are listed, so other strings raise no alarm.
const SWIFT_BARE_TEXT =
  /(?:\bHintRow\(text:|\bFailure\(errorDescription:|\.http\(\d+, message:|\.accessibilityLabel =|\berrorDescription: String\? \{)\s*"((?:[^"\\\n]|\\.)*)"/g
// Without a value inside: with one, the key in the catalog has a placeholder instead.
const SWIFT_LOCALIZED = /String\(localized: "((?:[^"\\\n]|\\["n])*)"/g
const bareTexts = (swift) => [...swift.matchAll(SWIFT_BARE_TEXT)].map((match) => match[1])

test('bareTexts finds a text that cannot be translated and nothing else', () => {
  assert.deepEqual(bareTexts('HintRow(text: "Try again.", isError: true)'), ['Try again.'])
  assert.deepEqual(bareTexts('Failure(errorDescription: "Try again.")'), ['Try again.'])
  assert.deepEqual(bareTexts('var errorDescription: String? {\n    "Try again."\n}'), [
    'Try again.',
  ])
  assert.deepEqual(bareTexts('HintRow(text: String(localized: "Try again."), isError: true)'), [])
  assert.deepEqual(
    bareTexts('Failure(errorDescription: text ?? String(localized: "Try again."))'),
    [],
  )
  assert.deepEqual(bareTexts('HintRow(text: message, copyText: "raw")'), [])
})

test('iPhone texts go through the catalog', () => {
  const ios = new URL('../apps/ios/', import.meta.url)
  const { strings } = JSON.parse(readFileSync(new URL('Shared/Localizable.xcstrings', ios), 'utf8'))
  const problems = []

  for (const folder of ['nuphos-ios/', 'Shared/', 'NuphosShare/', 'ShareSupport/']) {
    const files = readdirSync(new URL(folder, ios), { recursive: true })

    for (const file of files.filter((name) => name.endsWith('.swift'))) {
      const swift = readFileSync(new URL(folder + file, ios), 'utf8')

      for (const text of bareTexts(swift))
        problems.push(`${file}: wrap in String(localized:): ${text}`)
      for (const [, text] of swift.matchAll(SWIFT_LOCALIZED)) {
        const key = text.replaceAll('\\"', '"').replaceAll('\\n', '\n')

        if (!(key in strings) && /[A-Za-z]{2}/.test(key))
          problems.push(`${file}: not in Localizable.xcstrings: ${key}`)
      }
    }
  }

  // Never shown: the app offers Archive only to someone who can use it.
  const unreachable = 'Only someone in the task can archive it.'

  assert.deepEqual(
    problems.filter((problem) => !problem.endsWith(unreachable)),
    [],
  )
})

// The same for Android: a bare "…" stored where the app keeps what it will show about a failure.
// Declarations (`val message = `) and named arguments are left alone: some of those are never shown.
const KOTLIN_TEXT = /(?:= |\) |\(| to )"([A-Z](?:[^"\\\n]|\\.)*)"/g
const KOTLIN_FAILURE = [
  /\b(?:\w*[eE]rror|message|notice) = $/,
  /\bConnectorReturn\.Invalid\($/,
  /\bfailures \+ \(question\.id to $/,
]
const KOTLIN_NOT_SHOWN = /(?:\bva[lr] |[(,]\s*)\w+ = $/

function bareKotlinTexts(kotlin) {
  return [...kotlin.matchAll(KOTLIN_TEXT)]
    .filter(({ 0: match, 1: text, index }) => {
      const quote = index + match.indexOf('"')
      const before = kotlin.slice(Math.max(0, quote - 200), quote).replace(/if \([^"\n]*\) $/, '')

      return (
        text.includes(' ') &&
        KOTLIN_FAILURE.some((place) => place.test(before)) &&
        !KOTLIN_NOT_SHOWN.test(before)
      )
    })
    .map((match) => match[1])
}

test('bareKotlinTexts finds a text that cannot be translated and nothing else', () => {
  assert.deepEqual(bareKotlinTexts('} else error = "Try again."'), ['Try again.'])
  assert.deepEqual(bareKotlinTexts('message = if (busy) "Try again." else other'), ['Try again.'])
  assert.deepEqual(bareKotlinTexts('ConnectorReturn.Invalid("Try again.")'), ['Try again.'])
  assert.deepEqual(bareKotlinTexts('error = Words(R.string.try_again)'), [])
  assert.deepEqual(bareKotlinTexts('override val message = "For the log."'), [])
  assert.deepEqual(bareKotlinTexts('Failure(code = 1, message = "For the log.")'), [])
  assert.deepEqual(bareKotlinTexts('error = "offline"'), [])
})

test('Android failure texts go through strings.xml', () => {
  const app = new URL('../apps/android/app/src/main/java/', import.meta.url)
  const files = readdirSync(app, { recursive: true }).filter((name) => name.endsWith('.kt'))

  assert.ok(files.length > 100)
  assert.deepEqual(
    files.flatMap((file) =>
      bareKotlinTexts(readFileSync(new URL(file, app), 'utf8')).map((text) => `${file}: ${text}`),
    ),
    [],
    'Add the text to strings.xml in every language and read it with Words(R.string.…).',
  )
})
