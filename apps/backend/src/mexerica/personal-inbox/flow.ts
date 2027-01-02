// Connecting a source: the app starts, the browser goes to the source and back to this server, and
// the app that started claims the result with a one-time code of ours.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { codeChallenge } from '../google-calendar/google-oauth'
import { openCalendar, sealCalendar } from '../google-calendar/seal'
import { randomToken, sha256 } from '../google-calendar/store'
import { currentEntry, notMember, stillMember } from '../official-mcp/membership'

import { erasePending, eraseWhere, revokeUnlessHeld } from './accounts'
import {
  availableProvider,
  inboxCallbackUri,
  inboxUnavailable,
  requireProvider,
} from './availability'
import {
  accountContext,
  inboxAccounts,
  inboxMarks,
  inboxPending,
  pendingContext,
  ready,
} from './store'

import type { InboxAccountRow, InboxPendingRow } from './store'
import type { InboxDeps, InboxGrant, InboxIdentity, InboxSource } from './types'

const PENDING_TTL_MS = 10 * 60_000
const INITIATOR = /^[A-Za-z0-9_-]{32,128}$/u

type Approved = { grant: InboxGrant; identity: InboxIdentity }

export async function startSignIn(
  input: {
    teamId: string
    userId: string
    source: InboxSource
    initiator: string
    /** The account signing in again; what it could write is asked for again. */
    accountId?: string
    write?: boolean
  },
  deps: InboxDeps = {},
): Promise<{ authorizeUrl: string; expiresAt: string }> {
  const provider = requireProvider(input.source, input.teamId)

  if (!INITIATOR.test(input.initiator)) {
    throw new AppError(400, 'invalid_request', 'A sign-in needs the app instance proof')
  }
  await ready()
  const { teamId, userId, source } = input
  const membership = await currentEntry(teamId, userId)

  if (membership === null) throw notMember()
  const again =
    input.accountId && ObjectId.isValid(input.accountId)
      ? await inboxAccounts().findOne({
          teamId,
          userId,
          source,
          _id: new ObjectId(input.accountId),
        })
      : null
  const write = input.write === true || provider.replies?.allowed(again?.scopes ?? []) === true
  const state = randomToken()
  const verifier = randomToken()
  const _id = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const expiresAt = new Date(now + PENDING_TTL_MS)

  await erasePending({ teamId, userId, source }, deps)
  await inboxPending().insertOne({
    _id,
    teamId,
    userId,
    membership,
    source,
    phase: 'authorizing',
    ...(write && { write }),
    initiatorHash: sha256(input.initiator),
    secret: sealCalendar(verifier, pendingContext(_id, 'secret')),
    createdAt: new Date(now),
    expiresAt,
  })

  return {
    authorizeUrl: provider.authorizeUrl({
      redirectUri: inboxCallbackUri()!,
      state,
      codeChallenge: codeChallenge(verifier),
      ...(write && { write }),
    }),
    expiresAt: expiresAt.toISOString(),
  }
}

export type CallbackResult = { state: string; code: string } | { error: string }

/** The source's redirect. The state is taken once, before the code is used. */
export async function finishCallback(
  query: { code?: string; state?: string; error?: string },
  deps: InboxDeps = {},
): Promise<CallbackResult> {
  const state = query.state ?? ''

  if (!state || state.length > 256) return { error: 'personal_inbox_not_found' }
  await ready()
  const _id = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const pending = await inboxPending().findOneAndUpdate(
    { _id, phase: 'authorizing', expiresAt: { $gt: new Date(now) } },
    { $set: { phase: 'exchanging' } },
    { returnDocument: 'after' },
  )

  if (!pending) return { error: 'personal_inbox_not_found' }
  const fail = async (error: string) => {
    await inboxPending().deleteOne({ _id })

    return { error }
  }
  const provider = availableProvider(pending.source, pending.teamId)

  if (!provider) return fail('personal_inbox_unavailable')
  if (query.error !== undefined) return fail('access_denied')
  if (!query.code || query.code.length > 4096) return fail('personal_inbox_not_found')
  let approved: Approved

  try {
    approved = await provider.exchange(
      {
        code: query.code,
        redirectUri: inboxCallbackUri()!,
        verifier: openCalendar(pending.secret, pendingContext(_id, 'secret')),
        ...(pending.write && { write: true }),
      },
      deps,
    )
  } catch {
    return fail('personal_inbox_failed')
  }
  const code = randomToken()
  const kept = await inboxPending().updateOne(
    { _id, phase: 'exchanging' },
    {
      $set: {
        phase: 'approved',
        approved: sealCalendar(JSON.stringify(approved), pendingContext(_id, 'approved')),
        codeHash: sha256(code),
        expiresAt: new Date(now + PENDING_TTL_MS),
      },
    },
  )

  if (kept.matchedCount === 0) {
    await refuseGrant(pending.source, approved, deps)

    return { error: 'personal_inbox_not_found' }
  }

  return { state, code }
}

