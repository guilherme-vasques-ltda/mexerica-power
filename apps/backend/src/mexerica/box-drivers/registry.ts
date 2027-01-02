// Which driver runs each provider's machines. instabox and k8s keep their own path and never get
// one here, so a provider listed below can never fall into an instabox code path.
import { config } from '@/config'

import { sdkDrivers } from '../sandbox-providers'

import { declaredActions } from './actions'
import { boatDriver } from './boat/driver'

import type { BoxDriver, BoxProviderSummary } from './types'

const OWN_PATH = new Set(['instabox', 'k8s'])

export type BoxDriverRegistry = {
  boxDriver: (provider: string) => BoxDriver | undefined
  boxProviders: () => BoxProviderSummary[]
}

export function boxDriverRegistry(drivers: BoxDriver[]): BoxDriverRegistry {
  const byProvider = new Map<string, BoxDriver>()

  for (const driver of drivers) {
    if (OWN_PATH.has(driver.provider) || byProvider.has(driver.provider))
      throw new Error(`Box driver ${driver.provider} cannot be registered`)
    byProvider.set(driver.provider, driver)
  }

  return {
    boxDriver: (provider) => byProvider.get(provider),
    boxProviders: () =>
      [...byProvider.values()]
        .filter((driver) => !driver.serverOnly)
        .map((driver) => ({
          id: driver.provider,
          actions: declaredActions(driver),
          ephemeral: driver.ephemeral,
          macos: driver.macos,
          desktop: driver.desktop,
        })),
  }
}

/** The drivers this server runs; each provider's own ticket adds its driver here. */
const { provider } = config.mexericaCloudWork

export const BOX_DRIVERS = boxDriverRegistry([
  ...sdkDrivers(),
  ...(provider ? [boatDriver(provider)] : []),
])
