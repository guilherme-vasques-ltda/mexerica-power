// A real server drops the connection at many points of its answer; the Agent must be told.
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import net from 'node:net'

import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { errorHandler } from '@/lib/errors'
import { pinnedRequest } from '@/lib/net/safe-outbound'
import { useDb } from '@/lib/test/doubles/db'
import { useNoBotPacks } from '@/lib/test/no-bot-packs'
import { readOrdinaryReply } from '@/mexerica/mcp-discovery/ordinary-reply'
import { outsideOutputBlocks } from '@/mexerica/outside-content'

import { guardCutReply } from './mcp-cut-stream'

type Transport = 'json' | 'sse'
type Framing = 'length' | 'chunked' | 'close'
type Reply = { transport: Transport; framing: Framing; body: Buffer; cut?: number; rst?: boolean }

const TRANSPORTS: Transport[] = ['json', 'sse']
const FRAMINGS: Framing[] = ['length', 'chunked', 'close']
const CALL = JSON.stringify({
  jsonrpc: '2.0',
  id: 7,
  method: 'tools/call',
  params: { name: 'send_message' },
})

let reply: Reply
let calls = 0

/** Sends the reply's first `cut` bytes, as the framing would, then drops the connection. */
const upstream = net.createServer((socket) => {
  socket.on('error', () => {})
  socket.once('data', () => {
    calls++
    const { transport, framing, body, cut, rst } = reply
    const part = body.subarray(0, cut ?? body.length)
    const type = transport === 'sse' ? 'text/event-stream' : 'application/json'
    const head = [`HTTP/1.1 200 OK`, `content-type: ${type}`, 'connection: close']
    const out: (string | Buffer)[] = []

    if (framing === 'length') head.push(`content-length: ${String(body.length)}`)
    if (framing === 'chunked') {
      head.push('transfer-encoding: chunked')
      if (part.length) out.push(`${part.length.toString(16)}\r\n`, part, '\r\n')
      if (cut === undefined) out.push('0\r\n\r\n')
    } else out.push(part)
    socket.write(
      Buffer.concat([`${head.join('\r\n')}\r\n\r\n`, ...out].map((one) => Buffer.from(one))),
      () => setTimeout(() => (rst ? socket.resetAndDestroy() : socket.end()), 5),
    )
  })
})

await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
afterAll(() => {
  upstream.close()
})

const dial = () =>
  pinnedRequest({
    url: new URL(`http://127.0.0.1:${String((upstream.address() as net.AddressInfo).port)}/`),
    method: 'POST',
    headers: new Headers(),
    body: CALL,
    target: { hostname: '127.0.0.1', address: '127.0.0.1', family: 4 },
  })

const serverId = new ObjectId()
const server = {
  _id: serverId,
  teamId: 'team-1',
  name: 'orders',
  url: 'https://mcp.example.com/mcp',
}

useDb({
  db: () => ({
    collection: () => ({
      findOne: async (filter: Record<string, unknown>) =>
        String(filter._id) === serverId.toHexString() ? { ...server, headers: [] } : null,
    }),
  }),
})
useNoBotPacks()

const app = new Hono()
const handler = createTeamMcpProxyHandler({
  fetch: dial,
  getAccess: async () => ({ mcpServerIds: [serverId.toHexString()] }) as never,
})

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, 'team-1')
  c.set('userId' as never, 'user-1')
  c.set('agent' as never, { userId: 'user-1', sessionId: 'conv-1' })
  await next()
})
app.post('/:serverId', handler)

const paths = {
  'team server': async () =>
    await app.request(`/${serverId.toHexString()}`, {
      method: 'POST',
      headers: { 'Accept-Language': 'pt-BR' },
      body: CALL,
    }),
  'official connector': async () =>
    await guardCutReply(await dial(), { id: 7, app: { appName: 'Orders' }, locale: 'pt-BR' }),
}

const message = (n: number) =>
  JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    result: { content: [{ type: 'text', text: `pedido ${'ção 🍊 linha\n'.repeat(n + 1)}fim` }] },
  })
const NOTICE = 'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n'
const bodyOf = (transport: Transport, n: number) =>
  Buffer.from(transport === 'json' ? message(n) : `${n % 2 ? NOTICE : ''}data: ${message(n)}\n\n`)

/** The answers to this call that the MCP client would read. */
function answers(text: string, transport: Transport) {
  const payloads =
    transport === 'json'
      ? [text]
      : text
          .split('\n\n')
          .filter((event) => event.startsWith('data:'))
          .map((event) => event.slice(5))

  return payloads
    .map((one) => {
      try {
        return JSON.parse(one) as { id?: number; result?: { isError?: boolean } }
      } catch {
        return undefined
      }
    })
    .filter((one) => one?.id === 7)
}

/** A team server's JSON result already carried the outside-data block; all else is passed as sent. */
function asBefore(path: string, transport: Transport, body: Buffer) {
  const text = body.toString('utf8')

  if (path !== 'team server' || transport !== 'json') return text
  const sent = JSON.parse(text) as { result: { content: unknown[] } }

  sent.result.content.unshift(...outsideOutputBlocks())

  return JSON.stringify(sent)
}

beforeEach(() => {
  calls = 0
})

for (const [path, send] of Object.entries(paths)) {
  describe(path, () => {
    for (const transport of TRANSPORTS) {
      for (const framing of FRAMINGS) {
        test(`${transport}/${framing}: 20 cuts are all reported, none repeated`, async () => {
          const body = bodyOf(transport, 3)
          // The last point still loses the JSON's closing brace.
          const last = body.length - (transport === 'sse' ? 3 : 1)

          for (let point = 0; point < 20; point++) {
            const cut = Math.round((last * point) / 19)

            reply = { transport, framing, body, cut, rst: point % 2 === 1 }
            const text = await (await send()).text()
            const got = answers(text, transport)

            expect({ cut, answers: got.length }).toEqual({ cut, answers: 1 })
            expect(got[0]?.result?.isError).toBe(true)
            expect(text).toContain('veio incompleta')
            expect(text).toContain('do not repeat it')
            expect(text).toContain('\\"retryable\\": false')
          }
          expect(calls).toBe(20)
        })

        test(`${transport}/${framing}: 20 whole answers are unchanged`, async () => {
          for (let n = 0; n < 20; n++) {
            const body = bodyOf(transport, n)

            reply = { transport, framing, body }
            expect(await (await send()).text()).toBe(asBefore(path, transport, body))
          }
          expect(calls).toBe(20)
        })
      }
    }

    test('a stream the server numbers and closes early is left for the client to resume', async () => {
      const body = Buffer.from('id: 1\nretry: 10\ndata: \n\n')

      reply = { transport: 'sse', framing: 'chunked', body }
      expect(await (await send()).text()).toBe(body.toString('utf8'))
    })
  })
}

test('the catalog reader tells a cut answer apart', async () => {
  for (const transport of TRANSPORTS) {
    const body = bodyOf(transport, 3)

    for (const cut of [0, 20, body.length - 3]) {
      reply = { transport, framing: 'close', body, cut }
      await expect(readOrdinaryReply(await dial(), 7)).rejects.toMatchObject({
        name: 'CutReplyError',
      })
    }
  }
})
