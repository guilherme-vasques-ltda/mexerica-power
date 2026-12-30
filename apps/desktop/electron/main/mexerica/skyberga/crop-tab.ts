// A crop that is already in sight stays good when only the title of its window changes, as a page
// that counts messages does. The helper numbers the tab it sees, and only for the browsers where
// that was proven; without a number, the title counts as before. Nothing else may use this: taking
// the picture, clicks, keys and pins compare the whole window.
import { ordinaryOrigin } from './browser-page.ts'

import type { Surface } from './safety-gate.ts'

export type CropTab = {
  appPid: number
  windowId: number
  startTime: string
  origin: string
  tab: string
}

const TAB = /^[\da-f-]{36}:\d{1,9}$/i

export function cropTab(seen: Surface | null | undefined): CropTab | null {
  const origin = seen && ordinaryOrigin(seen.pages)

  return seen && origin && seen.startTime && seen.tab && TAB.test(seen.tab)
    ? {
        appPid: seen.appPid,
        windowId: seen.windowId,
        startTime: seen.startTime,
        origin,
        tab: seen.tab,
      }
    : null
}

export function sameTab(a: CropTab | null, b: CropTab | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.appPid === b.appPid &&
    a.windowId === b.windowId &&
    a.startTime === b.startTime &&
    a.origin === b.origin &&
    a.tab === b.tab
  )
}
