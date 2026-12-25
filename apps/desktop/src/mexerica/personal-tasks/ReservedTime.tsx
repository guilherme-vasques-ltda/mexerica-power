import { CalendarClock, Pencil, X } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { formatEventTime } from '../../views/triggers/calendar/model'

import { DateInput, TimeInput } from './DateField'
import { blockEnd, DURATIONS, durationText, firstTime, localTime, openBlocks } from './reserved'

import type { Block, BlockCommand, Item } from './contract'
import type { Ref } from 'react'

const dayFormat = new Intl.DateTimeFormat(locale, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

type Draft = { block?: Block; date: string; time: string; minutes: number }

/**
 * The time a person set aside in the Agenda for one of their tasks: reserve, change or remove it.
 * It never touches the task's deadline, and no Bot starts from it.
 */
export function ReservedTime({
  task,
  blocks,
  zone,
  disabled,
  submit,
  actionRef,
}: {
  task: Item
  blocks: readonly Block[]
  zone: string
  disabled: boolean
  submit: (command: BlockCommand) => Promise<boolean>
  /** The button that reserves or saves, for the keyboard to land on. */
  actionRef?: Ref<HTMLButtonElement>
}) {
  const heading = useId()
  const [draft, setDraft] = useState<Draft>()
  const own = openBlocks(blocks, task.id)

  async function save({ block, date, time, minutes }: Draft) {
    if (!date || !time) return
    const at = { start: { date, time, zone }, minutes }
    const saved = await submit(
      block
        ? { kind: 'block.move', id: block.id, baseRev: block.rev, ...at }
        : { kind: 'block.create', id: crypto.randomUUID(), taskId: task.id, ...at },
    )

    if (saved) setDraft(undefined)
  }

  return (
    <section
      aria-labelledby={heading}
      className="mt-3 space-y-2 border-t border-line-control pt-3 text-[13px]"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement)
          event.preventDefault()
      }}
    >
      <h3 id={heading} className="flex items-center gap-1.5 font-medium text-primary">
        <CalendarClock aria-hidden className="size-3.5 text-secondary" />
        {t('Reserved time')}
      </h3>
      {own.length > 0 && (
        <ul className="space-y-0.5">
          {own.map((block) => {
            const start = new Date(block.instant)

            return (
              <li key={block.id} className="flex min-w-0 items-center gap-1 text-primary">
                <span className="min-w-0 flex-1 tabular-nums">
                  {dayFormat.format(start)} · {formatEventTime(start)}–
                  {formatEventTime(blockEnd(block))}
                </span>
                <IconButton
                  type="button"
                  size="sm"
                  label={t('Change reserved time')}
                  disabled={disabled}
                  icon={<Pencil aria-hidden />}
                  onClick={() =>
                    setDraft({
                      block,
                      ...localTime(start),
                      minutes: block.minutes,
                    })
                  }
                />
                <IconButton
                  type="button"
                  size="sm"
                  label={t('Remove reserved time')}
                  disabled={disabled}
                  icon={<X aria-hidden />}
                  onClick={() => {
                    void submit({ kind: 'block.delete', id: block.id, baseRev: block.rev })
                    if (draft?.block?.id === block.id) setDraft(undefined)
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}
      {draft ? (
        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-2">
            <DateInput
              formField
              label={t('Date')}
              value={draft.date}
              disabled={disabled}
              change={(date) => setDraft({ ...draft, date })}
            />
            <TimeInput
              formField
              label={t('Start time')}
              value={draft.time}
              disabled={disabled}
              change={(time) => setDraft({ ...draft, time })}
            />
            <AppSelect
              ariaLabel={t('Duration')}
              value={String(draft.minutes)}
              disabled={disabled}
              options={[...new Set([...DURATIONS, draft.minutes])]
                .sort((a, b) => a - b)
                .map((minutes) => ({ value: String(minutes), label: durationText(minutes) }))}
              onValueChange={(minutes) => setDraft({ ...draft, minutes: Number(minutes) })}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              ref={actionRef}
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled || !draft.date || !draft.time}
              onClick={() => void save(draft)}
            >
              {draft.block ? t('Save changes') : t('Reserve time')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(undefined)}>
              {t('Cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          ref={actionRef}
          type="button"
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() => setDraft({ ...firstTime(task, new Date()), minutes: 60 })}
        >
          {t('Reserve time')}
        </Button>
      )}
      <p className="text-xs text-secondary">
        {t('It shows in the calendar. No Bot starts working because of it.')}
      </p>
    </section>
  )
}
