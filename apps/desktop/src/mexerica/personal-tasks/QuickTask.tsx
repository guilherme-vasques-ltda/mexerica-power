import { CalendarDays, CornerDownLeft, Plus, X } from 'lucide-react'
import { useRef } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { INBOX } from './contract'
import type { List } from './contract'
import { readQuickDate } from './quickDate'

import type { QuickDate } from './quickDate'
import type { ItemCreate } from './useQuickTasks'

function dueLabel(due: QuickDate['due'], today: string) {
  const timed = 'time' in due
  const day: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: due.date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  }
  const at = new Date(`${due.date}T${timed ? due.time : '00:00'}:00Z`)

  return timed
    ? clockLabel(at, { ...day, hour: 'numeric', minute: '2-digit' })
    : new Intl.DateTimeFormat(locale, day).format(at)
}

/** The quick field: shows the date it read from the text before saving, and lets it go. */
export function QuickTask({
  listId,
  lists,
  chooseList,
  text,
  setText,
  refused,
  refuse,
  next,
  now,
  today,
  zone,
  blocked,
  submit,
}: {
  listId: string
  lists: List[]
  chooseList: (id: string) => void
  text: string
  setText: (text: string) => void
  /** The date the person took off this text. */
  refused?: string
  refuse: (match: string) => void
  /** Brings the next text given back to the empty field. */
  next: () => void
  now: Date
  today: string
  zone: string
  /** Nothing can be saved now: no connection, an old list or a change waiting for a retry. */
  blocked: boolean
  submit: (command: ItemCreate) => void
}) {
  const input = useRef<HTMLInputElement>(null)

  useClockPresentation()
  const read = readQuickDate(text, now, locale, zone)
  const date = read && read.match !== refused ? read : null

  return (
    <>
      <form
        className="personal-task-quick"
        onSubmit={(event) => {
          event.preventDefault()
          const title = date?.title ?? text.trim()

          if (blocked) return
          if (!title) {
            next()

            return
          }
          submit({
            kind: 'item.create',
            id: crypto.randomUUID(),
            fields: { title, listId, priority: 'none', due: date?.due ?? null },
          })
        }}
      >
        <Plus size={17} aria-hidden />
        <input
          ref={input}
          value={text}
          maxLength={300}
          disabled={blocked}
          aria-label={t('Add a task')}
          placeholder={t('Add a task')}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => {
            // Another window in front is not leaving the field.
            if (document.activeElement !== input.current) next()
          }}
        />
        {lists.length > 0 && (
          <AppSelect
            className="min-w-0 max-w-[40%]"
            ariaLabel={t('List')}
            size="sm"
            value={listId}
            disabled={blocked}
            options={[
              { value: INBOX, label: t('Inbox|personalTasks') },
              ...lists.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onValueChange={(id) => {
              chooseList(id)
              input.current?.focus()
            }}
          />
        )}
        <IconButton
          type="submit"
          label={t('Add a task')}
          icon={<CornerDownLeft aria-hidden />}
          disabled={blocked}
          onMouseDown={(event) => event.preventDefault()}
        />
      </form>
      <div className="personal-task-quick-date" data-empty={date ? undefined : ''}>
        <span role="status">
          {date && (
            <>
              <CalendarDays size={14} aria-hidden />
              {t('Date: {date}', { date: dueLabel(date.due, today) })}
            </>
          )}
        </span>
        {date && (
          <IconButton
            label={t('Remove date')}
            icon={<X aria-hidden />}
            size="sm"
            disabled={blocked}
            onClick={() => {
              refuse(date.match)
              input.current?.focus()
            }}
          />
        )}
      </div>
    </>
  )
}
