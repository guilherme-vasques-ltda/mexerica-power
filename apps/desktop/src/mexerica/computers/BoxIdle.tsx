// A computer on the team's own account pauses when nobody uses it: how long that takes, and the
// notice before a computer from before this rule joins it.
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import type { AgentDevice } from '../../api/device-types'

const CHOICES = [5, 15, 30, 60]
const ALWAYS_ON = 0

export function BoxIdleCard({
  device,
  teamId,
  onChanged,
}: {
  device: AgentDevice
  teamId: string
  onChanged: () => void
}) {
  const idle = device.box?.idle
  const [minutes, setMinutes] = useState(idle?.minutes)
  const [saving, setSaving] = useState(false)

  if (!idle || minutes === undefined) return null
  const title = t('Pause when nobody uses it')
  const choices =
    CHOICES.includes(minutes) || minutes === ALWAYS_ON
      ? CHOICES
      : [...CHOICES, minutes].sort((a, b) => a - b)

  async function change(next: number) {
    setSaving(true)
    try {
      setMinutes((await window.api.mexericaSetBoxIdle(device.deviceId, teamId, next)).minutes)
      onChanged()
    } catch (error) {
      toast.apiError(t('Could not change when it pauses'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] text-main">{title}</div>
          <p className="mt-0.5 text-[12px] text-tertiary">
            {t(
              'Your computer account charges for every hour it stays on. A task, an open terminal or someone using a site on it keeps it on, and a message wakes it up.',
            )}
          </p>
        </div>
        <AppSelect
          size="sm"
          ariaLabel={title}
          disabled={saving}
          value={String(minutes)}
          onValueChange={(next) => void change(Number(next))}
          options={[
            ...choices.map((count) => ({
              value: String(count),
              label: t('{count} minutes', { count }),
            })),
            { value: String(ALWAYS_ON), label: t('Never, keep it on') },
          ]}
        />
      </div>
      {minutes === ALWAYS_ON && (
        <p role="status" className="text-[12px] text-warning">
          {t(
            'It stays on all month, about 730 hours, and your computer account charges for all of them.',
          )}
        </p>
      )}
    </div>
  )
}

/** On the computer's card until the rule starts for it. */
export function BoxIdleNotice({ device }: { device: AgentDevice }) {
  const idle = device.box?.idle

  if (!idle?.startsAt) return null
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(idle.startsAt),
  )

  return (
    <p role="status" className="mt-2 text-[11.5px] leading-4 text-tertiary">
      {t(
        'From {date}, this computer pauses after {count} minutes without use. You can change this in its settings.',
        { date, count: idle.minutes },
      )}
    </p>
  )
}
