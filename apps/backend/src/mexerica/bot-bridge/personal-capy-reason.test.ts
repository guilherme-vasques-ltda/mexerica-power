import { afterEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { readPersonalCapy } from './personal-capy'
import { runCapyLinks } from './personal-capy-links'
import { bridgeError } from './personal-capy-reason'

const revision = 'a'.repeat(64)
const key = 'fictitious-key-from-another-environment'
const leak = `capy_${'F'.repeat(43)} private words of nobody`
const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'idle',
  archived: false,
}
const history = {
  kind: 'capy-history',
  revision,
  captain: captain.id,
  projectId: captain.projectId,
} as const
const connection = async () => ({ open: () => key, revision })
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function provider(answer: () => Response | Promise<never>) {
  const hosts = new Set<string>()

  globalThis.fetch = (async (url: string) => {
    hosts.add(new URL(url).origin)

    return answer()
  }) as unknown as typeof fetch

  return hosts
}

async function reply(run: () => Promise<unknown>) {
  const app = new Hono()

  app.onError(bridgeError)
  app.post('/', async (c) => c.json((await run()) as object))
  const response = await app.request('/', { method: 'POST' })

  return { status: response.status, text: await response.text() }
}

const expected = (code: string, reason?: string) => ({
  error: { code, message: 'Operação indisponível.', ...(reason ? { details: { reason } } : {}) },
})
const catalog = () => readPersonalCapy({ kind: 'capy-captains', revision }, connection)

const cases = [
  [401, 409, 'agent_unauthorized', 'key_refused'],
  [403, 409, 'agent_unauthorized', 'no_access'],
  [404, 409, 'agent_unauthorized', 'captain_gone'],
  [429, 503, 'bridge_temporary', 'rate_limited'],
  [500, 503, 'bridge_temporary', 'unreachable'],
  [400, 503, 'bridge_temporary', undefined],
] as const

for (const [sent, status, code, reason] of cases)
  test(`Capy ${sent} keeps ${code} ${status} and says only ${reason}`, async () => {
    const hosts = provider(
      () => new Response(JSON.stringify({ error: { message: leak, key } }), { status: sent }),
    )
    const answer = await reply(catalog)

    expect(answer.status).toBe(status)
    expect(JSON.parse(answer.text)).toEqual(expected(code, reason))
    expect(answer.text).not.toMatch(/private words|capy_|fictitious/u)
    expect([...hosts]).toEqual(['https://api.capy.ai'])
  })

test('a network failure and an unreadable answer are unreachable, without their text', async () => {
  for (const answer of [
    () => Promise.reject(new Error(leak)),
    () => new Response(leak),
    () => Response.json({ items: leak }),
  ]) {
    provider(answer)
    const result = await reply(catalog)

    expect(result.status).toBe(503)
    expect(JSON.parse(result.text)).toEqual(expected('bridge_temporary', 'unreachable'))
  }
})

test('a missing or replaced connection is connection_changed, for reads and links', async () => {
  const runs = [
    () => readPersonalCapy(history, async () => null),
    () => readPersonalCapy(history, async () => ({ open: () => key, revision: 'b'.repeat(64) })),
    () => runCapyLinks({ kind: 'capy-sources', revision }, async () => null),
  ]

  for (const run of runs)
    expect(JSON.parse((await reply(run)).text)).toEqual(
      expected('agent_unauthorized', 'connection_changed'),
    )
})

test('a connection replaced while a read is in flight drops its answer', async () => {
  let current = revision
  const result = await reply(() =>
    readPersonalCapy(
      history,
      async () => ({ open: () => key, revision: current }),
      async (path) => {
        if (!path.includes('/messages?')) return captain
        current = 'b'.repeat(64)

        return {
          items: [{ id: 'id_fiction', source: 'assistant', text: 'private words' }],
          cursor: null,
          beforeCursor: null,
        }
      },
    ),
  )

  expect(JSON.parse(result.text)).toEqual(expected('agent_unauthorized', 'connection_changed'))
})

test('a moved Captain is captain_gone', async () => {
  const result = await reply(() =>
    readPersonalCapy(history, connection, async () => ({ ...captain, projectId: 'elsewhere' })),
  )

  expect(JSON.parse(result.text)).toEqual(expected('agent_unauthorized', 'captain_gone'))
})

test('only a listed reason leaves the server, and nothing else from details', async () => {
  const thrown = (details: object) =>
    reply(async () => {
      throw new AppError(409, 'agent_unauthorized', leak, details)
    })

  expect(JSON.parse((await thrown({ reason: 'no_access', body: leak })).text)).toEqual(
    expected('agent_unauthorized', 'no_access'),
  )
  expect(JSON.parse((await thrown({ reason: leak })).text)).toEqual(expected('agent_unauthorized'))
})
