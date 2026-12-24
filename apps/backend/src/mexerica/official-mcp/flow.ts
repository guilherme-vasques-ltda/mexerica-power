import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { checkStart, placeSignIn, tooMany } from './accounts'
import { availableProvider, privateMediaEnabled, redirectUriFor } from './availability'
import { clientFor, forgetClient, metadataFailure } from './clients'
import {
  closeConnection,
  connectionView,
  discardPending,
  openGrant,
  sweepAbandoned,
} from './grants'
import { currentEntry, stillMember } from './membership'
import { assertOneProject } from './neon'
import {
  OfficialMcpOAuthError,
  authorizeUrl,
  exchangeCode,
  revokeGrant,
  verifyProvider,
} from './oauth'
import { officialMcpProvider } from './providers'
import { openOfficial, sealOfficial } from './seal'
import {
  connectionContext,
  officialMcpConnections,
  officialMcpPending,
  pendingContext,
  randomToken,
  ready,
  sha256,
} from './store'

import type { FlowDeps, OfficialMcpConnectionView } from './grants'
import type { OfficialMcpConnection, OfficialMcpGrant, OfficialMcpPending } from './store'

const PENDING_TTL_MS = 10 * 60_000
const INITIATOR = /^[A-Za-z0-9_-]{32,128}$/u

const notMember = () =>
  new AppError(403, 'forbidden', 'Only a member of this team can sign in here')

/**
 * Starts a sign-in for the person in this team: another account, or one of theirs again. A newer
 * start replaces an older one. A provider that offers only a broad permission needs the person's
 * explicit acceptance first.
 */
export async function startSignIn(
  input: {
    teamId: string
    userId: string
    provider: string
    initiator: string
    acceptBroad?: boolean
    privateMedia?: boolean
    /** Where the starting Desktop app listens on 127.0.0.1, for a provider that needs it. */
    loopbackPort?: number
    target?: NonNullable<OfficialMcpPending['target']>
  },
  deps: FlowDeps = {},
): Promise<{ authorizeUrl: string; expiresAt: string }> {
  const service = availableProvider(input.provider)
  const provider =
    service.id === 'titanos' && input.privateMedia && privateMediaEnabled()
      ? { ...service, scopes: [...service.scopes, 'media:library:upload'] }
      : service

  if (!INITIATOR.test(input.initiator)) {
    throw new AppError(400, 'invalid_request', 'A sign-in needs the app instance proof')
  }
  if (provider.broadOnly && input.acceptBroad !== true) {
    throw new AppError(
      400,
      'official_mcp_broad_consent',
      'Accept that this provider grants broad access before signing in',
    )
  }
  await ready()
  const membership = await currentEntry(input.teamId, input.userId)

  if (membership === null) throw notMember()
  await checkStart({ ...input, provider }, input.target)
  const redirectUri = redirectUriFor(provider, input.loopbackPort)

  if (!redirectUri) throw new AppError(404, 'official_mcp_unavailable', 'Not available')
  try {
    await verifyProvider(provider, deps.fetch)
  } catch {
    throw metadataFailure()
  }
  const clientId = await clientFor(provider, redirectUri, deps.fetch)

  await sweepAbandoned(deps).catch(() => 0)
  for (const older of await officialMcpPending()
    .find({ teamId: input.teamId, userId: input.userId, provider: provider.id })
    .toArray())
    await discardPending(older, deps.fetch)
  const state = randomToken()
  const verifier = randomToken()
  const stateHash = sha256(state)
  const now = deps.now?.() ?? Date.now()
  const expiresAt = new Date(now + PENDING_TTL_MS)

  await officialMcpPending().insertOne({
    _id: stateHash,
    provider: provider.id,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'authorizing',
    initiatorHash: sha256(input.initiator),
    ...(input.target ? { target: input.target } : {}),
    membership,
    clientId,
    redirectUri,
    scopes: [...provider.scopes],
    verifier: sealOfficial(verifier, pendingContext(stateHash, 'verifier')),
    createdAt: new Date(now),
    expiresAt,
  })

  return {
    authorizeUrl: authorizeUrl(provider, { clientId, redirectUri, state, verifier }),
    expiresAt: expiresAt.toISOString(),
  }
}

export type CallbackResult = { state: string; code: string; provider: string } | { error: string }

/**
 * The provider's redirect. The state is taken once before the code is exchanged; the grant is
 * sealed into the sign-in and the app gets only a one-time code of ours, never the provider's.
 */
