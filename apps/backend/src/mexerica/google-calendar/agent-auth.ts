import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { stillMember } from '../official-mcp/membership'

import { callbackUri, googleCalendarAvailable } from './availability'
import { GoogleCalendarError } from './google-http'
import { CALENDAR_LIST_SCOPE, refreshTokens, revokeGrant } from './google-oauth'
import { openCalendar, sealCalendar } from './seal'
import { agentContext, googleCalendarConnections } from './store'
import { busy, notFound, reconnect } from './tokens'

import type {
  GoogleCalendarAgentGrant,
  GoogleCalendarConnection,
  GoogleCalendarGrant,
} from './store'
import type { TokenDeps } from './tokens'

export const AGENT_CALLBACK = '/agent/oauth/callback'
export const AGENT_SCOPES = [
  'openid',
  'email',
  CALENDAR_LIST_SCOPE,
  'https://www.googleapis.com/auth/calendar.events.readonly',
] as const

const LEASE_MS = 40_000
const MAX_REVOKE_ATTEMPTS = 8

export function agentCalendarEnabled(): boolean {
  return config.mexericaGoogleCalendar.agentEnabled
}

export function agentOAuth() {
  const {
    clientId: manualId,
    agentClientId: clientId,
    agentClientSecret: clientSecret,
  } = config.mexericaGoogleCalendar
  const redirectUri = callbackUri(`/mexerica/google-calendar${AGENT_CALLBACK}`)

  if (
    !agentCalendarEnabled() ||
    !googleCalendarAvailable() ||
    !clientId ||
    !clientSecret ||
    clientId === manualId?.trim() ||
    clientId === config.auth.google.clientId?.trim() ||
    !redirectUri
  ) {
    throw new AppError(404, 'google_calendar_unavailable', 'Google Calendar is not available')
  }

  return { client: { clientId, clientSecret }, redirectUri }
}

export function agentAuthorizationAvailable(): boolean {
  try {
    agentOAuth()

    return true
  } catch {
    return false
  }
}

export function validAgentScopes(scopes: string[]): boolean {
  const normalized = new Set(
    scopes.map((scope) =>
      scope === 'https://www.googleapis.com/auth/userinfo.email' ? 'email' : scope,
    ),
  )

  return normalized.size === AGENT_SCOPES.length && AGENT_SCOPES.every((s) => normalized.has(s))
}

const binding = (row: GoogleCalendarConnection, agent: GoogleCalendarAgentGrant) => ({
  _id: row._id,
  'agent.stateHash': agent.stateHash,
})

const leaseable = (now: Date) => ({
  $or: [{ 'agent.lease': { $exists: false } }, { 'agent.lease.until': { $lte: now } }],
})

const newLease = (now: number) => ({ id: randomUUID(), until: new Date(now + LEASE_MS) })

function readGrant(
  row: GoogleCalendarConnection,
  agent: Extract<GoogleCalendarAgentGrant, { grant: unknown }>,
): GoogleCalendarGrant {
  return JSON.parse(
    openCalendar(agent.grant, agentContext(row, agent.stateHash, 'grant')),
  ) as GoogleCalendarGrant
}

export async function finishAgentRevocation(
  row: GoogleCalendarConnection,
  deps: TokenDeps,
  final = false,
) {
  const agent = row.agent

  if (agent?.phase !== 'closing') return false
  const now = deps.now?.() ?? Date.now()
  const lease = newLease(now)
  const key = { ...binding(row, agent), 'agent.phase': 'closing' }
  const leased = await googleCalendarConnections().findOneAndUpdate(
    {
      ...key,
      ...leaseable(new Date(now)),
      ...(final ? {} : { 'agent.nextAt': { $lte: new Date(now) } }),
    },
    { $set: { 'agent.lease': lease } },
    { returnDocument: 'after' },
  )

  if (!leased || leased.agent?.phase !== 'closing') return false
  const owned = { ...key, 'agent.lease.id': lease.id }
  let revoked = false

  try {
    revoked = await revokeGrant(readGrant(leased, leased.agent), deps.fetch)
  } catch {
    // The sealed grant cannot be opened.
  }

  const attempts = leased.agent.attempts + 1

  await googleCalendarConnections().updateOne(
    owned,
    revoked || attempts >= MAX_REVOKE_ATTEMPTS
      ? { $unset: { agent: '' } }
      : {
          $set: {
            'agent.attempts': attempts,
            'agent.nextAt': new Date(now + 2 ** attempts * 60_000),
          },
          $unset: { 'agent.lease': '' },
        },
  )

  return revoked
}

