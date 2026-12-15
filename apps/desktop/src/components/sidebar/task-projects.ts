import { CircleDashed, Folder } from 'lucide-react'

import { t } from '../../i18n/index.ts'
import { projectName } from '../../lib/taskProjects.ts'

import type { MemoryProject } from '../../mexerica/project-memory/contract'
import type { WorktreeRecord } from '../../mexerica/project-workspaces/contract.ts'
import type { Item } from './types'

const NO_PROJECT_KEY = 'project:none'

/**
 * Tasks under their projects: one row per project folds its tasks, newest
 * project first, and tasks in none follow under No project. With no project
 * at all the list stays as it was.
 */
export function withProjects(
  tasks: Item[],
  added: readonly string[],
  rowProps: (
    key: string,
    path: string | null,
    empty: boolean,
    project?: MemoryProject,
  ) => Partial<Item>,
  projects: readonly MemoryProject[] = [],
  worktrees: readonly Pick<WorktreeRecord, 'workspacePath' | 'sourceRoot'>[] = [],
): Item[] {
  const origins = new Map(worktrees.map((record) => [record.workspacePath, record.sourceRoot]))
  const folderFor = (task: Item) =>
    task.projectPath && (origins.get(task.projectPath) ?? task.projectPath)
  const memberships = new Map(
    projects.flatMap((project) => project.folders.map((folder) => [folder, project] as const)),
  )
  const projectKey = (path: string) => {
    const master = memberships.get(path)

    return master ? `master:${master.id}` : `project:${path}`
  }
  const paths = [
    ...new Set([
      ...tasks.flatMap((task) => folderFor(task) || []),
      ...added,
      ...memberships.keys(),
    ]),
  ]
  const groups = new Map(paths.map((path) => [projectKey(path), path]))

  if (paths.length === 0) return tasks
  const keys = new Set(tasks.map((task) => task.key))
  // A sub-agent stays under its parent; every other task goes under its project.
  const nested = tasks.map((task) => {
    if (task.parentKey && keys.has(task.parentKey)) return task
    const folder = folderFor(task)

    return { ...task, parentKey: folder ? projectKey(folder) : NO_PROJECT_KEY }
  })

  const row = (key: string, label: string, path: string | null): Item => ({
    key,
    label,
    icon: path ? Folder : CircleDashed,
    enabled: true,
    project: true,
    ...rowProps(
      key,
      path,
      !nested.some((task) => task.parentKey === key),
      path ? memberships.get(path) : undefined,
    ),
  })
  const loose = nested.some((task) => task.parentKey === NO_PROJECT_KEY)

  return [
    ...[...groups].map(([key, path]) =>
      row(key, memberships.get(path)?.name ?? projectName(path), path),
    ),
    ...(loose ? [row(NO_PROJECT_KEY, t('No project'), null)] : []),
    ...nested,
  ]
}
