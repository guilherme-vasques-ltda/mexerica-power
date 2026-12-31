// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bridgeProviders, isAgentProvider, isBridgeProvider } from './bot-bridge.ts'

import type { BridgeCapabilities } from './bot-bridge'

/** Reads the server's answer to `capabilities`; anything else means an older server. */
export function readCapabilities(value: unknown): BridgeCapabilities {
  const offer = (value && typeof value === 'object' ? value : {}) as Partial<BridgeCapabilities>
  const list = <T>(items: unknown): T[] => (Array.isArray(items) ? (items as T[]) : [])
  const providers = list<BridgeCapabilities['providers'][number]>(offer.providers).filter(
    (item) => item && isBridgeProvider(item.id) && item.wake === bridgeProviders[item.id].wake,
  )

  return {
    providers: Array.isArray(offer.providers) ? providers : [{ id: 'grok', wake: 'bell' }],
    agents: [...new Set(list<unknown>(offer.agents).filter(isAgentProvider))],
    privateAddress: [
      ...new Set(list<unknown>(offer.privateAddress).filter(isBridgeProvider)),
    ].filter((id) => providers.some((item) => item.id === id)),
    schedule: offer.schedule === true,
    ...(offer.delivery === 1 && { delivery: offer.delivery }),
    ...(offer.requestReceipts === 1 && { requestReceipts: offer.requestReceipts }),
    ...(offer.personalCapy === 3 && { personalCapy: offer.personalCapy }),
    ...(offer.capyProjects === 1 && { capyProjects: offer.capyProjects }),
    ...(offer.capyFiles === 1 && { capyFiles: offer.capyFiles }),
  }
}
