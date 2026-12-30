// The tokens of the accounts a person signed in to here: renewed, given back and never shown.
import { randomUUID } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { eraseMailAccounts, mailAccounts, openFor, owned, sealFor } from '../accounts'
import { mailErrors } from '../errors'

import { SIDES } from './providers'

import type { Tokens } from './providers'
import type { GoogleFetch } from '../../google-calendar/google-http'
import type { AccountRow, DirectGrant, GmailRow, OutlookRow } from '../accounts'
import type { MailAccess, SignInProvider } from '../contract'
import type { MailScope } from '../plugin'
import type { Filter } from 'mongodb'

export type SignInDeps = {
  fetch?: GoogleFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

const SKEW_MS = 60_000
/** Longer than a renewal may take, so one that is running keeps its turn. */
const LEASE_MS = 30_000
const WAIT_STEP_MS = 250
const WAIT_TOTAL_MS = 5_000

const scopeOf = (row: Pick<AccountRow, 'teamId' | 'ownerUserId'>): MailScope => ({
  teamId: row.teamId,
  userId: row.ownerUserId,
})

/** Refuses the tokens it holds, unless something newer was written. */
const refuse = (row: AccountRow, { version }: DirectGrant) =>
  mailAccounts().updateOne(
    { _id: row._id, 'direct.version': version },
    {
      $set: { status: 'reconnect', 'direct.version': randomUUID() },
      $unset: { 'direct.secret': '', 'direct.lease': '', followUps: '', followUpVersion: '' },
    },
  )

// A fresh sign-in can reuse the address and account id. Token renewal alone keeps the revision.
export function outlookGrant(row: OutlookRow) {
  return {
    _id: row._id,
    ownerUserId: row.ownerUserId,
    teamId: row.teamId,
    provider: 'outlook' as const,
    revision: row.revision,
    'direct.subject': row.direct.subject,
  }
}

/**
 * The token for one request. The account is read again each time, so one removed, switched back or
 * without this permission stops here. One renewal at a time, kept only if nothing changed meanwhile.
 * `rejected` is a token the provider no longer takes, whatever its date says.
 */
export async function tokenFor(
  account: OutlookRow | Pick<GmailRow, '_id' | 'teamId' | 'ownerUserId' | 'provider'>,
  access: MailAccess,
  deps: SignInDeps = {},
  rejected?: string,
): Promise<string> {
  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  const scope = scopeOf(account)
  const side = SIDES[account.provider]
  const waitUntil = now() + WAIT_TOTAL_MS

  for (;;) {
    const client = side.client()

    if (!client) throw side.off()
    const row = await mailAccounts().findOne(
      account.provider === 'outlook'
        ? outlookGrant(account)
        : { ...owned(scope), _id: account._id },
    )
    const direct = row?.provider === account.provider ? row.direct : undefined

    if (!row || !direct?.secret) throw mailErrors.signInAgain()
    if (access !== 'read' && !direct.access.includes(access)) throw mailErrors.accessNeeded(access)
    const tokens = openFor<Tokens>(scope, row._id, direct.secret)
    const fresh = tokens.expiresAt === null || tokens.expiresAt - SKEW_MS > now()

    if (fresh && tokens.accessToken !== rejected) return tokens.accessToken
    if (!tokens.refreshToken) {
      await refuse(row, direct)
      throw mailErrors.signInAgain()
    }
    const same = { _id: row._id, 'direct.version': direct.version }
    const id = randomUUID()
    const leased = await mailAccounts().updateOne(
      {
        ...same,
        $or: [
          { 'direct.lease': { $exists: false } },
          { 'direct.lease.until': { $lte: new Date(now()) } },
        ],
      },
      { $set: { 'direct.lease': { id, until: new Date(now() + LEASE_MS) } } },
    )

    if (!leased.modifiedCount) {
      if (now() >= waitUntil) throw mailErrors.busy()
      await sleep(WAIT_STEP_MS)
      continue
    }
    const held = { ...same, 'direct.lease.id': id }
    let next: Tokens

    try {
      const given = await side.renew(
        client,
        { refreshToken: tokens.refreshToken, access: direct.access },
        deps.fetch,
        now(),
      )

      next = {
        accessToken: given.accessToken,
        // It comes only when it replaces the one used: rarely from Google, always from Microsoft.
        refreshToken: given.refreshToken ?? tokens.refreshToken,
        expiresAt: given.expiresAt,
      }
    } catch (error) {
      if (side.ended(error)) {
        await refuse(row, direct)
        throw mailErrors.signInAgain()
      }
      await mailAccounts().updateOne(held, { $unset: { 'direct.lease': '' } })
      throw side.unreachable()
    }
    const kept = await mailAccounts().updateOne(held, {
      $set: { 'direct.secret': sealFor(scope, row._id, next), 'direct.version': randomUUID() },
      $unset: { 'direct.lease': '' },
    })

    if (kept.modifiedCount) return next.accessToken
    rejected = undefined
  }
}

/**
 * Gives a sign-in back to the provider. It ends every token the person gave this app at once, so it
 * is only asked when no other account here still uses the same one. Microsoft has no such request:
 * there the tokens are only forgotten, and the person takes the app out of their account.
 */
export async function giveBack(
  provider: SignInProvider,
  scope: MailScope,
  subject: string,
  tokens: Pick<Tokens, 'accessToken' | 'refreshToken'>,
  { fetch }: SignInDeps = {},
  later = true,
): Promise<void> {
  const { revocation } = SIDES[provider]

  if (!revocation) return
  const used = { provider, 'direct.subject': subject, 'direct.secret': { $exists: true } }

  if (await mailAccounts().countDocuments(used, { limit: 1 })) return
  if (await revocation.now(tokens, fetch)) return
  logEvent('warn', 'mail.sign_in.revoke_failed', { queued: later })
  if (later) await revocation.later(scope, subject, tokens.refreshToken ?? tokens.accessToken)
}

/** After its row is gone or no longer has it: a failure here cannot bring the access back. */
export async function giveBackFrom(row: AccountRow, deps?: SignInDeps, later = true) {
  if (row.provider === 'imap' || !row.direct?.secret) return
  try {
    const scope = scopeOf(row)
    const tokens = openFor<Tokens>(scope, row._id, row.direct.secret)

    await giveBack(row.provider, scope, row.direct.subject, tokens, deps, later)
  } catch (error) {
    logEvent('error', 'mail.sign_in.revoke_dropped', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/** Every account that matches: signed-in ones are given back, then all are removed. */
export async function eraseMailConnections(
  filter: Filter<AccountRow>,
  { later = false, ...deps }: SignInDeps & { later?: boolean } = {},
): Promise<void> {
  const signedIn = { $and: [filter, { direct: { $exists: true } }] } as Filter<AccountRow>

  for (;;) {
    const row = await mailAccounts().findOneAndDelete(signedIn)

    if (!row) break
    await giveBackFrom(row, deps, later)
  }
  await eraseMailAccounts(filter)
}
