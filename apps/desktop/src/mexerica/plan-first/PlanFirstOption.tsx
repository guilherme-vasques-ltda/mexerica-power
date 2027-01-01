import { useEffect, useId } from 'react'

import { offersPlanFirst } from '../../../shared/mexerica/plan-first'
import { Checkbox } from '../../components/ui/checkbox'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { pickPlanFirst, usePlanFirstPicked } from './pick'
import { planRefusal } from './refusal'

/** Beside Send, for one request: the Agent shows its plan and changes nothing until it is approved. */
export function PlanFirstOption({
  provider,
  local,
  folder,
}: {
  provider: string | undefined
  local: boolean
  folder: string | null
}) {
  const picked = usePlanFirstPicked()
  const id = useId()
  const offered = offersPlanFirst(provider)
  const ready = offered && local && Boolean(folder)

  useEffect(() => {
    if (picked && !ready) pickPlanFirst(false)
  }, [picked, ready])
  if (!offered) return null

  const option = (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-secondary">
      <Checkbox
        id={id}
        checked={picked && ready}
        disabled={!ready}
        aria-describedby={ready ? undefined : `${id}why`}
        onCheckedChange={(checked) => {
          pickPlanFirst(checked)
        }}
      />
      <label htmlFor={id} className="whitespace-nowrap">
        {t('See the plan first')}
      </label>
      {!ready && (
        <span id={`${id}why`} className="sr-only">
          {planRefusal('no-project')}
        </span>
      )}
    </span>
  )

  return ready ? option : <Tooltip content={planRefusal('no-project')}>{option}</Tooltip>
}
