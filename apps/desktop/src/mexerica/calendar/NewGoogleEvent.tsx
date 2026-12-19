import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { GoogleEventEditor } from './GoogleEventEditor'
import { blankForm } from './googleEventForm'
import { useGoogleEventChanges } from './useGoogleCalendar'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'

/** "New event" in one of the person's Google calendars; offered only with an account that works. */
export function NewGoogleEvent({
  teamId,
  day,
  state,
}: {
  teamId: string
  day: Date
  state: GoogleCalendarState | null
}) {
  const [open, setOpen] = useState(false)
  const { save } = useGoogleEventChanges(teamId)
  const accounts = (state?.accounts ?? [])
    .filter(({ status }) => status === 'active')
    .map(({ id, label, email }) => ({ id, name: label ?? email }))

  if (!accounts.length) return null

  return (
    <>
      <Button variant="secondary" size="xs" onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-3.5" />
        {t('New event')}
      </Button>
      <Modal
        open={open}
        title={t('New event')}
        onClose={save.isPending ? undefined : () => setOpen(false)}
      >
        {open && (
          <GoogleEventEditor
            initial={blankForm(day)}
            accounts={accounts}
            teamId={teamId}
            busy={save.isPending}
            onCancel={() => setOpen(false)}
            onSave={(ref, input) =>
              save.mutate({ ref, input }, { onSuccess: () => setOpen(false) })
            }
          />
        )}
      </Modal>
    </>
  )
}
