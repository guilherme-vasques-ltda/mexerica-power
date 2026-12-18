// The picker's last column: the model's effort levels by name, the running one checked and the
// model's own default marked.
import clsx from 'clsx'
import { Check } from 'lucide-react'

import { t } from '../../i18n'

import { effortRows } from './effortRows'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { KeyboardEvent } from 'react'

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]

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
    <div className="flex w-44 shrink-0 flex-col border-l border-line-control/60">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-control/60 px-3 text-xs">
        <span className="text-secondary">{t('Effort')}</span>
        {modelName && (
          <span title={modelName} className="min-w-0 flex-1 truncate text-right text-tertiary">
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
          className="flex flex-col gap-0.5 overflow-y-auto p-1 scrollbar-thin"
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
                'flex min-h-7 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-main outline-none transition-colors',
                'hover:bg-state-hover focus-visible:bg-state-selected disabled:opacity-50',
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
