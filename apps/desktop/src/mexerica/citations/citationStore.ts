// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import {
  citationIdentityKey,
  createCitationItem,
  sanitizeCitationComment,
} from './citationModel.ts'

import type { CitationInput, CitationItem } from './citationModel.ts'

const EMPTY: readonly CitationItem[] = Object.freeze([])

const store = new Map<string, CitationItem[]>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeCitations(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function getCitations(draftKey: string | undefined): readonly CitationItem[] {
  if (!draftKey) return EMPTY

  return store.get(draftKey) ?? EMPTY
}

/**
 * Adds a citation to `draftKey`. Deduplicates identical source+excerpt entries
 * by updating comment (when provided) and timestamp instead of duplicating.
 */
export function addCitation(
  draftKey: string | undefined,
  input: CitationInput,
  opts?: { id?: string; now?: number },
): CitationItem | null {
  if (!draftKey) return null
  const item = createCitationItem(input, opts?.id, opts?.now)

  if (!item) return null
  const key = citationIdentityKey(item.source, item.excerpt)
  const existing = store.get(draftKey) ?? []
  const matchIndex = existing.findIndex(
    (entry) => citationIdentityKey(entry.source, entry.excerpt) === key,
  )

  if (matchIndex >= 0) {
    const prev = existing[matchIndex]
    const updated: CitationItem = {
      ...prev,
      comment: item.comment !== undefined ? item.comment : prev.comment,
      createdAt: item.createdAt,
    }
    const next = existing.slice()

    next[matchIndex] = updated
    store.set(draftKey, next)
    emit()

    return updated
  }

  store.set(draftKey, [...existing, item])
  emit()

  return item
}

export function removeCitation(draftKey: string | undefined, id: string): void {
  if (!draftKey) return
  const existing = store.get(draftKey)

  if (!existing) return
  const next = existing.filter((entry) => entry.id !== id)

  if (next.length === existing.length) return
  if (next.length === 0) store.delete(draftKey)
  else store.set(draftKey, next)
  emit()
}

export function updateCitationComment(
  draftKey: string | undefined,
  id: string,
  comment: string | undefined,
): void {
  if (!draftKey) return
  const existing = store.get(draftKey)

  if (!existing) return
  const idx = existing.findIndex((entry) => entry.id === id)

  if (idx < 0) return
  const cleaned = sanitizeCitationComment(comment)
  const prev = existing[idx]

  if (prev.comment === cleaned) return
  const next = existing.slice()

  next[idx] = cleaned !== undefined ? { ...prev, comment: cleaned } : { ...prev }
  if (cleaned === undefined) delete next[idx].comment
  store.set(draftKey, next)
  emit()
}

export function clearCitations(draftKey: string | undefined): CitationItem[] {
  if (!draftKey) return []
  const existing = store.get(draftKey)

  if (!existing || existing.length === 0) return []
  store.delete(draftKey)
  emit()

  return existing
}

export function restoreCitations(
  draftKey: string | undefined,
  items: readonly CitationItem[],
): void {
  if (!draftKey || items.length === 0) return
  const existing = store.get(draftKey) ?? []
  const seen = new Set(existing.map((entry) => entry.id))
  const toRestore = items.filter((item) => !seen.has(item.id))

  if (toRestore.length === 0) return
  store.set(draftKey, [...toRestore, ...existing])
  emit()
}

export function useDraftCitations(draftKey: string | undefined): readonly CitationItem[] {
  return useSyncExternalStore(
    subscribeCitations,
    () => getCitations(draftKey),
    () => EMPTY,
  )
}
