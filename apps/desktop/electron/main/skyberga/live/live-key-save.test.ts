import assert from 'node:assert/strict'
import test from 'node:test'

import { scopedDecisionKeychain, scopedItemName } from '../../mexerica/skyberga/byok-settings.ts'
import { createCredentialFlow } from '../../mexerica/skyberga/credential-flow.ts'

import { createLiveKeyPrompt } from './live-key-prompt.ts'
import { liveAccounts } from './live-provider.ts'

import type { WebContents } from 'electron'

test('a failed OpenAI Live write preserves the saved key and reports storage unavailable', async () => {
  const account = 'https://fixture.example.test#fixture-owner'
  const item = scopedItemName(liveAccounts.openai_live, account)
  const items = new Map([[item, 'fixture-previous']])
  let writable = false
  let writes = 0
  const flows: unknown[] = []
  const store = scopedDecisionKeychain(
    {
      get: async (name) => items.get(name) ?? null,
      set: async (name, value) => {
        writes++
        assert.equal(name, item)
        if (!writable) throw new Error('fixture-native-store-failure')
        items.set(name, value)
      },
      delete: async () => assert.fail('must not delete or replace the existing item'),
    },
    () => account,
  )
  const prompt = createLiveKeyPrompt(
    store,
    () => undefined,
    async (_sender, actions) => {
      const flow = createCredentialFlow(actions)
      const checked = await flow.run('test', 'fixture-new')
      const result = await flow.run('save', 'fixture-new')

      flows.push([checked, result, await flow.run('save', 'fixture-new')])

      return result === 'saved'
    },
    async () => true,
  )
  const save = () => prompt('openai_realtime', () => true, {} as WebContents)

  assert.deepEqual(await save(), { saved: false })
  assert.equal(writes, 1)
  assert.deepEqual([...items], [[item, 'fixture-previous']])
  writable = true
  assert.deepEqual(await save(), { saved: true })
  assert.equal(writes, 2)
  assert.deepEqual([...items], [[item, 'fixture-new']])
  assert.deepEqual(flows, [
    ['tested', 'storageUnavailable', 'untested'],
    ['tested', 'saved', 'untested'],
  ])
})
