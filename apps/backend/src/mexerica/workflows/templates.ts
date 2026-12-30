// Workflows (MEP-1389): the starter templates the app offers when someone creates a workflow.
// The app localizes titles from the template id and stage key; the English titles are fallbacks.
import type { StageKind } from './policy'
import type { RepairActionCode } from './repair/types'

export type WorkflowTemplateStage = {
  key: string
  title: string
  kind: StageKind
  timeoutMinutes: number
  action?: RepairActionCode
  onReturn?: string
}

export type WorkflowTemplate = {
  id: string
  title: string
  stages: WorkflowTemplateStage[]
}

const REPAIR_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: 'stopped-automation',
    title: 'Stopped automation',
    stages: [
      { key: 'diagnose', title: 'Find the cause', kind: 'agent_step', timeoutMinutes: 60 },
      {
        key: 'resume',
        title: 'Turn the automation back on',
        kind: 'repair_action',
        timeoutMinutes: 5,
        action: 'automation_resume',
      },
    ],
  },
]

const CONFIRMATION_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: 'confirmation-wait',
    title: 'Wait for a confirmation',
    stages: [
      {
        key: 'confirmation',
        kind: 'confirmation_wait',
        title: 'Wait for a confirmation',
        timeoutMinutes: 60,
      },
      { key: 'announce', kind: 'notify', title: 'Announce the confirmation', timeoutMinutes: 5 },
    ],
  },
]

export const PERSON_QUESTION_TEMPLATE: WorkflowTemplate = {
  id: 'person-question-pilot',
  title: 'Ask a team member',
  stages: [
    {
      key: 'collect-answer',
      title: 'Ask a team member',
      kind: 'human_approval',
      timeoutMinutes: 1440,
    },
    { key: 'draft-plan', title: 'Draft a plan', kind: 'agent_step', timeoutMinutes: 60 },
  ],
}

/** An app that does not know a kind of stage leaves out the whole template. */
export const workflowTemplates = (
  repairs: boolean,
  confirmations = false,
  guidedReturns = false,
  personQuestion = false,
): readonly WorkflowTemplate[] => [
  ...WORKFLOW_TEMPLATES.map((template) =>
    guidedReturns && template.id === 'review-and-publish'
      ? {
          ...template,
          stages: template.stages.map((stage) =>
            stage.kind === 'human_approval' ? { ...stage, onReturn: 'review' } : stage,
          ),
        }
      : template,
  ),
  ...(repairs ? REPAIR_TEMPLATES : []),
  ...(confirmations ? CONFIRMATION_TEMPLATES : []),
  ...(personQuestion ? [PERSON_QUESTION_TEMPLATE] : []),
]

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: 'triage-fix-approve-pr',
    title: 'Triage, fix and approve a PR',
    stages: [
      { key: 'triage', title: 'Triage', kind: 'agent_step', timeoutMinutes: 60 },
      { key: 'fix', title: 'Fix', kind: 'agent_step', timeoutMinutes: 120 },
      { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 1440 },
      { key: 'announce', title: 'Announce', kind: 'notify', timeoutMinutes: 5 },
    ],
  },
  {
    id: 'incident-triage',
    title: 'Triage an incident',
    stages: [
      { key: 'triage', title: 'Triage', kind: 'agent_step', timeoutMinutes: 30 },
      { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 720 },
      { key: 'update', title: 'Update', kind: 'notify', timeoutMinutes: 5 },
    ],
  },
  {
    id: 'review-and-publish',
    title: 'Review and publish',
    stages: [
      { key: 'review', title: 'Review', kind: 'agent_step', timeoutMinutes: 60 },
      { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 1440 },
      { key: 'publish', title: 'Publish', kind: 'notify', timeoutMinutes: 5 },
    ],
  },
]
