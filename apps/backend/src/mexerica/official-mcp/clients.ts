import { AppError } from '@/lib/errors'

import { registerClient } from './oauth'
import { officialMcpClients } from './store'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider } from './providers'

/** The public client registered through DCR for this provider and callback, reused once made. */
export async function clientFor(
  provider: OfficialMcpProvider,
  redirectUri: string,
  fetchImpl?: OAuthFetch,
): Promise<string> {
  const id = `${provider.id}:${redirectUri}`
  const known = await officialMcpClients().findOne({ _id: id })

  if (known) return known.clientId
  const clientId = await registerClient(provider, redirectUri, fetchImpl)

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
