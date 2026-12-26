import { useRef, useState } from 'react'

import type { Command } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

export type ItemCreate = Extract<Command, { kind: 'item.create' }>
/** A text for the field; `refused` is the date the person took off it, `id` the change that failed. */
type Draft = { text: string; listId?: string; refused?: string; id?: string }
type Drafts = { field: Draft; queue: readonly Draft[] }
type Typed = { command: ItemCreate; draft: Draft }

const EMPTY: Draft = { text: '' }

function takeNext([field = EMPTY, ...queue]: readonly Draft[]): Drafts {
  return { field, queue }
}

/**
 * The quick field. Its text leaves on Enter, so the next task can be typed while one is saved.
 * Tasks are saved one at a time, in the order typed and after any change already being saved.
 * The first failure gives back every text not saved, one at a time, and never over what is being
 * typed: the next comes when the one in the field is sent, or on `next` when it was erased.
 * Leaving the page does not stop the line: each request names the account and team it was typed
 * in, and is refused for another.
 */
export function useQuickTasks(
  { submit, turn }: Pick<ReturnType<typeof usePersonalTasks>, 'submit' | 'turn'>,
  onSaved: (listId: string) => void,
) {
  const [{ field }, setDrafts] = useState<Drafts>({ field: EMPTY, queue: [] })
  const [waiting, setWaiting] = useState(false)
  /** The change whose text was given back first: a retry of it may still save it. */
  const [returned, setReturned] = useState<string>()
  const line = useRef<Typed[]>([])
  const saving = useRef(false)

  async function saveLine() {
    saving.current = true
    while (line.current.length > 0) {
      const { command } = line.current[0]

      if ((await turn()) && (await submit(command))) {
        line.current.shift()
        onSaved(command.fields.listId)
      } else {
        const [first, ...others] = line.current.splice(0).map((typed) => typed.draft)
        const unsaved = [{ ...first, id: command.id }, ...others]

        setReturned(command.id)
        setDrafts((now) =>
          now.field.text.trim()
            ? { ...now, queue: [...unsaved, ...now.queue] }
            : takeNext([...unsaved, ...now.queue]),
        )
      }
    }
    saving.current = false
    setWaiting(false)
  }

  /** What waits, with a text given back to the field since this render: it is not typed over. */
  const waitingIn = (now: Drafts) =>
    now.field === field || !now.field.text ? now.queue : [now.field, ...now.queue]

  function change(next: Draft) {
    setDrafts((now) => ({ field: next, queue: waitingIn(now) }))
    setReturned(undefined)
  }

  /** Brings the next text that waits to an empty field. */
  function next() {
    setDrafts((now) => (now.field.text.trim() || !now.queue.length ? now : takeNext(now.queue)))
  }

  function send(command: ItemCreate) {
    line.current.push({ command, draft: { ...field, listId: command.fields.listId } })
    setDrafts((now) => takeNext(waitingIn(now)))
    setReturned(undefined)
    setWaiting(true)
    if (!saving.current) void saveLine()
  }

  /** A retry saved this change: its text goes, from the field or the queue. False if it is not from here. */
  function confirm(id: string) {
    if (returned !== id) return false
    setReturned(undefined)
    setDrafts((now) =>
      now.field.id === id
        ? takeNext(now.queue)
        : { ...now, queue: now.queue.filter((draft) => draft.id !== id) },
    )

    return true
  }

  return {
    text: field.text,
    listId: field.listId,
    chooseList: (listId: string) => change({ ...field, listId }),
    refused: field.refused,
    waiting,
    returned: returned !== undefined,
    edit: (text: string) => change(text ? { ...field, text } : { text, listId: field.listId }),
    refuse: (refused: string) => change({ ...field, refused }),
    next,
    send,
    confirm,
  }
}
