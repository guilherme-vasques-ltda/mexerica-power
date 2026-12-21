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
const { answered, stepTitle } = await import('./runtimeLogin.ts')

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
  for (const message of ['Choose a model provider', 'constructor', 'choose a model'])
    assert.equal(stepTitle({ ...model, message }), message)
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
    /message == "Choose a model" \? String\(localized: "Select model"\) : message/u,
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

  assert.match(android, /"Choose a model"\) R\.string\.agent_signin_select_model/u)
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
