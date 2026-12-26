// The picker's last column: the model's effort levels by name, the running one checked and the
// model's own default marked.
import clsx from 'clsx'
import { Check } from 'lucide-react'

import { t } from '../../i18n'

import { effortRows } from './effortRows'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { KeyboardEvent } from 'react'

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
  const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: forward, ArrowLeft: -forward }[event.key]

  if (step === undefined) return
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
  const at = radios.indexOf(document.activeElement as HTMLButtonElement)

  event.preventDefault()
  radios[(at + step + radios.length) % radios.length]?.focus()
}

export function ChatEffortColumn({
  effort,
  modelName,
  disabled,
  onSelect,
}: {
  effort?: SessionConfigOption
  modelName?: string
  disabled: boolean
  onSelect: (configId: string, value: string) => void
}) {
  const rows = effortRows(effort)

  return (
    <div className="flex shrink-0 flex-col @[540px]/picker:w-44">
      <div className="flex h-7 @[540px]/picker:h-10 shrink-0 items-center gap-2 px-3 text-xs">
        <span className="text-secondary">{t('Effort')}</span>
        {modelName && (
          <span title={modelName} className="min-w-0 flex-1 truncate text-end text-tertiary">
            {modelName}
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-2 text-xs text-tertiary">{t('This model has no effort levels.')}</p>
      ) : (
        <div
          role="radiogroup"
          aria-label={t('Effort')}
          onKeyDown={moveFocus}
          className="flex flex-col @max-[540px]/picker:flex-row gap-0.5 overflow-auto p-1 scrollbar-thin"
        >
          {rows.map((row) => (
            <button
              key={row.value}
              type="button"
              role="radio"
              aria-checked={row.current}
              tabIndex={
                row.current || (!rows.some((item) => item.current) && row === rows[0]) ? 0 : -1
              }
              disabled={disabled}
              onClick={() => effort && !row.current && onSelect(effort.id, row.value)}
              className={clsx(
                'flex min-h-7 shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] text-main outline-none transition-colors',
                'aria-checked:bg-state-selected hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus disabled:opacity-50',
              )}
            >
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              {row.isDefault && (
                <span className="shrink-0 text-xs text-tertiary">{t('Default')}</span>
              )}
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                {row.current && <Check aria-hidden className="size-3.5" strokeWidth={2.4} />}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
