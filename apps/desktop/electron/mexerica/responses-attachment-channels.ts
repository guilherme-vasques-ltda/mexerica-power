import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { embeddedEngine } from '../main/local-runtime/index.ts'
import { ResponsesAttachmentHost } from '../main/mexerica/engine/responses-attachment-host.ts'

import { engineWindow } from './app-window.ts'
import {
  attachmentPage,
  confirmAttachmentInspection,
  confirmAttachmentSend,
} from './responses-attachment-consent.ts'
import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { IpcMainInvokeEvent } from 'electron'

const files = new ResponsesAttachmentFiles()
const transport = new ResponsesAttachmentHost()
const enabled = new WeakSet<AbortSignal>()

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

async function capability(event: IpcMainInvokeEvent, id: string, model: string) {
  if (!engineWindow(event) || !embeddedEngine || !/^engine-[a-f0-9-]{36}$/u.test(id)) return null
  const account = await agentAccount()
  const offer = await callJson<{ mexericaResponsesAttachments?: unknown }>(
    'GET',
    '/agent/bots/capabilities',
    undefined,
    5000,
    account,
  ).catch(() => null)

  stillCurrent(account)
  if (offer?.mexericaResponsesAttachments !== 1) {
    enabled.delete(account.signal)

    return null
  }
  embeddedEngine.installResponsesAttachments(transport)
  const available = await embeddedEngine.attachmentIngress.capability(id, model)

  stillCurrent(account)
  if (!available) return null
  enabled.add(account.signal)

  return {
    version: 1 as const,
    limits: { count: available.count, bytes: available.bytes, audioMs: available.audioMs },
  }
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

      if (!(await capability(event, instanceId, request.model)))
        return { ok: false, issue: 'unsupported' } as const
      const authorize = files.allowTurn(
        page,
        request,
        account.signal,
        guard,
        (prompt, picked, signal) => confirmAttachmentSend(event.sender, prompt, picked, signal),
      )
      const result = await embeddedEngine.attachmentIngress.stage(instanceId, request, authorize)

      guard.check()

      return result
    } catch (error) {
      return { ok: false, issue: issue(error) } as const
    }
  },
}
