// What WhatsApp by bot keeps for a team and for a person, for the registry (MEP-183).
import { agentConversations } from '@/lib/agent/db/shared'

import { whatsappNumberCollection } from '../whatsapp/numbers'
import { whatsappSessionCollection } from '../whatsapp/session-rows'
import { accountTwin, sessionAccount } from '../whatsapp/session-vault'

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
 * Session rows left by any pairing attempt of these bots, once each has retired. A bot is the
 * team's or the person's when its conversation (unique by id) is, and its attempts are those its
 * retired mark has counted; an account a live number's attempt also spells is left to it.
 */
async function eraseSessionsOf(owner: { teamId: RegExp } | { userId: string }) {
  const bots = (
    await agentConversations()
      .find(owner, { projection: { sessionId: 1 } })
      .toArray()
  ).map((row) => row.sessionId)

  for (let at = 0; at < bots.length; at += 100) {
    const marks = await whatsappNumberCollection()
      .find(
        { _id: { $in: bots.slice(at, at + 100) } },
        { projection: { generation: 1, retired: 1 } },
      )
      .toArray()

    if (marks.some((mark) => !mark.retired)) {
      throw new Error('A WhatsApp number is still signed in; its sweep signs it out first')
    }
    const attempts = marks.flatMap((mark) =>
      Array.from({ length: (mark.generation ?? 0) + 1 }, (_, attempt) => ({
        account: sessionAccount(mark._id, attempt),
        twin: accountTwin(mark._id, attempt),
      })),
    )
    const twins = attempts.flatMap(({ twin }) => (twin ? [twin] : []))
    const live = new Set(
      (
        await whatsappNumberCollection()
          .find({ _id: { $in: twins }, retired: { $ne: true } }, { projection: { _id: 1 } })
          .toArray()
      ).map((row) => row._id),
    )

    await whatsappSessionCollection().deleteMany({
      account: {
        $in: attempts.filter(({ twin }) => !twin || !live.has(twin)).map(({ account }) => account),
      },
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
    eraseTeam: async (teamId) => {
      await signedOut({ teamId: sameTeam(teamId) })
      await eraseSessionsOf({ teamId: sameTeam(teamId) })
    },
    eraseAccount: async (userId) => {
      await signedOut({ ownerId: userId })
      await eraseSessionsOf({ userId })
    },
  },
  {
    collection: 'mexerica_whatsapp_session_clears',
    holds: "When each bot's WhatsApp sign-in was last cleared",
    exported: false,
    why: 'A record of the sign-in, not of the team',
    keptBecause: RETIRED,
  },
]
