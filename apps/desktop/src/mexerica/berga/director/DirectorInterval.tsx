import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import { Pencil } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { intervalLabel } from './director-labels'
import { DIRECTOR_INTERVALS, DIRECTOR_LIMITS } from './director-types'

const { min, max } = DIRECTOR_LIMITS.interval
const segment =
  'inline-flex min-h-8 flex-auto cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 ' +
  'text-[13px] font-medium tabular-nums text-secondary outline-none transition-colors duration-150 motion-reduce:transition-none ' +
  'hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus data-[disabled]:cursor-not-allowed ' +
  'data-[pressed]:bg-surface-sheet data-[pressed]:font-semibold data-[pressed]:text-link'

function editMinutes(input: HTMLInputElement | null) {
  input?.focus()
  input?.select()
}

export function DirectorInterval({
  value,
  busy,
  onSave,
}: {
  value: number
  busy: boolean
  onSave: (value: number) => void
}) {
  const label = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const editing = draft !== null
  const preset = DIRECTOR_INTERVALS.some((step) => step === value)
  const selected = editing || !preset ? 'custom' : String(value)
  const minutes = Number(draft)
  const valid = Number.isInteger(minutes) && minutes >= min && minutes <= max
  const cancel = () => {
    setDraft(null)
    trigger.current?.focus()
  }
  const save = () => {
    if (busy || !valid) return
    cancel()
    if (minutes !== value) onSave(minutes)
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 id={label} className="text-sm font-medium text-primary">
        {t('Check every|director')}
      </h3>
      <ToggleGroup
        aria-labelledby={label}
        className="flex flex-wrap gap-0.5 rounded-[10px] bg-surface-sunken p-1"
        value={[selected]}
        disabled={busy}
        onValueChange={([next = selected]) => {
          if (next === 'custom') {
            setDraft(editing ? null : String(value))

            return
          }
          setDraft(null)
          if (Number(next) !== value) onSave(Number(next))
        }}
      >
        {DIRECTOR_INTERVALS.map((step) => (
          <Toggle key={step} value={String(step)} className={segment}>
            {intervalLabel(step)}
          </Toggle>
        ))}
        <Toggle ref={trigger} value="custom" className={segment} aria-expanded={editing}>
          {preset ? t('Custom') : intervalLabel(value)}
          {!preset && <Pencil aria-hidden className="size-3.5" />}
        </Toggle>
      </ToggleGroup>
      {editing && (
        <div
          className="flex flex-wrap items-center gap-2"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              cancel()
            }
          }}
        >
          <label className="flex flex-wrap items-center gap-2 text-[12.5px] text-secondary">
            {t('Minutes (5 to 1440)')}
            <input
              ref={editMinutes}
              type="number"
              min={min}
              max={max}
              step={1}
              className={`${fieldClass} h-8 max-w-20 tabular-nums`}
              value={draft}
              disabled={busy}
              aria-invalid={!valid}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  save()
                }
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" disabled={busy || !valid} onClick={save}>
              {t('Save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t('Cancel')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
