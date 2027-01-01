import { useLayoutEffect, useSyncExternalStore } from 'react'

const ATTRIBUTE = 'data-private-media'

// Kept in this window's memory only: a reload or another window starts covered.
const revealed = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

function notify() {
  version += 1
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function isPrivateMediaRevealed(key: string): boolean {
  return revealed.has(key)
}

export function setPrivateMediaRevealed(key: string, next: boolean): void {
  if (revealed.has(key) === next) return
  if (next) revealed.add(key)
  else revealed.delete(key)
  notify()
}

export function hideAllPrivateMedia(): void {
  if (revealed.size === 0) return
  revealed.clear()
  notify()
}

/** The stylesheet hides media while this attribute is on `<html>`, before React renders anything. */
export function coverPrivateMedia(on: boolean): void {
  if (typeof document !== 'undefined') {
    if (on) document.documentElement?.setAttribute?.(ATTRIBUTE, '')
    else document.documentElement?.removeAttribute?.(ATTRIBUTE)
  }
  hideAllPrivateMedia()
}

export function usePrivateMediaRevealed(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => revealed.has(key),
    () => false,
  )
}

/** Changes whenever anything is shown or hidden, for a reader of many keys. */
export function usePrivateMediaVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  )
}

/** Covers everything again when the account, team or conversation on screen changes or closes. */
export function useHideAgainOnChange(...scope: (string | null | undefined)[]): void {
  const key = JSON.stringify(scope)

  useLayoutEffect(() => hideAllPrivateMedia, [key])
}
