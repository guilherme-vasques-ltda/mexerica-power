// What can go wrong around one comment: clocks apart, answers not understood, a request to wait,
// a refused token, and what must never be kept.
import { describe, expect, spyOn, test } from 'bun:test'

import { disconnect } from '../accounts'
import { inboxOf } from '../list'
import { checkReply, GRACE_MS } from '../replies'
import { inboxReplies } from '../reply-store'
import { inboxAccounts, inboxPending } from '../store'

import { comment, fakeTask, ME } from './fake-asana.fixture'
import {
  asana,
  check,
  deps,
  held,
  now,
  operation,
  owner,
  pass,
  posts,
  send,
  task,
  useReplySuite,
} from './reply-suite.fixture'

import type { InboxFetch } from '../types'

const testUri = process.env.TEST_MONGODB_URI

/** A comment posted whose answer never came. */
async function lost() {
  const { accountId, key } = await task()
  const operationId = operation()

  asana.posting = 'lost'
  await send({ accountId, key, operationId })

  return { accountId, key, operationId }
}

describe.skipIf(!testUri)('personal Inbox: recovering an Asana comment', () => {
  useReplySuite(testUri)

  for (const behind of [10_000, 4 * 60_000]) {
    test(`with Asana’s clock ${behind / 1000} s behind, a comment that arrived is found`, async () => {
      asana.now = () => now() - behind
      const { operationId } = await lost()

      pass(GRACE_MS)

      expect((await check(operationId)).state).toBe('sent')
    })
  }

  test('their own other comment from minutes before leaves it unconfirmed', async () => {
    const { accountId, key } = await task()
    const operationId = operation()
    const earlier = new Date(now() - 4 * 60_000).toISOString()

    asana.stories.set('11', [comment('2002', earlier, { created_by: { gid: ME, name: 'Ana' } })])
    asana.posting = 'network'
    await send({ accountId, key, operationId })
    pass(GRACE_MS)

    expect((await check(operationId)).state).toBe('unknown')
  })

  test('their comment that is already another operation does not hold this one back', async () => {
    const { accountId, key } = await task()

    await send({ accountId, key, text: 'primeiro' })
    const operationId = operation()

    asana.posting = 'network'
    await send({ accountId, key, operationId })
    pass(GRACE_MS)

    expect(await check(operationId)).toMatchObject({ state: 'failed', reason: 'not_found' })
  })

  test('a story not understood never becomes “not there”, however often it is checked', async () => {
    const { operationId } = await lost()
    const mine = asana.stories.get('11')![0]!
    const unreadable: InboxFetch = async (url, init) => {
      const response = await asana.fetch(url, init)

      if (!url.includes('/stories')) return response
      const body = (await response.json()) as {
        data: { gid: string; resource_subtype?: string }[]
      }

      for (const story of body.data) if (story.gid === mine.gid) delete story.resource_subtype

      return Response.json(body)
    }

    asana.stories.get('11')!.push(comment('700', new Date(now() + 20_000).toISOString()))
    pass(GRACE_MS)
    for (let at = 0; at < 2; at++) {
      const result = await checkReply(owner, operationId, { fetch: unreadable, now })

      expect(result.state).toBe('unknown')
    }
  })

  test('checking waits as long as Asana asked', async () => {
    const { operationId } = await lost()

    asana.failures.set('/stories', { status: 429, retryAfter: 600 })
    pass(GRACE_MS)
    await check(operationId)
    const asked = asana.calls.length

    pass(1000)
    expect((await check(operationId)).state).toBe('unknown')
    expect(asana.calls).toHaveLength(asked)
    asana.failures.clear()
    pass(600_000)
    expect((await check(operationId)).state).toBe('sent')
  })

  test('401 on the post renews and sends (passa após a junção com o Slack)', async () => {
    const { accountId, key } = await task()
    let refused = false
    const fetch: InboxFetch = async (url, init) => {
      if (!refused && init.method === 'POST' && url.includes('/stories')) {
        refused = true

        return new Response('{}', { status: 401 })
      }

      return asana.fetch(url, init)
    }

    expect(await send({ accountId, key }, { ...deps(), fetch })).toMatchObject({ state: 'sent' })
    expect(posts()).toBe(1)
  })

  test('eight sends of one operation, or of eight, make one post each time', async () => {
    const { accountId, key } = await task()
    const operationId = operation()

    await Promise.allSettled(Array.from({ length: 8 }, () => send({ accountId, key, operationId })))
    expect(posts()).toBe(1)
    asana.posting = 'lost'
    await Promise.allSettled(Array.from({ length: 8 }, () => send({ accountId, key })))
    expect(posts()).toBe(2)
  })

  test('disconnecting while the task is being read posts nothing', async () => {
    const { accountId, key } = await task()
    const slow = held('GET', '/api/1.0/tasks/11?')
    const sending = send({ accountId, key }, slow.deps).catch(() => {})

    await slow.arrived
    await disconnect(owner, accountId, deps())
    slow.release()
    await sending

    expect(posts()).toBe(0)
  })

  test('a renewal without scope keeps the writing, and a smaller one takes it away', async () => {
    const { accountId, key } = await task()

    pass(2 * 60 * 60_000)
    expect((await send({ accountId, key })).state).toBe('sent')
    expect((await inboxAccounts().findOne({}))!.scopes).toContain('stories:write')
    pass(2 * 60 * 60_000)
    asana.failures.set('/-/oauth_token', {
      status: 200,
      body: JSON.stringify({ access_token: 'x', expires_in: 3600, scope: 'tasks:read' }),
    })
    await inboxOf(owner, deps())

    await expect(send({ accountId, key })).rejects.toMatchObject({
      code: 'personal_inbox_reply_not_allowed',
    })
  })

  test('the text and the tokens stay out of the database and the log', async () => {
    const lines: string[] = []
    const keep = (...args: unknown[]) => {
      lines.push(args.map(String).join(' '))
    }
    const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      spyOn(console, level).mockImplementation(keep),
    )
    const output = spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
      keep(chunk)

      return true
    }) as never)

    try {
      const { accountId, key } = await task()

      for (const posting of [undefined, 'lost'] as const) {
        asana.posting = posting
        await send({ accountId, key, text: 'SEGREDO-DO-TEXTO' })
      }
      asana.failures.set('/tasks/11', { status: 500 })
      await send({ accountId, key, text: 'SEGREDO-DO-TEXTO' }).catch(() => 0)
    } finally {
      for (const spy of spies) spy.mockRestore()
      output.mockRestore()
    }
    const rows = JSON.stringify([
      await inboxReplies().find().toArray(),
      await inboxAccounts().find().toArray(),
      await inboxPending().find().toArray(),
    ])

    expect(rows + lines.join('\n')).not.toMatch(
      /SEGREDO-DO-TEXTO|acesso|renovação|conteúdo do Asana/u,
    )
  })

  test('a task left with nobody between opening and sending takes no comment', async () => {
    const { accountId, key } = await task()

    asana.tasks.set('1', [fakeTask('11', { assignee: null })])

    expect((await send({ accountId, key })).reason).toBe('changed')
    expect(posts()).toBe(0)
  })
})
