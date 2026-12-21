// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the picker's effort column adds its lines */
import clsx from 'clsx'
import { Cpu, Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { effortLabel } from '../../../lib/configLabels'
import { effortStops } from '../../../lib/effortStops'
import { ChatModelPicker } from '../../../mexerica/chat/ChatModelPicker'
import { chatSpeedMode } from '../../../mexerica/chat/chatSpeedMode'
import { ModelPickerChip } from '../../../mexerica/chat/ModelPickerChip'
import { NO_MODELS } from '../../../mexerica/chat/noModels'
import { useApplyEnginePick } from '../../../mexerica/chat/pendingEnginePick'
import { useEffortStepShortcut } from '../../../mexerica/chat/useEffortStepShortcut'
import { Menu, MenuPanel } from '../../ui/menu'
import { SummaryMenuNote, SummaryMenuRow, SummaryRow } from '../summary/ChatSummaryRows'

import { ModelEffortPanel } from './ModelEffortPanel'
import { ModelMenuFooter } from './ModelFooter'
import { ModelMenu } from './ModelMenu'
import {
  composerOf,
  effortName,
  modelHint,
  modelName,
  ownsShortcut,
  unconfirmedModelName,
} from './modelSelectorParts'

import type { ChatEngine } from '../../../mexerica/chat/ChatEngineRow'
import type { AgentProvider } from '../../../types/runtime'
import type { useSessionConfig } from './useSessionConfig'

export type ModelControl = Pick<
  ReturnType<typeof useSessionConfig>,
  'data' | 'loading' | 'slow' | 'saving' | 'error' | 'writeError' | 'queued' | 'open' | 'select'
> & {
  setOpen: (open: boolean) => void
  refresh: () => void
  teamId?: string
  runtimeId?: string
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
  hero = false,
  disabledHint,
  asRow,
  inComposer,
  provider,
}: {
  control: ModelControl
  disabled: boolean
  /** Sized like the hero composer's other controls; compact otherwise. */
  hero?: boolean
  /** Why the picker is disabled, when it is not just waiting for the task. */
  disabledHint?: string
  /** A row of a details panel, opening the menu under it, instead of a composer chip. */
  asRow?: boolean
  inComposer?: boolean
  provider?: AgentProvider
}) {
  const { data, loading, slow, saving, error, writeError } = control
  // A refused change reports its own reason; a stalled connection keeps its note.
  const failure = writeError ?? error
  const chipRef = useRef<HTMLButtonElement>(null)
  const sliderRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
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
  const effortLevels = [
    ...new Set([level, ...effortStops(effort?.options ?? []).map((choice) => effortLabel(choice))]),
  ].filter(Boolean)
  const blocked =
    disabled || saving || (status !== 'ready' && status !== 'dormant' && status !== 'busy')
  const hint = modelHint(status, Boolean(model), busy, Boolean(effort || fast), data?.reason)

  const setOpen = control.setOpen
  const open = control.open

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.ctrlKey ||
        !event.shiftKey ||
        event.metaKey ||
        event.altKey ||
        event.code !== 'KeyM'
      )
        return
      const chip = chipRef.current

      // ⌃⇧M again closes it, wherever focus went inside the popover.
      if (open) {
        event.preventDefault()
        setOpen(false)

        return
      }
      if (!chip?.isConnected || !ownsShortcut(chip)) return
      event.preventDefault()
      setOpen(true)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])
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
  const pickModel = (value: string) => {
    if (!model) return
    select(model.id, value)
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
  // Closing returns to the message box, so typing carries on, unless the person
  // already moved on: the runtime list opened while this menu closed lost focus
  // to it and closed again (#3862).
  const finalFocus = () => {
    const focused = document.activeElement
    // The chip counts as the menu's own: pressing it to close still returns to typing.
    const movedOn =
      focused !== null &&
      focused !== document.body &&
      !menuRef.current?.contains(focused) &&
      !chipRef.current?.contains(focused)

    return movedOn
      ? false
      : (composerOf(chipRef.current)?.querySelector<HTMLElement>('[aria-label="Message"]') ?? true)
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
      {...{ chipRef, open, hero, saving, name, level, unavailable: status === 'offline' }}
      label={chipLabel([name, level].filter(Boolean).join(' '), fast?.currentValue)}
      provider={provider}
      runtimeId={control.runtimeId}
      hasModel={Boolean(model)}
      searchable={Boolean(searchable)}
      levels={effortLevels}
      fast={fast?.currentValue}
    />
  )
  const panelFooter = (
    <>
      {((effort && !effortColumn) || fast) && (
        <div className={clsx((model || effort) && 'border-t border-line-control/60')}>
          <ModelEffortPanel
            effort={effortColumn ? undefined : effort}
            fast={fast}
            blocked={blocked && !saving}
            saving={saving}
            sliderRef={sliderRef}
            onSelect={select}
          />
        </div>
      )}
      {footer.lines.length > 0 && (
        <div
          className={clsx(
            'px-1 pb-1',
            (model || effort || fast) && 'border-t border-line-control/60 pt-1',
          )}
        >
          <ModelMenuFooter {...footer} inPopover={Boolean(searchable)} />
        </div>
      )}
    </>
  )

  if (searchable) {
    return (
      <ChatModelPicker
        {...{ open, setOpen, blocked, chipRef, menuRef, finalFocus }}
        model={searchable}
        trigger={
          asRow ? (
            <span ref={chipRef} className="block">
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
        onSelect={pickModel}
        effort={effort}
        onSelectEffort={select}
        teamId={control.teamId}
        runtimeId={control.runtimeId}
        engine={control.engine}
      />
    )
  }

  // One menu: the models, with effort and fast pinned under them. A runtime
  // without effort opens straight on its models; one without a model list
  // (Grok Build) on its effort.
  return (
    <Menu
      open={control.open}
      onOpenChange={control.setOpen}
      // Start on the current model, scrolled into view and highlighted, so ↑/↓
      // move from where the user is. Base UI's Menu offers no way to set the
      // highlighted item and does not follow focus, but it highlights the item
      // the pointer moves over, so the checked row is given one such move.
      onOpenChangeComplete={(shown) => {
        if (!shown) return
        const checked = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')

        if (!checked) {
          if (!model) sliderRef.current?.focus()

          return
        }
        checked.focus()
        checked.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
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
        finalFocus={finalFocus}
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
