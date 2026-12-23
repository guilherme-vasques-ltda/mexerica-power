// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readSettings } from './settings'

import type { ReplyTarget } from './inbox-reply'
import type { WhatsappNumber } from './numbers'

/**
 * Why the owner's choices on this one read of the number keep the reply from `target`, or null
 * when they allow it. Only a contact both on the number's reply list and marked in the inbox may
 * be answered: an older server that unmarked it changed only the inbox. With no list, none is.
 */
export function refusal(number: WhatsappNumber, target: ReplyTarget | null): string | null {
  const { power, sendMode } = readSettings(number.settings)

  if (power === 'view')
    return 'The owner set this WhatsApp to view only: you may read it, not reply.'
  if (sendMode === 'ask')
    return (
      'The owner approves each WhatsApp reply first, and that approval is not available yet. ' +
      'Nothing was sent: show the owner your reply here instead.'
    )
  if (!target) return 'No such chat in this bot’s WhatsApp.'
  if (target.group && power !== 'reply-groups')
    return 'The owner lets this bot answer one-to-one chats only, not groups.'
  if (!target.marked || !number.replyTo?.includes(target.contactId))
    return 'Replying on its own reaches marked contacts only. Ask the owner to mark it.'

  return null
}
