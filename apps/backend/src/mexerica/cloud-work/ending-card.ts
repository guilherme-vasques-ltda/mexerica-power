// How the Inbox and its answers know the card that says a cloud computer is about to go.
import { config } from '@/config'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

export const ENDING_CARD = 'cloud-ending-'
export const KEYS_CARD = 'cloud-keys-'

/** Conversations listed in the Inbox though archived, for their card alone. */
export const HOLDS_ENDING_CARD = {
  inputRequests: { $elemMatch: { id: { $regex: `^${ENDING_CARD}` }, status: 'open' as const } },
}

/** Why the person is asked; the first kind has no name in its id. */
export type EndingKind = 'left' | 'idle' | 'unkept'

export const endingCardId = (kind: EndingKind, key: string) =>
  ENDING_CARD + (kind === 'left' ? '' : `${kind}-`) + key

export const endingKind = (id: string): EndingKind =>
  (['idle', 'unkept'] as const).find((kind) => id.startsWith(`${ENDING_CARD}${kind}-`)) ?? 'left'

export const isEndingCard = ({ id }: Pick<InputRequest, 'id'>) => id.startsWith(ENDING_CARD)

export const isKeysCard = ({ id }: Pick<InputRequest, 'id'>) => id.startsWith(KEYS_CARD)

/** Asked by the server about a cloud computer: only its person answers, in the app, and no Agent hears. */
export const isCloudCard = (request: Pick<InputRequest, 'id'>) =>
  isEndingCard(request) || isKeysCard(request)

/** With no provider no computer is ended, and the Inbox is read as it always was. */
export const endsCloudComputers = () => Boolean(config.mexericaCloudWork.provider)
