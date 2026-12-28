import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { storageContext } from '../bot-storage/context'
import { parsed, unavailable } from '../bot-storage/http'

import { actorFor, denied, missing, permissions, verifyGrants } from './access'
import { validatedCreation } from './approved-source'
import { listFor, readonly, selected, summary, titleOnly } from './catalog'
import { readComments, writeComment } from './comments'
import { keepDocumentFolder, savedBeforeRename } from './folders'
import { dropItemLinks } from './public-link-store'
import { retainRevision, revision } from './retention'
import { changeSchema, withdrawalSchema } from './schema'
import { placeOf } from './place-view'
import { conflict, documents, ensureIndexes, readContent, writeContent } from './storage'

import type { Actor } from './access'
import type { View } from './catalog'
import type { DriveDoc, DriveInput } from './contract'
import type { DocumentRow, Revision } from './storage'
import type { StorageBot } from '../bot-storage/bots'
import type { BotStorageContext } from '../bot-storage/files'

async function current(actor: Actor, id: string) {
  const row = await documents().findOne({ _id: id, teamId: actor.teamId })

  return row ?? missing()
}

async function describe(
  ctx: BotStorageContext,
  actor: Actor,
  row: DocumentRow,
  view?: View,
  verified?: string,
): Promise<DriveDoc> {
  const wiki = view === 'wiki'
  const rev = selected(row, view)
  const initial = wiki ? readonly : await permissions(actor)(row)

  if (!rev || !initial) return missing()
  const content = titleOnly(initial)
    ? ''
    : (verified ?? (await readContent(ctx, actor.teamId, rev)))

  return { ...(await metadata(ctx, actor, row, rev, view)), content }
}

async function metadata(
  ctx: BotStorageContext,
  actor: Actor,
  row: DocumentRow,
  rev: Revision,
  view?: View,
) {
  const wiki = view === 'wiki'

  // Storage may be remote. Drop a result that lost its grant, audience or publication
  // during the read, even when the version number itself did not change.
  const live = await actorFor(actor.teamId, actor.userId, actor.botId)
  const rights = wiki ? readonly : await permissions(live)(row)

  if (
    !rights ||
    !(await documents().findOne(
      {
        _id: row._id,
        teamId: actor.teamId,
        ...(wiki
          ? { 'published.fileId': rev.fileId, publicationId: row.publicationId, archived: false }
          : { sequence: row.sequence }),
      },
      { projection: { _id: 1 } },
    ))
  )
    return missing()
  // Published views cannot disclose private drafts, comments, collaborators, or history.
  const limited = wiki || Boolean(actor.botId) || titleOnly(rights)

  return {
    ...(limited ? {} : await placeOf(actor.teamId, rev, actor.userId)),
    ...summary(row, rev, view === undefined ? rights : readonly, wiki),
    ...(!limited && view === undefined ? { sequence: row.sequence } : {}),
    ...(wiki && live.teamAdmin && !actor.botId ? { withdrawKey: row.publicationId } : {}),
    grants: !limited && rights.canManage ? row.grants : [],
    comments: limited
      ? []
      : await readComments(
          ctx,
          actor.teamId,
          row.comments.filter((c) => !c.external),
        ),
    versions: limited
      ? []
      : [...row.history, row.head].map(({ title, version, createdAt, author }) => ({
          title,
          version,
          createdAt,
          author,
        })),
  }
}

export async function readFor(ctx: BotStorageContext, actor: Actor, id: string, view?: View) {
  const row = await current(actor, id)

  try {
    return await describe(ctx, actor, row, view)
  } catch (error) {
    // An autosave can retire the object mid-read. Never substitute another
    // revision for a pinned version, or a draft for a Wiki publication.
    if (view !== undefined) throw error
    const next = await current(actor, id)

    if (next.sequence === row.sequence) throw error

    return describe(ctx, actor, next)
  }
}

export async function createFor(ctx: BotStorageContext, actor: Actor, body: unknown) {
  const { host, approvedSource, ...input } = await validatedCreation(actor, body)
  const row: DocumentRow = {
    _id: randomUUID(),
    teamId: actor.teamId,
    scope: input.scope,
    ref: input.ref,
    ownerId: actor.userId,
    ...(approvedSource ? { approvedSource } : {}),
    archived: false,
    sequence: 1,
    head: revision(actor, input, 1),
    history: [],
    comments: [],
    grants: [],
  }
  const rights = await permissions(actor)(row)

  if (!rights?.canEdit) return denied()
  // Only the payer picks their own computer, and only for a document they create themselves.
  if (host && (actor.botId || rights.payer !== actor.userId)) return denied()
  await ensureIndexes()
  await writeContent(ctx, actor, rights.payer, row, input.content, [], host)

  return describe(ctx, actor, row, undefined, input.content)
}

