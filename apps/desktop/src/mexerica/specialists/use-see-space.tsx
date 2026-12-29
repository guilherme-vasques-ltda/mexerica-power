import { useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useServerOffer } from '../server-offer'

import { MaintenanceDialog } from './MaintenanceDialog'

import type { AgentDevice } from '../../api/device-types'

/**
 * What a full Mac offers: the Maintenance Bot's window, opened where the person is. Only on their
 * own Mac, and only where the server announces the Bot.
 */
export function useSeeSpace(teamId: string, device: AgentDevice | undefined) {
  const user = useCurrentUser()
  const own =
    device?.platform === 'darwin' && !device.box && Boolean(user) && device.ownerUserId === user?.id
  const offered = useServerOffer(
    'mexerica-maintenance-offer',
    () => window.api.mexericaMaintenanceOffer(),
    own && Boolean(teamId),
  )
  const [open, setOpen] = useState(false)
  const available = own && offered === true

  return {
    see: available ? () => setOpen(true) : undefined,
    dialog: available && open && (
      <MaintenanceDialog teamId={teamId} device={device} onClose={() => setOpen(false)} />
    ),
  }
}
