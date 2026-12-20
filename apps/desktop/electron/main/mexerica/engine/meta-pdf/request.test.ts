import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PDFDocument } from 'pdf-lib'

import { createMetaPdfConnection, metaPdfError } from './connection.ts'
import { createMetaPdfService } from './request.ts'

import type { MetaPdfAccessProof, MetaPdfContext, MetaPdfFile } from './request.ts'

const now = Date.UTC(2026, 11, 20, 20)
const model = 'muse-spark-1.3'
const key = 'test-only-document-key_01234567'
const scope = { server: 'https://example.invalid', userId: 'reader', teamId: 'team' }

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

async function file(pages: number, protectedPdf = false, marker = 'one'): Promise<MetaPdfFile> {
  const pdf = await PDFDocument.create()

  for (let page = 0; page < pages; page++) pdf.addPage()
  if (protectedPdf)
    pdf.context.trailerInfo.Encrypt = pdf.context.register(pdf.context.obj({ Filter: 'Standard' }))
  const bytes = Buffer.concat([await pdf.save(), Buffer.from(`\n%${marker}\n`)])

  return {
    id: 'pdf-1',
    name: 'Example.pdf',
    version: 'v1',
    range: { kind: 'pdf', firstPage: 1, lastPage: pages, pageCount: pages },
    size: bytes.length,
    check: () => null,
    open: () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      }),
  }
}

async function setup(beforeDelete?: () => Promise<void>) {
  const items = new Map<string, string>()
  const connection = createMetaPdfConnection({
    available: () => true,
    store: {
      get: async (id) => items.get(id) ?? null,
      set: async (id, value) => void items.set(id, value),
      async delete(id) {
        await beforeDelete?.()
        items.delete(id)
      },
    },
  })
  const abort = new AbortController()
  let authorize: (() => void) | undefined
  const context: MetaPdfContext = {
    ...scope,
    conversationId: 'chat',
    turnId: 'turn',
    sessionEpoch: 'session',
    async authorize() {
      authorize?.()
    },
    signal: abort.signal,
    check: () => null,
  }
  const registered = await connection.connect(
    context,
    { key, payerLabel: 'Document account' },
    async () => true,
  )

  assert.equal(registered.status, 'configured')
  let proof: MetaPdfAccessProof | null = {
    scope,
    model,
    operation: 'meta-pdf-inline',
    connectionRevision: registered.revision,
    payerId: 'billing-account',
    revision: 'proof-1',
    capUsdMicros: 2_000_000,
    expiresAt: now + 300_000,
  }
  let time = now
  const calls: { url: string; init?: RequestInit }[] = []
  const exampleReply = () =>
    Response.json({
      model,
      status: 'completed',
      output: [
        {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                answer: 'Example answer.',
                sources: [
                  { page: 1, kind: 'text', excerpt: 'Example quotation' },
                  { page: 51, kind: 'visual', excerpt: 'Outside visual coverage' },
                  { page: 101, kind: 'text', excerpt: 'Outside text coverage' },
                ],
              }),
            },
          ],
        },
      ],
    })
  let response: () => Response | Promise<Response> = exampleReply
  const service = createMetaPdfService({
    connection,
    now: () => time,
    access: async () => proof,
    transport: async (url, init) => {
      calls.push({ url: String(url), init })

      return response()
    },
  })
  const preview = (document: MetaPdfFile, capUsdMicros = 2_000_000) =>
    service.preview(context, { file: document, question: 'Summarize this PDF.', capUsdMicros })

  return {
    abort,
    calls,
    connection,
    context,
    items,
    exampleReply,
    preview,
    proof,
    registered,
    service,
    setProof: (next: MetaPdfAccessProof | null) => {
      proof = next
    },
    setAuthorize: (next: () => void) => {
      authorize = next
    },
    setResponse: (next: () => Response | Promise<Response>) => {
      response = next
    },
    setTime: (next: number) => {
      time = next
    },
  }
}

test('the document key stays in a local scope separate from other people, teams and servers', async () => {
  const { connection, context, items, registered } = await setup()

  assert.equal(items.size, 1)
  assert.equal(JSON.stringify(registered).includes(key), false)
  for (const target of [
    { ...context, teamId: 'other-team' },
    { ...context, userId: 'other-reader' },
    { ...context, server: 'https://other.example.invalid' },
  ]) {
    assert.deepEqual(await connection.read(target), { status: 'missing' })
    await assert.rejects(connection.revoke(target, registered.revision), { code: 'unavailable' })
  }
  await assert.rejects(
    connection.connect(context, { key, payerLabel: 'Other' }, async () => false),
    {
      code: 'consent_required',
    },
  )
  assert.deepEqual(await connection.read(context), registered)
  await connection.revoke(context, registered.revision)
  assert.equal(items.size, 0)
})

