// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Cpu, Loader2 } from 'lucide-react'

import { t } from '../../../i18n'
import { useAiMenu } from '../../../mexerica/berga/screen/useAiMenu'
import { ChatModelPicker } from '../../../mexerica/chat/ChatModelPicker'
import { chatSpeedMode } from '../../../mexerica/chat/chatSpeedMode'
import { ModelPickerChip } from '../../../mexerica/chat/ModelPickerChip'
import { NO_MODELS } from '../../../mexerica/chat/noModels'
import { useApplyEnginePick } from '../../../mexerica/chat/pendingEnginePick'
import { QuickEffort } from '../../../mexerica/chat/QuickEffort'
import { useEffortStepShortcut } from '../../../mexerica/chat/useEffortStepShortcut'
import { useModelShortcut } from '../../../mexerica/chat/useModelShortcut'
import { Menu, MenuPanel } from '../../ui/menu'
import { SummaryMenuNote, SummaryMenuRow, SummaryRow } from '../summary/ChatSummaryRows'

import { ModelMenu } from './ModelMenu'
import { ModelPanelFooter } from './ModelPanelFooter'
import { effortName, modelHint, modelName, unconfirmedModelName } from './modelSelectorParts'

import type { ChatEngine } from '../../../mexerica/chat/ChatEngineRow'
import type { AgentProvider } from '../../../types/runtime'
import type { useSessionConfig } from './useSessionConfig'
import type { RefObject } from 'react'

export type ModelControl = Pick<
  ReturnType<typeof useSessionConfig>,
  'data' | 'loading' | 'slow' | 'saving' | 'error' | 'writeError' | 'queued' | 'open' | 'select'
> & {
  setOpen: (open: boolean) => void
  refresh: () => void
  teamId?: string
  runtimeId?: string
  streaming?: boolean
  selectPreset?: ReturnType<typeof useSessionConfig>['selectPreset']
  engine?: ChatEngine
}

function chipLabel(name: string, fast: string | undefined) {
  if (fast === 'on') return t('Model settings: {name}, fast mode on', { name })
  if (fast === 'ultrafast') return t('Model settings: {name}, Ultrafast mode on', { name })

  return t('Model settings: {name}', { name })
}

