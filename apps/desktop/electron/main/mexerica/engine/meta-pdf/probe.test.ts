import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'

import { createMetaPdfConnection } from './connection.ts'
import { createMetaPdfProbe } from './probe.ts'
import { createMetaPdfService } from './request.ts'

import type { MetaPdfContext } from './request.ts'

const start = Date.UTC(2026, 11, 21)
const key = 'synthetic-testing-key-only'

async function fromFixture(blob: string) {
  const pdf = await PDFDocument.load(Buffer.from(blob.split(',')[1], 'base64'))
  const contents = pdf.getPage(0).node.Contents()

  assert.ok(contents instanceof PDFArray)
  const stream = contents.lookup(0)

  assert.ok(stream instanceof PDFRawStream)
  const commands = Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
  const code = /<([\da-f]+)> Tj/iu.exec(commands)?.[1]

  assert.ok(code)

  return Buffer.from(code, 'hex').toString('ascii')
}

async function setup(valid = true) {
  const stored = new Map<string, string>()
  const connection = createMetaPdfConnection({
    available: () => true,
    store: {
      get: async (id) => stored.get(id) ?? null,
      set: async (id, value) => void stored.set(id, value),
      delete: async (id) => void stored.delete(id),
    },
  })
  let time = start
  let authorized = true
  let calls = 0

  const context: MetaPdfContext = {
    server: 'https://example.invalid',
    userId: 'reader',
    teamId: 'team',
    turnId: 'turn',
    conversationId: 'window',
    sessionEpoch: 'page',
    signal: new AbortController().signal,
    check: () => null,
    async authorize() {
      assert.ok(authorized)
    },
  }
  const transport: typeof fetch = async (url, init) => {
    calls++
    assert.equal(String(url), 'https://api.meta.ai/v1/responses')
    const body = JSON.parse(String(init?.body))
    const [message] = body.input
    const [text, pdf] = message.content
    const mark = await fromFixture(String(pdf.file_data))

    assert.equal(body.store, false)
    assert.equal(body.input.length, 1)
    assert.equal(message.content.length, 2)
    assert.equal(text.text.includes(mark), false)
    assert.equal(body.previous_response_id, undefined)

    return Response.json({
      model: body.model,
      status: 'completed',
      output: [
        {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({ answer: valid ? mark : 'wrong', sources: [] }),
            },
          ],
        },
      ],
    })
  }
  const now = () => time
  const probe = createMetaPdfProbe({ connection, transport, now })
  const service = createMetaPdfService({ connection, transport, now, access: probe.access })
  const registered = await connection.connect(
    context,
    { key, payerLabel: 'Sample' },
    async () => true,
  )

  return {
    probe,
    service,
    context,
    registered,
    connection,
    calls: () => calls,
    dropAuthorization: () => {
      authorized = false
    },
    advance: (ms: number) => {
      time += ms
    },
  }
}

test('a saved key is insufficient; only a separately approved challenge answer grants expiring access', async () => {
  const { probe, service, context, calls, advance } = await setup()

  assert.equal(await service.available(context, 2_000_000), null)
  await assert.rejects(
    probe.test(context, async () => false),
    { code: 'consent_required' },
  )
  assert.equal(calls(), 0)
  const tested = await probe.test(context, async (quote) => {
    assert.equal(quote.model, 'muse-spark-1.3')
    assert.equal(quote.payerLabel, 'Sample')
    assert.equal(quote.maxUsdMicros, 1_315_072)
    assert.equal(calls(), 0)

    return true
  })

  assert.equal(calls(), 1)
  assert.deepEqual(await service.available(context, 2_000_000), tested)
  assert.equal(await service.available({ ...context, sessionEpoch: 'elsewhere' }, 2_000_000), null)
  advance(30 * 60_000)
  assert.equal(await service.available(context, 2_000_000), null)
})

test('a successful HTTP response without the printed answer never proves access', async () => {
  const { probe, service, context, calls } = await setup(false)

  await assert.rejects(
    probe.test(context, async () => true),
    { code: 'unavailable' },
  )
  assert.equal(calls(), 1)
  assert.equal(await service.available(context, 2_000_000), null)
})

test('lost membership or rotated credentials during the test confirmation send no sample', async () => {
  const lost = await setup()

  await assert.rejects(
    lost.probe.test(lost.context, async () => {
      lost.dropAuthorization()

      return true
    }),
  )
  assert.equal(lost.calls(), 0)
  const changed = await setup()

  await assert.rejects(
    changed.probe.test(changed.context, async () => {
      await changed.connection.revoke(changed.context, changed.registered.revision)

      return true
    }),
  )
  assert.equal(changed.calls(), 0)
})
