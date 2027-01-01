import type { SalePorts } from '../cloud-checkout/ports'
import type { CustomerReadSettings } from '../cloud-customer/read'

type Pass = (at?: Date) => Promise<{ checked: number; failed: string[] }>

/** What the running sale needs, whichever provider is behind it. */
export type CloudSaleRuntime = {
  ports: SalePorts
  keepMs: number
  remindBeforeMs: number[]
  ensureIndexes: () => Promise<unknown>
  renewalPass: Pass
  deliveryPass: Pass
}

export type CustomerSaleRuntime = CloudSaleRuntime & { customerReadSettings: CustomerReadSettings }