export async function changeFor(ctx: BotStorageContext, actor: Actor, id: string, body: unknown) {
  const { version, change } = parsed(changeSchema, body)
  const row = await current(actor, id)
  const rights = await permissions(actor)(row)

  if (!rights) return missing()
  if (row.head.version !== version) return conflict()
  if (row.archived && change.action !== 'restore') return denied()
  if ('expectedSequence' in change && change.expectedSequence !== row.sequence) return conflict()
  row.sequence++
  if (change.action === 'edit') {
    const { folder: before, formerFolders } = row.head
    const stale = rights.canEdit && (await savedBeforeRename(ctx, row, change))

    if (stale) change.folder = before
    if (
      !rights.canEdit ||
      (actor.botId &&
        (change.title !== row.head.title ||
          change.folder !== row.head.folder ||
          change.template !== row.head.template))
    )
      return denied()
    const automatic = Boolean(change.automatic && row.scope === 'personal' && !actor.botId)
    const retired = retainRevision(row, revision(actor, change, version + 1), automatic)

    if (stale) row.head.formerFolders = formerFolders
    await writeContent(ctx, actor, rights.payer, row, change.content, retired)
    if (before !== change.folder) await keepDocumentFolder(row, rights.payer, before)

    return describe(ctx, actor, row, undefined, change.content)
  }
  if (actor.botId) return denied()
  if (change.action === 'comment' ? !rights.canEdit : !rights.canManage) return denied()
  if (change.action === 'publish' && !rights.canPublish) return denied()
  if (change.action === 'share' && row.scope !== 'personal') return denied()
  // Revoking access must also work during a storage outage.
  const content =
    change.action === 'publish' || (change.action === 'comment' && change.quote)
      ? await readContent(ctx, actor.teamId, row.head)
      : undefined
  const live = await actorFor(actor.teamId, actor.userId)
  const currentRights = await permissions(live)(row)

  if (change.action === 'comment' ? !currentRights?.canEdit : !currentRights?.canManage)
    return denied()
  switch (change.action) {
    case 'comment': {
      if (row.comments.length >= 500)
        throw new AppError(422, 'drive_comment_limit', 'Too many comments')
      if (change.quote && !content?.includes(change.quote)) return conflict()
      delete row.head.automaticSince
      await writeComment(ctx, actor, rights.payer, row, { version, ...change })

      return metadata(ctx, actor, row, row.head)
    }
    case 'share':
      await verifyGrants(live, change.grants, row.grants)
      await actorFor(actor.teamId, actor.userId)
      row.grants = change.grants
      break
    case 'publish':
      if (!currentRights?.canPublish) return denied()
      delete row.head.automaticSince
      row.published = row.head
      row.publicationId = randomUUID()
      break
    case 'unpublish':
    case 'archive':
    case 'restore':
      if (change.action === 'archive') delete row.review
      if (change.action !== 'unpublish') row.archived = change.action === 'archive'
      delete row.publicationId
      delete row.published
      break
  }
  // For good: neither archiving nor restoring leaves a public link behind.
  if (change.action === 'restore') await dropItemLinks('document', [id])
  const result = await documents().replaceOne(
    { _id: id, teamId: actor.teamId, sequence: row.sequence - 1 },
    row,
  )

  if (!result.matchedCount) return conflict()
  if (change.action === 'archive') {
    await dropItemLinks('document', [id])
    await keepDocumentFolder(row, rights.payer, row.head.folder)
  }

  return metadata(ctx, actor, row, row.head)
}

// Moderation of the public copy must never fetch the underlying private draft.
export async function withdrawPublication(actor: Actor, id: string, body: unknown) {
  const { withdrawKey } = parsed(withdrawalSchema, body)

  if (actor.botId || !(await actorFor(actor.teamId, actor.userId)).teamAdmin) return denied()
  const result = await documents().updateOne(
    {
      _id: id,
      teamId: actor.teamId,
      archived: false,
      publicationId: withdrawKey,
      published: { $exists: true },
    },
    { $inc: { sequence: 1 }, $unset: { published: '', publicationId: '' } },
  )

  if (!result.matchedCount) conflict()
}

function botActor(bot: StorageBot) {
  if (!config.mexericaBotStorage.enabled || !config.mexericaBotStorage.shared) unavailable()

  return actorFor(bot.teamId, bot.userId, bot.sessionId)
}
export async function listBotDocuments(bot: StorageBot, wiki: boolean, query?: string) {
  return listFor(storageContext(), await botActor(bot), wiki, query)
}
export async function readBotDocument(bot: StorageBot, id: string, wiki: boolean) {
  return readFor(storageContext(), await botActor(bot), id, wiki ? 'wiki' : undefined)
}
export async function createBotDocument(
  bot: StorageBot,
  input: { title: string; content: string; folder: string },
) {
  return createFor(storageContext(), await botActor(bot), {
    ...input,
    scope: 'bot',
    ref: bot.sessionId,
    template: false,
  })
}
export async function editBotDocument(
  bot: StorageBot,
  id: string,
  expectedVersion: number,
  content: string,
) {
  const actor = await botActor(bot)
  const { title, folder, template } = (await current(actor, id)).head

  const saved = await changeFor(storageContext(), actor, id, {
    version: expectedVersion,
    change: { action: 'edit', title, folder, template, content },
  })

  return { ...saved, content }
}
