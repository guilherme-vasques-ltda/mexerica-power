import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { ownDecision, scopedDecisionKeychain } from './byok-settings.ts'
import { TYPESAFE_KEY_ACCOUNT } from './decision-http.ts'
import { keyDialog } from './byok-dialog.ts'
import { createCredentialFlow } from './credential-flow.ts'
import type { WebContents } from 'electron'

test('own Jev requires its own grant and never reuses a cloud approval', () => {
  assert.equal(
    ownDecision({ source: 'cloud', consent: true, availability: 'available' }, true).consent,
    false,
  )
  assert.equal(
    ownDecision({ source: 'byok', consent: true, availability: 'available' }, true).consent,
    false,
  )
  assert.equal(
    ownDecision(
      { source: 'byok', model: JEV_MODELS.byok, consent: true, availability: 'available' },
      false,
    ).consent,
    false,
  )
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
