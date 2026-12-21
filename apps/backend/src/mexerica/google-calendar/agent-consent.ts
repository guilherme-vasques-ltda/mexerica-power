import { AppError } from '@/lib/errors'

import { stillMember } from '../official-mcp/membership'

import { closeAgentGrant, finishAgentRevocation } from './agent-auth'
import { AGENT_SCOPES, agentOAuth, validAgentScopes } from './agent-config'
import { accountView } from './connections'
import { accountOf, authorizeUrl, exchangeCode, revokeGrant } from './google-oauth'
import { openCalendar, sealCalendar } from './seal'
import { agentContext, googleCalendarConnections, randomToken, ready, sha256 } from './store'
import { busy, notFound } from './tokens'

import type { CallbackResult } from './flow'
import type { GoogleTokens } from './google-oauth'
import type { GoogleCalendarConnection } from './store'
import type { TokenDeps } from './tokens'

const CONSENT_TTL_MS = 10 * 60_000
const EXCHANGE_TTL_MS = 40_000
const PROOF = /^[A-Za-z0-9_-]{32,128}$/u

type AgentOwner = Pick<GoogleCalendarConnection, 'teamId' | 'userId' | 'membership'> & {
  id: GoogleCalendarConnection['_id']
}
type Session = AgentOwner & { sessionId: string; initiator: string }

const accountFilter = ({ id, teamId, userId, membership }: AgentOwner) => ({
  _id: id,
  teamId,
  userId,
  membership,
})

export async function startAgentConsent(input: Session, deps: TokenDeps) {
  const { client, redirectUri } = agentOAuth()

  if (!PROOF.test(input.initiator) || !input.sessionId) throw notFound()
  await ready()

  const state = randomToken()
  const verifier = randomToken()
  const stateHash = sha256(state)
  const expiresAt = new Date((deps.now?.() ?? Date.now()) + CONSENT_TTL_MS)
  const filter = { ...accountFilter(input), status: 'active' as const }
  const row = await googleCalendarConnections().findOne(filter)

  if (!row || !(await stillMember(row))) throw notFound()
  if (row.agent) {
    if (!('expiresAt' in row.agent) || row.agent.expiresAt > new Date(deps.now?.() ?? Date.now()))
      throw busy()
    await closeAgentGrant(row, deps)
  }
  const started = await googleCalendarConnections().updateOne(
    { ...filter, agent: { $exists: false } },
    {
      $set: {
        agent: {
          phase: 'authorizing',
          stateHash,
          clientId: client.clientId,
          initiatorHash: sha256(input.initiator),
          sessionHash: sha256(input.sessionId),
          verifier: sealCalendar(verifier, agentContext(row, stateHash, 'verifier')),
          expiresAt,
        },
      },
    },
  )

  if (!started.modifiedCount) throw busy()

  return {
    authorizeUrl: authorizeUrl({
      clientId: client.clientId,
      redirectUri,
      state,
      verifier,
      scopes: AGENT_SCOPES,
    }),
    expiresAt: expiresAt.toISOString(),
  }
}

