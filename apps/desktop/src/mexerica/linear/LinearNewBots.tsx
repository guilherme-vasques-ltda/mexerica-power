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
  const label = t('New Bots can already use')
  const summary = verbs.map(linearVerbLabel).join(', ')

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0 space-y-0.5">
        <p className="text-[12.5px] text-main">{label}</p>
        {summary && <p className="text-[12px] text-tertiary">{summary}</p>}
      </div>
      <Switch
        checked={verbs.length > 0}
        disabled={disabled}
        label={label}
        onChange={(on) => onChange(on ? [...LINEAR_VERBS] : [])}
      />
    </div>
  )
}
