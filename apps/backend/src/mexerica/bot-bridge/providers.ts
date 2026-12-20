/**
 * External Bots Mexerica talks to, and how each one learns there is something waiting:
 * - `bell`: Mexerica calls the provider's official trigger (a routine webhook) without content;
 * - `poll`: the provider comes by on its own schedule and fetches through the connector;
 * - `api`: Mexerica calls the provider's official API on the person's behalf.
 * Bridge links (connector) use `bell` or `poll`; `api` providers live outside the bridge.
 */
export const externalBotProviders = {
  grok: { label: 'Grok Bot', wake: 'bell', bridge: true },
  muse: { label: 'Muse', wake: 'poll', bridge: true },
  capy: { label: 'Capy', wake: 'api', bridge: false },
  devin: { label: 'Devin', wake: 'api', bridge: false },
} as const

export type ExternalBotProvider = keyof typeof externalBotProviders
export type BridgeProvider = {
  [K in ExternalBotProvider]: (typeof externalBotProviders)[K]['bridge'] extends true ? K : never
}[ExternalBotProvider]
export type WakeMethod = (typeof externalBotProviders)[ExternalBotProvider]['wake']

export const bridgeProviderIds = Object.entries(externalBotProviders)
  .filter(([, provider]) => provider.bridge)
  .map(([id]) => id) as [BridgeProvider, ...BridgeProvider[]]

/** Links stored before providers existed are Grok links. */
export const linkProvider = (link: { provider?: ExternalBotProvider }): ExternalBotProvider =>
  link.provider ?? 'grok'

/** What this server announces, so a newer app knows which providers it may offer. */
export function bridgeCapabilities() {
  return {
    providers: bridgeProviderIds.map((id) => ({ id, wake: externalBotProviders[id].wake })),
    quota: 'connection' as const,
    agents: Object.entries(externalBotProviders)
      .filter(([, provider]) => !provider.bridge)
      .map(([id]) => id),
  }
}
