import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../../app/localStorage'

const KEY = 'mexerica.berga.towerColumn'

export const COLUMN_MIN = 280
export const COLUMN_MAX = 480
const COLUMN_DEFAULT = 312

/** A chat narrower than this starts with the column collapsed. */
export const NARROW_CHAT = 1100

type Saved = { open?: boolean; width: number }

const listeners = new Set<() => void>()
const clamp = (width: number) => Math.round(Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, width)))

function read(): Saved {
  try {
    const raw = JSON.parse(readLocalStorage(KEY) ?? 'null') as Partial<Saved> | null

    return {
      open: typeof raw?.open === 'boolean' ? raw.open : undefined,
      width: typeof raw?.width === 'number' ? clamp(raw.width) : COLUMN_DEFAULT,
    }
  } catch {
    return { width: COLUMN_DEFAULT }
  }
}

let saved: Saved | undefined
let chosen: boolean | undefined
let narrow = false
let summary = false
let snapshot: { open: boolean; width: number } | undefined
let waiting = 0

function current() {
  saved ??= read()
  const open = !summary && (chosen ?? (narrow ? false : (saved.open ?? true)))

  if (snapshot?.open !== open || snapshot.width !== saved.width)
    snapshot = { open, width: saved.width }

  return snapshot
}

const emit = () => {
  for (const listener of listeners) listener()
}

/** The person's own choice, remembered across reloads. */
export function setTowerColumn(patch: { open?: boolean; width?: number }) {
  saved ??= read()
  if (patch.open !== undefined) chosen = patch.open
  saved = { open: patch.open ?? saved.open, width: clamp(patch.width ?? saved.width) }
  writeLocalStorage(KEY, JSON.stringify(saved))
  emit()
}

/** What the chat around the column says: too narrow, or the summary panel has the right edge. */
export function setTowerColumnContext(context: { narrow?: boolean; summary?: boolean }) {
  narrow = context.narrow ?? narrow
  summary = context.summary ?? summary
  emit()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useTowerColumn() {
  return useSyncExternalStore(subscribe, current, current)
}

/** How much waits while the column is collapsed, for the line above the box. */
export function setTowerWaiting(count: number) {
  waiting = count
  emit()
}

const readWaiting = () => waiting

export function useTowerWaiting() {
  return useSyncExternalStore(subscribe, readWaiting, readWaiting)
}

export function resetTowerColumnForTest() {
  waiting = 0
  saved = undefined
  chosen = undefined
  snapshot = undefined
  narrow = false
  summary = false
}
