// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Bot permissions on Linear accounts, per person and Bot: on by default (every verb), with a "new
// Bots" default line (*) so a Bot without its own row follows it. A Bot only ever gets rows for the
// person who owns it, and a workspace grant is written by each member for their own Bots.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { canUseBinding } from '@/lib/byos/access'
import { findLinearWorkspace } from '@/lib/byos/account-integrations'
import { AppError } from '@/lib/errors'
import { personalCredentials } from '@/models'

import {
  DEFAULT_BOT,
  grantsForAccount,
  keyView,
  newBotsDefault,
  notFound,
  oauthSummaryOf,
  oauthView,
  workspaceView,
} from './connections'
import { linearGrants, linearKeys, ready } from './store'
import { LINEAR_VERBS } from './types'

import type { Owner } from './connections'
import type { LinearKeyConnection } from './store'
import type { LinearAccountView, LinearVerb } from './types'
import type { LinearWorkspaceBinding, PersonalCredential } from '@/models'

export type LinearAccountRef =
  | { id: string; source: 'key'; row: LinearKeyConnection }
  | { id: string; source: 'oauth'; credential: PersonalCredential }
  | { id: string; source: 'workspace'; binding: LinearWorkspaceBinding }

const decode = (raw: string) => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

const invalidVerbs = () =>
  new AppError(400, 'invalid_request', 'Choose read, create, edit or comment')

/** The verbs accepted from the app: only the four, canonical order and no duplicates. */
export function normalizeVerbs(raw: unknown): LinearVerb[] {
  if (!Array.isArray(raw)) throw invalidVerbs()
  for (const value of raw) {
    if (typeof value !== 'string' || !LINEAR_VERBS.includes(value as LinearVerb))
      throw invalidVerbs()
  }
  const chosen = new Set(raw as LinearVerb[])

  return LINEAR_VERBS.filter((verb) => chosen.has(verb))
}

export async function resolveAccountRef(owner: Owner, raw: string): Promise<LinearAccountRef> {
  const match = /^(key|oauth|workspace):([a-f0-9]{24})$/iu.exec(decode(raw))

  if (!match) throw notFound()
  const [, source, hex] = match
  const id = `${source}:${hex}`
  const _id = new ObjectId(hex)

  if (source === 'key') {
    const row = await linearKeys().findOne({
      _id,
      teamId: owner.teamId,
      userId: owner.userId,
      membership: owner.membership,
    })

    if (!row) throw notFound()

    return { id, source: 'key', row }
  }
  if (source === 'oauth') {
    const credential = await personalCredentials().findOne({
      _id,
      userId: owner.userId,
      provider: 'linear',
    })

    if (!credential || (credential.teamId && credential.teamId !== owner.teamId)) throw notFound()

    return { id, source: 'oauth', credential }
  }
  if (!ObjectId.isValid(owner.teamId)) throw notFound()
  const binding = await findLinearWorkspace(new ObjectId(owner.teamId), _id)

  if (!binding || !canUseBinding(binding.access, owner.userId, owner.teamRole)) throw notFound()

  return { id, source: 'workspace', binding }
}

async function accountView(owner: Owner, ref: LinearAccountRef): Promise<LinearAccountView> {
  const grants = await grantsForAccount(owner, ref.id)

  if (ref.source === 'key') return keyView(ref.row, grants)
  if (ref.source === 'oauth') return oauthView(oauthSummaryOf(ref.credential), grants)

  return workspaceView(ref.binding, owner, grants)
}

async function ownBot(owner: Owner, botId: string): Promise<boolean> {
  if (!botId || botId === DEFAULT_BOT) return false
  const bot = await agentConversations().findOne(
    { sessionId: botId, userId: owner.userId, teamId: owner.teamId },
    { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
  )

  return isLiveBotOf(bot, owner.userId, owner.teamId)
}

async function liveBotsOf(owner: Owner) {
  const bots = await agentConversations()
    .find(
      {
        userId: owner.userId,
        teamId: owner.teamId,
        kind: { $ne: 'channel' },
        avatar: { $type: 'string' },
        // Migrated Bots never had the old default. Never copy it into an individual grant.
        migratedBot: { $ne: true },
        archivedAt: { $exists: false },
      },
      { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
    )
    .toArray()

  return bots.filter((bot) => isLiveBotOf(bot, owner.userId, owner.teamId))
}

async function writeGrant(owner: Owner, account: string, botId: string, verbs: LinearVerb[]) {
  const now = new Date()

  await linearGrants().findOneAndUpdate(
    { teamId: owner.teamId, account, userId: owner.userId, botId },
    {
      $set: { verbs: [...verbs], membership: owner.membership, updatedAt: now },
      $inc: { revision: 1 },
      $setOnInsert: { _id: new ObjectId() },
    },
    { upsert: true, returnDocument: 'after' },
  )
}

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** Sets what one live Bot of the person may do on one account: one atomic write, revision + 1. */
export async function setAccountBot(
  owner: Owner,
  accountId: string,
  botId: string,
  rawVerbs: unknown,
): Promise<LinearAccountView> {
  const verbs = normalizeVerbs(rawVerbs)

  await ready()
  const ref = await resolveAccountRef(owner, accountId)

  if (!(await ownBot(owner, botId))) {
    throw new AppError(400, 'linear_bot_invalid', 'Choose your own live Bot in this team')
  }
  await writeGrant(owner, ref.id, botId, verbs)

  return accountView(owner, ref)
}

/**
 * Sets what a Bot with no row of its own gets. Reducing the default first gives every live Bot
 * without a row its own row with what it had, so nothing already allowed is taken away.
 */
export async function setNewBots(
  owner: Owner,
  accountId: string,
  rawVerbs: unknown,
): Promise<LinearAccountView> {
  const verbs = normalizeVerbs(rawVerbs)

  await ready()
  const ref = await resolveAccountRef(owner, accountId)
  const rows = await linearGrants()
    .find({ teamId: owner.teamId, userId: owner.userId, account: ref.id })
    .toArray()
  const fallback = rows.find((row) => row.botId === DEFAULT_BOT)
  const oldVerbs = fallback ? fallback.verbs : newBotsDefault()
  const reduces = oldVerbs.some((verb) => !verbs.includes(verb))

  if (reduces) {
    const ownRows = new Set(rows.filter((row) => row.botId !== DEFAULT_BOT).map((row) => row.botId))
    const now = new Date()

    for (const bot of await liveBotsOf(owner)) {
      if (ownRows.has(bot.sessionId)) continue
      try {
        await linearGrants().updateOne(
          { teamId: owner.teamId, account: ref.id, userId: owner.userId, botId: bot.sessionId },
          {
            $setOnInsert: {
              _id: new ObjectId(),
              membership: owner.membership,
              verbs: [...oldVerbs],
              revision: 1,
              updatedAt: now,
            },
          },
          { upsert: true },
        )
      } catch (error) {
        if (!isDuplicate(error)) throw error
      }
    }
  }
  await writeGrant(owner, ref.id, DEFAULT_BOT, verbs)

  return accountView(owner, ref)
}
