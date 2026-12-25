// Deleting a project takes several steps, and any of them may fail or be cut short (MEP-1974). What was
// asked is written down first and struck off last, so what is left is finished later: when the person
// asks again, or by the sweep. Every step may run twice. None of them erases a conversation.
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { mongoProjectStore } from './store'

import type { ProjectDeps } from './service'

export type ProjectDeletion = {
  /** The project's id. */
  _id: string
  teamId: string
  /** Who deleted it. */
  userId: string
  at: Date
  /** Its Bot is already archived: its person may have brought it back since. */
  botReleased?: true
}

export type ProjectDeletions = {
  begin(deletion: ProjectDeletion): Promise<void>
  find(teamId: string, projectId: string): Promise<ProjectDeletion | null>
  botReleased(projectId: string): Promise<void>
  end(projectId: string): Promise<void>
}

export const projectDeletions = () => db().collection<ProjectDeletion>('mexerica_project_deletions')

export const mongoProjectDeletions: ProjectDeletions = {
  async begin({ _id, ...deletion }) {
    await projectDeletions().updateOne({ _id }, { $set: deletion }, { upsert: true })
  },
  find: (teamId, projectId) => projectDeletions().findOne({ _id: projectId, teamId }),
  async botReleased(projectId) {
    await projectDeletions().updateOne({ _id: projectId }, { $set: { botReleased: true } })
  },
  async end(projectId) {
    await projectDeletions().deleteOne({ _id: projectId })
  },
}

type Steps = Pick<ProjectDeps, 'store' | 'releaseBot' | 'removeNotes' | 'deletions'>

/** What follows once the project itself is gone, from wherever it stopped. */
export async function finishDeletion(deps: Steps, deletion: ProjectDeletion): Promise<void> {
  const { _id: projectId, teamId, userId } = deletion

  // Its deliverables go with it, and may have been left behind.
  await deps.store.remove(teamId, projectId)
  if (!deletion.botReleased) {
    await deps.releaseBot?.(teamId, projectId, userId)
    await deps.deletions?.botReleased(projectId)
  }
  await deps.removeNotes?.(teamId, projectId)
  await deps.deletions?.end(projectId)
}

const BATCH = 100
/** Long enough for the request that deletes the project to finish by itself. */
const GRACE_MS = 60_000

/** Finishes the deletions that stopped halfway. One whose project is still there never happened. */
export async function sweepProjectDeletions(
  deps: Pick<Steps, 'releaseBot' | 'removeNotes'>,
  now = new Date(),
): Promise<void> {
  const left = await projectDeletions()
    .find({ at: { $lte: new Date(now.getTime() - GRACE_MS) } })
    .sort({ at: 1 })
    .limit(BATCH)
    .toArray()
  const steps = { ...deps, store: mongoProjectStore, deletions: mongoProjectDeletions }

  for (const deletion of left) {
    try {
      if (await mongoProjectStore.get(deletion.teamId, deletion._id))
        await mongoProjectDeletions.end(deletion._id)
      else await finishDeletion(steps, deletion)
    } catch (error) {
      logError('mexerica.projects.deletion_failed', error, { team_id: deletion.teamId })
    }
  }
}

const SWEEP_MS = 60_000
let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

export function startProjectDeletionSweeper(
  deps: Parameters<typeof sweepProjectDeletions>[0],
): void {
  if (timer) return
  timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    sweepProjectDeletions(deps)
      .catch((error: unknown) => {
        logError('mexerica.projects.deletion_sweep_failed', error)
      })
      .finally(() => {
        sweeping = false
      })
  }, SWEEP_MS)
  timer.unref()
}

export function stopProjectDeletionSweeper(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}
