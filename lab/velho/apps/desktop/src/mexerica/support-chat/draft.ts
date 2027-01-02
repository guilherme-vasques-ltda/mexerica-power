import { useSyncExternalStore } from 'react'

import type { SupportDraft } from '../../../shared/mexerica/support-chat'

// What is written and not sent yet, per conversation, while the app is open: leaving the page or a
// send that fails after it keeps the text. One id per text, so sending the same one again after a
// failure can never leave it there twice.
const drafts = new Map<string, SupportDraft>()
const listeners = new Set<() => void>()

export const supportDraftPending = () =>
  [...drafts.values()].some(({ text }) => Boolean(text.trim()))

function read(key: string): SupportDraft {
  const kept = drafts.get(key)

  if (kept) return kept
  const draft = { clientId: crypto.randomUUID(), text: '' }

  drafts.set(key, draft)

  return draft
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export const draftKey = (userId: string, id: string | null) => `${userId}:${id ?? 'new'}`

export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => read(key))

export function writeDraft(key: string, text: string) {
  drafts.set(key, { clientId: crypto.randomUUID(), text })
  for (const listener of listeners) listener()
}

/** Drops the draft that was sent, unless another text took its place. */
export function dropDraft(key: string, clientId: string) {
  if (drafts.get(key)?.clientId === clientId) writeDraft(key, '')
}
