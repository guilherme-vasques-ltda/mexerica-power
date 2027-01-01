import { CalendarClock, Check, Flag, Repeat } from 'lucide-react'

import { locale, t } from '../../i18n'

import { dayIn, timeIn } from './groups'
import { areaName, priorityName, repeatName } from './inputs'
import { blockEnd } from './reserved'

import type { Block, Item, List } from './contract'
import type { MouseEvent } from 'react'

/** Built once: changing the language reloads the window. */
const dueDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })

export function TaskRow({
  item,
  lists,
  zone,
  reserved,
  blocked,
  open,
  change,
  selected = false,
}: {
  selected?: boolean
  item: Item
  lists: List[]
  zone: string
  /** Today's time reserved for this task. */
  reserved?: readonly Block[]
  blocked: boolean
  open: () => void
  change: (event: MouseEvent) => void
}) {
  const date = item.due
  const timed = date && 'instant' in date ? date : null
  const day = timed ? dayIn(new Date(timed.instant), zone) : date?.date
  const label = lists.find(({ id }) => id === item.listId)?.name ?? t('Inbox|personalTasks')

  return (
    <li
      className="personal-task-row"
      data-priority={item.priority}
      aria-current={selected ? 'true' : undefined}
    >
      <button
        className="personal-task-check"
        type="button"
        disabled={blocked}
        onClick={change}
        aria-label={
          item.completedAt
            ? t('Reopen {title}', { title: item.title })
            : t('Complete {title}', { title: item.title })
        }
        aria-pressed={Boolean(item.completedAt)}
      >
        {item.completedAt && <Check size={15} aria-hidden />}
      </button>
      <button
        className="personal-task-row-title"
        type="button"
        disabled={blocked}
        onClick={open}
        aria-label={t('Edit {title}', { title: item.title })}
      >
        <span className={item.completedAt ? 'personal-task-done' : undefined}>{item.title}</span>
        <small className="personal-task-row-tags">
          {item.type === 'appointment' && (
            <>
              <CalendarClock size={12} aria-hidden /> {t('Appointment')} ·{' '}
            </>
          )}
          {item.area ? `${areaName(item.area)} · ` : ''}
          {label} · {t('Created by you')}
        </small>
      </button>
      <div className="personal-task-row-meta">
        {reserved && (
          <span className="personal-task-row-reserved">
            <CalendarClock size={13} aria-hidden />
            <span className="sr-only">{t('Reserved time')}</span>
            {reserved.map((block) => (
              <time key={block.id} dir="ltr" dateTime={block.instant}>
                {timeIn(block.instant, zone)}–{timeIn(blockEnd(block).toISOString(), zone)}
              </time>
            ))}
          </span>
        )}
        {item.priority !== 'none' && (
          <span data-priority={item.priority}>
            <Flag size={13} aria-hidden />
            {priorityName(item.priority)}
          </span>
        )}
        {item.repeat && (
          <span title={repeatName(item.repeat.every)}>
            <Repeat size={13} aria-hidden />
            {repeatName(item.repeat.every)}
          </span>
        )}
        {day && (
          <span>
            <time dateTime={day}>{dueDay.format(new Date(`${day}T00:00:00Z`))}</time>
            {timed && (
              <time title={`${timed.time} ${timed.zone}`} dateTime={timed.instant}>
                {timeIn(timed.instant, zone)}
              </time>
            )}
          </span>
        )}
      </div>
    </li>
  )
}
