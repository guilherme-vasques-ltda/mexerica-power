// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Pause, Play } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { BarView } from './bar-view.ts'
import type { RefObject } from 'react'

type Props = {
  view: BarView
  resuming: boolean
  onPause: () => void
  onResume: () => void
  clickCounts: () => boolean
  /** What the button was when the clicks in a row going on now began. */
  beganRef: RefObject<BarView['action']>
}

export function BarAction({ view, resuming, onPause, onResume, clickCounts, beganRef }: Props) {
  if (!view.action) return null
  const resume = view.action === 'resume'
  const Icon = resume ? Play : Pause
  const label = sky(resume ? 'Continue' : 'Pause')

  return (
    <Button
      data-bar-action={view.action}
      size="sm"
      variant={resume ? 'primary' : 'secondary'}
      className="h-7 rounded-full"
      aria-label={label}
      title={label}
      disabled={resume && (!view.canResume || resuming)}
      // Pause and Continue follow each other: Pause counts at once, Continue after a moment.
      onKeyDown={(event) => {
        if (event.repeat) event.preventDefault()
      }}
      onMouseDown={(event) => {
        if (event.detail === 1) beganRef.current = view.action
      }}
      onClick={(event) => {
        if (resume) {
          // What is being typed may be a password, so no key continues.
          if (view.byHand && event.detail === 0) return
          // Clicks in a row that paused never continue. A key press has no detail.
          if (clickCounts() && (event.detail === 0 || beganRef.current === 'resume')) onResume()

          return
        }
        // The second click of a double click on Continue.
        if (event.detail > 1 && !clickCounts()) return
        beganRef.current = 'pause'
        onPause()
      }}
    >
      <Icon aria-hidden size={13} />
      {label}
    </Button>
  )
}
