import { postChannelMessage } from '../agent/channels.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import { embeddedEngine } from '../main/local-runtime/index.ts'
import { readAttachmentIntent } from '../main/mexerica/engine/responses-attachment-intent.ts'

import { engineWindow } from './app-window.ts'
import { attachmentPage } from './responses-attachment-consent.ts'
import {
  documentContext,
  documentTarget,
  guarded,
  issue,
  validEngine,
  validId,
} from './responses-attachment-target.ts'

import type { ChannelVideoPost } from '../../shared/mexerica/video-attachments.ts'
import type { SignedIn } from '../account-request.ts'
import type { DocumentScope } from './responses-attachment-target.ts'
import type { IpcMainInvokeEvent } from 'electron'

type ChannelVideoRoom = {
  sessionId: string
  kind?: 'channel'
  isOwner?: boolean
  readOnly?: boolean
  group?: boolean
  externalBotDirect?: boolean
  externalBotPrivateRoom?: boolean
  faces?: { id: string; agent?: unknown }[]
}

export async function channelTarget(
  instanceId: string,
  model: string,
  scope: DocumentScope | undefined,
  botId: string,
  account: SignedIn,
) {
  if (!validId(scope?.teamId) || !validId(scope.chatId) || !validId(botId)) return
  const { teamId, chatId } = scope
  const query = new URLSearchParams({ teamId, messages: 'omit', runtimeState: 'omit' })
  const room = await callJson<ChannelVideoRoom>(
    'GET',
    `/agent/conversations/${chatId}?${query.toString()}`,
    undefined,
    5000,
    account,
  )
  const face = room.faces?.[0]

  if (
    room.sessionId !== chatId ||
    room.kind !== 'channel' ||
    room.isOwner !== true ||
    room.readOnly ||
    room.group ||
    room.externalBotDirect ||
    room.externalBotPrivateRoom ||
    room.faces?.length !== 1 ||
    !face?.agent ||
    face.id !== botId
  )
    return

  return documentTarget(instanceId, model, { teamId, chatId: botId })
}

export async function postChannelVideo(event: IpcMainInvokeEvent, post: ChannelVideoPost) {
  if (!engineWindow(event) || !embeddedEngine || !validEngine(post?.instanceId))
    return { ok: false, issue: 'unsupported' } as const
  const account = await agentAccount()
  const guard = guarded(attachmentPage(event), account)
  let posting = false

  try {
    const intent = readAttachmentIntent(post.receipt)
    const target = await channelTarget(post.instanceId, post.model, post, post.botId, account)

    if (!intent || !target) return { ok: false, issue: 'unsupported' } as const
    const check = () => {
      guard.check()
      target.check()
    }

    await embeddedEngine.attachmentIngress.keepChannelVideo(
      documentContext(target),
      post.chatId,
      post.model,
      intent,
      post.text,
      { signal: guard.signal, check },
      async () => {
        posting = true
        await postChannelMessage(
          post.chatId,
          post.teamId,
          post.text,
          intent.turnId,
          undefined,
          post.mentions,
          post.replyTo,
          account,
        )
      },
    )
  } catch (error) {
    if (posting) throw error

    return { ok: false, issue: issue(error) } as const
  }

  return { ok: true } as const
}
