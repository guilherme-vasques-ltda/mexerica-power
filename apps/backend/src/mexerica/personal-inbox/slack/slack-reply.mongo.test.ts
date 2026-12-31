// Replying in a Slack thread: one send for each operation, and what is concluded when the answer
// does not come back.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { ObjectId } from 'mongodb'

import { startSignIn } from '../flow'
import { contextOf } from '../list'
import { registerInboxProvider } from '../providers'
import { checkReply, GRACE_MS, POST_MS, sendReply, STALE_MS } from '../replies'
import { resolveReply } from '../reply-resolve'
import { inboxReplies } from '../reply-store'
import { inboxAccounts } from '../store'

import { slackInboxProvider } from './provider'
import { ana, bia, initiator, slackSuite, teamA, who } from './slack-suite.fixture'

import type { InboxFetch } from '../types'

const suite = slackSuite(process.env)
const owner = who(ana)
const MINUTE = 60_000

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
  input: {
    accountId: string
    key: string
    operationId?: string
    text?: string
    shared?: boolean
  },
  deps = suite.deps(),
) => sendReply(owner, { operationId: operation(), text: 'on it', ...input }, deps)

const deps = () => suite.deps()
const check = (operationId: string) => checkReply(owner, operationId, deps())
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

  test('connecting the same account again without writing keeps what writes', async () => {
    const { accountId } = await thread()
    const before = (await inboxAccounts().findOne({ _id: new ObjectId(accountId) }))!.grant

    expect(await suite.connect(owner, 'T1:UANA')).toBe(accountId)
    const after = (await inboxAccounts().findOne({ _id: new ObjectId(accountId) }))!

    expect(after.scopes).toContain('chat:write')
    expect(after.grant).toEqual(before)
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
    expect((await send({ accountId, key, shared: true })).state).toBe('sent')
  })
})

/** Runs `before` once, just before the first call of a method. */
const hooked = (method: string, before: () => void | Promise<void>) => {
  let done = false

  return {
    now: () => suite.clock,
    fetch: (async (url, init) => {
      if (url.endsWith(method) && !done) {
        done = true
        await before()
      }

      return suite.slack.fetch(url, init)
    }) as ReturnType<typeof suite.deps>['fetch'],
  }
}

