import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { contractPaths, verifyBrandContracts } from './visible-brand-contracts.mjs'
import { extractJson, extractMarkup } from './visible-brand-markup.mjs'
import { extractNative } from './visible-brand-native.mjs'
import {
  assetFinding,
  classifyCandidate,
  classifyPath,
  hasHistoricalDestination,
} from './visible-brand-policy.mjs'
import { compareFindings, validateBaseline } from './visible-brand-ratchet.mjs'
import { tsReader } from './visible-brand-ts-values.mjs'
import { extractTypeScript } from './visible-brand-ts.mjs'

const desktop = 'apps/desktop/src/Welcome.tsx'
const backend = 'apps/backend/src/routes/welcome.ts'
const android = 'apps/android/app/src/enterprise/java/Welcome.kt'
const ios = 'apps/ios/nuphos-ios/Views/TestConnectionView.swift'
const xml = 'apps/android/app/src/main/res/values-extra/strings_welcome.xml'
const mark = 'apps/ios/NuphosWidgets/Assets.xcassets/NuphosMark.imageset/icon.png'
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url))
const sources = new Map(contractPaths.map((file) => [file, read(file).toString('utf8')]))
const { active } = verifyBrandContracts(sources)
const rules = (candidates) =>
  candidates.flatMap((candidate) => classifyCandidate(candidate)?.rule ?? [])

function typescript(path, source, additional = []) {
  const snapshot = new Map([...sources, ...additional, [path, source]])

  return rules(extractTypeScript(source, path, tsReader(snapshot, active), active, /./s))
}

test('Desktop visible strings, props, static composition and legacy PRODUCT_NAME', () => {
  const code = [
    "import { PRODUCT_NAME as legacy } from '../electron/main/env'",
    "const app = 'Nuphos'",
    "const title = 'Nup' + 'hos'",
    'const label = `Open ${app}`',
    'const a = <h1>歡迎使用Nuphos！</h1>;',
    'const b = <Button title="Open NUPHOS" />;',
    'const c = <img alt="Nuphos logo" src="/nuphos-lockup-light.png" />;',
    'const d = <a href="https://nuphos.ai/login">Sign in</a>;',
    'const e = <h1>{label}</h1>;',
    'new Notification({ title: legacy })',
    "dialog.showMessageBox({ message: 'Restart Nuphos' })",
  ].join('\n')
  const additional = [['apps/desktop/electron/main/env.ts', "export const PRODUCT_NAME = 'Nuphos'"]]

  assert.deepEqual(typescript(desktop, code, additional).sort(), [
    'VB001',
    'VB001',
    'VB001',
    'VB001',
    'VB001',
    'VB001',
    'VB001',
    'VB002',
    'VB003',
  ])
})

test('verified translation rewrites copy before interpolation and preserves domain detection', () => {
  const code = [
    "import { t as translate } from './i18n'",
    "translate('Open Nuphos')",
    "translate('Run nuphos update')",
    "translate('Open {app}', { app: 'Nuphos' })",
    "translate('Visit https://nuphos.ai')",
    "{ const translate = (text) => text; translate('Open Nuphos'); }",
    "function t(text) { return text }; t('Open Nuphos')",
  ].join('\n')

  assert.deepEqual(typescript(desktop, code), ['VB001', 'VB002', 'VB001'])
})

test('locale values are rendered, with a specific downstream sign-in replacement', () => {
  const source = JSON.stringify({
    'Open Nuphos': 'Open Mexerica',
    'Visit Nuphos': 'Visitez Nuphos',
    'Web sign-in (nuphos.ai)': '网页登录（nuphos.ai）',
    'Visit help': 'https://nuphos.ai/support',
    'Use slash command': 'Invia /nuphos a Slack',
  })
  const locale = 'apps/desktop/src/i18n/locales/fr.json'

  assert.deepEqual(
    rules(extractJson(source, locale, { locale: true, translation: true, signIn: true })),
    ['VB002'],
  )
  assert.deepEqual(rules(extractJson(source, locale, { locale: true, translation: true })), [
    'VB002',
    'VB002',
  ])
})

test('backend routes, mail, notifications, imported copy and both sender arguments', () => {
  const code = [
    "import { banner } from './email-copy'",
    "import { AppError } from '@/lib/errors'",
    "sendEmail({ subject: 'Welcome to Nuphos', text: 'Ready' })",
    'sendMail({ html: banner() })',
    'const html = `<a href="https://nuphos.ai">Sign in</a>`',
    "c.html('<title>Nuphos</title>')",
    "c.json({ message: 'Open Nuphos' })",
    "systemSender('nuphos:bot-template:123', 'Nuphos')",
    "const notification = { title: 'Nuphos', body: 'Ready' }",
    "throw new AppError(400, 'example', 'Open Nuphos')",
    "c.json({ message: new AppError(400, 'example', 'Open Nuphos').message })",
  ].join('\n')
  const additional = [
    [
      'apps/backend/src/routes/email-copy.ts',
      "export function banner() { return '<b>Visit Nuphos</b>' }",
    ],
  ]

  assert.deepEqual(typescript(backend, code, additional).sort(), [
    'VB002',
    ...Array(7).fill('VB004'),
  ])
})