/** A sign-in that is not kept: its authorization ends, unless the account is in use. */
const refuseGrant = (source: InboxSource, { grant, identity }: Approved, deps: InboxDeps) =>
  revokeUnlessHeld({ source, ...identity }, () => grant, deps)

/** One account per source, workspace and external user: signing in again renews it. */
async function keep(
  pending: InboxPendingRow,
  { grant, identity }: Approved,
  deps: InboxDeps,
): Promise<InboxAccountRow> {
  const { teamId, userId, membership, source } = pending
  const { externalUserId, workspaceId, name, person, workspace } = identity
  const where = { teamId, userId, source, workspaceId, externalUserId }
  const now = new Date(deps.now?.() ?? Date.now())
  const previous = await inboxAccounts().findOne(where)
  const _id = previous?._id ?? new ObjectId()
  const fields = { membership, name, person, workspace, status: 'active' as const, updatedAt: now }
  const authorization = {
    scopes: grant.scopes,
    grant: sealCalendar(JSON.stringify(grant), accountContext({ _id })),
  }

  if (!previous) {
    const row: InboxAccountRow = {
      _id,
      ...where,
      ...fields,
      ...authorization,
      generation: 1,
      createdAt: now,
    }

    await inboxAccounts().insertOne(row)

    return row
  }
  if (previous.membership !== membership) {
    await inboxMarks().deleteMany({ accountId: _id.toHexString() })
  }
  const writes = (scopes: string[]) =>
    availableProvider(source, teamId)?.replies?.allowed(scopes) === true
  // The same account connected again, without writing, keeps the authorization that still writes.
  const keepsHeld =
    previous.status === 'active' &&
    previous.membership === membership &&
    writes(previous.scopes) &&
    !writes(grant.scopes)
  const updated = await inboxAccounts().findOneAndUpdate(
    { _id, generation: previous.generation },
    {
      $set: { ...fields, ...(!keepsHeld && authorization) },
      $inc: { generation: 1 },
      $unset: { lease: '' },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw new Error('changed')

  return updated
}

/** The app that started claims the authorization: same person, team, app instance and code. */
export async function completeSignIn(
  input: { teamId: string; userId: string; state: string; code: string; initiator: string },
  deps: InboxDeps = {},
): Promise<{ source: InboxSource; accountId: string }> {
  await ready()
  const _id = sha256(input.state)
  const pending = await inboxPending().findOneAndDelete({
    _id,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'approved',
    codeHash: sha256(input.code),
    initiatorHash: sha256(input.initiator),
    expiresAt: { $gt: new Date(deps.now?.() ?? Date.now()) },
  })

  if (!pending?.approved) {
    throw new AppError(404, 'personal_inbox_not_ready', 'No approved sign-in is waiting')
  }
  const approved = JSON.parse(
    openCalendar(pending.approved, pendingContext(_id, 'approved')),
  ) as Approved
  const refuse = async (error: AppError): Promise<never> => {
    await refuseGrant(pending.source, approved, deps)
    throw error
  }

  if (!availableProvider(pending.source, pending.teamId)) return refuse(inboxUnavailable())
  if (!(await stillMember(pending))) return refuse(notMember())
  const row = await keep(pending, approved, deps).catch(() =>
    refuse(new AppError(409, 'personal_inbox_busy', 'Another change finished first; try again')),
  )

  // A departure that ran while this was written did not see it: close it here.
  if (!(await stillMember(row))) {
    await eraseWhere({ teamId: input.teamId, userId: input.userId }, deps)
    throw notMember()
  }
  logEvent('info', 'mexerica.personal_inbox.connected', { source: row.source })

  return { source: row.source, accountId: row._id.toHexString() }
}
