// Attacks on what a person's Slack account can reach: someone else's ids, made-up destinations,
// text that tries to mention, repeated sends, forged deliveries, and what is left after erasing.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { PERSONAL_INBOX_TEAM_DATA } from '../../team-data/personal-inbox-data'
import { disconnect, eraseWhere } from '../accounts'
import { acknowledgeGap, followLink, setFollow } from '../follow'
import { contextOf } from '../list'
import { checkReply, sendReply } from '../replies'
import { resolveReply } from '../reply-resolve'
import { inboxReplies } from '../reply-store'

import { signed } from './fake-slack.fixture'
import { ana, bia, slackSuite, teamA, teamB, who } from './slack-suite.fixture'

import type { InboxFetch } from '../types'

const suite = slackSuite(process.env)
const { connect, say, items, deps, deliver } = suite
const A = who(ana)
const B = who(bia)

const codeOf = (work: () => Promise<unknown>) =>
  work().then(
    () => 'done',
    (error: { code?: string; kind?: string }) => error.code ?? error.kind ?? 'error',
  )
const operation = () => new ObjectId().toHexString()

async function mention() {
  const { ts } = await say('<@UANA> hello')

  suite.slack.threads.set(`C1:${ts}`, [{ ts, user: 'UOTHER', text: '<@UANA> hello' }])

  return ts
}

async function writer() {
  const accountId = await connect(A, 'T1:UANA:w')
  const ts = await mention()
  const [item] = await items(A)

  return { accountId, ts, key: item!.key }
}

const reply = (accountId: string, key: string, text: string, owner = A) =>
  sendReply(owner, { accountId, operationId: operation(), key, text }, deps())

beforeAll(() => suite.open())
afterAll(() => suite.close())
beforeEach(() => suite.reset())

