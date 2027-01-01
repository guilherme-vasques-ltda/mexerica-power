// Slack counts its limits by workspace, not by account: what is read back, and what is called
// read, when it does.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { acknowledgeGap, setFollow } from '../follow'
import { setMark } from '../marks'

import { recoveryTick } from './recovery'
import { ana, slackSuite, who } from './slack-suite.fixture'
import { slackThreads } from './store'

import type { InboxFetch } from '../types'

const suite = slackSuite(process.env)
const { connect, deliver, envelope, say, inbox, items, nextTs, deps } = suite
const owner = who(ana)
const MINUTE = 60_000

const lost = (text: string, channel = 'C1') => {
  const row = { ts: nextTs(), user: 'UOTHER', text }

  suite.slack.history.set(channel, [...(suite.slack.history.get(channel) ?? []), row])

  return row
}

async function run(minutes: number) {
  for (let n = 0; n < minutes * 4; n++) {
    suite.clock += 15_000
    await recoveryTick(deps())
  }
}
async function thread() {
  const accountId = await connect(owner, 'T1:UANA:w')
  const sent = await say('<@UANA> can you look?')

  suite.slack.threads.set(`C1:${sent.ts}`, [{ ts: sent.ts, user: 'UOTHER', text: 'can you look?' }])

  return { accountId, ts: sent.ts, key: (await items(owner))[0]!.key }
}
/** Slack's documented rule: one count per method, workspace and app, whatever the token. */
function perWorkspace(limited: string[]) {
  const last = new Map<string, number>()
  const refused = { count: 0 }
  const fetch: InboxFetch = async (url, init) => {
    const method = url.split('/').at(-1)!
    const token = (init.headers as Record<string, string>).authorization?.slice(7) ?? ''
    const key = `${method}:${suite.slack.tokens.get(token)?.team}`
    const since = suite.clock - (last.get(key) ?? 0)

    if (limited.includes(method)) {
      if (since < MINUTE) {
        refused.count++

        return new Response('{}', {
          status: 429,
          headers: { 'retry-after': String(Math.ceil((MINUTE - since) / 1000)) },
        })
      }
      last.set(key, suite.clock)
    }

    return suite.slack.fetch(url, init)
  }

  return { now: () => suite.clock, fetch, refused }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'personal Inbox: Slack rows that lose a message',
  () => {
    beforeAll(() => suite.open())
    afterAll(() => suite.close())
    beforeEach(() => suite.reset())

    test('unfollowing while a message is set aside leaves no row without a reason', async () => {
      const accountId = await connect(owner, 'T2:UANA')

      suite.slack.channels.set('C1', { name: 'entregas', sharedTeamIds: ['T1', 'T2'] })
      const first = await say('<@UANA> hi', {}, { is_ext_shared_channel: true })
      const key = `${accountId}:C1:${first.ts}`

      await setFollow(owner, { accountId, key, following: true }, deps())
      await slackThreads().updateOne({ accountId }, { $set: { mentioned: false, messages: [] } })
      suite.clock += 3 * MINUTE
      suite.slack.failing.set('conversations.info', 'network')
      await say('news', { thread_ts: first.ts }, { is_ext_shared_channel: true })
      suite.slack.failing.clear()
      await setFollow(owner, { accountId, key, following: false }, deps())
      expect((await items(owner)).filter((item) => item.reasons.length === 0)).toEqual([])
    })

    test('a busy followed thread keeps its mention when some message is deleted', async () => {
      const { accountId, key, ts } = await thread()

      await setFollow(owner, { accountId, key, following: true }, deps())
      let last = ''

      for (let n = 0; n < 21; n++) last = (await say(`reply ${n}`, { thread_ts: ts })).ts
      expect((await items(owner))[0]!.reasons).toContain('mention')
      await deliver(
        envelope({
          type: 'message',
          subtype: 'message_deleted',
          channel_type: 'channel',
          channel: 'C1',
          deleted_ts: last,
          ts: nextTs(),
        }),
      )
      expect((await items(owner))[0]!.reasons).toContain('mention')
    })
  },
)

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'personal Inbox: Slack limits counted by workspace',
  () => {
    beforeAll(() => suite.open())
    afterAll(() => suite.close())
    beforeEach(() => suite.reset())

    for (const accounts of [1, 20, 130])
      test(`${accounts} accounts of one workspace, limit counted by workspace: all read back in two hours`, async () => {
        for (let n = 0; n < 3; n++) suite.slack.channels.set(`C${n}`, { name: `c${n}` })
        const ids: string[] = []

        for (let n = 0; n < accounts; n++) ids.push(await connect(owner, `T1:U${n}`))
        await recoveryTick(deps())
        const everyone = ids.map((_, n) => `<@U${n}>`).join(' ')

        for (let n = 0; n < 3; n++) await say(everyone, { channel: `C${n}` })
        suite.clock += 10 * MINUTE
        const missed = [0, 1, 2].map((n) => lost(everyone, `C${n}`).ts)
        const limited = perWorkspace(['conversations.history', 'conversations.replies'])

        for (let n = 0; n < 480; n++) {
          suite.clock += 15_000
          await recoveryTick(limited)
        }
        const found = await slackThreads().countDocuments({ lastTs: { $in: missed } })

        expect(found).toBe(accounts * 3)
      }, 300_000)

    test('what Slack drops later in the minute it announced is read back too', async () => {
      await connect(owner, 'T1:UANA')
      await say('<@UANA> known')
      await recoveryTick(deps())
      suite.clock = Math.ceil(suite.clock / MINUTE) * MINUTE + 2000
      await deliver({
        type: 'app_rate_limited',
        team_id: 'T1',
        minute_rate_limited: Math.floor(suite.clock / MINUTE) * 60,
        api_app_id: 'A1',
      })
      suite.clock += 10_000
      await recoveryTick(deps())
      suite.clock += 25_000
      const dropped = lost('<@UANA> dropped at second 37')

      await run(10)
      const account = (await inbox(owner)).accounts[0]! as { gap?: { recovering: boolean } }

      expect(account.gap?.recovering).toBe(false)
      expect(await slackThreads().countDocuments({ lastTs: dropped.ts })).toBe(1)
    })

    test('a token that ended is noticed when every row was dismissed', async () => {
      const accountId = await connect(owner, 'T1:UANA')

      await recoveryTick(deps())
      await say('<@UANA> done already')
      const [row] = await items(owner)

      await setMark(owner, {
        accountId,
        key: row!.key,
        version: row!.version,
        action: 'dismiss',
      })
      suite.slack.tokens.clear()
      await run(130)
      expect((await inbox(owner)).accounts[0]!.coverage).not.toBe('complete')
    }, 60_000)

    test('what passed between a silent end of the token and its discovery is not called read', async () => {
      const accountId = await connect(owner, 'T1:UANA')

      await say('<@UANA> known')
      await items(owner)
      await run(1)
      suite.slack.tokens.clear()
      const missed = lost('<@UANA> nobody delivered this')

      await run(30)
      expect((await inbox(owner)).accounts[0]!.status).toBe('reconnect')
      await run(1)
      await connect(owner, 'T1:UANA')
      await run(5)
      const seen = (await inbox(owner)).accounts[0]! as { gap?: { to: string } }

      if (seen.gap) await acknowledgeGap(owner, accountId, seen.gap.to)
      const read = await inbox(owner)

      expect({
        found: await slackThreads().countDocuments({ lastTs: missed.ts }),
        coverage: read.accounts[0]!.coverage,
      }).not.toEqual({ found: 0, coverage: 'complete' })
    }, 60_000)
  },
)
