import { useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import { durationOptions, readLimits, when } from './format.ts'
import { GuestLimitFields } from './GuestLimits.tsx'
import { GuestRightsFields } from './GuestRights.tsx'
import { useGuestWrite } from './queries.ts'

import type { Guest, GuestChange, GuestDuration } from '../../../shared/mexerica/guest-folders.ts'

const guestState = (guest: Guest, now = Date.now()) => {
  if (guest.revokedAt) return 'ended'

  return Date.parse(guest.expiresAt) <= now ? 'expired' : 'active'
}

function summary(guest: Guest) {
  const today = guest.used.day === new Date().toISOString().slice(0, 10) ? guest.used.today : 0

  return [
    guest.enteredAt
      ? t('Entered {date}', { date: when(guest.enteredAt) })
      : t('Has not entered yet'),
    t('Valid until {date}', { date: when(guest.expiresAt) }),
    ...(guest.rights.comment
      ? [
          t('Messages: {today} of {daily} today, {total} of {limit} in total', {
            today,
            daily: guest.limits.daily,
            total: guest.used.total,
            limit: guest.limits.total,
          }),
        ]
      : []),
  ]
}

export function GuestRow({
  teamId,
  sessionId,
  guest,
  onLink,
}: {
  teamId: string
  sessionId: string
  guest: Guest
  onLink: (link: { name: string; url: string }) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ daily: '', total: '' })
  const change = useGuestWrite(teamId, sessionId, (next: GuestChange) =>
    window.api.mexericaUpdateGuest(teamId, sessionId, guest.id, next),
  )
  const revoke = useGuestWrite(teamId, sessionId, () =>
    window.api.mexericaRevokeGuest(teamId, sessionId, guest.id),
  )
  const state = guestState(guest)
  const busy = change.isPending || revoke.isPending
  const limits = readLimits(draft)
  const failed = (title: string) => (error: unknown) =>
    toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
  const apply = (next: GuestChange) =>
    change.mutate(next, {
      onSuccess: ({ url }) => {
        if (url) onLink({ name: guest.name, url })
      },
      onError: failed(t('Could not change the access')),
    })
  const edit = () => {
    setDraft({ daily: String(guest.limits.daily), total: String(guest.limits.total) })
    setEditing((open) => !open)
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line-control p-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <bdi className="min-w-0 break-words font-medium">{guest.name}</bdi>
        {state !== 'active' && (
          <span className="text-[12px] text-status-danger">
            {state === 'ended' ? t('Access ended') : t('Invitation expired')}
          </span>
        )}
      </div>
      <p className="text-[12px] leading-5 text-tertiary">{summary(guest).join(' · ')}</p>
      {editing && state === 'active' && (
        <div className="flex flex-col gap-2">
          <GuestRightsFields
            rights={guest.rights}
            disabled={busy}
            onChange={(rights) => apply({ rights })}
          />
          <GuestLimitFields draft={draft} onChange={setDraft} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AppSelect
              size="sm"
              ariaLabel={t('Renew the validity')}
              className="w-48"
              placeholder={t('Renew the validity')}
              value=""
              options={durationOptions()}
              disabled={busy}
              onValueChange={(value) => apply({ durationDays: Number(value) as GuestDuration })}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy || !limits}
              onClick={() => limits && apply({ limits })}
            >
              {t('Save limits')}
            </Button>
          </div>
        </div>
      )}
      {state !== 'ended' && (
        <div className="flex flex-wrap gap-1.5">
          {/* The server changes no expired invitation: a new one is the way back. */}
          {state === 'active' && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={editing}
                onClick={edit}
              >
                {t('Change access')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => apply({ renewLink: true })}
              >
                {t('New link')}
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ms-auto"
            disabled={busy}
            onClick={() =>
              revoke.mutate(undefined, { onError: failed(t('Could not end the access')) })
            }
          >
            {t('End access')}
          </Button>
        </div>
      )}
    </li>
  )
}
