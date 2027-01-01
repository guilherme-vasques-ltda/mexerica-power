// A field saved on leaving it. What the person typed is never written over, and never written
// over a change made in Linear meanwhile without asking. It is held outside the screen, so it is
// still there after moving away and back.
import { useState } from 'react'

export type Editable = {
  value: string
  editing: boolean
  /** It changed in Linear while the person was typing: what Linear has now. */
  theirs: string | null
  /** The last save was refused; the text is still here. */
  failed: boolean
  start: () => void
  type: (text: string) => void
  leave: () => void
  cancel: () => void
  keepMine: () => void
  keepTheirs: () => void
}

type Held = { draft: string | null; base: string; theirs: string | null; failed: boolean }

const EMPTY: Held = { draft: null, base: '', theirs: null, failed: false }
const held = new Map<string, Held>()

export function useEditable({
  id,
  current,
  latest,
  save,
}: {
  /** Person, project, issue and field. */
  id: string
  current: string
  /** Reads Linear again, so a change the screen has not seen yet is not written over. */
  latest: () => Promise<string | undefined>
  save: (text: string) => Promise<boolean>
}): Editable {
  const [, redraw] = useState(0)
  const now = () => held.get(id) ?? EMPTY
  const set = (patch: Partial<Held>) => {
    held.set(id, { ...now(), ...patch })
    redraw((times) => times + 1)
  }
  const reset = () => set(EMPTY)
  const send = async (text: string) => {
    set({ theirs: null, failed: false })
    const kept = await save(text)

    if (!kept) set({ failed: true })
    else if (now().draft === text) reset()
  }
  const { draft, theirs, failed } = now()

  return {
    value: draft ?? current,
    editing: draft !== null,
    theirs,
    failed,
    start: () => {
      if (now().draft === null) set({ draft: current, base: current })
    },
    type: (text) => set(now().draft === null ? { draft: text, base: current } : { draft: text }),
    leave: () => {
      const { draft: text, base, theirs: asked } = now()

      if (text === null || asked !== null) return
      if (text === base) return reset()
      void latest().then((seen) => {
        if (seen === text) reset()
        else if (seen !== undefined && seen !== base) set({ theirs: seen })
        else void send(text)
      })
    },
    cancel: reset,
    keepMine: () => {
      const { draft: text, base, theirs: seen } = now()

      set({ base: seen ?? base })
      if (text !== null) void send(text)
    },
    keepTheirs: reset,
  }
}
