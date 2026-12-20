import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PDFDocument } from 'pdf-lib'

import type { IpcMainInvokeEvent } from 'electron'

test('the preload and main negotiate support before inspecting and staging a picked file', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'attachment-ipc-'))
  const file = path.join(root, 'fixture.pdf')
  const pdf = await PDFDocument.create()
  const frame = { url: 'app://./index.html' }
  const sender = Object.assign(new EventEmitter(), { mainFrame: frame })
  let event = { sender, senderFrame: frame } as IpcMainInvokeEvent
  let account = new AbortController()
  let offer: { mexericaResponsesAttachments?: number } = {}
  let allow = false
  const nativeConfirm = t.mock.fn(async () => allow)
  const receipt = { receipt: randomUUID(), expiresAt: Date.now() + 300_000 }
  const install = t.mock.fn()
  const stage = t.mock.fn(async () => receipt)
  const instanceId = `engine-${randomUUID()}`
  const model = 'gpt-6.3-astra'

  t.after(() => rm(root, { recursive: true, force: true }))
  pdf.addPage()
  await writeFile(file, await pdf.save())
  t.mock.module('../account-request.ts', {
    namedExports: {
      stillCurrent: ({ signal }: { signal: AbortSignal }) => signal.throwIfAborted(),
    },
  })
  t.mock.module('../consent.ts', { namedExports: { requireMainProcessConsent: nativeConfirm } })
  t.mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: async () => ({ signal: account.signal }),
      callJson: async () => offer,
    },
  })
  t.mock.module('../main/local-runtime/index.ts', {
    namedExports: {
      embeddedEngine: {
        installResponsesAttachments: install,
        attachmentIngress: {
          capability: async () => ({ count: 4, bytes: 25_000_000, audioMs: 1_200_000 }),
          stage,
        },
      },
    },
  })
  t.mock.module('electron', {
    namedExports: {
      BrowserWindow: { fromWebContents: () => ({}) },
      webUtils: { getPathForFile: () => file },
      ipcRenderer: {
        invoke: async (name: string, ...args: unknown[]) => {
          const { responsesAttachmentChannels } = await import('./responses-attachment-channels.ts')
          const handler = responsesAttachmentChannels[
            name as keyof typeof responsesAttachmentChannels
          ] as (sender: IpcMainInvokeEvent, ...values: unknown[]) => unknown

          return handler(event, ...args)
        },
      },
    },
  })
  const { responsesAttachmentApi: api } = await import('./responses-attachment-preload.ts')

  assert.equal(await api.mexericaResponsesAttachmentsCapability(instanceId, model), null)
  assert.equal(install.mock.callCount(), 0)
  offer = { mexericaResponsesAttachments: 1 }
  assert.deepEqual(await api.mexericaResponsesAttachmentsCapability(instanceId, model), {
    version: 1,
    limits: { count: 4, bytes: 25_000_000, audioMs: 1_200_000 },
  })
  assert.deepEqual(await api.mexericaInspectResponsesAttachments([file]), [
    {
      ok: false,
      issue: 'unavailable',
    },
  ])
  assert.equal(nativeConfirm.mock.callCount(), 0)
  assert.equal(api.getPathForFile(new File([], 'fixture.pdf')), file)
  assert.equal(await api.mexericaInspectResponsesAttachments([file]), null)
  assert.equal(nativeConfirm.mock.callCount(), 1)
  allow = true
  const pdfInfo = (await api.mexericaInspectResponsesAttachments([file]))?.[0]

  assert.ok(pdfInfo?.ok)
  assert.equal(pdfInfo.kind, 'pdf')
  if (pdfInfo.kind !== 'pdf') assert.fail('expected PDF')
  assert.equal(pdfInfo.pageCount, 1)
  const request = {
    instanceId,
    teamId: 'team',
    conversationId: 'conversation',
    turnId: randomUUID(),
    model,
    prompt: 'Question',
    selections: [
      {
        id: pdfInfo.id,
        version: pdfInfo.version,
        range: { kind: 'pdf' as const, firstPage: 1, lastPage: 1, pageCount: 1 },
      },
    ],
  }

  assert.deepEqual(await api.mexericaPrepareResponsesAttachments(request), receipt)
  event = { sender, senderFrame: { url: frame.url } } as IpcMainInvokeEvent
  assert.deepEqual(await api.mexericaPrepareResponsesAttachments(request), {
    ok: false,
    issue: 'unsupported',
  })
  event = { sender, senderFrame: frame } as IpcMainInvokeEvent
  sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.deepEqual(await api.mexericaPrepareResponsesAttachments(request), {
    ok: false,
    issue: 'unavailable',
  })
  account.abort()
  account = new AbortController()
  assert.deepEqual(await api.mexericaPrepareResponsesAttachments(request), {
    ok: false,
    issue: 'unavailable',
  })
  assert.equal(stage.mock.callCount(), 1)
})
