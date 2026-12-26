import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'

import {
  JEV_MODELS,
  OPENROUTER_DECISION_MODELS,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { scopedItemName } from '../skyberga/byok-settings.ts'
import { jevKeyAccount } from '../skyberga/decision-http.ts'
import { preferences } from '../skyberga/preferences.ts'

import { createQuickDecision } from './quick-decision.ts'

import type { Identity } from './profile.ts'

const owner = { owner: 'ana', device: 'notebook', server: 'https://example.test' }

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'quick-decision-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const account = accountKeyOf(owner.server, owner.owner)

  assert.ok(account)
  const prefs = preferences(root)
  const reads: string[] = []
  const state = {
    active: owner as Identity | null,
    enabled: true,
    read: (): Promise<string | null> => Promise.resolve('fixture'),
  }
  const lookup = createQuickDecision({
    root,
    identity: () => state.active,
    enabled: () => state.enabled,
    keys: {
      get: (slot) => {
        reads.push(slot)

        return state.read()
      },
    },
  })

  return { state, account, prefs, lookup, reads }
}

test('only the dedicated approved model is advertised and its account slot is read on demand', async (t) => {
  const { prefs, account, lookup, reads } = setup(t)

  for (const source of ['byok', 'openrouter', 'gemini', 'openai'] as const) {
    prefs.update(account, { source, consent: true })
    const before = reads.length
    const choice = lookup(owner)

    assert.equal(reads.length, before)
    assert.ok(choice)
    assert.equal(choice.source, source)
    assert.equal(choice.model, JEV_MODELS[source])
    assert.equal(await choice.key(), 'fixture')
    assert.deepEqual(reads.slice(before), [scopedItemName(jevKeyAccount(source), account)])
  }
})

test('no automatic use of a key, a cloud approval, a primary connection or a disabled feature', (t) => {
  const { prefs, account, lookup, reads, state } = setup(t)

  assert.equal(lookup(owner), undefined)
  prefs.update(account, { source: 'cloud', consent: true })
  assert.equal(lookup(owner), undefined)
  prefs.update(account, { source: 'byok' })
  assert.equal(lookup(owner), undefined)
  prefs.update(
    account,
    { source: 'gemini', consent: true, geminiReuseMexericaKey: true },
    { keySaved: false, geminiMexericaKeyAvailable: true },
  )
  assert.equal(lookup(owner), undefined)
  prefs.update(account, { source: 'byok', consent: true, enabled: false })
  assert.equal(lookup(owner), undefined)
  prefs.update(account, { enabled: true })
  state.enabled = false
  assert.equal(lookup(owner), undefined)
  assert.deepEqual(reads, [])
})

test('a stale model or a different account, server or device cannot read the slot', async (t) => {
  const { prefs, account, lookup, reads, state } = setup(t)

  prefs.update(account, { source: 'openrouter', consent: true })
  const choice = lookup(owner)

  assert.ok(choice)
  for (const active of [
    null,
    { ...owner, owner: 'bia' },
    { ...owner, server: 'https://other.test' },
    { ...owner, device: 'other' },
  ]) {
    state.active = active
    assert.equal(lookup(owner), undefined)
    assert.equal(await choice.key(), null)
  }
  state.active = owner
  const openrouterModel = OPENROUTER_DECISION_MODELS[1]

  prefs.update(account, { openrouterModel, consent: true })
  assert.equal(lookup(owner)?.model, openrouterModel)
  assert.equal(await choice.key(), null)
  prefs.update(account, { source: 'byok', consent: true })
  assert.equal(await choice.key(), null)
  assert.deepEqual(reads, [])
})

test('consent and identity are checked again after the credential store returns', async (t) => {
  const { prefs, account, lookup, state } = setup(t)

  for (const change of [
    () => prefs.update(account, { consent: false }),
    () => prefs.update(account, { source: 'openai', consent: true }),
    () => prefs.update(account, { enabled: false }),
    () => {
      state.active = null
    },
    () => {
      state.enabled = false
    },
  ]) {
    state.active = owner
    state.enabled = true
    prefs.update(account, { enabled: true, source: 'byok', consent: true })
    const choice = lookup(owner)
    let finish!: (key: string) => void
    const pending = new Promise<string>((resolve) => {
      finish = resolve
    })

    assert.ok(choice)
    state.read = () => pending
    const result = choice.key()

    change()
    finish('fixture')
    assert.equal(await result, null)
  }
})

test('a missing or unavailable dedicated credential never uses another key', async (t) => {
  const { prefs, account, lookup, state, reads } = setup(t)

  prefs.update(account, { source: 'openai', consent: true })
  const choice = lookup(owner)

  assert.ok(choice)
  state.read = () => Promise.resolve(null)
  assert.equal(await choice.key(), null)
  state.read = () => Promise.reject(new Error('unavailable'))
  assert.equal(await choice.key(), null)
  const expected = scopedItemName(jevKeyAccount('openai'), account)

  assert.deepEqual(reads, [expected, expected])
})
