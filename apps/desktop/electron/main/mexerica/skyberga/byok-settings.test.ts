import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  JEV_MODELS,
  OPENROUTER_DECISION_MODELS,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { ownDecision, ownDecisionPatch, scopedDecisionKeychain } from './byok-settings.ts'
import { jevKeyAccount, TYPESAFE_KEY_ACCOUNT } from './decision-http.ts'
import { keyDialog } from './byok-dialog.ts'
import { createCredentialFlow } from './credential-flow.ts'
import type { WebContents } from 'electron'

test('own Jev requires its own grant and never reuses a cloud approval', () => {
  assert.equal(
    ownDecision({ decision: { source: 'cloud', consent: true, availability: 'available' } }, true)
      .consent,
    false,
  )
  assert.equal(
    ownDecision({ decision: { source: 'byok', consent: true, availability: 'available' } }, true)
      .consent,
    false,
  )
  assert.equal(
    ownDecision(
      {
        decision: {
          source: 'byok',
          model: JEV_MODELS.byok,
          consent: true,
          availability: 'available',
        },
      },
      false,
    ).consent,
    false,
  )
})

test('installed decisions default to TypeSafe and resolve the dedicated provider models', () => {
  const availability = 'available'
  const defaults = ownDecision({ decision: { source: 'cloud', consent: true, availability } }, true)

  assert.deepEqual(defaults, {
    source: 'byok',
    model: JEV_MODELS.byok,
    consent: false,
    availability,
  })
  assert.deepEqual(
    ownDecisionPatch({ consent: true }, () => defaults),
    {
      source: 'byok',
      consent: true,
      geminiReuseMexericaKey: false,
      openaiReuseMexericaKey: false,
    },
  )
  for (const source of ['gemini', 'openai'] as const) {
    const settings = { decision: { source, consent: true, availability } } as const

    assert.deepEqual(ownDecision(settings, true), {
      source,
      model: JEV_MODELS[source],
      consent: true,
      availability,
    })
    assert.equal(
      ownDecision({ ...settings, [`${source}ReuseMexericaKey`]: true }, true).consent,
      false,
    )
  }
  for (const model of OPENROUTER_DECISION_MODELS) {
    const decision = { source: 'openrouter', model, consent: true, availability } as const

    assert.deepEqual(ownDecision({ decision, openrouterModel: model }, true), decision)
    assert.equal(ownDecision({ decision, openrouterModel: model }, false).availability, 'offline')
  }
})

test('key management tests before saving, respects cancellation and revokes before replacement or removal', async () => {
  const store = new Map<string, string>()
  let account = 'first'
  const candidate = 'fixture-key-1234'
  const events: string[] = []
  let valid = false
  let accepted = true
  let active = true
  let remove = false
  const keychain = scopedDecisionKeychain(
    {
      get: async (name) => store.get(name) ?? null,
      set: async (name, value) => {
        events.push('save')
        store.set(name, value)
      },
      delete: async (name) => {
        events.push('delete')
        store.delete(name)
      },
    },
    () => account,
  )
  const dialog = keyDialog(
    keychain,
    async (_sender, options) => {
      assert.equal(options.slot, 'byok')
      const flow = createCredentialFlow(options)

      try {
        if (remove) {
          assert.equal(options.ending, '•••• 1234')

          return (await flow.run('remove')) === 'saved'
        }
        assert.equal(await flow.run('save', candidate), 'untested')
        if ((await flow.run('test', candidate)) !== 'tested') return false

        return accepted && (await flow.run('save', candidate)) === 'saved'
      } finally {
        flow.close()
      }
    },
    async () => {
      events.push('probe')

      return valid
        ? { ok: true, model: JEV_MODELS.byok, latencyMs: 1 }
        : { ok: false, reason: 'invalid_key' }
    },
  )
  const invoke = () =>
    dialog(
      {} as WebContents,
      { source: 'byok', openrouterModel: JEV_MODELS.openrouter },
      async () => {
        events.push('revoke')
      },
      () => active,
    )

  assert.equal(await invoke(), false)
  valid = true
  accepted = false
  assert.equal(await invoke(), false)
  assert.deepEqual(events, ['probe', 'probe'])
  assert.equal(store.size, 0)
  accepted = true
  assert.equal(await invoke(), true)
  assert.deepEqual(events.slice(-3), ['probe', 'revoke', 'save'])
  assert.equal(await keychain.get(TYPESAFE_KEY_ACCOUNT), candidate)
  assert.equal(await invoke(), true)
  assert.deepEqual(events.slice(-3), ['probe', 'revoke', 'save'])
  account = 'second'
  assert.equal(await keychain.get(TYPESAFE_KEY_ACCOUNT), null)
  account = 'first'
  active = false
  remove = true
  assert.equal(await invoke(), false)
  active = true
  assert.equal(await invoke(), true)
  assert.deepEqual(events.slice(-2), ['revoke', 'delete'])
  assert.equal(await keychain.get(TYPESAFE_KEY_ACCOUNT), null)
})

test('dedicated decision credential slots never share unscoped items or keys across accounts', async () => {
  const store = new Map<string, string>()
  let account = 'first'
  const keychain = scopedDecisionKeychain(
    {
      get: async (item) => store.get(item) ?? null,
      set: async (item, key) => {
        store.set(item, key)
      },
      delete: async (item) => {
        store.delete(item)
      },
    },
    () => account,
  )
  const sources = ['byok', 'openrouter', 'gemini', 'openai'] as const
  const model = 'google/gemini-decision-2'

  for (const source of sources) {
    const item = jevKeyAccount(source)
    const suffix = `000${sources.indexOf(source)}`
    const key = `fixture-key-${suffix}`
    const expectedModel = source === 'openrouter' ? model : JEV_MODELS[source]
    const events: string[] = []
    const dialog = keyDialog(
      keychain,
      async (_sender, opts) => {
        assert.equal(opts.slot, source)
        const flow = createCredentialFlow(opts)

        if (opts.remove) {
          assert.equal(opts.ending, `•••• ${suffix}`)

          return (await flow.run('remove')) === 'saved'
        }
        assert.equal(opts.ending, undefined)
        assert.equal(await flow.run('save', key), 'untested')
        assert.equal(await flow.run('test', key), 'tested')

        return (await flow.run('save', key)) === 'saved'
      },
      async (value, _fetch, actualSource, opts) => {
        assert.equal(actualSource, source)
        assert.equal(value, key)
        if (source === 'openrouter') assert.equal(opts?.openrouterModel, model)
        events.push('test')

        return { ok: true, model: expectedModel, latencyMs: 1 }
      },
    )
    const invoke = () =>
      dialog(
        {} as WebContents,
        { source, openrouterModel: model },
        async () => {
          events.push('revoke')
        },
        () => true,
      )

    assert.equal(await invoke(), true)
    assert.deepEqual(events, ['test', 'revoke'])
    assert.equal(await keychain.get(item), key)
    assert.equal(store.has(item), false)
    account = 'second'
    assert.equal(await keychain.get(item), null)
    await keychain.set(item, 'fixture-second-only')
    account = 'first'
    assert.equal(await invoke(), true)
    assert.deepEqual(events, ['test', 'revoke', 'revoke'])
    assert.equal(await keychain.get(item), null)
    account = 'second'
    assert.equal(await keychain.get(item), 'fixture-second-only')
    account = 'first'
  }
  assert.equal(store.size, sources.length)
})
