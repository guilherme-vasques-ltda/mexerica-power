// One event from the person's Google calendars or calendars by link. A link's event, or one Google
// does not let them change, only opens to read; their own opens the editor and can be deleted.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'

import { dayFormat } from './calendarData'
import { googleSpan } from './calendarGoogle'
import { GoogleEventEditor } from './GoogleEventEditor'
import { canChange, formOf, guestsNotice, warnsGuests } from './googleEventForm'
import { useGoogleEventChanges } from './useGoogleCalendar'

import type { GoogleOccurrence } from './calendarGoogle'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

const responses: Record<string, string> = {
  accepted: t('Accepted'),
  declined: t('Declined'),
  tentative: t('Maybe'),
}

function readOnlyReason(row: GoogleOccurrence) {
  if (row.google.source === 'feed') return t('This calendar comes from a link and is read only.')
  if (!canChange(row.google)) return t('Google does not let you change this event.')

  return null
}

export function GoogleEventDetails({
  row,
  teamId,
  timeZone,
  onDone,
}: {
  row: GoogleOccurrence
  teamId: string
  timeZone: string
  onDone: () => void
}) {
  const { google } = row
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { save, remove } = useGoogleEventChanges(teamId)
  const span = googleSpan(google)
  const readOnly = readOnlyReason(row)
  const guests = google.attendees.filter((attendee) => !attendee.self)

  if (editing && !readOnly)
    return (
      <GoogleEventEditor
        initial={formOf(google)}
        saved={google}
        accounts={[]}
        teamId={teamId}
        busy={save.isPending}
        onCancel={() => setEditing(false)}
        onSave={(ref, input) => save.mutate({ ref, input }, { onSuccess: onDone })}
      />
    )

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={span.start.toISOString()}>
          {dayFormat.format(span.start)}
          {google.allDay
            ? ` · ${t('All day')}`
            : ` · ${timeFormat.format(span.start)} – ${timeFormat.format(span.end)}`}
        </time>
        {!google.allDay && <> · {zoneLabel(timeZone, span.start)}</>}
      </p>
      <p>{google.calendarName}</p>
      {google.location && <p className="whitespace-pre-wrap break-words">{google.location}</p>}
      {guests.length > 0 && (
        <div>
          <p className="text-xs font-medium text-primary">{t('Guests')}</p>
          <ul className="mt-1 space-y-0.5">
            {guests.map((guest) => (
              <li key={guest.email} className="break-words">
                {guest.email}
                {responses[guest.responseStatus] && <> · {responses[guest.responseStatus]}</>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {readOnly ? (
        <p className="text-xs text-tertiary">{readOnly}</p>
      ) : (
        <div className="flex justify-end gap-2 pt-1">
          <Button
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => setDeleting(true)}
          >
            {t('Delete')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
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
        onConfirm={() => remove.mutate(google, { onSuccess: onDone })}
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}
