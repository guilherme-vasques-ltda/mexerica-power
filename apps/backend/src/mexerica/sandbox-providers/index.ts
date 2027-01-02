import { sdkDriver } from './driver'
import { sdkNames } from './providers'

import type { BoxDriver } from '../box-drivers/types'

export { createSdkMachine, recoverSdkOrder } from './order'
export { createLimits, providerFor, sdkNames } from './providers'

export function sdkDrivers(): BoxDriver[] {
  return sdkNames.map((name) => sdkDriver(name))
}
