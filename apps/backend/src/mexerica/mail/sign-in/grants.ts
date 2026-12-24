// The tokens of the accounts a person signed in to here: renewed, given back and never shown.
import { randomUUID } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { GoogleCalendarError } from '../../google-calendar/google-http'
import { revokeGrant } from '../../google-calendar/google-oauth'
import { queueGoogleRevocation } from '../../google-direct-revocations'
import { eraseMailAccounts, mailAccounts, openFor, owned, sealFor } from '../accounts'
import { mailErrors } from '../errors'

import { gmailClient, gmailRenew } from './gmail'

import type { GoogleFetch } from '../../google-calendar/google-http'
import type { AccountRow, DirectGrant, GmailRow } from '../accounts'
import type { MailAccess } from '../contract'
import type { MailScope } from '../plugin'
import type { Filter } from 'mongodb'

export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number | null }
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
const refuse = (row: GmailRow, { version }: DirectGrant) =>
  mailAccounts().updateOne(
    { _id: row._id, 'direct.version': version },
    {
      $set: { status: 'reconnect', 'direct.version': randomUUID() },
      $unset: { 'direct.secret': '', 'direct.lease': '' },
    },
  )

/**
 * The token for one request. The account is read again each time, so one removed, switched back or
 * without this permission stops here. One renewal at a time, kept only if nothing changed meanwhile.
 * `rejected` is a token the provider no longer takes, whatever its date says.
 */
export async function tokenFor(
  account: Pick<AccountRow, '_id' | 'teamId' | 'ownerUserId'>,
  access: MailAccess,
  deps: SignInDeps = {},
  rejected?: string,
): Promise<string> {
  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  const scope = scopeOf(account)
  const waitUntil = now() + WAIT_TOTAL_MS

  for (;;) {
    const client = gmailClient()

    if (!client) throw mailErrors.gmailOff()
    const row = await mailAccounts().findOne({ ...owned(scope), _id: account._id })
    const direct = row?.provider === 'gmail' ? row.direct : undefined

    if (!row || row.provider !== 'gmail' || !direct?.secret) throw mailErrors.signInAgain()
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
      const given = await gmailRenew(client, tokens.refreshToken, deps.fetch, now())

      next = {
        accessToken: given.accessToken,
        // Google sends a new one only when it replaces it.
        refreshToken: given.refreshToken ?? tokens.refreshToken,
        expiresAt: given.expiresAt,
      }
    } catch (error) {
      if (error instanceof GoogleCalendarError && error.reason === 'invalid_grant') {
        await refuse(row, direct)
        throw mailErrors.signInAgain()
      }
      await mailAccounts().updateOne(held, { $unset: { 'direct.lease': '' } })
      throw mailErrors.gmailUnreachable()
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
 * Gives a sign-in back to Google. Google ends every token the person gave this app at once, so it
 * is only asked when no other account here still uses the same Google account.
 */
export async function giveBack(
  scope: MailScope,
  subject: string,
  tokens: Pick<Tokens, 'accessToken' | 'refreshToken'>,
  { fetch }: SignInDeps = {},
  later = true,
): Promise<void> {
  const used = { 'direct.subject': subject, 'direct.secret': { $exists: true } }

  if (await mailAccounts().countDocuments(used, { limit: 1 })) return
  if (await revokeGrant(tokens, fetch)) return
  logEvent('warn', 'mail.sign_in.revoke_failed', { queued: later })
  if (later) {
    await queueGoogleRevocation({
      ...scope,
      provider: 'gmail',
      subject,
      token: tokens.refreshToken ?? tokens.accessToken,
    })
  }
}

/** After its row is gone or no longer has it: a failure here cannot bring the access back. */
export async function giveBackFrom(row: AccountRow, deps?: SignInDeps, later = true) {
  if (row.provider !== 'gmail' || !row.direct?.secret) return
  try {
    const scope = scopeOf(row)
    const tokens = openFor<Tokens>(scope, row._id, row.direct.secret)

    await giveBack(scope, row.direct.subject, tokens, deps, later)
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
