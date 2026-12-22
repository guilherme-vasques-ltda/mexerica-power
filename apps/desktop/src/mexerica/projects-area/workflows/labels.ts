import { locale, t } from '../../../i18n/index.ts'

import { isOpenRun } from './model.ts'

import type {
  WorkflowRun,
  WorkflowRunStatus,
  WorkflowStage,
  WorkflowTemplate,
  WorkflowTemplateStage,
} from './model.ts'
import type { StageState } from './stage-state.ts'

const isKnownTemplate = (id: string) =>
  id === 'triage-fix-approve-pr' || id === 'incident-triage' || id === 'review-and-publish'

export function templateTitle(template: WorkflowTemplate): string {
  switch (template.id) {
    case 'triage-fix-approve-pr':
      return t('Triage, fix and approve a PR')
    case 'incident-triage':
      return t('Triage an incident')
    case 'review-and-publish':
      return t('Review and publish')
    default:
      return template.title
  }
}

export function templateDescription(template: WorkflowTemplate): string {
  switch (template.id) {
    case 'triage-fix-approve-pr':
      return t(
        'Read the issue or pull request, make the fix, wait for a person to approve, then post the result.',
      )
    case 'incident-triage':
      return t('Read the incident, wait for a person to approve the plan, then post an update.')
    case 'review-and-publish':
      return t(
        'Review the changes, wait for a person to approve, then post that they are ready to publish.',
      )
    default:
      return ''
  }
}

function knownStageTitle(key: string): string | null {
  switch (key) {
    case 'triage':
      return t('Triage')
    case 'fix':
      return t('Fix')
    case 'approve':
      return t('Approve')
    case 'announce':
      return t('Announce')
    case 'update':
      return t('Update')
    case 'review':
      return t('Review')
    case 'publish':
      return t('Publish')
    default:
      return null
  }
}

export function templateStageTitle(templateId: string, stage: WorkflowTemplateStage): string {
  if (!isKnownTemplate(templateId)) return stage.title

  return knownStageTitle(stage.key) ?? stage.title
}

export function templateStageSummary(template: WorkflowTemplate): string {
  return template.stages.map((stage) => templateStageTitle(template.id, stage)).join(' · ')
}

/** The stages a new workflow gets from the selected template, in the app's language. */
export function workflowStagesFromTemplate(template: WorkflowTemplate): WorkflowStage[] {
  return template.stages.flatMap((stage): WorkflowStage[] => {
    const title = templateStageTitle(template.id, stage)
    const base = { key: stage.key, title, timeoutMinutes: stage.timeoutMinutes }

    if (stage.kind === 'agent_step')
      return [
        {
          ...base,
          kind: 'agent_step',
          instructions: t(
            'Do the “{stage}” step in this workflow. Use the project and conversation context, then report the result.',
            { stage: title },
          ),
        },
      ]
    if (stage.kind === 'human_approval')
      return [
        {
          ...base,
          kind: 'human_approval',
          prompt: t('Approve “{stage}” to continue this workflow?', { stage: title }),
        },
      ]
    if (stage.kind === 'notify')
      return [
        {
          ...base,
          kind: 'notify',
          message: t('“{stage}” finished.', { stage: title }),
        },
      ]

    return []
  })
}

export function runStatusLabel(status: WorkflowRunStatus): string {
  switch (status) {
    case 'queued':
      return t('Queued')
    case 'running':
      return t('Running|workflow')
    case 'waiting_approval':
      return t('Waiting for your approval')
    case 'paused':
      return t('Paused')
    case 'completed':
      return t('Completed')
    case 'failed':
      return t('Failed')
    case 'cancelled':
      return t('Cancelled')
  }
}

export const RUN_STATUS_TONE: Record<WorkflowRunStatus, string> = {
  queued: 'text-tertiary',
  running: 'text-secondary',
  waiting_approval: 'text-status-attention',
  paused: 'text-tertiary',
  completed: 'text-status-success',
  failed: 'text-status-danger',
  cancelled: 'text-tertiary',
}

export function stageStateLabel(state: StageState, paused: boolean): string {
  switch (state) {
    case 'done':
      return t('Done')
    case 'current':
      return paused ? t('Paused') : t('In progress')
    case 'waiting':
      return t('Waiting for approval')
    case 'pending':
      return t('Not yet')
    case 'failed':
      return t('Failed')
    case 'not_started':
      return t('Did not start')
    case 'may_finish':
      return t('May still finish')
    case 'finished':
      return t('Finished after the cancel')
    case 'no_answer':
      return t('No answer')
    case 'stopped':
      return t('Stopped|step')
    case 'skipped':
      return t('Will not start')
  }
}

/** Ordered so open runs come before ended ones, each group newest first as the server sent it. */
export function orderRuns(runs: readonly WorkflowRun[]): WorkflowRun[] {
  return runs.toSorted((a, b) => Number(isOpenRun(b.status)) - Number(isOpenRun(a.status)))
}

export function runDateLabel(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
