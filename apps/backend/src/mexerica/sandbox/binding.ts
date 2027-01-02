import { externalBinding } from './external'
import { instaboxBinding } from './instabox'
import { stockBinding } from './stock'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { Binding } from '@mexerica/sandbox'

/** After shell authorization, bind just this operation. No probing, waking or fallback. */
export async function sandboxBinding(device: AgentDevice, teamId: string): Promise<Binding | null> {
  if (device.driverMachine)
    return { provider: 'external', id: await externalBinding(device, teamId) }
  if (device.cloudWork) {
    const { boatBinding } = await import('./boat')

    return { provider: 'boat', id: await boatBinding(device, teamId) }
  }
  if (device.box?.provider === 'instabox')
    return { provider: 'instabox', id: await instaboxBinding(device, teamId) }
  if (device.box?.provider === 'stock')
    return { provider: 'stock', id: await stockBinding(device, teamId) }

  return null
}
