import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from '../queue/contract.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'

Object.assign(globalThis, { window: { addEventListener() {} } })
const { withoutStandIn } = await import('./removal.ts')

const row = (id: string, provider: string, online = true, deviceId = 'here') =>
  ({
    id,
    provider,
    status: 'active',
    local: { online, signedIn: true, ownerUserId: 'me', deviceId },
  }) as unknown as RuntimeInstance
const ids = (rows: RuntimeInstance[]) => rows.map((item) => item.id)

test('a server without the switch, or an older one, announces nothing', () => {
  for (const body of [{}, { mexericaEngine: 1 }, { mexericaEngineRemoval: 0 }])
    assert.deepEqual(parseQueueCapabilities(body), NO_QUEUE_CAPABILITIES)
  assert.equal(parseQueueCapabilities({ mexericaEngineRemoval: 1 }).engineRemoval, true)
})

test('OpenCode stays where no other agent of its computer can start the chat', () => {
  const rows = [row('oc', 'opencode'), row('codex', 'codex', true, 'there')]

  assert.deepEqual(ids(withoutStandIn(rows, undefined)), ['oc', 'codex'])
  assert.deepEqual(ids(withoutStandIn([...rows, row('pi', 'pi')], undefined)), ['codex', 'pi'])
})

test('OpenCode starts a new chat only when picked before or nothing else can', () => {
  const rows = [row('oc', 'opencode'), row('pi', 'pi')]

  assert.deepEqual(ids(withoutStandIn(rows, undefined)), ['pi'])
  assert.deepEqual(ids(withoutStandIn(rows, 'oc')), ['oc', 'pi'])
  assert.deepEqual(
    ids(withoutStandIn([row('oc', 'opencode'), row('pi', 'pi', false)], undefined)),
    ['oc', 'pi'],
  )
})
