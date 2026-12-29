import { CalendarClock, Pencil } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { followUpPeer } from './follow-up-peer'
import { Schedule } from './FollowUpSchedule'

import type { FollowUpProps } from './FollowUpSchedule'

export { Schedule } from './FollowUpSchedule'

export function FollowUpButton(props: FollowUpProps) {
  const { message, address } = props
  const [open, setOpen] = useState(false)
  const peer = followUpPeer(message, address)

  if (!peer) return null

  return (
    <>
      <Button
        size="sm"
        className="self-start"
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {props.current ? (
          <Pencil aria-hidden className="size-3.5" />
        ) : (
          <CalendarClock aria-hidden className="size-3.5" />
        )}
        {props.current ? t('Edit') : t('Reminder')}
      </Button>
      {open && (
        <Schedule
          {...props}
          {...peer}
          close={() => {
            setOpen(false)
            props.onClose?.()
          }}
        />
      )}
    </>
  )
}
