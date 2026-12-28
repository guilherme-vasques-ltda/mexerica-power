// The PDFs and .zip files attached to conversations wait here to be read (MEP-892). The queue is the attachment
// texts themselves, so a restart loses none and two servers never read the same file.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { posterUserId } from '@/lib/agent/channel-attachments'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { loadGroup } from '@/lib/file-transfer/service-shared'
import { logEvent } from '@/lib/observability'
import { getStorageProvider } from '@/lib/storage'
import { assertConversationReads } from '@/mexerica/transfer-conversation'
import { fileTransferItems } from '@/models'

import { storageFiles } from '../bot-storage/store'

import { attachmentTextId, recordAttachmentExtractedText } from './attachment-text-contract'
import { messageSearchDocId, onMessagesIndexed } from './indexer'
import { stripIndex } from './forget-texts'
import { FILE_TYPES, fileKind, readFileText } from './file-reader'
import { boundedBytes } from './limited-process'
import { PDF_EXTRACTOR_VERSION, requeueGivenUp } from './given-up'
import { PDF_LIMITS } from './pdf-reader'
import { attachmentTexts, messageSearchIndex } from './store'

import type { IndexableMessage } from './indexer'
import type { AttachmentTextDoc, MessageSearchAttachmentEntry } from './types'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { StorageProvider } from '@/lib/storage'

const MAX_ATTEMPTS = 3
const RETRY_MS = 2 * 60_000
const SWEEP_MS = 60_000
const FETCH_TIMEOUT_MS = 60_000
/** A message may be indexed just before the transaction that creates its conversation commits. */
const CONVERSATION_WAITS_MS = [0, 2_000, 10_000]

export type PdfQueueDeps = {
  source?: () => Pick<StorageProvider, 'presignDownload'>
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  read?: typeof readFileText
  signal?: AbortSignal
}

/** A file to read still without text, or a group whose files the message does not name. */
const unread = (entry: MessageSearchAttachmentEntry) =>
  Boolean(entry.groupId) &&
  !entry.extractedAt &&
  (!entry.fileName || fileKind(entry.fileName, entry.mimeType) !== null)

async function conversationOf(sessionId: string, waits = CONVERSATION_WAITS_MS) {
  for (const wait of waits) {
    if (wait) await Bun.sleep(wait)
    const found = await agentConversations().findOne({ sessionId })

    if (found) return found
  }

  return null
}

