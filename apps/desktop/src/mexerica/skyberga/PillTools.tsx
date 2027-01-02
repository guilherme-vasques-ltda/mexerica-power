import { sky } from './copy.ts'
import { Button } from '../../components/ui/button'
import { JevChip } from './HudComposer'
import { LiveEntry } from './LiveStrip'
import { ModeToggle } from './ModeToggle'
import { pcPanel } from './pc.ts'

import type { HudComposerProps } from './HudComposer'

type Props = Pick<
  HudComposerProps,
  'mode' | 'modeLocked' | 'actAllowed' | 'onModeChange' | 'jev' | 'onOpenJev' | 'live'
> & { onClose: () => void }

/** What can be chosen for what is being written in the pill. */
export function PillTools(props: Props) {
  const { jev, live } = props

  return (
    <div data-pill-tools className="space-y-1.5 px-2.5 pt-2.5">
      <ModeToggle
        mode={props.mode}
        locked={props.modeLocked}
        actAllowed={props.actAllowed}
        onChange={props.onModeChange}
      />
      <div className="flex min-w-0 items-center gap-1.5">
        {!pcPanel && jev && <JevChip jev={jev} onOpen={props.onOpenJev} />}
        <span className="flex-1" />
        {live && <LiveEntry live={live} />}
        <Button size="xs" variant="ghost" onClick={props.onClose}>
          {sky('Close')}
        </Button>
      </div>
    </div>
  )
}
