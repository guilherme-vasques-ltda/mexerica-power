// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseReviewDraft } from '../../../mexerica/mention/reviewerDraft.ts'
import { parseMentionSpans } from './draftMentionSpans.ts'
import { parseMentions } from './messageMentionText.ts'

import type { AgentMessageMention } from '../../../api/agent-types'
import type { DraftMentionSpan } from './draftMentionSpans.ts'

export type ComposerDraft = {
  text: string
  filePaths: string[]
  folderPaths: string[]
  deferredPreviewPaths?: string[]
  mentions?: AgentMessageMention[]
  mentionSpans?: DraftMentionSpan[]
  reviewer?: import('../../../mexerica/mention/reviewerDraft.ts').ReviewDraft
}

type StoredDraft = ComposerDraft & { updatedAt: number }
type DraftStore = { owner: string | null; drafts: Record<string, StoredDraft> }
type SerializedDraft = StoredDraft & { deferredFileSlots?: unknown }
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

const STORAGE_KEY = 'nuphos.agent.composerDrafts.v1'
const MAX_DRAFTS = 50
const MAX_TEXT_LENGTH = 100_000

// A draft too long for storage stays here until the app reloads. Cut short,
// it would come back with half a pasted-text block in it.
const unsaved = new Map<string, ComposerDraft>()
let unsavedOwner: string | null = null
const draftListeners = new Set<() => void>()
let draftRevision = 0

function draftsChanged() {
  draftRevision++
  for (const listener of draftListeners) listener()
}

function storageChanged(event: StorageEvent) {
  if (event.key === null || event.key === STORAGE_KEY) draftsChanged()
}

export function subscribeComposerDrafts(listener: () => void) {
  if (!draftListeners.size) window.addEventListener('storage', storageChanged)
  draftListeners.add(listener)

  return () => {
    draftListeners.delete(listener)
    if (!draftListeners.size) window.removeEventListener('storage', storageChanged)
  }
}

export function composerDraftRevision() {
  return draftRevision
}

/** The sidebar shares one set of keys per team and never receives the draft contents. */
export function composerTextDraftKeys(
  userId: string | undefined,
  teamId: string,
  storage = defaultStorage(),
): ReadonlySet<string> {
  const keys = new Set<string>()

  if (!userId || !teamId) return keys
  const store = read(storage)

  if (store.owner !== userId) return keys
  const index = (key: string, draft: ComposerDraft) => {
    if (!key.startsWith(`${teamId}:`)) return
    if (draft.text.trim()) keys.add(key)
    else keys.delete(key)
  }

  for (const [key, draft] of Object.entries(store.drafts)) index(key, draft)
  if (unsavedOwner === userId) for (const [key, draft] of unsaved) index(key, draft)

  return keys
}

export function composerDraftPending() {
  const raw = localStorage.getItem(STORAGE_KEY)
  const store = raw === null ? null : (JSON.parse(raw) as DraftStore | null)

  return unsaved.size > 0 || Object.keys(store?.drafts ?? {}).length > 0
}

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function decodeDraft(value: SerializedDraft | null): StoredDraft | null {
  if (typeof value?.text !== 'string') return null
  const paths = strings(value.filePaths)
  const deferred = strings(value.deferredPreviewPaths)

  const slots: unknown[] = Array.isArray(value.deferredFileSlots) ? value.deferredFileSlots : []

  for (const slot of slots) {
    if (!Array.isArray(slot)) continue
    const [index, path] = slot as unknown[]

    if (typeof index !== 'number' || !Number.isSafeInteger(index) || typeof path !== 'string')
      continue
    paths.splice(index, 0, path)
    deferred.push(path)
  }

  const mentions = parseMentions(value.mentions)
  const mentionSpans = parseMentionSpans(value.mentionSpans)
  const reviewer = parseReviewDraft(value.reviewer)

  return {
    text: value.text,
    filePaths: paths,
    folderPaths: strings(value.folderPaths),
    ...(deferred.length > 0 && { deferredPreviewPaths: deferred }),
    ...(mentions?.length && { mentions }),
    ...(mentionSpans?.length && { mentionSpans }),
    ...(reviewer && { reviewer }),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
  }
}

function read(storage: Pick<Storage, 'getItem'> | undefined): DraftStore {
  try {
    const parsed = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as {
      owner?: unknown
      drafts?: Record<string, SerializedDraft | null>
    } | null
    const drafts: Record<string, StoredDraft> = {}

    for (const [key, value] of Object.entries(parsed?.drafts ?? {})) {
      const draft = decodeDraft(value)

      if (draft) drafts[key] = draft
    }

    return { owner: typeof parsed?.owner === 'string' ? parsed.owner : null, drafts }
  } catch {
    return { owner: null, drafts: {} }
  }
}

