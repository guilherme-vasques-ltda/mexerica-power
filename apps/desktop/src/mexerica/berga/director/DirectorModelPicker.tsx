import { useState } from 'react'

import { ModelSelector } from '../../../components/agent/panel/ModelSelector'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'
import { AGENT_PROVIDERS } from '../../../types/runtime'
import { useMexericaAiModels } from '../../connect-ai/mexerica-ai-offer'

import { engineLabel } from './director-labels'
import { directorModelState, EFFORT_ID, MODEL_ID, offeredChoices } from './director-model-options'
import { DIRECTOR_EFFORTS, DIRECTOR_ENGINES } from './director-types'

import type { ModelControl } from '../../../components/agent/panel/ModelSelector'
import type { AgentProvider } from '../../../types/runtime'
import type { DirectorEngine, DirectorModel } from './director-types'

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

/** One Director model: the engine, then its model and level in the chat's picker. */
export function DirectorModelPicker({
  teamId,
  model,
  disabled,
  simple = false,
  onChange,
}: {
  teamId: string
  model: DirectorModel
  simple?: boolean
  disabled: boolean
  onChange: (model: DirectorModel) => void
}) {
  const runtimes = useRuntimeInstancesQuery(teamId).data ?? []
  const offered = useMexericaAiModels().data ?? []
  const engines = DIRECTOR_ENGINES.filter(
    (engine) =>
      engine === model.engine ||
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

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <AppSelect
        size="sm"
        ariaLabel={t('Engine')}
        value={model.engine}
        disabled={disabled}
        options={(['berga', ...engines] as const).map((engine) => ({
          value: engine,
          label: engineLabel(engine),
        }))}
        onValueChange={(value) => {
          const engine = DIRECTOR_ENGINES.find((entry) => entry === value)

          onChange(engine ? { engine: engine satisfies DirectorEngine } : { engine: 'berga' })
        }}
      />
      {model.engine !== 'berga' && (
        <EngineModel
          {...{ teamId, runtimeId, offered, disabled, simple, onChange }}
          model={model}
        />
      )}
    </div>
  )
}
