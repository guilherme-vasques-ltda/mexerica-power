import { CircleCheck } from 'lucide-react'
import { useContext } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { locale, t } from '../../i18n'

import type { CreatedItem } from './created-item'

function when(due: NonNullable<CreatedItem['due']>): string {
  const day = new Date(`${due.date}T12:00:00`)
  const date = Number.isFinite(day.getTime())
    ? new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(
        day,
      )
    : due.date

  return due.time ? `${date}, ${due.time}` : date
}

function sentence({ area, title }: CreatedItem): string {
  if (area === 'people') return t('Contact added: {name}', { name: title })
  if (area === 'notes') return t('Note saved: {title}', { title })

  return t('Task created: {title}', { title })
}

/** One line for an item a Bot or Berga created in the person's own area, with a way to open it. */
export function CreatedItemLine({ item }: { item: CreatedItem }) {
  const links = useContext(ChatLinkMenuContext)
  const { open } = item

  return (
    <div
      className="flex min-w-0 max-w-full items-center gap-1.5 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleCheck className="h-3.5 w-3.5 flex-shrink-0 text-status-success" strokeWidth={2} />
      <span className="min-w-0 truncate">
        {sentence(item)}
        {item.due && <span className="text-tertiary"> · {when(item.due)}</span>}
      </span>
      {open && links && (
        <button
          type="button"
          onClick={() => links.open(open, false)}
          className="flex-shrink-0 text-[12px] font-medium text-tertiary underline-offset-2 hover:text-main hover:underline"
        >
          {t('Open')}
        </button>
      )}
    </div>
  )
}
