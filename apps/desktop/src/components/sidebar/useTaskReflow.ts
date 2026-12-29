// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef } from 'react'

import type { RefObject } from 'react'

type Position = { top: number; row: HTMLElement; animation?: Animation }

/** A row's layout top in the list; transformed bounds are visual, so a running move is taken out. */
function layoutTop(row: HTMLElement, origin: number, animated: boolean) {
  const transform = animated ? getComputedStyle(row).transform : 'none'
  const shift = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m42 : 0

  return { top: row.getBoundingClientRect().top - origin - shift, shift }
}

/** Where the list's content starts on screen; read once, since reading `scrollTop` per row is slow. */
const listOrigin = (list: HTMLElement) => list.getBoundingClientRect().top - list.scrollTop

/**
 * Same rows in the same places, and no move to cancel for reduced motion. Resizes reach the
 * observer; anything else that opens or closes between rows also moves the last one.
 */
function settled(
  previous: Map<string, Position>,
  rows: HTMLElement[],
  origin: number,
  reduced: boolean,
) {
  if (!rows.length || rows.length !== previous.size) return false
  let index = 0

  for (const { row, animation } of previous.values())
    if (row !== rows[index++] || (reduced && animation)) return false
  const last = previous.get(rows[rows.length - 1].dataset.taskReflowKey ?? '')

  return (
    last !== undefined &&
    Math.abs(layoutTop(last.row, origin, Boolean(last.animation)).top - last.top) < 0.5
  )
}

/** Observe exactly the rows on screen; the set is updated in place. */
function watchRows(resize: ResizeObserver, watching: Set<HTMLElement>, on: { row: HTMLElement }[]) {
  const rows = new Set(on.map(({ row }) => row))

  for (const row of watching)
    if (!rows.has(row)) {
      resize.unobserve(row)
      watching.delete(row)
    }
  for (const row of rows)
    if (!watching.has(row)) {
      resize.observe(row)
      watching.add(row)
    }
}

/** Keep one continuous move per row, across inbox/read changes and status renders. */
export function useTaskReflow(root: RefObject<HTMLElement | null>) {
  const previous = useRef(new Map<string, Position>())
  const observer = useRef<ResizeObserver | null>(null)
  // Mutated in place, never replaced, so the cleanup below sees the live set.
  const observed = useRef(new Set<HTMLElement>())

  // A row collapsing or expanding through CSS (an archive in flight) moves the rows after it
  // without a render. Re-read their layout as it changes, so the render that finally removes
  // the row moves its neighbors from where they are, not back from where they were.
  useLayoutEffect(() => {
    const rows = observed.current
    const resize =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const list = root.current

            if (!list) return
            const origin = listOrigin(list)

            for (const position of previous.current.values())
              if (position.row.isConnected)
                position.top = layoutTop(position.row, origin, Boolean(position.animation)).top
          })

    observer.current = resize

    return () => {
      resize?.disconnect()
      observer.current = null
      rows.clear()
      for (const item of previous.current.values()) item.animation?.cancel()
    }
  }, [root])

  useLayoutEffect(() => {
    const list = root.current

    if (!list) return
    const origin = listOrigin(list)
    const rows = [...list.querySelectorAll<HTMLElement>('[data-task-reflow-key]')]
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // The list renders on every poll, almost always with nothing moved.
    if (settled(previous.current, rows, origin, reduced)) return
    // Read every layout before changing animations.
    const measured = rows.map((row) => {
      const key = row.dataset.taskReflowKey ?? ''
      const old = previous.current.get(key)

      return { key, row, old, ...layoutTop(row, origin, Boolean(old?.animation)) }
    })
    const next = new Map<string, Position>()

    for (const { key, row, top, shift, old } of measured) {
      const position: Position = { top, row }
      const unchanged = old?.row === row && Math.abs(old.top - top) < 0.5

      if (unchanged && !reduced) position.animation = old.animation
      else {
        old?.animation?.cancel()
        const dy = old ? old.top + shift - top : 0

        if (old && !reduced && Math.abs(dy) > 0.5)
          position.animation = row.animate(
            [{ transform: `translateY(${String(dy)}px)` }, { transform: 'translateY(0)' }],
            { duration: 250, easing: 'cubic-bezier(.22,1,.36,1)' },
          )
      }
      next.set(key, position)
    }
    for (const [key, old] of previous.current) if (!next.has(key)) old.animation?.cancel()
    previous.current = next

    if (observer.current) watchRows(observer.current, observed.current, measured)
  })
}
