// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Buffering a whole response and then measuring it means any sender who can
// attach a large file has already allocated it on the worker handling their
// webhook. The cap has to bite during the read.
import { describe, expect, spyOn, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useFileTransferService } from '@/lib/test/doubles/file-transfer-service'

import { ingestInboundFiles, readBoundedBody, renderInboundFileInstruction } from './inbound-files'

const insertedDocs: Record<string, unknown>[] = []

useDb({
  db: () => ({
    collection: () => ({
      findOne: async () => null,
      insertOne: async (doc: Record<string, unknown>) => {
        insertedDocs.push(doc)

        return { insertedId: doc._id }
      },
    }),
  }),
})

useFileTransferService({
  createTransfer: () =>
    Promise.resolve({
      groupId: 'example',
      files: [{ uploadUrl: 'https://storage.test/upload' }],
    }),
  finalizeTransfer: () => Promise.resolve({ files: [{ fileName: 'sample.bin', status: 'ready' }] }),
})

test('ingests the exact attachment bytes', async () => {
  const bytes = Buffer.from([0, 1, 2, 3, 0]).subarray(1, 4)

  using upload = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
  const result = await ingestInboundFiles({
    teamId: '000000000000000000000001',
    userId: 'user',
    sessionId: 'session',
    files: [{ fileName: 'sample.bin', contentType: 'application/octet-stream', bytes }],
  })

  expect(result).toEqual({ groupId: 'example', fileNames: ['sample.bin'] })
  expect(upload).toHaveBeenCalledTimes(1)
  const [url, request] = upload.mock.calls[0]!

  expect(url).toBe('https://storage.test/upload')
  expect(request?.method).toBe('PUT')
  expect(new Headers(request?.headers).get('content-type')).toBe('application/octet-stream')
  const body = new Uint8Array(await new Response(request?.body).arrayBuffer())

  expect(body.byteLength).toBe(3)
  expect(body).toEqual(new Uint8Array([1, 2, 3]))
})

test('extracts inbound document text directly and includes it in the turn instruction', async () => {
  insertedDocs.length = 0
  using _upload = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
  const result = await ingestInboundFiles({
    teamId: '000000000000000000000001',
    userId: 'user',
    sessionId: 'session',
    files: [
      {
        fileName: 'sample.bin',
        contentType: 'text/plain',
        bytes: Buffer.from('Relatório de vendas: R$ 500,00'),
      },
    ],
  })

  expect(result?.docSummaries).toHaveLength(1)
  expect(result?.docSummaries?.[0]?.status).toBe('ok')
  const instruction = renderInboundFileInstruction(result!)

  expect(instruction).toContain('Relatório de vendas: R$ 500,00')
  expect(instruction).toContain('read_document')
  expect(insertedDocs).toHaveLength(1)
})

function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    }),
    { headers },
  )
}

describe('readBoundedBody', () => {
  test('returns the body when it fits', async () => {
    const bytes = await readBoundedBody(streamed([new Uint8Array([1, 2, 3])]), 10)

    expect(bytes).toEqual(new Uint8Array([1, 2, 3]))
  })

  test('joins chunks in order', async () => {
    const bytes = await readBoundedBody(
      streamed([new Uint8Array([1, 2]), new Uint8Array([3]), new Uint8Array([4, 5])]),
      10,
    )

    expect(bytes).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
  })

  test('refuses a declared Content-Length over the cap, whatever the body says', async () => {
    // The body here would have fitted; the declaration alone is enough to
    // refuse, so an oversized file is rejected before any of it is held.
    const response = streamed([new Uint8Array(4)], { 'content-length': '999' })

    expect(await readBoundedBody(response, 10)).toBeNull()
  })

  test('stops mid-stream once the cap is passed, rather than after', async () => {
    // Each chunk is under the cap; only their sum crosses it, so a check that
    // only ran at the end would have held all of them first.
    const bytes = await readBoundedBody(streamed([new Uint8Array(6), new Uint8Array(6)]), 10)

    expect(bytes).toBeNull()
  })

  test('an empty body is not a file', async () => {
    expect(await readBoundedBody(streamed([]), 10)).toBeNull()
  })
})
