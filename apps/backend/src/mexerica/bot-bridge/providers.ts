/**
 * External Bots Mexerica talks to, and how each one learns there is something waiting:
 * - `bell`: Mexerica calls the provider's official trigger (a routine webhook) without content;
 * - `poll`: the provider comes by on its own schedule and fetches through the connector;
 * - `api`: Mexerica calls the provider's official API on the person's behalf.
 * Bridge links (connector) use `bell` or `poll`; `api` providers live outside the bridge.
 * `privateAddress`: the app can only add a connector with no sign-in, so its secret may also
 * travel in the connector's address (`/k/<secret>/mcp`) instead of an Authorization header.
 */
export const externalBotProviders = {
  grok: { label: 'Grok Bot', wake: 'bell', bridge: true, privateAddress: false },
  muse: { label: 'Muse', wake: 'poll', bridge: true, privateAddress: true },
  dots: { label: 'Dots', wake: 'poll', bridge: true, privateAddress: true },
  capy: { label: 'Capy', wake: 'api', bridge: false, privateAddress: false },
  devin: { label: 'Devin', wake: 'api', bridge: false, privateAddress: false },
} as const

export type ExternalBotProvider = keyof typeof externalBotProviders
export type BridgeProvider = {
  [K in ExternalBotProvider]: (typeof externalBotProviders)[K]['bridge'] extends true ? K : never
}[ExternalBotProvider]
export type WakeMethod = (typeof externalBotProviders)[ExternalBotProvider]['wake']

export const bridgeProviderIds = Object.entries(externalBotProviders)
  .filter(([, provider]) => provider.bridge)
  .map(([id]) => id) as [BridgeProvider, ...BridgeProvider[]]

export const externalBotProviderIds = (wake: WakeMethod) =>
  bridgeProviderIds.filter((id) => externalBotProviders[id].wake === wake)

export const privateAddressProviderIds = bridgeProviderIds.filter(
  (id) => externalBotProviders[id].privateAddress,
)

/** Dots has no other way in: ChatGPT takes either no sign-in or its own sign-in. */
export const addressOnlyProviderIds: readonly BridgeProvider[] = ['dots']

/** Links stored before providers existed are Grok links. */
export const linkProvider = (link: { provider?: ExternalBotProvider }): ExternalBotProvider =>
  link.provider ?? 'grok'

export const supportsDelivery = (provider: ExternalBotProvider) =>
  externalBotProviders[provider].bridge

/** What this server announces, so a newer app knows which providers it may offer. */
/**
 * Providers this server offers: those not switched off and, with the private address off, not
 * the ones that can only connect through it (an app with no sign-in and no header).
 */
export function offeredProviders(off: readonly ExternalBotProvider[] = [], privateAddress = true) {
  return bridgeProviderIds.filter(
    (id) => !off.includes(id) && (privateAddress || !addressOnlyProviderIds.includes(id)),
  )
}

export function bridgeCapabilities(
  off: readonly ExternalBotProvider[] = [],
  privateAddress = true,
) {
  const on = offeredProviders(off, privateAddress)

  return {
    providers: on.map((id) => ({ id, wake: externalBotProviders[id].wake })),
    quota: 'connection' as const,
    /** Providers whose connector may carry its secret in the address; `rotate` swaps it. */
    privateAddress: privateAddress ? privateAddressProviderIds.filter((id) => on.includes(id)) : [],
    /** Owners may store when a Bot that comes by on its own checks in. */
    schedule: true as const,
    delivery: 1 as const,
    requestReceipts: 1 as const,
    agents: Object.entries(externalBotProviders)
      .filter(([id, provider]) => !provider.bridge && !off.includes(id as ExternalBotProvider))
      .map(([id]) => id),
  }
}
