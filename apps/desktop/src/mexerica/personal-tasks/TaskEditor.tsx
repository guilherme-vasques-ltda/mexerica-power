import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { INBOX } from './contract'
import { ChoiceGroup, DiscardNotice } from './ChoiceGroup'
import { areaName, fieldText, priorities, priorityName, typeName } from './inputs'
import { Panel } from './Panel'
import { RepeatFields } from './RepeatFields'

import type { Every } from './RepeatFields'
import type {
  Area,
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
  zone,
  busy,
  blocked,
  offsets,
  notice,
  features,
  submit,
  close,
  remove,
}: {
  item?: Item
  initialList: string
  initialDate?: string
  lists: readonly List[]
  zone: string
  busy: boolean
  blocked: boolean
  offsets?: string[]
  notice: ReactNode
  features: ReadonlySet<Feature>
  submit: (command: Command) => void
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
  const [priority, setPriority] = useState<Priority>(item?.priority ?? 'none')
  const [listId, setListId] = useState(item?.listId ?? initialList)
  const [dirty, setDirty] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const timeZone = fixed?.zone ?? zone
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

  return (
    <Panel
      side
      title={item ? t('Task details') : t('New task')}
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
          const until = fieldText(data, 'until')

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
      actions={
        <>
          {item && (
            <button
              className="personal-task-danger"
              type="button"
              disabled={blocked}
              onClick={() => remove(item)}
            >
              {t('Delete task')}
            </button>
          )}
          {archives && item && (
            <button
              type="button"
              disabled={blocked || dirty}
              onClick={() => toggle(item.archivedAt ? 'item.unarchive' : 'item.archive')}
            >
              {item.archivedAt ? t('Restore from archive') : t('Archive')}
            </button>
          )}
          <span className="personal-task-spacer" />
          {item && !item.archivedAt && (
            <button
              type="button"
              disabled={blocked || dirty}
              onClick={() => toggle(item.completedAt ? 'item.reopen' : 'item.complete')}
            >
              {item.completedAt ? t('Reopen') : t('Mark as done')}
            </button>
          )}
          <button className="personal-task-primary" disabled={blocked} type="submit">
            {t('Save')}
          </button>
        </>
      }
    >
      {discarding && <DiscardNotice discard={close} keep={() => setDiscarding(false)} />}
      <fieldset disabled={blocked} onChange={() => setDirty(true)}>
        <label>
          {t('Title')}
          <input
            name="title"
            required
            pattern=".*\S.*"
            maxLength={300}
            defaultValue={item?.title}
            data-task-focus=""
          />
        </label>
        {details && (
          <ChoiceGroup
            name="type"
            label={t('Type')}
            value={item?.type ?? 'task'}
            options={(['task', 'appointment'] as const).map((value) => [value, typeName(value)])}
          />
        )}
        <div className="personal-task-fields">
          <label>
            {t('Date (optional)')}
            <input
              type="date"
              value={date}
              min="1000-01-01"
              max="9999-12-31"
              onChange={(event) => {
                setDate(event.target.value)
                setOffset('')
                setChooseOffset(false)
                if (!event.target.value) {
                  setTime('')
                  setEvery('none')
                }
              }}
            />
          </label>
          <label>
            {t('Time (optional)')}
            <input
              type="time"
              value={time}
              disabled={!date}
              onChange={(event) => {
                setTime(event.target.value)
                setOffset('')
                setChooseOffset(false)
              }}
            />
          </label>
        </div>
        {time && <small>{t('Time zone: {zone}', { zone: timeZone })}</small>}
        {choices.length > 0 && (
          <div className="personal-task-field">
            <span>{t('Choose the UTC offset')}</span>
            <AppSelect
              ariaLabel={t('Choose the UTC offset')}
              value={offset}
              placeholder={t('Choose an option')}
              options={choices.map((value) => ({ value, label: `UTC${value}` }))}
              onValueChange={(value) => {
                setOffset(value)
                setDirty(true)
              }}
            />
          </div>
        )}
        {repeats && (
          <RepeatFields
            every={every}
            date={date}
            until={item?.repeat?.until}
            change={(value) => {
              setEvery(value)
              setDirty(true)
            }}
          />
        )}
        <div className="personal-task-fields">
          <div className="personal-task-field">
            <span>{t('Priority')}</span>
            <AppSelect
              ariaLabel={t('Priority')}
              value={priority}
              disabled={blocked}
              options={priorities.map((value) => ({ value, label: priorityName(value) }))}
              onValueChange={(value) => {
                setPriority(value as Priority)
                setDirty(true)
              }}
            />
          </div>
          <div className="personal-task-field">
            <span>{t('List')}</span>
            <AppSelect
              ariaLabel={t('List')}
              value={listId}
              disabled={blocked}
              options={[
                { value: INBOX, label: t('Inbox|personalTasks') },
                ...lists.map((list) => ({ value: list.id, label: list.name })),
              ]}
              onValueChange={(value) => {
                setListId(value)
                setDirty(true)
              }}
            />
          </div>
        </div>
        {details && (
          <ChoiceGroup
            name="area"
            label={t('Personal or work')}
            value={item?.area ?? ''}
            options={(['', 'personal', 'work'] as const).map((value) => [value, areaName(value)])}
          />
        )}
        <label>
          {t('Notes (optional)')}
          <textarea name="notes" rows={3} maxLength={2000} defaultValue={item?.notes} />
        </label>
        {item?.seriesId && <small>{t('Done occurrence of a repeating task.')}</small>}
      </fieldset>
      {notice}
    </Panel>
  )
}
