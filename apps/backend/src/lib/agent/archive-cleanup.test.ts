import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeArchivedTaskTriggers } from './archive-cleanup'

describe('removeArchivedTaskTriggers', () => {
  test('a failed deletion is propagated so a retry can finish', async () => {
    const id = new ObjectId()
    let attempts = 0
    const cleanup = {
      find: async () => [{ _id: id, userId: 'owner' }],
      remove: async () => {
        attempts++
        if (attempts === 1) throw new Error('temporary failure')
      },
    }

    await expect(removeArchivedTaskTriggers(['task'], 1, cleanup)).rejects.toThrow(
      'temporary failure',
    )
    await removeArchivedTaskTriggers(['task'], 1, cleanup)
    expect(attempts).toBe(2)
  })
})
