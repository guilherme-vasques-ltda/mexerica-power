// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { zonePlace } from './dotsState'
import { bridgeCall } from './useExternalBots'

import type { CheckInHours } from '../../../shared/mexerica/bot-bridge'

const hourLabel = (hour: number) =>
  new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(
    Date.UTC(2026, 0, 1, hour),
  )
const HOURS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: hourLabel(hour),
}))

/** When the Bot checks in: from, to and the time zone. Saving asks for the message again. */
export function CheckInHoursForm({
  teamId,
  id,
  hours,
  refresh,
  copy,
}: {
  teamId: string
  id: string
  hours: CheckInHours
  refresh: () => Promise<unknown>
  copy?: ReactNode
}) {
  const [draft, setDraft] = useState(hours)
  const [busy, setBusy] = useState(false)
  const changed =
    draft.from !== hours.from || draft.to !== hours.to || draft.timeZone !== hours.timeZone
  const zones = [
    ...new Set([
      hours.timeZone,
      'America/Sao_Paulo',
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ]),
  ]
  const save = async () => {
    setBusy(true)
    try {
      await bridgeCall(teamId, { kind: 'schedule', id, ...draft })
      await refresh()
      toast.success(t('Check-in times saved. Copy the message again and paste it for Dots.'))
    } catch (error) {
      toast.apiError(t('Could not save the check-in times'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-main">
        <span>{t('Every hour on the hour, from')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('First check-in')}
          value={String(draft.from)}
          options={HOURS}
          onValueChange={(value) => {
            const from = Number(value)

            setDraft({ ...draft, from, to: Math.max(from, draft.to) })
          }}
        />
        <span>{t('to')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('Last check-in')}
          value={String(draft.to)}
          options={HOURS.filter((hour) => Number(hour.value) >= draft.from)}
          onValueChange={(value) => setDraft({ ...draft, to: Number(value) })}
        />
        <AppSelect
          size="sm"
          ariaLabel={t('Time zone')}
          value={draft.timeZone}
          options={zones.map((zone) => ({ value: zone, label: zonePlace(zone) }))}
          onValueChange={(timeZone) => setDraft({ ...draft, timeZone })}
        />
        {changed && (
          <Button type="button" size="sm" disabled={busy} onClick={() => void save()}>
            {t('Save times')}
          </Button>
        )}
      </div>
      <p className="text-[12px] text-tertiary">
        {t('After changing the times, copy the message again and paste it in your chat with Dots.')}
      </p>
      {copy}
    </div>
  )
}
