// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { FRESH_USER_TURNS, formatDocumentsForTurn } from './context'
import { extractDocumentTextSafe } from './extract'
import { ensureGroupItemDoc } from './store'
import {
  defaultDocStoreDeps,
  docHashOf,
  findCachedByHash,
  upsertExtractedDocument,
} from './store-auth'

export { resolveChannelDocuments } from './channel-docs'
export type { ChannelDocumentSummary } from './channel-docs'

import type { TurnDocumentContext } from './context'
import type { DocTextStoreDeps } from './store-auth'
import type { DocKind, DocSegment, DocStatus, StoredDocRecord } from './types'
import type { FileTransferItem } from '@/models'
import type { UIMessage } from 'ai'

export type InboundDocContext = {
  docId: string
  ref: string
  groupId: string
  itemId?: string
  fileName: string
  kind: DocKind
  status: DocStatus
  note: string
  segments: DocSegment[]
  totalChars: number
}

export type InboundDocInput = {
  itemId?: string
  fileName: string
  contentType?: string | null
  bytes: Uint8Array
}

export async function extractInboundDocuments(
  args: {
    teamId: string
    userId: string
    sessionId: string
    groupId: string
    files: readonly InboundDocInput[]
  },
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<InboundDocContext[]> {
  const settings = deps.settings()

  if (!settings.enabled || args.files.length === 0) return []
  const runExtract = deps.extract ?? extractDocumentTextSafe
  const results: InboundDocContext[] = []

  for (const file of args.files) {
    try {
      const hash = docHashOf(file.bytes)
      const cached = await findCachedByHash(args.teamId, hash, deps).catch(() => null)
      const extracted =
        cached ??
        (await runExtract(file.bytes, file.fileName, {
          contentType: file.contentType,
          maxInputBytes: settings.maxInputBytes,
          timeoutMs: settings.timeoutMs,
        }))

      if (!extracted) continue
      const saved = await upsertExtractedDocument(
        {
          teamId: args.teamId,
          docHash: hash,
          groupId: args.groupId,
          ...(file.itemId ? { itemId: file.itemId } : {}),
          sessionId: args.sessionId,
          fileName: file.fileName,
          byteSize: file.bytes.byteLength,
          extracted,
        },
        deps,
      )
      const docId = saved._id.toHexString()

      results.push({
        docId,
        ref: docId,
        groupId: args.groupId,
        ...(file.itemId ? { itemId: file.itemId } : {}),
        fileName: file.fileName,
        kind: saved.kind,
        status: saved.status,
        note: saved.note,
        segments: saved.segments,
        totalChars: saved.totalChars,
      })
    } catch {
      // Best-effort extraction: never fail inbound message ingestion.
    }
  }

  return results
}

export function renderInboundDocumentsNote(docs: readonly InboundDocContext[]): string | null {
  if (docs.length === 0) return null

  return formatDocumentsForTurn(docs)
}

type TransferPart = {
  groupId: string
  archive?: boolean
}

export function extractTransferParts(parts: readonly unknown[]): TransferPart[] {
  const out: TransferPart[] = []

  for (const raw of parts) {
    if (!raw || typeof raw !== 'object') continue
    const part = raw as {
      type?: string
      groupId?: string
      status?: string
      archive?: boolean
      data?: unknown
    }
    const transfer = part.type === 'data-attachment' ? (part.data as typeof part) : part

    if (
      transfer?.type !== 'transfer-upload' ||
      !transfer.groupId ||
      (transfer.status && transfer.status !== 'ready')
    ) {
      continue
    }
    out.push({ groupId: transfer.groupId, ...(transfer.archive ? { archive: true } : {}) })
  }

  return out
}

function toTurnContext(record: StoredDocRecord<ObjectId>, stale: boolean): TurnDocumentContext {
  const docId = record._id.toHexString()

  return {
    ref: docId,
    docId,
    fileName: record.fileName,
    kind: record.kind,
    status: record.status,
    note: record.note,
    segments: record.segments,
    totalChars: record.totalChars,
    stale,
  }
}

export async function prepareTurnDocuments(
  args: {
    teamId: string
    userId: string
    sessionId: string
    messages: readonly UIMessage[]
    inputs: readonly UIMessage[]
    freshTurns?: number
  },
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<{
  turnContextBlock: string | null
  skipMaterializeGroups: Set<string>
  docIdsByGroup: Map<string, string[]>
}> {
  const emptyResult = {
    turnContextBlock: null,
    skipMaterializeGroups: new Set<string>(),
    docIdsByGroup: new Map<string, string[]>(),
  }

  if (!deps.settings().enabled) return emptyResult
  if (!ObjectId.isValid(args.teamId)) return emptyResult
  const freshTurns = args.freshTurns ?? FRESH_USER_TURNS
  const userMessages = args.messages.filter((m) => m.role === 'user')
  const inputIds = new Set(args.inputs.map((m) => m.id))
  const contexts: TurnDocumentContext[] = []
  const seenDocs = new Set<string>()
  const skipMaterializeGroups = new Set<string>()
  const docIdsByGroup = new Map<string, string[]>()

  const recentStart = Math.max(0, userMessages.length - (freshTurns + 3))

  for (let i = userMessages.length - 1; i >= recentStart; i--) {
    const msg = userMessages[i]!
    const isCurrentInput = inputIds.has(msg.id)
    const userTurnAge = userMessages.length - 1 - i
    const stale = !isCurrentInput && userTurnAge >= freshTurns
    const transfers = extractTransferParts(msg.parts)

    for (const transfer of transfers) {
      if (!ObjectId.isValid(transfer.groupId) || transfer.archive) continue
      const group = await deps
        .groups()
        .findOne({ _id: new ObjectId(transfer.groupId), teamId: new ObjectId(args.teamId) })

      if (!group) continue
      if (group.sessionId !== args.sessionId && (group.sessionId || group.userId !== args.userId)) {
        continue
      }
      const items = (await deps
        .items()
        .find({ groupId: group._id, teamId: new ObjectId(args.teamId), status: 'ready' })
        .toArray()) as FileTransferItem[]

      let allOk = items.length > 0

      for (const item of items) {
        const record = isCurrentInput
          ? await ensureGroupItemDoc({ teamId: args.teamId, sessionId: args.sessionId, item }, deps)
          : await deps.collection().findOne({
              teamId: args.teamId,
              groupId: transfer.groupId,
              itemId: item._id.toHexString(),
            })

        if (!record) {
          allOk = false
          continue
        }
        const docId = record._id.toHexString()

        if (record.status !== 'ok') allOk = false
        const list = docIdsByGroup.get(transfer.groupId) ?? []

        if (!list.includes(docId)) list.push(docId)
        docIdsByGroup.set(transfer.groupId, list)
        if (!seenDocs.has(docId)) {
          seenDocs.add(docId)
          contexts.unshift(toTurnContext(record, stale))
        }
      }
      if (isCurrentInput && allOk) skipMaterializeGroups.add(transfer.groupId)
    }
  }

  return {
    turnContextBlock: formatDocumentsForTurn(contexts),
    skipMaterializeGroups,
    docIdsByGroup,
  }
}
