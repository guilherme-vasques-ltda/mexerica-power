// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { extractDocumentTextSafe } from './extract'

import type { ExtractedDocument, StoredDocRecord } from './types'
import type { StorageProvider } from '@/lib/storage/types'
import type { FileTransferGroup, FileTransferItem } from '@/models'
import type { Collection } from 'mongodb'

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000

export type DocAccessScope = {
  teamId: string
  sessionId?: string
  userId?: string
  channelIds?: readonly string[]
  allowTeamWide?: boolean
}

export type DocTextStoreDeps = {
  collection: () => Collection<StoredDocRecord<ObjectId>>
  groups: () => Pick<Collection<FileTransferGroup>, 'findOne'>
  items: () => Pick<Collection<FileTransferItem>, 'findOne' | 'find'>
  messages: () => ReturnType<typeof agentMessages>
  conversations: () => ReturnType<typeof agentConversations>
  storage: (teamId: string) => Pick<StorageProvider, 'getObject'>
  settings: () => typeof config.mexericaDoctext
  extract?: typeof extractDocumentTextSafe
}

export function defaultDocStoreDeps(): DocTextStoreDeps {
  return {
    collection: () => db().collection<StoredDocRecord<ObjectId>>('mexerica_doc_texts'),
    groups: () => fileTransferGroups(),
    items: () => fileTransferItems(),
    messages: () => agentMessages(),
    conversations: () => agentConversations(),
    storage: (teamId) => getStorageProvider(teamId),
    settings: () => config.mexericaDoctext,
    extract: extractDocumentTextSafe,
  }
}

export function docHashOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 24)
}

