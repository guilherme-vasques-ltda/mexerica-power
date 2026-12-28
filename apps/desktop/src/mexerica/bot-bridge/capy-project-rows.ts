import { SERVER_PROJECT_KEY } from '../projects/sidebar.ts'

import type { Item } from '../../components/sidebar/types'

/** Another place a team project's work comes from, with its rows for each project. */
export type ProjectSource = {
  id: string
  label: string
  icon: Item['iconNode']
  rows: ReadonlyMap<string, Omit<Item, 'parentKey'>[]>
}

type Native = { label: string; icon: Item['iconNode'] }

// What the Tasks page lists under a project; a Bot moved there is listed with the Bots.
const listed = (item: Item) => Boolean(item.project || (item.task && !item.bot))

/**
 * Splits a team project that has work from another source into one folding group per source,
 * with its own tasks last (MEP-1940). Every other project stays as it was.
 */
export function withProjectSources(
  items: Item[],
  sources: readonly ProjectSource[],
  native: Native,
  fold: (key: string) => void,
): Item[] {
  const added: Item[] = []
  const moved = new Map<string, string>()

  for (const project of items) {
    if (!project.key.startsWith(SERVER_PROJECT_KEY)) continue
    const id = project.key.slice(SERVER_PROJECT_KEY.length)
    const linked = sources.filter((source) => source.rows.get(id)?.length)

    if (!linked.length) continue
    const group = (source: string, { label, icon }: Native): Item => {
      const key = `mexerica-source:${source}:${id}`
      const row = { key, label, iconNode: icon, parentKey: project.key }

      return { ...row, enabled: true, project: true, indented: true, onActivate: () => fold(key) }
    }

    for (const source of linked) {
      const head = group(source.id, source)

      added.push(head, ...source.rows.get(id)!.map((row) => ({ ...row, parentKey: head.key })))
    }
    if (items.some((item) => item.parentKey === project.key && listed(item))) {
      const head = group('mexerica', native)

      added.push(head)
      moved.set(project.key, head.key)
    }
  }
  if (!added.length) return items

  return [
    ...items.map((item) => {
      const parentKey = item.parentKey && moved.get(item.parentKey)

      return parentKey ? { ...item, parentKey } : item
    }),
    ...added,
  ]
}