describe('personal Inbox: replies that must not be sent twice or unseen', () => {
  test('a send concluded as not sent does not post afterwards', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()
    let concluded: unknown
    const slow = hooked('chat.getPermalink', async () => {
      suite.clock += GRACE_MS
      concluded = await checkReply(owner, operationId, deps())
      await sendReply(owner, { accountId, key, operationId: operation(), text: 'on it' }, deps())
    })

    await sendReply(owner, { accountId, key, operationId, text: 'on it' }, slow)
    expect(concluded).toMatchObject({ state: 'failed', reason: 'not_found' })
    expect(suite.slack.posted).toHaveLength(1)
  })

  test('an earlier reply with the same words is not taken for this one', async () => {
    const { accountId, key } = await thread()

    await sendReply(owner, { accountId, key, operationId: operation(), text: 'ok' }, deps())
    suite.clock += 20_000
    const second = operation()

    suite.slack.failing.set('chat.postMessage', 'network')
    await sendReply(owner, { accountId, key, operationId: second, text: 'ok' }, deps())
    expect(suite.slack.posted).toHaveLength(1)
    expect((await checkReply(owner, second, deps())).state).not.toBe('sent')
  })

  test('a reply sent more than seven days ago is not called unsent', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    await sendReply(owner, { accountId, key, operationId, text: 'ok' }, deps())
    // What the TTL index does after seven days.
    await inboxReplies().deleteMany({ operationId })
    const code = await checkReply(owner, operationId, deps()).then(
      () => 'known',
      (error: { code?: string }) => error.code,
    )

    // The app reads this code as "Your reply was not sent. You can send it again."
    if (code === 'personal_inbox_reply_missing')
      await sendReply(owner, { accountId, key, operationId, text: 'ok' }, deps())
    expect(suite.slack.posted).toHaveLength(1)
  })

  test('a network failure before posting is not told as lost access', async () => {
    const { accountId, key } = await thread()

    suite.slack.failing.set('conversations.info', 'network')
    const result = await sendReply(
      owner,
      { accountId, key, operationId: operation(), text: 'ok' },
      deps(),
    )

    expect(result.reason).not.toBe('access')
  })

  test('a channel shared with another company after the row opened is not written to unseen', async () => {
    const { accountId, key } = await thread()
    const seen = await contextOf(owner, accountId, key, deps())

    expect(seen.reply!.shared).toBe(false)
    suite.slack.channels.set('C1', { name: 'entregas', external: true })
    const result = await sendReply(
      owner,
      { accountId, key, operationId: operation(), text: 'internal' },
      deps(),
    )

    expect(result.state).not.toBe('sent')
  })

  test('a channel seen as shared is written to, and another send says why it was not', async () => {
    const { accountId, key } = await thread()

    suite.slack.channels.set('C1', { name: 'entregas', external: true })
    expect(await send({ accountId, key })).toMatchObject({ state: 'failed', reason: 'shared' })
    expect(posts()).toBe(0)
    expect(await send({ accountId, key, shared: true })).toMatchObject({ state: 'sent' })
  })

  test('the person settles a reply only after a check that stays unsure', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    suite.slack.failing.set('chat.postMessage', 'network')
    await send({ accountId, key, operationId })
    await expect(resolveReply(owner, operationId, false, suite.deps())).rejects.toMatchObject({
      status: 409,
    })
    suite.slack.failing.clear()
    // Before the send is over, a check offers nothing.
    expect(await check(operationId)).not.toHaveProperty('canResolve')
    suite.clock += STALE_MS
    expect(await check(operationId)).toMatchObject({ state: 'unknown', canResolve: true })
    const another = who(bia)

    await resolveReply(another, operationId, true, suite.deps())
    expect((await inboxReplies().findOne({ userId: owner.userId, operationId }))!.state).toBe(
      'unknown',
    )
    expect(await resolveReply(owner, operationId, false, suite.deps())).toMatchObject({
      state: 'failed',
      reason: 'not_found',
    })
    expect(posts()).toBe(1)
    expect(await send({ accountId, key })).toMatchObject({ state: 'sent' })
  })

  test('nothing settles a reply while it is being posted', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()
    const { deps, arrived, release } = held()
    const sending = send({ accountId, key, operationId }, deps)

    await arrived
    await expect(resolveReply(owner, operationId, false, suite.deps())).rejects.toMatchObject({
      status: 409,
    })
    release()
    expect((await sending).state).toBe('sent')
  })

  test('an operation with no record is settled, and its late request posts nothing', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()

    expect(await check(operationId)).toEqual({
      operationId,
      state: 'unknown',
      reason: 'unrecorded',
      canResolve: true,
    })
    await resolveReply(owner, operationId, false, suite.deps())
    await expect(send({ accountId, key, operationId })).rejects.toMatchObject({ status: 409 })
    expect(posts()).toBe(0)
  })

  test('a reply to a source other than Slack is settled the same way', async () => {
    const { accountId } = await thread()

    await inboxAccounts().updateOne({ _id: new ObjectId(accountId) }, { $set: { source: 'asana' } })
    registerInboxProvider({
      ...slackInboxProvider,
      source: 'asana',
      replies: {
        allowed: () => true,
        send: async (_account, { stillCurrent }) => {
          await stillCurrent()

          return { state: 'unknown' }
        },
        find: async () => ({ found: false, complete: false }),
      },
    })
    const operationId = operation()

    await send({ accountId, key: `${accountId}:task-1`, operationId })
    suite.clock += STALE_MS
    expect(await check(operationId)).toMatchObject({ state: 'unknown', canResolve: true })
    expect(await resolveReply(owner, operationId, true, suite.deps())).toEqual({
      operationId,
      state: 'sent',
    })
  })
})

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

