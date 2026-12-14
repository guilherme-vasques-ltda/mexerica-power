import { expect, spyOn, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import * as grants from '../mcp-assist/grants'

import { dropEntryKeys } from './legacy-link'

import type { ClientSession } from 'mongodb'

const writes: unknown[] = []

useDb({
  db: () => ({
    collection: (name: string) => ({
      updateMany: (...args: unknown[]) => {
        writes.push([name, ...args])

        return Promise.resolve({ acknowledged: true })
      },
    }),
  }),
})

test('device removal uses one transaction for MCP revocation and Vault key rotation', async () => {
  const session = {} as ClientSession
  const revoke = spyOn(grants, 'forgetDeviceGrant').mockRejectedValueOnce(new Error('rollback'))

  try {
    await expect(dropEntryKeys('owner', 'device', session)).rejects.toThrow('rollback')
    expect(writes).toHaveLength(0)
    revoke.mockResolvedValue(undefined)
    await dropEntryKeys('owner', 'device', session)
    expect(revoke).toHaveBeenCalledWith({ userId: 'owner', deviceId: 'device' }, session)
    expect(writes).toEqual([
      [
        'mexerica_vault_entries',
        { userId: 'owner', 'keys.deviceId': 'device' },
        { $pull: { keys: { deviceId: 'device' } }, $set: { rekey: true } },
        { session },
      ],
    ])
  } finally {
    revoke.mockRestore()
    writes.length = 0
  }
})
