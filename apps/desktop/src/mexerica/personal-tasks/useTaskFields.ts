import { useEffect, useRef, useState } from 'react'

import type { Item, Priority } from './contract'
import type { Every } from './RepeatFields'
import type { RefObject } from 'react'

const deadlineOf = (item?: Item) => {
  const due = item?.due
  const fixed = due && 'time' in due ? due : undefined

  return {
    date: due?.date ?? '',
    time: fixed?.time ?? '',
    offset: fixed?.offset ?? '',
    zone: fixed?.zone,
  }
}

const repeatOf = (item?: Item): { every: Every; until: string } => ({
  every: item?.repeat?.every ?? 'none',
  until: item?.repeat?.until ?? '',
})

/** Title, notes, type and area live in the browser's own fields. */
const textsOf = ({ title, notes, type, area }: Item) => ({
  title,
  notes: notes ?? '',
  type: type ?? 'task',
  area: area ?? '',
})

/** A field holds a line break as one character, or none in a single line; a sync or a Bot may save two. */
const asHeld = (field: HTMLElement, text: string) =>
  field.tagName === 'TEXTAREA' ? text.replace(/\r\n?/gu, '\n') : text.replace(/[\r\n]+/gu, '')

/** Where a typed date or time cannot be read yet: its value is still the older one. */
const unreadIn = (fields: HTMLFieldSetElement | null) =>
  Array.from(fields?.querySelectorAll('[aria-invalid="true"]') ?? [], (field) =>
    field.closest('.personal-task-until') ? 'repeat' : 'deadline',
  ).join(' ')

function followTexts(fields: HTMLFieldSetElement, was: Item, item: Item) {
  const older = textsOf(was)
  const newer = textsOf(item)

  for (const name of ['title', 'notes', 'type', 'area'] as const) {
    const inputs = [
      ...fields.querySelectorAll<HTMLInputElement>(`input[name=${name}], textarea[name=${name}]`),
    ]
    const shown = inputs.find((input) => input.type !== 'radio' || input.checked)

    if (!shown || older[name] === newer[name]) continue
    if (shown.value !== asHeld(shown, older[name])) continue
    if (shown.type === 'radio')
      for (const input of inputs) input.checked = input.value === newer[name]
    else shown.value = newer[name]
  }
}

type Held = Omit<ReturnType<typeof deadlineOf>, 'zone'> & ReturnType<typeof repeatOf>

/** Which of the two the person changed, against the version the details showed. */
function changedIn(held: Held, shown: Item, unread: string) {
  const was = { ...deadlineOf(shown), ...repeatOf(shown) }

  return {
    deadline:
      unread.includes('deadline') ||
      held.date !== was.date ||
      held.time !== was.time ||
      // Changing the day or the hour clears the offset, so none is not a choice.
      (held.offset !== '' && held.offset !== was.offset),
    repeat: unread.includes('repeat') || held.every !== was.every || held.until !== was.until,
  }
}

/**
 * What the task's details hold. When the open task is opened again in a newer version, what the
 * person did not change follows it: saving would otherwise put the older values back. Date, time
 * and time zone count as one, and so do the repeat and its end: changed, they stay as chosen.
 */
export function useTaskFields(
  item: Item | undefined,
  first: { date: string; list: string; zone: string },
  fieldset: RefObject<HTMLFieldSetElement | null>,
  /**
   * Called when a newer version came in, after the fields followed it. What was typed now sits over
   * another version, so it is unsaved until it is saved or discarded.
   */
  onNewer: () => void,
) {
  const now = deadlineOf(item)
  const series = repeatOf(item)
  const [date, setDate] = useState(item ? now.date : first.date)
  const [time, setTime] = useState(now.time)
  const [offset, setOffset] = useState(now.offset)
  const [fixedZone, setFixedZone] = useState(now.zone)
  const [every, setEvery] = useState(series.every)
  const [until, setUntil] = useState(series.until)
  const [priority, setPriority] = useState<Priority>(item?.priority ?? 'none')
  const [listId, setListId] = useState(item?.listId ?? first.list)
  const [unread, setUnread] = useState('')
  const [shown, setShown] = useState(item)
  const written = useRef(item)

  if (item && shown && item.rev !== shown.rev) {
    const changed = changedIn({ date, time, offset, every, until }, shown, unread)

    setShown(item)
    // A repeat chosen here needs a day: without one it would be dropped on saving.
    if (!changed.deadline && (now.date || !changed.repeat || every === 'none')) {
      setDate(now.date)
      setTime(now.time)
      setOffset(now.offset)
      setFixedZone(now.zone)
    }
    if (!changed.repeat) {
      setEvery(series.every)
      setUntil(series.until)
    }
    if (priority === shown.priority) setPriority(item.priority)
    if (listId === shown.listId) setListId(item.listId)
  }
  useEffect(() => {
    const was = written.current

    if (!item || !was || !fieldset.current || item.rev === was.rev) return
    written.current = item
    followTexts(fieldset.current, was, item)
    onNewer()
  })

  return {
    date,
    setDate,
    time,
    setTime,
    offset,
    setOffset,
    every,
    setEvery,
    until,
    setUntil,
    priority,
    setPriority,
    listId,
    setListId,
    timeZone: fixedZone ?? first.zone,
    /** To call as the person leaves a field: an unreadable date is still something typed. */
    noteUnread: () => setUnread(unreadIn(fieldset.current)),
  }
}
