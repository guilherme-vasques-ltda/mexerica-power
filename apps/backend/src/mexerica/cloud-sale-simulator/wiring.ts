import { config } from '@/config'

import { createCloudSaleSimulator } from './ports'
import {
  SIMULATOR_GRACE_MS,
  SIMULATOR_KEEP_MS,
  SIMULATOR_SESSION_TTL_MS,
  TEST_SIMULATOR_OFFER,
} from './offer'
import { readSimulatorMarket } from './market'

import type { CustomerReadSettings } from '../cloud-customer/read'
import type { BillingMarket } from '../cloud-commerce/offer'
import type { SimulatorOfferContext, SimulatorSettings } from './types'

export async function simulatorOfferContext(teamId: string): Promise<SimulatorOfferContext | null> {
  const saved = await readSimulatorMarket(teamId)

  if (!saved) return null
  const market: BillingMarket = { billingCountry: saved.billingCountry, lockedCurrency: null }

  return {
    market,
    offer: TEST_SIMULATOR_OFFER,
    enabledRegion: true,
    compatibleAI: true,
  }
}

export function createCloudSaleWiring(settings: SimulatorSettings) {
  if (config.mexericaCloudSale.mode !== 'simulated')
    throw new Error('Cloud sale simulator is disabled')

  const simulator = createCloudSaleSimulator({
    ...settings,
    publicBackendUrl: settings.publicBackendUrl ?? config.agent.publicBackendUrl,
  })
  const customerReadSettings: CustomerReadSettings = {
    salesEnabled: () => config.mexericaCloudSale.mode === 'simulated',
    offerContext: async (teamId) => {
      const context = await settings.offerContext(teamId)

      if (!context) return null

      return {
        market: context.market,
        enabledRegion: context.enabledRegion,
        compatibleAI: context.compatibleAI,
        verifiedOffer: context.offer,
      }
    },
    graceMs: settings.graceMs,
    now: settings.now,
  }

  return { simulator, customerReadSettings }
}

let runtime: ReturnType<typeof createCloudSaleWiring> | undefined

export function cloudSaleWiring() {
  if (config.mexericaCloudSale.mode !== 'simulated')
    throw new Error('Cloud sale simulator is disabled')

  runtime ??= createCloudSaleWiring({
    offerContext: simulatorOfferContext,
    graceMs: SIMULATOR_GRACE_MS,
    keepMs: SIMULATOR_KEEP_MS,
    sessionTtlMs: SIMULATOR_SESSION_TTL_MS,
  })

  return runtime
}