function encodeDraft({ filePaths, deferredPreviewPaths, ...draft }: StoredDraft): SerializedDraft {
  if (!deferredPreviewPaths?.length) return { ...draft, filePaths }
  const deferred = new Set(deferredPreviewPaths)
  const approvedPaths: string[] = []
  const deferredFileSlots: [number, string][] = []

  filePaths.forEach((path, index) => {
    if (deferred.has(path)) deferredFileSlots.push([index, path])
    else approvedPaths.push(path)
  })

  return {
    ...draft,
    filePaths: approvedPaths,
    folderPaths: draft.folderPaths.filter((path) => !deferred.has(path)),
    deferredFileSlots,
  }
}

function write(storage: Storage | undefined, store: DraftStore): boolean {
  try {
    const drafts = Object.fromEntries(
      Object.entries(store.drafts).map(([key, draft]) => [key, encodeDraft(draft)]),
    )

    storage?.setItem(STORAGE_KEY, JSON.stringify({ owner: store.owner, drafts }))

    return true
  } catch {
    // Quota or blocked storage: a draft is a convenience, never an error.
    return false
  }
}

/** One draft per conversation. */
export function composerDraftKey(teamId: string | undefined, sessionId: string): string {
  return `${teamId ?? 'no-team'}:${sessionId}`
}

/**
 * One draft per new-conversation composer: each pane and tab (`surface`) has
 * its own, so a split or a new tab starts empty. The first pane keeps the key
 * all of them shared before, so the draft it saved is still there.
 */
export function newChatDraftKey(teamId: string | undefined, surface: string): string {
  // 'primary' is PRIMARY_PANE_ID, the window's first pane.
  return composerDraftKey(teamId, surface === 'primary' ? 'new' : `new:${surface}`)
}

/** Bind drafts to the signed-in account; another account's drafts are dropped. */
export function claimComposerDrafts(userId: string, storage = defaultStorage()): void {
  const store = read(storage)

  if (store.owner === userId) return
  unsaved.clear()
  unsavedOwner = userId
  write(storage, { owner: userId, drafts: {} })
  draftsChanged()
}

export function clearComposerDrafts(storage = defaultStorage()): void {
  unsaved.clear()
  unsavedOwner = null
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Blocked storage has nothing to clear.
  }
  draftsChanged()
}

export function loadComposerDraft(key: string, storage = defaultStorage()): ComposerDraft | null {
  const store = read(storage)

  if (!store.owner) return null
  const draft = (unsavedOwner === store.owner ? unsaved.get(key) : undefined) ?? store.drafts[key]

  return draft
    ? {
        text: draft.text,
        filePaths: draft.filePaths,
        folderPaths: draft.folderPaths,
        ...(draft.deferredPreviewPaths?.length && {
          deferredPreviewPaths: draft.deferredPreviewPaths,
        }),
        ...(draft.mentions?.length ? { mentions: draft.mentions } : {}),
        ...(draft.mentionSpans?.length ? { mentionSpans: draft.mentionSpans } : {}),
        ...(draft.reviewer ? { reviewer: draft.reviewer } : {}),
      }
    : null
}

export const storedDraftText = (key: string) => read(defaultStorage()).drafts[key]?.text

/** An empty draft removes the entry, so a sent message never comes back. */
export function saveComposerDraft(
  key: string,
  draft: ComposerDraft,
  storage = defaultStorage(),
  now = Date.now(),
): void {
  const store = read(storage)

  if (!store.owner) return
  const drafts = { ...store.drafts }
  const empty = !draft.text.trim() && draft.filePaths.length === 0
  const tooLong = draft.text.length > MAX_TEXT_LENGTH

  if (unsavedOwner !== store.owner) {
    unsaved.clear()
    unsavedOwner = store.owner
  }
  const hadUnsaved = unsaved.delete(key)

  if (tooLong && !empty) unsaved.set(key, draft)
  if (empty || tooLong) {
    if (!(key in drafts)) {
      if (hadUnsaved || !empty) draftsChanged()

      return
    }
    delete drafts[key]
  } else {
    drafts[key] = { ...draft, updatedAt: now }
  }
  const kept = Object.entries(drafts)
    .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_DRAFTS)

  if (!write(storage, { owner: store.owner, drafts: Object.fromEntries(kept) }) && !empty)
    unsaved.set(key, draft)
  draftsChanged()
}

/** A draft written by another window while this one waits for a connector. */
export function composerDraftStorageChanged(event: StorageEvent, key: string) {
  if (event.key === null) return true
  if (event.key !== STORAGE_KEY) return false
  const old = read({ getItem: () => event.oldValue })
  const next = read({ getItem: () => event.newValue })

  return (
    old.owner !== next.owner || JSON.stringify(old.drafts[key]) !== JSON.stringify(next.drafts[key])
  )
}
