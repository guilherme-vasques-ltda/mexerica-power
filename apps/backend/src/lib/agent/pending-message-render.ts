// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { renderStoredMessage } from '@/mexerica/stored-message-text'

import type { PendingUserMessage } from './pending-messages'

// Messages that waited for this turn, each with its own metadata block: the
// block says who sent it, so no framing guesses that a person did.
export function renderInjectedUserMessages(messages: PendingUserMessage[]): string {
  return messages
    .map((message) =>
      renderStoredMessage(message.id, message.renderedText, message.metadata, { trim: true }),
    )
    .filter(Boolean)
    .join('\n\n---\n\n')
}
