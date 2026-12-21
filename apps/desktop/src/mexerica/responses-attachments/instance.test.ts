import assert from 'node:assert/strict'
import { test } from 'node:test'

import { engineInstanceId } from '../../../shared/mexerica/engine-instance.ts'

const uuid = '0b6f3f9e-2c1d-4e5a-9b7c-1a2b3c4d5e6f'

test('a local engine runtime gives its engine profile id, never the runtime id', () => {
  assert.equal(
    engineInstanceId(`local_owner_device_mexerica-engine_engine-${uuid}`),
    `engine-${uuid}`,
  )
  assert.equal(
    engineInstanceId(`local_user_with_parts_mac-1_mexerica-engine_engine-${uuid}`),
    `engine-${uuid}`,
  )
})

test('any other runtime id gives nothing, so the old send stays', () => {
  for (const id of [
    undefined,
    '',
    `engine-${uuid}`,
    'inst-1',
    'local_owner_mac_claude-code',
    'local_owner_mac_mexerica-engine_profile',
    'local_owner_mac_mexerica-engine_engine-previous',
    `remote_owner_mac_mexerica-engine_engine-${uuid}`,
    `local_owner_mac_mexerica-engine_engine-${uuid.toUpperCase()}`,
    `local_owner_mac_mexerica-engine_engine-${uuid}_x`,
    `local_owner_mac_mexerica-engine_engine-${uuid}\n`,
    `local_mexerica-engine_engine-${uuid}`,
    `local_a_mexerica-engine_b_mexerica-engine_engine-${uuid}`,
  ])
    assert.equal(engineInstanceId(id), null, String(id))
})
