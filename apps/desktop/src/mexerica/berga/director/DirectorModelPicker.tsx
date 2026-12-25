import { useState } from 'react'

import { choiceValue } from '../../../../shared/mexerica/team-default-model'
import { ModelSelector } from '../../../components/agent/panel/ModelSelector'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'
import { AGENT_PROVIDERS } from '../../../types/runtime'
import { useMexericaAiModels } from '../../connect-ai/mexerica-ai-offer'

import { engineLabel, modelLabel } from './director-labels'
import { directorModelState, EFFORT_ID, MODEL_ID, offeredChoices } from './director-model-options'
import { DIRECTOR_EFFORTS, DIRECTOR_ENGINES } from './director-types'

import type { ModelControl } from '../../../components/agent/panel/ModelSelector'
import type { AgentProvider } from '../../../types/runtime'
import type { DirectorModel, PersonalModels } from './director-types'

const NO_PICK = {}
const ignore = () => {}
const isProvider = (engine: string): engine is AgentProvider =>
  AGENT_PROVIDERS.some((provider) => provider === engine)

type Chosen = Exclude<DirectorModel, { engine: 'berga' }>

/** The chat's own model picker, fed with the models the chosen engine offers. */
function EngineModel({
  teamId,
  model,
  runtimeId,
  offered,
  disabled,
  simple,
  onChange,
}: {
  teamId: string
  model: Chosen
  runtimeId?: string
  offered: readonly string[]
  simple: boolean
  disabled: boolean
  onChange: (model: DirectorModel) => void
}) {
  const [open, setOpen] = useState(false)
  const live = useRuntimeModelConfig(teamId, runtimeId, NO_PICK, ignore)
  const models =
    model.engine === 'mexerica-ai'
      ? offeredChoices(offered)
      : (live.data?.options.find((option) => option.kind === 'model')?.options ?? [])
  const data = directorModelState(models, model)

  if (simple) data.options = data.options.filter((option) => option.kind === 'model')
  if (data.options.length === 0) return null
  const control: ModelControl = {
    data,
    loading: false,
    slow: false,
    saving: false,
    error: undefined,
    writeError: undefined,
    queued: undefined,
    open,
    setOpen: (next) => {
      setOpen(next)
      if (next) live.refresh()
    },
    refresh: live.refresh,
    teamId,
    runtimeId,
    select: ({ configId, value }) => {
      if (configId === MODEL_ID) onChange({ ...model, model: value || undefined })
      const effort = DIRECTOR_EFFORTS.find((level) => level === value)

      if (configId === EFFORT_ID && effort) onChange({ ...model, effort })
    },
  }

  return (
    <ModelSelector
      control={control}
      disabled={disabled}
      inComposer
      provider={isProvider(model.engine) ? model.engine : undefined}
    />
  )
}

/** Personal connections save the exact pair from the list, never a provider-wide default. */
export function DirectorModelPicker({
  teamId,
  model,
  disabled,
  personalModels,
  simple = false,
  onChange,
}: {
  teamId: string
  model: DirectorModel
  personalModels?: PersonalModels[]
  simple?: boolean
  disabled: boolean
  onChange: (model: DirectorModel) => void
}) {
  const runtimes = useRuntimeInstancesQuery(teamId).data ?? []
  const offered = useMexericaAiModels().data ?? []
  const engines = DIRECTOR_ENGINES.filter(
    (engine) =>
      (engine === model.engine && engine !== 'mexerica-engine') ||
      (engine === 'mexerica-ai'
        ? offered.length > 0
        : engine === 'claude-code' &&
          runtimes.some((runtime) => runtime.provider === engine && runtime.status === 'active')),
  )
  const runtimeId =
    model.engine === 'berga' || model.engine === 'mexerica-ai'
      ? undefined
      : runtimes.find((runtime) => runtime.provider === model.engine && runtime.status === 'active')
          ?.id

  const personal = model.engine === 'mexerica-engine'
  const selected =
    personal && model.runtimeId && model.model
      ? choiceValue({ runtimeId: model.runtimeId, model: model.model })
      : model.engine
  const options = [
    {
      value: 'berga',
      label: personalModels ? t('System default') : engineLabel('berga'),
      next: { engine: 'berga' as const },
    },
    ...(personalModels ?? []).flatMap(({ runtimeId: id, label, models }) =>
      models.map((name) => ({
        value: choiceValue({ runtimeId: id, model: name }),
        label: t('{connection} · {model}', { connection: label, model: modelLabel(name) }),
        next: { engine: 'mexerica-engine' as const, runtimeId: id, model: name },
      })),
    ),
    ...engines.map((engine) => ({ value: engine, label: engineLabel(engine), next: { engine } })),
  ]

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <AppSelect
        size="sm"
        className="min-w-0 max-w-full"
        triggerClassName="max-w-full"
        contentClassName="max-w-[calc(100vw-2rem)]"
        ariaLabel={t('Model')}
        placeholder={t('Unavailable connection')}
        value={selected}
        disabled={disabled}
        options={options}
        onValueChange={(value) => {
          const option = options.find((entry) => entry.value === value)

          if (option) onChange(option.next)
        }}
      />
      {!personal && model.engine !== 'berga' && (
        <EngineModel
          {...{ teamId, runtimeId, offered, disabled, simple, onChange }}
          model={model}
        />
      )}
    </div>
  )
}
