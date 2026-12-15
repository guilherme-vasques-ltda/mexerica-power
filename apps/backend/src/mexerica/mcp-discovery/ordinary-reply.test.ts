import { expect, test } from 'bun:test'

import { readOrdinaryReply, safeOrdinaryResult } from './ordinary-reply'

const message = (id: number, result: unknown) => ({ jsonrpc: '2.0', id, result })
const text = (value: string) => ({ type: 'text' as const, text: value })

test('reads only the matching SSE reply and closes without invoking a server request', async () => {
  let closed = false
  const stream = new ReadableStream({
    start(controller) {
      const frames = [
        { jsonrpc: '2.0', id: 2, method: 'sampling/createMessage' },
        message(3, { content: [text('other reply')] }),
        message(2, { content: [text('requested reply')] }),
      ]

      controller.enqueue(
        new TextEncoder().encode(
          frames.map((frame) => `data: ${JSON.stringify(frame)}\r\n\r\n`).join(''),
        ),
      )
    },
    cancel() {
      closed = true
    },
  })

  const received = await readOrdinaryReply(
    new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
    2,
  )

  expect(received).toEqual({ content: [text('requested reply')] })
  expect(closed).toBe(true)
})

test('size, unrelated ids, challenge and duplicate JSON all fail without returning upstream details', async () => {
  for (const response of [
    new Response('private challenge', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer private' },
    }),
    Response.json(message(1, { content: [text('x'.repeat(513 * 1024))] })),
    Response.json(message(2, { content: [text('unrelated')] })),
    new Response('{"jsonrpc":"2.0","id":1,"id":2,"result":{}}', {
      headers: { 'content-type': 'application/json' },
    }),
  ]) {
    await expect(readOrdinaryReply(response, 1)).rejects.toThrow('Remote MCP request failed')
  }
})

test('the reader enforces its deadline and closes a stream even without an upstream abort', async () => {
  let closed = false
  let fallback: ReturnType<typeof setTimeout>
  const stream = new ReadableStream({
    start(controller) {
      fallback = setTimeout(() => controller.close(), 100)
    },
    cancel() {
      clearTimeout(fallback)
      closed = true
    },
  })

  await expect(
    readOrdinaryReply(
      new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
      7,
      AbortSignal.timeout(10),
    ),
  ).rejects.toThrow('Remote MCP request failed')
  expect(closed).toBe(true)
})

test('reflecting a protected value across blocks fails closed; ordinary output strips metadata', () => {
  expect(
    safeOrdinaryResult({ content: [text('fixture-'), text('protected')], hidden: 'unused' }, [
      'fixture-protected',
    ]),
  ).toBeUndefined()
  expect(
    safeOrdinaryResult({ content: [text('out')], structuredContent: { password: 'value' } }, []),
  ).toBeUndefined()
  expect(
    safeOrdinaryResult(
      {
        content: [text('out')],
        structuredContent: { rows: [1, 2] },
        _meta: { private: 'fixture' },
      },
      [],
    ),
  ).toEqual({ content: [text('out')], structuredContent: { rows: [1, 2] } })
})
