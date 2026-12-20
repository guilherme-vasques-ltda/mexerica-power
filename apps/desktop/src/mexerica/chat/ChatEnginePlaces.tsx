// Where another engine would run the chat: a detail under its models, already set to the nearest
// computer that can take it. Opening it lists the others; picking one only changes the detail.
import clsx from 'clsx'
import { Check, ChevronDown, Cloud, Monitor } from 'lucide-react'
import { useState } from 'react'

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
  placeId,
  onPlace,
}: {
  engine: ChatEngineChoice
  placeId: string | undefined
  onPlace: (runtimeId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const chosen = engine.places.find((place) => place.instance.id === placeId)
  const choosable = engine.places.length > 1

  return (
    <div className="shrink-0 border-t border-line-control/60 p-1">
      <button
        type="button"
        aria-expanded={choosable ? open : undefined}
        disabled={!choosable}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-state-hover focus-visible:bg-state-selected disabled:hover:bg-transparent"
      >
        <span className="shrink-0 text-secondary">{t('Where it runs')}</span>
        <span className="min-w-0 flex-1 truncate text-right text-tertiary">
          {chosen?.label}
          {chosen?.detail && ` · ${chosen.detail}`}
        </span>
        {choosable && (
          <ChevronDown
            aria-hidden
            className={clsx('size-3.5 shrink-0 text-tertiary', open && 'rotate-180')}
          />
        )}
      </button>
      {open && (
        <ul
          aria-label={t('Where {name} runs', { name: engine.label })}
          onKeyDown={moveFocus}
          className="flex max-h-32 flex-col gap-0.5 overflow-y-auto scrollbar-thin"
        >
          {engine.places.map((place) => {
            const Icon = place.instance.local ? Monitor : Cloud
            const note = place.blocked ?? (place.otherMachine ? t('Another computer') : null)
            const picked = place.instance.id === placeId

            return (
              <li key={place.instance.id}>
                <button
                  type="button"
                  disabled={place.blocked !== null}
                  aria-current={picked ? 'true' : undefined}
                  onClick={() => {
                    onPlace(place.instance.id)
                    setOpen(false)
                  }}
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
                  {picked && <Check aria-hidden className="size-3.5 shrink-0" strokeWidth={2.4} />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
