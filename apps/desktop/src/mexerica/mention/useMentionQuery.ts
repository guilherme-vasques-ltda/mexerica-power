// The state of the composer's @ menu: the query at the caret, the highlighted row and the `@`
// the person closed with Escape (MEP-509).
import { useRef, useState } from 'react'

import { mentionQuery } from './query.ts'

type Spot = { node: Text; at: number }

export function useMentionQuery() {
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const typing = useRef<Spot | null>(null)
  const dismissed = useRef<Spot | null>(null)

  /** Reads what is typed before the caret; true when the menu follows it. */
  function track(caret: { node: Text; offset: number } | null): boolean {
    const next = caret ? mentionQuery(caret.node.data.slice(0, caret.offset)) : null

    typing.current =
      caret && next !== null ? { node: caret.node, at: caret.offset - next.length - 1 } : null
    // Escape keeps the menu closed for that `@`; another one opens it again.
    const closed =
      Boolean(next) &&
      dismissed.current?.node === typing.current?.node &&
      dismissed.current?.at === typing.current?.at

    if (!closed) dismissed.current = null
    setQuery(closed ? null : next)
    // After a space nothing is picked yet, so Enter sends the text as typed.
    setActive(next !== null && /\s$/.test(next) ? -1 : 0)

    return next !== null && !closed
  }

  function move(step: 1 | -1, length: number) {
    setActive((index) => (Math.max(index, step > 0 ? -1 : 0) + step + length) % length)
  }

  function dismiss() {
    dismissed.current = typing.current
    setQuery(null)
  }

  return { query, setQuery, active, setActive, track, move, dismiss }
}
