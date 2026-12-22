import { afterEach, expect, test } from 'bun:test'

import { AGENT_TEXT_LIMIT, AgentApiError, agentClients, readCapy, sendCapy } from './agent-clients'

type Seen = { url: string; method: string; auth: string | null; redirect?: string; body?: unknown }

const realFetch = globalThis.fetch
const key = `capy_${'k1'.repeat(10)}`

function serve(reply: (seen: Seen) => Response) {
  const seen: Seen[] = []

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Seen = {
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method ?? 'GET',
      auth: new Headers(init?.headers).get('authorization'),
      redirect: init?.redirect,
      ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
    }

    seen.push(call)

    return reply(call)
  }) as typeof fetch

  return seen
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  globalThis.fetch = realFetch
})

test('a personal send only queues text in the original thread, without model or identity overrides', async () => {
  const receipt = { id: '0010000000000', deduped: false }
  const seen = serve(() => json(receipt))
  const clientKey = crypto.randomUUID()

  expect(await sendCapy('/threads/fruit/message', key, 'Check stock', clientKey)).toEqual(receipt)
  expect(seen).toEqual([
    {
      url: 'https://api.capy.ai/api/v1/threads/fruit/message',
      method: 'POST',
      auth: `Bearer ${key}`,
      redirect: 'error',
      body: { text: 'Check stock', clientKey, delivery: 'queue' },
    },
  ])
})

test('the personal Capy reader stops at the response byte limit even without Content-Length', async () => {
  let cancelled = false
  const seen = serve(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1))
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
  )

  await expect(readCapy('/captains', key)).rejects.toThrow('Agent API unavailable')
  expect(cancelled).toBe(true)
  expect(seen[0]).toMatchObject({ method: 'GET', redirect: 'error' })
})

test('Capy lists live Captains page by page, with the key only in the header and no redirects', async () => {
  const seen = serve(({ url }) =>
    url.includes('cursor=c2')
      ? json({ items: [{ id: 'cap-2', name: 'Docs' }], cursor: null })
      : json({
          items: [
            { id: 'cap-1', name: 'Mexerica Powers', description: 'Ships the app' },
            { id: 'cap-0', name: 'Old', archived: true },
          ],
          cursor: 'c2',
        }),
  )

  expect(await agentClients.capy.remotes({ key })).toEqual([
    { id: 'cap-1', name: 'Mexerica Powers', description: 'Ships the app' },
    { id: 'cap-2', name: 'Docs' },
  ])
  expect(seen.map((call) => call.url)).toEqual([
    'https://api.capy.ai/api/v1/captains?limit=100',
    'https://api.capy.ai/api/v1/captains?limit=100&cursor=c2',
  ])
  for (const call of seen) {
    expect(call.auth).toBe(`Bearer ${key}`)
    expect(call.redirect).toBe('error')
    expect(call.url).not.toContain(key)
  }
})

test('Capy sends once per message and reads only the Captain’s answers after the cursor', async () => {
  const seen = serve(({ url, method }) =>
    method === 'POST'
      ? json({ id: 'r1', deduped: false })
      : json({
          items: [
            { id: 'm1', source: 'user', text: 'hi' },
            { id: 'm2', source: 'assistant', text: '  done  ' },
            { id: 'm3', source: 'assistant', text: 'x'.repeat(AGENT_TEXT_LIMIT + 5) },
            { id: 'm4', source: 'assistant', text: '   ' },
          ],
          cursor: url.includes('after=') ? 'c9' : null,
        }),
  )

  expect(await agentClients.capy.send({ key }, { remoteId: 'th/1' }, 'hello', 'turn-1')).toEqual({
    remoteId: 'th/1',
    cursor: 'r1',
  })
  expect(seen[0]).toMatchObject({
    url: 'https://api.capy.ai/api/v1/threads/th%2F1/message',
    method: 'POST',
    body: { text: 'hello', clientKey: 'turn-1', delivery: 'queue' },
  })
  const read = await agentClients.capy.read({ key }, { remoteId: 'th/1', cursor: 'c1' })

  expect(seen[1]?.url).toBe('https://api.capy.ai/api/v1/threads/th%2F1/messages?limit=200&after=c1')
  expect(read.cursor).toBe('c9')
  expect(read.items.map((item) => item.id)).toEqual(['m2', 'm3'])
  expect(read.items[0]?.text).toBe('done')
  expect(read.items[1]?.text).toHaveLength(AGENT_TEXT_LIMIT)
})

test('Devin opens one session with the first message, then writes to it and reads its answers', async () => {
  const seen = serve(({ method, url }) =>
    method === 'POST' && url.endsWith('/sessions')
      ? json({ session_id: 'devin-abc' })
      : method === 'POST'
        ? json({})
        : json({
            items: [
              { event_id: 'e1', source: 'user', message: 'hello' },
              { event_id: 'e2', source: 'devin', message: 'On it' },
            ],
            end_cursor: 'e2',
          }),
  )
  const account = { key, org: 'org-team' }

  expect(await agentClients.devin.remotes(account)).toEqual([{ id: 'devin', name: 'Devin' }])
  expect(await agentClients.devin.send(account, {}, 'hello', 'turn-1')).toEqual({
    remoteId: 'devin-abc',
  })
  expect(
    await agentClients.devin.send(account, { remoteId: 'devin-abc' }, 'more', 'turn-2'),
  ).toEqual({ remoteId: 'devin-abc' })
  expect(seen.map((call) => [call.method, call.url])).toEqual([
    ['POST', 'https://api.devin.ai/v3/organizations/org-team/sessions'],
    ['POST', 'https://api.devin.ai/v3/organizations/org-team/sessions/devin-abc/messages'],
  ])
  expect(seen[0]?.body).toMatchObject({ prompt: 'hello' })
  expect(seen[1]?.body).toEqual({ message: 'more' })
  const read = await agentClients.devin.read(account, { remoteId: 'devin-abc', cursor: 'e0' })

  expect(seen[2]?.url).toBe(
    'https://api.devin.ai/v3/organizations/org-team/sessions/devin-abc/messages?first=100&after=e0',
  )
  expect(read).toEqual({ items: [{ id: 'e2', text: 'On it' }], cursor: 'e2' })
})

