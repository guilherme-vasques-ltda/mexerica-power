import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { speaksInChannel } from '../../components/channels/channelSpeakers.ts'

import type { AgentPersistedMessage } from '../../api'

/**
 * The Bot whose post comes right before the guest Bot's post at `index`: the one that passed the
 * turn. None when a person spoke in between or the guest goes on speaking, so each handoff shows
 * once. The records the chat keeps are nobody's turn.
 */
export function passedTurnAt(
  messages: Pick<AgentPersistedMessage, 'metadata'>[],
  index: number,
): string | undefined {
  const guest = parseMessageMetadata(messages[index]?.metadata)

  if (!guest?.guest) return undefined
  for (let i = index - 1; i >= 0; i--) {
    const sender = parseMessageMetadata(messages[i]?.metadata)?.sender

    if (!sender || !speaksInChannel(sender)) continue

    return sender.type === 'agent' && sender.id !== guest.sender.id ? sender.displayName : undefined
  }

  return undefined
}
