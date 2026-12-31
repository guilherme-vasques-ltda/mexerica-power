// One event from the person's Google calendars or calendars by link. A link's event, or one Google
// does not let them change, only opens to read; their own opens the editor and can be deleted.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'
import { useAgendas } from '../agendas/use-agendas'

import { googleSpan } from './calendarGoogle'
import { eventWhen } from './eventWhen'
import { focusSaved } from './focusSaved'
import { GoogleEventEditor } from './GoogleEventEditor'
import { canChange, formOf, guestsNotice, warnsGuests } from './googleEventForm'
import { GoogleEventGuests } from './GoogleEventGuests'
import { GoogleEventLinks } from './GoogleEventLinks'
import { SaveNotice } from './SaveNotice'
import { saveKey } from './savingState'
import { useGoogleEventChanges } from './useGoogleCalendar'
import { saveStore } from './useSaving'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar'
import type { GoogleOccurrence } from './calendarGoogle'

function readOnlyReason(row: GoogleOccurrence) {
  if (row.google.busyOnly) return t('This calendar only shows that the time is busy.')
  if (row.google.source === 'feed') return t('This calendar comes from a link and is read only.')
  if (!canChange(row.google)) return t('Google does not let you change this event.')

  return null
}

export function GoogleEventDetails({
  row,
  teamId,
  userId = '',
  timeZone,
  onDone,
}: {
  row: GoogleOccurrence
  teamId: string
  userId?: string
  timeZone: string
  onDone: () => void
}) {
  const { save } = row.google
  // Edits and the card itself go by what Google has, not by the time still unconfirmed.
  const google = save?.google ?? row.google
  const busy = save?.phase === 'saving' || save?.phase === 'checking'
  const scope = { teamId, userId }
  // The event as it was when the editor opened: a reading in between changes neither what the
  // form compares with nor the version the change is made over.
  const [editing, setEditing] = useState<GoogleCalendarEvent>()
  const [deleting, setDeleting] = useState(false)
  const { remove } = useGoogleEventChanges(teamId)
  const span = googleSpan(google)
  const readOnly = readOnlyReason(row)
  const account = useAgendas(teamId).data?.accounts.find(({ id }) => id === google.accountId)
  const origin = [google.calendarName, account && (account.label || account.email)]

  if (editing)
    return (
      <GoogleEventEditor
        initial={formOf(editing)}
        saved={editing}
        accounts={[]}
        teamId={teamId}
        busy={false}
        onCancel={() => setEditing(undefined)}
        onSave={(_ref, input) => {
          // The dialog closes at once; the grid shows the change while it is saved.
          void saveStore.save(scope, editing, input)
          onDone()
          focusSaved(saveKey(editing))
        }}
      />
    )

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={span.start.toISOString()}>{eventWhen(google)}</time>
        {!google.allDay && <> · {zoneLabel(timeZone, span.start)}</>}
      </p>
      {save && <SaveNotice save={save} scope={scope} onDone={onDone} onRetry={focusSaved} />}
      {google.recurring && <p>{t('Repeats')}</p>}
      <p className="break-words">{origin.filter(Boolean).join(' · ')}</p>
      {!google.busyOnly && google.location && (
        <p className="whitespace-pre-wrap break-words">{google.location}</p>
      )}
      <GoogleEventLinks event={google} />
      {!google.busyOnly && <GoogleEventGuests guests={google.attendees} />}
      {readOnly ? (
        <p className="text-xs text-tertiary">{readOnly}</p>
      ) : (
        <div className="flex justify-end gap-2 pt-1">
          <Button
            variant="destructive"
            size="sm"
            disabled={remove.isPending || busy}
            onClick={() => setDeleting(true)}
          >
            {t('Delete')}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setEditing(google)}>
            {t('Edit')}
          </Button>
        </div>
      )}
      <AppAlertDialog
        open={deleting}
        destructive
        title={t('Delete this event?')}
        description={
          warnsGuests(google)
            ? `${t('It leaves your Google calendar.')} ${guestsNotice()}`
            : t('It leaves your Google calendar.')
        }
        confirmLabel={t('Delete')}
        onConfirm={() =>
          remove.mutate(google, {
            onSuccess: () => {
              saveStore.discard(scope, saveKey(google))
              onDone()
            },
          })
        }
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}