/** Queues a group's PDFs, as the person who sent them and under the rule that opens them. */
async function queueGroup(
  conversation: AgentConversation & { teamId: string },
  groupId: string,
  metadata: unknown,
) {
  const teamId = new ObjectId(conversation.teamId)
  const { sessionId } = conversation
  const channel = conversation.kind === 'channel'
  const sender = parseMessageMetadata(metadata)?.sender
  const userId = channel
    ? await posterUserId(conversation, metadata)
    : sender?.type === 'user'
      ? sender.id
      : conversation.userId

  if (!userId) return
  const scope = { teamId, userId, ...(channel ? {} : { sessionId }) }
  const group = await loadGroup(scope, groupId)

  await assertConversationReads(scope, group)
  const items = await fileTransferItems().find({ groupId: group._id }).toArray()
  const onComputer = await storageFiles().distinct('origin.transferItemId', {
    'origin.transferItemId': { $in: items.map((item) => item._id.toHexString()) },
    'location.provider': 'device',
  })
  const files = items.flatMap((item) => {
    const kind = fileKind(item.fileName, item.contentType)

    return kind && item.status !== 'failed' && !onComputer.includes(item._id.toHexString())
      ? [{ item, kind }]
      : []
  })

  if (!files.length) return
  const now = new Date()

  await attachmentTexts().bulkWrite(
    files.map(({ item, kind }) => {
      const fileId = item._id.toHexString()
      const doc: Omit<AttachmentTextDoc, '_id'> = {
        teamId: conversation.teamId,
        sessionId,
        groupId,
        fileId,
        fileName: item.fileName,
        mimeType: FILE_TYPES[kind],
        ownerUserId: conversation.userId,
        uploadedBy: group.userId,
        state: item.declaredSize > PDF_LIMITS.bytes ? 'unreadable' : 'pending',
        attempts: 0,
        retryAt: now,
        extractedText: '',
        truncated: false,
        extractorVersion: PDF_EXTRACTOR_VERSION,
        extractedAt: now,
        updatedAt: now,
      }

      return {
        updateOne: {
          filter: { _id: attachmentTextId(conversation.teamId, groupId, fileId, '', sessionId) },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      }
    }),
  )
}

/** Queues the PDFs of messages just indexed; what the search leaves out was not indexed. */
export async function queuePdfs(
  args: { sessionId: string; messages: readonly IndexableMessage[] },
  waits?: number[],
): Promise<void> {
  const indexed = await messageSearchIndex()
    .find(
      { _id: { $in: args.messages.map((m) => messageSearchDocId(args.sessionId, m.messageId)) } },
      { projection: { messageId: 1, teamId: 1, attachments: 1 } },
    )
    .toArray()
  const waiting = indexed.flatMap((doc) =>
    [...new Set(doc.attachments.filter(unread).map((entry) => entry.groupId ?? ''))].map(
      (groupId) => ({ groupId, teamId: doc.teamId, messageId: doc.messageId }),
    ),
  )

  if (!waiting.length) return
  const conversation = await conversationOf(args.sessionId, waits)

  for (const { groupId, teamId, messageId } of waiting) {
    if (conversation?.teamId !== teamId) continue
    const message = args.messages.find((each) => each.messageId === messageId)

    // An expired group, or one this conversation may not open, has nothing to read here.
    await queueGroup({ ...conversation, teamId }, groupId, message?.metadata).catch(() => {
      logEvent('info', 'mexerica.search.pdf_not_queued', {})
    })
  }
}

async function bytesOf(file: AttachmentTextDoc, deps: PdfQueueDeps): Promise<Uint8Array | null> {
  const item = await fileTransferItems().findOne({
    _id: new ObjectId(file.fileId),
    teamId: new ObjectId(file.teamId),
  })

  if (!item) return null
  if (item.status !== 'ready') throw new Error('The upload is not finished')
  const { url } = await (deps.source ?? getStorageProvider)().presignDownload(
    { bucket: item.bucket, region: item.region, key: item.objectKey },
    item.fileName,
    300,
  )
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const response = await (deps.fetch ?? fetch)(url, {
    redirect: 'error',
    signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout,
  })

  if (response.status === 404) return null
  if (!response.ok || !response.body) throw new Error('The file did not arrive')

  return await boundedBytes(response.body, PDF_LIMITS.bytes)
}

/** Reads the PDF that has waited longest; false when none waits. */
export async function readNextPdf(deps: PdfQueueDeps = {}): Promise<boolean> {
  const now = new Date()
  const file = await attachmentTexts().findOneAndUpdate(
    { state: 'pending', retryAt: { $lte: now } },
    { $set: { retryAt: new Date(now.getTime() + RETRY_MS) }, $inc: { attempts: 1 } },
    { sort: { retryAt: 1 }, returnDocument: 'after' },
  )

  if (!file) return false
  // Past the last attempt it is given up, whether the store failed, the reader stopped or the
  // server stopped midway.
  let found: Awaited<ReturnType<typeof readFileText>> = null

  const attempts = file.attempts ?? 0

  if (attempts <= MAX_ATTEMPTS) {
    try {
      const bytes = await bytesOf(file, deps)

      const kind = fileKind(file.fileName, file.mimeType) ?? 'pdf'

      found =
        bytes &&
        (await (deps.read ?? readFileText)(bytes, kind, deps.signal, attempts === MAX_ATTEMPTS))
    } catch {
      return true
    }
    if (deps.signal?.aborted) return true
  }
  if (found) {
    await recordAttachmentExtractedText({
      teamId: file.teamId,
      sessionId: file.sessionId,
      groupId: file.groupId,
      fileId: file.fileId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      extractorVersion: file.extractorVersion,
      extractedText: found.text,
      partial: found.partial,
      missingPages: found.missingPages,
      queued: true,
    })
    // Deleted while its text was being indexed.
    if (!(await attachmentTexts().countDocuments({ _id: file._id, state: 'read' })))
      await stripIndex([file])
  } else
    await attachmentTexts().updateOne(
      { _id: file._id, state: 'pending' },
      { $set: { state: file.extractedText ? 'read' : 'unreadable', updatedAt: new Date() } },
    )
  logEvent('info', 'mexerica.search.pdf_read', { read: Boolean(found) })

  return true
}

let running: { stop: AbortController; timer: ReturnType<typeof setInterval> } | undefined
let draining: Promise<void> | undefined

/** One PDF at a time on each server, so reading never takes more than one processor. */
function drain(signal: AbortSignal) {
  draining ??= (async () => {
    while (!signal.aborted && (await readNextPdf({ signal })));
  })()
    .catch(() => {
      logEvent('warn', 'mexerica.search.pdf_queue_failed', {})
    })
    .finally(() => {
      draining = undefined
    })
}

export function startPdfReading(): void {
  if (running || !config.mexericaSearch.inFiles) return
  const stop = new AbortController()
  const { signal } = stop

  onMessagesIndexed((args) => {
    void queuePdfs(args)
      .then(() => {
        drain(signal)
      })
      .catch(() => {
        logEvent('warn', 'mexerica.search.pdf_queue_failed', {})
      })
  })
  const timer = setInterval(() => {
    drain(signal)
  }, SWEEP_MS)

  timer.unref()
  running = { stop, timer }
  void requeueGivenUp()
    .then(() => {
      drain(signal)
    })
    .catch(() => {
      logEvent('warn', 'mexerica.search.pdf_queue_failed', {})
    })
}

export async function stopPdfReading(): Promise<void> {
  onMessagesIndexed(undefined)
  if (running) {
    clearInterval(running.timer)
    running.stop.abort()
    running = undefined
  }
  await draining
}
