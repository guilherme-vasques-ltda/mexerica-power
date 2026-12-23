import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

export const SEARCH_IN_FILES_KEY = 'mexerica.searchInFiles'

const listeners = new Set<() => void>()
/** The server says it in every answer; an older one never does, and the option stays out. */
let offered = false
let current = snapshot()

function snapshot() {
  const chosen = readLocalStorage(SEARCH_IN_FILES_KEY) === 'on'

  return { chosen, offered, on: chosen && offered }
}

function changed() {
  current = snapshot()
  for (const listener of listeners) listener()
}

export function setSearchInFiles(on: boolean): void {
  writeLocalStorage(SEARCH_IN_FILES_KEY, on ? 'on' : 'off')
  changed()
}

export function setSearchInFilesOffered(next: boolean): void {
  if (offered === next) return
  offered = next
  changed()
}

export const readSearchInFiles = () => current

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/** Whether the search also looks inside files: off until the person turns it on, on this device. */
export const useSearchInFiles = () => useSyncExternalStore(subscribe, readSearchInFiles)
