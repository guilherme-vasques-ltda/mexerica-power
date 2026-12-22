// What a deleted Bot leaves behind, for the registry (MEP-1606).
import { botDeletions } from '../bot-deletion/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

type Owned = { teamId: RegExp } | { userId: string }

/** An open deletion still has bytes or a WhatsApp number to let go; its own sweep ends it first. */
async function eraseFinished(filter: Owned) {
  if (await botDeletions().findOne({ ...filter, state: 'running' }, { projection: { _id: 1 } }))
    throw new Error("A Bot's deletion is still running; its sweep ends it first")
  await botDeletions().deleteMany(filter)
}

export const BOT_DELETION_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_bot_deletions',
    holds: "A person's confirmed deletions of their Bots: ids, the name for 30 days, bytes freed",
    exported: false,
    why: 'It only finishes a deletion on this server and keeps the deleted Bot from coming back',
    eraseTeam: (teamId) => eraseFinished({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => eraseFinished({ userId }),
  },
]
