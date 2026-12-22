import {
  BOT_PACKS_COLLECTION,
  BOT_PACK_SESSIONS_COLLECTION,
  eraseBotPacks,
} from '../bot-packs/store'

import type { TeamDataEntry } from './registry'

export const BOT_PACKS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: BOT_PACKS_COLLECTION,
    holds:
      "Each Bot's choice, per server, connection or team skill it may use, of always, catalog or off (ids and states only)",
    exported: false,
    why: 'It names servers, connections and skills that are not migrated; the destination Bots start with everything on',
    eraseTeam: (teamId: string) => eraseBotPacks({ teamId }),
    eraseAccount: (ownerId: string) => eraseBotPacks({ ownerId }),
  },
  {
    collection: BOT_PACK_SESSIONS_COLLECTION,
    holds:
      'The packs one chat session loaded on request for a Bot, with the turn that loaded or dropped them (ids only)',
    exported: false,
    why: 'Session state of a live chat; it starts empty in every new session',
    eraseTeam: (teamId: string) => eraseBotPacks({ teamId }),
    eraseAccount: (ownerId: string) => eraseBotPacks({ ownerId }),
  },
]
