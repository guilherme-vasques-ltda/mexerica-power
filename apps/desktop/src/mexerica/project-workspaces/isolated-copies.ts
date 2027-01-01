// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { folderName } from './plain-status.ts'

import type { WorkspaceSetRecord, WorktreeRecord, WorktreeStatus } from './contract.ts'

export type CopyRow = {
  key: string
  setId?: string
  members: WorktreeRecord[]
  lead: WorktreeRecord
  title: string
  location: string
  finished: boolean
}

export type CopyStatus = {
  changed: number
  ahead: number | null
  behind: number | null
  missing: boolean
  operation: boolean
  locked: boolean
}

/** One row per isolated folder; a multi-repository copy is one row, never one per repository. */
export function copyRows(records: WorktreeRecord[], sets: WorkspaceSetRecord[]): CopyRow[] {
  const rows: CopyRow[] = []
  const grouped = new Set<string>()

  for (const set of sets) {
    const members = records.filter((record) => record.setId === set.id)

    if (members.length === 0) continue
    for (const member of members) grouped.add(member.id)
    if (members.every((member) => member.state === 'closed')) continue
    rows.push({
      key: `set:${set.id}`,
      setId: set.id,
      members,
      lead: members[0],
      title: members.map(folderName).join(', '),
      location: set.root || members[0].worktreeRoot,
      finished: false,
    })
  }
  for (const record of records) {
    if (grouped.has(record.id) || record.setId) continue
    rows.push({
      key: record.id,
      members: [record],
      lead: record,
      title: folderName(record),
      location: record.worktreeRoot,
      finished: record.state === 'closed',
    })
  }

  return rows.sort((a, b) => b.lead.createdAt - a.lead.createdAt)
}

/** Ready single-repository copies with the same project, repository, base and source. */
export function comparableCopyPairs(rows: CopyRow[]): CopyRow[][] {
  const groups = new Map<string, CopyRow[]>()

  for (const row of rows) {
    if (row.setId || row.members.length !== 1) continue
    const record = row.lead

    if (record.state !== 'ready' || record.forPlan) continue
    const key = JSON.stringify([
      record.projectId,
      record.repositoryId,
      record.baseCommit,
      record.sourceRoot,
    ])
    const group = groups.get(key) ?? []

    group.push(row)
    groups.set(key, group)
  }

  return [...groups.values()].filter((group) => group.length > 1)
}

export function summarize(statuses: WorktreeStatus[]): CopyStatus {
  const ahead = statuses.map((status) => status.ahead)

  return {
    changed: statuses.reduce(
      (sum, s) => sum + s.staged + s.modified + s.untracked + s.conflicts.length,
      0,
    ),
    ahead: ahead.some((value) => value === null)
      ? null
      : ahead.reduce<number>((sum, value) => sum + (value ?? 0), 0),
    behind: statuses.some((status) => status.behind === null)
      ? null
      : statuses.reduce<number>((sum, status) => sum + (status.behind ?? 0), 0),
    missing: statuses.some((s) => s.missing),
    operation: statuses.some((s) => s.operation !== null),
    locked: statuses.some((s) => s.locked),
  }
}

/** Runs `job` over `items` with at most `width` in flight; stops taking work once cancelled. */
export async function runLimited<T>(
  items: T[],
  width: number,
  cancelled: () => boolean,
  job: (item: T) => Promise<void>,
) {
  const queue = [...items]
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      if (cancelled()) return
      await job(item)
    }
  }

  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, worker))
}
