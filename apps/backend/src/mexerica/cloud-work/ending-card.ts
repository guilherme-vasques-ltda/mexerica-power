// How the Inbox and its answers know the card that says a cloud computer is about to go.
import { config } from '@/config'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

export const ENDING_CARD = 'cloud-ending-'

/** Conversations listed in the Inbox though archived, for their card alone. */
export const HOLDS_ENDING_CARD = {
  inputRequests: { $elemMatch: { id: { $regex: `^${ENDING_CARD}` }, status: 'open' as const } },
}

export const isEndingCard = ({ id }: Pick<InputRequest, 'id'>) => id.startsWith(ENDING_CARD)

/** With no provider no computer is ended, and the Inbox is read as it always was. */
export const endsCloudComputers = () => Boolean(config.mexericaCloudWork.provider)
