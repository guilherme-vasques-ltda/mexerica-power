// Faults while the workspace's queue is read and given out: nobody loses a message without being
// told, nobody else gets it, and the sweep is never left without a turn.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { db } from '@/lib/db'

import { PERSONAL_INBOX_TEAM_DATA } from '../../team-data/personal-inbox-data'
import { disconnect } from '../accounts'
import { removePersonalInboxOnDeparture } from '../departures'
import { acknowledgeGap, setFollow } from '../follow'
import { contextOf } from '../list'

import { forgetContexts } from './context'
import { claimTurn, personReads, slackAskedToWait, slackPace } from './pace'
import { recoveryTick } from './recovery'
import { addGap, slackRecovery } from './recovery-store'
import { ana, bia, slackSuite, teamA, teamB, who } from './slack-suite.fixture'
import { slackThreads } from './store'
import { slackSweeps } from './sweep-store'

import type { Owner } from '../store'
import type { InboxFetch } from '../types'

const suite = slackSuite(process.env)
const { connect, say, inbox, items, nextTs, deps } = suite
const A = who(ana)
const B = who(bia)
const MINUTE = 60_000

const lost = (text: string, channel = 'C1') => {
  const row = { ts: nextTs(), user: 'UOTHER', text }

  suite.slack.history.set(channel, [...(suite.slack.history.get(channel) ?? []), row])

  return row
}

async function run(minutes: number, over: object = {}) {
  for (let n = 0; n < minutes * 4; n++) {
    suite.clock += 15_000
    await recoveryTick({ ...deps(), ...over })
  }
}
const userOf = (init: RequestInit) =>
  suite.slack.tokens.get((init.headers as Record<string, string>).authorization?.slice(7) ?? '')
    ?.user
/** Runs work once, before the first matching call of a user. */
const hooked = (
  method: string,
  user: string,
  work: () => unknown,
  after = false,
): { fetch: InboxFetch } => {
  let done = false

  return {
    fetch: async (url, init) => {
      const hit = !done && url.endsWith(method) && userOf(init) === user

      if (hit) done = true
      if (hit && !after) await work()
      const response = await suite.slack.fetch(url, init)

      if (hit && after) await work()

      return response
    },
  }
}

type Account = {
  status: string
  coverage: string
  gap?: { to: string; recovering: boolean; truncated: boolean }
}
const accountOf = async (owner: Owner) =>
  (await inbox(owner)).accounts[0]! as unknown as Account & { id: string }
const has = (accountId: string, ts: string) =>
  slackThreads().countDocuments({ accountId, 'messages.ts': ts })

/** What the person ends up with once the notice is put away. */
async function afterNotice(owner: Owner, accountId: string, ts: string) {
  const seen = await accountOf(owner)

  if (seen.gap && !seen.gap.recovering) await acknowledgeGap(owner, accountId, seen.gap.to)
  const { coverage } = await accountOf(owner)

  return { found: await has(accountId, ts), truncated: seen.gap?.truncated === true, coverage }
}
const SILENT_LOSS = { found: 0, truncated: false, coverage: 'complete' }

async function two() {
  const a = await connect(A, 'T1:UANA')
  const b = await connect(B, 'T1:UBIA')

  await recoveryTick(deps())
  const first = await say('<@UANA> <@UBIA> known')

  await run(1)

  return { a, b, first }
}

beforeAll(() => suite.open())
afterAll(() => suite.close())
beforeEach(() => suite.reset())

