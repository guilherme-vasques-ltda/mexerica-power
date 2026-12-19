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

const opened: string[] = []

mock.module('../main/open-external.ts', {
  namedExports: { openExternal: async (url: string) => void opened.push(url) },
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

test('a screenshot reaches the screen only as a JPEG data URL', async () => {
  const id = '6b140ad20bb2753991bd2a6e'
  const jpeg = Uint8Array.from([0xff, 0xd8, 1, 0xff, 0xd9])

  answer = () => new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
  assert.equal(
    await adminChannels['mexerica:adminTicketImage'](null, id, 0),
    `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`,
  )
  answer = () =>
    new Response('<svg onload=alert(1)>', { headers: { 'content-type': 'image/jpeg' } })
  await assert.rejects(adminChannels['mexerica:adminTicketImage'](null, id, 0))
  sent.length = 0
  await assert.rejects(adminChannels['mexerica:adminTicketImage'](null, '../x', 0))
  await assert.rejects(adminChannels['mexerica:adminTicketImage'](null, id, 3))
  assert.equal(sent.length, 0)
})

test('a fix version goes only with resolved, and only as a version', async () => {
  const id = '6b140ad20bb2753991bd2a6e'

  sent.length = 0
  await assert.rejects(adminChannels['mexerica:adminTicketStatus'](null, id, 'in_review', '1.2.3'))
  await assert.rejects(adminChannels['mexerica:adminTicketStatus'](null, id, 'resolved', 'latest'))
  assert.equal(sent.length, 0)
})

test('the bot link opens only on the server, with the admin session asking for it', async () => {
  const good = 'https://server.test/mexerica/x-bot/connect/start?ticket=abc'

  sent.length = 0
  opened.length = 0
  answer = () => Response.json({ startUrl: good })
  await adminChannels['mexerica:adminXBotConnect']()
  assert.equal(sent[0]!.url, 'https://server.test/admin/mexerica/x-bot/connect-ticket')
  assert.equal(sent[0]!.headers.cookie, `nuphos_token=${encodeURIComponent(account.token)}`)
  assert.deepEqual(opened, [good])
  answer = () =>
    Response.json({ startUrl: 'https://evil.test/mexerica/x-bot/connect/start?ticket=a' })
  await assert.rejects(adminChannels['mexerica:adminXBotConnect']())
  answer = () => Response.json({ error: { code: 'forbidden', message: 'no' } }, { status: 403 })
  await assert.rejects(adminChannels['mexerica:adminXBotConnect']())
  assert.deepEqual(opened, [good])
})
