// Whether Vision reduces attached images on this computer. On by default.
import { useSyncExternalStore } from 'react'

export const REDUCE_IMAGES_KEY = 'mexerica.vision.reduceImages'

const listeners = new Set<() => void>()
let cache: boolean | undefined

/** The saved preference; only the stored value "0" turns reduction off. */
export function readReduceImages(): boolean {
  if (cache !== undefined) return cache
  try {
    cache = localStorage.getItem(REDUCE_IMAGES_KEY) !== '0'
  } catch {
    cache = true
  }

  return cache
}

export function setReduceImages(next: boolean): void {
  cache = next
  try {
    localStorage.setItem(REDUCE_IMAGES_KEY, next ? '1' : '0')
  } catch {
    // Without storage the choice lasts until the app closes.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useReduceImages(): boolean {
  return useSyncExternalStore(subscribe, readReduceImages, readReduceImages)
}

/** Forgets what was read, so a test starts from storage again. */
export function resetReduceImagesForTest(): void {
  cache = undefined
}
