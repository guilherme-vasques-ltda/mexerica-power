// Reading back what did not arrive, with a simulated clock: nothing here waits for real time.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { acknowledgeGap, setFollow } from '../follow'
import { setMark } from '../marks'

import { handleSlackDelivery } from './events'
import { MAX_FAILURES, MAX_PAGES, recoveryTick, sweepAccount } from './recovery'
import { addGap, beat, slackRecovery } from './recovery-store'
import { ana, slackSuite, who } from './slack-suite.fixture'
import { slackThreads } from './store'
import { versionOf } from './text'

import type { InboxFetch, InboxGap } from '../types'

const testUri = process.env.TEST_MONGODB_URI
const suite = slackSuite(process.env)
const { connect, deliver, envelope, message, say, inbox, items, nextTs, deps } = suite
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const owner = who(ana)

const tick = () => recoveryTick(deps())

/** The server runs for this long, one turn every fifteen seconds. */
async function run(minutes: number) {
  for (let n = 0; n < minutes * 4; n++) {
    suite.clock += 15_000
    await tick()
  }
}
/** Nothing is received: the server is down, so no turn runs. */
const silence = (ms: number) => {
  suite.clock += ms
}

/** A message that was posted and never delivered. */
function lost(text: string, over: { channel?: string; thread_ts?: string } = {}) {
  const channel = over.channel ?? 'C1'
  const ts = nextTs()
  const row = { ts, user: 'UOTHER', text, ...(over.thread_ts && { thread_ts: over.thread_ts }) }
  const where = over.thread_ts ? suite.slack.threads : suite.slack.history
  const key = over.thread_ts ? `${channel}:${over.thread_ts}` : channel

  where.set(key, [...(where.get(key) ?? []), row])

  return row
}
/** A day of a server that keeps running, in steps too short to count as silence. */
async function runHours(hours: number) {
  for (let n = 0; n < hours * 20; n++) {
    suite.clock += 3 * MINUTE
    await tick()
  }
}
const account = async () => {
  const [first] = (await inbox(owner)).accounts

  return first as typeof first & { gap?: InboxGap }
}
const calls = (method: string) => suite.slack.count(method)

/** An account that already knows C1 from a mention, with the server running. */
async function known() {
  const accountId = await connect(owner, 'T1:UANA')

  await tick()
  const first = await say('<@UANA> first')

  suite.slack.history.set('C1', [{ ts: first.ts, user: 'UOTHER', text: '<@UANA> first' }])
  await run(1)

  return { accountId, first }
}

