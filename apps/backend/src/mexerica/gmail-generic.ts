import { config } from '@/config'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { personalCredentials } from '@/models'

import { personalNameSource } from './connection-name-sources'
import { connectionNames } from './connection-names'
import {
  connectionPolicyStoreIn,
  ensureConnectionPolicyIndexes,
  mongoConnectionPolicyStore,
} from './connection-policy-store'

import type { ConnectionPolicy } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'

/**
 * Named Gmail accounts on the generic mechanisms: names from the connection names API and
 * access from the per bot and connection permissions. Off unless every piece it builds on is on.
 */
export const gmailGenericEnabled = () =>
  config.byos.mexericaGmailGeneric &&
  config.byos.mexericaGmailAccounts &&
  config.byos.mexericaConnectionNames

export const GMAIL_MANAGED_BY = 'connection-policies'

export type GmailBot = { teamId: string; botId: string; userId: string }

export type GmailGenericDeps = {
  store: ConnectionPolicyStore
  /** The owner's Gmail accounts in this team, oldest first. */
  accounts(userId: string, teamId: string): Promise<string[]>
  /**
   * Runs `body` for `key` unless it already ran, with every write `body` makes through
   * the given store committed together with the key's marker, or none at all.
   */
  once(key: string, body: (store: ConnectionPolicyStore) => Promise<void>): Promise<void>
}

const migrations = () =>
  db().collection<{ _id: string; at: Date }>('mexerica_gmail_policy_migrations')

export const defaultGmailGenericDeps: GmailGenericDeps = {
  store: mongoConnectionPolicyStore,
  accounts: async (userId, teamId) =>
    (
      await personalCredentials()
        .find({ provider: 'gmail', userId, teamId }, { projection: { _id: 1 } })
        .sort({ createdAt: 1, _id: 1 })
        .toArray()
    ).map(({ _id }) => _id.toHexString()),
  once: async (key, body) => {
    await ensureConnectionPolicyIndexes()
    for (let attempt = 0; attempt < 4; attempt++) {
      if (await migrations().findOne({ _id: key }, { projection: { _id: 1 } })) return
      try {
        await withTransaction(async (session) => {
          if (await migrations().findOne({ _id: key }, { projection: { _id: 1 }, session })) return
          await body(connectionPolicyStoreIn(session))
          await migrations().insertOne({ _id: key, at: new Date() }, { session })
        })

        return
      } catch (error) {
        if (!(error instanceof MigrationConflict) && !isDuplicateKey(error)) throw error
      }
    }
    throw new AppError(503, 'gmail_migration_busy', 'Gmail access is being updated; try again')
  },
}

/** A write in the migration lost to another one; the whole unit is retried. */
class MigrationConflict extends Error {}

const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

const pair = ({ teamId, botId }: GmailBot, id: string) => ({
  teamId,
  botId,
  connection: `personal:${id}`,
})

/**
 * What one bot keeps when its Gmail access moves to the generic permissions: the account it
 * used stays open with every action, as its token was handed out whole; every other account
 * of the owner is closed, even one that was listed but not in use. Nothing is widened.
 */
const isOpen = (policy: ConnectionPolicy | null) =>
  policy !== null &&
  (policy.mode === 'all' || (policy.mode === 'selected' && policy.effects.length > 0))

export function gmailMigrationPlan(accountIds: readonly string[], activeId: string | null) {
  return accountIds.map((id) => ({
    id,
    mode: id === activeId ? ('all' as const) : ('none' as const),
  }))
}

/** Runs once per bot. A pair the owner already chose is left as it is. */
export async function migrateGmailBot(
  bot: GmailBot,
  activeId: string | null,
  deps: GmailGenericDeps = defaultGmailGenericDeps,
): Promise<void> {
  const plan = gmailMigrationPlan(await deps.accounts(bot.userId, bot.teamId), activeId)

  await deps.once(`${bot.teamId}:${bot.botId}`, async (store) => {
    for (const { id, mode } of plan) {
      const current = await store.read(pair(bot, id))
      // A choice saved here could not reach an account the Gmail-only rule kept out of use.
      // Opening it now would widen access, so the owner confirms it again.
      const closes = current !== null && mode === 'none' && current.mode !== 'none'

      if (current && !closes) continue
      const saved = await store.save(
        pair(bot, id),
        { mode, effects: [] },
        current?.revision ?? 0,
        'gmail-migration',
      )

      if (!saved) throw new MigrationConflict()
    }
  })
}

/** The owner's Gmail accounts this bot may use: only those with an open permission. */
export async function openGmailAccounts(
  bot: GmailBot,
  deps: GmailGenericDeps = defaultGmailGenericDeps,
): Promise<string[]> {
  const ids = await deps.accounts(bot.userId, bot.teamId)
  const policies = await Promise.all(ids.map((id) => deps.store.read(pair(bot, id))))

  return ids.filter((_, index) => isOpen(policies[index] ?? null))
}

/**
 * The account a bot's Gmail call uses. A named account must be open; without one, the only
 * open account is used, and with several the bot must name one.
 */
export async function genericGmailAccount(
  bot: GmailBot,
  activeId: string | null,
  requested: string | undefined,
  deps: GmailGenericDeps = defaultGmailGenericDeps,
): Promise<string> {
  await migrateGmailBot(bot, activeId, deps)
  const open = await openGmailAccounts(bot, deps)

  if (requested !== undefined) {
    if (!open.includes(requested)) {
      throw new AppError(
        403,
        'personal_credential_not_selected',
        'This Gmail account is not enabled for this bot',
      )
    }

    return requested
  }
  if (open.length === 1) return open[0]!
  throw new AppError(
    409,
    'personal_credential_account_required',
    open.length
      ? 'Several Gmail accounts are enabled for this bot: pass the connectionId of one of them.'
      : 'Ask the owner to enable a Gmail account for this bot in Bot details before using Gmail.',
  )
}

/** Gmail display names from the connection names API, by account id. */
export async function gmailDisplayNames(userId: string): Promise<Map<string, string>> {
  const source = personalNameSource('gmail', userId)

  if (!source) return new Map()
  const rows = await connectionNames(`personal:${userId}:gmail`, source.label, source.load)

  return new Map(rows.map(({ id, displayName }) => [id, displayName]))
}
