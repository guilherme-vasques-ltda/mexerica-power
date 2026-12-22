// What a rewound conversation keeps aside, for the registry (MEP-1551).
import {
  conversationRewinds,
  REWINDS_COLLECTION,
  REWOUND_MESSAGES_COLLECTION,
  rewoundMessages,
} from '../rewind/store'

import type { TeamDataEntry } from './types'

const why = 'The ZIP carries each conversation as it is now, without what its owner took out of it'

export const REWIND_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: REWOUND_MESSAGES_COLLECTION,
    holds: 'Messages a conversation’s owner took out by rewinding it, kept so that can be undone',
    exported: false,
    why,
    eraseTeam: (teamId) => rewoundMessages().deleteMany({ teamId }),
    eraseAccount: (userId) => rewoundMessages().deleteMany({ userId }),
  },
  {
    collection: REWINDS_COLLECTION,
    holds: 'Each rewind of a conversation: where it was cut, when, and the summary it set aside',
    exported: false,
    why,
    eraseTeam: (teamId) => conversationRewinds().deleteMany({ teamId }),
    eraseAccount: (userId) => conversationRewinds().deleteMany({ userId }),
  },
]
