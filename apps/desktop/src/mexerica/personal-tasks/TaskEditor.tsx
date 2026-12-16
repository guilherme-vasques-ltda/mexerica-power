import { useState } from 'react'

import { t } from '../../i18n'

import { INBOX } from './contract'
import { fieldText, priorities, priorityName } from './inputs'
import { Panel } from './Panel'

import type { Command, DueInput, Item, List, Priority } from './contract'
import type { ReactNode } from 'react'

export function TaskEditor({
  item,
  initialList,
  lists,
  zone,
  busy,
  blocked,
  offsets,
  notice,
  submit,
  close,
  remove,
}: {
  item?: Item
  initialList: string
  lists: readonly List[]
  zone: string
  busy: boolean
  blocked: boolean
  offsets?: string[]
  notice: ReactNode
  submit: (command: Command) => void
  close: () => void
  remove: (item: Item) => void
}) {
  const due = item?.due
  const fixed = due && 'time' in due ? due : null
  const [date, setDate] = useState(due?.date ?? '')
  const [time, setTime] = useState(fixed?.time ?? '')
  const [offset, setOffset] = useState(fixed?.offset ?? '')
  const [chooseOffset, setChooseOffset] = useState(true)
  const timeZone = fixed?.zone ?? zone
  const choices = chooseOffset ? (offsets ?? []) : []

  return (
    <Panel
      title={item ? t('Edit task') : t('New task')}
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
        const fields = {
          title: fieldText(data, 'title'),
          notes: fieldText(data, 'notes'),
          listId: fieldText(data, 'list') || INBOX,
          priority: data.get('priority') as Priority,
          due: deadline,
        }

        if (!fields.title) return
        setChooseOffset(true)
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
          <span className="personal-task-spacer" />
          <button type="button" disabled={busy} onClick={close}>
            {t('Cancel')}
          </button>
          <button className="personal-task-primary" disabled={blocked} type="submit">
            {t('Save')}
          </button>
        </>
      }
    >
      <fieldset disabled={blocked}>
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
        <label>
          {t('Notes (optional)')}
          <textarea name="notes" rows={2} maxLength={2000} defaultValue={item?.notes} />
        </label>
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
                if (!event.target.value) setTime('')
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
          <label>
            {t('Choose the UTC offset')}
            <select value={offset} required onChange={(event) => setOffset(event.target.value)}>
              <option value="">{t('Choose an option')}</option>
              {choices.map((value) => (
                <option key={value} value={value}>
                  UTC{value}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="personal-task-fields">
          <label>
            {t('Priority')}
            <select name="priority" defaultValue={item?.priority ?? 'none'}>
              {priorities.map((value) => (
                <option key={value} value={value}>
                  {priorityName(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('List')}
            <select name="list" defaultValue={item?.listId ?? initialList}>
              <option value={INBOX}>{t('Inbox|personalTasks')}</option>
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      {notice}
    </Panel>
  )
}