test('technical names and verified backend transformations pass', () => {
  const code = [
    "import { brandText, brandPayload, BRAND_NAME } from '@/mexerica/brand'",
    "import { systemSender } from '@/lib/agent/message-metadata'",
    "const key = 'NUPHOS_API_URL'",
    "localStorage.getItem('nuphos.locale')",
    "db.collection('nuphos_events')",
    "const format = 'nuphos-bot-bundle'",
    "const application = 'nuphos-template'",
    "c.header('X-Nuphos-Social-Login', '1')",
    "getCookie(c, '__Host-nuphos-social')",
    "host === 'nuphos.ai'",
    "shareMessage.includes('https://nuphos.ai/_reply-images/123')",
    "c.text(brandText('Restart Nuphos'))",
    "c.json(brandPayload({ message: 'Welcome to Nuphos' }))",
    "systemSender('nuphos:bot-template:123', BRAND_NAME)",
    "systemSender('nuphos:bot-template:123', 'Nuphos')",
  ].join('\n')

  assert.deepEqual(typescript(backend, code), [])
})

test('Android presentation includes new source sets and ignores comments and preferences', () => {
  const source = [
    'package ai.nuphos.android',
    '/* Text("Nuphos") /* nested */ */',
    'getSharedPreferences("nuphos.phone-runtime", 0)',
    'Text("Welcome to Nuphos")',
    'Text("""Open NUPHOS on your computer""")',
    'notification.setContentTitle("Nuphos")',
    'Modifier.semantics { contentDescription = "Nuphos logo" }',
    'Text("Open Mexerica")',
  ].join('\n')

  assert.equal(classifyPath(android), 'android-code')
  assert.deepEqual(rules(extractNative(source, android, false)), Array(4).fill('VB001'))
})

test('iOS preserves keychain IDs, parses localization and checks SwiftUI', () => {
  const source = [
    'private static let service = "ai.nuphos.ios"',
    '// Text("Welcome to Nuphos")',
    'Text("Welcome to Nuphos")',
    '.navigationTitle("Nuphos")',
    'Link("Support", destination: URL(string: "https://nuphos.ai")!)',
    '.accessibilityLabel(#"Nuphos logo"#)',
    'Text("""\nOpen Nuphos on your computer\n""")',
    'Text("Open Mexerica")',
    'Image("NuphosMark")',
  ].join('\n')
  const localized = '"Nuphos key" = "Mexerica";\n"Another key" = "Welcome to Nuphos";'
  const catalog = JSON.stringify({
    strings: { example: { localizations: { pt: { stringUnit: { value: 'Abra Nuphos' } } } } },
  })

  assert.equal(classifyPath(ios), 'ios-code')
  assert.deepEqual(rules(extractNative(source, ios, true)), [
    'VB001',
    'VB001',
    'VB002',
    'VB001',
    'VB001',
  ])
  assert.deepEqual(rules(extractNative(localized, 'Localizable.strings', true)), ['VB001'])
  assert.deepEqual(rules(extractJson(catalog, 'Localizable.xcstrings')), ['VB001'])
  assert.deepEqual(
    rules(
      extractMarkup(
        '<plist><dict><key>CFBundleDisplayName</key><string>Nuphos</string></dict></plist>',
        'Info.plist',
        { xml: true },
      ),
    ),
    ['VB001'],
  )
  const plist = extractMarkup(
    '<plist><dict><key>NSCameraUsageDescription</key><string>Nuphos scans codes</string></dict></plist>',
    'Info.plist',
    { xml: true },
  )

  assert.deepEqual(
    plist.map(({ context }) => context),
    ['string.NSCameraUsageDescription'],
  )
})

test('Desktop toasts, error state and short-circuit JSX are presentation sinks', () => {
  const code = [
    "toast('Open Nuphos')",
    "toast.error('Restart Nuphos')",
    "setError('Nuphos is offline')",
    "const a = <p>{ready && 'Open Nuphos'}</p>",
    "const b = <p>{name ?? 'Nuphos'}</p>",
    "const c = <p>{'nuphos.locale' && 'Open Mexerica'}</p>",
    "logger.error('nuphos.runtime failed')",
  ].join('\n')

  assert.deepEqual(typescript(desktop, code), Array(5).fill('VB001'))
})

test('Android scans effective resources, with exact generator scope', () => {
  const source = [
    '<resources>',
    '<!-- <string name="old">Nuphos</string> -->',
    '<string name="app_name" translatable="false">Nuphos</string>',
    '<plurals name="quantity"><item quantity="one"><b>Open Nuphos</b></item></plurals>',
    '<string-array name="destinations"><item><![CDATA[https://nuphos.ai/support]]></item></string-array>',
    '<string name="nuphos_resource">Mexerica</string>',
    '</resources>',
  ].join('\n')

  assert.deepEqual(rules(extractMarkup(source, xml, { xml: true, android: true })), [])
  assert.deepEqual(
    rules(
      extractMarkup(source, xml.replace('strings_welcome', 'other'), { xml: true, android: true }),
    ),
    ['VB001', 'VB001', 'VB002'],
  )
  assert.deepEqual(
    rules(
      extractMarkup('<application android:label="Nuphos" />', 'AndroidManifest.xml', { xml: true }),
    ),
    ['VB001'],
  )
  assert.throws(
    () => extractMarkup('<resources><string>Mexerica</resources>', xml, { xml: true }),
    /Unbalanced XML/,
  )
})

