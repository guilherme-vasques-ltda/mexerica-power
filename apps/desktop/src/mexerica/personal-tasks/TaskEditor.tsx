import { Repeat } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { INBOX } from './contract'
import { DiscardNotice } from './ChoiceGroup'
import { dayIn } from './groups'
import { fieldText } from './inputs'
import { Panel } from './Panel'
import { RepeatFields } from './RepeatFields'
import { ReservedTime } from './ReservedTime'
import { TaskAside, TaskFooter } from './TaskActions'
import { DeadlineProperty, OrganizeProperties, Property } from './TaskProperties'

import type { Every } from './RepeatFields'
import type {
  Area,
  Block,
  BlockCommand,
  Command,
  DueInput,
  Feature,
  Fields,
  Item,
  List,
  Priority,
  TaskType,
} from './contract'
import type { ReactNode } from 'react'

export function TaskEditor({
  item,
  initialList,
  initialDate = '',
  lists,
  blocks,
  zone,
  busy,
  blocked,
  offsets,
  notice,
  features,
  submit,
  reserve,
  close,
  remove,
}: {
  item?: Item
  initialList: string
  initialDate?: string
  lists: readonly List[]
  blocks: readonly Block[]
  zone: string
  busy: boolean
  blocked: boolean
  offsets?: string[]
  notice: ReactNode
  features: ReadonlySet<Feature>
  submit: (command: Command) => void
  /** Saves time in the Agenda at once and leaves the editor, and what is being typed, as they are. */
  reserve: (command: BlockCommand) => Promise<boolean>
  close: () => void
  remove: (item: Item) => void
}) {
  const due = item?.due
  const fixed = due && 'time' in due ? due : null
  const [date, setDate] = useState(due?.date ?? (item ? '' : initialDate))
  const [time, setTime] = useState(fixed?.time ?? '')
  const [offset, setOffset] = useState(fixed?.offset ?? '')
  const [chooseOffset, setChooseOffset] = useState(true)
  const [every, setEvery] = useState<Every>(item?.repeat?.every ?? 'none')
  const [until, setUntil] = useState(item?.repeat?.until ?? '')
  const [priority, setPriority] = useState<Priority>(item?.priority ?? 'none')
  const [listId, setListId] = useState(item?.listId ?? initialList)
  const [dirty, setDirty] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const timeZone = fixed?.zone ?? zone
  const today = dayIn(new Date(), zone)
  const choices = chooseOffset ? (offsets ?? []) : []
  const details = features.has('details')
  const repeats = features.has('repeat') && !item?.seriesId
  const archives = features.has('archive') && Boolean(item)
  const guardedClose = () => {
    if (dirty && !busy) setDiscarding(true)
    else close()
  }
  const toggle = (kind: 'item.complete' | 'item.reopen' | 'item.archive' | 'item.unarchive') =>
    item && submit({ kind, id: item.id, baseRev: item.rev })
  const changeDate = (value: string) => {
    setDate(value)
    setOffset('')
    setChooseOffset(false)
    setDirty(true)
    if (!value) {
      setTime('')
      setEvery('none')
    }
  }

  return (
    <Panel
      side
      title={item ? t('Task details') : t('New task|personalTasks')}
      busy={busy}
      close={guardedClose}
      submit={(event) => {
        event.preventDefault()
        if (blocked) return
        const data = new FormData(event.currentTarget)
        const deadline: DueInput = !date
          ? null
          : !time
            ? { date }
            : {
                date,
                time,
                zone: timeZone,
                ...(offset ? { offset } : {}),
              }
        const fields: Fields = {
          title: fieldText(data, 'title'),
          notes: fieldText(data, 'notes'),
          listId: listId || INBOX,
          priority,
          due: deadline,
        }

        if (details) {
          fields.type = (fieldText(data, 'type') || 'task') as TaskType
          fields.area = (fieldText(data, 'area') || null) as Area | null
        }
        if (repeats) {
          fields.repeat =
            every !== 'none' && date
              ? {
                  every,
                  interval: item?.repeat?.every === every ? item.repeat.interval : 1,
                  ...(until ? { until } : {}),
                }
              : null
        }
        if (!fields.title || (choices.length > 0 && !offset)) return
        setChooseOffset(true)
        setDirty(false)
        submit(
          item
            ? { kind: 'item.edit', id: item.id, baseRev: item.rev, fields }
            : { kind: 'item.create', id: crypto.randomUUID(), fields },
        )
      }}
      actions={<TaskFooter item={item} blocked={blocked} dirty={dirty} toggle={toggle} />}
    >
      {discarding && <DiscardNotice discard={close} keep={() => setDiscarding(false)} />}
      <fieldset disabled={blocked} onChange={() => setDirty(true)}>
        <input
          name="title"
          required
          pattern=".*\S.*"
          maxLength={300}
          aria-label={t('Title')}
          placeholder={t('Title')}
          autoComplete="off"
          defaultValue={item?.title}
          data-task-focus=""
        />
        <textarea
          name="notes"
          rows={4}
          maxLength={2000}
          aria-label={t('Notes (optional)')}
          placeholder={t('Notes (optional)')}
          defaultValue={item?.notes}
        />
        <div className="personal-task-properties">
          <DeadlineProperty
            date={date}
            time={time}
            today={today}
            timeZone={timeZone}
            offset={offset}
            offsets={choices}
            changeDate={changeDate}
            changeTime={(value) => {
              setTime(value)
              setOffset('')
              setChooseOffset(false)
              setDirty(true)
            }}
            changeOffset={(value) => {
              setOffset(value)
              setDirty(true)
            }}
          />
          {repeats && date && (
            <Property icon={Repeat} label={t('Repeat')}>
              <RepeatFields
                every={every}
                date={date}
                until={until}
                change={(value) => {
                  setEvery(value)
                  setDirty(true)
                }}
                changeUntil={(value) => {
                  setUntil(value)
                  setDirty(true)
                }}
              />
            </Property>
          )}
          <OrganizeProperties
            item={item}
            priority={priority}
            listId={listId}
            lists={lists}
            blocked={blocked}
            details={details}
            changePriority={(value) => {
              setPriority(value)
              setDirty(true)
            }}
            changeList={(value) => {
              setListId(value)
              setDirty(true)
            }}
          />
        </div>
        {item && (
          <p className="personal-task-origin">
            {t('Created by you')}
            {item.seriesId && ` · ${t('Done occurrence of a repeating task.')}`}
          </p>
        )}
      </fieldset>
      {item && features.has('blocks') && !item.completedAt && !item.archivedAt && (
        <ReservedTime task={item} blocks={blocks} zone={zone} disabled={blocked} submit={reserve} />
      )}
      {notice}
      {item && (
        <TaskAside
          item={item}
          blocked={blocked}
          dirty={dirty}
          archives={archives}
          toggle={toggle}
          remove={remove}
        />
      )}
    </Panel>
  )
}
