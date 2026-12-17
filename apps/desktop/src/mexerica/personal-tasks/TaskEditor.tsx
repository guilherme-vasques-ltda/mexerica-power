import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { INBOX } from './contract'
import { areaName, fieldText, priorities, priorityName, repeatName, typeName } from './inputs'
import { Panel } from './Panel'

import type {
  Area,
  Command,
  DueInput,
  Feature,
  Fields,
  Item,
  List,
  Priority,
  RepeatInput,
  TaskType,
} from './contract'
import type { ReactNode } from 'react'

type Every = RepeatInput['every'] | 'none'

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
            every !== 'none' && date ? { every, interval: 1, ...(until ? { until } : {}) } : null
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
      {discarding && (
        <div className="personal-task-notice" role="alert">
          <p>{t('Discard the unsaved changes to this task?')}</p>
          <button type="button" onClick={close}>
            {t('Discard changes')}
          </button>
          <button type="button" data-task-focus="" onClick={() => setDiscarding(false)}>
            {t('Keep editing')}
          </button>
        </div>
      )}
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
          <div className="personal-task-choice" role="radiogroup" aria-label={t('Type')}>
            <span>{t('Type')}</span>
            {(['task', 'appointment'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="type"
                  value={value}
                  defaultChecked={(item?.type ?? 'task') === value}
                />
                {typeName(value)}
              </label>
            ))}
          </div>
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
          <div className="personal-task-fields">
            <div className="personal-task-field">
              <span>{t('Repeat')}</span>
              <AppSelect
                ariaLabel={t('Repeat')}
                value={every}
                disabled={!date}
                options={(['none', 'day', 'week', 'month'] as const).map((value) => ({
                  value,
                  label: repeatName(value === 'none' ? '' : value),
                }))}
                onValueChange={(value) => {
                  setEvery(value as Every)
                  setDirty(true)
                }}
              />
            </div>
            <label>
              {t('Ends on (optional)')}
              <input
                type="date"
                name="until"
                min={date || undefined}
                disabled={every === 'none' || !date}
                defaultValue={item?.repeat?.until}
              />
            </label>
          </div>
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
          <div
            className="personal-task-choice"
            role="radiogroup"
            aria-label={t('Personal or work')}
          >
            <span>{t('Personal or work')}</span>
            {(['', 'personal', 'work'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="area"
                  value={value}
                  defaultChecked={(item?.area ?? '') === value}
                />
                {areaName(value)}
              </label>
            ))}
          </div>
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
