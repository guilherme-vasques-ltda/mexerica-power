// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { id } from '../../../../../../packages/skyberga/src/schema.ts'

import { createPanelChat } from './panel-chat.ts'
import { fields } from './settings-wire.ts'

import type { PanelResultTarget } from './result-delivery.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { WebContents } from 'electron'

export function createPanelResults(options: Parameters<typeof createPanelChat>[0]) {
  let replyId: string | null = null
  let place: { teamId: string; conversationId: string } | undefined
  let request:
    | {
        messageId: string
        abort: AbortController
        chromeAsk?: { sessionId: string; generation: number; abort: AbortController }
      }
    | undefined

  const chat = createPanelChat({
    ...options,
    start({ chromeAsk, ...args }, hear) {
      if (args.streamId === replyId) {
        place = { teamId: args.teamId, conversationId: args.sessionId }
        const message: unknown = args.messages.length === 1 ? args.messages[0] : undefined

        if (fields(message, ['id', 'role', 'parts']) && message.role === 'user' && id(message.id))
          request = {
            messageId: message.id,
            abort: new AbortController(),
            ...(chromeAsk && { chromeAsk: { ...chromeAsk, abort: new AbortController() } }),
          }
      }

      return options.start(args, hear)
    },
    publish(reply) {
      const next = reply?.id ?? null

      if (next !== replyId) {
        request?.abort.abort()
        request?.chromeAsk?.abort.abort()
        request = undefined
        replyId = next
        if (!reply) place = undefined
      }
      if (reply?.status !== 'working') request?.chromeAsk?.abort.abort()
      options.publish(reply)
    },
  })

  const target =
    (hud: () => WebContents | undefined): PanelResultTarget =>
    (binding, messageId) => {
      if (
        !place ||
        place.teamId !== binding.teamId ||
        place.conversationId !== binding.conversationId
      )
        return
      const sender = hud()

      return sender && request?.messageId === messageId
        ? { sender, signal: request.abort.signal }
        : null
    }

  const fromHumanInAct = (
    binding: NonNullable<typeof place>,
    grant: SkybergaGrant,
    messageId: string,
  ) =>
    grant.mode === 'act' &&
    request?.messageId === messageId &&
    request.chromeAsk?.sessionId === grant.sessionId &&
    request.chromeAsk.generation === grant.generation &&
    !!place &&
    place.teamId === binding.teamId &&
    place.conversationId === binding.conversationId &&
    grant.conversationId === place.conversationId &&
    !request.chromeAsk.abort.signal.aborted
      ? request.chromeAsk.abort.signal
      : null

  return { chat, target, fromHumanInAct }
}
