import { CircleDashed, FolderGit2 } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { ServerProject } from './contract.ts'
import type { Item } from '../../components/sidebar/types'

export const SERVER_PROJECT_KEY = 'mexerica-project:'
/** The Projects area's own row, first in Tasks (MEP-625). */
export const PROJECTS_AREA_ROW = 'mexerica-projects:area'
const NO_PROJECT_KEY = 'project:none'

/** A group the folder grouping made, which a server project takes precedence over. */
const folderGroup = (key: string | undefined) =>
  Boolean(key && (key.startsWith('project:') || key.startsWith('master:')))

/**
 * The team's projects (MEP-500) at the top of Tasks, each folding the tasks and Bots opened in it.
 * Local folder groups keep the rest; with no project at all the list stays as it was.
 */
export function withServerProjects(
  items: Item[],
  projects: readonly ServerProject[],
  rowProps: (key: string, project: ServerProject | null, empty: boolean) => Partial<Item>,
): Item[] {
  if (projects.length === 0) return items
  const known = new Set(projects.map((project) => project.id))
  const keys = new Set(items.map((item) => item.key))
  const placed = items.map((item) => {
    const own = item.mexericaProjectId && known.has(item.mexericaProjectId)
    const nestedUnderTask =
      item.parentKey && keys.has(item.parentKey) && !folderGroup(item.parentKey)

    if (item.project || nestedUnderTask) return item
    if (own) return { ...item, parentKey: `${SERVER_PROJECT_KEY}${item.mexericaProjectId!}` }

    return item.parentKey ? item : { ...item, parentKey: NO_PROJECT_KEY }
  })
  const used = new Set(placed.map((item) => item.parentKey))
  // A folder group made only by tasks that now sit in their project goes with them; one the
  // person added on this computer, or a project memory, stays (it carries its own actions).
  const moved = new Set(
    items.flatMap((item, index) =>
      folderGroup(item.parentKey) && placed[index]?.parentKey !== item.parentKey
        ? [item.parentKey]
        : [],
    ),
  )
  const kept = placed.filter(
    (item) => !(moved.has(item.key) && !used.has(item.key) && !item.actions),
  )
  const rows: Item[] = projects.map((project) => {
    const key = `${SERVER_PROJECT_KEY}${project.id}`

    return {
      key,
      label: project.name,
      icon: FolderGit2,
      enabled: true,
      project: true,
      ...rowProps(key, project, !used.has(key)),
    }
  })
  const hasNone = kept.some((item) => item.key === NO_PROJECT_KEY)
  const rest = kept.filter((item) => item.key !== NO_PROJECT_KEY || used.has(NO_PROJECT_KEY))
  const none: Item[] =
    !hasNone && used.has(NO_PROJECT_KEY)
      ? [
          {
            key: NO_PROJECT_KEY,
            label: t('No project'),
            icon: CircleDashed,
            enabled: true,
            project: true,
            ...rowProps(NO_PROJECT_KEY, null, false),
          },
        ]
      : []

  return [
    ...rows,
    ...rest.filter((item) => item.project),
    ...none,
    ...rest.filter((item) => !item.project),
  ]
}

/** The team project a conversation from the server belongs to, when it names one. */
export function conversationProjectId(conversation: object): string | undefined {
  const id = (conversation as { mexericaProjectId?: unknown }).mexericaProjectId

  return typeof id === 'string' && id ? id : undefined
}
