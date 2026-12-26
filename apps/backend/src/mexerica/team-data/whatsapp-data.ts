// What WhatsApp by bot keeps for a team and for a person, for the registry (MEP-183).
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import { eraseDrafts } from '../whatsapp/draft-store'
import { inboxContacts, inboxes, inboxMessages } from '../whatsapp/inbox-docs'
import { whatsappNumberCollection } from '../whatsapp/numbers'
import { whatsappSessionCollection } from '../whatsapp/session-rows'
import { sessionAccount, vaultBot } from '../whatsapp/session-vault'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

type NumberFilter = { teamId: RegExp } | { ownerId: string }
const STILL_SIGNED_IN = 'A WhatsApp number is still signed in; its sweep signs it out first'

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

  if (live) throw new Error(STILL_SIGNED_IN)
}

type Owner = { teamId: RegExp } | { userId: string }

/**
 * The bots of a team or a person: a bot is theirs when its conversation (unique by id) is. Only a
 * bot id the bridge accepts ever had a session or an inbox, so no other is read.
 */
async function botsOf(owner: Owner) {
  return (
    await agentConversations()
      .find(owner, { projection: { sessionId: 1 } })
      .toArray()
  )
    .map((row) => row.sessionId)
    .filter(vaultBot)
}

/** Session rows left by any pairing attempt of these bots, counted by each one's retired mark. */
async function eraseSessionsOf(bots: string[]) {
  for (let at = 0; at < bots.length; at += 100) {
    const marks = await whatsappNumberCollection()
      .find(
        { _id: { $in: bots.slice(at, at + 100) } },
        { projection: { generation: 1, retired: 1 } },
      )
      .toArray()

    if (marks.some((mark) => !mark.retired)) throw new Error(STILL_SIGNED_IN)
    await whatsappSessionCollection().deleteMany({
      account: {
        $in: marks.flatMap((mark) =>
          Array.from({ length: (mark.generation ?? 0) + 1 }, (_, attempt) =>
            sessionAccount(mark._id, attempt),
          ),
        ),
      },
    })
  }
}

/**
 * Every inbox of these bots, with its contacts, messages, reply pace and wake record, once no
 * number of theirs is live.
 */
async function eraseInboxesOf(bots: string[]) {
  let found = 0

  for (let at = 0; at < bots.length; at += 100) {
    const botId = { $in: bots.slice(at, at + 100) }

    if (await whatsappNumberCollection().findOne({ _id: botId, retired: { $ne: true } })) {
      throw new Error(STILL_SIGNED_IN)
    }
    await eraseDrafts({ botId })
    await inboxMessages().deleteMany({ botId })
    await inboxContacts().deleteMany({ botId })
    await inboxes().deleteMany({ botId })
    // The bot's reply pace names the chats it answered; its wake record goes with it.
    found += await eraseMarks({ _id: botId })
  }

  return found
}

const LATE_WRITES =
  "A bot's WhatsApp reply or wake was still there; the next pass checks that none came back"

/**
 * Pace and wake records of these bots whose number is retired or gone. Each goes only as it was
 * read, so a number paired again keeps what it wrote since. Returns how many it found, even one
 * that changed while read.
 */
async function eraseMarks(filter: { _id?: { $in: string[] } }) {
  let found = 0

  // A wake record changes its lease for a look and its next wake for a schedule; both must match.
  for (const [name, marks] of [
    ['mexerica_whatsapp_pace', ['by']],
    ['mexerica_whatsapp_wakes', ['lease', 'nextWakeAt', 'updatedAt']],
  ] as const) {
    const rows = db().collection<{ _id: string } & Record<string, unknown>>(name)
    const projection = Object.fromEntries([['_id', 1], ...marks.map((mark) => [mark, 1])])

    for await (const row of rows.find(filter, { projection })) {
      const live = await whatsappNumberCollection().findOne(
        { _id: row._id, retired: { $ne: true } },
        { projection: { _id: 1 } },
      )

      if (live) continue
      found++
      await rows.deleteOne({
        _id: row._id,
        ...Object.fromEntries(marks.map((mark) => [mark, row[mark] ?? null])),
      })
    }
  }

  return found
}

/** Any bot's, on every pass: a writer stopped between its write and its own check can leave one. */
const eraseLateWrites = () => eraseMarks({})

