// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { modelName } from '../../components/agent/panel/modelSelectorParts'
import { t } from '../../i18n'
import { useEngineOffer } from '../engine/useEngineOffer'

import { ModelRetirementNotice } from './ModelRetirementNotice'
import { modelRetirement, nextModel } from './retirement'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'

/**
 * The composer's notice for a model leaving the direct Anthropic API, and once it has left, why
 * sending waits: the draft stays, and stopping, editing or picking another model still work.
 */
export function useModelRetirementNotice(control: ModelControl | undefined) {
  const offer = useEngineOffer().data
  const [now, setNow] = useState(() => new Date().toISOString())
  const options = control?.data?.options
  const model = nextModel(options, control?.queued)
  const retirement = modelRetirement({ offer, runtimeId: control?.runtimeId, model, now })
  const changesAt = retirement && !retirement.retired ? retirement.at : undefined

  // The notice turns into the retired one at the cutoff, without waiting for another render.
  useEffect(() => {
    if (!changesAt) return
    const timer = setTimeout(
      () => setNow(new Date().toISOString()),
      Math.min(Math.max(Date.parse(changesAt) - Date.parse(now), 0), 2 ** 31 - 1),
    )

    return () => clearTimeout(timer)
  }, [changesAt, now])

  const option = options?.find((row) => row.kind === 'model')

  if (!control || !retirement || !model || !option) return { notice: null, reason: null }
  const name = modelName({ ...option, currentValue: model }) || model

  return {
    notice: (
      <ModelRetirementNotice
        model={name}
        retirement={retirement}
        onChoose={() => control.setOpen(true)}
      />
    ),
    reason: retirement.retired
      ? t('{model} was retired from the Anthropic API.', { model: name })
      : null,
  }
}