export function ModelSelector({
  control,
  disabled,
  disabledHint,
  asRow,
  inComposer,
  provider,
  chipAnchor,
}: {
  control: ModelControl
  disabled: boolean
  /** Why the picker is disabled, when it is not just waiting for the task. */
  disabledHint?: string
  /** A row of a details panel, opening the menu under it, instead of a composer chip. */
  asRow?: boolean
  inComposer?: boolean
  provider?: AgentProvider
  /** Given the chip's element, for what opens anchored to it. */
  chipAnchor?: RefObject<HTMLElement | null>
}) {
  const { data, loading, slow, saving, error, writeError } = control
  // A refused change reports its own reason; a stalled connection keeps its note.
  const failure = writeError ?? error
  const options = data?.options.map((option) => {
    const queued = control.queued?.find((selection) => selection.configId === option.id)

    return queued ? { ...option, currentValue: queued.value } : option
  })
  const model = options?.find((option) => option.kind === 'model')
  const effort = options?.find((option) => option.kind === 'effort')
  const offeredFast = options?.find((option) => option.kind === 'fast')
  const status = data?.status
  const fast = inComposer
    ? chatSpeedMode(
        offeredFast,
        model,
        control.queued,
        status,
        disabled || saving || Boolean(error),
      )
    : offeredFast
  const busy = status === 'busy'
  let name = slow ? t('Connecting…') : t('Model settings')

  if (error || status === 'offline') name = t('Model unavailable')
  if (model) name = unconfirmedModelName(provider, model) ?? (modelName(model) || name)
  const level = effortName(effort)
  const blocked =
    disabled || saving || (status !== 'ready' && status !== 'dormant' && status !== 'busy')
  const hint = modelHint(status, Boolean(model), busy, Boolean(effort || fast), data?.reason)

  const setOpen = control.setOpen
  const open = control.open

  const { chipRef, menuRef, sliderRef, finalFocus, onOpenChangeComplete } = useModelShortcut(
    open,
    setOpen,
    Boolean(model),
  )

  const ai = useAiMenu({ inComposer, setOpen, chipRef, chipAnchor, finalFocus })

  useApplyEnginePick(control)
  useEffortStepShortcut({
    enabled: Boolean(inComposer),
    chipRef,
    effort,
    blocked,
    select: (configId, value) => control.select({ configId, value }),
  })

  // A runtime that exposes no model controls gets no picker at all.
  if (status === 'unsupported') return null
  const select = (configId: string, value: string) => control.select({ configId, value })
  const pickModel = (value: string, nextEffort?: string) => {
    if (!model) return
    const selection = { configId: model.id, value }

    if (nextEffort && effort) control.select(selection, { configId: effort.id, value: nextEffort })
    else control.select(selection)
    control.setOpen(false)
  }
  const footer = {
    lines: [
      (loading || slow) &&
        !failure &&
        (slow
          ? t('The runtime is reconnecting. This may take a moment.')
          : t('Getting model settings…')),
      failure,
      failure && model && t('Showing last synced settings.'),
      control.queued ? t('Selected for the next reply.') : hint,
      disabled &&
        (disabledHint ??
          (!busy &&
            status === 'ready' &&
            t('Available when this task is ready for your next message.'))),
    ].filter((line): line is string => Boolean(line)),
    error: failure ?? undefined,
    onRetry: error || status === 'offline' ? control.refresh : undefined,
    retrying: loading || saving,
  }

  // Shown once the task's own settings are known, never a placeholder before them.
  if (loading && !slow && !error && !data) return null

  // Mexerica: with the engine offered, the same three columns open from the composer and from a
  // details row, even before the engine lists its models, so the other engines stay in reach.
  const searchable =
    (inComposer || (asRow && control.engine)) && (model ?? (control.engine && NO_MODELS))
  // Mexerica (MEP-1111): with the engine offered, effort is the picker's own column.
  const effortColumn = Boolean(searchable && control.engine)
  const chip = (
    <ModelPickerChip
      {...{
        chipRef,
        open,
        saving,
        name,
        level: inComposer && effort && model ? '' : level,
        unavailable: status === 'offline',
      }}
      label={chipLabel([name, level].filter(Boolean).join(' '), fast?.currentValue)}
      provider={provider}
      runtimeId={control.runtimeId}
      hasModel={Boolean(model)}
      searchable={Boolean(searchable)}
      levels={[]}
      fast={fast?.currentValue}
    />
  )
  const panelFooter = (
    <ModelPanelFooter
      effort={effortColumn ? undefined : effort}
      {...{ fast, saving, sliderRef, footer }}
      blocked={blocked && !saving}
      onSelect={select}
      listsAbove={Boolean(model || effort)}
      searchable={Boolean(searchable)}
      rows={ai.rows(Boolean(searchable))}
    />
  )

  const quick = inComposer && model && effort && (
    <QuickEffort effort={effort} disabled={blocked} onSelect={select} />
  )

  if (searchable) {
    return (
      <>
        <ChatModelPicker
          {...{ open, setOpen, blocked, chipRef, menuRef }}
          finalFocus={ai.finalFocus}
          onOpenChangeComplete={ai.onOpenChangeComplete}
          model={searchable}
          trigger={
            asRow ? (
              <span ref={chipRef} className="flex flex-col">
                <SummaryRow
                  icon={
                    saving ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Cpu className="size-3.5" strokeWidth={1.8} />
                    )
                  }
                  label={t('AI used')}
                  title={[name, level].filter(Boolean).join(' · ')}
                  note={
                    <SummaryMenuNote>{[name, level].filter(Boolean).join(' · ')}</SummaryMenuNote>
                  }
                  onClick={() => setOpen(!open)}
                />
              </span>
            ) : (
              chip
            )
          }
          side={asRow ? 'bottom' : 'top'}
          engineRow={!asRow}
          footer={panelFooter}
          presets={inComposer ? control : undefined}
          onSelect={pickModel}
          effort={effort}
          onSelectEffort={select}
          teamId={control.teamId}
          runtimeId={control.runtimeId}
          provider={provider}
          engine={control.engine}
        />
        {quick}
      </>
    )
  }

  // One menu: the models, with effort and fast pinned under them. A runtime
  // without effort opens straight on its models; one without a model list
  // (Grok Build) on its effort.
  return (
    <Menu
      open={control.open}
      onOpenChange={control.setOpen}
      onOpenChangeComplete={(shown) => {
        onOpenChangeComplete(shown)
        ai.onOpenChangeComplete(shown)
      }}
    >
      {asRow ? (
        <SummaryMenuRow
          aria-label={chipLabel([name, level].filter(Boolean).join(' '), fast?.currentValue)}
          icon={
            saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Cpu className="size-3.5" strokeWidth={1.8} />
            )
          }
          label={t('AI used')}
          note={<SummaryMenuNote>{[name, level].filter(Boolean).join(' · ')}</SummaryMenuNote>}
        />
      ) : (
        chip
      )}
      <MenuPanel
        ref={menuRef}
        side={asRow ? 'bottom' : undefined}
        align={asRow ? 'end' : undefined}
        finalFocus={ai.finalFocus}
        className="w-72"
        footer={panelFooter}
      >
        {model ? (
          <ModelMenu
            model={model}
            blocked={blocked}
            onSelect={pickModel}
            teamId={control.teamId}
            runtimeId={control.runtimeId}
          />
        ) : (
          effort && (
            <p className="px-3 py-2 text-[13px] text-secondary">
              {t('This runtime picks its model itself.')}
            </p>
          )
        )}
      </MenuPanel>
    </Menu>
  )
}
