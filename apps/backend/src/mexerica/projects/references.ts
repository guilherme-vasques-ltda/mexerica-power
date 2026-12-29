import { z } from 'zod'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { entries } from '@/mexerica/notebooks/store'

import type { NotebookEntry } from '@/mexerica/notebooks/store'
import type { Filter } from 'mongodb'

export const referencesSchema = z
  .array(z.object({ id: z.guid(), revision: z.number().int().positive().safe() }).strict())
  .max(47)

// Older servers increment version on edits but leave newer fields untouched.
// Only a review recorded for this exact write may preserve an earlier revision.
export function effectiveRevision(row: NotebookEntry) {
  return row.revisionRecordedAtVersion === row.version
    ? (row.contentRevision ?? row.version)
    : row.version
}

export function projectReferenceFields(row: NotebookEntry, visible: Set<string>) {
  if (!config.wikiReferences || row.forgottenAt) return {}

  return {
    contentRevision: effectiveRevision(row),
    references: (row.references ?? []).filter((ref) => visible.has(ref.id) && ref.id !== row._id),
  }
}

export function validateReferences(
  refs: z.infer<typeof referencesSchema>,
  live: Map<string, number>,
  before?: NotebookEntry,
) {
  const unique = new Map<string, number>()

  for (const { id, revision } of refs) {
    const original = before?.references?.find((item) => item.id === id)

    if (
      id === before?._id ||
      !live.has(id) ||
      (live.get(id) !== revision && original?.revision !== revision) ||
      (unique.has(id) && unique.get(id) !== revision)
    )
      throw new AppError(409, 'conflict', 'Reload project notes')
    unique.set(id, revision)
  }

  return [...unique].map(([id, revision]) => ({ id, revision }))
}

export async function checkedReferences(
  refs: NotebookEntry['references'],
  scope: Filter<NotebookEntry>,
  before?: NotebookEntry,
) {
  if (!refs) return {}
  if (!config.wikiReferences) throw new AppError(404, 'not_found', 'Not found')
  const targets = refs.length
    ? await entries()
        .find(
          { ...scope, _id: { $in: refs.map((r) => r.id) } },
          { projection: { version: 1, contentRevision: 1, revisionRecordedAtVersion: 1 } },
        )
        .toArray()
    : []

  return {
    references: validateReferences(
      refs,
      new Map(targets.map((r) => [r._id, effectiveRevision(r)])),
      before,
    ),
  }
}
