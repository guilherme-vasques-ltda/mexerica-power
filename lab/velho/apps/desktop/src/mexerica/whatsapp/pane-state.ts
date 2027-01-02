import { useSyncExternalStore } from 'react'

/** What the WhatsApp panel beside a Bot's chat shows. */
export type PaneTab = 'conversations' | 'media' | 'settings'

const WIDTH_KEY = 'mexerica.whatsappPane.width'

export const PANE_WIDTH = { min: 420, max: 960, default: 640 } as const

const tabs = new Map<string, PaneTab>()
const listeners = new Set<() => void>()
let width = readWidth()

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function readWidth(): number {
  try {
    const stored = Number(localStorage.getItem(WIDTH_KEY))

    if (stored) return clampWidth(stored)
  } catch {
    // Without storage the panel opens at its default width.
  }

  return PANE_WIDTH.default
}

export function clampWidth(value: number): number {
  return Math.round(Math.min(PANE_WIDTH.max, Math.max(PANE_WIDTH.min, value)))
}

/** Opens the Bot's WhatsApp panel on a tab; the chat beside it stays as it was. */
export function openWhatsappPane(bot: string, tab: PaneTab): void {
  tabs.set(bot, tab)
  notify()
}

export function closeWhatsappPane(bot: string): void {
  if (tabs.delete(bot)) notify()
}

/** The open tab, or null while the Bot's panel is closed. Kept in memory only. */
export function useWhatsappPane(bot: string): PaneTab | null {
  return useSyncExternalStore(
    subscribe,
    () => tabs.get(bot) ?? null,
    () => null,
  )
}

/** The panel's width, the same for every Bot and kept across restarts. */
export function setWhatsappPaneWidth(next: number, save: boolean): void {
  width = clampWidth(next)
  if (save) {
    try {
      localStorage.setItem(WIDTH_KEY, String(width))
    } catch {
      // The width still holds until the app closes.
    }
  }
  notify()
}

export function useWhatsappPaneWidth(): number {
  return useSyncExternalStore(
    subscribe,
    () => width,
    () => PANE_WIDTH.default,
  )
}
