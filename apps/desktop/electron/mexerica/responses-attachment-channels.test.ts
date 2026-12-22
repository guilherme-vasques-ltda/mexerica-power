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
  let offer: { mexericaResponsesAttachments?: number; mexericaVideoAttachments?: number } = {}
  let allow = false
  const nativeConfirm = t.mock.fn(async () => allow)
  const receipt = { receipt: randomUUID(), expiresAt: Date.now() + 300_000 }
  const install = t.mock.fn()
  const stage = t.mock.fn(async () => receipt)
  let accepted = false

  type Ingress = ReturnType<
    typeof import('../main/mexerica/engine/responses-attachment-ingress.ts').attachmentIngress
  >
  const keepChannelVideo = t.mock.fn(async (...args: Parameters<Ingress['keepChannelVideo']>) => {
    if (!accepted)
      throw Object.assign(new Error('Fixture consent was refused'), { code: 'consent_required' })
    await args[6]()
  })
  const postChannelMessage = t.mock.fn(async (..._args: unknown[]) => ({ id: 'posted' }))
  const instanceId = `engine-${randomUUID()}`
  const model = 'gpt-6.3-astra'
  const originalModel = 'claude-opus-5-5'
  const selection = { teamId: 'team', chatId: 'conversation' }
  const videoOffer = { version: 1, via: 'responses', inputs: ['image'], transport: { image: true } }
  const destination = {
    provider: 'anthropic',
    model: originalModel,
    payer: 'connected-account',
  } as const
  const documentOffer = {
    version: 2,
    limits: { count: 1, bytes: 24_000_000, audioMs: 0, pages: 100 },
    mimeTypes: ['application/pdf'],
    destination,
  }
  let proved = false
  const proof = t.mock.fn(async () => {
    proved = true

    return 'ok'
  })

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
      callJson: async (_method: string, route: string) =>
        route.startsWith('/agent/conversations/')
          ? {
              sessionId: 'conversation',
              kind: 'channel',
              isOwner: true,
              faces: [{ id: 'bot-task', agent: true }],
            }
          : offer,
    },
  })
  t.mock.module('../agent/channels.ts', { namedExports: { postChannelMessage } })
  t.mock.module('../main/local-runtime/index.ts', {
    namedExports: {
      originalPdfTarget: async (_id: string, team: string, chat: string) => ({
        instanceId,
        team,
        chat,
        conversation: 'session',
        sessionEpoch: 'epoch',
        bindingRevision: 'revision',
        check: () => {},
      }),
      embeddedEngine: {
        installResponsesAttachments: install,
        attachmentIngress: {
          prove: proof,
          capability: async (_id: string, selected: string, context?: object) =>
            selected === originalModel
              ? proved && context
                ? documentOffer
                : null
              : { version: 1, count: 4, bytes: 25_000_000, audioMs: 1_200_000 },
          stage,
          videoCapability: async () => videoOffer,
          keepChannelVideo,
        },
      },
    },
  })
  t.mock.module('electron', {
    namedExports: {
      BrowserWindow: { fromWebContents: () => ({}) },
      safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'fixture',
      },
      app: {},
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
  assert.equal(stage.mock.callCount(), 1)
  assert.equal(
    await api.mexericaResponsesAttachmentsCapability(instanceId, originalModel, selection),
    null,
  )
  const trial = { ...selection, instanceId, model: originalModel }

  offer = {}
  assert.deepEqual(await api.mexericaProveOriginalPdf(trial), { status: 'route' })
  assert.equal(proof.mock.callCount(), 0)
  offer = { mexericaResponsesAttachments: 1 }
  assert.deepEqual(await api.mexericaProveOriginalPdf(trial), { status: 'ok' })
  assert.equal(await api.mexericaResponsesAttachmentsCapability(instanceId, originalModel), null)
  assert.deepEqual(
    await api.mexericaResponsesAttachmentsCapability(instanceId, originalModel, selection),
    documentOffer,
  )
  assert.deepEqual(
    await api.mexericaPrepareResponsesAttachments({ ...request, model: originalModel }),
    {
      ok: false,
      issue: 'unsupported',
    },
  )
  assert.deepEqual(
    await api.mexericaPrepareResponsesAttachments({
      ...request,
      model: originalModel,
      capabilityVersion: 2,
    }),
    receipt,
  )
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
  assert.equal(stage.mock.callCount(), 2)
  assert.equal(await api.mexericaVideoAttachmentCapability(instanceId, model, selection), null)
  offer = { mexericaResponsesAttachments: 1, mexericaVideoAttachments: 1 }
  assert.deepEqual(
    await api.mexericaVideoAttachmentCapability(instanceId, model, selection),
    videoOffer,
  )
  const channelPost = {
    ...selection,
    instanceId,
    model,
    botId: 'bot-task',
    text: 'Question',
    receipt: { version: 1 as const, receipt: receipt.receipt, turnId: request.turnId },
  }

  assert.deepEqual(await api.mexericaPostChannelVideo(channelPost), {
    ok: false,
    issue: 'consent_required',
  })
  assert.equal(postChannelMessage.mock.callCount(), 0)

  accepted = true
  assert.deepEqual(await api.mexericaPostChannelVideo(channelPost), { ok: true })
  const [chat, team, text, id, upload] = postChannelMessage.mock.calls.at(-1)?.arguments ?? []

  assert.equal(keepChannelVideo.mock.callCount(), 2)
  assert.deepEqual(
    [chat, team, text, id, upload],
    [selection.chatId, selection.teamId, channelPost.text, request.turnId, undefined],
  )
})