test('a refused key, a busy service and a bad request are told apart, without the body', async () => {
  const kinds = async (status: number) => {
    serve(() => json({ detail: 'secret detail' }, status))

    return agentClients.capy.remotes({ key }).catch((error: unknown) => {
      expect(error).toBeInstanceOf(AgentApiError)
      expect((error as Error).message).not.toContain('secret')

      return (error as AgentApiError).kind
    })
  }

  expect(await kinds(401)).toBe('unauthorized')
  expect(await kinds(403)).toBe('unauthorized')
  expect(await kinds(429)).toBe('unavailable')
  expect(await kinds(502)).toBe('unavailable')
  expect(await kinds(404)).toBe('rejected')
  globalThis.fetch = (async () => {
    throw new Error('redirect')
  }) as unknown as typeof fetch
  expect(
    await agentClients.devin
      .send({ key, org: 'org-team' }, {}, 'hi', 't')
      .catch((error: unknown) => (error as AgentApiError).kind),
  ).toBe('unavailable')
})

test('a Captain chat reads nothing before the person’s first message, however long the history', async () => {
  const seen = serve(({ method }) =>
    method === 'POST'
      ? json({ deduped: false })
      : json({ items: [{ id: 'old', source: 'assistant', text: 'old' }], cursor: 'old' }),
  )

  expect(await agentClients.capy.read({ key }, { remoteId: 'th-long' })).toEqual({ items: [] })
  expect(seen).toHaveLength(0)
  expect(
    await agentClients.capy
      .send({ key }, { remoteId: 'th-long' }, 'hello', 'turn-1')
      .catch((error: unknown) => (error as AgentApiError).kind),
  ).toBe('unavailable')
})

test('a key is tried with one light read before it is saved', async () => {
  const seen = serve(() => json({ items: [], cursor: null }))

  await agentClients.capy.check({ key })
  await agentClients.devin.check({ key, org: 'org-team' })
  expect(seen.map((call) => call.url)).toEqual([
    'https://api.capy.ai/api/v1/captains?limit=1',
    'https://api.devin.ai/v3/organizations/org-team/sessions?first=1',
  ])
  expect(
    await agentClients.devin
      .check({ key })
      .catch((error: unknown) => (error as AgentApiError).kind),
  ).toBe('rejected')
})

test('a Captain with a history longer than 25 pages still opens a chat', async () => {
  let pages = 0
  const seen = serve(({ method, url }) => {
    if (method === 'POST') return json({ id: 'mine', deduped: false })
    if (url.endsWith('/th-very-long')) return json({ status: 'running' })
    if (url.includes('after=mine'))
      return json({ items: [{ id: 'new', source: 'assistant', text: 'fresh' }], cursor: null })
    pages++

    return json({
      items: [{ id: `m${String(pages)}`, source: 'assistant', text: 'old' }],
      cursor: pages < 30 ? `m${String(pages)}` : null,
    })
  })

  expect(await agentClients.capy.read({ key }, { remoteId: 'th-very-long' })).toEqual({ items: [] })
  const sent = await agentClients.capy.send({ key }, { remoteId: 'th-very-long' }, 'hi', 'turn-1')

  expect(sent).toEqual({ remoteId: 'th-very-long', cursor: 'mine' })
  expect(await agentClients.capy.read({ key }, sent)).toEqual({
    items: [{ id: 'new', text: 'fresh' }],
    cursor: 'new',
  })
  expect(pages).toBe(0)
  expect(seen).toHaveLength(3)
})

test('a Captain that failed or a Devin session in error is told apart from a quiet one', async () => {
  let status = 'failed'
  const seen = serve(({ url }) =>
    url.includes('/messages')
      ? json({ items: [], cursor: null, end_cursor: null })
      : json({ status }),
  )
  const devin = { key, org: 'org-team' }

  expect(await agentClients.capy.read({ key }, { remoteId: 'th-1', cursor: 'c1' })).toMatchObject({
    stopped: true,
  })
  expect(seen[1]?.url).toBe('https://api.capy.ai/api/v1/threads/th-1')
  status = 'error'
  expect(await agentClients.devin.read(devin, { remoteId: 'devin-1' })).toMatchObject({
    stopped: true,
  })
  expect(seen[3]?.url).toBe('https://api.devin.ai/v3/organizations/org-team/sessions/devin-1')
  status = 'running'
  expect(
    await agentClients.capy.read({ key }, { remoteId: 'th-1', cursor: 'c1' }),
  ).not.toHaveProperty('stopped')
  expect(await agentClients.devin.read(devin, { remoteId: 'devin-1' })).not.toHaveProperty(
    'stopped',
  )
})
