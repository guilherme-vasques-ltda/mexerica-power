import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { atlasErrorInfo } from '../atlas/error.ts'

let load: () => Promise<unknown> = async () => null
const asked: string[] = []

mock.module('../vault/vault.ts', { namedExports: { loadDevice: () => load() } })
mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, path: string) => {
      asked.push(`${method} ${path}`)

      return {}
    },
  },
})

const { privateRoomChannels } = await import('./private-room-channels.ts')
const refusal = () =>
  privateRoomChannels['mexerica:privateHost'](null, 'local_u1_mac-1').then(
    () => undefined,
    (error: unknown) => atlasErrorInfo(error).code,
  )

test('a computer with no vault key is told to add itself, before the server is asked', async () => {
  load = async () => null
  assert.equal(await refusal(), 'private_no_vault_device')
  assert.deepEqual(asked, [])
})

test('a key the system store would not give is never read as a computer to add', async () => {
  load = async () => {
    throw new Error('the keychain is locked')
  }
  assert.equal(await refusal(), 'private_keys_unreadable')
  load = async () => {
    throw new Error('Not signed in')
  }
  assert.equal(await refusal(), 'private_failed')
})
