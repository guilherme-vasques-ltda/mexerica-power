// The person's own editor for a Google event: create it in one of their writable calendars, or
// change its title, time, place, description and guests. Google e-mails the guests, so a save or a
// removal that reaches them is confirmed first.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'
import { viewerTimeZone } from '../../views/triggers/cronTime'

import { eventSuggestion } from './eventSuggestion'
import { formInput, guestsNotice, warnsGuests } from './googleEventForm'
import { GuestsField } from './GuestsField'
import { WhereToCreate } from './WhereToCreate'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventRef,
} from '../../../shared/mexerica/google-calendar'
import type { GoogleEventForm } from './googleEventForm'
import type { ReactNode } from 'react'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-main">
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  )
}

function Text({
  label,
  value,
  type = 'text',
  maxLength,
  disabled,
  onChange,
}: {
  label: string
  value: string
  type?: 'text' | 'date' | 'time'
  maxLength?: number
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <Field label={label}>
      <InputGroup>
        <InputGroupInput
          type={type}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      </InputGroup>
    </Field>
  )
}

export function GoogleEventEditor({
  initial,
  saved,
  accounts,
  teamId,
  busy,
  onSave,
  onCancel,
}: {
  initial: GoogleEventForm
  /** The event being changed; absent when creating one. */
  saved?: GoogleCalendarEvent
  /** The connected accounts to create in, by id and name. */
  accounts: { id: string; name: string }[]
  teamId: string
  busy: boolean
  onSave: (ref: GoogleCalendarEventRef, input: NonNullable<ReturnType<typeof formInput>>) => void
  onCancel: () => void
}) {
  const [form, setForm] = useState(initial)
  const [dismissed, dismiss] = useState('')
  const suggestion =
    !saved && !form.allDay && dismissed !== form.title
      ? eventSuggestion(form.title, new Date(), locale, viewerTimeZone())
      : null
  const [where, setWhere] = useState({ accountId: accounts[0]?.id ?? '', calendarId: '' })
  const [confirming, setConfirming] = useState(false)
  const input = formInput(form, viewerTimeZone(), saved)
  const ref: GoogleCalendarEventRef = saved
    ? { accountId: saved.accountId ?? '', calendarId: saved.calendarId ?? '', eventId: saved.id }
    : where
  const ready = input !== null && Boolean(ref.accountId && ref.calendarId)
  const set = <K extends keyof GoogleEventForm>(key: K, value: GoogleEventForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  function submit() {
    if (!ready || busy) return
    if (warnsGuests(saved, form.guests)) setConfirming(true)
    else onSave(ref, input)
  }

  return (
    <form
      className="space-y-3 px-4 pb-4 pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {!saved && (
        <WhereToCreate
          teamId={teamId}
          accounts={accounts}
          value={where}
          disabled={busy}
          onChange={setWhere}
        />
      )}
      <Text
        label={t('Title')}
        value={form.title}
        maxLength={300}
        disabled={busy}
        onChange={(value) => set('title', value)}
      />
      {suggestion && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken p-2 text-xs text-main">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {suggestion.title} ·{' '}
            <bdi>
              {new Date(suggestion.startDate + 'T12:00:00').toLocaleDateString(locale, {
                dateStyle: 'full',
              })}{' '}
              · {suggestion.startTime}–{suggestion.endTime}
            </bdi>
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => setForm((current) => ({ ...current, ...suggestion }))}
          >
            {t('Apply')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => dismiss(form.title)}
          >
            {t('Dismiss')}
          </Button>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-main">
        <Checkbox
          checked={form.allDay}
          disabled={busy}
          onCheckedChange={(next) => set('allDay', next)}
        />
        {t('All day')}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Text
          label={t('Starts')}
          type="date"
          value={form.startDate}
          disabled={busy}
          onChange={(value) => set('startDate', value)}
        />
        {!form.allDay && (
          <Text
            label={t('Start time')}
            type="time"
            value={form.startTime}
            disabled={busy}
            onChange={(value) => set('startTime', value)}
          />
        )}
        <Text
          label={t('Ends')}
          type="date"
          value={form.endDate}
          disabled={busy}
          onChange={(value) => set('endDate', value)}
        />
        {!form.allDay && (
          <Text
            label={t('End time')}
            type="time"
            value={form.endTime}
            disabled={busy}
            onChange={(value) => set('endTime', value)}
          />
        )}
      </div>
      <Text
        label={t('Location')}
        value={form.location}
        maxLength={500}
        disabled={busy}
        onChange={(value) => set('location', value)}
      />
      <Field label={t('Description')}>
        <textarea
          className={`${fieldClass} resize-y py-2`}
          rows={3}
          maxLength={8000}
          value={form.description}
          disabled={busy}
          placeholder={saved ? t('Leave empty to keep the current description') : undefined}
          onChange={(event) => set('description', event.target.value)}
        />
      </Field>
      <GuestsField guests={form.guests} disabled={busy} onChange={(next) => set('guests', next)} />
      {warnsGuests(saved, form.guests) && (
        <p className="text-xs text-secondary">{guestsNotice()}</p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={!ready || busy}>
          {t('Save')}
        </Button>
      </div>
      <AppAlertDialog
        open={confirming}
        title={t('Save and notify the guests?')}
        description={guestsNotice()}
        confirmLabel={t('Save')}
        onConfirm={() => {
          if (input) onSave(ref, input)
        }}
        onClose={() => setConfirming(false)}
      />
    </form>
  )
}
