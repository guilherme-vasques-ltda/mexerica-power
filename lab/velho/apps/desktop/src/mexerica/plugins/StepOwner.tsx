// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { providerNames } from './model'

import type { Destination } from './contract'

/** Who receives a draft step; without an authorized receiver it says so beside the field. */
export function StepOwner({
  id,
  index,
  value,
  eligible,
  missing,
  busy,
  onChange,
}: {
  id: string
  index: number
  value: string
  eligible: Destination[]
  missing: boolean
  busy: boolean
  onChange: (value: string) => void
}) {
  return (
    <div
      role="group"
      aria-labelledby={`${id}-step`}
      aria-describedby={missing ? `${id}-owner-help` : undefined}
      className="flex min-w-0 flex-col items-end gap-1"
    >
      <AppSelect
        id={`${id}-owner`}
        ariaLabel={t('Responsible for step {number}', { number: index + 1 })}
        value={value}
        disabled={busy}
        placeholder={t('Choose a responsible service')}
        className="min-w-0 max-w-full"
        size="sm"
        onValueChange={onChange}
        options={[
          { value: 'local', label: `Mexerica · ${t('Local')}` },
          ...eligible.map((item) => ({
            value: item.id,
            label: `${providerNames[item.target.provider]} · ${item.name}`,
          })),
        ]}
      />
      {missing && (
        <p id={`${id}-owner-help`} className="text-sm text-error">
          {t('Choose who will receive this task')}
        </p>
      )}
    </div>
  )
}
