import { cardSignature } from './approval-policy'

import type { ChatBridge } from './chat'

/** The card voice announced: the wait it was read from and everything it showed. */
export type AnnouncedCard = { waitId: string; toolCallId: string; signature: string }

/**
 * Answers the announced card once, and only that card: the one card waiting must still be the
 * same wait with the same signature, the wait found for its tool call must be that wait, and the
 * decision goes to that wait by its id. Any change, or another decision first, is `changed` and
 * nothing is decided; the operator announces the card that waits now.
 */
export async function consumeAnnounced(
  chat: Pick<ChatBridge, 'waiting' | 'find' | 'allowOnce' | 'denyOnce'>,
  announced: AnnouncedCard,
  owner: { userId: string; sessionId: string },
  answer: 'allow' | 'deny' = 'allow',
): Promise<'allowed' | 'denied' | 'changed'> {
  const { count, card } = await chat.waiting()

  if (count !== 1 || !card || card.waitId !== announced.waitId) return 'changed'
  if (cardSignature(card) !== announced.signature) return 'changed'
  const wait = await chat.find(announced.toolCallId)

  if (!wait || wait.waitId !== announced.waitId) return 'changed'
  if (wait.userId !== owner.userId || wait.sessionId !== owner.sessionId) return 'changed'

  if (answer === 'deny') return (await chat.denyOnce(announced.waitId)) ? 'denied' : 'changed'

  return (await chat.allowOnce(announced.waitId)) ? 'allowed' : 'changed'
}
