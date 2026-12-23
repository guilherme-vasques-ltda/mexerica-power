import { useSyncExternalStore } from 'react'

import type { MessageSearchHit } from '../../../shared/mexerica/message-search'

let asked: MessageSearchHit | null = null
const listeners = new Set<() => void>()

export function showFoundPdf(hit: MessageSearchHit | null): void {
  asked = hit
  for (const listener of listeners) listener()
}

/** Opens a PDF whose text was found; false when the result is not one. */
export function openFoundPdf(hit: MessageSearchHit): boolean {
  if (!hit.attachment?.page || !hit.attachment.groupId || !hit.attachment.fileId) return false
  showFoundPdf(hit)

  return true
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useFoundPdf = () => useSyncExternalStore(subscribe, () => asked)
