// MEP-997: a machine's limit for new sessions in its settings. The machine keeps it, so it
// changes only while the machine is online.
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  DEFAULT_MEMORY_LIMIT,
  LIMIT_CHOICES,
  parseMemoryLimit,
} from '../../../shared/mexerica/machine-memory'

import type { AgentDevice } from '../../api/device-types'
import type { MemoryLimit } from '../../../shared/mexerica/machine-memory'

const CARD = 'rounded-lg border border-line-control/70 bg-surface'

export function MemoryLimitCard({ device, teamId }: { device: AgentDevice; teamId: string }) {
  const [value, setValue] = useState<MemoryLimit>(
    parseMemoryLimit(device.memoryLimit) ?? DEFAULT_MEMORY_LIMIT,
  )
  const [saving, setSaving] = useState(false)
  const online = Boolean(device.online)

  if (!device.memoryLimitAdjustable) return null
  const title = t('Hold new sessions when memory is high')

  async function change(next: MemoryLimit) {
    setSaving(true)
    try {
      setValue(await window.api.mexericaSetMemoryLimit(device.deviceId, teamId, next))
    } catch (error) {
      toast.apiError(t('Could not change the memory limit'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`${CARD} space-y-3 px-4 py-3.5`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] text-main">{title}</div>
          <p className="mt-0.5 text-[12px] text-tertiary">
            {t(
              'Above this share of memory, no new chat, task, Bot or subagent starts on this machine, so it does not freeze. What is already running goes on.',
            )}
          </p>
        </div>
        <Switch
          checked={value.enabled}
          disabled={!online || saving}
          label={title}
          onChange={(enabled) => void change({ ...value, enabled })}
        />
      </div>
      {value.enabled && (
        <div className="flex items-center justify-between gap-4 border-t border-line-control/50 pt-3">
          <div className="text-[12px] text-main">{t('Memory limit')}</div>
          <AppSelect
            size="sm"
            ariaLabel={t('Memory limit')}
            disabled={!online || saving}
            value={String(value.percent)}
            onValueChange={(next) => void change({ ...value, percent: Number(next) })}
            options={LIMIT_CHOICES.map((percent) => ({
              value: String(percent),
              label: `${String(percent)}%`,
            }))}
          />
        </div>
      )}
      {!online && (
        <p className="text-[12px] text-tertiary">
          {t('This computer is offline. It shows the last setting it reported.')}
        </p>
      )}
    </div>
  )
}
