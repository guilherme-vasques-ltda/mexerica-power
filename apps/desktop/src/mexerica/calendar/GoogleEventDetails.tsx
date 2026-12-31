// One event from the person's Google calendars or calendars by link. A link's event, or one Google
// does not let them change, only opens to read; their own opens the editor and can be deleted.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'
import { useAgendas } from '../agendas/use-agendas'

import { dayFormat } from './calendarData'
import { googleSpan } from './calendarGoogle'
import { GoogleEventEditor } from './GoogleEventEditor'
import { canChange, formOf, guestsNotice, warnsGuests } from './googleEventForm'
import { GoogleEventGuests } from './GoogleEventGuests'
import { GoogleEventLinks } from './GoogleEventLinks'
import { useGoogleEventChanges } from './useGoogleCalendar'

import type { GoogleOccurrence } from './calendarGoogle'

const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

function readOnlyReason(row: GoogleOccurrence) {
  if (row.google.busyOnly) return t('This calendar only shows that the time is busy.')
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
  const account = useAgendas(teamId).data?.accounts.find(({ id }) => id === google.accountId)
  const origin = [google.calendarName, account && (account.label || account.email)]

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
          {' · '}
          {google.allDay ? (
            t('All day')
          ) : (
            <bdi>
              {timeFormat.format(span.start)} – {timeFormat.format(span.end)}
            </bdi>
          )}
        </time>
        {!google.allDay && <> · {zoneLabel(timeZone, span.start)}</>}
      </p>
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
