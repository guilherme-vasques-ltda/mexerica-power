import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import * as outbound from '@/lib/net/safe-outbound'

import { bellSealer } from './bell'
import * as store from './store'
import { startBridgeSweeps } from './sweeps'

import type { Link, Scope } from './store'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '44'.repeat(32)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'pilot sweeps reserve due work only for the configured pairs, keeping existing leases',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const collection = store.bridgeLinks()
    const teams = [new ObjectId().toHexString(), new ObjectId().toHexString()]
    const holders = [new ObjectId().toHexString(), new ObjectId().toHexString()]
    const farther = new Date(Date.now() + 600_000)
    const dueAt = new Date(0)
    const options = { global: false, allowed: [] as Scope[], disabledTeams: [] }
    const links: Link[] = []
    const makeLink = (
      scope: Scope,
      provider: 'grok' | 'capy' | 'devin',
      reserved = false,
    ): Link => {
      const _id = randomUUID()

      return {
        _id,
        ...scope,
        provider,
        name: 'Synthetic fixture',
        account: 'Synthetic account',
        bearer: randomUUID(),
        expiresAt: farther,
        grants: [],
        turns: [],
        ...(provider === 'grok'
          ? {
              bell: {
                url: `https://grok.com/r/${_id}`,
                key: bellSealer.seal('fixture'.repeat(8)),
                dueAt,
                test: true,
                ...(reserved && { claimUntil: farther }),
              },
            }
          : { agent: { nextAt: dueAt, ...(reserved && { claimUntil: farther }) } }),
      }
    }

    for (const [index, teamId] of teams.entries()) {
      for (const [holder, userId] of holders.entries()) {
        const scope = { teamId, userId }

        links.push(makeLink(scope, 'grok'), makeLink(scope, index ? 'devin' : 'capy'))
        if (index === holder) options.allowed.push(scope)
      }
    }
    const reserved = [
      makeLink(options.allowed[0]!, 'grok', true),
      makeLink(options.allowed[1]!, 'devin', true),
    ]
    const alarm = spyOn(outbound, 'pinnedFetch').mockImplementation(async () => new Response(null))
    const timer = spyOn(globalThis, 'setInterval')
    const claims = spyOn(collection, 'findOneAndUpdate')
    const useCollection = spyOn(store, 'bridgeLinks').mockReturnValue(collection)

    try {
      await collection.insertMany([...links, ...reserved])
      const stop = await startBridgeSweeps(options)
      const ticks = timer.mock.calls.slice(-2)

      stop()
      expect(ticks).toHaveLength(2)
      for (const [tick] of ticks) tick()

      const seen: Link[] = []
      let empty = 0

      for (let wait = 0; wait < 100; wait++) {
        const results = await Promise.all(
          claims.mock.results.map(({ value }) => value as Promise<Link | null>),
        )

        empty = results.filter((row) => row === null).length
        if (empty === 2) {
          seen.push(...results.filter((row): row is Link => row !== null))
          break
        }
        await Bun.sleep(10)
      }
      const authorized = links.filter((link) =>
        options.allowed.some(
          ({ teamId, userId }) => link.teamId === teamId && link.userId === userId,
        ),
      )

      expect(empty).toBe(2)
      expect(new Set(seen.map(({ _id }) => _id))).toEqual(new Set(authorized.map(({ _id }) => _id)))
      expect(alarm).toHaveBeenCalledTimes(2)
      for (const untouched of [...links.filter((link) => !authorized.includes(link)), ...reserved])
        expect(await collection.findOne({ _id: untouched._id })).toEqual(untouched)
    } finally {
      useCollection.mockRestore()
      claims.mockRestore()
      timer.mockRestore()
      alarm.mockRestore()
      await collection.deleteMany({ _id: { $in: [...links, ...reserved].map(({ _id }) => _id) } })
      await closeDb()
    }
  },
)
