// What turning the sync on would do, shown to the person before anything is written.
import { AppError } from '@/lib/errors'

import { isTodoistId } from '../api'
import { canWrite, connected } from '../connections'

import { hash, readLocal, readRemote, versionOf } from './fields'
import { planRound } from './plan'
import { haltedProblem, readSides } from './sides'

import type { Sides } from './sides'
import type { SyncHeld, SyncProblem } from './types'
import type { Owner } from '../connections'
import type { TodoistDeps } from '../tokens'

const SAMPLE = 20
/** What My tasks holds in all; more than this could not be copied. */
const MAX_ITEMS = 500

export type SyncChoice = { projectId: string; listId: string }

export type SyncPreview = {
  project: { id: string; name: string; shared: boolean }
  listId: string
  toMexerica: { count: number; titles: string[] }
  toTodoist: { count: number; titles: string[] }
  joined: number
  /** Joined by title, but different otherwise: the person picks a version after it starts. */
  differing: number
  held: SyncHeld[]
  fits: boolean
  /** Names what was shown; starting with anything else is refused. */
  token: string
}

const byId = (rows: string[][]) =>
  rows.toSorted(([a = ''], [b = '']) => Number(a > b) - Number(a < b))

/** Names both sides exactly as read, so a preview is only good for what it showed. */
function sidesToken(choice: SyncChoice, sides: Sides) {
  const mine = sides.items
    .filter((item) => item.listId === choice.listId && !item.completedAt && !item.archivedAt)
    .map((item) => {
      const read = readLocal(item)

      return [item.id, read.ok ? versionOf(read.values) : read.reason]
    })
  const theirs = sides.tasks.map((task) => {
    const read = readRemote(task, sides.zone)

    return [task.id, read.ok ? versionOf(read.values) : read.reason]
  })

  return hash(JSON.stringify([choice.projectId, choice.listId, byId(mine), byId(theirs)]))
}

const HALTED: Partial<Record<SyncProblem, string>> = {
  project_missing: 'todoist_project_missing',
  list_missing: 'todoist_list_missing',
  tasks_off: 'todoist_tasks_off',
}

/** What turning the sync on would do. Reads both sides and writes to neither. */
export async function previewSync(
  owner: Owner,
  choice: SyncChoice,
  deps: TodoistDeps = {},
): Promise<SyncPreview> {
  if (!isTodoistId(choice.projectId)) {
    throw new AppError(400, 'invalid_request', 'Choose a project from the list')
  }
  const connection = await connected(owner, 'sync')

  if (!canWrite(connection)) {
    throw new AppError(409, 'todoist_read_only', 'The sync needs full access in Todoist')
  }
  const sides = await readSides(
    owner,
    connection,
    { ...choice, pairs: [], since: Date.now() },
    deps,
  ).catch((error: unknown) => {
    const problem = haltedProblem(error)
    const code = problem && HALTED[problem]

    if (code) throw new AppError(409, code, 'Choose another project or list')
    throw error
  })
  const plan = planRound({ ...sides, listId: choice.listId, pairs: [], now: Date.now() })
  const creates = <T extends { kind: string }>(ops: T[]) =>
    ops.flatMap((op) => (op.kind === 'create' ? [op as T & { values: { title: string } }] : []))
  const sample = (ops: { values: { title: string } }[]) => ({
    count: ops.length,
    titles: ops.slice(0, SAMPLE).map((op) => op.values.title),
  })
  const toMexerica = sample(creates(plan.local))
  const joined = plan.pairs.filter((pair) => pair.state === 'linked')

  return {
    project: {
      id: sides.project.id,
      name: sides.project.name,
      shared: sides.project.is_shared === true,
    },
    listId: choice.listId,
    toMexerica,
    toTodoist: sample(creates(plan.remote)),
    joined: joined.length,
    differing: joined.filter((pair) => pair.conflicts).length,
    held: plan.held.slice(0, 100),
    fits: sides.items.length + toMexerica.count <= MAX_ITEMS,
    token: sidesToken(choice, sides),
  }
}