export async function closeAgentGrant(
  row: GoogleCalendarConnection,
  deps: TokenDeps,
  final = false,
): Promise<boolean> {
  const agent = row.agent

  if (!agent) return true
  if (agent.phase === 'closing') return finishAgentRevocation(row, deps, final)
  const filter = { ...binding(row, agent), 'agent.phase': agent.phase }
  const now = new Date(deps.now?.() ?? Date.now())

  if ('grant' in agent) {
    const closing = await googleCalendarConnections().findOneAndUpdate(
      filter,
      {
        $set: { 'agent.phase': 'closing', 'agent.nextAt': now, 'agent.attempts': 0 },
        $unset: {
          'agent.expiresAt': '',
          'agent.initiatorHash': '',
          'agent.sessionHash': '',
          'agent.codeHash': '',
        },
      },
      { returnDocument: 'after' },
    )

    return closing !== null && finishAgentRevocation(closing, deps, final)
  }

  if (agent.phase === 'exchanging' && agent.expiresAt > now) {
    await googleCalendarConnections().updateOne(filter, {
      $set: {
        agent: {
          phase: 'cancelled',
          stateHash: agent.stateHash,
          clientId: agent.clientId,
          expiresAt: agent.expiresAt,
        },
      },
    })

    return false
  }

  if (agent.phase === 'cancelled' && agent.expiresAt > now) return false

  return (
    (await googleCalendarConnections().updateOne(filter, { $unset: { agent: '' } })).modifiedCount >
    0
  )
}

export async function sweepAgentGrants(deps: TokenDeps) {
  const now = new Date(deps.now?.() ?? Date.now())
  const due = await googleCalendarConnections()
    .find({
      status: { $ne: 'closing' },
      $or: [{ 'agent.expiresAt': { $lte: now } }, { 'agent.nextAt': { $lte: now } }],
    })
    .limit(20)
    .toArray()

  for (const row of due) await closeAgentGrant(row, deps)
}

export async function agentAccessTokenFor(
  connection: GoogleCalendarConnection,
  deps: TokenDeps = {},
): Promise<string> {
  const { client } = agentOAuth()
  const owner = {
    _id: connection._id,
    teamId: connection.teamId,
    userId: connection.userId,
    membership: connection.membership,
    subject: connection.subject,
    status: 'active' as const,
  }
  const now = () => deps.now?.() ?? Date.now()
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const deadline = now() + 5_000

  if (!(await stillMember(connection))) throw notFound()
  for (;;) {
    const row = await googleCalendarConnections().findOne(owner)
    const agent = row?.agent

    if (!row || agent?.phase !== 'active' || agent.clientId !== client.clientId) throw reconnect()
    const grant = readGrant(row, agent)

    if (grant.subject !== row.subject || !validAgentScopes(grant.scopes) || !grant.refreshToken)
      throw reconnect()
    if (grant.expiresAt !== null && grant.expiresAt - 60_000 > now()) return grant.accessToken

    const key = { ...owner, 'agent.stateHash': agent.stateHash, 'agent.phase': 'active' }
    const lease = newLease(now())
    const locked = await googleCalendarConnections().updateOne(
      { ...key, ...leaseable(new Date(now())) },
      { $set: { 'agent.lease': lease } },
    )

    if (!locked.modifiedCount) {
      if (now() >= deadline) throw busy()
      await sleep(250)
      continue
    }
    const owned = { ...key, 'agent.lease.id': lease.id }
    let next: GoogleCalendarGrant

    try {
      const refreshed = await refreshTokens(client, grant.refreshToken, deps.fetch, now())

      next = {
        ...grant,
        ...refreshed,
        refreshToken: refreshed.refreshToken ?? grant.refreshToken,
        scopes: refreshed.scopes.length ? refreshed.scopes : grant.scopes,
      }
    } catch (error) {
      const invalid =
        error instanceof GoogleCalendarError &&
        (error.reason === 'invalid_grant' || error.status === 401)

      await googleCalendarConnections().updateOne(owned, { $unset: { 'agent.lease': '' } })
      if (invalid) {
        await closeAgentGrant(row, deps)
        throw reconnect()
      }
      throw busy()
    }
    const usable =
      next.accessToken &&
      next.expiresAt !== null &&
      next.expiresAt > now() &&
      validAgentScopes(next.scopes) &&
      (await stillMember(row))
    const sealed = sealCalendar(JSON.stringify(next), agentContext(row, agent.stateHash, 'grant'))
    const changed = await googleCalendarConnections().updateOne(owned, {
      $set: usable
        ? { 'agent.grant': sealed }
        : {
            agent: {
              stateHash: agent.stateHash,
              clientId: agent.clientId,
              phase: 'closing',
              grant: sealed,
              nextAt: new Date(now()),
              attempts: 0,
            },
          },
      ...(usable ? { $unset: { 'agent.lease': '' } } : {}),
    })

    if (changed.modifiedCount && usable) return next.accessToken
    if (!changed.modifiedCount) {
      await googleCalendarConnections().updateOne(
        { ...binding(row, agent), 'agent.phase': 'closing', 'agent.lease.id': lease.id },
        { $set: { 'agent.grant': sealed }, $unset: { 'agent.lease': '' } },
      )
    }
    const closing = await googleCalendarConnections().findOne({
      ...binding(row, agent),
      'agent.phase': 'closing',
    })

    if (closing) await finishAgentRevocation(closing, deps)
    else if (
      !changed.modifiedCount &&
      !(await googleCalendarConnections().findOne(binding(row, agent)))
    )
      await revokeGrant(next, deps.fetch)
    throw reconnect()
  }
}
