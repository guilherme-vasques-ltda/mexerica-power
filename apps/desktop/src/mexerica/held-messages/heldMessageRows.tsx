import { HeldMessageCard } from './HeldMessageCard'

import type { TimelineRow } from '../../components/channels/ChannelMessages'
import type { HeldMessage } from './contract'

/** A Bot's held messages as lines in its chat at the time each arrived, those read included. */
export function heldMessageRows(
  teamId: string,
  messages: readonly HeldMessage[],
  sessionIds: readonly (string | undefined)[],
): TimelineRow[] {
  return messages
    .filter((message) => sessionIds.includes(message.sessionId))
    .map((message) => ({
      at: Date.parse(message.heldAt) || 0,
      key: `held-message-${message.id}`,
      node: (
        // Inset past the faces on both sides, so the card lines up with the bubbles.
        <div
          className="px-[2.375rem]"
          data-open-question={message.state === 'held' ? true : undefined}
        >
          <HeldMessageCard teamId={teamId} message={message} />
        </div>
      ),
    }))
}
