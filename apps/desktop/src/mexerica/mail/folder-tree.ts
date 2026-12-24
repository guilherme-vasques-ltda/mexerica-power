// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Gmail writes a nested label as "Parent/Child" in its name. This turns those names into a tree for
// the screen only: every label keeps its own id, and nothing changes in the mailbox.
import { FOLDER_ORDER } from './model.ts'

import type { FolderRole, MailFolder } from '../../../shared/mexerica/mail-contract.ts'

export type FolderNode = {
  /** The names from the top down, so equal names on two branches stay apart. */
  key: string
  label: string
  /** Missing for a parent that is no label of its own, or one the person hid in Gmail. */
  folder?: MailFolder
  children: FolderNode[]
}

export type Place =
  | { kind: 'all' }
  | { kind: 'drafts' }
  /** `folder: null` is the account's inbox. */
  | { kind: 'folder'; accountId: string; folder: string | null }

export const isCurrentFolder = (place: Place, folder: MailFolder) =>
  place.kind === 'folder' &&
  (place.folder === folder.path || (place.folder === null && folder.role === 'inbox'))

/** What the short list keeps. */
const COMPACT_ROLES = new Set<FolderRole>(['inbox', 'sent', 'junk'])

export const inCompactList = (folder: Pick<MailFolder, 'role'>) => COMPACT_ROLES.has(folder.role)

export const systemFolders = (folders: MailFolder[]) =>
  folders
    .filter((folder) => folder.role !== 'other')
    .sort((a, b) => FOLDER_ORDER.indexOf(a.role) - FOLDER_ORDER.indexOf(b.role))

/** The person's own folders: a tree for Gmail, the server's flat list for every other account. */
export function folderTree(folders: MailFolder[], nested: boolean): FolderNode[] {
  const own = folders.filter((folder) => folder.role === 'other')

  if (!nested)
    return own.map((folder) => ({ key: folder.path, label: folder.name, folder, children: [] }))

  const top: FolderNode[] = []

  for (const folder of own) {
    const split = folder.name.split('/')
    const names = split.every((name) => name.trim()) ? split : [folder.name]
    let level = top

    names.forEach((label, depth) => {
      const key = names.slice(0, depth + 1).join('/')
      let node = level.find((item) => item.key === key)

      if (!node) {
        node = { key, label, children: [] }
        level.push(node)
      }
      if (depth === names.length - 1) node.folder = folder
      level = node.children
    })
  }

  const order = (nodes: FolderNode[]): FolderNode[] =>
    nodes
      .toSorted((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
      .map((node) => ({ ...node, children: order(node.children) }))

  return order(top)
}

/** The tree from the top down, as one list. */
export const flatten = (nodes: FolderNode[]): FolderNode[] =>
  nodes.flatMap((node) => [node, ...flatten(node.children)])

export const holds = (node: FolderNode, path: string): boolean =>
  node.children.some((child) => child.folder?.path === path || holds(child, path))
