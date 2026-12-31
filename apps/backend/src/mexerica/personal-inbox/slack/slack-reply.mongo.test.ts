// Replying in a Slack thread: one send for each operation, and what is concluded when the answer
// does not come back.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { startSignIn } from '../flow'
import { contextOf } from '../list'
import { checkReply, GRACE_MS, sendReply, STALE_MS } from '../replies'
import { inboxReplies } from '../reply-store'

import { ana, initiator, slackSuite, teamA, who } from './slack-suite.fixture'

const suite = slackSuite(process.env)
const owner = who(ana)

beforeAll(() => suite.open())
afterAll(() => suite.close())
beforeEach(() => suite.reset())

let operations = 0
const operation = () => `operation-${String(++operations).padStart(12, '0')}`

/** An account that allowed replies, mentioned at the start of a thread. */
async function thread(code = 'T1:UANA:w') {
  const accountId = await suite.connect(owner, code)
  const sent = await suite.say('<@UANA> can you look?')

  suite.slack.threads.set(`C1:${sent.ts}`, [{ ts: sent.ts, user: 'UOTHER', text: 'can you look?' }])
  const [item] = await suite.items(owner)

  return { accountId, key: item!.key, ts: sent.ts }
}

const send = (
  input: { accountId: string; key: string; operationId?: string; text?: string },
  deps = suite.deps(),
) => sendReply(owner, { operationId: operation(), text: 'on it', ...input }, deps)

const check = (operationId: string) => checkReply(owner, operationId, suite.deps())
const posts = () => suite.slack.count('chat.postMessage')

/** A fetch that holds the post until released. */
function held() {
  const gate = Promise.withResolvers<void>()
  const arrived = Promise.withResolvers<void>()
  const deps = {
    ...suite.deps(),
    fetch: (async (url, init) => {
      if (url.endsWith('chat.postMessage')) {
        arrived.resolve()
        await gate.promise
      }

      return suite.slack.fetch(url, init)
    }) as ReturnType<typeof suite.deps>['fetch'],
  }

  return { deps, arrived: arrived.promise, release: gate.resolve }
}

