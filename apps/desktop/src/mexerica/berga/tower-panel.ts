import { useSyncExternalStore } from 'react'

/** The Control tower beside BERGA's chat: whether it is open, expanded, and how wide. */
export type TowerPanelState = { open: boolean; expanded: boolean; width: number }

const KEY = 'mexerica.berga.towerPanel'

export const TOWER_PANEL_MIN = 320
export const TOWER_PANEL_MAX = 960
const DEFAULT: TowerPanelState = { open: false, expanded: false, width: 420 }

const listeners = new Set<() => void>()

export const clampTowerWidth = (width: number) =>
  Math.round(Math.min(TOWER_PANEL_MAX, Math.max(TOWER_PANEL_MIN, width)))

function read(): TowerPanelState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<TowerPanelState> | null

    if (!raw || typeof raw !== 'object') return DEFAULT

    return {
      open: raw.open === true,
      expanded: raw.expanded === true,
      width: typeof raw.width === 'number' ? clampTowerWidth(raw.width) : DEFAULT.width,
    }
  } catch {
    return DEFAULT
  }
}

let state: TowerPanelState | undefined

function current(): TowerPanelState {
  state ??= typeof localStorage === 'undefined' ? DEFAULT : read()

  return state
}

/** Changes the panel and remembers it across reloads. */
export function setTowerPanel(patch: Partial<TowerPanelState>) {
  const next = { ...current(), ...patch }

  next.width = clampTowerWidth(next.width)
  if (!next.open) next.expanded = false
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Not remembered, still shown.
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useTowerPanel(): TowerPanelState {
  return useSyncExternalStore(subscribe, current, () => DEFAULT)
}

/** For tests: forget what was read, so the next read comes from storage. */
export function resetTowerPanelForTest() {
  state = undefined
}
