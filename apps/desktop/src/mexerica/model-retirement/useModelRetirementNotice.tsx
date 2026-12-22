// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { modelName } from '../../components/agent/panel/modelSelectorParts'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { useEngineOffer } from '../engine/useEngineOffer'
import { isKept, keepModel } from '../model-catalog/keptModels'
import { retiredModel } from '../model-catalog/match'
import { useModelCatalog } from '../model-catalog/useModelCatalog'

import { ModelRetirementNotice, RetiredModelNotice } from './ModelRetirementNotice'
import { modelRetirement, nextModel } from './retirement'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'

/**
 * The composer's notice for a model leaving the direct Anthropic API, and once it has left, why
 * sending waits: the draft stays, and stopping, editing or picking another model still work.
 * Otherwise, for a model that left the public lists: sending goes on, and only a click changes it.
 */
export function useModelRetirementNotice(
  control: ModelControl | undefined,
  /** The chat keeps the model it started with, so there is nothing to choose. */
  locked = false,
) {
  const offer = useEngineOffer().data
  const catalog = useModelCatalog(control?.teamId)
  const host = customProviderHost(useLocalRuntimeState(), control?.runtimeId)
  const [, setKept] = useState(0)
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

  if (!control || !model || !option) return { notice: null, reason: null }
  const nameOf = (value: string) => modelName({ ...option, currentValue: value }) || value

  if (!retirement) {
    const choice = option.options.find(({ value }) => value === model) ?? {
      value: model,
      name: model,
    }
    const retired = locked || host ? undefined : retiredModel(catalog, choice, option.options)

    if (!retired || isKept(retired.id)) return { notice: null, reason: null }
    const { id, successor } = retired

    return {
      notice: (
        <RetiredModelNotice
          model={nameOf(model)}
          detail={t('It may stop answering. Your choice stays until you change it.')}
          successor={successor && nameOf(successor.value)}
          disabled={control.saving || control.data?.status === 'offline'}
          onUse={() => successor && control.select({ configId: option.id, value: successor.value })}
          onChoose={() => control.setOpen(true)}
          onKeep={() => {
            keepModel(id)
            setKept((count) => count + 1)
          }}
        />
      ),
      reason: null,
    }
  }
  const name = nameOf(model)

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
