// The keys of the approved screen. They stay out of the way while the person types or a list or
// dialog is open.
import { useEffect, useRef } from 'react'

import type { Property } from './context'
import type { RefObject } from 'react'

const PICK: Record<string, Property> = { s: 'state', p: 'priority', a: 'assignee', l: 'labels' }
const BUSY = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]'

export type Shortcuts = {
  create: () => void
  help: () => void
  view: () => void
  search: () => void
  filter: (anchor: Element) => void
  pick: (property: Property, issueId: string, anchor: Element) => void
  mine: (issueId: string) => void
}

/** J, K and the arrows move among the issues on screen. */
function move(root: HTMLElement, step: number) {
  const all = [...root.querySelectorAll<HTMLElement>('[data-open]')]
  const at = all.indexOf(document.activeElement as HTMLElement)
  const next = all[at < 0 ? 0 : Math.max(0, Math.min(all.length - 1, at + step))]

  next?.focus()
  next?.scrollIntoView({ block: 'nearest' })
}

export function useShortcuts(root: RefObject<HTMLElement | null>, actions: Shortcuts) {
  const latest = useRef(actions)

  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const area = root.current
      const target = event.target as HTMLElement

      // Underneath the page of an issue the list is inert and keeps quiet.
      if (
        !area ||
        area.closest('[inert]') ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return
      // Only this area's keys: another pane of the app keeps its own.
      if (target !== document.body && !area.contains(target)) return
      if (target.closest(BUSY) || document.querySelector('[aria-modal="true"]')) return
      const key = event.key.toLowerCase()
      const step = { j: 1, arrowdown: 1, k: -1, arrowup: -1 }[key]
      const row = target.closest('[data-issue]')
      const issueId =
        target.closest<HTMLElement>('[data-open]')?.dataset.open ?? row?.getAttribute('data-issue')
      const filter = area.querySelector('[data-shortcut="filter"]')

      if (step) move(area, step)
      else if (key === 'c') latest.current.create()
      else if (key === '?') latest.current.help()
      else if (key === 'b') latest.current.view()
      else if (key === '/') latest.current.search()
      else if (key === 'f' && filter) latest.current.filter(filter)
      else if (PICK[key] && issueId) {
        const anchor = row?.querySelector(`[data-pick="${PICK[key]}"]`) ?? row!

        latest.current.pick(PICK[key], issueId, anchor)
      } else if (key === 'i' && issueId) latest.current.mine(issueId)
      else return
      event.preventDefault()
    }

    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [root])
}
