import { useRef, useState } from 'react'

import type { Command } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

export type ItemCreate = Extract<Command, { kind: 'item.create' }>
type Typed = { command: ItemCreate; text: string }

/**
 * The quick field. Its text leaves on Enter, so the next task can be typed while one is saved.
 * Tasks are saved one at a time, in the order typed and after any change already being saved.
 * The first failure gives every text not saved back to the field. Leaving the page does not stop
 * the line: each request names the account and team it was typed in, and is refused for another.
 */
export function useQuickTasks(
  { submit, turn }: Pick<ReturnType<typeof usePersonalTasks>, 'submit' | 'turn'>,
  onSaved: () => void,
) {
  const [text, setText] = useState('')
  const [waiting, setWaiting] = useState(false)
  /** The first text given back: a retry of the same change may still save it. */
  const [returned, setReturned] = useState<Typed>()
  const line = useRef<Typed[]>([])
  const saving = useRef<Promise<readonly Typed[]>>(undefined)

  /** The tasks that were not saved. */
  async function saveLine() {
    let unsaved: Typed[] = []

    while (line.current.length > 0) {
      const next = line.current[0]

      if ((await turn()) && (await submit(next.command))) {
        line.current.shift()
        onSaved()
      } else {
        unsaved = line.current.splice(0)
        const texts = unsaved.map((typed) => typed.text)

        setReturned(next)
        setText((later) => [...texts, later].filter(Boolean).join(' '))
      }
    }
    saving.current = undefined
    setWaiting(false)

    return unsaved
  }

  function edit(value: string) {
    setText(value)
    setReturned(undefined)
  }

  /** False when it was not saved and its text is back in the field. */
  async function send(command: ItemCreate) {
    const typed = { command, text }

    line.current.push(typed)
    edit('')
    setWaiting(true)
    saving.current ??= saveLine()

    return !(await saving.current).includes(typed)
  }

  /** A retry saved this change: takes its text, and only its text, out. False if it is not from here. */
  function confirm(id: string) {
    if (returned?.command.id !== id) return false
    setReturned(undefined)
    setText((all) => all.slice(returned.text.length).trimStart())

    return true
  }

  return { text, waiting, returned: Boolean(returned), edit, send, confirm }
}
