// The picker's first column: favorites, one mark per engine, and a way to connect another.
import clsx from 'clsx'
import { Plus, Star } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import type { ChatEngineChoice } from './chatEngines'
import type { KeyboardEvent, ReactNode } from 'react'

export const FAVORITES_VIEW = 'favorites'

/** ↑/↓ move between the rail's buttons, Home/End to its ends. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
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
    <Tooltip content={label} side="right">
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-current={current ? 'true' : undefined}
        data-current={current ? '' : undefined}
        onClick={onClick}
        className={clsx(
          'relative flex size-8 shrink-0 items-center justify-center rounded-md text-secondary outline-none transition-colors',
          'hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus',
          pressed && 'bg-state-selected text-main',
        )}
      >
        {children}
        {current && (
          <span
            aria-hidden
            className="absolute bottom-0.5 right-0.5 size-1.5 rounded-full bg-action-primary ring-2 ring-surface-raised"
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
  /** Opens the screen that connects another engine; absent, no "+". */
  onConnect?: () => void
}) {
  return (
    <div
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('Engines')}
      onKeyDown={moveFocus}
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line-control/60 py-2"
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
      <span aria-hidden className="my-0.5 h-px w-6 shrink-0 bg-line-control/60" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto scrollbar-none">
        {engines.map((engine) => (
          <RailButton
            key={engine.key}
            label={engine.current ? t('{name} (current)', { name: engine.label }) : engine.label}
            pressed={view === engine.key}
            current={engine.current}
            onClick={() => onView(engine.key)}
          >
            <AgentProviderIcon
              provider={engine.provider}
              runtimeId={engine.iconRuntimeId}
              className="size-4"
            />
          </RailButton>
        ))}
      </div>
      {onConnect && (
        <RailButton label={t('Connect another engine')} onClick={onConnect}>
          <Plus aria-hidden className="size-4" />
        </RailButton>
      )}
    </div>
  )
}