export async function finishCallback(
  providerId: string,
  query: { code?: string; state?: string; iss?: string; error?: string },
  deps: FlowDeps = {},
): Promise<CallbackResult> {
  const provider = officialMcpProvider(providerId)

  if (!provider || !config.mexericaOfficialMcp.enabled) return { error: 'official_mcp_unavailable' }
  const state = query.state ?? ''

  if (!state || state.length > 256) return { error: 'official_mcp_not_found' }
  await ready()
  const stateHash = sha256(state)
  const now = new Date(deps.now?.() ?? Date.now())
  const pending = await officialMcpPending().findOneAndUpdate(
    { _id: stateHash, provider: provider.id, phase: 'authorizing', expiresAt: { $gt: now } },
    { $set: { phase: 'exchanging' } },
    { returnDocument: 'after' },
  )

  if (!pending) return { error: 'official_mcp_not_found' }
  const fail = async (error: string) => {
    await officialMcpPending().deleteOne({ _id: stateHash })

    return { error }
  }

  if (query.error !== undefined) return fail('access_denied')
  if (
    (provider.issInResponse && query.iss !== provider.issuer) ||
    (query.iss !== undefined && query.iss !== provider.issuer)
  )
    return fail('official_mcp_issuer_mismatch')
  if (!query.code || query.code.length > 4096) return fail('official_mcp_not_found')
  let grant: OfficialMcpGrant

  try {
    grant = await exchangeCode(
      { ...provider, scopes: pending.scopes },
      {
        clientId: pending.clientId,
        redirectUri: pending.redirectUri,
        code: query.code,
        verifier: openOfficial(pending.verifier, pendingContext(stateHash, 'verifier')),
      },
      deps.fetch,
    )
  } catch (error) {
    if (error instanceof OfficialMcpOAuthError && error.kind === 'invalid_client')
      await forgetClient(provider, pending.clientId)

    return fail('official_mcp_exchange_failed')
  }
  const code = randomToken()
  const approved = await officialMcpPending().updateOne(
    { _id: stateHash, phase: 'exchanging' },
    {
      $set: {
        phase: 'approved',
        grant: sealOfficial(JSON.stringify(grant), pendingContext(stateHash, 'grant')),
        codeHash: sha256(code),
        expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
      },
    },
  )

  if (approved.matchedCount === 0) {
    await revokeGrant(provider, { clientId: pending.clientId, grant }, deps.fetch).catch(
      () => false,
    )

    return { error: 'official_mcp_not_found' }
  }

  return { state, code, provider: provider.id }
}

/**
 * The starting app claims the grant: the one-time code, the app instance proof, and the same
 * person and team are all needed. A new account is named after the provider, numbered when the
 * name is taken; a reconnection keeps the account's name but never its old Bot permissions.
 */
export async function completeSignIn(
  input: {
    teamId: string
    userId: string
    provider: string
    state: string
    code: string
    initiator: string
  },
  deps: FlowDeps = {},
): Promise<OfficialMcpConnectionView> {
  const provider = availableProvider(input.provider)

  await ready()
  const stateHash = sha256(input.state)
  const now = new Date(deps.now?.() ?? Date.now())
  const pending = await officialMcpPending().findOneAndDelete({
    _id: stateHash,
    provider: provider.id,
    teamId: input.teamId,
    userId: input.userId,
    phase: 'approved',
    codeHash: sha256(input.code),
    initiatorHash: sha256(input.initiator),
    expiresAt: { $gt: now },
  })

  if (!pending?.grant) {
    throw new AppError(404, 'official_mcp_not_ready', 'No approved sign-in is waiting')
  }
  const grant = openGrant(pending.grant, pendingContext(stateHash, 'grant'))

  if (!(await stillMember(pending))) {
    await revokeGrant(provider, { clientId: pending.clientId, grant }, deps.fetch).catch(
      () => false,
    )
    throw notMember()
  }
  if (provider.id === 'neon') {
    try {
      await assertOneProject(provider, grant.accessToken, deps.fetch)
    } catch (error) {
      await revokeGrant(provider, { clientId: pending.clientId, grant }, deps.fetch).catch(
        () => false,
      )
      throw error
    }
  }
  const place = await placeSignIn({ ...input, provider }, pending.target)

  if (!place) {
    await revokeGrant(provider, { clientId: pending.clientId, grant }, deps.fetch).catch(
      () => false,
    )
    throw tooMany()
  }
  if (place.replaced) await closeConnection({ _id: place.replaced._id }, deps.fetch)
  const _id = new ObjectId()
  const connection: OfficialMcpConnection = {
    _id,
    teamId: input.teamId,
    userId: input.userId,
    provider: provider.id,
    name: place.name,
    membership: pending.membership,
    status: 'active',
    generation: 1,
    clientId: pending.clientId,
    scopes: grant.scopes,
    grant: sealOfficial(JSON.stringify(grant), connectionContext({ _id })),
    accessExpiresAt: grant.expiresAt === null ? null : new Date(grant.expiresAt),
    botIds: [],
    createdAt: now,
    updatedAt: now,
  }

  try {
    await officialMcpConnections().insertOne(connection)
  } catch {
    await revokeGrant(provider, { clientId: pending.clientId, grant }, deps.fetch).catch(
      () => false,
    )
    throw new AppError(409, 'official_mcp_conflict', 'Another sign-in finished first; try again')
  }
  // A departure that ran while this was written did not see it: close it here.
  if (!(await stillMember(connection))) {
    await closeConnection({ _id }, deps.fetch)
    throw notMember()
  }

  return connectionView(connection)
}
