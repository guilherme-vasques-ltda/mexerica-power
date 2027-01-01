// Which provider is behind the cloud sale: none, the one simulated in this process, or the private
// billing service in its test mode.

import { config } from '@/config'

import { cloudSaleWiring } from '../cloud-sale-simulator/wiring'

import { createServiceSale } from './service-sale'

import type { CustomerSaleRuntime } from './types'

export const cloudSaleEnabled = () => config.mexericaCloudSale.mode !== 'off'

let serviceSale: CustomerSaleRuntime | undefined

export function cloudSaleRuntime(): CustomerSaleRuntime {
  const { mode, service } = config.mexericaCloudSale

  if (mode === 'test' && service) {
    serviceSale ??= createServiceSale(service)

    return serviceSale
  }
  const { simulator, customerReadSettings } = cloudSaleWiring()

  return { ...simulator, customerReadSettings }
}
