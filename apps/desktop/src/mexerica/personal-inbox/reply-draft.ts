// What the person wrote and not yet sent, kept on this device for one account and one item. It is
// only erased once the reply is known to have been sent.
import { useSyncExternalStore } from 'react'

import { accountScoped } from '../../app/accountStorage'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'

import type { InboxReplyOutcome } from '../../../shared/mexerica/personal-inbox'

export type ReplyDraft = {
  text: string
  /** Kept while the same text may already be on its way, so it is never sent twice. */
  operationId?: string
  /** Why it is not sent; `unconfirmed` when it may have been. */
  problem?: string
}

export const UNCONFIRMED = 'unconfirmed'

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

const keyOf = (itemKey: string) => accountScoped(`mexerica.inboxReply:${itemKey}`)

const parse = (stored: string | null): ReplyDraft => {
  try {
    const draft = JSON.parse(stored ?? '') as ReplyDraft

    return typeof draft?.text === 'string' ? draft : { text: '' }
  } catch {
    return { text: '' }
  }
}

export const readDraft = (itemKey: string): ReplyDraft => parse(readLocalStorage(keyOf(itemKey)))

export function writeDraft(itemKey: string, draft: ReplyDraft | null) {
  // The stored value has no remove: an empty string reads back as no draft.
  writeLocalStorage(keyOf(itemKey), draft?.text ? JSON.stringify(draft) : '')
  for (const listener of listeners) listener()
}

export function useReplyDraft(itemKey: string): ReplyDraft {
  return parse(useSyncExternalStore(subscribe, () => readLocalStorage(keyOf(itemKey))))
}

/** What the server's answer, or the lack of one, leaves of the draft. */
function after(draft: ReplyDraft, outcome: InboxReplyOutcome): ReplyDraft | null {
  const { text, operationId } = draft

  if ('state' in outcome) {
    if (outcome.state === 'sent') return null
    if (outcome.state === 'failed') return { text, problem: outcome.reason ?? 'rejected' }

    return { text, operationId, problem: UNCONFIRMED }
  }
  // Never reached the server: the same operation goes again, in case it still arrives.
  if (outcome.error === 'personal_inbox_reply_missing') {
    return { text, operationId, problem: outcome.error }
  }
  // The server's own refusals send nothing; any other failure may have come after the send.
  if (outcome.error.startsWith('personal_inbox_')) return { text, problem: outcome.error }

  return { text, operationId, problem: UNCONFIRMED }
}

/** Applies an answer to the draft, unless the draft has moved on to another reply. */
export function settleDraft(itemKey: string, operationId: string, outcome: InboxReplyOutcome) {
  const draft = readDraft(itemKey)

  if (draft.operationId === operationId) writeDraft(itemKey, after(draft, outcome))
}
