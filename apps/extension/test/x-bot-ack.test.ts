// The extension's side of the @mexericabot answer: what it sends after a save, and that it only asks
// a server that announces the answer (MEP-1071).
import { afterEach, describe, expect, test } from 'bun:test'

import { MexericaClient } from '../src/api/mexerica-client'
import { xBotAckRequest } from '../src/shared/x-mentions'

import type { XMentionPayload } from '../src/shared/x-mentions'

const TEAM = '64b5f1c2e4b0a1d2c3e4f511'
const payload: XMentionPayload = {
  replyText: '@mexericabot salva isso',
  ask: 'salva isso',
  pageUrl: 'https://x.com/ana/status/1870000000000000001',
  posts: [
    { authorHandle: '@bia', text: 'Antes', url: 'https://x.com/bia/status/1' },
    { authorHandle: '@ana', text: 'O post', url: 'https://x.com/ana/status/1870000000000000001' },
  ],
  capturedAt: 1,
}
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

describe('xBotAckRequest', () => {
  test('names the post replied to and what the person typed', () => {
    expect(xBotAckRequest(payload, TEAM, 'sess-1', 'pt-BR')).toEqual({
      teamId: TEAM,
      sessionId: 'sess-1',
      postUrl: 'https://x.com/ana/status/1870000000000000001',
      replyText: '@mexericabot salva isso',
      locale: 'pt-BR',
    })
  })

  test('asks nothing without a post link or a target', () => {
    expect(
      xBotAckRequest({ ...payload, posts: [{ authorHandle: '@a', text: 'x' }] }, TEAM, 's', 'en'),
    ).toBeNull()
    expect(xBotAckRequest(payload, '', 's', 'en')).toBeNull()
  })
})

describe('MexericaClient X bot calls', () => {
  test('reads the announcement and posts the request to the server routes', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []

    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })

      return new Response(
        JSON.stringify(
          url.endsWith('/capabilities') ? { xBotAcks: true } : { status: 'scheduled' },
        ),
        {
          status: url.endsWith('/capabilities') ? 200 : 202,
          headers: { 'content-type': 'application/json' },
        },
      )
    }) as typeof fetch
    const client = new MexericaClient('https://api.example/', 'tok', 'pt-BR')
    const body = xBotAckRequest(payload, TEAM, 'sess-1', 'pt-BR')!

    expect(await client.xBotAcksAvailable()).toBe(true)
    await client.requestXBotAck(body)
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.example/mexerica/x-bot/capabilities',
      'https://api.example/mexerica/x-bot/acks',
    ])
    expect(calls[1]!.init?.method).toBe('POST')
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual(body)
  })

  test('an older server without the route reads as off', async () => {
    globalThis.fetch = (async () => new Response('{}', { status: 404 })) as unknown as typeof fetch
    const client = new MexericaClient('https://api.example', 'tok')

    expect(client.xBotAcksAvailable()).rejects.toMatchObject({ status: 404 })
  })

  test('a server with the answer off announces nothing', async () => {
    globalThis.fetch = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch

    expect(await new MexericaClient('https://api.example', 'tok').xBotAcksAvailable()).toBe(false)
  })
})

describe('MexericaClient X account link', () => {
  test('reads, starts and removes the link on the server routes', async () => {
    const calls: { url: string; method: string }[] = []

    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'

      calls.push({ url, method })
      const body =
        method === 'POST'
          ? { startUrl: 'https://api.example/mexerica/x-bot/link/start?ticket=t' }
          : method === 'GET'
            ? { linked: true, username: 'ana' }
            : { ok: true }

      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch
    const client = new MexericaClient('https://api.example', 'tok')

    expect(await client.xAccountLink()).toEqual({ linked: true, username: 'ana' })
    expect(await client.startXAccountLink()).toBe(
      'https://api.example/mexerica/x-bot/link/start?ticket=t',
    )
    await client.unlinkXAccount()
    expect(calls).toEqual([
      { url: 'https://api.example/mexerica/x-bot/link', method: 'GET' },
      { url: 'https://api.example/mexerica/x-bot/link', method: 'POST' },
      { url: 'https://api.example/mexerica/x-bot/link', method: 'DELETE' },
    ])
  })
})
