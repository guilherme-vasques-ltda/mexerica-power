// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import type { RuntimeLoginStep } from '../../types/runtime.ts'

// The locale is read once at load, so pick Brazilian Portuguese before the first import.
Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'pt-BR' },
})
const { answered, hintOf, signInAccount, stepTitle, unavailableSavedModel } =
  await import('./runtimeLogin.ts')

const apps = new URL('../../../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, apps), 'utf8')
const model: RuntimeLoginStep = {
  kind: 'choose',
  message: 'Choose a model',
  options: [{ value: 'fixture-model', label: 'Modelo fictício' }],
}

test("the runtime's model question reads in the person's language, in the title and the history", () => {
  assert.equal(stepTitle(model), 'Selecionar modelo')
  assert.deepEqual(answered(model, 'fixture-model'), {
    question: 'Selecionar modelo',
    answer: 'Modelo fictício',
  })
  assert.equal(
    stepTitle({ ...model, message: 'Choose a model provider' }),
    'Selecionar provedor de modelos',
  )
  for (const message of ['constructor', 'choose a model', 'choose a model provider'])
    assert.equal(stepTitle({ ...model, message }), message)
})

test("Pi's key question keeps the provider's name; other questions stay as the runtime words them", () => {
  const key = { kind: 'input', message: 'Google Gemini API key', secret: true } as const

  assert.equal(stepTitle(key), 'Chave de acesso de Google Gemini')
  assert.equal(stepTitle({ ...key, message: 'Z.AI API key' }), 'Chave de acesso de Z.AI')
  assert.deepEqual(answered(key, 'chave-ficticia'), {
    question: 'Chave de acesso de Google Gemini',
    answer: '••••',
  })
  for (const step of [
    { ...key, secret: false },
    { ...key, message: 'API key' },
    { ...key, message: 'Model ID' },
    { ...key, message: ' Google Gemini API key' },
    { ...key, message: 'Anthropic refused this key. Paste the API key again.' },
    { ...key, message: 'Paste it here: API key' },
    { ...key, message: 'gemini-2.5-pro' },
    { ...model, message: 'gemini-2.5-pro' },
    { ...model, message: 'Google Gemini API key' },
  ] as const)
    assert.equal(stepTitle(step), step.message)
})

test('the sign-in names a model provider in the person’s language and a vendor by its own name', () => {
  assert.equal(signInAccount('pi'), 'um provedor de modelos')
  assert.equal(signInAccount('claude-code'), 'Claude')
  assert.ok(
    read('ios/nuphos-ios/Views/Home/AgentSetupSheet.swift').includes(
      '[.opencode, .hermes, .pi].contains(provider) ? String(localized: "model provider")',
    ),
  )
  assert.ok(
    read('android/app/src/main/java/ai/nuphos/android/ui/agent/RuntimeSetupSheet.kt').includes(
      'setOf("opencode", "hermes", "pi")',
    ),
  )
  const catalog = JSON.parse(read('ios/Shared/Localizable.xcstrings')).strings

  assert.equal(Object.keys(catalog['model provider'].localizations).length, 20)
})

test('the notes beside Pi’s provider options read in the person’s language; other notes stay', () => {
  assert.equal(hintOf({ hint: 'API key' }), 'Chave de acesso')
  assert.equal(hintOf({ hint: 'Account' }), 'Conta')
  assert.equal(hintOf({ hint: 'Free' }), 'Free')
  assert.equal(hintOf({}), undefined)
  assert.match(read('runtime/image/pi-login.mjs'), /hint: 'Account'[\s\S]*hint: 'API key'/u)
  assert.match(
    read('android/app/src/main/java/ai/nuphos/android/mexerica/ConnectAiCards.kt'),
    /"API key" -> stringResource\(R\.string\.connectors_field_api_key\)/u,
  )
  assert.match(
    read('ios/nuphos-ios/Services/WorkspaceAPI.swift'),
    /case "API key": return String\(localized: "API key"\)/u,
  )
})

test('Pi asks and fails in the fixed words every client translates', () => {
  const pi = read('runtime/image/pi-login.mjs')

  assert.match(pi, /choose\('Choose a model provider', \[/u)
  assert.match(pi, /\$\{label\} API key/u)
  const failed =
    'Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one.'

  assert.ok(
    read('backend/src/lib/claude-code-preview/runtime-login-control.ts').includes(
      `pi: '${failed}'`,
    ),
  )
  assert.ok(read('desktop/src/mexerica/runtime-login/setupErrors.ts').includes(`'${failed}'`))
  assert.ok(read('ios/nuphos-ios/Services/WorkspaceAPI.swift').includes(`error == "${failed}"`))
  assert.ok(
    read('android/app/src/main/java/ai/nuphos/android/ui/agent/RuntimeSetupSheet.kt').includes(
      `PI_FAILED = "${failed}"`,
    ),
  )
  for (const name of readdirSync(new URL('desktop/src/i18n/locales/', apps))) {
    const messages = JSON.parse(read(`desktop/src/i18n/locales/${name}`))

    for (const key of ['Select model provider', 'a model provider', '{vendor} API key', failed])
      assert.ok(messages[key] && messages[key] !== key, `Desktop ${name} has ${key}`)
  }
  const catalog = JSON.parse(read('ios/Shared/Localizable.xcstrings')).strings

  for (const key of ['Select model provider', '%@ API key', failed])
    assert.equal(Object.keys(catalog[key].localizations).length, 20, `iOS ${key}`)
  const res = new URL('android/app/src/main/res/', apps)

  for (const name of readdirSync(res).filter((folder) => folder.startsWith('values')))
    if (readdirSync(new URL(`${name}/`, res)).includes('strings_agent.xml')) {
      const xml = readFileSync(new URL(`${name}/strings_agent.xml`, res), 'utf8')

      assert.match(xml, /name="agent_signin_select_model_provider">[^<]+</u, `Android ${name}`)
      assert.match(xml, /name="agent_signin_vendor_api_key">[^<]*%1\$s[^<]*</u, `Android ${name}`)
      assert.match(xml, /name="agent_signin_pi_failed">[^<]+</u, `Android ${name}`)
    }
})

test('Pi asks the model question in the words every client translates, on every surface', () => {
  assert.match(read('runtime/image/pi-login.mjs'), /choose\('Choose a model', options\)/u)
  for (const name of readdirSync(new URL('desktop/src/i18n/locales/', apps)))
    assert.ok(
      JSON.parse(read(`desktop/src/i18n/locales/${name}`))['Select model'],
      `Desktop ${name} has the model question`,
    )

  assert.match(
    read('ios/nuphos-ios/Services/WorkspaceAPI.swift'),
    /case "Choose a model": return String\(localized: "Select model"\)/u,
  )
  const sheet = read('ios/nuphos-ios/Views/Home/AgentSetupSheet.swift')

  assert.doesNotMatch(sheet, /Text\(step\.message/u)
  const ios = JSON.parse(read('ios/Shared/Localizable.xcstrings')).strings['Select model']

  assert.equal(Object.keys(ios.localizations).length, 20)
  for (const [language, { stringUnit }] of Object.entries(
    ios.localizations as Record<string, { stringUnit: { state: string; value: string } }>,
  ))
    assert.ok(stringUnit.state === 'translated' && stringUnit.value, `iOS ${language}`)

  const android = read('android/app/src/main/java/ai/nuphos/android/ui/agent/RuntimeSetupSheet.kt')

  assert.match(android, /"Choose a model" -> R\.string\.agent_signin_select_model\n/u)
  assert.doesNotMatch(android, /step\.message\?\.let \{ Text/u)
  const res = new URL('android/app/src/main/res/', apps)
  const folders = readdirSync(res, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('values'))
    .map(({ name }) => name)
    .filter((name) => readdirSync(new URL(`${name}/`, res)).includes('strings_agent.xml'))

  assert.equal(folders.length, 22)
  for (const name of folders)
    assert.match(
      readFileSync(new URL(`${name}/strings_agent.xml`, res), 'utf8'),
      /name="agent_signin_select_model">[^<]+</u,
      `Android ${name}`,
    )
})

test('the mobile sign-in sheets only auto-answer for an OpenCode connection card, not Pi', () => {
  const ios = read('ios/nuphos-ios/Views/Home/AgentSetupSheet.swift')
  const iosCards = read('ios/nuphos-ios/Mexerica/ConnectAiCards.swift')

  assert.match(ios, /ConnectAiCards\.answer\(ConnectAiCards\.of\(runtime\), options:/u)
  assert.match(iosCards, /guard provider == "opencode",/u)
  assert.match(iosCards, /guard let card else \{ return nil \}/u)

  const android = 'android/app/src/main/java/ai/nuphos/android/'
  const sheet = read(`${android}ui/agent/RuntimeSetupSheet.kt`)
  const cards = read(`${android}mexerica/ConnectAiCards.kt`)

  assert.match(sheet, /ConnectAiAutoAnswer\(store, attempt\.attemptId, step\.options/u)
  assert.match(cards, /ConnectAiCards\.answer\(connectAiCardOf\(runtime\), options\)/u)
  assert.match(cards, /if \(provider != "opencode"\) return null/u)
  assert.match(cards, /options: List<String>\): String\? = card\?\.let/u)
})

test('only a Pi list that came back without the saved model reports it unavailable', () => {
  const connected = (
    availability: 'available' | 'unavailable' | 'unknown',
    savedModel = 'gemini-exemplo-pro',
  ) => ({ state: 'connected', modelState: { savedModel, availability } }) as const

  assert.equal(unavailableSavedModel('pi', connected('unavailable')), 'gemini-exemplo-pro')
  assert.equal(unavailableSavedModel('pi', connected('available')), undefined)
  assert.equal(
    unavailableSavedModel('pi', connected('unknown')),
    undefined,
    'an error proves nothing',
  )
  assert.equal(unavailableSavedModel('pi', connected('unavailable', '  ')), undefined)
  assert.equal(unavailableSavedModel('pi', { state: 'connected' }), undefined, 'an older server')
  assert.equal(
    unavailableSavedModel('pi', { ...connected('unavailable'), state: 'failed' }),
    undefined,
  )
  for (const provider of ['opencode', 'hermes', 'claude-code', 'codex'])
    assert.equal(unavailableSavedModel(provider, connected('unavailable')), undefined, provider)
})
