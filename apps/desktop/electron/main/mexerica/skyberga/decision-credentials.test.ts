// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  JEV_MODELS,
  OPENROUTER_DECISION_MODELS,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { ownDecision, ownDecisionPatch } from './byok-settings.ts'
import { createDecisionCredentials } from './decision-credentials.ts'
import { preferences } from './preferences.ts'
import { reuseFor, withSessionConsent } from './settings-wire.ts'
import type { SkybergaSettingsPatch } from './settings-wire.ts'

const reuse = { source: 'gemini', consent: true, reuseMexericaKey: true } as const

for (const source of ['gemini', 'openai'] as const) {
  test(source + ' reads only the explicitly selected credential store', async () => {
    let present = true
    let reads = 0
    const keys = createDecisionCredentials(
      {
        has: async () => true,
        get: async () => {
          reads++

          return 'dedicated-key'
        },
      },
      {
        at: () => ({
          account: source,
          saved: {
            baseUrl:
              source === 'gemini'
                ? 'https://generativelanguage.googleapis.com'
                : 'https://api.openai.com',
          },
          oauth: false,
        }),
        store: { has: async () => present, get: async () => 'mexerica-key' },
      },
    )
    const preference = { ...reuse, source }

    assert.equal(await keys.read(source, preference, () => true), 'mexerica-key')
    present = false
    assert.equal(await keys.read(source, preference, () => true), null)
    assert.equal(reads, 0)
    assert.equal(await keys.read(source, undefined, () => true), 'dedicated-key')
    assert.equal(reads, 1)
  })
}

test('reuse rejects third-party credentials and rechecks authorization after discovery', async () => {
  let allowed = true
  let baseUrl = 'https://third-party.test'
  const keys = createDecisionCredentials(
    {
      has: async () => false,
      get: async () => null,
    },
    {
      at: () => ({ account: 'saved-google', saved: { baseUrl }, oauth: false }),
      store: {
        has: async () => {
          allowed = false

          return true
        },
        get: async () => assert.fail('must not read a credential after revocation'),
      },
    },
  )

  assert.equal((await keys.status()).geminiMexericaKeyAvailable, false)
  assert.equal(await keys.read('gemini', reuse, () => allowed), null)
  assert.equal(allowed, true)
  baseUrl = 'https://generativelanguage.googleapis.com'
  assert.equal(await keys.read('gemini', reuse, () => allowed), null)
  assert.equal(allowed, false)
})

for (const [source, field, available] of [
  ['gemini', 'geminiReuseMexericaKey', 'geminiMexericaKeyAvailable'],
  ['openai', 'openaiReuseMexericaKey', 'openaiMexericaKeyAvailable'],
] as const) {
  test(source + ' preferences revoke reuse monotonically and require a fresh opt-in', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'skyberga-reuse-'))

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const prefs = preferences(dir)
    const account = 'fixture'
    const status = { keySaved: false, [available]: true }

    assert.throws(() => prefs.update(account, { source, consent: true, [field]: true }), /reuse/)
    assert.throws(() => prefs.update(account, { source, [field]: true }, status), /reuse/)
    assert.equal(prefs.load(account)[field], undefined)
    const granted = prefs.update(account, { source, consent: true, [field]: true }, status)
    const epoch = prefs.consentRevision()

    assert.deepEqual(reuseFor(granted.decision, granted), {
      source,
      consent: true,
      reuseMexericaKey: true,
    })
    prefs.update(account, { [field]: false })
    const optedIn = prefs.update(account, { [field]: true }, status)

    assert.equal(optedIn[field], true)
    assert.ok(prefs.consentRevision() > epoch)
    const next = prefs.consentRevision()

    prefs.update(account, { consent: false })
    const regranted = prefs.update(account, { consent: true })

    assert.equal(regranted[field], undefined)
    assert.ok(prefs.consentRevision() > next)
    prefs.update(account, { [field]: true }, status)
    const changed = prefs.update(account, {
      source: source === 'gemini' ? 'openai' : 'gemini',
      consent: true,
    })

    assert.equal(changed[field], undefined)
  })
}

