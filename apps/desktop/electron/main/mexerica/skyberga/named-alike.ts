// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isExportableRole } from './decision-client.ts'

type Named = { role: string; label?: string; title?: string; description?: string }

const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXComboBox', 'AXSearchField'])

export const norm = (value: string) =>
  value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ')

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
