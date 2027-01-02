// The composer picker's columns (MEP-1111): engines, the chosen engine's models, and the model's
// effort. Another engine's models are read before the chat moves; Apply moves it.
import { useState } from 'react'

import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { modelChoiceLabel } from '../../lib/configLabels'
import { openAddRuntime, openAgentSetup } from '../../views/onboarding/setup/agentSetupStore'
import { hasComputer } from '../computer/here'
import { useCardNames } from '../connect-ai/useCardNames'
import { modelOff } from '../engine/modelOff'

import { ApplyModel } from './ApplyModel'
import { ChatEffortColumn } from './ChatEffortColumn'
import { ChatEnginePreview } from './ChatEnginePreview'
import { ChatEngineRail, FAVORITES_VIEW } from './ChatEngineRail'
import { chatEngines } from './chatEngines'
import { ChatModelChoices } from './ChatModelChoices'
import { holdEnginePick } from './pendingEnginePick'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ChatEngine } from './ChatEngineRow'
import type { ChatEngineChoice } from './chatEngines'
import type { ModelEngine } from './ChatModelChoices'
import type { RefObject } from 'react'

/** Engines, then the chosen engine's models, then the model's effort. */
export function ChatPickerColumns({
  engine,
  model,
  effort,
  blocked,
  onSelect,
  onSelectEffort,
  runtimeId,
  teamId,
  searchRef,
  close,
}: {
  engine: ChatEngine
  model: SessionConfigOption
  effort?: SessionConfigOption
  blocked: boolean
  onSelect: (value: string, nextEffort?: string) => void
  onSelectEffort: (configId: string, value: string) => void
  runtimeId?: string
  teamId?: string
  searchRef: RefObject<HTMLInputElement | null>
  close: () => void
}) {
  const { control } = engine
  const engines = chatEngines(control.options ?? [], control.value?.id, useCardNames())
  const current: ModelEngine = engines.find((choice) => choice.current) ?? {
    key: `provider:${control.value?.provider ?? ''}`,
    label: control.value?.label ?? '',
  }
  const [view, setView] = useState((modelOff(control) && engines[0]?.key) || current.key)
  const shown: ChatEngineChoice | undefined =
    view === current.key || view === FAVORITES_VIEW
      ? undefined
      : engines.find((choice) => choice.key === view)
  const team = control.teamId ?? teamId
  // A browser has no computer to sign an AI in on: it adds a computer instead.
  const onConnect = () => (hasComputer() || !team ? openAgentSetup(team) : openAddRuntime(team))
  const [draft, setDraft] = useState<{ model?: string; effort?: string }>({})
  const currentModel = model.options.find(
    (choice) => choice.value === (draft.model ?? model.currentValue),
  )
  const level = effort?.options.find((choice) => choice.value === draft.effort)
  const viewEngine = (key: string) => {
    setDraft({})
    setView(key)
  }

  return (
    <div className="flex min-h-96 @[540px]/picker:min-h-64 flex-1 flex-col @[540px]/picker:flex-row">
      <ChatEngineRail
        engines={engines}
        view={shown ? shown.key : view === FAVORITES_VIEW ? FAVORITES_VIEW : current.key}
        onView={viewEngine}
        onConnect={() => {
          close()
          onConnect()
        }}
      />
      {shown ? (
        <ChatEnginePreview
          key={shown.key}
          engine={shown}
          teamId={control.teamId ?? teamId}
          disabled={Boolean(control.selectDisabled) || !control.onSelect}
          searchRef={searchRef}
          onEngine={viewEngine}
          onMove={(id, picks) => {
            holdEnginePick(control.sessionId, id, picks)
            close()
            void control.onSelect?.(id)
          }}
        />
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col @[540px]/picker:flex-row">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatModelChoices
                {...{ blocked, runtimeId, teamId, searchRef }}
                provider={control.value?.provider}
                model={draft.model ? { ...model, currentValue: draft.model } : model}
                onSelect={(value) => setDraft({ ...draft, model: value })}
                modelEngine={current}
                favoritesOnly={view === FAVORITES_VIEW}
                onEngine={viewEngine}
              />
            </div>
            <ChatEffortColumn
              effort={effort && level ? { ...effort, currentValue: level.value } : effort}
              modelName={
                currentModel ? splitProvider(modelChoiceLabel(currentModel))[1] : undefined
              }
              disabled={blocked}
              onSelect={(_, value) => setDraft({ ...draft, effort: value })}
            />
          </div>
          <ApplyModel
            model={currentModel}
            effort={level}
            disabled={blocked || (!level && !(draft.model && currentModel))}
            onApply={() => {
              // The model shown may only be the engine's default, so picking it keeps it.
              if (draft.model && currentModel) onSelect(currentModel.value, level?.value)
              else if (effort && level) {
                onSelectEffort(effort.id, level.value)
                close()
              }
            }}
          />
        </div>
      )}
    </div>
  )
}
