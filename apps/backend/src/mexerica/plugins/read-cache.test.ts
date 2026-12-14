import { describe, expect, setSystemTime, test } from 'bun:test'

import { READ_LIMITS, cachedRead, forgetReads, readUsage } from './read-cache'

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

  test('memory is bounded by size, in all and per person, and an oversized read is not kept', async () => {
    const limits = { ...READ_LIMITS }
    const big = (n: number) => async () => ({ text: 'x'.repeat(n) })

    READ_LIMITS.person = 3000
    READ_LIMITS.total = 5000
    try {
      for (const c of ['a', 'b', 'c', 'd']) forgetReads(ana, c)
      for (const c of ['a', 'b']) forgetReads(bia, c)
      const start = readUsage().bytes

      await cachedRead(ana, 'a', 'x', big(1000))
      await cachedRead(ana, 'b', 'x', big(1000))
      await cachedRead(ana, 'c', 'x', big(1000))
      // A fourth read of Ana pushes her oldest out: she never holds more than her share.
      await cachedRead(ana, 'd', 'x', big(1000))
      expect(readUsage().bytes - start).toBeLessThanOrEqual(3000)
      // Bia's reads push the oldest of anyone out to stay under the total.
      await cachedRead(bia, 'a', 'x', big(1000))
      await cachedRead(bia, 'b', 'x', big(1000))
      expect(readUsage().bytes).toBeLessThanOrEqual(5000)
      // Too big for any share: served, never kept.
      let asked = 0
      const huge = async () => {
        asked++

        return { text: 'x'.repeat(4000) }
      }

      await cachedRead(bia, 'huge', 'x', huge)
      await cachedRead(bia, 'huge', 'x', huge)
      expect(asked).toBe(2)
    } finally {
      Object.assign(READ_LIMITS, limits)
    }
  })

  test('old reads are swept, and a read under way when a change lands is not kept', async () => {
    const start = Date.now()

    try {
      await cachedRead(ana, 'sweep', 'x', async () => ({ n: 1 }))
      const before = readUsage().entries

      setSystemTime(new Date(start + 6 * 60_000))
      await cachedRead(bia, 'other', 'x', async () => ({ n: 2 }))
      expect(readUsage().entries).toBeLessThan(before + 1)
      let release: () => void = () => {}
      const slow = cachedRead(
        ana,
        'race',
        'x',
        () =>
          new Promise<{ n: number }>((resolve) => {
            release = () => resolve({ n: 3 })
          }),
      )

      forgetReads(ana, 'race')
      release()
      expect(await slow).toMatchObject({ n: 3 })
      let asked = 0

      await cachedRead(ana, 'race', 'x', async () => ({ n: ++asked }))
      expect(asked).toBe(1)
    } finally {
      setSystemTime()
    }
  })
})
