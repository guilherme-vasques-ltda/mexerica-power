import { describe, expect, setSystemTime, test } from 'bun:test'

import { cachedRead, forgetReads } from './read-cache'

const ana = { teamId: 't', userId: 'ana' }
const bia = { teamId: 't', userId: 'bia' }

describe('kept reads of a service', () => {
  test('fresh reads are served, failures serve the last one marked, and it all expires', async () => {
    const start = Date.now()
    let asked = 0
    const read =
      (fail = false) =>
      async () => {
        asked++
        if (fail) throw new Error('down')

        return { n: asked }
      }

    try {
      expect(await cachedRead(ana, 'c', 'overview', read())).toMatchObject({ n: 1 })
      expect(await cachedRead(ana, 'c', 'overview', read())).toMatchObject({ n: 1 })
      expect(asked).toBe(1)
      // Someone else, or another connection, never gets it.
      expect(await cachedRead(bia, 'c', 'overview', read())).toMatchObject({ n: 2 })
      setSystemTime(new Date(start + 31_000))
      const kept = await cachedRead(ana, 'c', 'overview', read(true))

      expect(kept).toMatchObject({ n: 1, stale: true })
      expect(Date.parse(kept.readAt)).toBeLessThan(start + 1000)
      setSystemTime(new Date(start + 6 * 60_000))
      await expect(cachedRead(ana, 'c', 'overview', read(true))).rejects.toThrow('down')
      expect(await cachedRead(ana, 'c', 'overview', read())).toMatchObject({ n: 5 })
      forgetReads(ana, 'c')
      expect(await cachedRead(ana, 'c', 'overview', read())).toMatchObject({ n: 6 })
    } finally {
      setSystemTime()
    }
  })
})
