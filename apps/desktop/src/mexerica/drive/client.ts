import { parseFile, parseFileListing } from '../files/contract'

import { MAX_DRIVE_UPLOAD } from './contract'

import type {
  DriveAction,
  DriveChoices,
  DriveDoc,
  DriveEntry,
  DriveFound,
  DriveHost,
  DriveInput,
  DriveOperation,
  DriveRequest,
  DriveReview,
  ReviewAction,
  ReviewDraft,
  DriveRecovery,
  DriveTarget,
  LinkedItem,
  PublicLink,
  PublicLinkInventoryItem,
  WikiSuggestion,
  WikiSuggestionDecision,
  WikiSuggestionDraft,
} from './contract'
import type { StoredFile } from '../files/contract'

export async function request<T>(teamId: string, op: DriveOperation): Promise<T> {
  const response = await window.api.mexericaDrive(teamId, op)

  if (!response.ok) throw Object.assign(new Error(response.message), { status: response.status })

  return response.value as T
}

export function driveAccessRejected(error: unknown) {
  const status = (error as { status?: number } | null)?.status

  return status === 401 || status === 403 || status === 404
}

async function driveFlag(
  name:
    | 'botStorageDocuments'
    | 'driveMove'
    | 'driveOwnPlace'
    | 'driveFolders'
    | 'driveCopy'
    | 'driveApprovedCopies'
    | 'driveWikiSuggestions'
    | 'driveReviews'
    | 'drivePublicLinks'
    | 'driveSourceWatches'
    | 'driveCopyKey',
) {
  try {
    const flags = await request<Record<string, unknown>>('', { kind: 'capabilities' })

    return flags[name] === true
  } catch (error) {
    // Old servers answer 404. No answer at all is not a "no": the last one stays.
    if (driveAccessRejected(error)) return false
    throw error
  }
}

export function driveSourceWatchesEnabled() {
  return driveFlag('driveSourceWatches')
}

export function driveEnabled() {
  return driveFlag('botStorageDocuments')
}
export function driveMoveEnabled() {
  return driveFlag('driveMove')
}

/** Whether the server keeps documents only in their payer's own place and says where (MEP-427). */
export function driveOwnPlace() {
  return driveFlag('driveOwnPlace')
}

/** Whether the server keeps empty folders and renames or deletes one whole (MEP-1805). */
export function driveFoldersEnabled() {
  return driveFlag('driveFolders')
}

/** Whether the server copies a file by itself. */
export function driveCopyEnabled() {
  return driveFlag('driveCopy')
}

/** Whether a personal copy can be asked for again by the same key, instead of made twice. */
export function driveCopyKeyEnabled() {
  return driveFlag('driveCopyKey')
}

/** Whether the server opens an item to anyone who has its public link. */
export function drivePublicLinksEnabled() {
  return driveFlag('drivePublicLinks')
}

export const driveApprovedCopiesEnabled = () => driveFlag('driveApprovedCopies')
export const wikiSuggestionsEnabled = () => driveFlag('driveWikiSuggestions')
export const driveReviewsEnabled = () => driveFlag('driveReviews')
export const driveReview = async (teamId: string, id: string) =>
  (await request<{ review: DriveReview | null }>(teamId, { kind: 'review', id })).review
export const reviewRequests = async (teamId: string) =>
  (await request<{ items: DriveRequest[] }>(teamId, { kind: 'reviewRequests' })).items
export function reviewAction(teamId: string, id: string, change: ReviewAction) {
  return request<ReviewDraft | { ok: true }>(teamId, { kind: 'reviewAction', id, change })
}

export async function publicLinkInventory(teamId: string, target: DriveTarget) {
  const value = await request<{ items: PublicLinkInventoryItem[] }>(teamId, {
    kind: 'publicLinks',
    target,
    inventory: true,
  })

  if (!Array.isArray(value?.items)) throw new Error('Invalid Drive link inventory')

  return value.items
}

export async function listPublicLinks(teamId: string, target: DriveTarget) {
  return (await request<{ links: PublicLink[] }>(teamId, { kind: 'publicLinks', target })).links
}
export async function createPublicLink(teamId: string, target: DriveTarget, link: LinkedItem) {
  await request(teamId, { kind: 'createPublicLink', target, link })
}
export async function deletePublicLink(teamId: string, target: DriveTarget, id: string) {
  await request(teamId, { kind: 'deletePublicLink', target, id })
}

export async function driveHosts(teamId: string) {
  return (await request<{ hosts: DriveHost[] }>(teamId, { kind: 'hosts' })).hosts
}

