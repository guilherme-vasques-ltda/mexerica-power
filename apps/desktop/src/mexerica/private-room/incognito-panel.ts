import { useSyncExternalStore } from 'react'

/** Incognito beside a Bot's chat: which Bot it is open for, expanded, and how wide. */
export type IncognitoPanelState = { bot: string | null; expanded: boolean; width: number }

export const INCOGNITO_PANEL_MIN = 320
export const INCOGNITO_PANEL_MAX = 960
const DEFAULT: IncognitoPanelState = { bot: null, expanded: false, width: 400 }

const listeners = new Set<() => void>()
let state = DEFAULT
let opening = 0
/** When the person last opened the panel; null once an attempt answered that click. */
let askedAt: number | null = null
const ASKED_MS = 60_000

export const clampIncognitoWidth = (width: number) =>
  Math.round(Math.min(INCOGNITO_PANEL_MAX, Math.max(INCOGNITO_PANEL_MIN, width)))

/**
 * Changes the panel. Nothing is remembered across reloads: an incognito chat
 * lives only while its panel is open, so a reload starts with it closed.
 */
export function setIncognitoPanel(patch: Partial<IncognitoPanelState>) {
  const next = { ...state, ...patch }

  next.width = clampIncognitoWidth(next.width)
  if (!next.bot) next.expanded = false
  if (next.bot !== state.bot) {
    opening += 1
    askedAt = next.bot ? Date.now() : null
  }
  state = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const incognitoPanel = (): IncognitoPanelState => state
export const incognitoOpening = () => opening

/**
 * Whether the attempt about to start answers a click: true once per opening, and only within a
 * minute of it. A panel left open tries again when its chat comes back, and nobody asked for that one.
 */
export function takeIncognitoClick(): boolean {
  const asked = askedAt !== null && Date.now() - askedAt < ASKED_MS

  askedAt = null

  return asked
}

export function useIncognitoPanel(): IncognitoPanelState {
  return useSyncExternalStore(subscribe, incognitoPanel, () => DEFAULT)
}
