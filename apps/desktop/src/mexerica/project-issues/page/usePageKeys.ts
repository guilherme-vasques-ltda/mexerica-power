// The keys of the page of an issue. Silent while typing or while a list or dialog is open.
import { useEffect, useRef } from 'react'

import { useOwnKeys } from '../useOwnKeys'

import type { Property } from '../context'
import type { RefObject } from 'react'

const PICK: Record<string, Property> = { s: 'state', p: 'priority', a: 'assignee', l: 'labels' }
const BUSY = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]'

export type PageKeys = {
  back: () => void
  step: (by: 1 | -1) => void
  create: () => void
  help: () => void
  pick: (property: Property, anchor: Element) => void
  mine: () => void
}

export function usePageKeys(root: RefObject<HTMLElement | null>, actions: PageKeys) {
  const latest = useRef(actions)
  const own = useOwnKeys(root)

  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const area = root.current
      const target = event.target as HTMLElement

      if (!area || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      // Only this area's keys: another pane of the app keeps its own.
      if (!own(target)) return
      if (target.closest(BUSY) || document.querySelector('[aria-modal="true"]')) return
      const key = event.key.toLowerCase()
      const anchor = PICK[key] && area.querySelector(`aside [data-pick="${PICK[key]}"]`)

      if (key === 'escape') latest.current.back()
      else if (key === 'j') latest.current.step(1)
      else if (key === 'k') latest.current.step(-1)
      else if (key === 'c') latest.current.create()
      else if (key === '?') latest.current.help()
      else if (key === 'i') latest.current.mine()
      else if (anchor) latest.current.pick(PICK[key], anchor)
      else return
      event.preventDefault()
    }

    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [root, own])
}
