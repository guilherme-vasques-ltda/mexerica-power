import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { copyId, verifyCapture, recheckOrigin } from '../wiki-source'
import { storageContext } from '../bot-storage/context'
import { parsed, unavailable } from '../bot-storage/http'

import { actorFor, denied, missing, permissions, verifyGrants } from './access'
import { validatedCreation } from './approved-source'
import { listFor, readonly, selected, titleOnly } from './catalog'
import { writeComment } from './comments'
import { keepDocumentFolder, savedBeforeRename } from './folders'
import { dropItemLinks } from './public-link-store'
import { retainRevision, revision } from './retention'
import { changeSchema } from './schema'
import { savedCopy } from './saved-copy'
import { setLinks } from './wiki-links'
import { metadata } from './metadata'
import { ensureIndexes } from './document-indexes'
import { conflict, documents, readContent, writeContent } from './storage'

import type { Actor } from './access'
import type { View } from './catalog'
import type { Coverage } from './wiki-search'
import type { DriveDoc, DriveInput } from './contract'
import type { DocumentRow } from './storage'
import type { StorageBot } from '../bot-storage/bots'
import type { BotStorageContext } from '../bot-storage/files'

async function current(actor: Actor, id: string) {
  const row = await documents().findOne({ _id: id, teamId: actor.teamId })

  if (!row) return missing()
  // Older servers omitted citations when saving a new draft. Recover only this original's
  // last explicit list, including an intentional empty list. Leave published snapshots intact.
  if (row.head.references === undefined) {
    const prior = row.history.findLast((rev) => rev.references !== undefined)

    if (prior) row.head = { ...row.head, references: prior.references }
  }

  return row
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
  const { host, approvedSource, capture, copyKey, ...input } = await validatedCreation(actor, body)

  if (capture && (actor.botId || input.scope !== 'personal' || input.folder || input.template))
    return denied()
  if (copyKey && (actor.botId || input.scope !== 'personal')) return denied()
  // Either one names the document, so a repeat finds it instead of making another.
  const stamp = capture?.stamp ?? (copyKey && `copy-key:${copyKey.toLowerCase()}`)
  const row: DocumentRow = {
    ...(capture ? { wikiOrigin: await verifyCapture(actor, capture, input.content) } : {}),
    _id: stamp ? copyId(actor, { stamp }) : randomUUID(),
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
  const existing = async () =>
    stamp ? savedCopy(actor, row._id, input, (prior) => describe(ctx, actor, prior)) : undefined
  const saved = await existing()

  if (saved) return saved
  // Only the payer picks their own computer, and only for a document they create themselves.
  if (host && (actor.botId || rights.payer !== actor.userId)) return denied()
  await ensureIndexes()
  try {
    await writeContent(
      ctx,
      actor,
      rights.payer,
      row,
      input.content,
      [],
      host,
      row.wikiOrigin
        ? async () => {
            await recheckOrigin(actor, row.wikiOrigin!)
          }
        : undefined,
    )
  } catch (error) {
    // Sent twice at once: the one that lost the insert answers with the winner's document.
    const winner = await existing()

    if (winner) return winner
    throw error
  }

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
    const next = revision(actor, change, version + 1)

    if (row.head.references) next.references = row.head.references
    const retired = retainRevision(row, next, automatic)

    if (change.references) {
      if (actor.botId || !rights.canPublish || automatic) return denied()
      await setLinks(row, change.references, false)
    }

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
    case 'review':
      if (!currentRights?.canPublish) return denied()
      await setLinks(row, change.references, true)
      break
    case 'share':
      await verifyGrants(live, change.grants, row.grants)
      await actorFor(actor.teamId, actor.userId)
      row.grants = change.grants
      break
    case 'publish':
      if (!currentRights?.canPublish) return denied()
      if (row.wikiOrigin) await recheckOrigin(live, row.wikiOrigin)
      delete row.head.automaticSince
      if (config.wikiReferences && row.head.references)
        await setLinks(row, row.head.references, false, true)
      row.published = { ...row.head }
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

export { withdrawPublication } from './withdraw'
function botActor(bot: StorageBot) {
  if (!config.mexericaBotStorage.enabled || !config.mexericaBotStorage.shared) unavailable()

  return actorFor(bot.teamId, bot.userId, bot.sessionId)
}
export async function listBotDocuments(
  bot: StorageBot,
  wiki: boolean,
  query?: string,
  coverage?: Coverage,
) {
  return listFor(storageContext(), await botActor(bot), wiki, query, coverage)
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
