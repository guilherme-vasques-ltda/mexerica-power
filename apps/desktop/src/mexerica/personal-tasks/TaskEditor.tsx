import { Repeat } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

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

import type { Leaving } from './ChoiceGroup'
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

/** Everything typed or chosen, unreadable dates included, to compare with what was there before. */
const contents = (fields: HTMLFieldSetElement | null) =>
  JSON.stringify(
    Array.from(fields?.querySelectorAll<HTMLInputElement>('input, textarea') ?? [], (input) =>
      input.type === 'radio' ? input.checked : input.value,
    ),
  )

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
  dirty,
  setDirty,
  leaving,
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
  /** Kept by the page: every way out of the editor asks first while it is true. */
  dirty: boolean
  setDirty: (dirty: boolean) => void
  leaving?: Leaving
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
  const fieldset = useRef<HTMLFieldSetElement>(null)
  const before = useRef('')
  const lastField = useRef<HTMLElement>(null)
  const timeZone = fixed?.zone ?? zone
  const today = dayIn(new Date(), zone)
  const choices = chooseOffset ? (offsets ?? []) : []
  const details = features.has('details')
  const repeats = features.has('repeat') && !item?.seriesId
  const archives = features.has('archive') && Boolean(item)
  const compare = () => setDirty(contents(fieldset.current) !== before.current)

  // A value changed and put back is not a change.
  useEffect(() => {
    if (dirty) compare()
    else before.current = contents(fieldset.current)
  })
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
      close={close}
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
        submit(
          item
            ? { kind: 'item.edit', id: item.id, baseRev: item.rev, fields }
            : { kind: 'item.create', id: crypto.randomUUID(), fields },
        )
      }}
      actions={<TaskFooter item={item} blocked={blocked} dirty={dirty} toggle={toggle} />}
    >
      {leaving && (
        <DiscardNotice
          {...leaving}
          keep={() => {
            leaving.keep()
            lastField.current?.focus()
          }}
        />
      )}
      <fieldset
        ref={fieldset}
        disabled={blocked}
        onChange={compare}
        onBlur={(event) => {
          // A menu blurs through here too, from outside the panel.
          if (event.currentTarget.contains(event.target)) lastField.current = event.target
          compare()
        }}
      >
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