test('previews only documented coverage and rejects 101 pages before a request', async () => {
  const { preview, calls } = await setup()

  for (const pages of [50, 51, 100]) {
    const offer = await preview(await file(pages))

    assert.deepEqual(offer.coverage, { pages, textThrough: pages, visualThrough: 50 })
    assert.equal(offer.destination.model, model)
    assert.equal(offer.destination.payerLabel, 'Document account')
  }
  await assert.rejects(preview(await file(101)), { code: 'page_limit' })
  assert.equal(calls.length, 0)
})

test('no request uses an old credential while local deletion is still pending', async () => {
  const entered = deferred()
  const resume = deferred()
  const { calls, connection, context, preview, registered, service } = await setup(async () => {
    entered.resolve()
    await resume.promise
  })
  const offer = await preview(await file(1))
  const revocation = connection.revoke(context, registered.revision)

  await entered.promise
  try {
    assert.equal(await service.available(context, 2_000_000), null)
    await assert.rejects(
      service.run(context, offer.approvalId, async () => true),
      {
        code: 'unavailable',
      },
    )
    assert.equal(calls.length, 0)
  } finally {
    resume.resolve()
    await revocation
  }
})

test('rejects protected PDFs and rechecks the original page count against the preview', async () => {
  const { preview, calls } = await setup()

  await assert.rejects(preview(await file(1, true)), { code: 'protected_pdf' })
  await assert.rejects(
    preview({
      ...(await file(101)),
      range: { kind: 'pdf', firstPage: 1, lastPage: 100, pageCount: 100 },
    }),
    { code: 'page_limit' },
  )
  assert.equal(calls.length, 0)
})

test('does not offer or prepare when proof or budget is absent, stale or from another team', async () => {
  const { preview, service, context, calls, setProof, proof, setTime } = await setup()
  const document = await file(1)
  const ceiling = 1_315_072

  for (const insufficient of [
    null,
    { ...proof, expiresAt: now },
    { ...proof, connectionRevision: 'unrelated' },
    { ...proof, scope: { ...scope, teamId: 'other-team' } },
  ]) {
    setProof(insufficient)
    assert.equal(await service.available(context, 2_000_000), null)
    await assert.rejects(preview(document), { code: 'unavailable' })
  }
  setProof(proof)
  assert.equal(await service.available(context, 1), null)
  assert.equal((await service.available(context, 2_000_000))?.destination.provider, 'meta')
  assert.equal((await preview(document, ceiling)).maxUsdMicros, ceiling)
  await assert.rejects(preview(document, ceiling - 1), { code: 'cost_unverified' })
  setProof({ ...proof, capUsdMicros: ceiling - 1 })
  await assert.rejects(preview(document), { code: 'cost_unverified' })
  const reviewExpired = Date.UTC(2027, 0, 20)

  setProof({ ...proof, expiresAt: reviewExpired + 60_000 })
  setTime(reviewExpired)
  await assert.rejects(preview(document), { code: 'cost_unverified' })
  assert.equal(calls.length, 0)
})

test('revocation in the confirmation aborts and never sends on an old key', async () => {
  const { preview, service, context, calls, connection, registered } = await setup()
  const offer = await preview(await file(1))

  await assert.rejects(
    service.run(context, offer.approvalId, async (_review, signal) => {
      await connection.revoke(context, registered.revision)
      assert.equal(signal.aborted, true)

      return true
    }),
    { code: 'unavailable' },
  )
  assert.equal(calls.length, 0)
})

test('only the exact bytes reviewed can be submitted', async () => {
  const { preview, service, context, calls } = await setup()
  const original = await file(1)
  const replacement = await file(1, false, 'two')

  assert.equal(replacement.size, original.size)
  let open = original.open
  const offer = await preview({ ...original, open: (signal) => open(signal) })

  await assert.rejects(
    service.run(context, offer.approvalId, async () => {
      open = replacement.open

      return true
    }),
    { code: 'invalid_media' },
  )
  assert.equal(calls.length, 0)
})

