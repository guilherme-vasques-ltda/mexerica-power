import { useState } from 'react'

import { choiceValue } from '../../../../shared/mexerica/team-default-model'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { effortLabel, modelChoiceLabel } from '../../../lib/configLabels'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { shownEngineName } from '../../engine/builtInName'
import { useMexericaAiModels } from '../../connect-ai/mexerica-ai-offer'

import { engineLabel, modelLabel, RECOMMENDED_MODEL } from './director-labels'
import { directorEfforts, directorModelState, offeredChoices } from './director-model-options'
import { DIRECTOR_EFFORTS } from './director-types'
import { DirectorPicker } from './DirectorPicker'

import type { DirectorEngine, DirectorModel, PersonalModels } from './director-types'
import type { ModelOption } from './DirectorPicker'

const NO_PICK = {}
const ignore = () => {}

function key(model: DirectorModel) {
  if (model.engine === 'berga') return undefined
  if (model.engine === 'mexerica-engine' && model.runtimeId && model.model)
    return choiceValue({ runtimeId: model.runtimeId, model: model.model })

  return JSON.stringify([model.engine, model.model])
}

// Older catalogs put the computer name after " in ". Labels only affect presentation.
function personalLabel(label: string, agent?: string, computer?: string) {
  const at = label.lastIndexOf(' in ')
  const name = shownEngineName(agent ?? (at > 0 ? label.slice(0, at) : label))
  const device = computer ?? (at > 0 ? label.slice(at + 4) : undefined)
  const [prefix] = name.split(' - ')
  const provider = prefix && providerMarkFor(prefix) ? prefix : name
  const account = provider === name ? undefined : name.slice(provider.length + 3)

  return { provider, detail: [account, device].filter(Boolean).join(' · ') }
}

/** Save a complete pair, keeping a model on the exact connection that offered it. */
export function DirectorModelPicker({
  teamId,
  model,
  disabled,
  personalModels,
  simple = false,
  adding = false,
  exclude = [],
  onChange,
}: {
  teamId: string
  model: DirectorModel
  disabled: boolean
  personalModels?: PersonalModels[]
  simple?: boolean
  adding?: boolean
  exclude?: DirectorModel[]
  onChange: (model: DirectorModel) => void
}) {
  const [preview, setPreview] = useState<string>()
  const runtimes = useRuntimeInstancesQuery(teamId).data ?? []
  const offered = useMexericaAiModels().data ?? []
  const claude = runtimes.find(
    (item) => item.provider === 'claude-code' && item.status === 'active',
  )
  const runtimeId = preview === engineLabel('claude-code') ? claude?.id : undefined
  const live = useRuntimeModelConfig(teamId, runtimeId, NO_PICK, ignore)
  const choices: (ModelOption & { model: DirectorModel })[] = []
  const taken = new Set(exclude.map(key))
  const add = (provider: string, name: string, target: DirectorModel, detail?: string) => {
    const value = key(target)

    if (value && !taken.has(value))
      choices.push({
        provider,
        value,
        name,
        detail,
        model: target,
        recommended: name === RECOMMENDED_MODEL,
      })
  }

  const names = new Map<string, number>()

  for (const { runtimeId: id, label, models } of personalModels ?? []) {
    const local = runtimes.find((instance) => instance.id === id)?.local
    const { provider, detail } = personalLabel(label, local?.agentLabel, local?.deviceLabel)
    const n = (names.get(label) ?? 0) + 1

    names.set(label, n)
    const source = n > 1 ? [detail, n].filter(Boolean).join(' · ') : detail

    for (const name of models)
      add(
        provider,
        modelLabel(name),
        { engine: 'mexerica-engine', runtimeId: id, model: name },
        source,
      )
  }

  const engines = new Set<DirectorEngine>()

  if (offered.length) engines.add('mexerica-ai')
  if (claude) engines.add('claude-code')
  if (model.engine !== 'berga' && model.engine !== 'mexerica-engine') engines.add(model.engine)
  for (const engine of engines) {
    const provider = engineLabel(engine)
    const saved = model.engine === engine ? model : undefined
    const target = saved?.effort ? { engine, effort: saved.effort } : { engine }
    const rows =
      engine === 'mexerica-ai'
        ? offeredChoices(offered)
        : engine === 'claude-code'
          ? (live.data?.options.find((option) => option.kind === 'model')?.options ?? [])
          : []
    const state = directorModelState(rows, saved ?? {})

    add(provider, t('Default'), target)
    for (const item of state.options.find((option) => option.kind === 'model')?.options ?? [])
      if (item.value) add(provider, modelChoiceLabel(item), { ...target, model: item.value })
  }

  const effort = !simple && model.engine !== 'berga' && model.engine !== 'mexerica-engine'

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <DirectorPicker
        label={adding ? t('Add a backup') : simple ? t('Main model') : t('Model')}
        adding={adding}
        hideReset={taken.has(undefined)}
        value={key(model)}
        options={choices}
        reset={personalModels ? t('System default') : engineLabel('berga')}
        disabled={disabled}
        compact={!simple}
        onBrowse={setPreview}
        notice={
          runtimeId && (live.loading || live.error) ? (
            <div role="status" className="px-3 py-1 text-xs text-secondary">
              {live.error ? (
                <>
                  {live.error}
                  <Button size="xs" variant="ghost" onClick={live.refresh}>
                    {t('Retry')}
                  </Button>
                </>
              ) : (
                t('Loading…')
              )}
            </div>
          ) : null
        }
        onChange={(value) => {
          if (!value) return onChange({ engine: 'berga' })
          const selected = choices.find((item) => item.value === value)

          if (selected) onChange(selected.model)
        }}
      />
      {simple && !choices.length && model.engine === 'berga' && (
        <p className="text-xs leading-4 text-secondary">
          {t('Connect or enable a runtime in Settings → Computers.')}
        </p>
      )}
      {effort && (
        <AppSelect
          size="sm"
          ariaLabel={t('Effort')}
          value={model.effort ?? 'medium'}
          disabled={disabled}
          options={directorEfforts().map((level) => ({
            value: level.value,
            label: effortLabel(level),
          }))}
          onValueChange={(next) => {
            const level = DIRECTOR_EFFORTS.find((entry) => entry === next)

            if (level) onChange({ ...model, effort: level })
          }}
        />
      )}
    </div>
  )
}
