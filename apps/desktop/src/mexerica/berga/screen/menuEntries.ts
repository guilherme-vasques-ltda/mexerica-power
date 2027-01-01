import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'

import type { ReactNode } from 'react'

/** What left a button in Berga's new screen and is now a row in one of its menus. */
export type MenuEntryId =
  | 'summary'
  | 'requests'
  | 'reminder'
  | 'incognito'
  | 'advice'
  | 'decisions'
  | 'council-settings'
  | 'plan'
  | 'computer'
  | 'memory'
  | 'context'

export type MenuEntry = {
  label: string
  /** Lines under the label. */
  hint?: string
  selected?: boolean
  className?: string
  icon: ReactNode
  onSelect?: () => void
}

type Entries = Partial<Record<MenuEntryId, MenuEntry>>

const NONE: Entries = {}
const panes = new Map<string, Entries>()
const listeners = new Set<() => void>()

function publish(paneId: string, id: MenuEntryId, entry: MenuEntry | undefined) {
  panes.set(paneId, { ...panes.get(paneId), [id]: entry })
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useMenuEntries(): Entries {
  const paneId = usePaneId()
  const read = () => panes.get(paneId) ?? NONE

  return useSyncExternalStore(subscribe, read, read)
}

/**
 * Rendered by the component that owns a function, where it used to draw its button: the row is in
 * the menu exactly while the button would have been on screen.
 */
export function BergaMenuEntry({ id, ...entry }: MenuEntry & { id: MenuEntryId }) {
  const paneId = usePaneId()
  const latest = useRef(entry)
  const { label, hint, selected, className } = entry
  const selectable = Boolean(entry.onSelect)

  useLayoutEffect(() => {
    latest.current = entry
  })
  useEffect(() => {
    publish(paneId, id, {
      label,
      hint,
      selected,
      className,
      icon: latest.current.icon,
      onSelect: selectable ? () => latest.current.onSelect?.() : undefined,
    })

    return () => publish(paneId, id, undefined)
  }, [paneId, id, label, hint, selected, className, selectable])

  return null
}
