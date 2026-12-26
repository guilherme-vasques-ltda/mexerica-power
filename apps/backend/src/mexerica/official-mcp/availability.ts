import { config } from '@/config'
import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { AppError } from '@/lib/errors'

import { OFFICIAL_MCP_PROVIDER_IDS, isClassified, officialMcpProvider } from './providers'
import { sealAvailable } from './seal'
import { sheetsClient } from './providers-sheets'

import type { OfficialMcpProvider, OfficialMcpProviderId } from './providers'

export function privateMediaEnabled() {
  const settings = config.mexericaOfficialMcp

  return settings.titanosPrivateMedia && /^[!-~]{32,512}$/u.test(settings.titanosProof ?? '')
}

/** The callback the provider returns to: one per provider, so issuers never share one. */
export function callbackUri(provider: OfficialMcpProvider): string | null {
  const base = publicBackendUrl()

  return base?.startsWith('https://')
    ? `${base.replace(/\/$/u, '')}/official-mcp/callback/${provider.id}`
    : null
}

/**
 * Offered when the server names no provider. Keepa waits for the apps to open its sign-in, Neon
 * for its sign-in to be proven with a real account, and Rank Agents and Bling each have their own switch.
 */
const READY: ReadonlySet<OfficialMcpProviderId> = new Set([
  'titanos',
  'helium10',
  'junglescout',
  'conty',
  'himetrica',
  'dinzo',
  'clerk',
  'confluence',
  'trello',
  'treg',
  'googlesheets',
])

function selected(id: OfficialMcpProviderId, settings: typeof config.mexericaOfficialMcp) {
  if (id === 'rankagents') return settings.rankAgents
  if (id === 'bling') return settings.bling

  return settings.providers.length > 0 ? settings.providers.includes(id) : READY.has(id)
}

/** Where this sign-in returns: our callback, or the port the starting Desktop app listens on. */
export function redirectUriFor(provider: OfficialMcpProvider, loopbackPort?: number) {
  if (!provider.loopback) return callbackUri(provider)
  if (loopbackPort === undefined) {
    throw new AppError(
      400,
      'official_mcp_desktop_only',
      'Connect this account in the Mexerica app on a computer',
    )
  }

  return `http://127.0.0.1:${String(loopbackPort)}/callback`
}

/** Whether people on this server may sign in to (and use) the provider now. */
export function providerAvailable(
  provider: OfficialMcpProvider,
  settings = config.mexericaOfficialMcp,
): boolean {
  return (
    settings.enabled &&
    (provider.id !== 'googlesheets' || !!sheetsClient(settings)) &&
    selected(provider.id, settings) &&
    (!provider.pilot || !!provider.writeTools?.size) &&
    isClassified(provider) &&
    sealAvailable(settings) &&
    callbackUri(provider) !== null
  )
}

/** The providers offered on this server now, announced so an app shows only what can connect. */
export const officialMcpProviders = (): OfficialMcpProviderId[] =>
  OFFICIAL_MCP_PROVIDER_IDS.filter((id) => providerAvailable(officialMcpProvider(id)!))

export function availableProvider(id: string): OfficialMcpProvider {
  const provider = officialMcpProvider(id)

  if (!provider || !providerAvailable(provider)) {
    throw new AppError(404, 'official_mcp_unavailable', 'This connector is not available')
  }

  return provider
}