/** The inboxes go, and the erasure holds until a pass finds no reply or wake of these bots left. */
async function inboxesAndLateWrites(owner: Owner) {
  if (await eraseInboxesOf(await botsOf(owner))) throw new Error(LATE_WRITES)
}

/**
 * One deleted bot's sign-in and inbox (MEP-1606), once its number is retired. True while a late
 * reply or wake was still found, so the caller looks again.
 */
export async function eraseBotWhatsapp(botId: string) {
  if (!vaultBot(botId)) return false
  await eraseSessionsOf([botId])

  return (await eraseInboxesOf([botId])) > 0
}

const eraseTeamSessions = async (teamId: string) => {
  await signedOut({ teamId: sameTeam(teamId) })
  await eraseSessionsOf(await botsOf({ teamId: sameTeam(teamId) }))
}
const eraseAccountSessions = async (userId: string) => {
  await signedOut({ ownerId: userId })
  await eraseSessionsOf(await botsOf({ userId }))
}
const eraseTeamInboxes = async (teamId: string) => {
  await signedOut({ teamId: sameTeam(teamId) })
  await inboxesAndLateWrites({ teamId: sameTeam(teamId) })
}
const eraseAccountInboxes = async (userId: string) => {
  await signedOut({ ownerId: userId })
  await inboxesAndLateWrites({ userId })
}

const RETIRED =
  'A retired mark holds only a bot id and a counter, and refuses any later write to that sign-in'

export const WHATSAPP_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_whatsapp_drafts',
    holds: 'Private reply proposals pending review for up to one day',
    exported: false,
    why: 'Private correspondence with people outside the team',
    eraseTeam: async (teamId) => {
      await eraseDrafts({ teamId: sameTeam(teamId) })
    },
    eraseAccount: async (userId) => {
      await eraseDrafts({ userId })
    },
  },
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
    eraseAccount: eraseAccountSessions,
  },
  {
    collection: 'mexerica_whatsapp_session_clears',
    holds: "When each bot's WhatsApp sign-in was last cleared",
    exported: false,
    why: 'A record of the sign-in, not of the team',
    keptBecause: RETIRED,
  },
  {
    collection: 'mexerica_whatsapp_inboxes',
    holds: "Each bot's WhatsApp inbox and its sealed key",
    exported: false,
    why: 'Messages and contacts of a WhatsApp number are personal data of people outside the team',
    eraseTeam: eraseTeamInboxes,
    eraseAccount: eraseAccountInboxes,
  },
  {
    collection: 'mexerica_whatsapp_contacts',
    holds: "The sealed names and numbers a bot's WhatsApp talks with",
    exported: false,
    why: 'Messages and contacts of a WhatsApp number are personal data of people outside the team',
    eraseTeam: eraseTeamInboxes,
    eraseAccount: eraseAccountInboxes,
  },
  {
    collection: 'mexerica_whatsapp_messages',
    holds: 'The sealed WhatsApp messages a bot received and sent',
    exported: false,
    why: 'Messages and contacts of a WhatsApp number are personal data of people outside the team',
    eraseTeam: eraseTeamInboxes,
    eraseAccount: eraseAccountInboxes,
  },
  {
    collection: 'mexerica_whatsapp_inbox_floors',
    holds:
      "The lowest generation a bot's WhatsApp inbox may still belong to, and when its owner last cleared it",
    exported: false,
    why: 'A record of the sign-in, not of the team',
    keptBecause:
      'It holds only a bot id, a counter and a date, and refuses any later inbox of a removed sign-in or history from before a clear',
  },
  {
    collection: 'mexerica_whatsapp_pace',
    holds: "Each bot's recent WhatsApp replies, by chat",
    exported: false,
    why: 'Messages and contacts of a WhatsApp number are personal data of people outside the team',
    eraseTeam: eraseTeamInboxes,
    eraseAccount: eraseAccountInboxes,
    sweep: eraseLateWrites,
  },
  {
    collection: 'mexerica_whatsapp_wakes',
    holds: "When each bot's WhatsApp next wakes, and which server copy is looking",
    exported: false,
    why: 'Internal state of a bot',
    eraseTeam: eraseTeamInboxes,
    eraseAccount: eraseAccountInboxes,
    sweep: eraseLateWrites,
  },
]
