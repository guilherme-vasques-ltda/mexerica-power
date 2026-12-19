import { CalendarDays, Flag, List as ListIcon, Shapes, UserRound } from 'lucide-react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { INBOX } from './contract'
import { ChoiceGroup } from './ChoiceGroup'
import { DateInput, TimeInput } from './DateField'
import { areaName, priorities, priorityName, typeName } from './inputs'
import { shiftDay } from './localDate'

import type { Item, List, Priority } from './contract'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** One line of the details: what it is on the left, its value on the right. */
export function Property({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <div className="personal-task-property">
      <span>
        <Icon size={15} aria-hidden />
        {label}
      </span>
      <div>{children}</div>
    </div>
  )
}

/** Date and time on one line, with the usual days one press away. */
export function DeadlineProperty({
  date,
  time,
  today,
  timeZone,
  offset,
  offsets,
  changeDate,
  changeTime,
  changeOffset,
}: {
  date: string
  time: string
  today: string
  timeZone: string
  offset: string
  offsets: string[]
  changeDate: (value: string) => void
  changeTime: (value: string) => void
  changeOffset: (value: string) => void
}) {
  const tomorrow = shiftDay(today, 1)

  return (
    <Property icon={CalendarDays} label={t('Deadline')}>
      <DateInput label={t('Date (optional)')} value={date} change={changeDate} />
      <TimeInput label={t('Time (optional)')} value={time} disabled={!date} change={changeTime} />
      <span className="personal-task-shortcuts">
        {date !== today && (
          <button type="button" onClick={() => changeDate(today)}>
            {t('Today')}
          </button>
        )}
        {date !== tomorrow && (
          <button type="button" onClick={() => changeDate(tomorrow)}>
            {t('Tomorrow')}
          </button>
        )}
        {date && (
          <button type="button" onClick={() => changeDate('')}>
            {t('Remove date')}
          </button>
        )}
      </span>
      {time && <small>{t('Time zone: {zone}', { zone: timeZone })}</small>}
      {offsets.length > 0 && (
        <AppSelect
          ariaLabel={t('Choose the UTC offset')}
          size="sm"
          triggerClassName="personal-task-select"
          value={offset}
          placeholder={t('Choose an option')}
          options={offsets.map((value) => ({ value, label: `UTC${value}` }))}
          onValueChange={changeOffset}
        />
      )}
    </Property>
  )
}

/** Priority and list, then type and area when the server offers them. */
export function OrganizeProperties({
  item,
  priority,
  listId,
  lists,
  blocked,
  details,
  changePriority,
  changeList,
}: {
  item?: Item
  priority: Priority
  listId: string
  lists: readonly List[]
  blocked: boolean
  details: boolean
  changePriority: (value: Priority) => void
  changeList: (value: string) => void
}) {
  return (
    <>
      <Property icon={Flag} label={t('Priority')}>
        <AppSelect
          ariaLabel={t('Priority')}
          size="sm"
          triggerClassName="personal-task-select"
          value={priority}
          disabled={blocked}
          options={priorities.map((value) => ({ value, label: priorityName(value) }))}
          onValueChange={(value) => changePriority(value as Priority)}
        />
      </Property>
      <Property icon={ListIcon} label={t('List')}>
        <AppSelect
          ariaLabel={t('List')}
          size="sm"
          triggerClassName="personal-task-select"
          value={listId}
          disabled={blocked}
          options={[
            { value: INBOX, label: t('Inbox|personalTasks') },
            ...lists.map((list) => ({ value: list.id, label: list.name })),
          ]}
          onValueChange={changeList}
        />
      </Property>
      {details && (
        <>
          <Property icon={Shapes} label={t('Type')}>
            <ChoiceGroup
              name="type"
              label={t('Type')}
              value={item?.type ?? 'task'}
              options={(['task', 'appointment'] as const).map((value) => [value, typeName(value)])}
            />
          </Property>
          <Property icon={UserRound} label={t('Personal or work')}>
            <ChoiceGroup
              name="area"
              label={t('Personal or work')}
              value={item?.area ?? ''}
              options={(['', 'personal', 'work'] as const).map((value) => [value, areaName(value)])}
            />
          </Property>
        </>
      )}
    </>
  )
}
