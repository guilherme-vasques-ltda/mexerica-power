import { formatWorkDuration } from '../../../components/agent/panel/streamText.ts'
import { locale, t } from '../../../i18n/index.ts'

import { isOpenRun } from './model.ts'
import { repairPhaseLabel } from './repair.ts'

import type {
  ConfirmationWait,
  WorkflowRepairPhase,
  WorkflowRun,
  WorkflowRunStatus,
  WorkflowStage,
  WorkflowTemplate,
  WorkflowTemplateStage,
} from './model.ts'
import type { StageState } from './stage-state.ts'

const KNOWN_TEMPLATES = new Set([
  'triage-fix-approve-pr',
  'incident-triage',
  'review-and-publish',
  'stopped-automation',
  'confirmation-wait',
  'person-question-pilot',
])

export function templateTitle(template: WorkflowTemplate): string {
  switch (template.id) {
    case 'triage-fix-approve-pr':
      return t('Triage, fix and approve a PR')
    case 'incident-triage':
      return t('Triage an incident')
    case 'review-and-publish':
      return t('Review and publish')
    case 'confirmation-wait':
      return t('Wait for confirmation')
    case 'stopped-automation':
      return t('Stopped automation')
    case 'person-question-pilot':
      return t('Ask a team member')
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
    case 'stopped-automation':
      return t(
        'A Bot finds out why your automation stopped, you approve turning it back on, and its next run shows whether it is fixed.',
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
    case 'confirmation':
      return t('Wait for confirmation')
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
    case 'collect-answer':
      return t('Ask a team member')
    case 'draft-plan':
      return t('Draft a plan')
    case 'diagnose':
      return t('Find the cause')
    case 'resume':
      return t('Turn the automation back on')
    default:
      return null
  }
}

export function templateStageTitle(templateId: string, stage: WorkflowTemplateStage): string {
  if (!KNOWN_TEMPLATES.has(templateId)) return stage.title

  return knownStageTitle(stage.key) ?? stage.title
}

export function templateStageSummary(template: WorkflowTemplate): string {
  return template.stages.map((stage) => templateStageTitle(template.id, stage)).join(' · ')
}

type ConfirmationSettings = { triggerId: string; event: string; timeoutMinutes: number }

/** The stages a new workflow gets from the selected template, in the app's language. */
export function workflowStagesFromTemplate(
  template: WorkflowTemplate,
  confirmation?: ConfirmationSettings,
): WorkflowStage[] {
  return template.stages.flatMap((stage): WorkflowStage[] => {
    const title = templateStageTitle(template.id, stage)
    const base = { key: stage.key, title, timeoutMinutes: stage.timeoutMinutes }

    if (stage.kind === 'confirmation_wait' && confirmation)
      return [{ ...base, kind: 'confirmation_wait', ...confirmation }]
    if (stage.kind === 'agent_step')
      return [
        {
          ...base,
          kind: 'agent_step',
          instructions:
            template.id === 'person-question-pilot'
              ? t(
                  'Draft a plan here with the reviewed answer. If the answer is missing, say so. Take no external action.',
                )
              : stage.key === 'diagnose'
                ? t(
                    'Find out why the automation in the run input stopped: read its settings and its latest runs. Only read, change nothing. Report the likely cause and what to correct, in plain words.',
                  )
                : t(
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
          prompt:
            template.id === 'person-question-pilot'
              ? t('Ask a team member')
              : t('Approve “{stage}” to continue this workflow?', { stage: title }),
          ...(template.id === 'review-and-publish' && stage.onReturn === 'review'
            ? { onReturn: stage.onReturn }
            : {}),
        },
      ]
    if (stage.kind === 'repair_action' && stage.action)
      return [{ ...base, kind: 'repair_action', action: stage.action }]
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

export function queueWaitLabel(run: Pick<WorkflowRun, 'status' | 'queueWait'>): string | undefined {
  if (run.status !== 'queued') return undefined
  if (run.queueWait === 'workflow_capacity') return t('Waiting for a slot in this workflow')
  if (run.queueWait === 'team_capacity') return t('Waiting for a team slot')

  return undefined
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

const isRepairState = (state: StageState): state is `repair_${WorkflowRepairPhase}` =>
  state.startsWith('repair_')

export function stageStateLabel(state: StageState, paused: boolean): string {
  if (isRepairState(state))
    return repairPhaseLabel(state.slice('repair_'.length) as WorkflowRepairPhase)
  switch (state) {
    case 'done':
      return t('Done')
    case 'queued':
      return runStatusLabel(state)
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
    case 'set_aside':
      return t('Skipped by a person')
    case 'confirmed':
      return t('Checked by a person')
    case 'skipped':
      return t('Will not start')
  }
}

/** Ordered so open runs come before ended ones, each group newest first as the server sent it. */
export function orderRuns(runs: readonly WorkflowRun[]): WorkflowRun[] {
  return runs.toSorted((a, b) => Number(isOpenRun(b.status)) - Number(isOpenRun(a.status)))
}

/** Elapsed wall time includes time in the queue and time waiting for a person. */
export function runDurationLabel(
  run: Pick<WorkflowRun, 'status' | 'createdAt' | 'endedAt'>,
): string {
  if (isOpenRun(run.status) || !run.endedAt) return ''
  const elapsed = Date.parse(run.endedAt) - Date.parse(run.createdAt)

  if (!Number.isFinite(elapsed) || elapsed < 0) return ''
  const duration =
    elapsed === 0 ? t('{s}s', { s: 0 }) : formatWorkDuration(Math.round(elapsed / 1000))

  return t('Total time: {duration}', { duration })
}

export function runDateLabel(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export function confirmationStatusLabel(status: ConfirmationWait['status']): string {
  switch (status) {
    case 'waiting':
      return t('Waiting for confirmation')
    case 'received':
      return t('Confirmation received')
    case 'expired':
      return t('Confirmation deadline passed')
    case 'paused':
      return t('Paused')
    case 'needs_review':
      return t('Check which attempt this notice belongs to')
  }
}
