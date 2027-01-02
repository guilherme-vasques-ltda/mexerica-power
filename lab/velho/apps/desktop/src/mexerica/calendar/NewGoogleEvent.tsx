import { Plus } from 'lucide-react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { activeGoogleAccounts } from './calendarGoogle'
import { GoogleEventEditor } from './GoogleEventEditor'
import { formFrom, nextHourOn } from './googleEventForm'
import { useGoogleEventChanges } from './useGoogleCalendar'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'

/** "New event" in one of the person's Google calendars; offered only with an account that works. */
export function NewGoogleEvent({
  teamId,
  day,
  state,
  start,
  onStart,
}: {
  teamId: string
  day: Date
  state: GoogleCalendarState | null
  /** When the event being written begins; none while the form is closed. */
  start?: Date
  onStart: (start: Date | undefined) => void
}) {
  const { save } = useGoogleEventChanges(teamId)
  const accounts = activeGoogleAccounts(state)
  const close = () => onStart(undefined)

  if (!accounts.length) return null

  return (
    <>
      <Button variant="secondary" size="xs" onClick={() => onStart(nextHourOn(day))}>
        <Plus aria-hidden className="size-3.5" />
        {t('New event')}
      </Button>
      <Modal
        open={start !== undefined}
        title={t('New event')}
        onClose={save.isPending ? undefined : close}
      >
        {start && (
          <GoogleEventEditor
            initial={formFrom(start)}
            accounts={accounts}
            teamId={teamId}
            busy={save.isPending}
            onCancel={close}
            onSave={(ref, input) => save.mutate({ ref, input }, { onSuccess: close })}
          />
        )}
      </Modal>
    </>
  )
}