describe.skipIf(!testUri)('personal Inbox: Slack recovery', () => {
  beforeAll(() => suite.open())
  afterAll(() => suite.close())
  beforeEach(() => suite.reset())

  test('a new account starts from now and reads nothing of the past', async () => {
    await connect(owner, 'T1:UANA')
    lost('<@UANA> before anything')
    await run(3)
    expect(calls('conversations.history')).toBe(0)
    expect(await items(owner)).toEqual([])
    expect(await account()).toMatchObject({ coverage: 'complete' })
  })

  test('resume and delay: what was missed comes back after a restart, with the interval', async () => {
    await known()
    const before = suite.clock

    silence(10 * MINUTE)
    const missed = lost('<@UANA> while it was down')

    expect((await account()).coverage).toBe('partial')
    await run(1)
    expect((await items(owner))[0]).toMatchObject({ version: versionOf(missed.ts) })
    const listed = await account()

    expect(listed).toMatchObject({
      coverage: 'partial',
      reason: 'gap',
      gap: { recovering: false, truncated: false },
    })
    expect(Date.parse(listed.gap!.from)).toBeLessThanOrEqual(before + 15_000)
    expect(Date.parse(listed.gap!.to)).toBeGreaterThanOrEqual(before + 10 * MINUTE)
    await run(5)
    expect(calls('conversations.history')).toBe(1)
    // Still partial until the person has seen it.
    expect((await account()).coverage).toBe('partial')
    await acknowledgeGap(owner, listed.id, listed.gap!.to)
    expect(await account()).toMatchObject({ coverage: 'complete' })
    expect(await account()).not.toHaveProperty('gap')
  })

  test('the notice of a finished recovery goes away a day later', async () => {
    await known()
    silence(10 * MINUTE)
    await run(2)
    expect((await account()).gap).toMatchObject({ recovering: false })
    await runHours(23)
    expect(await account()).toHaveProperty('gap')
    await runHours(2)
    expect(await account()).toMatchObject({ coverage: 'complete' })
  }, 30_000)

  test('a restart shorter than the last redelivery of Slack raises no notice', async () => {
    await known()
    silence(3 * MINUTE)
    await run(1)
    expect(await account()).not.toHaveProperty('gap')
  })

  test('a mention in a channel never seen stays lost, and coverage does not claim otherwise', async () => {
    await known()
    suite.slack.channels.set('C9', { name: 'novo' })
    silence(10 * MINUTE)
    lost('<@UANA> somewhere new', { channel: 'C9' })
    await run(3)
    expect(await items(owner)).toHaveLength(1)
    expect(await account()).toMatchObject({ coverage: 'partial', reason: 'gap' })
  })

  test('repeated and out of order: nothing goes back, and a dismissed item stays away', async () => {
    const { accountId, first } = await known()
    const older = { ts: nextTs(), user: 'UOTHER', text: '<@UANA> older', thread_ts: first.ts }
    const newer = await say('<@UANA> newer', { thread_ts: first.ts })
    const key = `${accountId}:C1:${first.ts}`

    await setMark(owner, { accountId, key, version: versionOf(newer.ts)!, action: 'dismiss' })
    silence(10 * MINUTE)
    suite.slack.history.get('C1')!.push({ ...older })
    await run(3)
    expect(await items(owner)).toEqual([])
    expect(await slackThreads().findOne({ threadTs: first.ts })).toMatchObject({
      version: versionOf(newer.ts),
    })
    // The same message delivered late after being recovered changes nothing either.
    await deliver(message('<@UANA> older', { ts: older.ts, thread_ts: first.ts }))
    expect(await items(owner)).toEqual([])
    expect(await slackThreads().countDocuments()).toBe(1)
  })

  test('429 by origin: Retry-After is kept in the database and holds only that method', async () => {
    const { accountId, first } = await known()

    await setFollow(owner, { accountId, key: `${accountId}:C1:${first.ts}`, following: true })
    silence(10 * MINUTE)
    lost('<@UANA> later')
    lost('a reply', { thread_ts: first.ts })
    suite.slack.failing.set('conversations.history', '429')
    suite.clock += 15_000
    await tick()
    const row = await slackRecovery().findOne({ accountId })

    expect(row!.nextHistoryAt!.getTime()).toBeGreaterThanOrEqual(suite.clock + MINUTE)
    expect(calls('conversations.replies')).toBe(1)
    suite.slack.failing.clear()
    suite.clock += 30_000
    await tick()
    expect(calls('conversations.history')).toBe(1)
    await run(2)
    expect(calls('conversations.history')).toBe(2)
    expect(await items(owner)).toHaveLength(2)
  })

  test('429 by origin: a long wait in the database outlives a restart', async () => {
    const { accountId } = await known()

    silence(10 * MINUTE)
    lost('<@UANA> later')
    await slackRecovery().updateOne(
      { accountId },
      { $set: { nextHistoryAt: new Date(suite.clock + 10 * MINUTE) } },
    )
    await run(9)
    expect(calls('conversations.history')).toBe(0)
    await run(2)
    expect(calls('conversations.history')).toBe(1)
  })

  test('reconnection: the same account gets back what passed while it was signed out', async () => {
    const { accountId } = await known()

    await deliver(envelope({ type: 'tokens_revoked', tokens: { oauth: ['UANA'] } }))
    await run(1)
    const missed = lost('<@UANA> while signed out')

    expect(await connect(owner, 'T1:UANA')).toBe(accountId)
    await run(2)
    expect((await items(owner))[0]).toMatchObject({ version: versionOf(missed.ts) })
    expect(await account()).toMatchObject({ coverage: 'partial', reason: 'gap' })
  })

  test('one thread with several events: replies are read, and it stays one row', async () => {
    const { accountId, first } = await known()
    const key = `${accountId}:C1:${first.ts}`

    await setFollow(owner, { accountId, key, following: true })
    suite.slack.threads.set(`C1:${first.ts}`, [
      { ts: first.ts, user: 'UOTHER', text: '<@UANA> first' },
    ])
    silence(10 * MINUTE)
    lost('one', { thread_ts: first.ts })
    lost('<@UANA> two', { thread_ts: first.ts })
    const last = lost('three', { thread_ts: first.ts })

    await run(3)
    expect(await items(owner)).toMatchObject([{ key, version: versionOf(last.ts) }])
    expect(calls('conversations.replies')).toBe(1)
  })

  test('installation swapped mid-page: the page is dropped and read again', async () => {
    const { accountId } = await known()

    silence(10 * MINUTE)
    lost('<@UANA> later')
    let swapped = false
    const swapping = {
      now: () => suite.clock,
      fetch: async (url: string, init: RequestInit) => {
        const response = await suite.slack.fetch(url, init)

        if (url.endsWith('conversations.history') && !swapped) {
          swapped = true
          await deliver(envelope({ type: 'app_uninstalled' }))
          await connect(owner, 'T1:UANA')
        }

        return response
      },
    }

    suite.clock += 15_000
    await recoveryTick(swapping)
    expect(swapped).toBe(true)
    expect(await slackThreads().countDocuments()).toBe(1)
    expect((await slackThreads().findOne())!.version).not.toBe(
      versionOf(suite.slack.history.get('C1')!.at(-1)!.ts),
    )
    expect((await slackRecovery().findOne({ accountId }))!.plan!.targets[0]).toMatchObject({
      done: false,
      pages: 0,
    })
    await run(3)
    expect((await items(owner))[0]!.title).toBe('@uana later')
  })

  test('two processes at once: one gap, one sweep, one request', async () => {
    const { accountId } = await known()

    silence(10 * MINUTE)
    lost('<@UANA> later')
    await Promise.all([beat(suite.clock), beat(suite.clock)])
    expect((await slackRecovery().findOne({ accountId }))!.gaps).toHaveLength(1)
    await Promise.all([sweepAccount(accountId, deps()), sweepAccount(accountId, deps())])
    expect(calls('conversations.history')).toBe(1)
    expect((await slackRecovery().findOne({ accountId }))!.lease).toBeUndefined()
  })

  test('window beyond the limit: a day back at most, and the interval says part was not read', async () => {
    await known()
    silence(18 * HOUR)
    lost('<@UANA> thirty hours ago')
    silence(30 * HOUR)
    const recent = lost('<@UANA> just now')

    await run(3)
    expect(await items(owner)).toHaveLength(2)
    expect((await items(owner))[0]).toMatchObject({ version: versionOf(recent.ts) })
    expect((await account()).gap).toMatchObject({ truncated: true, recovering: false })
  })

  test('window beyond the limit: a busy channel stops at the page cap', async () => {
    await known()
    silence(10 * MINUTE)
    for (let n = 0; n < 200; n++) lost(`noise ${n}`)
    await run(MAX_PAGES + 3)
    expect(calls('conversations.history')).toBe(MAX_PAGES)
    expect((await account()).gap).toMatchObject({ truncated: true, recovering: false })
  })

  test('a channel that keeps failing is given up, and the interval says part was not read', async () => {
    await known()
    silence(10 * MINUTE)
    suite.slack.failing.set('conversations.history', 'internal_error')
    await run(MAX_FAILURES + 3)
    expect(calls('conversations.history')).toBe(MAX_FAILURES)
    expect((await account()).gap).toMatchObject({ truncated: true, recovering: false })
  })

  test('a delivery that could not be handled here becomes an interval to read back', async () => {
    const { accountId } = await known()
    let asked = 0
    const failing = {
      now: () => {
        if (++asked === 2) throw new Error('database away')

        return suite.clock
      },
    }

    await expect(handleSlackDelivery(message('<@UANA> broke'), failing)).rejects.toThrow()
    expect((await slackRecovery().findOne({ accountId }))!.gaps).toHaveLength(1)
  })

  for (const channels of [1, 10, 50]) {
    test(`measure: ${channels} channel(s), one missed mention in each`, async () => {
      const accountId = await connect(owner, 'T1:UANA')
      const ids = Array.from({ length: channels }, (_, n) => `C${100 + n}`)

      await tick()
      for (const id of ids) {
        suite.slack.channels.set(id, { name: id.toLowerCase() })
        await say('<@UANA> known', { channel: id })
      }
      await run(1)
      silence(10 * MINUTE)
      const missed = new Map(ids.map((id) => [id, lost('<@UANA> missed', { channel: id })]))
      const start = suite.clock
      const delays: number[] = []
      const before = suite.slack.calls.length

      while (delays.length < channels && suite.clock - start < (channels + 5) * MINUTE) {
        suite.clock += 15_000
        await tick()
        for (const [id, row] of missed) {
          if (!(await slackThreads().findOne({ accountId, threadTs: row.ts }))) continue
          delays.push((suite.clock - start) / MINUTE)
          missed.delete(id)
        }
      }
      const spent = suite.slack.calls.length - before

      console.log(
        `channels=${channels} delayMinutes first=${delays[0]} median=${delays[Math.floor(channels / 2)]} last=${delays.at(-1)} calls=${spent} perItem=${spent / channels}`,
      )
      expect(delays).toHaveLength(channels)
      expect(delays.at(-1)!).toBeLessThanOrEqual(channels)
    }, 60_000)
  }
})

