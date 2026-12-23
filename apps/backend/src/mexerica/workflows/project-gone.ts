// Workflows (MEP-1878): a deleted project ends the runs still open in it. Its workflows stay stored,
// and none of them starts again. A pass of the sweep, so it also reaches what a restart, a repair
// being settled or a run started meanwhile left behind.
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { projects } from '@/mexerica/projects/store'

import { cancelRun } from './cancel'
import { OPEN_RUN_STATUSES } from './policy'
import { workflowRuns } from './store'

const BATCH = 200

export async function cancelRunsOfGoneProjects(now: Date): Promise<void> {
  const open = { status: { $in: [...OPEN_RUN_STATUSES] } }
  const used = await workflowRuns().distinct('projectId', open)

  if (used.length === 0) return
  const kept = new Set(await projects().distinct('_id', { _id: { $in: used } }))
  const gone = used.filter((id) => !kept.has(id))

  if (gone.length === 0) return
  const runs = await workflowRuns()
    .find({ ...open, projectId: { $in: gone } }, { projection: { teamId: 1 } })
    .limit(BATCH)
    .toArray()

  for (const run of runs) {
    try {
      await cancelRun(run.teamId, run._id.toHexString(), now)
    } catch (error) {
      // It changed meanwhile, or its repair is being settled: the next pass looks again.
      if (error instanceof AppError) continue
      logError('mexerica.workflow.project_gone_failed', error, { run_id: run._id.toHexString() })
    }
  }
}
