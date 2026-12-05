// What WhatsApp by bot keeps for a team and for a person, for the registry (MEP-183).
import { agentConversations } from '@/lib/agent/db/shared'

import { whatsappNumberCollection } from '../whatsapp/numbers'
import { whatsappSessionCollection } from '../whatsapp/session-rows'
import { sessionAccount } from '../whatsapp/session-vault'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

type NumberFilter = { teamId: RegExp } | { ownerId: string }

/**
 * A number still signed in waits for WhatsApp's own sweep, which signs it out at the bridge once
 * its bot or owner is gone, deletes its session and leaves only a retired mark. Until the bridge
 * confirms, the erasure stays pending.
 */
async function signedOut(filter: NumberFilter) {
  const live = await whatsappNumberCollection().findOne(
    { ...filter, retired: { $ne: true } },
    { projection: { _id: 1 } },
  )

  if (live) throw new Error('A WhatsApp number is still signed in; its sweep signs it out first')
}

/**
 * Session rows left by any pairing attempt of the team's bots. A bot is the team's when its
 * conversation (unique by id) is, and its attempts are those its retired mark has counted; an
 * attempt's account that is itself another number's bot id is left alone.
 */
async function eraseTeamSessions(teamId: string) {
  await signedOut({ teamId: sameTeam(teamId) })
  const bots = (
    await agentConversations()
      .find({ teamId: sameTeam(teamId) }, { projection: { sessionId: 1 } })
      .toArray()
  )
    .map((row) => row.sessionId)
    .filter((bot) => !bot.includes('#'))

  for (let at = 0; at < bots.length; at += 100) {
    const marks = await whatsappNumberCollection()
      .find({ _id: { $in: bots.slice(at, at + 100) } }, { projection: { generation: 1 } })
      .toArray()
    const accounts = marks.flatMap((mark) =>
      Array.from({ length: (mark.generation ?? 0) + 1 }, (_, attempt) =>
        sessionAccount(mark._id, attempt),
      ),
    )
    const taken = new Set(
      (
        await whatsappNumberCollection()
          .find(
            { _id: { $in: accounts.filter((account) => account.includes('#')) } },
            {
              projection: { _id: 1 },
            },
          )
          .toArray()
      ).map((row) => row._id),
    )

    await whatsappSessionCollection().deleteMany({
      account: { $in: accounts.filter((account) => !taken.has(account)) },
    })
  }
}

const RETIRED =
  'A retired mark holds only a bot id and a counter, and refuses any later write to that sign-in'

export const WHATSAPP_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_whatsapp_numbers',
    holds: "Each bot's WhatsApp number, its state and settings",
    exported: false,
    why: 'A sign-in to WhatsApp is a credential',
    eraseTeam: (teamId) => signedOut({ teamId: sameTeam(teamId) }),
    // The number is the phone of the person who paired it.
    eraseAccount: (userId) => signedOut({ ownerId: userId }),
    keptBecause: RETIRED,
  },
  {
    collection: 'mexerica_whatsapp_sessions',
    holds: "The sealed keys of each bot's WhatsApp sign-in",
    exported: false,
    why: 'A sign-in to WhatsApp is a credential',
    eraseTeam: eraseTeamSessions,
  },
  {
    collection: 'mexerica_whatsapp_session_clears',
    holds: "When each bot's WhatsApp sign-in was last cleared",
    exported: false,
    why: 'A record of the sign-in, not of the team',
    keptBecause: RETIRED,
  },
]
