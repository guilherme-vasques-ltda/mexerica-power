import { AppError } from '@/lib/errors'

import { storageFiles, storageSpaces } from '../bot-storage/store'
import { deleteForever, trashFile } from '../bot-storage/trash'
import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'

import { allPages, callPages } from './gateway'

import type { BotStorageContext } from '../bot-storage/files'
import type { Prototype } from '../prototypes/store'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'

const conflict = () =>
  new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')

export async function linkedPageFiles(line: Prototype) {
  const links = [
    ...line.versions.map(({ fileId }) => ({ fileId, botId: line.botId })),
    ...(line.previousFiles ?? []),
  ]
  const byId = new Map(links.map(({ fileId, botId }) => [fileId, botId]))
  const files = await storageFiles()
    .find({
      $or: [
        { _id: { $in: [...byId.keys()] } },
        { teamId: line.teamId, 'origin.kind': 'agent', 'origin.prototypeId': line._id },
      ],
    })
    .toArray()
  const ids = [...new Set([...byId.keys(), ...files.map(({ _id }) => _id)])]
  const shared = await prototypes().findOne({
    _id: { $ne: line._id },
    $or: [{ 'versions.fileId': { $in: ids } }, { 'previousFiles.fileId': { $in: ids } }],
  })

  if (shared) throw conflict()
  const spaces = await storageSpaces()
    .find({
      _id: { $in: files.map(({ spaceId }) => spaceId) },
      teamId: line.teamId,
      kind: 'bot',
      payerUserId: line.userId,
    })
    .toArray()
  const scope = new Map(spaces.map((space) => [space._id, space.ref]))

  for (const file of files) {
    const botId =
      byId.get(file._id) ??
      (file.origin.kind === 'agent' && file.origin.prototypeId === line._id
        ? file.origin.prototypeBotId
        : undefined)

    if (!botId || file.teamId !== line.teamId || scope.get(file.spaceId) !== botId) throw conflict()
    if (
      file.origin.kind === 'agent' &&
      file.origin.prototypeId &&
      file.origin.prototypeId !== line._id
    )
      throw conflict()
  }

  return files
}

export async function deletePage(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  id: string,
  version: number,
  storage: () => BotStorageContext,
) {
  const { pages, purges } = await allPages(settings, owner)

  if (!purges)
    throw new AppError(
      409,
      'pages_purge_unavailable',
      'This server cannot delete the page and its files yet',
    )
  const pending = await prototypes().findOne({ userId: owner, 'deletingPage.id': id })
  const page = pages.find((item) => item.id === id) ?? pending?.deletingPage

  if (!page) return { id }
  if (
    page.version !== version ||
    pages.some((item) => item.source === page.source && item.id !== id)
  )
    throw conflict()
  const key = { _id: page.source, userId: owner }
  const remote = () => callPages(settings, 'change', owner, { id, version, action: 'purge' })

  return writePrototype(page.source, async (verify) => {
    const line = await prototypes().findOne(key)

    if (!line) return remote()
    if (line.erasingAccountSpaces) throw conflict()
    if (line.deletingPage && line.deletingPage.id !== id) throw conflict()
    if (line.online && line.online.pageId !== id) throw conflict()
    const files = await linkedPageFiles(line)
    const ctx = files.length ? storage() : null

    await verify()
    await prototypes().updateOne(key, { $set: { deletingPage: page } })
    await remote()
    if (ctx)
      for (const file of files) {
        await verify()
        await deleteForever(ctx, await trashFile(ctx, file))
      }
    await verify()
    await prototypes().deleteOne({ ...key, 'deletingPage.id': id })

    return { id }
  })
}
