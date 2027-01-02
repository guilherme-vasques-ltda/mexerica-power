import { LINEAR_VERBS } from '../../../shared/mexerica/linear'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { linearVerbLabel } from './copy'

import type { LinearVerb } from '../../../shared/mexerica/linear'

/** What a Bot without its own row on an account receives: all four actions, or none. */
export function LinearNewBots({
  verbs,
  disabled,
  onChange,
}: {
  verbs: LinearVerb[]
  disabled: boolean
  onChange: (verbs: LinearVerb[]) => void
}) {
  const label = t('Let new Bots use this account')
  const on = verbs.length > 0
  const summary = verbs.map(linearVerbLabel).join(', ')

  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 space-y-0.5">
        <p className="text-[12.5px] text-main">{label}</p>
        <p className="text-[12px] text-tertiary">
          {on
            ? t('A Bot created later already starts with: {verbs}', { verbs: summary })
            : t('A Bot created later starts without access to this account.')}
        </p>
      </div>
      <Switch
        checked={on}
        disabled={disabled}
        label={label}
        onChange={(next) => onChange(next ? [...LINEAR_VERBS] : [])}
      />
    </div>
  )
}
