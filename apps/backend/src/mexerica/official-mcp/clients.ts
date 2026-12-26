import { AppError } from '@/lib/errors'

import { OfficialMcpOAuthError, clientKnown, registerClient } from './oauth'
import { officialMcpClients } from './store'
import { sheetsClient } from './providers-sheets'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider } from './providers'

/** A client this new is still known even if nobody finished signing in with it. */
const NEW_CLIENT_MS = 20 * 60_000

const busy = () =>
  new AppError(503, 'official_mcp_busy', 'The provider asked to wait; try again shortly')

export const metadataFailure = () =>
  new AppError(
    502,
    'official_mcp_provider_changed',
    'The provider no longer matches its official sign-in; try again later',
  )

/** Drops a client the provider no longer knows, unless a newer one already took its place. */
export async function forgetClient(provider: OfficialMcpProvider, clientId: string) {
  await officialMcpClients().deleteMany({ provider: provider.id, clientId })
}

const registered = (provider: OfficialMcpProvider, redirectUri: string, fetchImpl?: OAuthFetch) =>
  registerClient(provider, redirectUri, fetchImpl).catch((error: unknown) => {
    throw error instanceof OfficialMcpOAuthError && error.kind === 'limited'
      ? busy()
      : metadataFailure()
  })

const finding = new Map<string, Promise<string>>()

/**
 * The public client registered through DCR for this provider and callback, reused once made. Where
 * clients lapse, a stored one the provider no longer knows is registered again. Sign-ins that
 * start together share one search, since providers limit registrations.
 */
export function clientFor(
  provider: OfficialMcpProvider,
  redirectUri: string,
  fetchImpl?: OAuthFetch,
): Promise<string> {
  if (provider.id === 'googlesheets') {
    const client = sheetsClient()

    return client ? Promise.resolve(client.clientId) : Promise.reject(metadataFailure())
  }
  // The port differs in each sign-in, so this client would never be found again.
  if (provider.loopback) return registered(provider, redirectUri, fetchImpl)
  const id = `${provider.id}:${redirectUri}`
  const search =
    finding.get(id) ??
    findClient(id, provider, redirectUri, fetchImpl).finally(() => finding.delete(id))

  finding.set(id, search)

  return search
}

async function findClient(
  id: string,
  provider: OfficialMcpProvider,
  redirectUri: string,
  fetchImpl?: OAuthFetch,
): Promise<string> {
  const known = await officialMcpClients().findOne({ _id: id })

  if (known) {
    if (
      !provider.signInLapses ||
      known.createdAt.getTime() > Date.now() - NEW_CLIENT_MS ||
      (await clientKnown(provider, known, fetchImpl))
    )
      return known.clientId
    await forgetClient(provider, known.clientId)
  }
  const clientId = await registered(provider, redirectUri, fetchImpl)

  try {
    await officialMcpClients().insertOne({
      _id: id,
      provider: provider.id,
      redirectUri,
      clientId,
      createdAt: new Date(),
    })

    return clientId
  } catch {
    const raced = await officialMcpClients().findOne({ _id: id })

    if (!raced) throw new AppError(503, 'official_mcp_unavailable', 'Try again')

    return raced.clientId
  }
}
