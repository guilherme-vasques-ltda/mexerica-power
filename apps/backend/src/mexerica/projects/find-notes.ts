import { getTeamMembership } from '@/lib/identity'
import { AppError } from '@/lib/errors'
import { entries, terms } from '../notebooks/store'
import { searchHybrid } from '../memory-hybrid/search'
import { withoutPlural } from '../portuguese-terms'
import { canSeeProject } from './access'
import { NOTE_LIMITS } from './note-input'
import type { ProjectDoc } from './schema'
import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { NotebookEntry } from '../notebooks/store'
import type { Filter } from 'mongodb'

export async function checkAccess(store: ProjectStore, actor: ProjectActor, project: ProjectDoc) {
  const [live, member] = await Promise.all([
    store.get(actor.teamId, project._id),
    getTeamMembership(actor.userId, actor.teamId),
  ])

  if (!member || !live || !canSeeProject(live, actor.userId))
    throw new AppError(404, 'project_not_found', 'Project not found')
  if (
    live.revision !== project.revision ||
    (member.role === 'VIEWER' && actor.role !== 'VIEWER') ||
    (actor.role === 'ADMINISTRATOR' && member.role !== 'ADMINISTRATOR')
  )
    throw new AppError(409, 'conflict', 'Reload project')

  return live
}

/** Every word of the search, in the singular or the plural: a note keeps its words as written. */
function everyWord(query: string): Filter<NotebookEntry> {
  const words = terms(query)

  // A search with no word in it, such as "?", finds nothing.
  if (!words.length) return { words: { $in: [] } }

  return {
    $and: words.map((word) => ({
      words: { $in: [...new Set([word, withoutPlural(word), `${word}s`])] },
    })),
  }
}

export function findNotes(actor: ProjectActor, query: string, filter: Filter<NotebookEntry>) {
  return searchHybrid<NotebookEntry>({
    collection: entries(),
    scope: () => Promise.resolve(filter),
    viewer: JSON.stringify([actor.teamId, actor.userId]),
    limit: NOTE_LIMITS.perKind * 2,
    query,
    fields: { text: 1 },
    text: (row) => row.text,
    lexical: (where) =>
      entries()
        .find(query.trim() ? { $and: [where, everyWord(query)] } : where, {
          projection: { hybridVector: 0, decisionHistory: 0 },
        })
        .sort({ updatedAt: -1 })
        .limit(NOTE_LIMITS.perKind * 2)
        .toArray(),
  })
}

export function view(actor: ProjectActor, canEdit: boolean, row: NotebookEntry) {
  return {
    id: row._id,
    kind: row.kind as 'note' | 'decision',
    text: row.text,
    version: row.version,
    authorId: row.authorId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    forgottenAt: row.forgottenAt?.toISOString() ?? null,
    ...(row.decision ? { structured: true } : {}),
    canManage: actor.role !== 'VIEWER' && (canEdit || row.authorId === actor.userId),
  }
}
