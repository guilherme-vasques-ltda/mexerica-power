import { HardDrive } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { MaintenanceDialog } from './MaintenanceDialog'
import { maintenanceText as text } from './texts'

/** Under Berga's answer about a full Mac: opens the Maintenance Bot's window right there. */
export function SpaceCard({
  teamId,
  device,
}: {
  teamId: string
  device: { deviceId: string; label: string }
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex items-center gap-3 rounded-lg border border-line-control bg-surface-raised px-3 py-2">
      <HardDrive aria-hidden className="h-4 w-4 shrink-0 text-tertiary" strokeWidth={2} />
      <span className="min-w-0 flex-1 truncate">{text.spaceOn(device.label)}</span>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {text.see()}
      </Button>
      {open && <MaintenanceDialog teamId={teamId} device={device} onClose={() => setOpen(false)} />}
    </div>
  )
}
