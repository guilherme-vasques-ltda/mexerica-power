import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { remoteEngine } from './vps'

import type { RuntimeInstance } from '../../types/runtime'

function choice(row: RuntimeInstance) {
  const engine = row.local?.engine

  return JSON.stringify([row.id, engine?.kind, engine?.model, engine?.box])
}

/** The selection lasts for this form only. A changed or removed profile needs another choice. */
export function useBotVps(
  rows: RuntimeInstance[],
  current: RuntimeInstance | null,
  disabled: boolean,
) {
  const [picked, select] = useState('')
  const profiles = rows.filter(remoteEngine)
  const selected = profiles.find((row) => choice(row) === picked)
  const missing = Boolean(picked && !selected)
  const label = t('Engine for this bot')

  return {
    selected,
    missing,
    picker: (profiles.length > 0 || missing) && (
      <div className="space-y-1 text-[13px] text-secondary">
        <div>{label}</div>
        <AppSelect
          size="sm"
          ariaLabel={label}
          value={picked}
          disabled={disabled}
          onValueChange={select}
          placeholder={t('Engine unavailable')}
          options={[
            { value: '', label: current?.label ?? t('Connect your AI') },
            ...profiles.map((row) => ({
              value: choice(row),
              label: `${row.label} · ${row.local?.engine?.model}`,
            })),
          ]}
        />
      </div>
    ),
  }
}
