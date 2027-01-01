// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { id } from '../../../../../../packages/skyberga/src/schema.ts'

import { createPanelChat } from './panel-chat.ts'
import { fields } from './settings-wire.ts'

import type { PanelResultTarget } from './result-delivery.ts'
import type { WebContents } from 'electron'

export function createPanelResults(options: Parameters<typeof createPanelChat>[0]) {
  let replyId: string | null = null
  let place: { teamId: string; conversationId: string } | undefined
  let request: { messageId: string; abort: AbortController } | undefined

  const chat = createPanelChat({
    ...options,
    start(args, hear) {
      if (args.streamId === replyId) {
        place = { teamId: args.teamId, conversationId: args.sessionId }
        const message: unknown = args.messages.length === 1 ? args.messages[0] : undefined

        if (fields(message, ['id', 'role', 'parts']) && message.role === 'user' && id(message.id))
          request = { messageId: message.id, abort: new AbortController() }
      }

      return options.start(args, hear)
    },
    publish(reply) {
      const next = reply?.id ?? null

      if (next !== replyId) {
        request?.abort.abort()
        request = undefined
        replyId = next
        if (!reply) place = undefined
      }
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

  return { chat, target }
}
