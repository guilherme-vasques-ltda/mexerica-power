// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createMobileSimulatorHandlers } from './ipc.ts'
import { createMobileSimulator } from './service.ts'

const mobileSimulator = createMobileSimulator()

export const mobileSimulatorChannels = createMobileSimulatorHandlers(mobileSimulator)

export function stopMobileSimulator(): Promise<void> {
  return mobileSimulator.stopAll()
}