test('only native confirmation can send once, with inline data, no history and unverified sources', async () => {
  const { preview, service, context, calls } = await setup()
  const offer = await preview(await file(51))
  const run = service.run(context, offer.approvalId, async (review) => {
    assert.deepEqual(review, offer)
    assert.equal(calls.length, 0)

    return true
  })

  await assert.rejects(
    service.run(context, offer.approvalId, async () => true),
    {
      code: 'consent_required',
    },
  )
  const result = await run

  assert.equal(calls.length, 1)
  const [{ url, init }] = calls
  const body = JSON.parse(String(init?.body))

  assert.equal(url, 'https://api.meta.ai/v1/responses')
  assert.equal(init?.redirect, 'error')
  assert.equal(init?.method, 'POST')
  assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${key}`)
  assert.equal(body.store, false)
  assert.equal(body.model, model)
  assert.equal(body.previous_response_id, undefined)
  assert.equal(body.tools, undefined)
  assert.equal(body.input.length, 1)
  assert.equal(body.input[0].content[0].text, offer.question)
  assert.match(body.input[0].content[1].file_data, /^data:application\/pdf;base64,JVBER/u)
  assert.equal(body.input[0].content[1].file_id, undefined)
  assert.equal(String(init?.body).includes(key), false)
  assert.deepEqual(result.sources, [
    { page: 1, kind: 'text', excerpt: 'Example quotation', verification: 'unverified' },
  ])
})

test('decline, another turn, changed access and expiry do not send', async () => {
  const { preview, service, context, calls, setProof, proof, setTime } = await setup()
  const document = await file(1)
  const offer = await preview(document)

  await assert.rejects(
    service.run({ ...context, turnId: 'other-turn' }, offer.approvalId, async () => true),
    { code: 'consent_required' },
  )
  await assert.rejects(
    service.run(context, offer.approvalId, async () => false),
    {
      code: 'consent_required',
    },
  )
  const changed = await preview(document)

  await assert.rejects(
    service.run(context, changed.approvalId, async () => {
      setProof({ ...proof, payerId: 'different-account' })

      return true
    }),
    { code: 'unavailable' },
  )
  setProof(proof)
  const expired = await preview(document)

  setTime(expired.expiresAt)
  await assert.rejects(
    service.run(context, expired.approvalId, async () => true),
    {
      code: 'consent_required',
    },
  )
  assert.equal(calls.length, 0)
})

test('an uncertain upstream error consumes the approval; cancellation never resends', async () => {
  const { preview, service, context, calls, setResponse, abort } = await setup()
  const document = await file(1)
  const offer = await preview(document)

  setResponse(() => {
    throw new Error('simulated transport reset')
  })
  await assert.rejects(
    service.run(context, offer.approvalId, async () => true),
    { code: 'delivery_unknown' },
  )
  await assert.rejects(
    service.run(context, offer.approvalId, async () => true),
    {
      code: 'consent_required',
    },
  )
  const next = await preview(document)

  await assert.rejects(
    service.run(context, next.approvalId, async () => {
      abort.abort()

      return true
    }),
    { code: 'cancelled' },
  )
  assert.equal(calls.length, 1)
})

test('a dispatched PDF reports delivery unknown on a failed reply, cancellation, expiry or revocation', async () => {
  const document = await file(1)

  for (const issue of ['http', 'cancel', 'expired', 'membership', 'credential'] as const) {
    const {
      preview,
      service,
      context,
      calls,
      abort,
      connection,
      registered,
      exampleReply,
      setTime,
      setAuthorize,
      setResponse,
    } = await setup()
    const offer = await preview(document)

    if (issue === 'http') setResponse(() => new Response(null, { status: 503 }))
    if (issue === 'cancel')
      setResponse(() => {
        abort.abort()

        return exampleReply()
      })
    if (issue === 'expired')
      setAuthorize(() => {
        if (calls.length) setTime(offer.expiresAt)
      })
    if (issue === 'membership')
      setAuthorize(() => {
        if (calls.length) throw metaPdfError('unavailable')
      })
    if (issue === 'credential')
      setResponse(async () => {
        await connection.revoke(context, registered.revision)

        return exampleReply()
      })

    await assert.rejects(
      service.run(context, offer.approvalId, async () => true),
      { code: 'delivery_unknown' },
      issue,
    )
    await assert.rejects(
      service.run(context, offer.approvalId, async () => true),
      { code: 'consent_required' },
      issue,
    )
    assert.equal(calls.length, 1, issue)
  }
})