export async function finishAgentCallback(
  query: { state?: string; code?: string; error?: string },
  deps: TokenDeps,
): Promise<CallbackResult> {
  let oauth: ReturnType<typeof agentOAuth>

  try {
    oauth = agentOAuth()
  } catch {
    return { error: 'google_calendar_unavailable' }
  }
  if (!query.state || !PROOF.test(query.state)) return { error: 'google_calendar_not_found' }
  await ready()
  const stateHash = sha256(query.state)
  const now = () => deps.now?.() ?? Date.now()
  const row = await googleCalendarConnections().findOneAndUpdate(
    {
      status: 'active',
      'agent.phase': 'authorizing',
      'agent.stateHash': stateHash,
      'agent.clientId': oauth.client.clientId,
      'agent.expiresAt': { $gt: new Date(now()) },
    },
    { $set: { 'agent.phase': 'exchanging', 'agent.expiresAt': new Date(now() + EXCHANGE_TTL_MS) } },
    { returnDocument: 'after' },
  )
  const pending = row?.agent

  if (!row || pending?.phase !== 'exchanging') return { error: 'google_calendar_not_found' }
  const inFlight = {
    _id: row._id,
    'agent.stateHash': stateHash,
    'agent.phase': { $in: ['exchanging', 'cancelled'] },
  }
  const reject = async (error: string, tokens?: GoogleTokens) => {
    if (tokens) {
      const closing = await googleCalendarConnections()
        .findOneAndUpdate(
          inFlight,
          {
            $set: {
              agent: {
                phase: 'closing',
                stateHash,
                clientId: pending.clientId,
                grant: sealCalendar(JSON.stringify(tokens), agentContext(row, stateHash, 'grant')),
                attempts: 0,
                nextAt: new Date(now()),
              },
            },
          },
          { returnDocument: 'after' },
        )
        .catch(() => null)

      if (closing) await finishAgentRevocation(closing, deps)
      else await revokeGrant(tokens, deps.fetch)
    } else {
      await googleCalendarConnections().updateOne(inFlight, { $unset: { agent: '' } })
    }

    return { error }
  }

  if (query.error !== undefined) return reject('access_denied')
  if (!query.code || query.code.length > 4096 || !(await stillMember(row)))
    return reject('google_calendar_not_found')

  let tokens: GoogleTokens

  try {
    tokens = await exchangeCode(
      oauth.client,
      {
        code: query.code,
        redirectUri: oauth.redirectUri,
        verifier: openCalendar(pending.verifier, agentContext(row, stateHash, 'verifier')),
      },
      deps.fetch,
      now(),
    )
  } catch {
    return reject('google_calendar_exchange_failed')
  }
  if (!validAgentScopes(tokens.scopes)) return reject('google_calendar_wrong_scopes', tokens)
  if (
    !tokens.accessToken ||
    !tokens.refreshToken ||
    tokens.expiresAt === null ||
    tokens.expiresAt <= now()
  )
    return reject('google_calendar_exchange_failed', tokens)

  const account = await accountOf(tokens.accessToken, deps.fetch).catch(() => null)

  if (!account) return reject('google_calendar_exchange_failed', tokens)
  if (account.subject !== row.subject || !(await stillMember(row)))
    return reject('google_calendar_not_found', tokens)

  const code = randomToken()
  const approved = await googleCalendarConnections().updateOne(
    {
      ...inFlight,
      status: 'active',
      'agent.phase': 'exchanging',
      'agent.expiresAt': { $gt: new Date(now()) },
    },
    {
      $set: {
        agent: {
          phase: 'approved',
          stateHash,
          clientId: pending.clientId,
          initiatorHash: pending.initiatorHash,
          sessionHash: pending.sessionHash,
          expiresAt: new Date(now() + CONSENT_TTL_MS),
          codeHash: sha256(code),
          grant: sealCalendar(
            JSON.stringify({ ...tokens, ...account }),
            agentContext(row, stateHash, 'grant'),
          ),
        },
      },
    },
  )

  return approved.modifiedCount
    ? { state: query.state, code }
    : reject('google_calendar_not_found', tokens)
}

export async function completeAgentConsent(
  input: Session & { state: string; code: string },
  deps: TokenDeps,
) {
  const { client } = agentOAuth()
  const now = new Date(deps.now?.() ?? Date.now())
  const stateHash = sha256(input.state)
  const filter = {
    ...accountFilter(input),
    status: 'active' as const,
    'agent.phase': 'approved',
    'agent.stateHash': stateHash,
    'agent.clientId': client.clientId,
    'agent.sessionHash': sha256(input.sessionId),
    'agent.initiatorHash': sha256(input.initiator),
    'agent.codeHash': sha256(input.code),
    'agent.expiresAt': { $gt: now },
  }
  const row = await googleCalendarConnections().findOneAndUpdate(
    filter,
    {
      $set: { 'agent.phase': 'active' },
      $unset: {
        'agent.sessionHash': '',
        'agent.initiatorHash': '',
        'agent.codeHash': '',
        'agent.expiresAt': '',
      },
    },
    { returnDocument: 'after' },
  )

  if (!row) throw new AppError(404, 'google_calendar_not_ready', 'No approved sign-in is waiting')
  if (!(await stillMember(row))) {
    await closeAgentGrant(row, deps)
    throw notFound()
  }

  return accountView(row)
}

export async function disconnectAgent(
  input: AgentOwner,
  deps: TokenDeps,
): Promise<{ revoked: boolean }> {
  const filter = { ...accountFilter(input), status: { $ne: 'closing' } as const }
  const row = await googleCalendarConnections().findOne(filter)

  if (!row) throw notFound()
  if (!row.agent) return { revoked: true }
  let current = row

  for (;;) {
    if (await closeAgentGrant(current, deps)) return { revoked: true }
    const next = await googleCalendarConnections().findOne(filter)

    if (next?.agent?.stateHash !== row.agent.stateHash) return { revoked: true }
    if (next.agent.phase === 'closing' || next.agent.phase === 'cancelled')
      return { revoked: false }
    current = next
  }
}
