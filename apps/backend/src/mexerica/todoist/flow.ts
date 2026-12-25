// Connecting Todoist: the app starts, the browser goes to Todoist and back to this server, and the
// app that started claims the result with a one-time code of ours. Todoist's code and tokens stay
// here. The Bots' and the sync's authorizations are separate sign-ins and never share a token.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { accountBotsAtConnect } from '../account-bots'
import { confirmNewAccountBots } from '../connection-bot-access'
import { CONNECTION_EFFECTS } from '../connection-policy'
import { openCalendar, sealCalendar } from '../google-calendar/seal'
import { randomToken, sha256 } from '../google-calendar/store'
import { currentEntry, stillMember } from '../official-mcp/membership'

import { approve } from './approval'
import { requireTodoist, todoistAvailable, todoistCallbackUri } from './availability'
import { clientFor } from './clients'
import { accountView, connectionOf, eraseWhere, revokeGrant } from './connections'
import { authorizeUrl } from './oauth'
import {
  connectionContext,
  pendingContext,
  ready,
  todoistConnections,
  todoistPending,
  todoistSyncs,
} from './store'
import { grantOf } from './tokens'

import type { BotAccessChoice } from '../connection-bot-access'
import type { Approved, Secret } from './approval'
import type { TodoistAccountView } from './connections'
import type { TodoistConnection, TodoistPending, TodoistPurpose } from './store'
import type { TodoistDeps } from './tokens'

const PENDING_TTL_MS = 10 * 60_000
const INITIATOR = /^[A-Za-z0-9_-]{32,128}$/u

const notMember = () =>
  new AppError(403, 'forbidden', 'Only a member of this team can connect Todoist here')

export async function startSignIn(
  input: {
    teamId: string
    userId: string
    purpose: TodoistPurpose
    initiator: string
    /** Who will use a new account, confirmed by the person; signing in again takes none. */
    botAccess?: BotAccessChoice
  },
  deps: TodoistDeps = {},
): Promise<{ authorizeUrl: string; expiresAt: string }> {
  requireTodoist()
  if (!INITIATOR.test(input.initiator)) {
    throw new AppError(400, 'invalid_request', 'A sign-in needs the app instance proof')
  }
  await ready()
  const { teamId, userId, purpose } = input
  const membership = await currentEntry(teamId, userId)

  if (membership === null) throw notMember()
  const held = input.botAccess && (await connectionOf({ teamId, userId, membership }, 'bots'))
  const confirmed =
    purpose === 'bots' && !held
      ? await confirmNewAccountBots({
          teamId,
          userId,
          ...(input.botAccess ? { botAccess: input.botAccess } : {}),
        })
      : {}
  const redirectUri = todoistCallbackUri()!
  const client = await clientFor(purpose, redirectUri, deps.fetch)
  const state = randomToken()
  const verifier = randomToken()
  const _id = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const expiresAt = new Date(now + PENDING_TTL_MS)
  const secret: Secret = { verifier, client }

  await todoistPending().deleteMany({ teamId, userId, purpose })
  await todoistPending().insertOne({
    _id,
    teamId,
    userId,
    purpose,
    phase: 'authorizing',
    initiatorHash: sha256(input.initiator),
    ...confirmed,
    membership,
    secret: sealCalendar(JSON.stringify(secret), pendingContext(_id, 'secret')),
    createdAt: new Date(now),
    expiresAt,
  })

  return {
    authorizeUrl: authorizeUrl({
      purpose,
      clientId: client.clientId,
      redirectUri,
      state,
      verifier,
    }),
    expiresAt: expiresAt.toISOString(),
  }
}

export type CallbackResult = { state: string; code: string } | { error: string }

/** Todoist's redirect. The state is taken once, before the code is used. */
export async function finishCallback(
  query: { code?: string; state?: string; error?: string },
  deps: TodoistDeps = {},
): Promise<CallbackResult> {
  if (!todoistAvailable()) return { error: 'todoist_unavailable' }
  const state = query.state ?? ''

  if (!state || state.length > 256) return { error: 'todoist_not_found' }
  await ready()
  const _id = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const pending = await todoistPending().findOneAndUpdate(
    { _id, phase: 'authorizing', expiresAt: { $gt: new Date(now) } },
    { $set: { phase: 'exchanging' } },
    { returnDocument: 'after' },
  )

  if (!pending) return { error: 'todoist_not_found' }
  const fail = async (error: string) => {
    await todoistPending().deleteOne({ _id })

    return { error }
  }

  if (query.error !== undefined) return fail('access_denied')
  if (!query.code || query.code.length > 4096) return fail('todoist_not_found')
  const approved = await approve(pending, query.code, deps, now)

  if ('error' in approved) return fail(approved.error)
  const code = randomToken()
  const kept = await todoistPending().updateOne(
    { _id, phase: 'exchanging' },
    {
      $set: {
        phase: 'approved',
        grant: sealCalendar(JSON.stringify(approved), pendingContext(_id, 'grant')),
        codeHash: sha256(code),
        expiresAt: new Date(now + PENDING_TTL_MS),
      },
    },
  )

  if (kept.matchedCount === 0) {
    await revokeGrant(approved.grant, deps)

    return { error: 'todoist_not_found' }
  }

  return { state, code }
}

