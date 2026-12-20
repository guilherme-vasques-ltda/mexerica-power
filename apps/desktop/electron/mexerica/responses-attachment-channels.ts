import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { embeddedEngine, originalPdfTarget } from '../main/local-runtime/index.ts'
import { ResponsesAttachmentHost } from '../main/mexerica/engine/responses-attachment-host.ts'

import { engineWindow } from './app-window.ts'
import {
  attachmentPage,
  confirmAttachmentInspection,
  confirmAttachmentSend,
  confirmOriginalPdfTest,
} from './responses-attachment-consent.ts'
import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { IpcMainInvokeEvent } from 'electron'

const files = new ResponsesAttachmentFiles()
const transport = new ResponsesAttachmentHost()
const enabled = new WeakSet<AbortSignal>()
const videoEnabled = new WeakSet<AbortSignal>()

type DocumentScope = { teamId: string; chatId: string }
type Trial = DocumentScope & { instanceId: string; model: string }
const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value)
const validEngine = (value: unknown): value is string =>
  typeof value === 'string' && /^engine-[a-f0-9-]{36}$/u.test(value)

function documentTarget(instanceId: string, model: string, scope?: DocumentScope) {
  if (validId(scope?.teamId) && validId(scope.chatId))
    return originalPdfTarget(instanceId, scope.teamId, scope.chatId, model)
}

function documentContext(target: NonNullable<Awaited<ReturnType<typeof originalPdfTarget>>>) {
  const { instanceId, team, chat, conversation, sessionEpoch } = target

  return { instanceId, team, chat, conversation, sessionEpoch }
}

function guarded(page: AbortSignal, account: Awaited<ReturnType<typeof agentAccount>>) {
  const signal = AbortSignal.any([page, account.signal])

  return {
    signal,
    check() {
      signal.throwIfAborted()
      stillCurrent(account)
    },
  }
}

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
  const target = await documentTarget(id, model, scope)

  if (!target) return null
  embeddedEngine.installResponsesAttachments(transport)
  const available = await embeddedEngine.attachmentIngress.videoCapability(
    id,
    model,
    documentContext(target),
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

function issue(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code

  return code === 'unsupported' ||
    code === 'invalid_media' ||
    code === 'limit' ||
    code === 'consent_required'
    ? code
    : 'unavailable'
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
        ? await videoCapability(event, instanceId, request.model, scope)
        : await capability(event, instanceId, request.model, scope)

      if (!available) return { ok: false, issue: 'unsupported' } as const
      if ((available.version === 2) !== (request.capabilityVersion === 2))
        return { ok: false, issue: 'unsupported' } as const
      const target =
        video || available.version === 2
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
}
