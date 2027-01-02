import { Input } from '@base-ui/react/input'

import { fieldClass } from '../../components/ui/input-group.tsx'
import { t } from '../../i18n/index.ts'

import { GUEST_LIMIT_MAX } from '../../../shared/mexerica/guest-folders.ts'

import type { LimitDraft } from './format.ts'

export function GuestLimitFields({
  draft,
  onChange,
}: {
  draft: LimitDraft
  onChange: (next: LimitDraft) => void
}) {
  const fields = [
    { key: 'daily', label: t('Messages per day') },
    { key: 'total', label: t('Messages in total') },
  ] as const

  return (
    <div className="flex gap-2">
      {fields.map(({ key, label }) => (
        <label key={key} className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] text-secondary">
          {label}
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={GUEST_LIMIT_MAX[key]}
            value={draft[key]}
            onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
            className={`${fieldClass} h-8`}
          />
        </label>
      ))}
    </div>
  )
}