export function driveChoices(teamId: string) {
  return request<DriveChoices>(teamId, { kind: 'choices' })
}
export async function driveBrowserAvailable(teamId: string) {
  return (await request<{ available?: boolean }>(teamId, { kind: 'browser' }))?.available === true
}
export function listDocuments(teamId: string, wiki?: boolean, query?: string): Promise<DriveEntry[]>
export function listDocuments(
  teamId: string,
  wiki: boolean,
  query: string,
  coverage: true,
): Promise<DriveEntry[] | { items: DriveEntry[]; unread: number }>
export function listDocuments(teamId: string, wiki = false, query = '', coverage = false) {
  return request<DriveEntry[] | { items: DriveEntry[]; unread: number }>(teamId, {
    kind: 'list',
    wiki,
    ...(coverage && wiki ? { coverage: true } : {}),
    ...(wiki && query ? { query } : {}),
  })
}
export function searchDocuments(teamId: string, wiki: boolean, query: string) {
  return request<DriveFound>(teamId, { kind: 'search', wiki, query })
}
export function listBrowserDocuments(teamId: string) {
  return request<DriveEntry[]>(teamId, { kind: 'browserDocuments' })
}
// Check the catalog before downloading a published body again. Never fall back to the original.
export async function readPublication(teamId: string, id: string, previous?: DriveDoc) {
  if (previous?.id === id && previous.edition) {
    const pages = await listDocuments(teamId, true)
    const current = pages.find((page) => page.id === id)

    if (
      current?.edition === previous.edition &&
      JSON.stringify(current.references) === JSON.stringify(previous.references)
    )
      return previous
  }

  return readDocument(teamId, id, 'wiki')
}

export function readRecovery(teamId: string, id: string, wiki: boolean) {
  return request<DriveRecovery>(teamId, { kind: 'access', id, wiki })
}
export function readDocument(teamId: string, id: string, version?: number | 'wiki') {
  return request<DriveDoc>(teamId, { kind: 'read', id, version })
}
export function createDocument(teamId: string, input: DriveInput) {
  return request<DriveDoc>(teamId, { kind: 'create', input })
}
export function withdrawDocument(teamId: string, id: string, withdrawKey: string) {
  return request<{ ok: true }>(teamId, { kind: 'withdraw', id, withdrawKey })
}
export function moveDocument(
  teamId: string,
  id: string,
  expectedSequence: number,
  confirm = false,
) {
  return request<{ sequence: number; leftovers: number }>(teamId, {
    kind: confirm ? 'confirmMove' : 'move',
    id,
    expectedSequence,
  })
}
export function changeDocument(teamId: string, id: string, version: number, change: DriveAction) {
  return request<DriveDoc | Omit<DriveDoc, 'content'>>(teamId, {
    kind: 'change',
    id,
    version,
    change,
  })
}
export async function listDriveFiles(
  teamId: string,
  target: DriveTarget,
  folder: string,
  browseOnly = false,
) {
  return parseFileListing(
    await request(teamId, { kind: browseOnly ? 'browserFiles' : 'files', target, folder }),
  )
}
export async function linkedFile(teamId: string, target: DriveTarget, id: string, folder?: string) {
  // Servers from before file links can only look up an ID in its original folder.
  const file =
    folder === undefined
      ? parseFile(await request(teamId, { kind: 'fileInfo', target, id }))
      : (await listDriveFiles(teamId, target, folder)).files.find((item) => item.id === id)

  if (!file || file.id !== id || file.trashedAt || file.state !== 'ready')
    throw new Error('File unavailable')

  return file
}
export async function listDriveTrash(teamId: string, target: DriveTarget) {
  return parseFileListing(await request(teamId, { kind: 'trash', target }))
}
/** One change to a file or a folder; the answer is only that it was done. */
export async function changeDrive(
  teamId: string,
  op: Extract<
    DriveOperation,
    {
      kind:
        | 'changeFile'
        | 'copyFile'
        | 'trashFile'
        | 'restoreFile'
        | 'createFolder'
        | 'renameFolder'
        | 'deleteFolder'
    }
  >,
) {
  await request(teamId, op)
}
export function downloadDriveFile(teamId: string, target: DriveTarget, file: StoredFile) {
  return request<boolean>(teamId, {
    kind: 'download',
    target,
    id: file.id,
    name: file.name,
  })
}
export async function uploadDriveFile(
  teamId: string,
  userId: string,
  target: DriveTarget,
  folder: string,
  file: File,
) {
  if (file.size > MAX_DRIVE_UPLOAD) throw new Error('File exceeds the 100 MiB upload limit')
  await request(teamId, {
    kind: 'upload',
    userId,
    target,
    folder,
    name: file.name,
    contentType: file.type,
    bytes: await file.arrayBuffer(),
  })
}

export async function listWikiSuggestions(teamId: string) {
  return (await request<{ items: WikiSuggestion[] }>(teamId, { kind: 'wikiSuggestions' })).items
}

export function suggestWiki(teamId: string, id: string, draft: WikiSuggestionDraft) {
  return request(teamId, { kind: 'suggestWiki', draft: { ...draft, id } })
}

export function decideWikiSuggestion(teamId: string, id: string, change: WikiSuggestionDecision) {
  return request<{ documentId?: string }>(teamId, { kind: 'decideWikiSuggestion', id, change })
}
