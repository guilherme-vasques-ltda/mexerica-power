import { useRef, useState } from 'react'

import type { Command } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

export type ItemCreate = Extract<Command, { kind: 'item.create' }>
/** A text for the field; `refused` is the date the person took off it. */
type Draft = { text: string; refused?: string }
type Typed = { command: ItemCreate; draft: Draft }

/**
 * The quick field. Its text leaves on Enter, so the next task can be typed while one is saved.
 * Tasks are saved one at a time, in the order typed and after any change already being saved.
 * The first failure gives back every text not saved, one at a time: the next comes to the field
 * once the one there leaves it. Leaving the page does not stop the line: each request names the
 * account and team it was typed in, and is refused for another.
 */
export function useQuickTasks(
  { submit, turn }: Pick<ReturnType<typeof usePersonalTasks>, 'submit' | 'turn'>,
  onSaved: () => void,
) {
  /** The text in the field, then those that wait for it to be free. */
  const [drafts, setDrafts] = useState<readonly Draft[]>([])
  const [waiting, setWaiting] = useState(false)
  /** The change whose text was given back first: a retry of it may still save it. */
  const [returned, setReturned] = useState<string>()
  const line = useRef<Typed[]>([])
  const saving = useRef(false)
  const draft = drafts.at(0) ?? { text: '' }

  async function saveLine() {
    saving.current = true
    while (line.current.length > 0) {
      const { command } = line.current[0]

      if ((await turn()) && (await submit(command))) {
        line.current.shift()
        onSaved()
      } else {
        const unsaved = line.current.splice(0).map((typed) => typed.draft)

        setReturned(command.id)
        setDrafts((later) => [...unsaved, ...later])
      }
    }
    saving.current = false
    setWaiting(false)
  }

  /** Puts this in the field, or the next text that waits when it is empty. */
  function change(next: Draft) {
    const kept = next.text ? [next] : []

    // By identity: texts given back since this render stay, ahead of what was being typed.
    setDrafts((all) =>
      all.includes(draft)
        ? all.flatMap((one) => (one === draft ? kept : [one]))
        : [...all, ...kept],
    )
    setReturned(undefined)
  }

  function send(command: ItemCreate) {
    line.current.push({ command, draft })
    change({ text: '' })
    setWaiting(true)
    if (!saving.current) void saveLine()
  }

  /** A retry saved this change: its text leaves the field. False if it is not from here. */
  function confirm(id: string) {
    if (returned !== id) return false
    change({ text: '' })

    return true
  }

  return {
    ...draft,
    waiting,
    returned: returned !== undefined,
    edit: (text: string) => change({ ...draft, text }),
    refuse: (refused: string) => change({ ...draft, refused }),
    send,
    confirm,
  }
}
