// The middle column for an engine the chat does not run on: where that engine runs, to move the
// chat there. The move itself is the chat's own (the checks and the confirmation it already asks).
import clsx from 'clsx'
import { Check, Cloud, Monitor } from 'lucide-react'

import { t } from '../../i18n'

import type { ChatEngineChoice } from './chatEngines'
import type { KeyboardEvent } from 'react'

function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]

  if (step === undefined) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const at = rows.indexOf(document.activeElement as HTMLButtonElement)

  event.preventDefault()
  rows[(at + step + rows.length) % rows.length]?.focus()
}

export function ChatEnginePlaces({
  engine,
  disabled,
  onPick,
}: {
  engine: ChatEngineChoice
  /** A move is in flight, or the chat cannot move now. */
  disabled: boolean
  onPick: (runtimeId: string) => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center border-b border-line-control/60 px-3 text-[13px] font-medium text-main">
        <span className="truncate">{engine.label}</span>
      </div>
      <p className="shrink-0 px-3 pb-1 pt-2 text-xs text-secondary">
        {t('Switching the engine moves this chat to it. If anything changes, you confirm first.')}
      </p>
      <ul
        aria-label={t('Where {name} runs', { name: engine.label })}
        onKeyDown={moveFocus}
        className="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-1 scrollbar-thin"
      >
        {engine.places.map((place) => {
          const Icon = place.instance.local ? Monitor : Cloud
          const note = place.blocked ?? (place.otherMachine ? t('Another computer') : null)

          return (
            <li key={place.instance.id}>
              <button
                type="button"
                disabled={disabled || place.current || place.blocked !== null}
                aria-current={place.current ? 'true' : undefined}
                onClick={() => onPick(place.instance.id)}
                className={clsx(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-main outline-none transition-colors',
                  'hover:bg-state-hover focus-visible:bg-state-selected disabled:cursor-default',
                  place.blocked !== null && 'opacity-50',
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0 text-secondary" />
                <span className="min-w-0 flex-1 truncate">
                  {place.label}
                  {place.detail && <span className="text-secondary"> · {place.detail}</span>}
                </span>
                {note && <span className="shrink-0 text-xs text-tertiary">{note}</span>}
                {place.current && (
                  <Check aria-hidden className="size-3.5 shrink-0" strokeWidth={2.4} />
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
