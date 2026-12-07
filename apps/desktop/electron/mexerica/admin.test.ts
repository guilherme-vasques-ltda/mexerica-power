import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { parseAtlasError } from '../../src/api/errors.ts'
import { buildAtlasError } from '../atlas/error.ts'

/** As in agent/http.ts: the message carries the code across IPC, for parseAtlasError. */
class AtlasHttpError extends Error {
  readonly status: number

  constructor(message: string, status: number, code?: string) {
    super(buildAtlasError(message, code).message)
    this.status = status
  }
}

const account = {
  api: 'https://server.test',
  token: 'nus_token;=x',
  signal: new AbortController().signal,
}

mock.module('../agent/http.ts', {
  namedExports: { agentAccount: async () => account, AtlasHttpError },
})

const sent: { url: string; headers: Record<string, string> }[] = []
let answer: () => Response = () => Response.json({})

globalThis.fetch = (async (url: string, init: RequestInit) => {
  sent.push({ url, headers: init.headers as Record<string, string> })

  return answer()
}) as typeof fetch

const { adminChannels, readAdmin } = await import('./admin.ts')

test('the session goes as the cookie the admin routes read, never as a header the renderer sees', async () => {
  sent.length = 0
  answer = () => Response.json({ userId: 'u' })

  assert.equal(await readAdmin({ kind: 'session' }), true)
  assert.equal(sent[0]!.url, 'https://server.test/admin/session')
  assert.equal(sent[0]!.headers.cookie, `nuphos_token=${encodeURIComponent(account.token)}`)
  assert.equal(sent[0]!.headers.authorization, undefined)
})

test('a person outside the admin team, an old server or no connection is not an admin', async () => {
  for (const status of [401, 403, 404]) {
    answer = () => Response.json({ error: { code: 'forbidden', message: 'no' } }, { status })
    assert.equal(await readAdmin({ kind: 'session' }), false)
  }
  answer = () => {
    throw new TypeError('fetch failed')
  }
  assert.equal(await readAdmin({ kind: 'session' }), false)
})

test('a figure is parsed, and a refusal keeps its code for the screen', async () => {
  answer = () => Response.json({ people: { day: 2 }, bots: {} })
  assert.deepEqual(((await readAdmin({ kind: 'summary' })) as { people: unknown }).people, {
    day: 2,
    week: 0,
    month: 0,
  })
  answer = () =>
    Response.json({ error: { code: 'not_found', message: 'Not Found' } }, { status: 404 })
  await assert.rejects(readAdmin({ kind: 'summary' }), (error: unknown) => {
    assert.equal(parseAtlasError(error).code, 'not_found')

    return true
  })
})

test('the channel refuses a read it does not know before anything is sent', async () => {
  sent.length = 0
  await assert.rejects(adminChannels['mexerica:admin'](null, { kind: 'person', userId: '../x' }))
  await assert.rejects(adminChannels['mexerica:admin'](null, { kind: 'conversation' } as never))
  assert.equal(sent.length, 0)
})
