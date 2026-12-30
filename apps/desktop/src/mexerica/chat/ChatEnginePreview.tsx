// Another engine's models and effort, read from the computer it runs on before the chat moves.
// Applying the selection moves the chat there, with the effort picked here going along.
import { useEffect, useState } from 'react'

import { modelHint, splitProvider } from '../../components/agent/panel/modelSelectorParts'
import { useRuntimeModelConfig } from '../../components/agent/panel/useRuntimeModelConfig'
import { t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'

import { ApplyModel } from './ApplyModel'
import { ChatEffortColumn } from './ChatEffortColumn'
import { ChatEnginePlaces } from './ChatEnginePlaces'
import { firstPlace } from './chatEngines'
import { ChatModelChoices } from './ChatModelChoices'
import { NO_MODELS } from './noModels'

import type { SessionConfigPick } from '../../api/session-config-types'
import type { ChatEngineChoice } from './chatEngines'
import type { RefObject } from 'react'

export function ChatEnginePreview({
  engine,
  teamId,
  disabled,
  searchRef,
  onMove,
  onEngine,
}: {
  engine: ChatEngineChoice
  teamId?: string
  /** A move is in flight, or the chat cannot move now. */
  disabled: boolean
  searchRef: RefObject<HTMLInputElement | null>
  /** Moves the chat to the runtime, then sets these on it. */
  onMove: (runtimeId: string, picks: SessionConfigPick) => void
  onEngine: (key: string) => void
}) {
  const [placeId, setPlaceId] = useState(() => firstPlace(engine))
  const [pick, setPick] = useState<SessionConfigPick>({})
  const live = useRuntimeModelConfig(teamId, placeId, pick, setPick)
  const { setOpen } = live
  const model = live.data?.options.find((option) => option.kind === 'model')
  const effort = live.data?.options.find((option) => option.kind === 'effort')
  const picked = model?.options.find((choice) => choice.value === model.currentValue)
  const level = effort?.options.find((choice) => choice.value === pick.effort)
  const note = live.loading
    ? t('Getting model settings…')
    : (live.error ??
      modelHint(live.data?.status, Boolean(model), false, Boolean(effort), live.data?.reason))

  // Read as an open menu would: a computer still listing its models is asked again until it does.
  useEffect(() => {
    setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per place, not per render
  }, [placeId])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col @[540px]/picker:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ChatModelChoices
            model={model ?? NO_MODELS}
            blocked={disabled || !placeId}
            onSelect={(value) => setPick({ ...pick, model: value })}
            runtimeId={placeId}
            provider={engine.provider}
            teamId={teamId}
            searchRef={searchRef}
            modelEngine={{ key: engine.key, label: engine.label }}
            onEngine={onEngine}
          />
          {note && (
            <p role="status" className="shrink-0 px-3 pb-1 text-xs text-tertiary">
              {note}
            </p>
          )}
          <p className="shrink-0 px-3 pb-1 text-xs text-tertiary">
            {t(
              'Switching the engine moves this chat to it. If anything changes, you confirm first.',
            )}
          </p>
          <ChatEnginePlaces
            engine={engine}
            placeId={placeId}
            onPlace={(id) => {
              setPick({})
              setPlaceId(id)
            }}
          />
        </div>
        <ChatEffortColumn
          effort={effort}
          modelName={picked ? splitProvider(modelChoiceLabel(picked))[1] : undefined}
          disabled={disabled || live.saving}
          onSelect={(configId, value) => setPick({ ...pick, [configId]: value })}
        />
      </div>
      <ApplyModel
        model={picked}
        effort={level}
        disabled={
          disabled ||
          !placeId ||
          live.saving ||
          !picked ||
          Boolean(live.error) ||
          live.data?.status === 'offline' ||
          Boolean(pick.effort && !level) ||
          Boolean(pick.model && pick.model !== picked.value)
        }
        onApply={() => {
          if (placeId && picked)
            onMove(placeId, {
              model: picked.value,
              ...(level ? { effort: level.value } : {}),
            })
        }}
      />
    </div>
  )
}
