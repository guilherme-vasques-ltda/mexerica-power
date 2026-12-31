// MEP-2636: the card shows the link as the place to act, so an Agent may attach only an address the
// person wrote themselves, whole, in this conversation or in their private chat with it.
import { writtenByPerson } from '@/mexerica/destinations/guard'

import { ownerPrivateBotChat } from './bot-chat'
import { safeConfirmationLink } from './start'

import type { AgentConversation } from '@/lib/agent/db'

/** Punctuation of the sentence or the markup that may be stuck to the end of an address. */
const TRAILING = /[.,;:!?)\]}*_~|。、，；：！？）۔،؟]$/u

/** Each whole address in the text, as written and without what may be stuck to its end. */
function addresses(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n')
    .replaceAll('](', ' ')
    .split(/[\s<>"'`“”‘’«»]+/u)
    .flatMap((word) => {
      let address = word.replace(/^[([{*_~|]+/u, '')

      if (!/^https:\/\//i.test(address)) return []
      const found = [address]

      while (TRAILING.test(address)) {
        address = address.slice(0, -1)
        found.push(address)
      }

      return found
    })
}

/** False only for a usable link the person did not write; `startRun` answers for an unusable one. */
export async function personWroteLink(
  conversation: AgentConversation & { teamId: string },
  link: string,
): Promise<boolean> {
  const wanted = safeConfirmationLink(link)

  if (!wanted) return true
  const chat = await ownerPrivateBotChat(conversation)
  const texts = await writtenByPerson(conversation.userId, [
    conversation.sessionId,
    ...(chat ? [chat.sessionId] : []),
  ])

  return texts.some((text) =>
    addresses(text).some((address) => safeConfirmationLink(address) === wanted),
  )
}
