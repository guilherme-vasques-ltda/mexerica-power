import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { embeddedEngine } from '../main/local-runtime/index.ts'
import { ResponsesAttachmentHost } from '../main/mexerica/engine/responses-attachment-host.ts'

import { engineWindow } from './app-window.ts'
import { channelTarget, postChannelVideo } from './channel-video.ts'
import {
  attachmentPage,
  confirmAttachmentInspection,
  confirmAttachmentSend,
  confirmOriginalPdfTest,
} from './responses-attachment-consent.ts'
import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'
import {
  documentContext,
  documentTarget,
  guarded,
  issue,
  validEngine,
  validId,
} from './responses-attachment-target.ts'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { DocumentScope } from './responses-attachment-target.ts'
import type { IpcMainInvokeEvent } from 'electron'

const files = new ResponsesAttachmentFiles()
const transport = new ResponsesAttachmentHost()
const enabled = new WeakSet<AbortSignal>()
const videoEnabled = new WeakSet<AbortSignal>()

type Trial = DocumentScope & { instanceId: string; model: string }

async function backendSupportsAttachments(account: Awaited<ReturnType<typeof agentAccount>>) {
  const offer = await callJson<{ mexericaResponsesAttachments?: unknown }>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  ).catch(() => null)

  stillCurrent(account)

  return offer?.mexericaResponsesAttachments === 1
}

async function capability(
  event: IpcMainInvokeEvent,
  id: string,
  model: string,
  scope?: DocumentScope,
) {
  if (!engineWindow(event) || !embeddedEngine || !validEngine(id)) return null
  const account = await agentAccount()

  if (!(await backendSupportsAttachments(account))) {
    enabled.delete(account.signal)

    return null
  }
  embeddedEngine.installResponsesAttachments(transport)
  const existing = await embeddedEngine.attachmentIngress.capability(id, model)
  const target = !existing ? await documentTarget(id, model, scope) : undefined
  const available =
    existing ??
    (target &&
      (await embeddedEngine.attachmentIngress.capability(id, model, documentContext(target))))

  stillCurrent(account)
  target?.check()
  if (!available) return null
  enabled.add(account.signal)

  if (available.version === 2) return available

  return {
    version: 1 as const,
    limits: { count: available.count, bytes: available.bytes, audioMs: available.audioMs },
  }
}

async function videoCapability(
  event: IpcMainInvokeEvent,
  id: string,
  model: string,
  scope?: DocumentScope,
  botId?: string,
) {
  if (!engineWindow(event) || !embeddedEngine || !validEngine(id)) return null
  const { selectedVideoStorageAvailable } = await import('./video-attachments/archive-electron.ts')

  if (!selectedVideoStorageAvailable()) return null
  const account = await agentAccount()
  const offer = await callJson<{
    mexericaVideoAttachments?: unknown
    mexericaResponsesAttachments?: unknown
  }>('GET', '/agent/bots/capabilities', undefined, 5000, account).catch(() => null)

  stillCurrent(account)
  if (offer?.mexericaVideoAttachments !== 1 || offer.mexericaResponsesAttachments !== 1) {
    videoEnabled.delete(account.signal)

    return null
  }
  const target =
    botId === undefined
      ? await documentTarget(id, model, scope)
      : await channelTarget(id, model, scope, botId, account)

  if (!target) return null
  embeddedEngine.installResponsesAttachments(transport)
  const available = await embeddedEngine.attachmentIngress.videoCapability(
    id,
    model,
    documentContext(target),
    botId === undefined ? undefined : scope?.chatId,
  )

  stillCurrent(account)
  target.check()
  if (available) {
    enabled.add(account.signal)
    videoEnabled.add(account.signal)
  }

  return available
}

export async function rememberResponsesAttachmentPaths(event: IpcMainInvokeEvent, paths: string[]) {
  if (!engineWindow(event)) return
  const page = attachmentPage(event)
  const account = await agentAccount().catch(() => null)

  if (account && !page.aborted && !account.signal.aborted) files.allow(page, paths, account.signal)
}

export const responsesAttachmentChannels = {
  'mexerica:responsesAttachmentCapability': capability,
  'mexerica:videoAttachmentCapability': videoCapability,
  'mexerica:proveOriginalPdf': async (event: IpcMainInvokeEvent, input: Trial) => {
    if (
      !engineWindow(event) ||
      !embeddedEngine ||
      !validEngine(input?.instanceId) ||
      !validId(input?.model)
    )
      return { status: 'route' } as const
    try {
      const { instanceId, model } = input
      const page = attachmentPage(event)
      const account = await agentAccount()
      const guard = guarded(page, account)

      if (!(await backendSupportsAttachments(account))) return { status: 'route' } as const
      const target = await documentTarget(instanceId, model, input)

      if (!target) return { status: 'route' } as const
      const status = await embeddedEngine.attachmentIngress.prove(
        { ...documentContext(target), bindingRevision: target.bindingRevision },
        model,
        guard.signal,
        () => {
          guard.check()
          target.check()
        },
        (destination) => confirmOriginalPdfTest(event.sender, destination, guard.signal),
      )

      return { status }
    } catch {
      return { status: 'unsupported' } as const
    }
  },
  'mexerica:rememberResponsesAttachmentPick': (event: IpcMainInvokeEvent, file: string) =>
    rememberResponsesAttachmentPaths(event, [file]),
  'mexerica:inspectResponsesAttachments': async (event: IpcMainInvokeEvent, paths: string[]) => {
    try {
      const page = attachmentPage(event)
      const account = await agentAccount()

      if (!enabled.has(account.signal)) return null

      return await files.inspect(
        page,
        paths,
        account.signal,
        guarded(page, account),
        (names, signal) => confirmAttachmentInspection(event.sender, names, signal),
        videoEnabled.has(account.signal),
      )
    } catch {
      return null
    }
  },
  'mexerica:prepareResponsesAttachments': async (
    event: IpcMainInvokeEvent,
    { instanceId, ...request }: StageAttachmentRequest & { instanceId: string },
  ) => {
    try {
      if (!engineWindow(event) || !embeddedEngine)
        return { ok: false, issue: 'unsupported' } as const
      const page = attachmentPage(event)
      const account = await agentAccount()
      const guard = guarded(page, account)

      const scope = { teamId: request.teamId, chatId: request.conversationId }
      const video = request.videoVersion === 1
      const available = video
        ? await videoCapability(event, instanceId, request.model, scope, request.channelBot)
        : await capability(event, instanceId, request.model, scope)

      if (!available) return { ok: false, issue: 'unsupported' } as const
      if ((available.version === 2) !== (request.capabilityVersion === 2))
        return { ok: false, issue: 'unsupported' } as const
      const target =
        request.channelBot !== undefined
          ? await channelTarget(instanceId, request.model, scope, request.channelBot, account)
          : video || available.version === 2
            ? await documentTarget(instanceId, request.model, scope)
            : undefined

      if ((video || available.version === 2) && !target)
        return { ok: false, issue: 'unsupported' } as const
      const authorize = files.allowTurn(
        page,
        request,
        account.signal,
        guard,
        (prompt, picked, signal, destination, provider) =>
          confirmAttachmentSend(event.sender, prompt, picked, signal, destination, provider),
      )
      const context = target && documentContext(target)
      const result = await embeddedEngine.attachmentIngress.stage(
        instanceId,
        request,
        authorize,
        context,
      )

      guard.check()
      target?.check()

      return result
    } catch (error) {
      return { ok: false, issue: issue(error) } as const
    }
  },
  'mexerica:postChannelVideo': postChannelVideo,
}
