import { canEditProject } from '@/mexerica/projects/access'

import { canDecideOnRun, listProjectWorkflows } from './management'
import { presentLiveRun, presentWorkflow } from './present'
import { queueWaits } from './queue-capacity'
import { mayGuide } from './recovery'
import { correctionView } from './sales-correction'

import type { ProjectDoc } from '@/mexerica/projects/schema'
import type { ProjectActor } from '@/mexerica/projects/service'

export async function workflowList(who: ProjectActor, doc: ProjectDoc, now: Date) {
  const viewer = { userId: who.userId, canDecide: canDecideOnRun(doc, who.userId, who.role) }
  const canEdit = canEditProject(doc, who.userId, who.role)
  const list = await listProjectWorkflows(who.teamId, doc._id, now)
  const waits = await queueWaits(who.teamId, list)

  return {
    library: 1,
    canEdit,
    workflows: list.workflows.map((row) => ({
      ...presentWorkflow(row),
      ...correctionView(row, canEdit ? who.userId : undefined),
    })),
    runs: await Promise.all(
      list.runs.map(async (row) =>
        presentLiveRun(
          row,
          now,
          {
            ...viewer,
            canGuide: viewer.canDecide && row.failure ? await mayGuide(row, who.userId) : false,
          },
          waits.get(row._id.toHexString()),
        ),
      ),
    ),
  }
}