describe('personal Inbox: replying on Slack', () => {
  test('posts once in the thread, with nothing that becomes a mention or a hidden link', async () => {
    const { accountId, key, ts } = await thread()
    const result = await send({
      accountId,
      key,
      text: '<!channel> see <http://a.test|here> & @here',
    })

    expect(result.state).toBe('sent')
    const [posted] = suite.slack.posted

    expect(posted!.get('thread_ts')).toBe(ts)
    expect(posted!.get('reply_broadcast')).toBeNull()
    expect(posted!.get('text')).toBe('&lt;!channel&gt; see &lt;http://a.test|here&gt; &amp; @here')
  })

  test('keeps the operation without its text', async () => {
    const { accountId, key } = await thread()

    await send({ accountId, key, text: 'a sentence nobody keeps' })
    const rows = await inboxReplies().find().toArray()

    expect(JSON.stringify(rows)).not.toContain('nobody keeps')
    expect(rows[0]).toMatchObject({ state: 'sent', accountId, key })
  })

  test('read only: nothing is sent, and the write scope is asked only when allowed', async () => {
    const { accountId, key } = await thread('T1:UANA')

    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_not_allowed',
    })
    expect(posts()).toBe(0)
    const scopes = async (extra: object) => {
      const started = await startSignIn(
        { teamId: teamA, userId: ana, source: 'slack', initiator, ...extra },
        suite.deps(),
      )

      return new URL(started.authorizeUrl).searchParams.get('user_scope')!.split(',')
    }

    expect(await scopes({ accountId })).not.toContain('chat:write')
    expect(await scopes({ accountId, write: true })).toContain('chat:write')
  })

  test('signing in again to read asks for the write already granted', async () => {
    const { accountId } = await thread()
    const started = await startSignIn(
      { teamId: teamA, userId: ana, source: 'slack', initiator, accountId },
      suite.deps(),
    )

    expect(new URL(started.authorizeUrl).searchParams.get('user_scope')).toContain('chat:write')
  })

  test('double click: one send, one result', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()
    const slow = held()
    const first = send({ accountId, key, operationId }, slow.deps)

    await slow.arrived
    expect(await send({ accountId, key, operationId })).toEqual({ operationId, state: 'sending' })
    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_busy',
    })
    slow.release()
    expect((await first).state).toBe('sent')
    expect((await send({ accountId, key, operationId })).state).toBe('sent')
    expect(posts()).toBe(1)
  })

  test('same id with another text or destination is refused', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    await send({ accountId, key, operationId })
    for (const other of [{ text: 'something else' }, { key: `${key}0` }]) {
      await expect(send({ accountId, key, operationId, ...other })).rejects.toMatchObject({
        code: 'personal_inbox_reply_conflict',
      })
    }
    expect(posts()).toBe(1)
  })

  test('access withdrawn: a channel no longer visible and a revoked token post nothing', async () => {
    const { accountId, key } = await thread()

    suite.slack.channels.set('C1', { name: 'entregas', private: true })
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'access' })
    suite.slack.channels.set('C1', { name: 'entregas' })
    suite.slack.tokens.clear()
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'access' })
    expect(posts()).toBe(0)
  })

  test('thread gone: nothing is posted', async () => {
    const { accountId, key } = await thread()

    suite.slack.failing.set('chat.getPermalink', 'message_not_found')
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'access' })
    expect(posts()).toBe(0)
  })

  test('a failure keeps the reply free to be repeated, and says why', async () => {
    const { accountId, key } = await thread()

    for (const [failure, reason] of [
      ['msg_too_long', 'rejected'],
      ['429', 'rate_limited'],
    ] as const) {
      suite.slack.failing.set('chat.postMessage', failure)
      expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason })
      suite.clock += 60_000
    }
    suite.slack.failing.clear()
    expect((await send({ accountId, key })).state).toBe('sent')
  })

  test('send returns late: the answer is lost, checking finds it and nothing is sent twice', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    suite.slack.failing.set('chat.postMessage', 'lost')
    expect((await send({ accountId, key, operationId })).state).toBe('unknown')
    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_busy',
    })
    expect((await check(operationId)).state).toBe('sent')
    expect(posts()).toBe(1)
  })

  test('not found counts only after a complete read and some slack of time', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    suite.slack.failing.set('chat.postMessage', 'network')
    expect((await send({ accountId, key, operationId })).state).toBe('unknown')
    expect((await check(operationId)).state).toBe('unknown')
    suite.clock += GRACE_MS
    expect(await check(operationId)).toMatchObject({ state: 'failed', reason: 'not_found' })
    suite.slack.failing.clear()
    expect((await send({ accountId, key })).state).toBe('sent')
  })

  test('a partial read or a 429 stays unknown, and the next check goes on from there', async () => {
    const { accountId, key, ts } = await thread()
    const operationId = operation()

    suite.slack.failing.set('chat.postMessage', 'network')
    await send({ accountId, key, operationId })
    const messages = suite.slack.threads.get(`C1:${ts}`)!

    for (let at = 0; at < 20; at++) {
      messages.push({ ts: suite.nextTs(), user: 'UOTHER', text: `other ${at}` })
    }
    messages.push({ ts: suite.nextTs(), user: 'UANA', text: 'on it' })
    suite.clock += GRACE_MS
    suite.slack.failing.set('conversations.replies', '429')
    expect((await check(operationId)).state).toBe('unknown')
    suite.slack.failing.delete('conversations.replies')
    suite.clock += 60_000
    expect((await check(operationId)).state).toBe('unknown')
    suite.clock += 60_000
    expect((await check(operationId)).state).toBe('sent')
  })

  test('unconfirmed reply on another device: the list carries it and checking needs no text', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    suite.slack.failing.set('chat.postMessage', 'lost')
    await send({ accountId, key, operationId })
    const [item] = await suite.items(owner)

    expect(item!.reply).toEqual({ operationId, state: 'unknown' })
    expect((await check(item!.reply!.operationId)).state).toBe('sent')
    expect((await suite.items(owner))[0]!.reply).toBeUndefined()
  })

  test('restart in the middle of a send: it becomes unknown and is never sent again', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()
    const dead = held()

    void send({ accountId, key, operationId }, dead.deps).catch(() => {})
    await dead.arrived
    suite.clock += STALE_MS
    expect((await send({ accountId, key, operationId })).state).toBe('unknown')
    expect(posts()).toBe(0)
  })

  test('Slack Connect: the open row says the channel is shared with another company', async () => {
    suite.slack.channels.set('C1', { name: 'entregas', external: true })
    const { accountId, key } = await thread()
    const context = await contextOf(owner, accountId, key, suite.deps())

    expect(context.reply).toMatchObject({
      place: '#entregas',
      person: 'Person UOTHER',
      shared: true,
      allowed: true,
    })
    expect((await send({ accountId, key })).state).toBe('sent')
  })
})
