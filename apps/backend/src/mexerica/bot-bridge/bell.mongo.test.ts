import { randomUUID } from 'node:crypto'
import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import * as outbound from '@/lib/net/safe-outbound'

import { bellSealer, ringDueBells, ringFor, RING_CHECKS } from './bell'
import { bridgeLinks } from './store'
import * as sweeper from './sweep-bell'

import type { Link, Turn } from './store'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '11'.repeat(32)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the sweep rings without content, says when Grok did not come, and skips what it must',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const calls: { url: string; headers: Headers; body: string }[] = []
    let status = 200
    let offline = false
    let beforeAnswer: (() => Promise<unknown>) | undefined
    const fetch = spyOn(outbound, 'pinnedFetch').mockImplementation(async (url, init) => {
      calls.push({ url, headers: new Headers(init?.headers), body: String(init?.body) })
      await beforeAnswer?.()
      if (offline) throw new Error('simulated offline')

      return new Response(null, { status })
    })
    const team = 'f'.repeat(24)
    const secret = 'gk_' + 'Z9y8'.repeat(8)
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const later = new Date(Date.now() + 86_400_000)
    const channel = randomUUID()
    const link = (id: string, extra: Partial<Link> = {}): Link => ({
      _id: id,
      teamId: team,
      userId: 'e'.repeat(24),
      name: 'Grok',
      account: 'Grok',
      bearer: randomUUID(),
      expiresAt: later,
      grants: [{ channel, epoch: 'x', kind: 'direct' }],
      turns: [
        {
          id: randomUUID(),
          request: randomUUID(),
          channel,
          epoch: 'x',
          text: 'MARCA PRIVADA',
          expiresAt: later,
          state: 'pending',
        },
      ],
      bell: { url: 'https://grok.com/r/abc', key: bellSealer.seal(secret) },
      ...extra,
    })
    const [main, off, revoked, disabled] = ids as [string, string, string, string]
    const get = async (id: string) => (await bridgeLinks().findOne({ _id: id }))!
    const sweep = () => ringDueBells(['d'.repeat(24)])
    const due = (id: string) =>
      bridgeLinks().updateOne({ _id: id }, { $set: { 'bell.dueAt': new Date(0) } })

    try {
      await bridgeLinks().insertMany([
        link(main),
        link(off, {
          bell: { url: 'https://grok.com/r/off', key: bellSealer.seal(secret), off: true },
        }),
        link(revoked, { revoked: true }),
        link(disabled, { teamId: 'd'.repeat(24) }),
      ])
      for (const id of ids) await ringFor(id)
      await Promise.all(ids.map(due))
      const original = (await get(main)).turns[0]!
      const newer = { ...original, id: randomUUID(), request: randomUUID() }
      const paused = { ...newer, id: randomUUID(), channel: randomUUID(), epoch: 'paused' }

      await bridgeLinks().updateOne(
        { _id: main },
        {
          $push: {
            grants: { channel: paused.channel, epoch: paused.epoch, kind: 'room', paused: true },
            turns: paused,
          },
        },
      )

      beforeAnswer = () => bridgeLinks().updateOne({ _id: main }, { $push: { turns: newer } })
      await sweep()
      beforeAnswer = undefined
      expect(calls).toHaveLength(1)
      expect(calls[0]!.url).toBe('https://grok.com/r/abc')
      expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${secret}`)
      expect(calls[0]!.body).not.toContain('MARCA')
      expect(JSON.parse(calls[0]!.body)).toEqual({ event: 'mexerica.message_waiting', waiting: 1 })
      let saved = await get(main)

      expect(saved.bell).toMatchObject({ attempts: 1 })
      expect(saved.bell?.notifiedAt).toBeInstanceOf(Date)
      expect(saved.turns[0]?.noticeAcceptedAt).toBeInstanceOf(Date)
      expect(saved.turns[1]?.noticeAcceptedAt).toBeUndefined()
      expect(saved.turns[2]?.noticeAcceptedAt).toBeUndefined()
      expect(saved.turns[0]?.fetchedAt).toBeUndefined()

      const accepted = saved.turns[0]?.noticeAcceptedAt

      expect(saved.bell?.dueAt!.getTime()).toBeGreaterThan(Date.now() + 2 * 60_000)
      expect(saved.bell?.claim).toBeUndefined()

      // A second message while a ring is on its way does not ring again.
      await ringFor(main)
      await sweep()
      expect(calls).toHaveLength(1)

      // Grok never comes: one ring per check, then "did not come".
      for (let n = 1; n < RING_CHECKS.length; n++) {
        await bridgeLinks().updateOne({ _id: main }, { $set: { seenAt: new Date() } })
        await due(main)
        await sweep()
      }
      expect(calls).toHaveLength(RING_CHECKS.length)
      await due(main)
      await sweep()
      saved = await get(main)
      expect(calls).toHaveLength(RING_CHECKS.length)
      expect(saved.bell?.missedAt).toBeInstanceOf(Date)
      expect(saved.bell?.dueAt).toBeUndefined()
      expect(saved.turns[0]?.noticeAcceptedAt).toEqual(accepted)
      expect(saved.turns[1]?.noticeAcceptedAt).toBeUndefined()
      expect(saved.turns[2]?.noticeAcceptedAt).toBeInstanceOf(Date)

      // A new message rings again, and a refused ring is recorded without its answer.
      status = 401
      await ringFor(main)
      await due(main)
      await sweep()
      saved = await get(main)
      expect(calls).toHaveLength(RING_CHECKS.length + 1)
      expect(saved.bell).toMatchObject({ failed: 'rejected', attempts: 1 })
      expect(saved.bell?.missedAt).toBeUndefined()
      expect(saved.turns[0]?.noticeAcceptedAt).toEqual(accepted)

      // A network failure marks no request accepted; a later successful retry can mark it.
      const unnotified = { ...newer, id: randomUUID(), request: randomUUID() }

      await bridgeLinks().updateOne({ _id: main }, { $set: { turns: [unnotified] } })
      offline = true
      await due(main)
      await sweep()
      saved = await get(main)
      expect(saved.bell).toMatchObject({ failed: 'unreachable', attempts: 1 })
      expect(saved.turns[0]?.noticeAcceptedAt).toBeUndefined()
      offline = false
      status = 200
      await due(main)
      await sweep()
      saved = await get(main)
      expect(saved.bell?.failed).toBeUndefined()
      expect(saved.turns[0]?.noticeAcceptedAt).toBeInstanceOf(Date)

      // Nothing waits any more: the bell goes quiet without ringing.
      await bridgeLinks().updateOne({ _id: main }, { $set: { turns: [] } })
      await due(main)
      await sweep()
      saved = await get(main)
      expect(calls).toHaveLength(RING_CHECKS.length + 3)
      expect(saved.bell?.dueAt).toBeUndefined()
      expect(fetch).toHaveBeenCalledTimes(RING_CHECKS.length + 3)

      // With an unanswered checkout, wait for its lease instead of going quiet.
      const claimUntil = new Date(Date.now() + 600_000)
      const leased = { ...newer, state: 'claimed' as const, claimUntil }

      await bridgeLinks().updateOne({ _id: main }, { $set: { turns: [leased] } })
      await due(main)
      await sweep()
      expect((await get(main)).bell?.dueAt).toEqual(claimUntil)
      expect(calls).toHaveLength(RING_CHECKS.length + 3)
      await bridgeLinks().updateOne({ _id: main }, { $set: { 'turns.0.claimUntil': new Date(0) } })
      await due(main)
      await sweep()
      expect(calls).toHaveLength(RING_CHECKS.length + 4)
      expect(JSON.parse(calls.at(-1)!.body)).toEqual({
        event: 'mexerica.message_waiting',
        waiting: 1,
      })
      // A final checkout and an answered turn cannot trigger further notices.
      await bridgeLinks().updateOne(
        { _id: main },
        {
          $set: {
            turns: [
              { ...newer, state: 'claimed' },
              { ...original, state: 'answered', claimUntil: new Date(0) },
            ],
          },
        },
      )
      await due(main)
      await sweep()
      expect((await get(main)).bell?.dueAt).toBeUndefined()
      expect(calls).toHaveLength(RING_CHECKS.length + 4)
    } finally {
      fetch.mockRestore()
      await bridgeLinks().deleteMany({ _id: { $in: ids } })
      await closeDb()
    }
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a message that arrives as the sweep ends the previous notice still rings',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
    const fetch = spyOn(outbound, 'pinnedFetch').mockImplementation(
      async () => new Response(null, { status: 200 }),
    )
    const claim = sweeper.claimBell
    let arrive: (() => Promise<unknown>) | undefined
    const claimed = spyOn(sweeper, 'claimBell').mockImplementation(async (...args) => {
      const link = await claim(...args)
      const next = arrive

      arrive = undefined
      if (link) await next?.()

      return link
    })
    const channel = randomUUID()
    const later = new Date(Date.now() + 86_400_000)
    const turn = (state: Turn['state']): Turn => ({
      id: randomUUID(),
      request: randomUUID(),
      channel,
      epoch: 'x',
      text: 'MARCA PRIVADA',
      expiresAt: later,
      state,
    })
    const settled = turn('answered')
    const unheard = turn('pending')
    const cases: [string, Turn, Partial<NonNullable<Link['bell']>>][] = [
      [randomUUID(), settled, { attempts: 1, lastAttemptIds: [settled.id] }],
      [randomUUID(), unheard, { attempts: RING_CHECKS.length, lastAttemptIds: [unheard.id] }],
    ]

    try {
      for (const [id, previous, state] of cases) {
        const added = turn('pending')

        await bridgeLinks().insertOne({
          _id: id,
          teamId: 'f'.repeat(24),
          userId: 'e'.repeat(24),
          name: 'Grok',
          account: 'Grok',
          bearer: randomUUID(),
          expiresAt: later,
          grants: [{ channel, epoch: 'x', kind: 'direct' }],
          turns: [previous],
          bell: {
            url: 'https://grok.com/r/abc',
            key: bellSealer.seal('gk_' + 'Z9y8'.repeat(8)),
            dueAt: new Date(0),
            ...state,
          },
        })
        arrive = async () => {
          await bridgeLinks().updateOne({ _id: id }, { $push: { turns: added } })
          await ringFor(id)
        }
        await ringDueBells(['d'.repeat(24)])
        const saved = (await bridgeLinks().findOne({ _id: id }))!

        expect(saved.turns[1]?.noticeAcceptedAt).toBeInstanceOf(Date)
        expect(saved.bell?.dueAt).toBeInstanceOf(Date)
        expect(saved.bell?.missedAt).toBeUndefined()
        expect(saved.bell?.claim).toBeUndefined()
      }
      expect(fetch).toHaveBeenCalledTimes(cases.length)
    } finally {
      claimed.mockRestore()
      fetch.mockRestore()
      await bridgeLinks().deleteMany({ _id: { $in: cases.map(([id]) => id) } })
      await closeDb()
    }
  },
)
