// What the Connect your AI section is showing, kept in memory only, so a person who leaves it
// half done finds it again. The key is never kept here: it is typed again.

import type { ConnectAiProvider } from './catalog'

export type CardId = ConnectAiProvider['id'] | 'mexerica' | 'other'

export type CardsDraft = { selected: CardId | null; url: string; model: string }

export const EMPTY: CardsDraft = { selected: null, url: '', model: '' }
let left: CardsDraft = EMPTY

export const leftDraft = () => left

export function keepDraft(draft: CardsDraft) {
  left = draft
}

export function dropDraft() {
  left = EMPTY
}
