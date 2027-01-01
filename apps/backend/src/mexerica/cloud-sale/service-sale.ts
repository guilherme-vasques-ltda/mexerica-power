import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { ensureBillingActionIndexes } from '../cloud-checkout/store'
import { validateCloudRetentionReminders } from '../cloud-commerce/retention'
import { ensureCloudHistoryIndexes } from '../cloud-history/store'

import { createSaleRenewal, createSaleRenewalPasses, deliverSaleRenewal } from './renewal'
import { createServiceCall } from './service-client'
import { createServicePorts } from './service-ports'

import type { CloudSaleServiceConfig } from '@/config/mexerica-cloud-sale'
import type { CustomerReadSettings } from '../cloud-customer/read'
import type { ServiceCall } from './service-client'
import type { CustomerSaleRuntime } from './types'

/**
 * The buyer's country: the billing address of the team's last payment, else where the request came
 * from. With neither, nothing is offered.
 */
export function createServiceOfferContext(call: ServiceCall): CustomerReadSettings['offerContext'] {
  return async (teamId, { audience, people } = { audience: 'personal', people: 1 }, country) => {
    try {
      const [known, verifiedOffer] = await Promise.all([
        call('market', { teamId }),
        call('offer', { audience, people }),
      ])
      const billingCountry = known.billingCountry ?? country ?? null

      if (!billingCountry) return null

      return {
        market: { billingCountry, lockedCurrency: known.lockedCurrency },
        enabledRegion: true,
        compatibleAI: true,
        verifiedOffer,
      }
    } catch {
      throw new AppError(503, 'sale_unavailable', 'Sale is unavailable')
    }
  }
}

export function createServiceSale(
  service: CloudSaleServiceConfig,
  {
    call = createServiceCall(service),
    now = () => new Date(),
  }: {
    call?: ServiceCall
    now?: () => Date
  } = {},
): CustomerSaleRuntime {
  const { graceMs, keepMs } = service
  const remindBeforeMs = validateCloudRetentionReminders(service.remindBeforeMs, keepMs)
  const ports = createServicePorts(call, {
    eventSecret: service.eventSecret,
    unappliedReviewWaitMs: config.mexericaCloudSale.unappliedReviewWaitMs,
    now,
  })
  const passes = createSaleRenewalPasses(
    createSaleRenewal(ports, { graceMs, keepMs }),
    (command) => deliverSaleRenewal(command, now),
    now,
  )

  return {
    ports,
    keepMs,
    remindBeforeMs,
    ensureIndexes: () => Promise.all([ensureBillingActionIndexes(), ensureCloudHistoryIndexes()]),
    ...passes,
    customerReadSettings: {
      salesEnabled: () => true,
      offerContext: createServiceOfferContext(call),
      salePorts: ports,
      graceMs,
      now,
    },
  }
}
