import {
  Archive,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  Clock3,
  Sun,
  TriangleAlert,
} from 'lucide-react'
import { memo, useRef } from 'react'

import { t } from '../../i18n'

import { restOfDoubleClick } from './doubleClick'
import { TaskRow } from './TaskRow'

import type { Command, Item, List } from './contract'
import type { GroupKey, Reserved } from './groups'

function labels(): Record<GroupKey, string> {
  return {
    overdue: t('Overdue|personalTasks'),
    timed: t('With a time'),
    reserved: t('Reserved time'),
    flexible: t('When there is time'),
    later: t('Later|personalTasks'),
    completed: t('Completed|personalTasks'),
    archived: t('Archived|personalTasks'),
  }
}

const groupIcon = (key: GroupKey) => {
  switch (key) {
    case 'reserved':
      return <CalendarClock size={18} aria-hidden />
    case 'timed':
      return <Clock3 size={18} aria-hidden />
    case 'completed':
      return <CircleCheck size={18} aria-hidden />
    case 'archived':
      return <Archive size={18} aria-hidden />
    case 'later':
      return <CalendarDays size={18} aria-hidden />
    case 'overdue':
      return <TriangleAlert size={18} aria-hidden />
    case 'flexible':
      return <Sun size={18} aria-hidden />
  }
}

/** Memoised: up to 500 rows sit under a field that renders the page on every key. */
export const TaskGroups = memo(function TaskGroups({
  groups,
  lists,
  zone,
  reserved,
  blocked,
  editing,
  openItem,
  send,
}: {
  groups: { key: GroupKey; items: Item[] }[]
  lists: List[]
  zone: string
  reserved?: Reserved
  blocked: boolean
  editing?: Item
  openItem: (item: Item) => void
  send: (command: Command) => void
}) {
  const ticked = useRef<{ id: string; at: number; y: number }>(undefined)

  return (
    <>
      {groups.map(({ key, items: rows }) => {
        const list = (
          <ul>
            {rows.map((item) => (
              <TaskRow
                key={item.id}
                item={item}
                lists={lists}
                zone={zone}
                reserved={reserved?.get(item.id)}
                blocked={blocked}
                selected={editing?.id === item.id}
                open={() => openItem(item)}
                change={(event) => {
                  if (restOfDoubleClick(ticked.current, item.id, event)) return
                  ticked.current = { id: item.id, at: event.timeStamp, y: event.clientY }
                  send({
                    kind: item.completedAt ? 'item.reopen' : 'item.complete',
                    id: item.id,
                    baseRev: item.rev,
                  })
                }}
              />
            ))}
          </ul>
        )
        const title = (
          <>
            {groupIcon(key)}
            {labels()[key]} <small>{rows.length}</small>
          </>
        )

        return (
          <details key={key} className="personal-task-group" open={key !== 'later'}>
            <summary>
              <h2>
                {title}
                <ChevronDown aria-hidden />
              </h2>
            </summary>
            {list}
          </details>
        )
      })}
    </>
  )
})
