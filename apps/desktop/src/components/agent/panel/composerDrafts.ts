// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ComposerMemberMention } from './composerMentionChips'
import type { ChannelBotMention } from '../../../api/mention-types'

export type ComposerDraft = {
  text: string
  filePaths: string[]
  folderPaths: string[]
  deferredPreviewPaths?: string[]
  /** A channel Bot's chips in `text`, each with its mode (MEP-792). */
  botMentions?: ChannelBotMention[]
  memberMentions?: ComposerMemberMention[]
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

/** The stored chips that are well formed; whether each still reads in the text is the restore's call. */
function mentionRanges(value: unknown): ComposerMemberMention[] {
  return Array.isArray(value)
    ? value.filter(
        (item: Partial<ComposerMemberMention> | null): item is ComposerMemberMention =>
          typeof item?.id === 'string' &&
          typeof item.displayName === 'string' &&
          typeof item.start === 'number' &&
          Number.isSafeInteger(item.start) &&
          item.start >= 0 &&
          typeof item.end === 'number' &&
          Number.isSafeInteger(item.end) &&
          item.end > item.start,
      )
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

  const bots = mentionRanges(value.botMentions).filter(
    (item): item is ChannelBotMention =>
      'mode' in item && (item.mode === 'wake' || item.mode === 'reference'),
  )
  const members = mentionRanges(value.memberMentions)

  return {
    text: value.text,
    filePaths: paths,
    folderPaths: strings(value.folderPaths),
    ...(deferred.length > 0 && { deferredPreviewPaths: deferred }),
    ...(bots.length > 0 && { botMentions: bots }),
    ...(members.length > 0 && { memberMentions: members }),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
  }
}

function read(storage: Storage | undefined): DraftStore {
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

function write(storage: Storage | undefined, store: DraftStore): void {
  try {
    const drafts = Object.fromEntries(
      Object.entries(store.drafts).map(([key, draft]) => [key, encodeDraft(draft)]),
    )

    storage?.setItem(STORAGE_KEY, JSON.stringify({ owner: store.owner, drafts }))
  } catch {
    // Quota or blocked storage: a draft is a convenience, never an error.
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
  write(storage, { owner: userId, drafts: {} })
}

export function clearComposerDrafts(storage = defaultStorage()): void {
  unsaved.clear()
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Blocked storage has nothing to clear.
  }
}

export function loadComposerDraft(key: string, storage = defaultStorage()): ComposerDraft | null {
  const store = read(storage)

  if (!store.owner) return null
  const draft = unsaved.get(key) ?? store.drafts[key]

  return draft
    ? {
        text: draft.text,
        filePaths: draft.filePaths,
        folderPaths: draft.folderPaths,
        ...(draft.deferredPreviewPaths?.length && {
          deferredPreviewPaths: draft.deferredPreviewPaths,
        }),
        ...(draft.botMentions?.length && { botMentions: draft.botMentions }),
        ...(draft.memberMentions?.length && { memberMentions: draft.memberMentions }),
      }
    : null
}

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

  unsaved.delete(key)
  if (tooLong && !empty) unsaved.set(key, draft)
  if (empty || tooLong) {
    if (!(key in drafts)) return
    delete drafts[key]
  } else {
    drafts[key] = { ...draft, updatedAt: now }
  }
  const kept = Object.entries(drafts)
    .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_DRAFTS)

  write(storage, { owner: store.owner, drafts: Object.fromEntries(kept) })
}
