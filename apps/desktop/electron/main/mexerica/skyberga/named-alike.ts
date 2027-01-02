// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isExportableRole } from './decision-client.ts'

type Named = { role: string; label?: string; title?: string; description?: string }

/** A date, a time or both. Its parts are inside it, and a text is never one of them. */
export const DATES = new Set(['AXDateTimeArea', 'AXDateField', 'AXTimeField'])
const MOMENT = /^(?:\d{4}-\d\d-\d\d(?: \d\d:\d\d)?|\d\d:\d\d)$/u

/** A date is typed in one form only: in any other, its day may be taken for its month. */
export const fitsDate = (role: string, step: { action: string; args: object }) =>
  !DATES.has(role) ||
  step.action !== 'type_text' ||
  ('text' in step.args && MOMENT.test(String(step.args.text)))

const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField', ...DATES])

export const norm = (value: string) =>
  value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ')

/**
 * Whether the page or the app gave it no name, as a search box with only a hint inside. The label of
 * a field with no name is that hint or what is typed in it.
 */
export const nameless = ({ role, label, title, description }: Named) =>
  ![FIELDS.has(role) ? '' : label, title, description].some((name) => name?.trim())

/** The only control with exactly this name, when the kind asked for has none: a link called a button. */
export function namedAlike<N extends Named, M extends { node: N; ancestors: readonly N[] }>(
  all: readonly M[],
  wanted: string,
  typing: boolean,
): M | null {
  const same = all.filter(
    ({ node }) =>
      node.role !== 'AXWindow' &&
      (!typing || FIELDS.has(node.role)) &&
      [node.label, node.title, node.description].some((name) => name && norm(name) === wanted),
  )
  const controls = same.filter(({ node }) => isExportableRole(node.role))
  const pool = controls.length > 0 ? controls : same
  const outer = pool.filter(({ ancestors }) => !pool.some(({ node }) => ancestors.includes(node)))

  return outer.length === 1 ? outer[0]! : null
}

/**
 * The folders of a save window. The menu lists the way to the one in use and then the favorites, so
 * the Desktop comes twice while in use. The favorite is the known place.
 */
export function favoriteFolder<
  M extends { node: { automation_id?: string; parent_index: number | null } },
>(same: readonly M[]): M | null {
  const menu = same[0]?.node.parent_index

  return same.every(
    ({ node }) => node.automation_id === 'retargetFromMenuItem:' && node.parent_index === menu,
  )
    ? (same.at(-1) ?? null)
    : null
}

type Item = Named & {
  index: number
  parent_index: number | null
  frame?: { x: number; y: number }
}

/**
 * The items of each menu, by the place each one is in. One with no name is not a choice: a menu
 * keeps such items, switched off, in the place of the one that follows them.
 */
function placed(nodes: readonly Item[]) {
  const menus = new Map<number | null, Map<string, number[]>>()

  for (const node of nodes) {
    const { index, parent_index, role, frame } = node

    if (role !== 'AXMenuItem' || !frame || nameless(node)) continue
    const places = menus.get(parent_index) ?? new Map<string, number[]>()
    const place = [frame.x, frame.y].join()

    menus.set(parent_index, places.set(place, [...(places.get(place) ?? []), index]))
  }

  return [...menus.values()]
}

/**
 * In an open menu, an item in the place of the one before it is what that one turns into while
 * Option is held, as "Duplicate Exactly" for "Duplicate". Only the first is on the screen.
 */
export const optionTwins = (nodes: readonly Item[]): Set<number> =>
  new Set(
    placed(nodes).flatMap((places) =>
      places.size > 1 ? [...places.values()].flatMap((items) => items.slice(1)) : [],
    ),
  )

/**
 * The items nothing can click. In a closed list the choices are all in the same place, and the ones
 * to click are in the open menu. In an open one, those only shown while Option is held.
 */
export function foldedItems(nodes: readonly Item[]): Set<number> {
  const closed = placed(nodes).flatMap((places) =>
    places.size === 1 ? [...places.values()].filter((items) => items.length > 1).flat() : [],
  )

  return new Set([...closed, ...optionTwins(nodes)])
}