describe.skipIf(!testUri)('personal Inbox: Slack recovery under load and loss', () => {
  beforeAll(() => suite.open())
  afterAll(() => suite.close())
  beforeEach(() => suite.reset())

  for (const [accounts, latency] of [
    [3, 1000],
    [130, 1000],
  ] as const)
    test(`${accounts} accounts, ${latency} ms a call: three channels each are read back`, async () => {
      for (let n = 0; n < 3; n++) suite.slack.channels.set(`C${n}`, { name: `c${n}` })
      const ids: string[] = []

      for (let n = 0; n < accounts; n++) ids.push(await connect(owner, `T1:U${n}`))
      await recoveryTick(deps())
      const everyone = ids.map((_, n) => `<@U${n}>`).join(' ')

      for (let n = 0; n < 3; n++) await say(everyone, { channel: `C${n}` })
      suite.clock += 10 * MINUTE
      const missed = [0, 1, 2].map((n) => lost(everyone, { channel: `C${n}` }).ts)
      const slow = {
        now: () => suite.clock,
        fetch: (async (url, init) => {
          suite.clock += latency

          return suite.slack.fetch(url, init)
        }) as InboxFetch,
      }
      const start = suite.clock

      while (suite.clock - start < 2 * HOUR) {
        suite.clock += 15_000
        await recoveryTick(slow)
      }
      const found = await slackThreads().countDocuments({ lastTs: { $in: missed } })

      expect(found).toBe(accounts * 3)
    }, 180_000)

  test('a gap now and then does not keep the last channels from being read', async () => {
    const accountId = await connect(owner, 'T1:UANA')

    await recoveryTick(deps())
    for (let n = 0; n < 5; n++) {
      suite.slack.channels.set(`C${n}`, { name: `c${n}` })
      await say('<@UANA> known', { channel: `C${n}` })
    }
    suite.clock += 10 * MINUTE
    const last = lost('<@UANA> missed', { channel: 'C4' })

    for (let n = 0; n < 40; n++) {
      await run(3)
      await addGap([accountId], { from: new Date(suite.clock - 1000), to: new Date(suite.clock) })
    }
    expect(await slackThreads().countDocuments({ lastTs: last.ts })).toBe(1)
  }, 60_000)

  test('deliveries Slack dropped by rate are an interval', async () => {
    await connect(owner, 'T1:UANA')
    await recoveryTick(deps())
    await deliver({
      type: 'app_rate_limited',
      team_id: 'T1',
      minute_rate_limited: Math.floor(suite.clock / 1000),
      api_app_id: 'A1',
    })
    await run(1)
    expect((await inbox(owner)).accounts[0]!.coverage).toBe('partial')
  })

  test('an interval read only in part is never called complete before the person saw it', async () => {
    await connect(owner, 'T1:UANA')
    await recoveryTick(deps())
    await say('<@UANA> known')
    suite.clock += 10 * MINUTE
    for (let n = 0; n < 200; n++) lost(n === 0 ? '<@UANA> the one past the cap' : `noise ${n}`)
    await run(MAX_PAGES + 3)
    expect((await inbox(owner)).accounts[0]!).toMatchObject({ gap: { truncated: true } })
    for (let n = 0; n < 25 * 20; n++) {
      suite.clock += 3 * MINUTE
      await recoveryTick(deps())
    }
    const read = await inbox(owner)

    expect(read.items).toHaveLength(1)
    expect(read.accounts[0]!.coverage).toBe('partial')
  }, 60_000)

  test('a delivery that failed here is an interval for the Slack Connect account too', async () => {
    const accountId = await connect(owner, 'T2:UANA')

    suite.slack.channels.set('C1', {
      name: 'entregas',
      sharedTeamIds: ['T1', 'T2'],
    })
    await recoveryTick(deps())
    let asked = 0
    const failing = {
      ...deps(),
      now: () => {
        if (++asked === 2) throw new Error('database away')

        return suite.clock
      },
    }

    await handleSlackDelivery(
      message('<@UANA> x', {}, { is_ext_shared_channel: true }),
      failing,
    ).catch(() => {})
    expect((await slackRecovery().findOne({ accountId }))!.gaps).toHaveLength(1)
  })

  test('an authorization that ended without its event does not read as complete', async () => {
    await connect(owner, 'T1:UANA')
    await recoveryTick(deps())
    suite.slack.tokens.clear()
    await run(60)
    expect((await inbox(owner)).accounts[0]!.coverage).not.toBe('complete')
  })
})
