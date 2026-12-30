import { ensureSpace } from '../../bot-storage/files'
import { storageSpaces } from '../../bot-storage/store'
import { actorFor } from '../access'
import { fencePublicLinks, publicLinks } from '../public-link-store'
import { retainRevision, revision } from '../retention'
import { conflict, documents, readContent, writeContent } from '../storage'

import { findProposal } from './fact'

import type { SourceWatch, WatchOwner } from './store'
import type { DocumentRow } from '../storage'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'
import type { ClientSession } from 'mongodb'

export function sameHeads(before: DocumentRow[], after: DocumentRow[]) {
  return (
    before.length === after.length &&
    before.every((row, index) => {
      const other = after[index]

      return (
        other !== undefined &&
        row._id === other._id &&
        row.sequence === other.sequence &&
        row.head.version === other.head.version &&
        row.head.fileId === other.head.fileId
      )
    })
  )
}

export type WatchProposal = {
  documentId: string
  title: string
  version: number
  sequence: number
  offset: number
  original: string
  replacement: string
}

export async function proposalsFor(
  heads: DocumentRow[],
  watch: SourceWatch,
  read: (row: DocumentRow) => Promise<string>,
) {
  if (!watch.latest || watch.last?.status !== 'observed' || !watch.previous.length) return []
  const latest = watch.latest

  return (
    await Promise.all(
      heads.map(async (row): Promise<WatchProposal | null> => {
        const proposal = findProposal(await read(row), watch.context, watch.previous, latest)

        return (
          proposal && {
            documentId: row._id,
            title: row.head.title,
            version: row.head.version,
            sequence: row.sequence,
            offset: proposal.start,
            original: proposal.original,
            replacement: proposal.replacement,
          }
        )
      }),
    )
  ).filter((item): item is WatchProposal => item !== null)
}

function folderAncestors(folder: string) {
  const steps = folder.split('/')

  return ['', ...steps.map((_, index) => steps.slice(0, index + 1).join('/'))]
}

async function hasPublicLink(spaceId: string, rows: DocumentRow[], session?: ClientSession) {
  return Boolean(
    await publicLinks().findOne(
      {
        spaceId,
        $or: [
          { kind: 'document', item: { $in: rows.map((row) => row._id) } },
          {
            kind: 'folder',
            item: { $in: rows.flatMap((row) => folderAncestors(row.head.folder)) },
          },
        ],
      },
      { projection: { _id: 1 }, session },
    ),
  )
}

export function watchDocuments(ctx: BotStorageContext) {
  return {
    async capture(owner: WatchOwner, botId: string, ids: string[]) {
      await actorFor(owner.teamId, owner.userId, botId)
      const rows = await documents()
        .find({
          _id: { $in: ids },
          teamId: owner.teamId,
          ownerId: owner.userId,
          scope: 'personal',
          archived: false,
          published: { $exists: false },
          review: { $exists: false },
          grants: { $size: 0 },
        })
        .sort({ _id: 1 })
        .toArray()

      if (rows.length !== ids.length) return null
      const space = await storageSpaces().findOne({
        teamId: owner.teamId,
        kind: 'personal',
        ref: owner.userId,
      })

      return space && (await hasPublicLink(space._id, rows)) ? null : rows
    },
    read: (row: DocumentRow) => readContent(ctx, row.teamId, row.head),
    async save(
      row: DocumentRow,
      content: string,
      approval: (session: ClientSession) => Promise<void>,
    ) {
      const actor = await actorFor(row.teamId, row.ownerId)
      const space = await ensureSpace({
        teamId: row.teamId,
        kind: 'personal',
        ref: row.ownerId,
        payerUserId: row.ownerId,
      })
      const next = revision(actor, row.head, row.head.version + 1)

      if (row.head.references) next.references = row.head.references
      // A manually approved correction must remain separate from the prior autosave.
      delete row.head.automaticSince
      const retired = retainRevision(row, next, false)

      row.sequence++
      if (content.length > 250_000) return conflict()
      await writeContent(
        ctx,
        actor,
        row.ownerId,
        row,
        content,
        retired,
        undefined,
        async (session) => {
          if (
            !(await fencePublicLinks(space._id, session)) ||
            (await hasPublicLink(space._id, [row], session))
          )
            return conflict()
          await approval(session)
        },
      )

      return next.version
    },
  }
}

export type WatchDocuments = ReturnType<typeof watchDocuments>
