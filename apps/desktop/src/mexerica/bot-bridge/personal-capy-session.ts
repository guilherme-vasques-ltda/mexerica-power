import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { Scope } from './personal-capy-queries'

let current = { version: 0, pending: 0 }
const listeners = new Set<() => void>()
const empty: readonly string[] = []
let selection = { scope: '', ids: empty }
let opened = { scope: '', id: '' }

type Draft = { text: string; clientKey?: string; pending?: boolean }
const blank: Draft = { text: '' }
const drafts = new Map<string, Draft>()

/** Drafts and attempts belong to one person, team, connection and Captain. */
export const attemptsId = (scope: Scope, target: CapyTarget) =>
  JSON.stringify([
    scope.userId,
    scope.teamId,
    scope.epoch,
    target.revision,
    target.projectId,
    target.captain,
  ])

export const readDraft = (id: string) => drafts.get(id) ?? blank

function saveDraft(id: string, draft: Draft) {
  if (draft.text) drafts.set(id, draft)
  else drafts.delete(id)
  listeners.forEach((listener) => listener())
}

/** A send of this window, kept in memory until the history proves where it is. */
export type Attempt = {
  clientKey: string
  text: string
  state: 'sending' | 'received' | 'uncertain'
  sentAt: number
  receipt?: string
  seen?: 'in_conversation' | 'later_reply'
  slow?: boolean
  /** Retried from the list, where only the status line can say that it failed. */
  fromRow?: boolean
}
export type Delivery = 'sending' | 'received' | 'in_conversation' | 'later_reply' | 'unknown'
type Item = { id: string; source: 'user' | 'assistant'; clientKey?: string }
type Send = (text: string, clientKey: string) => Promise<{ id: string }>

const FAST_FOR_MS = 120_000
const none: readonly Attempt[] = []
const attempts = new Map<string, readonly Attempt[]>()

const newest = new Map<string, string>()

export const readAttempts = (id: string) => attempts.get(id) ?? none

/** The last send, or nothing once it was dismissed or settled: never an older one instead. */
export const newestAttempt = (id: string) =>
  readAttempts(id).find((item) => item.clientKey === newest.get(id))

const positionOf = (attempt: Attempt, items: readonly Item[]) =>
  items.findIndex(
    (item) =>
      item.source === 'user' &&
      (item.id === attempt.receipt || item.clientKey === attempt.clientKey),
  )

/** Only ids and keys prove anything: two messages with the same words are two messages. */
export function deliveryOf(attempt: Attempt, items: readonly Item[]): Delivery {
  const at = positionOf(attempt, items)

  if (at >= 0) {
    const later = items.slice(at + 1).some((item) => item.source === 'assistant')

    return later ? 'later_reply' : (attempt.seen ?? 'in_conversation')
  }

  return attempt.seen ?? (attempt.state === 'uncertain' ? 'unknown' : attempt.state)
}

function saveAttempts(id: string, list: readonly Attempt[]) {
  attempts.set(id, list)
  listeners.forEach((listener) => listener())
}

function updateAttempt(id: string, clientKey: string, update: Partial<Attempt>) {
  const list = readAttempts(id)

  if (!list.some((item) => item.clientKey === clientKey)) return false
  saveAttempts(
    id,
    list.map((item) => (item.clientKey === clientKey ? { ...item, ...update } : item)),
  )

  return true
}

/** One request with this key; the receipt id, unless it failed or the connection changed. */
async function deliver(id: string, text: string, clientKey: string, send: Send, fromRow?: boolean) {
  const attempt: Attempt = { clientKey, text, state: 'sending', sentAt: Date.now(), fromRow }

  newest.set(id, clientKey)

  saveAttempts(id, [...readAttempts(id).filter((item) => item.clientKey !== clientKey), attempt])
  try {
    const receipt = await send(text.trim(), clientKey)

    if (updateAttempt(id, clientKey, { state: 'received', receipt: receipt.id })) return receipt.id
  } catch {
    // The history may already have proved it arrived.
    if (!readAttempts(id).find((item) => item.clientKey === clientKey)?.receipt)
      updateAttempt(id, clientKey, { state: 'uncertain' })
  }
}

