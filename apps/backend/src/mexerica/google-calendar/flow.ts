import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { currentEntry, stillMember } from '../official-mcp/membership'

import {
  calendarClient,
  callbackUri,
  googleCalendarAvailable,
  requireGoogleCalendar,
} from './availability'
import {
  accountView,
  closeConnection,
  discardPending,
  finishClosing,
  revokeGrant,
  sweepAbandoned,
} from './connections'
import {
  accountOf,
  authorizeUrl,
  CALENDAR_EVENTS_SCOPE,
  CALENDAR_LIST_SCOPE,
  exchangeCode,
} from './google-oauth'
import { openCalendar, sealCalendar } from './seal'
import {
  connectionContext,
  googleCalendarConnections,
  googleCalendarPending,
  pendingContext,
  randomToken,
  ready,
  sha256,
} from './store'

import type { ConnectionDeps, GoogleCalendarAccountView } from './connections'
import type { GoogleCalendarConnection, GoogleCalendarGrant } from './store'

const PENDING_TTL_MS = 10 * 60_000
const INITIATOR = /^[A-Za-z0-9_-]{32,128}$/u
const MAX_ACCOUNTS = 5

const notMember = () =>
  new AppError(403, 'forbidden', 'Only a member of this team can connect a calendar here')

/** Starts connecting a Google account for the person in this team. */
export async function startSignIn(
  input: { teamId: string; userId: string; initiator: string },
  deps: ConnectionDeps = {},
): Promise<{ authorizeUrl: string; expiresAt: string }> {
  requireGoogleCalendar()
  if (!INITIATOR.test(input.initiator)) {
    throw new AppError(400, 'invalid_request', 'A sign-in needs the app instance proof')
  }
  await ready()
  const membership = await currentEntry(input.teamId, input.userId)

  if (membership === null) throw notMember()
  const redirectUri = callbackUri()!
  const client = calendarClient()

  await sweepAbandoned(deps).catch(() => 0)
  for (const older of await googleCalendarPending()
    .find({ teamId: input.teamId, userId: input.userId })
    .toArray())
    await discardPending(older, deps.fetch)
  const state = randomToken()
  const verifier = randomToken()
  const stateHash = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const expiresAt = new Date(now + PENDING_TTL_MS)

  await googleCalendarPending().insertOne({
    _id: stateHash,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'authorizing',
    initiatorHash: sha256(input.initiator),
    membership,
    verifier: sealCalendar(verifier, pendingContext(stateHash, 'verifier')),
    createdAt: new Date(now),
    expiresAt,
  })

  return {
    authorizeUrl: authorizeUrl({ clientId: client.clientId, redirectUri, state, verifier }),
    expiresAt: expiresAt.toISOString(),
  }
}

export type CallbackResult = { state: string; code: string } | { error: string }

/**
 * Google's redirect. The state is taken once before the code is exchanged; the grant is sealed
 * into the sign-in and the app gets only a one-time code of ours, never Google's.
 */
