import type { SessionDeps } from '../cloud-binding/sessions'
import type { BillingMarket, RegionalOffer } from '../cloud-commerce/offer'
import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import type { RenewalCommand } from '../cloud-commerce/renewal-delivery'
import type { CloudSaleRuntime } from '../cloud-sale/types'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { PlanSelection } from '../plans'

export type SimulatedAction =
  'approve' | 'refuse' | 'expire' | 'refund' | 'renew' | 'cancel' | 'late' | 'pause' | 'incomplete'

export type SimulatorDelivery = 'once' | 'twice' | 'out_of_order'

export type SimulatorOfferContext = {
  market: BillingMarket
  offer: RegionalOffer
  enabledRegion: boolean
  compatibleAI: boolean
}

export type SimulatorSettings = {
  offerContext: (teamId: string, selection?: PlanSelection) => Promise<SimulatorOfferContext | null>
  graceMs: number
  keepMs: number
  remindBeforeMs: number[]
  sessionTtlMs: number
  publicBackendUrl?: string
  now?: () => Date
  sessions?: SessionDeps
}

export type CloudSaleSimulator = CloudSaleRuntime & {
  renewal: RenewalPorts
  checkoutByToken: (token: string) => Promise<CheckoutRecord | null>
  act: (token: string, action: SimulatedAction, delivery?: SimulatorDelivery) => Promise<void>
  deliverRenewal: (command: RenewalCommand) => Promise<void>
}