export function observeHistory(id: string, items: readonly Item[]) {
  for (const attempt of readAttempts(id)) {
    const item = items[positionOf(attempt, items)]
    const seen = deliveryOf(attempt, items)

    if (!item || (seen !== 'in_conversation' && seen !== 'later_reply') || seen === attempt.seen)
      continue
    updateAttempt(id, attempt.clientKey, { state: 'received', receipt: item.id, seen })
    if (readDraft(id).clientKey === attempt.clientKey) saveDraft(id, blank)
  }
}

/** Stops listing and following one send. Nothing is sent, and nothing changes in Capy. */
export const dismissAttempt = (id: string, clientKey: string) =>
  saveAttempts(
    id,
    readAttempts(id).filter((item) => item.clientKey !== clientKey),
  )

/** Leaving a conversation: what the history already showed does not come back. */
export function settleAttempts(id: string) {
  const list = readAttempts(id)

  if (list.some((item) => item.seen))
    saveAttempts(
      id,
      list.filter((item) => !item.seen),
    )
}

export const awaitsReply = (id: string) =>
  readAttempts(id).some(
    (item) => !item.slow && item.seen !== 'later_reply' && Date.now() - item.sentAt < FAST_FOR_MS,
  )

export function slowDown(id: string) {
  if (awaitsReply(id))
    saveAttempts(
      id,
      readAttempts(id).map((item) => ({ ...item, slow: true })),
    )
}

export function editDraft(id: string, text: string) {
  const draft = readDraft(id)

  if (!draft.pending) saveDraft(id, { text })
}

export async function sendDraft(id: string, send: Send) {
  const draft = readDraft(id)

  if (!draft.text.trim() || draft.pending) return
  const clientKey = draft.clientKey ?? crypto.randomUUID()
  const attempt = { text: draft.text, clientKey, pending: true }

  saveDraft(id, attempt)
  const receipt = await deliver(id, draft.text, clientKey, send)

  if (readDraft(id) !== attempt) return
  saveDraft(id, receipt === undefined ? { text: draft.text, clientKey } : blank)

  return receipt
}

/** Only from a click: the same key, text and target as the first time. */
export async function resend(id: string, clientKey: string, send: Send) {
  const attempt = readAttempts(id).find((item) => item.clientKey === clientKey)

  if (attempt?.state !== 'uncertain') return

  return readDraft(id).clientKey === clientKey
    ? sendDraft(id, send)
    : deliver(id, attempt.text, clientKey, send, true)
}

export function selectedCaptains(scope: string) {
  return selection.scope === scope ? selection.ids : empty
}

export function selectCaptain(scope: string, id: string, selected: boolean) {
  const ids = selectedCaptains(scope).filter((value) => value !== id)

  if (selected && ids.length < 10) ids.push(id)
  selection = { scope, ids }
  listeners.forEach((listener) => listener())
}

export function openedCaptain(scope: string) {
  return opened.scope === scope ? opened.id : ''
}

export function openCaptain(scope: string, id: string) {
  opened = { scope, id }
  listeners.forEach((listener) => listener())
}

export const capyConnectionState = () => current

export function subscribeCapyConnection(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function change(pending: number) {
  current = { version: current.version + 1, pending: current.pending + pending }
  listeners.forEach((listener) => listener())
}

export async function duringCapyConnectionChange<T>(call: () => Promise<T>) {
  change(1)
  try {
    const result = await call()

    drafts.clear()
    attempts.clear()
    newest.clear()
    selection = { scope: '', ids: empty }
    opened = { scope: '', id: '' }

    return result
  } finally {
    change(-1)
  }
}

export function nextCapyPage(pages: (string | undefined)[], cursor: string) {
  return pages.includes(cursor) ? pages : [...pages, cursor]
}

export function previousCapyPage(pages: (string | undefined)[]) {
  return pages.length > 1 ? pages.slice(0, -1) : pages
}
