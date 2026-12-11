// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { renameGuideBots } from './guide-bot-name'

describe('guide Bot rename', () => {
  test('renames only guide-template Bots still carrying the old titles', async () => {
    const calls: unknown[] = []
    const fake = {
      updateMany: async (filter: unknown, update: unknown) => {
        calls.push([filter, update])

        return { modifiedCount: 2, matchedCount: 2, acknowledged: true }
      },
    }

    expect(await renameGuideBots(fake as never)).toBe(2)
    expect(calls).toEqual([
      [
        {
          $or: [
            {
              'botTemplate.templateId': 'nuphos-guide',
              title: { $in: ['Nubie', 'Nubie the First'] },
            },
            { 'botTemplate.templateId': 'mexerica-guia', title: { $in: ['Pomita'] } },
          ],
        },
        { $set: { title: 'Mexeriquinha' } },
      ],
    ])
  })

  test('a store failure is logged, not thrown at boot', async () => {
    const fake = {
      updateMany: async () => {
        throw new Error('mongo down')
      },
    }

    expect(await renameGuideBots(fake as never)).toBe(0)
  })

  test('before the database is connected it resolves 0 instead of rejecting', async () => {
    expect(await renameGuideBots()).toBe(0)
  })
})