test('legacy reuse is cleared without discarding unrelated preferences', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-legacy-reuse-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const old = preferences(dir).update('fixture', { enabled: true, source: 'gemini', consent: true })
  const file = readdirSync(dir)[0]

  writeFileSync(join(dir, file), JSON.stringify({ ...old, reuseMexericaKey: true }))
  const migrated = preferences(dir).load('fixture')

  assert.equal(migrated.enabled, true)
  assert.equal(migrated.decision.source, 'gemini')
  assert.equal(migrated.decision.consent, false)
  assert.equal(migrated.geminiReuseMexericaKey, undefined)
  assert.equal(Object.hasOwn(migrated, 'reuseMexericaKey'), false)
})

test('OpenRouter preferences survive a restart and switching sources without changing direct Gemini', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-model-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)
  const account = 'fixture'
  const openrouterModel = 'google/gemini-decision-2'

  assert.equal(
    prefs.update(account, { source: 'openrouter', consent: true }).decision.model,
    'typesafe/jev-1.14',
  )
  const before = prefs.consentRevision()

  const switched = prefs.update(account, { openrouterModel }).decision

  assert.equal(switched.model, openrouterModel)
  assert.equal(switched.consent, false, 'another OpenRouter model is another receiver')
  assert.ok(prefs.consentRevision() > before)
  assert.equal(prefs.update(account, { consent: true }).decision.consent, true)
  assert.equal(
    prefs.update(account, { openrouterModel }).decision.consent,
    true,
    'the same model keeps the permission',
  )
  assert.equal(preferences(dir).load(account).decision.model, openrouterModel)
  assert.equal(prefs.update(account, { source: 'gemini' }).decision.model, undefined)
  assert.equal(
    preferences(dir).update(account, { source: 'openrouter' }).decision.model,
    openrouterModel,
  )
})

test('session consent cannot cross OpenRouter models', () => {
  const saved = {
    source: 'openrouter',
    consent: true,
    availability: 'available',
    model: 'google/gemini-decision-2',
  } as const

  assert.equal(withSessionConsent(saved, saved).consent, true)
  assert.equal(withSessionConsent(saved, { ...saved, model: 'typesafe/jev-1.14' }).consent, false)
  assert.equal(withSessionConsent(saved, { ...saved, consent: false }).consent, false)
})

test('installed preferences reload the dedicated provider and model without inheriting another grant', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-installed-'))
  const account = 'fixture'

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)
  const model = OPENROUTER_DECISION_MODELS[1]
  const selected = () => ownDecision(prefs.load(account), true)
  const update = (patch: SkybergaSettingsPatch) =>
    prefs.update(account, ownDecisionPatch(patch, selected))
  const reload = () => ownDecision(preferences(dir).load(account), true)

  assert.equal(reload().source, 'byok')
  update({ consent: true })
  assert.equal(reload().consent, true)
  for (const source of ['openrouter', 'gemini', 'openai'] as const) {
    update({ source, openrouterModel: model })
    assert.deepEqual(reload(), {
      source,
      model: source === 'openrouter' ? model : JEV_MODELS[source],
      consent: false,
      availability: 'available',
    })
    update({ consent: true })
    assert.equal(reload().consent, true)
  }
})

test('the Connect your AI key is offered only from a first-party saved provider, and read after a recheck', async () => {
  let baseUrl = 'https://api.openai.com'
  let allowed = true
  const keys = createDecisionCredentials(
    { has: async () => false, get: async () => assert.fail('never the dedicated store') },
    {
      at: () => ({ account: 'saved-openai', saved: { baseUrl }, oauth: false }),
      store: { has: async () => true, get: async () => 'connect-ai-key' },
    },
  )

  assert.equal(await keys.hasExisting('openai'), true)
  assert.equal(await keys.existingKey('openai', () => allowed), 'connect-ai-key')
  allowed = false
  assert.equal(await keys.existingKey('openai', () => allowed), null)
  baseUrl = 'https://third-party.test'
  assert.equal(await keys.hasExisting('openai'), false)
  assert.equal(await keys.existingKey('openai', () => true), null)
})