export async function upsertExtractedDocument(
  args: {
    teamId: string
    docHash: string
    groupId?: string
    itemId?: string
    sessionId?: string
    fileName: string
    byteSize: number
    extracted: ExtractedDocument
    expiresAt?: Date
  },
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<StoredDocRecord<ObjectId>> {
  const col = deps.collection()
  const now = new Date()
  const expiresAt = args.expiresAt ?? new Date(now.getTime() + DEFAULT_TTL_MS)

  if (args.groupId && args.itemId) {
    const existing = await col.findOne({
      teamId: args.teamId,
      groupId: args.groupId,
      itemId: args.itemId,
    })

    if (existing) return existing
  }

  const record: StoredDocRecord<ObjectId> = {
    _id: new ObjectId(),
    teamId: args.teamId,
    docHash: args.docHash,
    ...(args.groupId ? { groupId: args.groupId } : {}),
    ...(args.itemId ? { itemId: args.itemId } : {}),
    ...(args.sessionId ? { sessionId: args.sessionId } : {}),
    fileName: args.fileName,
    byteSize: args.byteSize,
    kind: args.extracted.kind,
    status: args.extracted.status,
    note: args.extracted.note,
    segments: args.extracted.segments,
    segmentCount: args.extracted.segments.length,
    totalChars: args.extracted.totalChars,
    createdAt: now,
    expiresAt,
  }

  await col.insertOne(record)

  return record
}

export async function findCachedByHash(
  teamId: string,
  docHash: string,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<ExtractedDocument | null> {
  const cached = await deps.collection().findOne({
    teamId,
    docHash,
    expiresAt: { $gt: new Date() },
  })

  if (!cached) return null

  return {
    kind: cached.kind,
    status: cached.status,
    note: cached.note,
    segments: cached.segments,
    totalChars: cached.totalChars,
    truncated: cached.status === 'partial',
  }
}

export async function isGroupAuthorizedForScope(
  scope: DocAccessScope,
  groupId: string,
  deps: DocTextStoreDeps,
): Promise<boolean> {
  if (!ObjectId.isValid(scope.teamId) || !ObjectId.isValid(groupId)) return false
  const teamOid = new ObjectId(scope.teamId)
  const groupOid = new ObjectId(groupId)
  const group = await deps.groups().findOne({ _id: groupOid, teamId: teamOid })

  if (group) {
    if (scope.sessionId && group.sessionId === scope.sessionId) return true
    if (!group.sessionId && scope.userId && group.userId === scope.userId) return true
    if (scope.allowTeamWide) return true
  }
  if (!scope.sessionId) return false

  let candidateChannelIds: readonly string[] | undefined = scope.channelIds?.length
    ? scope.channelIds
    : undefined

  if (!candidateChannelIds) {
    const selfDoc = await deps
      .conversations()
      .findOne(
        { sessionId: scope.sessionId, teamId: scope.teamId },
        { projection: { parentSessionId: 1 } },
      )
    const memberIds = selfDoc?.parentSessionId
      ? [scope.sessionId, selfDoc.parentSessionId]
      : [scope.sessionId]
    const teamChannels = await deps
      .conversations()
      .find(
        {
          teamId: scope.teamId,
          kind: 'channel',
          $or: [{ agentSessionIds: { $in: memberIds } }, { guestAgentIds: scope.sessionId }],
        },
        { projection: { sessionId: 1 } },
      )
      .toArray()

    if (teamChannels.length === 0) return false
    candidateChannelIds = teamChannels.map((c) => c.sessionId)
  }

  const msg = await deps.messages().findOne(
    {
      sessionId: { $in: [...candidateChannelIds] },
      parts: { $elemMatch: { type: { $in: ['transfer-upload', 'transfer-download'] }, groupId } },
    },
    { projection: { sessionId: 1 } },
  )

  if (!msg?.sessionId) return false
  const channel = await deps
    .conversations()
    .findOne(
      { sessionId: msg.sessionId, teamId: scope.teamId, kind: 'channel' },
      { projection: { agentSessionIds: 1, guestAgentIds: 1 } },
    )

  if (!channel) return false
  if (
    channel.agentSessionIds?.includes(scope.sessionId) ||
    channel.guestAgentIds?.includes(scope.sessionId)
  ) {
    return true
  }
  const self = await deps
    .conversations()
    .findOne(
      { sessionId: scope.sessionId, teamId: scope.teamId },
      { projection: { parentSessionId: 1 } },
    )

  return Boolean(self?.parentSessionId && channel.agentSessionIds?.includes(self.parentSessionId))
}

export async function extractAndCacheItem(
  teamId: string,
  sessionId: string | undefined,
  item: FileTransferItem,
  deps: DocTextStoreDeps,
): Promise<StoredDocRecord<ObjectId> | null> {
  const settings = deps.settings()

  if (!settings.enabled) return null
  const size = item.actualSize ?? item.declaredSize

  if (size > settings.maxInputBytes) {
    return upsertExtractedDocument(
      {
        teamId,
        docHash: `oversized-${item._id.toHexString()}`,
        groupId: item.groupId.toHexString(),
        itemId: item._id.toHexString(),
        sessionId,
        fileName: item.fileName,
        byteSize: size,
        expiresAt: item.expiresAt,
        extracted: {
          kind: 'text',
          status: 'error',
          note: `File exceeds the maximum extraction size (${String(Math.round(settings.maxInputBytes / (1024 * 1024)))} MiB).`,
          segments: [],
          totalChars: 0,
          truncated: false,
        },
      },
      deps,
    )
  }

  const storage = deps.storage(teamId)

  if (!storage.getObject) return null
  const bytes = await storage.getObject(
    { bucket: item.bucket, region: item.region, key: item.objectKey },
    settings.maxInputBytes,
  )

  if (!bytes) return null
  const hash = docHashOf(bytes)
  const cached = await findCachedByHash(teamId, hash, deps)
  const runExtract = deps.extract ?? extractDocumentTextSafe
  const extracted =
    cached ??
    (await runExtract(bytes, item.fileName, {
      contentType: item.contentType,
      maxInputBytes: settings.maxInputBytes,
      timeoutMs: settings.timeoutMs,
    }))

  if (!extracted) return null

  return upsertExtractedDocument(
    {
      teamId,
      docHash: hash,
      groupId: item.groupId.toHexString(),
      itemId: item._id.toHexString(),
      sessionId,
      fileName: item.fileName,
      byteSize: bytes.byteLength,
      extracted,
      expiresAt: item.expiresAt,
    },
    deps,
  )
}
