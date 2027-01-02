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

type Item = {
  index: number
  parent_index: number | null
  role: string
  frame?: { x: number; y: number }
}

/** The choices of a closed list, all in the same place. The ones to click are in the open menu. */
export function foldedItems(nodes: readonly Item[]): Set<number> {
  const places = new Map<string, number[]>()

  for (const { index, parent_index, role, frame } of nodes) {
    if (role !== 'AXMenuItem' || !frame) continue
    const place = [parent_index, frame.x, frame.y].join()

    places.set(place, [...(places.get(place) ?? []), index])
  }

  return new Set([...places.values()].filter((items) => items.length > 1).flat())
}
