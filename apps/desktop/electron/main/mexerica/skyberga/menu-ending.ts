// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What choosing an item of a menu does, told by the whole way to it and not by its last name alone.
import { endingOfButton, endingOfLabel } from './label-ending.ts'
import { menuPath } from './live-keys.ts'

import type { EndingKind } from './hold.ts'
import type { Ending } from './label-ending.ts'

const FILES = new Set(
  (
    'txt md rtf pdf doc docx xls xlsx ppt pptx csv odt ods pages numbers key ' +
    'png jpg jpeg heic gif zip'
  ).split(' '),
)
/** One word that ends as the name of a file does. */
const isFile = (name: string) =>
  FILES.has(/^\S+\.(\w+)$/u.exec(name.trim())?.[1]?.toLowerCase() ?? '')

const says = (name: string) => endingOfLabel(name, 'AXMenuItem')

/**
 * `way`: the names from the first menu to the item. A menu above it may say what all its items do,
 * as "Delete > All" and "Send to > Ana". The last two names may only say it together, as "Move to >
 * Trash". An item that goes by the name of a file, as "invite.txt" among the open windows, does
 * nothing by that name: only the menus above it tell.
 */
export function endingOfMenu(way: readonly string[]): EndingKind | null {
  const names = way.map((name) => name.trim()).filter(Boolean)
  const item = names.at(-1)

  if (!item) return null
  const above = names.slice(0, -1)
  const own = isFile(item) ? [] : [says(item), says(names.slice(-2).join(' '))]
  const found = [...above.map(says), ...own]

  return found.includes('delete') ? 'delete' : found.includes('send') ? 'send' : null
}

/** The same, of a menu as a step names it: "File > Move to Trash". */
export const endingOfMenuPath = (menu: string) => endingOfMenu(menuPath(menu))

type Node = {
  index: number
  parent_index: number | null
  role: string
  label?: string
  title?: string
  description?: string
}

/** The names of the menus an item of an open menu is in, from the first one, and then its own. */
export function menuWay(nodes: readonly Node[], item: Node): string[] {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const nameOf = ({ label, title, description }: Node) => label || title || description || ''
  const way = [nameOf(item)]

  for (let at = item, n = 0; at.parent_index !== null && n < 16; n++) {
    const parent = byIndex.get(at.parent_index)

    if (!parent || !/^AXMenu(?:Item|BarItem|Bar)?$/u.test(parent.role)) break
    if (parent.role !== 'AXMenu' && parent.role !== 'AXMenuBar') way.unshift(nameOf(parent))
    at = parent
  }

  return way
}

/**
 * What pressing an item of an open menu does: what its own names say, as for any button, or what
 * the way to it says.
 */
export function endingOfItem(nodes: readonly Node[], item: Node): Ending | null {
  const way = menuWay(nodes, item)
  const name = way.at(-1) ?? ''
  const ends = endingOfMenu(way)
  const own = isFile(name) ? null : endingOfButton(item)

  if (!ends || own?.ends === 'delete') return own

  return { ends: ends === 'delete' ? ends : (own?.ends ?? ends), name: own?.name ?? name }
}
