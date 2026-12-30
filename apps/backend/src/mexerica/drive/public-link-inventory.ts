import { storageFiles } from '../bot-storage/store'

import { actorFor, permissions } from './access'
import { documentsIn, folderExists, folderSubtree } from './folders'
import { documents } from './storage'

import type { SpaceAccess } from '../bot-storage/access'
import type { PublicLink, PublicLinkKind } from './public-link-store'

type Item = { kind: PublicLinkKind; item: string; name: string; folder: string }
type Controls = { id?: string; url?: string }

const scopeRows = (links: PublicLink[], folders: RegExp[], kind: 'file' | 'document') => {
  const ids = links.filter((link) => link.kind === kind).map((link) => link.item)

  return [
    { _id: { $in: ids } },
    ...(folders.length ? [{ [kind === 'file' ? 'folder' : 'head.folder']: { $in: folders } }] : []),
  ]
}

const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)

function ancestors(folder: string) {
  const paths: string[] = []

  for (let path = folder; path; path = parent(path)) paths.push(path)

  return paths
}

const keyOf = ({ kind, item }: Pick<PublicLink, 'kind' | 'item'>) => `${kind}:${item}`

/** The current index of direct and inherited public access in one readable Drive space. */
export async function listPublicLinkInventory(
  { space, userId, write }: SpaceAccess,
  links: PublicLink[],
  controls: (link: PublicLink, may: boolean) => Controls,
) {
  if (!links.length) return []
  const folderLinks = (
    await Promise.all(
      links
        .filter(({ kind }) => kind === 'folder')
        .map(async (link) => (await folderExists(space, link.item)) && link.item),
    )
  ).filter((path): path is string => Boolean(path))
  const folders = folderLinks.map(folderSubtree)
  const directLinks = new Map(links.map((link) => [keyOf(link), link]))
  const inherited = new Set(folderLinks)
  const [files, rows, paths] = await Promise.all([
    storageFiles()
      .find(
        {
          spaceId: space._id,
          trashedAt: { $exists: false },
          state: { $in: ['ready', 'unavailable'] },
          $or: scopeRows(links, folders, 'file'),
        },
        { projection: { name: 1, folder: 1 } },
      )
      .toArray(),
    documents()
      .find(
        { ...documentsIn(space), $or: scopeRows(links, folders, 'document') },
        {
          projection: {
            ownerId: 1,
            scope: 1,
            ref: 1,
            grants: 1,
            archived: 1,
            'head.title': 1,
            'head.folder': 1,
          },
        },
      )
      .toArray(),
    folders.length
      ? storageFiles().distinct('folder', {
          spaceId: space._id,
          trashedAt: { $exists: false },
          folder: { $in: folders },
        })
      : [],
  ])
  const check = rows.length ? permissions(await actorFor(space.teamId, userId)) : null
  const visible = await Promise.all(rows.map(async (row) => ({ row, access: await check?.(row) })))

  const row = (item: Item, may: boolean) => {
    const link = directLinks.get(keyOf(item))
    const via = ancestors(item.folder).filter((path) => inherited.has(path))

    return { ...item, direct: Boolean(link), via, ...(link ? controls(link, may) : {}) }
  }

  const shownFolders = new Set(folderLinks)

  for (const folder of [
    ...paths,
    ...(space.folders ?? []),
    ...visible.flatMap(({ row, access }) => (access && !access.titleOnly ? [row.head.folder] : [])),
  ]) {
    const steps = ancestors(folder)
    const publicRoot = steps.findLastIndex((path) => inherited.has(path))

    for (const path of steps.slice(0, publicRoot + 1)) shownFolders.add(path)
  }

  return [
    ...[...shownFolders].map((item) =>
      row({ kind: 'folder', item, name: basename(item), folder: parent(item) }, write),
    ),
    ...files.map(({ _id: item, name, folder }) => row({ kind: 'file', item, name, folder }, write)),
    ...visible.flatMap(({ row: doc, access }) =>
      access && !access.titleOnly
        ? [
            row(
              { kind: 'document', item: doc._id, name: doc.head.title, folder: doc.head.folder },
              access.canManage,
            ),
          ]
        : [],
    ),
  ]
}
