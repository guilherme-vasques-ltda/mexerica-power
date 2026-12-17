// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { resolveChannelFiles } from '@/lib/agent/channel-attachments'

import { neutralizeDocText } from './context'
import { ensureGroupItemDoc } from './store'
import { defaultDocStoreDeps } from './store-auth'

import type { DocTextStoreDeps } from './store-auth'
import type { DocKind, DocStatus } from './types'
import type { FileTransferItem } from '@/models'

export type ChannelDocumentSummary = {
  docId: string
  ref: string
  fileName: string
  kind: DocKind
  status: DocStatus
  note: string
  segmentCount: number
  totalChars: number
  previewText?: string
}

export type ChannelFileChannel = {
  sessionId: string
  userId: string
  teamId?: string
}

export type ChannelDocsDeps = DocTextStoreDeps & {
  resolveChannelFiles?: (channel: ChannelFileChannel, groupId: string) => Promise<unknown>
}

export async function resolveChannelDocuments(
  args: {
    teamId: string
    sessionId: string
    groupId: string
    channel?: ChannelFileChannel
    items?: readonly FileTransferItem[]
  },
  deps: ChannelDocsDeps = defaultDocStoreDeps(),
): Promise<ChannelDocumentSummary[]> {
  if (!deps.settings().enabled) return []
  if (args.channel) {
    const verify = deps.resolveChannelFiles ?? resolveChannelFiles

    try {
      await verify(args.channel, args.groupId)
    } catch {
      return []
    }
  }
  const items =
    args.items ??
    (ObjectId.isValid(args.groupId) && ObjectId.isValid(args.teamId)
      ? await deps
          .items()
          .find({
            groupId: new ObjectId(args.groupId),
            teamId: new ObjectId(args.teamId),
            status: 'ready',
          })
          .toArray()
      : [])
  const out: ChannelDocumentSummary[] = []

  for (const item of items) {
    try {
      const record = await ensureGroupItemDoc(
        { teamId: args.teamId, sessionId: args.sessionId, item },
        deps,
      )

      if (!record) continue
      const docId = record._id.toHexString()
      const firstText = record.segments[0]?.text
      const preview =
        firstText && (record.status === 'ok' || record.status === 'partial')
          ? neutralizeDocText(firstText.slice(0, 1200)).slice(0, 600)
          : undefined

      out.push({
        docId,
        ref: docId,
        fileName: record.fileName,
        kind: record.kind,
        status: record.status,
        note: record.note,
        segmentCount: record.segmentCount,
        totalChars: record.totalChars,
        ...(preview ? { previewText: preview } : {}),
      })
    } catch {
      // Best-effort per item.
    }
  }

  return out
}