export async function finishCallback(
  query: { code?: string; state?: string; error?: string },
  deps: ConnectionDeps = {},
): Promise<CallbackResult> {
  if (!googleCalendarAvailable()) return { error: 'google_calendar_unavailable' }
  const state = query.state ?? ''

  if (!state || state.length > 256) return { error: 'google_calendar_not_found' }
  await ready()
  const stateHash = sha256(state)
  const now = new Date(deps.now?.() ?? Date.now())
  const pending = await googleCalendarPending().findOneAndUpdate(
    { _id: stateHash, phase: 'authorizing', expiresAt: { $gt: now } },
    { $set: { phase: 'exchanging' } },
    { returnDocument: 'after' },
  )

  if (!pending) return { error: 'google_calendar_not_found' }
  const fail = async (error: string) => {
    await googleCalendarPending().deleteOne({ _id: stateHash })

    return { error }
  }

  if (query.error !== undefined) return fail('access_denied')
  if (!query.code || query.code.length > 4096) return fail('google_calendar_not_found')
  let grant: GoogleCalendarGrant

  try {
    const tokens = await exchangeCode(
      calendarClient(),
      {
        code: query.code,
        redirectUri: callbackUri()!,
        verifier: openCalendar(pending.verifier, pendingContext(stateHash, 'verifier')),
      },
      deps.fetch,
      now.getTime(),
    )
    const account = await accountOf(tokens.accessToken, deps.fetch).catch(async (error) => {
      await revokeGrant({ ...tokens, subject: '', email: '' }, deps.fetch)
      throw error
    })

    grant = { ...tokens, ...account }
  } catch {
    return fail('google_calendar_exchange_failed')
  }
  // The person may untick the calendar boxes on Google's screen: nothing is kept then.
  if (
    !grant.scopes.includes(CALENDAR_EVENTS_SCOPE) ||
    !grant.scopes.includes(CALENDAR_LIST_SCOPE)
  ) {
    await revokeGrant(grant, deps.fetch)

    return fail('google_calendar_wrong_scopes')
  }
  const code = randomToken()
  const approved = await googleCalendarPending().updateOne(
    { _id: stateHash, phase: 'exchanging' },
    {
      $set: {
        phase: 'approved',
        grant: sealCalendar(JSON.stringify(grant), pendingContext(stateHash, 'grant')),
        codeHash: sha256(code),
        expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
      },
    },
  )

  if (approved.matchedCount === 0) {
    await revokeGrant(grant, deps.fetch)

    return { error: 'google_calendar_not_found' }
  }

  return { state, code }
}

/**
 * The starting app claims the grant: the one-time code, the app instance proof, and the same
 * person and team are all needed. The same Google account connected again replaces the old
 * connection (its old grant is revoked) and keeps the label and hidden calendars.
 */
export async function completeSignIn(
  input: { teamId: string; userId: string; state: string; code: string; initiator: string },
  deps: ConnectionDeps = {},
): Promise<GoogleCalendarAccountView> {
  requireGoogleCalendar()
  await ready()
  const stateHash = sha256(input.state)
  const now = new Date(deps.now?.() ?? Date.now())
  const pending = await googleCalendarPending().findOneAndDelete({
    _id: stateHash,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'approved',
    codeHash: sha256(input.code),
    initiatorHash: sha256(input.initiator),
    expiresAt: { $gt: now },
  })

  if (!pending?.grant) {
    throw new AppError(404, 'google_calendar_not_ready', 'No approved sign-in is waiting')
  }
  const grant = JSON.parse(
    openCalendar(pending.grant, pendingContext(stateHash, 'grant')),
  ) as GoogleCalendarGrant

  if (!(await stillMember(pending))) {
    await revokeGrant(grant, deps.fetch)
    throw notMember()
  }
  const mine = { teamId: input.teamId, userId: input.userId }
  const previous = await googleCalendarConnections().findOne({ ...mine, subject: grant.subject })
  const others = await googleCalendarConnections().countDocuments({
    ...mine,
    subject: { $ne: grant.subject },
    status: { $ne: 'closing' },
  })

  if (!previous && others >= MAX_ACCOUNTS) {
    await revokeGrant(grant, deps.fetch)
    throw new AppError(409, 'google_calendar_limit', 'Up to five Google accounts per person')
  }
  if (previous?.status === 'closing') await finishClosing(previous, deps.fetch, true)
  else if (previous) await closeConnection({ _id: previous._id }, deps, true)
  const _id = new ObjectId()
  const connection: GoogleCalendarConnection = {
    _id,
    ...mine,
    membership: pending.membership,
    subject: grant.subject,
    email: grant.email,
    label: previous?.label ?? null,
    status: 'active',
    generation: 1,
    scopes: grant.scopes,
    grant: sealCalendar(JSON.stringify(grant), connectionContext({ _id })),
    accessExpiresAt: grant.expiresAt === null ? null : new Date(grant.expiresAt),
    hiddenCalendarIds: previous?.hiddenCalendarIds ?? [],
    createdAt: now,
    updatedAt: now,
  }

  try {
    await googleCalendarConnections().insertOne(connection)
  } catch {
    await revokeGrant(grant, deps.fetch)
    throw new AppError(409, 'google_calendar_conflict', 'Another sign-in finished first; try again')
  }
  // A departure that ran while this was written did not see it: close it here.
  if (!(await stillMember(connection))) {
    await closeConnection({ _id }, deps, true)
    throw notMember()
  }

  return accountView(connection)
}
