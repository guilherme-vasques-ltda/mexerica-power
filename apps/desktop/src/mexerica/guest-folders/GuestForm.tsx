import { Input } from '@base-ui/react/input'
import { useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { fieldClass } from '../../components/ui/input-group.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import {
  GUEST_DEFAULT_LIMITS,
  GUEST_NAME_MAX,
  GUEST_PRESETS,
} from '../../../shared/mexerica/guest-folders.ts'

import { durationOptions, readLimits } from './format.ts'
import { GuestLimitFields } from './GuestLimits.tsx'
import { GuestRightsFields } from './GuestRights.tsx'
import { useGuestWrite } from './queries.ts'

import type { GuestDuration, GuestInvite } from '../../../shared/mexerica/guest-folders.ts'

const emptyLimits = () => ({
  daily: String(GUEST_DEFAULT_LIMITS.daily),
  total: String(GUEST_DEFAULT_LIMITS.total),
})

export function GuestForm({
  teamId,
  sessionId,
  onLink,
}: {
  teamId: string
  sessionId: string
  onLink: (link: { name: string; url: string }) => void
}) {
  const [name, setName] = useState('')
  const [rights, setRights] = useState(GUEST_PRESETS.view)
  const [draft, setDraft] = useState(emptyLimits)
  const [days, setDays] = useState<GuestDuration>(30)
  const invite = useGuestWrite(teamId, sessionId, (input: GuestInvite) =>
    window.api.mexericaInviteGuest(teamId, sessionId, input),
  )
  const limits = readLimits(draft)
  const ready = Boolean(name.trim() && limits)

  function submit() {
    if (!ready || !limits) return
    invite.mutate(
      { name: name.trim(), rights, limits, durationDays: days },
      {
        onSuccess: ({ guest, url }) => {
          onLink({ name: guest.name, url })
          setName('')
        },
        onError: (error) =>
          toast.apiError(t('Could not invite the guest'), error, {
            fallback: t('Check your connection and try again.'),
          }),
      },
    )
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <h3 className="font-medium">{t('Invite a guest')}</h3>
      <label className="flex flex-col gap-1 text-[12px] text-secondary">
        {t('Name')}
        <Input
          value={name}
          maxLength={GUEST_NAME_MAX}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass} h-9`}
        />
        <span className="text-tertiary">
          {t('You choose this name. It does not prove who opens the link.')}
        </span>
      </label>
      <GuestRightsFields rights={rights} onChange={setRights} />
      <GuestLimitFields draft={draft} onChange={setDraft} />
      <div className="flex items-end justify-between gap-2">
        <label className="flex flex-col gap-1 text-[12px] text-secondary">
          {t('Valid for')}
          <AppSelect
            size="sm"
            ariaLabel={t('Valid for')}
            className="w-32"
            value={String(days)}
            options={durationOptions()}
            onValueChange={(value) => setDays(Number(value) as GuestDuration)}
          />
        </label>
        <Button type="submit" size="sm" disabled={!ready || invite.isPending}>
          {t('Invite')}
        </Button>
      </div>
    </form>
  )
}
