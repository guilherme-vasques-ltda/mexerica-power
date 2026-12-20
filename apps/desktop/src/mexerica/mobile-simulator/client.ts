// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  MobileSimulatorChannel,
  MobileSimulatorRequests,
  MobileSimulatorResult,
  WindowMobileSimulatorApi,
} from '../../../shared/mexerica/mobile-simulator.ts'

function mobileSimulatorApi(): WindowMobileSimulatorApi['mobileSimulator'] | undefined {
  return (window as { api?: Partial<WindowMobileSimulatorApi> }).api?.mobileSimulator
}

export async function simulatorCall<K extends MobileSimulatorChannel>(
  channel: K,
  teamId: string,
  input: MobileSimulatorRequests[K]['input'],
): Promise<MobileSimulatorResult<MobileSimulatorRequests[K]['result']>> {
  const call = mobileSimulatorApi()

  if (!call) return { ok: false, error: 'failed' }

  try {
    return await call(channel, teamId, input)
  } catch {
    return { ok: false, error: 'failed' }
  }
}
