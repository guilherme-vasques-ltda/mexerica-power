// What WhatsApp by bot keeps for a team and for a person, for the registry (MEP-183).
import { whatsappNumberCollection } from '../whatsapp/numbers'
import { whatsappSessionClears, whatsappSessionCollection } from '../whatsapp/session-rows'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

/** A bot's number goes with its sign-in to WhatsApp: its session keys, by the bot id. */
async function eraseNumbers(filter: { teamId: RegExp } | { ownerId: string }) {
  const bots = (
    await whatsappNumberCollection()
      .find(filter, { projection: { _id: 1 } })
      .toArray()
  ).map((row) => row._id)

  if (!bots.length) return
  await whatsappSessionCollection().deleteMany({ account: { $in: bots } })
  await whatsappSessionClears().deleteMany({ _id: { $in: bots } })
  await whatsappNumberCollection().deleteMany({ _id: { $in: bots } })
}

const NUMBER_ROWS = {
  exported: false as const,
  why: 'A sign-in to WhatsApp is a credential',
  eraseTeam: (teamId: string) => eraseNumbers({ teamId: sameTeam(teamId) }),
  // The number is the phone of the person who paired it.
  eraseAccount: (userId: string) => eraseNumbers({ ownerId: userId }),
}

export const WHATSAPP_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_whatsapp_numbers',
    holds: "Each bot's WhatsApp number, its state and settings",
    ...NUMBER_ROWS,
  },
  {
    collection: 'mexerica_whatsapp_sessions',
    holds: "The sealed keys of each bot's WhatsApp sign-in",
    ...NUMBER_ROWS,
  },
  {
    collection: 'mexerica_whatsapp_session_clears',
    holds: "When each bot's WhatsApp sign-in was last cleared",
    ...NUMBER_ROWS,
  },
]
