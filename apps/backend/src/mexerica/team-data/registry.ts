// What Mexerica keeps in its own collections, and what happens to each piece when a team is
// exported to a ZIP, imported from one, deleted, or when its person deletes the account (MEP-183).
// Every collection Mexerica creates is listed here; registry.test.ts fails on one that is not.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { PLUGINS_BRAND_NAME } from '../brand'
import {
  deleteAllComposioConnections,
  deleteTeamComposioConnections,
} from '../composio-connection-flow'
import { composioConnections, pendingConnections } from '../composio-connections'
import { deleteAllVoiceKeys } from '../voice/key-store'

import type { Exclusion } from '@/lib/team-migration/report'
import type { ClientSession } from 'mongodb'

export type TeamDataEntry = {
  collection: string
  holds: string
  /**
   * Nothing of Mexerica's travels in the team ZIP yet: the ZIP's parts are fixed, and an extra
   * part would make the ZIP unreadable to a server one version behind. Data that should travel
   * needs that part designed first.
   */
  exported: false
  why: string
  /** Lines added to the ZIP's reconnect checklist, for what the person must set up again. */
  reconnect?: (teamId: string, session: ClientSession) => Promise<Exclusion[]>
  /** Erases the team's rows once a deleted team's 30 days are over. */
  eraseTeam?: (teamId: string) => Promise<unknown>
  /** Erases the person's rows once their account deletion is due. */
  eraseAccount?: (userId: string) => Promise<unknown>
  /** Rows a Mongo TTL index removes on its own, within this time. */
  expiresWithin?: string
  /** Why rows stay after a deletion, when they must. */
  keptBecause?: string
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const prefix = (value: string) => new RegExp(`^${escape(value)}`)
const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

/** Done only once the provider confirmed every revocation: a deferred one is tried on a later run. */
async function revoked(filter: { teamId: RegExp } | { userId: string }) {
  if (await pendingConnections().findOne(filter, { projection: { _id: 1 } }))
    throw new Error('Sign-in revocations are still pending at the provider')
}

type NameLists = { _id: string; revision: number; entries: { id: string }[] }

/**
 * Takes names out of every person's names list. The revision moves, so a rename that read the
 * list before cannot write the names back.
 */
async function pullNames(ids: RegExp | string[]) {
  const entry = { id: ids instanceof RegExp ? ids : { $in: ids } }

  await db()
    .collection<NameLists>('mexerica_connection_names')
    .updateMany(
      { entries: { $elemMatch: entry } },
      { $pull: { entries: entry }, $inc: { revision: 1 } },
    )
}

/** The ids under which people named the team's connections, found through the connections. */
async function connectionNameIds(teamId: string) {
  const ids: string[] = []

  for await (const { _id } of composioConnections().find({ teamId }, { projection: { _id: 1 } })) {
    const id = _id.toHexString()

    ids.push(id, `personal:${id}`, `team:${teamId}:${id}`)
  }

  return ids
}

async function pullConnectionNames(ids: string[]) {
  for (let at = 0; at < ids.length; at += 1000) await pullNames(ids.slice(at, at + 1000))
}

/** Erasers for the sign-ins, given what removes them at the provider. */
export const signInErasers = (
  removeTeam: (teamId: string) => Promise<unknown>,
  removeAll: (userId: string) => Promise<unknown>,
) => ({
  eraseTeam: async (teamId: string) => {
    // An id written in other letter case is the same team.
    const same = new RegExp(`^${escape(teamId)}$`, 'i')
    const spellings = new Set([teamId])

    for (const store of [composioConnections(), pendingConnections()])
      for (const spelling of (await store.distinct('teamId', { teamId: same })) as string[])
        spellings.add(spelling)
    for (const id of spellings) {
      // The names first: once a connection is gone, nothing says which names were its. Again
      // after, for a rename that was under way while the provider revoked it.
      const ids = await connectionNameIds(id)

      await pullConnectionNames(ids)
      await removeTeam(id)
      await pullConnectionNames(ids)
    }
    await revoked({ teamId: same })
  },
  eraseAccount: async (userId: string) => {
    await removeAll(userId)
    await revoked({ userId })
  },
})

const signIns = signInErasers(deleteTeamComposioConnections, deleteAllComposioConnections)

/** The account itself was erased, so nothing can write for it again. */
export const identityGone = async (userId: string) =>
  ObjectId.isValid(userId) &&
  !(await users().findOne({ _id: new ObjectId(userId) }, { projection: { _id: 1 } }))

export const MEXERICA_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_connection_names',
    holds: 'The names people give their connections',
    exported: false,
    why: 'Each name belongs to a connection, and connections are not migrated',
    eraseTeam: async (teamId) => {
      await collection('mexerica_connection_names').deleteMany({
        _id: { $in: [prefix(`team:${teamId}:`), new RegExp(`^mcp:${escape(teamId)}$`)] },
      })
      // A person's own names list holds the names of their connections in every team.
      await pullNames(prefix(`team:${teamId}:`))
    },
    eraseAccount: (userId) =>
      collection('mexerica_connection_names').deleteMany({
        _id: prefix(`personal:${userId}:`),
      }),
  },
  {
    collection: 'mexerica_composio_connections',
    holds: `Each person's ${PLUGINS_BRAND_NAME} sign-ins in a team`,
    exported: false,
    why: 'A sign-in to another service is a credential',
    // One line for the whole team: the exporter does not see which services each member connected.
    reconnect: async (teamId, session) =>
      (await composioConnections().findOne({ teamId }, { session, projection: { _id: 1 } }))
        ? [
            {
              category: 'mexerica:plugins-connection',
              reason: `${PLUGINS_BRAND_NAME} sign-ins are personal credentials and are not migrated`,
              nextAction: `Each member connects their services again through ${PLUGINS_BRAND_NAME}, names them and chooses again which Bots may use them`,
            },
          ]
        : [],
    ...signIns,
  },
  {
    collection: 'mexerica_composio_connection_pending',
    holds: 'Sign-ins started and not finished, and revocations still to confirm',
    exported: false,
    why: 'Work in progress against another service',
    ...signIns,
  },
  {
    collection: 'mexerica_composio_members',
    holds: 'A counter per person that serializes their sign-ins',
    exported: false,
    why: 'Internal lock',
    // Its removal mark blocks new sign-ins, so it stays while the account can still sign in.
    eraseAccount: async (userId) => {
      if (await identityGone(userId))
        await collection('mexerica_composio_members').deleteOne({ _id: userId })
    },
  },
  {
    collection: 'mexerica_composio_action_log',
    holds: `What each Bot did through a ${PLUGINS_BRAND_NAME} connection`,
    exported: false,
    why: 'Audit record of the source server',
    eraseTeam: (teamId) => collection('mexerica_composio_action_log').deleteMany({ teamId }),
    eraseAccount: (userId) =>
      collection('mexerica_composio_action_log').deleteMany({ ownerUserId: userId }),
    expiresWithin: '180 days',
  },
  {
    collection: 'mexerica_composio_action_rate',
    holds: 'Per-minute counters of Bot actions',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 minutes',
  },
  {
    collection: 'mexerica_connection_policies',
    holds: 'Which Bot may use which connection, and for what',
    exported: false,
    why: 'Each rule names a connection, and connections are not migrated',
    reconnect: async (teamId, session) =>
      (await collection('mexerica_connection_policies').findOne({ teamId }, { session }))
        ? [
            {
              category: 'mexerica:connection-permissions',
              reason:
                'What each Bot may do with each connection belongs to connections that are not migrated',
              nextAction:
                'After reconnecting, choose again in each Bot which connections it may use',
            },
          ]
        : [],
    eraseTeam: (teamId) => collection('mexerica_connection_policies').deleteMany({ teamId }),
  },
  {
    collection: 'mexerica_gmail_account_owners',
    holds: "A person's Gmail account list version",
    exported: false,
    why: 'Belongs to personal credentials',
    eraseAccount: (userId) =>
      collection('mexerica_gmail_account_owners').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_gmail_policy_migrations',
    holds: 'Marks that a Bot’s Gmail rules were moved to the general rules',
    exported: false,
    why: 'Internal upgrade marker',
    eraseTeam: (teamId) =>
      collection('mexerica_gmail_policy_migrations').deleteMany({
        _id: prefix(`${teamId}:`),
      }),
  },
  {
    collection: 'mexerica_ai_gateway_usage',
    holds: 'Usage of the included AI models, per person and team',
    exported: false,
    why: 'Usage record of the source server',
    eraseTeam: (teamId) => collection('mexerica_ai_gateway_usage').deleteMany({ teamId }),
    eraseAccount: (userId) => collection('mexerica_ai_gateway_usage').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_ai_gateway_counters',
    holds: 'Daily counters of the included AI models',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_voice_keys',
    holds: "Each person's sealed voice keys",
    exported: false,
    why: 'A key is a secret, and it belongs to the person, not the team',
    reconnect: () =>
      Promise.resolve([
        {
          category: 'mexerica:voice-keys',
          reason: 'Voice keys are personal secrets and stay with each account on the source server',
          nextAction: 'On another server, each member adds their voice keys again in Settings',
        },
      ]),
    eraseAccount: deleteAllVoiceKeys,
  },
  {
    collection: 'mexerica_voice_counters',
    holds: 'Per-person voice usage counters',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: 'two of its counting windows',
  },
  {
    collection: 'mexerica_reaction_preferences',
    holds: "Each person's choice for the bot's reactions and emoji",
    exported: false,
    why: 'A preference of the account, not of the team',
    eraseAccount: (userId) =>
      collection('mexerica_reaction_preferences').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_data_erasures',
    holds: 'Which deleted team or account already had this data erased, and when',
    exported: false,
    why: 'Record of the source server',
    keptBecause: 'It is the proof of the erasure, and holds only an internal id and a date',
  },
]

/** The checklist lines Mexerica adds to a team ZIP, after the ones the ZIP already has. */
export async function writeMexericaReconnect(
  teamId: string,
  session: ClientSession,
  exclusions: Exclusion[],
) {
  for (const entry of MEXERICA_TEAM_DATA)
    if (entry.reconnect) exclusions.push(...(await entry.reconnect(teamId, session)))
}
