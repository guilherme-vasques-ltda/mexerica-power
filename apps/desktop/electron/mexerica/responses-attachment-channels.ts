import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { embeddedEngine } from '../main/local-runtime/index.ts'
import { ResponsesAttachmentHost } from '../main/mexerica/engine/responses-attachment-host.ts'

import { engineWindow } from './app-window.ts'
import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { IpcMainInvokeEvent } from 'electron'

const files = new ResponsesAttachmentFiles()
const transport = new ResponsesAttachmentHost((scope, selection, signal) =>
  files.resolve(scope, selection, signal),
)
const enabled = new WeakSet<AbortSignal>()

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
  const account = await agentAccount().catch(() => null)

  if (account) files.allow(event.sender, paths, account.signal)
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
  'mexerica:inspectResponsesAttachment': async (event: IpcMainInvokeEvent, file: string) => {
    try {
      if (!engineWindow(event)) return { ok: false, issue: 'unavailable' } as const
      const account = await agentAccount()

      if (!enabled.has(account.signal)) return { ok: false, issue: 'unsupported' } as const
      const inspected = await files.inspect(event.sender, file, account.signal)

      stillCurrent(account)

      return { ok: true, ...inspected } as const
    } catch (error) {
      return { ok: false, issue: issue(error) } as const
    }
  },
  'mexerica:prepareResponsesAttachments': async (
    event: IpcMainInvokeEvent,
    { instanceId, ...request }: StageAttachmentRequest & { instanceId: string },
  ) => {
    try {
      if (!embeddedEngine || !(await capability(event, instanceId, request.model)))
        return { ok: false, issue: 'unsupported' } as const
      const account = await agentAccount()
      const revoke = files.allowTurn(event.sender, request, account.signal)

      try {
        const result = await embeddedEngine.attachmentIngress.stage(instanceId, request)

        stillCurrent(account)

        return result
      } catch (error) {
        revoke()
        throw error
      }
    } catch (error) {
      return { ok: false, issue: issue(error) } as const
    }
  },
}