/** Puts the new authorization in the person's one place for this purpose. */
async function keep(
  pending: TodoistPending,
  { grant, account }: Approved,
  deps: TodoistDeps,
): Promise<TodoistConnection> {
  const { teamId, userId, membership, purpose } = pending
  const where = { teamId, userId, purpose }
  const now = new Date(deps.now?.() ?? Date.now())
  const previous = await todoistConnections().findOne(where)
  const same = previous?.subject === account.subject && previous.membership === membership
  const { botIds, newBots } = await accountBotsAtConnect(pending, pending.botAccess)
  const _id = previous?._id ?? new ObjectId()
  const fields = {
    ...account,
    membership,
    status: 'active' as const,
    scopes: grant.scopes,
    grant: sealCalendar(JSON.stringify(grant), connectionContext({ _id })),
    // Another account starts over: a Bot allowed on one is not allowed on the other.
    // It starts with the Bots confirmed before the sign-in, and always with no project.
    ...(same
      ? {}
      : {
          bots: botIds.map((botId) => ({ botId, effects: [...CONNECTION_EFFECTS] })),
          ...(newBots ? { newBots } : {}),
          allProjects: false,
          projectIds: [],
        }),
    updatedAt: now,
  }

  if (!previous) {
    const row: TodoistConnection = {
      _id,
      ...where,
      generation: 1,
      bots: [],
      allProjects: false,
      projectIds: [],
      createdAt: now,
      ...fields,
    }

    await todoistConnections().insertOne(row)

    return row
  }
  const updated = await todoistConnections().findOneAndUpdate(
    { _id, generation: previous.generation },
    {
      $set: fields,
      $inc: { generation: 1 },
      $unset: { lease: '', ...(same || newBots ? {} : { newBots: '' }) },
    },
    { returnDocument: 'after' },
  )

  if (!updated) throw new AppError(409, 'todoist_busy', 'Another change finished first; try again')
  // The same account keeps no trace of the old tokens; ending them could end the new ones too.
  if (!same && previous.status === 'active' && previous.grant) {
    await revokeGrant(grantOf(previous), deps).catch(() => false)
  }

  return updated
}

/** The app that started claims the authorization: same person, team, app instance and code. */
export async function completeSignIn(
  input: { teamId: string; userId: string; state: string; code: string; initiator: string },
  deps: TodoistDeps = {},
): Promise<{ purpose: TodoistPurpose; account: TodoistAccountView }> {
  requireTodoist()
  await ready()
  const _id = sha256(input.state)
  const pending = await todoistPending().findOneAndDelete({
    _id,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'approved',
    codeHash: sha256(input.code),
    initiatorHash: sha256(input.initiator),
    expiresAt: { $gt: new Date(deps.now?.() ?? Date.now()) },
  })

  if (!pending?.grant) {
    throw new AppError(404, 'todoist_not_ready', 'No approved sign-in is waiting')
  }
  const approved = JSON.parse(openCalendar(pending.grant, pendingContext(_id, 'grant'))) as Approved
  const refuse = async (error: AppError): Promise<never> => {
    await revokeGrant(approved.grant, deps)
    throw error
  }

  if (!(await stillMember(pending))) return refuse(notMember())
  if (pending.purpose === 'sync') {
    const link = await todoistSyncs().findOne({ teamId: input.teamId, userId: input.userId })

    if (link && link.subject !== approved.account.subject) {
      return refuse(
        new AppError(
          409,
          'todoist_other_account',
          'The sync uses another Todoist account; turn it off before changing accounts',
        ),
      )
    }
  }
  const row = await keep(pending, approved, deps).catch(async (error: unknown) =>
    refuse(
      error instanceof AppError
        ? error
        : new AppError(409, 'todoist_busy', 'Another change finished first; try again'),
    ),
  )

  // A departure that ran while this was written did not see it: close it here.
  if (!(await stillMember(row))) {
    await eraseWhere({ teamId: input.teamId, userId: input.userId }, deps)
    throw notMember()
  }
  if (row.purpose === 'sync') {
    await todoistSyncs().updateOne(
      { teamId: input.teamId, userId: input.userId, problem: 'reconnect' },
      { $set: { problem: null, nextAt: new Date(0), failures: 0 } },
    )
  }
  logEvent('info', 'mexerica.todoist.connected', { purpose: row.purpose })

  return { purpose: row.purpose, account: accountView(row) }
}
