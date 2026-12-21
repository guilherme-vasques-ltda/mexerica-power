import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'

import type { IpcMainInvokeEvent } from 'electron'

test('simulated preload to IPC to real engine', async (t) => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 11, 21))
  const teamId = 'a'.repeat(24)
  const owner = new EventEmitter()
  const frame = {}
  const event = {
    sender: Object.assign(owner, { isDestroyed: () => false, mainFrame: frame }),
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent
  const items = new Map<string, string>()
  const signal = new AbortController().signal
  let member = true
  const selection = { pages: 1 }
  let calls = 0
  let dropAfterSend = false
  let confirmTest = false
  const fakeFetch = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string | URL | Request, init?: RequestInit) => {
      calls++
      const body = JSON.parse(String(init?.body))

      assert.equal(body.store, false)
      assert.equal(body.input.length, 1)
      const pdfPart = body.input[0].content[1]
      let answer = 'Synthetic answer'

      if (calls === 1) {
        const pdf = await PDFDocument.load(Buffer.from(pdfPart.file_data.split(',')[1], 'base64'))
        const content = pdf.getPage(0).node.Contents()

        assert.ok(content instanceof PDFArray)
        const stream = content.lookup(0)

        assert.ok(stream instanceof PDFRawStream)
        const code = /<([\da-f]+)> Tj/iu.exec(
          Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii'),
        )?.[1]

        assert.ok(code)
        answer = Buffer.from(code, 'hex').toString('ascii')
      }
      if (dropAfterSend) member = false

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
                text: JSON.stringify({
                  answer,
                  sources: [{ page: 1, kind: 'text', excerpt: 'Synthetic source' }],
                }),
              },
            ],
          },
        ],
      })
    },
  )
  const mods = [
    mock.module('../account-request.ts', {
      namedExports: {
        stillCurrent: (account: { signal: AbortSignal }) => account.signal.throwIfAborted(),
      },
    }),
    mock.module('./app-window.ts', {
      namedExports: { engineWindow: (e: IpcMainInvokeEvent) => e.senderFrame === frame },
    }),
    mock.module('../agent/http.ts', {
      namedExports: {
        agentAccount: async () => ({
          api: 'https://example.invalid',
          userId: 'reader',
          signal,
          epoch: 1,
        }),
        callJson: async () => (member ? { id: teamId, role: 'VIEWER' } : null),
      },
    }),
    mock.module('../auth/token-store.ts', {
      namedExports: {
        secureStorageEnabled: () => true,
        keychainFor: () => ({
          get: async (id: string) => items.get(id) ?? null,
          set: async (id: string, v: string) => void items.set(id, v),
          delete: async (id: string) => void items.delete(id),
        }),
      },
    }),
    mock.module('./meta-pdf-dialogs.ts', {
      namedExports: {
        confirmMetaPdfConnection: async () => true,
        confirmMetaPdfTest: async () => confirmTest,
        confirmMetaPdfSend: async () => true,
      },
    }),
    mock.module('./meta-pdf-local.ts', {
      namedExports: {
        pickMetaPdf: async () => {
          const doc = await PDFDocument.create()

          for (let i = 0; i < selection.pages; i++) doc.addPage()
          const bytes = await doc.save()

          return {
            id: 'synthetic',
            name: 'Synthetic.pdf',
            version: 'v1',
            range: {
              kind: 'pdf',
              firstPage: 1,
              lastPage: selection.pages,
              pageCount: selection.pages,
            },
            size: bytes.length,
            check: () => null,
            open: () =>
              new ReadableStream({
                start(c) {
                  c.enqueue(bytes)
                  c.close()
                },
              }),
          }
        },
      },
    }),
  ]

  t.after(() => mods.forEach((m) => m.restore()))
  const { metaPdfChannels: channels } = await import('./meta-pdf-channels.ts')
  const electron = mock.module('electron', {
    namedExports: {
      ipcRenderer: {
        invoke: (channel: keyof typeof channels, value: unknown) => channels[channel](event, value),
      },
    },
  })

  t.after(() => electron.restore())
  const { metaPdfApi: host } = await import('./meta-pdf-preload.ts')
  const connected = await host.connect({
    teamId,
    key: 'synthetic-testing-key-only',
    payerLabel: 'Synthetic payer',
  })

  assert.equal(connected.ok, true)
  assert.equal(await host.available(teamId), null)
  assert.deepEqual(await host.test(teamId), { ok: false, issue: 'consent_required' })
  assert.equal(calls, 0)
  confirmTest = true
  const proof = await host.test(teamId)

  assert.equal(proof.ok, true)
  assert.ok(await host.available(teamId))
  for (const pages of [50, 51, 100]) {
    selection.pages = pages
    const offer = await host.preview({ teamId, question: 'Summarize synthetic document' })

    assert.equal(offer.ok, true)
    assert.deepEqual(offer.value.coverage, { pages, textThrough: pages, visualThrough: 50 })
    await host.discard({ teamId, approvalId: offer.value.approvalId })
  }
  selection.pages = 101
  assert.deepEqual(await host.preview({ teamId, question: 'Summarize synthetic document' }), {
    ok: false,
    issue: 'page_limit',
  })
  assert.equal(calls, 1)
  selection.pages = 1
  const offer = await host.preview({ teamId, question: 'Summarize synthetic document' })

  assert.equal(offer.ok, true)
  assert.equal(offer.value.destination.payerLabel, 'Synthetic payer')
  const result = await host.run({ teamId, approvalId: offer.value.approvalId })

  assert.equal(result.ok, true)
  assert.equal(result.value.sources[0].verification, 'unverified')
  assert.equal(calls, 2)
  assert.equal((await host.run({ teamId, approvalId: offer.value.approvalId })).ok, false)
  assert.equal(calls, 2)
  const next = await host.preview({ teamId, question: 'Again' })

  assert.equal(next.ok, true)
  dropAfterSend = true
  assert.deepEqual(await host.run({ teamId, approvalId: next.value.approvalId }), {
    ok: false,
    issue: 'delivery_unknown',
  })
  assert.equal(calls, 3)
  member = true
  const connection = await host.connection(teamId)

  assert.equal(connection.status, 'configured')
  assert.equal((await host.revoke({ teamId, revision: connection.revision })).ok, true)
  assert.equal(await host.available(teamId), null)
  assert.equal(items.size, 0)
  assert.equal(fakeFetch.mock.callCount(), 3)
})