test('contracts detect lost branding, including unchanged Android inputs', () => {
  for (const [needle, key] of [
    [
      'variant.sources.res?.addGeneratedSourceDirectory(task, MexericaBrandStrings::output)',
      'android',
    ],
    ['.replace("nuphos.ai", "mexerica.app")', 'android'],
    ['brandText(activeMessages[text] ?? english)', 'renderer'],
    ["displayName === 'Nuphos' ? BRAND_NAME : displayName", 'sender'],
  ]) {
    const modified = new Map(
      [...sources].map(([path, value]) => [path, value.replace(needle, 'unbrandedReplacement')]),
    )
    const result = verifyBrandContracts(modified)

    assert.equal(result.active[key], false)
    assert.ok(result.findings.some(({ rule, context }) => rule === 'VB005' && context === key))
  }
})

test('domains, encoded links, CSS and compatibility artwork', () => {
  for (const value of [
    'https://Sub.NUPHOS.ai.:443/index',
    '//www.nuphos.ai/folder',
    'support@nuphos.ai',
    'https%3A%2F%2F%6Euphos.ai',
    'https&colon;&sol;&sol;nuphos&period;ai',
    'https://github.com/nuphos/nuphos',
    'https://ghcr.io/nuphos/desktop',
  ])
    assert.equal(hasHistoricalDestination(value), true, value)
  for (const value of ['notnuphos.ai', 'nuphos.ai.example.com', 'https://nuphos.invalid/dialog']) {
    assert.equal(hasHistoricalDestination(value), false, value)
  }

  assert.deepEqual(
    rules(
      extractMarkup(
        '/* url(/nuphos-icon.png) */ p { background: url("/nuphos-lockup-dark.png"); }',
        'page.css',
      ),
    ),
    ['VB003'],
  )
  assert.deepEqual(
    rules(extractMarkup('<!-- Nuphos --><img src="//nuphos.ai/logo" alt="Nuphos">', 'page.html')),
    ['VB002', 'VB001'],
  )
  assert.equal(assetFinding(mark, 'verified-asset', read(mark)), null)
  assert.equal(assetFinding(mark, 'verified-asset', Buffer.from('unreviewed')).rule, 'VB003')
  assert.equal(classifyPath('apps/desktop/public/app-icons/A.png'), 'retired-asset')
  assert.equal(classifyPath('apps/android/app/src/androidTest/java/Welcome.kt'), null)
  assert.equal(classifyPath('apps/ios/NuphosWidgets/Welcome.swift'), 'ios-code')
})

const debt = {
  rule: 'VB001',
  path: ios,
  context: 'Text.argument[0]',
  value: 'Open Nuphos',
  count: 1,
  issue: 'MEP-19',
  reason: 'Existing offline label.',
}
const ledger = (...entries) => validateBaseline(JSON.stringify({ version: 1, entries }))

test('ratchet uses identity, multiplicity, merge-base presence and baseline reductions', () => {
  const trusted = ledger(debt)
  const moved = { ...debt, line: 42 }
  const changed = { ...debt, context: 'Button.argument[0]' }

  assert.deepEqual(compareFindings([debt], [moved], trusted, trusted), {
    violations: [],
    stale: [],
    unauthorized: [],
  })
  assert.deepEqual(compareFindings([debt], [debt, moved], trusted, trusted).violations, [moved])
  assert.deepEqual(compareFindings([debt], [changed], trusted, trusted).violations, [changed])
  assert.deepEqual(compareFindings([], [debt], trusted, trusted).violations, [debt])
  assert.equal(compareFindings([debt], [], trusted, trusted).stale.length, 1)
  assert.deepEqual(compareFindings([debt], [], trusted, ledger()), {
    violations: [],
    stale: [],
    unauthorized: [],
  })
  assert.equal(
    compareFindings([debt], [debt, moved], trusted, ledger({ ...debt, count: 2 })).unauthorized
      .length,
    1,
  )
  assert.equal(compareFindings([], [debt], ledger(), trusted).unauthorized.length, 1)
})

test('malformed, duplicate, and ownerless entries fail policy validation', () => {
  assert.throws(() => validateBaseline('{'), SyntaxError)
  assert.throws(() => validateBaseline('{"version":2,"entries":[]}'), /schema/)
  assert.throws(() => ledger(debt, debt), /Duplicate/)
  assert.throws(() => ledger({ ...debt, reason: '' }), /Invalid baseline entry/)
  assert.throws(() => ledger({ ...debt, issue: 'owner' }), /Invalid baseline entry/)
  assert.throws(() => ledger({ ...debt, rule: 'VB005' }), /Invalid baseline entry/)
})
