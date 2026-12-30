import { AppError } from '@/lib/errors'

import { readDeadlineCheck } from './service'

import type { ProjectActor } from '../service'
import type { CheckDeps } from './service'

type Candidate = { projectId: string; noteId: string }
type Candidates = (teamId: string, userId: string) => Promise<Candidate[]>

export async function deadlineAlerts(deps: CheckDeps, actor: ProjectActor, candidates: Candidates) {
  if (actor.role === 'VIEWER') return []
  const recent = await candidates(actor.teamId, actor.userId)
  const rows = await Promise.all(
    recent.map(async (item) => {
      try {
        const check = await readDeadlineCheck(deps, actor, item.projectId, item.noteId, true)

        if (
          check.status !== 'divergent' ||
          !('approvedBy' in check) ||
          check.approvedBy !== actor.userId
        )
          return null

        return { ...item, ...check }
      } catch (error) {
        if (error instanceof AppError && [403, 404, 409].includes(error.status)) return null
        throw error
      }
    }),
  )

  return rows.flatMap((item) => (item ? [item] : []))
}
