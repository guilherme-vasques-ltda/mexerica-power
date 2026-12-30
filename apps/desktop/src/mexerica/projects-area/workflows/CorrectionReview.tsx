import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { canEditStages } from './draft-steps'
import { SalesCorrectionPilot } from './SalesCorrectionPilot'
import { WorkflowDraftModal } from './WorkflowDraftModal'

import type { Workflow, WorkflowRun } from './model'

export type CorrectionContext = {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
}

export function CorrectionReview({
  run,
  context,
}: {
  run: WorkflowRun
  context: CorrectionContext
}) {
  const [reviewing, setReviewing] = useState(false)
  const { workflow } = context
  const receipt = run.receipts?.findLast((row) => row.status === 'recorded' && row.guidedRetry)
  const pilotReceipt = run.receipts?.find(
    (row) =>
      row.status === 'recorded' &&
      row.guidedRetry &&
      row.salesCorrection &&
      row.stageKey === workflow.stages[0]?.key,
  )
  const stage = workflow.stages.find((row) => row.key === receipt?.stageKey)

  if (
    run.status !== 'completed' ||
    receipt?.status !== 'recorded' ||
    stage?.kind !== 'agent_step' ||
    workflow.revision !== run.workflowRevision ||
    !canEditStages(workflow.stages)
  )
    return null

  return (
    <div className="space-y-2 text-[12.5px] text-secondary">
      <p>{t('{step} finished after your instructions.', { step: stage.title })}</p>
      <Button size="xs" variant="secondary" onClick={() => setReviewing(true)}>
        {t('Review correction')}
      </Button>
      {workflow.correction?.state === 'available' &&
        pilotReceipt &&
        workflow.stages[0]?.kind === 'agent_step' && (
          <SalesCorrectionPilot key={workflow.revision} context={context} runId={run.id} />
        )}
      {reviewing && (
        <WorkflowDraftModal
          teamId={context.teamId}
          userId={context.userId}
          projectId={context.projectId}
          source={workflow}
          initialSteps={workflow.stages}
          correctionStageKey={stage.key}
          copying
          onClose={() => setReviewing(false)}
        />
      )}
    </div>
  )
}