describe('personal Inbox: the turn to post', () => {
  test('a token renewed between the checks and the post still sends', async () => {
    const renewing = {
      now: () => suite.clock,
      fetch: (async (url, init) => {
        const params = new URLSearchParams(init.body as string)

        if (url.endsWith('oauth.v2.access') && params.get('grant_type') === 'refresh_token') {
          suite.slack.tokens.set('renewed', { team: 'T1', user: 'UANA' })

          return Response.json({
            ok: true,
            access_token: 'renewed',
            refresh_token: 'r2',
            expires_in: 43_200,
            token_type: 'user',
          })
        }
        const response = await suite.slack.fetch(url, init)

        if (!url.endsWith('oauth.v2.access')) return response
        const body = (await response.json()) as { authed_user: object }

        return Response.json({
          ...body,
          authed_user: { ...body.authed_user, refresh_token: 'r1', expires_in: 43_200 },
        })
      }) as InboxFetch,
    }
    const real = suite.slack.fetch

    suite.slack.fetch = ((url: string, init: RequestInit) => {
      suite.slack.fetch = real
      const answer = renewing.fetch(url, init)

      return answer
    }) as typeof real
    const { accountId, key } = await thread()
    let ended = false
    const ending = {
      ...renewing,
      fetch: (async (url, init) => {
        if (url.endsWith('chat.postMessage') && !ended) {
          ended = true

          return Response.json({ ok: false, error: 'token_expired' })
        }

        return renewing.fetch(url, init)
      }) as InboxFetch,
    }
    const result = await sendReply(
      owner,
      { accountId, key, operationId: operation(), text: 'ok' },
      ending,
    )

    expect(ended).toBe(true)
    expect(suite.slack.tokens.has('renewed')).toBe(true)
    expect(result).toMatchObject({ state: 'sent' })
  })

  test('after "now shared" the app can read the warning again within the minute', async () => {
    const { accountId, key } = await thread()
    const limited = perWorkspace(['conversations.replies'])

    expect((await contextOf(owner, accountId, key, limited)).reply!.shared).toBe(false)
    suite.clock += 5000
    suite.slack.channels.set('C1', { name: 'entregas', external: true })
    expect(
      await sendReply(
        owner,
        { accountId, key, operationId: operation(), text: 'ok', shared: false },
        limited,
      ),
    ).toMatchObject({ reason: 'shared' })
    const again = await contextOf(owner, accountId, key, limited).catch(
      (error: Error) => error.message,
    )

    expect(again).toMatchObject({ reply: { shared: true } })
  })

  test('the process dies between taking the turn and posting: unknown, then free, one post', async () => {
    const { accountId, key } = await thread()
    const operationId = operation()
    const dead = {
      now: () => suite.clock,
      fetch: (async (url, init) =>
        url.endsWith('chat.postMessage')
          ? new Promise<Response>(() => {})
          : suite.slack.fetch(url, init)) as InboxFetch,
    }

    void sendReply(owner, { accountId, key, operationId, text: 'ok' }, dead)
    while ((await inboxReplies().findOne({ operationId }))?.state !== 'posting') await Bun.sleep(5)
    expect((await checkReply(owner, operationId, deps())).state).toBe('sending')
    await expect(resolveReply(owner, operationId, false, deps())).rejects.toMatchObject({
      status: 409,
    })
    suite.clock += POST_MS
    expect(await checkReply(owner, operationId, deps())).toMatchObject({
      state: 'unknown',
      canResolve: true,
    })
    suite.clock += GRACE_MS
    expect(await checkReply(owner, operationId, deps())).toMatchObject({
      state: 'failed',
      reason: 'not_found',
    })
    expect(
      (await sendReply(owner, { accountId, key, operationId: operation(), text: 'ok' }, deps()))
        .state,
    ).toBe('sent')
    expect(suite.slack.posted).toHaveLength(1)
  })

  test('a check and the turn at the same moment: never both, forty times', async () => {
    const { accountId, key } = await thread()

    for (let n = 0; n < 40; n++) {
      const operationId = operation()
      let checking: Promise<unknown> = Promise.resolve()
      const before = suite.slack.posted.length
      const racing = {
        now: () => suite.clock,
        fetch: (async (url, init) => {
          const response = await suite.slack.fetch(url, init)

          if (url.endsWith('chat.getPermalink')) {
            suite.clock += STALE_MS + GRACE_MS
            checking = checkReply(owner, operationId, deps())
            if (n % 2) await Bun.sleep(n % 5)
          }

          return response
        }) as InboxFetch,
      }
      const result = await sendReply(
        owner,
        { accountId, key, operationId, text: `ok ${n}` },
        racing,
      )

      await checking
      const row = (await inboxReplies().findOne({ operationId }))!
      const posted = suite.slack.posted.length - before

      expect(posted).toBe(row.state === 'sent' ? 1 : 0)
      expect(result.state === 'sent').toBe(posted === 1)
      suite.clock += 2 * MINUTE
    }
  }, 60_000)

  test('no record: settling, a late request and a second settle at once never post', async () => {
    const { accountId, key } = await thread()

    for (let n = 0; n < 20; n++) {
      const operationId = operation()
      const [settled] = await Promise.allSettled([
        resolveReply(owner, operationId, false, deps()),
        sendReply(owner, { accountId, key, operationId, text: 'late' }, deps()),
        resolveReply(owner, operationId, false, deps()),
      ])
      const row = (await inboxReplies().findOne({ operationId }))!
      const posted = suite.slack.posted.filter((each) =>
        each.get('metadata')!.includes(operationId),
      ).length

      expect(posted).toBe(row.state === 'sent' ? 1 : 0)
      if (settled.status === 'fulfilled' && settled.value.state === 'failed') expect(posted).toBe(0)
      suite.clock += 2 * MINUTE
    }
  }, 60_000)
})