describe('personal Inbox: Slack recovery faults', () => {
  test('one account whose write fails while a page is given out still gets it, or is told', async () => {
    const { a, b } = await two()

    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> later')
    const refuse = (validator: object) =>
      db().command({ collMod: 'mexerica_inbox_slack_threads', validator })

    await refuse({ accountId: { $ne: b } })
    try {
      await run(1)
    } finally {
      await refuse({})
    }
    await run(10)
    expect(await has(a, missed.ts)).toBe(1)
    expect(await afterNotice(B, b, missed.ts)).not.toEqual(SILENT_LOSS)
  })

  test('an account signed in again while a page is given out reads its message again', async () => {
    const { a, b } = await two()

    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> later')
    let again = false

    await run(
      1,
      hooked(
        'conversations.info',
        'UBIA',
        async () => {
          again = true
          await connect(B, 'T1:UBIA')
        },
        true,
      ),
    )
    expect(again).toBe(true)
    await run(10)
    expect(await has(a, missed.ts)).toBe(1)
    expect(await afterNotice(B, b, missed.ts)).not.toEqual(SILENT_LOSS)
  })

  test('people opening threads do not keep followed threads from ever being read back', async () => {
    const { a, first } = await two()
    const key = `${a}:C1:${first.ts}`

    suite.slack.threads.set(`C1:${first.ts}`, [{ ts: first.ts, user: 'UOTHER', text: 'known' }])
    await setFollow(A, { accountId: a, key, following: true }, deps())
    suite.clock += 10 * MINUTE
    const missed = { ts: nextTs(), thread_ts: first.ts, user: 'UOTHER', text: 'a reply' }

    suite.slack.threads.get(`C1:${first.ts}`)!.push(missed)
    const sweeping = { count: 0 }
    let person = false
    const counting = {
      fetch: (async (url, init) => {
        if (url.endsWith('conversations.replies') && !person) sweeping.count++

        return suite.slack.fetch(url, init)
      }) as InboxFetch,
    }

    // Twenty-three hours in which someone of the workspace opens another thread every 50 seconds.
    const { id } = await accountOf(B)
    const opened = (await items(B))[0]!.key

    for (let n = 0; n < (23 * 3600) / 50 && sweeping.count === 0; n++) {
      person = true
      forgetContexts(id)
      await contextOf(B, id, opened, { ...deps(), ...counting })
      person = false
      for (const step of [15_000, 15_000, 15_000, 5000]) {
        suite.clock += step
        if (step === 15_000) await recoveryTick({ ...deps(), ...counting })
      }
    }
    expect(sweeping.count).toBeGreaterThan(0)
  }, 300_000)

  test('signing in again right after the end of the token was found out still leaves an interval', async () => {
    const accountId = await connect(A, 'T1:UANA')

    await say('<@UANA> known')
    await items(A)
    await run(1)
    suite.slack.tokens.clear()
    const missed = lost('<@UANA> nobody delivered this')

    await run(
      3,
      hooked('auth.test', 'none', () => {}),
    )
    suite.clock += 5000
    expect((await accountOf(A)).status).toBe('reconnect')
    // Ten seconds later, before the next sign of life.
    suite.clock += 8000
    await connect(A, 'T1:UANA')
    await run(5)
    expect(await afterNotice(A, accountId, missed.ts)).not.toEqual(SILENT_LOSS)
  })

  test('a guest who does not see the channel gets nothing of the page another token read', async () => {
    const { a, b } = await two()

    suite.slack.channels.set('C1', { name: 'entregas', only: ['UANA'] })
    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> only for some')

    await run(5)
    expect(await has(a, missed.ts)).toBe(1)
    expect(
      await slackThreads().countDocuments({
        accountId: b,
        $or: [{ 'messages.ts': missed.ts }, { 'unconfirmed.ts': missed.ts }],
      }),
    ).toBe(0)
  })

  test('the reader is the guest: another account reads, and nobody waits forever', async () => {
    const { a, b } = await two()

    suite.slack.channels.set('C1', { name: 'entregas', only: ['UBIA'] })
    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> x')

    await run(5)
    expect([await has(a, missed.ts), await has(b, missed.ts)]).toEqual([0, 1])
    expect(await slackSweeps().countDocuments()).toBe(0)
  })

  test('the channel turns private between the read and the handing over', async () => {
    const { b } = await two()

    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> x')

    await run(
      5,
      hooked(
        'conversations.history',
        'UANA',
        () => {
          suite.slack.channels.set('C1', { name: 'entregas', private: true })
        },
        true,
      ),
    )
    expect(await has(b, missed.ts)).toBe(0)
    suite.clock += 3 * MINUTE
    expect([await items(A), await items(B)]).toEqual([[], []])
  })

  test('Slack Connect: each workspace reads for its own, and a workspace outside gets nothing', async () => {
    suite.slack.channels.set('C1', { name: 'entregas', sharedTeamIds: ['T1', 'T2'] })
    const a = await connect(A, 'T1:UANA')
    const b = await connect(B, 'T2:UBIA')

    await recoveryTick(deps())
    await say('<@UANA> <@UBIA> known', {}, { is_ext_shared_channel: true })
    await run(1)
    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> x')

    suite.slack.channels.set('C1', { name: 'entregas', sharedTeamIds: ['T1'], only: ['UANA'] })
    await run(5)
    expect([await has(a, missed.ts), await has(b, missed.ts)]).toEqual([1, 0])
  })

  for (const how of ['disconnects', 'leaves the team', 'is revoked'] as const)
    test(`the owner of the token ${how} mid-read: the others still get it`, async () => {
      const { a, b } = await two()

      suite.clock += 10 * MINUTE
      const missed = lost('<@UANA> <@UBIA> x')
      let done = 0

      await run(
        6,
        hooked('conversations.history', 'UANA', async () => {
          done++
          if (how === 'disconnects') await disconnect(A, a, deps())
          if (how === 'leaves the team') await removePersonalInboxOnDeparture(teamA, ana)
          if (how === 'is revoked')
            for (const [token, { user }] of suite.slack.tokens)
              if (user === 'UANA') suite.slack.tokens.delete(token)
        }),
      )
      expect(done).toBe(1)
      expect(await has(b, missed.ts)).toBe(1)
      expect(await slackSweeps().countDocuments({ need: a })).toBe(0)
      if (how !== 'is revoked')
        expect(await slackThreads().countDocuments({ accountId: a })).toBe(0)
    })

  test('two processes: one request a minute, all delivered, nothing finished while waited for', async () => {
    const { a, b } = await two()

    for (let round = 0; round < 25; round++) {
      suite.clock += 5 * MINUTE
      const missed = lost(`<@UANA> <@UBIA> ${String(round)}`)
      const before = suite.slack.count('conversations.history')

      for (let n = 0; n < 12; n++) {
        suite.clock += 15_000
        const minute = suite.slack.count('conversations.history')

        await Promise.all([recoveryTick(deps()), recoveryTick(deps()), recoveryTick(deps())])
        expect(suite.slack.count('conversations.history') - minute).toBeLessThanOrEqual(1)
        const need = await slackSweeps().distinct('need')

        expect(
          await slackRecovery().countDocuments({
            accountId: { $in: need },
            'plan.finishedAt': { $exists: true },
          }),
        ).toBe(0)
      }
      expect(suite.slack.count('conversations.history') - before).toBeLessThanOrEqual(3)
      expect([await has(a, missed.ts), await has(b, missed.ts)]).toEqual([1, 1])
    }
  }, 120_000)

  test('conversations.info limited: the mention waits, the account says so, then it shows', async () => {
    const { b } = await two()

    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> x')
    const limited: { fetch: InboxFetch } = {
      fetch: async (url, init) =>
        url.endsWith('conversations.info') && userOf(init) === 'UBIA'
          ? new Response('{}', { status: 429, headers: { 'retry-after': '30' } })
          : suite.slack.fetch(url, init),
    }

    await run(2, limited)
    expect(await slackThreads().countDocuments({ accountId: b, 'unconfirmed.ts': missed.ts })).toBe(
      1,
    )
    expect((await accountOf(B)).coverage).not.toBe('complete')
    suite.clock += 2 * MINUTE
    await items(B)
    expect(await has(b, missed.ts)).toBe(1)
  })

  test('erasing a team, an account and a departure leave no trace of the account in the queue', async () => {
    const sweeps = PERSONAL_INBOX_TEAM_DATA.find(
      (each) => each.collection === 'mexerica_inbox_slack_sweeps',
    )!
    const erasures = [
      () => sweeps.eraseTeam!(teamA),
      () => sweeps.eraseAccount!(ana),
      () => removePersonalInboxOnDeparture(teamA, ana),
    ]

    for (const erase of erasures) {
      await suite.reset()
      const a = await connect(A, 'T1:UANA')
      const other = await connect(who(ana, teamB), 'T1:UOUT')

      await say('<@UANA> <@UOUT> known')
      suite.slack.failing.set('conversations.history', 'internal_error')
      await recoveryTick(deps())
      await addGap([a, other], { from: new Date(suite.clock - MINUTE), to: new Date(suite.clock) })
      suite.clock += 15_000
      await recoveryTick(deps())
      expect(await slackSweeps().countDocuments({ need: a })).toBe(1)
      await erase()
      expect(await slackSweeps().countDocuments({ need: a })).toBe(0)
      const pace = await slackPace().find().toArray()

      expect(JSON.stringify(pace)).not.toContain(a)
      expect(pace.every((row) => row.expiresAt.getTime() <= suite.clock + 24 * 60 * MINUTE)).toBe(
        true,
      )
      suite.slack.failing.clear()
    }
  })

  test('more threads waiting for their channel than one listing asks about leave the account partial', async () => {
    const accountId = await connect(A, 'T1:UANA')

    await say('<@UANA> known')
    await items(A)
    const [known] = await slackThreads().find({ accountId }).toArray()
    const held = Array.from({ length: 60 }, (_, n) => {
      const { _id, ...row } = known!

      return {
        ...row,
        threadTs: `${String(n)}.000000`,
        messages: [],
        lastTs: '',
        version: 0,
        mentioned: false,
        unconfirmed: [{ ts: `${String(n)}.000000`, version: n + 1, mention: true, from: 'T1' }],
      }
    })

    await slackThreads().insertMany(held)
    expect((await accountOf(A)).coverage).toBe('partial')
    await items(A)
    expect((await accountOf(A)).coverage).not.toBe('unavailable')
    expect(
      await slackThreads().countDocuments({ accountId, 'unconfirmed.0': { $exists: true } }),
    ).toBe(0)
  })

  const starving = async (every: number, tick: number, limited: boolean, hours = 6) => {
    const { a, first } = await two()
    const key = `${a}:C1:${first.ts}`

    suite.slack.threads.set(`C1:${first.ts}`, [{ ts: first.ts, user: 'UOTHER', text: 'known' }])
    await setFollow(A, { accountId: a, key, following: true }, deps())
    suite.clock += 10 * MINUTE
    const missed = { ts: nextTs(), thread_ts: first.ts, user: 'UOTHER', text: 'a reply' }

    suite.slack.threads.get(`C1:${first.ts}`)!.push(missed)
    let last = 0
    const over = {
      fetch: (async (url, init) => {
        if (url.endsWith('conversations.replies')) {
          const left = last + MINUTE - suite.clock

          if (limited && left > 0) {
            return new Response('{"ok":false,"error":"ratelimited"}', {
              status: 429,
              headers: { 'retry-after': String(Math.ceil(left / 1000)) },
            })
          }
          last = suite.clock
        }

        return suite.slack.fetch(url, init)
      }) as InboxFetch,
    }
    const { id } = await accountOf(B)
    const opened = (await items(B))[0]!.key
    const start = suite.clock
    let nextPerson = start
    let nextTick = start + 7000

    while (suite.clock - start < hours * 60 * MINUTE && !(await has(a, missed.ts))) {
      suite.clock = Math.max(suite.clock, Math.min(nextPerson, nextTick))
      if (nextPerson <= nextTick) {
        forgetContexts(id)
        await contextOf(B, id, opened, { ...deps(), ...over }).catch(() => {})
        nextPerson += every
      } else {
        await recoveryTick({ ...deps(), ...over })
        nextTick += tick
      }
    }

    return has(a, missed.ts)
  }

  for (const limited of [false, true])
    for (const [every, tick] of [
      [10, 15],
      [20, 15],
      [31, 15],
      [50, 15],
      [59, 15],
      [50, 45],
      [50, 70],
    ] as const)
      test(`followed threads are read back with people every ${String(every)}s, a pass every ${String(tick)}s, limited ${String(limited)}`, async () => {
        expect(await starving(every * 1000, tick * 1000, limited)).toBe(1)
      }, 300_000)

  test('a write that keeps failing ends told, and does not hold the others', async () => {
    const { a, b } = await two()

    suite.clock += 10 * MINUTE
    const missed = lost('<@UANA> <@UBIA> later')
    const refuse = (validator: object) =>
      db().command({ collMod: 'mexerica_inbox_slack_threads', validator })

    await refuse({ accountId: { $ne: b } })
    try {
      await run(5)
      expect(await has(a, missed.ts)).toBe(1)
      expect((await accountOf(A)).gap?.recovering).toBe(false)
      expect((await accountOf(B)).gap?.recovering).toBe(true)
      await run(60)
    } finally {
      await refuse({})
    }
    expect((await accountOf(B)).gap).toMatchObject({ recovering: false, truncated: true })
    expect(await slackSweeps().countDocuments()).toBe(0)
  }, 300_000)

  test('a failure on the first of several pages loses none, for either account', async () => {
    const { a, b } = await two()

    suite.clock += 10 * MINUTE
    const all = Array.from({ length: 40 }, (_, n) => lost(`<@UANA> <@UBIA> n${String(n)}`))
    const refuse = (validator: object) =>
      db().command({ collMod: 'mexerica_inbox_slack_threads', validator })

    await refuse({ accountId: { $ne: b } })
    try {
      await run(1)
    } finally {
      await refuse({})
    }
    await run(30)
    for (const id of [a, b]) {
      const gone = []

      for (const each of all) if (!(await has(id, each.ts))) gone.push(each.ts)
      expect(gone).toEqual([])
    }
    expect((await accountOf(B)).gap).toMatchObject({ recovering: false, truncated: false })
  }, 300_000)

  test('signing in again before the end of the token was found out leaves an interval', async () => {
    const accountId = await connect(A, 'T1:UANA')

    await say('<@UANA> known')
    await items(A)
    await run(1)
    suite.slack.tokens.clear()
    suite.clock += 5000
    const missed = lost('<@UANA> nobody delivered this')

    await run(3)
    await connect(A, 'T1:UANA')
    await run(5)
    expect(await afterNotice(A, accountId, missed.ts)).not.toEqual(SILENT_LOSS)
  })

  for (const minutes of [0, 3, 6, 20])
    test(`signing in again with the Inbox opened first, ${String(minutes)} min after the end`, async () => {
      const accountId = await connect(A, 'T1:UANA')

      await say('<@UANA> known')
      await items(A)
      await run(1)
      suite.slack.tokens.clear()
      suite.clock += 5000
      const missed = lost('<@UANA> nobody delivered this')

      await run(minutes)
      await accountOf(A)

      suite.clock += 3000
      await connect(A, 'T1:UANA')
      await run(5)
      const end = await afterNotice(A, accountId, missed.ts)

      expect(end).not.toEqual(SILENT_LOSS)
    })

  test('the end arrives by event and the person signs in at once', async () => {
    const accountId = await connect(A, 'T1:UANA')

    await say('<@UANA> known')
    await items(A)
    await run(1)
    suite.clock += 5000
    await suite.deliver(suite.envelope({ type: 'tokens_revoked', tokens: { oauth: ['UANA'] } }))
    const missed = lost('<@UANA> nobody delivered this')

    suite.clock += 3000
    await connect(A, 'T1:UANA')
    await run(5)
    expect(await has(accountId, missed.ts)).toBe(1)
  })

  const replies = 'conversations.replies'

  test('a wait left over from a sweep that stopped asking does not jump the queue', async () => {
    const now = Date.now()

    expect(await claimTurn('T1', replies, now)).toBe(true)
    expect(await claimTurn('T1', replies, now + 5000)).toBe(false)
    const later = now + 31 * MINUTE

    await personReads('T1', replies, later)
    await slackAskedToWait('T1', replies, later + 1000, true, later)
    expect(await claimTurn('T1', replies, later + 2000)).toBe(false)
    // Refused again: the wait starts over from there.
    expect((await slackPace().findOne({ _id: 'T1:' + replies }))?.waitingSince?.getTime()).toBe(
      later + 2000,
    )
  })

  test('passes a few minutes apart are one wait, and it ends in a turn', async () => {
    const now = Date.now()
    const pass = async (at: number) => {
      await personReads('T1', replies, at)

      return claimTurn('T1', replies, at)
    }

    expect(await pass(now)).toBe(false)
    expect(await pass(now + 4 * MINUTE)).toBe(false)
    expect(await pass(now + 8 * MINUTE)).toBe(true)
  })

  test('signing in again asks about the accounts held at the same time', async () => {
    await connect(A, 'T1:UANA')
    await connect(who(ana, teamB), 'T1:UANA')
    let asking = 0
    let most = 0
    const slow: InboxFetch = async (url, init) => {
      if (!url.endsWith('auth.test')) return good(url, init)
      most = Math.max(most, ++asking)
      await Bun.sleep(100)
      asking--

      return good(url, init)
    }
    const good = suite.slack.fetch

    suite.slack.fetch = slow
    try {
      await connect(A, 'T1:UANA')
    } finally {
      suite.slack.fetch = good
    }
    expect(most).toBe(2)
  })
})
