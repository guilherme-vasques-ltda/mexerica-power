// What a person's search sees of the text inside files (MEP-892): nothing unless asked, and then
// only the files that person can open.
import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { storageFiles, storageSpaces } from '../bot-storage/store'
import { objectUrl, signStorageTicket } from '../bot-storage/ticket'

import { attachmentTexts } from './store'

import type { ScoredSearchDoc, SearchConvDoc } from './ranking'
import type { MessageSearchAttachmentEntry, MessageSearchQuery } from './types'

const UNREAD_LISTED = 20

/** The rule of the app's downloads: a channel's files open to its readers, a chat's to who sent them. */
export const opensFile = (
  conversation: { kind?: string },
  file: { uploadedBy?: string },
  viewerUserId: string,
) => conversation.kind === 'channel' || file.uploadedBy === viewerUserId

/** The indexed messages with the text of a file `opensFile` refuses, given the channels they read. */
export const closedFiles = (channelIds: readonly string[], viewerUserId: string) => ({
  sessionId: { $nin: [...channelIds] },
  attachments: {
    $elemMatch: { extractedAt: { $exists: true }, uploadedBy: { $ne: viewerUserId } },
  },
})

const FILE_SEARCHES_AT_ONCE = 2
const waiting: (() => void)[] = []
let running = 0

/** Searches inside files hold whole texts in memory, so only a few run at once and the rest wait. */
export async function fileSearchTurn<T>(search: () => Promise<T>): Promise<T> {
  if (running < FILE_SEARCHES_AT_ONCE) running += 1
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await search()
  } finally {
    const next = waiting.shift()

    if (next) next()
    else running -= 1
  }
}

/** The heavy fields a search without files leaves in the database. */
export const fileText = ({ inFiles }: Pick<MessageSearchQuery, 'inFiles'>) => ({
  attachmentText: 0,
  ...(inFiles ? {} : { 'attachments.extractedText': 0 }),
})

/** The indexed message with only the file text this search may use; `hidden` when some was left out. */
export function textForViewer(
  doc: ScoredSearchDoc,
  conversation: SearchConvDoc,
  { inFiles, viewerUserId }: MessageSearchQuery,
): { doc: ScoredSearchDoc; hidden: boolean } {
  let hidden = false
  const attachments = doc.attachments.map((entry): MessageSearchAttachmentEntry => {
    if (!entry.extractedAt && !entry.extractedText) return entry
    if (inFiles && opensFile(conversation, entry, viewerUserId)) return entry
    hidden = true
    const { extractedText: _text, ...rest } = entry

    return rest
  })
  const attachmentText = attachments.map((entry) => entry.extractedText ?? '').join('\n')

  return { doc: { ...doc, attachments, attachmentText }, hidden }
}

/** The newest files of these conversations that could not be read, by name. */
export async function unreadFiles(
  { teamId, viewerUserId }: MessageSearchQuery,
  conversations: ReadonlyMap<string, SearchConvDoc>,
): Promise<string[]> {
  if (!conversations.size) return []
  const files = await attachmentTexts()
    .find(
      { state: 'unreadable', teamId, sessionId: { $in: [...conversations.keys()] } },
      { projection: { fileName: 1, sessionId: 1, uploadedBy: 1 } },
    )
    .sort({ updatedAt: -1 })
    .limit(UNREAD_LISTED * 5)
    .toArray()
  const names = files
    .filter((file) => {
      const conversation = conversations.get(file.sessionId ?? '')

      return conversation && opensFile(conversation, file, viewerUserId)
    })
    .map((file) => file.fileName)

  return [...new Set(names)].slice(0, UNREAD_LISTED)
}

/**
 * A link to the copy kept of a file the search found, once the upload itself has expired. It is
 * asked under both rules: the search's, and the one of the space the copy is in.
 */
export async function storedFileLink(args: {
  teamId: string
  sessionId: string
  fileId: string
  viewerUserId: string
}): Promise<{ url: string; expiresAt: string }> {
  const { teamId, sessionId, fileId, viewerUserId } = args
  const missing = () => new AppError(404, 'not_found', 'File not found')

  if (!config.mexericaSearch.inFiles || !config.mexericaBotStorage.enabled) throw missing()
  const [conversation, text] = await Promise.all([
    getReadableConversation(sessionId, viewerUserId, teamId),
    attachmentTexts().findOne({ teamId, sessionId, fileId, state: 'read' }),
  ])

  if (!conversation || !text || !opensFile(conversation, text, viewerUserId)) throw missing()
  const copies = await storageFiles()
    .find({
      teamId,
      'origin.kind': 'transfer',
      'origin.transferItemId': fileId,
      state: 'ready',
      trashedAt: { $exists: false },
    })
    .toArray()

  for (const copy of copies) {
    const space = await storageSpaces().findOne({ _id: copy.spaceId })
    const opens =
      space?.kind === 'bot'
        ? space.payerUserId === viewerUserId
        : space?.kind === 'group' && space.ref === sessionId

    if (!opens) continue
    const { ticket, expiresAt } = signStorageTicket(copy._id, 'get')

    return { url: objectUrl(ticket), expiresAt: expiresAt.toISOString() }
  }
  throw missing()
}
