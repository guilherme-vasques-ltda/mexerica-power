// The picker's first column: favorites, one mark per engine, and a way to connect another.
import clsx from 'clsx'
import { Plus, Star } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { ProviderMark } from '../connect-ai/logos/ProviderLogo'

import type { ChatEngineChoice } from './chatEngines'
import type { KeyboardEvent, ReactNode } from 'react'

export const FAVORITES_VIEW = 'favorites'

/** ↑/↓ move between the rail's buttons, Home/End to its ends. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
  const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: forward, ArrowLeft: -forward }[event.key]
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  let next: number | undefined

  if (step !== undefined) next = (at + step + buttons.length) % buttons.length
  if (event.key === 'Home') next = 0
  if (event.key === 'End') next = buttons.length - 1
  if (next === undefined) return
  event.preventDefault()
  buttons[next]?.focus()
}

function RailButton({
  label,
  pressed,
  current,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  current?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip content={label} side="inline-end" triggerClassName="shrink-0 @[660px]/picker:w-full">
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-current={current ? 'true' : undefined}
        data-current={current ? '' : undefined}
        onClick={onClick}
        className={clsx(
          'relative flex size-8 @[660px]/picker:w-full @[660px]/picker:justify-start @[660px]/picker:px-2 @[660px]/picker:gap-2 shrink-0 items-center justify-center rounded-md text-secondary outline-none transition-colors',
          'hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus',
          pressed && 'bg-state-selected text-main',
        )}
      >
        {children}
        <span className="hidden min-w-0 truncate text-xs @[660px]/picker:block">{label}</span>
        {current && (
          <span
            aria-hidden
            className="absolute bottom-0.5 end-0.5 size-1.5 rounded-full bg-action-primary ring-2 ring-surface-raised"
          />
        )}
      </button>
    </Tooltip>
  )
}

export function ChatEngineRail({
  engines,
  view,
  onView,
  onConnect,
}: {
  engines: readonly ChatEngineChoice[]
  /** What the middle column shows: favorites, or an engine by key. */
  view: string
  onView: (view: string) => void
  /** Opens the screen that connects another engine. */
  onConnect: () => void
}) {
  return (
    <div
      role="toolbar"

      aria-label={t('Engines')}
      onKeyDown={moveFocus}
      className="flex shrink-0 items-center gap-1 p-1 @[540px]/picker:w-12 @[540px]/picker:flex-col @[660px]/picker:w-40"
    >
      <RailButton
        label={t('Favorites')}
        pressed={view === FAVORITES_VIEW}
        onClick={() => onView(FAVORITES_VIEW)}
      >
        <Star
          aria-hidden
          className="size-4"
          fill={view === FAVORITES_VIEW ? 'currentColor' : 'none'}
        />
      </RailButton>
      <span
        aria-hidden
        className="hidden @[540px]/picker:block my-0.5 h-px w-6 shrink-0 bg-line-control/60"
      />
      <div className="flex min-h-0 min-w-0 flex-1 items-center gap-1 overflow-auto scrollbar-thin @[540px]/picker:w-full @[540px]/picker:flex-col">
        {engines.map((engine) => (
          <RailButton
            key={engine.key}
            label={engine.current ? t('{name} (current)', { name: engine.label }) : engine.label}
            pressed={view === engine.key}
            current={engine.current}
            onClick={() => onView(engine.key)}
          >
            {engine.provider === 'pi' ? (
              <ProviderMark id="other" className="size-4" />
            ) : (
              <AgentProviderIcon
                provider={engine.provider}
                runtimeId={engine.iconRuntimeId}
                className="size-4"
              />
            )}
          </RailButton>
        ))}
      </div>
      <RailButton label={t('Connect another engine')} onClick={onConnect}>
        <Plus aria-hidden className="size-4" />
      </RailButton>
    </div>
  )
}