describe('personal Inbox: Slack reply attacks', () => {
  test('another person, another team and an older membership reach nothing with the ids', async () => {
    const { accountId, ts, key } = await writer()

    await connect(B, 'T1:UBIA:w')
    const link = `https://t1.slack.com/archives/C1/p${ts.replace('.', '')}`

    for (const owner of [B, who(ana, teamB), { ...A, membership: 7 }]) {
      for (const attempt of [
        () => reply(accountId, key, 'x', owner),
        () => contextOf(owner, accountId, key, deps()),
        () => setFollow(owner, { accountId, key, following: true }, deps()),
        () => followLink(owner, { accountId, link }, deps()),
        () => acknowledgeGap(owner, accountId, new Date().toISOString()),
        () => disconnect(owner, accountId, deps()),
      ])
        expect(await codeOf(attempt)).toBe('personal_inbox_not_found')
    }
    expect(suite.slack.posted).toHaveLength(0)
    expect(await items(B)).toHaveLength(0)
  })

  test('another person checking a send by its id learns nothing of it', async () => {
    const { accountId, key } = await writer()
    const operationId = operation()

    await sendReply(A, { accountId, operationId, key, text: 'sent' }, deps())
    await connect(B, 'T1:UBIA:w')
    expect(await checkReply(B, operationId, deps())).toMatchObject({ state: 'unknown' })
  })

  test('a made-up destination is never posted to', async () => {
    const accountId = await connect(A, 'T1:UANA:w')
    const ts = '1700000000.000100'

    suite.slack.channels.set('D1', { name: 'dm', private: true })
    suite.slack.channels.set('G1', { name: 'closed', private: true })
    suite.slack.channels.set('C9', { name: 'theirs', only: ['UBIA'] })
    for (const channel of ['D1', 'G1', 'C9', 'C404', '../auth.revoke']) {
      const key = `${accountId}:${channel}:${ts}`

      suite.slack.threads.set(`${channel}:${ts}`, [{ ts, user: 'UOTHER', text: 'secret' }])
      expect(await reply(accountId, key, 'x')).toMatchObject({ state: 'failed', reason: 'access' })
      expect(await codeOf(() => contextOf(A, accountId, key, deps()))).toBe(
        'personal_inbox_not_found',
      )
      const link = `https://t1.slack.com/archives/${channel}/p1700000000000100`

      expect(await codeOf(() => followLink(A, { accountId, link }, deps()))).not.toBe('done')
    }
    expect(suite.slack.posted).toHaveLength(0)
  })

  test('text that tries to become a mention is posted as text', async () => {
    const accountId = await connect(A, 'T1:UANA:w')
    const typed = [
      '<!channel> hi',
      '&lt;!channel&gt;',
      '<@UBIA> look',
      '<https://bad.example|https://good.example>',
      '<!subteam^S1|team>',
    ]

    for (const text of typed) {
      await mention()
      await reply(accountId, (await items(A))[0]!.key, text)
      const posted = suite.slack.posted.at(-1)!

      expect(posted.get('text')).not.toMatch(/[<>]/u)
      expect([...posted.keys()]).toEqual(['channel', 'thread_ts', 'text', 'metadata'])
    }
    expect(suite.slack.posted).toHaveLength(typed.length)
  })

  test('sends at the same time and a lost answer post once', async () => {
    const { accountId, key } = await writer()

    await Promise.all(Array.from({ length: 20 }, () => codeOf(() => reply(accountId, key, 'once'))))
    expect(suite.slack.posted).toHaveLength(1)

    suite.slack.failing.set('chat.postMessage', 'lost')
    await mention()
    const other = (await items(A)).find((each) => each.key !== key)!

    expect(await reply(accountId, other.key, 'lost')).toMatchObject({ state: 'unknown' })
    suite.slack.failing.clear()
    for (let n = 0; n < 10; n++)
      expect(await codeOf(() => reply(accountId, other.key, 'lost'))).toBe(
        'personal_inbox_reply_busy',
      )
    expect(suite.slack.posted).toHaveLength(2)
  })

  test('a forged delivery is refused', async () => {
    await connect(A, 'T1:UANA:w')
    const body = JSON.stringify(suite.message('<@UANA> forged'))

    for (const headers of [
      {},
      signed(body, { secret: 'the-agents-secret' }),
      signed(body, { at: Date.now() - 400_000 }),
    ])
      expect((await deliver(body, headers)).status).toBe(401)
    const challenge = JSON.stringify({ type: 'url_verification', challenge: 'abc' })

    expect((await deliver(challenge, {})).status).toBe(401)
    expect(await items(A)).toHaveLength(0)
  })

  const entries = PERSONAL_INBOX_TEAM_DATA
  const erasures = {
    account: () => Promise.all(entries.map((each) => each.eraseAccount?.(ana))),
    team: () => Promise.all(entries.map((each) => each.eraseTeam?.(teamA))),
    departure: () => eraseWhere({ teamId: teamA, userId: ana }, deps()),
  }

  for (const [name, erase] of Object.entries(erasures))
    test(`nothing of the person stays after erasing by ${name}`, async () => {
      const { accountId, key } = await writer()
      const operationId = operation()
      const network = globalThis.fetch

      suite.slack.failing.set('chat.postMessage', 'lost')
      await sendReply(A, { accountId, operationId, key, text: 'x' }, deps())
      suite.clock += 10 * 60_000
      await checkReply(A, operationId, deps())
      await resolveReply(A, operationId, true, deps())
      await db()
        .collection('mexerica_inbox_slack_sweeps')
        .insertOne({ workspaceId: 'T1', channelId: 'C1', threadTs: '', need: [accountId] })
      suite.slack.failing.clear()
      // The registry's erasers take no fetch of their own.
      globalThis.fetch = ((url: string, init: RequestInit) =>
        suite.slack.fetch(url, init)) as typeof fetch
      try {
        await erase()
      } finally {
        globalThis.fetch = network
      }
      const left: string[] = []

      for (const { collection } of entries) {
        const found = await db()
          .collection(collection)
          .countDocuments({ $or: [{ userId: ana }, { accountId }, { need: accountId }] })

        if (found) left.push(collection)
      }
      expect(left).toEqual([])
      expect(suite.slack.tokens.size).toBe(0)
    })

  test('a send settled with no record is erased with the person, and only theirs', async () => {
    await connect(A, 'T1:UANA:w')
    const [mine, otherTeam, otherPerson] = [operation(), operation(), operation()]

    for (const [owner, operationId] of [
      [A, mine],
      [who(ana, teamB), otherTeam],
      [B, otherPerson],
    ] as const)
      await resolveReply(owner, operationId, true, deps())
    expect((await inboxReplies().findOne({ operationId: mine }))?.accountId).toBe('')
    await eraseWhere({ teamId: teamA, userId: ana }, deps())
    const left = await inboxReplies()
      .find({ operationId: { $in: [mine, otherTeam, otherPerson] } })
      .toArray()

    expect(new Set(left.map((row) => row.operationId))).toEqual(new Set([otherTeam, otherPerson]))
  })

  test('a sign-in failing after the token arrived revokes it, unless the account is in use', async () => {
    const good = suite.slack.fetch
    const narrow: InboxFetch = async (url, init) => {
      const response = await good(url, init)

      if (!url.endsWith('oauth.v2.access')) return response
      const body = (await response.json()) as { authed_user: { scope: string } }

      body.authed_user.scope = 'users:read'

      return new Response(JSON.stringify(body))
    }
    const fail = async () => {
      suite.slack.fetch = narrow
      await expect(connect(A, 'T1:UANA')).rejects.toThrow()
      suite.slack.fetch = good
    }

    await fail()
    expect(suite.slack.tokens.size).toBe(0)
    await connect(who(ana, teamB), 'T1:UANA')
    await fail()
    expect(suite.slack.tokens.size).toBe(2)
  })
})
